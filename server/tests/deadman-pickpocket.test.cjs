// Run after `yarn build`: node --test tests/deadman-pickpocket.test.cjs
// Nimbleness: automatic pickpocketing (DeadmanMode:enabled, a real Deadman character).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const NIMBLENESS = 30676;
const STOCKPILING = 30679;
const ACCUMULATION = 30682;
const realRandom = Math.random;
let core;
let next = 9300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { Math.random = realRandom; });

/** A real character of `profile` with no PvP protection left, holding `charms`. */
function character(t, charms = [], profile = "deadman") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`charmpickpo${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3200, 3200, 0));
  player.setProfile(profile);
  player.setAttribute("deadman:protection-end-online", 0);
  for (const id of charms) player.getInventory().add(new core.Item(id), false);
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

const done = (p, succeeded, kind = "pickpocket") => { const d = { player: p, kind, npc: null, succeeded, again: false }; PM.emitCustomEvent("thieving:done", d); return d.again; };

test("a held Nimbleness charm keeps a successful pickpocket going; a stun, no charm or another kind of theft does not", (t) => {
  assert.equal(done(character(t, [NIMBLENESS]), true), true);
  assert.equal(done(character(t, [NIMBLENESS]), false), false, "stunned");
  assert.equal(done(character(t), true), false, "no charm");
  assert.equal(done(character(t, [ACCUMULATION]), true), false, "another charm");
  assert.equal(done(character(t, [NIMBLENESS], "main"), true), false, "not a Deadman character");
  assert.equal(done(character(t, [NIMBLENESS]), true, "stall"), false, "a stall");
});

/** A level-1 man-picker who always fails, run for `ticks`; how many attempts were made. */
function failing(t, charms, setup, click) {
  const p = character(t, charms);
  setup(p);
  const man = core.NPC.create(3106, new core.Location(3201, 3200, 0));
  man.setRegistered(true);
  let attempts = 0;
  const sent = p.sendMessage.bind(p);
  p.sendMessage = (m) => { if (/attempt to pick/.test(m)) attempts++; sent(m); };
  p.getPacketSender().sendTypedMessage = (type, m) => { if (/attempt to pick/.test(m)) attempts++; };
  p.setMobileInteraction(man);
  PM.emitNpcInteraction({ player: p, npc: man, npcId: 3106, definition: core.NpcDefinition.forId(3106), clickType: 3, handled: false });
  for (let i = 0; i < 14; i++) { if (i === 0) click?.(p); core.TaskManager.process(); p.getMovementQueue().process(); }
  return attempts;
}

test("a failure that brings no stun (a dodgy necklace) keeps the automatic pickpocketing going", (t) => {
  Math.random = () => 0.999;
  const stunned = failing(t, [NIMBLENESS], () => {});
  let saves = 0;
  const attempts = failing(t, [NIMBLENESS], (p) => {
    p.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(21143));
    // Every pick fails (high rolls), and the necklace's own 25% roll saves every time. Chosen by who rolls, not by
    // order: the rest of the world rolls on the same ticks.
    Math.random = () => {
      if (!new Error().stack.includes("dodgyNecklaceProtects")) return 0.999;
      saves++;
      return 0;
    };
  });
  assert.equal(stunned, 1);
  assert.ok(attempts > 1, `attempts: ${attempts}`);
  assert.ok(saves >= attempts - 1, `every earlier attempt failed and was saved by the necklace: ${saves} of ${attempts}`);
});

test("another click on the same NPC between an attempt and its result ends the chain", (t) => {
  Math.random = () => 0;
  assert.ok(failing(t, [NIMBLENESS], () => {}) > 2);
  assert.equal(failing(t, [NIMBLENESS], () => {}, (p) => p.getMovementQueue().walkToReset()), 1);
});

test("a second Pickpocket click on the same NPC leaves the chain going", (t) => {
  Math.random = () => 0;
  const attempts = failing(t, [NIMBLENESS], () => {}, (p) => {
    const man = p.getInteractingMobile();
    p.getMovementQueue().walkToReset();
    p.setMobileInteraction(man);
    PM.emitNpcInteraction({ player: p, npc: man, npcId: 3106, definition: core.NpcDefinition.forId(3106), clickType: 3, handled: false });
  });
  assert.ok(attempts > 2, `attempts: ${attempts}`);
});
