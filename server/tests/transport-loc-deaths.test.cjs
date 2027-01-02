const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

/**
 * The ways that take a player somewhere a tick or more after their click, driven by real clicks: a player who dies in
 * between stays where they fell. The trips an NPC, a menu or a map starts are in transport-last-clicks.test.cjs.
 */

/**
 * [name, loc, its tile, option, the tile it is clicked from, its landing]. The option is a number on a loc whose
 * options come with the player's own state; the landing is given where it is only a tile or two away, or is a recorded one.
 */
const WAYS = [
  ["Ladder, Climb-down", 10042, [2833, 3542], "Climb-down", [2832, 3542, 0]],
  ["River, Swim", 10283, [2512, 3475], "Swim", [2512, 3476, 0]],
  ["Gates, Open", 10318, [2848, 5064], "Open", [2847, 5064, 0]],
  ["Trellis, Climb-up", 10323, [2844, 5105], "Climb-up", [2843, 5105, 0]],
  ["Climbing net, Climb", 11310, [1816, 4831], "Climb", [1815, 4831, 1]],
  ["Anchor, Climb", 12475, [2963, 9477], "Climb", [2962, 9477, 1]],
  ["Cave entrance, Enter", 12770, [3484, 9832], "Enter", [3483, 9832, 0]],
  ["Ladder, Climb-up", 12779, [3490, 9632], "Climb-up", [3489, 9632, 0]],
  ["Broken bars, Climb-through (normal)", 14203, [3282, 9867], "Climb-through (normal)", [3281, 9867, 0]],
  ["Ladder, Climb-down (17999)", 17999, [3588, 3210], "Climb-down", [3587, 3210, 1]],
  ["Staircase, Climb-down", 18049, [3643, 3304], "Climb-down", [3642, 3304, 0]],
  ["Passage, Enter", 18412, [2322, 5104], "Enter", [2323, 5104, 0]],
  ["Dead Tree, Climb", 2020, [2512, 3465], "Climb", [2512, 3466, 0]],
  ["Ladder, Climb-down (20275)", 20275, [3315, 2797], "Climb-down", [3314, 2797, 0]],
  ["Ladder, Climb-down (20287)", 20287, [2116, 4365], "Climb-down", [2115, 4365, 2]],
  ["Chasm, Use", 21035, [2657, 10423], "Use", [2656, 10423, 0]],
  ["Avalanche, Use", 21158, [2638, 4011], "Use", [2637, 4011, 1]],
  ["Door, Open", 21170, [2643, 4032], "Open", [2642, 4032, 1]],
  ["Door, Open (21171)", 21171, [2658, 10370], "Open", [2658, 10371, 0], [2638, 4009, 1]],
  ["Crack, Use", 21245, [2631, 4013], "Use", [2630, 4013, 1]],
  ["Wilderness Ditch", 23271, [2951, 3521], "Cross", [2951, 3520, 0]],
  ["Rope, Climb-up", 2352, [3352, 9752], "Climb-up", [3351, 9752, 0]],
  ["Beanstalk, Climb-down", 24819, [2139, 5518], "Climb-down", [2139, 5524, 3]],
  ["Mud pile, Climb", 2533, [2519, 9759], "Climb", [2518, 9759, 0]],
  ["Rope, Climb", 26370, [2881, 5311], "Climb", [2880, 5311, 2]],
  ["Cave, Enter", 26654, [3059, 9764], "Enter", [3058, 9766, 0]],
  ["Row boat, Board", 27066, [2786, 3536], "Board", [2787, 3539, 0]],
  ["Palace door in the invasion, Open", 27268, [3884, 4907], "Open", [3883, 4907, 0]],
  ["Vine, Climb", 28856, [1597, 9900], "Climb", [1596, 9900, 0]],
  ["Doors of Dinh, Enter", 29322, [1627, 3964], "Enter", [1626, 3968, 0]],
  ["Gate, Open", 29488, [3092, 9815], "Open", [3091, 9815, 0]],
  ["Rowboat, Board", 30108, [3238, 3139], "Board", [3237, 3139, 0]],
  ["Rowboat, Board (30109)", 30109, [1638, 4800], "Board", [1637, 4801, 0]],
  ["Rowboat, Travel", 30914, [3723, 3805], "Travel", [3722, 3805, 0]],
  ["Anchor rope, Climb", 30948, [3731, 10282], "Climb", [3730, 10282, 1]],
  ["Portal of Champions, Enter", 31618, [2456, 2856], "Enter", [2456, 2855, 2]],
  ["Vine ladder, Climb", 31790, [2012, 9005], "Climb", [2011, 9005, 1]],
  ["Cave, Descend", 3222, [2150, 4545], "Descend", [2149, 4545, 1]],
  ["Door, Open (3333)", 3333, [2015, 4712], "Open", [2014, 4712, 1]],
  ["Grotto, Exit", 3525, [3442, 9733], "Exit", [3442, 9734, 0]],
  ["Gauntlet Portal, Enter", 36081, [3229, 6114], "Enter", [3228, 6114, 0]],
  ["Teleport Platform, Channel", 36082, [3032, 6123], "Channel", [3031, 6123, 1]],
  ["Ladder, Climb-up (3618)", 3618, [2805, 9590], "Climb-up", [2804, 9590, 3]],
  ["Cracked wall, Enter", 39170, [3627, 3329], "Enter", [3627, 3328, 0]],
  ["Well, Climb-down", 4004, [2008, 4711], "Climb-down", [2007, 4711, 1]],
  ["Rope ladder, Climb", 41305, [3135, 2840], "Climb", [3134, 2840, 0]],
  ["Rope ladder, Solo-start", 41305, [3135, 2840], "Solo-start", [3134, 2840, 0]],
  ["Portal, Use", 4150, [2631, 10002], "Use", [2630, 10002, 0]],
  ["Ladder, Climb-up (4159)", 4159, [2631, 10005], "Climb-up", [2630, 10005, 0]],
  ["Ladder, Climb-up (4163)", 4163, [2631, 3663], "Climb-up", [2630, 3663, 0]],
  ["Trapdoor, Climb-down", 4173, [2631, 3663], "Climb-down", [2630, 3663, 2]],
  ["Ladder, Climb-up (4188)", 4188, [2672, 10099], "Climb-up", [2671, 10099, 2]],
  ["Ladder, Climb-down (4189)", 4189, [2667, 3694], "Climb-down", [2666, 3694, 1]],
  ["Frozen Door, Open", 42931, [2855, 5228], "Open", [2855, 5227, 0]],
  ["Cave, Enter (44635)", 44635, [3359, 3150], "Enter", [3360, 3149, 0]],
  ["Exit, Exit", 44636, [3364, 11482], "Exit", [3363, 11483, 0]],
  ["Exit, Leave", 46087, [3358, 9129], "Leave", [3358, 9128, 0]],
  ["Winch, Operate", 48918, [3384, 3418], "Operate", [3383, 3418, 0]],
  ["Ladder, Climb-up (5054)", 5054, [3477, 9846], "Climb-up", [3476, 9846, 0]],
  ["Wooden doors, Open", 5060, [3510, 3447], "Open", [3510, 3449, 0]],
  ["Colosseum entrance, Enter", 50749, [1796, 3106], "Enter", [1795, 3106, 0]],
  ["Entrance, Pass-through", 51376, [1421, 9613], "Pass-through", [1421, 9615, 1]],
  ["Memorial, Push", 5167, [3505, 3571], "Push", [3504, 3571, 0]],
  ["Stairs, Escape", 53003, [1407, 9631], "Escape", [1406, 9631, 0]],
  ["Stairs, Climb-up", 54716, [1447, 9338], "Climb-up", [1446, 9338, 0]],
  ["Stairs, Climb-up (54717)", 54717, [1469, 9327], "Climb-up", [1468, 9327, 0]],
  ["Staircase, Climb-up", 54945, [1388, 9314], "Climb-up", [1387, 9314, 0]],
  ["Cellar entrance, Enter", 55047, [1447, 2938], "Enter", [1447, 2937, 0]],
  ["Meeting flag, Fight-privately", 55203, [1525, 3295], "Fight-privately", [1524, 3295, 0]],
  ["Tunnel, Enter", 55986, [2948, 9573], "Enter", [2948, 9576, 0]],
  ["Cave, Enter (56439)", 56439, [1295, 3373], "Enter", [1294, 3375, 0]],
  ["Exit, Pass-through", 56618, [1310, 9539], "Pass-through", [1309, 9540, 0]],
  ["Glowing symbol, Touch", 56622, [1362, 9521], "Touch", [1362, 9520, 0]],
  ["Gap, Jump-over", 57289, [1310, 9557], "Jump-over", [1310, 9556, 0]],
  ["Shipyard Portal, Exit", 59722, [2083, 2731], "Exit", [2082, 2731, 0]],
  ["Darkwood trees, Enter", 61048, [2677, 7851], "Enter", [2678, 7850, 0]],
  ["Cave, Enter (62219)", 62219, [2529, 2206], "Enter", [2529, 2205, 0]],
  ["Church pew, Climb", 62250, [2538, 2215], "Climb", [2537, 2215, 0]],
  ["Opening, Enter", 63009, [4126, 5505], "Enter", [4125, 5505, 0]],
  ["Ice gate, Go-through", 6461, [2853, 3808], "Go-through", [2852, 3809, 1]],
  ["Ardougne Wall Door", 8738, [2557, 3300], "Open", [2556, 3300, 0]],
  ["Cam Torum's gate, in", 51375, [1435, 3129], "Pass-through", [1435, 3128, 0]],
  ["Cam Torum's gate, out", 51375, [1439, 9507], "Pass-through", [1439, 9508, 1]],
  ["Neypotzli's entrance", 51375, [1439, 9600], "Pass-through", [1439, 9599, 1]],
  ["Manhole, Climb-down", 2544, [2529, 3303], "Climb-down", [2529, 3302, 0]],
  ["Pipe, Climb-up", 2542, [2514, 9737], "Climb-up", [2514, 9739, 0], [2529, 3304, 0]],
  ["Cave, Enter (20852)", 20852, [1211, 3646], "Enter", [1212, 3646, 0]],
  ["Cellar hole, Squeeze-through", 6898, [3219, 9618], 1, [3219, 9618, 0], [3221, 9618, 0]],
  ["Cellar hole, Squeeze-through (back)", 6899, [3221, 9618], 1, [3221, 9618, 0], [3219, 9618, 0]],
  ["Ferox barrier, in", 39652, [3123, 3629], "Pass-Through", [3122, 3629, 0], [3123, 3629, 0]],
  ["Ferox barrier, out", 39652, [3123, 3629], "Pass-Through", [3123, 3629, 0], [3122, 3629, 0]],
  ["Ferox barrier, in from the south", 39653, [3135, 3617], "Pass-Through", [3135, 3616, 0], [3135, 3617, 0]],
  ["Bandos's door, Open", 26503, [2863, 5354], 1, [2862, 5354, 2], [2864, 5354, 2]],
  ["Armadyl's door, Open", 26502, [2839, 5295], 1, [2839, 5294, 2], [2839, 5296, 2]],
  ["Saradomin's door, Open", 26504, [2908, 5265], 1, [2909, 5265, 0], [2907, 5265, 0]],
  ["Zamorak's door, Open", 26505, [2925, 5332], 1, [2925, 5333, 2], [2925, 5331, 2]],
  ["Zamorak's door, Open (from inside)", 26505, [2925, 5332], 1, [2925, 5331, 2], [2925, 5333, 2]],
  ["Ancient Prison door, Open", 42934, [2899, 5203], "Open", [2900, 5203, 0], [2898, 5203, 0]],
  ["Cathedral door, Open", 62368, [2541, 2215], "Open", [2541, 2215, 0], [2542, 2215, 0]],
  ["Crafting Guild door, Open", 14910, [2933, 3289], "Open", [2933, 3288, 0], [2933, 3289, 0]],
  ["Gate of War, Open", 19206, [1858, 5235], "Open", [1858, 5235, 0], [1858, 5236, 0]],
  ["Bamboo Door, Open", 779, [2802, 3058], "Open", [2802, 3058, 0], [2803, 3058, 0]],
  ["Crack, Squeeze-through", 15731, [2569, 5190], "Squeeze-through", [2568, 5190, 0], [2569, 5189, 0]],
  ["Crandor's hole, Enter", 25154, [2833, 3255], "Enter", [2832, 3255, 0]],
];

