const { actionExperience } = require("./SkillActions");
const { LAST_SLIDE_ATTRIBUTE } = require("./agility/Constants.Agility");
const ObstacleRunner = require("./agility/ObstacleRunner.Agility");
const MithGrapple = require("./agility/MithGrapple.Agility");
const { COURSES } = require("./agility/courses/Courses.Agility");
const Pyramid = require("./agility/courses/AgilityPyramid.Agility");
const { SHORTCUTS } = require("./agility/shortcuts/Shortcuts.Agility");
const { LAPS_ATTRIBUTE: ARENA_LAPS_ATTRIBUTE } = require("../minigames/brimhavenagilityarena/Shared.BrimhavenAgilityArena");
const KaruulmPipe = require("./agility/shortcuts/KaruulmPipe.Agility");
const MeiyerditchCave = require("./agility/shortcuts/MeiyerditchCave.Agility");

/** Attribute holding { course, index } for the lap in progress. */
const PROGRESS_ATTRIBUTE = "agility.progress";
/** Persisted { [courseKey]: laps } map. */
const LAPS_ATTRIBUTE = "agility.laps";
/**
 * Persisted: the lap count chat message is off (Grace's Toggle Counter). Laps are still
 * counted (OSRS Wiki, Grace).
 */
const LAP_COUNTER_OFF_ATTRIBUTE = "agility.lap-counter-off";
/** Run energy (percent) a rooftop obstacle restores, and the fraction carried to the next one. */
const ROOFTOP_ENERGY_RESTORE = 1.5;
const ROOFTOP_ENERGY_CARRY_ATTRIBUTE = "agility.energy-carry";

/**
 * Marks of grace (Wiki: Mark of Grace, "Spawning mechanics"). Completing a lap rolls for a mark
 * once the player's cooldown since their last mark has run out: 3 minutes, counted in whole
 * clock minutes and kept across logouts. The roll is a course's `marks.chance`, else 2/6, cut to
 * a fifth when the player's unboosted Agility is 20+ over the course (unless the course sets
 * `overlevelPenalty: false`). A failed roll can be rerolled at `marks.rerolls`' chance, and
 * `marks.shortCooldown` can make the next cooldown 2 minutes, each for a completed diary tier.
 * A mark is the player's own and lasts 10 minutes on the floor, not counting time logged out.
 */
const MARK_COOLDOWN_ATTRIBUTE = "agility:mark-cooldown-minute";
const MARK_LAP_CHANCE = 2 / 6;
const MARK_OVERLEVELLED_MULTIPLIER = 0.2;
const MARK_OVERLEVEL_THRESHOLD = 20;
const MARK_COOLDOWN_MINUTES = 3;
const MARK_SHORT_COOLDOWN_MINUTES = 2;
const MARK_DESPAWN_TICKS = 1000;
const MINUTE_MS = 60_000;
const YANILLE_GRAPPLE_CROSSINGS = [
  { object: [2556, 3074, 0], start: [2556, 3075, 0], landing: [2556, 3073, 1] }, // rsprox 358, 4001
  { object: [2556, 3073, 0], start: [2556, 3072, 0], landing: [2556, 3074, 1] }, // rsprox 358
];

/**
 * The Agility course helper (rsprox captures). A lap's first obstacle sets
 * `helper_agility_highlighted_course` to the course's `helper` id (enum 3507) as it starts, which
 * highlights the course, and runs `helper_agility_start_lap` with the clock when it ends. Every
 * course obstacle runs `helper_agility_add_xp` with the XP it gave, in tenths. The last one clears
 * the varbit and runs `helper_agility_end_lap` with the clock and the extra laps counted.
 */
const HIGHLIGHTED_COURSE_VARBIT = 13140;
const START_LAP_SCRIPT = 5173;
const END_LAP_SCRIPT = 5174;
/** The loot tracker's category for an Agility course (rsprox: every rooftop lap's script 7197). */
const LOOT_TRACKER_CATEGORY = 5;
const ADD_XP_SCRIPT = 5175;
/** The lap clock counts game ticks; the client only reads differences. From 2024 so it fits an int. */
const LAP_CLOCK_EPOCH_MS = Date.UTC(2024, 0, 1);
const TICK_MS = 600;

/** objectId -> obstacle entries; entries with `at` only match that object tile. */
const OBSTACLES_BY_OBJECT = new Map();
/** npcId -> the course obstacle done on that NPC (Werewolf's stick hand-in). */
const OBSTACLES_BY_NPC = new Map();
/** "x,y,z" -> the course obstacle played by stepping onto that tile (the Agility Pyramid's stone blocks). */
const OBSTACLES_BY_TILE = new Map();
/** player -> the tile key they last stepped onto inside a tile obstacle's area. */
const lastTileStepped = new WeakMap();
/** The clock reading when the player's current lap began (its first obstacle done), by course: "agility:lap" `ticks`. */
const lapStarts = new WeakMap();
/** player -> the shortcuts' `breather`s -> the world tick from which each shortcut can be used again. */
const breathers = new WeakMap();
const logoutObstacleCompletions = new WeakSet();
/**
 * A shortcut that refuses at the click (`refusalTiming: "click"`): live answers a player below its level
 * from where they are once the loc is in reach, an approach op (rsprox_transcripts/227/910250.txt tick 12768:
 * the Fremennik Slayer Dungeon strange floor from 6 tiles, the player idle). The click's route sets the
 * approach range and remembers the entry here, so that op only ever refuses: a player who meanwhile has
 * the level is not sent across from tiles away.
 */
const CLICK_REFUSAL_RANGE = 10;
const clickRefusals = new WeakMap();

let pluginApi;
let core;
let ItemOnGroundManager;

function indexObstacle(obstacle) {
  if (obstacle.npc != null) {
    OBSTACLES_BY_NPC.set(obstacle.npc, obstacle);
    return;
  }
  if (obstacle.tiles) {
    for (const [x, y, z] of obstacle.tiles) {
      OBSTACLES_BY_TILE.set(tileKey(x, y, z), obstacle);
    }
    return;
  }
  const objects = Array.isArray(obstacle.object) ? obstacle.object : [obstacle.object];
  for (const objectId of objects) {
    if (!Number.isInteger(objectId)) {
      throw new Error(`Agility obstacle "${obstacle.course?.name ?? "shortcut"}" has an invalid object id`);
    }
    const entries = OBSTACLES_BY_OBJECT.get(objectId) ?? [];
    entries.push(obstacle);
    OBSTACLES_BY_OBJECT.set(objectId, entries);
  }
}

function buildIndex() {
  for (const course of COURSES) {
    const obstacleXp = new Map();
    for (const obstacle of course.obstacles) {
      obstacle.course = course;
      if (obstacle.index != null) {
        // XP that depends on the player (the Agility Pyramid's doorway) is all lap, no bonus.
        const xp = typeof obstacle.xp === "number" ? obstacle.xp : 0;
        obstacleXp.set(obstacle.index, Math.max(obstacleXp.get(obstacle.index) ?? 0, xp));
      }
      indexObstacle(obstacle);
    }
    course.finalIndex = Math.max(...obstacleXp.keys());
    course.obstacleXp = obstacleXp;
  }
  for (const course of COURSES) {
    // The lap bonus tops a full lap up to the course's published lap experience. A course that
    // shares its first obstacles with another counts those too, once.
    const shared = course.sharesWith ? COURSES.find((other) => other.key === course.sharesWith.course) : null;
    const sharedXp = shared ? [...shared.obstacleXp].filter(([index]) => index <= course.sharesWith.through) : [];
    const lapTotal = [...course.obstacleXp.values(), ...sharedXp.map(([, xp]) => xp)].reduce((sum, xp) => sum + xp, 0);
    course.lapBonus = Math.max(0, Math.round((course.lapXp - lapTotal) * 10) / 10);
  }
  for (const shortcut of SHORTCUTS) {
    indexObstacle(shortcut);
  }
}

