const { Anim } = require("../Constants.Agility");
const { hops, between, ordered, ShortcutAnim } = require("./Builders.Agility");
const { hideSideTabs, restoreSideTabs } = require("../../../quests/QuestScenes");

/** The lava stepping stones' jump, and their fall's slip and landing (rsprox 1000195, 1000433). */
const LAVA_STONE_SOUND = 2461;
const LAVA_FALL_SOUND = 2493;
const LAVA_LANDING_SOUND = 2412;

/** Tiles across a channel, from one end to the other. */
function channelLength(from, to) {
  return Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
}

// The Strong Tree's grapple, as captured (rsprox 361 rev 230; rsprox-1858 rev 227, a Leagues V
// world): fire and synth 2928, three ticks later the success line with the rope rigged and the
// swim (xbows_karamja_north/south_swimming_anim, 200 cycles, watersplash and synth 2929), the
// ropes and trees back to basic 14 ticks later. Both channels in one click.
const TREE_FIRE_ANIM = 4230; // xbows_human_fire_and_reload
const TREE_FIRE_SOUND = 2928;
const TREE_SWIM_SOUND = 2929;
const TREE_SPLASH = 68; // watersplash
const TREE_ROPE = 17034; // xbows_ground_rope
const TREE_RIG_TICKS = 14;
const TREE_ISLAND_LINE = "You successfully grapple the tree on the island.";
const TREE_SHORE_LINE = "You successfully grapple the tree on the opposite shore.";
const TREE_CHANNELS = {
  north: { bank: [2874, 3144], basic: 17056, tied: 17057, grappled: 17058, ropes: [3136, 3137, 3138, 3139, 3140, 3141, 3142, 3143], swimAnim: 4464 },
  south: { bank: [2873, 3125], basic: 17059, tied: 17060, grappled: 17061, ropes: [3126, 3127, 3128, 3129, 3130, 3131, 3132, 3133, 3134], swimAnim: 4465 },
};
const TREE_ISLAND_TREE = { at: [2873, 3134], basic: 17074, tied: 17075, grappled: 17076 };
/** Channel rigs held in the world, by channel name. */
const treeRigs = new Map();

function treeTabs(player, hidden) {
  if (hidden) hideSideTabs(player);
  else restoreSideTabs(player);
  player.getPacketSender().sendClientScript(915, hidden ? 9 : 1);
}

function treeMorph(core, at, id) {
  const spot = new core.Location(at[0], at[1], 0);
  const current = core.MapObjects.getType(spot, 10, null);
  if (!current || current.getId() === id) return current;
  const next = new core.GameObject(id, spot, 10, current.getFace(), null);
  core.ObjectManager.replaceInPlace(current, next);
  return next;
}

/**
 * Rig one channel as captured: ground ropes across it, the tree shot from tied and the far
 * tree grappled, all back to basic 14 ticks after the latest rigging of that channel.
 * `fromBank`: shooting from the bank (the island tree is grappled); else from the island.
 */
function rigTree(context, channelName, fromBank) {
  const { core, api } = context;
  const channel = TREE_CHANNELS[channelName];
  let state = treeRigs.get(channelName);
  if (!state) {
    const ropes = [];
    for (const y of channel.ropes) {
      const tile = new core.Location(2874, y, 0);
      const under = core.MapObjects.getType(tile, 22, null);
      const rope = new core.GameObject(TREE_ROPE, tile, 22, 1, null);
      if (under) core.ObjectManager.replaceInPlace(under, rope);
      else core.ObjectManager.register(rope, true);
      ropes.push({ rope, under });
    }
    state = { ropes, token: null, bank: null, island: null };
    treeRigs.set(channelName, state);
  }
  state.bank = treeMorph(core, channel.bank, fromBank ? channel.tied : channel.grappled) ?? state.bank;
  state.island = treeMorph(core, TREE_ISLAND_TREE.at, fromBank ? TREE_ISLAND_TREE.grappled : TREE_ISLAND_TREE.tied) ?? state.island;
  const token = {};
  state.token = token;
  api.getTaskManager().submit(new core.CountdownTask(state, TREE_RIG_TICKS, () => {
    if (state.token !== token) return;
    for (const { rope, under } of state.ropes) {
      if (under) core.ObjectManager.replaceInPlace(rope, under);
      else core.ObjectManager.deregister(rope, true);
    }
    treeMorph(core, channel.bank, channel.basic);
    const islandNow = core.MapObjects.getType(new core.Location(...TREE_ISLAND_TREE.at, 0), 10, null);
    if (islandNow && islandNow === state.island) treeMorph(core, TREE_ISLAND_TREE.at, TREE_ISLAND_TREE.basic);
    treeRigs.delete(channelName);
  }));
}

