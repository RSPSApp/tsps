const { hideSideTabs, restoreSideTabs } = require("../../../quests/QuestScenes");

/**
 * Kandarin's Catherby grapple shortcuts, from rsprox 357 and 358 (rev 230, normal worlds).
 *
 * Both fire a grapple from Catherby, show the rope and grappled locs for 14 ticks, hide the side
 * tabs, and restore them a few ticks after the landing. Catherby Rocks shoots up a cliff
 * (xbows_human_shoot_grapple_up_cliff, 4460); the Crossbow Tree fires across the water
 * (xbows_human_fire_and_reload, 4230) and the player swims along the rope
 * (xbows_water_obelisk_swimming_anim, 4468).
 */
const FIRE_ANIM = 4230; // xbows_human_fire_and_reload
const SHOOT_UP_ANIM = 4460; // xbows_human_shoot_grapple_up_cliff
const SWIM_ANIM = 4468; // xbows_water_obelisk_swimming_anim
const FIRE_SOUND = 2928;
const SWIM_SOUND = 2929;
const CLIMB_SOUND = 2454;
const WATERSPLASH = 68;
const RIG_TICKS = 14;
const SIDEBUTTON_SWITCH_SCRIPT = 915;
const TABS_HIDDEN_TAB = 9;
const TABS_BACK_TAB = 1;

const CROSSBOW_TREE = {
  launch: [2841, 3425, 0],
  shoreY: 3433,
  objects: [
    { at: [2841, 3434], shape: 10, rotation: 1, basic: 17062, grappled: 17063 },
    { at: [2841, 3426], shape: 10, rotation: 1, basic: 17064, grappled: 17065 },
  ],
  ropes: [3427, 3428, 3429, 3430, 3431, 3432, 3433].map((y) => ({
    at: [2841, y], shape: 22, rotation: 1, id: 17034,
  })),
};
const CATHERBY_ROCKS = {
  launch: [2866, 3429, 0],
  objects: [
    { at: [2869, 3429], shape: 10, rotation: 0, basic: 17042, grappled: 17043 },
  ],
  ropes: [2867, 2868, 2869].map((x) => ({
    at: [x, 3429], shape: 22, rotation: 0, id: 17067,
  })),
};

/** Rigged scenery by shortcut key: the originals to restore and the ropes to take away. */
const rigs = new Map();
/** Players whose side tabs this crossing closed; onCancel only restores them when they were. */
const hiddenTabs = new WeakSet();

function tabs(player, hidden) {
  if (hidden) {
    if (hiddenTabs.has(player)) return;
    hiddenTabs.add(player);
    hideSideTabs(player);
  } else {
    if (!hiddenTabs.has(player)) return;
    hiddenTabs.delete(player);
    restoreSideTabs(player);
  }
  player.getPacketSender().sendClientScript(SIDEBUTTON_SWITCH_SCRIPT, hidden ? TABS_HIDDEN_TAB : TABS_BACK_TAB);
}

function splash(context, [x, y]) {
  const { core, player } = context;
  const at = new core.Location(x, y, 0);
  const graphic = core.Graphic.delayed(WATERSPLASH, 6, 0);
  for (const viewer of [player, ...(player.getLocalPlayers?.() ?? [])]) viewer.getPacketSender().sendGlobalGraphic(graphic, at);
}

function rig(context, key, spec) {
  const { core, api } = context;
  let state = rigs.get(key);
  if (!state) {
    const objects = spec.objects.map((entry) => {
      const at = new core.Location(entry.at[0], entry.at[1], 0);
      const standing = core.MapObjects.getType(at, entry.shape, null);
      const original = standing?.getId() === entry.basic ? standing : null;
      return { ...entry, at, original, current: original };
    });
    const ropes = spec.ropes.map((entry) => {
      const at = new core.Location(entry.at[0], entry.at[1], 0);
      const rope = new core.GameObject(entry.id, at, entry.shape, entry.rotation, null);
      const under = core.MapObjects.getType(at, entry.shape, null);
      if (under) core.ObjectManager.replaceInPlace(under, rope);
      else core.ObjectManager.register(rope, true);
      return { rope, under };
    });
    state = { objects, ropes, token: null };
    rigs.set(key, state);
  }
  for (const entry of state.objects) {
    if (!entry.original || entry.current?.getId() === entry.grappled) continue;
    const next = new core.GameObject(entry.grappled, entry.at, entry.shape, entry.rotation, null);
    core.ObjectManager.replaceInPlace(entry.current, next);
    entry.current = next;
  }
  const token = {};
  state.token = token;
  api.getTaskManager().submit(new core.CountdownTask(state, RIG_TICKS, () => unrig(core, key, token)));
}

function unrig(core, key, token) {
  const state = rigs.get(key);
  if (state?.token !== token) return;
  rigs.delete(key);
  for (const { rope, under } of state.ropes) {
    if (under) core.ObjectManager.replaceInPlace(rope, under);
    else core.ObjectManager.deregister(rope, true);
  }
  for (const entry of state.objects) {
    if (entry.original && entry.current !== entry.original) core.ObjectManager.replaceInPlace(entry.current, entry.original);
  }
}

/** Whether the player is on the obelisk island side, south of the Crossbow Tree's Catherby shore. */
function onCrossbowTreeIsland(pos) {
  return pos.y < CROSSBOW_TREE.shoreY;
}

/**
 * Catherby Rocks can be grappled from the recorded launch row just west of the gap only;
 * rsprox 357 ticks 183-202, 338, 962, 1185, 1196, 1213 and 1276-1278 answer anything else
 * "You can't do that from here.". Rows either side of 3429 are unrecorded, so only that row
 * and the captured x range 2864-2866 are accepted.
 */
