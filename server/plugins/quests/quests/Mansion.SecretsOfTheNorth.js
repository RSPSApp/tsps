/**
 * Secrets of the North at the Carnillean Mansion (capture 1694): the guard and the quest start,
 * the crime scene in the player's own copy of the upstairs (ticks 5973-6158), questioning the
 * family, the hidden room beneath the kitchen with its lock-picking chest and the dusty scroll,
 * and the last report to the guard.
 */
const { createQuestLockpicking } = require("../QuestLockpicking");
const { questStartMessage } = require("../QuestRuntime");
const { STAGE, EVIDENCE, TOLD, FAMILY, ATTRIBUTE } = require("./Stages.SecretsOfTheNorth");

const START_HOOK = "quest:secrets-of-the-north:start";
const SCENE = "sotn-crime-scene";

/** Mansion NPCs. The world guard is the multi 11973, which shows 12087 outside the investigation. */
const GUARD_UPSTAIRS = 12045;
const GUARD_IDS = new Set([1200, 12045, 12087, 12088]);
const CLAUS = 1199;
const PHILIPE = 1201;
const HENRYETA_IDS = new Set([1202, 12101]);

const ITEM = Object.freeze({
  AMULET: 27594,
  DUSTY_SCROLL: 27595,
  COINS: 995,
  LOCKPICKS: [1523, 13883, 28415],
});

/** The upstairs crime scene's copy, in the mansion's own tiles (live's build area). */
const SCENE_BOUNDS = [[2552, 2592, 3248, 3296, 1], [2552, 2592, 3248, 3296, 2]];
const SOURCE_CHUNK = [315, 402];
const ARRIVAL = [2569, 3267, 1];
const DOWNSTAIRS = [2569, 3271, 0];
const GUARD_TILE = [2571, 3267, 1];
const GUARD_FACES = [2561, 3267];
/** Locs live adds to the copy (capture tick 5973), and the chest left broken upstairs. */
const SCENE_LOCS = [
  [653, [2573, 3269, 1], 22, 1],
  [654, [2574, 3269, 1], 22, 3],
  [46564, [2573, 3269, 1], 10, 3], // Sir Ceril
  [46862, [2571, 3268, 1], 0, 1],
  [46849, [2573, 3270, 1], 10, 1],
  [44066, [2572, 3268, 1], 0, 0],
  [46569, [2575, 3268, 1], 4, 2], // broken window
  [46571, [2575, 3268, 1], 22, 0],
  [46572, [2571, 3269, 2], 10, 1], // broken chest
];

const STAIRS_UP = 46704;
const STAIRS_DOWN = 46705;
const STAIRS_TILE = [2568, 3268];
const LADDER_UP = 16683;
const LADDER_DOWN = 16679;
const LADDER_FOOT = [2572, 3271, 1];
const LADDER_TOP = [2572, 3271, 2];
const CLIMB_UP_ANIM = 828;
const CLIMB_DOWN_ANIM = 827;

const CORPSE = 46564;
const WINDOW = 46569;
const BROKEN_CHEST = 46572;
/** The false wall: the multi parent and its Knock-at form. */
const FALSE_WALL_IDS = new Set([46902, 46707]);
const FALSE_WALL_TILE = [2572, 3270, 1];
const WALL_OPEN = 38848;
const WALL_OPEN_LEAF = 2855;
const WALL_SOUND = 62;
const WALL_PROMPT = "Push against the wall?";
const PUSH_HOOK = "secrets-of-the-north:push-wall";

const SHELVES = 46589;
const KITCHEN_DOOR = 46897;
const ROOM_DOOR = 46898;
const HIDDEN_CHEST = 46899;
const HIDDEN_CHEST_TILE = [2535, 9621, 0];
const CHEST_OPEN = 46595;
const ROOM_ARRIVAL = [2533, 9618, 0];
const KITCHEN_RETURN = [2544, 9697, 0];
const BUTTON_SOUND = 2419;
const PICK_ANIM = 536;
const SCROLL_INTERFACE = 815;

