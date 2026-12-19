/**
 * After the exams: Terry Balando and the talisman, the invitation for the workmen, the two
 * winches and their shafts, Doug Deeping, the bricks, the blast and the stone tablet.
 *
 * The temple has two copies, 64 tiles apart: walled off until the blast (north), open after it
 * (south). Landings, animations and the winch lines are from RSProx 232/03229 and 232/03231,
 * which are post-quest; the northern copy's are the same tiles 64 north.
 */
const S = require("./State.DigSite");

const { STAGE, PAGE } = S;

const WORKMAN_NPC_IDS = new Set([3628, 3630, 3631]);
const DOUG_NPC_ID = 3629;
const TERRY_NPC_ID = 3639;
const WORKMAN_PAGE = "Digsite workman";
const WORKMAN_NPC_ID = 3628;

const WINCHES = {
  2350: { // digwinch1, west
    rope: S.WEST_ROPE_ATTRIBUTE,
    lines: ["You try to climb down the rope.", "You lower yourself into the shaft.", "You find yourself in a cavern..."],
    landing: (stage) => [3369, stage >= STAGE.TABLET ? 9763 : 9827],
  },
  2351: { // digwinch2, north-east
    rope: S.EAST_ROPE_ATTRIBUTE,
    lines: ["You try to climb down the rope...", "You lower yourself into the shaft...", "You find yourself in a cavern."],
    landing: () => [3352, 9817],
    // Wiki (Winch): the private dig's sign, in place of the workman.
    refusal: ["There is a sign on the winch.", "Private area - invitation only."],
  },
};
/** The ropes back up: Doug's shaft (2352) and the temple's (2353). */
const SURFACE = { 2352: [3370, 3427], 2353: [3354, 3417] };
const BRICKS_ID = 2362; // digblastbrick

const ROPE_DOWN_ANIMATION = 832;
const ROPE_UP_ANIMATION = 828;
const AGILITY_LEVEL = 10;
const BLAST_ENTRANCE = [3369, 9827];
const AFTER_BLAST = [3369, 9763];

const TERRY_INTRO = "making-a-discovery-talking-to-terry-again";
const TERRY_TALISMAN = "making-a-discovery-talking-to-terry-balando";
const TERRY_AFTER_INVITATION = "making-a-discovery-talking-to-terry-again-talking-to-terry-after-giving-the-workman-the-invitation";
const TURN_IN = "making-a-discovery-turning-in-the-stone-table";
const BUCKLE_VARIANT = "using-items-using-a-belt-buckle-on-him";

/** Transcript ids. */
const LETTER_HELD = "EuXkaR";
const LETTER_BANKED = "Pm9s8G";
const LETTER_LOST = "15z9zB";
const DOUG_NO_KEY = "d7Muu3";
const DOUG_HAS_KEY = "C9F0Ny";
const DOUG_KEY_MESSAGE = "myn9J4";
const RUN_TO_ENTRANCE = "nPRQNy";
const QUEST_COMPLETE_ACTION = "NwSdYK";

const items = () => S.shared.core.ItemIdentifiers;
const expertLetterGiven = (player) => player.getAttribute(S.EXPERT_LETTER_ATTRIBUTE) === true;

function play(player, npcId, variant, page = PAGE) {
  const { startTranscript } = require("../QuestRuntime");
  startTranscript(S.shared.api, player, npcId, page, variant);
}

function moveTo(player, [x, y]) {
  player.moveTo(new S.shared.core.Location(x, y, 0));
}

/** Terry takes the talisman; the invitation follows his last line (letterLine). */
function takeTalisman(player) {
  S.takeOne(player, items().ANCIENT_TALISMAN);
  S.setFlag(player, S.EXPERT_LETTER_ATTRIBUTE);
}

/** Terry's line that offers the letter. */
const LETTER_OFFER = "You obviously have a keen eye.";

/**
 * Recording 243/920849 tick 3469: the Continue on Terry's last line closes the chat, gives the
 * letter and says "The expert hands you a letter." A player who closes the chat sooner gets the
 * letter from Terry's existing lost-letter answer.
 */
