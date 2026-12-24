// Run after `yarn build`: node --test tests/deadman-death-rules-off.test.cjs
//
// The ordinary world with DeadmanMode off (the default): death, kept counts, graves, prayers and lair doors are
// as before, even for a character whose profile says "deadman", and no blood money drops. The Deadman counterpart
// is tests/deadman-death-rules.test.cjs.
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

const RUNE_SCIMITAR = 1333;
const TOKKUL = 6529;
const WILDERNESS = [3100, 3600, 0];
let core, next = 9950;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = {};
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, at = WILDERNESS) {
  const messages = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`ordinary${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(...at));
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  player.messages = messages;
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

function die(t, victim, killer) {
  const floor = [];
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item) => { floor.push([owner, item.getId()]); return null; });
  core.CombatFactory.skull(victim, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const kept = PlayerDeathTask.dropItems(victim, killer, victim.getLocation());
  PlayerDeathTask.returnKeptItems(victim, kept);
  PM.emitPlayerDefeated(killer, victim);
  return { floor, grave: (victim.getAttribute("gravestones:grave")?.items ?? []).map((item) => item.id), kept };
}

test("no Deadman hook is registered: the kept count, grave routing and Protect Item are the usual", (t) => {
  const p = character(t);
  p.setProfile("deadman");
  p.getSkillManager().setMaxLevel(core.Skill.PRAYER, 70);
  p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 70);
  assert.equal(PlayerDeathTask.getAmountToKeep(p), 3);
  assert.equal(PlayerDeathTask.getAmountToKeep(p, character(t)), 3, "a PvP death keeps three too (the Wilderness skull rules apply separately)");
  assert.equal(core.PrayerHandler.canUse(p, core.PrayerData.PROTECT_ITEM, false), true);
  const rules = { player: p, killer: null, tradeablesToFloor: false, untradeablesToGrave: null };
  PM.emitCustomEvent("gravestones:rules", rules);
  assert.deepEqual([rules.tradeablesToFloor, rules.untradeablesToGrave], [false, null]);
  p.setLocation(new core.Location(3190, 3270, 0));
  assert.equal(PlayerDeathTask.isPvpDeath(p, character(t)), false, "the fields near Lumbridge are no PvP ground");
  const rule = { player: p, killer: null, playerKill: true, count: 3 };
  PM.emitCustomEvent("player-death:kept-count", rule);
  assert.equal(rule.count, 3);
});

test("a PvM death takes every lost item to the grave and a PvP death drops the tradeable ones with no blood money", (t) => {
  const p = character(t, [3222, 3218, 0]);
  p.getInventory().setItem(0, new core.Item(RUNE_SCIMITAR, 1));
  p.getInventory().setItem(1, new core.Item(TOKKUL, 1));
  const pvm = die(t, p, null);
  assert.deepEqual(pvm.floor.filter(([, id]) => id !== core.ItemIdentifiers.BONES), [], "the scimitar is in the grave, not on the floor");
  assert.deepEqual(pvm.grave.sort((a, b) => a - b), [RUNE_SCIMITAR, TOKKUL]);

  const victim = character(t);
  const killer = character(t);
  victim.getInventory().setItem(0, new core.Item(RUNE_SCIMITAR, 1));
  victim.getInventory().setItem(1, new core.Item(TOKKUL, 1));
  const pvp = die(t, victim, killer);
  assert.deepEqual(pvp.floor.filter(([, id]) => id !== core.ItemIdentifiers.BONES), [[killer, RUNE_SCIMITAR]]);
  assert.deepEqual(pvp.grave, [TOKKUL], "an untradeable goes to the victim's grave");
  assert.equal(victim.getInventory().getAmount(TOKKUL), 0, "and not back to the victim as well");
});

test("the lair, general and raid doors are not Deadman-gated", (t) => {
  const p = character(t, [3291, 3849, 0]);
  p.setProfile("deadman");
  const event = (objectId, name, option, at) => ({
    player: p, objectId, clickType: 3, option, handled: false, location: { x: at[0], y: at[1], z: at[2] },
    object: { getId: () => objectId, getLocation: () => new core.Location(...at), getDefinition: () => ({ getName: () => name, getInteractions: () => [option] }) },
  });
  PM.emitObjectInteraction(event(47140, "Cave Entrance", "Peek", [3291, 3849, 0]));
  PM.emitObjectInteraction(event(26502, "Big door", "Peek", [2839, 5295, 2]));
  PM.emitObjectInteraction(event(29789, "Chambers of Xeric", "Enter", [1235, 3573, 0]));
  assert.ok(!p.messages.some((text) => /No Peeking|PvP protection|alchemy value/.test(text)), p.messages.join(" | "));
});
