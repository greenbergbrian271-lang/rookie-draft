import {test,expect} from "@playwright/test";
import {mockApi,signIn} from "./fixtures";

test("Scouting: NFLSE fills blank fields, saves nothing by itself, and my own pick wins",async({page})=>{
  await mockApi(page);await signIn(page);
  const saves:any[]=[];
  page.on("request",r=>{if(r.method()!=="GET"&&r.url().includes("/api/"))saves.push([new URL(r.url()).pathname,r.postDataJSON()])});
  await page.goto("/scouting");
  await page.getByRole("button",{name:"WR Scouting"}).click();
  const projection=page.locator("label.qb-field",{hasText:"Draft projection"}).first(),archetype=page.locator("label.qb-field",{hasText:"Archetype"}).first();
  const badge=projection.getByRole("img",{name:"NFLSE"});
  await expect(badge).toBeVisible();await expect(projection).toContainText("#7");
  await expect(projection.locator("select")).toHaveValue("Top 10");
  await expect(archetype).toContainText("X WR");await expect(archetype).not.toContainText("#7");await expect(archetype.getByRole("img")).toHaveCount(0);
  expect(saves).toEqual([]);
  await projection.locator("select").selectOption("Day 2");
  await expect(projection).toContainText("Scout");
  await expect(projection.locator("select")).toHaveValue("Day 2");
  await expect.poll(()=>JSON.stringify(saves)).toContain("Day 2");
  // Clearing it goes back to NFLSE.
  await projection.locator("select").selectOption("");
  await expect(badge).toBeVisible();
  // "Other" opens a box to type in.
  await projection.locator("select").selectOption("Other");
  await projection.locator("input").fill("Round 4");
  await projection.locator("input").press("Tab");
  await expect(projection).toContainText("Scout");
  await expect(projection.locator("input")).toHaveValue("Round 4");
});

test("Scouting: a locked preview shows the real number of games watched, not zero",async({page})=>{
  await mockApi(page);await signIn(page);
  await page.route("**/api/scouting-sessions*",r=>r.fulfill({status:401,json:{authRequired:true}}));
  await page.route("**/api/scouting-game-counts*",r=>r.fulfill({json:{901:2}}));
  await page.goto("/scouting");
  await page.getByRole("button",{name:"WR Scouting"}).click();
  await expect(page.getByRole("button",{name:/0 Games Watched/i})).toContainText(/Watched\s*0$/i);
  await expect(page.getByText("2 games watched")).toBeVisible();
});

test("Player card: Analyst Takes shows each analyst's rank and report",async({page})=>{
  await mockApi(page);await signIn(page);
  await page.route("**/api/analyst-takes*",r=>r.fulfill({json:{position:"WR",reason:null,boardDate:"2026-12-16",reportsError:null,bigBoard:{name:"NFLSE Big Board",ranking:{overall:8,position:3,fantasy:5}},
    takes:[{key:"trevor",name:"Trevor Sikkema",outlet:"NFLSE",ranking:{overall:7,position:2,fantasy:4},report:"Made-up report for testing. He separates quickly and plays bigger than his size.",clips:[{episode:"WR scouting",date:"Jul 20, 2026",time:"1:22:04",url:"https://www.youtube.com/watch?v=test"}]},
      {key:"connor",name:"Connor Rogers",outlet:"NFLSE",ranking:null,report:null,clips:[]}]}}));
  await page.goto("/final-draft-board");
  await page.getByRole("button",{name:"Marcus Testwell"}).first().click();
  await page.locator(".profile-tabs").getByRole("button",{name:"Analyst Takes"}).click();
  const card=page.locator(".player-profile-modal");
  await expect(card.getByText("#7",{exact:true})).toBeVisible();
  await expect(card.getByText("Not ranked")).toBeVisible();
  await expect(card.getByText(/separates quickly/)).toBeVisible();
  await expect(card.getByText("No written report yet.")).toBeVisible();
  await expect(card.getByRole("link",{name:/WR scouting at 1:22:04/})).toHaveAttribute("href",/youtube/);
  if(process.env.SHOT){for(const [n,w,h] of [["d",1440,900],["m",430,932]] as const){await page.setViewportSize({width:w,height:h});await page.waitForTimeout(300);await page.screenshot({path:process.env.SHOT+n+".png"})}}
});
