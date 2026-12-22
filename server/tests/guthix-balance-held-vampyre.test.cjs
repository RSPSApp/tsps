// Run after `yarn build`: node --test tests/guthix-balance-held-vampyre.test.cjs
//
// Guthix balance used on a held vampyre juvenile or juvinate (plugins/npcs/vampyrejuveniles/Cure.VampyreJuveniles.js):
// it dies, turns human and hands over a reward or turns feral. Recorded: rsprox 391, 396 and 399 (30 outcomes).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");

const PLAYER_TILE = [3730, 3357];
const NPC_TILE = [3730, 3358];
const DOSE_4 = ItemIdentifiers.GUTHIX_BALANCE_4_;
const DOSE_3 = ItemIdentifiers.GUTHIX_BALANCE_3_;
const DOSE_1 = ItemIdentifiers.GUTHIX_BALANCE_1_;
const ROLL = { dies: 0.1, human: 0.5, feral: 0.9 };

let loaded = null;

/** A player next to a vampyre, with Guthix balance; every message, event and NPC death recorded. */
async function world(t, { inventory = [[DOSE_4, 1]], gameval = "burgh_vampire_juvenile_3", respawns = false, equipment = [] } = {}) {
  await boot();
  loaded ??= new NpcDefinitionLoader().load();
  const s = await scenario(t, { at: PLAYER_TILE, skills: { hitpoints: 99, defence: 99, prayer: 1 }, inventory, equipment, specialEnergy: 100 });
  const seen = { messages: [], events: [], deaths: [], animations: [] };
  const send = s.player.sendMessage;
  s.player.sendMessage = function (message, ...rest) {
    // Leave out what any first fight or XP drop brings: a music unlock, a level up.
    if (!/^(You have unlocked a new music track|Congratulations)/.test(message)) seen.messages.push(message);
    return send.call(this, message, ...rest);
  };
  const animate = s.player.performAnimation;
  s.player.performAnimation = function (animation) {
    seen.animations.push(animation.getId());
    return animate.call(this, animation);
  };
  const emit = PluginManager.emitCustomEvent;
  PluginManager.emitCustomEvent = function (name, payload) {
    if (name === "slayer:credit-kill" || name === "vampyres:guthix-balance") seen.events.push([name, payload]);
    return emit.call(this, name, payload);
  };
  const emitNpcDeath = PluginManager.emitNpcDeath;
  PluginManager.emitNpcDeath = (event) => {
    seen.deaths.push(event);
    return emitNpcDeath.call(PluginManager, event);
  };
  seen.ground = [];
  const ground = s.core.ItemOnGroundManager;
  const register = ground.register;
  ground.register = function (item, ...rest) {
    seen.ground.push(item);
    return register.call(this, item, ...rest);
  };
  const random = Math.random;
  t.after(() => {
    PluginManager.emitCustomEvent = emit;
    PluginManager.emitNpcDeath = emitNpcDeath;
    ground.register = register;
    Math.random = random;
  });
  s.sdk.client.read.getNearbyNpcs(); // the client starts reading the NPCs it is sent
  const npc = spawn(t, s, gameval, NPC_TILE);
  // Only the tests that wait for it let it come back: a respawn must not walk into the next test.
  if (!respawns) npc.__skipDefaultRespawn = true;
  await s.ticks(1);
  return { s, seen, npc, random };
}

function spawn(t, s, gameval, [x, y]) {
  const npc = PluginManager.spawnNpc({ id: s.core.CacheDefinitions.getNpcId(gameval), x, y, z: 0, wanderRadius: 0 });
  assert.ok(npc, gameval);
  t.after(() => PluginManager.removeNpc(npc));
  return npc;
}

function hold(s, npc) {
  npc.setHitpoints(Math.floor(npc.getDefinition().getHitpoints() / 2));
  PluginManager.emitCustomEvent("vampyres:hold", { player: s.player, npc, held: false });
}

function slotOf(s, itemId) {
  return s.player.getInventory().getItems().findIndex((item) => item?.getId?.() === itemId);
}

