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

for(const view of ["draft","environments","depth","capital","settings"])test("iPhone: War Room "+view+" fits the screen",async({page})=>{
  await mockApi(page);await signIn(page);
  await page.goto("/nfl-draft-war-room?view="+view);
  await expect(page.getByRole("tab",{selected:true})).toBeInViewport();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1);
});

test("iPhone: the Evaluate menu fits on one screen and opens a page",async({page})=>{
  await mockApi(page);await signIn(page);
  await page.goto("/watch-list");
  await page.getByRole("button",{name:"Evaluate"}).click();
  const last=page.getByRole("menuitem",{name:"Scouting Glossary"});
  await expect(last).toBeInViewport({ratio:1});
  await page.getByRole("menuitem",{name:"Final Draft Board"}).click();
  await expect(page).toHaveURL(/final-draft-board/);
});
