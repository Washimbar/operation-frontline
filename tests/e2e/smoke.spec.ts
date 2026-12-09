import { expect, test } from "@playwright/test";

test("Battle Royale Solstice Island boots, toggles TPS/FPS camera, and deploys into drop aircraft without errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(msg.text());
    }
  });

  await page.goto("/");

  await expect(page.locator("canvas.game-canvas")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Operation Frontline" })).toBeVisible();
  await expect(page.getByText("Solstice Island", { exact: true })).toBeVisible();

  // Default Battle Royale camera is TPS; toggle to FPS via UI button
  const camBtn = page.getByRole("button", { name: /Camera: TPS/i });
  await camBtn.click();
  await expect(page.getByRole("button", { name: /Camera: FPS/i })).toBeVisible();

  // Deploy into drop aircraft & verify Battle Royale HUD
  await page.getByRole("button", { name: "Deploy via Aircraft" }).click();
  await expect(page.getByText("IN DROP AIRCRAFT")).toBeVisible();
  await expect(page.getByLabel("Tactical minimap")).toBeVisible();
  await expect(page.getByText("M41 Tactical Carbine")).toBeVisible();

  expect(errors).toEqual([]);
});
