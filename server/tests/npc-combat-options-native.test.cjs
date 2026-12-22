// Run after `yarn build`: node --test tests/npc-combat-options-native.test.cjs
// A menu option a plugin registers as a combat option (api.registerNpcCombatOption) starts a fight only on the NPCs
// it was registered for. The Royal Titans' fire walls, the Great Olm's (rsprox 234/00820 tick 6345: a click douses)
// and Tempoross' fires all have "Douse". Every plugin loaded, real Players, and clicks and casts sent as packets.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const { HitQueue } = require("../dist/game/content/combat/hit/HitQueue");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");

const OLM_FIRE = 7558, TEMPOROSS_FIRE = 8643, TITAN_FIRE = 14152, TITAN_ICE = 14153, ENAKHRA_ICE = 3573;
const WATER_GOURD = 20801;
let core;

before(async () => {
  await h.setup([[1234, 3566]]);
  core = h.core;
});
after(() => h.teardown());

/** A level 99 player whose combat is processed too: a World.process turn. */
function fighter(t, at) {
  const f = h.actor(t, { at, done: [] });
  for (const skill of core.Skill.values()) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  f.player.setMultiCombat?.(true);
  return f;
}

/** Ticks in World.process's order, combat, hits and the NPC queues included; `others` take their turns too. */
function ticks(f, count, others = []) {
  const { World, TaskManager } = core;
  const all = [f, ...others];
  for (let i = 0; i < count; i++) {
    for (const each of all) each.tick++;
    World.processCycle++;
    for (const npc of World.getAddNPCQueue().splice(0)) World.getNpcs().add(npc);
    TaskManager.process();
    for (const { connection, player } of all) {
      connection.processTurnPackets();
      TaskManager.processWalkTo(player.getIndex());
      player.getCombat().preMovementProcess();
      player.getMovementQueue().process();
      player.getCombat().postMovementProcess();
    }
    HitQueue.processAll(World.processCycle);
    for (const npc of World.getRemoveNPCQueue().splice(0)) World.getNpcs().remove(npc);
    for (const { player } of all) {
      player.getSession().flushClient(World.processCycle);
      player.resetUpdating();
    }
  }
}

const said = (f, from) => f.messages.slice(from).map(({ text }) => text);

/** The NPC's own `option`, as the client sends the click. */
async function click(f, npc, option) {
  const clickType = npc.getCurrentDefinition(f.player).getActions().findIndex((each) => each?.toLowerCase() === option) + 1;
  assert.ok(clickType > 0, `NPC ${npc.getId()} has ${option}`);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
}

/** Uses the player's first `itemId` on the NPC. */
async function useItem(f, npc, itemId) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  assert.ok(slot >= 0, `has item ${itemId}`);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot, widgetId: 149 << 16 }]);
}

