"use strict";

/**
 * The Path of Glouphrie from Bolren's offer to the last lamp, clicked as a client clicks it. Every step is done once: a talk that is cut
 * short, a click that does nothing or a stage that does not come fails the test, so nothing on the way needs a second try.
 */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const TARGETS = "the-path-of-glouphrie:machine-discs";
const NEEDS = ["the_eyes_of_glouphrie", "waterfall_quest", "tree_gnome_village", "tree_gnome_stronghold"];
const LAMPS = [28587, 28588, 28589, 28590], SEED = 28575, CHIME = 28577;
const PACK = 149 << 16;
const VILLAGE = [2541, 3168, 0], LECTERN = [2776, 4252], CHAMBER = [1507, 4319, 1];
/** Which monolith, from which side: the recorded pushes (rsprox 1694 t2955 to t3032). */
const PUSHES = [[[2788, 4245], [2788, 4244]], [[2787, 4253], [2787, 4252]], [[2787, 4256], [2786, 4256]], [[2791, 4257], [2791, 4258]], [[2788, 4256], [2790, 4256]], [[2790, 4253], [2792, 4253]]];

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2541, 3169], [2544, 9570], [2789, 4250], [2339, 3111], [2321, 3101], [1473, 4238], [1507, 4319], [1392, 4383], [2677, 3086]], { definitions: true }));
after(() => h.teardown());

const plain = (text) => String(text ?? "").replace(/<[^>]+>/g, "");
const go = (f, tile) => { f.player.moveTo(new h.core.Location(...tile)); h.ticks(f, 3); };
const count = (f, id) => f.player.getInventory().getAmount(id);
const own = (f, ids) => [...h.core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && ids.includes(npc.getId()));
const at = (f) => { const now = f.player.getLocation(); return [now.getX(), now.getY(), now.getZ()]; };

/** Goes on with whatever is up until nothing has been for a while, and wants `last` as the last line. */
async function hear(f, start, last, picks = []) {
  const lines = [], left = [...picks];
  await start();
  for (let i = 0, quiet = 0; i < 600 && quiet < 45; i++) {
    const shown = h.shown(f);
    if (!shown) { quiet++; h.tick(f); continue; }
    quiet = 0;
    if (shown.who === "menu") {
      assert.ok(left.length, `asked "${shown.text}" after ${JSON.stringify(lines.slice(-2))}`);
      await h.choose(f, left.shift());
      continue;
    }
    if (shown.text) lines.push(plain(shown.text));
    await h.continueLine(f);
  }
  assert.ok(lines.at(-1)?.startsWith(last), `ends with "${last}": ${JSON.stringify(lines.slice(-3))}`);
  assert.equal(left.length, 0, "every menu came up");
  return lines;
}
const speak = (f, id, last, picks) => hear(f, () => { const [x, y, z] = at(f); return h.talk(f, h.spawn(f, id, [x, y + 1, z])); }, last, picks);
const stage = (f, wanted, what) => assert.equal(h.stage(f), wanted, `${what}: ${JSON.stringify([f.messages.slice(-2), at(f)])}`);
/** An object's option from a free tile beside it. */
async function click(f, id, [x, y, z = 0], option = 1, beside = null) {
  const free = beside ?? [[x, y - 1], [x + 1, y], [x - 1, y], [x, y + 1]].find(([a, b]) => !h.core.RegionManager.blocked(new h.core.Location(a, b, z), null));
  go(f, [free[0], free[1], z]);
  await h.dispatch(f, { type: "object_option", id, x, y, clickType: option });
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
}
const useOn = (f, itemId, objectId, [x, y]) => h.dispatch(f, { type: "item_on_object", widgetId: PACK, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), objectId, x, y });
const button = (f, groupId, childId, slot = -1, itemId = -1) => h.dispatch(f, { type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: 1, slot, itemId });

async function push(f, [monolith, side]) {
  go(f, [...side, 0]);
  const npc = own(f, [12486, 12487]).find((entry) => entry.getLocation().getX() === monolith[0] && entry.getLocation().getY() === monolith[1]);
  assert.ok(npc, `a monolith at ${monolith}`);
  await h.talk(f, npc, h.core.NpcDefinition.forId(npc.getId()).getActions().indexOf("Push") + 1);
  h.ticks(f, 2);
  assert.notDeepEqual([npc.getLocation().getX(), npc.getLocation().getY()], monolith, `pushed: ${JSON.stringify(f.messages.slice(-1))}`);
}

/** A kill as the world has it: the creature's own death, with its killer. */
function kill(f, npc) {
  npc.getCombat().addDamage?.(f.player, npc.getHitpoints());
  npc.setHitpoints(0);
  npc.appendDeath();
  for (let i = 0; i < 40 && npc.isRegistered(); i++) h.tick(f);
  h.ticks(f, 2);
}

/** Three discs to show that the ones in the pack can answer: one for the first two together, two for the third. */
function solve(f) {
  const discs = require("../plugins/quests/glouphrie/Discs.EyesOfGlouphrie")(h.PM.createApi("PathOfGlouphriePlaythrough"));
  const all = [...discs.VALUE_BY_ITEM.keys()], held = all.filter((id) => count(f, id) > 0), worth = (id) => discs.value(id);
  for (const one of held) for (const two of held) for (const three of held) {
    if (new Set([one, two, three]).size < 3) continue;
    const pair = all.flatMap((a) => all.map((b) => [a, b])).find(([a, b]) => a !== b && worth(a) + worth(b) === worth(one)), sum = all.find((id) => worth(id) === worth(two) + worth(three));
    if (pair && sum) return { targets: [...pair, sum], answer: [one, two, three] };
  }
  return assert.fail("the chests' discs solve no machine");
}

