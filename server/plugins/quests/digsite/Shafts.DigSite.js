/**
 * After the exams: Terry Balando and the talisman, the invitation for the workmen, the two
 * winches and their shafts, Doug Deeping, the bricks, the blast and the stone tablet.
 *
 * The temple has two copies, 64 tiles apart: walled off until the blast (north), open after it
 * (south). Landings, animations and the winch lines are from RSProx 232/03229 and 232/03231,
 * which are post-quest; the northern copy's are the same tiles 64 north.
 */
const S = require("./State.DigSite");
const CameraShake = require("../../interface/CameraShake.plugin");
const { holdSceneClicks } = require("../QuestScenes");
const { died } = require("../../world/Landing");

const { STAGE, PAGE } = S;

const WORKMAN_NPC_IDS = new Set([3628, 3630, 3631]);
const DOUG_NPC_ID = 3629;
const TERRY_NPC_ID = 3639;
const WORKMAN_PAGE = "Digsite workman";
const WORKMAN_NPC_ID = 3628;

const WINCHES = {
  2350: { // digwinch1, west
    rope: S.WEST_ROPE_ATTRIBUTE,
    tied: "You tie the rope to the bucket.",
    lines: ["You try to climb down the rope.", "You lower yourself into the shaft.", "You find yourself in a cavern..."],
    landing: (stage) => [3369, stage >= STAGE.TABLET ? 9763 : 9827],
  },
  2351: { // digwinch2, north-east
    rope: S.EAST_ROPE_ATTRIBUTE,
    tied: "You tie the rope to the bucket...",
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
const CLIMB_XP = 2; // each climb down either rope, rsprox.com f363cd11 ticks 3563, 3633 and 3996
const WINCH_CHAT_EXPRESSION = 555; // rsprox.com 28086fb8 ticks 13884-13900
const BRICKS_CHAT_EXPRESSION = 557; // rsprox.com f363cd11 tick 3586
const POUR_COMPOUND_ANIMATION = 827; // RSProx 243/f363cd11 tick 4010
const LIGHT_FUSE_ANIMATION = 733; // human_createfire, RSProx 243/97746f92 tick 1061
const LIGHT_FUSE_SOUND = 1488;
const BLAST_RUMBLE_SOUND = 1487;
const BLAST_EXPLOSION_SOUND = 1687;
const BLAST_SHAKE_AXES = [0, 1, 2, 3, 4];
const BLAST_SHAKE_RANDOM = 20;
const AGILITY_LEVEL = 10;
// RSProx 243/97746f92 ticks 1070-1081 (corroborated by 996209c9, f363cd11, 28086fb8):
// run north to (3378, 9828) on t+0..t+1, pause t+2, run west to (3367, 9830) on t+3..t+8,
// shake + sound 1487 on t+7, teleport to (3366, 9767) + cam_reset + sound 1687 on t+11.
const BLAST_CORNER = [3378, 9828];
const BLAST_REFUGE = [3367, 9830];
const AFTER_BLAST = [3366, 9767];
const BLAST_PAUSE_TICK = 2;
const BLAST_WEST_TICK = 3;
const BLAST_SHAKE_TICK = 7;
const BLAST_HOLD_TICK = 9;
const BLAST_END_TICK = 11;

/** Players who lit the fuse (varp 131 -> 8) and still have the blast run waiting on dialogue Continue, with the check that they are still at the bricks. */
const pendingBlast = new WeakMap();
/** Active blast runs, keyed by player for completion and logout/disconnect cleanup. */
const activeBlasts = new Map();

const TERRY_INTRO = "making-a-discovery-talking-to-terry-again";
const TERRY_TALISMAN = "making-a-discovery-talking-to-terry-balando";
const TERRY_AFTER_INVITATION = "making-a-discovery-talking-to-terry-again-talking-to-terry-after-giving-the-workman-the-invitation";
const TURN_IN = "making-a-discovery-turning-in-the-stone-table";
const BUCKLE_VARIANT = "using-items-using-a-belt-buckle-on-him";
/** Their own pages, for before and after the quest (Wiki transcripts; Doug's also in rsprox 3229, rev 232, tick 932). */
const DOUG_AFTER = { page: "Doug Deeping", variant: "standard-dialogue-after-the-dig-site" };
const TERRY_PAGE = "Terry Balando";
const TERRY_BEFORE = { page: TERRY_PAGE, variant: "standard-dialogue-before-the-dig-site" };
const TERRY_AFTER = { page: TERRY_PAGE, variant: "after-the-dig-site" };
const TERRY_STAFF = { page: TERRY_PAGE, variant: "talking-to-him-while-the-player-is-wielding-an-ancient-staff" };

/** Transcript ids. */
const LETTER_HELD = "EuXkaR";
const LETTER_BANKED = "Pm9s8G";
const LETTER_LOST = "15z9zB";
const DOUG_NO_KEY = "d7Muu3";
const DOUG_HAS_KEY = "C9F0Ny";
const DOUG_KEY_MESSAGE = "myn9J4";
const GOLD_BARS_MESSAGE = "jxyD7b";
const TERRY_ASKS_DESERT_TREASURE = "Q5fkgj";
const TERRY_ASKS_DIG_SITE = "Ask about the Digsite quest.";
const TERRY_STAFF_THEN_DIG_SITE = "p9MFcs";
const RUN_TO_ENTRANCE = "nPRQNy";
const QUEST_COMPLETE_ACTION = "NwSdYK";

const items = () => S.shared.core.ItemIdentifiers;
const expertLetterGiven = (player) => player.getAttribute(S.EXPERT_LETTER_ATTRIBUTE) === true;

function play(player, npcId, variant, { page = PAGE, npc = null } = {}) {
  const { startTranscript } = require("../QuestRuntime");
  startTranscript(S.shared.api, player, npcId, page, variant, null, npc);
}

function moveTo(player, [x, y]) {
  if (died(player)) return;
  player.moveTo(new S.shared.core.Location(x, y, 0));
}

/** Terry's line that offers the letter. */
const LETTER_OFFER = "You obviously have a keen eye.";

const talismanDue = (player) => S.stageOf(player) === STAGE.TALISMAN && !expertLetterGiven(player) &&
  S.held(player, items().ANCIENT_TALISMAN);

/**
 * Recordings 243/920849 tick 3469, 243/923068 tick 13770 and 243/923372 tick 5387: the Continue on
 * Terry's last line closes the chat, takes the talisman, gives the letter, sets the letter flag and
 * says "The expert hands you a letter." A player who closes the chat sooner keeps the talisman.
 */
function letterLine(request) {
  if (request.playing?.variant !== TERRY_TALISMAN || request.npcId !== TERRY_NPC_ID ||
    !String(request.text ?? "").startsWith(LETTER_OFFER)) return;
  const { player } = request;
  request.after = () => {
    if (!talismanDue(player) || !S.takeOne(player, items().ANCIENT_TALISMAN)) return;
    S.setFlag(player, S.EXPERT_LETTER_ATTRIBUTE);
    S.give(player, items().INVITATION_LETTER);
    player.sendMessage("The expert hands you a letter.");
  };
}

/** Terry writes the letter again as he says so. No capture: a full pack's words are the server's own. */
const LETTER_REWRITTEN = "I can't believe it! I go to all the effort";

/** For one on the ground or in a grave, which none of his answers speak of. Ours: no recording. */
const LETTER_ELSEWHERE = "Your letter is still where you left it.";

function rewrittenLetterLine(request) {
  if (request.npcId !== TERRY_NPC_ID || !String(request.text ?? "").startsWith(LETTER_REWRITTEN)) return;
  const { player } = request, letter = items().INVITATION_LETTER;
  request.before = () => {
    if (S.owned(player, letter)) {
      player.sendMessage(LETTER_ELSEWHERE);
      return S.endTalk(player);
    }
    if (S.hasRoom(player)) return void player.getInventory().adds(letter, 1);
    player.getInventory().full();
    S.endTalk(player);
  };
}

/** He writes another from his first until the quest ends; a workman who has one had it from him, mark or no mark. */
function letterReplaced(player) {
  const stage = S.stageOf(player);
  return stage >= STAGE.SHAFTS ? stage < STAGE.COMPLETE : stage === STAGE.TALISMAN && expertLetterGiven(player);
}

function terryVariant(player) {
  const stage = S.stageOf(player);
  if (stage >= STAGE.COMPLETE) return player.getEquipment().contains(items().ANCIENT_STAFF) ? TERRY_STAFF : TERRY_AFTER;
  if (talismanDue(player)) return TERRY_TALISMAN;
  if (stage >= STAGE.SHAFTS) return TERRY_AFTER_INVITATION;
  // The two are the same talk, but for the question about the letter he gave.
  return expertLetterGiven(player) ? TERRY_INTRO : TERRY_BEFORE;
}

function selectVariant({ npcId, player }) {
  if (npcId === TERRY_NPC_ID) return terryVariant(player);
  if (npcId === DOUG_NPC_ID) return S.stageOf(player) >= STAGE.COMPLETE ? DOUG_AFTER : "making-a-discovery-talking-to-doug-deeping";
  if (WORKMAN_NPC_IDS.has(npcId)) {
    const variant = S.stageOf(player) >= STAGE.COMPLETE ? "after-the-dig-site" : "standard-dialogue";
    return { page: WORKMAN_PAGE, variant };
  }
  return null;
}

function answerCondition({ player, npcId, stepId }) {
  const I = items();
  if (npcId === TERRY_NPC_ID) {
    if (stepId === TERRY_ASKS_DESERT_TREASURE) return S.questComplete(player, "desert_treasure_i");
    if (stepId === LETTER_HELD) return S.held(player, I.INVITATION_LETTER);
    if (stepId === LETTER_BANKED) return S.banked(player, I.INVITATION_LETTER);
    if (stepId === LETTER_LOST) {
      return letterReplaced(player) && !S.held(player, I.INVITATION_LETTER) && !S.banked(player, I.INVITATION_LETTER);
    }
  }
  if (npcId === DOUG_NPC_ID) {
    if (stepId === DOUG_NO_KEY) return !S.owned(player, I.CHEST_KEY_2);
    if (stepId === DOUG_HAS_KEY) return S.owned(player, I.CHEST_KEY_2);
  }
  return null;
}

function finishQuest(player) {
  if (S.stageOf(player) !== STAGE.TABLET || !S.takeOne(player, items().STONE_TABLET)) return;
  // The ropes come off the winches. The tablet is back on its plinth by a later visit (varp 135 after the
  // quest, RSProx 232/03231).
  for (const attribute of [S.WEST_ROPE_ATTRIBUTE, S.EAST_ROPE_ATTRIBUTE]) player.setAttribute(attribute, false);
  S.shared.quest.complete(player);
}

function queueBlastRun(player, [x, y]) {
  const queue = player.getMovementQueue();
  queue.reset().setBlockMovement(false);
  queue.addCheckpoint(new S.shared.core.Location(x, y, player.getLocation().getZ()));
}

function finishBlast(player, { completed = false } = {}) {
  const blast = activeBlasts.get(player);
  if (!blast) return;
  activeBlasts.delete(player);
  const queue = player.getMovementQueue();
  queue.setScriptedRun(false);
  player.endDelay?.();
  if (!player.isTeleportingReturn()) { // else the teleport holds the player until it lands
    queue.reset().setBlockMovement(false);
    player.setUntargetable?.(blast.wasUntargetable);
  }
  if (completed) moveTo(player, AFTER_BLAST);
  const sender = player.getPacketSender();
  sender.sendCameraReset();
  if (completed) {
    sender.sendSound(BLAST_EXPLOSION_SOUND, 1, 0);
    S.moveTalk(blast.talk); // which goes on in the opened temple
    blast.resume();
  } else if (player.getDialogueManager().getCurrent() === blast.chat) {
    player.getDialogueManager().reset(); // the transcript that was waiting for the blast; a box over it is another's
  }
}

/** Whether the player is held: in the blast, on the way down a shaft or digging. */
const isHeld = (player) => activeBlasts.has(player) || S.isHeld(player);

function refuseTeleport(event) {
  if (event?.player && isHeld(event.player)) event.allow = false;
}

/** The player logs out or dies: at once, since a death's own event comes with the respawn. The bricks stay blown. */
function leaveBlast({ player }) {
  pendingBlast.delete(player);
  finishBlast(player);
}

/** What the blast does on its ticks after the Continue. */
const BLAST = {
  [BLAST_PAUSE_TICK]: (player) => {
    if (player.getMovementQueue().size() === 0) player.getMovementQueue().setBlockMovement(true);
  },
  [BLAST_WEST_TICK]: (player) => queueBlastRun(player, BLAST_REFUGE),
  [BLAST_SHAKE_TICK]: (player) => {
    const sender = player.getPacketSender();
    sender.sendSound(BLAST_RUMBLE_SOUND, 1, 0);
    for (const axis of BLAST_SHAKE_AXES) CameraShake.send(sender, "atmospheric", axis, BLAST_SHAKE_RANDOM, 0, 0);
  },
  [BLAST_HOLD_TICK]: (player) => player.getMovementQueue().setBlockMovement(true),
  [BLAST_END_TICK]: (player) => finishBlast(player, { completed: true }),
};

/** Runs the blast tick by tick; it ends as soon as its player has gone or its talk was closed or replaced. */
function runBlast(player, blast) {
  const { Task, TaskManager } = S.shared.core;
  let tick = 0;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, blast, false); }
    execute() {
      if (activeBlasts.get(player) !== blast) return this.stop();
      if (!player.isRegistered() || !blast.present()) return finishBlast(player);
      BLAST[++tick]?.(player);
    }
  })());
}

