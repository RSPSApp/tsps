/**
 * Underground Pass below the well (stages 4-5), up to the doors into Iban's lair: the food crate, the
 * blocked pipes, the slave cells' gates and the maze's shortcut gates, the loose mud, the ledge over the
 * rat pit, the stone bridges, the unicorn room (railing, boulder, smashed cage, pipe and tunnel), the
 * paladins' badges, the blood well and the temple doors.
 *
 * Sources: the user's capture "Underground Pass" (rev 243.1), ticks cited at each handler; what it lacks
 * is from the OSRS Wiki (the quest transcript, Crate, Cage, Ledge, Gate, Pipe, the paladins' pages).
 * Not built, for want of a source: the failure line of the cell and shortcut gates (no failure seen,
 * none on the Wiki).
 */

const LOC = Object.freeze({
  CRATE: 3360, // cavefood1
  PIPE_BLOCKED: [35942, 35941], // upass_pipe8, upass_pipe7
  PIPE: 3237, // upass_pipe6, the unicorn room's pipe
  CELL_GATE: 3266, // cave_railings2
  SHORTCUT_GATE: 3268, // cave_railings5
  GATE_OPEN: 3269, // inact_cave_railings
  INVISWALL: 38848,
  MUD: 3216,
  CAVE: 3217,
  LEDGE: 3238, // upass_ledge
  BRIDGE: 3276, // walkway_upass_narrow_mid_top
  CAGE: 3267, // cave_railings3, the unicorn's cage
  SMASHED_CAGE: 3308, // unicorncage_destroyed_upass
  TUNNELS: [3218, 3219], // upass_unicorn_doorr/l
  WELL: 3305, // bloodwell_upass
  DOORS: [3220, 3221], // cavetempledoor2l/r
  OLD_CRATES: [356, 357, 358], // crate_old, crate2_old, crate3_old by the paladins
  ROCKPILE: 3307, // mudpile_upass "Rockpile", Climb, by the well's landing
  LAST_OUT: 3224, // upass_last_out "Cave", Enter
});

const SEQ = Object.freeze({
  PIPE_SQUEEZE: 749, // human_doublepipesqueeze
  DIG: 830, // human_dig
  SIDESTEP_IN: 752, // human_into_sidestep
  SIDESTEP_WALK: 754, // the walk paired with 752/758 (the capture's appearance block does not name it)
  SIDESTEP_OUT: 758, // human_outof_sidestep
  SIDESTEP_FALL: 3061, // agility_pyramid_sidestep_fall
  LOG_WALK: 762, // the log-balance walk paired with 764
  LOG_FALL: 764,
  PICKUP: 827, // human_pickupfloor
  LONGCRAWL: 2796, // human_longcrawl
});

/** Wiki: Gate (Underground Pass Shortcut), Thieving info level 50. */
const SHORTCUT_THIEVING = 50;

const TEXT = Object.freeze({
  ROCKPILE: "You climb over the rocks.",
  SHORTCUT_LEVEL: `You need a Thieving level of ${SHORTCUT_THIEVING} to pick this lock.`,
  CRATE_FOOD: "You search the crate and find some food.",
  CRATE_FULL: "You search the crate and find some food but you don't have enough room to take it.",
  CRATE_EMPTY: "You search the crate but find nothing of interest.",
  OLD_CRATE: "You search the crate but find nothing.",
  PIPE_BLOCKED: "The pipe is blocked and can't be used.",
  CRAWL: "You crawl through the pipe.",
  PICKLOCK: "You successfully pick the lock.",
  // Ours: a failed pick's words (the Wiki gives the chance and "You might need to try more than once", no line).
  PICKLOCK_FAIL: "You fail to pick the lock.",
  MUD: "You dig through the mud and find it's a filled in tunnel.",
  CAVE: "You climb up through the tunnel.",
  LEDGE_START: "You put your foot on the ledge and try to edge across...",
  LEDGE_MADE: "...you make it across safely.",
  LEDGE_FALL: "...but you fall into the rat pit.",
  BRIDGE_START: "You start to cross the rock bridge...",
  BRIDGE_MADE: "...and make it.",
  BRIDGE_FALL: "...and fall off it.",
  RAILING: "You find a broken piece of railing lying on the floor. You take it.",
  RAILING_FULL: "You find a broken piece of railing lying on the floor but you don't have enough room to take it.",
  CAGE_EMPTY: "You search the cage but find nothing.",
  BOULDER_HANDS: "It's too heavy to move with just my hands.",
  BOULDER_LEVER: "You use the railing as leverage to dislodge the boulder...",
  BOULDER_CRASH: "You hear a loud crash as the boulder reaches the bottom.",
  HORN: "You find a damaged horn amongst the remains. You take it.",
  HORN_FULL: "You find a damaged horn amongst the remains but you don't have enough room to take it.",
  REMAINS_EMPTY: "You search the cage remains but find nothing.",
  TUNNEL: "You pass through the tunnel.",
  THROW_HORN: "You throw the unicorn horn into the well. You hear a howl in the distance as you do.",
  THROW_BADGE: "You throw the coat of arms into the well. You hear a howl in the distance as you do.",
  CLICK: "You hear a click from the skull above the door.",
  DOOR_LOCKED: "The door is locked.",
  DOORS: "You pass through the doors...",
});