function letterLine(request) {
  if (request.playing?.variant !== TERRY_TALISMAN || request.npcId !== TERRY_NPC_ID ||
    !String(request.text ?? "").startsWith(LETTER_OFFER)) return;
  const { player } = request;
  request.after = () => {
    if (S.stageOf(player) !== STAGE.TALISMAN || !expertLetterGiven(player) || S.owned(player, items().INVITATION_LETTER)) return;
    S.give(player, items().INVITATION_LETTER);
    player.sendMessage("The expert hands you a letter.");
  };
}

const talismanDue = (player) => S.stageOf(player) === STAGE.TALISMAN && !expertLetterGiven(player) &&
  S.held(player, items().ANCIENT_TALISMAN);

function terryVariant(player) {
  if (talismanDue(player)) {
    takeTalisman(player);
    return TERRY_TALISMAN;
  }
  return S.stageOf(player) >= STAGE.SHAFTS ? TERRY_AFTER_INVITATION : TERRY_INTRO;
}

function selectVariant({ npcId, player }) {
  if (npcId === TERRY_NPC_ID) return terryVariant(player);
  if (npcId === DOUG_NPC_ID) return "making-a-discovery-talking-to-doug-deeping";
  if (WORKMAN_NPC_IDS.has(npcId)) {
    const variant = S.stageOf(player) >= STAGE.COMPLETE ? "after-the-dig-site" : "standard-dialogue";
    return { page: WORKMAN_PAGE, variant };
  }
  return null;
}

function answerCondition({ player, npcId, stepId }) {
  const I = items();
  if (npcId === TERRY_NPC_ID) {
    if (stepId === LETTER_HELD) return S.held(player, I.INVITATION_LETTER);
    if (stepId === LETTER_BANKED) return S.banked(player, I.INVITATION_LETTER);
    if (stepId === LETTER_LOST) {
      return S.stageOf(player) === STAGE.TALISMAN && expertLetterGiven(player) && !S.owned(player, I.INVITATION_LETTER);
    }
  }
  if (npcId === DOUG_NPC_ID) {
    if (stepId === DOUG_NO_KEY) return !S.owned(player, I.CHEST_KEY_2);
    if (stepId === DOUG_HAS_KEY) return S.owned(player, I.CHEST_KEY_2);
  }
  return null;
}

function handleChosenCondition({ player, npcId, stepId }) {
  if (npcId === TERRY_NPC_ID && stepId === LETTER_LOST) S.give(player, items().INVITATION_LETTER);
}

function finishQuest(player) {
  if (S.stageOf(player) !== STAGE.TABLET || !S.takeOne(player, items().STONE_TABLET)) return;
  // The ropes come off the winches, and with the tablet gone from the pack it is back on its plinth
  // (varp 135 after the quest, RSProx 232/03231).
  for (const attribute of [S.WEST_ROPE_ATTRIBUTE, S.EAST_ROPE_ATTRIBUTE]) player.setAttribute(attribute, false);
  S.shared.quest.complete(player);
}

/** The blast: the player runs for the entrance, and comes round in the opened temple. */
function blowTheBricks(player, event) {
  event.handled = true;
  // The runtime closes the chatbox, runs this, and carries the transcript on when it resumes.
  event.wait = (resume) => {
    moveTo(player, BLAST_ENTRANCE);
    const entrance = player.getLocation().clone();
    S.later(player, 3, () => {
      S.setStage(player, STAGE.TABLET);
      // A player who teleported away meanwhile stays where they went.
      if (player.getLocation().equals(entrance)) moveTo(player, AFTER_BLAST);
      resume();
    });
  };
}

function handleAction(event) {
  const { player, npcId, stepId } = event;
  if (npcId === TERRY_NPC_ID && stepId === QUEST_COMPLETE_ACTION) return finishQuest(player);
  if (npcId === DOUG_NPC_ID && stepId === DOUG_KEY_MESSAGE) return S.give(player, items().CHEST_KEY_2);
  if (stepId === RUN_TO_ENTRANCE && S.stageOf(player) === STAGE.FUSE) blowTheBricks(player, event);
}

