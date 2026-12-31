/**
 * Underground Pass, upper level: from the cave entrance to the climb down the well (stages 1-4).
 *
 * Every timing, message, animation, sound and loc change below is the user's capture "Underground
 * Pass" (rev 243.1) unless marked Wiki or Ours; the tick numbers are that recording's.
 *
 * - Cave entrance 3213 (t197-205): busy mesbox, human_longcrawl, climbing_loop, fade; inside at
 *   (2495,9716) two ticks on, the box again with its continue and the fade back. Cave exit 3214: the
 *   Wiki's "You leave the Underground Pass..."; Ours: the entrance's fade played the other way, out to
 *   (2435,3315), the tile the capture entered from.
 * - Swamp 3263 (t224-234): always fails (Wiki), pulled below to (2485,9649). Ours: the captured 11
 *   damage every time (the Wiki gives no value).
 * - Rockslides 3309 (t260-262 and later): over to the tile mirrored through the rocks.
 * - Pile of rocks 3265 (t328-338) back to the swamp; the narrow cave 35940 refuses.
 * - Abandoned equipment 35938 (t558-563): the count prompt and the objectbox; Wiki for the other
 *   three branches. Oily cloth on arrows (t567-570) and fire arrows on a fire (t581-583): skillmulti.
 * - Guide rope 3340 (t605-642): fire a lit fire arrow from (2446,9721), walk to the bridge, it falls,
 *   stage 3. Wiki for the refusals. The bridge lever 3241: Wiki lines, Ours timing.
 * - Stone tablets 3295-3298 (t690, t1742): messagescroll2; tablets 1 and 4 from the Wiki transcript.
 * - Rope on the rock 23125 (t722-733); the Wiki's chance (low 100, high 300) and failure landing.
 * - The grid (t810-930): a per-player safe path, falls into the pit, hand holds 3365 back.
 * - Portcullis lever 3337 (t1614-1633), pipe 3235 (t1662-1676; Wiki for Yes), spear traps 3234
 *   (t1695-1737), Randas' journal (t1841), flat rocks 3230 (t1890-1914), the orbs (t1926-2204),
 *   the furnace (t2298-2330) and the well (t2407-2410).
 */
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { openBook } = require("../QuestRuntime");
const Cookers = require("../../skills/cooking/Cookers.Cooking");

const BUSY = 12393;
const PLANE = 0;

const LOC = Object.freeze({
  CAVE_ENTRANCE: 3213,
  CAVE_EXIT: 3214,
  SWAMP: 3263,
  ROCK_PILE: 3265,
  ROCKSLIDE: 3309,
  NARROW_CAVE: 35940,
  EQUIPMENT: 35938,
  FIRE: 26185,
  GUIDE_ROPE: 3340,
  GUIDE_ROPE_CUT: 3342,
  BRIDGE_UP: 3239,
  BRIDGE_FALLING: 3240,
  BRIDGE_LEVER: 3241,
  LEVER_DOWN: 3242,
  TABLETS: [3295, 3296, 3297, 3298],
  ROCK_NO_ROPE: 23125,
  ROCK_WITH_ROPE: 23122,
  HAND_HOLDS: 3365,
  PORTCULLIS_LEVER: 3337,
  PORTCULLIS: 3303,
  PIPE: 3235,
  PIPE_GRILL_END: 3236,
  SPEAR_TRAP: 3234,
  FLAT_ROCK: 3230,
  PLANK: 3231,
  STALAGMITES: 3232,
  LOG_TRAP: 3339,
  HANGING_LOG: 3338,
  ORBS: [37323, 37324, 37325, 37326], // caveorb..caveorb4, multilocs hidden once that orb is destroyed
  FURNACE: 3294,
  WELL: 3264,
});

const SEQ = Object.freeze({
  LONGCRAWL: 2796, WALK_STYLE: 839, REACH: 828, GETUP: 534, STUMBLE: 764, SLIP: 846, BOW: 426, THROW_ROPE: 775,
  ROPESWING: 751, PICKPOCKET: 881, PICKUP_FLOOR: 827, PICKUP_TABLE: 832, BLOWN: 734, STUNNED: 848, FURNACE: 899,
  // Loc animations
  PORTCULLIS_OPEN: 455, PORTCULLIS_CLOSE: 454, SPEAR_RELEASE: 459, SPRING_RELEASE: 462, SPRING_RESET: 463,
  LOG_RELEASE: 458, ROPESWING_LOC: 497,
});

const SFX = Object.freeze({
  CLIMBING: 2454, STUMBLE: 2493, FALL_LAND: 2455, LOCKEDDOOR: 1631, SPEARTRAP: 1394, LOGTRAP: 2471, STUNNED: 2727,
  LOCKED: 2402, PICK: 2582, FURNACE: 2725, FIRE_LIT: 2596, SWING: 2494, ARROW: 2693, BRIDGE_FALL: 3159,
  PORTCULLIS_OPEN: 83, PORTCULLIS_CLOSE: 82, SPRING: 2477, PLOP: 1658, PUT_DOWN: 2739,
});

const GFX = Object.freeze({ FIRE_ARROW_LAUNCH: 26, STUNNED: 80 });
const PROJECTILE = 17; // fire_arrow_travel

const TILE = Object.freeze({
  OUTSIDE: [2435, 3315, 0],
  INSIDE: [2495, 9716, 0],
  SWAMP_PIT: [2485, 9649, 0],
  SWAMP_SURFACE: [2482, 9715, 0],
  FIRING: [2446, 9721, 0],
  BRIDGE_EAST: [2447, 9716, 0],
  BRIDGE_WEST: [2442, 9716, 0],
  GUIDE_ROPE: [2443, 9718, 0],
  BRIDGE: [2443, 9716, 0],
  ROPE_ROCK: [2460, 9699, 0],
  SWING_FROM: [2462, 9699, 0],
  SWING_TO: [2466, 9699, 0],
  GRID_PIT: [2396, 9559, 0],
  GRID_ENTRY: [2477, 9677, 0],
  PORTCULLIS_LEVER: [2466, 9672, 0],
  PIPE_FROM: [2451, 9688, 0],
  PIPE_TO: [2451, 9694, 0], // the Shortest Path plugin's transport for pipe 3235
  LOG_TRAP: [2382, 9668, 0],
  LOG_PUSH_FROM: [2383, 9668, 0],
  LOG_PUSH_TO: [2388, 9668, 0],
  HANGING_LOG: [2380, 9667, 0],
  WELL_LANDING: [2423, 9660, 0],
});

/** The guide-rope arrow's walk to the bridge, as the capture's path from the firing tile (t607-632). */
const BRIDGE_RUN = [[2448, 9723], [2455, 9723], [2455, 9717], [2454, 9716], [2447, 9716]];
const PORTCULLIS_TILES = [[2465, 9674], [2465, 9676], [2465, 9678], [2465, 9680]];
/** Pass-through of the open portcullis (t1622-1625). */
const PORTCULLIS_WALK = [[2466, 9675], [2465, 9676], [2464, 9676]];

const ARROWS = new Map([ // arrow -> its fire arrow (unlit); lit is the next id
  [882, 598], [884, 2532], [886, 2534], [888, 2536], [890, 2538], [892, 2540], [11212, 11217], [21326, 21328],
]);
const LIT = new Map([[598, 942], [2532, 2533], [2534, 2535], [2536, 2537], [2538, 2539], [2540, 2541], [11217, 11222],
  [21328, 21330]]); // Wiki (Fire arrows): the amethyst fire arrow too
const LIT_IDS = new Set(LIT.values());

