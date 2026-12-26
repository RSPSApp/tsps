// Run after `yarn build`: node --test tests/poison-waste-gas-jets.test.cjs
//
// The Poison Waste Dungeon's gas jets (rsprox.net 1694 rev 226, ticks 3929-4067): all of them blow together every
// 15 ticks for three ticks (loc 49762 and the pog_gas_jet area sound, then back to 49761), and whoever stands on one
// as it blows takes 19 with "A jet of hot and sulphurous gas blasts into your face!", "Ouch!" and pog_sulphur_jet.
// Beside one is safe. Real client packets, World ticks, the cache map and every plugin. The jets' phase is not
// recorded, so each test finds a burst first and counts from it.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const JET = [1506, 4263]; // pog_cave_gas_jet, rotation 2 (1694, tick 3989)
const BLOWING = 49762; // pog_cave_gas_jet_anim
const MESSAGE = "<col=e00a19>A jet of hot and sulphurous gas blasts into your face!";
const GAS_SOUND = 7507, BLAST_SOUND = 7492;
let core, nextName = 1;
before(async () => { core = await boot(); });

const blowing = () => core.MapObjects.get(BLOWING, new core.Location(JET[0], JET[1], 1), null) != null;

function visitor(t, [x, y], { running = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(x, y, 1));
  core.RegionManager.loadMapFiles(x, y);
  player.setUsername(`jet${nextName++}`);
  player.setAttribute("bot-skip-persistence", true);
  player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99).setCurrentLevel(core.Skill.HITPOINTS, 99, true);
  assert.ok(core.World.getPlayers().add(player));
  session.setPlayer(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  player.setRunning(running);
  for (let i = 0; i < 4 && player.isNeedsPlacement(); i++) core.World.process();
  player.needsPlacement = false;
  player.setRegistered(true);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  const messages = [], said = [], sounds = [], areaSounds = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return sendMessage(text, ...rest); };
  const forceChat = player.forceChat.bind(player);
  player.forceChat = (text) => { said.push(text); return forceChat(text); };
  const sender = player.getPacketSender();
  const sendSound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push(id); return sendSound(id, ...rest); };
  const sendAreaSound = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (id, ax, ay, z, loops, delay, radius, ...rest) => {
    areaSounds.push({ id, x: ax, y: ay, z, loops, radius });
    return sendAreaSound(id, ax, ay, z, loops, delay, radius, ...rest);
  };
  const hits = () => messages.filter((text) => text === MESSAGE).length;
  return { player, connection, messages, said, sounds, areaSounds, hits };
}

/** Ticks until the jets blow, the burst's tick included; fails after two cycles. */
function untilBurst() {
  for (let ticks = 1; ticks <= 30; ticks++) {
    const was = blowing();
    core.World.process();
    if (!was && blowing()) return ticks;
  }
  assert.fail("the jets never blew");
}

function tick(count) {
  for (let i = 0; i < count; i++) core.World.process();
}

test("standing on a jet: hit once a burst, as it blows, never between; beside it nothing (1694, ticks 3989 and 4004)", (t) => {
  const on = visitor(t, JET);
  const beside = visitor(t, [JET[0] + 1, JET[1] + 1]);
  untilBurst();
  tick(1);
  assert.equal(on.player.getHitpoints(), 80, "99 less the recorded 19");
  assert.equal(on.hits(), 1);
  assert.deepEqual(on.said, ["Ouch!"]);
  assert.ok(on.sounds.includes(BLAST_SOUND), "pog_sulphur_jet");
  assert.ok(on.areaSounds.some(({ id, x, y, z, loops, radius }) => id === GAS_SOUND && x === JET[0] && y === JET[1] && z === 1
    && loops === 1 && radius === 5), "pog_gas_jet at the jet");
  tick(2);
  assert.equal(blowing(), false, "still again three ticks after the burst");
  assert.equal(on.hits(), 1, "once for the whole burst");
  assert.equal(untilBurst(), 12, "the next burst 15 ticks after the last");
  tick(1);
  assert.equal(on.hits(), 2);
  assert.equal(on.player.getHitpoints(), 61);
  assert.equal(beside.hits(), 0);
  assert.equal(beside.player.getHitpoints(), 99);
});

test("the recorded run: onto the jet the tick before it blows and off it as it blows, hit all the same (1694, ticks 3988-3989)", async (t) => {
  const p = visitor(t, [JET[0] + 2, JET[1]], { running: true });
  untilBurst();
  tick(13);
  await p.connection.dispatch([{ type: "move", worldX: JET[0] - 2, worldY: JET[1], modifierFlags: 0 }]);
  tick(1);
  assert.deepEqual([p.player.getLocation().getX(), p.player.getLocation().getY()], JET, "on the jet, still quiet");
  assert.equal(p.hits(), 0);
  tick(1);
  assert.equal(blowing(), true);
  assert.deepEqual([p.player.getLocation().getX(), p.player.getLocation().getY()], [JET[0] - 2, JET[1]]);
  assert.equal(p.hits(), 1);
  tick(3);
  assert.equal(p.player.getHitpoints(), 80);
});

test("walking over a jet while it is still is safe", async (t) => {
  const p = visitor(t, [JET[0] + 2, JET[1]]);
  untilBurst();
  tick(4);
  await p.connection.dispatch([{ type: "move", worldX: JET[0] - 2, worldY: JET[1], modifierFlags: 0 }]);
  tick(6);
  assert.deepEqual([p.player.getLocation().getX(), p.player.getLocation().getY()], [JET[0] - 2, JET[1]]);
  assert.equal(p.hits(), 0);
  assert.equal(p.player.getHitpoints(), 99);
});