/** Uses the dose on the NPC, as the client does; steps until the pour. Returns the process cycle of the pour. */
async function pour(s, npc, itemId = DOSE_4) {
  s.sdk.client.write.useItemOnNpc(slotOf(s, itemId), npc.getIndex());
  await s.ticks(1);
  return s.core.World.getProcessCycle();
}

function npcsAround(s, ids, [x, y], radius = 2) {
  return [...s.core.World.getNpcs()].filter((npc) => npc && ids.includes(npc.getId())
    && Math.abs(npc.getLocation().getX() - x) <= radius && Math.abs(npc.getLocation().getY() - y) <= radius);
}

test("on a vampyre that is not held the potion does nothing but say so", async (t) => {
  const { s, seen, npc } = await world(t);
  await pour(s, npc);
  await s.ticks(3);
  assert.deepEqual(seen.messages, [
    "This vampyre seems too strong to be influenced by the potion.",
    "You need to use this on a held vampyre for it to have an effect.",
  ]);
  assert.equal(slotOf(s, DOSE_4) >= 0, true, "no dose used");
  assert.deepEqual(seen.animations, []);
  assert.equal(npc.isRegistered(), true);
});

test("dies: the dust animation two ticks after the pour, then its drop and its Slayer kill, and back 49 ticks after it left", async (t) => {
  const { s, seen, npc } = await world(t, { respawns: true });
  const { CacheDefinitions, World } = s.core;
  hold(s, npc);
  const held = npc.getId();
  const shown = { animations: [], graphics: [], chat: [] };
  const animate = npc.performAnimation;
  npc.performAnimation = function (animation) {
    shown.animations.push(animation.getId());
    return animate.call(this, animation);
  };
  const graphic = npc.performGraphic;
  npc.performGraphic = function (g) {
    shown.graphics.push(g.id);
    return graphic.call(this, g);
  };
  const chat = npc.forceChat;
  npc.forceChat = function (text) {
    shown.chat.push(text);
    return chat.call(this, text);
  };
  const prayer = s.player.getSkillManager().getExperience(s.core.Skill.PRAYER);
  Math.random = () => ROLL.dies;
  const poured = await pour(s, npc);
  assert.deepEqual(seen.animations, [CacheDefinitions.getSeqId("burgh_human_capture_pour")]);
  await s.ticks(1);
  assert.deepEqual(seen.messages, [], "nothing yet a tick after the pour");
  assert.equal(slotOf(s, DOSE_4) >= 0, true, "the dose is still there");
  await s.ticks(1);
  assert.equal(World.getProcessCycle() - poured, 2);
  assert.deepEqual(seen.messages, ["The vampyre dies instantly."]);
  assert.ok(shown.animations.includes(CacheDefinitions.getSeqId("burgh_dust_human_start")));
  assert.ok(shown.graphics.includes(CacheDefinitions.getSpotanimId("burgh_vampire_dust")));
  assert.deepEqual(shown.chat, ["Graahhhhhhh!"]);
  assert.equal(slotOf(s, DOSE_3) >= 0 && slotOf(s, DOSE_4) < 0, true, "the dose goes on the outcome tick");
  assert.equal(s.player.getSkillManager().getExperience(s.core.Skill.PRAYER) - prayer >= 100, true, "100 Prayer XP (at the world's rate)");
  assert.equal(npc.isRegistered(), true, "it is still there");
  await s.ticks(1);
  assert.equal(npc.isRegistered(), true);
  await s.ticks(1);
  const removedAt = World.getProcessCycle();
  assert.equal(npc.isRegistered(), false, "gone two ticks after the message");
  const credits = seen.events.filter(([name]) => name === "slayer:credit-kill").map(([, payload]) => payload);
  assert.equal(credits.length, 1);
  assert.equal(credits[0].player, s.player);
  assert.equal(credits[0].npcId, held, "counted as the held form, as the loot tracker names it");
  assert.deepEqual(seen.deaths, [], "no death of its own: the potion's death is the whole death");
  assert.ok(seen.ground.some((pile) => pile.getItem().getId() === ItemIdentifiers.VAMPYRE_DUST
    && pile.getPosition().getX() === NPC_TILE[0] && pile.getPosition().getY() === NPC_TILE[1]), "vampyre dust on its tile");
  const id = CacheDefinitions.getNpcId("burgh_vampire_juvenile_3");
  const back = () => npcsAround(s, [id], NPC_TILE, 0).find((other) => other !== npc);
  while (!back() && World.getProcessCycle() - removedAt < 60) await s.ticks(1);
  const clone = back();
  assert.ok(clone, "it comes back");
  t.after(() => PluginManager.removeNpc(clone));
  assert.equal(World.getProcessCycle() - removedAt, 49);
});