/** Spear trap markings (1x2 after rotation, the corridor runs east-west through them). */
const SPEAR_TRAPS = [[2430, 9675], [2432, 9675], [2435, 9675], [2440, 9677], [2443, 9677]];
/** Flat rock -> the stalagmites that spring it (yarn dump:loc). */
const SPRING_TRAPS = [
  [[2393, 9676], [2393, 9675]], [[2396, 9677], [2396, 9676]], [[2401, 9675], [2401, 9674]],
  [[2404, 9675], [2404, 9674]], [[2406, 9719], [2406, 9718]], [[2406, 9725], [2406, 9724]],
  [[2408, 9674], [2408, 9673]], [[2416, 9689], [2415, 9689]], [[2418, 9681], [2417, 9681]],
  [[2418, 9685], [2417, 9685]],
];

/**
 * Flat rocks whose corridor runs north-south: the plank lies along it at rotation 0, and at 1 on the other seven, whichever
 * way it is crossed (87 crossings in eight rev 243 recordings; the user's capture t1902-3737).
 */
const NORTH_SOUTH_ROCKS = [[2416, 9689], [2418, 9681], [2418, 9685]];

/** The grid: 5x5 cells of 2x2 tiles; column 0 is the east (entry) side, row 0 the south. */
const GRID = Object.freeze({ minX: 2467, maxX: 2476, minY: 9673, maxY: 9682, size: 5 });
const GRID_ATTRIBUTE = "quest.underground_pass.grid";

const PASS_BOUNDS = Object.freeze({ minX: 2370, maxX: 2500, minY: 9550, maxY: 9730 });

const TEXT = Object.freeze({
  ENTER: "You cautiously enter the Underground Pass...",
  LEAVE: "You leave the Underground Pass...",
  SWAMP: ["You try to cross the swamp...", "...but you are pulled below."],
  ROCKSLIDE: "You climb over the rocks.",
  ROCKSLIDE_SLIP: "You slip and hurt yourself.",
  ROCK_PILE: ["You climb up the rocks and into a dark tunnel...", "...you surface by the swamp, covered in muck."],
  NARROW_CAVE: "It looks dark and narrow in there. It's probably best if you don't go in.",
  CLOTH_PROMPT: (free) => `You find some cloth. How much would you like to take? (0 - ${free})`,
  CLOTH_ONE: "You take some cloth. It's coated in an oily substance.",
  CLOTH_MANY: "You take some pieces of cloth. They're coated in an oily substance.",
  CLOTH_NO_REASON: "You have no reason to do that.",
  CLOTH_FULL: "You find some cloth but you don't don't have enough inventory room to take any.", // sic (Wiki)
  WRAP_TITLE: "How many would you like to make?",
  WRAP: "You wrap oily cloth around the arrow heads.",
  WRAP_ONE: "You wrap the oily cloth around the arrow head.",
  LIGHT_TITLE: "How many would you like to light?",
  LIGHT: "You light the cloth wrapped arrow heads.",
  LIGHT_ONE: "You light the cloth wrapped arrow head.",
  FIRE: ["You fire your arrow at the rope supporting the bridge...", "...the arrow impales the rope support.",
    "You rush across the bridge as it falls."],
  NO_BOW: "You'll need a bow to do that.",
  NO_ARROWS: "You don't have anything suitable to fire. You need something that will make the bridge drop.",
  NO_SHOT: "You can't get a clear shot from here.",
  WRONG_SIDE: "You can't shoot the bridge from this side.",
  // Ours: a miss's words (the Wiki gives the chance, not the line).
  MISS: "...but it misses the rope.",
  BRIDGE_LEVER: ["Cross the bridge?", "You pull the old lever...", "You cross the lowered bridge"],
  SWING: ["You tie the rope to the rock...", "...and skillfully swing across."],
  GRID: ["It's a trap!", "You fall through and onto some spikes."],
  HAND_HOLDS: "You climb out of the pit.",
  PORTCULLIS: ["You pull the lever...", "The portcullis opens.", "The portcullis closes."],
  PIPE_WARN: "It doesn't look like you'll be able to get back through this pipe from the other side. Are you sure you want to enter?",
  PIPE_TITLE: "Are you sure you want to enter?",
  PIPE: ["You open the grate.", "You crawl through the pipe.", "You hear the grate slam shut behind you."],
  PIPE_GRILL: "The other end of the pipe is blocked by a grill.",
  SPEAR_TITLE: "It's a trap! Do you want to try and disarm it?",
  DISARM_YES: "Yes, I'll give it a go.",
  DISARM_NO: "No thanks, I'll leave it alone.",
  DISARM_TRY: "You try to disarm the trap...",
  SPEAR_OK: "...and succeed, you quickly walk past.",
  SPEAR_FAIL: "... and fail, activating the trap!",
  OUCH: "Ouch!",
  FLAT_ROCK: "The rock appears to move slightly as you touch it... It's a trap! You don't see any way to disarm it. Maybe you can find a way to cross over it...",
  PLANK: ["You place the plank across the flat rock...", "...and quickly walk over."],
  LOG_ROCK: "The rock appears to move slightly as you touch it... It's a trap!",
  LOG_TITLE: "Do you want to try and disarm it?",
  LOG_FAIL: "You accidentally trigger the trap!",
  LOG_OK: "You succeed at disarming the trap. You take the orb. You hear the trap resetting itself as you do so.",
  LOG_OK_FULL: "You succeed at disarming the trap. You try to take the orb but you don't have enough room for it. You hear the trap resetting itself.",
  LOG_DONE: "You no longer feel the need to mess around with this.",
  ORB_HELD: "You are already carrying this orb.",
  FURNACE: ["You throw the glowing orb into the furnace...", "You feel a cold shudder run down your spine as the light of the orb fades."],
  ORB_ON_WELL: ["You place the orb in the well...", "A mystical force blasts the orb back out."],
  WELL_BLOCKED: ["You try to climb into the well but you feel a magical force holding you back. You notice an inscription carved into the well...",
    "The Well of Iban<br>None may enter while light still remains."],
  WELL: ["You climb into the well...", "...you feel the grip of icy hands slowly dragging you further into the caverns."],
});

/** messagescroll2 (221) lines ms1-ms12 (components 2-13). 3296 and 3297 as captured; 3295 and 3298 Wiki. */
const TABLETS = new Map([
  [3295, ["All those who thirst for knowledge,", "Bow down to the lord.", "All you that crave eternal life,",
    "Come and meet your god.", "For no man nor beast", "can cast a spell", "against the wake of eternal hell."]],
  [3296, ["Most men do live in fear of death", "that it might steal their soul.", "Some work and pray,",
    "to shield their life", "from the ravages of the cold.", "But only those who embrace the end",
    "can truly make their life extend.", "And when all hope begins to fade", "look above and use nature", "as your aid."]],
  [3297, ["And now our god has given us", "one who is from our own.", "A saviour who once sat upon",
    "his father's glorious throne.", "It is in your name that we", "will lead the attack,", "Iban, Son of Zamorak!"]],
  [3298, ["Here lies the sacred well,", "entrance to Iban's hell.", "He blesses all his disciples keen.",
    "'We bathe in pure evil' they yell.", "The force of darkness is strong,", "the wait for morning forever long.",
    "If a light should break the night", "the dark will rise to win the fight."]],
]);
const SCROLL_GROUP = 221;
const SCROLL_LINES = 12;

