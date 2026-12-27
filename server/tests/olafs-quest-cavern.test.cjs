// Run after `yarn build`, from server/: node --test tests/olafs-quest-cavern.test.cjs
// The Brine Rat Cavern in the real world: who slips from the walkway and what the fall does, the gate that locks again,
// Ulfric and his chest, and the items Olaf and the chest replace.
// Recordings (https://rsprox.com/recordings/<id>/): OA 5c233a3a07df4e2fa5e7d38ec2bddf4c, OB 262fc23ac5d74db8bb3016c683aefb16,
// OL 9834b296c050474f88565f5f718f2e42, OE e8d95320d9fb458fa9a45d11a81be8ae, OG b2614bb21a4d4a9c917e44aaf5e3671b.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const World = require("./helpers/boss-world.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");
const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");

const I = { KEY: 11039, BARREL: 11045, ROPE: 954, MAP: 11034, NOTE: 11036, SPADE: 952, SCIMITAR: 4587, DEFENDER: 12954, GODSWORD: 11802, BREAD: 2309 };
const V = { FALLS: 3549, ULFRIC: 3539, BUSY: 12393 };
const [ULFRIC, ULFRIC_RISING, OLAF] = [4500, 4505, 4488];
const BITS = "quest.olafs_quest.bits", FALLS = "quest.olafs_quest.falls";
const [WALKWAY_1, WALKWAY_2, ULFRIC_KILLED] = [4, 8, 128];
const COAST = [2729, 3749], FAR = [3222, 3218, 0];
const SLIP = "You slip and fall off the slippery, rotten walkway!", WASHED = "You end up washed up on the coast a little north of Olaf Hradson's camp.";
const REACH = "I can't reach that!", SLOW = "You can't run on this walkway - it is far, far too slippery.";
let core;
const quest = () => getRegisteredQuests().filter((entry) => entry.key === "olafs_quest").at(-1);

before(async () => {
  ({ core } = await World.start([[2723, 3729], [2748, 3734], COAST, [2697, 10120], [2707, 10147], [2725, 10168], [2744, 10161], FAR], { questsDone: false }));
});
after(() => World.stop());

