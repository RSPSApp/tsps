"use strict";

// Run after `yarn build`: node --test tests/pvp-death-untradeables-grave.test.cjs
/**
 * A death to a player sends the untradeables it neither breaks, takes apart nor keeps to the victim's gravestone (Wiki,
 * Items Kept on Death, "Player versus Player death"). Real deaths, from 0 hitpoints to the respawn.
 */
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { WORLD_ZONE_BOUNDARIES } = require("../dist/game/definition/WorldDefinition");
const { Boundary } = require("../dist/game/model/Boundary");

const SHALLOW = [3100, 3600];
const DEEP = [3100, 3750];
const OUTSIDE = [3222, 3218];
const CAVES = [3218, 10140];
let core, I;
let next = 9900;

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
  p.setUsername("pug" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("gravestones:met-death", true);
  p.setLocation(new core.Location(...tile, 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevels(core.Skill.HITPOINTS, 99, false);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

const graveOf = (player) => player.getAttribute("gravestones:grave");
const ids = (items) => items.map((item) => item.getId?.() ?? item.id).sort((a, b) => a - b);
const sorted = (list) => [...list].sort((a, b) => a - b);
const LOST = () => [I.GHOSTSPEAK_AMULET, I.GRACEFUL_BOOTS, I.GRACEFUL_HOOD];

/** `victim` carries `items` and dies where it stands, to a player or (`byPlayer` false) to nobody. */
function die(t, victim, items, { byPlayer = true, skulled = true } = {}) {
  const at = victim.getLocation();
  const killer = byPlayer ? actor(t, [at.getX(), at.getY()]) : null;
  items.forEach((id) => {
    assert.ok(id > 0, "every item exists");
    victim.getInventory().addItem(new core.Item(id, 1));
  });
  if (skulled) core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const floor = [];
  const register = core.ItemOnGroundManager.registerLocation;
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item, ...rest) => {
    floor.push([owner, item.getId()]);
    return register.call(core.ItemOnGroundManager, owner, item, ...rest);
  });
  if (killer) victim.getCombat().addDamage(killer, 99);
  victim.setHitpoints(0);
  for (let tick = 0; tick < 20 && victim.isDyingReturn(); tick++) core.TaskManager.process();
  mock.mock.restore();
  return {
    held: ids([...victim.getInventory().getValidItems(), ...victim.getEquipment().getValidItems()]),
    grave: ids(graveOf(victim)?.items ?? []),
    loot: floor.filter(([owner, id]) => owner === killer && id !== I.BONES && id !== I.COINS).map(([, id]) => id),
    own: floor.filter(([owner, id]) => owner === victim && id !== I.BONES).map(([, id]) => id),
  };
}

test("lost untradeables go to a grave where the victim died, at any Wilderness level and on a PvP world", (t) => {
  const check = (tile, name) => {
    const victim = actor(t, tile);
    const death = die(t, victim, [I.ABYSSAL_WHIP, ...LOST()]);
    assert.deepEqual([death.held, death.grave, death.loot, death.own], [[], sorted(LOST()), [I.ABYSSAL_WHIP], []], name);
    const { x, y } = graveOf(victim).deathCoord;
    assert.deepEqual([x, y], tile, name);
  };
  check(SHALLOW, "below level 20");
  check(DEEP, "above level 20");
  const world = new Boundary(0, 0x3fff, 0, 0x3fff, 0);
  WORLD_ZONE_BOUNDARIES.pvp.push(world);
  try { check(OUTSIDE, "a PvP world"); } finally { WORLD_ZONE_BOUNDARIES.pvp.splice(WORLD_ZONE_BOUNDARIES.pvp.indexOf(world), 1); }
});

test("protected items stay with the victim and are not in the grave as well", (t) => {
  const kept = [I.ABYSSAL_WHIP, I.DRAGON_BOOTS, I.RANGER_BOOTS];
  const death = die(t, actor(t, SHALLOW), [...kept, I.GHOSTSPEAK_AMULET], { skulled: false });
  assert.deepEqual([death.held, death.grave, death.loot], [sorted(kept), [I.GHOSTSPEAK_AMULET], []]);
});

test("broken and mangled items, a max cape and the always kept items stay with the victim", (t) => {
  const stays = [I.FIRE_CAPE_BROKEN_, I.MAX_CAPE, I.SKAVID_MAP, I.CRYSTAL_CHIME];
  const broken = die(t, actor(t, SHALLOW), [...stays, I.AVERNIC_DEFENDER, I.GHOSTSPEAK_AMULET]);
  assert.deepEqual([broken.held, broken.grave], [sorted([...stays, I.AVERNIC_DEFENDER_BROKEN_]), [I.GHOSTSPEAK_AMULET]]);
  const mangled = die(t, actor(t, DEEP), [I.INFERNAL_CAPE_L_, I.GHOSTSPEAK_AMULET]);
  assert.match(core.CacheDefinitions.getItem(mangled.held[0]).name, /^Infernal cape/);
  assert.deepEqual([mangled.held.length, mangled.grave], [1, [I.GHOSTSPEAK_AMULET]]);
  const pvm = die(t, actor(t, OUTSIDE), [I.SKAVID_MAP, I.CRYSTAL_CHIME, I.GHOSTSPEAK_AMULET], { byPlayer: false });
  assert.deepEqual([pvm.held, pvm.grave], [sorted([I.SKAVID_MAP, I.CRYSTAL_CHIME]), [I.GHOSTSPEAK_AMULET]], "a PvM death too");
});

test("a locked Void piece with an ornament kit stays with its owner in a player's kill outside the Wilderness, as the plain one does", (t) => {
  const PLAIN = 24177, KIT = 27000; // Void knight top (l), (l)(or)
  for (const id of [PLAIN, KIT]) {
    const death = die(t, actor(t, OUTSIDE), [id, I.GHOSTSPEAK_AMULET]);
    assert.deepEqual([death.held, death.grave], [[id], [I.GHOSTSPEAK_AMULET]], String(id));
  }
});

test("a second death to a player adds to the uncollected grave and moves it in the Wilderness", (t) => {
  const victim = actor(t, SHALLOW);
  die(t, victim, [I.GHOSTSPEAK_AMULET]);
  victim.setLocation(new core.Location(...DEEP, 0));
  const second = die(t, victim, [I.GRACEFUL_HOOD]);
  assert.deepEqual([second.held, second.grave], [[], sorted([I.GHOSTSPEAK_AMULET, I.GRACEFUL_HOOD])]);
  assert.deepEqual([graveOf(victim).deathCoord.x, graveOf(victim).deathCoord.y, graveOf(victim).merged], [...DEEP, true]);
});

test("a Hardcore Ironman's go to the grave; an Ultimate Ironman has none and drops them", (t) => {
  for (const mode of ["hardcore", "ultimate"]) {
    const victim = actor(t, SHALLOW);
    PM.emitCustomEvent("ironman:set-mode", { player: victim, mode });
    const death = die(t, victim, [I.GHOSTSPEAK_AMULET, I.SKAVID_MAP]);
    if (mode === "hardcore") assert.deepEqual([death.held, death.grave], [[I.SKAVID_MAP], [I.GHOSTSPEAK_AMULET]]);
    else assert.deepEqual([death.held, death.grave, sorted([...death.loot, ...death.own])], [[], [], sorted([I.GHOSTSPEAK_AMULET, I.SKAVID_MAP])]);
  }
});

test("in the Revenant Caves a player's kill makes the grave; a death to nobody leaves them with the player", (t) => {
  const killed = die(t, actor(t, CAVES), LOST());
  assert.deepEqual([killed.held, killed.grave], [[], sorted(LOST())]);
  const alone = die(t, actor(t, CAVES), [I.ABYSSAL_WHIP, ...LOST()], { byPlayer: false });
  assert.deepEqual([alone.held, alone.grave], [sorted(LOST()), []]);
});

test("the grave is saved with the character, and its items are not in the inventory as well", async (t) => {
  const persistence = require("../dist/game/GameConstants").GameConstants.PLAYER_PERSISTENCE;
  const victim = actor(t, SHALLOW);
  die(t, victim, LOST());
  persistence.save(victim);
  await persistence.flush();
  const back = actor(t, OUTSIDE);
  persistence.load(victim.getUsername()).applyToPlayer(back);
  assert.deepEqual([ids(graveOf(back).items), back.getInventory().getValidItems().length], [sorted(LOST()), 0]);
});

/** The marker the Items Kept on Death screen gives each item: 323 kept, 367 grave, 1991 lost, else deleted. */
function markers(t, player, toggles) {
  const shown = [];
  const mock = t.mock.method(player.getPacketSender(), "sendInterfaceScript", function (...args) {
    if (args[0] === 972) shown.push(args[4]);
    return this;
  });
  PM.emitInterfaceActionClick({ player, buttonId: (387 << 16) | 5, action: 0 });
  for (const action of toggles) PM.emitInterfaceActionClick({ player, buttonId: (4 << 16) | 12, action });
  mock.mock.restore();
  const last = shown.at(-1);
  return new Map(last[584].slots.map(({ itemId }, slot) => [itemId, last[468].slots[slot].itemId]));
}

test("the Items Kept on Death screen marks each item as the death then treats it", (t) => {
  const FULL_LOCKPICK = 24740; // tradeable, unlike a used one, which is always kept
  const items = [I.ABYSSAL_WHIP, ...LOST(), I.BRACELET_OF_ETHEREUM, I.MAX_CAPE, I.SKAVID_MAP, I.FIRE_CAPE_BROKEN_, I.BOLT_POUCH, FULL_LOCKPICK];
  for (const [tile, toggles] of [[SHALLOW, [2]], [DEEP, [2, 3]]]) {
    const victim = actor(t, tile);
    items.forEach((id) => victim.getInventory().addItem(new core.Item(id, 1)));
    core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
    const shown = markers(t, victim, toggles);
    const death = die(t, victim, []);
    const became = (id) => death.grave.includes(id) ? 367 : death.held.includes(id) ? 323 : 1991;
    assert.deepEqual(items.map((id) => [id, shown.get(id)]), items.map((id) => [id, became(id)]));
  }
});

test("the screen shows an emblem as deleted when the death destroys it", (t) => {
  const TIER_1 = 12746, TIER_3 = 12749;
  for (const [toggles, tier3] of [[[], "deleted"], [[2], 1991]]) {
    const victim = actor(t, SHALLOW);
    for (const id of [TIER_1, TIER_3]) victim.getInventory().addItem(new core.Item(id, 1));
    core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
    const shown = markers(t, victim, toggles);
    const name = (state) => [323, 367, 1991].includes(state) ? state : "deleted";
    assert.deepEqual([name(shown.get(TIER_1)), name(shown.get(TIER_3))], ["deleted", tier3]);
    const death = die(t, victim, [], { byPlayer: toggles.length > 0 });
    assert.deepEqual([death.held, death.grave, death.loot], [[], [], toggles.length > 0 ? [TIER_3 - 1] : []]);
  }
});

test("in the Revenant Caves a bot's death to nobody makes a grave and leaves nothing on the floor", (t) => {
  const bot = actor(t, CAVES);
  bot.setPlayerBot(true);
  const death = die(t, bot, [I.ABYSSAL_WHIP, I.GHOSTSPEAK_AMULET], { byPlayer: false });
  assert.deepEqual([death.grave, death.own], [sorted([I.ABYSSAL_WHIP, I.GHOSTSPEAK_AMULET]), []]);
});
