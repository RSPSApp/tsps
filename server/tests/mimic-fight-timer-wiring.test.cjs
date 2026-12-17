// Run after `yarn build`: node --test tests/mimic-fight-timer-wiring.test.cjs
// One Mimic kill with every plugin loaded, on the real cache: the casket is entered and
// challenged, and the death goes out through the plugin manager as NPCDeathTask sends it. So
// Combat Achievements' own death hook, NpcDrops and the Mimic's reward all hear it, and the kill
// must count once, through the Mimic plugin, with its lines before Mimic Veteran's. The boss page's
// personal best and Reset time go through Combat Achievements' events. The fake-API cases are in
// mimic-fight-timer.test.cjs.
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Lair = require("../plugins/bosses/mimic/Lair.Mimic");
const Challenge = require("../plugins/bosses/mimic/Challenge.Mimic");
const State = require("../plugins/bosses/mimic/State.Mimic");

let core;
const oldBots = process.env.DISABLE_PLAYER_BOTS;
before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  const root = path.resolve(__dirname, "..");
  await CachePipeline.initialize(root);
  PluginManager.loadFromDirectory(path.join(root, "plugins"));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});
after(() => {
  if (oldBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
  else process.env.DISABLE_PLAYER_BOTS = oldBots;
});

/** A player by Watson's strange casket carrying an elite Mimic, and the lines it is sent. */
function mimicPlayer(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  t.after(() => {
    try {
      const area = player.getPrivateArea?.();
      if (area && Lair.sessionOf(area)) Lair.end(area);
      core.GameConstants.PLAYER_PERSISTENCE.cancelRequestedSave(player);
      core.TaskManager.cancelTasks(player);
    } finally { player.setRegistered(false); }
  });
  player.setAttribute("bot-skip-persistence", true);
  player.setIndex(1901);
  player.setUsername("mimictimerwiring");
  player.setRegistered(true);
  player.setLocation(new core.Location(1645, 3570, 1));
  player.needsPlacement = false;
  const casket = new core.Item(core.ItemIdentifiers.MIMIC, 1);
  State.initialize(casket, "elite", 5);
  player.getInventory().setItem(0, casket);
  State.ensure(player, casket);
  const messages = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { messages.push(text); return sender; });
  t.mock.method(sender, "sendTypedMessage", (_type, text) => { messages.push(text); return sender; });
  return { player, messages };
}

function caRequest(name, player, extra = {}) {
  const request = { player, monster: "Mimic, The", ...extra };
  PluginManager.emitCustomEvent(name, request);
  return request;
}

test("a Mimic kill counts once, through the Mimic plugin, and is timed for the boss page", (t) => {
  const { player, messages } = mimicPlayer(t);
  let now = 20_000;
  t.mock.method(core.World, "getProcessCycle", () => now);
  // A hook that throws is caught and logged; none may throw for this kill.
  const errors = [];
  t.mock.method(console, "error", (...args) => { errors.push(args.map(String).join(" ")); });

  assert.equal(Lair.enterArena(player), true);
  const session = Lair.sessionOf(player.getPrivateArea());
  assert.ok(session, "the arena is the player's");
  assert.equal(Challenge.challenge({ player, npc: session.casket }), true);
  const mimic = session.boss;
  assert.equal(mimic.getId(), core.NpcIdentifiers.THE_MIMIC_2);

  now += 83;
  assert.equal(PluginManager.emitNpcBeforeDeath({ npc: mimic, preventDeath: false, animateAtOnce: false }), false);
  now += 4;
  const at = mimic.getLocation();
  PluginManager.emitNpcDeath({ killer: player, damagers: [player], lastDamager: player, lastDamagerWeaponId: -1,
    npc: mimic, npcId: mimic.getId(), location: { x: at.getX(), y: at.getY(), z: at.getZ() }, remains: null });
  assert.deepEqual(errors, []);

  const kill = messages.indexOf("Your Mimic kill count is: <col=ff0000>1</col>.");
  assert.ok(kill >= 0, `kill count line in ${JSON.stringify(messages)}`);
  assert.equal(messages[kill + 1], "Fight duration: <col=ff0000>0:50</col> (new personal best)");
  const task = messages.findIndex((line) => line.includes("combat task: <col=") && line.includes("Mimic Veteran"));
  assert.ok(task > kill + 1, `Mimic Veteran after the kill lines in ${JSON.stringify(messages)}`);
  assert.equal(caRequest("combat-achievements:count", player).total, 1, "counted once, not also by the NPC's name");
  assert.equal(session.boss, null, "the fight's own death hook still ran");

  assert.equal(caRequest("combat-achievements:personal-best", player, { best: null }).best, 83);
  assert.equal(caRequest("combat-achievements:reset-best", player, { handled: false }).handled, true);
  assert.equal(caRequest("combat-achievements:personal-best", player, { best: null }).best, null);
});