/** Casts `name` on the NPC, with its runes in the inventory. */
async function cast(f, npc, name) {
  const spell = core.CombatSpells.getCombatSpellByName(name);
  const widget = core.CacheDefinitions.getSpellByName(name);
  for (const rune of spell.itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
  await f.connection.dispatch([{ type: "spell_on_npc", targetIndex: npc.getIndex(), spellWidget: widget.widgetId, spellChild: -1, spellItemId: widget.itemId }]);
}

test("the registered options count only for their own NPCs, among every NPC in the cache", () => {
  const wanted = {
    charge: [9435, 9436, 9438, 9439, 9441, 9442, 9444, 9445], // the Nightmare's totems
    douse: [TITAN_FIRE],
    melt: [TITAN_ICE],
    "smash-ice": [706, 707], // Desert Treasure I's frozen trolls
  };
  const found = {};
  const others = [];
  for (let id = 0; id < core.CacheDefinitions.getCounts().npcs; id++) {
    const definition = NpcDefinition.forId(id);
    for (const action of definition.getActions() ?? []) {
      const option = action?.toLowerCase();
      if (!wanted[option]) continue;
      if (NpcDefinition.isCombatOption(action, id)) (found[option] ??= []).push(id);
      else others.push([id, definition.isAttackable()]);
    }
  }
  assert.deepEqual(found, wanted);
  assert.deepEqual(others, [[ENAKHRA_ICE, false], [OLM_FIRE, false], [TEMPOROSS_FIRE, false]]);
  assert.equal(NpcDefinition.isCombatOption("Attack", OLM_FIRE), true, "Attack counts for every NPC");
});

/** A raider in the Great Olm's chamber, and a fire wall flame `away` tiles east of them. */
function atOlm(t) {
  const Raid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  const Parties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
  const f = fighter(t, [1234, 3566, 0]);
  const party = new Parties.Party(f.player, { key: f.player.getUsername() });
  const raid = new Raid.Raid(party);
  party.raid = raid;
  raid.build();
  raid.players.add(f.player);
  f.player.setAttribute(Raid.ATTR_RAID, raid);
  raid.map.enter(f.player);
  raid.start();
  t.after(() => raid.destroy());
  f.player.moveTo(raid.map.olmTile(3230, 5740));
  f.player.needsPlacement = false;
  ticks(f, 2);
  f.flame = (away) => {
    const at = f.player.getLocation();
    const npc = raid.olmRoom.spawnNpc(OLM_FIRE, new core.Location(at.getX() + away, at.getY(), at.getZ()), { scale: false });
    npc.__coxFireWall = true; // as the fire wall marks its flames
    ticks(f, 1);
    return npc;
  };
  f.join = () => {
    const other = fighter(t, [1234, 3566, 0]);
    raid.players.add(other.player);
    other.player.setAttribute(Raid.ATTR_RAID, raid);
    raid.map.enter(other.player);
    other.player.moveTo(f.player.getLocation().clone());
    other.player.needsPlacement = false;
    return other;
  };
  return f;
}

test("Douse on the Great Olm's flame douses it, from beside it and from a distance", async (t) => {
  const f = atOlm(t);
  for (const away of [1, 4]) {
    const fire = f.flame(away);
    f.player.getInventory().add(new core.Item(WATER_GOURD, 1), false);
    const from = f.messages.length, at = f.player.getLocation().clone();
    await click(f, fire, "douse");
    ticks(f, 4);
    assert.deepEqual(said(f, from), ["You douse the flame."], `${away} away`);
    assert.equal(f.player.getInventory().getAmount(WATER_GOURD), 0);
    assert.equal(fire.isRegistered(), false, "the flame goes");
    assert.ok(f.player.getLocation().equals(at), "in reach: no step");
    assert.equal(f.player.getCombat().getTarget(), null, "no fight");
  }
});

test("Douse with nothing to douse with says so, as live does", async (t) => {
  const f = atOlm(t);
  const fire = f.flame(1);
  const from = f.messages.length;
  await click(f, fire, "douse");
  ticks(f, 2);
  assert.deepEqual(said(f, from), ["The magical fire doesn't seem likely to be affected by anything you're carrying."]);
  assert.equal(fire.isRegistered(), true);
});

// rsprox 227/910534 ticks 5777-5778: five clicks on a flame 9 tiles away and three more a tick later
// give one message and no step.
test("more clicks on a flame that is already doused do nothing", async (t) => {
  const f = atOlm(t);
  for (const away of [1, 4]) {
    const fire = f.flame(away);
    f.player.getInventory().add(new core.Item(WATER_GOURD, 3), false);
    const from = f.messages.length, at = f.player.getLocation().clone();
    await click(f, fire, "douse");
    await click(f, fire, "douse");
    for (let tick = 1; fire.isRegistered(); tick++) {
      assert.ok(tick < 5, "the flame goes");
      ticks(f, 1);
      if (fire.isRegistered()) await click(f, fire, "douse");
    }
    ticks(f, 3);
    assert.deepEqual(said(f, from), ["You douse the flame."], `${away} away`);
    assert.ok(f.player.getLocation().equals(at), "no step");
    assert.equal(f.player.getInventory().getAmount(WATER_GOURD), 2, "one gourd used");
    f.player.getInventory().deleteNumber(WATER_GOURD, 2);
  }
});

test("water or a spell used on a flame that is already doused does nothing, and costs nothing", async (t) => {
  const f = atOlm(t);
  const fire = f.flame(1);
  f.player.getInventory().add(new core.Item(WATER_GOURD, 2), false);
  const from = f.messages.length, at = f.player.getLocation().clone();
  await useItem(f, fire, WATER_GOURD);
  await useItem(f, fire, WATER_GOURD);
  ticks(f, 1);
  await cast(f, fire, "Water Bolt");
  const runes = () => core.CombatSpells.getCombatSpellByName("Water Bolt").itemsRequired(f.player).map((rune) => f.player.getInventory().getAmount(rune.getId()) - rune.getAmount());
  assert.ok(runes().every((left) => left >= 0), `no runes used: ${runes()}`);
  ticks(f, 4);
  assert.deepEqual(said(f, from), ["You douse the flame."]);
  assert.equal(f.player.getInventory().getAmount(WATER_GOURD), 1, "one gourd used");
  assert.ok(f.player.getLocation().equals(at), "no step");
  assert.equal(f.player.getCombat().getTarget(), null, "no fight");
});

test("two raiders on one flame in the same tick: one douses it, the other keeps their water", async (t) => {
  const f = atOlm(t);
  const other = f.join();
  const fire = f.flame(4);
  ticks(f, 1, [other]);
  const at = other.player.getLocation().clone();
  for (const each of [f, other]) each.player.getInventory().add(new core.Item(WATER_GOURD, 1), false);
  const from = [f.messages.length, other.messages.length];
  for (const each of [f, other, f, other]) await click(each, fire, "douse");
  ticks(f, 4, [other]);
  assert.deepEqual([said(f, from[0]), said(other, from[1])], [["You douse the flame."], []]);
  assert.deepEqual([f, other].map((each) => each.player.getInventory().getAmount(WATER_GOURD)), [0, 1]);
  assert.ok(other.player.getLocation().equals(at), "no step");
});

// rsprox 227/910501: three clicks on one flame (tick 4552) and on two (tick 4634) are refused once.
test("several clicks in a tick with nothing to douse with are refused once", async (t) => {
  const f = atOlm(t);
  const fires = [f.flame(1), f.flame(2)];
  const from = f.messages.length;
  for (const fire of [fires[0], fires[1], fires[1]]) await click(f, fire, "douse");
  ticks(f, 1);
  assert.equal(said(f, from).length, 1);
  await click(f, fires[0], "douse");
  ticks(f, 1);
  assert.equal(said(f, from).length, 2, "and again on the next tick");
});

test("a water spell cast on the Great Olm's flame douses it", async (t) => {
  const f = atOlm(t);
  const fire = f.flame(3);
  const from = f.messages.length;
  await cast(f, fire, "Water Bolt");
  ticks(f, 4);
  assert.deepEqual(said(f, from), ["You douse the flame."]);
  assert.equal(fire.isRegistered(), false);
});

/** A sailor in a real Tempoross cove, its fight set up; `ignite` lights a fire there. */
function atTempoross(t) {
  const { Cove } = require("../plugins/minigames/tempoross/Cove.Tempoross");
  const { Fight } = require("../plugins/minigames/tempoross/Fight.Tempoross");
  const f = fighter(t, [1234, 3566, 0]);
  const cove = new Cove();
  cove.arrive(f.player, 0);
  cove.fight = new Fight(cove);
  cove.fight.setUp();
  t.after(() => { cove.leave(f.player); cove.end(); });
  f.cove = cove;
  f.stand = (tile) => { f.player.moveTo(cove.tile([...tile, 0])); f.player.needsPlacement = false; ticks(f, 1); };
  f.ignite = (tile) => {
    cove.fight.attacks.ignite(tile, { strike: true });
    ticks(f, 1);
    const fire = cove.fight.attacks.fires.get(`${tile[0]},${tile[1]}`);
    assert.ok(fire, `a fire at ${tile}`);
    return fire;
  };
  return f;
}

test("Douse on Tempoross' fire walks to it and puts it out; from inside it, a step out first", async (t) => {
  const f = atTempoross(t);
  // Recorded tiles: 227/00552 tick 16284 (from the south) and tick 18225 (standing in the fire).
  for (const [fireAt, from, inside] of [[[3046, 2990], [3047, 2986], false], [[3041, 3000], [3041, 3001], true]]) {
    f.stand(from);
    const fire = f.ignite(fireAt);
    f.player.getInventory().adds(core.ItemIdentifiers.BUCKET_OF_WATER, 1);
    const start = f.messages.length;
    await click(f, fire.npc, "douse");
    ticks(f, 1);
    const lines = () => said(f, start).filter((text) => /fire|attack/.test(text));
    if (!inside) assert.deepEqual(lines(), [], "not from a distance");
    ticks(f, 5);
    assert.deepEqual(lines(), ["You extinguish the fire."]);
    assert.equal(fire.npc.isRegistered(), false);
    const [x, y] = f.cove.templateTile(f.player.getLocation());
    assert.ok(x < fireAt[0] || x > fireAt[0] + 1 || y < fireAt[1] || y > fireAt[1] + 1, `beside it: ${x},${y}`);
    f.player.getInventory().deleteNumber(core.ItemIdentifiers.BUCKET, 1);
  }
});

/** A player in their own real Royal Titans fight, the titans held still, with a wall of `kind` up. */
function atTitans(t, kind) {
  const Shared = require("../plugins/bosses/royaltitans/Shared.RoyalTitans");
  const Area = require("../plugins/bosses/royaltitans/Area.RoyalTitans");
  const Specials = require("../plugins/bosses/royaltitans/Specials.RoyalTitans");
  const f = fighter(t, [1234, 3566, 0]);
  const { player } = f;
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.STAFF_OF_AIR, 1));
  player.setAttribute("royal-titans:skip-warning", true);
  const at = player.getLocation();
  const entrance = new core.GameObject(Shared.ENTRANCE_OBJECT, at.clone(), 10, 0, null);
  const location = { x: at.getX(), y: at.getY(), z: at.getZ() };
  h.PM.emitObjectInteraction({ player, object: entrance, objectId: entrance.getId(), definition: core.ObjectDefinition.forId(entrance.getId()),
    clickType: 3, option: "Quick-start", location, sourceLocation: location, handled: false });
  for (let i = 0; i < 12 && !Area.sessionOfPlayer(player)?.branda?.isRegistered(); i++) ticks(f, 1);
  const session = Area.sessionOfPlayer(player);
  assert.ok(session?.branda?.isRegistered(), "in the fight");
  t.after(() => session.area.destroy());
  ticks(f, 6);
  for (const npc of [session.branda, session.eldric]) npc.setAttribute(Shared.ARMED_AT_ATTRIBUTE, Infinity);
  Specials.startRow(kind === "fire" ? session.branda : session.eldric, player);
  for (let i = 0; i < 8 && session.rows.size === 0; i++) ticks(f, 1);
  ticks(f, 1);
  assert.equal(session.rows.size, 5, "the wall is up");
  const walls = [...session.rows].sort((a, b) => a.getLocation().getX() - b.getLocation().getX());
  const [centre] = walls.slice(2);
  player.setHitpoints(9900);
  return { f, session, walls, centre, Shared };
}