/** Whether the player is still at the blast: not moved away, with the talk that waits for it (`chat`, no box) still theirs. */
function atBlast(player, chat) {
  const unmoved = S.unmoved(player);
  return () => unmoved() && player.getDialogueManager().getCurrent() === chat && player.getPacketSender().getChatboxGroupId() < 0;
}

/** The blast: the player runs north then west along the corridor while the cavern shakes, then lands in the opened temple. */
function blowTheBricks(player, event) {
  if (activeBlasts.has(player)) return;
  event.handled = true;
  // The runtime closes the chatbox, runs this, and carries the transcript on when it resumes.
  event.wait = (resume) => {
    const wasUntargetable = player.isUntargetable?.() === true;
    const chat = player.getDialogueManager().getCurrent();
    const blast = { wasUntargetable, resume, talk: event, chat, present: atBlast(player, chat) };
    activeBlasts.set(player, blast);
    player.setUntargetable?.(true);
    player.delayFor?.(BLAST_END_TICK);
    player.getMovementQueue().setScriptedRun(true);
    queueBlastRun(player, BLAST_CORNER);
    runBlast(player, blast);
  };
}

/** Terry's answer about the Dig Site, which his words for a wielded staff go on with. */
const digSiteAnswer = () => require("../QuestRuntime").loadTranscripts(S.shared.api)[TERRY_PAGE].variants[TERRY_AFTER.variant]
  .flatMap((step) => step.options ?? []).find(({ text }) => text === TERRY_ASKS_DIG_SITE).steps;

