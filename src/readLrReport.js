// Opens a Location Readiness OP 541 PDF. Kept apart from lrPdf.js, which only
// works on text it is handed, because this part loads pdfjs on demand.
import { importChunk } from "./chunkRecovery";
import { parseLrReport, readPdfPages } from "./lrPdf";

export async function readLrReport(file) {
  const pdfjs = await importChunk(async () => {
    // With its worker module already loaded, pdfjs runs on the page itself,
    // so there's no separate worker file to go missing offline.
    const [lib, worker] = await Promise.all([
      import("pdfjs-dist/legacy/build/pdf.min.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs"),
    ]);
    globalThis.pdfjsWorker = worker;
    return lib;
  });
  return parseLrReport(await readPdfPages(pdfjs, new Uint8Array(await file.arrayBuffer())));
}
