import { expect, test } from "@playwright/test";

test("홈 화면이 열리고 게임 이름이 보인다", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle("DUGONGDU");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("DUGONGDU");
});
