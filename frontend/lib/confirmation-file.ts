import type { PDFPageProxy } from "pdfjs-dist";
import type { Worker as OCRWorker } from "tesseract.js";

// The browser only requests fixed, same-origin decoder assets. Neither the
// selected file nor its extracted text is uploaded for parsing.
const assets = "/confirmation-assets/";
class FileProblem extends Error {}

async function startOCR(): Promise<OCRWorker> {
  const path = assets + "tesseract.esm.min.js";
  const { default: engine }: { default: typeof import("tesseract.js") } =
    await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ path);
  // The worker can report a language download failure via errorHandler
  // without rejecting its initialization promise.
  return new Promise((resolve, reject) => {
    engine
      .createWorker("eng", engine.OEM.LSTM_ONLY, {
        workerPath: assets + "worker.min.js",
        workerBlobURL: false,
        corePath: assets,
        langPath: assets,
        cacheMethod: "none",
        errorHandler: reject,
      })
      .then(resolve, reject);
  });
}

async function readPage(
  page: PDFPageProxy,
  recognize: (canvas: HTMLCanvasElement) => Promise<string>,
) {
  const { items } = await page.getTextContent();
  let text = "";
  for (const item of items) {
    if ("str" in item) text += item.str + (item.hasEOL ? "\n" : " ");
  }
  if (text.trim()) return text;

  // Scanned page. Bound the raster size independently of the PDF's page size.
  const canvas = document.createElement("canvas");
  const initial = page.getViewport({ scale: 1 });
  const scale = Math.min(2.5, 2800 / Math.max(initial.width, initial.height));
  const viewport = page.getViewport({ scale });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  try {
    await page.render({ canvas, viewport }).promise;
    return await recognize(canvas);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

async function readPDF(
  file: File,
  recognize: (canvas: HTMLCanvasElement) => Promise<string>,
  signal: AbortSignal,
) {
  const path = assets + "pdf.min.mjs";
  const pdf: typeof import("pdfjs-dist") = await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ path
  );
  pdf.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.min.mjs";
  const base = location.origin + assets;
  const data = await file.arrayBuffer();
  signal.throwIfAborted();
  const loading = pdf.getDocument({
    data,
    verbosity: 0,
    cMapUrl: base + "cmaps/",
    standardFontDataUrl: base + "standard_fonts/",
    wasmUrl: base + "wasm/",
    iccUrl: base + "iccs/",
    maxImageSize: 20_000_000,
    stopAtErrors: true,
  });
  const stop = () => {
    void loading.destroy();
  };
  signal.addEventListener("abort", stop);
  try {
    const doc = await loading.promise;
    if (doc.numPages > 10)
      throw new FileProblem(
        "Choose a PDF with up to 10 pages, or paste the confirmation.",
      );
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      pages.push(await readPage(page, recognize));
      page.cleanup();
    }
    return pages.join("\n");
  } catch (error) {
    if (error instanceof pdf.PasswordException)
      throw new FileProblem(
        "This PDF needs a password. Use an unlocked copy or paste the confirmation.",
      );
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
    if (!signal.aborted) await loading.destroy();
  }
}

export async function confirmationText(file: File): Promise<string> {
  if (!file.size)
    throw new FileProblem("This file is empty. Choose another confirmation.");
  if (file.size > 10 * 1024 * 1024)
    throw new FileProblem(
      "Choose a file under 10 MB, or paste the confirmation.",
    );
  const controller = new AbortController();
  let worker: Promise<OCRWorker> | undefined;
  const recognize = async (source: File | HTMLCanvasElement) => {
    controller.signal.throwIfAborted();
    const reader = await (worker ??= startOCR());
    controller.signal.throwIfAborted();
    const { data } = await reader.recognize(source);
    return data.text;
  };
  async function read() {
    // A renamed or unsupported file can have a misleading MIME type.
    const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    const starts = (...bytes: number[]) =>
      bytes.every((b, i) => header[i] === b);
    if (starts(37, 80, 68, 70, 45))
      return readPDF(file, recognize, controller.signal);
    if (!starts(137, 80, 78, 71, 13, 10, 26, 10) && !starts(255, 216, 255)) {
      throw new FileProblem("Choose a PDF, PNG or JPEG confirmation.");
    }
    const bitmap = await createImageBitmap(file);
    const pixels = bitmap.width * bitmap.height;
    bitmap.close();
    if (pixels > 20_000_000)
      throw new FileProblem(
        "Crop the screenshot to your booking details and try again.",
      );
    return recognize(file);
  }
  let timer: number | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => {
        reject(
          new FileProblem(
            "Reading took too long. Try a smaller file or paste the confirmation.",
          ),
        );
        controller.abort();
      }, 60000);
    });
    const text = (await Promise.race([read(), deadline])).trim();
    if (!text)
      throw new FileProblem(
        "No readable text found. Try a clearer image or paste the confirmation.",
      );
    return text;
  } catch (error) {
    if (error instanceof FileProblem) throw error;
    throw new FileProblem(
      "Couldn’t read this file. Try another copy or paste the confirmation.",
    );
  } finally {
    window.clearTimeout(timer);
    if (worker)
      void worker.then((reader) => reader.terminate()).catch(() => {});
  }
}