/** The well's verse, messagescroll2 (221) ms1-ms12 as the capture fills it (t3793). */
const WELL_SCROLL = 221;
const WELL_VERSE = [
  "", "",
  "While I sense the soft beating of a",
  "good heart I will not open.",
  "Feed me three crests of the blessed",
  "and the creature's remains,",
  "throw them to me as an offering...",
  "a gift of hatred, a token.",
  "Then finally rejoice as all goodness",
  "dies in my flames.",
  "", "",
];

const Y_UNICORN = 9605;
/** The unicorn room exists twice: before the boulder is pushed, and 25 tiles west after (t3278 teleport). */
const ROOM_SHIFT = 25;
const PIPE_EAST_START = [2419, Y_UNICORN];
const PIPE_ROOM_LANDING = 2412; // t3187: the pipe's far end in the room before the boulder
const MUD_LANDING = [2392, 9646]; // t2785
const MUD_LOC = [2393, 9650]; // the loose mud (3216)
const MUD_TILE = [2393, 9651]; // t2781: where the player digs from; also where the cave lets them out
const TUNNEL_NORTH = [2371, 9666]; // t3319
const LAIR_LANDING = [2173, 4725, 1]; // t3858
const PASS_DOOR_TILE = [2370, 9718]; // the old route data's door tile: the way back from the lair
const LEDGE_X = 2374;
const LEDGE_NORTH = [2375, 9644];
const LEDGE_SOUTH_Y = 9638;
/** The rat pit's rows beside the ledge (a fall lands at 2373,9642; t2862). */
const RAT_PIT_Y = [9640, 9644];
const FALL_DAMAGE = 5; // t2863 (ledge), t3014 and three more recorded bridge falls all hit 5
/** The stone bridges with their pit on the north side; the other five have it south (the map). Ours: no fall here is recorded. */
const NORTH_PIT_BRIDGES = Object.freeze([[2399, 9632], [2406, 9632]]);

/** The paladins' spawned multinpcs (varbit 9128-9130 hides them once their badge is in the well) and their visible ids. */
const PALADINS = [9210, 9211, 9212];
const PALADIN_VIS = [8987, 8988, 8989];

/** The Wiki's skilling success chance: (1 + floor(low * (99 - L) / 98 + high * (L - 1) / 98 + 0.5)) / 256. */
function chartChance(low, high, level) {
  const clamped = Math.max(1, Math.min(99, level));
  return Math.min(1, (1 + Math.floor((low * (99 - clamped)) / 98 + (high * (clamped - 1)) / 98 + 0.5)) / 256);
}