test("the whole quest, each step at the first try", async (t) => {
  const f = h.actor(t, { stage: 0, at: VILLAGE, done: NEEDS.filter((key) => h.quest(key)), attributes: { "the-path-of-glouphrie:migration": 2 } });
  const { Skill } = h.core, skills = f.player.getSkillManager();
  for (const skill of [Skill.STRENGTH, Skill.SLAYER, Skill.THIEVING, Skill.RANGED, Skill.AGILITY]) skills.setMaxLevels(skill, 70);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);

  await speak(f, 4963, "It sounds like I need to pay Golrie a visit.", ["Yes."]);
  stage(f, 4, "sent to Golrie");
  await speak(f, 892, "Thanks.", ["I need your help with a device."]);
  stage(f, 6, "told of the storeroom");

  go(f, [2544, 9570, 0]);
  await h.dispatch(f, { type: "object_option", id: 49619, x: 2544, y: 9571, clickType: 1 });
  h.ticks(f, 6);
  stage(f, 8, "in the storeroom");
  await push(f, PUSHES[0]);
  await click(f, 49617, [2791, 4249]);
  await push(f, PUSHES[1]);
  await push(f, PUSHES[2]);
  await click(f, 49617, [2788, 4262]);
  await click(f, 49615, [2785, 4261]);
  assert.equal(count(f, 28573), 1, "the chest key");
  await push(f, PUSHES[3]);
  await push(f, PUSHES[4]);
  await click(f, 49612, [2789, 4258], 1, [2789, 4257]);
  assert.deepEqual([count(f, 28573), count(f, 28574), count(f, SEED)], [0, 1, 1], "the golden chest");
  await click(f, 49617, [2793, 4253]);
  await push(f, PUSHES[5]);
  stage(f, 12, "the monoliths are out of the way");

  await hear(f, () => click(f, 49910, [2793, 4256], 1, [2793, 4255]), "With the help of the crystal bowl", ["Yes."]);
  assert.deepEqual([count(f, SEED), count(f, CHIME)], [0, 1], "the chime");

  await hear(f, () => click(f, 49657, [2782, 4255], 1, [2782, 4255]), "You use the key to unlock the gate.");
  stage(f, 14, "the gate is unlocked");
  await h.clickObject(f, 49657, [2782, 4255]);
  h.ticks(f, 6);
  assert.ok(at(f)[0] < 2782, `through the gate: ${at(f)}`);

  await click(f, 49673, LECTERN, 1, [2775, 4253]);
  for (const [chapter, last] of [[5, "Yes... perhaps they do."], [9, "But my advisor and I"], [13, "As for the one who chooses"]]) {
    if (f.player.getInterfaceId() !== 854) await h.clickObject(f, 49673, LECTERN);
    assert.equal(f.player.getInterfaceId(), 854, "the diary is open");
    await hear(f, () => button(f, 854, chapter), last);
  }
  await h.dispatch(f, { type: "interface_close" });
  stage(f, 16, "the diary is read");

  const { targets, answer } = solve(f);
  f.player.setAttribute(TARGETS, targets);
  await click(f, 49662, [2774, 4256], 1, [2775, 4256]);
  assert.equal(f.player.getInterfaceId(), 848, "the machine is open");
  for (const [index, disc] of answer.entries()) {
    await button(f, 852, 0, f.player.getInventory().getSlotForItemId(disc), disc);
    await button(f, 848, 19 + index);
  }
  await button(f, 848, 26);
  stage(f, 18, "the machine runs");
  h.ticks(f, 40);

  go(f, VILLAGE);
  assert.equal(own(f, [12477]).length, 1, "the evil creature");
  kill(f, own(f, [12477])[0]);
  stage(f, 20, "it is dead");
  await speak(f, 4963, "Oh, and if you find Glouphrie");
  stage(f, 22, "sent to Gianne jnr.");
  await speak(f, 2547, "Oh, if you do find Longramble", ["I need your help finding a certain gnome."]);
  stage(f, 24, "sent to Longramble");
  go(f, [2340, 3092, 0]);
  await speak(f, 12505, "Go for it. The outlet isn't hard to find.");
  stage(f, 28, "told of the outlet");

  go(f, [2340, 3108, 0]);
  await hear(f, () => h.clickObject(f, 49598, [2338, 3110]), "Right, I'll give it a go.");
  stage(f, 36, "told to use the chime");
  await hear(f, () => useOn(f, CHIME, 49598, [2338, 3110]), "Tree whisperer, the Anima Mundi cries out");
  stage(f, 40, "the tree is healed");

  await click(f, 49868, [2322, 3101], 1, [2321, 3101]);
  h.ticks(f, 3);
  stage(f, 42, "in the sewer");
  go(f, CHAMBER);
  stage(f, 44, "in the warped depths");
  assert.equal(own(f, [12499, 12500, 12501]).length, 3);
  for (const bird of own(f, [12499, 12500, 12501])) kill(f, bird);
  stage(f, 46, "the terrorbirds are dead");
  await hear(f, () => h.tick(f), "Now, I'm sure you have more important matters");
  stage(f, 50, "complete");
  assert.deepEqual(at(f), [2677, 3086, 1], "in Hazelmere's house");

  await h.dispatch(f, { type: "interface_close" });
  h.ticks(f, 3);
  assert.deepEqual(LAMPS.map((id) => count(f, id)), [1, 1, 1, 1]);
  for (const lamp of LAMPS) await hear(f, () => h.dispatch(f, { type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(lamp), itemId: lamp, widgetId: PACK, option: "Rub" }), "Your wish has been granted!", ["Yes."]);
  assert.deepEqual(LAMPS.map((id) => count(f, id)), [0, 0, 0, 0]);
});
