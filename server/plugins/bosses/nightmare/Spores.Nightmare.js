/**
 * Spores, as captured: her animation, the spores planted a tick later in one of four layouts, the
 * message and their growth a tick after that, armed on the fifth. A player who comes within a tile
 * of an armed spore bursts it (its animation and sound; it's gone two ticks later) and everyone who
 * ended the previous tick within a tile of it turns drowsy (Specials.Nightmare). Those left burst
 * by themselves on the thirtieth tick.
 * Phosani's comes with a run of six sets of her claws six ticks after her animation.
 *
 * Spread between players (local 1000229, 1000345, 1000607, re-transcribed with other players
 * visible): from the tick after a player is infected, they pass it to anyone who ended the
 * previous tick within one tile of them. The positions are one snapshot per tick, taken in
 * process() before anyone is handled that tick. Spread runs only while the spore special is up
 * (ours; when live stops it is not recorded, and without a cutoff two teammates standing together
 * would re-infect each other indefinitely).
 */
const Common = require("./Common.Nightmare");

const CHAIN_AFTER = 6;

function start(fight) {
  const { spores } = Common.data;
  fight.boss.performAnimation(Common.animation(spores.anim));
  for (const player of fight.players()) Common.sounds(player, spores.sounds);
  const layout = Common.pick(spores.layouts);
  // Her turn cadence keeps spore specials more than thirty ticks apart, but ::nmspecial can start
  // one early: take the earlier spores out rather than orphan them when the state is replaced.
  clear(fight);
  const state = { locs: [], armed: false, start: fight.tick };
  fight.spores = state;
  fight.at(spores.initialTicks, () => {
    if (fight.spores !== state) return;
    const { GameObject, ObjectManager } = Common.core;
    state.locs = layout.map(([x, y]) => {
      const object = new GameObject(spores.locs.initial, fight.dream.tile([x, y]), 10, 0, fight.dream.area);
      object.__sporeTile = [x, y];
      ObjectManager.register(object, true);
      return object;
    });
    for (const player of fight.players()) Common.sounds(player, [spores.initialSound]);
  });
  fight.at(spores.messageTicks, () => {
    if (fight.spores !== state) return;
    for (const player of fight.players()) {
      player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, spores.message);
      for (const object of state.locs) player.getPacketSender().sendObjectAnimation(object, Common.animation(spores.spawnAnim));
    }
  });
  fight.at(spores.armTicks, () => {
    if (fight.spores !== state) return;
    state.locs = state.locs.map((object) => replace(fight, object, spores.locs.armed));
    state.armed = true;
  });
  if (fight.phosani) {
    const { chain } = Common.data.claws;
    fight.at(CHAIN_AFTER, () => {
      if (fight.spores === state && fight.stage !== "blast") require("./Claws.Nightmare").chain(fight, false, chain.sporesCount);
    });
    return CHAIN_AFTER + chain.every * chain.sporesCount + 6;
  }
  return null;
}

function replace(fight, object, id) {
  const { GameObject, ObjectManager } = Common.core;
  ObjectManager.deregister(object, false);
  const next = new GameObject(id, object.getLocation(), 10, 0, fight.dream.area);
  next.__sporeTile = object.__sporeTile;
  ObjectManager.register(next, true);
  return next;
}

function burst(fight, object) {
  const state = fight.spores;
  if (!state || !state.locs.includes(object)) return;
  const { spores } = Common.data;
  state.locs = state.locs.filter((other) => other !== object);
  const players = fight.players();
  for (const player of players) player.getPacketSender().sendObjectAnimation(object, Common.animation(spores.burstAnim));
  Common.areaSound(players, object.getLocation(), spores.burstSound);
  fight.at(2, () => Common.clearObject(fight, object));
}

function nearby(state, tile) {
  if (!tile) return [];
  const [px, py] = tile;
  return state.locs.filter(({ __sporeTile: [x, y] }) => Math.max(Math.abs(px - x), Math.abs(py - y)) <= 1);
}

function within1(a, b) {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= 1;
}

/** The tile a player is checked against: the one in this tick's snapshot (end of last tick). */
function previousTile(fight, player) {
  return fight.sporePrevTiles?.get(player) ?? fight.dream.arenaTile(player.getLocation());
}

/** Players already directly infected by a burst this tick: one infection per player per tick. */
function burstTargets(fight) {
  if (!fight.sporeBurstDone || fight.sporeBurstDone.tick !== fight.tick) {
    fight.sporeBurstDone = { tick: fight.tick, set: new Set() };
  }
  return fight.sporeBurstDone.set;
}

function infectDirect(fight, player) {
  const done = burstTargets(fight);
  if (done.has(player)) return;
  done.add(player);
  require("./Specials.Nightmare").makeDrowsy(fight, player);
}

/**
 * Spread: each player who was already drowsy at the end of last tick (infected before this tick)
 * infects each not-yet-drowsy player who also ended last tick within one tile of them.
 */
function spread(fight, prevTiles) {
  const { makeDrowsy } = require("./Specials.Nightmare");
  for (const source of fight.players()) {
    const drowsy = fight.drowsy.get(source);
    if (!drowsy || drowsy.since >= fight.tick) continue;
    const sourceTile = prevTiles.get(source);
    if (!sourceTile) continue;
    for (const target of fight.players()) {
      if (target === source || fight.drowsy.has(target)) continue;
      const targetTile = prevTiles.get(target);
      if (targetTile && within1(targetTile, sourceTile)) {
        makeDrowsy(fight, target, source);
        burstTargets(fight).add(target);
      }
    }
  }
}

/** A player sets off spores beside the tile they occupied at the end of the previous tick. */
function processPlayer(fight, player) {
  const state = fight.spores;
  if (!state || !state.armed || fight.tick <= state.start + Common.data.spores.armTicks) return;
  for (const object of nearby(state, previousTile(fight, player))) {
    // Everyone who ended last tick within a tile of this spore is infected, in any process order.
    for (const other of fight.players()) {
      if (within1(previousTile(fight, other), object.__sporeTile)) infectDirect(fight, other);
    }
    burst(fight, object);
  }
}

function process(fight) {
  // One position snapshot per tick, taken before anyone is handled this tick: the tiles everyone
  // ended last tick on.
  const prevTiles = new Map(fight.players().map((player) => [player, fight.dream.arenaTile(player.getLocation())]));
  fight.sporePrevTiles = prevTiles;
  if (fight.spores) spread(fight, prevTiles);
  const state = fight.spores;
  if (!state || fight.tick < state.start + Common.data.spores.endTicks) return;
  for (const player of fight.players()) {
    if (nearby(state, previousTile(fight, player)).length > 0) infectDirect(fight, player);
  }
  burstAll(fight);
}

function burstAll(fight) {
  const state = fight.spores;
  if (!state) return;
  for (const object of [...state.locs]) burst(fight, object);
  fight.spores = null;
}

function playerLeft(fight, player) {
  fight.sporePrevTiles?.delete(player);
  fight.sporeBurstDone?.set.delete(player);
}

function clear(fight) {
  const state = fight.spores;
  if (!state) return;
  for (const object of state.locs) Common.clearObject(fight, object);
  fight.spores = null;
}

module.exports = { start, process, processPlayer, burstAll, playerLeft, clear };
