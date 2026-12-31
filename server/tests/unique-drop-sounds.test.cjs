// Run after `yarn build`: node --test tests/unique-drop-sounds.test.cjs
//
// Nex and the bosses released since the Phantom Muspah play a sound (6765) to the player whose loot holds one of its uniques, and
// Yama a deeper one (10224) for his armour and horn. Every plugin is loaded, the loot goes through each boss's own way
// to the player, and the sound packets the player's client gets are read. Only what was rolled is chosen here: a
// listener that comes after every plugin's puts one item in the place of the roll.
const assert = require("node:assert/strict");
const { before, after, afterEach, test } = require("node:test");
const boss = require("./helpers/boss-world.cjs");
const { encodeSound } = require("../dist/net/protocol/ClientProtocol");
const { PluginManager } = require("../dist/plugins/PluginManager");

const HOME = [3222, 3218, 0];
const UNIQUE = 6765;
const SOUND = encodeSound(1);
const HEADER = SOUND.length - 8;

let core, api, I, N;

before(async () => {
  ({ core, api } = await boss.start([HOME, [1512, 9579]]));
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
  api.onCustomEvent("npc-drops:roll", ({ player, drops }) => {
    if (player?.rolls) drops.splice(0, drops.length, ...player.rolls.map((itemId) => ({ itemId, amount: 1 })));
  });
  api.onCustomEvent("slayer:current-task", (request) => { if (request.player?.onTask) request.task = { name: "Araxytes" }; });
  api.onCustomEvent("slayer:on-task", (request) => { if (request.player?.onTask) request.onTask = true; });
});
after(() => boss.stop());
afterEach(() => {
  for (const pile of [...core.World.getItems()]) core.ItemOnGroundManager.deregister(pile);
});

/** A player whose sound packets fill `heard`, each as [id, loops, delay]; their loot is rolled as `rolls`. */
function player(t, rolls, tile = HOME) {
  const it = boss.player(t, tile);
  // The shellbane gryphon has loot, and Araxxor a way in, only on a Slayer task.
  it.onTask = true;
  const session = it.getSession();
  const send = session.sendClientPacket.bind(session);
  it.heard = [];
  it.rolls = rolls;
  session.sendClientPacket = (frame) => {
    if (frame[0] === SOUND[0]) it.heard.push([frame.readUInt16BE(HEADER), frame[HEADER + 3], frame.readUInt16BE(HEADER + 4)]);
    return send(frame);
  };
  return it;
}

function npc(t, id, tile = [3224, 3220, 0]) {
  const it = core.NPC.create(id, new core.Location(...tile));
  it.__skipDefaultRespawn = true;
  core.World.getNpcs().add(it);
  t.after(() => core.World.getNpcs().remove(it));
  return it;
}

/** The end of a kill, as the death task tells it once the body has fallen. */
function dies(it, killer, damagers = [killer]) {
  const at = it.getLocation();
  PluginManager.emitNpcDeath({ npc: it, npcId: it.getId(), killer, damagers, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, remains: null });
}

const uniques = (it) => it.heard.filter(([id]) => id === UNIQUE || id === 10224);

