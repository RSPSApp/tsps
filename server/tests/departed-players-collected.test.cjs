// Run after `yarn build`: node --test tests/departed-players-collected.test.cjs
//
// Nothing keeps the Player who left: not a quest's timer, and not the monster they were fighting.
// Real plugins, real Players, the real login and logout; the garbage collector is the judge.
const assert = require("node:assert/strict");
const path = require("node:path");
const v8 = require("node:v8");
const vm = require("node:vm");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** Enters the world as a login does: the player list first, then every plugin's login hooks. */
async function enterWorld() {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {}, flush() {},
  };
  const username = "leaver";
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(3222, 3218, 0));
  session.setPlayer(player);
  player.setUsername(username);
  player.setAttribute("bot-skip-persistence", true); // no save file for this account
  assert.equal(core.World.getPlayers().add(player), true);
  PM.emitPlayerLogin({ player, username, isNewAccount: false });
  await core.World.process();
  return player;
}

/** Waits for the session's own timer and the garbage collector, then counts the Players still held. */
async function stillHeld(left) {
  v8.setFlagsFromString("--expose-gc");
  const collect = vm.runInNewContext("gc");
  const held = () => left.filter((player) => player.deref()).length;
  for (let round = 0; round < 10 && held(); round++) {
    for (let wait = 0; wait < 25; wait++) await core.World.process();
    await new Promise((resolve) => setTimeout(resolve, 20));
    collect();
  }
  return held();
}

test("a Player who logs in and out is free to be collected", async () => {
  const visit = async () => {
    const player = await enterWorld();
    player.requestLogout();
    await core.World.process();
    assert.equal(player.isRegistered(), false, "out of the world");
    return new WeakRef(player);
  };
  assert.equal(await stillHeld([await visit(), await visit(), await visit()]), 0);
});

test("a monster that lives on doesn't collect the Players who fought it and left", async () => {
  const monster = core.NPC.create(core.NpcIdentifiers.GIANT_RAT, new core.Location(3222, 3219, 0));
  assert.equal(core.World.getNpcs().add(monster), true);
  const fight = async () => {
    const player = await enterWorld();
    for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH]) player.getSkillManager().setCurrentLevel(skill, 99, false);
    let hits = 0;
    const fightOn = async () => {
      if (monster.getHitpoints() < 1000) hits++;
      monster.setHitpoints(1000); // both outlive the fight
      player.setHitpoints(99);
      player.getCombat().attack(monster);
      await core.World.process();
    };
    for (let tick = 0; tick < 20; tick++) await fightOn();
    // What the server does when a connection closes on its own; the fight holds the player for up to 100 ticks.
    player.setDisconnectSource("socket_close");
    core.World.getRemovePlayerQueue().push(player);
    for (let tick = 0; tick < 120 && player.isRegistered(); tick++) await fightOn();
    assert.equal(player.isRegistered(), false, "out of the world, still swinging");
    assert.ok(hits > 5, `they fought (${hits} hits)`);
    return new WeakRef(player);
  };
  const left = [await fight(), await fight()];
  await fight(); // the monster's last attack still names its last victim
  assert.equal(monster.isRegistered(), true, "it is still there");
  assert.equal(await stillHeld(left), 0, "the ones before that are free to be collected");
});