const REPORT = "a-death-in-the-family-talking-to-the-carnillean-guard-after-inspecting-the-crime-scene";
const ASKED_AGAIN = "the-mysterious-benefactor-talking-to-the-carnillean-guard-after-being-allowed-to-question-the-family";
/** The three findings, by the words their options start with, and the step this plugin ends each with. */
const FINDINGS = [
  { words: "The window", action: "secrets-of-the-north:reported-window" },
  { words: "Ceril was", action: "secrets-of-the-north:reported-body" },
  { words: "A hidden room", action: "secrets-of-the-north:reported-room" },
];

/**
 * The report's menu as live offers it (capture ticks 6097-6125): the three findings but the one just
 * given, "I have to go.", and "I think that's everything." first once all three are told.
 * osrsreboxed-db#180 exports it as one menu, which the runtime plays as it is. Until that export is
 * imported, the older one has the wiki's repeated menu merged into one with duplicate "same as above"
 * entries, and the menu is put together here from its answered options.
 */
function reportMenu(steps, { allTold, last = null, lead = false }) {
  const at = steps.findIndex((step) => step.type === "choice");
  if (at < 0 || !steps[at].options.some((option) => option.steps?.[0]?.type === "jump")) return steps;
  const answered = steps[at].options.filter((option) => option.steps?.[0]?.type !== "jump");
  const answer = (words) => answered.find((option) => option.text.startsWith(words));
  const plain = (option, extra = []) => ({
    text: option.text,
    steps: [...option.steps.filter((step) => step.type !== "jump"), ...extra],
  });
  const everything = answer("I think that's everything");
  const options = [];
  if (allTold && everything) options.push(plain(everything));
  for (const finding of FINDINGS) {
    const option = finding.action !== last && answer(finding.words);
    if (option) options.push(plain(option, [{ type: "action", id: finding.action }]));
  }
  const leave = answer("I have to go");
  if (leave) options.push(plain(leave));
  return [...(lead ? steps.slice(0, at) : []), { type: "choice", options }];
}

/** Picked from the capture's order: five pin values, digits 1-5 in each of the six pins. */
const randomCombination = () => {
  let code = 0;
  for (let pin = 0; pin < 6; pin++) code += (1 + Math.floor(Math.random() * 5)) * 6 ** pin;
  return code;
};

