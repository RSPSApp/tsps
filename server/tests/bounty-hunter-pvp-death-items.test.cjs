// Run after `yarn build`: node --test tests/bounty-hunter-pvp-death-items.test.cjs
// A player killed by another player in Bounty Hunter's arena loses items as in any other dangerous PvP death, by the
// rules below level 20 Wilderness: untradeables "revert to a 'broken' state on death if not protected" and pay the
// repair fee to the killer (Bounty Hunter is Back!, 24 May 2023); a PvP death outside the Wilderness "is considered a
// PvP death under 20 Wilderness" (Wiki, Items Kept on Death). The arena is no `pvp` zone, so every rule that asked the
// Wilderness alone skipped it; its west side overlaps the levelled Wilderness strip (57 to 80), so there an unlocked
// Dizana's quiver was destroyed instead. Real engine: every plugin loaded, and the real death task from 0
// hitpoints through the respawn; the killer is credited with the damage without landing a hit.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const CRATER = require("../plugins/minigames/bountyhunter/data/crater.json");

const WILDERNESS = [3160, 3544]; // level 4
const ARENA_EAST = [3446, 4005]; // outside the levelled strips
const ARENA_WEST = [3363, 4037]; // inside one: its y reads as level 65
const LOBBY = [CRATER.lobbyArrival.x, CRATER.lobbyArrival.y];
const OUTSIDE = [3222, 3218];
const QUIVER_AMMO = "dizanas-quiver";

let core, I;
let next = 9700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, tile) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("bhd" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...tile, 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevels(core.Skill.HITPOINTS, 99, false);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

/** Every family with a PvP death rule: [item id, metadata]. */
const gear = () => [
  [I.FIRE_CAPE], [I.INFERNAL_CAPE], [I.INFERNAL_CAPE_L_], [I.AVERNIC_DEFENDER], [I.VOID_KNIGHT_TOP],
  [I.DHAROKS_HELM], [I.DHAROKS_PLATEBODY_25], [I.BLOOD_MOON_HELM], [I.BLOOD_MOON_CHESTPLATE_4],
  [I.NEITIZNOT_FACEGUARD], [I.BLACK_MASK_I_], [I.SLAYER_HELMET_I_],
  [I.HARMONISED_NIGHTMARE_STAFF], [I.AVERNIC_TREADS_MAX_], [I.BONECRUSHER_NECKLACE],
  [I.CRAWS_BOW, { "revenant-weapon:charges": 200, "revenant-weapon:deposit": true }],
  [I.WEBWEAVER_BOW, { "webweaver-bow:charges": 300, "webweaver-bow:deposit": true }],
  [I.ACCURSED_SCEPTRE, { "accursed-sceptre-deposit": true }],
  [I.DIZANAS_QUIVER],
];

const sorted = (items) => items.map(([id, amount]) => `${core.CacheDefinitions.getItem(id).name}#${id} x${amount}`).sort();

/**
 * The victim dies at `tile`, from 0 hitpoints to the respawn. `killer` is credited with the damage, or null for
 * a death to anything else. Returns what the victim holds and what fell, by who may take it.
 */
function die(t, tile, killer, { items = gear(), skulled = true, dying = () => {} } = {}) {
  const victim = actor(t, tile);
  assert.ok(items.every(([id]) => id > 0), "every item exists");
  for (const [slot, [id, meta]] of items.entries()) {
    const item = new core.Item(id, 1);
    if (meta) item.setMeta({ ...meta });
    victim.getInventory().setItem(slot, item);
  }
  victim.setAttribute(QUIVER_AMMO, { id: I.DRAGON_ARROW, amount: 500 });
  if (skulled) core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const floor = [];
  const register = core.ItemOnGroundManager.registerLocation;
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item, ...rest) => {
    floor.push([owner, item.getId(), item.getAmount()]);
    return register.call(core.ItemOnGroundManager, owner, item, ...rest);
  });
  if (killer) victim.getCombat().addDamage(killer, 99);
  victim.setHitpoints(0);
  dying();
  for (let tick = 0; tick < 20 && victim.isDyingReturn(); tick++) core.TaskManager.process(); // until the respawn
  mock.mock.restore();
  const on = (player) => floor.filter(([owner]) => owner === player).map(([, id, amount]) => [id, amount]);
  return {
    victim,
    held: sorted(victim.getInventory().getValidItems().map((item) => [item.getId(), item.getAmount()])),
    loot: sorted(on(killer)),
    own: sorted(on(victim)),
    grave: (victim.getAttribute("gravestones:grave")?.items ?? []).map((item) => item.id),
    ids: { held: victim.getInventory().getValidItems().map((item) => item.getId()), loot: on(killer).map(([id]) => id) },
    coins: on(killer).filter(([id]) => id === I.COINS).reduce((sum, [, amount]) => sum + amount, 0),
    ether: on(killer).filter(([id]) => id === I.REVENANT_ETHER).reduce((sum, [, amount]) => sum + amount, 0),
  };
}