function createHandlers(api, common) {
  const { Location, GameObject, ObjectManager, MapObjects, Item, Skill } = api.core;
  const { STAGE, BIT, ITEM, SOUND, FADE } = common;

  const here = (player) => player.getLocation();
  const at = (player, [x, y]) => here(player).getX() === x && here(player).getY() === y;
  const addXp = (player, skill, amount) => player.getSkillManager().addExperiences(skill, amount);
  const level = (player, skill) => player.getSkillManager().getCurrentLevel(skill);
  /** A message box without "Click here to continue", as live shows it while a fade plays. */
  const holdBox = common.heldBox;
  /** The box a crossing ends with: busy and the fade stay until it closes (rsprox.com 8034ff95 t1731-1736, t1767-1774). */
  const endingBox = (player, text, then) => {
    common.fade(player, FADE.FROM_BLACK);
    common.mesbox(player, text, then, { busyUp: true, closed: common.closeFade });
  };
  const ownsAnywhere = (player, itemId) => common.has(player, itemId)
    || (player.getEquipment?.().getItems?.() ?? []).some((item) => item?.getId?.() === itemId)
    || (player.getBanks?.() ?? []).some((bank) => (bank?.getAmount?.(itemId) ?? 0) > 0);
  const runSteps = (player, steps, object, options = {}) =>
    common.runObstacle(player, steps, { object, busyVarbit: true, keepAnimation: true, ...options });
  /** A scene under a held box that ends with a box, which takes busy over from it. */
  const runToBox = (player, steps, options = {}) =>
    runSteps(player, steps, undefined, { busyVarbit: false, toBox: true, scene: true, ...options });

  // ---- crate ------------------------------------------------------------------------------
  /** t2415: the food is taken once (Wiki: Crate), as two salmon and two meat pies in an objectbox_double. */
  function searchCrate(player) {
    if (common.hasBit(player, BIT.CRATE_FOOD)) return common.message(player, TEXT.CRATE_EMPTY);
    if (common.freeSlots(player) < 4) return common.doubleBox(player, [ITEM.SALMON, ITEM.MEAT_PIE], TEXT.CRATE_FULL);
    common.setBit(player, BIT.CRATE_FOOD);
    const inventory = player.getInventory();
    for (const id of [ITEM.SALMON, ITEM.SALMON, ITEM.MEAT_PIE, ITEM.MEAT_PIE]) inventory.add(new Item(id, 1));
    common.doubleBox(player, [ITEM.SALMON, ITEM.MEAT_PIE], TEXT.CRATE_FOOD);
  }

  // ---- the unicorn room's pipe ---------------------------------------------------------------
  /**
   * t3176-3189 from the Koftik side: a squeeze 3 tiles into the pipe under a fade, the line and a
   * teleport to its far side on the fourth tick, the second squeeze out, the fade back and 3 Agility XP
   * (Wiki: Pipe, which also says it works both ways). After the boulder the pipe opens on the room's
   * second copy.
   */
  function crawlPipe(player, location) {
    let start, landing;
    if (location.x === 2417) {
      start = PIPE_EAST_START;
      landing = [common.stage(player) >= STAGE.BOULDER ? PIPE_ROOM_LANDING - ROOM_SHIFT : PIPE_ROOM_LANDING, Y_UNICORN];
    } else {
      start = [location.x - 1, Y_UNICORN];
      landing = PIPE_EAST_START;
    }
    const step = landing[0] < start[0] ? -1 : 1;
    const dir = step < 0 ? "west" : "east";
    const squeeze = (to, ticks) => ({ move: to, speed: [30, 96], dir, anim: SEQ.PIPE_SQUEEZE, delay: 30, ticks });
    runSteps(player, [
      at(player, start) ? null : { walk: [start], arrive: true },
      squeeze([start[0] + 3 * step, Y_UNICORN], 0),
      { fade: "out" },
      { wait: 3 },
      { msg: TEXT.CRAWL },
      { tele: [landing[0] - 3 * step, Y_UNICORN] },
      { sound: SOUND.squeeze_in },
      { wait: 1 },
      squeeze(landing, 3),
      { sound: SOUND.squeeze_in },
      { fade: "in" },
      { run: () => addXp(player, Skill.AGILITY, 3) },
      { wait: 2 },
    ]);
  }

  // ---- gates ------------------------------------------------------------------------------
  /** The tile across a wall loc: rotation 0 west, 1 north, 2 east, 3 south. */
  function across(x, y, rotation) {
    return [[x - 1, y], [x, y + 1], [x + 1, y], [x, y - 1]][rotation & 3];
  }

  /**
   * t2489 (cell gate) and t2966 (shortcut gate): the line and lockeddoor, then a tick later an invisible
   * wall on the gate's tile and the open gate drawn across it, the door sounds, 3 Thieving XP and the
   * step through; two ticks after that the gate is back. Wiki (Gate (Underground Pass, slave)): the cell lock
   * is on the Thieving chart low 128, high 400 (0.50 at 1, certain from 47), and "You might need to try more than
   * once" (Underground Pass (dungeon)); a failure is the line and lockeddoor alone. The shortcut gate
   * "require[s] 50 Thieving to successfully unlock" (Wiki: Gate (Underground Pass Shortcut)) and has no chart.
   */
  function picklock(player, object, location) {
    if (object.getId() === LOC.SHORTCUT_GATE && player.getSkillManager().getCurrentLevel(Skill.THIEVING) < SHORTCUT_THIEVING) {
      // Ours: the refusal's words (the older plugin's; no capture or Wiki text), before any loc change.
      return common.message(player, TEXT.SHORTCUT_LEVEL);
    }
    if (object.getId() === LOC.CELL_GATE && Math.random() >= chartChance(128, 400, level(player, Skill.THIEVING))) {
      return runSteps(player, [{ msg: TEXT.PICKLOCK_FAIL }, { sound: SOUND.lockeddoor }, { wait: 1 }], object);
    }
    const rotation = object.getFace?.() ?? 0;
    const type = object.getType?.() ?? 0;
    const gateTile = [location.x, location.y];
    const otherTile = across(location.x, location.y, rotation);
    const destination = at(player, gateTile) ? otherTile : gateTile;
    const z = location.z ?? 0;
    const openGate = new GameObject(LOC.GATE_OPEN, new Location(otherTile[0], otherTile[1], z), type, (rotation + 1) & 3, null);
    const run = runSteps(player, [
      { msg: TEXT.PICKLOCK },
      { sound: SOUND.lockeddoor },
      { wait: 1 },
      { run: () => {
        // Ours: a boost gone since the click leaves the shortcut's gate shut.
        if (object.getId() === LOC.SHORTCUT_GATE && level(player, Skill.THIEVING) < SHORTCUT_THIEVING) {
          common.message(player, TEXT.SHORTCUT_LEVEL);
          return run.finish(false);
        }
        // On the world's clock: the gate is everyone's, so a logout mid-step must not leave it open.
        common.worldLater(2, () => {
          ObjectManager.deregister(openGate, true);
          ObjectManager.register(new GameObject(object.getId(), new Location(location.x, location.y, z), type, rotation, null), true);
        });
        ObjectManager.register(new GameObject(LOC.INVISWALL, new Location(location.x, location.y, z), type, rotation, null), true);
        ObjectManager.register(openGate, true);
        addXp(player, Skill.THIEVING, 3);
      } },
      { sound: SOUND.door_open },
      { sound: SOUND.grate_close, delay: 50 },
      { walk: [destination], arrive: true },
    ], object);
  }

  // ---- mud and cave -------------------------------------------------------------------------
  /** t2781: a spade on the loose mud digs (human_dig), the mud goes, the line and the drop into the cave, the mud back. */
  function digMud(player, object, location) {
    const z = location.z ?? 0;
    const rotation = object.getFace?.() ?? 1;
    const type = object.getType?.() ?? 10;
    runSteps(player, [
      { anim: SEQ.DIG },
      { wait: 1 },
      { run: () => {
        ObjectManager.deregister(object, true);
        common.worldLater(3, () => ObjectManager.register(new GameObject(LOC.MUD, new Location(location.x, location.y, z), type, rotation, null), true));
      } },
      { wait: 2 },
      { msg: TEXT.MUD },
      { tele: MUD_LANDING },
    ]);
  }

  /**
   * Ours throughout (no capture, no Wiki text): the older plugin's landings for the rockpile by the well's landing
   * (2423,9660 <-> 2420,9667) and the cave out (to 2428,9607), and the rockslides' line for the rockpile.
   */
  const ROCKPILE_SOUTH = [2423, 9660];
  const ROCKPILE_NORTH = [2420, 9667];
  const LAST_OUT_LANDING = [2428, 9607];
  function climbRockpile(player) {
    common.message(player, TEXT.ROCKPILE);
    common.moveTo(player, player.getLocation().getY() < 9664 ? ROCKPILE_NORTH : ROCKPILE_SOUTH);
  }
  const enterLastOut = (player) => common.moveTo(player, LAST_OUT_LANDING);

  /** Wiki transcript: the way back up is a line and the mud's tile (no capture). */
  function climbCave(player) {
    common.message(player, TEXT.CAVE);
    common.moveTo(player, MUD_TILE);
  }

  // ---- the ledge over the rat pit -------------------------------------------------------------
  /**
   * t2914 (made it) and t2860 (fell): the sidestep onto the ledge, a tile a tick with balancing_ledge,
   * the sidestep off with the line. A fall comes on the second tile: the line, a slide into the pit
   * (agility_pyramid_sidestep_fall, stumble_loop) and next tick a hit of 5 with fall_land. Wiki: the
   * chance is the Agility chart 200-260, no XP.
   */
  function crossLedge(player) {
    // From the rat pit below it the ledge is out of reach: a fall means the cell and the mud again (Wiki: Ledge
    // (Underground Pass)). Ours: the engine's unreachable line.
    const p = here(player);
    if (p.getX() <= LEDGE_X - 1 && p.getY() >= RAT_PIT_Y[0] && p.getY() <= RAT_PIT_Y[1]) {
      return common.message(player, "I can't reach that!");
    }
    const south = here(player).getY() > LEDGE_SOUTH_Y + 2;
    const path = [];
    if (south) {
      for (let y = LEDGE_NORTH[1] - 1; y >= LEDGE_SOUTH_Y; y--) path.push([LEDGE_X, y]);
    } else {
      for (let y = LEDGE_SOUTH_Y + 1; y <= LEDGE_NORTH[1] - 1; y++) path.push([LEDGE_X, y]);
      path.push(LEDGE_NORTH);
    }
    const start = south ? LEDGE_NORTH : [LEDGE_X, LEDGE_SOUTH_Y];
    const fall = Math.random() >= chartChance(200, 260, level(player, Skill.AGILITY));
    const steps = [
      at(player, start) ? null : { walk: [start], arrive: true },
      { msg: TEXT.LEDGE_START },
      { anim: SEQ.SIDESTEP_IN },
      { render: SEQ.SIDESTEP_WALK },
      { walk: path.slice(0, 1) },
      { sound: SOUND.balancing_ledge, loops: 2, delay: 10 },
    ];
    if (fall) {
      const [x, y] = path[1];
      steps.push(
        { walk: [path[1]] },
        { msg: TEXT.LEDGE_FALL },
        { render: null },
        { sound: SOUND.stumble_loop, loops: 10 },
        { move: [x - 1, y], speed: [18, 30], dir: "south", anim: SEQ.SIDESTEP_FALL, ticks: 1 },
        { anim: -1 },
        { run: () => common.hurt(player, FALL_DAMAGE) },
        { sound: SOUND.fall_land },
      );
    } else {
      steps.push(
        { walk: path.slice(1, 3) },
        { sound: SOUND.balancing_ledge, loops: 2, delay: 20 },
        { walk: path.slice(3) },
        { msg: TEXT.LEDGE_MADE },
        { render: null },
        { anim: SEQ.SIDESTEP_OUT, delay: 20 },
        { sound: SOUND.balancing_ledge },
      );
    }
    common.runObstacle(player, steps, { busyVarbit: true, keepAnimation: true, agility: true });
  }

  // ---- stone bridges -------------------------------------------------------------------------
  /**
   * t2994: the first line, log_balance and a step onto the bridge; next tick "...and make it." and the step off. Wiki: the
   * chance is the Agility chart 160-300, no XP. A fall (rsprox.com bc569379 t3575-3581, t3638-3644; 8085242c t1795-1801):
   * next tick its line and the stumble, then the slide off the side, a step down into the pit, and the hit three ticks on.
   */
  function crossBridge(player, location) {
    const { x, y } = location;
    const px = here(player).getX(), py = here(player).getY();
    const alongX = Math.abs(px - x) >= Math.abs(py - y);
    const far = alongX ? [x + Math.sign(x - px || 1), y] : [x, y + Math.sign(y - py || 1)];
    const falls = Math.random() >= chartChance(160, 300, level(player, Skill.AGILITY));
    const side = NORTH_PIT_BRIDGES.some(([bx, by]) => bx === x && by === y) ? 1 : -1;
    common.runObstacle(player, [
      { msg: TEXT.BRIDGE_START },
      { render: SEQ.LOG_WALK },
      { sound: SOUND.log_balance, loops: 2 },
      { walk: [[x, y]] },
      ...(falls ? [
        { msg: TEXT.BRIDGE_FALL },
        { anim: SEQ.LOG_FALL, delay: 10 },
        { sound: SOUND.stumble_loop, loops: 5, delay: 10 },
        { wait: 1 },
        { render: null },
        { move: [x, y + side], speed: [30, 45], dir: side > 0 ? "north" : "south", ticks: 0 },
        { tele: [x, y + side], preserveForceMovement: true },
        { wait: 1 },
        { run: () => player.setForceMovement(null) },
        { anim: -1 },
        { sound: SOUND.fall_land },
        { walk: [[x, y + 2 * side]] },
        { wait: 2 },
        { run: () => common.hurt(player, FALL_DAMAGE) },
      ] : [
        { msg: TEXT.BRIDGE_MADE },
        { walk: [far], arrive: true },
        { render: null },
      ]),
    ], { busyVarbit: true, agility: true });
  }

  // ---- unicorn room --------------------------------------------------------------------------
  /** t3239: the railing in an objectbox; Wiki transcript for a full pack and an owned railing (the bank counts). */
  function searchCage(player) {
    if (ownsAnywhere(player, ITEM.RAILING)) return common.message(player, TEXT.CAGE_EMPTY);
    if (common.freeSlots(player) < 1) return common.itemBox(player, ITEM.RAILING, TEXT.RAILING_FULL);
    player.getInventory().add(new Item(ITEM.RAILING, 1));
    common.itemBox(player, ITEM.RAILING, TEXT.RAILING);
  }

  /** t3297: the horn in an objectbox; Wiki transcript for a full pack and a held horn. */
  function searchRemains(player) {
    if (common.has(player, ITEM.UNICORN_HORN) || common.hasBit(player, BIT.CAVE_UNICORN)) {
      return common.message(player, TEXT.REMAINS_EMPTY);
    }
    if (common.freeSlots(player) < 1) return common.itemBox(player, ITEM.UNICORN_HORN, TEXT.HORN_FULL);
    player.getInventory().add(new Item(ITEM.UNICORN_HORN, 1));
    common.itemBox(player, ITEM.UNICORN_HORN, TEXT.HORN);
  }

  /**
   * t3272-3286: the railing levers the boulder off (human_pickupfloor, a held message box), the boulder
   * rolls a tile north a tick for four ticks with rumbling, the fade, then stage 5 (Koftik in the maze
   * hidden, the temple one shown), the player in the room's second copy and smash_machine; two ticks on
   * the crash line and the fade back, closed with the box. Wiki transcript: no railing, the player's
   * line. The world's boulder goes back to its tile once the pusher has left.
   */
  function pushBoulder(player, npc) {
    if (!common.has(player, ITEM.RAILING)) return common.chain(player, [{ player: TEXT.BOULDER_HANDS }]);
    if (common.stage(player) !== STAGE.WELL || npc?.getAttribute?.("upass.rolling")) return;
    const home = npc?.getLocation?.()?.clone?.();
    npc?.setAttribute?.("upass.rolling", true);
    const roll = (dy) => npc && home && npc.moveTo(new Location(home.getX(), home.getY() + dy, home.getZ()));
    holdBox(player, TEXT.BOULDER_LEVER);
    const pushed = () => {
      if (common.stage(player) !== STAGE.WELL) return;
      common.advance(player, STAGE.BOULDER);
      common.koftik(player, { maze: 1, temple: 0 });
      const tile = here(player);
      common.moveTo(player, [tile.getX() - ROOM_SHIFT, tile.getY(), tile.getZ()]);
    };
    // The boulder is the world's: home again however the push ends (a logout or teleport mid-roll); a logout
    // (completed by the runner's fast-forward) lands the player in the second room as the push does.
    const settle = (completed) => {
      if (npc && home) npc.moveTo(home);
      npc?.setAttribute?.("upass.rolling", false);
      if (completed && player.isLoggingOut?.()) pushed();
    };
    runToBox(player, [
      { anim: SEQ.PICKUP },
      { wait: 1 },
      { run: () => roll(1) },
      { sound: SOUND.rumbling, loops: 4 },
      { wait: 1 },
      { run: () => roll(2) },
      { run: () => common.fade(player, FADE.TO_BLACK) },
      { wait: 1 },
      { run: () => roll(3) },
      { wait: 1 },
      { run: () => roll(4) },
      { wait: 1 },
      { run: () => {
        pushed();
        common.sound(player, SOUND.smash_machine);
        if (npc && home) npc.moveTo(home);
        npc?.setAttribute?.("upass.rolling", false);
      } },
      { wait: 2 },
      { run: () => endingBox(player, TEXT.BOULDER_CRASH) },
    ], { onFinish: settle });
  }

  /**
   * t3317: the tunnel out of the unicorn room, a held box with the crawl and the fade, two ticks on the
   * far side, then the box again with its continue and the fade back (both closed by the continue). The
   * way back lands on the room the player's stage has (the old route's tiles).
   */
  function passTunnel(player, location) {
    let landing;
    if (location.y > 9650) landing = common.stage(player) >= STAGE.BOULDER ? [2375, 9610] : [2400, 9610];
    else landing = TUNNEL_NORTH;
    holdBox(player, TEXT.TUNNEL);
    common.fade(player, FADE.TO_BLACK);
    runToBox(player, [
      { anim: SEQ.LONGCRAWL },
      { sound: SOUND.climbing_loop, loops: 3, delay: 4 },
      { wait: 2 },
      { tele: landing },
      { anim: -1 },
      { wait: 1 },
      { run: () => endingBox(player, TEXT.TUNNEL) },
    ]);
  }

  // ---- paladins ------------------------------------------------------------------------------
  /**
   * Wiki (Sir Carl, Sir Harry, Sir Jerro): during the quest a paladin's first kill drops only his badge
   * (the capture's three kills, t3520-3712, put just the badge on the ground); killed again with the
   * badge in the pack he drops his table, never a second badge. His badge in the well hides him for good
   * (varbits 9128-9130).
   */
  function paladinDrops(event) {
    const { player, npc, npcId, drops } = event;
    let index = PALADINS.indexOf(npcId);
    if (index < 0) index = PALADIN_VIS.indexOf(npcId);
    if (index < 0 || !player) return;
    const badge = ITEM.BADGES[index];
    const questing = common.stage(player) >= STAGE.WELL && common.stage(player) < STAGE.LAIR;
    drops.length = 0;
    if (questing && !common.hasBit(player, BIT.BADGE[index]) && !common.has(player, badge)) {
      drops.push({ itemId: badge, amount: 1 });
      return;
    }
    api.emitCustomEvent("npc-drops:roll-table", { player, npc, npcId: PALADIN_VIS[index], drops,
      entryFilter: (entry) => entry.item_id !== badge });
  }

  // ---- the blood well --------------------------------------------------------------------------
  /** t3793: the verse on messagescroll2, and upass_read_well. */
  function searchWell(player) {
    common.setBit(player, BIT.READ_WELL);
    const sender = player.getPacketSender();
    WELL_VERSE.forEach((line, index) => sender.sendString(line, (WELL_SCROLL << 16) | (index + 2)));
    sender.sendInterface(WELL_SCROLL);
  }

  const wellOpen = (player) => common.hasBit(player, BIT.CAVE_UNICORN) && common.badgesThrown(player) === 3;

  /**
   * t3798-3850: each offering's varbit, an objectbox of it with wolf_death; after the fourth, on its
   * continue, the click from the skull (locked) in a message box.
   */
  function offer(player, itemId, clicked) {
    const badge = ITEM.BADGES.indexOf(itemId);
    const bit = badge >= 0 ? BIT.BADGE[badge] : BIT.CAVE_UNICORN;
    if (!common.takeFrom(player, common.slotOf(player, itemId, clicked), itemId)) return;
    common.setBit(player, bit);
    common.sound(player, SOUND.wolf_death);
    const then = wellOpen(player) ? (p) => {
      common.sound(p, SOUND.locked);
      common.mesbox(p, TEXT.CLICK);
    } : undefined;
    common.itemBox(player, itemId, badge >= 0 ? TEXT.THROW_BADGE : TEXT.THROW_HORN, then);
  }

  // ---- the temple doors ------------------------------------------------------------------------
  /**
   * t3756: locked until the well has all four; t3856-3863: a held box and the fade, two ticks on
   * stage 6, scrape and the lair, a tick later the box with its continue and the fade back. Koftik
   * speaks as that is continued (t3862; rsprox.com 8034ff95 t2107-2108), which the Talk unit hears as
   * "underground-pass:entered-lair".
   * The lair side's doors take the player back to the pass door's tile (old route data).
   */
  function openDoors(player, location) {
    if ((location.z ?? 0) === 1) {
      holdBox(player, TEXT.DOORS);
      common.fade(player, FADE.TO_BLACK);
      runToBox(player, [
        { wait: 2 },
        { sound: SOUND.scrape },
        { tele: [PASS_DOOR_TILE[0], PASS_DOOR_TILE[1], 0] },
        { wait: 1 },
        { run: () => endingBox(player, TEXT.DOORS) },
      ]);
      return;
    }
    if (common.stage(player) < STAGE.LAIR && !wellOpen(player)) return common.message(player, TEXT.DOOR_LOCKED);
    const first = common.stage(player) < STAGE.LAIR;
    holdBox(player, TEXT.DOORS);
    common.fade(player, FADE.TO_BLACK);
    runToBox(player, [
      { wait: 2 },
      { run: () => common.advance(player, STAGE.LAIR) },
      { sound: SOUND.scrape },
      { tele: LAIR_LANDING },
      { wait: 1 },
      { run: () => {
        endingBox(player, TEXT.DOORS, () => api.emitCustomEvent("underground-pass:entered-lair", { player, first }));
      } },
    ], { onFinish: (completed) => { if (completed && common.stage(player) < STAGE.LAIR) common.advance(player, STAGE.LAIR); } });
  }

  const inPaladinCamp = (location) => location && location.x >= 2400 && location.x <= 2440
    && location.y >= 9700 && location.y <= 9735 && (location.z ?? 0) === 0;

  // ---- hooks -----------------------------------------------------------------------------------
  const CLICK_IDS = new Set([LOC.CRATE, ...LOC.PIPE_BLOCKED, LOC.PIPE, LOC.CELL_GATE, LOC.SHORTCUT_GATE, LOC.CAVE,
    LOC.LEDGE, LOC.BRIDGE, LOC.CAGE, LOC.SMASHED_CAGE, ...LOC.TUNNELS, LOC.WELL, ...LOC.DOORS, LOC.ROCKPILE, LOC.LAST_OUT]);

  // Ahead of the generic hooks: plain "Door"/"Gate"/"Crate" handlers elsewhere would claim these first.
  function beforeObjectInteraction(event) {
    const { objectId, player, object } = event;
    // t3686-3699: the paladins' camp crates (x 2410-2430, y 9700-9730) answer every search alike.
    if (LOC.OLD_CRATES.includes(objectId) && player && inPaladinCamp(event.location)) {
      event.handled = true;
      return common.message(player, TEXT.OLD_CRATE);
    }
    if (!CLICK_IDS.has(objectId) || !player) return;
    const option = String(event.option ?? "").toLowerCase();
    if (option === "examine") return;
    const location = event.location ?? { x: object.getLocation().getX(), y: object.getLocation().getY(), z: object.getLocation().getZ() };
    event.handled = true;
    switch (objectId) {
      case LOC.CRATE: return searchCrate(player);
      case LOC.PIPE: return crawlPipe(player, location);
      case LOC.CELL_GATE: case LOC.SHORTCUT_GATE: return picklock(player, object, location);
      case LOC.CAVE: return climbCave(player);
      case LOC.LEDGE: return crossLedge(player);
      case LOC.BRIDGE: return crossBridge(player, location);
      case LOC.CAGE: return searchCage(player);
      case LOC.SMASHED_CAGE: return searchRemains(player);
      case LOC.WELL: return searchWell(player);
      case LOC.ROCKPILE: return climbRockpile(player);
      case LOC.LAST_OUT: return enterLastOut(player);
      default:
        if (LOC.PIPE_BLOCKED.includes(objectId)) return common.mesbox(player, TEXT.PIPE_BLOCKED);
        if (LOC.TUNNELS.includes(objectId)) return passTunnel(player, location);
        if (LOC.DOORS.includes(objectId)) return openDoors(player, location);
    }
    event.handled = false;
  }

  /**
   * The spade's Dig beside the loose mud digs it as using the spade on it does. Wiki (Underground Pass (dungeon)):
   * "Use your spade on the mud pile, or dig next to it". Next to it: within a tile, on its plane.
   */
  function itemAction(event) {
    if (event.itemId !== ITEM.SPADE || String(event.option ?? "").toLowerCase() !== "dig") return undefined;
    const { player } = event;
    const p = here(player);
    const [mx, my] = MUD_LOC;
    if (p.getZ() !== 0 || Math.abs(p.getX() - mx) > 1 || Math.abs(p.getY() - my) > 1) return undefined;
    const mud = MapObjects.get(LOC.MUD, new Location(mx, my, 0), null);
    if (!mud) return undefined;
    event.handled = true;
    digMud(player, mud, { x: mx, y: my, z: 0 });
    return true;
  }

  function itemOnObject(event) {
    const { player, objectId, itemId, object } = event;
    if (objectId === LOC.MUD && itemId === ITEM.SPADE) {
      event.handled = true;
      digMud(player, object, event.location);
    } else if (objectId === LOC.WELL && (itemId === ITEM.UNICORN_HORN || ITEM.BADGES.includes(itemId))) {
      event.handled = true;
      offer(player, itemId, event.itemSlot);
    }
  }

  function npcInteraction(event) {
    if (event.npcId !== common.NPC.BOULDER || !event.player || event.clickType !== 1) return;
    event.handled = true;
    pushBoulder(event.player, event.npc);
  }

  // Quest Helper's step uses the railing on the boulder; the Wiki transcript has one "with a railing piece" push.
  function itemOnNpc(event) {
    const npcId = event.npcId ?? event.target?.getId?.() ?? event.npc?.getId?.();
    if (npcId !== common.NPC.BOULDER || event.itemId !== ITEM.RAILING || !event.player
      || common.stage(event.player) !== STAGE.WELL) return;
    event.handled = true;
    pushBoulder(event.player, event.npc ?? event.target);
  }
  return {
    beforeObjectInteraction, itemAction, itemOnObject, npcInteraction, itemOnNpc,
    paladinDrops,
  };
}

function register(api, common) {
  const handlers = createHandlers(api, common);
  api.onBeforeObjectInteraction(handlers.beforeObjectInteraction);
  api.onItemAction(handlers.itemAction);
  api.onItemOnObject(handlers.itemOnObject);
  api.onNpcInteraction(handlers.npcInteraction);
  api.onItemOnNpc(handlers.itemOnNpc);
  api.onCustomEvent("npc-drops:roll", handlers.paladinDrops);
}

module.exports = { register, LOC, TEXT, chartChance };
