/**
 * The darting spikes (rsprox 3285): in place of an attack Vardorvis darts round the player, one
 * dart a tick - one above 500 hitpoints, two above 130, three below (Wiki; awakened 1,000 and 260, as
 * rsprox 1156's awakened kill darts) - landing beside them,
 * on the opposite side each time, gliding there with his dash. The first two darts crack a fixed
 * trail along his path (crackTrail; Wiki: "The layout of the cracks are always consistent"), the
 * third random spots round the player (scatter), and three
 * ticks later spikes erupt from those cracks: up to 25 (40 awakened, Wiki) to a player standing on
 * one, healing him half of it. He slashes the tick after his last dart.
 */
const Common = require("./Common.Vardorvis");
const Barrier = require("./Barrier.Vardorvis");

const OPPOSITE = [1, 0, 3, 2];

function dartCount(fight) {
  const hp = fight.boss.getHitpoints();
  const rules = Common.data.dash.darts[fight.awakened ? "awakened" : "normal"];
  return (rules.find(([above]) => hp > above) ?? rules[rules.length - 1])[1];
}

function start(fight) {
  const darts = dartCount(fight);
  fight.dashing = true;
  fight.boss.getMovementQueue().reset();
  let side = firstSide(fight);
  for (let i = 0; i < darts; i++) {
    const thisSide = side;
    const index = i;
    const go = () => {
      if (fight.alive()) dart(fight, thisSide, index);
    };
    if (i === 0) go();
    else fight.at(i, go);
    side = OPPOSITE[side];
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

/** Where he can land on a side: his whole 2x2 on the arena floor. */
function landing(fight, side, [px, py]) {
  const { dash, boss } = Common.data;
  const fits = ([dx, dy]) => {
    for (let x = 0; x < boss.size; x++) {
      for (let y = 0; y < boss.size; y++) if (!Barrier.inArena(px + dx + x, py + dy + y)) return false;
    }
    return true;
  };
  for (const s of [side, OPPOSITE[side], (side + 2) % 4, OPPOSITE[(side + 2) % 4]]) {
    const options = dash.sides[s].filter(fits);
    if (options.length > 0) return Common.pick(options);
  }
  return null;
}

function dart(fight, side, index) {
  const { dash } = Common.data;
  const { session, player, boss } = fight;
  const playerTile = Common.siteTile(session.area, player.getLocation());
  const [bx, by] = Common.siteTile(session.area, boss.getLocation());
  const start = [bx - playerTile[0], by - playerTile[1]];
  const offset = landing(fight, side, playerTile);
  if (offset) {
    const destination = session.tile([playerTile[0] + offset[0], playerTile[1] + offset[1], 0]);
    boss.exactMove(destination);
  }
  boss.performAnimation(new Common.core.Animation(dash.anim));
  boss.setPositionToFace(player.getLocation());
  Common.areaSound(player, dash.sound, boss.getLocation());
  const cracks = (index < 2 ? crackTrail(start, offset ?? start, index === 0) : scatter())
    .map(([dx, dy, delay]) => ({ x: playerTile[0] + dx, y: playerTile[1] + dy, delay }))
    .filter(({ x, y }) => Barrier.inArena(x, y));
  for (const crack of cracks) {
    player.getPacketSender().sendGraphic(Common.graphic(dash.warningSpot, { delay: crack.delay }), session.tile([crack.x, crack.y, 0]));
  }
  fight.at(dash.eruptTicks, () => erupt(fight, cracks));
}

/** Straight across: each of the 5 rows' sideways offset and delay (client cycles), from his start side. */
const STRAIGHT_LATERAL = [1, -1, 0, 1, -1];
const STRAIGHT_DELAYS = [3, 3, 6, 9, 12];
/** Round a corner: the crack outside his start, then the landing column's 3 tiles. */
const TURN_DELAYS = [3, 6, 6, 9];
const SIZE = 2;
/** The third dart: 2 or 3 random tiles of the 5x5 round the player, never their own tile, at 6 cycles. */
const SCATTER_TILES = [2, 3];
const SCATTER_DELAY = 6;
const SCATTER_REACH = 2;

/**
 * A dash's third dart cracks random spots instead of a trail (Wiki, Vardorvis/Strategies: "the
 * third fills random spots in a 5x5 AoE centred on the player"), as [dx, dy, delay] from the
 * player's tile. Captured: rsprox 3285 [18805] 2,-1 and 1,0, and 1156 [27496] (the player had
 * stepped) three tiles, all at 6, neither cracking the player's tile (Wiki: the crack under the player
 * "will only appear for the first dart"). Two other still third darts (3285 [18326], 1156 [27841]) follow
 * the trail; the Wiki decides.
 */
function scatter() {
  const around = [];
  for (let dx = -SCATTER_REACH; dx <= SCATTER_REACH; dx++) {
    for (let dy = -SCATTER_REACH; dy <= SCATTER_REACH; dy++) if (dx || dy) around.push([dx, dy]);
  }
  return Common.shuffle(around).slice(0, Common.randomInt(...SCATTER_TILES)).map(([dx, dy]) => [dx, dy, SCATTER_DELAY]);
}

/**
 * The cracks one dart leaves, as [dx, dy, delay] from the player's tile, given his south-west
 * tile before (`start`) and after (`land`) the dart, both from the player's tile. Fitted to every
 * dart of rsprox 1156 and 3285 (scripts/rsprox-vardorvis.mjs --check), along the axis he travels
 * most (north-south on a tie):
 * - Straight across (both his spots in line with the player): 5 rows through the player from his
 *   start side, sideways +1, -1, 0, +1, -1 (east or north is +), at delays 3, 3, 6, 9, 12. The
 *   player's own tile comes only with a dash's first dart (Wiki: the crack under the player "will
 *   only appear for the first dart").
 * - Round a corner (either spot beside the player's line): one crack just outside his start, on
 *   its back row, at 3; then the player's own line, the 3 rows from theirs to the landing's front,
 *   at 6, 6 and 9 (all 6 such darts captured: from the east to the north or south).
 * Tiles off the arena floor are left out by the caller.
 */
function crackTrail(start, land, first) {
  const vertical = Math.abs(land[1] - start[1]) >= Math.abs(land[0] - start[0]);
  const a = vertical ? 1 : 0;
  const b = 1 - a;
  const dir = Math.sign(land[a] - start[a]) || 1;
  const inLine = (spot) => spot[b] <= 0 && spot[b] + SIZE - 1 >= 0;
  const tile = (along, lateral, delay) => (vertical ? [lateral, along, delay] : [along, lateral, delay]);
  if (inLine(start) && inLine(land)) {
    const out = [];
    for (let t = 0; t < STRAIGHT_LATERAL.length; t++) {
      if (t === 2 && !first) continue;
      out.push(tile((t - 2) * dir, STRAIGHT_LATERAL[t], STRAIGHT_DELAYS[t]));
    }
    return out;
  }
  const away = land[b] < start[b];
  const back = dir > 0 ? start[a] : start[a] + SIZE - 1;
  const front = dir > 0 ? land[a] + SIZE - 1 : land[a];
  return [
    tile(back, away ? start[b] + SIZE : start[b] - 1, TURN_DELAYS[0]),
    tile(front - 2 * dir, 0, TURN_DELAYS[1]),
    tile(front - dir, 0, TURN_DELAYS[2]),
    tile(front, 0, TURN_DELAYS[3]),
  ];
}

function erupt(fight, cracks) {
  const { dash } = Common.data;
  const { session, player } = fight;
  if (session.ended) return;
  for (const crack of cracks) {
    player.getPacketSender().sendGraphic(Common.graphic(dash.eruptSpot, { delay: crack.delay }), session.tile([crack.x, crack.y, 0]));
  }
  Common.sound(player, dash.eruptSound);
  if (cracks.length > 0) {
    const { id, delay } = dash.eruptAreaSound;
    Common.areaSound(player, id, session.tile([cracks[0].x, cracks[0].y, 0]), delay);
  }
  if (!fight.alive() || player.getHitpoints() <= 0) return;
  const [px, py] = Common.siteTile(session.area, player.getLocation());
  if (!cracks.some(({ x, y }) => x === px && y === py)) return;
  const dealt = Common.damage(player, Common.randomInt(0, dash.maxHit[fight.awakened ? "awakened" : "normal"]),
    null, (amount) => fight.recordDamage(amount));
  Common.lifesteal(fight.boss, dealt);
}

module.exports = { start, crackTrail, scatter };
