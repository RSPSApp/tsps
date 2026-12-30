// Run after `yarn build`: node --test tests/death-plateau-postquest.test.cjs
// Death Plateau: after the quest, Breoca and Ceolburg give their relieved random talks
// (Transcript:Breoca / Transcript:Ceolburg, "standard-dialogue-after-completing-death-plateau")
// instead of the troll-panic set. Before completion they still play the panic set (control).
// Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "death_plateau";

const BREOCA = 4107, CEOLBURG = 4111, STAGE_STARTED = 10, STAGE_COMPLETE = 80;
const POST = [
  "I heard about what you did, thank you!",
  "The White Knights are still going to take over.",
  "I hear the Imperial Guard are preparing an attack!",
  "Thank you so much!",
  "Surely we are safe now!",
];
const PRE = [
  "Let me at 'em!",
  "Trolls? Schmolls!",
  "The trolls are coming!",
  "The trolls took my baby son!",
  "Welcome to Burthorpe!",
  "Trolls!",
  "Hello stranger.",
  "Go away!",
  "Run!",
  "The Imperial Guard can no longer protect us!",
  "The White Knights will soon have control!",
];

before(() => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

async function firstNpcLine(t, npcId, stage) {
  const f = h.actor(t, { at: [3222, 3218, 0], stage });
  const npc = h.spawn(f, npcId, [3223, 3218, 0]);
  const lines = await h.converse(f, () => h.talk(f, npc));
  return lines.find((line) => !line.startsWith("PLAYER:") && !line.startsWith("MENU["));
}

test("post-quest Breoca and Ceolburg give the relieved talks", async (t) => {
  for (const id of [BREOCA, CEOLBURG]) {
    const line = await firstNpcLine(t, id, STAGE_COMPLETE);
    assert.ok(line && POST.some((post) => line.includes(post)), `${id}: ${line}`);
  }
});

test("control: before completion they still give the troll-panic talks, not the relieved set", async (t) => {
  for (const id of [BREOCA, CEOLBURG]) {
    const line = await firstNpcLine(t, id, STAGE_STARTED);
    assert.ok(line && PRE.some((pre) => line.includes(pre)) && !POST.some((post) => line.includes(post)), `${id}: ${line}`);
  }
});
