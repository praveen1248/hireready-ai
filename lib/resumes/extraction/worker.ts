import { parentPort, workerData } from "node:worker_threads";
import { getResolvedPDFJS } from "unpdf";
import { readDocx } from "./docx.ts";
import { readPdf } from "./pdf.ts";
import { DocumentError, type Extraction } from "./result.ts";

export type WorkerInput = { bytes: Uint8Array; extension: "pdf" | "docx" };

const { bytes, extension } = workerData as WorkerInput;

// Outside the try below: if the library itself can't load, that isn't the document's fault.
if (extension === "pdf") await getResolvedPDFJS();

let result: Extraction;
try {
  result = { ok: true, ...(await (extension === "pdf" ? readPdf(bytes) : readDocx(bytes))) };
} catch (error) {
  // A library's error can quote the document, so only a code leaves this thread.
  result = { ok: false, code: error instanceof DocumentError ? error.code : "extraction_failed" };
}
parentPort!.postMessage(result);
