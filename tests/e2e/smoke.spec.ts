import { expect, test } from "@playwright/test";

test("playable 3D tactical arena boots, toggles FPS/TPS camera, and deploys without errors", async ({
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
  await expect(page.getByText("Outpost Sector 7", { exact: true })).toBeVisible();

  // Toggle FPS -> TPS via UI button
  const camBtn = page.getByRole("button", { name: /Camera: FPS/i });
  await camBtn.click();
  await expect(page.getByRole("button", { name: /Camera: TPS/i })).toBeVisible();

  // Deploy into live HUD
  await page.getByRole("button", { name: "Deploy to Arena" }).click();
  await expect(page.getByText("M41 Tactical Carbine")).toBeVisible();

  expect(errors).toEqual([]);
});
