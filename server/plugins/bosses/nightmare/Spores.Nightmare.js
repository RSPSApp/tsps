/**
 * Spores, as captured: her animation, the spores planted a tick later in one of four layouts, the
 * message and their growth a tick after that, armed on the fifth. A player who comes within a tile
 * of an armed spore bursts it (its animation and sound; it's gone two ticks later) and turns
 * drowsy (Specials.Nightmare). Those left burst by themselves on the thirtieth tick.
 * Phosani's comes with a run of six sets of her claws six ticks after her animation.
 *
 * Spread to nearby teammates is [INFERRED]: the Wiki's Nightmare Strategies page attests that
 * spore infection "can spread to other players" but gives no radius or timing, and no recording
 * pins it (every *yawn* in the Nightmare captures is the solo recorder's; see docs/nightmare.md).
 * The closest recorded proximity rule is the spore's own — within one tile, on the previous
 * tile — so spread happens once, on the burst tick, to teammates within one tile of the
 * triggering player's previous tile. It is not ongoing contagion while drowsy, and it is one
 * hop: a player infected by spread does not spread further on that tick.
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
  const state = { locs: [], armed: false, start: fight.tick, previousTiles: new Map() };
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

/** The tile a player is checked against: the one recorded after their previous move. */
function previousTile(fight, state, player) {
  return state.previousTiles.get(player) ?? fight.dream.arenaTile(player.getLocation());
}

/** Teammates within one tile (Chebyshev <= 1) of `tile`, the spore's own recorded rule. */
function withinOne(fight, state, tile) {
  if (!tile) return [];
  const [px, py] = tile;
  return fight.players().filter((other) => {
    const [x, y] = previousTile(fight, state, other);
    return Math.max(Math.abs(px - x), Math.abs(py - y)) <= 1;
  });
}

/**
 * Infect `player` from a bursting spore, and spread it once to nearby teammates (see the
 * header: radius and timing are inferred, one hop only). Re-infection of an already drowsy
 * player goes through makeDrowsy unchanged, so it refreshes and sends its own line.
 */
function infect(fight, player, sourceTile) {
  const state = fight.spores;
  if (sourceTile === undefined) sourceTile = state ? previousTile(fight, state, player) : null;
  require("./Specials.Nightmare").makeDrowsy(fight, player);
  if (!state) return;
  for (const other of withinOne(fight, state, sourceTile)) {
    if (other !== player) require("./Specials.Nightmare").makeDrowsy(fight, other);
  }
}

/** A player sets off spores beside the tile they occupied after the previous move. */
function processPlayer(fight, player) {
  const state = fight.spores;
  if (!state) return;
  const previous = state.previousTiles.get(player);
  state.previousTiles.set(player, fight.dream.arenaTile(player.getLocation()));
  if (!state.armed || fight.tick <= state.start + Common.data.spores.armTicks) return;
  const spores = nearby(state, previous);
  if (spores.length === 0) return;
  // Spread is checked from the triggering tile, before this call overwrote it above.
  infect(fight, player, previous);
  for (const object of spores) burst(fight, object);
}

function process(fight) {
  const state = fight.spores;
  if (!state || fight.tick < state.start + Common.data.spores.endTicks) return;
  // The thirtieth-tick burst infects directly, and spreads once from each directly infected
  // player; the set keeps a player hit by both routes to a single (re-)infection that tick.
  const targets = new Set();
  const direct = fight.players().filter((player) => nearby(state, state.previousTiles.get(player)).length > 0);
  for (const player of direct) {
    targets.add(player);
    for (const other of withinOne(fight, state, previousTile(fight, state, player))) targets.add(other);
  }
  for (const player of targets) require("./Specials.Nightmare").makeDrowsy(fight, player);
  burstAll(fight);
}

function burstAll(fight) {
  const state = fight.spores;
  if (!state) return;
  for (const object of [...state.locs]) burst(fight, object);
  fight.spores = null;
}

function playerLeft(fight, player) {
  fight.spores?.previousTiles.delete(player);
}

function clear(fight) {
  const state = fight.spores;
  if (!state) return;
  for (const object of state.locs) Common.clearObject(fight, object);
  fight.spores = null;
}

module.exports = { start, process, processPlayer, burstAll, playerLeft, clear };
