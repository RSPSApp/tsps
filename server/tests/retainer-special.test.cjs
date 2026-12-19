// Run after `yarn build`: node --test tests/retainer-special.test.cjs
//
// The Retainer special attack (Rod of Ivandis and the Ivandis, blisterwood and hallowed flails) and the hold it puts on a
// vampyre juvenile or juvinate (plugins/combat/specials/Retainer.SpecialAttack.js, plugins/npcs/vampyrejuveniles/), played
// through the orb and Attack clicks in a headless world. Recorded: rsprox 391 t6995-t6998, 399 t47-t52, 2503 t221-t223.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
const { Projectile } = require("../dist/game/model/Projectile");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");

const PLAYER_TILE = [3730, 3357];
const NPC_TILE = [3730, 3358];
const FIGHTER = { attack: 99, strength: 99, defence: 99, hitpoints: 99 };
const ROD_IDS = [7639, 7640, 7641, 7642, 7643, 7644, 7645, 7646, 7647, 7648];
const FLAIL_IDS = [ItemIdentifiers.IVANDIS_FLAIL, ItemIdentifiers.BLISTERWOOD_FLAIL, ItemIdentifiers.HALLOWED_FLAIL];

function cacheIds(core) {
  const { CacheDefinitions } = core;
  return {
    juvenile: CacheDefinitions.getNpcId("burgh_vampire_juvenile_3"),
    juvenileHeld: CacheDefinitions.getNpcId("burgh_vampire_juvenile_held"),
    meiyerditch: CacheDefinitions.getNpcId("sang_myq3_male_juvinate"),
    meiyerditchHeld: CacheDefinitions.getNpcId("sang_myq3_male_juvinate_held"),
    trekking: CacheDefinitions.getNpcId("templetrek_vampire_1"),
    feral: CacheDefinitions.getNpcId("burgh_vampire_juve_angry"),
    cast: CacheDefinitions.getSeqId("burgh_human_holding_cast"),
    hallowedCast: CacheDefinitions.getSeqId("burgh_human_holding_cast_hallowed_flail"),
    burghHold: CacheDefinitions.getSeqId("burgh_human_holding_capture_start"),
    meiyerditchHold: CacheDefinitions.getSeqId("myq3_juvinate_juvenile_holding_capture_start"),
    playerSpot: CacheDefinitions.getSpotanimId("burgh_holding_cast_player_spot"),
    holdHit: CacheDefinitions.getSpotanimId("burgh_hold_hit"),
    travel: CacheDefinitions.getSpotanimId("burgh_hold_travel"),
  };
}

/** Records what a mobile plays and is told. */
function spy(t, mobile) {
  const seen = { animations: [], graphics: [], slotGraphics: [], messages: [] };
  const restore = [];
  const wrap = (name, record) => {
    const original = mobile[name];
    mobile[name] = function (...args) {
      record(...args);
      return original.apply(this, args);
    };
    restore.push(() => { mobile[name] = original; });
  };
  wrap("performAnimation", (animation) => seen.animations.push(animation?.getId?.()));
  wrap("performGraphic", (graphic) => seen.graphics.push(graphic));
  if (mobile.isPlayer()) {
    wrap("performGraphicInSlot", (slot, graphic) => seen.slotGraphics.push({ slot, graphic }));
    wrap("sendMessage", (message) => seen.messages.push(message));
  }
  t.after(() => restore.forEach((undo) => undo()));
  return seen;
}

function spawn(t, id, [x, y], hitpoints) {
  const npc = PluginManager.spawnNpc({ id, x, y, z: 0, wanderRadius: 0 });
  assert.ok(npc, `spawned ${id}`);
  t.after(() => PluginManager.removeNpc(npc));
  if (hitpoints != null) npc.setHitpoints(hitpoints);
  return npc;
}

async function fighter(t, weapon) {
  const s = await scenario(t, { at: PLAYER_TILE, skills: FIGHTER, equipment: [weapon], specialEnergy: 100 });
  s.sdk.client.read.getNearbyNpcs(); // the client starts reading the NPCs it is sent
  await s.ticks(1);
  return s;
}