/** A loc that is there only once the one before it has been opened: its closed one. */
const OPENED_FROM = { 2544: 2543 };

const LONGEST = 12;
const same = (a, b) => a.every((value, i) => value === b[i]);
const tileOf = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const carried = (from, to, landing) => landing ? !same(from, landing) && same(to, landing) : from[2] !== to[2] || Math.max(Math.abs(from[0] - to[0]), Math.abs(from[1] - to[1])) > 2;

before(() => h.setup([[3222, 3218]], { definitions: true }));
after(() => h.teardown());

/** Someone who may use every way: each quest done, every level 99, coins on them. */
function traveller(t, tile) {
  const { core } = h;
  core.World.getNpcs().releaseHeldSlots();
  h.key = "lost_city";
  const f = h.actor(t, { at: tile, done: [], farming: 99 });
  const { player } = f;
  for (const quest of h.QuestRuntime.getRegisteredQuests()) if (quest.completionValue != null) quest.setStage(player, quest.completionValue);
  for (const skill of Object.values(core.Skill)) {
    if (typeof skill === "object" && skill?.getName) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  h.PM.emitCustomEvent("gravestones:met-death", { player }); // they respawn at home
  player.getInventory().adds(995, 100000).adds(33, 1).adds(11942, 1); // a lit candle and an ecumenical key
  player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(1506)); // a gas mask, for the sewer
  h.ticks(f, 2);
  player.getPacketSender().sendInterfaceRemoval();
  player.moveTo(new core.Location(...tile));
  h.ticks(f, 1);
  return f;
}