test("human: a cured human takes its place, thanks the player and hands over the reward on Continue", async (t) => {
  const { s, seen, npc, random } = await world(t, { respawns: true });
  const { CacheDefinitions, World } = s.core;
  hold(s, npc);
  Math.random = () => ROLL.human;
  await pour(s, npc);
  await s.ticks(2);
  Math.random = random;
  const outcomeAt = World.getProcessCycle();
  assert.deepEqual(seen.messages, ["The vampyre is turned back into a human."]);
  assert.equal(npc.isRegistered(), false, "the vampyre leaves");
  const humanIds = ["ben", "liam", "miala", "verak"].map((name) => CacheDefinitions.getNpcId(`burgh_turned_vampyre_male_${name}`));
  const [human] = npcsAround(s, humanIds, NPC_TILE, 0);
  assert.ok(human, "a human on its tile");
  assert.equal(human.getFace().getDirection().getId(), s.core.Direction.SOUTH.getId(), "facing south");
  const line = s.player.getDialogueManager().getCurrent();
  assert.equal(line.constructor.name, "NpcDialogue");
  assert.equal(line.getNpcId(), human.getId());
  assert.equal(line.getText(), "Thanks so much for saving me from being a vampyre. Here, take this certificate, I'm sorry but it's all I can offer as a reward.");
  assert.equal(line.expression, 569, "chathap3");
  const before = s.player.getInventory().getItems().filter((item) => item && item.getId() > 0).length;
  s.sdk.client.write.continueDialog();
  await s.ticks(1);
  const after = s.player.getInventory().getItems().filter((item) => item && item.getId() > 0).length;
  assert.equal(after, before + 1, "the reward is in the pack");
  const id = CacheDefinitions.getNpcId("burgh_vampire_juvenile_3");
  const back = () => npcsAround(s, [id], NPC_TILE, 0).find((other) => other !== npc);
  while (!back() && World.getProcessCycle() - outcomeAt < 60) await s.ticks(1);
  const clone = back();
  assert.ok(clone, "the vampyre comes back");
  t.after(() => PluginManager.removeNpc(clone));
  assert.equal(World.getProcessCycle() - outcomeAt, 50, "50 ticks after the cure");
  while (World.getProcessCycle() - outcomeAt < 199) await s.ticks(1);
  assert.equal(human.isRegistered(), true, "the human is still there 199 ticks on");
  await s.ticks(1);
  assert.equal(human.isRegistered(), false, "and leaves 200 ticks after it came");
});

test("human: with a full pack the reward lands under the player, and closing the line still hands it over", async (t) => {
  const full = [[DOSE_4, 1], ...Array.from({ length: 27 }, () => ["Bronze dagger", 1])];
  const { s, seen, npc, random } = await world(t, { inventory: full });
  hold(s, npc);
  Math.random = () => ROLL.human;
  await pour(s, npc);
  await s.ticks(2);
  Math.random = () => 0; // the reward table's first row: a noted staff of air
  s.player.getPacketSender().sendInterfaceRemoval();
  Math.random = random;
  const at = s.player.getLocation();
  assert.ok(seen.ground.some((pile) => pile.getItem().getId() === 1382
    && pile.getPosition().getX() === at.getX() && pile.getPosition().getY() === at.getY()), "a noted staff of air under the player");
});

test("a medium clue the player cannot take is rolled again", async (t) => {
  const { s, npc, random } = await world(t, { inventory: [[DOSE_4, 1], ["Clue scroll (medium)", 1]] });
  hold(s, npc);
  Math.random = () => ROLL.human;
  await pour(s, npc);
  await s.ticks(2);
  const rolls = [255 / 256, 0];
  Math.random = () => rolls.shift() ?? 0;
  s.player.getDialogueManager().advance();
  Math.random = random;
  assert.equal(s.player.getInventory().getAmount(ItemIdentifiers.CLUE_SCROLL_MEDIUM_), 1, "still the one clue");
  assert.equal(s.player.getInventory().getAmount(1382), 1, "the second roll: a noted staff of air");
});