module.exports = function createMansion(ctx) {
  const { api, scenes } = ctx;
  const { Location } = ctx.core;
  const reading = new WeakSet();
  const lockpicking = createQuestLockpicking(api, {
    activePins: 6,
    target: randomCombination,
    onSolved: chestSolved,
    failSound: 2402,
  });

  const stage = ctx.stage;
  const hasLockpick = (player) => ITEM.LOCKPICKS.some((id) => ctx.has(player, id));

  function meetsRequirements(player) {
    const { Skill } = ctx.core;
    const skills = player.getSkillManager();
    return skills.getMaxLevel(Skill.AGILITY) >= 69
      && skills.getMaxLevel(Skill.THIEVING) >= 64
      && skills.getMaxLevel(Skill.HUNTER) >= 56
      && ["making_friends_with_my_arm", "devious_minds", "hazeel_cult", "the_generals_shadow"]
        .every((key) => ctx.isQuestComplete(player, key));
  }

  // ------------------------------------------------------------------ the guard

  /** The start conversation's "Yes." branch, for a player who left before the guard went up. */
  const afterYes = (steps) => steps.find((step) => step.type === "choice")?.options
    ?.find((option) => option.hook === START_HOOK)?.steps ?? steps;

  function guardVariant(player) {
    const at = stage(player);
    if (at >= STAGE.COMPLETE) return "post-quest-talking-to-the-guard-post-quest";
    if (at >= STAGE.AFTERMATH) return "more-mahjarrat-more-problems-talking-to-the-guard";
    if (at >= STAGE.SCROLL) return "the-mysterious-benefactor-talking-to-the-carnillean-guard-after-obtaining-the-dusty-scroll";
    if (at >= STAGE.FAMILY) return null;
    if (at >= STAGE.INVESTIGATE) return "the-mysterious-benefactor-talking-to-the-carnillean-guard";
    if (at >= STAGE.CULT) return "on-the-trail-talking-to-the-carnillean-guard-after-the-conversation-with-evelot";
    if (at >= STAGE.BRIBE_ASKED) return "on-the-trail-talking-to-the-carnillean-guard-after-talking-to-the-barman";
    if (at >= STAGE.BAR) return "a-death-in-the-family-talking-to-the-carnillean-guard-after-he-mentions-the-bar";
    if (at >= STAGE.REPORTED) return "a-death-in-the-family-talking-to-the-carnillean-guard-after-saying-you-have-gone-over-everything";
    if (at >= STAGE.REPORTING && (ctx.bits(player, ATTRIBUTE.TOLD) & TOLD.ALL) === TOLD.ALL) {
      return "a-death-in-the-family-talking-to-the-carnillean-guard-after-telling-him-the-three-options";
    }
    if (at >= STAGE.INSPECTED) return REPORT;
    if (at >= STAGE.CRIME_SCENE) return "a-death-in-the-family-talking-to-the-carnillean-guard-upstairs-talking-to-the-guard-again";
    return "a-death-in-the-family-talking-to-the-carnillean-guard-upstairs";
  }

  function talkGuard({ player, npcId }) {
    if (!GUARD_IDS.has(npcId)) return false;
    const at = stage(player);
    if (at === 0) {
      // Not eligible: the guard keeps whatever he says for Hazeel Cult.
      if (!meetsRequirements(player)) return false;
      ctx.play(player, npcId, "a-death-in-the-family-talking-to-the-carnillean-guard");
      return true;
    }
    if (at === STAGE.STARTED) {
      ctx.play(player, npcId, "a-death-in-the-family-talking-to-the-carnillean-guard", afterYes);
      return true;
    }
    const variant = guardVariant(player);
    if (variant === REPORT) {
      report(player, npcId, { lead: true });
      return true;
    }
    if (variant === null) {
      // Capture tick 6699: asked again before Claus has said anything. The export has it from #180 on.
      if (!ctx.play(player, npcId, ASKED_AGAIN)) {
        ctx.npcLine(player, npcId, "Hello there. If you wish to ask some questions, you'll find Lady Carnillean and "
          + "Philipe just inside. There's also Claus, who's down in the kitchen.");
      }
      return true;
    }
    ctx.play(player, npcId, variant);
    return true;
  }

  const allTold = (player) => (ctx.bits(player, ATTRIBUTE.TOLD) & TOLD.ALL) === TOLD.ALL;

  function report(player, npcId, options) {
    ctx.play(player, npcId, REPORT, (steps) => reportMenu(steps, { allTold: allTold(player), ...options }));
  }

  /**
   * The exported menu, shown again after a finding: live offers the other findings and "I have to go.",
   * not the one just given (capture ticks 6097-6125), where the export's "other" would offer it too.
   */
  function reportMenuAgain(notice) {
    const given = FINDINGS.some((finding) => notice.chosen?.startsWith(finding.words));
    if (notice.npcId !== GUARD_UPSTAIRS || notice.via !== "other" || !given || !notice.options?.some((option) => option.text === notice.chosen)) return;
    notice.options = notice.options.filter((option) => option.text !== notice.chosen);
  }

  /** After a finding is given, the menu again without it. */
  const reported = Object.fromEntries(FINDINGS.map((finding) => [finding.action, ({ player, npcId }) =>
    report(player, npcId ?? GUARD_UPSTAIRS, { last: finding.action })]));

  function startQuest(player) {
    if (stage(player) !== 0) return;
    if (!meetsRequirements(player)) {
      player.sendMessage("You do not meet all of the requirements to start the Secrets of the North quest.");
      return;
    }
    ctx.setStage(player, STAGE.STARTED);
    player.sendMessage(questStartMessage(player, "Secrets of the North"));
  }

  /** "The guard heads upstairs.": behind a fade, he is gone when it lifts (capture ticks 5961-5965). */
  function guardLeaves(event) {
    const { player } = event;
    event.box = { statement: true, holdTicks: 4 };
    if (stage(player) !== STAGE.STARTED) return;
    scenes.fade(player, true);
    ctx.later(player, 3, () => ctx.advance(player, STAGE.GUARD_UPSTAIRS));
    ctx.later(player, 4, () => scenes.fade(player, false));
  }

  // ------------------------------------------------------------------ the upstairs crime scene

  const crimeSceneOpen = (player) => {
    const at = stage(player);
    return at >= STAGE.GUARD_UPSTAIRS && at <= STAGE.BAR;
  };

  function openCrimeScene(player) {
    const scene = scenes.open(player, SCENE, SCENE_BOUNDS, { canTeleport: () => null },
      { instance: { sourceChunk: SOURCE_CHUNK }, at: ARRIVAL, exit: DOWNSTAIRS });
    for (const [id, tile, type, face] of SCENE_LOCS) ctx.sceneLoc(scene, id, tile, type, face);
    scenes.actor(scene, GUARD_UPSTAIRS, GUARD_TILE, GUARD_FACES);
  }

  function leaveCrimeScene(player) {
    scenes.end(player, false);
    player.moveTo(new Location(...DOWNSTAIRS));
  }

  function climb(player, tile, animation) {
    ctx.anim(player, animation);
    ctx.later(player, 1, () => scenes.place(player, tile));
  }

  /** Stairs and ladders: into and out of the copy, and between its floors. */
  function claimClimb(request) {
    if (request.handled) return;
    const { player, objectId, object } = request;
    if (!player) return;
    if (ctx.sceneName(player) !== SCENE) {
      const at = object?.getLocation?.();
      if (objectId !== STAIRS_UP || !crimeSceneOpen(player)) return;
      if (!at || at.getX() !== STAIRS_TILE[0] || at.getY() !== STAIRS_TILE[1] || at.getZ() !== 0) return;
      request.handled = true;
      openCrimeScene(player);
      return;
    }
    if (objectId === STAIRS_DOWN) leaveCrimeScene(player);
    else if (objectId === LADDER_UP) climb(player, LADDER_TOP, CLIMB_UP_ANIM);
    else if (objectId === LADDER_DOWN) climb(player, LADDER_FOOT, CLIMB_DOWN_ANIM);
    else return;
    request.handled = true;
  }

  /** The hidden room's ladder is used from the tile beside it, as live walks there. */
  function routeLadder(event) {
    const { player, objectId } = event;
    if (!player || ctx.sceneName(player) !== SCENE) return;
    const target = objectId === LADDER_UP ? LADDER_FOOT : objectId === LADDER_DOWN ? LADDER_TOP : null;
    if (!target) return;
    const at = scenes.tileFor(player, target);
    event.destination = { x: at.getX(), y: at.getY(), z: at.getZ() };
  }

  function markEvidence(player, piece) {
    if (stage(player) < STAGE.CRIME_SCENE) return;
    ctx.addBits(player, ATTRIBUTE.EVIDENCE, piece);
    if (ctx.bits(player, ATTRIBUTE.EVIDENCE) === EVIDENCE.ALL) ctx.advance(player, STAGE.INSPECTED);
  }

  /** The bookcase swings open and the player walks through (capture ticks 6011-6013). */
  function passWall(player) {
    const [x, y, z] = FALSE_WALL_TILE;
    const south = ctx.source(player, player.getLocation()).getY() <= y;
    ctx.flashLoc(player, WALL_OPEN, [x, y, z], 0, 1, 2, 46902);
    ctx.flashLoc(player, WALL_OPEN_LEAF, [x, y + 1, z], 0, 2, 2);
    ctx.sound(player, WALL_SOUND);
    ctx.forceWalk(player, [x, south ? y + 1 : y, z]);
  }

  /** The knock's transcript, its "Yes." pushing the wall. */
  const withPushHook = (steps) => steps.map((step) => step.type !== "choice" || step.prompt !== WALL_PROMPT ? step : {
    ...step,
    options: step.options.map((option) => option.text === "Yes." ? { ...option, hook: PUSH_HOOK } : option),
  });

  function knockWall(player) {
    const [, y] = FALSE_WALL_TILE;
    const inside = ctx.source(player, player.getLocation()).getY() > y;
    // From the hidden side, and once the wall has been found, it just opens (capture tick 6028).
    if (inside || ctx.bits(player, ATTRIBUTE.EVIDENCE) & EVIDENCE.WALL) {
      passWall(player);
      return;
    }
    ctx.play(player, GUARD_UPSTAIRS, "a-death-in-the-family-knocking-at-the-false-wall", withPushHook);
  }

  function pushWall(player) {
    if (ctx.sceneName(player) !== SCENE) return;
    passWall(player);
    markEvidence(player, EVIDENCE.WALL);
  }

  function sceneObject(player, id) {
    if (id === CORPSE) {
      ctx.play(player, GUARD_UPSTAIRS, stage(player) < STAGE.CRIME_SCENE
        ? "a-death-in-the-family-inspecting-sir-ceril-carnillean-before-talking-to-the-guard"
        : "a-death-in-the-family-inspecting-sir-ceril-s-corpse");
      return true;
    }
    if (id === WINDOW) {
      ctx.play(player, GUARD_UPSTAIRS, "a-death-in-the-family-inspecting-the-broken-window");
      return true;
    }
    if (id === BROKEN_CHEST) {
      ctx.play(player, GUARD_UPSTAIRS, "a-death-in-the-family-inspecting-the-chest");
      return true;
    }
    if (FALSE_WALL_IDS.has(id)) {
      knockWall(player);
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ the family

  function familyVariant(who, at) {
    if (at >= STAGE.COMPLETE) return `post-quest-talking-to-${who}-post-quest`;
    if (at < STAGE.GUARD_UPSTAIRS) return `pre-quest-talking-to-${who}`;
    if (at < STAGE.CULT) return `a-death-in-the-family-talking-to-${who}-after-learning-of-the-death`;
    if (at < STAGE.FAMILY) return `the-mysterious-benefactor-talking-to-${who}-before-talking-to-the-guard`;
    return null;
  }

  /** A family member's pre-quest words only once Hazeel Cult's own are done. */
  const familyOwned = (player) => stage(player) > 0 || ctx.isQuestComplete(player, "hazeel_cult");

  function talkClaus({ player, npcId }) {
    if (npcId !== CLAUS || !familyOwned(player)) return false;
    const at = stage(player);
    let variant = familyVariant("claus-the-chef", at);
    if (!variant) {
      if (at >= STAGE.SCROLL) variant = "the-mysterious-benefactor-talking-to-claus-the-chef-after-obtaining-the-dusty-scroll";
      else if (at >= STAGE.HIDDEN_ROOM) variant = "the-mysterious-benefactor-talking-to-claus-the-chef-after-visiting-the-secret-room";
      else if (at >= STAGE.SHADOW) variant = "the-mysterious-benefactor-talking-to-claus-the-chef-talking-to-claus-the-chef-again";
      else variant = "the-mysterious-benefactor-talking-to-claus-the-chef";
    }
    ctx.play(player, npcId, variant);
    return true;
  }

  function talkRelative(player, npcId, who, flag) {
    if (!familyOwned(player)) return false;
    const at = stage(player);
    let variant = familyVariant(who, at);
    if (!variant) {
      variant = `the-mysterious-benefactor-talking-to-${who}`;
      ctx.addBits(player, ATTRIBUTE.FAMILY, flag);
    }
    ctx.play(player, npcId, variant);
    return true;
  }

  const talkHenryeta = ({ player, npcId }) =>
    HENRYETA_IDS.has(npcId) && talkRelative(player, npcId, "henryeta-carnillean", FAMILY.WIFE);

  const talkPhilipe = ({ player, npcId }) =>
    npcId === PHILIPE && talkRelative(player, npcId, "philipe-carnillean", FAMILY.SON);

  // ------------------------------------------------------------------ the hidden room

  function movePassage(player, destination, onArrival) {
    scenes.fade(player, true);
    ctx.later(player, 2, () => {
      player.moveTo(new Location(...destination));
      onArrival?.();
    });
    ctx.later(player, 3, () => scenes.fade(player, false));
  }

  /** "You go through the passage ...": a fade with its box held until the player is through. */
  function passageBox(event, destination, onArrival) {
    event.box = { statement: true, holdTicks: 3 };
    movePassage(event.player, destination, onArrival);
  }

  function kitchenObject(player, id) {
    const at = stage(player);
    if (id === SHELVES) {
      if (at < STAGE.SHADOW || at >= STAGE.HIDDEN_ROOM) return false;
      ctx.play(player, CLAUS, "the-mysterious-benefactor-searching-the-south-west-cooking-shelves");
      return true;
    }
    if (id === KITCHEN_DOOR || id === ROOM_DOOR) {
      if (at < STAGE.BUTTON || at >= STAGE.COMPLETE) return false;
      ctx.play(player, CLAUS, at === STAGE.BUTTON
        ? "the-mysterious-benefactor-inspecting-the-wall-before-entering-the-hidden-room"
        : "the-mysterious-benefactor-inspecting-the-wall-after-entering-the-hidden-room");
      return true;
    }
    if (id === HIDDEN_CHEST) {
      if (at < STAGE.HIDDEN_ROOM || at >= STAGE.COMPLETE) return false;
      openHiddenChest(player);
      return true;
    }
    return false;
  }

  function openHiddenChest(player) {
    if (ctx.has(player, ITEM.DUSTY_SCROLL) || stage(player) >= STAGE.SCROLL) {
      ctx.play(player, CLAUS, "the-mysterious-benefactor-searching-the-chest-after-it-is-unlocked");
      return;
    }
    ctx.advance(player, STAGE.CHEST);
    if (!hasLockpick(player)) {
      ctx.play(player, CLAUS, "the-mysterious-benefactor-picklocking-the-chest");
      return;
    }
    lockpicking.open(player);
  }

  function chestSolved(player) {
    ctx.anim(player, PICK_ANIM, 10);
    ctx.sound(player, BUTTON_SOUND);
    ctx.sound(player, 52, 10);
    ctx.sound(player, 51, 45);
    ctx.flashLoc(player, CHEST_OPEN, HIDDEN_CHEST_TILE, 10, 2, 2, HIDDEN_CHEST);
    ctx.play(player, CLAUS, "the-mysterious-benefactor-picklocking-the-chest");
  }

  function takeScroll(event) {
    ctx.give(event.player, ITEM.DUSTY_SCROLL);
    ctx.advance(event.player, STAGE.SCROLL);
    ctx.asBox(event, ITEM.DUSTY_SCROLL);
  }

  function inspectScroll({ player }) {
    player.getPacketSender().sendInterface(SCROLL_INTERFACE);
    if (stage(player) !== STAGE.SCROLL) return;
    ctx.setStage(player, STAGE.SCROLL_READ);
    reading.add(player);
  }

  function scrollClosed({ player, interfaceId }) {
    if (interfaceId !== SCROLL_INTERFACE || !reading.delete(player)) return;
    ctx.play(player, GUARD_UPSTAIRS, "the-mysterious-benefactor-reading-the-scroll");
  }

  // ------------------------------------------------------------------ transcript steps

  const box = (event) => ctx.asBox(event);
  const evidenceBox = (piece) => (event) => {
    ctx.asBox(event);
    markEvidence(event.player, piece);
  };

  const actions = {
    ...reported,
    MFHufR: box, // the guard leans in
    "5BCL1h": box, // pleading look
    ZXfzS0: guardLeaves,
    kSSea9: evidenceBox(EVIDENCE.BODY),
    dEf_k3: evidenceBox(EVIDENCE.WINDOW),
    iHp8Db: evidenceBox(EVIDENCE.CHEST),
    VKTCTa: evidenceBox(EVIDENCE.CHEST),
    HJ2S0x: box, // the false wall, marked as it is pushed
    r7ksPz: box,
    w415Kw: (event) => ctx.asBox(event, ITEM.AMULET),
    "-UE6MH": box,
    zJc3Yx: (event) => {
      ctx.asBox(event);
      ctx.sound(event.player, BUTTON_SOUND);
      ctx.advance(event.player, STAGE.BUTTON);
    },
    "8QrPbp": (event) => passageBox(event, ROOM_ARRIVAL, () => ctx.advance(event.player, STAGE.HIDDEN_ROOM)),
    cWWC5j: (event) => passageBox(event, ROOM_ARRIVAL),
    nwF5Kh: (event) => passageBox(event, KITCHEN_RETURN),
    ZxIdC0: box,
    "8ux7U4": box,
    jsLvFc: box,
    iR03de: box,
    z_T8BY: takeScroll,
    JsBkbT: takeScroll,
    uUYIAn: ({ player }) => {
      if (stage(player) >= STAGE.AFTERMATH && !ctx.quest.isComplete(player)) ctx.quest.complete(player);
    },
  };

  const told = (flag) => (player) => {
    if (stage(player) === STAGE.REPORTING) ctx.addBits(player, ATTRIBUTE.TOLD, flag);
  };
  const reach = (value, from) => (player) => {
    if (stage(player) === from) ctx.setStage(player, value);
  };
  /** The lines live moves the stage on (capture ticks 5989-6727). */
  const lines = [
    ["There's a few other things to note", reach(STAGE.CRIME_SCENE, STAGE.GUARD_UPSTAIRS)],
    ["Find anything of note?", reach(STAGE.REPORTING, STAGE.INSPECTED)],
    ["The window was broken from the outside.", told(TOLD.WINDOW)],
    ["Ceril was stabbed from behind.", told(TOLD.BODY)],
    ["A hidden room above us was broken into.", told(TOLD.CHEST)],
    ["So someone broke in from the outside, something may", reach(STAGE.REPORTED, STAGE.REPORTING)],
    ["If you want a place to start", reach(STAGE.BAR, STAGE.REPORTED)],
    ["Go right ahead. Lady Carnillean", reach(STAGE.FAMILY, STAGE.INVESTIGATE)],
    ["Well... I thought I saw this shadow", reach(STAGE.SHADOW, STAGE.FAMILY)],
  ];

  function condition(text, player) {
    if (text.includes("third piece of evidence")) return ctx.bits(player, ATTRIBUTE.EVIDENCE) === EVIDENCE.ALL;
    if (text.includes("gone through the three options")) return (ctx.bits(player, ATTRIBUTE.TOLD) & TOLD.ALL) === TOLD.ALL;
    if (text.includes("no lockpick")) return !hasLockpick(player);
    if (text.includes("already has the scroll")) return ctx.has(player, ITEM.DUSTY_SCROLL);
    if (text.includes("no inventory space")) return player.getInventory().getFreeSlots() === 0;
    const inKitchen = ctx.source(player, player.getLocation()).getY() >= 9650;
    if (text.includes("when entering the hidden room")) return inKitchen;
    if (text.includes("when leaving the hidden room")) return !inKitchen;
    return null;
  }

  function object({ player }, id) {
    if (ctx.sceneName(player) === SCENE) return sceneObject(player, id);
    return kitchenObject(player, id);
  }

  return {
    talk: {
      Guard: talkGuard,
      "Claus the Chef": talkClaus,
      "Henryeta Carnillean": talkHenryeta,
      "Philipe Carnillean": talkPhilipe,
    },
    hooks: { [START_HOOK]: startQuest, [PUSH_HOOK]: pushWall },
    actions,
    lines,
    condition,
    object,
    itemActions: { [ITEM.DUSTY_SCROLL]: inspectScroll },
    attach() {
      api.onCustomEvent("npc-dialogue:menu", reportMenuAgain);
      api.onCustomEvent("ladders:climb", claimClimb);
      api.onObjectRoute(routeLadder);
      api.onCustomEvent("interface:closed", scrollClosed);
    },
  };
};
