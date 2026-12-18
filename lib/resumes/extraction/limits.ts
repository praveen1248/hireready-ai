/** Files in this folder are also loaded inside a worker thread, so they import each other by full file name. */

const MB = 1024 * 1024;

/** At the same time, in one server process. Several processes or instances each have their own two. */
export const MAX_WORKERS = 2;
export const MAX_WAITING = 10;
export const SLOT_WAIT_MS = 10_000;

export const PARSE_TIMEOUT_MS = 15_000;
export const MAX_HEAP_MB = 128;
/** Heap plus buffers. Node's own heap limit ignores buffers, which is where decompressed PDF data goes. */
export const MAX_MEMORY_BYTES = 256 * MB;

/** These two match the checks in the resumes table. */
export const MAX_PAGES = 10;
export const MAX_TEXT_LENGTH = 60_000;
/** Text before tidying. Stops a document from growing without end before its length is checked. */
export const MAX_RAW_TEXT_LENGTH = 1_000_000;
/** With less than this, the file is a scan or almost empty. */
export const MIN_LETTERS = 20;

export const MAX_ZIP_ENTRIES = 1_000;
/** Everything in the archive, including pictures, which are never unpacked. */
export const MAX_ZIP_TOTAL_BYTES = 100 * MB;
export const MAX_XML_PART_BYTES = 10 * MB;
/** All the parts that are unpacked, together. */
export const MAX_XML_TOTAL_BYTES = 20 * MB;
/** Word's XML usually shrinks 10 to 30 times. Small parts are exempt: repetition can shrink them a lot. */
export const MAX_COMPRESSION_RATIO = 150;
export const RATIO_EXEMPT_BYTES = MB;
export const MAX_XML_DEPTH = 256;
export const MAX_XML_ELEMENTS = 500_000;
