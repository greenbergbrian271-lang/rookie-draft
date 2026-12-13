import {test,expect} from "@playwright/test";
import {mockApi,signIn} from "./fixtures";

test("iPhone: toolbar search opens and finds a player",async({page})=>{
  await mockApi(page);await signIn(page);
  await page.goto("/final-draft-board");
  await page.getByRole("button",{name:"Search players"}).click();
  await page.getByRole("combobox",{name:"Search players"}).fill("testw");
  await page.getByRole("option",{name:/Marcus Testwell/}).click();
  await expect(page.locator(".player-profile-modal").getByRole("heading",{name:"Marcus Testwell"})).toBeVisible();
  // nothing on the page should be wider than the phone screen
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
