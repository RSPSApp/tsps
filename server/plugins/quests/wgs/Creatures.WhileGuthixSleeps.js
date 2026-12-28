/**
 * The light creatures at the bottom of the Chasm of Tears.
 *
 * rsprox 226/1696 t448 and t1261, 226/1698 t6900, 227/552 t14249, 227/1754 t19446, 227/910259 t5047, 227/910330 t18687,
 * 227/910655 t2907 and 234/3308 t481: six tog_light_creature (401, shown as 5435 with Attract) are made as the player lands,
 * with six npc indices in a row, on other tiles each time (x 4070-4090, y 4597-4611; now and then only five are in view). They walk
 * a tile a tick over the pit as over the floor, inside x 4068-4090, y 4595-4611 (4090 is as far as the player sees). A
 * still one sets off on 11% of ticks (32 of 279), and a moving one keeps its heading on 65% of steps, turning 45 degrees on
 * 23%: an ordinary wander, a roll of 1 in 8 a tick for a tile to go to, diagonally until in line and then straight.
 *
 * Ours: the tiles are picked evenly from those bounds, and the pit is clipped here, so each step is a glide, as at the top
 * (Chasm.TearsOfGuthix.js).
 */
const CREATURE = 401; // tog_light_creature
const ATTRACTABLE = 5435; // tog_light_creature_op, what it shows as
const COUNT = 6;
const BOUNDS = { x0: 4068, x1: 4090, y0: 4595, y1: 4611 };
const WANDER_CHANCE = 1 / 8;

module.exports = function registerCreatures({ api, random = Math.random }) {
  const { Location, Task, TaskManager } = api.core;
  const between = (low, high) => low + Math.floor(random() * (high - low + 1));
  const pick = () => [between(BOUNDS.x0, BOUNDS.x1), between(BOUNDS.y0, BOUNDS.y1)];

  /** One creature's tick. */
  function wander(npc, state) {
    if (random() < WANDER_CHANCE) state.to = pick();
    if (!state.to) return;
    const at = npc.getLocation();
    const dx = Math.sign(state.to[0] - at.getX()), dy = Math.sign(state.to[1] - at.getY());
    if (dx || dy) npc.exactMove(new Location(at.getX() + dx, at.getY() + dy, at.getZ()));
    else state.to = null;
  }

  /** The six, for this player's chasm; `area.cast` takes them away with it. */
  function spawn(player, area) {
    const states = new Map();
    for (let i = 0; i < COUNT; i++) {
      const [x, y] = pick();
      const npc = api.spawnNpc({ id: CREATURE, x, y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
      area.enter(npc);
      area.cast.push(npc);
      states.set(npc, { to: null });
    }
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, area, false); }
      execute() {
        for (const [npc, state] of states) wander(npc, state);
      }
    })());
  }

  const isCreature = (npc) => [CREATURE, ATTRACTABLE].includes(npc?.getId?.());
  return { spawn, isCreature, BOUNDS };
};