function inCatherbyRocksArea(pos, obj) {
  return pos.y === obj.y && pos.x >= obj.x - 5 && pos.x <= obj.x - 3;
}

/**
 * The Poison Waste's grapple tree (49908 pog_grapple_tree_base), south of Longramble: the Dorgesh-Kaan pylons' swing. Recorded
 * northwards, rsprox 243/970523 ticks 5228-5235 and 226/01694: a tick after stepping up to the tree the swing, the grapple's
 * graphic, the rope tree's swing and the shot's sounds; three ticks later across, five tiles a tick, landing with a sound.
 */
const WASTE_TREE = {
  south: [2334, 3076, 0], middle: [2334, 3081, 0], north: [2334, 3086, 0],
  rope: { id: 49589, x: 2334, y: 3077, face: 2 }, // pog_grapple_tree
  swing: 10430, // pog_grapple_swing
  ropeSwing: 6070, ropeSwingBack: 6072, // dorgesh_grapple_swing, dorgesh_grapple_swing_reverse
  spot: 1036, // dorgesh_grapple_spot
  ropeSound: 3503, landSound: 2455, // dorg_crossbow_grapple, fall_land
};

/** Kandarin shortcut scripts (agility-shortcuts.json). */
module.exports = {
  /** The Poison Waste's grapple tree, either way (see WASTE_TREE). */
  poisonWasteTree: () => {
    const { south, middle, north, rope } = WASTE_TREE;
    const fromSouth = (pos) => pos.y < middle[1];
    return {
      route: ({ pos }) => (fromSouth(pos) ? south : north),
      steps: ({ pos, core }) => {
        const northwards = fromSouth(pos);
        const dir = northwards ? "north" : "south";
        const tree = {
          getId: () => rope.id,
          getLocation: () => new core.Location(rope.x, rope.y, 0),
          getType: () => 10,
          getFace: () => rope.face,
        };
        return [
          { faceDir: dir },
          { wait: 1 },
          { anim: WASTE_TREE.swing, delay: 6 },
          { gfx: WASTE_TREE.spot, delay: 6, height: 82 },
          { run: ({ player }) => player.getPacketSender().sendObjectAnimation(tree, { id: northwards ? WASTE_TREE.ropeSwing : WASTE_TREE.ropeSwingBack }) },
          { sound: FIRE_SOUND },
          { sound: WASTE_TREE.ropeSound, delay: 6 },
          { wait: 3 },
          { move: middle, speed: [15, 29], dir, ticks: 1 },
          { move: northwards ? north : south, speed: [0, 15], dir, ticks: 1 },
          { sound: WASTE_TREE.landSound },
        ];
      },
    };
  },
  /** The Crossbow Tree from the Obelisk of Water island to the Catherby shore (rsprox 358). */
  catherbyCrossbowTree: () => ({
    route: ({ pos }) => (onCrossbowTreeIsland(pos) ? CROSSBOW_TREE.launch : [pos.x, pos.y, pos.z]),
    precondition: ({ pos }) => (onCrossbowTreeIsland(pos) ? null : "I can't do that from here."),
    onCancel: (player) => tabs(player, false),
    steps: ({ obj }) => [
      { face: [obj.x, obj.y] },
      { run: (context) => tabs(context.player, true) },
      { wait: 5 },
      { anim: FIRE_ANIM },
      { sound: FIRE_SOUND },
      { wait: 3 },
      { run: (context) => rig(context, "crossbow-tree", CROSSBOW_TREE) },
      { wait: 4 },
      { tele: [2841, 3432, 0] },
      { move: [2841, 3430, 0], from: [2841, 3425, 0], anim: SWIM_ANIM, speed: [0, 160], dir: "north", ticks: 0 },
      { run: (context) => splash(context, [2841, 3428]) },
      { sound: SWIM_SOUND, delay: 3 },
      { wait: 1 },
      { walk: [[2841, 3433]], arrive: true },
      { wait: 3 },
      { run: (context) => tabs(context.player, false) },
    ],
  }),

  /** The Catherby Rocks grapple up the cliff, Catherby to the hilltop (rsprox 357). */
  catherbyRocks: () => ({
    route: (context) => (inCatherbyRocksArea(context.pos, context.obj)
      ? CATHERBY_ROCKS.launch
      : [context.pos.x, context.pos.y, context.pos.z]),
    precondition: (context) => (inCatherbyRocksArea(context.pos, context.obj) ? null : "You can't do that from here."),
    onCancel: (player) => tabs(player, false),
    steps: ({ obj }) => [
      { face: [obj.x, obj.y] },
      { run: (context) => tabs(context.player, true) },
      { wait: 2 },
      { anim: SHOOT_UP_ANIM },
      { sound: FIRE_SOUND, delay: 55 },
      { wait: 3 },
      { run: (context) => rig(context, "catherby-rocks", CATHERBY_ROCKS) },
      { sound: CLIMB_SOUND, loops: 7, delay: 55 },
      { wait: 2 },
      { walk: [[2867, 3429]], arrive: true },
      { wait: 2 },
      { walk: [[2868, 3429]], arrive: true },
      { wait: 2 },
      { walk: [[2869, 3430]], arrive: true },
      { run: (context) => context.untieGrapple?.() }, // tick 456, two before the tabs are back
      { wait: 2 },
      { run: (context) => tabs(context.player, false) },
    ],
  }),
};