/** Orb, then Attack: steps until the special has resolved (drained or refused). Returns the tick it did. */
async function castAt(s, npc, seen) {
  await s.ticks(1); // the client sees the NPC
  s.sdk.client.write.specialAttack();
  s.sdk.client.write.interactNpc(npc.getIndex(), "Attack");
  for (let tick = 1; tick <= 12; tick++) {
    await s.ticks(1);
    if (s.player.getSpecialPercentage() < 100 || seen.messages.length > 0) return tick;
  }
  assert.fail("the special never resolved");
}

test("the special is Retainer on every rod charge and on the three flails, for 10% energy", async () => {
  await boot();
  for (const id of [...ROD_IDS, ...FLAIL_IDS]) {
    const special = CombatSpecial.getForWeaponId(id);
    assert.equal(special?.getId(), "retainer", `item ${id}`);
    assert.equal(special.getDrainAmountForWeaponId(id), 10, `item ${id}`);
  }
});

/** Records every projectile sent. */
function projectilesSent(t) {
  const projectiles = [];
  const send = Projectile.prototype.sendProjectile;
  Projectile.prototype.sendProjectile = function () {
    projectiles.push(this);
    return send.call(this);
  };
  t.after(() => { Projectile.prototype.sendProjectile = send; });
  return projectiles;
}

/** Records the ids of the sounds sent to `player`. */
function soundsSent(t, s) {
  const sounds = [];
  const send = s.core.Sounds.sendSound;
  t.mock.method(s.core.Sounds, "sendSound", function (entity, sound) {
    if (entity === s.player) sounds.push(sound.getId());
    return send.call(this, entity, sound);
  });
  return sounds;
}

test("a hold casts on the attack tick and holds the vampyre a tick later, as recorded", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 30); // 30 of 60: half its hitpoints
  const player = spy(t, s.player);
  const vampyre = spy(t, npc);
  const projectiles = projectilesSent(t);
  const sounds = soundsSent(t, s);

  await castAt(s, npc, player);
  assert.equal(s.player.getSpecialPercentage(), 90, "10% energy");
  assert.equal(s.player.isSpecialActivated(), false, "the orb is off");
  assert.ok(player.animations.includes(ids.cast), "burgh_human_holding_cast");
  assert.ok(sounds.includes(1711), "synth 1711");
  assert.equal(npc.getId(), ids.juvenile, "not held yet on the cast tick");
  assert.deepEqual(player.messages, []);

  await s.ticks(1);
  assert.equal(npc.getId(), ids.juvenileHeld, "held the tick after the cast");
  assert.ok(vampyre.animations.includes(ids.burghHold), "burgh_human_holding_capture_start");
  const hit = vampyre.graphics.find((graphic) => graphic.id === ids.holdHit);
  assert.ok(hit, "burgh_hold_hit");
  assert.equal(hit.delay, 256);
  assert.equal(hit.height, 124);
  const spot = player.slotGraphics.find(({ graphic }) => graphic?.id === ids.playerSpot);
  assert.ok(spot, "burgh_holding_cast_player_spot");
  assert.equal(spot.slot, 1);
  assert.equal(spot.graphic.height, 64);
  const travel = projectiles.find((projectile) => projectile.projectileId === ids.travel);
  assert.ok(travel, "projectile burgh_hold_travel");
  assert.deepEqual([travel.getTiming().startCycleOffset, travel.getTiming().endCycleOffset, travel.startHeight, travel.endHeight], [51, 56, 43, 31]);
  assert.equal(npc.getHitpoints(), 30, "the hold keeps its hitpoints");

  await s.ticks(1);
  assert.equal(s.player.getCombat().getTarget(), null, "the player stops attacking a tick later");
});

test("a walk click on the tick after the cast is ignored, and one a tick later is not (2503 t222)", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 30);
  const player = spy(t, s.player);
  await castAt(s, npc, player);
  const at = s.player.getLocation().clone();
  s.sdk.client.write.walk(PLAYER_TILE[0] - 3, PLAYER_TILE[1]);
  await s.ticks(1);
  assert.ok(s.player.getLocation().equals(at), "the click on the hold's tick does not move the player");
  s.sdk.client.write.walk(PLAYER_TILE[0] - 3, PLAYER_TILE[1]);
  await s.ticks(1);
  assert.ok(!s.player.getLocation().equals(at), "a click on the next tick does");
});

