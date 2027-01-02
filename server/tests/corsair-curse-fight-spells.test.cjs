// Run after `yarn build`: node --test tests/corsair-curse-fight-spells.test.cjs
// Ithoi's spells in the fight as all 24 casts of the four normal-world recordings that have it show them (rsprox.com,
// docs/quests/the-corsair-curse/README.md): to cycle 90 at a player on the next tile (9 casts), to 91 at one four tiles away
// (15), two of whom run up to him in that very tick, and three ticks from the cast to what it does. The real click, fight and ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("corsair-curse-fight-spells");
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const KILL_ORDER = 8, ITHOI = 7964, STAIRS = 31735, FOOT = [2532, 2833, 0];
let core, engine, next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
after(async () => {
  for (const player of [...World.getPlayers()]) if (player) player.getSession().getChannel().close();
  await ticks(3);
});

const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };

function enter(name) {
  const listeners = [];
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; }, send() { return true; }, onData() {}, onError() {},
    onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3; this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  });
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  connection.player.needsPlacement = false;
  return connection;
}

/** Up Ithoi's stairs by the click. His casts from then on, with the tick, and what they did to the player. */
async function fight(tiles) {
  const connection = enter(`caster${next++}`), { player } = connection;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(FOOT[0], FOOT[1], true);
  player.moveTo(new core.Location(...FOOT));
  QuestRuntime.getRegisteredQuests().findLast(({ key }) => key === "the_corsair_curse").setStage(player, KILL_ORDER);
  player.setAutoRetaliate(false);
  const skills = player.getSkillManager(), { HITPOINTS } = core.Skill;
  skills.setMaxLevel(HITPOINTS, 99);
  await ticks(2);
  connection.dispatch([{ type: "object_option", id: STAIRS, x: 2531, y: 2833, clickType: 1 }]);
  const find = () => [...World.getNpcs()].find((npc) => npc?.getId?.() === ITHOI && npc.getOwner?.() === player);
  for (let i = 0; i < 6 && !find(); i++) await ticks(1);
  const ithoi = find();
  assert.ok(ithoi, "the climb leads to his fight");
  const one = { player, ithoi, tick: 0, casts: [], effects: [] };
  one.stand = (away) => {
    const at = ithoi.getLocation();
    player.moveTo(new core.Location(at.getX(), at.getY() - away, at.getZ()));
    player.needsPlacement = false;
  };
  const sender = player.getPacketSender(), shoot = sender.sendProjectile.bind(sender), say = sender.sendMessage.bind(sender);
  sender.sendProjectile = (from, to, ...rest) => {
    one.casts.push({ tick: one.tick, end: rest[1], start: rest[6], tiles: Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY())) });
    return shoot(from, to, ...rest);
  };
  sender.sendMessage = (text, ...rest) => {
    if (text === "You feel weakened.") one.effects.push(one.tick);
    return say(text, ...rest);
  };
  one.pass = async () => {
    player.setHitpoints(99);
    one.tick++;
    await ticks(1);
    if (player.getHitpoints() < 99) one.effects.push(one.tick);
  };
  one.stand(tiles);
  return one;
}

for (const [tiles, end] of [[1, 90], [4, 91]]) {
  test(`at ${tiles === 1 ? "the next tile" : "four tiles"} his spells fly to cycle ${end}, and what they do comes three ticks after the cast`, async () => {
    const one = await fight(tiles);
    for (let i = 0; i < 300; i++) await one.pass();
    assert.ok(one.casts.length > 40, `${one.casts.length} casts`);
    assert.deepEqual([...new Set(one.casts.map((cast) => `${cast.tiles} ${cast.start}-${cast.end}`))], [`${tiles} 51-${end}`]);
    assert.ok(one.effects.length > 3, `${one.effects.length} of them did something`);
    const cast = new Set(one.casts.map(({ tick }) => tick));
    assert.deepEqual(one.effects.filter((tick) => !cast.has(tick - 3)), []);
  });
}
