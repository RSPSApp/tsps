"use strict";

/**
 * Castle Wars lobby: the team portals (Guthix balances the teams), the lobby bank chest, and the
 * portals back out of the waiting rooms and the game. Bots join as players do (the castle_wars
 * bot script in plugins/bots, whose fill rule logs them in).
 */

const FoodPlugin = require("../../items/Food.plugin");
const { shutRemoteSupplies } = require("../../interface/RemoteSupplies");
const RewardShop = require("./RewardShop.CastleWars");
const Entering = require("../../combat/EnteringInCombat");
const HiddenPets = require("../../npcs/pets/Hidden.Pets");

let api;
let game;
let core;
let data;

/**
 * Players sent to a team who are not in its waiting room yet (they arrive on their next move): they
 * count for it, so players joining on the same tick are balanced too rather than all landing on one team.
 */
const joining = new Map();
const JOINING_MS = 5000;

function queueCountsWithJoining() {
  const counts = game.queueCounts();
  const now = Date.now();
  for (const [player, { teamId, at }] of joining) {
    if (now - at > JOINING_MS || player.isRegistered?.() !== true || game.waitingAreas[teamId].getPlayers().includes(player)) joining.delete(player);
    else counts[teamId] += 1;
  }
  return counts;
}

function moveToWaitingRoom(player, teamId) {
  joining.set(player, { teamId, at: Date.now() });
  game.setTeamId(player, teamId);
  player.sendMessage(`You have been added to the ${game.getTeamData(teamId).name} team.`);
  player.smartMove(game.getTeamData(teamId).waitingRoom, 8);
}

/** The team a joiner lands on, or null when the requested team is already the bigger one. */
function chooseTeam(sizes, requestedTeam) {
  const { SARADOMIN, ZAMORAK } = data.TEAM;
  const other = (team) => (team === SARADOMIN ? ZAMORAK : SARADOMIN);
  if (requestedTeam == null) {
    return sizes[ZAMORAK] > sizes[SARADOMIN] ? SARADOMIN : ZAMORAK;
  }
  return sizes[requestedTeam] > sizes[other(requestedTeam)] ? null : requestedTeam;
}

/** Food, or one of the data's non-combat items (data.NON_COMBAT_ITEM_IDS), noted or not. */
function isNonCombatItem(item) {
  const id = item?.getId?.();
  if (!Number.isInteger(id) || id <= 0) return false;
  const unnoted = core.ItemDefinition.forId(id).unNote();
  return FoodPlugin.isFoodItem(id) || FoodPlugin.isFoodItem(unnoted) || data.NON_COMBAT_ITEM_IDS.has(unnoted);
}

const ENTRY_REFUSED = "Some items are stopping you from entering the Castle Wars waiting area. See the chat for details.";

/**
 * One reason per attempt in chat, then a message box pointing at it (rsprox 3233, rev 232:
 * "You can't wear capes in the arena." is checked before non-combat items).
 */
function refuseEntry(player, reason) {
  player.sendMessage(reason);
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, ENTRY_REFUSED)));
}

function portalLoadoutRefusal(player) {
  if (player.getEquipment().getSlot(core.Equipment.CAPE_SLOT) > 0) return "You can't wear capes in the arena.";
  // Recorded (rsprox 03233): food and tools use the same non-combat items message.
  if (player.getInventory().getItems().some(isNonCombatItem) || HiddenPets.refuses(api, player) || HiddenPets.carried(api, player)) return "You can't take non-combat items into the arena.";
  return null;
}

function joinWaitingRoom(player, requestedTeam, portalGod = requestedTeam ?? "guthix", practice = false) {
  const phase = game.getPhase();
  if (phase === game.PHASE.ACTIVE || phase === game.PHASE.ENDING) {
    player.sendMessage("There's already a Castle Wars game running. Please wait.");
    return;
  }
  const refusal = portalLoadoutRefusal(player);
  if (refusal) {
    refuseEntry(player, refusal);
    return;
  }
  if (Entering.refused(player)) return;

  const counts = queueCountsWithJoining();
  // Lanthus' practice settings belong to the match "Join practice" started: a join into an empty lobby starts a new
  // match, practice only when it came from that option.
  if (counts[data.TEAM.SARADOMIN] === 0 && counts[data.TEAM.ZAMORAK] === 0) game.practice = practice === true;
  const teamId = chooseTeam(counts, requestedTeam);
  if (!teamId) {
    const team = game.getTeamData(requestedTeam).name;
    const other = game.getTeamData(game.opposingTeam(requestedTeam)).name;
    player.sendMessage(`The ${team} team is full, try ${other}.`);
    return;
  }
  // A team-size cap is a practice setting; public games have none (Wiki: Castle Wars).
  if (game.practice === true && counts[teamId] >= (game.settings?.teamSize ?? Infinity)) {
    player.sendMessage("That Castle Wars team is full.");
    return;
  }

  game.prepareWaitingForm?.(player, portalGod);
  moveToWaitingRoom(player, teamId);
}