test("another system cancelling the player's tasks after the cast leaves no lock behind", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 30);
  const player = spy(t, s.player);
  await castAt(s, npc, player);
  s.core.TaskManager.cancelTasks(s.player);
  await s.ticks(2);
  assert.equal(s.player.getMovementQueue().isMovementBlocked(), false, "free to walk two ticks after the cast");
  assert.equal(s.player.getSpecialPercentage(), 90);
  assert.equal(npc.getId(), ids.juvenileHeld, "the hold still lands");
});

test("a player held still by something else stays held still after the cast", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 30);
  const player = spy(t, s.player);
  await s.ticks(1);
  s.player.getMovementQueue().setBlockMovement(true);
  t.after(() => s.player.getMovementQueue().setBlockMovement(false));
  await castAt(s, npc, player);
  assert.equal(s.player.getSpecialPercentage(), 90, "the cast goes ahead");
  await s.ticks(3);
  assert.equal(s.player.getMovementQueue().isMovementBlocked(), true, "the other hold is left alone");
});

test("a lock another system takes on the cast tick is left alone at T+2 and T+3", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 30);
  const player = spy(t, s.player);
  await castAt(s, npc, player);
  s.player.getMovementQueue().setBlockMovement(true); // another system holds the player still on the cast tick
  t.after(() => s.player.getMovementQueue().setBlockMovement(false));
  await s.ticks(2);
  assert.equal(s.player.getMovementQueue().isMovementBlocked(), true, "still held still at T+2");
  await s.ticks(1);
  assert.equal(s.player.getMovementQueue().isMovementBlocked(), true, "and at T+3");
});

test("the held vampyre faces the player on the hold tick and lets go a tick later, with the player", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 30);
  const player = spy(t, s.player);
  await castAt(s, npc, player);
  await s.ticks(1);
  assert.equal(npc.getId(), ids.juvenileHeld);
  assert.ok(npc.getInteractingMobile() === s.player, "it faces the player on the hold tick (391 t6997, 2503 t222)");
  await s.ticks(1);
  assert.ok(npc.getInteractingMobile() == null, "and lets go a tick later (391 t6998, 399 t52, 2503 t223)");
  assert.ok(s.player.getInteractingMobile() == null, "as the player does");
});

test("a held vampyre does not attack and does not move, and the hold ends silently after 50 ticks", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 20);
  const method = CombatFactory.getMethod(npc);
  assert.equal(CombatFactory.canAttack(npc, method, s.player, false, false), CanAttackResponse.CAN_ATTACK, "it may attack before the hold");
  npc.getCombat().attack(s.player);
  const targetOnHold = [];
  const emit = PluginManager.emitCustomEvent;
  t.mock.method(PluginManager, "emitCustomEvent", function (name, payload) {
    const result = emit.call(this, name, payload);
    if (name === "vampyres:hold") targetOnHold.push(payload.npc.getCombat().getTarget());
    return result;
  });
  const player = spy(t, s.player);
  await castAt(s, npc, player);
  assert.ok(npc.getCombat().getTarget() === s.player, "it fights the player up to the hold");
  await s.ticks(1);
  assert.equal(npc.getId(), ids.juvenileHeld);
  assert.ok(targetOnHold.length === 1 && targetOnHold[0] === null, "held, it drops its target at once");
  assert.notEqual(CombatFactory.canAttack(npc, method, s.player, false, false), CanAttackResponse.CAN_ATTACK, "held, it may not");
  assert.equal(npc.getMovementQueue().isMovementBlocked(), true, "held, it stands still");

  await s.ticks(49);
  assert.equal(npc.getId(), ids.juvenileHeld, "still held 49 ticks on");
  await s.ticks(1);
  assert.equal(npc.getId(), ids.juvenile, "back to its own form 50 ticks after the hold");
  assert.equal(CombatFactory.canAttack(npc, method, s.player, false, false), CanAttackResponse.CAN_ATTACK);
  assert.deepEqual(player.messages, [], "no message when it ends");
});

test("above half its hitpoints the special refuses on the attack tick: no drain, no animation, no hold", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 31); // 31 of 60
  const player = spy(t, s.player);
  await castAt(s, npc, player);
  assert.deepEqual(player.messages, ["This spell only works against vampyres with less than half of their health remaining."]);
  assert.equal(s.player.getSpecialPercentage(), 100);
  assert.equal(s.player.isSpecialActivated(), false);
  assert.ok(!player.animations.includes(ids.cast));
  await s.ticks(2);
  assert.equal(npc.getId(), ids.juvenile);
});