/** Without Desert Treasure I his menu has one option left, which is no question. */
function terryMenu(notice) {
  if (notice.npcId === TERRY_NPC_ID && notice.playing?.variant === TERRY_AFTER.variant) notice.direct = true;
}

function handleAction(event) {
  const { player, npcId, stepId } = event;
  if (event.end) return;
  if (npcId === TERRY_NPC_ID && stepId === QUEST_COMPLETE_ACTION) return finishQuest(player);
  if (npcId === TERRY_NPC_ID && stepId === TERRY_STAFF_THEN_DIG_SITE) event.steps = digSiteAnswer();
  // Each comes in a box with its item (rsprox.com f363cd11 ticks 3683 and 4306).
  if (npcId === DOUG_NPC_ID && stepId === DOUG_KEY_MESSAGE) {
    const key = items().CHEST_KEY_2;
    event.end = S.owned(player, key) || !S.hasRoom(player);
    if (event.end) {
      if (!S.hasRoom(player)) player.getInventory().full();
      return;
    }
    player.getInventory().adds(key, 1);
    event.box = { items: [key] };
    return;
  }
  if (npcId === TERRY_NPC_ID && stepId === GOLD_BARS_MESSAGE) {
    // No bars for a tablet dropped during the talk.
    if (S.stageOf(player) === STAGE.TABLET && S.held(player, items().STONE_TABLET)) event.box = { items: [items().GOLD_BAR] };
    else event.handled = event.end = true;
  }
  if (stepId === RUN_TO_ENTRANCE && pendingBlast.has(player)) {
    const atTheBricks = pendingBlast.get(player);
    pendingBlast.delete(player);
    if (atTheBricks()) blowTheBricks(player, event);
    else event.handled = event.end = true;
  }
}

