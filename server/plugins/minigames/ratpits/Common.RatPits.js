/**
 * Shared Rat Pits data and small helpers.
 *
 * Evidence:
 * - OSRS Wiki "Rat Pits" (members, 2 players, Ironmen barred, 4 pits, cat types, bet
 *   100-20,000, 15 min growth for Ardougne/Varrock on a win and half on a loss).
 * - OSRS Wiki "Rat (Rat Pits)" and cache dump.npc for the three rat stat blocks per pit.
 * - OSRS Wiki "Cat" / cache NPC stats for kitten, cat, overgrown and wily cats.
 * - Transcript:Gamer, Transcript:Anleif, Transcript:Fior, Transcript:Oxi, Transcript:Sagira
 *   give the rats-to-win counts (5/7/9/11), 100 coin minimum and 20,000 maximum.
 * - Transcript:Kitten gives the four tactic options and victory/loss lines; every cat type
 *   shares that section.
 * - Cache interfaces 279 ratcatcher_cat_betting, 280 ratcatcher_cat_betting_confirm and
 *   281 ratcatcher_cat_scores give the widget names, texts and buttons.
 * - Official Knowledge Base "Rat Pits" (2007 archive) gives the two-minute match timer,
 *   the flee/death distinction and the matching-bet rules.
 *
 * No live capture of a Rat Pits match exists in the RSProx archive. Text not quoted from
 * those sources is player-facing implementation wording.
 */
const MIN_BET = 100;
const MAX_BET = 20000;
const BET_STEP = 100;
const MATCH_TICKS = 200; // 2 minutes at 0.6s per tick (Knowledge Base)
const CHALLENGE_OPTION_SLOT = 4;

/**
 * Cat combat stats: OSRS Wiki "Cat" (Mod Ash, 27 Jan 2020) and the cache NPC stats.
 * Hell forms share their base stage's combat block.
 */
const CAT_STATS = {
  kitten: { hitpoints: 4, attack: 1, strength: 1, maxHit: 1, defence: 0 },
  hellkitten: { hitpoints: 4, attack: 1, strength: 1, maxHit: 1, defence: 0 },
  cat: { hitpoints: 6, attack: 4, strength: 3, maxHit: 1, defence: 0 },
  hellcat: { hitpoints: 6, attack: 4, strength: 3, maxHit: 1, defence: 0 },
  overgrown: { hitpoints: 10, attack: 3, strength: 5, maxHit: 1, defence: 0 },
  overgrown_hellcat: { hitpoints: 10, attack: 3, strength: 5, maxHit: 1, defence: 0 },
  wily: { hitpoints: 12, attack: 12, strength: 8, maxHit: 2, defence: 2 },
  wily_hellcat: { hitpoints: 12, attack: 12, strength: 8, maxHit: 2, defence: 2 },
  lazy: { hitpoints: 14, attack: 6, strength: 6, maxHit: 1, defence: 2 },
  lazy_hellcat: { hitpoints: 14, attack: 6, strength: 6, maxHit: 1, defence: 2 },
};

const LAZY_STAGES = new Set(["lazy", "lazy_hellcat"]);

/**
 * The four pits, in Ratcatchers unlock order.
 *
 * `unlockQuestStage` is the Ratcatchers stage at which the owner gives access:
 * Jimmy Dazzler sends the player to the Ardougne pits on the stage 7 return; Jack
 * opens Varrock at stage 14; Joe opens Keldagrim and sends the player to Port Sarim
 * at stage 17. Existing Ratcatchers manhole guards already use stages 14 and 17.
 *
 * Rat stat blocks are cache dp npc definitions and the Wiki "Rat (Rat Pits)" table.
 * The zones cover the underground pit rooms (NPC placements and Rat wall objects);
 * every challenge is restricted to players standing in the same pit's room.
 */
