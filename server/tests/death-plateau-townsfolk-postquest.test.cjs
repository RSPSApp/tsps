// Run after `yarn build`: node --test tests/death-plateau-townsfolk-postquest.test.cjs
// Death Plateau: after the quest, the other Burthorpe townsfolk (Hild, Hygd, Ocga, Penda)
// give the same relieved random talks as Breoca and Ceolburg (Transcript:<name>,
// "standard-dialogue-after-completing-death-plateau") instead of the troll-panic/generic
// set. Before completion they still play the panic set (control at the started stage).
// Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "death_plateau";

const TOWNSFOLK = [4112, 4110, 4108, 4109], STAGE_STARTED = 10, STAGE_COMPLETE = 80;
const POST = [
  "I heard about what you did, thank you!",
  "The White Knights are still going to take over.",
  "I hear the Imperial Guard are preparing an attack!",
  "Thank you so much!",
  "Surely we are safe now!",
];
before(() => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

async function firstNpcLine(t, npcId, stage) {
  const f = h.actor(t, { at: [3222, 3218, 0], stage });
  const npc = h.spawn(f, npcId, [3223, 3218, 0]);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), npcId);
  const lines = await h.converse(f, () => h.talk(f, npc));
  return lines.find((line) => !line.startsWith("PLAYER:") && !line.startsWith("MENU["));
}

test("post-quest townsfolk give the relieved talks", async (t) => {
  for (const id of TOWNSFOLK) {
    const line = await firstNpcLine(t, id, STAGE_COMPLETE);
    assert.ok(POST.some((text) => line?.includes(text)), `${id}: ${line}`);
  }
});

test("control: before completion the townsfolk still play the panic set", async (t) => {
  for (const id of TOWNSFOLK) {
    const line = await firstNpcLine(t, id, STAGE_STARTED);
    assert.ok(line && !POST.some((text) => line.includes(text)), `${id}: ${line}`);
  }
});