/** The letter on a workman, and the talisman, letter or tablet shown to Terry. */
function handleItemOnNpc(event) {
  const { player, itemId } = event, npc = event.npc ?? event.target;
  const targetId = event.npcId ?? npc?.getId?.();
  const I = items();
  if (itemId === I.INVITATION_LETTER && WORKMAN_NPC_IDS.has(targetId)) {
    const given = S.stageOf(player) >= STAGE.SHAFTS;
    if (!given && (S.stageOf(player) !== STAGE.TALISMAN || !expertLetterGiven(player))) return;
    event.handled = true;
    if (given) {
      return play(player, targetId, "making-a-discovery-talking-to-terry-again-using-a-second-invitation-on-a-workman", { npc });
    }
    if (!S.takeOne(player, I.INVITATION_LETTER)) return;
    S.setStage(player, STAGE.SHAFTS);
    return play(player, targetId, "making-a-discovery-talking-to-terry-again-giving-a-workman-the-invitation", { npc });
  }
  if (targetId !== TERRY_NPC_ID) return;
  if (itemId === I.ANCIENT_TALISMAN && talismanDue(player)) {
    event.handled = true;
    play(player, targetId, TERRY_TALISMAN, { npc });
  } else if (itemId === I.INVITATION_LETTER) {
    event.handled = true;
    play(player, targetId, "making-a-discovery-talking-to-terry-again-using-the-invitation-on-terry", { npc });
  } else if (itemId === I.STONE_TABLET && S.stageOf(player) === STAGE.TABLET) {
    event.handled = true;
    play(player, targetId, TURN_IN, { npc });
  } else if (itemId === I.BELT_BUCKLE) {
    // Recorded (rsprox 227/00090 t7651): the buckle stays, the medium task lands as Terry's line shows,
    // after the player's own line is continued (see buckleLine).
    event.handled = true;
    play(player, targetId, BUCKLE_VARIANT, { page: TERRY_PAGE, npc });
  }
}

