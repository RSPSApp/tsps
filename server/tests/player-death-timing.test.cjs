// Run after `yarn build`: node --test tests/player-death-timing.test.cjs
// How long a player's death takes, through the real hitpoints-to-zero path (Player.appendDeath): live plays animation 836
// three ticks after 0 hitpoints shows and respawns seven after it (recorded alike on ordinary,
// Deadman, Last Man Standing, PvP and revision 237-238 Leagues worlds). The Wintertodt's cold does it in 1 and 5.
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
const Shared = require("../plugins/minigames/wintertodt/Shared.Wintertodt");
const Warmth = require("../plugins/minigames/wintertodt/Warmth.Wintertodt");
const { Skill } = require("../dist/game/model/Skill");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");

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

test("a lethal hit during interruptible travel keeps the player on the death tile until respawn", (t) => {
  const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
  const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
  const player = mortal(t);
  const start = player.getLocation().clone();
  const type = new TeleportType(3, TeleportType.NORMAL.getStartAnimation(), null,
    TeleportType.NORMAL.getEndAnimation(), null, null, null, { combatInterruptible: true, busy: true });
  let arrived = false;
  TeleportHandler.teleport(player, new Location(3213, 3424, 0), type, false, () => { arrived = true; });
  const seen = dieAndWatch(player, tick => {
    if (tick < 7) {
      assert.equal(player.getLocation().equals(start), true);
      assert.equal(player.getMovementQueue().isMovementBlocked(), true);
    }
  });
  assert.equal(arrived, false);
  assert.deepEqual(seen, { animation: 3, line: 7, restored: 7 });
});

test("a death a plugin settles as quick (the Wintertodt's cold) takes 1 and 5", (t) => {
  quick.on = true;
  try {
    assert.deepEqual(dieAndWatch(mortal(t)), { animation: 1, line: 5, restored: 5 });
  } finally {
    quick.on = false;
  }
});

test("hits, heals and a second lethal blow in the extra ticks change nothing: one death, one respawn", (t) => {
  const player = mortal(t);
  let lines = 0;
  const say = player.sendMessage;
  player.sendMessage = (text) => { if (text === "Oh dear, you are dead!") lines++; say(text); };
  const full = player.getSkillManager().getMaxLevel(Skill.HITPOINTS);
  const held = [];
  const seen = dieAndWatch(player, (tick) => {
    if (tick < 7) {
      player.heal(50);
      player.setHitpoints(0);
      player.getCombat().getHitQueue().addPendingDamage([new HitDamage(5, HitMask.RED)]);
      held.push(player.getHitpoints());
      assert.equal(player.isFinishingDeath(), true, `tick ${tick}`);
      assert.equal(player.heldByDeath(), true, `tick ${tick}`);
    }
  });
  assert.deepEqual(held, Array(6).fill(0));
  assert.deepEqual(seen, { animation: 3, line: 7, restored: 7 });
  assert.equal(lines, 1);
  assert.ok(player.getHitpoints() > 0 && player.getHitpoints() <= full);
  assert.equal(player.isFinishingDeath(), false);
});

test("a player who leaves in the middle of the death is held until the respawn, inside the hold's 10 ticks", (t) => {
  const player = mortal(t);
  const held = [];
  dieAndWatch(player, (tick) => { held.push(player.heldByDeath()); });
  assert.deepEqual(held.slice(0, 7), [true, true, true, true, true, true, false]);
  assert.ok(Player.DEATH_HOLD_TICKS - 7 >= 3);
});

test("logging out in the extra ticks ends the death with the session: no respawn line follows", (t) => {
  const player = mortal(t);
  const seen = dieAndWatch(player, (tick) => { if (tick === 2) player.onLogout(); });
  assert.equal(seen.line, undefined);
  assert.equal(player.getHitpoints(), 0);
});

test("what is open closes, and walking and fighting stop, on the first tick of the death, not at the animation", (t) => {
  const player = mortal(t);
  const closed = [];
  let tick = 0;
  const sender = player.getPacketSender();
  player.getPacketSender = () => new Proxy(sender, { get: (target, key) => (key === "sendInterfaceRemoval" ? () => { closed.push(tick); return sender; } : target[key]) });
  player.setHitpoints(0);
  for (tick = 1; tick <= 3; tick++) {
    TaskManager.process();
    if (tick === 1) assert.equal(player.getMovementQueue().isBlockMovement?.() ?? true, true);
  }
  assert.deepEqual(closed, [1]);
});

test("player:death-held reaches content on the first tick, once, before the animation, whatever the delay", (t) => {
  for (const delay of [undefined, 0]) {
    quick.on = delay === 0;
    const player = mortal(t);
    const held = [];
    let tick = 0, animation = null;
    const off = PluginManager.createApi("DeathHeldProbe" + (delay ?? "d") + player.getUsername());
    off.onCustomEvent("player:death-held", (e) => { if (e.player === player) held.push(tick); });
    const animate = player.performAnimation.bind(player);
    player.performAnimation = (a) => { if (a.getId() === 836) animation ??= tick; return animate(a); };
    player.setHitpoints(0);
    for (tick = 1; tick <= 9; tick++) TaskManager.process();
    quick.on = false;
    assert.deepEqual(held, [1], "once, on the first tick");
    assert.equal(animation, delay === 0 ? 1 : 3);
  }
});

test("the Wintertodt's cold, through its own hook and the hit queue, takes 1 and 5; a blow in a fight takes 3 and 7", (t) => {
  const api = PluginManager.createApi("DeathTimingWintertodt");
  Shared.bind(api);
  Warmth.attach(api);
  const player = mortal(t);
  player.setRegistered(true);
  t.after(() => player.setRegistered(false));
  Warmth.setWarmth(player, 10);
  Warmth.hurt(player, "area", "cold");
  assert.equal(player.getHitpoints() > 0, true, "the hit has yet to land");
  player.getCombat().getHitQueue().process(World.getProcessCycle() + 1);
  assert.equal(player.getHitpoints(), 0);
  const seen = {};
  const animate = player.performAnimation.bind(player);
  player.performAnimation = (animation) => { if (animation.getId() === 836) seen.animation ??= tick; return animate(animation); };
  const say = player.sendMessage;
  player.sendMessage = (text) => { if (text === "Oh dear, you are dead!") seen.line ??= tick; say(text); };
  let tick = 0;
  for (tick = 1; tick <= 12; tick++) TaskManager.process();
  assert.deepEqual(seen, { animation: 1, line: 5 });
  // Not overcome by the cold: the same player, a tick later, dies the ordinary way.
  const other = mortal(t);
  assert.deepEqual(dieAndWatch(other), { animation: 3, line: 7, restored: 7 });
});
