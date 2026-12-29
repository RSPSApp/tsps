/**
 * The darting spikes (rsprox 3285): in place of an attack Vardorvis darts round the player, one
 * dart a tick - one above 500 hitpoints, two above 130, three below (Wiki; awakened 1,000 and 260, as
 * rsprox 1156's awakened kill darts) - landing beside them,
 * on the opposite side each time, gliding there with his dash. The first two darts crack a fixed
 * trail set by the sides he darts between (crackTrail; Wiki: "The layout of the cracks are
 * always consistent"), later darts skipping cracked tiles and adding some (extraCracks). He never lands on a pillar; where the walls and
 * pillars leave him only the side he is on, he darts without crossing and the first dart leaves one
 * crack beside the player, the others none. Three ticks later spikes erupt from those cracks: up to 25 (40 awakened, Wiki) to a player standing on
 * one, healing him half of it. He slashes the tick after his last dart.
 */
const Common = require("./Common.Vardorvis");
const Barrier = require("./Barrier.Vardorvis");

const OPPOSITE = [1, 0, 3, 2];

function dartCount(fight) {
  const hp = Common.thresholdHp(fight);
  const rules = Common.data.dash.darts[fight.awakened ? "awakened" : "normal"];
  return (rules.find(([above]) => hp > above) ?? rules[rules.length - 1])[1];
}

function start(fight) {
  const darts = dartCount(fight);
  fight.dashing = true;
  fight.boss.getMovementQueue().reset();
  let side = firstSide(fight);
  // The arena tiles this dash has cracked: a later dart does not crack them again.
  const cracked = new Set();
  for (let i = 0; i < darts; i++) {
    const index = i;
    // The next dart heads for the far side from where this one landed.
    const go = () => {
      if (fight.alive()) side = OPPOSITE[dart(fight, side, index, cracked)];
    };
    if (i === 0) go();
    else fight.at(i, go);
  }
  fight.nextAttack = fight.tick + darts;
  fight.at(darts, () => {
    fight.dashing = false;
  });
}

/** Indexes into data `dash.sides` (west, east, north, south). */
const NORTH = 2;
const SOUTH = 3;

/**
 * A dash's first dart lands north or south of the player: the far one when he stands north or
 * south of them, either one from east or west (22 of the 25 first darts of rsprox 1156 and 3285);
 * the darts after it swap sides.
 */
function firstSide(fight) {
  const { session, player, boss } = fight;
  const [px, py] = Common.siteTile(session.area, player.getLocation());
  const [, by] = Common.siteTile(session.area, boss.getLocation());
  if (by - py >= 1) return SOUTH;
  if (by - py <= -Common.data.boss.size) return NORTH;
  return Math.random() < 0.5 ? NORTH : SOUTH;
}

/**
 * Where he can land: his whole 2x2 on the floor, clear of the pillars, on the wanted side, else
 * on one of the two beside it (picked at random, only that one), else the opposite one, so he may
 * stay put with a side still free (captured on the main game). Returns the side and the offset
 * from the player.
 */
function landing(fight, side, [px, py]) {
  const { dash, boss } = Common.data;
  const fits = ([dx, dy]) => {
    for (let x = 0; x < boss.size; x++) {
      for (let y = 0; y < boss.size; y++) if (!Barrier.inArena(px + dx + x, py + dy + y)) return false;
    }
    return true;
  };
  const beside = (side + 2) % 4;
  const [first, last] = Common.shuffle([beside, OPPOSITE[beside]]);
  for (const s of [side, first, OPPOSITE[side], last]) {
    const options = dash.sides[s].filter(fits);
    if (options.length > 0) return { side: s, offset: Common.pick(options) };
  }
  return null;
}

/** His dash to the tile `offset` from the player's (he stays put without one). */
function glide(fight, [px, py], offset) {
  const { dash } = Common.data;
  const { session, player, boss } = fight;
  if (offset) boss.exactMove(session.tile([px + offset[0], py + offset[1], 0]));
  boss.performAnimation(new Common.core.Animation(dash.anim));
  boss.setPositionToFace(player.getLocation());
}

/**
 * The dash without cracks: an attack falls due with the player out of reach and he dashes to the
 * far side of them from where he stood, to slash the next tick (captured: 6 such).
 */