/** What shallow Wilderness sends to the victim's grave stays with them in the arena, which makes none. */
const arenaHeld = (wilderness) => [...wilderness.held, ...sorted(wilderness.grave.map((id) => [id, 1]))].sort();

test("an arena death to a player costs the same items as one in shallow Wilderness", (t) => {
  const wilderness = die(t, WILDERNESS, actor(t, WILDERNESS));
  // The rules themselves, so that the comparison below can't pass on two empty lists.
  for (const id of [I.FIRE_CAPE_BROKEN_, I.INFERNAL_CAPE_BROKEN_, I.AVERNIC_DEFENDER_BROKEN_, I.VOID_KNIGHT_TOP_BROKEN_,
    I.DIZANAS_QUIVER_BROKEN_]) {
    assert.ok(id > 0 && wilderness.ids.held.includes(id), `the victim holds ${core.CacheDefinitions.getItem(id)?.name}`);
  }
  assert.deepEqual(wilderness.grave, [I.BONECRUSHER], "what is left of the necklace goes to the grave");
  for (const id of [I.DHAROKS_HELM_0, I.DHAROKS_PLATEBODY_0, I.BLOOD_MOON_HELM_BROKEN_, I.HELM_OF_NEITIZNOT, I.BASILISK_JAW,
    I.BLACK_MASK, I.NIGHTMARE_STAFF, I.HARMONISED_ORB, I.AVERNIC_TREADS, I.HYDRA_TAIL, I.CRAWS_BOW_U_, I.WEBWEAVER_BOW_U_,
    I.ACCURSED_SCEPTRE_U_, I.DRAGON_ARROW]) {
    assert.ok(id > 0 && wilderness.ids.loot.includes(id), `the killer gets ${core.CacheDefinitions.getItem(id)?.name}`);
  }
  assert.equal(wilderness.ether, 3500, "every ether weapon loses its activation ether and charges");
  assert.ok(wilderness.coins >= 1_000_000, "the repair costs");

  for (const [side, tile] of [["east", ARENA_EAST], ["west", ARENA_WEST]]) {
    const arena = die(t, tile, actor(t, tile));
    assert.deepEqual(arena.held, arenaHeld(wilderness), `${side}: the victim holds the same, and what the grave took`);
    assert.deepEqual(arena.loot, wilderness.loot, `${side}: the killer gets the same`);
    assert.deepEqual([arena.own, arena.grave], [[], []], `${side}: nothing falls for the victim or reaches a grave`);
    assert.deepEqual([arena.victim.getLocation().getX(), arena.victim.getLocation().getY()], LOBBY, `${side}: respawns in Fort Daimon`);
  }
});

test("a killer who leaves the arena during the death animation still gets the PvP loss", (t) => {
  const stayed = die(t, ARENA_EAST, actor(t, ARENA_EAST));
  const leaver = actor(t, ARENA_EAST);
  const left = die(t, ARENA_EAST, leaver, { dying: () => leaver.moveTo(new core.Location(...OUTSIDE, 0)) });
  assert.ok(left.ids.held.includes(I.FIRE_CAPE_BROKEN_) && left.coins > 0);
  assert.deepEqual([left.held, left.loot], [stayed.held, stayed.loot]);
});