/**
 * The obstacle on that tile. An object in more than one course (a shared start or finish) is the
 * entry that continues the player's lap, else the first.
 */
function findObstacle(objectId, location, player = null) {
  const entries = OBSTACLES_BY_OBJECT.get(objectId);
  if (!entries || !location) return null;
  const here = entries.filter((entry) => !entry.at || (
    entry.at[0] === location.x && entry.at[1] === location.y && (entry.at[2] ?? location.z) === location.z
  ));
  if (here.length > 1 && player) {
    const progress = player.getAttribute(PROGRESS_ATTRIBUTE);
    const continuing = here.find((entry) => entry.course && continuesLap(progress, entry));
    if (continuing) return continuing;
  }
  return here[0] ?? null;
}

/**
 * Whether `obstacle` is the next one of the lap in `progress`: the same course, or a course that
 * shares its first obstacles (`sharesWith: { course, through }`) with the one the lap began on.
 * A course whose floors repeat its obstacles in another order (`anyOrder`, the Agility Pyramid)
 * only needs the lap to have begun.
 */
function continuesLap(progress, obstacle) {
  const course = obstacle.course;
  if (progress && course?.anyOrder && progress.course === course.key) return true;
  if (!progress || progress.index !== obstacle.index - 1) return false;
  if (progress.course === course.key) return true;
  return course.sharesWith?.course === progress.course && progress.index <= course.sharesWith.through;
}

function tileKey(x, y, z) {
  return `${x},${y},${z}`;
}

function objectContext(player, object) {
  const location = object.getLocation();
  const playerLocation = player.getLocation();
  const face = object.getFace?.() ?? 0;
  const definition = object.getDefinition?.();
  const [width, length] = [definition?.getSizeX?.() ?? 1, definition?.getSizeY?.() ?? 1];
  return {
    player,
    object,
    core,
    api: pluginApi,
    obj: {
      x: location.getX(), y: location.getY(), z: location.getZ(),
      face, type: object.getType?.() ?? 10, id: object.getId(),
      // The footprint on the map: a quarter turn swaps the definition's sizes.
      sizeX: face % 2 === 1 ? length : width,
      sizeY: face % 2 === 1 ? width : length,
    },
    pos: { x: playerLocation.getX(), y: playerLocation.getY(), z: playerLocation.getZ() },
  };
}

/** A tile obstacle's context: `obj` is the tile stepped on, facing the obstacle's `face`. */
function tileContext(player, obstacle) {
  const location = player.getLocation();
  const pos = { x: location.getX(), y: location.getY(), z: location.getZ() };
  return { player, object: null, core, api: pluginApi, obj: { ...pos, face: obstacle.face ?? 0, type: -1, id: -1 }, pos };
}

function resolve(value, context) {
  return typeof value === "function" ? value(context) : value;
}

/** The configured action's cache slot, or the first click for ordinary shortcuts. */
function interactionClickType(obstacle, definition) {
  if (!obstacle.option) return 1;
  const actions = definition?.getActions?.() ?? definition?.getInteractions?.();
  if (!Array.isArray(actions)) return null;
  const index = actions.indexOf(obstacle.option);
  return index < 0 ? null : index + 1;
}

/** Register option-specific shortcuts by the cache's exact object name and action. */
function registerOptionInteractions(api) {
  const handlersByName = new Map();
  for (const [objectId, obstacles] of OBSTACLES_BY_OBJECT) {
    const name = core.CacheDefinitions.getObject(objectId)?.name;
    for (const obstacle of obstacles) {
      if (!obstacle.option || !name || name === "null") continue;
      const handlers = handlersByName.get(name) ?? {};
      handlers[obstacle.option] = operateObstacle;
      handlersByName.set(name, handlers);
    }
  }
  for (const [name, handlers] of handlersByName) {
    api.onObjectInteraction(name, handlers);
  }
}

function agilityLevel(player) {
  return player.getSkillManager().getCurrentLevel(core.Skill.AGILITY);
}

/**
 * The OSRS skilling success roll the Wiki's success charts use: `low` and `high` out of 256,
 * interpolated over levels 1-99 (Wiki: Skilling success rate).
 */
function skillingChance(low, high, level) {
  const capped = Math.max(1, Math.min(99, level));
  return (1 + Math.floor((low * (99 - capped)) / 98 + (high * (capped - 1)) / 98 + 0.5)) / 256;
}

/**
 * Whether the obstacle succeeds. A `fail` block with `low`/`high` rolls the OSRS success chance;
 * the older linear one is `baseChance`% at the requirement, rising to certain success at
 * `neverFailLevel`. Obstacles without a `fail` block never fail.
 */
function rollSuccess(player, obstacle, requirement) {
  const fail = obstacle.fail;
  if (!fail) return true;
  const level = agilityLevel(player);
  if (fail.low != null && fail.high != null) {
    return Math.random() < skillingChance(fail.low, fail.high, level);
  }
  const never = fail.neverFailLevel ?? requirement + 20;
  if (level >= never) return true;
  const base = fail.baseChance ?? 75;
  const from = fail.fromLevel ?? requirement;
  const chance = base + (Math.max(0, level - from) * (100 - base)) / Math.max(1, never - from);
  return Math.random() * 100 < chance;
}

function lapClock() {
  return Math.floor((Date.now() - LAP_CLOCK_EPOCH_MS) / TICK_MS);
}

/** Agility XP; on a course, the helper is told what was actually gained (in tenths, after rates). */
function addAgilityXp(player, xp, course = null, successful = true) {
  const skills = player.getSkillManager();
  const before = skills.getExperience(core.Skill.AGILITY);
  skills.addExperiences(core.Skill.AGILITY, course && successful ? actionExperience(pluginApi, player, "AGILITY", null, xp) : xp);
  const gained = Math.round((skills.getExperience(core.Skill.AGILITY) - before) * 10);
  if (course?.helper != null && gained > 0) {
    player.getPacketSender().sendClientScript(ADD_XP_SCRIPT, gained);
  }
}

/** Whether `obstacle` begins a lap: obstacle 1, unless the course says otherwise (`startsLap`). */
function startsLap(obstacle, context) {
  if (!obstacle.course) return false;
  return obstacle.startsLap !== undefined ? resolve(obstacle.startsLap, context) === true : obstacle.index === 1;
}

/** The course highlight goes on with the obstacle's first visible step, after any wait or turn. */
function withHighlight(steps, helper) {
  const highlight = { varbit: [HIGHLIGHTED_COURSE_VARBIT, helper] };
  const at = steps.findIndex((step) => step && step.wait == null && !step.face && !step.faceDir);
  return at < 0 ? [...steps, highlight] : [...steps.slice(0, at), highlight, ...steps.slice(at)];
}

/**
 * A course's own progress varbit (Shayzien's, the Colossal Wyrm's), set to the obstacle the lap
 * has reached. A course that shares this one's first obstacles with `sharesWith.progress` has its
 * varbit follow them too (the Wyrm's advanced course: rsprox 1106 sets both on the shared ladder
 * and tightrope).
 */
function setProgressVarbit(player, course, index) {
  if (course.progressVarbit != null) {
    player.getPacketSender().sendVarbit(course.progressVarbit, index);
  }
  for (const other of COURSES) {
    const shares = other.sharesWith;
    if (shares?.course === course.key && shares.progress && other.progressVarbit != null && index <= shares.through) {
      player.getPacketSender().sendVarbit(other.progressVarbit, index);
    }
  }
}

