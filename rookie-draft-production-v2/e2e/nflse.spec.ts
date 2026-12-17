import {test,expect} from "@playwright/test";
import {mockApi,signIn} from "./fixtures";

test("Scouting: NFLSE fills blank fields, saves nothing by itself, and my own pick wins",async({page})=>{
  await mockApi(page);await signIn(page);
  const saves:any[]=[];
  page.on("request",r=>{if(r.method()!=="GET"&&r.url().includes("/api/"))saves.push([new URL(r.url()).pathname,r.postDataJSON()])});
  await page.goto("/scouting");
  await page.getByRole("button",{name:"WR Scouting"}).click();
  const projection=page.locator("label.qb-field",{hasText:"Draft projection"}).first(),archetype=page.locator("label.qb-field",{hasText:"Archetype"}).first();
  await expect(projection).toContainText("NFLSE #7");
  await expect(projection.locator("select")).toHaveValue("Top 10");
  await expect(archetype).toContainText("X WR");
  expect(saves).toEqual([]);
  await projection.locator("select").selectOption("Day 2");
  await expect(projection).toContainText("Scout");
  await expect(projection.locator("select")).toHaveValue("Day 2");
  await expect.poll(()=>JSON.stringify(saves)).toContain("Day 2");
  // Clearing it goes back to NFLSE.
  await projection.locator("select").selectOption("");
  await expect(projection).toContainText("NFLSE #7");
  // "Other" opens a box to type in.
  await projection.locator("select").selectOption("Other");
  await projection.locator("input").fill("Round 4");
  await projection.locator("input").press("Tab");
  await expect(projection).toContainText("Scout");
  await expect(projection.locator("input")).toHaveValue("Round 4");
});
