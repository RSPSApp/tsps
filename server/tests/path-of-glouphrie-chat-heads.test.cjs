"use strict";

/**
 * The Path of Glouphrie: every line of its talks has the chat head the recordings give it, and no other line has one of its own.
 * The table is read from the recordings: who, words, tick in rsprox.com 2325d95e (revision 243), tick in rsprox.net 1694 (226), head in the
 * newer one that has the line, and 1694's where it had another. Those are the telepathic lines alone, four older heads for four newer.
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const HEADS = require("../plugins/quests/data/path-of-glouphrie-chatheads.json");
const RECORDED = require("./fixtures/path-of-glouphrie-recorded-heads.json");
const HEAD = { NpcDialogue: (231 << 16) | 2, PlayerDialogue: (217 << 16) | 2 }, DEFAULT_HEAD = 589;
const VILLAGE = [2541, 3168, 0], BY_TREE = [2340, 3108, 0], HOUSE = [2677, 3086, 1];
const TREE = 49598, TREE_TILE = [2338, 3110], CHIME = 28577;
const NEEDS = ["the_eyes_of_glouphrie", "waterfall_quest", "tree_gnome_village", "tree_gnome_stronghold"];

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2541, 3169], [2339, 3111], [2677, 3086]], { definitions: true }));
after(() => h.teardown());

const beside = (id) => (f) => { const now = f.player.getLocation(); return h.talk(f, h.spawn(f, id, [now.getX(), now.getY() + 1, now.getZ()])); };
const useChime = (f) => h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, itemId: CHIME, slot: 0, objectId: TREE, x: TREE_TILE[0], y: TREE_TILE[1] });
const TALKS = {
  "Bolren's first": [0, VILLAGE, beside(4963), ["Yes."]],
  "Golrie's": [4, VILLAGE, beside(892), ["I need your help with a device."]],
  "Golrie's small talk": [4, VILLAGE, beside(892), ["Found anything interesting recently?"], { "quest.the_path_of_glouphrie.golrie-greeted": true }],
  "Bolren's after the creature": [20, VILLAGE, beside(4963), []],
  "Gianne jnr.'s": [22, VILLAGE, beside(2547), ["I need your help finding a certain gnome."]],
  "Longramble's": [24, VILLAGE, beside(12466), []],
  "the tree's": [28, BY_TREE, (f) => h.clickObject(f, TREE, TREE_TILE), []],
  "the tree's thanks": [36, BY_TREE, useChime, []],
  "Hazelmere's at home": [48, HOUSE, beside(1422), []],
};

/** Plays a talk to its end and gives [who, words, head] of each spoken line. */
async function hear(t, [stage, at, start, picks, flags = {}]) {
  const f = h.actor(t, { stage, at, items: [CHIME], done: NEEDS.filter((key) => h.quest(key)), attributes: { "the-path-of-glouphrie:migration": 2, ...flags } });
  const { Skill } = h.core, sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender), heads = {}, seen = [], left = [...picks];
  for (const skill of [Skill.STRENGTH, Skill.SLAYER, Skill.THIEVING, Skill.RANGED, Skill.AGILITY]) f.player.getSkillManager().setMaxLevels(skill, 70);
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
  await start(f);
  for (let i = 0, quiet = 0; i < 400 && quiet < 30; i++) {
    const line = h.shown(f), kind = f.player.getDialogueManager().getCurrent?.()?.constructor.name;
    if (!line) { quiet++; h.tick(f); continue; }
    quiet = 0;
    if (line.who === "menu") {
      if (!left.length) break;
      await h.choose(f, left.shift());
      continue;
    }
    if (HEAD[kind]) seen.push([kind === "PlayerDialogue" ? "player" : line.who, line.text.replace(/<[^>]+>/g, ""), heads[HEAD[kind]]]);
    await h.continueLine(f);
  }
  return seen;
}

test("the data holds the recorded heads, each of them and no more", () => {
  const recorded = {};
  for (const [who, words, , , head] of RECORDED) (recorded[who] ??= {})[words] = head;
  assert.deepEqual(HEADS, recorded);
});

test("the two recordings differ in the telepathic heads alone, one for one", () => {
  const pairs = new Set(RECORDED.filter((row) => row.length === 6).map(([, , , , newer, older]) => `${older}>${newer}`));
  assert.deepEqual([...pairs].sort(), ["4587>13982", "4588>13983", "4590>13985", "579>13967"]);
});

test("every talk is sent with them, and a line without a recorded one keeps the default", async (t) => {
  const left = new Map(RECORDED.map(([who, words, , , head]) => [`${who}: ${words}`, head])), wrong = [];
  const all = new Map(left);
  for (const [name, talk] of Object.entries(TALKS)) {
    const seen = await hear(t, talk);
    assert.ok(seen.length > 1, name);
    for (const [who, words, head] of seen) {
      const key = `${who}: ${words}`;
      if (head !== (all.get(key) ?? DEFAULT_HEAD)) wrong.push([name, key, head]);
      left.delete(key);
    }
  }
  assert.deepEqual(wrong.filter(([, key]) => !SCENE_LINES.has(key)), []);
  assert.deepEqual([...left.keys()], [], "every recorded line was heard");
});
/** Of the nightmare, which shows them in the dark. */
const SCENE_LINES = new Set(["player: What's going on?", "player: Hazelmere?", "player: Help me!"]);