/** A finished lap clears the course's progress varbit and, when they move together, the shared course's. */
function resetProgressVarbits(player, course) {
  setProgressVarbit(player, course, 0);
  const shared = course.sharesWith?.progress ? COURSES.find((other) => other.key === course.sharesWith.course) : null;
  if (shared?.progressVarbit != null) {
    player.getPacketSender().sendVarbit(shared.progressVarbit, 0);
  }
}

function getLaps(player) {
  const laps = player.getAttribute(LAPS_ATTRIBUTE);
  return laps && typeof laps === "object" ? laps : {};
}

function completeLap(player, course) {
  // Content may change what a lap counts for and pays ("agility:lap-reward", a league relic's double laps and bonus XP).
  const reward = { player, course: course.key, count: 1, xp: course.lapBonus };
  pluginApi.emitCustomEvent("agility:lap-reward", reward);
  const laps = { ...getLaps(player) };
  // Ape Atoll only tracks laps after Monkey Madness II (Wiki: Ape Atoll Agility Course).
  const countsLap = course.key !== BOBAWU_COURSE || countsLapsFor(player);
  if (countsLap) {
    laps[course.key] = (laps[course.key] ?? 0) + Math.max(1, reward.count | 0);
    player.setAttribute(LAPS_ATTRIBUTE, laps);
  }
  const found = rollMarkOfGrace(player, course);
  if (reward.xp > 0) {
    addAgilityXp(player, reward.xp, course);
  }
  // XP in other skills for a full lap (`lapSkillXp`: Barbarian Outpost's Strength, Wiki).
  for (const [skillName, xp] of Object.entries(course.lapSkillXp ?? {})) {
    player.getSkillManager().addExperiences(core.Skill[skillName.toUpperCase()], xp);
  }
  // The diary's line comes before the lap count (rsprox 1788).
  if (course.diaryTask) {
    pluginApi.emitCustomEvent("diary:task", { player, ...course.diaryTask });
  }
  if (countsLap && !player.getAttribute(LAP_COUNTER_OFF_ATTRIBUTE)) {
    player.sendMessage(`Your ${course.name} lap count is: <col=ff0000>${laps[course.key]}</col>.`);
  }
  resetProgressVarbits(player, course);
  if (course.helper != null) {
    player.getPacketSender().sendVarbit(HIGHLIGHTED_COURSE_VARBIT, 0);
    player.getPacketSender().sendClientScript(END_LAP_SCRIPT, lapClock(), Math.max(1, reward.count | 0) - 1);
  }
  // The lap goes in the loot tracker after the helper's end, with what spawned for it (rsprox: 7197, then 7198).
  if (course.lootSource != null) {
    pluginApi.emitCustomEvent("loot-tracker:add", { player, source: course.lootSource, category: LOOT_TRACKER_CATEGORY, items: found });
  }
  // `ticks`: the lap's length by the helper's clock (RSProx 1106: "Lap duration" is the clock's difference, 0.6 s a tick); absent when the lap's start was not seen.
  const started = lapStarts.get(player);
  lapStarts.delete(player);
  const ticks = started?.course === course.key ? lapClock() - started.at : undefined;
  pluginApi.emitCustomEvent("agility:lap", { player, course: course.key, laps: laps[course.key], count: Math.max(1, reward.count | 0), ticks });
  // The giant squirrel rolls once per completed course.
  pluginApi.emitCustomEvent("agility:success", { player, skill: core.Skill.AGILITY, petBase: course.petBase });
}

/**
 * Grace's Toggle Counter: turns the lap count message off or back on. Grace says so with her
 * chathead (chat_left, chathap3 569), as rsprox 233/03247.txt:25731 and :25773 record.
 */
const GRACE_HAPPY = 569; // chathap3
function toggleLapCounter({ player, npc }) {
  const off = !player.getAttribute(LAP_COUNTER_OFF_ATTRIBUTE);
  player.setAttribute(LAP_COUNTER_OFF_ATTRIBUTE, off);
  const text = off
    ? "I've disabled your lap counter messages, if you want to turn it back on, so you can see your total laps after you finish one, speak to me again."
    : "I've turned on your lap counter, you'll get a message when you complete a lap on a course. To help you keep track.";
  const graceId = npc?.getId?.() ?? core.NpcIdentifiers.GRACE;
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
    new core.NpcDialogue(0, graceId, text, "Grace", GRACE_HAPPY),
  ));
}

/**
 * Grace's View Laps: the player's lap count on every course, in a longscroll (625) titled
 * "Agility Course Lap Counts", set up by longscroll_setup (418). Rows, order and wording are
 * rsprox 233/03247.txt:22108-22109 (tick 1985), opened on arrival like Toggle Counter's
 * dialogue: "N Laps" even for 1, and no space before the dash on Brimhaven's row. A string key is
 * the course's entry in the `agility.laps` map; Brimhaven Agility Arena's row reads the arena's
 * own tag count (`brimhaven-agility-arena:laps`, "Your Agility Arena lap count is: N"). The
 * Penguin row reads the Cold War course's own count (`cold-war:penguin-laps`, rsprox 3247
 * tick 1985: "Penguin Agility - 12 Laps"), Dorgesh-Kaan its course key in the laps map.
 * A `null` key is a course this server doesn't count laps on (Skullball), so its row reads 0.
 */
const LONGSCROLL = 625;
const LONGSCROLL_SETUP = 418;
const LAP_COUNTS_TITLE = "Agility Course Lap Counts";
const ROOFTOP_LAP_ROWS = [
  ["Draynor Village - ", "draynor"], ["Al Kharid - ", "alkharid"], ["Varrock - ", "varrock"],
  ["Canifis - ", "canifis"], ["Falador - ", "falador"], ["Seers' Village - ", "seers"],
  ["Pollnivneach - ", "pollnivneach"], ["Rellekka - ", "rellekka"], ["Ardougne - ", "ardougne"],
];
const PENGUIN_LAPS_ATTRIBUTE = "cold-war:penguin-laps";
const OTHER_LAP_ROWS = [
  ["Agility Pyramid - ", "pyramid"], ["Barbarian Outpost Agility - ", "barbarian"],
  ["Brimhaven Agility Arena- ", (player) => player.getAttribute(ARENA_LAPS_ATTRIBUTE)], ["Dorgesh-Kaan Agility - ", "dorgesh-kaan"],
  ["Gnome Stronghold Agility - ", "gnome"], ["Penguin Agility - ", (player) => player.getAttribute(PENGUIN_LAPS_ATTRIBUTE)], ["Werewolf Agility - ", "werewolf"],
  ["Skullball - ", null], ["Wilderness Agility - ", "wilderness"], ["Shayzien Basic - ", "shayzien-basic"],
  ["Shayzien Advanced - ", "shayzien-advanced"], ["Ape Atoll Agility - ", "ape-atoll"],
  ["Prifddinas Agility - ", "prifddinas"], ["Colossal Wyrm Basic - ", "wyrm-basic"],
  ["Colossal Wyrm Advanced - ", "wyrm-advanced"],
];

function lapCountsText(player) {
  const laps = getLaps(player);
  const count = (key) => (typeof key === "function" ? Number(key(player)) : key && laps[key]) | 0;
  const row = ([label, key]) => `${label}${count(key)} Laps<br>`;
  return `Rooftop Agility Laps<br><br>${ROOFTOP_LAP_ROWS.map(row).join("")}`
    + `<br>Miscellaneous Course:<br><br>${OTHER_LAP_ROWS.map(row).join("")}`;
}

