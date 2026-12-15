import { expect, test, type Page } from "./fixtures/test";
import { create, login, read } from "./fixtures/traveler";
import { image, pdf } from "./fixtures/confirmation-files";

// The local OCR and PDF path must work even without an internet connection.
test.use({
  proxy: { server: "http://127.0.0.1:1", bypass: "localhost,127.0.0.1" },
});

async function openFiles(page: Page) {
  const trip = await create(page);
  const path = "/trips/" + trip.id;
  await login(page, path);
  const panel = page.getByRole("region", { name: "Your bookings" });
  await panel.getByRole("button", { name: "Paste or upload" }).click();
  const picker = page.getByLabel("Upload PDF or screenshot");
  const saved = () => read(page, path + "/organizer");
  return { picker, panel, saved };
}

for (const kind of ["PDF", "PNG", "JPEG", "scanned PDF"]) {
  test(
    kind + " confirmation is read locally and saved only after approval",
    async ({ page }) => {
      const { picker, panel, saved } = await openFiles(page);
      const before = await saved();
      const external: string[] = [];
      const writes: string[] = [];
      const assets: string[] = [];
      page.context().on("request", (req) => {
        const url = new URL(req.url());
        // The trip overview may still be fetching the destination photo.
        if (
          ["http:", "https:"].includes(url.protocol) &&
          !["localhost", "127.0.0.1"].includes(url.hostname) &&
          url.href !== "https://en.wikipedia.org/api/rest_v1/page/summary/Tokyo"
        )
          external.push(url.href);
        if (req.method() !== "GET" && req.method() !== "OPTIONS")
          writes.push(url.pathname);
        if (url.pathname.startsWith("/confirmation-assets/"))
          assets.push(url.pathname);
      });
      const mimeType = kind.endsWith("PDF")
        ? "application/pdf"
        : "image/" + kind.toLowerCase();
      const buffer =
        kind === "PDF"
          ? pdf()
          : kind === "scanned PDF"
            ? pdf(await image(page, "image/jpeg"))
            : await image(page, mimeType);
      await picker.setInputFiles({
        name: "ticket." + mimeType.split("/")[1],
        mimeType,
        buffer,
      });
      const chosen = panel.getByRole("checkbox");
      await expect(chosen).toHaveCount(1, { timeout: 30000 });
      await expect(chosen).not.toBeChecked();
      await expect(panel).toContainText("Garden House");
      expect(await saved()).toEqual(before);
      expect(external).toEqual([]);
      expect(writes).toEqual([]);
      expect(assets.some((path) => path.endsWith("tesseract.esm.min.js"))).toBe(
        kind !== "PDF",
      );
      expect(assets.some((path) => path.endsWith("pdf.min.mjs"))).toBe(
        kind.endsWith("PDF"),
      );
      await chosen.check();
      await panel.getByRole("button", { name: "Import selected (1)" }).click();
      await expect
        .poll(async () => (await saved()).reservations)
        .toMatchObject([
          {
            source: "file",
            name: "Garden House",
            kind: "Hotel",
            date: "2030-04-10",
            reference: "TEST99",
            details: {
              arrival_time: "15:00",
              departure_time: "11:00",
              checkout: "2030-04-14",
              total: "USD 540.00",
            },
          },
        ]);
      if (kind === "JPEG") {
        // A different file containing the same booking must not become a
        // second reservation, even after loss of the in-memory review state.
        await page.reload();
        await panel.getByRole("button", { name: "Paste or upload" }).click();
        await picker.setInputFiles({
          name: "another-copy.pdf",
          mimeType: "application/pdf",
          buffer: pdf(),
        });
        await expect(panel).toContainText(/already saved/i);
        await expect(panel.getByRole("checkbox")).toHaveCount(0);
        expect((await saved()).reservations).toHaveLength(1);
      }
      expect(writes.filter((p) => p.endsWith("/organizer"))).toHaveLength(1);
    },
  );
}

test("empty, damaged, mislabeled and blank files do not change the trip, then a valid PDF works", async ({
  page,
}) => {
  const { panel, picker, saved } = await openFiles(page);
  const before = await saved();
  for (const [mimeType, buffer, message] of [
    ["application/pdf", Buffer.alloc(0), "file is empty"],
    [
      "application/pdf",
      Buffer.from("%PDF-1.7\nCORRUPT"),
      "Couldn’t read this file",
    ],
    ["image/png", Buffer.from("NOT AN IMAGE"), "Choose a PDF, PNG or JPEG"],
    [
      "image/png",
      await image(page, "image/png", true),
      "No readable text found",
    ],
  ] as const) {
    await picker.setInputFiles({
      name: "ticket." + mimeType.split("/")[1],
      mimeType,
      buffer,
    });
    await expect(panel).toContainText(message, { timeout: 30000 });
    await expect(panel.getByRole("checkbox")).toHaveCount(0);
    expect(await saved()).toEqual(before);
  }
  await picker.setInputFiles({
    name: "ticket.pdf",
    mimeType: "application/pdf",
    buffer: pdf(),
  });
  await expect(panel.getByRole("checkbox")).toHaveCount(1);
  expect(await saved()).toEqual(before);
});
