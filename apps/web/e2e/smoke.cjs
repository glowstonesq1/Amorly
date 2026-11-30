// Playwright smoke against `vite preview` of a VITE_MOCK=1 build. Run: pnpm build:mock && pnpm smoke
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const path = require("node:path");
const assert = require("node:assert/strict");

const PORT = 4179;
const SHOTS = process.env.SHOTS_DIR || "/tmp/claude-0/-home-user-Amorly/9c93a0c8-d73a-517f-89da-02db91356773/scratchpad/shots";
const root = path.join(__dirname, "..");

async function waitFor(url) {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("preview did not start");
}

const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 0.5);

(async () => {
  const server = spawn("node", [path.join(root, "node_modules/vite/bin/vite.js"), "preview", "--outDir", "dist-mock", "--port", String(PORT), "--strictPort"], { cwd: root, stdio: "ignore" });
  const base = `http://localhost:${PORT}`;
  const browser = await chromium.launch();
  try {
    await waitFor(base);
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));

    // 1. landing
    await page.goto(base);
    await page.getByRole("heading", { level: 1 }).waitFor();
    assert.match(await page.locator("h1").innerText(), /small place/i);
    await page.getByRole("button", { name: "Start a Space" }).waitFor();
    await page.getByRole("button", { name: "I have a code" }).waitFor();
    assert(await noHScroll(page), "landing scrolls horizontally at 360px");
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/landing-360.png` });

    // 2. create flow shows a code
    await page.getByRole("button", { name: "Start a Space" }).click();
    await page.getByLabel("Your name").fill("Asha");
    await page.getByRole("checkbox").check();
    await page.screenshot({ path: `${SHOTS}/create-360.png`, fullPage: true });
    await page.getByRole("button", { name: "Create our Space" }).click();
    const code = page.locator(".code");
    await code.waitFor();
    assert.match(await code.innerText(), /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert(await noHScroll(page), "pairing screen scrolls horizontally");
    await page.screenshot({ path: `${SHOTS}/pairing-360.png` });

    // 3. partner joins (dev bar), road renders with no horizontal scroll
    await page.locator(".devbar summary").click();
    await page.getByRole("button", { name: "Partner joins" }).click();
    await page.locator(".board").waitFor();
    assert.equal(await page.locator(".tile").count(), 60);
    assert(await noHScroll(page), "road scrolls horizontally at 360px");
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator(".devbar summary").click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/road-360.png` });

    // 4. roll: die tumbles, token walks, a tile sheet opens
    await page.getByRole("button", { name: "Roll", exact: true }).click();
    await page.locator("dialog.sheet[open]").waitFor({ timeout: 8000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/sheet-360.png` });
    assert(await noHScroll(page), "sheet scrolls horizontally");

    // 4b. other routes render without errors
    await page.keyboard.press("Escape");
    for (const [name, re] of [["Our Story", /Our Story/], ["Settings", /Settings/]]) {
      await page.getByRole("link", { name }).click();
      await page.getByRole("heading", { level: 1, name: re }).waitFor();
      assert(await noHScroll(page), name + " scrolls horizontally");
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/${name.toLowerCase().replace(" ", "-")}-360.png`, fullPage: true });
    }
    await page.goto(base + "/keepsake");
    await page.getByRole("button", { name: "Save as PDF" }).waitFor();

    // 5. desktop
    const wide = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const p2 = await wide.newPage();
    await p2.goto(base);
    await p2.getByRole("button", { name: "Start a Space" }).click();
    await p2.getByLabel("Your name").fill("Asha");
    await p2.getByRole("checkbox").check();
    await p2.getByRole("button", { name: "Create our Space" }).click();
    await p2.locator(".code").waitFor();
    await p2.locator(".devbar summary").click();
    await p2.getByRole("button", { name: "Partner joins" }).click();
    await p2.locator(".board").waitFor();
    await p2.evaluate(() => window.scrollTo(0, 0));
    await p2.locator(".devbar summary").click();
    await p2.waitForTimeout(500);
    await p2.screenshot({ path: `${SHOTS}/road-1280.png` });
    assert(await noHScroll(p2), "road scrolls horizontally at 1280px");

    assert.deepEqual(errors, [], "page errors: " + errors.join("\n"));
    console.log("smoke ok");
  } finally {
    await browser.close();
    server.kill();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
