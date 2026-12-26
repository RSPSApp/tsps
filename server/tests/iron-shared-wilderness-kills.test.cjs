// Run after `yarn build`: node --test tests/iron-shared-wilderness-kills.test.cjs
// What an Ironman gets from a Wilderness kill another player helped with: a zombie pirate's loot in proportion to their
// damage, rounded down (Wiki, Zombie pirate, revision 15406559, 28 January 2026), and a revenant's in full with the most
// damage (Wiki, Revenants, 25 March 2026). Every plugin loaded, players who logged in, Attack as the client sends it, and
// real World ticks: hits, damage record, death and loot are the engine's own.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("iron-shared-wilderness-kills");
const assert = require("node:assert/strict");
const path = require("node:path");
// The Ironman groups of this file, beside its player saves, which are deleted when it ends.
process.env.TSPS_GROUPS_FILE = path.join(path.dirname(process.env.PLAYER_SAVE_DATABASE_PATH), "groups.json");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const Groups = require("../plugins/interface/grouping/Store.Grouping");
const Slayer = require("../plugins/skills/slayer/Data.Slayer");

const TEMPLE = [3240, 3610], CAVES = [3213, 10191];
const PIRATE = 13491, MALEDICTUS = 11246;
const GREATER_GHOST = (218 << 16) | 195; // the spellbook's Resurrect Greater Ghost
const NO_LOOT = "As an Ironman, you don't get loot if other players helped you kill the monster.";
let core, I, api;
let next = 0;
/** The loot the next pirate rolls, in place of its random one; what a Slayer task adds stays. */
let pirateLoot = [];
/** Monster -> the last hit that hurt it. */
const lastHit = new WeakMap();
/** Pairs of usernames that answer as one Ironman group. */
const mates = new Set();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  api = PM.createApi("IronSharedKillTest");
  api.onCustomEvent("combat:damage-applied", ({ target, hit }) => { lastHit.set(target, hit); });
  api.onCustomEvent("npc-drops:add", ({ npcId, drops }) => {
    if (npcId === PIRATE) drops.splice(0, drops.length, ...drops.filter((drop) => drop.slayer), ...pirateLoot.map(([itemId, amount]) => ({ itemId, amount })));
  });
  api.onCustomEvent("grouping:same-group", (query) => {
    if (mates.has(query.player.getUsername()) && mates.has(query.other.getUsername())) query.same = query.ironman = true;
  });
});

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const channel = () => ({
  kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen() { return this.readyState === 1; },
  send: () => true, onData() {}, onError() {}, onClose() {}, close() { this.readyState = 3; this.connected = false; }, disconnect() { this.close(); },
});

function place(player, x, y) {
  player.moveTo(new core.Location(x, y, 0));
  player.needsPlacement = false;
}

