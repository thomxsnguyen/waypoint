// Keep every worker, font and language request on the Waypoint origin.
// These generated files travel with public/ in the standalone Docker image.
import { cpSync, mkdirSync } from "node:fs";
import { basename } from "node:path";

const destination = "public/confirmation-assets";
mkdirSync(destination, { recursive: true });
function copy(source, name = basename(source)) {
  cpSync("node_modules/" + source, destination + "/" + name, { recursive: true });
}

copy("pdfjs-dist/LICENSE", "PDFJS-LICENSE.txt");
copy("pdfjs-dist/legacy/build/pdf.min.mjs");
copy("pdfjs-dist/legacy/build/pdf.worker.min.mjs");
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
  copy("pdfjs-dist/" + dir);
}

copy("tesseract.js/LICENSE.md", "TESSERACT-LICENSE.txt");
copy("tesseract.js/dist/tesseract.esm.min.js");
copy("tesseract.js/dist/tesseract.min.js.LICENSE.txt");
copy("tesseract.js/dist/worker.min.js");
copy("tesseract.js/dist/worker.min.js.LICENSE.txt");
copy("tesseract.js-core/LICENSE", "TESSERACT-CORE-LICENSE.txt");
// Tesseract selects one LSTM build for the browser's WebAssembly features.
for (const variant of ["", "-simd", "-relaxedsimd"]) {
  copy(`tesseract.js-core/tesseract-core${variant}-lstm.wasm.js`);
}
copy("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz");