/** Counts the respawns queued, and finds the vampyres back on its tile. */
function respawnsOf(t, s, npc) {
  const queued = [];
  const submit = s.core.TaskManager.submit;
  t.mock.method(s.core.TaskManager, "submit", function (task, ...rest) {
    if (task?.constructor?.name === "NPCRespawnTask") queued.push(task);
    return submit.call(this, task, ...rest);
  });
  const id = npc.getRealId();
  const back = () => npcsAround(s, [id], NPC_TILE, 0).filter((other) => other !== npc);
  return { queued, back };
}

test("a hit to a quarter on the tick a cure lands: one human, no mist, one vampyre back", async (t) => {
  const { s, seen, npc } = await world(t, { respawns: true });
  const { HitDamage, HitMask } = s.core;
  hold(s, npc);
  const respawns = respawnsOf(t, s, npc);
  Math.random = () => ROLL.human;
  await pour(s, npc);
  await s.ticks(1);
  npc.getCombat().addDamage(s.player, 20);
  npc.decrementHealth(new HitDamage(20, HitMask.RED)); // 10 of 60: its escape check falls on the outcome's tick
  await s.ticks(1);
  assert.deepEqual(seen.messages, ["The vampyre is turned back into a human."], "no mist message");
  for (let tick = 0; tick < 55; tick++) await s.ticks(1);
  const back = respawns.back();
  back.forEach((clone) => t.after(() => PluginManager.removeNpc(clone)));
  assert.equal(respawns.queued.length, 1, "one respawn");
  assert.equal(back.length, 1, "one vampyre back");
});

test("two pours a tick apart: one outcome, one dose, one dust pile, one vampyre back", async (t) => {
  const { s, seen, npc } = await world(t, { inventory: [[DOSE_4, 1], [DOSE_4, 1]], respawns: true });
  hold(s, npc);
  const respawns = respawnsOf(t, s, npc);
  const prayer = s.player.getSkillManager().getExperience(s.core.Skill.PRAYER);
  Math.random = () => ROLL.dies;
  s.sdk.client.write.useItemOnNpc(0, npc.getIndex());
  await s.ticks(1);
  s.sdk.client.write.useItemOnNpc(1, npc.getIndex());
  for (let tick = 0; tick < 60; tick++) await s.ticks(1);
  const back = respawns.back();
  back.forEach((clone) => t.after(() => PluginManager.removeNpc(clone)));
  assert.deepEqual(seen.messages, ["The vampyre dies instantly."]);
  const gained = s.player.getSkillManager().getExperience(s.core.Skill.PRAYER) - prayer;
  assert.ok(gained >= 100 && gained < 200, `one death's Prayer XP (${gained})`);
  assert.equal(seen.ground.filter((pile) => pile.getItem().getId() === ItemIdentifiers.VAMPYRE_DUST).length, 1);
  assert.equal(s.player.getInventory().getAmount(DOSE_4), 1, "the second dose is kept");
  assert.equal(respawns.queued.length, 1, "one respawn");
  assert.equal(back.length, 1, "one vampyre back");
});

test("two players' pours on the same tick: one outcome, one vampyre back", async (t) => {
  const { s, seen, npc } = await world(t, { respawns: true });
  const other = await scenario(t, { at: [3731, 3358], inventory: [[DOSE_4, 1]] });
  other.sdk.client.read.getNearbyNpcs();
  const theirs = [];
  const send = other.player.sendMessage;
  other.player.sendMessage = function (message, ...rest) {
    theirs.push(message);
    return send.call(this, message, ...rest);
  };
  await s.ticks(1);
  hold(s, npc);
  const respawns = respawnsOf(t, s, npc);
  Math.random = () => ROLL.human;
  s.sdk.client.write.useItemOnNpc(slotOf(s, DOSE_4), npc.getIndex());
  other.sdk.client.write.useItemOnNpc(0, npc.getIndex());
  for (let tick = 0; tick < 55; tick++) await s.ticks(1);
  const back = respawns.back();
  back.forEach((clone) => t.after(() => PluginManager.removeNpc(clone)));
  assert.deepEqual([...seen.messages, ...theirs], ["The vampyre is turned back into a human."], "one outcome");
  assert.equal(respawns.queued.length, 1, "one respawn");
  assert.equal(back.length, 1, "one vampyre back");
});

