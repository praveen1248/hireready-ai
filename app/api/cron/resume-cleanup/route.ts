import { createHash, timingSafeEqual } from "node:crypto";
import { cleanUpResumeStorage } from "@/lib/resumes/cleanup";

// Must stay above RUN_BUDGET_MS in lib/resumes/cleanup.ts plus the 10-second limit on one request.
export const maxDuration = 60;

const MIN_SECRET_LENGTH = 16;
const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * For a scheduler, at least hourly. Send `Authorization: Bearer <CRON_SECRET>`.
 * Answers 500 if anything failed. `complete: false` only means that the next run has more to do.
 */
export async function GET(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const secret = process.env.CRON_SECRET;
  // Without a configured secret, nobody can run this.
  if (!secret || secret.length < MIN_SECRET_LENGTH || !timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`))) {
    return new Response(null, { status: 401 });
  }
  try {
    const report = await cleanUpResumeStorage();
    return Response.json(report, { status: report.failures ? 500 : 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Resume cleanup failed:", error instanceof Error ? error.message : "unknown error");
    return new Response(null, { status: 500 });
  }
}
