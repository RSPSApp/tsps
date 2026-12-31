"use strict";

/** The Path of Glouphrie: its clicks answer from a distance, over another feature's box, and with a walk still under way. */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const x = require("./helpers/enakhras-lament-exits.cjs");

const { h, send, each } = x;
const TREE = 49598, BOWL = 49910, SEED = 28575, CHIME = 28577, STRONGROOM_KEY = 28574, SLAYER_LAMP = 28588;
const MONOLITHS = "the-path-of-glouphrie:monoliths", PUSHED = JSON.stringify([[2788, 4246], [2787, 4254], [2789, 4253], [2787, 4256], [2791, 4256]]);
const NEEDS = ["the_eyes_of_glouphrie", "waterfall_quest", "tree_gnome_village", "tree_gnome_stronghold"];

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2541, 3169], [2339, 3111], [2793, 4255], [2677, 3086], [1520, 4319]], { definitions: true }));
after(() => h.teardown());

const inventory = (option, itemId) => (f) => ({ type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(itemId), itemId, widgetId: 149 << 16, option });
const object = (id, [ox, oy]) => () => ({ type: "object_option", id, x: ox, y: oy, clickType: 1 });
const useOn = (itemId, objectId, [ox, oy]) => (f) => ({ type: "item_on_object", widgetId: 149 << 16, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), objectId, x: ox, y: oy });
const npc = (id, tile) => (f) => {
  f.npc ??= h.spawn(f, id, tile);
  return { type: "npc_option", index: f.npc.getIndex(), clickType: 1 };
};

/** `from`: tiles to click from, the furthest last. */
const CLICKS = {
  "King Bolren": { stage: 0, click: npc(4963, [2541, 3169, 0]), from: [[2541, 3167, 0], [2541, 3166, 0], [2541, 3164, 0]] },
  Golrie: { stage: 4, click: npc(892, [2541, 3169, 0]), from: [[2541, 3167, 0], [2541, 3166, 0], [2541, 3164, 0]] },
  "Gianne jnr.": { stage: 22, click: npc(2547, [2541, 3169, 0]), from: [[2541, 3167, 0], [2541, 3166, 0], [2541, 3164, 0]] },
  Longramble: { stage: 24, click: npc(12466, [2541, 3169, 0]), from: [[2541, 3167, 0], [2541, 3166, 0], [2541, 3164, 0]] },
  Hazelmere: { stage: 48, click: npc(1422, [2677, 3087, 1]), from: [[2677, 3085, 1]] },
  "the spirit tree": { stage: 28, items: [CHIME], click: object(TREE, [2338, 3110]), from: [[2342, 3109, 0], [2343, 3109, 0], [2345, 3109, 0]] },
  "the chime on the spirit tree": { stage: 36, items: [CHIME], click: useOn(CHIME, TREE, [2338, 3110]), from: [[2342, 3109, 0], [2343, 3109, 0], [2345, 3109, 0]] },
  "the singing bowl": { stage: 12, items: [SEED], click: object(BOWL, [2793, 4256]), from: [[2793, 4254, 0], [2790, 4257, 0], [2788, 4261, 0]] },
  "the seed on the bowl": { stage: 12, items: [SEED], click: useOn(SEED, BOWL, [2793, 4256]), from: [[2793, 4254, 0], [2790, 4257, 0], [2788, 4261, 0]] },
  "the strongroom's gate": { stage: 12, items: [STRONGROOM_KEY], click: object(49657, [2782, 4255]), from: [[2784, 4255, 0], [2785, 4255, 0], [2786, 4255, 0]] },
};

function actor(t, { stage, items = [] }, at) {
  const f = h.actor(t, { stage, at, items, done: NEEDS.filter((key) => h.quest(key)), attributes: { "the-path-of-glouphrie:migration": 2, [MONOLITHS]: PUSHED } });
  const { Skill } = h.core;
  for (const skill of [Skill.STRENGTH, Skill.SLAYER, Skill.THIEVING, Skill.RANGED, Skill.AGILITY]) f.player.getSkillManager().setMaxLevels(skill, 70);
  h.ticks(f, 3);
  return f;
}
const text = (f) => h.shown(f)?.text;
async function answered(f, click, not) {
  await send(f, click(f));
  for (let i = 0; i < 80 && (!h.shown(f) || text(f) === not); i++) h.tick(f);
  return text(f);
}
const OTHERS = {
  "another's message box": (f) => h.core.StatementDialogue.send(f.player, "Somebody else's box."),
  "another's talk": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.NpcDialogue(0, 1422, "Somebody else's line.", "Hazelmere", 588))),
  "another's menu": (f) => h.PM.createApi("PathOfGlouphrieClicks").sendMultiChatboxPrompt(f.player, "Somebody else's menu", "One", () => {}, "Two", () => {}),
};

for (const [name, ours] of Object.entries(CLICKS)) {
  const first = () => each((t) => answered(actor(t, ours, ours.from[0]), ours.click));

  test(`${name}: from two, three and five tiles away`, async () => {
    const line = await first();
    assert.ok(line, "it answers");
    for (const at of ours.from) await each(async (t) => {
      const f = actor(t, ours, at);
      assert.equal(await answered(f, ours.click), line, `from ${at}`);
      h.ticks(f, 6);
      assert.equal(text(f), line, `from ${at}: it stays up`);
    });
  });

  test(`${name}: over another feature's open box`, async () => {
    const line = await first();
    for (const [other, open] of Object.entries(OTHERS)) await each(async (t) => {
      const f = actor(t, ours, ours.from[0]);
      open(f);
      h.tick(f);
      const theirs = text(f);
      assert.equal(await answered(f, ours.click, theirs), line, other);
      h.ticks(f, 6);
      assert.equal(text(f), line, `${other}: it stays up`);
    });
  });

  test(`${name}: with a walk under way`, async () => {
    const line = await first();
    await each(async (t) => {
      const f = actor(t, ours, ours.from.at(-1)), [toX, toY] = ours.from[0];
      await send(f, { type: "move", worldX: toX, worldY: toY, modifierFlags: 0, run: false });
      h.tick(f);
      assert.equal(await answered(f, ours.click), line);
      h.ticks(f, 6);
      assert.equal(text(f), line, "it stays up");
    });
  });
}

test("a lamp rubbed on a walk: the question outlives the steps still to come, and its Yes. is good", () => each(async (t) => {
  const f = actor(t, { stage: 50, items: [SLAYER_LAMP] }, [2541, 3164, 0]);
  f.player.setAttribute("quest.the_path_of_glouphrie.lamps", 4);
  await send(f, { type: "move", worldX: 2541, worldY: 3168, modifierFlags: 0, run: false });
  h.tick(f);
  await send(f, inventory("Rub", SLAYER_LAMP)(f));
  const at = x.where(f);
  h.ticks(f, 5);
  assert.notDeepEqual(x.where(f), at, "steps came after the click");
  assert.match(text(f) ?? "", /^Yes\.\|No\./);
  await h.choose(f, "Yes.");
  assert.equal(f.player.getInventory().getAmount(SLAYER_LAMP), 0);
}));
