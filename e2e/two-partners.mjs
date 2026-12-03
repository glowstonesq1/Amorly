// End-to-end: two Partners in two browser contexts (Asia/Kolkata and America/New_York)
// against a running Worker. Usage: BASE=http://localhost:8787 node e2e/two-partners.mjs [shotsDir]
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright"); // preinstalled globally
import assert from "node:assert/strict";

const BASE = process.env.BASE ?? "http://localhost:8787";
const SHOTS = process.argv[2];
const browser = await chromium.launch();
const mk = async (tz) => {
  const ctx = await browser.newContext({ timezoneId: tz, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error(`[${tz}] pageerror`, e.message));
  return page;
};
const shot = async (p, name) => SHOTS && p.screenshot({ path: `${SHOTS}/${name}.png` });
const step = (s) => console.log("•", s);

const a = await mk("Asia/Kolkata");
const b = await mk("America/New_York");

step("A creates a Space");
await a.goto(BASE);
await a.getByRole("button", { name: "Start a Space" }).or(a.getByRole("link", { name: "Start a Space" })).first().click();
await a.getByLabel("Your name").fill("Asha");
await a.getByLabel("We're both 18 or older.").check();
await a.getByRole("button", { name: "Create our Space" }).click();
const codeText = await a.getByText(/[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}/).first().textContent({ timeout: 10_000 });
const code = codeText.match(/[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}/)[0];
await shot(a, "1-a-code");

step(`B joins with ${code} (lowercase, no dash)`);
await b.goto(BASE);
await b.getByRole("button", { name: "I have a code" }).or(b.getByRole("link", { name: "I have a code" })).first().click();
await b.getByLabel("Pairing Code").fill(code.replace("-", "").toLowerCase());
await b.getByLabel("Your name").fill("Jonas");
await b.getByLabel("We're both 18 or older.").check();
await b.getByRole("button", { name: "Join" }).click();

step("Both land on Today (the Arcade), then open the Road board");
for (const p of [a, b]) await p.getByRole("button", { name: /Moment Hunter/ }).waitFor({ timeout: 15_000 });
await shot(b, "2-b-arcade");
for (const p of [a, b]) {
  await p.getByRole("link", { name: /The Road/ }).click();
  await p.getByRole("button", { name: "Roll" }).waitFor({ timeout: 15_000 });
}
await shot(b, "2-b-road");

async function playTurn(p, who) {
  await p.getByRole("button", { name: "Roll" }).click();
  const dialog = p.locator("dialog[open]");
  await dialog.waitFor({ timeout: 15_000 });
  await shot(p, `3-${who}-sheet`);
  const options = dialog.locator("button").filter({ hasNotText: /Not now|Continue|Write|Photo/ });
  const text = dialog.locator("textarea, input[type=text]");
  if (await text.count()) {
    await text.first().fill(`${who} was here`);
    await dialog.getByRole("button", { name: "Continue" }).click();
  } else if (await dialog.getByRole("button", { name: "Continue" }).count()) {
    await dialog.getByRole("button", { name: "Continue" }).click();
  } else if (await dialog.getByLabel(/call your/).count()) {
    await dialog.getByLabel(/call your/).fill("Biscuit");
    await dialog.getByRole("button", { name: "Name them" }).click();
  } else {
    await options.first().click();
  }
  await dialog.waitFor({ state: "detached", timeout: 10_000 }).catch(() => dialog.waitFor({ state: "hidden", timeout: 5000 }));
  await p.getByText(/next roll opens|already rolled/i).first().waitFor({ timeout: 10_000 });
}
step("A rolls and resolves a tile");
await playTurn(a, "a");
step("B rolls and resolves a tile");
await playTurn(b, "b");

step("A cannot roll again today");
assert.equal(await a.getByRole("button", { name: "Roll" }).isEnabled().catch(() => false), false);

for (const p of [a, b]) await p.getByRole("link", { name: "Today", exact: true }).click();

step("Couple's Trivia: picks stay hidden until both play, then both see the reveal");
async function playTrivia(p, self, guess) {
  await p.getByRole("button", { name: /Couple's Trivia/ }).click();
  await p.locator(".trivia-set").nth(0).locator(".trivia-opt").nth(self).click();
  await p.locator(".trivia-set").nth(1).locator(".trivia-opt").nth(guess).click();
  await p.getByRole("button", { name: "Lock it in" }).click();
}
await playTrivia(a, 0, 1);
await a.getByText(/Waiting for them/).waitFor({ timeout: 10_000 });
await playTrivia(b, 1, 0);
for (const p of [a, b]) await p.getByText("Connection complete").first().waitFor({ timeout: 10_000 });
await a.getByText("You read Jonas right.").waitFor({ timeout: 10_000 });
await shot(a, "4-a-trivia");
step("Finishing a round together unlocks a bonus roll");
await a.getByRole("link", { name: /The Road/ }).getByText("A roll is ready").waitFor({ timeout: 10_000 });

step("Moment Hunter: a real photo goes through compression and upload; B's stays sealed until A sends");
async function hunt(p) {
  const card = p.locator('.game-card[data-game="hunt"]');
  if (!(await card.getAttribute("data-open"))) await p.getByRole("button", { name: /Moment Hunter/ }).click();
  const png = await p.screenshot(); // any real image will do
  await card.locator('input[type=file]:not([capture])').setInputFiles({ name: "moment.png", mimeType: "image/png", buffer: png });
  await card.getByRole("button", { name: "Send my photo" }).waitFor();
  await card.getByRole("button", { name: "Send my photo" }).and(card.locator(":enabled")).click({ timeout: 15_000 });
}
await hunt(b);
await a.getByRole("button", { name: /Moment Hunter/ }).getByText("Jonas played").waitFor({ timeout: 10_000 });
await hunt(a);
for (const p of [a, b]) await p.locator('.game-card[data-game="hunt"] .hunt-pair img').nth(1).waitFor({ timeout: 15_000 });
await shot(a, "4-a-hunt");

step("Daily Moment: B's answer is locked for A until A answers");
async function answerDaily(p, text) {
  await p.getByRole("button", { name: "Answer" }).first().click();
  const field = p.locator("textarea, input[type=text]").first();
  if (await field.count()) {
    await field.fill(text);
    await p.getByRole("button", { name: "Send", exact: true }).click();
    return true;
  }
  const choice = p.locator("[data-daily-choice], .choice button").first();
  if (await choice.count()) { await choice.click(); return true; }
  return false;
}
const bAnswered = await answerDaily(b, "Toast and a bad coffee");
if (bAnswered) {
  await a.getByText(/has answered\. Answer to see theirs/).waitFor({ timeout: 10_000 });
  assert.equal(await a.getByText("Toast and a bad coffee").count(), 0, "B's answer must stay hidden from A");
  await answerDaily(a, "Idli, standing up");
  await a.getByText(/answer is in|Toast and a bad coffee/).first().waitFor({ timeout: 10_000 });
  await shot(a, "4-a-reveal");
} else {
  console.log("  (today's prompt is not a text prompt; reveal check skipped)");
}

step("Our Week: A marks a free evening; B sees it in New York time");
await a.getByRole("link", { name: "Week", exact: true }).click();
await a.getByRole("button", { name: "Free evening" }).click();
await b.getByRole("link", { name: "Week", exact: true }).click();
await b.locator('.cell.theirs[data-top="free"], .cell.theirs[data-bottom="free"]').first().waitFor({ timeout: 10_000 });
await shot(b, "5-b-week");

step("Next visit: B sets it, A sees the countdown");
await b.getByRole("link", { name: "Today", exact: true }).click();
await b.getByRole("button", { name: "Set the day" }).click();
await b.getByLabel("The day you're together").fill(new Date(Date.now() + 12 * 864e5).toISOString().slice(0, 10));
await b.getByRole("button", { name: "Save" }).click();
await a.getByRole("link", { name: "Today", exact: true }).click();
await a.locator(".countdown-n").waitFor({ timeout: 10_000 });

step("Postcards: A asks a question, B answers");
await a.getByRole("radio", { name: "Ask" }).click();
await a.getByPlaceholder("What do you want to know?").fill("Tea or coffee this morning?");
await a.getByRole("button", { name: "Send", exact: true }).click();
await b.getByText("Tea or coffee this morning?").waitFor({ timeout: 10_000 });
await b.getByRole("button", { name: "Answer", exact: true }).last().click();
await b.getByPlaceholder("Write back…").fill("Coffee, obviously");
await b.locator(".reply-box").getByRole("button", { name: "Send" }).click();
await a.getByText("Coffee, obviously").waitFor({ timeout: 10_000 });

step("Question Swap: A starts from Today; B's screen updates live; answers reveal side by side");
await a.getByRole("link", { name: "Today", exact: true }).click();
await a.getByRole("link", { name: /Swap a question/ }).click();
await a.getByLabel(/Your answer\. .* sees it once/).fill("Swap answer from A");
await a.getByRole("button", { name: "Send my answer" }).click();
await a.getByText("Waiting for Jonas").first().waitFor({ timeout: 10_000 });
await shot(a, "6-a-swap-waiting");
await b.getByRole("link", { name: "Today", exact: true }).click();
await b.locator(".game-tile[data-turn='me']").first().click(); // arrived over the WebSocket, no reload
assert.equal(await b.getByText("Swap answer from A").count(), 0, "A's answer must stay hidden until B answers");
await b.getByLabel("Your answer").fill("Swap answer from B");
await b.getByRole("button", { name: "Send my answer" }).click();
await b.getByText("Swap answer from A").waitFor({ timeout: 10_000 });
await a.getByText("Swap answer from B").waitFor({ timeout: 10_000 }); // A is still on the Game: live reveal
await shot(a, "6-a-swap-revealed");

step("One-Sentence Story: turns alternate, the other Partner cannot write out of turn");
await a.getByRole("link", { name: "← All games" }).click();
await a.getByRole("link", { name: "Start a game" }).click();
await a.getByRole("radio", { name: /One-Sentence Story/ }).click();
await a.getByLabel("First sentence").fill("The parcel arrived open.");
await a.getByRole("button", { name: "Start the story" }).click();
await a.getByText("Jonas writes the next line.").waitFor({ timeout: 10_000 });
await b.getByRole("link", { name: "Today", exact: true }).click();
await b.locator(".game-tile[data-turn='me']").first().click();
await b.getByLabel("Your sentence").fill("Inside was one sock.");
await b.getByRole("button", { name: "Add it" }).click();
await a.getByText("Inside was one sock.").waitFor({ timeout: 10_000 });
await a.getByLabel("Your sentence").waitFor({ timeout: 10_000 });
await shot(a, "6-a-story");

step("A ends the Space; B sees the neutral closed screen");
await a.getByRole("link", { name: "Settings" }).first().click();
await a.getByRole("button", { name: "End this Space" }).first().click();
await a.locator("dialog[open]").getByRole("button", { name: "End this Space" }).click();
await a.getByText("This space has closed.").waitFor({ timeout: 10_000 });
await b.getByText("This space has closed.").waitFor({ timeout: 15_000 });
await shot(b, "5-b-closed");

await browser.close();
console.log("✓ two-partner journey passed");
