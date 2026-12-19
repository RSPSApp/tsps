// Run after `yarn build`: node --test tests/bot-death-player-rules.test.cjs
//
// A bot dies by the player rules, whoever kills it (AGENTS.md, "Bots act as players do"): what it keeps (risk, skull,
// Protect Item), where its untradeables go, and who gets its drop are the same as for a player dying the same way.
// Real engine: every plugin loaded, real Players and the real PlayerDeathTask.dropItems; each case dies once as a
// player and once as a bot, and the two must match.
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
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");

let core, I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let next = 9700;
function actor(t, { bot = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("bd" + p.getIndex());
  p.setPlayerBot(bot);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

const WILDERNESS = () => new core.Location(3100, 3600, 0); // level 11

/** A kit: a tradeable weapon, an untradeable (a fire cape), food and an amulet. */
function kit(p) {
  [I.ABYSSAL_WHIP, I.FIRE_CAPE, I.RUNE_PLATEBODY, I.DRAGON_DAGGER, I.AMULET_OF_GLORY, I.SHARK, I.SHARK]
    .forEach((id, slot) => p.getInventory().setItem(slot, new core.Item(id, 1)));
}

/** `victim` dies to `killer` (null: an NPC) in the Wilderness: what it kept, what hit the floor and for whom, what the grave hooks got. */
function die(t, victim, killer, { skulled = false, protectItem = false } = {}) {
  victim.setLocation(WILDERNESS());
  killer?.setLocation(WILDERNESS());
  if (skulled) core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  if (protectItem) {
    victim.getSkillManager().setMaxLevel(core.Skill.PRAYER, 25).setCurrentLevel(core.Skill.PRAYER, 25);
    victim.getPrayerActive()[PrayerHandler.PROTECT_ITEM] = true;
  }
  const floor = [];
  const register = core.ItemOnGroundManager.registerLocation;
  const registerMock = t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item, location, ...rest) => {
    floor.push({ id: item.getId(), amount: item.getAmount(), owner: owner === killer ? "killer" : owner === victim ? "victim" : owner ? "other" : "none" });
    return register.call(core.ItemOnGroundManager, owner, item, location, ...rest);
  });
  const lost = [];
  const emitDrops = PM.emitPlayerDeathDrops;
  const dropsMock = t.mock.method(PM, "emitPlayerDeathDrops", (event) => {
    lost.push(...[...event.items, ...event.untradeables].map((item) => item.getId()));
    return emitDrops.call(PM, event);
  });
  const kept = PlayerDeathTask.dropItems(victim, killer, WILDERNESS()).map((item) => item.getId());
  registerMock.mock.restore();
  dropsMock.mock.restore();
  const sort = (list) => [...list].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return { kept: sort(kept), floor: sort(floor), lost: sort(lost) };
}

for (const [label, options] of [
  ["unskulled", {}],
  ["unskulled with Protect Item", { protectItem: true }],
  ["skulled", { skulled: true }],
  ["skulled with Protect Item", { skulled: true, protectItem: true }],
]) {
  for (const [killedBy, killerIsBot] of [["a player", false], ["a bot", true], ["an NPC", null]]) {
    test(`a bot ${label}, killed by ${killedBy}, keeps and drops what a player would`, (t) => {
      const outcome = (victimIsBot) => {
        const victim = actor(t, { bot: victimIsBot });
        kit(victim);
        const killer = killerIsBot === null ? null : actor(t, { bot: killerIsBot });
        return die(t, victim, killer, options);
      };
      const expected = outcome(false);
      assert.deepEqual(outcome(true), expected);
    });
  }
}

test("a bot killed in the Wilderness pays no blood money of its own", (t) => {
  const victim = actor(t, { bot: true });
  kit(victim);
  const killer = actor(t);
  die(t, victim, killer, { skulled: true });
  assert.equal(killer.getInventory().getAmount(I.BLOOD_MONEY), 0);
});

test("bot-versus-bot currency: paid as a player's kill is, unless the killer's plan sets noBotDrops (then withheld, nothing else)", (t) => {
  const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
  const [victim, killer, human] = [actor(t, { bot: true }), actor(t, { bot: true }), actor(t)];
  const rowOf = new Map([[killer.getUsername(), { script: "pvp_fighter" }]]);
  const run = (noBotDrops) => Plans._state.deployed.set("nbd_test", { bots: [killer.getUsername()], rowOf, rows: [], noBotDrops });
  t.after(() => Plans._state.deployed.delete("nbd_test"));
  const asks = (by, id) => PlayerDeathTask.allowsLoot(victim, by, id);
  assert.equal(asks(killer, I.COINS), true, "no plan: paid as for a player");
  run(false);
  assert.equal(asks(killer, I.BLOOD_MONEY), true, "option off");
  run(true);
  assert.equal(asks(killer, I.COINS), false);
  assert.equal(asks(killer, I.BLOOD_MONEY), false);
  assert.equal(asks(killer, I.SHARK), true, "only currency");
  assert.equal(asks(human, I.COINS), true, "a human killer");
  const drop = (id, by) => {
    const event = { player: victim, killer: by, item: new core.Item(id, 1), dropEligible: true, handled: false };
    PM.emitPlayerDeathItemDrop(event);
    return event.handled;
  };
  assert.equal(drop(I.COINS, killer), true);
  assert.equal(drop(I.SHARK, killer), false);
  assert.equal(drop(I.COINS, human), false);
});

test("an unprotected ornate maul pays 90% of the maul and handle only on eligible PvP deaths", (t) => {
  const value = id => core.ItemDefinition.forId(id).getGrandExchangeValue();
  const amount = Math.floor((value(I.GRANITE_MAUL) + value(I.ORNATE_MAUL_HANDLE)) * 0.9);
  assert.ok(amount > 0);
  for (const id of [I.GRANITE_MAUL_5, I.GRANITE_MAUL_7]) {
    const outcome = (bot, killer, protectItem = false) => {
      const victim = actor(t, { bot });
      victim.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, 1));
      return die(t, victim, killer, { skulled: true, protectItem });
    };
    for (const bot of [true, false]) {
      const lost = outcome(bot, actor(t));
      assert.deepEqual(lost.kept, []);
      assert.deepEqual(lost.floor, [{ id: I.COINS, amount, owner: "killer" }]);
    }
    const protectedMaul = outcome(true, actor(t), true);
    assert.deepEqual(protectedMaul.kept, [id]);
    assert.deepEqual(protectedMaul.floor, []);
    assert.deepEqual(outcome(true, actor(t, { bot: true })).floor, [{ id: I.COINS, amount, owner: "killer" }], "a bot killer is paid as a player is");
    assert.ok(!outcome(true, null).floor.some(drop => drop.id === I.COINS));
  }
});