function treeSplash(context, [x, y]) {
  const { core, player } = context;
  const graphic = core.Graphic.delayed(TREE_SPLASH, 6, 0);
  for (const viewer of [player, ...(player.getLocalPlayers?.() ?? [])]) viewer.getPacketSender().sendGlobalGraphic(graphic, new core.Location(x, y, 0));
}

/**
 * One recorded grapple leg. The island line everywhere except the island-to-south-bank leg,
 * which alone says "the tree on the opposite shore" in both captures (361 and 1858).
 */
function treeLeg(from, to, channelName, dir, first) {
  const fromBank = (channelName === "north" && dir === "south") || (channelName === "south" && dir === "north");
  const line = from[1] === 3133 && to[1] === 3127 ? TREE_SHORE_LINE : TREE_ISLAND_LINE;
  const splashAt = [2874, from[1] + (dir === "south" ? -1 : 1)];
  return [
    { wait: 1 },
    { faceDir: dir },
    { anim: TREE_FIRE_ANIM }, { sound: TREE_FIRE_SOUND },
    ...(first ? [{ run: (context) => treeTabs(context.player, true) }] : []),
    { wait: 3 },
    { msg: { spam: line } },
    { run: (context) => rigTree(context, channelName, fromBank) },
    { tele: to },
    { move: to, from, anim: TREE_CHANNELS[channelName].swimAnim, speed: [0, 200], dir, ticks: 0 },
    { run: (context) => treeSplash(context, splashAt) },
    { sound: TREE_SWIM_SOUND, delay: 3 },
    { wait: 1 },
  ];
}

/**
 * The island walk between channels, as captured (rsprox-361 ticks 6191-6204 going south;
 * rsprox-1858 ticks 21261-21272 going north): round the 2x2 tree on its east side
 * (x 2875), a pause of four ticks halfway, then on to the far island tile; the next shot
 * follows a few ticks after arriving.
 */
function islandWalk(dir) {
  const [first, second] = dir === "south"
    ? [[[2875, 3136], [2875, 3135]], [[2875, 3134], [2875, 3133], [2874, 3133]]]
    : [[[2875, 3133], [2875, 3134], [2875, 3135]], [[2875, 3136], [2874, 3136]]];
  return [
    { walk: first, arrive: true },
    { wait: 4 },
    { walk: second, arrive: true },
    { wait: 3 },
  ];
}

/** The legs from the end tile the player stands on: both channels from a bank, one from the island. */
function treeCrossing(pos, north, south) {
  const legs = [];
  const ends = [
    { tile: north[0], run: () => legs.push(...treeLeg(north[0], north[1], "north", "south", true), ...islandWalk("south"), ...treeLeg(south[1], south[0], "south", "south", false)) },
    { tile: north[1], run: () => legs.push(...treeLeg(north[1], north[0], "north", "north", true)) },
    { tile: south[1], run: () => legs.push(...treeLeg(south[1], south[0], "south", "south", true)) },
    { tile: south[0], run: () => legs.push(...treeLeg(south[0], south[1], "south", "north", true), ...islandWalk("north"), ...treeLeg(north[1], north[0], "north", "north", false)) },
  ];
  const nearest = ends.sort((a, b) =>
    (Math.abs(a.tile[0] - pos.x) + Math.abs(a.tile[1] - pos.y)) - (Math.abs(b.tile[0] - pos.x) + Math.abs(b.tile[1] - pos.y)))[0];
  nearest.run();
  legs.push({ wait: 2 }, { run: (context) => treeTabs(context.player, false) });
  return legs;
}