function catchUp(fight) {
  const { session, player, boss } = fight;
  const playerTile = Common.siteTile(session.area, player.getLocation());
  const [bx, by] = Common.siteTile(session.area, boss.getLocation());
  const from = ["W", "E", "N", "S"].indexOf(sideOf([bx - playerTile[0], by - playerTile[1]]));
  if (from < 0) return false;
  const offset = landing(fight, OPPOSITE[from], playerTile)?.offset;
  if (!offset) return false;
  boss.getMovementQueue().reset();
  glide(fight, playerTile, offset);
  return true;
}

function dart(fight, side, index, cracked) {
  const { dash } = Common.data;
  const { session, player, boss } = fight;
  const playerTile = Common.siteTile(session.area, player.getLocation());
  const [bx, by] = Common.siteTile(session.area, boss.getLocation());
  const start = [bx - playerTile[0], by - playerTile[1]];
  const landed = landing(fight, side, playerTile);
  const offset = landed?.offset;
  glide(fight, playerTile, offset);
  // Live plays 7154 on the player's tile only when he crosses to another side (silent in place and in the catch-up dash).
  if (offset && sideOf(start) !== sideOf(offset)) Common.areaSound(player, dash.sound, player.getLocation());
  let spots;
  if (offset && sideOf(start) === sideOf(offset)) spots = inPlaceCracks(offset, index);
  else {
    spots = crackTrail(start, offset ?? start);
    if (index > 0) {
      const open = (dx, dy) => !cracked.has(`${playerTile[0] + dx},${playerTile[1] + dy}`);
      spots = spots.concat(extraCracks(start, offset ?? start, Common.pick(EXTRAS[index - 1]), open));
    }
  }
  const cracks = spots
    .map(([dx, dy, delay]) => ({ x: playerTile[0] + dx, y: playerTile[1] + dy, delay }))
    .filter(({ x, y }) => Barrier.inArena(x, y) && !cracked.has(`${x},${y}`));
  for (const { x, y } of cracks) cracked.add(`${x},${y}`);
  for (const crack of cracks) {
    player.getPacketSender().sendGraphic(Common.graphic(dash.warningSpot, { delay: crack.delay }), session.tile([crack.x, crack.y, 0]));
  }
  fight.at(dash.eruptTicks, () => erupt(fight, cracks));
  return landed?.side ?? side;
}

const SIZE = 2;

/** The tile beside the player on each side, in `dash.sides` order. */
const STEP = [[-1, 0], [1, 0], [0, 1], [0, -1]];

/**
 * The side of the player his south-west tile (from the player's) puts him on: north or south when
 * he is wholly there, else west or east, else "O" (over the player). On a diagonal north and south
 * win (captured: he darts from north-east or north-west to the east as from the north).
 */
function sideOf([x, y]) {
  if (y >= 1) return "N";
  if (y <= -SIZE) return "S";
  if (x <= -SIZE) return "W";
  return x >= 1 ? "E" : "O";
}

/**
 * The cracks of one dart, by the side he starts on and the side he lands on, as [dx, dy, delay]
 * from the player's tile: the same pair always cracked the same tiles (the Wiki: "The layout of the
 * cracks are always consistent"). Fitted to the first and second darts of a live recording of the
 * safespots and dash patterns and of rsprox 1156, 3285 and 1703. S>E, W>N, W>S and O>N, O>E were
 * seen only in part or once; what is missing from them is mirrored from their counterpart.
 */