test("with loot keys on, an arena kill's key holds what a Wilderness kill's does", (t) => {
  const LootKeys = require("../plugins/items/LootKeys.plugin");
  const key = (tile) => {
    const killer = actor(t, tile);
    LootKeys.setLootKeysEnabled(killer, true);
    const death = die(t, tile, killer);
    assert.equal(LootKeys.countKeys(killer), 1, "one key");
    assert.equal(LootKeys.openKey(killer, 0), true);
    return { held: arenaHeld(death), contents: sorted(LootKeys.chestItems(killer).map(({ id, amount }) => [id, amount])) };
  };
  const wilderness = key(WILDERNESS);
  assert.ok(wilderness.contents.some((item) => item.startsWith("Dharok's helm 0")) && wilderness.contents.length > 10);
  assert.deepEqual([key(ARENA_EAST), key(ARENA_WEST)], [wilderness, wilderness]);
});

test("Dizana's max cape breaks in the arena and drops its ammo", (t) => {
  for (const tile of [WILDERNESS, ARENA_EAST, ARENA_WEST]) {
    const { victim, held, loot } = die(t, tile, actor(t, tile), { items: [[I.DIZANAS_MAX_CAPE]] });
    assert.match(held.join(), /^Dizana's max cape \(broken\)#\d+ x1$/);
    assert.ok(loot.some((item) => item.endsWith(`#${I.DRAGON_ARROW} x500`)));
    assert.equal(victim.getAttribute(QUIVER_AMMO), null);
  }
});

test("the three protected items stay whole in the arena and only the fourth breaks", (t) => {
  const items = [[I.ABYSSAL_WHIP], [I.AVERNIC_DEFENDER], [I.INFERNAL_CAPE], [I.FIRE_CAPE]];
  const [wilderness, east, west] = [WILDERNESS, ARENA_EAST, ARENA_WEST]
    .map((tile) => die(t, tile, actor(t, tile), { items, skulled: false }));
  assert.deepEqual(wilderness.ids.held.toSorted(), [I.ABYSSAL_WHIP, I.AVERNIC_DEFENDER, I.INFERNAL_CAPE, I.FIRE_CAPE_BROKEN_].toSorted());
  for (const arena of [east, west]) assert.deepEqual([arena.held, arena.loot], [wilderness.held, wilderness.loot]);
});

test("a protected Dizana's quiver or max cape comes out of the arena whole, with its ammo", (t) => {
  for (const id of [I.DIZANAS_QUIVER, I.DIZANAS_MAX_CAPE]) for (const tile of [ARENA_EAST, ARENA_WEST]) {
    const { victim, ids } = die(t, tile, actor(t, tile), { items: [[id], [I.ABYSSAL_WHIP]], skulled: false });
    assert.deepEqual([ids.held.toSorted(), ids.loot], [[id, I.ABYSSAL_WHIP].toSorted(), [I.BONES]], "only bones for the killer");
    assert.deepEqual(victim.getAttribute(QUIVER_AMMO), { id: I.DRAGON_ARROW, amount: 500 });
  }
});

test("locked and blessed quivers break in the arena as in shallow Wilderness, and are never mangled", (t) => {
  for (const [id, broken, repair] of [
    [I.DIZANAS_QUIVER_L_, I.DIZANAS_QUIVER_L_BROKEN_, 270_000],
    [I.BLESSED_DIZANAS_QUIVER, I.BLESSED_DIZANAS_QUIVER_BROKEN_, 400_000],
    [I.BLESSED_DIZANAS_QUIVER_L_, I.BLESSED_DIZANAS_QUIVER_L_BROKEN_, 400_000],
  ]) {
    const [wilderness, east, west] = [WILDERNESS, ARENA_EAST, ARENA_WEST].map((tile) => die(t, tile, actor(t, tile), { items: [[id]] }));
    assert.deepEqual([wilderness.ids.held, wilderness.coins], [[broken], repair]);
    for (const arena of [east, west]) assert.deepEqual([arena.held, arena.loot], [wilderness.held, wilderness.loot]);
  }
});

test("an ether weapon loses its ether in the arena even when it is protected", (t) => {
  const items = [[I.WEBWEAVER_BOW, { "webweaver-bow:charges": 300, "webweaver-bow:deposit": true }]];
  const { ids, ether } = die(t, ARENA_EAST, actor(t, ARENA_EAST), { items, skulled: false });
  assert.deepEqual(ids.held, [I.WEBWEAVER_BOW_U_]);
  assert.equal(ether, 1300);
});

test("a death in the safe lobby breaks, splits and empties none of them", (t) => {
  const { ids, coins, ether } = die(t, LOBBY, actor(t, ARENA_EAST));
  assert.ok(ids.loot.includes(I.DHAROKS_HELM), "the death finished: Barrows armour drops, unbroken");
  for (const id of [I.FIRE_CAPE, I.INFERNAL_CAPE, I.AVERNIC_DEFENDER, I.VOID_KNIGHT_TOP, I.NEITIZNOT_FACEGUARD, I.BLACK_MASK_I_,
    I.SLAYER_HELMET_I_, I.HARMONISED_NIGHTMARE_STAFF, I.AVERNIC_TREADS_MAX_, I.BONECRUSHER_NECKLACE, I.DIZANAS_QUIVER]) {
    assert.ok(ids.held.includes(id), `${core.CacheDefinitions.getItem(id).name} comes back whole`);
  }
  const all = [...ids.held, ...ids.loot];
  for (const id of [I.DHAROKS_HELM, I.DHAROKS_PLATEBODY_25, I.BLOOD_MOON_HELM, I.BLOOD_MOON_CHESTPLATE_4, I.CRAWS_BOW,
    I.WEBWEAVER_BOW, I.ACCURSED_SCEPTRE]) {
    assert.ok(all.includes(id), `${core.CacheDefinitions.getItem(id).name} stays or drops as it was`);
  }
  assert.deepEqual([coins, ether], [0, 0]);
});

test("an arena death to anything but a player breaks nothing, on the side that overlaps the Wilderness strip too", (t) => {
  assert.ok(core.Wilderness.levelAt(...ARENA_WEST) > 20);
  for (const tile of [ARENA_EAST, ARENA_WEST]) {
    const { ids, own, grave, victim } = die(t, tile, null);
    assert.ok(grave.includes(I.FIRE_CAPE), "the death finished: what it does not keep is in the grave");
    const all = [...ids.held, ...grave];
    for (const [id] of gear()) assert.ok(all.includes(id), `${core.CacheDefinitions.getItem(id).name} is whole at ${tile}`);
    assert.deepEqual(own.filter((item) => !item.startsWith("Bones")), []);
    assert.deepEqual(victim.getAttribute(QUIVER_AMMO), { id: I.DRAGON_ARROW, amount: 500 }, "the quiver keeps its ammo");
  }
});

test("the arena stays outside the Wilderness for everything but a death's items", (t) => {
  const victim = actor(t, ARENA_WEST);
  const killer = actor(t, ARENA_WEST);
  assert.equal(PlayerDeathTask.isPvpDeath(victim, killer), true);
  assert.equal(PlayerDeathTask.isPvpDeath(victim, victim), false, "dying to oneself is no PvP death");
  assert.equal(PlayerDeathTask.isPvpDeath(victim, null), false);
  for (const tile of [ARENA_EAST, ARENA_WEST, LOBBY]) assert.equal(core.Wilderness.isInLocation(new core.Location(...tile, 0)), false);
  // The arena's box is x 3328-3519, y 3968-4159 on the ground; the row y 3968 borders the Wilderness on its west side.
  const pvp = (x, y, z = 0) => PlayerDeathTask.isPvpDeath(victim, killer, new core.Location(x, y, z));
  for (const [x, y] of [[3519, 4005], [3446, 4159], [3328, 4037], [3446, 3968]]) assert.equal(pvp(x, y), true, `${x},${y}`);
  for (const [x, y, z] of [[3520, 4005], [3446, 4160], [3327, 4037], [3446, 3967], [...ARENA_EAST, 1], LOBBY]) {
    assert.equal(pvp(x, y, z), false, `${x},${y},${z ?? 0}`);
  }
  victim.setLocation(new core.Location(...OUTSIDE, 0));
  assert.equal(PlayerDeathTask.isPvpDeath(victim, killer), false, "a player kill elsewhere is no dangerous PvP death");
});
