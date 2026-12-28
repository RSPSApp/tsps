/**
 * The Penguin Agility Course, as the user's revision 243.1 capture (ColdWar.bin, t2785-3056) plays it. A lap is four
 * sections, peng_agility_state (3305) counting them, and the Agility helper's XP drops (tenths) give each one's XP:
 *
 * 1. The crusher pool (t2864-2897): stepping off the ledge at 2636-2637,4053-4054,1 drops the player into the pool at
 *    2635,4055,0, swimming (5688/5689). The crushers (856-859, world NPCs) jump between their two rows every other
 *    tick; one landing on the player hits 4 and shoves them a tile on (exactmove over 29 cycles, 5690). Reaching
 *    2629,4057 lifts them onto the first stone (2630,4057,1): state 1, 55 XP.
 * 2. The jump stones (21126, 21128-21133, t2899-2914): each jumps to the stone (exactmove 30/45 cycles, 5691); the
 *    last (2635,4065) is state 2, 80 XP. "You are already there." on the stone they stand on, "You can't jump that
 *    far." beyond the next.
 * 3. The icicle pillars (21134 at x 2644, 2652, 2658 and 2662, two tiles each, t2928-2956): along the clicked tile's
 *    row (recording 1858 crosses on 4083) from the tile west of one to the tile east (exactmove 5/60, 5701 at 2
 *    cycles), 40 XP each. A fall: the icicle (1014, height 2) drops on the pillar, "An icicle impales you!", back west
 *    (exactmove 30/60, 5702 at 5 cycles) and a hit of 2 two ticks on.
 * 4. The slippery ice (21148-21156 down 2665/2664, t2957-3011): a tile at a time on the slippery walk (5703); a slip:
 *    "You slip on the ice!", a tile back (exactmove 20/50, 5704 at 2 cycles), a hit of 2. "I can't reach that!" for a
 *    tile not next to the player. Reaching 21155 is state 3, 180 XP. The last tile (21156) slides them down the slope
 *    with three jumps (5708, 5709) to 2657,4042 and runs on through the slope's inviswalls to 2657,4038, the camera
 *    following (t3014-3038).
 * The fence gate (21172, t3056; a pass-through gate in Doors): westward through it with state 3 the lap ends: state 0,
 * "Your Penguin Agility lap count is: N.", 65 XP, and "penguin-agility:lap" for the leagues' task. Before the physical
 * is passed it is "It's locked." (t2852, a chat line).
 *
 * The sounds and their delays are the capture's, each on its move's tick (the hits' are one of human_hit_1-4).
 *
 * Ours: the fall chances (no capture measured them; 2 icicle falls in 6 tries, 6 slips in 14 steps) and the
 * crushers' pattern (the capture's is random each tick).
 */
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { hurt } = require("../../skills/agility/Steps.Agility");

const STATE_VARBIT = 3305;
const POOL = { minX: 2628, maxX: 2636, minY: 4052, maxY: 4058, z: 0 };
const LEDGE = [[2636, 4053], [2637, 4053], [2636, 4054], [2637, 4054]];
const POOL_DROP = [2635, 4055, 0];
const POOL_EXIT = [2629, 4057];
const FIRST_STONE = [2630, 4057, 1];
const STONE_PATH = [[2630, 4057], [2631, 4057], [2631, 4059], [2633, 4059], [2635, 4059], [2635, 4061], [2635, 4063], [2635, 4065]];
/** The pillars by x: the two rows each one's loc stands on (the cache's placements). */
const PILLARS = new Map([[2644, [4083, 4084]], [2652, [4079, 4080]], [2658, [4082, 4083]], [2662, [4082, 4083]]]);
const CRUSHER_ROWS = { 856: [4053, 4054], 858: [4053, 4054], 857: [4055, 4056], 859: [4055, 4056] };
const SWIM = [5688, 5689, 5689, 5689, 5689, 5689, 5689];
const SLIPPERY = [5703, 5703, 5703, 5703, 5703, 5703, 5703];
const SLIDE = [5705, 5706, 5706, 5706, 5706, 5706, 5707];
const ICICLE_FALL_CHANCE = 1 / 4; // ours
const SLIP_CHANCE = 1 / 4; // ours
const XP = { POOL: 55, STONES: 80, ICICLE: 40, ICE: 180, LAP: 65 };
const LAPS_ATTRIBUTE = "cold-war:penguin-laps";
/** The lap's sections done (varbit 3305 peng_agility: 1 the pool, 2 the stones, 3 the ice), kept over a logout as live's varbit is. */
const LAP_STATE_ATTRIBUTE = "cold-war:penguin-lap-state";
const LAP_UNLOCK_STAGE = 105;