/** Bobawu, who counts the Ape Atoll laps (Transcript:Bobawu), by his talk and by his "Lap-count". */
const BOBAWU_PAGE = "Bobawu";
const BOBAWU_COURSE = "ape-atoll";
const BOBAWU_QUESTION = "How many laps have I done?";
const BOBAWU_QUEST = "monkey_madness_ii";
/** Step id -> whether that answer is for a player with this many laps; the last three are the option's own. */
const BOBAWU_ANSWERS = new Map([
  ["yaqAXC", (laps) => laps === 0], ["5-bzmV", (laps) => laps === 1], ["Vddj4X", (laps) => laps > 1],
  ["xbhZqu", (laps) => laps === 0], ["xY5Ruz", (laps) => laps === 1], ["Xv2ATp", (laps) => laps > 1],
]);
/** Both his "How many laps have I done?" and his "What can you offer me?" turn a player away before Monkey Madness II. */
const BOBAWU_REFUSALS = new Set(["o64StY", "ln4NaQ"]);

const apeAtollLaps = (player) => getLaps(player)[BOBAWU_COURSE] | 0;
const talksAsBobawu = (playing) => playing?.page === BOBAWU_PAGE;

function countsLapsFor(player) {
  const quest = { player, key: BOBAWU_QUEST, complete: false };
  pluginApi.emitCustomEvent("quest:is-complete", quest);
  return quest.complete === true;
}

function bobawuCondition({ player, stepId, playing }) {
  if (!player || !talksAsBobawu(playing)) return null;
  if (BOBAWU_REFUSALS.has(stepId)) return !countsLapsFor(player);
  return BOBAWU_ANSWERS.get(stepId)?.(apeAtollLaps(player)) ?? null;
}

function bobawuLine(event) {
  if (!talksAsBobawu(event.playing) || !String(event.text).includes("[number] laps")) return;
  event.text = event.text.replace("[number]", apeAtollLaps(event.player).toLocaleString("en-US"));
}

