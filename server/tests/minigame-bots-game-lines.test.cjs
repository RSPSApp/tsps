// What the minigame bots (plugins/bots/bot-scripts/minigames) read in the chat, they read of the game's own lines: anyone near by can type the
// same words, and a bot that takes those for the game's stops, leaves or counts a round that was never played. Run after `yarn build`.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { scenario } = require("./helpers/scenario.cjs");
const { told } = require("../plugins/bots/bot-scripts/minigames/Rounds.BotScripts");

const SCRIPTS = path.join(__dirname, "../plugins/bots/bot-scripts/minigames");
const WINTERTODT_CAMP = [1631, 3958];
const STRANGER = 1999;

test("the game's lines: its messages and what an NPC says, and nothing a player types", async (t) => {
  const s = await scenario(t, { at: [3222, 3218], seed: 1 });
  const { sdk } = s;
  sdk.client.read.getChat(); // its client is there from here on
  s.player.getPacketSender().sendMessage("The portal has fallen.");
  for (let n = 0; n < 5; n++) s.player.getPacketSender().sendPublicChat("The portal has fallen!", "Stranger", STRANGER);
  await s.ticks(1);
  assert.ok(sdk.client.read.getChat({ types: ["public"] }).some(({ text }) => text === "The portal has fallen!"), "the player hears the stranger");
  assert.deepEqual(told(sdk, 1).map(({ text }) => text), ["The portal has fallen."], "however much is typed after it");
});

test("the Wintertodt: a stranger who types what ends a round ends none", async (t) => {
  const s = await scenario(t, { at: WINTERTODT_CAMP, seed: 1 });
  s.deploy("wintertodt");
  const line = "Your subdued Wintertodt count is: 5.";
  const run = await s.runScript("wintertodt", { rounds: 1 }, { maxTicks: 20, until: () => {
    s.player.getPacketSender().sendPublicChat(line, "Stranger", STRANGER);
    return false;
  } });
  assert.ok(s.sdk.client.read.getChat({ types: ["public"] }).some(({ text }) => text === line), `the player hears it: ${run.status} after ${run.ticks} ticks ${run.error ?? ""}`);
  assert.deepEqual(run.logs.filter((entry) => entry.startsWith("Round")), []);
});

test("every script of theirs that reads the chat says whose lines", () => {
  const open = fs.readdirSync(SCRIPTS).filter((file) => file.endsWith(".js")).flatMap((file) => fs.readFileSync(path.join(SCRIPTS, file), "utf8").split("\n")
    .filter((line) => line.includes("getChat(") && !/getChat\(\{ types: \[/.test(line)).map((line) => `${file}: ${line.trim()}`));
  assert.deepEqual(open, []);
});
