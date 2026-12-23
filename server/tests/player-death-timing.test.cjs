// Run after `yarn build`: node --test tests/player-death-timing.test.cjs
// How long a player's death takes, through the real hitpoints-to-zero path (Player.appendDeath): live plays animation 836
// three ticks after 0 hitpoints shows and respawns seven after it (rsprox: 181 of 183 deaths on ordinary worlds, and every
// Deadman, Last Man Standing, PvP world and revision 237-238 Leagues death). The Wintertodt's cold does it in 1 and 5.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameConstants } = require("../dist/game/GameConstants");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { Location } = require("../dist/game/model/Location");
const { PlayerRights } = require("../dist/game/model/rights/PlayerRights");
const { World } = require("../dist/game/World");

const quick = { on: false };
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.createApi("DeathTimingTest").onPlayerBeforeDeath((event) => { if (quick.on) event.delay = 0; });
});

let nextIndex = 1950;
function mortal(t) {
  t.mock.method(GameConstants.PLAYER_PERSISTENCE, "requestSave", () => {});
  const player = new Player(null);
  const index = nextIndex++;
  player.setUsername(`mortal${index}`);
  player.getIndex = () => index;
  player.setRights(PlayerRights.NONE);
  const sender = new Proxy({}, { get: (_t, key) => (...args) => ((key === "isSubInterfaceOpen") ? false : (key === "getVarbit" || key === "getVarp") ? 0 : sender) });
  player.getPacketSender = () => sender;
  player.messages = [];
  player.sendMessage = (text) => { player.messages.push(text); };
  const players = World.getPlayers();
  players.get = ((get) => (i) => (i === index ? player : get(i)))(players.get.bind(players));
  player.setLocation(new Location(3222, 3218, 0));
  return player;
}

/** The ticks, counted from the one the hitpoints reach 0 in, that the animation, the line and the full hitpoints come on. */
function dieAndWatch(player, onTick = () => {}) {
  const seen = {};
  let tick = 0;
  const animate = player.performAnimation.bind(player);
  player.performAnimation = (animation) => { if (animation.getId() === 836) seen.animation ??= tick; return animate(animation); };
  const say = player.sendMessage;
  player.sendMessage = (text) => { if (text === "Oh dear, you are dead!") seen.line ??= tick; say(text); };
  player.setHitpoints(0);
  for (tick = 1; tick <= 12; tick++) {
    TaskManager.process();
    if (player.getHitpoints() > 0) seen.restored ??= tick;
    onTick(tick);
  }
  return seen;
}

test("a death plays 836 three ticks after 0 hitpoints and respawns seven after", (t) => {
  assert.deepEqual(dieAndWatch(mortal(t)), { animation: 3, line: 7, restored: 7 });
});

test("a death a plugin settles as quick (the Wintertodt's cold) takes 1 and 5", (t) => {
  quick.on = true;
  try {
    assert.deepEqual(dieAndWatch(mortal(t)), { animation: 1, line: 5, restored: 5 });
  } finally {
    quick.on = false;
  }
});