/** The option's transcript has no answer for a player he does not count for: that is his talk's. */
function bobawuLapCount({ player, npc, npcId }) {
  const request = countsLapsFor(player)
    ? { player, npc, npcId, variant: { page: BOBAWU_PAGE, variant: "lap-count" }, exact: true }
    : { player, npc, npcId, variant: { page: BOBAWU_PAGE, variant: "without-a-greegree-equipped" }, exact: true, select: lapAnswer };
  pluginApi.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

function lapAnswer(steps) {
  return steps.find((step) => step.type === "choice")?.options.find((option) => option.text === BOBAWU_QUESTION)?.steps.slice(1);
}

function viewLaps({ player }) {
  const sender = player.getPacketSender();
  // toplevel_mainmodal_open [-1, -1] comes first in both captures (rec 3247 tick 1985, rec 3248 tick 728).
  sender.sendInterfaceScript(2524, [-1, -1]);
  sender.sendInterface(LONGSCROLL);
  sender.sendClientScript(LONGSCROLL_SETUP, LAP_COUNTS_TITLE, lapCountsText(player));
}

/**
 * Talk-to's "Can I see how many laps I've completed?" ends in open_interface "Agility course
 * counter" (npc-dialogues.json). Live opens the same scroll as View Laps on the tick the player
 * continues past their line, closing the chatbox with it (rec 3248 tick 699). Resetting the
 * dialogue makes NpcDialogues stop there, so its own close doesn't shut the scroll.
 */
const LAP_COUNTER_TARGET = "Agility course counter";
function openLapCounterFromDialogue(event) {
  if (event.handled || event.action !== "open_interface" || event.target !== LAP_COUNTER_TARGET) return;
  event.handled = true;
  event.player.getDialogueManager().reset();
  event.player.getPacketSender().sendInterfaceRemoval();
  viewLaps(event);
}

/**
 * Tracks lap order: obstacle 1 always starts a lap; any other obstacle only
 * continues it when it directly follows the last one (alternates share an index).
 */
function advanceCourse(player, obstacle) {
  const course = obstacle.course;
  const progress = player.getAttribute(PROGRESS_ATTRIBUTE);
  let next = null;
  if (obstacle.index === 1) {
    next = { course: course.key, index: 1 };
  } else if (continuesLap(progress, obstacle)) {
    next = { course: course.key, index: obstacle.index };
  }
  if (next && obstacle.index === course.finalIndex) {
    player.setAttribute(PROGRESS_ATTRIBUTE, null);
    completeLap(player, course);
    return;
  }
  player.setAttribute(PROGRESS_ATTRIBUTE, next);
  setProgressVarbit(player, course, next?.index ?? 0);
}

function clockMinute() {
  return Math.floor(Date.now() / MINUTE_MS);
}

function diaryTierComplete(player, { diary, tier }) {
  const request = { player, diary, tier, complete: false };
  pluginApi.emitCustomEvent("diary:is-complete", request);
  return request.complete === true;
}

/** The chance of the first of `bonuses` ({ diary, tier, chance }) whose diary tier is done, else 0. */
function diaryBonusChance(player, bonuses) {
  const bonus = (bonuses ?? []).find((entry) => diaryTierComplete(player, entry));
  return bonus ? bonus.chance : 0;
}

/** Rolls the lap's mark of grace (see MARK_COOLDOWN_ATTRIBUTE) and returns what spawned, [] for nothing. */
function rollMarkOfGrace(player, course) {
  const marks = course.marks;
  if (!marks || marks.tiles.length === 0) return [];
  const minute = clockMinute();
  if (minute < (player.getAttribute(MARK_COOLDOWN_ATTRIBUTE) ?? 0)) return [];
  let chance = marks.chance ?? MARK_LAP_CHANCE;
  const unboosted = player.getSkillManager().getMaxLevel(core.Skill.AGILITY);
  const overlevel = { player, applies: marks.overlevelPenalty !== false && unboosted >= marks.level + MARK_OVERLEVEL_THRESHOLD };
  // Content may spare the player the cut ("agility:mark-overlevel", Trailblazer Reloaded).
  if (overlevel.applies) pluginApi.emitCustomEvent("agility:mark-overlevel", overlevel);
  if (overlevel.applies) {
    chance *= MARK_OVERLEVELLED_MULTIPLIER;
  }
  // Content may set the lap's mark chance ("agility:mark-chance", a league relic's fixed 33%).
  const request = { player, course: course.key, chance };
  pluginApi.emitCustomEvent("agility:mark-chance", request);
  if (Number.isFinite(request.chance)) chance = request.chance;
  if (Math.random() >= chance && Math.random() >= diaryBonusChance(player, marks.rerolls)) return [];
  const short = Math.random() < diaryBonusChance(player, marks.shortCooldown);
  player.setAttribute(MARK_COOLDOWN_ATTRIBUTE, minute + (short ? MARK_SHORT_COOLDOWN_MINUTES : MARK_COOLDOWN_MINUTES));
  const tile = marks.tiles[Math.floor(Math.random() * marks.tiles.length)];
  const position = new core.Location(tile[0], tile[1], tile[2]);
  const award = { player, minigame: "rooftop-agility", points: 1 };
  pluginApi.emitCustomEvent("minigame:points", award);
  // Content may add to what spawns with the mark ("agility:mark", a league relic's coins).
  const spawn = { player, location: position, items: [[core.ItemIds.MARK_OF_GRACE, award.points]] };
  pluginApi.emitCustomEvent("agility:mark", spawn);
  for (const [itemId, amount] of spawn.items) {
    ItemOnGroundManager.registerLocation(player, new core.Item(itemId, amount), position,
      player.getPrivateArea(), { goesGlobal: false, despawnDelay: MARK_DESPAWN_TICKS });
  }
  return spawn.items;
}

/**
 * "agility:roll-mark" { player, course }: a course whose lap is not a run of its obstacles (Dorgesh-Kaan's delivery to
 * Turgall) rolls its mark of grace when content says the lap is done; the roll goes in the loot tracker as a lap's does.
 */
function rollMarkForContent({ player, course: key }) {
  const course = COURSES.find((entry) => entry.key === key);
  if (!player || !course?.marks) return;
  const found = rollMarkOfGrace(player, course);
  if (course.lootSource != null) {
    pluginApi.emitCustomEvent("loot-tracker:add", { player, source: course.lootSource, category: LOOT_TRACKER_CATEGORY, items: found });
  }
}

/** The player's course marks on the floor; dropped marks go public and age as usual. */
function spawnedMarks(username) {
  return ItemOnGroundManager.ownedBy(username).filter(isCourseMark);
}

function isCourseMark(groundItem) {
  return groundItem.getItem().getId() === core.ItemIds.MARK_OF_GRACE && !groundItem.getgoesGlobal()
    && groundItem.getDespawnDelay() === MARK_DESPAWN_TICKS;
}

/** The course whose mark tiles hold `location`. */
function courseOfMark({ x, y, z }) {
  return COURSES.find((course) => course.marks?.tiles.some((tile) => tile[0] === x && tile[1] === y && tile[2] === z)) ?? null;
}

/**
 * A course mark picked up and credited to the inventory. Content may make it finish a lap of its course
 * ("agility:mark-taken", a league relic): the lap is recorded and paid as the last obstacle would, and `items` go
 * to the inventory (the floor when it has no room). It is paid only once the mark is in the inventory: paid on the
 * click, a pickup that then failed (the lap's coins taking the last slot) left the mark down to be clicked again.
 */
function creditMarkTaken({ player, groundItem, source, itemId, amount }) {
  if (!player || !groundItem || itemId !== core.ItemIds.MARK_OF_GRACE || !(amount > 0)) return;
  if (!isCourseMark(groundItem)) return;
  const position = groundItem.getPosition();
  const course = position ? courseOfMark({ x: position.getX(), y: position.getY(), z: position.getZ() }) : null;
  if (!course) return;
  pluginApi.emitCustomEvent("collection-log:obtain", { player, itemId, amount });
  pluginApi.emitCustomEvent("agility:mark-obtained", { player, course: course.key });
  if (source !== "pickup") return;
  finishLapOnFind(player, course);
}

/**
 * A course find picked up that isn't a mark ("agility:course-find-taken" { player, course }: the Colossal Wyrm
 * courses' termites). Content may make it finish the lap as a mark does (Wiki, Hotfoot: "Picking up some termites
 * or a mark of grace from a course will automatically complete the lap").
 */
function courseFindTaken({ player, course: key }) {
  const course = COURSES.find((entry) => entry.key === key);
  if (player && course) finishLapOnFind(player, course);
}

/** "agility:mark-taken": content may make the find finish the lap, paid as the last obstacle would, with `items`. */
function finishLapOnFind(player, course) {
  const request = { player, course: course.key, completesLap: false, items: [] };
  pluginApi.emitCustomEvent("agility:mark-taken", request);
  if (!request.completesLap) return;
  player.setAttribute(PROGRESS_ATTRIBUTE, null);
  completeLap(player, course);
  for (const [rewardId, rewardAmount] of request.items) {
    const item = new core.Item(rewardId, rewardAmount);
    const added = Math.min(rewardAmount, player.getInventory().getAddableAmount(item));
    if (added > 0) player.getInventory().adds(rewardId, added);
    if (rewardAmount > added) {
      ItemOnGroundManager.registerLocation(player, new core.Item(rewardId, rewardAmount - added), player.getLocation().clone());
    }
  }
}

/**
 * An obstacle's own find (`gives`: { item (an ItemIdentifiers name), amount, message }, Prifddinas's portal shard): its line,
 * then the item to the inventory, the floor for what has no room. Content may change the amount
 * first ("agility:course-item" { player, course, itemId, amount }, a league relic's tenfold shards).
 */
function giveCourseItem(player, course, gives) {
  const itemId = core.ItemIdentifiers[gives.item];
  const request = { player, course: course?.key ?? null, itemId, amount: gives.amount };
  pluginApi.emitCustomEvent("agility:course-item", request);
  const amount = Math.max(0, request.amount | 0);
  if (amount <= 0) return;
  if (gives.message) player.sendMessage(gives.message);
  const item = new core.Item(itemId, amount);
  const added = Math.min(amount, player.getInventory().getAddableAmount(item));
  if (added > 0) player.getInventory().adds(itemId, added);
  if (amount > added) ItemOnGroundManager.registerLocation(player, new core.Item(itemId, amount - added), player.getLocation().clone());
}

/** No run energy comes back while an Agility obstacle is being crossed (Wiki: Energy). */
function pauseEnergyRecoveryMidObstacle(entity, units) {
  return ObstacleRunner.isCrossingAgilityObstacle(entity, core.World.getProcessCycle()) ? 0 : units;
}

function pauseMarksOnLogout({ player }) {
  spawnedMarks(player.getUsername()).forEach((item) => item.setAgingPaused(true));
}

function resumeMarksOnLogin({ player }) {
  spawnedMarks(player.getUsername()).forEach((item) => item.setAgingPaused(false));
}

function finishObstacle(player, obstacle, success, completed, fail = obstacle.fail, lapStart = false) {
  if (!completed) {
    return;
  }
  if (success && obstacle.breather) {
    if (!breathers.has(player)) breathers.set(player, new Map());
    breathers.get(player).set(obstacle.breather, core.World.getProcessCycle() + obstacle.breather.ticks);
  }
  if (success && lapStart) lapStarts.set(player, { course: obstacle.course.key, at: lapClock() });
  if (success && lapStart && obstacle.course.helper != null) {
    player.getPacketSender().sendClientScript(START_LAP_SCRIPT, lapClock());
  }
  // `diaryXp` ({ diary, tier, xp }) pays more once that diary tier is done (Pollnivneach's and
  // Rellekka's last obstacles); the lap bonus is worked out from the plain `xp`.
  const diaryXp = success && obstacle.diaryXp && diaryTierComplete(player, obstacle.diaryXp) ? obstacle.diaryXp.xp : null;
  const reward = success ? diaryXp ?? obstacle.xp : fail?.xp;
  const xp = typeof reward === "function" ? reward(player) : reward;
  if (xp > 0) {
    addAgilityXp(player, xp, obstacle.course, success);
  }
  // XP in other skills for the obstacle (`skillXp`: Dorgesh-Kaan's pylons pay Ranged and Strength too, Wiki).
  if (success) {
    for (const [skillName, amount] of Object.entries(obstacle.skillXp ?? {})) {
      player.getSkillManager().addExperiences(core.Skill[skillName.toUpperCase()], amount);
    }
  }
  const endMessage = success ? obstacle.end : fail?.end;
  if (endMessage) {
    ObstacleRunner.sendMessage(player, endMessage);
  }
  if (!success) {
    return;
  }
  // Rooftop obstacles restore 1.5% energy each (rsprox 339 and 3154, main game: 150 of 10,000 on
  // every XP tick); shortcuts and other courses do not. Energy is kept in whole percent, so the
  // half carries over to the next obstacle.
  let energy = 0;
  if (obstacle.course?.name.includes("Rooftop")) {
    const restored = (player.getAttribute(ROOFTOP_ENERGY_CARRY_ATTRIBUTE) ?? 0) + ROOFTOP_ENERGY_RESTORE;
    energy = Math.floor(restored);
    player.setAttribute(ROOFTOP_ENERGY_CARRY_ATTRIBUTE, restored - energy);
  }
  const completion = { player, course: obstacle.course?.key, energyUnits: 0 };
  if (completion.course && xp > 0) pluginApi.emitCustomEvent("agility:course-obstacle-completed", completion);
  if (Number.isSafeInteger(completion.energyUnits) && completion.energyUnits > 0) energy += completion.energyUnits / 100;
  if (energy > 0) {
    player.setRunEnergy(Math.min(100, player.getRunEnergy() + energy));
    player.getPacketSender().sendRunEnergy();
  }
  obstacle.onSuccess?.(player);
  if (obstacle.gives != null) {
    giveCourseItem(player, obstacle.course, obstacle.gives);
  }
  if (obstacle.takes != null) {
    takeAll(player, obstacle.takes);
  }
  if (obstacle.course && obstacle.index != null) {
    advanceCourse(player, obstacle);
  }
}

/** Shortcuts within a course (portals) continue the lap from a later obstacle. */
function skipAhead(player, obstacle, context) {
  const progress = player.getAttribute(PROGRESS_ATTRIBUTE);
  if (progress?.course === obstacle.course?.key) {
    player.setAttribute(PROGRESS_ATTRIBUTE, { course: progress.course, index: resolve(obstacle.skipTo, context) });
  }
}

function skillMessage(skillName, level) {
  const name = skillName[0].toUpperCase() + skillName.slice(1);
  const article = /^[AEIOU]/.test(name) ? "an" : "a";
  return `You need ${article} ${name} level of at least ${level} to attempt this.`;
}

/**
 * Why `requirement` isn't met, or null. Quests and diaries this server doesn't know are no bar.
 * An Agility level short of it gets the obstacle's own `levelMessage` when it has one.
 */
function unmet(player, requirement, levelMessage, waiveAgility = false) {
  for (const [skillName, level] of Object.entries(requirement.skills ?? {})) {
    if (waiveAgility && skillName === "agility") continue;
    const skill = core.Skill[skillName.toUpperCase()];
    if (player.getSkillManager().getCurrentLevel(skill) < level) {
      return (skillName === "agility" && levelMessage) || skillMessage(skillName, level);
    }
  }
  const worn = player.getEquipment().getItems();
  for (const item of [].concat(requirement.equipped ?? [])) {
    const held = worn[core.Equipment[`${item.slot.toUpperCase()}_SLOT`]];
    const name = String(held?.getDefinition?.()?.getName?.() ?? "").toLowerCase();
    const matches = item.ids ? item.ids.includes(held?.getId?.()) : item.name ? name.includes(item.name) : false;
    if (!matches) return item.message;
  }
  for (const item of [].concat(requirement.items ?? [])) {
    if (!item.ids.some((id) => player.getInventory().contains(id))) return item.message;
  }
  for (const { key, stage = "complete", message } of [].concat(requirement.quest ?? [])) {
    const request = { player, key, complete: null, started: null };
    pluginApi.emitCustomEvent(stage === "started" ? "quest:is-started" : "quest:is-complete", request);
    if ((stage === "started" ? request.started : request.complete) === false) return message;
  }
  if (requirement.diary) {
    // A diary no plugin answers for is no bar, as with quests. `claimed`: the tier's reward must
    // have been taken too, not only its tasks done.
    const { key, tier, claimed, message } = requirement.diary;
    const request = { player, diary: key, tier, complete: null, claimed: null };
    pluginApi.emitCustomEvent(claimed ? "diary:is-reward-claimed" : "diary:is-complete", request);
    if ((claimed ? request.claimed : request.complete) === false) return message;
  }
  if (requirement.slayerTask) {
    const request = { player, task: null };
    pluginApi.emitCustomEvent("slayer:current-task", request);
    const taskName = String(request.task?.name ?? "").toLowerCase();
    const accepted = [].concat(requirement.slayerTask).some((name) => taskName.includes(String(name).toLowerCase()));
    let waived = accepted;
    if (!waived) {
      // A relic that leaves the player always on task (Slayer Master) waives the requirement.
      const waiver = { player, waived: false };
      pluginApi.emitCustomEvent("slayer:task-waived", waiver);
      waived = waiver.waived === true;
    }
    if (!waived) return requirement.slayerTaskMessage ?? "You need an appropriate Slayer task to attempt this.";
  }
  return null;
}

/**
 * The obstacle as this player can use it: with `requires`, the first alternative they meet
 * (which may bring its own steps), else the refusal of the first alternative. Without it, the
 * Agility level.
 */
function usable(player, obstacle, level) {
  // Content may waive the Agility level of a shortcut ("agility:waive-level", a Deadman charm); items, quests and
  // other skills still apply.
  const waiver = { player, obstacle, level, shortcut: !obstacle.course && obstacle.shortcut !== false, waived: false };
  pluginApi.emitCustomEvent("agility:waive-level", waiver);
  const waived = waiver.shortcut && waiver.waived === true;
  if (!obstacle.requires) {
    return !waived && agilityLevel(player) < level
      ? { refusal: obstacle.levelMessage ?? `You need an Agility level of at least ${level} to attempt this.` }
      : { obstacle };
  }
  let refusal = null;
  for (const alternative of obstacle.requires) {
    const reason = unmet(player, alternative, obstacle.levelMessage, waived);
    if (!reason) {
      const { steps, start, end } = alternative;
      return { obstacle: { ...obstacle, ...(alternative.method ? { method: alternative.method } : {}), ...(steps ? { steps } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}) } };
    }
    refusal ??= reason;
  }
  return { refusal };
}