/** The Journal of Randas (book 392), as captured at t1841: one spread. */
const JOURNAL = {
  title: "The Journal of Randas",
  left: ["We came to cleanse this", "underground pass of the", "dark forces that dwell here.", "We knew the journey would",
    "be treacherous, but even I", "was not prepared for the", "darkness that fills this place.", "",
    "To hold the darkness at bay,", "I had the mages create some", "Spheres of Light for us. I",
    "have positioned them in the", "tunnels around the well", "where we have made camp.", ""],
  right: ["These spheres are imbued", "with the holy light of", "Saradomin himself. They will",
    "give us the faith and courage", "we need.", "", "And yet...", "", "I still feel...", "",
    "the relentlessly tugging...", "", "at my weak soul...", "", ""],
};

/** Wiki Skilling success charts: (1 + floor(low*(99-L)/98 + high*(L-1)/98 + 0.5)) / 256. */
function chartChance(level, low, high) {
  const L = Math.max(1, Math.min(99, level));
  return Math.min(1, (1 + Math.floor((low * (99 - L)) / 98 + (high * (L - 1)) / 98 + 0.5)) / 256);
}

const randomInt = (min, max, random = Math.random) => min + Math.floor(random() * (max - min + 1));
/** Wiki (Guide rope): Ranged chart low 120, high 300. */
const rollRope = (rangedLevel, random = Math.random) => random() < chartChance(rangedLevel, 120, 300);

/**
 * The grid's safe path (Ours: a generator under the Wiki's rules - one safe cell per step, no
 * backwards or diagonal steps, no north/south step in the middle column). A random entry row in
 * the east column; in every other column a random run north or south, then a step west.
 * Returns a 25-bit mask (bit column*5 + row).
 */
function generateGrid(random = Math.random) {
  let mask = 0;
  let row = randomInt(0, GRID.size - 1, random);
  for (let column = 0; column < GRID.size; column++) {
    mask |= 1 << (column * GRID.size + row);
    if (column === 2) continue;
    const target = randomInt(0, GRID.size - 1, random);
    while (row !== target) {
      row += Math.sign(target - row);
      mask |= 1 << (column * GRID.size + row);
    }
  }
  return mask;
}

function gridCell(x, y) {
  if (x < GRID.minX || x > GRID.maxX || y < GRID.minY || y > GRID.maxY) return null;
  return { column: Math.floor((GRID.maxX - x) / 2), row: Math.floor((y - GRID.minY) / 2) };
}