/** Before the invitation: the western winch gets a workman's word, the private dig's a sign. */
function refusedAtWinch(player, winch) {
  if (S.stageOf(player) >= STAGE.SHAFTS) return false;
  if (winch.refusal) for (const line of winch.refusal) player.sendMessage(line);
  else play(player, WORKMAN_NPC_ID, "standard-dialogue-trying-to-use-the-western-winch-before-getting-permission", { page: WORKMAN_PAGE });
  return true;
}

function climbDown(player, winch) {
  if (!S.mayStart(player)) return;
  const { Animation, Skill } = S.shared.core;
  if (player.getSkillManager().getCurrentLevel(Skill.AGILITY) < AGILITY_LEVEL) {
    player.sendMessage(`You need an Agility level of ${AGILITY_LEVEL} to squeeze down the shaft.`);
    return;
  }
  const [trying, lowering, arrived] = winch.lines;
  player.sendMessage(trying);
  player.sendMessage(lowering);
  player.performAnimation(new Animation(ROPE_DOWN_ANIMATION));
  S.payOnce(player, S.CLIMB_PAID_ATTRIBUTE, Skill.AGILITY, CLIMB_XP);
  S.work(player, 3, () => {
    player.setAttribute(S.CLIMB_PAID_ATTRIBUTE, false);
    // A tablet lost since (dropped, or on death) is back on its plinth.
    S.setFlag(player, S.TABLET_TAKEN_ATTRIBUTE, false);
    moveTo(player, winch.landing(S.stageOf(player)));
    player.sendMessage(arrived);
  }, { hold: true });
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
  S.dialogue(player, S.playerSays("Hey, I think I could fit down here. I need something to help me get all the way down.",
    WINCH_CHAT_EXPRESSION));
  return true;
}

