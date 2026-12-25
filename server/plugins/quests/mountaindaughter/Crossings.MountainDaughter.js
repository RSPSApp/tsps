/**
 * Mountain Daughter's ways across: the rope down into the camp, the rockslide, and the lake's tree, rocks and flat
 * stones. Each is a list of ObstacleRunner steps, so a teleport, a death, a logout or a cancelled task lets go of the
 * player on that tick, and a logout lands them past the water.
 *
 * Ticks, tiles, exact moves, animations and sounds: rsprox.com a35486c48f65468fb04055209e28f1aa (rev 243, 2026-12-12)
 * t322-t331 rope, t479-t480 mud, t539-t542 tree, t555-t557 rocks, t563-t574 plank, t900 and t1223 rockslide, and
 * a9ef97797f5b42799d7db87cf93980b7 (rev 243, 2026-12-12) t475-t483 the fall off the flat stones.
 */
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const SEQ = Object.freeze({ CROUCH: 1767, ROPE_DROP: 1772, TREE_CLIMB: 1765, POLE_VAULT: 1766, ROCKSLIDE: 839 });
const SOUND = Object.freeze({
  ROPE_DROP: 1704, TREE_CLIMB: 1705, POLE_VAULT: 1706, DIG_MUD: 1707, PLANK: 1771, FALL_IN: 1658, ROCKSLIDE: 2453,
});
/** Stand, turn, walk, back, left, right and run while in the water (the appearance's animation set, a9ef9779 t475). */
const SWIM = [773, 773, 772, 772, 772, 772, -1];

const ROPE_TOP = [2766, 3665], ROPE_FOOT = [2766, 3663];
const PLANK_WEST = [2774, 3691], PLANK_EAST = [2778, 3691];
const FALL_IN = [2776, 3691], NORTH_SHORE = [2776, 3699];
/** The rope hangs from the tick it is climbed until eight ticks later (t323-t331), past the climber's own hold. */
const ROPE_SHOWN_TICKS = 8;
/** Players this near are sent a changed loc; it is within every loaded scene. */
const SCENE_DISTANCE = 40;
const GROUND_DECOR = 22, SCENERY = 10;