module.exports = function createCourse(api, ids, { stage, inSuit }) {
  const { Animation, DialogueChainBuilder, Graphic, Location, PlayerDialogue, Skill } = api.core;
  const { LOC, SEQ, GFX, SYNTH } = ids;
  let crushers = null;
  let ticking = false;

  const getState = (player) => Number(player.getAttribute(LAP_STATE_ATTRIBUTE)) || 0;
  function setState(player, value) {
    player.setAttribute(LAP_STATE_ATTRIBUTE, value);
    player.getPacketSender().sendVarbit(STATE_VARBIT, value);
  }
  function xp(player, amount) {
    player.getSkillManager().addExperiences(Skill.AGILITY, amount);
  }
  const at = (player) => player.getLocation();
  const inPool = (location) => location.getZ() === POOL.z && location.getX() >= POOL.minX && location.getX() <= POOL.maxX
    && location.getY() >= POOL.minY && location.getY() <= POOL.maxY;

  function run(player, steps, options = {}) {
    return ObstacleRunner.run({ api, player, core: api.core }, steps, { agility: true, ...options });
  }

  // ------------------------------------------------------------------ 1. the crusher pool

  /** Out of the pool by a death or a teleport: the swim stays in the water. */
  function leaveSwim(player) {
    if (player.getRenderAnimations() === SWIM && !inPool(at(player))) player.setRenderAnimations(null);
  }

  function moved(player) {
    const location = at(player);
    if (location.getZ() === 1 && LEDGE.some(([x, y]) => x === location.getX() && y === location.getY())) {
      if (!inSuit(player) || ObstacleRunner.isBusy(player)) return;
      player.moveTo(new Location(...POOL_DROP));
      player.setRenderAnimations(SWIM);
      setState(player, 0);
      startCrushers();
      return;
    }
    if (!inPool(location)) return leaveSwim(player);
    if (location.getX() === POOL_EXIT[0] && location.getY() === POOL_EXIT[1]) {
      player.setRenderAnimations(null);
      player.moveTo(new Location(...FIRST_STONE));
      setState(player, 1);
      xp(player, XP.POOL);
    }
  }

  function findCrushers() {
    if (crushers?.length) return crushers;
    const found = [];
    for (const npc of api.core.World.getNpcs()) {
      if (!npc || !CRUSHER_ROWS[npc.getId?.()]) continue;
      const location = npc.getLocation();
      if (inPool(location)) found.push(npc);
    }
    crushers = found;
    return found;
  }

  function swimmers() {
    const players = [];
    for (const player of api.core.World.getPlayers()) {
      if (player && inPool(player.getLocation())) players.push(player);
    }
    return players;
  }

  /** The crushers jump while anyone swims (every other tick, each one by chance, as the capture's do). */
  function startCrushers() {
    if (ticking) return;
    ticking = true;
    let tick = 0;
    const task = new api.core.Task(1, "cold-war:crushers", false);
    task.execute = () => {
      const inside = swimmers();
      if (!inside.length) {
        ticking = false;
        task.stop();
        return;
      }
      if (tick++ % 2) return;
      for (const npc of findCrushers()) {
        if (Math.random() < 0.5) continue;
        const fromX = npc.getLocation().getX();
        const fromY = npc.getLocation().getY();
        const [low, high] = CRUSHER_ROWS[npc.getId()];
        const to = fromY === low ? high : low;
        const target = new Location(fromX, to, 0);
        npc.moveTo(target);
        for (const player of inside) {
          const tile = player.getLocation();
          if (tile.getX() === target.getX() && tile.getY() === target.getY()) crush(player, to > fromY ? 1 : -1);
        }
      }
    };
    api.core.TaskManager.submit(task);
  }

  function crush(player, dy) {
    if (ObstacleRunner.isBusy(player)) return;
    const from = at(player);
    const to = [from.getX(), from.getY() + dy, 0];
    run(player, [
      { hit: 4 },
      hurt(),
      { move: to, anim: SEQ.SWIM_BACKWARD, speed: [0, 29], dir: dy > 0 ? "north" : "south", ticks: 1 },
    ], { render: SWIM });
  }

  // ------------------------------------------------------------------ 2. the jump stones

  function jumpStone(event) {
    const { player } = event;
    const tile = LOC.JUMP_STONES.get(event.objectId);
    if (!tile) return false;
    const here = at(player);
    const index = STONE_PATH.findIndex(([x, y]) => x === here.getX() && y === here.getY());
    const target = STONE_PATH.findIndex(([x, y]) => x === tile[0] && y === tile[1]);
    if (here.getZ() !== 1 || index < 0) return false;
    if (index === target) {
      player.sendMessage("You are already there.");
      return true;
    }
    if (target !== index + 1) {
      player.sendMessage("You can't jump that far.");
      return true;
    }
    const last = target === STONE_PATH.length - 1;
    const dir = ObstacleRunner.directionBetween(here.getX(), here.getY(), tile[0], tile[1]);
    run(player, [
      { sound: SYNTH.JUMP, delay: 10 },
      { move: [tile[0], tile[1], 1], anim: SEQ.JUMP, speed: [30, 45], dir, ticks: 2 },
      ...(last ? [{ run: () => {
        if (getState(player) === 1) {
          setState(player, 2);
          xp(player, XP.STONES);
        }
      } }] : []),
    ]);
    return true;
  }

  // ------------------------------------------------------------------ 3. the icicles

  function icicle(event) {
    const { player } = event;
    if (event.objectId !== LOC.ICICLES) return false;
    const x = event.location?.x;
    const y = event.location?.y;
    if (!PILLARS.get(x)?.includes(y)) return false;
    const west = [x - 1, y, 1];
    if (Math.random() < ICICLE_FALL_CHANCE) {
      run(player, [
        { walk: [[west[0], west[1]]] },
        { run: () => player.getPacketSender().sendGlobalGraphic(Graphic.atHeight(GFX.ICICLE_FALL, 2), new Location(x, y, 1)) },
        { wait: 1 },
        { msg: "An icicle impales you!" },
        { sound: SYNTH.ICICLE_HIT, delay: 10 },
        { move: west, from: [x, y, 1], anim: SEQ.ICICLE_WALK_FAIL, delay: 5, speed: [30, 60], dir: "west", ticks: 2 },
        { hit: 2 },
        hurt(),
      ]);
      return true;
    }
    run(player, [
      { walk: [[west[0], west[1]]] },
      { sound: SYNTH.ICICLE_WALK, delay: 5 },
      { move: [x + 1, y, 1], from: west, anim: SEQ.ICICLE_WALK, delay: 2, speed: [5, 60], dir: "east", ticks: 2 },
      { run: () => xp(player, XP.ICICLE) },
    ]);
    return true;
  }

  // ------------------------------------------------------------------ 4. the slippery ice

  function ice(event) {
    const { player } = event;
    if (!LOC.SLIPPERY_ICE.has(event.objectId)) return false;
    const here = at(player);
    const tx = event.location?.x ?? here.getX();
    const ty = event.location?.y ?? here.getY();
    const dx = tx - here.getX();
    const dy = ty - here.getY();
    if (Math.abs(dx) + Math.abs(dy) !== 1) {
      player.sendMessage("I can't reach that!");
      return true;
    }
    if (event.objectId === 21156) {
      slide(player, [tx, ty]);
      return true;
    }
    const dir = ObstacleRunner.directionBetween(here.getX(), here.getY(), tx, ty);
    if (Math.random() < SLIP_CHANCE) {
      const back = [here.getX() - dx, here.getY() - dy, 1];
      run(player, [
        { msg: "You slip on the ice!" },
        { sound: SYNTH.SLIP, delay: 2 },
        { move: back, anim: SEQ.SLIPPERY_WALK_FAIL, delay: 2, speed: [20, 50], dir: ObstacleRunner.directionBetween(here.getX(), here.getY(), back[0], back[1]), ticks: 2 },
        { hit: 2 },
        hurt(),
      ], { render: SLIPPERY });
      return true;
    }
    run(player, [
      { walk: [[tx, ty]] },
      ...(event.objectId === 21155 ? [{ run: () => {
        if (getState(player) === 2) {
          setState(player, 3);
          xp(player, XP.ICE);
        }
      } }] : []),
    ], { render: SLIPPERY });
    return true;
  }

  /** The slope (t3013-3036). */
  function slide(player, [x, y]) {
    const sledJump = { sound: SYNTH.SLED_JUMP, delay: 10 };
    const sledForward = { sound: SYNTH.SLED_FORWARD };
    const camera = (move, look, rate) => ({ run: () => player.getPacketSender()
      .sendCameraMoveTo(move[0], move[1], move[2], { rate, rate2: rate }).sendCameraLookAt(look[0], look[1], look[2], { rate, rate2: rate }) });
    run(player, [
      { walk: [[x, y]] },
      camera([2669, 4065, 1100], [2652, 4067, 25], 10),
      { walk: [[2664, 4068], [2663, 4067], [2663, 4066]] },
      sledJump,
      { move: [2663, 4062, 1], anim: SEQ.SLIDE_JUMP_A, delay: 20, speed: [30, 49], dir: "south", ticks: 2 },
      sledForward,
      camera([2669, 4062, 1200], [2650, 4067, 25], 5),
      { wait: 1 },
      camera([2670, 4049, 1075], [2643, 4063, 25], 5),
      { walk: [[2663, 4061], [2662, 4060], [2662, 4059]] },
      sledJump,
      sledForward,
      { move: [2662, 4055, 1], anim: SEQ.SLIDE_JUMP_B, delay: 20, speed: [30, 49], dir: "south", ticks: 2 },
      camera([2661, 4037, 400], [2643, 4063, 25], 5),
      { walk: [[2661, 4054], [2660, 4052], [2659, 4050], [2658, 4048], [2657, 4046]], tilesPerTick: 2 },
      sledJump,
      sledForward,
      { move: [2657, 4042, 1], anim: SEQ.SLIDE_JUMP_B, delay: 10, speed: [30, 49], dir: "south", ticks: 2 },
      // Off the slope, through its inviswalls, onto the finish (t3036-3038: 4042, 4040, 4038).
      { walk: [[2657, 4038]], tilesPerTick: 2 },
      { run: () => player.getPacketSender().sendCameraReset() },
    ], { render: SLIDE });
  }

  // ------------------------------------------------------------------ the fence door

  /**
   * The fence gate is a pass-through gate in Doors (door:toggle asks here first). Before the physical is passed it is
   * locked (t2852, a chat line); through it westward with the three sections done is a lap (t3057).
   */
  function fenceGate(request) {
    if (request.handled || request.objectId !== LOC.FENCE_DOOR) return;
    const { player } = request;
    if (stage(player) < LAP_UNLOCK_STAGE) {
      request.handled = true;
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new PlayerDialogue(0, "It's locked.")));
      return;
    }
    const doorX = request.location?.x ?? 2652;
    if (at(player).getX() < doorX || getState(player) !== 3) return;
    setState(player, 0);
    const count = (Number(player.getAttribute(LAPS_ATTRIBUTE)) || 0) + 1;
    player.setAttribute(LAPS_ATTRIBUTE, count);
    player.sendMessage(`Your Penguin Agility lap count is: <col=ff0000>${count}</col>.`);
    xp(player, XP.LAP);
    api.emitCustomEvent("penguin-agility:lap", { player, laps: count });
  }

  function objectClick(event) {
    return jumpStone(event) || icicle(event) || ice(event);
  }

  /** The stones are jumped to from the one the player stands on (two tiles at most), across the water. */
  function route(event) {
    if (!LOC.JUMP_STONES.has(event.objectId)) return;
    const here = at(event.player);
    const [x, y] = LOC.JUMP_STONES.get(event.objectId);
    // Where the player stands: the op answers ("You can't jump that far.") without a walk.
    if (here.getZ() === 1 && STONE_PATH.some(([sx, sy]) => sx === here.getX() && sy === here.getY())) {
      event.destination = { x: here.getX(), y: here.getY(), z: here.getZ() };
    } else if (Math.max(Math.abs(x - here.getX()), Math.abs(y - here.getY())) <= 2) {
      event.approachRange = 2;
    }
  }

  function register() {
    ObstacleRunner.init(api);
    api.onObjectRoute(route);
    api.onCustomEvent("door:toggle", fenceGate);
    api.persistAttribute(LAPS_ATTRIBUTE, 0);
    api.persistAttribute(LAP_STATE_ATTRIBUTE, 0);
    api.onPlayerLogin(({ player }) => {
      const value = getState(player);
      if (value) player.getPacketSender().sendVarbit(STATE_VARBIT, value);
    });
    api.onPlayerLocationChange(({ player }) => moved(player));
    api.onPlayerLogout(({ player }) => {
      if (inPool(at(player))) player.setRenderAnimations(null);
    });
  }

  return { objectClick, register, getState, setState, moved, leaveSwim, LAPS_ATTRIBUTE, XP };
};