const PITS = [
  {
    key: "ardougne",
    name: "Ardougne",
    owner: "Jimmy Dazzler",
    ownerNpcId: 4589,
    unlockQuestStage: 7,
    requiredStages: ["kitten", "hellkitten"],
    requiredLabel: "kitten",
    targetKills: 5,
    growthMinutesOnWin: 15,
    boundary: { minX: 2638, maxX: 2672, minY: 9615, maxY: 9652, z: 0 },
    rats: [
      { id: 4613, hitpoints: 1, attack: 1, strength: 1, defence: 1 },
      { id: 4614, hitpoints: 1, attack: 1, strength: 1, defence: 1 },
      { id: 4615, hitpoints: 1, attack: 1, strength: 1, defence: 1 },
    ],
  },
  {
    key: "varrock",
    name: "Varrock",
    owner: "Hooknosed Jack",
    ownerNpcId: 4588,
    unlockQuestStage: 14,
    requiredStages: ["cat", "hellcat"],
    requiredLabel: "cat",
    targetKills: 7,
    growthMinutesOnWin: 15,
    // The pit ladder at 2895,5097 is used from its west tile 2894,5097 (cache map).
    boundary: { minX: 2894, maxX: 2925, minY: 5070, maxY: 5112, z: 0 },
    rats: [
      { id: 4610, hitpoints: 2, attack: 1, strength: 1, defence: 1 },
      { id: 4611, hitpoints: 1, attack: 2, strength: 1, defence: 1 },
      { id: 4612, hitpoints: 1, attack: 1, strength: 2, defence: 1 },
    ],
  },
  {
    key: "keldagrim",
    name: "Keldagrim",
    owner: "Smokin' Joe",
    ownerNpcId: 4592,
    unlockQuestStage: 17,
    requiredStages: ["overgrown", "overgrown_hellcat"],
    requiredLabel: "overgrown cat",
    targetKills: 9,
    growthMinutesOnWin: 0,
    boundary: { minX: 1920, maxX: 1975, minY: 4675, maxY: 4725, z: 0 },
    rats: [
      { id: 4616, hitpoints: 3, attack: 1, strength: 1, defence: 1 },
      { id: 4617, hitpoints: 1, attack: 3, strength: 2, defence: 1 },
      { id: 4618, hitpoints: 2, attack: 2, strength: 1, defence: 2 },
    ],
  },
  {
    key: "port_sarim",
    name: "Port Sarim",
    owner: "The Face",
    ownerNpcId: 4590,
    unlockQuestStage: 17,
    requiredStages: ["wily", "wily_hellcat"],
    requiredLabel: "wily cat",
    targetKills: 11,
    growthMinutesOnWin: 0,
    boundary: { minX: 2948, maxX: 3002, minY: 9618, maxY: 9662, z: 0 },
    rats: [
      { id: 1020, hitpoints: 4, attack: 1, strength: 1, defence: 4 },
      { id: 1021, hitpoints: 2, attack: 4, strength: 4, defence: 1 },
      { id: 1022, hitpoints: 2, attack: 1, strength: 4, defence: 3 },
    ],
  },
];

/**
 * Tactics: option text and the qualitative changes are from the Wiki table and the
 * 2007 Knowledge Base; the exact stat multipliers and flee thresholds are not in the
 * Wiki, cache or a capture. These numeric tunings keep the documented directions and
 * ordering (greatly > slightly), and are isolated here for later correction.
 */
const STRATEGIES = {
  none: {
    key: "none",
    option: null,
    attack: 1,
    strength: 1,
    defence: 1,
    hitpoints: 1,
    deathmatch: true,
    fleeAt: 0,
  },
  cautious: {
    key: "cautious",
    option: "Just take care of yourself cat.",
    attack: 0.5,
    strength: 0.5,
    defence: 2,
    hitpoints: 1.5,
    deathmatch: false,
    fleeAt: 0.5,
  },
  steady: {
    key: "steady",
    option: "Stay in for as long as you can.",
    attack: 0.75,
    strength: 0.75,
    defence: 1.5,
    hitpoints: 1.25,
    deathmatch: false,
    fleeAt: 0.1,
  },
  aggressive: {
    key: "aggressive",
    option: "No guts, no glory!",
    attack: 1.25,
    strength: 1.25,
    defence: 0.75,
    hitpoints: 0.75,
    deathmatch: true,
    fleeAt: 0,
  },
  berserk: {
    key: "berserk",
    option: "Go berserk!",
    attack: 1.5,
    strength: 1.5,
    defence: 0.5,
    hitpoints: 0.5,
    deathmatch: true,
    fleeAt: 0,
  },
};

const STRATEGY_OPTIONS = [
  STRATEGIES.cautious,
  STRATEGIES.steady,
  STRATEGIES.aggressive,
  STRATEGIES.berserk,
];

/** Jingle cache IDs: Wiki "Rat Beats Cat (Rat Pits)" 83, "Rat Goes Splat (Rat Pits)" 84. */
const JINGLE_LOSS = 83;
const JINGLE_WIN = 84;