test("a vampyre the potion killed that leaves the world some other way leaves no drop and no respawn", async (t) => {
  const { s, seen, npc } = await world(t, { respawns: true });
  hold(s, npc);
  const respawns = respawnsOf(t, s, npc);
  Math.random = () => ROLL.dies;
  await pour(s, npc);
  await s.ticks(2);
  assert.deepEqual(seen.messages, ["The vampyre dies instantly."]);
  PluginManager.removeNpc(npc);
  await s.ticks(3);
  assert.deepEqual(seen.ground, []);
  assert.deepEqual(seen.events.filter(([name]) => name === "slayer:credit-kill"), []);
  assert.equal(respawns.queued.length, 0);
});

test("on a vampyre the potion has just killed a second dose does nothing", async (t) => {
  const { s, seen, npc } = await world(t, { inventory: [[DOSE_4, 1], [DOSE_4, 1]] });
  hold(s, npc);
  Math.random = () => ROLL.dies;
  s.sdk.client.write.useItemOnNpc(0, npc.getIndex());
  await s.ticks(3);
  assert.equal(npc.isDyingFunction() && npc.isRegistered(), true, "dying, still there");
  s.sdk.client.write.useItemOnNpc(1, npc.getIndex());
  await s.ticks(3);
  assert.deepEqual(seen.messages, ["The vampyre dies instantly."]);
  const pours = seen.animations.filter((id) => id === s.core.CacheDefinitions.getSeqId("burgh_human_capture_pour"));
  assert.equal(pours.length, 1, "one pour");
  assert.equal(s.player.getInventory().getAmount(DOSE_4), 1, "the second dose is kept");
});

test("a hold that ends between the pour and the outcome: no outcome, and the dose is kept", async (t) => {
  const { s, seen, npc } = await world(t);
  hold(s, npc);
  Math.random = () => ROLL.dies;
  await s.ticks(47);
  await pour(s, npc);
  assert.equal(npc.getId(), s.core.CacheDefinitions.getNpcId("burgh_vampire_juvenile_held"), "still held at the pour");
  await s.ticks(2);
  assert.equal(npc.getId(), s.core.CacheDefinitions.getNpcId("burgh_vampire_juvenile_3"), "the hold is over");
  assert.deepEqual(seen.messages, []);
  assert.equal(s.player.getInventory().getAmount(DOSE_4), 1);
});

test("human: the cured human faces the player as it thanks them", async (t) => {
  const { s, npc } = await world(t);
  const { CacheDefinitions } = s.core;
  const humanIds = ["ben", "liam", "miala", "verak"].map((name) => CacheDefinitions.getNpcId(`burgh_turned_vampyre_male_${name}`));
  const earlier = npcsAround(s, humanIds, NPC_TILE, 0); // other tests' humans, not yet gone
  hold(s, npc);
  Math.random = () => ROLL.human;
  await pour(s, npc);
  await s.ticks(2);
  const human = npcsAround(s, humanIds, NPC_TILE, 0).find((other) => !earlier.includes(other));
  assert.ok(human?.getInteractingMobile() === s.player, "it faces the player");
});

test("a logout on the thanks line puts the reward in the pack before the save (ours)", async (t) => {
  const { s, npc } = await world(t);
  hold(s, npc);
  Math.random = () => ROLL.human;
  await pour(s, npc);
  await s.ticks(2);
  const count = () => s.player.getInventory().getItems().filter((item) => item && item.getId() > 0).length;
  const before = count();
  const saved = [];
  const { GameConstants } = require("../dist/game/GameConstants");
  t.mock.method(GameConstants.PLAYER_PERSISTENCE, "cancelRequestedSave", () => {});
  t.mock.method(GameConstants.PLAYER_PERSISTENCE, "save", (player) => saved.push(count()));
  s.player.setAttribute("bot-skip-persistence", false);
  s.player.onLogout();
  assert.deepEqual(saved, [before + 1], "saved with the reward");
});