test("after a refusal the player keeps attacking without a new click (ours)", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 60);
  const player = spy(t, s.player);
  await castAt(s, npc, player);
  assert.equal(player.messages.length, 1, "refused");
  player.animations.length = 0;
  for (let tick = 0; tick < 6 && player.animations.length === 0; tick++) await s.ticks(1);
  assert.ok(s.player.getCombat().getTarget() === npc, "still its target");
  assert.ok(player.animations.length > 0 && !player.animations.includes(ids.cast), "a normal swing follows");
});

test("anything without a held form, and a vampyre held already, gets the wrong-target message", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const feral = spawn(t, ids.feral, NPC_TILE, 1);
  const player = spy(t, s.player);
  await castAt(s, feral, player);
  assert.deepEqual(player.messages, ["This spell can only be used on vampyre juveniles or vampyre juvinates."]);
  assert.equal(s.player.getSpecialPercentage(), 100);
  PluginManager.removeNpc(feral);

  const held = spawn(t, ids.juvenile, NPC_TILE, 10);
  PluginManager.emitCustomEvent("vampyres:hold", { player: s.player, npc: held, held: false });
  assert.equal(held.getId(), ids.juvenileHeld);
  player.messages.length = 0;
  await s.ticks(6);
  await castAt(s, held, player);
  assert.deepEqual(player.messages, ["This spell can only be used on vampyre juveniles or vampyre juvinates."]);
  assert.equal(s.player.getSpecialPercentage(), 100);
});

test("a second cast on the same tick gets the wrong-target message and costs nothing", async (t) => {
  const first = await fighter(t, "Blisterwood flail");
  const second = await scenario(t, { at: [3731, 3358], skills: FIGHTER, equipment: [ItemIdentifiers.ROD_OF_IVANDIS_5_], specialEnergy: 100 });
  second.sdk.client.read.getNearbyNpcs();
  const ids = cacheIds(first.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 30);
  const projectiles = projectilesSent(t);
  const one = spy(t, first.player);
  const other = spy(t, second.player);
  await first.ticks(1);
  for (const s of [first, second]) {
    s.sdk.client.write.specialAttack();
    s.sdk.client.write.interactNpc(npc.getIndex(), "Attack");
  }
  for (let tick = 0; tick < 12 && first.player.getSpecialPercentage() === 100; tick++) await first.ticks(1);
  assert.equal(first.player.getSpecialPercentage(), 90, "the first cast holds");
  assert.deepEqual(other.messages, ["This spell can only be used on vampyre juveniles or vampyre juvinates."], "the second is refused that tick");
  assert.equal(second.player.getSpecialPercentage(), 100);
  await first.ticks(1);
  assert.equal(npc.getId(), ids.juvenileHeld);
  assert.equal(projectiles.length, 1, "one projectile");
  assert.equal(second.player.getEquipment().get(first.core.Equipment.WEAPON_SLOT).getId(), ItemIdentifiers.ROD_OF_IVANDIS_5_, "no charge spent");
  assert.deepEqual(one.messages, []);
});

test("a vampyre gone before the hold lands takes no projectile and no rod charge", async (t) => {
  const s = await fighter(t, ItemIdentifiers.ROD_OF_IVANDIS_5_);
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 30);
  const player = spy(t, s.player);
  const projectiles = projectilesSent(t);
  await castAt(s, npc, player);
  PluginManager.removeNpc(npc);
  await s.ticks(2);
  assert.equal(s.player.getSpecialPercentage(), 90, "the cast's energy is spent");
  assert.deepEqual(projectiles, []);
  assert.deepEqual(player.slotGraphics, []);
  assert.equal(s.player.getEquipment().get(s.core.Equipment.WEAPON_SLOT).getId(), ItemIdentifiers.ROD_OF_IVANDIS_5_);
});