/** Player-facing lines with no Wiki transcript/capture source are marked in comments. */
const MESSAGES = {
  // Wiki Rat Pits: "Ironmen cannot take part in this minigame."
  ironman: "Ironmen cannot take part in the Rat Pits.",
  // Implementation wording for the challenge refusals (no transcript/capture exists).
  noCat: "You need a cat to compete in the Rat Pits.",
  lazyCat: "Lazy cats cannot fight in the Rat Pits.",
  wrongCat: (pit) => `You need ${pit.requiredLabel === "overgrown cat" ? "an" : "a"} ${pit.requiredLabel} to compete in the ${pit.name} rat pit.`,
  lockedPit: "You have not unlocked this rat pit yet.",
  needCoins: `You need at least ${MIN_BET} coins to place a bet.`,
  opponentUnavailable: "That player cannot take part in the Rat Pits right now.",
  samePitOnly: "You can only challenge someone in the same rat pit.",
  challenged: (target) => `You challenge ${target} to a rat pit duel.`,
  challengedYou: (player) => `${player} challenges you to a rat pit duel.`,
  challengePrompt: "Accept this rat pit challenge?",
  accept: "Accept",
  decline: "Decline",
  declined: (target) => `${target} declined your rat pit challenge.`,
  challengeCancelled: "The rat pit challenge was cancelled.",
  challengeExpired: "The rat pit challenge timed out.",
  challengeUnavailable: "No Rat Pits match is available right now.",
  notEnoughCoinsToBet: (amount) => `You need ${amount} coins to place that bet.`,
  betsMustMatch: "Both players must place the same bet.",
  draw: "The match is a draw.",
  // Transcript:Kitten Rat Pits/Victory/Loss.
  strategyPlayer: "Hey cat, are you up for some competitive rat hunting?",
  strategyCat: "Got any last minute advice?",
  strategyTitle: "Select an Option",
  victoryOverhead: "Come here kitty.",
  victory: (coins) => `Well done cat, you won! Those ${coins} coins should come in handy.`,
  loss: (coins) => `Agh! I can't believe I lost! Stupid cat cost me ${coins} coins!`,
  catMeow: "Meow!",
  // Wiki Cat: "If a cat dies in combat, it is permanently lost and the message ... will appear"
  catPassedAway: "Your cat has passed away.",
  // 2007 RuneScape Help guide quotes the per-kill chat lines (not in a Wiki transcript).
  yourCatScores: "Your cat scores a kill.",
  opponentCatScores: "Opponent's cat scores a kill.",
  // Scoreboard credit text; the Defeated line is in the archived KB screenshot.
  creditsFor: "Your cat has been",
  creditsDefeated: "Defeated.",
  creditsVictorious: "Victorious.",
};

let api;
let core;
let ids;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  ids = null;
}

function cacheIds() {
  if (ids) return ids;
  const cache = core.CacheDefinitions;
  const req = (value, name) => {
    if (!Number.isInteger(value) || value < 0) throw new Error(`Rat Pits: missing cache ${name}`);
    return value;
  };
  const iface = (name) => req(cache.getInterfaceId(name), `interface ${name}`);
  const comp = (name) => req(cache.getComponentId(name), `component ${name}`);
  ids = {
    betting: iface("ratcatcher_cat_betting"),
    confirm: iface("ratcatcher_cat_betting_confirm"),
    scores: iface("ratcatcher_cat_scores"),
    bettingComponents: {
      p1Name: comp("ratcatcher_cat_betting:vc_p1_name"),
      p2Name: comp("ratcatcher_cat_betting:vc_p2_name"),
      p1Bet: comp("ratcatcher_cat_betting:vc_p1_bet"),
      p2Bet: comp("ratcatcher_cat_betting:vc_p2_bet"),
      accept: comp("ratcatcher_cat_betting:ratcatcher_cat_accept"),
      decline: comp("ratcatcher_cat_betting:ratcatcher_cat_decline"),
      betDec: comp("ratcatcher_cat_betting:vc_bet_dec"),
      betInc: comp("ratcatcher_cat_betting:vc_bet_inc"),
    },
    confirmComponents: {
      yes: comp("ratcatcher_cat_betting_confirm:vc_confirm_yes"),
      no: comp("ratcatcher_cat_betting_confirm:vc_confirm_no"),
      amount: comp("ratcatcher_cat_betting_confirm:vc_ratpit_bet_amount"),
      yesText: comp("ratcatcher_cat_betting_confirm:ratcatcher_cat_acceptcopy"),
      noText: comp("ratcatcher_cat_betting_confirm:ratcatcher_cat_declinecopy"),
    },
    scoresComponents: {
      p1Name: comp("ratcatcher_cat_scores:ratpits_name_p1"),
      p2Name: comp("ratcatcher_cat_scores:ratpits_name_p2"),
      p1Score: comp("ratcatcher_cat_scores:ratpits_scores_p1"),
      p2Score: comp("ratcatcher_cat_scores:ratpits_scores_p2"),
      creditsLayer: comp("ratcatcher_cat_scores:ratpits_credits_layer"),
      creditName: comp("ratcatcher_cat_scores:ratpits_credit_name"),
      creditWinner: comp("ratcatcher_cat_scores:ratpits_credits_winner"),
    },
  };
  return ids;
}