for (const [name, npcId, item, ordinary = "SHARK"] of [
  ["Vardorvis", "VARDORVIS", "AWAKENERS_ORB"],
  ["Vardorvis", "VARDORVIS", "GOLD_RING"],
  ["Duke Sucellus", "DUKE_SUCELLUS_3", "FROZEN_TABLET"],
  ["the Leviathan", "THE_LEVIATHAN", "SMOKE_QUARTZ"],
  ["the Whisperer", "THE_WHISPERER", "SIRENS_STAFF"],
  ["the Phantom Muspah", "PHANTOM_MUSPAH", "FROZEN_CACHE", "ANCIENT_ESSENCE"],
  ["Scurrius", "SCURRIUS_2", "SCURRIUS_SPINE", "LONG_BONE"],
  ["Amoxliatl", "AMOXLIATL", "GLACIAL_TEMOTLI", "FROZEN_TEAR"],
  ["the shellbane gryphon", "SHELLBANE_GRYPHON", "BELLES_FOLLY_TARNISHED_", "GRYPHON_FEATHER"],
  ["the shellbane gryphon", "SHELLBANE_GRYPHON", "JAR_OF_FEATHERS", "GRYPHON_FEATHER"],
  ["a custodian stalker", "ELDER_CUSTODIAN_STALKER", "ANTLER_GUARD", "LONG_BONE"],
  ["a frost dragon", "FROST_DRAGON", "DRAGON_METAL_SHEET", "SUPERIOR_DRAGON_BONES"],
  ["Brutus", "BRUTUS", "MOOLETA", "RAW_T_BONE_STEAK"],
]) {
  test(`${name}: ${item} has the sound, ${ordinary} has not`, (t) => {
    const plain = player(t, [I[ordinary]]);
    dies(npc(t, N[npcId]), plain);
    boss.tick(2);
    assert.deepEqual(uniques(plain), []);
    const lucky = player(t, [I[ordinary], I[item]]);
    dies(npc(t, N[npcId]), lucky);
    boss.tick(2);
    assert.ok([...core.World.getItems()].some((pile) => pile.getItem().getId() === I[item]), "the unique lies on the ground");
    assert.deepEqual(uniques(lucky), [[UNIQUE, 1, 0]]);
    assert.deepEqual(uniques(plain), [], "nobody else hears it");
  });
}

test("a helper at the public Scurrius gets the spine and hears it, the killer does not", (t) => {
  const killer = player(t, [I.LONG_BONE]);
  const helper = player(t, [I.SCURRIUS_SPINE], [3225, 3218, 0]);
  dies(npc(t, N.SCURRIUS), killer, [killer, helper]);
  boss.tick(2);
  assert.deepEqual([uniques(killer), uniques(helper)], [[], [[UNIQUE, 1, 0]]]);
});

/** The Phantom Muspah's own room, with the shield phase over; its last hitpoint goes, and the player's too if they `die`. */
function muspahKill(t, { die }) {
  const Lair = require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah");
  const it = player(t, [I.FROZEN_CACHE]);
  Lair.enter(it);
  assert.ok(boss.until(() => Lair.sessionOf(it)?.fight, 30), "the Muspah appears");
  const { muspah } = Object.assign(Lair.sessionOf(it).fight, { shieldDone: true });
  boss.tick(3);
  const last = (mobile, damage) => mobile.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.RED)]);
  muspah.getCombat().addDamage(it, muspah.getHitpoints());
  if (die) last(it, 99);
  last(muspah, muspah.getHitpoints());
  const before = new Set(core.World.getItems());
  let landed = false;
  boss.tick(20, () => { landed ||= [...core.World.getItems()].some((pile) => !before.has(pile) && pile.getItem().getId() === I.FROZEN_CACHE); });
  return { it, landed };
}

test("a whole kill in the Phantom Muspah's room: the sound once, and none when the player dies with it", (t) => {
  const alive = muspahKill(t, { die: false });
  assert.deepEqual([alive.landed, uniques(alive.it)], [true, [[UNIQUE, 1, 0]]]);
  const dead = muspahKill(t, { die: true });
  assert.deepEqual([dead.landed, uniques(dead.it)], [false, []], "the cache is lost with the player");
});

/** Clicks an NPC's option as the client does, and ticks until \`done\`. */
async function clickNpc(it, target, option, done) {
  const actions = (target.getCurrentDefinition?.(it) ?? target.getDefinition()).getActions();
  const clickType = actions.indexOf(option) + 1;
  assert.ok(clickType > 0, `${option} in ${JSON.stringify(actions)}`);
  await boss.send(it, { type: "npc_option", index: target.getIndex(), clickType });
  assert.ok(boss.until(done, 30), `${option} is done`);
}

