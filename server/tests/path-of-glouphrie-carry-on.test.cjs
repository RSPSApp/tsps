"use strict";

/**
 * The Path of Glouphrie: a talk that is broken off on any of its lines, or in the fade before the first, leaves no dead end. The same click
 * again plays it to its end, with no relog. Real packets and every plugin.
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const x = require("./helpers/enakhras-lament-exits.cjs");

const { h, each } = x;
const TREE = 49598, CHIME = 28577, CUTSCENE = 542;
const BY_NPC = [2541, 3168, 0], BY_TREE = [2340, 3109, 0], BY_DOOR = [1520, 4319, 1];
const NEEDS = ["the_eyes_of_glouphrie", "waterfall_quest", "tree_gnome_village", "tree_gnome_stronghold"];

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2541, 3169], [2339, 3111], [1520, 4319], [1392, 4383], [2677, 3086]], { definitions: true }));
after(() => h.teardown());

const talkTo = (id) => async (f) => {
  const [px, py, pz] = x.where(f);
  f.talkers ??= new Map();
  if (!f.talkers.has(id)) f.talkers.set(id, h.spawn(f, id, [px, py + 1, pz]));
  await h.talk(f, f.talkers.get(id));
};
const tree = (f) => h.clickObject(f, TREE, [2338, 3110]);
const chime = (f) => h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, itemId: CHIME, slot: f.player.getInventory().getSlotForItemId(CHIME), objectId: TREE, x: 2338, y: 3110 });
const door = (f) => h.dispatch(f, { type: "object_option", id: 49909, x: 1521, y: 4319, clickType: 1 });

const TALKS = {
  "Bolren's offer": { at: BY_NPC, stage: 0, start: () => talkTo(4963), ends: 4 },
  "Golrie on the storeroom": { at: BY_NPC, stage: 4, start: () => talkTo(892), ends: 6 },
  "Bolren on Longramble": { at: BY_NPC, stage: 20, start: () => talkTo(4963), ends: 22 },
  "Gianne jnr. on Longramble": { at: BY_NPC, stage: 22, start: () => talkTo(2547), ends: 24 },
  "Longramble on the outlet": { at: BY_NPC, stage: 24, start: () => talkTo(12466), ends: 28 },
  "the tree and Hazelmere": { at: BY_TREE, stage: 28, items: [CHIME], start: () => tree, ends: 36 },
  // Healed at 38: the tree itself, clicked, then gives the thanks that were missed.
  "the chime and the tree's thanks": { at: BY_TREE, stage: 36, items: [CHIME], start: (stage) => (stage >= 38 ? tree : chime), ends: 40 },
  // At home with Hazelmere at 48: he has the rest of it.
  "the ending": { at: [2677, 3086, 1], stage: 48, start: () => talkTo(1422), ends: 50 },
};
const BREAKS = {
  Escape: (f) => f.connection.dispatch([{ type: "interface_close" }]),
  "another's box": (f) => h.core.StatementDialogue.send(f.player, "Somebody else's box."),
  "a bank": (f) => f.player.getBank(0).open(),
};

async function answer(f) {
  const shown = h.shown(f);
  if (shown?.who !== "menu") return h.continueLine(f);
  const options = shown.text.split("|");
  return h.choose(f, options.find((option) => /^Yes\.|a device\.|a certain gnome\./.test(option)) ?? options[0]);
}
/** Goes on until nothing has been up for a while. Returns how many times it went on; stops short after `limit`. */
async function play(f, limit = Infinity) {
  let count = 0;
  for (let i = 0, quiet = 0; i < 400 && quiet < 45 && count < limit; i++) {
    if (!h.shown(f)) { quiet++; h.tick(f); continue; }
    quiet = 0;
    count++;
    await answer(f);
  }
  return count;
}
async function start(t, talk) {
  const f = h.actor(t, { at: talk.at, stage: talk.stage, items: talk.items ?? [], done: NEEDS.filter((key) => h.quest(key)), attributes: { "the-path-of-glouphrie:migration": 2 } });
  const { Skill } = h.core;
  for (const skill of [Skill.STRENGTH, Skill.SLAYER, Skill.THIEVING, Skill.RANGED, Skill.AGILITY]) f.player.getSkillManager().setMaxLevels(skill, 70);
  h.ticks(f, 3);
  await talk.start(talk.stage)(f);
  return f;
}
/** Whatever broke it off is put away as a player would, and nothing holds them. */
async function putAway(f, what) {
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 25);
  assert.equal(h.shown(f), null, `${what}: nothing is up`);
  assert.deepEqual([f.player.getMovementQueue().isMovementBlocked(), f.player.getPacketSender().getVarbit(CUTSCENE)], [false, 0], `${what}: free`);
}
async function again(f, talk, what) {
  for (let tries = 0; tries < 3 && h.stage(f) < talk.ends; tries++) {
    await talk.start(h.stage(f))(f);
    await play(f);
  }
  assert.equal(h.stage(f), talk.ends, `${what}: carried on to its end`);
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: broken off on any line, it can be had again to its end`, async () => {
    let lines = 0;
    await each(async (t) => {
      const f = await start(t, talk);
      lines = await play(f);
      assert.equal(h.stage(f), talk.ends, "whole, at the first go");
    });
    for (const [way, leave] of Object.entries(BREAKS)) for (let line = 0; line < lines; line++) await each(async (t) => {
      const what = `${way} after ${line} of ${lines}`, f = await start(t, talk);
      assert.equal(await play(f, line), line, what);
      await leave(f);
      h.ticks(f, 2);
      await putAway(f, what);
      await again(f, talk, what);
    });
  });
}

test("a bank or Escape in the fade before the ending's first line still lets the player finish", async () => {
  for (const way of ["Escape", "a bank"]) for (const wait of [0, 1, 3]) await each(async (t) => {
    const talk = { at: BY_DOOR, stage: 46, start: () => door, ends: 50 }, what = `${way}, ${wait} ticks into it`, f = await start(t, talk);
    h.ticks(f, wait);
    await BREAKS[way](f);
    h.ticks(f, 2);
    // The rescue is held on main. It continues even through Escape.
    await f.connection.dispatch([{ type: "interface_close" }]);
    await play(f);
    if (h.stage(f) === 48) await again(f, TALKS["the ending"], what);
    else if (h.stage(f) === 46) await again(f, talk, what);
    assert.equal(h.stage(f), 50);
  });
});