test("a server shutdown on the thanks line puts the reward in the pack before its save (ours)", async (t) => {
  const { s, npc } = await world(t);
  hold(s, npc);
  Math.random = () => ROLL.human;
  await pour(s, npc);
  await s.ticks(2);
  const count = () => s.player.getInventory().getItems().filter((item) => item && item.getId() > 0).length;
  const before = count();
  const saved = [];
  const { GameConstants } = require("../dist/game/GameConstants");
  t.mock.method(GameConstants.PLAYER_PERSISTENCE, "cancelRequestedSave", () => {});
  t.mock.method(GameConstants.PLAYER_PERSISTENCE, "save", (player) => { if (player === s.player) saved.push(count()); });
  s.player.setAttribute("bot-skip-persistence", false);
  t.after(() => s.player.setAttribute("bot-skip-persistence", true));
  // Server's graceful shutdown: the shutdown event, then every player saved.
  PluginManager.emitServerShutdown({ timestamp: Date.now() });
  s.core.World.savePlayers("shutdown");
  assert.deepEqual(saved, [before + 1], "saved with the reward");
});

test("a second cure on the first one's thanks line: both rewards (ours)", async (t) => {
  const { s, seen, npc } = await world(t, { inventory: [[DOSE_4, 1], [DOSE_4, 1]] });
  const other = spawn(t, s, "burgh_vampire_juvenile_3", [3729, 3357]);
  other.__skipDefaultRespawn = true;
  await s.ticks(1);
  hold(s, npc);
  hold(s, other);
  const carried = () => s.player.getInventory().getItems().reduce((sum, item) => sum + (item && item.getId() > 0 ? item.getAmount() : 0), 0);
  const before = carried();
  Math.random = () => ROLL.human; // the same reward row both times
  s.sdk.client.write.useItemOnNpc(0, npc.getIndex());
  await s.ticks(1);
  s.sdk.client.write.useItemOnNpc(1, other.getIndex());
  await s.ticks(2);
  assert.deepEqual(seen.messages, ["The vampyre is turned back into a human."], "the first thanks line is up");
  assert.equal(carried(), before);
  await s.ticks(1);
  assert.deepEqual(seen.messages, ["The vampyre is turned back into a human.", "The vampyre is turned back into a human."]);
  const first = carried() - before;
  assert.ok(first > 0, "the first reward as the second line replaces the first");
  s.sdk.client.write.continueDialog();
  await s.ticks(1);
  assert.equal(carried() - before, 2 * first, "and the second on its Continue");
});

test("Retainer on a feral one the potion made gives the wrong-target message and costs nothing", async (t) => {
  const { s, seen, npc, random } = await world(t, { equipment: ["Blisterwood flail"] });
  hold(s, npc);
  Math.random = () => ROLL.feral;
  await pour(s, npc);
  await s.ticks(2);
  Math.random = random;
  const feral = s.core.CacheDefinitions.getNpcId("burgh_vampire_juve_angry");
  assert.equal(npc.getId(), feral);
  npc.setHitpoints(10);
  seen.messages.length = 0;
  s.sdk.client.write.specialAttack();
  s.sdk.client.write.interactNpc(npc.getIndex(), "Attack");
  for (let tick = 0; tick < 8 && seen.messages.length === 0; tick++) await s.ticks(1);
  assert.deepEqual(seen.messages, ["This spell can only be used on vampyre juveniles or vampyre juvinates."]);
  assert.equal(s.player.getSpecialPercentage(), 100, "no drain");
  await s.ticks(1);
  assert.equal(npc.getId(), feral, "still feral");
});

/**
 * A feral outcome on `gameval`, with the player tolerant of the area's monsters (ten minutes in its regions) or not:
 * the ticks from the outcome to the feral's first claw and to its first facing of the player.
 */
