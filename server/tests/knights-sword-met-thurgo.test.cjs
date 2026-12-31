// Run after `yarn build`: node --test tests/knights-sword-met-thurgo.test.cjs
// Starting The Knight's Sword after The Giant Dwarf is complete skips Reldo: he is
// already known to the Imcando dwarves. The check must use Giant Dwarf's registered
// quest key and work without the pie flag (Wiki: The Knight's Sword); real dispatch
// via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const TILE = [3222, 3218, 0];
before(() => h.setup([TILE], { definitions: true }));
after(() => h.teardown());

const PICKS = [
  "And how is life as a squire?",
  "Do you know where you lost it?",
  "Well, do you know the VAGUE AREA you lost it?",
  "I can make a new sword if you like...",
  "So would these dwarves make another one?",
  "Yes.",
];
const FIND_RELDO = 1;
const FIND_IMCANDO_DWARF = 2;

async function startQuest(t, opts) {
  const f = h.actor(t, { at: [TILE[0], TILE[1] - 1, 0], stage: 0, ...opts });
  const npc = h.spawn(f, h.core.NpcIdentifiers.SQUIRE_14, TILE);
  const lines = await h.converse(f, () => h.talk(f, npc), PICKS);
  return { f, lines };
}

test("Giant Dwarf complete, no pie flag: starting skips Reldo", async (t) => {
  // Pie cleared: completing Giant Dwarf in the harness sets it, which would mask a wrong quest key.
  const { f } = await startQuest(t, {
    done: ["giant_dwarf"],
    attributes: { "quest.giant_dwarf.pie": 0 },
  });
  assert.equal(f.player.getAttribute("quest.the_knights_sword.stage"), FIND_IMCANDO_DWARF);
});

const THURGO = 4733;
const GAVE_PIE_STAGE = 3;

async function talkThurgo(t, { gdStage, axe, repaired }) {
  const f = h.actor(t, {
    at: [TILE[0], TILE[1] - 1, 0], stage: 0,
    attributes: {
      "quest.the_knights_sword.stage": GAVE_PIE_STAGE,
      "quest.giant_dwarf.stage": gdStage,
      "quest.giant_dwarf.pie": 0,
      ...(repaired ? { "quest.giant_dwarf.axe-repaired": true } : {}),
    },
  });
  const npc = h.spawn(f, THURGO, TILE);
  if (axe) f.player.getInventory().add(new h.core.Item(axe, 1), false);
  return h.converse(f, () => h.talk(f, npc));
}

test("Giant Dwarf active but axe fully restored: the sword request resumes", async (t) => {
  const lines = await talkThurgo(t, { gdStage: 20, axe: 5059, repaired: true });
  assert.ok(lines.some((line) => line.includes("THAT was good pie")), JSON.stringify(lines));
});

test("Giant Dwarf active with the rusty axe: Thurgo is yielded to the repair talk", async (t) => {
  const lines = await talkThurgo(t, { gdStage: 20, axe: 5056, repaired: false });
  assert.ok(!lines.some((line) => line.includes("THAT was good pie")), JSON.stringify(lines));
});

test("restored axe owned on the ground: the sword request still resumes", async (t) => {
  const f = h.actor(t, {
    at: [TILE[0], TILE[1] - 1, 0], stage: 0,
    attributes: {
      "quest.the_knights_sword.stage": GAVE_PIE_STAGE,
      "quest.giant_dwarf.stage": 20,
      "quest.giant_dwarf.pie": 0,
      "quest.giant_dwarf.axe-repaired": true,
    },
  });
  const npc = h.spawn(f, THURGO, TILE);
  f.player.getInventory().add(new h.core.Item(5059, 1), false);
  await h.dispatch(f, { type: "inventory_action", widgetId: 149 << 16, itemId: 5059, slot: f.player.getInventory().getSlotForItemId(5059), option: "Drop", optionIndex: 5 });
  assert.equal(h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((g) => g.getItem().getId() === 5059).length, 1, "axe owned on the ground");
  const lines = await h.converse(f, () => h.talk(f, npc));
  assert.ok(lines.some((line) => line.includes("THAT was good pie")), JSON.stringify(lines));
});

test("control: Giant Dwarf not done sends the player to Reldo", async (t) => {
  const { f } = await startQuest(t, {});
  assert.equal(f.player.getAttribute("quest.the_knights_sword.stage"), FIND_RELDO);
});