const uid = (group, child) => (group << 16) | (Number(child) & 0xffff);

function locationOf(mobile) {
  return mobile?.getLocation?.() ?? null;
}

function insideBoundary(boundary, location) {
  if (!location) return false;
  const z = typeof location.getZ === "function" ? location.getZ() : location.z;
  const x = typeof location.getX === "function" ? location.getX() : location.x;
  const y = typeof location.getY === "function" ? location.getY() : location.y;
  return z === boundary.z && x >= boundary.minX && x <= boundary.maxX && y >= boundary.minY && y <= boundary.maxY;
}

function pitAt(location) {
  if (!location) return null;
  return PITS.find((pit) => insideBoundary(pit.boundary, location)) ?? null;
}

function pitByKey(key) {
  return PITS.find((pit) => pit.key === key) ?? null;
}

function playerPit(player) {
  return pitAt(locationOf(player));
}

function samePit(a, b) {
  const left = playerPit(a);
  const right = playerPit(b);
  return !!left && left === right;
}

function questStage(player) {
  const request = { player, key: "ratcatchers", stage: null };
  api.emitCustomEvent("quest:get-stage", request);
  return Number.isInteger(request.stage) ? request.stage : 0;
}

function questComplete(player, key) {
  const request = { player, key, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function isIronman(player) {
  const query = { player, mode: "none" };
  api.emitCustomEvent("ironman:mode", query);
  return typeof query.mode === "string" && query.mode !== "none";
}

/** The player's currently following pet cat, from the Pets plugin's `pets:rat-pits-cat`. */
function followerCat(player) {
  const request = { player, cat: null };
  api.emitCustomEvent("pets:rat-pits-cat", request);
  return request.cat ?? null;
}

function catEligibility(player, pit) {
  const cat = followerCat(player);
  if (!cat) return { ok: false, reason: "noCat", cat: null };
  if (LAZY_STAGES.has(cat.stage)) return { ok: false, reason: "lazyCat", cat };
  if (!pit.requiredStages.includes(cat.stage)) return { ok: false, reason: "wrongCat", cat };
  return { ok: true, reason: null, cat };
}

function playerEligibility(player, pit) {
  if (!player || player.isRegistered?.() === false || player.getHitpoints?.() <= 0) {
    return { ok: false, message: MESSAGES.opponentUnavailable };
  }
  if (isIronman(player)) return { ok: false, message: MESSAGES.ironman };
  if (questStage(player) < pit.unlockQuestStage) return { ok: false, message: MESSAGES.lockedPit };
  const cat = catEligibility(player, pit);
  if (!cat.ok) {
    const message = cat.reason === "noCat" ? MESSAGES.noCat
      : cat.reason === "lazyCat" ? MESSAGES.lazyCat
      : MESSAGES.wrongCat(pit);
    return { ok: false, message, cat: cat.cat };
  }
  if ((player.getInventory?.()?.getAmount?.(core.ItemIdentifiers.COINS) ?? 0) < MIN_BET) {
    return { ok: false, message: MESSAGES.needCoins, cat: cat.cat };
  }
  return { ok: true, message: null, cat: cat.cat };
}

/** Wearing any catspeak amulet; Dragon Slayer II lets the player understand cats without one. */
function understandsCats(player) {
  const equipment = player?.getEquipment?.();
  const ids = [
    core.ItemIdentifiers.CATSPEAK_AMULET,
    core.ItemIdentifiers.CATSPEAK_AMULET_E_,
    core.ItemIdentifiers.CATSPEAK_AMULET_2,
    core.ItemIdentifiers.CATSPEAK_AMULET_E__2,
  ];
  const amulet = equipment?.get?.(core.Equipment.AMULET_SLOT)?.getId?.();
  if (ids.includes(amulet)) return true;
  return questComplete(player, "dragon_slayer_ii");
}

function displayName(player) {
  return String(player?.getDisplayName?.() ?? player?.getUsername?.() ?? "Player").trim();
}

function catDisplayName(player) {
  return `${displayName(player)}'s cat`;
}

/** "minigame:closed" { player, minigame, closed, line }: a world mode may shut the matches (Deadman). The line, or null while open. */
function closedLine(player) {
  const request = { player, minigame: "rat-pits", closed: false, line: null };
  api.emitCustomEvent("minigame:closed", request);
  return request.closed ? request.line : null;
}

const { gone } = require("../../world/ScopedTalks");
const CHAT = (162 << 16) | 568;
const MAIN = (161 << 16) | 16;
const BUSY = 12393;
const ALL_SETTINGS = 134;
const EQUIPMENT_STATS = 84;

// Native option replies have a shared guard. For plain lines keep the original
// mount until the last queued Continue releases it, including across Play.
const lines = new WeakSet();

// `owned.mount` follows every presentation, so its owner closes only its own chatbox.
function line(dialogue, owned = null) {
  const send = dialogue.send.bind(dialogue);
  dialogue.send = player => {
    send(player);
    const mount = player.getPacketSender().getSubInterfaceAt(CHAT);
    if (mount) lines.add(mount);
    if (owned) owned.mount = mount;
  };
  return dialogue;
}

function retiredLine(player, mount) {
  return lines.has(mount) && mount !== player.getPacketSender().getSubInterfaceAt(CHAT);
}

/**
 * Whether no main window is in the way. All Settings and custom windows that say so allow play (Player.busy), and a
 * player reading their equipment stats could always be challenged.
 */
function windowClear(player) {
  const mount = player.getPacketSender().getSubInterfaceAt(MAIN);
  return [player.getInterfaceId(), mount?.groupId ?? -1].every((group) => group < 0 || group === ALL_SETTINGS ||
    group === EQUIPMENT_STATS || core.CustomInterfaceRegistry?.get(group)?.lifecycle?.blocksGameplay === false);
}

function available(player) {
  const sender = player.getPacketSender();
  return !gone(player) && !player.isLeavingWorld() && !player.isQueuedToLeave() &&
    !player.getMovementQueue().isMovementBlocked() && !(sender.getVarbit(BUSY) && !sender.isBusyModal()) && !sender.hasInputPrompt();
}

// Even a hold, forced move or teleport that starts and finishes between two replies retires the old offer. A step
// taken in the pit, or a window opened and closed, does not: the open prompt and wager windows are checked themselves.
function checkpoint(player) {
  const movement = player.getMovementQueue();
  const hold = movement.getBlockMovementGeneration();
  const force = player.getForceMovementGeneration();
  const serial = player.getTeleportSerial();
  const starts = player.getTeleportStarts();
  return () => available(player) && movement.getBlockMovementGeneration() === hold && player.getForceMovementGeneration() === force &&
    player.getTeleportSerial() === serial && player.getTeleportStarts() === starts;
}

function freeWindow(player) {
  return windowClear(player) && !player.getPacketSender().getSubInterfaceAt(CHAT);
}

module.exports = {
  CHAT, MAIN, available, checkpoint, freeWindow, windowClear, line, retiredLine,
  closedLine,
  MIN_BET,
  MAX_BET,
  BET_STEP,
  MATCH_TICKS,
  CHALLENGE_OPTION_SLOT,
  CAT_STATS,
  LAZY_STAGES,
  PITS,
  STRATEGIES,
  STRATEGY_OPTIONS,
  JINGLE_LOSS,
  JINGLE_WIN,
  MESSAGES,
  init,
  cacheIds,
  uid,
  locationOf,
  insideBoundary,
  pitAt,
  pitByKey,
  playerPit,
  samePit,
  questStage,
  questComplete,
  isIronman,
  followerCat,
  catEligibility,
  playerEligibility,
  understandsCats,
  displayName,
  catDisplayName,
};