/** The letter on a workman, and the talisman, letter or tablet shown to Terry. */
function handleItemOnNpc(event) {
  const { player, itemId } = event;
  const targetId = event.npcId ?? event.target?.getId?.();
  const I = items();
  if (itemId === I.INVITATION_LETTER && WORKMAN_NPC_IDS.has(targetId)) {
    event.handled = true;
    if (S.stageOf(player) >= STAGE.SHAFTS) {
      return play(player, targetId, "making-a-discovery-talking-to-terry-again-using-a-second-invitation-on-a-workman");
    }
    if (S.stageOf(player) !== STAGE.TALISMAN || !expertLetterGiven(player)) return;
    S.takeOne(player, I.INVITATION_LETTER);
    S.setStage(player, STAGE.SHAFTS);
    return play(player, targetId, "making-a-discovery-talking-to-terry-again-giving-a-workman-the-invitation");
  }
  if (targetId !== TERRY_NPC_ID) return;
  if (itemId === I.ANCIENT_TALISMAN && talismanDue(player)) {
    event.handled = true;
    takeTalisman(player);
    play(player, targetId, TERRY_TALISMAN);
  } else if (itemId === I.INVITATION_LETTER) {
    event.handled = true;
    play(player, targetId, "making-a-discovery-talking-to-terry-again-using-the-invitation-on-terry");
  } else if (itemId === I.STONE_TABLET && S.stageOf(player) === STAGE.TABLET) {
    event.handled = true;
    play(player, targetId, TURN_IN);
  } else if (itemId === I.BELT_BUCKLE) {
    // Recorded (rsprox 227/00090 t7651): the buckle stays, the medium task lands as Terry's line shows,
    // after the player's own line is continued (see buckleLine).
    event.handled = true;
    play(player, targetId, BUCKLE_VARIANT, "Terry Balando");
  }
}

/** Before the invitation: the western winch gets a workman's word, the private dig's a sign. */
function refusedAtWinch(player, winch) {
  if (S.stageOf(player) >= STAGE.SHAFTS) return false;
  if (winch.refusal) for (const line of winch.refusal) player.sendMessage(line);
  else play(player, WORKMAN_NPC_ID, "standard-dialogue-trying-to-use-the-western-winch-before-getting-permission", WORKMAN_PAGE);
  return true;
}

function climbDown(player, winch) {
  const { Animation, Skill } = S.shared.core;
  if (player.getSkillManager().getCurrentLevel(Skill.AGILITY) < AGILITY_LEVEL) {
    player.sendMessage(`You need an Agility level of ${AGILITY_LEVEL} to squeeze down the shaft.`);
    return;
  }
  const [trying, lowering, arrived] = winch.lines;
  player.sendMessage(trying);
  player.sendMessage(lowering);
  player.performAnimation(new Animation(ROPE_DOWN_ANIMATION));
  S.laterIfStill(player, 3, () => {
    // A tablet lost since (dropped, or on death) is back on its plinth.
    S.syncVarbits(player);
    moveTo(player, winch.landing(S.stageOf(player)));
    player.sendMessage(arrived);
  });
}

function operateWinch({ player, objectId }) {
  const winch = WINCHES[objectId];
  if (!winch) return false;
  if (refusedAtWinch(player, winch)) return true;
  if (player.getAttribute(winch.rope) === true) {
    climbDown(player, winch);
    return true;
  }
  player.sendMessage("You operate the winch.");
  player.sendMessage("The bucket descends, but does not reach the bottom.");
  player.performAnimation(new S.shared.core.Animation(ROPE_DOWN_ANIMATION));
  S.dialogue(player, S.playerSays("Hey, I think I could fit down here. I need something to help me get all the way down."));
  return true;
}

/** A rope on the winch is tied to the bucket during the quest; afterwards it goes straight down. */
function ropeOnWinch(player, winch) {
  if (refusedAtWinch(player, winch)) return;
  if (S.stageOf(player) >= STAGE.COMPLETE || player.getAttribute(winch.rope) === true) return climbDown(player, winch);
  if (!S.takeOne(player, items().ROPE)) return;
  S.setFlag(player, winch.rope);
  player.sendMessage("You tie the rope to the bucket.");
}

function climbRope({ player, objectId }) {
  const surface = SURFACE[objectId];
  if (!surface) return false;
  player.performAnimation(new S.shared.core.Animation(ROPE_UP_ANIMATION));
  S.laterIfStill(player, 1, () => moveTo(player, surface));
  return true;
}

function searchBricks({ player, objectId }) {
  if (objectId !== BRICKS_ID) return false;
  if (S.stageOf(player) === STAGE.SHAFTS) S.setFlag(player, S.BRICKS_SEARCHED_ATTRIBUTE);
  S.dialogue(player, S.playerSays("Hmmm, there's a room past these bricks. If I could move them out of the way then " +
    "I could find out what's inside. Maybe there's someone around here who can help..."));
  return true;
}