function createHandlers(api, common) {
  const { core } = api;
  const {
    Location, Animation, Graphic, GameObject, ObjectManager, MapObjects, Item, ItemDefinition,
    Equipment, Skill, Sounds, Task, TaskManager, World,
  } = core;
  const { STAGE, BIT, ITEM, FADE } = common;

  // ---- helpers ------------------------------------------------------------------------------------
  const { busy, hurt } = common;
  const loc = ([x, y, z = PLANE]) => new Location(x, y, z);
  const level = (player, skill) => player.getSkillManager().getCurrentLevel(skill);
  /** The steps set busy themselves; a run cut short by a death or a teleport clears what they left up. */
  const run = common.runObstacle;
  /** A scene under a held box that ends with a box, which takes busy over from it. */
  const TO_BOX = Object.freeze({ toBox: true, scene: true });
  const isBusy = (player) => ObstacleRunner.isBusy(player);
  /** A busy messagebox with no continue (the captured "busy" boxes). */
  const busyBox = common.heldBox;
  /** The box a crossing ends with: busy and the fade stay until it closes (rsprox.com 8034ff95 t632-637, c8df92f4 t2712-2715). */
  const endingBox = (player, text) => {
    common.fade(player, FADE.FROM_BLACK);
    common.mesbox(player, text, undefined, { busyUp: true, closed: common.closeFade });
  };

  /**
   * Busy while a skillmulti (wrap or light) is up. Live clears it as a chatbox closes unanswered, a walk-away
   * too (docs/ferox-enclave.md, recording 238/04168 t30; a chatbox there, taken to hold for the skillmulti).
   * The menu's onClose clears it the moment the menu is answered, closed or replaced, before the next owner
   * (the furnace, a book, Equipment Stats) sets its own. Any menu still open is dropped first, so its clear
   * can't follow this one's busy. Returns the menu options' onClose.
   */
  function menuBusy(player) {
    player.setCreationMenu?.(null);
    busy(player, true); // busy first, as recorded (t581)
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      common.free(player);
    };
  }

  /** Runs on the world clock: loc resets happen whether or not the player is still here. */
  function worldLater(ticks, fn) {
    TaskManager.submit(new (class extends Task {
      constructor() { super(ticks, undefined, false); }
      execute() { this.stop(); fn(); }
    })());
  }

  function objectAt(id, tile) {
    return MapObjects.get(id, loc(tile), null);
  }

  /** A loc animation, to everyone who can see the tile. */
  function locAnim(id, tile, animation) {
    const object = objectAt(id, tile);
    if (!object) return;
    const at = object.getLocation();
    for (const viewer of World.getPlayers()) {
      if (!viewer) continue;
      const where = viewer.getLocation();
      if (where.getZ() !== at.getZ() || Math.abs(where.getX() - at.getX()) > 15 || Math.abs(where.getY() - at.getY()) > 15) continue;
      viewer.getPacketSender().sendObjectAnimation(object, new Animation(animation));
    }
  }

  const areaSound = (soundId, [x, y, z = PLANE], radius) => Sounds.playAreaSound({ soundId, x, y, level: z, radius });

  /** Swaps a loc in place (same shape slot); `back` ticks later the old one returns. */
  function swapLoc(id, tile, nextId, back) {
    const current = objectAt(id, tile);
    if (!current) return null;
    const next = new GameObject(nextId, current.getLocation().clone(), current.getType(), current.getFace(), null);
    ObjectManager.replaceInPlace(current, next);
    if (back) {
      worldLater(back, () => {
        const shown = objectAt(nextId, tile);
        if (shown) ObjectManager.replaceInPlace(shown, new GameObject(id, shown.getLocation().clone(), shown.getType(), shown.getFace(), null));
      });
    }
    return next;
  }

  /** Removes a loc for `ticks` ticks (the orbs as they are taken). */
  function hideLoc(object, ticks) {
    const at = object.getLocation().clone();
    const [id, type, face] = [object.getId(), object.getType(), object.getFace()];
    ObjectManager.deregister(object, true);
    worldLater(ticks, () => ObjectManager.register(new GameObject(id, at, type, face, null), true));
  }

  const mirror = (player, [x, y]) => {
    const at = player.getLocation();
    return [2 * x - at.getX(), 2 * y - at.getY(), at.getZ()];
  };

  // ---- cave entrance and exit ----------------------------------------------------------------------
  function enterPass(player) {
    // Wiki (Transcript: "Talking to Koftik or attempting to enter the pass"): before his talk, Koftik answers.
    if (common.stage(player) < common.STAGE.KOFTIK) {
      const request = { player, handled: false };
      api.emitCustomEvent("underground-pass:entrance", request);
      if (request.handled) return;
    }
    busyBox(player, TEXT.ENTER);
    common.anim(player, SEQ.LONGCRAWL);
    common.sound(player, SFX.CLIMBING, 4, 4);
    common.fade(player, FADE.TO_BLACK);
    run(player, [
      { wait: 2 },
      { tele: TILE.INSIDE },
      { face: [2494, 9716] },
      { anim: -1 },
      { wait: 2 },
      { run: () => endingBox(player, TEXT.ENTER) },
    ], TO_BOX);
  }

  /** Ours: the entrance's presentation, played out to the tile the capture entered from. */
  function leavePass(player) {
    busyBox(player, TEXT.LEAVE);
    common.fade(player, FADE.TO_BLACK);
    run(player, [
      { wait: 2 },
      { tele: TILE.OUTSIDE },
      { wait: 2 },
      { run: () => endingBox(player, TEXT.LEAVE) },
    ], TO_BOX);
  }

  // ---- swamp, rockslides, rock pile -----------------------------------------------------------------
  /** t224-234. Ours: the captured 11 damage, every time. */
  function crossSwamp(player, object) {
    const at = object.getLocation();
    run(player, [
      { msg: TEXT.SWAMP[0] },
      { varbit: [BUSY, 1] },
      { wait: 1 },
      { walk: [[at.getX(), at.getY()]], arrive: true },
      { wait: 1 },
      { say: "Gulp!" },
      { sound: SFX.PLOP },
      { wait: 1 },
      { run: () => common.fade(player, FADE.TO_BLACK) },
      { wait: 2 },
      { msg: TEXT.SWAMP[1] },
      { wait: 1 },
      { tele: TILE.SWAMP_PIT },
      { face: [2485, 9648] },
      { varbit: [BUSY, 0] },
      { wait: 2 },
      { say: "Aargh!" },
      { run: () => hurt(player, 11) },
      { anim: SEQ.GETUP },
      { sound: SFX.FALL_LAND },
      { run: () => common.fade(player, FADE.FROM_BLACK, { close: 2 }) },
    ]);
  }

  /**
   * Over to the tile mirrored through the rocks, in one exact move (t260-262). Wiki (Rockslide (Underground Pass)): the
   * Agility chart 160-300. A slip (rsprox.com 8034ff95 t683-685; bc569379 t6910-6915): the stumble, and next tick 3 damage
   * where they stand.
   */
  function climbRockslide(player, object) {
    if (Math.random() >= chartChance(level(player, Skill.AGILITY), 160, 300)) {
      return run(player, [
        { anim: SEQ.SLIP },
        { sound: SFX.STUMBLE, loops: 5 },
        { wait: 1 },
        { msg: TEXT.ROCKSLIDE_SLIP },
        { say: TEXT.OUCH },
        { run: () => hurt(player, 3) },
      ]);
    }
    const at = object.getLocation();
    const to = mirror(player, [at.getX(), at.getY()]);
    run(player, [
      { move: to, speed: [0, 60], anim: SEQ.WALK_STYLE, ticks: 0 },
      { tele: to, preserveForceMovement: true },
      { sound: SFX.CLIMBING, loops: 3, delay: 4 },
      { wait: 1 },
      { msg: TEXT.ROCKSLIDE },
      { varbit: [BUSY, 1] },
      { wait: 1 },
      { varbit: [BUSY, 0] },
    ]);
  }

  /** t328-338: through the tunnel to the swamp's edge. */
  function climbRockPile(player) {
    busyBox(player, TEXT.ROCK_PILE[0]);
    common.anim(player, SEQ.REACH);
    common.fade(player, FADE.TO_BLACK);
    run(player, [
      { wait: 4 },
      { tele: TILE.SWAMP_SURFACE },
      { face: [2482, 9716] },
      { wait: 2 },
      { run: () => endingBox(player, TEXT.ROCK_PILE[1]) },
    ], TO_BOX);
  }

  // ---- cloth, fire arrows ----------------------------------------------------------------------------
  function searchEquipment(player) {
    // Wiki transcript: both refusals are boxes ({{tbox}}).
    if (common.stage(player) < STAGE.KOFTIK) return common.mesbox(player, TEXT.CLOTH_NO_REASON);
    const free = common.freeSlots(player);
    if (free <= 0) return common.mesbox(player, TEXT.CLOTH_FULL);
    common.askAmount(player, TEXT.CLOTH_PROMPT(free), (amount) => {
      const count = Math.min(common.freeSlots(player), amount);
      if (count <= 0) return common.free(player);
      for (let i = 0; i < count; i++) player.getInventory().add(new Item(ITEM.DAMP_CLOTH, 1), false);
      player.getInventory().refreshItems();
      common.itemBox(player, ITEM.DAMP_CLOTH, count === 1 ? TEXT.CLOTH_ONE : TEXT.CLOTH_MANY, undefined, { busyUp: true });
    });
  }

  /** Check the output before consuming anything. A new stack can reuse the arrows' slot or a cloth's slot. */
  function convert(player, from, to, amount, wrapping = false) {
    const inventory = player.getInventory();
    const existing = inventory.getAmount(to) > 0;
    const whole = !existing && inventory.getAmount(from) === amount;
    const count = existing ? inventory.getAddableAmount(new Item(to, amount)) : amount;
    if (!count || (!existing && !whole && !wrapping && common.freeSlots(player) <= 0)) {
      inventory.full();
      return 0;
    }
    const slot = inventory.getSlotForItemId(from);
    if (wrapping) inventory.delete(ITEM.DAMP_CLOTH, count);
    inventory.delete(from, count);
    if (whole) inventory.set(slot, new Item(to, count));
    else inventory.add(new Item(to, count), false);
    inventory.refreshItems();
    return count;
  }

  /** No menu when only one can be made (rsprox.com 8034ff95 t734-743, c8df92f4 t2818-2827). Ours: one picked from it reads the same. */
  function wrapArrows(player, arrowId) {
    if (player.isLeavingWorld?.()) return;
    const unlit = ARROWS.get(arrowId);
    const max = Math.min(player.getInventory().getAmount(arrowId), player.getInventory().getAmount(ITEM.DAMP_CLOTH));
    if (max <= 0) return;
    const wrap = (amount) => {
      const available = Math.min(amount, player.getInventory().getAmount(arrowId), player.getInventory().getAmount(ITEM.DAMP_CLOTH));
      if (available <= 0) return;
      const count = convert(player, arrowId, unlit, available, true);
      if (!count) return;
      common.message(player, count === 1 ? TEXT.WRAP_ONE : TEXT.WRAP);
    };
    if (max === 1) return wrap(1);
    common.makeMenu(player, TEXT.WRAP_TITLE, unlit, { mode: 0, maxAmount: max, onClose: menuBusy(player) }, wrap);
  }

  /** Skillmulti mode 21, as live sends it for lighting (t581); none for a single arrow. */
  function lightArrows(player, unlit, arrowSlot, tinderboxSlot = null) {
    if (player.isLeavingWorld?.()) return;
    const lit = LIT.get(unlit);
    const max = player.getInventory().getAmount(unlit);
    if (max <= 0) return;
    const light = (amount) => {
      const items = player.getInventory().getItems();
      if (items[arrowSlot]?.getId() !== unlit) return;
      if (tinderboxSlot !== null && items[tinderboxSlot]?.getId() !== ITEM.TINDERBOX) return;
      const available = Math.min(amount, items[arrowSlot].getAmount());
      if (available <= 0) return;
      const count = convert(player, unlit, lit, available);
      if (!count) return;
      common.message(player, count === 1 ? TEXT.LIGHT_ONE : TEXT.LIGHT);
      common.sound(player, SFX.FIRE_LIT);
    };
    if (max === 1) return light(1);
    common.makeMenu(player, TEXT.LIGHT_TITLE, lit, { mode: 21, maxAmount: max, onClose: menuBusy(player) }, light);
  }

  // ---- the bridge ------------------------------------------------------------------------------------
  /**
   * A wielded bow that fires arrows. Wiki: "Craw's bow does not work. Crossbows and bolts will not work." (Underground
   * Pass); "A Crystal Bow cannot be used for this section." (Underground Pass (dungeon)). Ours: the other bows that
   * fire no arrows (bow of faerdhinen, webweaver bow) are refused with them, by the same rule.
   */
  const ARROWLESS_BOWS = /crossbow|crystal bow|bow of faerdhinen|craw's bow|webweaver bow/;
  function wieldsBow(player) {
    const weapon = player.getEquipment().getItems()[Equipment.WEAPON_SLOT];
    const id = weapon?.getId?.() ?? -1;
    if (id <= 0) return false;
    const name = String(ItemDefinition.forId(id)?.getName?.() ?? "").toLowerCase();
    return /bow\b/.test(name) && !ARROWLESS_BOWS.test(name);
  }

  /** Ours: the lit arrows must be in the ammunition slot, as the capture's were. */
  function litAmmo(player) {
    const ammo = player.getEquipment().getItems()[Equipment.AMMUNITION_SLOT];
    const id = ammo?.getId?.() ?? -1;
    return LIT_IDS.has(id) ? id : -1;
  }

  function fireAtRope(player, object) {
    const at = player.getLocation();
    // Wiki transcript: the refusals are boxes ({{tbox}}).
    if (at.getX() < 2444) return common.mesbox(player, TEXT.WRONG_SIDE);
    if (!wieldsBow(player)) return common.mesbox(player, TEXT.NO_BOW);
    const ammo = litAmmo(player);
    if (ammo < 0) return common.mesbox(player, TEXT.NO_ARROWS);
    if (at.getX() !== TILE.FIRING[0] || at.getY() !== TILE.FIRING[1]) return common.mesbox(player, TEXT.NO_SHOT);
    // Wiki (Guide rope): the chance depends on Ranged, chart low 120, high 300 (0.64 at 25, 1 at 75).
    const hits = rollRope(level(player, Skill.RANGED));

    player.getEquipment().delete(ammo, 1);
    player.getEquipment().refreshItems?.();
    common.message(player, TEXT.FIRE[0]);
    player.setPositionToFace(object.getLocation());
    common.gfx(player, GFX.FIRE_ARROW_LAUNCH, 96);
    common.anim(player, SEQ.BOW);
    player.getPacketSender().sendProjectile(at.clone(), object.getLocation().clone(), 0, 60, PROJECTILE, 163 / 4, 146 / 4, null, 41, 0, 11, player);
    common.sound(player, SFX.ARROW);
    if (!hits) {
      // The arrow is spent; the bridge stays up.
      run(player, [{ varbit: [BUSY, 1] }, { wait: 2 }, { msg: TEXT.MISS }, { varbit: [BUSY, 0] }]);
      return;
    }
    run(player, [
      { varbit: [BUSY, 1] },
      { wait: 2 },
      { msg: TEXT.FIRE[1] },
      { run: () => swapLoc(LOC.GUIDE_ROPE, TILE.GUIDE_ROPE, LOC.GUIDE_ROPE_CUT, 31) },
      { walk: BRIDGE_RUN, arrive: true },
      { wait: 3 },
      { run: () => { swapLoc(LOC.BRIDGE_UP, TILE.BRIDGE, LOC.BRIDGE_FALLING, 7); areaSound(SFX.BRIDGE_FALL, TILE.BRIDGE, 10); } },
      { wait: 1 },
      { msg: TEXT.FIRE[2] },
      { wait: 1 },
      { run: () => {
        if (common.stage(player) < STAGE.BRIDGE) {
          common.advance(player, STAGE.BRIDGE);
          common.koftik(player, { grid: 0 });
        }
      } },
      { varbit: [BUSY, 0] },
      { tele: TILE.BRIDGE_WEST },
    ], {
      // A logout fast-forwards to the west bank: the stage goes with the landing.
      onFinish: (completed) => {
        if (!completed || common.stage(player) >= STAGE.BRIDGE) return;
        common.advance(player, STAGE.BRIDGE);
        common.koftik(player, { grid: 0 });
      },
    });
  }

  /** Wiki lines; Ours: the timing, the lever's down form and the bridge's fall played the other way. */
  function pullBridgeLever(player) {
    common.menu(player, TEXT.BRIDGE_LEVER[0], [
      ["Yes.", () => {
        common.message(player, TEXT.BRIDGE_LEVER[1]);
        swapLoc(LOC.BRIDGE_LEVER, [2436, 9716], LOC.LEVER_DOWN, 4);
        run(player, [
          { varbit: [BUSY, 1] },
          { walk: [TILE.BRIDGE_WEST], arrive: true },
          { run: () => { swapLoc(LOC.BRIDGE_UP, TILE.BRIDGE, LOC.BRIDGE_FALLING, 5); areaSound(SFX.BRIDGE_FALL, TILE.BRIDGE, 10); } },
          { wait: 2 },
          { tele: TILE.BRIDGE_EAST },
          { msg: TEXT.BRIDGE_LEVER[2] },
          { varbit: [BUSY, 0] },
        ]);
      }],
      ["No.", () => {}],
    ]);
  }

  // ---- stone tablets, the journal --------------------------------------------------------------------
  /** Ours: lines centred in the 12 as the two captured tablets are (leading blanks floor((12 - n) / 2)). */
  function readTablet(player, id) {
    const lines = TABLETS.get(id);
    const lead = Math.floor((SCROLL_LINES - lines.length) / 2);
    const sender = player.getPacketSender();
    for (let i = 0; i < SCROLL_LINES; i++) sender.sendString(lines[i - lead] ?? "", (SCROLL_GROUP << 16) | (2 + i));
    sender.sendInterfaceScript(2524, [-1, -1]);
    sender.sendInterface(SCROLL_GROUP);
  }

  function readJournal(player) {
    common.setBit(player, BIT.READ_JOURNAL);
    const page = {};
    JOURNAL.left.forEach((line, i) => { page[44 + i] = line; });
    JOURNAL.right.forEach((line, i) => { page[60 + i] = line; });
    openBook(player, JOURNAL.title, [page]);
  }

  // ---- rope swing ----------------------------------------------------------------------------------
  /** The Wiki's chart (low 100, high 300, Agility): 39% at 1, sure from 78. */
  const swingChance = (player) => chartChance(level(player, Skill.AGILITY), 100, 300);

  function ropeOnRock(player, clicked) {
    if (player.getLocation().getX() >= TILE.SWING_FROM[0]) return false;
    const success = Math.random() < swingChance(player);
    const slot = common.slotOf(player, ITEM.ROPE, clicked);
    let ropeTied = false;
    const tieRope = () => ropeTied || (ropeTied = common.takeFrom(player, slot, ITEM.ROPE));
    const steps = [
      { wait: 1 },
      { varbit: [BUSY, 1] },
      { walk: [TILE.SWING_FROM], arrive: true },
      { wait: 2 },
      { face: TILE.SWING_TO },
      { wait: 1 },
      { msg: TEXT.SWING[0] },
      { anim: SEQ.THROW_ROPE },
      { wait: 1 },
      { run: () => {
        if (!tieRope()) return swing.finish(false);
        swapLoc(LOC.ROCK_NO_ROPE, TILE.ROPE_ROCK, LOC.ROCK_WITH_ROPE, 4);
      } },
      { wait: 1 },
    ];
    if (success) {
      steps.push(
        { move: TILE.SWING_TO, speed: [45, 70], dir: "east", anim: SEQ.ROPESWING, delay: 20, ticks: 0 },
        { tele: TILE.SWING_TO, preserveForceMovement: true },
        { run: () => locAnim(LOC.ROCK_WITH_ROPE, TILE.ROPE_ROCK, SEQ.ROPESWING_LOC) },
        { wait: 1 },
        { msg: TEXT.SWING[1] },
        { sound: SFX.SWING },
        { wait: 2 },
        { varbit: [BUSY, 0] },
      );
    } else {
      // Wiki: a fall into the pit to (2485,9649) for up to 14 damage, the rope lost. Ours: the swamp's
      // fade and landing at the same tile; no message (none is recorded).
      steps.push(
        { run: () => common.fade(player, FADE.TO_BLACK) },
        { wait: 2 },
        { tele: TILE.SWAMP_PIT },
        { run: () => hurt(player, randomInt(1, 14)) },
        { anim: SEQ.GETUP },
        { sound: SFX.FALL_LAND },
        { run: () => common.fade(player, FADE.FROM_BLACK, { close: 2 }) },
        { varbit: [BUSY, 0] },
      );
    }
    // A logout fast-forwards to the far side or the pit: the rope is spent either way.
    const swing = run(player, steps, { onFinish: (completed) => { if (completed) tieRope(); } });
    return true;
  }

  // ---- the grid --------------------------------------------------------------------------------------
  function gridMask(player) {
    let mask = common.savedInt(player, GRID_ATTRIBUTE, 1, 2 ** (GRID.size * GRID.size) - 1);
    if (mask === null) {
      mask = generateGrid();
      player.setAttribute(GRID_ATTRIBUTE, mask);
    }
    return mask;
  }

  function fallThroughGrid(player) {
    run(player, [
      { wait: 2 },
      { msg: TEXT.GRID[0] },
      { varbit: [BUSY, 1] },
      { anim: SEQ.STUMBLE },
      { sound: SFX.STUMBLE, loops: 3 },
      { wait: 1 },
      { msg: TEXT.GRID[1] },
      { varbit: [BUSY, 0] },
      { tele: TILE.GRID_PIT },
      { say: TEXT.OUCH },
      { run: () => hurt(player, 15) }, // Wiki: always 15
      { anim: SEQ.GETUP },
      { sound: SFX.FALL_LAND },
    ]);
  }

  function climbHandHolds(player) {
    run(player, [
      { wait: 1 },
      { varbit: [BUSY, 1] },
      { anim: SEQ.REACH },
      { wait: 1 },
      { msg: TEXT.HAND_HOLDS },
      { varbit: [BUSY, 0] },
      { tele: TILE.GRID_ENTRY },
    ]);
  }

  // ---- portcullis, pipe --------------------------------------------------------------------------------
  function pullPortcullisLever(player) {
    common.message(player, TEXT.PORTCULLIS[0]);
    swapLoc(LOC.PORTCULLIS_LEVER, TILE.PORTCULLIS_LEVER, LOC.LEVER_DOWN, 14);
    const gates = (seq, sfx) => {
      for (const [x, y] of PORTCULLIS_TILES) {
        locAnim(LOC.PORTCULLIS, [x, y], seq);
        common.sound(player, sfx);
      }
    };
    run(player, [
      { wait: 1 },
      { varbit: [BUSY, 1] },
      { wait: 1 },
      { msg: TEXT.PORTCULLIS[1] },
      { run: () => gates(SEQ.PORTCULLIS_OPEN, SFX.PORTCULLIS_OPEN) },
      { wait: 1 },
      { walk: PORTCULLIS_WALK, arrive: true },
      { wait: 4 },
      { msg: TEXT.PORTCULLIS[2] },
      { varbit: [BUSY, 0] },
      { run: () => gates(SEQ.PORTCULLIS_CLOSE, SFX.PORTCULLIS_CLOSE) },
    ]);
  }

  /** Wiki lines and 3 Agility XP; Ours: the timing, and no animation (none is recorded). */
  function enterPipe(player) {
    common.mesbox(player, TEXT.PIPE_WARN, () => {
      common.menu(player, TEXT.PIPE_TITLE, [
        ["Yes.", () => {
          common.message(player, TEXT.PIPE[0]);
          run(player, [
            { varbit: [BUSY, 1] },
            { wait: 1 },
            { msg: TEXT.PIPE[1] },
            { tele: TILE.PIPE_TO },
            { wait: 1 },
            { msg: TEXT.PIPE[2] },
            { varbit: [BUSY, 0] },
          ], { onFinish: (done) => { if (done) player.getSkillManager().addExperiences(Skill.AGILITY, 3); } });
        }],
        ["No.", () => {}],
      ]);
    });
  }

  // ---- spear traps and flat rocks ------------------------------------------------------------------------
  const markingAt = (x, y) => SPEAR_TRAPS.find(([mx, my]) => x === mx && (y === my || y === my + 1)) ?? null;
  const springAt = (x, y) => SPRING_TRAPS.find(([[rx, ry]]) => x === rx && y === ry) ?? null;

  /**
   * A trap, walked over or badly disarmed, takes 15% of current Hitpoints, rounded down, + 1 (the Wiki's "percentage of their
   * current health"): as in the trap hits in rsprox.com 8034ff95, c8df92f4, 0854cee5 and b5ead0da, from 5 of 30 to
   * 12 of 76 (60 takes 10).
   */
  const trapDamage = (player) => Math.floor((player.getHitpoints() * 15) / 100) + 1;

  function springSpear(player, marking) {
    common.later(player, 1, () => {
      player.forceChat(TEXT.OUCH);
      locAnim(LOC.SPEAR_TRAP, marking, SEQ.SPEAR_RELEASE);
      areaSound(SFX.SPEARTRAP, marking, 5);
      common.later(player, 1, () => hurt(player, trapDamage(player)));
    });
  }

  function springFlatRock(player, [rock, stalagmites]) {
    common.later(player, 1, () => {
      player.forceChat(TEXT.OUCH);
      locAnim(LOC.STALAGMITES, stalagmites, SEQ.SPRING_RELEASE);
      areaSound(SFX.SPRING, stalagmites, 5);
      common.later(player, 1, () => {
        hurt(player, trapDamage(player));
        common.later(player, 1, () => locAnim(LOC.STALAGMITES, stalagmites, SEQ.SPRING_RESET));
      });
    });
    return rock;
  }

  /** Wiki: the Thieving chart low 160, high 300 from level 1. A failed disarm hits as the trap does (8034ff95 t1067, t1100). */
  function searchSpearTrap(player, object) {
    const at = object.getLocation();
    const marking = [at.getX(), at.getY()];
    common.menu(player, TEXT.SPEAR_TITLE, [
      [TEXT.DISARM_YES, () => {
        common.message(player, TEXT.DISARM_TRY);
        common.anim(player, SEQ.PICKPOCKET);
        common.sound(player, SFX.LOCKEDDOOR);
        const here = player.getLocation();
        if (Math.random() < chartChance(level(player, Skill.THIEVING), 160, 300)) {
          const to = [2 * marking[0] - here.getX(), here.getY()];
          run(player, [{ wait: 2 }, { msg: TEXT.SPEAR_OK }, { walk: [to], arrive: true }, { wait: 3 }, { varbit: [BUSY, 0] }]);
        } else {
          run(player, [
            { wait: 2 },
            { msg: TEXT.SPEAR_FAIL },
            { varbit: [BUSY, 0] },
            { say: TEXT.OUCH },
            { run: () => {
              hurt(player, trapDamage(player));
              locAnim(LOC.SPEAR_TRAP, marking, SEQ.SPEAR_RELEASE);
              common.sound(player, SFX.SPEARTRAP);
            } },
          ]);
        }
      }],
      [TEXT.DISARM_NO, () => {}],
    ]);
  }

  function searchFlatRock(player) {
    common.mesbox(player, TEXT.FLAT_ROCK);
  }

  /** t1900-1906: over the rock on the plank, which stays in the pack (Wiki). */
  function plankOnRock(player, object) {
    const at = object.getLocation();
    const to = mirror(player, [at.getX(), at.getY()]);
    common.message(player, TEXT.PLANK[0]);
    common.anim(player, SEQ.PICKUP_FLOOR);
    common.sound(player, SFX.PUT_DOWN);
    run(player, [
      { wait: 1 },
      { varbit: [BUSY, 1] },
      { wait: 1 },
      { msg: TEXT.PLANK[1] },
      { run: () => {
        const rock = objectAt(LOC.FLAT_ROCK, [at.getX(), at.getY()]);
        if (!rock) return;
        const [face, tile] = [rock.getFace(), rock.getLocation().clone()];
        ObjectManager.deregister(rock, true);
        const northSouth = NORTH_SOUTH_ROCKS.some(([x, y]) => x === tile.getX() && y === tile.getY());
        const plank = new GameObject(LOC.PLANK, tile.clone(), 22, northSouth ? 0 : 1, null);
        ObjectManager.register(plank, true);
        worldLater(4, () => {
          ObjectManager.deregister(plank, true);
          ObjectManager.register(new GameObject(LOC.FLAT_ROCK, tile.clone(), 10, face, null), true);
        });
      } },
      { walk: [to], tilesPerTick: 2, arrive: true },
      { wait: 2 },
      { varbit: [BUSY, 0] },
    ]);
  }

  // ---- the orbs and the log trap -------------------------------------------------------------------------
  function takeOrb(player, object, index) {
    if (common.hasBit(player, BIT.ORB[index])) return;
    const item = ITEM.ORBS[index];
    if (common.has(player, item)) return common.message(player, TEXT.ORB_HELD);
    if (index === 0) return logTrap(player, false);
    if (common.freeSlots(player) <= 0) return player.getInventory().full();
    common.anim(player, SEQ.PICKUP_TABLE);
    hideLoc(object, 3);
    player.getInventory().add(new Item(item, 1));
    common.sound(player, SFX.PICK);
  }

  /**
   * The log trap (t2160-2171, t2186-2191): to the east side of the rock, then the log swings the player
   * five tiles east, for a trap's damage (b5ead0da t11779: 12 of 76). Ours: the walk round the rock from the west, as captured.
   */
  function logTrap(player, searched) {
    run(player, logTrapSteps(player, searched), { keepAnimation: true });
  }
  function logTrapSteps(player, searched) {
    const at = player.getLocation();
    const path = [];
    if (at.getX() < TILE.LOG_PUSH_FROM[0] && at.getY() !== 9667) path.push([at.getX(), 9667]);
    if (at.getX() < TILE.LOG_PUSH_FROM[0]) path.push([TILE.LOG_PUSH_FROM[0], 9667]);
    path.push([TILE.LOG_PUSH_FROM[0], TILE.LOG_PUSH_FROM[1]]);
    const steps = [];
    if (!searched) steps.push({ varbit: [BUSY, 1] }, { wait: 1 }, { walk: path, arrive: true }, { wait: 2 });
    else steps.push({ msg: TEXT.LOG_FAIL }, { wait: 1 }, { run: () => common.closeHeldBox(player) }, { walk: path, arrive: true });
    steps.push(
      { move: TILE.LOG_PUSH_TO, from: TILE.LOG_PUSH_FROM, speed: [20, 80], dir: 512, anim: SEQ.BLOWN, delay: 20, ticks: 0 },
      { tele: TILE.LOG_PUSH_TO, preserveForceMovement: true },
      { run: () => locAnim(LOC.HANGING_LOG, TILE.HANGING_LOG, SEQ.LOG_RELEASE) },
      { sound: SFX.LOGTRAP },
      { wait: 3 },
      { gfx: GFX.STUNNED, height: 124 },
      { anim: SEQ.STUNNED },
      { sound: SFX.STUNNED },
      { wait: 1 },
      { varbit: [BUSY, 0] },
      { run: () => hurt(player, trapDamage(player)) },
    );
    return steps;
  }

  /** Ours: the disarm chance is the spear traps' chart (Thieving low 160, high 300); none is published. */
  function searchLogTrap(player) {
    if (common.hasBit(player, BIT.ORB[0]) || common.has(player, ITEM.ORBS[0])) return common.message(player, TEXT.LOG_DONE);
    common.mesbox(player, TEXT.LOG_ROCK, () => {
      common.menu(player, TEXT.LOG_TITLE, [
        [TEXT.DISARM_YES, () => {
          busyBox(player, TEXT.DISARM_TRY);
          common.anim(player, SEQ.PICKPOCKET);
          common.sound(player, SFX.LOCKEDDOOR);
          const success = Math.random() < chartChance(level(player, Skill.THIEVING), 160, 300);
          // The two ticks are the runner's, as the spear traps' are: the player is held, and the result lands
          // where the disarm began (a logout settles it).
          if (!success) {
            run(player, [{ wait: 2 }, ...logTrapSteps(player, true)], { keepAnimation: true });
            return;
          }
          run(player, [{ wait: 2 }, { run: () => {
            if (common.freeSlots(player) <= 0) return common.mesbox(player, TEXT.LOG_OK_FULL, undefined, { busyUp: true });
            const orb = objectAt(LOC.ORBS[0], TILE.LOG_TRAP);
            if (orb) hideLoc(orb, 3);
            player.getInventory().add(new Item(ITEM.ORBS[0], 1));
            common.sound(player, SFX.LOCKED, 60);
            common.sound(player, SFX.PICK);
            common.mesbox(player, TEXT.LOG_OK, undefined, { busyUp: true });
          } }], { toBox: true });
        }],
        [TEXT.DISARM_NO, () => {}],
      ]);
    });
  }

  /** Smelt with an orb (t2298-2308): the lowest-numbered orb held goes in. */
  function throwOrb(player, itemId, clicked) {
    const index = itemId != null ? ITEM.ORBS.indexOf(itemId) : ITEM.ORBS.findIndex((id) => common.has(player, id));
    if (index < 0) return false;
    const slot = common.slotOf(player, ITEM.ORBS[index], clicked), token = common.hold(player);
    busyBox(player, TEXT.FURNACE[0]);
    common.anim(player, SEQ.FURNACE);
    common.sound(player, SFX.FURNACE);
    common.scene(player, [[2, () => {
      if (!common.takeFrom(player, slot, ITEM.ORBS[index])) return common.cutShort(token)(player);
      common.setBit(player, BIT.ORB[index]);
    }], [3, () => {
      if (!common.held(player)) return;
      common.release(player, token, true);
      common.mesbox(player, TEXT.FURNACE[1], undefined, { busyUp: true });
    }]], common.cutShort(token), { chat: common.HELD });
    return true;
  }

  // ---- the well ----------------------------------------------------------------------------------------
  function climbWell(player) {
    if (common.stage(player) < STAGE.WELL && common.orbsDestroyed(player) < 4) {
      // Wiki transcript: two boxes ({{tbox}}).
      common.chain(player, TEXT.WELL_BLOCKED.map((text) => ({ text })));
      return;
    }
    run(player, [
      { msg: TEXT.WELL[0] },
      { varbit: [BUSY, 1] },
      { anim: SEQ.REACH },
      { wait: 1 },
      { msg: TEXT.WELL[1] },
      { run: () => {
        if (common.stage(player) < STAGE.WELL) {
          common.advance(player, STAGE.WELL);
          common.koftik(player, { maze: 0, grid: 1 });
        }
      } },
      { varbit: [BUSY, 0] },
      { tele: TILE.WELL_LANDING },
    ], {
      onFinish: (completed) => {
        if (!completed || common.stage(player) >= STAGE.WELL) return;
        common.advance(player, STAGE.WELL);
        common.koftik(player, { maze: 0, grid: 1 });
      },
    });
  }

  // ---- hooks -------------------------------------------------------------------------------------------
  const OBJECT_HANDLERS = new Map([
    [LOC.CAVE_ENTRANCE, (p) => enterPass(p)],
    [LOC.CAVE_EXIT, (p) => leavePass(p)],
    [LOC.SWAMP, (p, o) => crossSwamp(p, o)],
    [LOC.ROCKSLIDE, (p, o) => climbRockslide(p, o)],
    [LOC.ROCK_PILE, (p) => climbRockPile(p)],
    [LOC.NARROW_CAVE, (p) => common.mesbox(p, TEXT.NARROW_CAVE)],
    [LOC.EQUIPMENT, (p) => searchEquipment(p)],
    [LOC.GUIDE_ROPE, (p, o) => fireAtRope(p, o)],
    [LOC.BRIDGE_LEVER, (p) => pullBridgeLever(p)],
    [LOC.HAND_HOLDS, (p) => climbHandHolds(p)],
    [LOC.PORTCULLIS_LEVER, (p) => pullPortcullisLever(p)],
    [LOC.PIPE, (p) => enterPipe(p)],
    [LOC.PIPE_GRILL_END, (p) => common.mesbox(p, TEXT.PIPE_GRILL)],
    [LOC.SPEAR_TRAP, (p, o) => searchSpearTrap(p, o)],
    [LOC.FLAT_ROCK, (p) => searchFlatRock(p)],
    [LOC.LOG_TRAP, (p) => searchLogTrap(p)],
    [LOC.WELL, (p) => climbWell(p)],
    ...LOC.TABLETS.map((id) => [id, (p) => readTablet(p, id)]),
    ...LOC.ORBS.map((id, index) => [id, (p, o) => takeOrb(p, o, index)]),
  ]);

  function beforeObjectInteraction(event) {
    const { player, objectId, object } = event;
    if (!player) return;
    if (objectId === LOC.FURNACE) {
      if (event.clickType === 2 && throwOrb(player)) event.handled = true;
      return;
    }
    const handler = OBJECT_HANDLERS.get(objectId);
    if (!handler) return;
    if (objectId !== LOC.CAVE_ENTRANCE && !inPass(player.getLocation())) return;
    if (isBusy(player)) { event.handled = true; return; }
    event.handled = true;
    handler(player, object);
  }

  function objectRoute(event) {
    if (event.objectId !== LOC.GUIDE_ROPE) return;
    const at = event.player.getLocation();
    if (at.getX() >= 2444) event.destination = { x: TILE.FIRING[0], y: TILE.FIRING[1], z: PLANE };
    else event.destination = { x: at.getX(), y: at.getY(), z: at.getZ() };
  }

  function itemOnObject(event) {
    const { player, objectId, itemId, itemSlot, object } = event;
    if (!player) return;
    // Wiki (Fire arrows): lit "by using them on a tinderbox or any fire", in the pass or out of it.
    if (LIT.has(itemId) && (objectId === LOC.FIRE || Cookers.isFire(event.definition ?? object?.getDefinition?.()))) {
      event.handled = true;
      lightArrows(player, itemId, itemSlot);
      return;
    }
    if (!inPass(player.getLocation())) return;
    if (objectId === LOC.ROCK_NO_ROPE && itemId === ITEM.ROPE) {
      if (isBusy(player) || ropeOnRock(player, itemSlot)) event.handled = true;
    } else if (objectId === LOC.FLAT_ROCK && itemId === ITEM.PLANK) {
      event.handled = true;
      if (!isBusy(player)) plankOnRock(player, object);
    } else if (objectId === LOC.FURNACE && ITEM.ORBS.includes(itemId)) {
      event.handled = true;
      throwOrb(player, itemId, itemSlot);
    } else if (objectId === LOC.WELL && ITEM.ORBS.includes(itemId)) {
      event.handled = true;
      for (const line of TEXT.ORB_ON_WELL) common.message(player, line);
    }
  }

  function itemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = [usedItemId, usedWithItemId];
    // Wiki (Fire arrows, Steel fire arrow): unlit fire arrows are lit "by using them on a tinderbox or any
    // fire". Not captured: the capture lit them on the fire, so the tinderbox plays the fire's skillmulti.
    const unlit = pair.find((id) => LIT.has(id));
    if (unlit !== undefined && pair.includes(ITEM.TINDERBOX)) {
      event.handled = true;
      const { usedItemSlot, usedWithItemSlot } = event;
      if (usedItemId === unlit) lightArrows(player, unlit, usedItemSlot, usedWithItemSlot);
      else lightArrows(player, unlit, usedWithItemSlot, usedItemSlot);
      return;
    }
    if (!pair.includes(ITEM.DAMP_CLOTH)) return;
    const arrow = pair.find((id) => ARROWS.has(id));
    if (arrow === undefined) return;
    event.handled = true;
    wrapArrows(player, arrow);
  }

  // Wiki (Orb of light): "Orbs of light cannot be banked". Ours: the refusal line (no source has one for the orbs;
  // the game's usual line for an item that can't be banked).
  function canBankItem(event) {
    if (!ITEM.ORBS.includes(event.item?.getId?.())) return;
    event.allow = false;
    if (!event.quiet) event.player?.sendMessage?.("A magical force prevents you from banking this item!");
  }

  function itemAction(event) {
    if (event.itemId !== ITEM.JOURNAL || !/read/i.test(String(event.option ?? "Read"))) return;
    event.handled = true;
    readJournal(event.player);
  }

  // Traps underfoot: the grid's cells, the spear traps and the flat rocks. Checked on every tile the
  // player's step crossed this tick, so a run step over a trap sets it off too (t1695).
  const lastTile = new WeakMap();

  function inPass(at) {
    return at.getZ() === PLANE && at.getX() >= PASS_BOUNDS.minX && at.getX() <= PASS_BOUNDS.maxX
      && at.getY() >= PASS_BOUNDS.minY && at.getY() <= PASS_BOUNDS.maxY;
  }

  function stepped(player) {
    const at = player.getLocation();
    const previous = lastTile.get(player);
    lastTile.set(player, [at.getX(), at.getY(), at.getZ()]);
    if (!previous || !inPass(at) || previous[2] !== at.getZ()) return;
    const dx = at.getX() - previous[0];
    const dy = at.getY() - previous[1];
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    if (distance === 0 || distance > 2 || isBusy(player) || player.getHitpoints() <= 0) return;
    const tiles = distance === 2 ? [[previous[0] + Math.trunc(dx / 2), previous[1] + Math.trunc(dy / 2)]] : [];
    tiles.push([at.getX(), at.getY()]);
    for (const [x, y] of tiles) {
      const cell = gridCell(x, y);
      if (cell) {
        if (!((gridMask(player) >>> (cell.column * GRID.size + cell.row)) & 1)) {
          fallThroughGrid(player);
          return;
        }
        continue;
      }
      const marking = markingAt(x, y);
      if (marking) { springSpear(player, marking); return; }
      const spring = springAt(x, y);
      if (spring) { springFlatRock(player, spring); return; }
    }
  }
  return {
    beforeObjectInteraction, objectRoute, itemOnObject, itemOnItem, canBankItem,
    itemAction, stepped,
  };
}

function register(api, common) {
  const handlers = createHandlers(api, common);
  api.persistAttribute(GRID_ATTRIBUTE, 0);
  api.onBeforeObjectInteraction(handlers.beforeObjectInteraction);
  api.onObjectRoute(handlers.objectRoute);
  api.onItemOnObject(handlers.itemOnObject, { noted: false });
  api.onItemOnItem(handlers.itemOnItem);
  api.onCanBankItem(handlers.canBankItem);
  api.onItemAction(handlers.itemAction);
  common.onPassTick(handlers.stepped);
}

module.exports = {
  register, generateGrid, gridCell, chartChance, GRID, GRID_ATTRIBUTE, LOC, TILE, TEXT, SPEAR_TRAPS, SPRING_TRAPS,
};