/** Karamja shortcut scripts (agility-shortcuts.json). */
module.exports = {
  /**
   * Brimhaven Dungeon's two river crossings near the red dragons. Each crossing is a shore,
   * three rocks and the far shore, listed from the side whose first rock is `firstRockX`; the
   * rock the player clicks tells which crossing and which way.
   */
  brimhavenRiver: ({ splitY, north, south, islandLevel = 56, awayLevel = 1 }) => {
    const crossing = ({ obj }) => {
      const river = obj.y > splitY ? north : south;
      const forward = obj.x === river.firstRockX;
      const tiles = forward ? river.tiles : [...river.tiles].reverse();
      return { river, forward, start: [...tiles[0], 0], rocks: tiles.slice(1, -1), shore: tiles[tiles.length - 1] };
    };
    return {
      level: (context) => {
        const { river, forward } = crossing(context);
        // Both stretches lead to the dragon island on the north crossing's reverse route and
        // the south crossing's forward route; their return directions are always available.
        return (river === north ? !forward : forward) ? islandLevel : awayLevel;
      },
      route: (context) => crossing(context).start,
      steps: (context) => {
        const { rocks, shore } = crossing(context);
        return hops(...rocks, shore);
      },
    };
  },

  /**
   * The Strong Tree's grapple across the two channels between Musa Point (north) and the
   * Harpie bug swarms (south). One click crosses both, as captured (rsprox 361): grapple to
   * the island, walk across it, grapple again; from the island, one grapple to its bank.
   * `barehanded` (Wiki: 78 Agility, no grapple) climbs across each channel instead, as the
   * other barehanded river crossings do.
   */
  karamjaStrongTree: ({ islandY, north, south, barehanded = false }) => barehanded ? between({
    ends: (context) => (context.pos.y >= islandY ? north : south),
    cross: (from, to) => [
      { move: to, anim: Anim.CLIMB_ROCKS, speed: [0, 30 * channelLength(from, to)], ticks: channelLength(from, to) },
      { anim: -1 },
    ],
  }) : {
    route: (context) => ordered(context.pos, context.pos.y >= islandY ? north : south)[0],
    steps: (context) => treeCrossing(context.pos, north, south),
    onCancel: (player) => treeTabs(player, false),
  },

  /**
   * Brimhaven Dungeon's lava stepping stones, west of the entrance (Wiki: 12 Agility from the
   * north, none from the south; 7.5 XP). Either stone crosses whichever way the player is going:
   * `ends` lists the north bank first. rsprox captures (rev 227: local 1000195, 1000283,
   * 1000433, 90, 91, 552): two ticks after the player reaches the stones, the start line with the
   * first jump, then one jump a stone two ticks apart (human_spot_jump, cycles 15-30, synth 2461
   * each); the end line and the XP the tick after the last. Only the north-to-south way and one
   * fall (1000433, tick 17786) were captured: two ticks after the third jump the slip and its line
   * (synth 2493, ten loops), facing north, and two ticks later the player lands back on the north
   * bank at `landing`, hit, with synth 2412.
   * Ours: the fall's chance (the entry's `fail`) and damage (the Wiki says only that it is "quite
   * rare" and "a low amount of damage"; a tenth of the current hitpoints gives the captured 7 at
   * 77). The way back from the south has no capture; it mirrors this one and doesn't fail.
   */
  brimhavenLavaStones: ({ ends, via, landing, southLevel, failHop = 3 }) => {
    const southwards = (context) => ordered(context.pos, ends)[0] === ends[0];
    const path = (context) => (southwards(context) ? [...via, ends[1]] : [...via].reverse().concat([ends[0]]));
    const jumps = (tiles) => [
      { wait: 2 },
      { msg: { spam: "You carefully start crossing the stepping stones..." } },
      ...tiles.flatMap((tile, index) => [
        ...(index > 0 ? [{ wait: 1 }] : []),
        { sound: LAVA_STONE_SOUND },
        { move: tile, anim: Anim.JUMP, speed: [15, 30] },
      ]),
    ];
    return {
      level: (context) => (southwards(context) ? southLevel : 1),
      route: (context) => ordered(context.pos, ends)[0],
      steps: (context) => jumps(path(context)),
      end: { spam: "...You safely cross to the other side." },
      canFail: southwards,
      fail: {
        steps: (context) => [
          ...jumps(path(context).slice(0, failHop)),
          { wait: 1 },
          { anim: Anim.BALANCE_FALL },
          { faceDir: "north" },
          { msg: { spam: "...You lose your footing and fall into the lava." } },
          { sound: LAVA_FALL_SOUND, loops: 10 },
          { wait: 2 },
          { tele: landing },
          { hit: { percent: 10 } },
          { sound: LAVA_LANDING_SOUND },
        ],
      },
    };
  },

  /** Karamja: the vines between the north and south of the island. */
  karamjaVines: ({ splitY, north, south }) => ({
    steps: ({ obj }) => [
      { move: obj.y <= splitY ? north : south, anim: Anim.CLIMB_ROCKS, speed: [0, 180], ticks: 5 },
      { anim: -1 },
    ],
  }),
};