for (const [item, sounds] of [["NOXIOUS_BLADE", [[UNIQUE, 1, 30]]], ["ARAXYTE_VENOM_SAC", []]]) {
  test(`Araxxor's corpse: ${item} ${sounds.length ? "has the sound as it is harvested, not before" : "has none"}`, async (t) => {
    const Area = require("../plugins/bosses/araxxor/Area.Araxxor");
    const Shared = require("../plugins/bosses/araxxor/Shared.Araxxor");
    const it = player(t, [I[item]], [Shared.SPAWN_TILE[0], Shared.SPAWN_TILE[1] - 4, 0]);
    boss.tick(3);
    let session = Area.sessions.get(it);
    if (!session) { Area.enterInstance(it); session = Area.sessions.get(it); }
    assert.ok(session, "the lair");
    if (!session.npc) Area.spawnEncounter(session);
    boss.tick(2);
    const { npc: araxxor } = session;
    araxxor.getCombat().addDamage(it, araxxor.getHitpoints());
    araxxor.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(araxxor.getHitpoints(), core.HitMask.RED)]);
    assert.ok(boss.until(() => session.corpse, 40), "the corpse");
    assert.deepEqual(uniques(it), [], "nothing at the death");
    it.setHitpoints(99);
    await clickNpc(it, session.corpse, "Harvest", () => session.harvested);
    boss.tick(4);
    assert.deepEqual(uniques(it), sounds);
  });
}

for (const [corpse, item, sounds] of [
  ["branda", "FIRE_ELEMENT_STAFF_CROWN", [[UNIQUE, 1, 30]]],
  ["eldric", "GIANTSOUL_AMULET_UNCHARGED_", [[UNIQUE, 1, 30]]],
  ["eldric", "SHARK", []],
]) {
  test(`the Royal Titans' ${corpse}: ${item} ${sounds.length ? "has the sound as it is claimed" : "has none"}`, async (t) => {
    const Area = require("../plugins/bosses/royaltitans/Area.RoyalTitans");
    const it = player(t, [I[item]]);
    const session = {
      area: { isDestroyed: () => false, add() {}, remove() {}, getPlayers: () => [it] },
      owner: it, players: [it], branda: null, eldric: null, spawnedAt: 0, over: false, respawnAt: 0,
      claimedBy: null, corpses: [], rows: new Set(), minions: new Set(), staticLocs: [], tileLocs: new Map(), pendingRows: [],
    };
    Area.spawnEncounter(session);
    t.after(() => { for (const npc of [session.branda, session.eldric]) core.World.getNpcs().remove(npc); });
    const at = session[corpse].getLocation();
    core.RegionManager.loadMapFiles(at.getX(), at.getY(), true);
    Area.enterTitan(session, session.eldric);
    assert.ok(boss.until(() => [session.branda, session.eldric].every((npc) => npc.isRegistered()), 6), "both titans");
    for (const npc of [session.branda, session.eldric]) dies(npc, it);
    assert.deepEqual(uniques(it), [], "nothing at the death");
    // Beside the corpse, on the arena's side of it.
    const { [corpse]: body } = session;
    const [x, y] = [body.getLocation().getX(), body.getLocation().getY()];
    it.moveTo(new core.Location(x + 1, corpse === "branda" ? y - 1 : y + body.getSize(), 0));
    boss.tick();
    await clickNpc(it, session[corpse], "Loot", () => it.getInventory().contains(I[item]));
    boss.tick(2);
    assert.deepEqual(uniques(it), sounds);
  });
}

test("Nex: each player hears their own unique, and nobody the shards", (t) => {
  const Loot = require("../plugins/bosses/nex/Loot.Nex");
  const lucky = player(t, [I.TORVA_PLATEBODY_DAMAGED_, I.NIHIL_HORN]);
  const other = player(t, [I.NIHIL_SHARD], [3225, 3218, 0]);
  const fight = { boss: npc(t, N.NEX), contribution: new Map([[lucky, 700], [other, 300]]), arena: { area: null } };
  assert.equal(Loot.reward(fight, [lucky, other], new core.Location(3223, 3219, 0)).length, 2, "both are paid");
  boss.tick(2);
  assert.ok([...core.World.getItems()].some((pile) => pile.getItem().getId() === I.NIHIL_HORN), "the horn lies on the ground");
  assert.deepEqual([uniques(lucky), uniques(other)], [[[UNIQUE, 1, 0]], []]);
});