/** Answers a menu (yes, or its first option) and continues a message. */
async function answer(f) {
  const { player, connection } = f;
  const menu = h.MultiChatboxPrompt.getPending(player);
  if (menu) {
    const yes = menu.options.findIndex((option) => /^(yes|enter|climb|go)/i.test(option));
    await connection.dispatch([{ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: Math.max(0, yes) + 1 }]);
  } else if (h.shown(f)) {
    const group = player.getPacketSender().getChatboxGroupId();
    const child = [231, 217].includes(group) ? 5 : group === 229 ? 4 : 0;
    await connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: -1 }]);
  }
}

async function click(t, [, id, [x, y], option, from]) {
  h.core.RegionManager.loadMapFiles(x, y, false);
  const f = traveller(t, from);
  const clickType = typeof option === "number" ? option : h.core.ObjectDefinition.forId(id).getInteractions().indexOf(option) + 1;
  if (OPENED_FROM[id]) {
    await f.connection.dispatch([{ type: "object_option", id: OPENED_FROM[id], x, y, clickType: 1 }]);
    h.ticks(f, 3);
    f.player.moveTo(new h.core.Location(...from));
    h.tick(f);
  }
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  return f;
}

/** The tick after the click on which a living player is taken away, 0 if they aren't. */
async function takenAt(t, way) {
  const f = await click(t, way);
  for (let n = 1, last = tileOf(f.player); n <= LONGEST; n++) {
    h.tick(f);
    const now = tileOf(f.player);
    if (carried(last, now, way[5])) return n;
    last = now;
    await answer(f);
  }
  return 0;
}

