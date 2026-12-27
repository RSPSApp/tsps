"use strict";

/** The Path of Glouphrie: the talks move the quest on with the line that does it on live (rsprox 1694 ticks 2825, 2919, 3441, 3521). */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const BOLREN = 4963, GOLRIE = 892, GIANNE = 2547;
const DEVICE = "I need your help with a device.", GNOME = "I need your help finding a certain gnome.";
const NEEDS = ["the_eyes_of_glouphrie", "waterfall_quest", "tree_gnome_village", "tree_gnome_stronghold"];

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2541, 3169]], { definitions: true }));
after(() => h.teardown());

const beside = (t, stage) => {
  const f = h.actor(t, { stage, at: [2541, 3168, 0], done: NEEDS.filter((key) => h.quest(key)) });
  const { Skill } = h.core;
  for (const skill of [Skill.STRENGTH, Skill.SLAYER, Skill.THIEVING, Skill.RANGED, Skill.AGILITY]) f.player.getSkillManager().setMaxLevels(skill, 70);
  return f;
};

/** Continues the talk until `line` is up, and gives the stage under each line on the way, last one first. */
async function until(f, npcId, line, picks = []) {
  const stages = [];
  await h.talk(f, h.spawn(f, npcId, [2541, 3169, 0]));
  for (let i = 0; i < 90; i++) {
    const shown = h.shown(f);
    if (!shown) { h.tick(f); continue; }
    stages.unshift(h.stage(f));
    if (shown.text.startsWith(line)) return stages;
    if (shown.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  return assert.fail(`never said "${line}": ${JSON.stringify(f.said.slice(-4))}`);
}

for (const [name, npc, from, to, line, picks] of [
  ["Bolren's first talk sends the player to Golrie", BOLREN, 0, 4, "It sounds like I need to pay Golrie a visit.", ["Yes."]],
  ["Golrie's first talk opens the storeroom", GOLRIE, 4, 6, "Have a look in the other chamber", [DEVICE]],
  ["Bolren sends the player to Gianne jnr.", BOLREN, 20, 22, "You'll find Aluft Gianne jnr.", []],
  ["Gianne jnr. sends the player to Longramble", GIANNE, 22, 24, "Oh, if you do find Longramble", [GNOME]],
]) {
  test(name, async (t) => {
    const f = beside(t, from);
    const [now, before] = await until(f, npc, line, picks);
    assert.deepEqual([before, now], [from === 0 ? 2 : from, to]);
  });
}

test("a talk closed before that line leaves the quest where it was, and the next one still moves it", async (t) => {
  const f = beside(t, 4);
  await until(f, GOLRIE, "Storeroom?", [DEVICE]);
  f.player.moveTo(new h.core.Location(2550, 3160, 0));
  h.ticks(f, 3);
  await h.continueLine(f);
  assert.equal(h.stage(f), 4);
  f.player.moveTo(new h.core.Location(2541, 3168, 0));
  h.ticks(f, 3);
  await until(f, GOLRIE, "Have a look in the other chamber", [DEVICE]);
  assert.equal(h.stage(f), 6);
});

test("a player left at the start by the old first talk is sent on when Bolren asks", async (t) => {
  const f = beside(t, 2);
  await until(f, BOLREN, "Did you have a look down in the caves?");
  assert.equal(h.stage(f), 4);
});

test("told where the storeroom is, the player hears no more of it than a reminder", async (t) => {
  const f = beside(t, 6);
  await until(f, GOLRIE, "Did you check the storeroom?", [DEVICE]);
  assert.equal(h.stage(f), 6);
});

for (const [way, leave] of [
  ["a teleport", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))],
  ["a death", (f) => { f.player.setHitpoints(0); f.player.moveTo(new h.core.Location(3222, 3218, 0)); }],
]) test(`${way} with the line before it still up moves nothing on`, async (t) => {
  const f = beside(t, 4);
  await until(f, GOLRIE, "Have a look in the other chamber", [DEVICE]);
  const last = f.said.at(-2).text; // the line under which the quest had not moved yet
  const g = beside(t, 4);
  await until(g, GOLRIE, last, [DEVICE]);
  leave(g);
  h.tick(g);
  await h.continueLine(g);
  h.ticks(g, 3);
  assert.equal(h.stage(g), 4);
});
