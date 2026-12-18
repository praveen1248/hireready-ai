import "server-only";
import { Worker } from "node:worker_threads";
import type { ResumeExtension } from "../file-rules";
import { ISOLATED, runIsolated } from "./isolate.ts";
import { MAX_MEMORY_BYTES, PARSE_TIMEOUT_MS } from "./limits.ts";
import type { Extraction } from "./result.ts";
import type { WorkerInput } from "./worker.ts";

/** Without this, a small PDF could make the server use several gigabytes. */
export function assertCanExtract(): void {
  if (!("getHeapStatistics" in Worker.prototype)) throw new Error("Reading resumes needs Node.js 22.16 or later.");
}

/**
 * Reads a document in a separate thread that is stopped if it takes too long or uses too much memory.
 * A refused document is a result. This throws only when the server is at fault, so it's worth trying again.
 */
export async function extractText(
  bytes: Uint8Array,
  extension: ResumeExtension,
  limits = { timeoutMs: PARSE_TIMEOUT_MS, maxMemoryBytes: MAX_MEMORY_BYTES },
): Promise<Extraction> {
  assertCanExtract();
  const input: WorkerInput = { bytes, extension };
  // Turbopack must be able to see the URL and that the options are an object. If they come from a function
  // in another file, it doesn't bundle the worker and gives no warning: only the built app then fails.
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { workerData: input, ...ISOLATED });
  const result = await runIsolated<Extraction>(worker, limits);
  if (result.status === "done") return result.value;
  console.warn("Reading a resume was stopped:", result.status);
  return { ok: false, code: "extraction_failed" };
}
