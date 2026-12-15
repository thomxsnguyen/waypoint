import type { Page } from "@playwright/test";

const lines = [
  "Hotel confirmation",
  "Hotel: Garden House",
  "Confirmation code: TEST99",
  "Check-in: 2030-04-10 15:00",
  "Check-out: 2030-04-14 11:00",
  "Total paid: USD 540.00",
];

export async function image(page: Page, mimeType: string, blank = false) {
  const data = await page.evaluate(
    ({ lines, mimeType }) => {
      const canvas = document.createElement("canvas");
      canvas.width = 880;
      canvas.height = 400;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "black";
      ctx.font = "36px Arial, sans-serif";
      lines.forEach((line, i) => ctx.fillText(line, 40, 55 + i * 55));
      return canvas.toDataURL(mimeType, 0.98).split(",")[1];
    },
    { lines: blank ? [] : lines, mimeType },
  );
  return Buffer.from(data, "base64");
}

// A real one-page PDF assembled in memory, either searchable text or a
// scanned page using the JPEG bytes of our synthetic screenshot.
export function pdf(scan?: Buffer) {
  const page = scan
    ? "q 880 0 0 400 0 0 cm /Scan Do Q"
    : "BT /F 32 Tf 40 345 Td 55 TL " +
      lines.map((line) => "(" + line + ") Tj T*").join(" ") +
      " ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 880 400] /Contents 4 0 R /Resources << " +
      (scan ? "/XObject << /Scan 5 0 R >>" : "/Font << /F 5 0 R >>") +
      " >> >>",
    "<< /Length " + page.length + " >>\nstream\n" + page + "\nendstream",
    scan
      ? "<< /Type /XObject /Subtype /Image /Width 880 /Height 400 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " +
        scan.length +
        " >>\nstream\n" +
        scan.toString("latin1") +
        "\nendstream"
      : "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((object, index) => {
    xref += String(body.length).padStart(10, "0") + " 00000 n \n";
    body += index + 1 + " 0 obj\n" + object + "\nendobj\n";
  });
  return Buffer.from(
    body +
      xref +
      "trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n" +
      body.length +
      "\n%%EOF",
    "latin1",
  );
}