const TRAILS = {
  // Straight across: 5 rows from his side, sideways +1, -1, 0, +1, -1.
  "N>S": [[1, 2, 3], [-1, 1, 3], [0, 0, 6], [1, -1, 9], [-1, -2, 12]],
  "S>N": [[1, -2, 3], [-1, -1, 3], [0, 0, 6], [1, 1, 9], [-1, 2, 12]],
  "W>E": [[-2, 1, 3], [-1, -1, 3], [0, 0, 6], [1, 1, 9], [2, -1, 12]],
  "E>W": [[2, 1, 3], [1, -1, 3], [0, 0, 6], [-1, 1, 9], [-2, -1, 12]],
  // Round a corner: one crack outside his start, then a column of 3.
  "E>S": [[3, 1, 3], [0, 0, 6], [0, -1, 6], [0, -2, 9]],
  "E>N": [[3, -1, 3], [0, 0, 6], [0, 1, 6], [0, 2, 9]],
  "N>W": [[2, 2, 3], [-1, 1, 6], [-1, 0, 6], [-1, -1, 9]],
  "S>W": [[2, -2, 3], [-1, -1, 6], [-1, 0, 6], [-1, 1, 9]],
  // The other corners slant instead.
  "N>E": [[0, 2, 3], [-1, 1, 3], [1, 0, 6], [3, -1, 12]],
  "S>E": [[0, -2, 3], [-1, -1, 3], [1, 0, 6], [3, 1, 12]],
  "W>S": [[-2, 0, 3], [-1, 1, 3], [0, -1, 6], [2, -2, 12]],
  "W>N": [[-2, 0, 3], [-1, -1, 3], [0, 1, 6], [2, 2, 12]],
  // From over the player.
  "O>S": [[1, 1, 3], [0, -1, 6], [1, -2, 9]],
  "O>N": [[1, -1, 3], [0, 1, 6], [1, 2, 9]],
  "O>W": [[0, -1, 3], [1, 1, 3], [-1, 0, 6], [-2, 1, 9]],
  "O>E": [[0, -1, 3], [-1, 1, 3], [1, 0, 6], [2, 1, 9]],
};

/** The trail of a dart from his south-west tile `start` to `land`, both from the player's tile. */
function crackTrail(start, land) {
  return TRAILS[`${sideOf(start)}>${sideOf(land)}`] ?? [];
}

/** The cracks of a dart in place, on the side he already stands on: one beside the player from the first dart, none from a later one. */
function inPlaceCracks(land, index) {
  return index === 0 ? [[...STEP["WENS".indexOf(sideOf(land))], 0]] : [];
}

/** Straight trails: the axis they run along (0 east-west, 1 north-south). */
const STRAIGHT = { "N>S": 1, "S>N": 1, "W>E": 0, "E>W": 0 };
/** Extra cracks of a later straight dart, one picked from the list: the second dart's, the third's. */
const EXTRAS = [[0, 0, 1], [0, 0, 1, 1, 1, 1, 1, 2, 3]];
const ACROSS = [-2, -1, 0, 1, 2];

/**
 * The cracks a later straight dart adds to its trail (captured: about a third of second darts have
 * one, most third darts one, up to three): in the three middle rows, up to two tiles off the middle
 * line, at that row's delay. `open` says which tiles are still uncracked.
 */
function extraCracks(start, land, count, open = () => true) {
  const along = STRAIGHT[`${sideOf(start)}>${sideOf(land)}`];
  if (along === undefined || count === 0) return [];
  const trail = crackTrail(start, land);
  const tiles = trail
    .filter((tile) => Math.abs(tile[along]) <= 1)
    .flatMap((row) => ACROSS.map((across) => (along === 1 ? [across, row[1], row[2]] : [row[0], across, row[2]])))
    .filter(([x, y]) => !trail.some((tile) => tile[0] === x && tile[1] === y) && open(x, y));
  return Common.shuffle(tiles).slice(0, count);
}

function erupt(fight, cracks) {
  if (cracks.length === 0) return;
  const { dash } = Common.data;
  const { session, player } = fight;
  if (session.ended) return;
  for (const crack of cracks) {
    player.getPacketSender().sendGraphic(Common.graphic(dash.eruptSpot, { delay: crack.delay }), session.tile([crack.x, crack.y, 0]));
  }
  Common.sound(player, dash.eruptSound);
  const { id, delay } = dash.eruptAreaSound;
  Common.areaSound(player, id, session.tile([cracks[0].x, cracks[0].y, 0]), delay);
  if (!fight.alive() || player.getHitpoints() <= 0) return;
  const [px, py] = Common.siteTile(session.area, player.getLocation());
  if (!cracks.some(({ x, y }) => x === px && y === py)) return;
  const dealt = Common.damage(player, Common.randomInt(0, dash.maxHit[fight.awakened ? "awakened" : "normal"]),
    null, (amount) => fight.recordDamage(amount));
  Common.lifesteal(fight.boss, dealt);
}

module.exports = { start, catchUp, sideOf, crackTrail, inPlaceCracks, extraCracks };