module.exports = function createCrossings(api) {
  const { CountdownTask, GameObject, Location, TaskManager, World } = api.core;
  ObstacleRunner.init(api);

  /** One crossing at a time: a second click while the player is held does nothing. */
  function run(player, steps, onFinish = null) {
    if (!ObstacleRunner.isBusy(player)) ObstacleRunner.run({ player }, steps, { keepAnimation: true, onFinish });
  }
  const loc = (id, [x, y], shape) => new GameObject(id, new Location(x, y, 0), shape, 0, null);

  /**
   * Locs the zone shows differently during a crossing, for everyone near. Two crossings can overlap, so they change back
   * when the last one is over.
   */
  function sceneLocs(shown, restored, removed) {
    let holders = 0;
    const each = (act) => {
      for (const player of World.getPlayers()) {
        if (!player || player.getPrivateArea?.() != null) continue;
        const at = player.getLocation(), tile = shown[0].getLocation();
        if (Math.max(Math.abs(at.getX() - tile.getX()), Math.abs(at.getY() - tile.getY())) <= SCENE_DISTANCE) act(player.getPacketSender());
      }
    };
    return {
      show() {
        holders++;
        each((sender) => shown.forEach((object) => sender.sendObject(object)));
      },
      hide() {
        if (holders === 0 || --holders > 0) return;
        each((sender) => {
          restored.forEach((object) => sender.sendObject(object));
          sender.sendObjectRemoval(removed);
        });
      },
    };
  }

  const rope = sceneLocs(
    [loc(5843, [2765, 3666], SCENERY), loc(5845, ROPE_TOP, SCENERY), loc(5846, [2766, 3664], SCENERY)],
    [loc(5842, [2765, 3666], SCENERY), loc(5844, ROPE_TOP, SCENERY)],
    loc(5846, [2766, 3664], SCENERY));
  const plank = sceneLocs(
    [loc(5853, [2775, 3691], GROUND_DECOR), loc(5852, [2776, 3691], GROUND_DECOR), loc(5854, [2777, 3691], GROUND_DECOR)],
    [loc(5850, [2775, 3691], GROUND_DECOR), loc(5851, [2777, 3691], GROUND_DECOR)],
    loc(5852, [2776, 3691], GROUND_DECOR));

  /** An exact move whose player stands on its end tile from the first tick, as live places them. */
  const slide = (from, to, speed, dir, tile = to) => [
    { move: to, from, speed, dir, ticks: 0 },
    { tele: tile, preserveForceMovement: true },
  ];

  function climbDownRope(player) {
    run(player, [
      { msg: "You tie the rope around the boulder and prepare to climb down." },
      { anim: SEQ.CROUCH, delay: 30 },
      { wait: 1 },
      ...slide(ROPE_TOP, ROPE_FOOT, [60, 250], "north"),
      { anim: SEQ.ROPE_DROP, delay: 60 },
      { sound: SOUND.ROPE_DROP, delay: 60 },
      { run: () => {
        rope.show();
        TaskManager.submit(new CountdownTask(rope, ROPE_SHOWN_TICKS, () => rope.hide()));
      } },
      { wait: 4 },
      { msg: "You pull on the rope and miraculously, it comes loose." },
    ]);
  }

  /** `entering`: north into the camp. The climb keeps the column the player stands in. */
  function climbRockslide(player, column, entering) {
    const outside = [column, 3657], inside = [column, 3660];
    run(player, [
      { wait: 1 },
      { msg: "You climb onto the rock..." },
      { msg: "...and step down the other side." },
      ...(entering ? slide(outside, inside, [30, 94], "north") : slide(inside, outside, [30, 94], "south")),
      { anim: SEQ.ROCKSLIDE, delay: 30 },
      { sound: SOUND.ROCKSLIDE },
    ]);
  }

  function climbTree(player) {
    run(player, [
      { msg: "You jump up to grab the bark of the tree..." },
      ...slide([2771, 3680], [2771, 3683], [70, 195], "south", [2772, 3683]),
      { anim: SEQ.TREE_CLIMB, delay: 60 },
      { sound: SOUND.TREE_CLIMB, delay: 60 },
      { wait: 2 },
      { msg: "...crawl along the branch..." },
      { walk: [[2772, 3684]], arrive: true },
      { wait: 1 },
      { msg: "...and jump down to the little island!" },
    ]);
  }

  /** `tool`: "pole" is live's word for the Pole; "staff" is the Wiki's for a staff. */
  function vaultRocks(player, tool) {
    run(player, [
      { msg: `You plant your ${tool} into the clump of rocks...` },
      ...slide([2773, 3685], [2773, 3690], [30, 90], "north"),
      { anim: SEQ.POLE_VAULT, delay: 30 },
      { sound: SOUND.POLE_VAULT, delay: 30 },
      { wait: 2 },
      { msg: "...then successfully jump across!" },
      { walk: [[2773, 3691]], arrive: true },
    ]);
  }

  function walkPlank(player) {
    let shown = false;
    const lift = () => {
      if (shown) plank.hide();
      shown = false;
    };
    run(player, [
      { msg: "You place the plank on the two flat stones..." },
      { anim: SEQ.CROUCH, delay: 30 },
      { sound: SOUND.PLANK, delay: 30 },
      { wait: 2 },
      { run: () => { shown = true; plank.show(); } },
      { walk: [PLANK_EAST], arrive: true },
      { wait: 1 },
      { msg: "...then successfully walk across!" },
      { face: PLANK_WEST },
      { wait: 2 },
      { anim: SEQ.CROUCH, delay: 30 },
      { sound: SOUND.PLANK, delay: 30 },
      { wait: 3 },
      { run: lift },
    ], lift);
  }

  function fallOffStones(player) {
    run(player, [
      { msg: "You slip and fall into the water!" },
      { tele: FALL_IN },
      { render: SWIM },
      { sound: SOUND.FALL_IN },
      { wait: 1 },
      { walk: [NORTH_SHORE], arrive: true },
      { msg: "You only just manage to get to shore!" },
    ]);
  }

  /** The mud comes a tick after the player crouches for it. */
  function digMud(player, take) {
    run(player, [{ anim: SEQ.CROUCH, delay: 30 }, { sound: SOUND.DIG_MUD, delay: 30 }, { wait: 1 }, { run: () => take() }]);
  }

  return { climbDownRope, climbRockslide, climbTree, vaultRocks, walkPlank, fallOffStones, digMud };
};