/**
 * The Grand Exchange's recruiters (Wiki, Saradominist/Zamorakian recruiter): "Join Castle Wars", or Talk-to's "Yes.",
 * queues the player for the recruiter's team as its lobby portal does, or says "There isn't enough space on this team!".
 * The transcript narrates the move after the recruiter's last line and repeats the portals' refusals as conditions;
 * the join runs once the player continues past that line and gives the refusals itself, so the conditions stay false.
 */
const RECRUITERS = { "Saradominist recruiter": "saradomin", "Zamorakian recruiter": "zamorak" };
const RECRUITER_SEND_LINES = new Set(["Praise Saradomin, I'll send you there right away!", "Bring death to Saradomin in his great name."]);

function recruit(player, team) {
  if (chooseTeam(queueCountsWithJoining(), team) == null) {
    player.sendMessage("There isn't enough space on this team!");
    return;
  }
  joinWaitingRoom(player, team);
}

function recruiterTeam(npcId) {
  const { SARADOMINIST_RECRUITER, ZAMORAKIAN_RECRUITER } = core.NpcIdentifiers;
  return npcId === SARADOMINIST_RECRUITER ? data.TEAM.SARADOMIN : npcId === ZAMORAKIAN_RECRUITER ? data.TEAM.ZAMORAK : null;
}

function recruiterLine(request) {
  const team = recruiterTeam(request.npcId);
  if (team && RECRUITER_SEND_LINES.has(request.text)) request.after = () => recruit(request.player, team);
}

function answerRecruiterCondition({ npcId }) {
  return recruiterTeam(npcId) ? false : null;
}

function handleLobbyObject(player, object, clickType) {
  const id = object.getId();
  if (id === core.ObjectIdentifiers.BANK_CHEST_2) {
    if (clickType === 1) {
      player.getBank(player.getCurrentBankTab()).open();
    } else {
      player.sendMessage("The Grand Exchange is not available here.");
    }
    return true;
  }
  if (id in data.LOBBY_TEAMS) {
    joinWaitingRoom(player, data.LOBBY_TEAMS[id]);
    return true;
  }
  return false;
}

function useCastleWarsPortal(event) {
  const { player, object, clickType } = event;
  const location = object.getLocation();
  const id = object.getId();
  const inWaitingRoom = Object.values(data.TEAM_DATA).some((team) => team.waitingBounds.some((boundary) => boundary.inside(location)));
  let handled = false;
  if (data.LOBBY_BOUNDS.some((boundary) => boundary.inside(location))) {
    handled = handleLobbyObject(player, object, clickType);
  } else if (inWaitingRoom && data.WAITING_EXIT_IDS.has(id)) {
    game.returnToLobby(player);
    handled = true;
  } else if (game.inGameBounds(location) && data.GAME_EXIT_IDS.has(id)) {
    game.returnToLobby(player, "The Castle Wars game has ended for you.");
    handled = true;
  }
  if (handled) {
    event.handled = true;
  }
}

/** The cache keeps its Disable-XP label; this prompt also restores previously disabled gains. */
function toggleCombatExperience({ player }) {
  const disabled = player.getAttribute(data.COMBAT_XP_DISABLED_ATTRIBUTE) === true;
  api.sendMultiChatboxPrompt(player, `${disabled ? "Enable" : "Disable"} combat XP during Castle Wars?`,
    "Yes", () => {
      if ((player.getAttribute(data.COMBAT_XP_DISABLED_ATTRIBUTE) === true) !== disabled) return;
      player.setAttribute(data.COMBAT_XP_DISABLED_ATTRIBUTE, !disabled);
      player.sendMessage(`Combat XP is now ${disabled ? "enabled" : "disabled"} during Castle Wars.`);
    },
    "Cancel", () => {});
}

module.exports = function attachCastleWarsLobby(registry, castleWars) {
  api = registry;
  game = castleWars;
  core = registry.core;
  data = castleWars.data;
  game.joinFromLobby = joinWaitingRoom;
  registry.onObjectInteraction(useCastleWarsPortal);
  registry.persistAttribute?.(data.COMBAT_XP_DISABLED_ATTRIBUTE, false);
  registry.onNpcInteraction("Lanthus", { Trade: RewardShop.open, "Disable-XP": toggleCombatExperience });
  for (const [name, team] of Object.entries(RECRUITERS)) {
    registry.onNpcInteraction(name, { "Join Castle Wars": ({ player }) => recruit(player, team) });
  }
  registry.onCustomEvent("npc-dialogue:line", recruiterLine);
  // The portals' check on what comes in holds in the waiting rooms and the match.
  shutRemoteSupplies(registry, (player) => game.getTeamId(player) != null);
  registry.onNpcDialogueCondition?.(answerRecruiterCondition);
};

module.exports._test = { chooseTeam, recruit, recruiterLine, answerRecruiterCondition };
