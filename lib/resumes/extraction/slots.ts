import { MAX_WAITING, MAX_WORKERS, SLOT_WAIT_MS } from "./limits.ts";

/** The counts live in this process only. They limit its memory and CPU, not those of the whole deployment. */
let free = MAX_WORKERS;
const waiting: (() => void)[] = [];

function release() {
  const next = waiting.shift();
  if (next) next();
  else free++;
}

/** Returns a function that frees the slot, or null if none became free in time. First come, first served. */
export async function takeSlot(waitMs = SLOT_WAIT_MS): Promise<(() => void) | null> {
  if (free > 0) {
    free--;
    return release;
  }
  if (waiting.length >= MAX_WAITING) return null;
  return new Promise((resolve) => {
    const start = () => {
      clearTimeout(timer);
      resolve(release);
    };
    const timer = setTimeout(() => {
      waiting.splice(waiting.indexOf(start), 1);
      resolve(null);
    }, waitMs);
    waiting.push(start);
  });
}
