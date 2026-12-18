import "server-only";
import {
  deleteAbandonedRows, getResumeIdsWithFiles, LIST_PAGE, listStoredEntries, MAX_PATHS_PER_REQUEST, removeFiles,
} from "./privileged";

/**
 * An upload token works for 2 hours and can't be revoked, so a file can still arrive after its row
 * has gone. Nothing younger than 3 hours is touched. Never make this shorter than the token lifetime.
 */
export const CLEANUP_AFTER_MS = 3 * 60 * 60 * 1000;

/**
 * No new request starts after this. With the 10-second limit on each request, a run ends well within
 * the route's 60-second maxDuration. Keep the three in step.
 */
export const RUN_BUDGET_MS = 45_000;
/** Resume folders checked and emptied at a time. Each batch is finished before the next one starts. */
export const FOLDERS_PER_BATCH = 10;
/** Stops one account with a huge number of leftover files from using up the whole run. */
export const MAX_FOLDERS_PER_USER = 300;

const cutoff = () => new Date(Date.now() - CLEANUP_AFTER_MS);

/** The form PostgreSQL writes ids in. Candidates can only create folders with these names. */
const isId = (name: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(name);

/** Frees the places taken by one candidate's unfinished uploads, or by everyone's. */
export async function cleanUpAbandonedUploads(userId?: string): Promise<{ rows: number; failedFiles: number }> {
  // The row goes first. If a finalization got there before us, the row is no longer pending and is kept.
  const paths = await deleteAbandonedRows(cutoff(), userId);
  // Many of these uploads never sent a file, so a missing one is normal.
  const { failed } = await removeFiles(paths);
  return { rows: paths.length, failedFiles: failed.length };
}

export type CleanupReport = {
  abandonedUploads: number;
  orphanedFiles: number;
  /** Requests that failed and files that are still there. The next run tries them again. */
  failures: number;
  /** Folders that this app can't have created. They are left alone. */
  skippedFolders: number;
  /** False if a limit stopped the run early. What was done is kept, and the next run continues. */
  complete: boolean;
};

/**
 * Removes abandoned uploads, then stored files that no longer belong to a resume. Users are visited
 * in a new random order each time, so a run that is cut short never keeps missing the same ones.
 */
export async function cleanUpResumeStorage(): Promise<CleanupReport> {
  const deadline = Date.now() + RUN_BUDGET_MS;
  const outOfTime = () => Date.now() >= deadline;
  const report: CleanupReport = { abandonedUploads: 0, orphanedFiles: 0, failures: 0, skippedFolders: 0, complete: true };

  try {
    const abandoned = await cleanUpAbandonedUploads();
    report.abandonedUploads = abandoned.rows;
    report.failures += abandoned.failedFiles;
  } catch (error) {
    countFailure(report, error);
  }

  // Paths are {user_id}/{resume_id}/original.{ext}. Deleted users still have a folder here.
  for (const userId of shuffle(await listUserFolders(report, outOfTime))) {
    if (outOfTime()) {
      report.complete = false;
      break;
    }
    try {
      await cleanUpUserFolder(userId, report, outOfTime);
    } catch (error) {
      // One unreadable folder must not keep the rest from being cleaned.
      countFailure(report, error);
    }
  }

  if (report.skippedFolders > 0) {
    console.warn(`Resume cleanup skipped ${report.skippedFolders} unexpected entries in the resumes bucket. Check it in the Supabase dashboard.`);
  }
  return report;
}

async function listUserFolders(report: CleanupReport, outOfTime: () => boolean): Promise<string[]> {
  const folders: string[] = [];
  for (let offset = 0; ; offset += LIST_PAGE) {
    if (outOfTime()) {
      report.complete = false;
      return folders;
    }
    try {
      const page = await listStoredEntries("", offset);
      folders.push(...keepIds(page, report));
      if (page.length < LIST_PAGE) return folders;
    } catch (error) {
      // Carry on with the folders found so far.
      countFailure(report, error);
      return folders;
    }
  }
}

async function cleanUpUserFolder(userId: string, report: CleanupReport, outOfTime: () => boolean): Promise<void> {
  // One page is enough: a candidate keeps at most 10 resumes, so the rest of a full page is leftovers.
  // List the files before the rows: a row is always created before its file.
  const page = await listStoredEntries(userId);
  const resumeIds = keepIds(page, report);
  if (resumeIds.length === 0) return;
  if (outOfTime()) {
    report.complete = false;
    return;
  }
  const keep = await getResumeIdsWithFiles(userId);
  const leftovers = shuffle(resumeIds.filter((id) => !keep.has(id)));
  if (page.length === LIST_PAGE || leftovers.length > MAX_FOLDERS_PER_USER) report.complete = false;

  const selected = leftovers.slice(0, MAX_FOLDERS_PER_USER);
  for (let start = 0; start < selected.length; start += FOLDERS_PER_BATCH) {
    if (outOfTime()) {
      report.complete = false;
      return;
    }
    const batch = selected.slice(start, start + FOLDERS_PER_BATCH);
    const results = await Promise.allSettled(batch.map((resumeId) => findOldFiles(`${userId}/${resumeId}`)));
    const orphans: string[] = [];
    for (const result of results) {
      if (result.status === "fulfilled") orphans.push(...result.value);
      else countFailure(report, result.reason);
    }
    if (orphans.length > MAX_PATHS_PER_REQUEST || (orphans.length > 0 && outOfTime())) report.complete = false;
    if (outOfTime()) return;

    // These files were just listed, so one that Storage doesn't confirm is a failure.
    const { removed, missing, failed } = await removeFiles(orphans.slice(0, MAX_PATHS_PER_REQUEST));
    report.orphanedFiles += removed.length;
    report.failures += missing.length + failed.length;
  }
}

async function findOldFiles(folder: string): Promise<string[]> {
  const before = cutoff().getTime();
  const files = await listStoredEntries(folder);
  return files
    .filter(({ createdAt }) => createdAt !== null && Date.parse(createdAt) < before)
    .map(({ name }) => `${folder}/${name}`);
}

function keepIds(entries: { name: string }[], report: CleanupReport): string[] {
  const ids = entries.map(({ name }) => name).filter(isId);
  report.skippedFolders += entries.length - ids.length;
  return ids;
}

function countFailure(report: CleanupReport, error: unknown): void {
  report.failures++;
  console.error("Resume cleanup step failed:", error instanceof Error ? error.message : "unknown error");
}

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let last = result.length - 1; last > 0; last--) {
    const pick = Math.floor(Math.random() * (last + 1));
    [result[last], result[pick]] = [result[pick], result[last]];
  }
  return result;
}