/** A rope on the winch is tied to the bucket during the quest; afterwards it goes straight down. */
function ropeOnWinch(player, winch) {
  if (refusedAtWinch(player, winch)) return;
  if (S.stageOf(player) >= STAGE.COMPLETE || player.getAttribute(winch.rope) === true) return climbDown(player, winch);
  if (!S.takeOne(player, items().ROPE)) return;
  S.setFlag(player, winch.rope);
  player.sendMessage(winch.tied);
  player.performAnimation(new S.shared.core.Animation(ROPE_DOWN_ANIMATION)); // f363cd11 ticks 3561 and 3631
}

function climbRope({ player, objectId }) {
  const surface = SURFACE[objectId];
  if (!surface) return false;
  if (!S.mayStart(player)) return true;
  // The animation comes with the arrival (rsprox.com f363cd11 ticks 3606 and 3694).
  S.work(player, 1, () => {
    moveTo(player, surface);
    animateClimbUp({ player, objectId });
  });
  return true;
}

/** Also as the loc-teleport table's two ropes (Doug's and the opened temple's) land: it has no animation for them. */
function animateClimbUp({ player, objectId }) {
  if (SURFACE[objectId]) player.performAnimation(new S.shared.core.Animation(ROPE_UP_ANIMATION));
}

function searchBricks({ player, objectId }) {
  if (objectId !== BRICKS_ID) return false;
  if (S.stageOf(player) === STAGE.SHAFTS) S.setFlag(player, S.BRICKS_SEARCHED_ATTRIBUTE);
  S.dialogue(player, S.playerSays("Hmmm, there's a room past these bricks. If I could move them out of the way then " +
    "I could find out what's inside. Maybe there's someone around here who can help...", BRICKS_CHAT_EXPRESSION));
  return true;
}

const isPickaxe = (itemId) => String(S.shared.core.ItemDefinition.forId(itemId)?.getName?.() ?? "")
  .toLowerCase().endsWith("pickaxe");

function itemOnBricks(player, itemId) {
  const I = items();
  const stage = S.stageOf(player);
  if (itemId === I.CHEMICAL_COMPOUND && stage === STAGE.SHAFTS) {
    if (!S.takeOne(player, itemId)) return false;
    player.getInventory().adds(items().VIAL, 1); // f363cd11 tick 4010, 97746f92 tick 1051
    player.performAnimation(new S.shared.core.Animation(POUR_COMPOUND_ANIMATION));
    S.setStage(player, STAGE.FUSE);
    play(player, DOUG_NPC_ID, "making-a-discovery-spreading-the-mixture");
  } else if (itemId === I.TINDERBOX && stage === STAGE.FUSE) {
    player.performAnimation(new S.shared.core.Animation(LIGHT_FUSE_ANIMATION));
    player.getPacketSender().sendSound(LIGHT_FUSE_SOUND, 1, 0);
    S.setStage(player, STAGE.TABLET);
    pendingBlast.set(player, S.stays(player));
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
  S.setFlag(player, S.TABLET_TAKEN_ATTRIBUTE);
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
    S.BRICKS_SEARCHED_ATTRIBUTE, S.CLIMB_PAID_ATTRIBUTE]) api.persistAttribute(attribute, false);
  api.onItemOnNpc(handleItemOnNpc);
  api.onItemOnObject(handleItemOnObject);
  api.onObjectInteraction("Winch", { Operate: operateWinch });
  api.onObjectInteraction("Rope", { "Climb-up": climbRope });
  api.onObjectInteraction("Brick", { Search: searchBricks });
  api.onObjectInteraction("Stone Tablet", { Take: takeTablet });
  api.onItemAction("Invitation letter", { Read: readInvitation });
  api.onItemAction("Stone tablet", { Read: readTablet });
  api.onCustomEvent("loc-teleports:arrived", animateClimbUp);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", terryMenu);
  api.onCustomEvent("npc-dialogue:line", buckleLine);
  api.onCustomEvent("npc-dialogue:line", letterLine);
  api.onCustomEvent("npc-dialogue:line", rewrittenLetterLine);
  holdSceneClicks(api, isHeld);
  api.onCustomEvent("teleport:can-start", refuseTeleport);
  for (const leave of [leaveBlast, S.leaveStep]) {
    api.onPlayerLogout(leave);
    api.onPlayerDisconnect(leave);
    api.onCustomEvent("player:death-began", leave);
  }
}

module.exports = { attach, selectVariant, answerCondition };
