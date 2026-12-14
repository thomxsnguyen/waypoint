import { expect, type Page } from "@playwright/test";
export const base = "http://localhost:18080/api/v1";
export const headers = { Authorization: "Bearer e2e-user-a" };
export const tokyo = {
  name: "Spring 🌸",
  destination: "Tokyo",
  start_date: "2030-04-10",
  end_date: "2030-04-14",
  timezone: "Asia/Tokyo",
};
export async function login(page: Page, path = "/trips") {
  await page.goto(path);
  await page.getByRole("button", { name: "Sign in as traveler A" }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}
export async function create(page: Page, data = tokyo) {
  const result = await page.request.post(base + "/trips", { headers, data });
  expect(result.status()).toBe(201);
  return (await result.json()).data;
}
export async function read(page: Page, path: string) {
  const result = await page.request.get(base + path, { headers });
  expect(result.status(), path).toBe(200);
  return (await result.json()).data;
}