function enter(t, [x, y], mode = null) {
  const name = `shared${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  t.after(() => { World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("tutorial-island:progress", 1000);
  for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS", "MAGIC", "PRAYER"]) player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
  core.RegionManager.loadMapFiles(x, y, true);
  place(player, x, y);
  player.setAutoRetaliate(false);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  if (mode) player.setAttribute("ironman:mode", mode);
  const lines = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return send(line); };
  return { connection, player, lines };
}

/** A whip, for who is to do the most damage. */
async function arm({ connection, player }) {
  player.getInventory().setItem(0, new core.Item(I.ABYSSAL_WHIP, 1));
  await connection.dispatch([{ type: "inventory_action", widgetId: core.Inventory.INTERFACE_ID, slot: 0, itemId: I.ABYSSAL_WHIP, option: "Wield" }]);
}

function monster(t, id, [x, y]) {
  const npc = core.NPC.create(id, new core.Location(x + 1, y, 0));
  npc.__skipDefaultRespawn = true;
  npc.setFlag?.("combat:no-regen");
  npc.getMovementQueue().setBlockMovement?.(true);
  npc.setMultiCombat(true); // the caves let one player at a time fight most monsters; the temple is multicombat anyway
  World.getNpcs().add(npc);
  t.after(() => { if (npc.isRegistered()) World.getNpcs().remove(npc); });
  return npc;
}

const dealt = (npc, { player }) => npc.getCombat().getRecentDamagerEntries().find((entry) => entry.player === player)?.damage ?? 0;

/** `who` clicks Attack and fights on until `done` or the monster is dead. */
async function fights(who, npc, done, everyone) {
  await who.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 2 }]);
  for (let tick = 0; tick < 400 && npc.getHitpoints() > 0 && !done(); tick++) {
    ticks(1);
    for (const { player } of everyone) player.setHitpoints(99);
  }
  who.player.getCombat().reset();
}

/**
 * The first of `blows` ([who, damage to deal first]) fights, then the next; the last one until it is dead, or `finish`
 * kills it. Who has 0 to deal only stands there. Its loot by owner, and who dealt what.
 */
async function killedBy(t, npc, blows, finish = null) {
  const everyone = blows.map(([who]) => who);
  const loot = [];
  const register = core.ItemOnGroundManager.registerLocation;
  const mock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item, ...rest) => {
    loot.push([owner, item.getId(), item.getAmount()]);
    return register.call(core.ItemOnGroundManager, owner, item, ...rest);
  });
  const [x, y] = [npc.getLocation().getX(), npc.getLocation().getY()];
  for (const { player } of everyone) place(player, x - 1, y);
  await arm(everyone.at(-1));
  for (const [who, amount = Infinity] of blows) if (amount > 0) await fights(who, npc, () => dealt(npc, who) >= amount, everyone);
  await finish?.();
  assert.ok(npc.getHitpoints() <= 0, "dead");
  const damage = new Map(npc.getCombat().getRecentDamagerEntries().map((entry) => [entry.player, entry.damage])); // until the next tick
  for (let tick = 0; tick < 20 && npc.isRegistered(); tick++) ticks(1);
  mock.mock.restore();
  const of = ({ player }) => loot.filter(([owner]) => owner === player).map(([, id, amount]) => [id, amount]);
  return { of, damage: ({ player }) => damage.get(player) ?? 0 };
}

/**
 * `blows` ([who, damage]) in this order, each the player's own melee hit of just that much; the last one kills the pirate. Its
 * loot by owner, who dealt what, and for whom the kill counts.
 */
async function struckBy(t, blows) {
  const pirate = monster(t, PIRATE, TEMPLE), killers = [];
  api.onNpcDeath(({ npc, killer }) => { if (npc === pirate) killers.push(killer); });
  pirate.setHitpoints(blows.reduce((sum, [, damage]) => sum + damage, 0));
  const kill = await killedBy(t, pirate, [...new Set(blows.map(([who]) => who))].map((who) => [who, 0]), () => {
    for (const [{ player }, damage] of blows) {
      core.CombatFactory.addPendingHit(new core.PendingHit(player, pirate, core.CombatFactory.MELEE_COMBAT, { damage, delay: 0, rollAccuracy: false, experience: false }));
      for (let tick = 0; tick < 3 && dealt(pirate, { player }) < damage; tick++) ticks(1);
      assert.equal(dealt(pirate, { player }), damage, "the hit");
    }
  });
  assert.equal(killers.length, 1);
  return { ...kill, killer: killers[0] };
}

/** Group Ironmen in one group of the Grouping plugin. */
function group(t, size = 2) {
  const members = Array.from({ length: size }, () => enter(t, TEMPLE, "group"));
  const account = ({ player }) => core.Misc.stringToLongBigInt(player.getUsername());
  const made = Groups.create(members[0].player.getProfile(), account(members[0]), Date.now(), true);
  for (const member of members.slice(1)) Groups.addMember(made, account(member), Date.now());
  t.after(() => Groups.remove(made));
  return members;
}

/** Casts Resurrect Greater Ghost from the spellbook, for which A Kingdom Divided must be done. */
async function raiseThrall({ connection, player }) {
  const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find(({ key }) => key === "a_kingdom_divided");
  quest.setStage(player, quest.completionValue);
  player.setSpellbook(core.MagicSpellbook.ARCEUUS);
  for (const [id, amount] of [[I.BOOK_OF_THE_DEAD, 1], [I.BLOOD_RUNE, 5], [I.FIRE_RUNE, 10], [I.COSMIC_RUNE, 1]]) player.getInventory().add(new core.Item(id, amount), false);
  await connection.dispatch([{ type: "widget_action", widgetId: GREATER_GHOST, groupId: GREATER_GHOST >>> 16, childId: GREATER_GHOST & 0xffff, slot: -1, buttonNum: 1 }]);
  ticks(6);
  assert.equal(player.getInventory().getAmount(I.COSMIC_RUNE), 0, "cast");
}

/** `who` raises a thrall and strikes the monster once, and the thrall finishes it. */
async function thrallFinishes(t, who, npc) {
  await raiseThrall(who);
  await fights(who, npc, () => npc.getCombat().getLastToAttack() === who.player, [who]);
  ticks(1);
  npc.setHitpoints(1);
  const roll = t.mock.method(core.Misc, "getRandom", (most) => most);
  for (let tick = 0; tick < 10 && npc.getHitpoints() > 0; tick++) ticks(1);
  roll.mock.restore();
  assert.equal(lastHit.get(npc).getOrigin(), "thrall");
}

/** The blighted supplies `who` had from the Revenant maledictus. */
const supplies = (kill, who) => kill.of(who).filter(([id]) => id === I.BLIGHTED_SUPER_RESTORE_4_).length;

const LOOT = () => [[I.BONES, 1], [I.ADAMANT_PLATEBODY, 1], [I.CHAOS_RUNE, 60], [I.COINS, 1001]];

test("a zombie pirate another player helped with gives an Ironman their share by damage, rounded down", async (t) => {
  for (let run = 0; run < 5; run++) {
    pirateLoot = LOOT();
    const iron = enter(t, TEMPLE, "ironman"), other = enter(t, TEMPLE);
    const kill = await killedBy(t, monster(t, PIRATE, TEMPLE), [[other, 1], [iron]]);
    const [own, helped] = [kill.damage(iron), kill.damage(other)];
    assert.ok(own > helped && helped > 0, `the Ironman did the most, ${own} to ${helped}`);
    const share = (amount) => Math.floor((amount * own) / (own + helped));
    assert.deepEqual([kill.of(iron), kill.of(other)], [[[I.CHAOS_RUNE, share(60)], [I.COINS, share(1001)]], []], `${own} to ${helped}`);
    assert.ok(!iron.lines.includes(NO_LOOT), "loot, so no word of none");
  }
});

test("every other player's damage counts", async (t) => {
  pirateLoot = LOOT();
  const helper = (at) => {
    const who = enter(t, at);
    for (const skill of ["ATTACK", "STRENGTH"]) who.player.getSkillManager().setMaxLevels(core.Skill[skill], 1, false).setCurrentLevels(core.Skill[skill], 1, false);
    return who;
  };
  const iron = enter(t, TEMPLE, "ironman"), other = helper(TEMPLE), pirate = monster(t, PIRATE, TEMPLE);
  pirate.setHitpoints(100);
  const kill = await killedBy(t, pirate, [[iron, 20]], () => thrallFinishes(t, other, pirate));
  const [own, helped] = [kill.damage(iron), kill.damage(other)];
  assert.ok(own > helped && helped > 0, `the Ironman did the most, ${own} to ${helped}`);
  const share = (amount) => Math.floor((amount * own) / (own + helped));
  assert.deepEqual(kill.of(iron), [[I.CHAOS_RUNE, share(60)], [I.COINS, share(1001)]], `${own} to ${helped}`);

  const top = enter(t, CAVES, "ironman"), second = helper(CAVES), maledictus = monster(t, MALEDICTUS, CAVES);
  const boss = await killedBy(t, maledictus, [[top, 20]], () => thrallFinishes(t, second, maledictus));
  assert.ok(boss.damage(top) > boss.damage(second) && boss.of(top).length > 0);
  assert.equal(supplies(boss, second), 1);
});

test("a share that leaves nothing gives the usual line instead", async (t) => {
  pirateLoot = [[I.BONES, 1], [I.ADAMANT_PLATEBODY, 1]];
  const iron = enter(t, TEMPLE, "ironman"), other = enter(t, TEMPLE);
  const kill = await killedBy(t, monster(t, PIRATE, TEMPLE), [[other, 1], [iron]]);
  assert.deepEqual([kill.of(iron), iron.lines.filter((line) => line === NO_LOOT).length], [[], 1]);
});

test("alone, only with a group mate, or no Ironman: the whole loot; a group mate's damage counts as their own for the share", async (t) => {
  pirateLoot = LOOT();
  const alone = enter(t, TEMPLE, "ironman");
  assert.deepEqual((await killedBy(t, monster(t, PIRATE, TEMPLE), [[alone]])).of(alone), LOOT(), "alone");

  const main = enter(t, TEMPLE), other = enter(t, TEMPLE);
  assert.deepEqual((await killedBy(t, monster(t, PIRATE, TEMPLE), [[other, 1], [main]])).of(main), LOOT(), "no Ironman");

  const [first, second] = [enter(t, TEMPLE, "group"), enter(t, TEMPLE, "group")];
  for (const { player } of [first, second]) mates.add(player.getUsername());
  assert.deepEqual((await killedBy(t, monster(t, PIRATE, TEMPLE), [[second, 1], [first]])).of(first), LOOT(), "only a group mate");

  const outsider = enter(t, TEMPLE);
  const kill = await killedBy(t, monster(t, PIRATE, TEMPLE), [[outsider, 1], [second, 1], [first]]);
  const group = kill.damage(first) + kill.damage(second), all = group + kill.damage(outsider);
  assert.deepEqual(kill.of(first), [[I.CHAOS_RUNE, Math.floor((60 * group) / all)], [I.COINS, Math.floor((1001 * group) / all)]], "a mate and an outsider");
});

/** The loot's stacks in proportion to `part` of `all` damage. */
const shareOf = (part, all) => [[I.CHAOS_RUNE, Math.floor((60 * part) / all)], [I.COINS, Math.floor((1001 * part) / all)]];

test("the members of an Ironman group count together for whose loot a pirate's is: the mate with the most damage has the group's share", async (t) => {
  const [first, second] = group(t), outsider = enter(t, TEMPLE), loner = enter(t, TEMPLE, "ironman");
  const cases = {
    "ahead of an outsider only together, with equal damage: whoever hit first": { blows: [[outsider, 20], [first, 15], [second, 15]], gets: first, share: shareOf(30, 50) },
    "the same, the other mate first": { blows: [[second, 15], [outsider, 20], [first, 15]], gets: second, share: shareOf(30, 50) },
    "the mate with more damage, though they hit last": { blows: [[first, 12], [outsider, 20], [second, 18]], gets: second, share: shareOf(30, 50) },
    "ahead of an Ironman of no group": { blows: [[loner, 20], [first, 15], [second, 15]], gets: first, share: shareOf(30, 50) },
    "ahead of two outsiders, who don't count together": { blows: [[outsider, 20], [loner, 20], [first, 15], [second, 15]], gets: first, share: shareOf(30, 70) },
    "as much as an outsider, and first to hit": { blows: [[first, 10], [outsider, 20], [second, 10]], gets: first, share: shareOf(20, 40) },
    "as much as an outsider, who hit first": { blows: [[outsider, 20], [first, 10], [second, 10]], gets: outsider, share: LOOT() },
    "behind an outsider": { blows: [[first, 10], [outsider, 25], [second, 14]], gets: outsider, share: LOOT() },
    "behind an Ironman of no group, who has their own share": { blows: [[first, 10], [loner, 25], [second, 14]], gets: loner, share: shareOf(25, 49) },
  };
  for (const [what, { blows, gets, share }] of Object.entries(cases)) {
    pirateLoot = LOOT();
    const kill = await struckBy(t, blows);
    for (const who of [first, second, outsider, loner]) assert.deepEqual(kill.of(who), who === gets ? share : [], what);
  }
});

test("the kill itself counts for whoever did the most damage alone, and a mate from another group is an outsider", async (t) => {
  const [first, second] = group(t), [third, fourth] = group(t), outsider = enter(t, TEMPLE);
  pirateLoot = LOOT();
  const kill = await struckBy(t, [[outsider, 20], [first, 15], [second, 15]]);
  assert.equal(kill.killer, outsider.player);
  assert.deepEqual([kill.of(first), kill.of(outsider)], [shareOf(30, 50), []]);

  pirateLoot = LOOT();
  const groups = await struckBy(t, [[first, 20], [third, 13], [second, 4], [fourth, 12]]);
  assert.equal(groups.killer, first.player);
  assert.deepEqual([first, second, third, fourth].map(groups.of), [[], [], shareOf(25, 49), []]);
});

/** Puts the player on a task of Krystilia's for 50 pirates; answers how many they still have to kill. */
function onPirateTask({ player }) {
  const sender = player.getPacketSender(), id = [...Slayer.get().taskById.values()].find(({ displayName }) => displayName === "Pirates").id;
  for (const [name, value] of [["slayer_target", id], ["slayer_count", 50], ["slayer_count_original", 50]]) sender.sendConfig(CacheDefinitions.getVarpId(name), value);
  sender.sendVarbit(CacheDefinitions.getVarbitId("slayer_master"), 7);
  return () => sender.getVarp(CacheDefinitions.getVarpId("slayer_count"));
}

test("what a Slayer task adds to a pirate's loot goes with the loot: nobody has it when that is a group's and the kill another player's", async (t) => {
  const [first, second] = group(t), outsider = enter(t, TEMPLE), helper = enter(t, TEMPLE);
  const left = [first, second, outsider, helper].map(onPirateTask);
  const extras = ["slayer_wilderness_key", "slayer_enchantment"].map((obj) => [CacheDefinitions.getObjId(obj), 1]);
  const winning = async (blows) => {
    pirateLoot = LOOT();
    const random = t.mock.method(Math, "random", () => 0); // every roll wins
    const kill = await struckBy(t, blows);
    random.mock.restore();
    return kill;
  };
  const own = await winning([[helper, 15], [outsider, 20]]);
  assert.deepEqual([own.of(outsider), own.of(helper)], [[...extras, ...LOOT()], []], "the kill and the loot are one player's");
  assert.deepEqual(left.map((count) => count()), [50, 50, 49, 50]);

  const kill = await winning([[first, 15], [second, 15], [outsider, 20]]);
  assert.equal(kill.killer, outsider.player);
  assert.deepEqual([kill.of(first), kill.of(second), kill.of(outsider)], [shareOf(30, 50), [], []]);
  assert.deepEqual(left.map((count) => count()), [50, 50, 48, 50], "the kill is the outsider's");
});

test("Ironmen without a group never count together", async (t) => {
  const [one, two] = [enter(t, TEMPLE, "ironman"), enter(t, TEMPLE, "ironman")], [loose, other] = [enter(t, TEMPLE, "group"), enter(t, TEMPLE, "group")], outsider = enter(t, TEMPLE);
  for (const [mine, theirs] of [[one, two], [loose, other]]) {
    pirateLoot = LOOT();
    const kill = await struckBy(t, [[mine, 15], [theirs, 15], [outsider, 20]]);
    assert.deepEqual([mine, theirs, outsider].map(kill.of), [[], [], LOOT()]);
    pirateLoot = LOOT();
    const most = await struckBy(t, [[mine, 15], [theirs, 20], [outsider, 15]]);
    assert.deepEqual([mine, theirs, outsider].map(most.of), [[], shareOf(20, 50), []]);
  }
});

test("a pirate somebody else did the most to gives an Ironman nothing", async (t) => {
  pirateLoot = LOOT();
  const iron = enter(t, TEMPLE, "ironman"), other = enter(t, TEMPLE);
  const kill = await killedBy(t, monster(t, PIRATE, TEMPLE), [[iron, 1], [other]]);
  assert.ok(kill.damage(other) > kill.damage(iron));
  assert.deepEqual([kill.of(iron), kill.of(other)], [[], LOOT()]);
});

test("a revenant's whole loot goes to an Ironman with the most damage, helped or not, and to nobody else", async (t) => {
  const revenant = require("../plugins/npcs/revenants/Data.Revenants").REVENANT_IDS.find((id) => /pyrefiend/i.test(core.CacheDefinitions.getNpc(id)?.name));
  const iron = enter(t, CAVES, "ironman"), other = enter(t, CAVES);
  const most = await killedBy(t, monster(t, revenant, CAVES), [[other, 1], [iron]]);
  assert.ok(most.damage(iron) > most.damage(other) && most.damage(other) > 0);
  assert.ok(most.of(iron).some(([id]) => id === I.REVENANT_ETHER), "ether, which every kill drops");
  assert.deepEqual([most.of(other), iron.lines.includes(NO_LOOT)], [[], false]);

  const helper = enter(t, CAVES, "ironman");
  const less = await killedBy(t, monster(t, revenant, CAVES), [[helper, 1], [other]]);
  assert.ok(less.damage(other) > less.damage(helper) && less.damage(helper) > 0);
  assert.deepEqual(less.of(helper), []);
  assert.ok(less.of(other).some(([id]) => id === I.REVENANT_ETHER));
});

test("the Revenant maledictus gives an Ironman without the most damage no supplies; anyone else has theirs", async (t) => {
  for (const [mode, packs] of [["ironman", 0], [null, 1]]) {
    const top = enter(t, CAVES), helper = enter(t, CAVES, mode);
    const npc = monster(t, MALEDICTUS, CAVES);
    npc.setHitpoints(60);
    const kill = await killedBy(t, npc, [[helper, 1], [top]]);
    assert.ok(kill.damage(top) > kill.damage(helper) && kill.damage(helper) > 0);
    assert.ok(kill.of(top).length > 0, "the loot is the top damager's");
    assert.deepEqual([supplies(kill, helper), kill.of(helper).length > 0], [packs, packs > 0], String(mode));
  }
});