for (const way of WAYS) test(`a death on the way: ${way[0]}`, async (t) => {
  const taken = await takenAt(t, way);
  assert.ok(taken > 0, "control: it takes a living player");
  for (let death = 0; death < taken; death++) {
    const f = await click(t, way);
    for (let n = 1; n < death; n++) { h.tick(f); await answer(f); }
    if (death) h.tick(f);
    const fell = tileOf(f.player);
    f.player.setHitpoints(0);
    let n = 0;
    while (n < LONGEST && f.player.isDyingReturn()) {
      assert.equal(carried(fell, tileOf(f.player), way[5]), false, `died on tick ${death} at ${fell}, then at ${tileOf(f.player)}`);
      h.tick(f);
      n++;
    }
    assert.equal(f.player.isDyingReturn(), false, "respawned");
    const home = tileOf(f.player);
    h.ticks(f, LONGEST);
    assert.equal(carried(home, tileOf(f.player)), false, `died on tick ${death}: carried on after the respawn, to ${tileOf(f.player)}`);
  }
});

test("the penguins' door says the player has left as it is opened, three ticks before they land", async (t) => {
  const way = WAYS.find(([name]) => name === "Door, Open (21171)");
  const f = await click(t, way);
  // A game message: PacketSender.sendMessage's, not one with a type of its own.
  const told = () => f.messages.filter(({ text }) => text === "You exit the secret lair.").map(({ tick, type }) => [tick, type]);
  let landed = 0;
  for (let n = 1; n <= LONGEST && !landed; n++) { h.tick(f); if (same(tileOf(f.player), way[5])) landed = f.tick; }
  assert.deepEqual(told(), [[landed - 3, undefined]]);
});
