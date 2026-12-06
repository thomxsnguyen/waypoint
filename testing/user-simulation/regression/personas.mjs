import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { writeFileSync, readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const root = resolve(process.env.QA_OUTPUT || "testing/user-simulation");
const personas = [
  "first-time-tourist",
  "time-constrained-traveler",
  "spontaneous-traveler",
  "group-planner",
  "returning-user",
  "mobile-traveler",
  "frustrated-user",
];
const { mapsScript } = await import(resolve("frontend/tests/fixtures/maps.ts"));
const stamp = Date.now().toString(36);
async function simulate(index, persona) {
  const client = new Client({ name: "waypoint-simulation", version: "1" });
  const rows = [];
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [
        resolve(require.resolve("@playwright/mcp"), "../cli.js"),
        "--isolated",
        "--headless",
        "--browser",
        "chrome",
        "--output-dir",
        root + "/screenshots",
      ],
    }),
  );
  const run = async (feature, task, body, interactions = 0) => {
    const start = Date.now();
    const result = await client.callTool({
      name: "browser_run_code_unsafe",
      arguments: {
        code:
          'async page => {page.setDefaultTimeout(4500); const b=n=>page.getByRole("button",{name:n,exact:true}),l=n=>page.getByLabel(n,{exact:n==="Destination"}),link=n=>page.getByRole("link",{name:n,exact:true}); ' +
          body +
          "}",
      },
    });
    const evidence = result.content
      .map((x) => x.text || "")
      .join("")
      .split("### Ran Playwright code")[0]
      .trim();
    const completed = !result.isError && evidence.startsWith("### Result");
    rows.push({
      feature,
      task,
      status: completed ? "passed" : "blocked",
      ms: Date.now() - start,
      completedInteractions: completed ? interactions : null,
      evidence: evidence.slice(0, 1600),
    });
    console.log(persona, task, rows.at(-1).status, evidence.slice(0, 90));
    return completed;
  };
  try {
    await client.callTool({
      name: "browser_run_code_unsafe",
      arguments: {
        code:
          'async page=>{await page.context().route("https://maps.googleapis.com/maps/api/js?**",r=>r.fulfill({contentType:"application/javascript",body:' +
          JSON.stringify(mapsScript) +
          "}))}",
      },
    });
    const name = "QA " + persona + " " + stamp;
    await run(
      "F01",
      "Open protected dashboard and sign in",
      `await page.goto("http://localhost:3100/trips");await b("Sign in as traveler A").click();await page.getByRole("button",{name:/New trip/}).waitFor();return await page.title()`,
      2,
    );
    if (index === 5)
      await run(
        "F11",
        "Set mobile viewport and follow keyboard focus",
        'await page.setViewportSize({width:390,height:844});await page.keyboard.press("Tab");return await page.evaluate(()=>document.activeElement?.tagName)',
        1,
      );
    if (index === 4)
      await run(
        "F08",
        "Reopen earlier saved trip in a fresh browser session",
        `await page.locator('a[href="'+${JSON.stringify(new URL(JSON.parse(JSON.parse(readFileSync(root + "/benchmarks/first-time-tourist.json"))[1].evidence.split("\n")[1])).pathname)}+'"]').first().click();await link("Trip planner").click();await page.locator(".activity-card").nth(1).waitFor();await page.reload();await page.locator(".activity-card").nth(1).waitFor();await page.goto("http://localhost:3100/trips");return await page.title()`,
        4,
      );
    if (index === 6)
      await run(
        "F02",
        "Submit an empty trip form and recover",
        `await page.getByRole("button",{name:/New trip/}).click();await b("Create trip").click();const invalid=await page.locator("input:invalid").count();const text=await page.locator("form").innerText();await b("Cancel").click();return {invalid,text}`,
        3,
      );
    const created = await run(
      "F02",
      "Create dated trip",
      `await page.getByRole("button",{name:/New trip/}).click();await l("Trip name").fill(${JSON.stringify(name)});await l("Destination").fill("${index === 0 ? "San Diego" : "Tokyo"}");await l("Start date").fill("2026-12-08");await l("End date").fill("${index === 3 ? "2026-12-11" : "2026-12-08"}");await l("Time zone").fill("${index === 0 ? "America/Los_Angeles" : "Asia/Tokyo"}");await b("Create trip").click();await link("Trip planner").waitFor();return page.url()`,
      7,
    );
    if (!created) return;
    await run(
      "F10",
      "Navigate to Discover",
      'await link("Trip planner").click();await l("Search places").waitFor();return await page.locator("h1,h2").allTextContents()',
      1,
    );
    if (index === 6)
      await run(
        "F09",
        "Interrupt place search then retry",
        `await page.route("**/places/search**",r=>r.abort());await l("Search places").fill("museum");await page.locator(".error[role=alert]").waitFor();const alert=await page.locator(".error[role=alert]").innerText();await page.unroute("**/places/search**");await l("Search places").fill("");return alert`,
        2,
      );
    const found = await run(
      "F03",
      "Search and save available destinations",
      index === 0
        ? `const names=["Balboa Park","San Diego Zoo","La Jolla Cove","USS Midway","Old Town"];for(const name of names){await l("Search places").fill(name);await page.locator(".place-card").filter({hasText:name}).getByRole("button",{name:/Save to trip/}).click();await page.locator(".saved-card").filter({hasText:name}).waitFor()}return names`
        : `await l("Search places").fill("museum");const save=page.getByRole("button",{name:/Save to trip/});await save.first().waitFor();const cards=await page.getByRole("article").allTextContents();await save.first().click();await b("✓ Saved").first().waitFor();await save.first().click();await b("✓ Saved").nth(1).waitFor();return cards`,
      index === 0 ? 10 : 3,
    );
    if (index === 3)
      await run(
        "F03",
        "Organize 15 additional destinations over four days",
        `await link("Organizer").click();for(const city of ["Kyoto","Osaka","Nara","Kobe","Himeji","Hiroshima","Miyajima","Kanazawa","Nagano","Matsumoto","Nagoya","Hakone","Nikko","Kamakura","Yokohama"]){await l("Destination name").fill(city);await b("Add destination").click();await page.getByText(city,{exact:true}).first().waitFor()}return await page.getByText("Yokohama",{exact:true}).first().innerText()`,
        31,
      );
    if (!found) return;
    await run(
      "F05",
      index === 0 ? "Schedule five San Diego visits" : "Schedule two visits",
      `await link(${JSON.stringify(index===3?"Trip planner":"Itinerary")}).click();for(const [i,t] of ${index === 0 ? '["09:00","10:00","12:00","14:00","16:00"]' : '["09:30","12:00"]'}.entries()){await page.getByRole("button",{name:/Add activity/}).click();await page.getByLabel("Saved place").selectOption({label:${index === 0 ? '["Balboa Park","San Diego Zoo","La Jolla Cove","USS Midway","Old Town"]' : '["Tokyo National Museum","Sensō-ji"]'}[i]});await l("Start time").fill(t);await l("Duration (minutes)").fill("30");await page.getByRole("dialog").getByRole("button",{name:"Add activity"}).click();await page.getByRole("dialog").waitFor({state:"hidden"})}return await page.locator("main").innerText()`,
      index === 0 ? 26 : 11,
    );
    if (index === 3)
      await run(
        "F09",
        "Load and optimize a day with 15 visits",
        `const start=Date.now();for(let i=2;i<15;i++){await page.getByRole("button",{name:/Add activity/}).click();await page.getByLabel("Saved place").selectOption({label:i%2?"Sensō-ji":"Tokyo National Museum"});await l("Duration (minutes)").fill("15");await page.getByRole("dialog").getByRole("button",{name:"Add activity"}).click();await page.locator(".activity-card").nth(i).waitFor()}const load=Date.now();await page.reload();await page.locator(".activity-card").nth(14).waitFor();const reloadMs=Date.now()-load;await b("Optimize day").click();const request=Date.now();await b("Generate preview").click();await page.getByRole("dialog").getByText(/estimated travel saved|No improvement|maximum|limit|too many|at most|up to|feasible/i).first().waitFor({timeout:3000}).catch(()=>{});const result=await page.getByRole("dialog").innerText();await b("Cancel").click();return {visits:15,elapsedMs:Date.now()-start,reloadMs,previewMs:Date.now()-request,feedback:result.slice(-1100)}`,
        57,
      );
    if (index === 2)
      await run(
        "F05",
        "Reorder two visits",
        'await b("Move activity 2 up").click();return await page.locator(".activity-card").allTextContents()',
        1,
      );
    await run(
      "F08",
      "Reload and recover both activities",
      'await page.reload();await page.locator(".activity-card").nth(1).waitFor();return await page.locator(".activity-card").allTextContents()',
      1,
    );
    await run(
      "F04",
      "Select fixture map marker",
      'const marker=page.getByRole("button",{name:/^Map:/}).first();await marker.click();return await marker.getAttribute("aria-pressed")',
      1,
    );
    if (index === 6)
      await run(
        "F09",
        "Recover from an interrupted route preview",
        `await b("Optimize day").click();await page.route("**/optimization-preview",r=>r.abort());await b("Generate preview").click();await page.getByRole("dialog").getByRole("alert").waitFor();const error=await page.getByRole("dialog").getByRole("alert").innerText();await page.unroute("**/optimization-preview");await b("Generate preview").click();await page.getByRole("region",{name:"Schedule comparison"}).waitFor();await b("Cancel").click();return error`,
        4,
      );
    await run(
      "F06",
      "Generate comparable schedule",
      `await b("Optimize day").click();${index === 1 ? 'await page.getByRole("dialog").getByRole("checkbox").first().check();' : ""}await b("Generate preview").click();const comparison=page.getByRole("region",{name:"Schedule comparison"});await comparison.waitFor();return await comparison.innerText()`,
      index === 1 ? 3 : 2,
    );
    await run(
      "F07",
      index === 2 ? "Reject preview" : "Approve preview",
      index === 2
        ? 'await b("Cancel").click();await page.getByRole("dialog").waitFor({state:"hidden"});return await page.locator(".activity-card").allTextContents()'
        : 'await b("Apply proposed schedule").click();await page.getByText("Approved schedule saved.").waitFor();return await page.locator(".activity-card").allTextContents()',
      1,
    );
    if (index === 2)
      await run(
        "F07",
        "Regenerate after rejection and approve",
        'await b("Optimize day").click();await b("Generate preview").click();await b("Apply proposed schedule").click();await page.getByText("Approved schedule saved.").waitFor();return await page.locator(".activity-card").allTextContents()',
        3,
      );
    if (index === 0)
      await run(
        "F03",
        "Find five distinct San Diego stops",
        `await link("Discover & save").click();const seen={};for(const q of ["Balboa Park","San Diego Zoo","La Jolla Cove","USS Midway","Old Town"]){await l("Search places").fill(q);await page.waitForTimeout(700);seen[q]=await page.locator(".place-card h3").allTextContents()}if(new Set(Object.values(seen).flat()).size<5)throw Error("Fixture lacks five distinct San Diego stops: "+JSON.stringify(seen));return seen`,
        6,
      );
    if (index === 6)
      await run(
        "F09",
        "Search on a delayed connection and observe loading",
        `await link("Discover & save").click();await page.route("**/places/search**",async r=>{await new Promise(resolve=>setTimeout(resolve,1200));await r.continue()});const start=Date.now();await l("Search places").fill("museum");await page.waitForTimeout(650);const loading=await page.locator("main").innerText();await page.locator(".place-card").first().waitFor();return {elapsed:Date.now()-start,loading:loading.slice(0,700)}`,
        2,
      );
    if (index === 5)
      await run(
        "F11",
        "Check itinerary overflow at 320px",
        "await page.setViewportSize({width:320,height:720});return await page.evaluate(()=>({viewport:innerWidth,content:document.documentElement.scrollWidth}))",
      );
    if (index === 5)
      await run(
        "F11",
        "Measure touch targets and keyboard focus in itinerary",
        `await page.getByRole("link",{name:"Itinerary",exact:true}).focus();await page.keyboard.press("Tab");return await page.evaluate(()=>{const active=document.activeElement;const controls=[...document.querySelectorAll("main button, main a")].filter(el=>el.getBoundingClientRect().width>0);return {focused:active.textContent.trim(),outline:getComputedStyle(active).outline,controls:controls.length,small:controls.map(el=>({name:el.getAttribute("aria-label")||el.textContent.trim(),width:Math.round(el.getBoundingClientRect().width),height:Math.round(el.getBoundingClientRect().height)})).filter(r=>r.width<24||r.height<24)}})`,
        1,
      );
    if (index === 5)
      await run(
        "F08",
        "Refresh an unsaved activity edit",
        `const card=page.locator(".activity-card").first();await card.getByRole("button",{name:"Edit",exact:true}).click();await page.getByRole("textbox",{name:"Notes",exact:true}).fill("Unsaved draft");await page.evaluate(()=>setTimeout(()=>location.reload(),150));return "Reload requested"`,
        3,
      );
    if (index === 5) {
      const prompt = await client.callTool({
        name: "browser_handle_dialog",
        arguments: { accept: true },
      });
      await run(
        "F08",
        "Confirm reload and verify the saved activity",
        `if(${!!prompt.isError})throw Error("Browser did not present a reload warning");await page.getByRole("dialog").waitFor({state:"hidden"});const cards=page.locator(".activity-card");await cards.nth(1).waitFor();const restored=await cards.allTextContents();if(restored.some(text=>text.includes("Unsaved draft")))throw Error("Unsaved draft unexpectedly committed");return restored`,
        1,
      );
    }
    if (index === 2)
      await run(
        "F04",
        "Remove a scheduled place and verify its marker disappears",
        `await link("Discover & save").click();await page.locator(".saved-card").filter({hasText:"Sensō-ji"}).getByRole("button",{name:"Remove"}).click();await b("Remove place").click();await page.locator(".saved-card").filter({hasText:"Sensō-ji"}).waitFor({state:"hidden"});await link("Itinerary").click();await page.getByRole("button",{name:/^Map: Tokyo National Museum/}).waitFor();const markers=await page.getByRole("button",{name:/^Map:/}).count();const activities=await page.locator(".activity-card").count();if(markers!==1||activities!==1)throw Error("Unexpected remaining markers or visits");return {markers,activities}`,
        4,
      );
    if (index === 4)
      await run(
        "F02",
        "Rename a trip and find it on the dashboard",
        `await b("Edit trip").click();await l("Trip name").fill(${JSON.stringify(name + " revised")});await b("Save trip").click();await page.getByRole("heading",{name:${JSON.stringify(name + " revised")}}).waitFor();await page.getByRole("link",{name:/All trips/}).click();await page.getByRole("heading",{name:${JSON.stringify(name + " revised")}}).waitFor();return await page.getByRole("heading").count()`,
        4,
      );
  } finally {
    await client.callTool({
      name: "browser_take_screenshot",
      arguments: {
        filename: root + "/screenshots/" + persona + ".png",
        type: "png",
      },
    });
    writeFileSync(
      root + "/benchmarks/" + persona + ".json",
      JSON.stringify(rows, null, 2) + "\n",
    );
    await client.close();
  }
}

if (process.argv[2])
  await simulate(Number(process.argv[2]), personas[Number(process.argv[2])]);
else {
  // The personas share one synthetic account. Give its request quota a fresh
  // minute before starting the next workload, as a real traveler would.
  for (const [index, persona] of personas.entries()) {
    if (index) await new Promise((resolve) => setTimeout(resolve, 61000));
    await simulate(index, persona);
  }
}