/** What a player saw and did over `count` ticks. */
function outcome({ f, session }, from, count) {
  const at = f.player.getLocation().clone();
  ticks(f, count);
  const to = f.player.getLocation();
  return { left: session.rows.size, said: said(f, from).filter((text) => /spell|fire|ice/.test(text)), moved: [to.getX() - at.getX(), to.getY() - at.getY()] };
}

for (const [kind, id, option, spell] of [["fire", TITAN_FIRE, "douse", "Water Blast"], ["ice", TITAN_ICE, "melt", "Fire Blast"]]) {
  test(`${option} on the Royal Titans' ${kind} wall is still an attack: weapons are refused, the right spell clears it`, async (t) => {
    const fight = atTitans(t, kind);
    const { f, centre, Shared } = fight;
    const hint = kind === "fire" ? Shared.FIRE_HINT : Shared.ICE_HINT;
    assert.equal(centre.getId(), id);
    let from = f.messages.length;
    await click(f, centre, option);
    const melee = outcome(fight, from, 6);
    assert.equal(melee.left, 5);
    assert.ok(melee.said.includes(hint), JSON.stringify(melee));
    from = f.messages.length;
    const autocast = core.CombatSpells.getCombatSpellByName(spell);
    for (const rune of autocast.itemsRequired(f.player)) f.player.getInventory().add(rune.clone(), false);
    f.player.getCombat().setAutocastSpell(autocast);
    await click(f, centre, option);
    const cleared = outcome(fight, from, 8);
    assert.equal(cleared.left, 2, "the clicked tile and the ones either side of it");
    assert.deepEqual(cleared.said, []);
  });

  test(`a spell cast on the Royal Titans' ${kind} wall clears it`, async (t) => {
    const fight = atTitans(t, kind);
    await cast(fight.f, fight.centre, spell);
    assert.equal(outcome(fight, 0, 8).left, 2);
  });
}