/** The message of a shortcut's `breather` while it lasts, or null. */
function outOfBreath(player, { breather }) {
  const until = breather && breathers.get(player)?.get(breather);
  return until > core.World.getProcessCycle() ? breather.message : null;
}

/** A precondition's refusal: a game message, or any message ObstacleRunner.sendMessage plays (`{ mesbox }`, ...). */
function refuse(player, blocked) {
  if (typeof blocked === "string") player.sendMessage(blocked);
  else ObstacleRunner.sendMessage(player, blocked);
}

function attemptObstacle(player, context, entry) {
  const objectId = context.obj.id;
  const level = resolve(entry.level, context);
  if (entry.refuseFirst) {
    const blocked = entry.precondition?.(context);
    if (blocked) {
      refuse(player, blocked);
      return;
    }
  }
  const { obstacle, refusal } = usable(player, entry, level);
  if (refusal) {
    ObstacleRunner.sendMessage(player, refusal);
    return;
  }
  if (!entry.refuseFirst) {
    const blocked = obstacle.precondition?.(context);
    if (blocked) {
      refuse(player, blocked);
      return;
    }
  }
  const resting = outOfBreath(player, obstacle);
  if (resting) {
    refuse(player, resting);
    return;
  }
  if (!context.confirmed) {
    // Content may ask first ("agility:confirm": Karuulm's heat warning).
    const request = { player, objectId, location: context.obj, confirm: obstacle.confirm ?? null };
    pluginApi.emitCustomEvent("agility:confirm", request);
    if (request.confirm) {
      confirmObstacle(player, context, entry, request.confirm);
      return;
    }
  }
  // `forceFail` gives the failure the player gets whatever they roll (Ape Atoll without a greegree).
  const forced = obstacle.forceFail?.(context) ?? null;
  const fail = forced ?? obstacle.fail;
  // Content may make the roll succeed ("agility:roll", a league relic); a forced failure stays one.
  // `canFail` (a scripted shortcut's) says whether this way across can fail at all (Brimhaven's lava stones: only southwards).
  const safe = !forced && obstacle.canFail?.(context) === false;
  const roll = { player, objectId, course: obstacle.course?.key, success: !forced && (safe || rollSuccess(player, obstacle, level)) };
  if (!forced) pluginApi.emitCustomEvent("agility:roll", roll);
  const success = roll.success;
  const resolved = resolve(success ? obstacle.steps : fail.steps, context);
  if (!resolved) return;
  const actionStart = obstacle.method ? [context.pos.x, context.pos.y, context.pos.z] : null;
  const actionPrivateArea = obstacle.method ? player.getPrivateArea?.() ?? null : null;
  const lapStart = success && startsLap(obstacle, context);
  const steps = lapStart && obstacle.course.helper != null ? withHighlight(resolved, obstacle.course.helper) : resolved;
  pluginApi.emitCustomEvent("agility:obstacle-start", { player, objectId, location: context.obj, success });
  const startMessage = success ? obstacle.start : fail?.start ?? obstacle.start;
  if (startMessage) {
    ObstacleRunner.sendMessage(player, startMessage);
  }
  // The grapple may break as it is untied: where a script's steps say (`context.untieGrapple`), or as the crossing ends.
  let untied = obstacle.method !== "grapple";
  const untieGrapple = () => {
    if (!untied) MithGrapple.untie(core, player);
    untied = true;
  };
  ObstacleRunner.run({ ...context, untieGrapple }, steps, {
    render: success ? obstacle.render : fail?.render ?? obstacle.render,
    // Course obstacles, and shortcuts whose entry says `busy` (captured with BUSY on).
    busyVarbit: obstacle.course != null || obstacle.busy === true,
    agility: true,
    keepAnimation: (success ? obstacle : fail)?.keepAnimation === true,
    onFinish: (completed) => {
      // A scripted shortcut's undo for a crossing cut short (a death mid-way): what its steps set up.
      if (!completed) obstacle.onCancel?.(player);
      finishObstacle(player, obstacle, success, completed, fail, lapStart);
      if (completed && (success || fail?.creditCrossing)) {
        untieGrapple();
        // A shortcut's own name (agility-shortcuts.json's, "Stepping stone (Shilo Village)"); a course obstacle has none.
        const event = { player, objectId, location: context.obj, shortcut: obstacle.course ? null : obstacle.name ?? null };
        if (obstacle.method) {
          event.method = obstacle.method;
          if (actionStart) event.start = { x: actionStart[0], y: actionStart[1], z: actionStart[2] };
        }
        pluginApi.emitCustomEvent("agility:obstacle", event);
        const location = player.getLocation();
        if (
          obstacle.method === "grapple" && obstacle.name === "Wall (Yanille)" && [17047, 17049, 17050].includes(objectId) &&
          YANILLE_GRAPPLE_CROSSINGS.some(({ object, start, landing }) =>
            context.obj.x === object[0] && context.obj.y === object[1] && context.obj.z === object[2] &&
            actionStart?.[0] === start[0] && actionStart?.[1] === start[1] && actionStart?.[2] === start[2] &&
            location.getX() === landing[0] && location.getY() === landing[1] && location.getZ() === landing[2]) &&
          actionPrivateArea == null && (player.getPrivateArea?.() ?? null) == null &&
          player.getHitpoints() > 0 && !logoutObstacleCompletions.has(player) && !player.isLoggingOut?.()
        ) {
          pluginApi.emitCustomEvent("agility:yanille-grapple", {
            player,
            objectId,
            location: context.obj,
            method: obstacle.method,
            start: { x: actionStart[0], y: actionStart[1], z: actionStart[2] },
          });
        }
      }
      if (completed && success && obstacle.skipTo != null) {
        skipAhead(player, obstacle, context);
      }
    },
  });
}

