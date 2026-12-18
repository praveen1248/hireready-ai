import type { Worker, WorkerOptions } from "node:worker_threads";
import { MAX_HEAP_MB } from "./limits.ts";

type HeapStatistics = { used_heap_size: number; external_memory: number };
/** Newer than the installed type definitions: Node.js 22.16 and 24. */
type MeasurableWorker = Worker & { getHeapStatistics(): Promise<HeapStatistics> };

const MEMORY_CHECK_MS = 25;

export type IsolatedResult<T> = { status: "done"; value: T } | { status: "timeout" } | { status: "out-of-memory" };

/** The worker gets no environment variables, so no keys, and its output is discarded instead of logged. */
export const ISOLATED = {
  env: {},
  execArgv: [],
  stdout: true,
  stderr: true,
  resourceLimits: { maxOldGenerationSizeMb: MAX_HEAP_MB, maxYoungGenerationSizeMb: 32 },
} satisfies WorkerOptions;

/** Waits for the worker's one message. The worker has always stopped when this returns or throws. */
export async function runIsolated<T>(
  worker: Worker,
  { timeoutMs, maxMemoryBytes }: { timeoutMs: number; maxMemoryBytes: number },
): Promise<IsolatedResult<T>> {
  worker.stdout.resume();
  worker.stderr.resume();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let memoryTimer: ReturnType<typeof setInterval> | undefined;
  try {
    return await new Promise((resolve, reject) => {
      worker.once("message", (value: T) => resolve({ status: "done", value }));
      worker.once("error", (error: NodeJS.ErrnoException) => {
        if (error.code === "ERR_WORKER_OUT_OF_MEMORY") resolve({ status: "out-of-memory" });
        // The original message could quote the document.
        else reject(new Error("The resume reader stopped unexpectedly."));
      });
      worker.once("exit", () => reject(new Error("The resume reader ended without an answer.")));
      timer = setTimeout(() => resolve({ status: "timeout" }), timeoutMs);
      let measuring = false;
      memoryTimer = setInterval(async () => {
        if (measuring) return;
        measuring = true;
        // This interrupts even a parser that never pauses. It fails only once the worker is stopping.
        const memory = await (worker as MeasurableWorker).getHeapStatistics().catch(() => null);
        measuring = false;
        if (memory && memory.used_heap_size + memory.external_memory > maxMemoryBytes) resolve({ status: "out-of-memory" });
      }, MEMORY_CHECK_MS);
    });
  } finally {
    clearTimeout(timer);
    clearInterval(memoryTimer);
    await worker.terminate();
  }
}