test("a hold that never lands keeps the vampyre from other casts for that tick only", async (t) => {
  const first = await fighter(t, "Blisterwood flail");
  const second = await scenario(t, { at: [3731, 3358], skills: FIGHTER, equipment: ["Blisterwood flail"], specialEnergy: 100 });
  second.sdk.client.read.getNearbyNpcs();
  const ids = cacheIds(first.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 30);
  const one = spy(t, first.player);
  const other = spy(t, second.player);
  await castAt(first, npc, one);
  first.player.setRegistered(false); // the caster is gone before the hold lands
  await first.ticks(1);
  first.player.setRegistered(true);
  assert.equal(npc.getId(), ids.juvenile, "no hold");
  second.sdk.client.write.specialAttack();
  second.sdk.client.write.interactNpc(npc.getIndex(), "Attack");
  await first.ticks(1);
  assert.deepEqual(other.messages, [], "a cast on the next tick is not refused");
  assert.equal(second.player.getSpecialPercentage(), 90);
  await first.ticks(1);
  assert.equal(npc.getId(), ids.juvenileHeld, "and holds");
});

test("a player gone before the hold lands holds nothing", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 30);
  const player = spy(t, s.player);
  await castAt(s, npc, player);
  s.player.setRegistered(false);
  await s.ticks(1);
  s.player.setRegistered(true);
  assert.equal(npc.getId(), ids.juvenile, "not held");
});

test("a Meiyerditch juvinate takes its own held form and hold animation", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.meiyerditch, NPC_TILE, 40); // 40 of 85
  const player = spy(t, s.player);
  const vampyre = spy(t, npc);
  await castAt(s, npc, player);
  await s.ticks(1);
  assert.equal(npc.getId(), ids.meiyerditchHeld);
  assert.ok(vampyre.animations.includes(ids.meiyerditchHold), "myq3_juvinate_juvenile_holding_capture_start");
});

test("the rod spends a charge on a hold, and its last charge leaves rod dust in the weapon slot", async (t) => {
  for (const [rod, next] of [[ItemIdentifiers.ROD_OF_IVANDIS_10_, ItemIdentifiers.ROD_OF_IVANDIS_9_], [ItemIdentifiers.ROD_OF_IVANDIS_1_, ItemIdentifiers.ROD_DUST]]) {
    const s = await fighter(t, rod);
    const ids = cacheIds(s.core);
    const npc = spawn(t, ids.juvenile, NPC_TILE, 30);
    const player = spy(t, s.player);
    await castAt(s, npc, player);
    assert.ok(player.animations.includes(ids.cast), "the rod casts burgh_human_holding_cast");
    await s.ticks(1);
    assert.equal(s.player.getEquipment().get(s.core.Equipment.WEAPON_SLOT).getId(), next, "the charge goes as the hold lands");
    PluginManager.removeNpc(npc);
  }
});

test("a refusal leaves the rod's charges alone", async (t) => {
  const s = await fighter(t, ItemIdentifiers.ROD_OF_IVANDIS_5_);
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 60);
  const player = spy(t, s.player);
  await castAt(s, npc, player);
  assert.equal(player.messages.length, 1);
  assert.equal(s.player.getEquipment().get(s.core.Equipment.WEAPON_SLOT).getId(), ItemIdentifiers.ROD_OF_IVANDIS_5_);
});

test("the hallowed flail casts with its own animation", async (t) => {
  const s = await fighter(t, "Hallowed flail");
  const ids = cacheIds(s.core);
  const npc = spawn(t, ids.juvenile, NPC_TILE, 30);
  const player = spy(t, s.player);
  await castAt(s, npc, player);
  assert.ok(player.animations.includes(ids.hallowedCast), "burgh_human_holding_cast_hallowed_flail");
});

test("Temple Trekking leaves a held juvinate out of its fight", async (t) => {
  const s = await fighter(t, "Blisterwood flail");
  const ids = cacheIds(s.core);
  const { tickCombat } = require("../plugins/minigames/templetrekking/Combat.TempleTrekking");
  const free = spawn(t, ids.trekking, NPC_TILE, 50);
  const held = spawn(t, ids.trekking, [3731, 3358], 20);
  PluginManager.emitCustomEvent("vampyres:hold", { player: s.player, npc: held, held: false });
  const trek = { tickCount: 100, player: s.player, npc: null };
  tickCombat(trek, { monsters: new Set([free, held]) });
  assert.equal(free.getCombat().getTarget(), s.player, "an unheld one goes for the player");
  assert.equal(held.getCombat().getTarget(), null, "a held one goes for nobody");
});