/**
 * A shortcut whose message box comes first (`confirm`): the crossing starts when the player continues
 * it, and is checked again then. Closing the box (walking off) drops it, and the answer counts only
 * while the player is still at the obstacle.
 * With a `question` the box leads to its `yes` and `no` options, and only `yes` crosses.
 */
function confirmObstacle(player, context, entry, { mesbox, question, yes, no }) {
  const close = () => {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  };
  const from = player.getLocation().clone();
  const area = player.getPrivateArea?.() ?? null;
  const cross = () => {
    close();
    if (!player.getLocation().equals(from) || (player.getPrivateArea?.() ?? null) !== area) return;
    if (ObstacleRunner.isBusy(player)) return;
    const fresh = context.object ? objectContext(player, context.object) : tileContext(player, entry);
    attemptObstacle(player, { ...fresh, confirmed: true }, entry);
  };
  const chain = new core.DialogueChainBuilder();
  chain.add(new core.StatementDialogue(0, mesbox));
  chain.add(question
    ? new core.OptionDialogue(1, { executeOption: (option) => (Number(option) === 1 ? cross() : close()) }, yes, no).setTitle(question)
    : new core.ActionDialogue(1, { execute: cross }));
  player.getDialogueManager().startDialogues(chain);
}

/** Within CLICK_REFUSAL_RANGE of the loc's footprint with a clear line to it, as the engine's approach op checks. */
function inClickRefusalReach(player, obj) {
  const at = player.getLocation();
  if (at.getZ() !== obj.z) return false;
  const dx = Math.max(obj.x - at.getX(), 0, at.getX() - (obj.x + obj.sizeX - 1));
  const dy = Math.max(obj.y - at.getY(), 0, at.getY() - (obj.y + obj.sizeY - 1));
  if (Math.max(dx, dy) > CLICK_REFUSAL_RANGE) return false;
  return core.RegionManager.canProjectileAttackBounds(at, new core.Location(obj.x, obj.y, obj.z), 1, 1, obj.sizeX, obj.sizeY,
    player.getPrivateArea?.() ?? null);
}

function routeToObstacle(event) {
  const location = event.object.getLocation();
  const obstacle = findObstacle(event.objectId, { x: location.getX(), y: location.getY(), z: location.getZ() }, event.player);
  clickRefusals.delete(event.player);
  if (!obstacle || interactionClickType(obstacle, event.definition ?? event.object.getDefinition?.()) !== event.clickType) return;
  if (obstacle.refusalTiming === "click" && !ObstacleRunner.isBusy(event.player)) {
    const context = objectContext(event.player, event.object);
    const preconditionRefusal = obstacle.refuseFirst ? obstacle.precondition?.(context) : null;
    if (!preconditionRefusal && usable(event.player, obstacle, resolve(obstacle.level, context)).refusal) {
      clickRefusals.set(event.player, obstacle);
      // Already in reach: answered where the player stands (rsprox_transcripts/227/910392.txt tick 14761, the Shilo
      // stepping stone from 5 tiles, idle); otherwise on the step that brings them in reach (227/910356.txt
      // tick 8699, the Taverley Dungeon floor mid-run).
      if (inClickRefusalReach(event.player, context.obj)) event.destination = { ...context.pos };
      else event.approachRange = CLICK_REFUSAL_RANGE;
      return;
    }
  }
  if (!obstacle.route) return;
  const tile = resolve(obstacle.route, objectContext(event.player, event.object));
  if (tile) {
    event.destination = { x: tile[0], y: tile[1], z: tile[2] ?? location.getZ() };
  }
}

function operateObstacle(event) {
  const obstacle = findObstacle(event.objectId, event.location, event.player);
  if (!obstacle || interactionClickType(obstacle, event.definition ?? event.object.getDefinition?.()) !== event.clickType) return false;
  if (ObstacleRunner.isBusy(event.player)) return true;
  const context = objectContext(event.player, event.object);
  const refusingAtClick = clickRefusals.get(event.player) === obstacle;
  clickRefusals.delete(event.player);
  if (refusingAtClick) {
    const { refusal } = usable(event.player, obstacle, resolve(obstacle.level, context));
    if (refusal) ObstacleRunner.sendMessage(event.player, refusal);
    return true;
  }
  attemptObstacle(event.player, context, obstacle);
  return true;
}

