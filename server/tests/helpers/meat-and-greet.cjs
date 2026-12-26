// Shared by the Meat and Greet tests: a real player in the real world, one World.process a tick, native packets, and a log of
// what the client is sent and what the player and the quest's NPCs do, each with its tick.
const assert = require("node:assert/strict");
if (!process.env.PLAYER_SAVE_DATABASE_PATH) require("./isolated-plugin-runtime.cjs")("meat-and-greet");
const h = require("../quest-capture-harness.cjs");
require("./clean-hook-log.cjs");
h.key = "meat_and_greet";

const ALPHA = 13812, PACK_WOLF = 13813, CUTSCENE_MINOTAUR = 13814, MINOTAUR = 13815;
const SCENE_NPCS = new Set([ALPHA, PACK_WOLF, CUTSCENE_MINOTAUR, MINOTAUR]);
const VARS = "meat-and-greet:vars", VERSION = "meat-and-greet:stage-version";
/** The deliveries' varbits in the saved value: 1 asked .. 4 sent. */
const vars = ({ spice = 0, meat = 0, portions = [0, 0, 0, 0], testing = 0 } = {}) =>
  ((spice << 7) | (meat << 11) | (portions[0] << 15) | (portions[1] << 18) | (portions[2] << 21) | (portions[3] << 24) | (testing << 27)) >>> 0;
const DEN = { id: 54692, at: [1496, 3131], beside: [1498, 3130, 0] };
const DEN_EXIT = { id: 54691, at: [1487, 9501] };
const LOBBY = [1820, 9484, 0];
const SENT = ["sendSound", "sendSoundEffect", "sendAreaSound", "sendVarbit", "sendMessage", "sendCameraShake", "sendCameraReset", "sendProjectile", "sendObject", "sendJingle", "mountSubInterface"];

async function setup() {
  await h.setup([[1498, 3130], [1486, 9502], [1820, 9484], [1824, 3105], [1754, 3074], [3222, 3218]], { definitions: true });
}

function log(f) {
  const { Mobile } = require("../../dist/game/entity/impl/Mobile");
  const sender = f.player.getPacketSender();
  delete f.player.performAnimation; // the harness records its own; the log below takes everyone's
  f.log = [];
  const note = (who, what, ...args) => f.log.push({ tick: f.tick, who, what, args });
  let depth = 0;
  for (const name of SENT) {
    const original = sender[name];
    if (typeof original !== "function") continue;
    f.t.mock.method(sender, name, function (...args) {
      if (depth === 0) note("sent", name, ...args);
      depth++;
      try { return original.apply(this, args); } finally { depth--; }
    });
  }
  for (const name of ["performAnimation", "forceChat", "performGraphic"]) {
    const original = Mobile.prototype[name];
    f.t.mock.method(Mobile.prototype, name, function (what) {
      const mine = this === f.player ? "player" : this.isNpc?.() && SCENE_NPCS.has(this.getId()) ? this.getId() : null;
      if (mine) note(mine, name, typeof what === "string" ? what : what?.getId?.() ?? what?.id);
      return original.apply(this, arguments);
    });
  }
}

/** A player at `at` in a given state of the quest, with levels to live through a fight. */
function join(t, { stage, saved = 0, at, items = [] }) {
  const f = h.actor(t, { stage, at, items, done: ["children_of_the_sun"], attributes: { [VERSION]: 1, [VARS]: saved } });
  const { Skill, World } = h.core, skills = f.player.getSkillManager();
  for (const name of ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS", "PRAYER", "MAGIC"]) skills.setMaxLevels(Skill[name], 99, false).setCurrentLevel(Skill[name], 99, false);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  World.refreshActiveRegions();
  f.player.getPacketSender().sendInterfaceRemoval(); // the scroll of the quest done before it
  tick(Object.assign(f, { moves: [] }), 2);
  assert.equal(f.player.busy(), false, "free to click");
  log(f);
  f.moves = [];
  return f;
}

/** One tick of the whole world. */
function tick(f, count = 1) {
  for (; count > 0; count--) {
    f.tick++;
    h.core.World.process();
    f.player.getSession().flushPackets?.();
    for (const npc of sceneNpcs(f)) {
      const at = npc.getLocation(), row = f.moves.findLast((move) => move.npc === npc);
      if (!row || row.at[0] !== at.getX() || row.at[1] !== at.getY()) f.moves.push({ tick: f.tick, npc, id: npc.getId(), at: [at.getX(), at.getY()] });
    }
  }
}
const sceneNpcs = (f, id = null) => [...h.core.World.getNpcs()].filter((npc) => npc?.__meatAndGreetOwner === f.player && (id === null || npc.getId() === id));
const npcOf = (f, id) => sceneNpcs(f, id)[0];
const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];

/** Ticks until `done()`, which must come within `limit`; returns the tick. */
function until(f, done, what, limit = 60) {
  while (!done()) {
    assert.ok(limit-- > 0, `never: ${what}; at ${where(f)}, busy ${f.player.busy()}, said ${JSON.stringify(f.messages.slice(-3))}, last ${JSON.stringify((f.log ?? []).slice(-6))}`);
    tick(f);
  }
  return f.tick;
}
const rows = (f, what, match = () => true) => f.log.filter((row) => row.what === what && match(...row.args, row));
/** The ticks, counted from `from`, on which something was logged. */
const ticks = (from, list) => list.map((row) => row.tick - from);

const click = (f, { id, at: [x, y] }, clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);

/** Crawls into the den; `f.start` is the tick of the crawl. */
async function enterDen(t, options = {}) {
  const f = join(t, { stage: 4, saved: vars({ spice: 4, meat: 2 }), at: DEN.beside, ...options });
  await click(f, DEN);
  until(f, () => rows(f, "performAnimation", (id, { who }) => who === "player" && id === 11580).length > 0, "the crawl");
  f.start = f.tick;
  return f;
}

/** A hit of the player's own, resolved like any other: the engine's combat, damage queue and hooks. */
function hit(f, npc, damage) {
  const { PendingHit, CombatFactory } = h.core;
  const strike = new PendingHit(f.player, npc, CombatFactory.getMethod(f.player), { delay: 0, damage });
  strike.getHits().forEach((splat) => splat.setDamage?.(damage));
  strike.updateTotalDamage?.();
  CombatFactory.addPendingHit(strike);
}
/** Damage from nowhere in particular, as a recoil or Vengeance does it: no swing of the player's. */
function reflect(npc, damage) {
  const { HitDamage, HitMask } = h.core;
  npc.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
}

module.exports = {
  h, setup, join, tick, until, rows, ticks, click, enterDen, hit, reflect, npcOf, sceneNpcs, where, vars,
  ALPHA, PACK_WOLF, CUTSCENE_MINOTAUR, MINOTAUR, DEN, DEN_EXIT, LOBBY, VARS,
};