test("a Venator shard that joins one already on the ground is heard too", (t) => {
  const it = player(t, [I.VENATOR_SHARD]);
  for (const kills of [1, 2]) {
    dies(npc(t, N.PHANTOM_MUSPAH), it);
    boss.tick(2);
    assert.deepEqual(uniques(it), Array(kills).fill([UNIQUE, 1, 0]), `${kills} kills`);
  }
  const piles = [...core.World.getItems()].map((pile) => pile.getItem()).filter((item) => item.getId() === I.VENATOR_SHARD);
  assert.deepEqual(piles.map((item) => item.getAmount()), [2], "one pile of two");
});

test("the Hueycoatl: each player hears their own unique", (t) => {
  const Kills = require("../plugins/bosses/hueycoatl/Kills.Hueycoatl");
  const lucky = player(t, [I.TOME_OF_EARTH_EMPTY_]);
  const other = player(t, [I.SHARK], [3225, 3218, 0]);
  const share = () => ({ body: 200, head: 400, tail: 0 });
  const fight = { head: npc(t, N.THE_HUEYCOATL), spawnedAt: 0, joinedAt: new Map(), damage: new Map([[lucky, share()], [other, share()]]) };
  Kills.killed({ fight, area: null, arenaPlayers: () => [lucky, other], tile: () => new core.Location(3223, 3219, 0), graphic() {} });
  boss.tick(2);
  assert.deepEqual([uniques(lucky), uniques(other)], [[[UNIQUE, 1, 0]], []]);
});

for (const [name, random, first] of [["a piece of a Moon's set", 0, UNIQUE], ["ordinary loot", 0.5, 2655]]) {
  test(`the Lunar Chest with ${name}: ${first} as it opens, 2655 when it is opened again`, async (t) => {
    const Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
    const it = player(t, null, [1513, 9582, 0]);
    boss.tick(3);
    for (const moon of Common.MOONS) Common.setDead(it, moon, true);
    const dice = t.mock.method(Math, "random", () => random);
    const claim = () => boss.send(it, { type: "object_option", id: Common.data.chest.loc, x: 1512, y: 9579, clickType: 1 });
    const opened = () => it.heard.filter(([id]) => id === UNIQUE || id === 2655);
    await claim();
    assert.ok(boss.until(() => opened().length > 0, 10), "the chest opens");
    dice.mock.restore();
    assert.deepEqual(opened(), [[first, 1, 0]]);
    boss.tick(6);
    it.heard.length = 0;
    await claim();
    assert.ok(boss.until(() => opened().length > 0, 10), "the chest opens again");
    assert.deepEqual(opened(), [[2655, 1, 0]]);
  });
}

for (const [items, sounds] of [
  [["OATHPLATE_LEGS"], [[10224, 1, 30]]],
  [["SOULFLAME_HORN"], [[10224, 1, 30]]],
  [["DOSSIER_5"], [[UNIQUE, 1, 30]]],
  [["FORGOTTEN_LOCKBOX"], [[UNIQUE, 1, 30]]],
  [["OATHPLATE_SHARDS", "DOSSIER_5"], [[UNIQUE, 1, 30]]],
  [["DOSSIER_5", "OATHPLATE_HELM"], [[10224, 1, 30]]],
  [["SHARK"], []],
]) {
  test(`Yama's loot of ${items.join(" and ")}: ${sounds.length ? sounds[0][0] : "no sound"}`, (t) => {
    const Fight = require("../plugins/bosses/yama/Fight.Yama");
    const it = player(t, null);
    const session = { player: it, area: null, tile: () => new core.Location(3223, 3219, 0) };
    Fight.challenge(session);
    session.fight.loot = items.map((name) => ({ itemId: I[name], amount: 1 }));
    session.fight.dropLoot();
    assert.deepEqual(uniques(it), sounds);
  });
}