/** Removes every `itemId` the player carries (Werewolf: all sticks go when one is handed in). */
function takeAll(player, itemId) {
  const amount = player.getInventory().getAmount(itemId);
  if (amount > 0) {
    player.getInventory().delete(itemId, amount);
  }
}

/**
 * A course obstacle done on an NPC (Werewolf's Agility Trainer, "Give-Stick"): its requirement
 * and precondition, then XP, end message and the lap, as for an object.
 */
function operateNpcObstacle(event) {
  const { player, npc } = event;
  const obstacle = OBSTACLES_BY_NPC.get(event.npcId ?? npc.getId());
  if (!obstacle) return false;
  if (ObstacleRunner.isBusy(player)) return true;
  const { refusal } = usable(player, obstacle, obstacle.level);
  const blocked = refusal ?? obstacle.precondition?.({ player, npc, core });
  if (blocked) {
    ObstacleRunner.sendMessage(player, blocked);
    return true;
  }
  finishObstacle(player, obstacle, true, true);
  return true;
}

/** A course's own ladder (Shayzien's start) is an obstacle, not one the Ladders plugin climbs. */
function claimLadderObstacle(request) {
  const location = request.object.getLocation();
  const obstacle = findObstacle(request.objectId, { x: location.getX(), y: location.getY(), z: location.getZ() }, request.player);
  if (!obstacle) return;
  request.handled = true;
  if (ObstacleRunner.isBusy(request.player)) return;
  attemptObstacle(request.player, objectContext(request.player, request.object), obstacle);
}

/**
 * A tile obstacle plays once each time a player steps onto one of its tiles (not while they
 * stand there, nor when an obstacle puts them there).
 */
function stepOntoTile(player) {
  const location = player.getLocation();
  const key = tileKey(location.getX(), location.getY(), location.getZ());
  if (lastTileStepped.get(player) === key) return;
  lastTileStepped.set(player, key);
  const obstacle = OBSTACLES_BY_TILE.get(key);
  if (!obstacle || ObstacleRunner.isBusy(player)) return;
  attemptObstacle(player, tileContext(player, obstacle), obstacle);
}

/** Every tile obstacle's tiles as one Area, so only players standing on one are asked. */
function createTileObstacleArea() {
  class TileObstacleArea extends core.Area {
    process(character) {
      if (character.isPlayer()) stepOntoTile(character.getAsPlayer());
    }

    postLeave(character) {
      if (character.isPlayer()) lastTileStepped.delete(character.getAsPlayer());
    }
  }
  const boundaries = [...OBSTACLES_BY_TILE.keys()].map((key) => {
    const [x, y, z] = key.split(",").map(Number);
    return new core.Boundary(x, x, y, y, z);
  });
  return new TileObstacleArea(boundaries);
}

function blockTeleportMidObstacle(event) {
  if (ObstacleRunner.isBusy(event.player)) {
    event.allow = false;
  }
}

function finishObstacleOnLogout({ player }) {
  logoutObstacleCompletions.add(player);
  try {
    ObstacleRunner.completeNow(player);
  } finally {
    logoutObstacleCompletions.delete(player);
  }
}

/** The most landings a shutdown gives one player: a landing can start the run's next part (the Rogues' Den's way out). */
const SHUTDOWN_LANDINGS = 5;

/** A shutdown saves the players without logging them out, so each lands first, as at a logout. */
function finishObstaclesOnShutdown() {
  for (const player of core.World.getPlayers()) {
    if (!player) continue;
    try {
      for (let i = 0; i < SHUTDOWN_LANDINGS && ObstacleRunner.isBusy(player); i++) finishObstacleOnLogout({ player });
    } catch (err) {
      // The others still land before the save.
      console.error("[Agility] landing at the shutdown failed", err);
    }
  }
}

buildIndex();

module.exports = {
  name: "Agility",
  description: "The Agility skill: rooftop and other obstacle courses, lap counting, marks of grace and Grace's lap counts and lap-counter toggle.",
  members: true,
  register(api) {
    pluginApi = api;
    core = api.core;
    // The River Lum raft and the Kandarin shortcut call QuestScenes.restoreSideTabs, which needs api.core for the
    // combat tab's category line even when the Quests plugin is off.
    require("../quests/QuestScenes").init(api.core);
    ItemOnGroundManager = api.getItemOnGroundManager();
    ObstacleRunner.init(api);
    KaruulmPipe.init(api);
    MeiyerditchCave.init(api);

    api.persistAttribute(PROGRESS_ATTRIBUTE);
    api.persistAttribute(LAPS_ATTRIBUTE);
    api.persistAttribute(LAP_COUNTER_OFF_ATTRIBUTE);
    api.persistAttribute(MARK_COOLDOWN_ATTRIBUTE, 0);
    api.persistAttribute(LAST_SLIDE_ATTRIBUTE, 0);
    api.persistAttribute(Pyramid.PYRAMID_TOP_ATTRIBUTE, false);
    api.onNpcInteraction("Grace", { "View Laps": viewLaps, "Toggle Counter": toggleLapCounter });
    api.onNpcInteraction("Bobawu", { "Lap-count": bobawuLapCount });
    api.onNpcDialogueCondition(bobawuCondition);
    api.onCustomEvent("npc-dialogue:line", bobawuLine);
    // "agility:lap-count" { player, course } -> laps: the monkey backpacks' (items/MonkeyBackpacks.plugin.js).
    api.onCustomEvent("agility:lap-count", (request) => { request.laps = getLaps(request.player)[request.course] | 0; });
    api.onCustomEvent("npc-dialogue:action", openLapCounterFromDialogue);
    api.onObjectRoute(routeToObstacle);
    api.onObjectFirstClick([...OBSTACLES_BY_OBJECT.keys()], operateObstacle);
    registerOptionInteractions(api);
    api.onCustomEvent("ladders:climb", claimLadderObstacle);
    api.onNpcInteraction("Agility Trainer", { "Give-Stick": operateNpcObstacle });
    api.registerArea(createTileObstacleArea());
    api.onCanTeleport(blockTeleportMidObstacle);
    api.registerRunEnergyRestoreModifier(pauseEnergyRecoveryMidObstacle);
    api.onCustomEvent("persistence:snapshot", ObstacleRunner.snapshotCrossing);
    api.onPlayerLogout(finishObstacleOnLogout);
    api.onServerShutdown(finishObstaclesOnShutdown);
    api.onPlayerLogout(pauseMarksOnLogout);
    api.onPlayerLogin(resumeMarksOnLogin);
    api.onPlayerLogin(Pyramid.syncPyramidTop);
    api.onPlayerLogin(Pyramid.syncPyramidLevel);
    // A taken top clears once its player is off the pyramid by any way but the doorway (a teleport, a death).
    api.onPlayerProcess(({ player }) => Pyramid.clearPyramidTop(player));
    api.onCustomEvent("ground-items:taken", creditMarkTaken);
    api.onCustomEvent("agility:course-find-taken", courseFindTaken);
    api.onCustomEvent("agility:roll-mark", rollMarkForContent);
    api.onCustomEvent("interface:closed", KaruulmPipe.boxClosed);
    api.onCustomEvent("interface:closed", MeiyerditchCave.lineClosed);

    api.log("registered", {
      courses: COURSES.length,
      shortcuts: SHORTCUTS.length,
      objects: OBSTACLES_BY_OBJECT.size,
    });
  },
};

module.exports.giveCourseItem = giveCourseItem;