/** `log`: [tick, what, value] for the messages, sounds, songs and varbits sent, from tick 0, the player's making. */
function caver(t, at, { stage = 70, bits = 0, agility = 99, items = [] } = {}) {
  const p = World.player(t, at);
  p.log = [];
  p.now = 0;
  const sender = p.getPacketSender();
  for (const [name, what] of [["sendMessage", "said"], ["sendSoundEffect", "sound"], ["sendSong", "song"]]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { p.log.push([p.now, what, args[0]]); return send(...args); };
  }
  const varbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => { p.log.push([p.now, `varbit ${id}`, value]); return varbit(id, value); };
  p.setRunning(false);
  quest().setStage(p, stage);
  p.setAttribute(BITS, bits);
  p.getSkillManager().setMaxLevel(core.Skill.AGILITY, agility);
  p.getSkillManager().setCurrentLevel(core.Skill.AGILITY, agility, false);
  for (const item of items) p.getInventory().adds(item, 1);
  return p;
}
const tick = (p, count = 1) => { for (let i = 0; i < count; i++) { p.now++; World.tick(); if (p.hears) p.getSession().flush(core.World.getProcessCycle()); } };
const has = (p, id) => p.getInventory().getAmount(id);
const at = (p) => [p.getLocation().getX(), p.getLocation().getY()];
const when = (p, what, value) => p.log.filter((entry) => entry[1] === what && (value === undefined || entry[2] === value)).map(([now]) => now);
const line = (p) => p.getDialogueManager().getCurrent()?.getText?.();
const walk = (p, x, y, run = false) => World.send(p, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run });
const clickLoc = (p, id, x, y) => World.send(p, { type: "object_option", id, x, y, clickType: 1 });
const resume = (p) => World.send(p, { type: "dialogue_continue", widgetId: (p.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
const useOn = (p, itemId, objectId, x, y) => World.send(p, {
  type: "item_on_object", objectId, x, y, itemId, slot: p.getInventory().getSlotForItemId(itemId), widgetId: core.Inventory.INTERFACE_ID,
});
/** The dice of the walkway: `roll` until the test ends. A low one slips. */
function dice(t, roll) {
  const original = Math.random;
  const set = { roll };
  Math.random = () => set.roll;
  t.after(() => { Math.random = original; });
  return set;
}
const fill = (p) => { while (p.getInventory().getFreeSlots() > 0) p.getInventory().adds(I.BREAD, 1); };

test("the walkway: every one of its twelve tiles can be slipped from, by whoever walks there, one tick after the step", async (t) => {
  dice(t, 0);
  // OE t8667-8669 fell from 2720, OB t11579-11581 from 2721, OE t8434-8436 from 2722, OG t21943-21945 from 2725.
  for (const x of [2720, 2721, 2722, 2725, 2731]) {
    const p = caver(t, [x - 1, 10168, 0], { agility: 1 });
    p.setLocation(new core.Location(x - 1, 10168, 0));
    p.needsPlacement = false;
    if (x === 2720) p.setLocation(new core.Location(2720, 10167, 0));
    await walk(p, x, 10168);
    tick(p);
    assert.deepEqual([at(p), when(p, `varbit ${V.FALLS}`)], [[x, 10168], []]);
    tick(p);
    assert.deepEqual([at(p), when(p, `varbit ${V.FALLS}`)], [[x, 10168], [2]], `counted at T+1 on ${x}`);
    tick(p);
    assert.deepEqual([at(p), when(p, "said", SLIP)], [[x, 10170], [3]]);
    tick(p, 9);
    assert.deepEqual([at(p), when(p, "said", WASHED), when(p, "said", REACH)], [COAST, [12], []], "nothing was clicked, so nothing is out of reach");
  }

  const sure = caver(t, [2720, 10167, 0], { agility: 99 });
  await walk(sure, 2731, 10167);
  tick(sure, 16);
  assert.deepEqual([at(sure)[0] >= 2726 || at(sure)[0] === 2725, when(sure, "said", SLIP)], [true, []], "a level 99 never slips");
});

test("the walkway: a tile is kept with Agility x 0.86 + 32.47 + 2.4 for each fall, in 100, by the level there is now (Mod Ash)", async (t) => {
  const set = dice(t, 0);
  for (const [agility, falls, chance] of [[1, 0, 33.33], [1, 2, 38.13], [50, 0, 75.47], [77, 0, 98.69], [77, 1, 101.09]]) {
    for (const [roll, slips] of [[(100 - chance - 0.01) / 100, true], [(100 - chance + 0.01) / 100, false]]) {
      if (roll < 0) continue;
      set.roll = 0.999;
      const p = caver(t, [2720, 10167, 0], { agility: 99 });
      p.getSkillManager().setCurrentLevel(core.Skill.AGILITY, agility, false);
      p.setAttribute(FALLS, falls);
      await walk(p, 2720, 10168);
      tick(p);
      set.roll = roll;
      tick(p, 2);
      assert.equal(when(p, "said", SLIP).length === 1, slips, `level ${agility} after ${falls} falls on ${roll}`);
      assert.equal(p.getAttribute(FALLS), falls + (slips ? 1 : 0));
    }
  }
});

// OL t767-768 onto 2721, OG t21921-21922 onto 2720, OE t8840-8841 onto 2721.
test("the walkway: a runner is slowed to a walk the tick after stepping onto it, whichever tile", async (t) => {
  dice(t, 0.9999);
  const p = caver(t, [2718, 10165, 0], { bits: WALKWAY_1 | WALKWAY_2 });
  p.setRunning(true);
  // Also with the click's own run choice (ctrl).
  await walk(p, 2725, 10168, true);
  while (at(p)[1] !== 10168 && p.now < 6) tick(p);
  const onto = p.now;
  assert.deepEqual([p.isRunningReturn(), when(p, "said", SLOW)], [true, []]);
  const [x] = at(p);
  tick(p);
  assert.deepEqual([p.isRunningReturn(), when(p, "said", SLOW), at(p)], [false, [onto + 1], [x + 1, 10168]]);
  tick(p);
  assert.deepEqual([at(p), when(p, "said", SLOW).length], [[x + 2, 10168], 1]);
  p.moveTo(new core.Location(2712, 10160, 0));
  p.setRunning(true);
  tick(p);
  await walk(p, 2716, 10164);
  tick(p);
  assert.equal(Math.max(Math.abs(at(p)[0] - 2712), Math.abs(at(p)[1] - 10160)), 2, "running again off it");
});

// OE t8433-8445 with a barrel in hand; OE t8437 and OG t21946: the weapon, then the shield; OB t11356 with a full pack.
test("a fall ends the click it interrupts and washes the weapon and shield into the pack, each if there is room", async (t) => {
  dice(t, 0);
  for (const [worn, free, kept] of [[["SCIMITAR", "DEFENDER"], 4, []], [["SCIMITAR", "DEFENDER"], 1, ["DEFENDER"]], [["SCIMITAR", "DEFENDER"], 0, ["SCIMITAR", "DEFENDER"]], [["GODSWORD"], 1, []]]) {
    const p = caver(t, [2720, 10168, 0], { agility: 1, items: [I.BARREL, I.ROPE, I.ROPE, I.ROPE] });
    for (const name of worn) p.getEquipment().setItem(name === "DEFENDER" ? core.Equipment.SHIELD_SLOT : core.Equipment.WEAPON_SLOT, new core.Item(I[name], 1));
    fill(p);
    if (free) p.getInventory().deleteNumber(I.BREAD, free);
    await useOn(p, I.BARREL, 23213, 2722, 10168);
    tick(p, 3);
    assert.deepEqual([at(p), when(p, "said", SLIP)], [[2721, 10170], [3]]);
    assert.ok(worn.every((name) => p.getEquipment().getItems().some((item) => item.getId() === I[name])), "still in hand as they slide");
    p.log.length = 0;
    tick(p);
    assert.deepEqual(worn.filter((name) => p.getEquipment().getItems().some((item) => item.getId() === I[name])), kept);
    assert.deepEqual(worn.map((name) => has(p, I[name])), worn.map((name) => (kept.includes(name) ? 0 : 1)));
    assert.deepEqual(p.log.filter(([, what]) => what === "said" || what === "sound").map(([, , value]) => value), [1436], "the splash alone");
    tick(p, 8);
    assert.deepEqual([when(p, "said", WASHED), when(p, "said", REACH)], [[12], [12]]);
    assert.deepEqual([has(p, I.BARREL), has(p, I.ROPE)], [1, 3]);
  }
});

// OE t8667-8678: the barrel was used on the very tick the player slipped.
test("a click on the tick of the slip is out of reach too, and a click later in the fall is not answered", async (t) => {
  dice(t, 0);
  for (const [wait, told] of [[1, 1], [3, 0]]) {
    const p = caver(t, [2720, 10167, 0], { agility: 1, items: [I.BARREL] });
    await walk(p, 2720, 10168);
    tick(p, wait);
    await useOn(p, I.BARREL, 23213, 2722, 10168);
    tick(p, 14 - wait);
    assert.deepEqual([at(p), when(p, "said", REACH).length], [COAST, told]);
  }
});

test("ours: a player moved away or killed the tick after the step does not slip", async (t) => {
  dice(t, 0);
  for (const leave of [(p) => p.moveTo(new core.Location(...FAR)), (p) => { p.setHitpoints(0); p.appendDeath(); }]) {
    const p = caver(t, [2720, 10167, 0], { agility: 1 });
    await walk(p, 2720, 10168);
    tick(p);
    leave(p);
    tick(p, 14);
    assert.deepEqual([when(p, "said", SLIP), p.getAttribute(FALLS) ?? 0], [[], 0]);
  }
});

for (const ultimate of [false, true]) {
  test("ours: a death in the water leaves " + (ultimate ? "Ultimate Ironman drops" : "the grave and supply piles") + " on the west shore", async (t) => {
    const Grave = require("../plugins/world/gravestones/Grave.Gravestones");
    const gear = [I.GODSWORD, I.DEFENDER, 4151, 11832, 11834], supplies = [385, 2434];
    const shore = new core.Location(2720, 10167, 0);
    const die = dice(t, 0);
    // On blocked water the nearest ring has three possible graves at either end and five by the gate.
    for (const [x, count] of [[2720, 3], [2725, 5], [2731, 3]]) for (let i = 0; i < (ultimate ? 1 : count); i++) {
      const p = caver(t, x === 2720 ? [2720, 10167, 0] : [x - 1, 10168, 0], { agility: 1, items: [...gear, ...supplies] });
      p.setAttribute("account:onboarded", true);
      if (ultimate) p.setAttribute("ironman:mode", "ultimate");
      die.roll = 0;
      await walk(p, x, 10168);
      tick(p, 4);
      assert.deepEqual(at(p), [x, 10170]);
      die.roll = (i + 0.5) / count;
      p.setHitpoints(0);
      p.appendDeath();
      for (let n = 0; n < 14 && p.getHitpoints() <= 0; n++) {
        assert.deepEqual(at(p), [x, 10170], "the body stays in the water");
        tick(p);
      }
      tick(p, 14);
      assert.deepEqual([p.getHitpoints() > 0, at(p)[1] < 10000 && at(p)[0] !== COAST[0], when(p, "said", WASHED), p.getMovementQueue().getMobility().canMove()], [true, true, [], true]);
      assert.equal(when(p, "varbit 12393", 0).length, 1);
      const grave = Grave.npcOf(p);
      if (ultimate) assert.ok(!grave);
      else assert.ok(shore.equals(grave.getLocation()), "grave on dry ground");
      const drops = core.ItemOnGroundManager.ownedBy(p.getUsername());
      p.moveTo(new core.Location(2719, 10167, 0));
      tick(p, 2);
      if (grave) {
        p.getInventory().adds(995, 500000);
        const clickType = grave.getCurrentDefinition(p).getActions().indexOf("Loot") + 1;
        await World.send(p, { type: "npc_option", index: grave.getIndex(), clickType });
        tick(p, 3);
        assert.ok(!Grave.npcOf(p), "looted without crossing the walkway");
      }
      for (const itemId of ultimate ? [...gear, ...supplies] : supplies) {
        assert.ok(drops.some((drop) => drop.getItem().getId() === itemId && shore.equals(drop.getPosition())), "on shore: " + itemId);
        await World.send(p, { type: "ground_item_action", itemId, x: 2720, y: 10167, option: "Take" });
        tick(p, 3);
        assert.equal(has(p, itemId), 1, "picked up " + itemId);
      }
      assert.equal(when(p, "said", SLIP).length, 1);
      assert.equal(at(p)[1], 10167);
    }
  });
}

// OA t2648, OE t8422-8427: walked up to, the repair begins two ticks after the last step.
test("the repair begins two ticks after the last step, and marks the player busy for three", async (t) => {
  dice(t, 0.9999);
  const p = caver(t, [2720, 10168, 0], { items: [I.BARREL, I.ROPE, I.ROPE, I.ROPE] });
  await useOn(p, I.BARREL, 23213, 2722, 10168);
  tick(p, 7);
  assert.deepEqual([at(p), when(p, "sound", 3555), when(p, "varbit 3547", 1), when(p, `varbit ${V.BUSY}`)], [[2721, 10168], [3], [4], [3, 6]]);
});

test("a scene's clicks are held: a run toggle, Escape, a walk, an emote and a spade do nothing until it is over", async (t) => {
  dice(t, 0);
  const p = caver(t, [2720, 10167, 0], { agility: 1, items: [I.SPADE] });
  await walk(p, 2720, 10168);
  tick(p, 3);
  const run = p.isRunningReturn();
  await World.send(p, { type: "varp_transmit", varpId: 173, value: run ? 0 : 1 });
  await World.send(p, { type: "interface_close" });
  await walk(p, 2718, 10165);
  await World.click(p, 216, 2, 1);
  await World.clickItem(p, I.SPADE, "Dig");
  tick(p, 4);
  assert.equal(p.isRunningReturn(), run);
  tick(p, 6);
  assert.deepEqual([at(p), when(p, "said", WASHED).length, when(p, "said", "You dig a hole...").length], [COAST, 1, 0]);
  await walk(p, 2728, 3747);
  tick(p, 3);
  assert.deepEqual(at(p), [2728, 3747], "free again");
});

/** Through the gate with the key in the pack, from the west. */
async function unlock(p) {
  await clickLoc(p, 23216, 2725, 10168);
  for (let i = 0; i < 5 && !line(p); i++) tick(p);
  assert.match(line(p) ?? "", /^This gate has several locks/);
  await resume(p);
  tick(p);
  await World.click(p, 252, 10, -1);
  tick(p);
}

// OA t2674, OB t11794, OL t782, OE t8860: opening it sends no varbit; the Wiki's "Brine Rat Cavern" has the rest.
test("the gate locks again: a key each time from the west, also after the quest, and none from the east", async (t) => {
  dice(t, 0.9999);
  for (const stage of [70, 80]) {
    const p = caver(t, [2725, 10168, 0], { stage, items: [I.KEY, I.KEY] });
    p.log.length = 0;
    await unlock(p);
    assert.deepEqual([at(p), has(p, I.KEY)], [[2726, 10168], 1]);
    assert.deepEqual(p.log.filter(([, what]) => /^varbit 35/.test(what)), [], "no varbit for it");
    tick(p, 3);
    await clickLoc(p, 23216, 2725, 10168);
    tick(p, 3);
    assert.deepEqual([at(p), has(p, I.KEY), line(p)], [[2725, 10168], 1, undefined], "back without a key");
    tick(p, 3);
    await unlock(p);
    assert.deepEqual([at(p), has(p, I.KEY)], [[2726, 10168], 0]);
    tick(p, 3);
    await clickLoc(p, 23216, 2725, 10168);
    tick(p, 6);
    p.messages.length = 0;
    await clickLoc(p, 23216, 2725, 10168);
    tick(p, 4);
    assert.deepEqual([at(p), line(p), p.messages], [[2725, 10168], undefined, ["The gate is locked. One of the skeletons here must carry a key."]]);
  }
  const older = caver(t, [2725, 10168, 0], { bits: 1 << 5 });
  await clickLoc(older, 23216, 2725, 10168);
  tick(older, 4);
  assert.deepEqual(at(older), [2725, 10168], "an older save's open gate is locked too");
});

const ulfrics = (p) => World.npcs((npc) => [ULFRIC, ULFRIC_RISING].includes(npc.getId()) && npc.getOwner?.() === p);
async function wake(p) {
  await clickLoc(p, 14197, 2740, 10164);
  for (let i = 0; i < 14 && ulfrics(p)[0]?.getId() !== ULFRIC; i++) tick(p);
  const [ulfric] = ulfrics(p);
  assert.equal(ulfric?.getId(), ULFRIC);
  tick(p, 2);
  return ulfric;
}

// OA t2766-2768, OB t11861-11863, OL t870-872, OE t8959-8961: varbit 3539 two ticks after his death animation.
test("Ulfric's death counts two ticks after it begins, and for his player even when nobody is credited with it", async (t) => {
  for (const credited of [true, false]) {
    const p = caver(t, [2740, 10163, 0]);
    const ulfric = await wake(p);
    if (credited) ulfric.getCombat().addDamage(p, 60);
    ulfric.setHitpoints(0);
    const animate = ulfric.performAnimation.bind(ulfric);
    let fell = null;
    ulfric.performAnimation = (animation) => { if (animation.getId() === 836) fell = p.now; return animate(animation); };
    ulfric.appendDeath();
    tick(p, 8);
    assert.notEqual(fell, null);
    const [counted] = when(p, `varbit ${V.ULFRIC}`, 1);
    assert.equal(counted, fell + 2, `credited ${credited}`);
    assert.equal(when(p, `varbit ${V.ULFRIC}`).length, 1, "decided once");
    assert.equal(p.getAttribute(BITS) & ULFRIC_KILLED, ULFRIC_KILLED);
    assert.deepEqual(ulfrics(p), []);
  }
});

test("ours: Ulfric goes when his player teleports, dies or walks off, and rises again for the next opening", async (t) => {
  for (const [how, leave] of [
    ["a teleport", (p) => p.moveTo(new core.Location(...FAR))],
    ["a death", (p) => { p.setHitpoints(0); p.appendDeath(); }],
    ["a walk", (p) => p.moveTo(new core.Location(2722, 10168, 0))],
  ]) {
    const p = caver(t, [2740, 10163, 0]);
    await wake(p);
    leave(p);
    tick(p, 2);
    assert.deepEqual([ulfrics(p).length, (p.getAttribute(BITS) ?? 0) & ULFRIC_KILLED], [0, 0], how);
    tick(p, 12);
    p.moveTo(new core.Location(2740, 10163, 0));
    p.setHitpoints(99);
    tick(p, 2);
    assert.ok(await wake(p), `${how}: again`);
  }
});

test("ours: the rise is cut short by a teleport, with the camera, the arrow and the clicks given back", async (t) => {
  const p = caver(t, [2740, 10163, 0]);
  await clickLoc(p, 14197, 2740, 10164);
  for (let i = 0; i < 8 && !ulfrics(p).length; i++) tick(p);
  let cameras = 0;
  const reset = p.getPacketSender().sendCameraReset.bind(p.getPacketSender());
  p.getPacketSender().sendCameraReset = () => { cameras++; return reset(); };
  p.moveTo(new core.Location(...FAR));
  tick(p, 8);
  assert.deepEqual([ulfrics(p).length, cameras, p.getMovementQueue().getMobility().canMove(), when(p, `varbit ${V.BUSY}`, 0).length], [0, 1, true, 1]);
});

test("ours: after the quest the chest gives a lost parchment back, once", async (t) => {
  const p = caver(t, [2740, 10163, 0], { stage: 80, bits: ULFRIC_KILLED });
  await clickLoc(p, 14197, 2740, 10164);
  tick(p, 12);
  assert.deepEqual([has(p, I.NOTE), when(p, "said", "You find a note in the chest...").length, has(p, 995)], [1, 1, 0]);
  p.getInventory().deleteNumber(I.NOTE, 1);
  p.getBank(0).adds(I.NOTE, 1);
  await clickLoc(p, 14197, 2740, 10164);
  tick(p, 12);
  assert.deepEqual([has(p, I.NOTE), when(p, "said", "You find a note in the chest...").length], [0, 1], "banked is not lost");
});

test("ours: a map left in the player's grave by a real death is not lost, so Olaf gives no second one", async (t) => {
  const p = caver(t, [2723, 3729, 0], { stage: 60, items: [I.MAP, I.GODSWORD, I.DEFENDER, 4151, 11832, 11834] });
  const olaf = PM.spawnNpc({ id: OLAF, x: 2724, y: 3729, z: 0, wanderRadius: 0 });
  t.after(() => PM.removeNpc(olaf));
  p.setAttribute("account:onboarded", true); // Death has been met
  tick(p, 2);
  p.setHitpoints(0);
  p.appendDeath();
  tick(p, 12);
  assert.ok(p.getHitpoints() > 0);
  const stored = { player: p, grave: null, office: [] };
  PM.emitCustomEvent("gravestones:state", stored);
  assert.ok([...(stored.grave?.items ?? []), ...stored.office].some((item) => item.id === I.MAP), `in the grave: ${JSON.stringify(stored.grave?.items)}`);
  p.moveTo(new core.Location(2723, 3729, 0));
  tick(p, 2);
  await World.send(p, { type: "npc_option", index: olaf.getIndex(), clickType: 1 });
  for (let i = 0; i < 6 && !line(p); i++) tick(p);
  assert.deepEqual([line(p), has(p, I.MAP)], ["Hey! I'm trying to carve and you're standing in my light! Move it!", 0]);
});

// OE t8236-8246 and OA t2425, OB t11149, OG t21746: "Rising Damp" as the screen is back; OE t8436-8445 and OB t11364, OG t21954 the coast's.
test("the dig and the fall mark the player busy, and the song of the place waits for their end", async (t) => {
  dice(t, 0);
  const p = caver(t, [2748, 3732, 0], { stage: 60, agility: 1, items: [I.SPADE] });
  p.hears = true;
  p.getSession().setPlayer(p);
  tick(p, 3);
  p.log.length = 0; p.now = 0;
  await World.clickItem(p, I.SPADE, "Dig");
  tick(p, 12);
  assert.deepEqual([when(p, "said", "...and fall into a dark and slimy pit!"), when(p, `varbit ${V.BUSY}`, 1), when(p, `varbit ${V.BUSY}`, 0)], [[8], [1], [11]]);
  const damp = when(p, "song", 274);
  assert.equal(damp[0], 11, `Rising Damp: ${JSON.stringify(p.log.filter(([, what]) => what === "song"))}`);

  p.setLocation(new core.Location(2720, 10167, 0));
  tick(p, 2);
  p.log.length = 0; p.now = 0;
  await walk(p, 2720, 10168);
  tick(p, 13);
  assert.deepEqual([when(p, `varbit ${V.BUSY}`, 1), when(p, `varbit ${V.BUSY}`, 0), when(p, "said", WASHED)], [[3], [12], [12]]);
  assert.deepEqual([...new Set(when(p, "song"))], [12]);
});

test("ours: a teleport, a death or a logout on any tick of the dig, the fall, the repair or the rise leaves nobody held", async (t) => {
  dice(t, 0);
  const FADE = (161 << 16) | 1;
  const scenes = [
    ["the dig", 10, [2748, 3732, 0], { stage: 60, items: [I.SPADE] }, (p) => World.clickItem(p, I.SPADE, "Dig")],
    ["the fall", 11, [2720, 10167, 0], { agility: 1 }, (p) => walk(p, 2720, 10168)],
    ["the repair", 4, [2721, 10168, 0], { items: [I.BARREL, I.ROPE, I.ROPE, I.ROPE] }, (p) => useOn(p, I.BARREL, 23213, 2722, 10168)],
    ["the rise", 8, [2740, 10163, 0], {}, (p) => clickLoc(p, 14197, 2740, 10164)],
  ];
  const exits = {
    teleport: (p) => p.moveTo(new core.Location(...FAR)),
    death: (p) => { p.setHitpoints(0); p.appendDeath(); },
    logout: (p) => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); p.setRegistered(false); },
  };
  for (const [name, last, place, options, begin] of scenes) for (const [how, leave] of Object.entries(exits)) for (let on = 1; on <= last; on++) {
    const p = caver(t, place, options);
    const was = quest().getStage(p);
    await begin(p);
    tick(p, on);
    const landed = at(p)[1] > 10000;
    leave(p);
    tick(p, 1);
    const label = `${name}, ${how} on tick ${on}`;
    assert.equal(p.getMovementQueue().getMobility().canMove() || how === "death", true, label);
    assert.notEqual(p.log.findLast(([, what]) => what === `varbit ${V.BUSY}`)?.[2], 1, `${label}: busy`);
    assert.notEqual(p.getAttribute("music:hold"), true, `${label}: the music`);
    assert.equal(p.getPacketSender().getSubInterfaceAt(FADE)?.groupId === 174, false, `${label}: the fade`);
    assert.deepEqual(ulfrics(p), [], label);
    if (how === "logout") assert.ok(at(p)[1] !== 10170, `${label}: not left in the water`);
    tick(p, 12);
    assert.equal(p.getMovementQueue().getMobility().canMove(), true, label);
    assert.equal(quest().getStage(p), name === "the dig" && landed ? 70 : was, label);
    assert.equal((p.getAttribute(BITS) ?? 0) & WALKWAY_1, when(p, "varbit 3547", 1).length ? WALKWAY_1 : 0, label);
  }
});

/** Everything that takes a player away, as the game does it. */
const TAKEN = {
  "a spell": (p) => core.TeleportHandler.teleport(p, new core.Location(3213, 3424, 0), core.TeleportType.NORMAL, false),
  "a tablet": (p) => core.TeleportHandler.teleport(p, new core.Location(3213, 3424, 0), core.TeleportType.TELE_TAB, false),
  "a forced move": (p) => core.TaskManager.submit(new core.ForceMovementTask(p, 3, new core.ForceMovement(p.getLocation().clone(), new core.Location(-1, 0), 0, 60, 3, -1))),
  "a move to the same tile": (p) => p.moveTo(p.getLocation().clone()),
  "a death": (p) => { p.setHitpoints(0); p.appendDeath(); },
};

test("ours: a repair is dropped by a teleport from its cast on, a forced move, a move to the same tile or a death, before it begins and in it", async (t) => {
  dice(t, 0.9999);
  for (const [how, take] of Object.entries(TAKEN)) for (const on of [2, 3]) {
    const p = caver(t, [2720, 10168, 0], { items: [I.BARREL, I.ROPE, I.ROPE, I.ROPE] });
    await useOn(p, I.BARREL, 23213, 2722, 10168);
    tick(p, on); // 1: onto 2721; 3: the repair begins
    assert.equal(when(p, "sound", 3555).length, on === 3 ? 1 : 0);
    take(p);
    if (how === "a spell" || how === "a tablet") {
      tick(p);
      assert.equal(p.getMovementQueue().getMobility().canMove(), false, `${how}: still held by the teleport`);
    }
    tick(p, 5);
    assert.deepEqual([when(p, "varbit 3547", 1), (p.getAttribute(BITS) ?? 0) & WALKWAY_1], [[], 0], `${how} on tick ${on}`);
    if (how !== "a death") assert.deepEqual([has(p, I.BARREL), has(p, I.ROPE)], [1, 3], how);
    tick(p, 12);
    assert.equal(p.getMovementQueue().getMobility().canMove(), true, `${how}: free in the end`);
  }
});

// OG t21919-21925: the barrel that was clicked.
test("the repair takes the barrel that was clicked, and none in its place", async (t) => {
  dice(t, 0.9999);
  const pack = (p) => p.getInventory().getItems().slice(0, 3).map((item) => item.getId());
  const p = caver(t, [2720, 10168, 0], { items: [I.BARREL, I.BREAD, I.BARREL, I.ROPE, I.ROPE, I.ROPE] });
  const useSlot = (slot) => World.send(p, { type: "item_on_object", objectId: 23213, x: 2722, y: 10168, itemId: I.BARREL, slot, widgetId: core.Inventory.INTERFACE_ID });
  await useSlot(2);
  tick(p, 2);
  p.getInventory().deleteAtSlot(2, 1);
  tick(p, 5);
  assert.deepEqual([pack(p).slice(0, 2), when(p, "varbit 3547", 1)], [[I.BARREL, I.BREAD], []], "gone from its slot: nothing is mended");
  p.getInventory().setItem(2, new core.Item(I.BARREL, 1));
  await useSlot(2);
  tick(p, 5);
  assert.deepEqual([pack(p).slice(0, 2), has(p, I.BARREL), when(p, "varbit 3547", 1).length], [[I.BARREL, I.BREAD], 1, 1]);
});

// OB t11356-11359, t11582-11585, OE t8437-8440, t8670-8673, OG t21946-21949.
test("a fallen player swims from the splash until they are washed up, or until something ends the fall", async (t) => {
  dice(t, 0);
  const SWIM = [773, 772, 772, 772, 772, 772, -1];
  for (const cut of [false, true]) {
    const p = caver(t, [2720, 10167, 0], { agility: 1 });
    const stances = [], set = p.setRenderAnimations.bind(p);
    p.setRenderAnimations = (stance) => { stances.push([p.now, stance]); return set(stance); };
    await walk(p, 2720, 10168);
    tick(p, cut ? 5 : 12);
    if (cut) {
      TAKEN["a spell"](p);
      tick(p);
    }
    assert.deepEqual(stances, [[4, SWIM], [cut ? 6 : 7, null]]);
  }
});

test("the gate takes the key that was used on it, from its own slot", async (t) => {
  dice(t, 0.9999);
  const p = caver(t, [2725, 10168, 0], { items: [I.KEY, I.BREAD, I.KEY] });
  await World.send(p, { type: "item_on_object", objectId: 23216, x: 2725, y: 10168, itemId: I.KEY, slot: 2, widgetId: core.Inventory.INTERFACE_ID });
  for (let i = 0; i < 5 && !line(p); i++) tick(p);
  await resume(p);
  tick(p);
  await World.click(p, 252, 10, -1);
  tick(p);
  assert.deepEqual([at(p), p.getInventory().getItems().slice(0, 3).map((item) => item.getId())], [[2726, 10168], [I.KEY, I.BREAD, -1]]);
});

test("ours: Ulfric's death counts for the player he rose for alone, also when another struck last", async (t) => {
  const owner = caver(t, [2740, 10163, 0]), other = caver(t, [2741, 10163, 0]);
  const ulfric = await wake(owner);
  ulfric.getCombat().addDamage(other, 60);
  ulfric.setHitpoints(0);
  ulfric.appendDeath();
  tick(owner, 6);
  assert.deepEqual([owner, other].map((p) => (p.getAttribute(BITS) ?? 0) & ULFRIC_KILLED), [ULFRIC_KILLED, 0]);
});

const MAIN_MODAL = (161 << 16) | 16;
const busyChanges = (p) => p.log.filter(([, what]) => what === "varbit 12393").map(([, , value]) => value);

for (const [name, replace, expected] of [
  ["an unnamed window", (p) => p.getPacketSender().sendSubInterface(MAIN_MODAL, 134, 0), 134],
  ["the bank", (p) => p.getBank(0).open(), 12],
  ["a busy modal", (p) => p.getPacketSender().sendInterface(84).setBusyModal(true), 84],
]) {
  test("ours: the treasure scroll yields busy to " + name, async (t) => {
    const p = caver(t, [2740, 10163, 0], { bits: ULFRIC_KILLED });
    await clickLoc(p, 14197, 2740, 10164);
    tick(p, 5);
    assert.equal(p.getPacketSender().getSubInterfaceAt(MAIN_MODAL)?.groupId, 153);
    assert.equal(busyChanges(p).at(-1), 1);
    replace(p);
    tick(p, 6);
    assert.equal(p.getPacketSender().getSubInterfaceAt(MAIN_MODAL)?.groupId, expected);
    assert.equal(busyChanges(p).at(-1), expected === 134 ? 0 : 1);
  });
}

test("ours: ending a repair leaves busy to the teleport until landing", async (t) => {
  for (const how of ["a spell", "a tablet"]) {
    const p = caver(t, [2721, 10168, 0], { items: [I.BARREL, I.ROPE, I.ROPE, I.ROPE] });
    await useOn(p, I.BARREL, 23213, 2722, 10168);
    tick(p);
    assert.equal(busyChanges(p).at(-1), 1);
    TAKEN[how](p);
    tick(p);
    assert.equal(p.isTeleportingReturn(), true);
    assert.equal(busyChanges(p).at(-1), 1);
    tick(p, 6);
    assert.equal(busyChanges(p).at(-1), 0);
  }
});

// OE t8976-9007: from the note until the scroll is closed.
test("the treasure marks the player busy from the note until the scroll is closed", async (t) => {
  const p = caver(t, [2740, 10163, 0], { bits: ULFRIC_KILLED });
  await clickLoc(p, 14197, 2740, 10164);
  for (let i = 0; i < 4 && !when(p, "said", "You find a note in the chest...").length; i++) tick(p);
  const [note] = when(p, "said", "You find a note in the chest...");
  tick(p, 6);
  assert.deepEqual([p.getInterfaceId(), when(p, `varbit ${V.BUSY}`)], [153, [note]]);
  await World.send(p, { type: "interface_close" });
  tick(p, 2);
  assert.deepEqual([p.getInterfaceId(), p.log.findLast(([, what]) => what === `varbit ${V.BUSY}`)[2]], [-1, 0]);
});

test("ours: the dig, the chest and the scenes are dropped by whatever takes the player, from a teleport's cast on", async (t) => {
  dice(t, 0);
  for (const [how, take] of Object.entries(TAKEN)) for (const on of [3, 5]) {
    const digger = caver(t, [2748, 3732, 0], { stage: 60, items: [I.SPADE] });
    await World.clickItem(digger, I.SPADE, "Dig");
    tick(digger, on);
    take(digger);
    tick(digger, 14);
    assert.deepEqual([quest().getStage(digger), at(digger)[1] < 10000, digger.getMovementQueue().getMobility().canMove()], [60, true, true], `the dig, ${how} on tick ${on}`);
    assert.equal(digger.log.findLast(([, what]) => what === `varbit ${V.BUSY}`)[2], 0);
  }
  for (const [how, take] of Object.entries(TAKEN)) {
    const p = caver(t, [2743, 10164, 0]);
    await clickLoc(p, 14197, 2740, 10164);
    for (let i = 0; i < 12 && !(at(p)[0] === 2740 && at(p)[1] === 10163); i++) tick(p);
    tick(p);
    take(p);
    tick(p, 4);
    assert.deepEqual([when(p, "sound", 52), ulfrics(p).length], [[], 0], `the chest, ${how} during the arrive delay`);
  }
});

for (const [name, start, id, x, y] of [
  ["wall", [2707, 10144, 0], 23156, 2707, 10147],
  ["gate", [2722, 10168, 0], 23216, 2725, 10168],
]) {
  test("ours: no busy pulse when another box prevents the " + name + " prompt", async (t) => {
    for (const cover of [false, true]) {
      const p = caver(t, start, { items: [I.KEY] });
      await clickLoc(p, id, x, y);
      tick(p);
      if (cover) core.StatementDialogue.send(p, "Something else.");
      tick(p, 8);
      assert.equal(p.getPacketSender().getChatboxGroupId(), 229);
      assert.deepEqual(busyChanges(p), cover ? [] : [1]);
      if (!cover) assert.match(line(p), /disks|locks/);
    }
  });
}

// OE t8331-8356 beside the wall, t8853-8860 walked up to the gate.
test("the puzzles mark the player busy from their box to their end", async (t) => {
  dice(t, 0.9999);
  const wall = caver(t, [2707, 10147, 0]);
  await clickLoc(wall, 23156, 2707, 10147);
  tick(wall);
  assert.ok(line(wall));
  tick(wall, 3);
  assert.deepEqual(wall.log.filter(([, what]) => what === `varbit ${V.BUSY}`), [[2, `varbit ${V.BUSY}`, 1]]);
  await resume(wall);
  tick(wall);
  for (const lever of [8, 11, 9, 10, 12]) {
    await World.click(wall, 253, lever, -1);
    tick(wall, 3);
  }
  const [solved] = when(wall, "varbit 3545", 1);
  assert.deepEqual(wall.log.filter(([, what]) => what === `varbit ${V.BUSY}`).slice(1), [[solved + 1, `varbit ${V.BUSY}`, 0]]);

  const gate = caver(t, [2723, 10168, 0], { items: [I.KEY], bits: WALKWAY_1 | WALKWAY_2 });
  await clickLoc(gate, 23216, 2725, 10168);
  for (let i = 0; i < 8 && !line(gate); i++) tick(gate);
  const box = gate.now;
  await resume(gate);
  tick(gate, 2);
  await World.click(gate, 252, 10, -1);
  tick(gate);
  assert.deepEqual(gate.log.filter(([, what]) => what === `varbit ${V.BUSY}`).map(([now, , value]) => [now, value]), [[box, 1], [gate.now, 0]]);

  tick(gate, 4); // the gate is shut again
  const left = caver(t, [2725, 10168, 0], { items: [I.KEY] });
  await clickLoc(left, 23216, 2725, 10168);
  tick(left, 3);
  await walk(left, 2724, 10168);
  tick(left, 2);
  assert.equal(left.log.findLast(([, what]) => what === `varbit ${V.BUSY}`)[2], 0, "a box walked away from lets go too");
});

const skeletonIds = [4491, 4492, 4493, 4494, 4495, 4496, 4497, 4498, 4499];
const isKey = (id) => id === 275 || (id >= 11039 && id <= 11043);

function checkOrdinaryDrops(ids) {
  assert.ok(ids.includes(526), "missing bones");
  assert.deepEqual(ids.filter(isKey), []);
}

for (const npcId of skeletonIds) {
  test(`skeleton ${npcId} rolls bones and no key directly`, (t) => {
    const player = caver(t, [2740, 10155, 0]);
    const drops = [];
    PM.emitCustomEvent("npc-drops:roll-table", { player, npcId, drops });
    checkOrdinaryDrops(drops.map((drop) => drop.itemId));
  });

  test(`skeleton ${npcId} lists bones and no key in the SDK catalogue`, () => {
    const { shared } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk.js");
    checkOrdinaryDrops(shared.dropCatalogue().get(npcId).items.map((item) => item.id));
  });
}

// OA t2474, OB t11199, OE t8294: one key, the quest's own.
test("a real skeleton kill gives one quest key only in the cavern stage or later and without a held key", async (t) => {
  const keys = (p) => core.ItemOnGroundManager.ownedBy(p.getUsername()).map((item) => item.getItem().getId()).filter(isKey);
  for (const id of skeletonIds) for (const [stage, held, wanted] of [[70, [], 1], [80, [], 1], [70, [I.KEY], 0], [60, [], 0]]) {
    const p = caver(t, [2740, 10155, 0], { stage, items: held });
    const skeleton = PM.spawnNpc({ id, x: 2741, y: 10155, z: 0, wanderRadius: 0 });
    tick(p, 2);
    skeleton.getCombat().addDamage(p, 40);
    skeleton.setHitpoints(0);
    core.TaskManager.submit(new NPCDeathTask(skeleton));
    tick(p, 8);
    const left = keys(p);
    assert.deepEqual([left.length, left.includes(275)], [wanted, false], `${id} at stage ${stage}: ${left}`);
  }
});