const isPickaxe = (itemId) => String(S.shared.core.ItemDefinition.forId(itemId)?.getName?.() ?? "")
  .toLowerCase().endsWith("pickaxe");

function itemOnBricks(player, itemId) {
  const I = items();
  const stage = S.stageOf(player);
  if (itemId === I.CHEMICAL_COMPOUND && stage === STAGE.SHAFTS) {
    S.takeOne(player, itemId);
    S.setStage(player, STAGE.FUSE);
    play(player, DOUG_NPC_ID, "making-a-discovery-spreading-the-mixture");
  } else if (itemId === I.TINDERBOX && stage === STAGE.FUSE) {
    play(player, DOUG_NPC_ID, "making-a-discovery-lighting-the-mixture");
  } else if (itemId === I.TINDERBOX && stage === STAGE.SHAFTS) {
    play(player, DOUG_NPC_ID, "making-a-discovery-creating-the-explosive-using-a-tinderbox-on-the-bricks-before-pouring-the-mixture-on-them");
  } else if (itemId === I.ROCK_PICK) {
    play(player, DOUG_NPC_ID, "making-a-discovery-creating-the-explosive-using-a-rock-pick-on-the-bricks");
  } else if (isPickaxe(itemId)) {
    play(player, DOUG_NPC_ID, "making-a-discovery-creating-the-explosive-using-a-pickaxe-on-the-bricks");
  } else {
    return false;
  }
  return true;
}

function handleItemOnObject(event) {
  const { player, itemId, objectId } = event;
  if (WINCHES[objectId] && itemId === items().ROPE) {
    event.handled = true;
    ropeOnWinch(player, WINCHES[objectId]);
  } else if (objectId === BRICKS_ID) {
    event.handled = itemOnBricks(player, itemId);
  }
}

function takeTablet({ player }) {
  const tablet = items().STONE_TABLET;
  if (S.stageOf(player) < STAGE.TABLET || S.owned(player, tablet)) return false;
  if (player.getInventory().getFreeSlots() === 0) {
    player.getInventory().full();
    return true;
  }
  player.getInventory().adds(tablet, 1);
  player.sendMessage("You pick the stone tablet up.");
  S.syncVarbits(player);
  return true;
}

function readInvitation({ player, itemId }) {
  if (itemId !== items().INVITATION_LETTER) return false;
  play(player, TERRY_NPC_ID, "making-a-discovery-talking-to-terry-again-reading-the-invitation");
  return true;
}

function readTablet({ player, itemId }) {
  if (itemId !== items().STONE_TABLET) return false;
  play(player, TERRY_NPC_ID, "making-a-discovery-reading-the-stone-tablet");
  return true;
}

/** The belt buckle's league task is credited as Terry's line appears, not when the buckle is used. */
function buckleLine(request) {
  if (request.playing?.variant !== BUCKLE_VARIANT || request.npcId !== TERRY_NPC_ID || typeof request.step?.npc !== "string") return;
  request.before = () => S.shared.api.emitCustomEvent("league:complete-task", { player: request.player, id: "provide-terry-a-buckle" });
}

function attach(api) {
  for (const attribute of [S.EXPERT_LETTER_ATTRIBUTE, S.WEST_ROPE_ATTRIBUTE, S.EAST_ROPE_ATTRIBUTE,
    S.BRICKS_SEARCHED_ATTRIBUTE]) api.persistAttribute(attribute, false);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnObject(handleItemOnObject);
  api.onObjectInteraction("Winch", { Operate: operateWinch });
  api.onObjectInteraction("Rope", { "Climb-up": climbRope });
  api.onObjectInteraction("Brick", { Search: searchBricks });
  api.onObjectInteraction("Stone Tablet", { Take: takeTablet });
  api.onItemAction("Invitation letter", { Read: readInvitation });
  api.onItemAction("Stone tablet", { Read: readTablet });
  api.onCustomEvent("npc-dialogue:condition", handleChosenCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", buckleLine);
  api.onCustomEvent("npc-dialogue:line", letterLine);
}

module.exports = { attach, selectVariant, answerCondition };