async function feralFirstClaw(t, gameval, tolerant) {
  const { s, npc, random } = await world(t, { gameval });
  const { World } = s.core;
  const here = { x: PLAYER_TILE[0], y: PLAYER_TILE[1], z: 0 };
  s.player.setAttribute("npc-aggression:tolerance", { older: here, newer: { ...here }, ticks: tolerant ? 1000 : 0 });
  // The player takes a turn every tick, as one with a client does (an idle bot's turns are spread out, which would
  // move the aggression pass with the test order).
  t.mock.method(World, "resolveBotProcessStride", () => 1);
  hold(s, npc);
  const claws = [];
  const animate = npc.performAnimation;
  npc.performAnimation = function (animation) {
    claws.push(World.getProcessCycle());
    return animate.call(this, animation);
  };
  Math.random = () => ROLL.feral;
  await pour(s, npc);
  await s.ticks(2);
  Math.random = random;
  const outcomeAt = World.getProcessCycle();
  assert.ok(npc.getCurrentDefinition().getName() === "Feral Vampyre", "feral");
  let facedAt = npc.getInteractingMobile() === s.player ? outcomeAt : null;
  for (let tick = 0; tick < 6; tick++) {
    await s.ticks(1);
    if (facedAt == null && npc.getInteractingMobile() === s.player) facedAt = World.getProcessCycle();
  }
  return { claw: claws.find((cycle) => cycle >= outcomeAt) - outcomeAt, faced: facedAt - outcomeAt };
}

test("feral: with a player tolerant of the area it turns to them and claws three ticks after the outcome, in every family (391 t10737 to t10740)", async (t) => {
  for (const gameval of ["burgh_vampire_juvenile_3", "sang_myq3_male_juvinate", "templetrek_vampire_1"]) {
    assert.deepEqual(await feralFirstClaw(t, gameval, true), { claw: 3, faced: 3 }, gameval);
  }
});

test("feral: a player not yet tolerant of the area is attacked sooner, by its aggression (399 t262 to t263)", async (t) => {
  assert.deepEqual(await feralFirstClaw(t, "burgh_vampire_juvenile_3", false), { claw: 1, faced: 0 });
});

test("feral: it turns into its feral form at full hitpoints and attacks; killed, it comes back 49 ticks after it left", async (t) => {
  const { s, seen, npc, random } = await world(t, { respawns: true });
  const { CacheDefinitions, World } = s.core;
  hold(s, npc);
  Math.random = () => ROLL.feral;
  await pour(s, npc);
  await s.ticks(2);
  Math.random = random;
  assert.deepEqual(seen.messages, ["The vampyre becomes feral."]);
  assert.equal(npc.getId(), CacheDefinitions.getNpcId("burgh_vampire_juve_angry"));
  assert.equal(npc.getHitpoints(), npc.getMaxHitpoints(), "full hitpoints");
  await s.ticks(3);
  assert.ok(npc.getCombat().getTarget() === s.player, "it goes for the player");
  npc.getCombat().addDamage(s.player, npc.getHitpoints());
  npc.setHitpoints(0);
  assert.equal(npc.isDyingFunction(), true, "a feral one dies, it does not turn to mist");
  while (npc.isRegistered()) await s.ticks(1);
  const removedAt = World.getProcessCycle();
  assert.equal(seen.deaths.length, 1, "a death of its own: its drop and its Slayer kill");
  const id = CacheDefinitions.getNpcId("burgh_vampire_juvenile_3");
  const back = () => npcsAround(s, [id], NPC_TILE, 0).find((other) => other !== npc);
  while (!back() && World.getProcessCycle() - removedAt < 60) await s.ticks(1);
  const clone = back();
  assert.ok(clone, "it comes back");
  t.after(() => PluginManager.removeNpc(clone));
  assert.equal(World.getProcessCycle() - removedAt, 49);
});

/** Kills `npc` with every roll at 0 (each table's first row) and returns the ids that land on the ground. */
async function killedDrops(s, seen, npc) {
  const random = Math.random;
  seen.ground.length = 0;
  Math.random = () => 0;
  npc.getCombat().addDamage(s.player, npc.getHitpoints());
  npc.setHitpoints(0);
  for (let tick = 0; tick < 8 && npc.isRegistered(); tick++) await s.ticks(1);
  await s.ticks(1);
  Math.random = random;
  return seen.ground.map((pile) => pile.getItem().getId());
}

test("feral: killed, one the potion made drops only vampyre dust (Wiki: Feral Vampyre; 391 t10794, 399 t306)", async (t) => {
  const { s, seen, npc, random } = await world(t);
  hold(s, npc);
  Math.random = () => ROLL.feral;
  await pour(s, npc);
  await s.ticks(2);
  Math.random = random;
  assert.equal(npc.getId(), s.core.CacheDefinitions.getNpcId("burgh_vampire_juve_angry"));
  assert.deepEqual(await killedDrops(s, seen, npc), [ItemIdentifiers.VAMPYRE_DUST]);
});

test("a Haunted Woods feral vampyre still drops from its own table", async (t) => {
  const { s, seen } = await world(t);
  const feral = spawn(t, s, "vampire_juve", [3731, 3358]);
  feral.__skipDefaultRespawn = true;
  await s.ticks(1);
  const drops = await killedDrops(s, seen, feral);
  assert.ok(drops.includes(ItemIdentifiers.VAMPYRE_DUST), "its dust");
  assert.ok(drops.some((id) => id !== ItemIdentifiers.VAMPYRE_DUST), `and a table drop (${drops})`);
});

test("a Darkmeyer juvinate always dies, whatever the roll", async (t) => {
  const { s, seen, npc } = await world(t, { gameval: "darkm_juvinate_01" });
  hold(s, npc);
  Math.random = () => ROLL.human;
  await pour(s, npc);
  await s.ticks(2);
  assert.deepEqual(seen.messages, ["The vampyre dies instantly."]);
});

test("the last dose leaves a vial", async (t) => {
  const { s, npc } = await world(t, { inventory: [[DOSE_1, 1]] });
  hold(s, npc);
  Math.random = () => ROLL.dies;
  await pour(s, npc, DOSE_1);
  await s.ticks(2);
  assert.equal(s.player.getInventory().getAmount(ItemIdentifiers.VIAL), 1);
  assert.equal(s.player.getInventory().getAmount(DOSE_1), 0);
});

test("Temple Trekking counts a cured juvinate as a kill, and its human stands in the trek's room", async (t) => {
  const { s, seen, random } = await world(t, { gameval: "burgh_vampire_juvenile_3" });
  const { CacheDefinitions } = s.core;
  const npc = spawn(t, s, "templetrek_vampire_1", [3731, 3358]);
  const spawned = [];
  const trek = {
    ended: false, route: "1", points: 0,
    room: { key: "vampyres", monsters: new Set([npc]), kills: 0, complete: false },
    area: { templateOf: (location) => [location.getX(), location.getY(), 0] },
    addPoints(points) { this.points += points; },
    despawn(other) { PluginManager.removeNpc(other); },
    spawn(id, [x, y], extra) {
      const human = PluginManager.spawnNpc({ id, x, y, z: 0, ...extra });
      spawned.push({ human, extra });
      t.after(() => PluginManager.removeNpc(human));
      return human;
    },
  };
  npc.__templeTrek = trek;
  await s.ticks(1);
  hold(s, npc);
  Math.random = () => ROLL.human;
  await pour(s, npc);
  await s.ticks(2);
  Math.random = random;
  assert.deepEqual(seen.messages, ["The vampyre is turned back into a human."]);
  assert.equal(trek.room.kills, 1);
  assert.equal(trek.points, 325, "the route's kill points");
  assert.equal(trek.room.complete, true, "the room can end");
  assert.equal(npc.isRegistered(), false);
  assert.equal(spawned.length, 1);
  const trekHumans = ["ben", "liam", "miala", "verak"].map((name) => CacheDefinitions.getNpcId(`trek_turned_vampyre_male_${name}`));
  assert.ok(trekHumans.includes(spawned[0].human.getId()));
});

test("Talk-to on a cured Burgh de Rott human plays its talking-to-them-again line", async (t) => {
  const { s } = await world(t);
  const human = spawn(t, s, "burgh_turned_vampyre_male_miala", [3732, 3358]);
  const variant = PluginManager.emitNpcDialogueVariant({ player: s.player, npc: human, npcId: human.getId() });
  assert.equal(variant, "standard-dialogue-talking-to-them-again");
});
