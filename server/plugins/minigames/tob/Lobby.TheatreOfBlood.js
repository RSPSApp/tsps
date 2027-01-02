"use strict";

/**
 * Ver Sinhaza: the notice board's party list (364) and party information (50), the party HUD
 * (28) while there, and the theatre's entrance.
 *
 * Captured: the interfaces (364 the list, 50 the party, 28 the HUD) and the scripts that fill
 * them (2340 a list row, 2317/2321 member and applicant lines, 2323 the footer), the board's
 * introduction and the messages for accepted applicants, lobby departures and stale parties.
 * The cache confirms each script's arguments. Wiki: escape crystals are the only way out of
 * the theatre and the Mysterious Stranger sells them, so the entrance offers his shop.
 *
 * Player groups (the Grouping plugin, docs/grouping.md; not an OSRS feature): a group's leader
 * making a party brings the group members waiting in Ver Sinhaza, and a member applying to it is
 * accepted at once. Without a group (or without that plugin) nothing changes.
 */

const Entering = require("../../combat/EnteringInCombat");
const Shared = require("./Shared.TheatreOfBlood");
const Parties = require("./Parties.TheatreOfBlood");
const Raid = require("./RaidState.TheatreOfBlood");
const Stats = require("./Stats.TheatreOfBlood");

const { INTERFACE, SCRIPT, VARP, VARBIT } = Shared;
const { RIGHTS } = Parties;
const MESSAGE_BOX = 229;
const CONFIRMATION_MENU = 219;
const USED_NOTICE_BOARD_ATTRIBUTE = "tob:used-notice-board";

const uid = (group, component) => (group << 16) | component;
/**
 * 364: Refresh, My/Make Party and Friends/Clan resume children 0-2 of component 3 (enum 1938).
 * Scripts 5220 and 1568 give rows 18-62 (enum 1937) their View party option and resume the
 * original row index on component 17.
 */
const LIST_BUTTONS_UID = uid(INTERFACE.PARTIES_OVERVIEW, 3);
const LIST_UID = uid(INTERFACE.PARTIES_OVERVIEW, 17);
const LIST_ROW_FIRST = 18;
const LIST_ROW_UIDS = Array.from({ length: Shared.LIST_ROWS }, (_, row) => uid(INTERFACE.PARTIES_OVERVIEW, LIST_ROW_FIRST + row));
const LIST_BUTTON = { REFRESH: 0, MY_PARTY: 1, FILTER: 2 };
/**
 * 50: every button resumes a child of component 0. The buttons by enum 1939, then members'
 * Kick/Quit (7 + row, script 2319), applicants' Accept (12 + row) and Decline (22 + row,
 * script 2330).
 */
const INFO_UID = uid(INTERFACE.PARTY_INFORMATION, 0);
const INFO_BUTTON = {
  BACK: 0, REFRESH: 1, UNBLOCK: 2, SIZE: 3, COMBAT: 4, PRIMARY: 5, MODE: 6,
  MEMBER_FIRST: 7, ACCEPT_FIRST: 12, DECLINE_FIRST: 22,
};
// 237/1162 tick 15849: an up and down button for each of the five member rows.
const INFO_ARROW_FIRST = 63;
const INFO_ARROW_UIDS = Array.from({ length: Shared.MAX_PARTY_SIZE * 2 },
  (_, index) => uid(INTERFACE.PARTY_INFORMATION, INFO_ARROW_FIRST + index));
const PAUSEBUTTON = 1 << 0;
const OP1 = 1 << 1;
const MYSTERIOUS_STRANGER_SHOP = 1240;
const ATTR = {
  VIEWING: "tob:viewing",
  LISTED_PARTY_IDS: "tob:listed-party-ids",
  WARNED: "tob:death-warning",
  NO_CRYSTAL_PROMPT: "tob:no-crystal-prompt",
  MET_STRANGER: "tob:met-stranger",
};
const ESCAPE_CRYSTALS = [Shared.ITEM.ESCAPE_CRYSTAL];
const HARD_LOCKED = "Everyone in your party must have completed the Theatre of Blood in Normal Mode to attempt Hard Mode.";
/** The name the Grouping plugin knows the theatre by. */
const GROUPING_ACTIVITY = "Theatre of Blood";
const pendingApplicantHud = new WeakMap();
const pendingPartyHandover = new WeakMap();
/** cutscene_status: on while a quest scene plays, whatever quest owns it. */
const CUTSCENE_STATUS_VARBIT = 542;
/** Players with a delayed party-panel restore booked (see enterVerSinhaza). */
const hudRestores = new WeakSet();
/** Players whose lobby exit a quest scene deferred (see leaveVerSinhaza): still owed one if
 * the scene does not bring them back to Ver Sinhaza. Keyed by the player alone, so any quest's
 * scene (cutscene_status is the only signal) defers the same way, without either side knowing
 * the other. */
const deferredExits = new WeakSet();

/** Inside a quest scene: the lobby stands aside. Its teleport out of Ver Sinhaza defers the
 * lobby leave until the scene ends (see leaveVerSinhaza), and its return is not an arrival
 * (the party panel shares overlay slot 161:1 with the scene's fades, so mounting it on
 * entry would wipe the fade-in the player is looking at). */
function inQuestScene(player) {
  return player?.getPacketSender?.()?.getVarbit?.(CUTSCENE_STATUS_VARBIT) === 1;
}

/** The panel goes back on once the scene's fade has closed: booked a few ticks after the
 * skipped entry, and rebooked while the scene still plays. */
function restoreHudSoon(player) {
  if (hudRestores.has(player)) return;
  hudRestores.add(player);
  Shared.later(player, 5, () => {
    hudRestores.delete(player);
    if (player.isRegistered?.() === false) return;
    if (!Shared.inVerSinhaza(player.getLocation())) return;
    if (inQuestScene(player)) { restoreHudSoon(player); return; }
    enterVerSinhaza({ player });
  });
}

// ---------------------------------------------------------------- the HUD in Ver Sinhaza

/** The HUD lists the party's names (component 12) and varbit 6440 (tob_client_partystatus) says 1. */
function refreshHud(player) {
  if (inQuestScene(player)) return;
  const party = Parties.partyOf(player);
  if (party && pendingApplicantHud.get(player) === party) return;
  const sender = player.getPacketSender();
  sender.sendSubInterface(Shared.OVERLAY_HUD_UID, INTERFACE.PARTY_HUD, 1);
  sender.sendVarbit(VARBIT.PARTY_STATE, party ? 1 : 0);
  const lines = Array.from({ length: Shared.MAX_PARTY_SIZE }, (_, i) =>
    (party?.members[i] ? Shared.partyDisplayName(party.members[i]) : "-"));
  sender.sendString(lines.join("<br>"), uid(INTERFACE.PARTY_HUD, 12));
}

function refreshParty(party, deferHudFor = null) {
  if (!party) return;
  for (const member of party.members) {
    // The members of a running raid have its HUD instead.
    if (member !== deferHudFor && !party.raid?.players.includes(member)) refreshHud(member);
    if (isViewing(member, party)) openInformation(member, party);
  }
  for (const applicant of party.applicants) {
    if (isViewing(applicant, party)) openInformation(applicant, party);
  }
}

function enterVerSinhaza({ player }) {
  if (Raid.raidOf(player)) return;
  // Back from a quest scene: the fade-in still owns slot 161:1, so the panel waits
  // until it has closed instead of replacing it on this tick.
  if (inQuestScene(player)) { restoreHudSoon(player); return; }
  refreshHud(player);
  Shared.fade(player, 200);
}

/** "gameframe:ready": Play on the welcome screen sent the game window again, without the party panel and the town's dimming on it. */
function showAfterPlay({ player }) {
  if (Shared.inVerSinhaza(player.getLocation())) enterVerSinhaza({ player });
}

/** In a raid, inside or on the way in; a member still outside has the lobby's ways out of the party. */
function isRaiding(player) {
  return Raid.raidOf(player)?.isInside(player) ?? false;
}

/** The lobby exit itself: out of the party (with its line), the HUD closed, any application withdrawn. */
function applyLobbyExit(player) {
  leaveParty(player, { leftLobby: true });
  player.getPacketSender().closeSubInterface(Shared.OVERLAY_HUD_UID);
  player.getPacketSender().sendVarbit(VARBIT.PARTY_STATE, 0);
  const applied = Parties.applicationOf(player);
  if (applied) {
    applied.withdraw(player);
    refreshParty(applied);
  }
}

/**
 * Leaving Ver Sinhaza (other than into the theatre) leaves a party or withdraws an application.
 * Into a quest scene it does neither yet: the scene may bring the player straight back, and only
 * where it leaves them decides. The exit is deferred and reconciled when the scene ends.
 */
function leaveVerSinhaza({ player }) {
  if (isRaiding(player)) return;
  if (inQuestScene(player)) { deferLobbyExit(player); return; }
  applyLobbyExit(player);
}

/** The scene took the player out of Ver Sinhaza: owe the lobby exit, but only if the scene
 * does not bring them back. Rechecked periodically until the scene is over, however it ends
 * (a normal return, a death at respawn, a logout, a server move out of the scene). */
function deferLobbyExit(player) {
  if (deferredExits.has(player)) return;
  deferredExits.add(player);
  reconcileDeferredExit(player);
}

function reconcileDeferredExit(player) {
  if (!deferredExits.has(player)) return;
  // Gone (a logout already left the party in logoutFromLobby): nothing to tell them.
  if (player.isRegistered?.() === false) { deferredExits.delete(player); return; }
  // Back in Ver Sinhaza, by a normal return or a scene recovery on login: the party stands.
  if (Shared.inVerSinhaza(player.getLocation())) { deferredExits.delete(player); return; }
  if (inQuestScene(player)) {
    Shared.later(player, 5, () => reconcileDeferredExit(player));
    return;
  }
  deferredExits.delete(player);
  if (isRaiding(player)) return;
  applyLobbyExit(player);
}

/** A login under a deferred exit (the same player back in the world): settle it where they logged in. */
function loginWithDeferredExit({ player }) {
  reconcileDeferredExit(player);
}

function leaveParty(player, { leftLobby = false } = {}) {
  const party = Parties.partyOf(player);
  const raid = party?.raid;
  // Only a member still outside: a logout inside keeps its place in the raid, and comes by here too (logoutFromLobby).
  if (!party || raid && (raid.isInside(player) || !raid.players.includes(player))) return;
  if (raid) raid.letGo(player);
  else party.remove(player);
  pendingApplicantHud.delete(player);
  // No normal-world recording of the lobby-leave line; 227/01779 tick 13028 (Leagues V) and
  // 234/03299 tick 10627 (Grid Master) carry it, corroboration only.
  if (leftLobby) player.sendMessage("You have left the lobby, so you have been removed from your party.");
  // Varp 1740 (tob_mycontroller) goes back to -1 right after, as the normal-world disbands do
  // (224/01429 tick 156, 224/01430 tick 22, 224/01431 tick 14).
  player.getPacketSender().sendConfig(VARP.HAS_PARTY, -1);
  refreshParty(party);
  if (!leftLobby) refreshHud(player);
}

/** "tob:let-go" { player }: out of a raid they never went into. */
function letGo({ player }) {
  player.getPacketSender().sendConfig(VARP.HAS_PARTY, -1);
  if (Shared.inVerSinhaza(player.getLocation())) refreshHud(player);
  else player.getPacketSender().closeSubInterface(Shared.OVERLAY_HUD_UID);
}

/** "tob:stayed-out" { player }: not let in. While they were on their way, leaving Ver Sinhaza didn't count. */
function stayedOut({ player }) {
  if (!Shared.inVerSinhaza(player.getLocation())) leaveVerSinhaza({ player });
}

// ---------------------------------------------------------------- 364: the party list

/** Whether they have this party's screen open now. One they closed, or that a prompt took the place of, stays closed. */
function isViewing(player, party) {
  return player.getAttribute(ATTR.VIEWING) === party.id && player.getInterfaceId() === INTERFACE.PARTY_INFORMATION;
}

/** A row: the five names (the viewer's own leader in white), size, preferences, mode and age. */
function rowText(party, viewer) {
  const names = Array.from({ length: Shared.MAX_PARTY_SIZE }, (_, i) => {
    const member = party.members[i];
    if (!member) return "";
    const name = Shared.partyDisplayName(member);
    return i === 0 && party.has(viewer) ? `<col=ffffff>${name}</col>` : name;
  });
  return `${names.join("|")}|${party.members.length}|${party.preferredSize}|${party.preferredCombat}|${Shared.MODES[party.mode].name}|${party.age()}`;
}

function openOverview(player) {
  const sender = player.getPacketSender();
  player.setAttribute(ATTR.VIEWING, null);
  sender.sendConfig(VARP.HAS_PARTY, Parties.partyOf(player) ? 0 : -1);
  sender.sendInterface(INTERFACE.PARTIES_OVERVIEW);
  const listed = Parties.listed();
  const rowIds = Array(Shared.LIST_ROWS).fill(null);
  for (let index = 0; index < Shared.LIST_ROWS; index++) {
    const party = listed[index];
    if (!party || party.raid) {
      sender.sendClientScript(SCRIPT.PARTY_ROW, index, "");
      continue;
    }
    rowIds[index] = party.id;
    sender.sendClientScript(SCRIPT.PARTY_ROW, index, rowText(party, player));
  }
  player.setAttribute(ATTR.LISTED_PARTY_IDS, rowIds);
  sender.sendInterfaceFlagsRange(LIST_BUTTONS_UID, 0, 2, PAUSEBUTTON);
  sender.sendInterfaceFlagsRange(LIST_UID, 0, Shared.LIST_ROWS - 1, PAUSEBUTTON);
}

function slotOf(event) {
  return Number.isInteger(event.slot) && event.slot >= 0 && event.slot < 0xffff ? event.slot : -1;
}

function clickListButton(event) {
  const { player } = event;
  const slot = slotOf(event);
  if (slot === LIST_BUTTON.REFRESH) {
    openOverview(player);
  } else if (slot === LIST_BUTTON.MY_PARTY) {
    if (isRaiding(player)) return;
    const existing = Parties.partyOf(player);
    if (existing?.raid) {
      // Our wording: no recording has a member open this with the party inside.
      Shared.options(player, "Your party is in the Theatre of Blood.",
        "Leave the party.", () => {
          leaveParty(player);
          openOverview(player);
        },
        "Stay in the party.", () => {});
      return;
    }
    const party = existing ?? Parties.create(player);
    const applied = Parties.applicationOf(player);
    if (applied && applied !== party) {
      applied.withdraw(player);
      refreshParty(applied);
    }
    if (!existing) bringGroup(player, party);
    openInformation(player, party);
    refreshHud(player);
  } else if (slot === LIST_BUTTON.FILTER) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT.LIST_FILTER, sender.getVarbit(VARBIT.LIST_FILTER) ? 0 : 1);
    openOverview(player);
  }
}

function selectRow(event) {
  const { player } = event;
  if (player.getInterfaceId() !== INTERFACE.PARTIES_OVERVIEW) return;

  const partyId = player.getAttribute(ATTR.LISTED_PARTY_IDS)?.[slotOf(event)];
  const party = Parties.byId(partyId);
  if (party && !party.raid) openInformation(player, party);
  else openOverview(player);
}

// ---------------------------------------------------------------- 50: a party's information

/** A member's line: name, combat, attack, strength, ranged, magic, defence, hitpoints, prayer, completions. */
function memberLine(player) {
  const { Skill } = Shared.core();
  const skills = player.getSkillManager();
  const levels = [Skill.ATTACK, Skill.STRENGTH, Skill.RANGED, Skill.MAGIC, Skill.DEFENCE, Skill.HITPOINTS, Skill.PRAYER]
    .map((skill) => skills.getMaxLevel(skill));
  return `${Shared.partyDisplayName(player)}|${skills.getCombatLevel()}|${levels.join("|")}|${Stats.completionsOf(player, "normal")}`;
}

function openInformation(player, party) {
  if (Raid.raidOf(player)) return;
  const sender = player.getPacketSender();
  player.setAttribute(ATTR.VIEWING, party.id);
  sender.sendInterface(INTERFACE.PARTY_INFORMATION);
  sender.sendClientScript(SCRIPT.PARTY_ARROWS);
  for (const arrow of INFO_ARROW_UIDS) sender.sendInterfaceFlagsRange(arrow, -1, -1, OP1);
  const rights = party.rightsOf(player);
  for (let index = 0; index < Shared.MAX_PARTY_SIZE; index++) {
    const member = party.members[index];
    sender.sendClientScript(SCRIPT.PARTY_MEMBER, rights, member ? memberLine(member) : "");
  }
  if (party.has(player) || party.applicants.includes(player)) {
    for (const applicant of party.applicants) sender.sendClientScript(SCRIPT.PARTY_APPLICANT, memberLine(applicant));
  }
  sender.sendClientScript(SCRIPT.PARTY_FOOTER, rights, party.preferredSize, party.preferredCombat, Shared.MODES[party.mode].index);
}

/**
 * Captured (227/01764 tick 24404): "Select a mode. Currently set to Normal Mode." with the three
 * modes, then party information again. Wiki: Hard Mode needs everyone to have a Normal Mode
 * completion (our wording for the refusal; no capture has one).
 */
function chooseMode(player, party) {
  const set = (mode) => {
    if (!Shared.inVerSinhaza(player.getLocation())) return;
    // Back, Disband and the list can be used behind the question. Then it sets nothing, and what they went to is back.
    const shown = viewedParty(player);
    if (!shown) {
      openOverview(player);
      return;
    }
    if (shown !== party || !party.isLeader(player) || party.raid) {
      openInformation(player, shown);
      return;
    }
    if (mode === "hard" && !party.members.every(Stats.canPlayHard)) {
      player.sendMessage(HARD_LOCKED);
    } else {
      party.mode = mode;
      player.setAttribute(Parties.DEFAULT_MODE_ATTRIBUTE, mode);
    }
    refreshParty(party);
    openInformation(player, party);
  };
  Shared.options(player, `Select a mode. Currently set to ${Shared.MODES[party.mode].name} Mode.`,
    "Entry Mode.", () => set("entry"),
    "Normal Mode.", () => set("normal"),
    "Hard Mode.", () => set("hard"));
}

function viewedParty(player) {
  const id = player.getAttribute(ATTR.VIEWING);
  return id ? Parties.byId(id) : null;
}

/** Where every main screen is mounted, also those that don't count as the player's open interface (the chat channel's Setup). */
const MAIN_SCREEN_UID = (161 << 16) | 16;
/** The numbers asked for in place of a party's screen. */
const preferencePrompts = new WeakSet();

/** Asks a party's leader for one of its preferences, then shows them the party again. */
function promptPreference(player, party, title, maximum, apply) {
  // Another screen can have come over the party's in this very tick.
  if (player.getPacketSender().getSubInterfaceAt(MAIN_SCREEN_UID)?.groupId !== INTERFACE.PARTY_INFORMATION) return;
  player.getPacketSender().sendInterfaceRemoval();
  const action = {
    // "(or 0 to clear it)".
    acceptsZero: true,
    execute: (value) => {
      preferencePrompts.delete(action); // answered: the party's screen may open again
      if (!party.isLeader(player) || !Shared.inVerSinhaza(player.getLocation())) return;
      apply(Math.max(0, Math.min(maximum, value | 0)));
      refreshParty(party);
      openInformation(player, party);
    },
  };
  preferencePrompts.add(action);
  player.setEnteredAmountAction(action);
  player.getPacketSender().sendEnterAmountPrompt(title);
}

/** "interface:opened": a prompt ends unanswered when another screen opens. The client answers some of those with a 0 (script 4020). */
function endPreferencePrompt({ player, targetUid }) {
  if (targetUid === MAIN_SCREEN_UID && preferencePrompts.has(player.getEnteredAmountAction?.())) player.getPacketSender().abortInputPrompt();
}

/** Apply, withdraw, leave or (the leader) disband, by the viewer's rights. */
function primaryAction(player, party) {
  const rights = party.rightsOf(player);
  if (party.raid && party.has(player)) {
    leaveParty(player);
    openOverview(player);
    return;
  }
  if (rights === RIGHTS.LEADER) {
    const members = [...party.members];
    const applicants = [...party.applicants];
    party.dispose();
    for (const member of members) {
      member.sendMessage("Your party has disbanded.");
      // Then varp 1740 (tob_mycontroller) to -1: 224/01430 tick 22, 224/01431 tick 14.
      member.getPacketSender().sendConfig(VARP.HAS_PARTY, -1);
      refreshHud(member);
      if (isViewing(member, party)) openOverview(member);
    }
    for (const applicant of applicants) if (isViewing(applicant, party)) openOverview(applicant);
  } else if (rights === RIGHTS.MEMBER) {
    leaveParty(player);
    openOverview(player);
  } else if (rights === RIGHTS.APPLICANT) {
    party.withdraw(player);
    refreshParty(party);
    openInformation(player, party);
  } else if (rights === RIGHTS.CAN_APPLY) {
    const current = Parties.partyOf(player);
    if (current) {
      player.getPacketSender().sendInterfaceRemoval();
      player.sendMessage("You cannot apply for this party if you're already in another one.");
      Shared.options(player, "You are already in a party.",
        "Stay in my existing party.", () => openInformation(player, party),
        "Quit that one and apply to this one.", () => {
          if (party.raid || !Parties.byId(party.id)) {
            statementThenOverview(player, "That party is no longer recruiting.");
            return;
          }
          // `apply` says so when the party can't take them: then they stay in their own.
          if (party.applicants.length < Shared.MAX_APPLICANTS) leaveParty(player);
          apply(player, party);
        });
      return;
    }
    apply(player, party);
  } else if (rights === RIGHTS.BLOCKED) {
    player.getPacketSender().sendInterfaceRemoval();
    Shared.statement(player, "You have been declined by this party.");
  }
}

function apply(player, party) {
  if (party.raid || !Parties.byId(party.id)) return;
  if (party.applicants.length >= Shared.MAX_APPLICANTS) {
    player.sendMessage("There are too many applicants for this party at the moment.");
    openInformation(player, party);
    return;
  }
  enlist(party, player);
  if (letsStraightIn(party, player)) {
    acceptAsLeader(party, player);
  } else {
    refreshParty(party);
  }
  openInformation(player, party);
}

/** An application to this party, withdrawing any other (whose screens follow). */
function enlist(party, player) {
  const before = Parties.applicationOf(player);
  party.apply(player);
  if (before && before !== party) refreshParty(before);
}

/** The leader's Accept for one of the party's applicants. */
function acceptAsLeader(party, applicant, notifyApplicant = true) {
  answerApplicant(party.leader, party, party.applicants.indexOf(applicant), true, { notifyApplicant, deferHud: false });
}

function answerApplicant(player, party, index, accept, { notifyApplicant = true, deferHud = true } = {}) {
  const applicant = party.applicants[index];
  if (!applicant) {
    openInformation(player, party);
    return;
  }
  if (accept) {
    if (party.members.length >= Shared.MAX_PARTY_SIZE) {
      player.sendMessage("Your raiding party is already full.");
      openInformation(player, party);
      return;
    }
    if (Parties.partyOf(applicant)) {
      party.withdraw(applicant);
      player.getPacketSender().sendInterfaceRemoval();
      Shared.statement(player, `${Shared.partyDisplayName(applicant)} appears to have joined another party.`);
      return;
    }
    if (party.accept(applicant)) {
      if (notifyApplicant) {
        const leaderName = Shared.partyDisplayName(party.leader);
        applicant.sendMessage(`Your application to the party of ${leaderName} has been accepted.`);
      }
      if (deferHud) {
        // 227/00553 ticks 11915–11916: the message arrives one tick before party status 6440.
        pendingApplicantHud.set(applicant, party);
        Shared.later(applicant, 1, () => {
          if (pendingApplicantHud.get(applicant) !== party) return;
          pendingApplicantHud.delete(applicant);
          if (party.has(applicant) && !party.raid) refreshHud(applicant);
        });
      }
    }
  } else {
    party.decline(applicant);
    applicant.sendMessage(`Your application to the party of ${Shared.partyDisplayName(party.leader)} has been declined.`);
  }
  refreshParty(party);
  if (isViewing(applicant, party)) openInformation(applicant, party);
}

function clickInformation(event) {
  const { player } = event;
  const slot = slotOf(event);
  const party = viewedParty(player);
  if (slot === INFO_BUTTON.REFRESH && (!party || party.raid)) {
    if (player.getInterfaceId() === INTERFACE.PARTY_INFORMATION) {
      // 227/01833 ticks 3480–3482. Retire the details modal while keeping the new chatbox.
      statementThenOverview(player, "That party is no longer recruiting.");
      player.setInterfaceId(-1);
      player.getPacketSender().closeInterface(INTERFACE.PARTY_INFORMATION);
    }
    return;
  }
  if (slot === INFO_BUTTON.BACK || !party) {
    openOverview(player);
    return;
  }
  const leader = party.isLeader(player);
  if (slot === INFO_BUTTON.REFRESH) {
    openInformation(player, party);
  } else if (slot === INFO_BUTTON.PRIMARY) {
    primaryAction(player, party);
  } else if (slot === INFO_BUTTON.UNBLOCK && leader) {
    party.blocked.clear();
    refreshParty(party);
  } else if (slot === INFO_BUTTON.SIZE && leader) {
    promptPreference(player, party, "Set a preferred party size (or 0 to clear it)", Shared.MAX_PARTY_SIZE, (value) => { party.preferredSize = value; });
  } else if (slot === INFO_BUTTON.COMBAT && leader) {
    promptPreference(player, party, "Set a preferred combat level (or 0 to clear it)", 126, (value) => { party.preferredCombat = value; });
  } else if (slot === INFO_BUTTON.MODE && leader) {
    chooseMode(player, party);
  } else if (slot >= INFO_BUTTON.MEMBER_FIRST && slot < INFO_BUTTON.ACCEPT_FIRST && leader) {
    const member = party.members[slot - INFO_BUTTON.MEMBER_FIRST];
    if (!member) {
      openInformation(player, party);
      return;
    }
    if (member === player) {
      primaryAction(player, party);
      return;
    }
    // While the raid runs, only a member who hasn't gone in can be removed.
    if (party.raid?.isInside(member)) {
      openInformation(player, party);
      return;
    }
    member.sendMessage("You have been removed from the party.");
    leaveParty(member);
    refreshParty(party);
  } else if (slot >= INFO_BUTTON.ACCEPT_FIRST && slot < INFO_BUTTON.DECLINE_FIRST && leader) {
    answerApplicant(player, party, slot - INFO_BUTTON.ACCEPT_FIRST, true);
  } else if (slot >= INFO_BUTTON.DECLINE_FIRST && slot < INFO_BUTTON.DECLINE_FIRST + Shared.MAX_APPLICANTS && leader) {
    answerApplicant(player, party, slot - INFO_BUTTON.DECLINE_FIRST, false);
  } else {
    // The client waits on a pause button until the interface is redrawn.
    openInformation(player, party);
  }
}

function refreshPartyOrder(party, deferHudFor = null) {
  refreshParty(party, deferHudFor);
  for (const viewer of Shared.core().World.getPlayers()) {
    if (isViewing(viewer, party) && !party.has(viewer) && !party.applicants.includes(viewer)) {
      openInformation(viewer, party);
    }
  }
}

function finishPartyHandover(player, request, accepted) {
  if (pendingPartyHandover.get(player) !== request) return;
  pendingPartyHandover.delete(player);
  const { party, member } = request;
  if (viewedParty(player) !== party || !party.isLeader(player) || !Shared.inVerSinhaza(player.getLocation())) return;
  if (!accepted || party.raid || party.members[1] !== member) {
    openInformation(player, party);
    return;
  }

  party.swap(0, 1);
  refreshPartyOrder(party, player);
  openInformation(player, party);
  // 237/1162 ticks 15860–15861: the old leader's details redraw before their lobby HUD.
  Shared.later(player, 1, () => {
    if (Parties.partyOf(player) === party && !party.raid) refreshHud(player);
  });
}

function partyHandoverClosed({ player, interfaceId }) {
  if (interfaceId !== CONFIRMATION_MENU) return;
  const request = pendingPartyHandover.get(player);
  if (!request) return;
  // The prompt closes before its choice callback. Handle dismissal only if no choice consumed it.
  Shared.later(player, 1, () => {
    if (pendingPartyHandover.get(player) !== request) return;
    if (player.getInterfaceId() >= 0 || player.getPacketSender().getChatboxGroupId() >= 0) {
      pendingPartyHandover.delete(player);
      return;
    }
    finishPartyHandover(player, request, false);
  });
}

function clickPartyArrow(event) {
  const { player, buttonId } = event;
  if (player.getInterfaceId() !== INTERFACE.PARTY_INFORMATION || (event.opId ?? event.action) !== 1) return;
  const party = viewedParty(player);
  if (!party) return;
  event.handled = true;
  if (!Shared.inVerSinhaza(player.getLocation())) return;

  const arrow = (buttonId & 0xffff) - INFO_ARROW_FIRST;
  const from = Math.floor(arrow / 2);
  const to = from + (arrow % 2 === 0 ? -1 : 1);
  if (!party.isLeader(player) || party.raid || !party.members[from] || !party.members[to]) {
    openInformation(player, party);
    return;
  }
  if (from === 0 || to === 0) {
    const request = { party, member: party.members[1] };
    player.getPacketSender().sendInterfaceRemoval();
    pendingPartyHandover.set(player, request);
    Shared.options(player, "Continue?",
      "Yes", () => finishPartyHandover(player, request, true),
      "No", () => finishPartyHandover(player, request, false));
    return;
  }
  party.swap(from, to);
  refreshPartyOrder(party);
}

/** A pause button on either interface: its parent and the child resumed. */
function resumeButton(event) {
  const { player, buttonId } = event;
  if (![LIST_BUTTONS_UID, LIST_UID, INFO_UID].includes(buttonId)) return;
  event.handled = true;
  // The board is in Ver Sinhaza.
  if (!Shared.inVerSinhaza(player.getLocation())) return;
  // A click can come too late: a party's screen may have come over the list, but nothing else.
  const screen = player.getInterfaceId();
  if (screen !== INTERFACE.PARTY_INFORMATION && (screen !== INTERFACE.PARTIES_OVERVIEW || buttonId === INFO_UID)) return;
  const click = { player, slot: event.action };
  if (buttonId === LIST_BUTTONS_UID) clickListButton(click);
  else if (buttonId === LIST_UID) selectRow(click);
  else clickInformation(click);
}

// ---------------------------------------------------------------- player groups (the Grouping plugin)

/** At startup: the most players the theatre takes, for the groups' size checks. */
function announceActivity() {
  Shared.api().emitCustomEvent("grouping:activity", { name: GROUPING_ACTIVITY, maxSize: Shared.MAX_PARTY_SIZE });
}

/** The player's group as the Grouping plugin answers it (nothing set without that plugin). */
function groupOf(player) {
  const request = { player, activity: GROUPING_ACTIVITY, maxSize: Shared.MAX_PARTY_SIZE };
  Shared.api().emitCustomEvent("grouping:members", request);
  return request;
}

function inLeadersGroup(player, party) {
  const request = { player, other: party.leader, same: false };
  Shared.api().emitCustomEvent("grouping:same-group", request);
  return request.same === true;
}

/** A member of the leader's group is accepted at once, unless declined before or the party is full. */
function letsStraightIn(party, player) {
  return party.members.length < Shared.MAX_PARTY_SIZE && !party.blocked.has(player.getUsername())
    && inLeadersGroup(player, party);
}

/**
 * A group member joins a new party only where they could apply themselves: in Ver Sinhaza, having
 * met the Mysterious Stranger (the board calls anyone else over), and in no other party.
 */
function canBring(party, member) {
  return party.members.length < Shared.MAX_PARTY_SIZE && Shared.inVerSinhaza(member.getLocation())
    && hasMetStranger(member) && !Parties.partyOf(member);
}

/**
 * A group's leader making a party: each member online who could join is accepted in the group's
 * order while there's room; the others are told how to follow, and a leader whose group is too
 * big for the theatre is told so.
 */
function bringGroup(leader, party) {
  const group = groupOf(leader);
  if (!group.isLeader) return;
  if (group.fits === false && group.message) leader.sendMessage(group.message);
  for (const member of group.members ?? []) {
    if (member === leader) continue;
    if (canBring(party, member)) {
      enlist(party, member);
      // Grouping creates this application on the member's behalf.
      acceptAsLeader(party, member, false);
    } else {
      member.sendMessage(`${Shared.displayName(leader)} has made a Theatre of Blood party for your group. Apply at the notice board and you'll be let straight in.`);
    }
  }
}

// ---------------------------------------------------------------- the notice board and entrance

/**
 * Captured (234/03285 tick 23906) and Transcript:Mysterious Stranger: someone who hasn't spoken to
 * the Mysterious Stranger is called over instead ("Hey. Over here."). Someone with a completion has.
 */
function hasMetStranger(player) {
  if (player.getAttribute(ATTR.MET_STRANGER)) return true;
  const request = { player, complete: false };
  Shared.api().emitCustomEvent("tob:has-completion", request);
  return request.complete;
}

function callOver(player) {
  Shared.npcSay(player, Shared.NPC.MYSTERIOUS_STRANGER, "Hey. Over here.");
}

/** Open the list behind the message box, then close the chatbox without removing the list. */
function statementThenOverview(player, text) {
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, text),
    new ActionDialogue(1, { execute: () => {
      openOverview(player);
      player.getPacketSender().closeInterface(MESSAGE_BOX);
    } }),
  ));
}

/** 231/409 t0: no party at login. Run after Raid.returnAfterLogout resolves a saved return. */
function syncPartyOnLogin({ player }) {
  if (!Parties.partyOf(player) && !Raid.raidOf(player)) {
    player.getPacketSender().sendConfig(VARP.HAS_PARTY, -1);
  }
}

function syncNoticeBoardFlag({ player }) {
  if (player.getAttribute(USED_NOTICE_BOARD_ATTRIBUTE)) {
    player.getPacketSender().sendVarbit(VARBIT.USED_NOTICE_BOARD, 1);
  }
}

/** Captured in 227/00101 ticks 25574–25608, 234/03285 ticks 23940–23950 and 237/01162 ticks 12855–12866. */
function introduceNoticeBoard(player) {
  const { DialogueChainBuilder, StatementDialogue, OptionDialogue } = Shared.core();
  const introduction = [
    "From this notice board, you can form or join a Theatre of Blood",
    "raiding party. The raid has three difficulty modes to select from. If",
    "you're forming your own party, you can pick what mode you want.",
    "If you have limited raiding experience, you'll likely want to start with",
    "Entry Mode. Otherwise, you might prefer Normal Mode.",
  ].join("<br>");
  const experience = new OptionDialogue(1, { executeOption: (option) => {
    const mode = option === 1 ? "entry" : "normal";
    player.setAttribute(Parties.DEFAULT_MODE_ATTRIBUTE, mode);
    player.setAttribute(USED_NOTICE_BOARD_ATTRIBUTE, true);
    syncNoticeBoardFlag({ player });
    statementThenOverview(player,
      `When you form a raiding party, it will be set to ${Shared.MODES[mode].name} Mode. If<br>`
      + "you wish to pick a different difficulty mode, you can do so at any<br>"
      + "time from this notice board.");
  } }, "Not very experienced. I'll start with Entry Mode.", "Quite experienced. I'll start with Normal Mode.")
    .setTitle("How experienced are you with raids?");
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, introduction),
    experience,
  ));
}

function readNoticeBoard({ player }) {
  if (!hasMetStranger(player)) {
    callOver(player);
  } else if (player.getAttribute(USED_NOTICE_BOARD_ATTRIBUTE)) {
    openOverview(player);
  } else {
    introduceNoticeBoard(player);
  }
  return true;
}

/**
 * The first conversation (Transcript:Mysterious Stranger, 227/00101 tick 22597): remembered, so
 * the board opens. The quest unit plays the conversation (its first, or the Wiki's initial lines for
 * someone without its requirement); this only notes it was held.
 */
function talkToStranger({ player, npcId }) {
  if (!Shared.inVerSinhaza(player.getLocation()) || player.getAttribute(ATTR.MET_STRANGER)) return false;
  player.setAttribute(ATTR.MET_STRANGER, true);
  return false;
}

function hasEscapeCrystal(player) {
  return ESCAPE_CRYSTALS.some((id) => player.getInventory().contains(id) || player.getEquipment().contains?.(id));
}

/**
 * The theatre's entrance: no party opens the list; the leader goes first; the first time,
 * a warning about deaths; without an escape crystal, an offer to buy one.
 */
function useEntrance(event) {
  const { player } = event;
  const party = Parties.partyOf(player);
  if (!party) {
    if (!hasMetStranger(player)) {
      callOver(player);
      return true;
    }
    Shared.options(player, "You are not in a party...",
      "Form or join a party", () => openOverview(player),
      "Observe a specific party", () => Shared.api().emitCustomEvent("tob:observe", { player, recent: false }),
      "Observe recent party", () => Shared.api().emitCustomEvent("tob:observe", { player, recent: true }),
      "Cancel", () => {});
    return true;
  }
  if (!party.isLeader(player) && !party.raid) {
    Shared.statement(player, `Your leader, ${Shared.partyDisplayName(party.leader)}, must go first.`);
    return true;
  }
  // A league that locks bosses (Shattered Relics) refuses the way in, and says so.
  const lock = { player, name: "Verzik Vitur", notify: true, locked: false };
  Shared.api().emitCustomEvent("league:boss-locked", lock);
  if (lock.locked) return true;
  if (!player.getAttribute(ATTR.WARNED)) {
    const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = Shared.core();
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new StatementDialogue(0, "<col=7f0000>Warning:</col> The Theatre of Blood is <col=7f0000>dangerous</col>. Once you enter, you are at <col=7f0000>risk of death</col>. The only method of escape is to resign or defeat the Theatre. <col=7f0000>Teleporting is restricted</col>, and <col=7f0000>logging out is considered a death</col>. Your <col=7f0000>items will be lost</col> if the whole party dies."),
      new StatementDialogue(1, "You will not see the warning again should you accept."),
      new ActionDialogue(2, {
        execute: () => Shared.options(player, "Accept the warning and proceed?",
          "Yes - proceed.", () => {
            player.setAttribute(ATTR.WARNED, true);
            askAboutCrystals(player, party);
          },
          "No - stay out.", () => {}),
      }),
    ));
    return true;
  }
  askAboutCrystals(player, party);
  return true;
}

function askAboutCrystals(player, party) {
  if (hasEscapeCrystal(player) || player.getAttribute(ATTR.NO_CRYSTAL_PROMPT)) {
    enterTheatre(player, party);
    return;
  }
  // Captured (227/01764, 234/03299) in the crystal's former name, "Verzik's crystals".
  Shared.options(player, "Only escape crystals can teleport out of the Theatre.",
    "Go and buy escape crystals.", () => Shared.core().ShopManager.open(player, MYSTERIOUS_STRANGER_SHOP),
    "Enter the Theatre without any escape crystals.", () => enterTheatre(player, party),
    "Enter the Theatre, and don't ask this again.", () => {
      player.setAttribute(ATTR.NO_CRYSTAL_PROMPT, true);
      enterTheatre(player, party);
    });
}

/** The entrance's questions can be answered late: only from Ver Sinhaza, by someone still in that party. */
function mayStillEnter(player, party) {
  return Shared.inVerSinhaza(player.getLocation()) && Parties.partyOf(player) === party && !party.raid?.isInside(player);
}

function enterTheatre(player, party) {
  if (!mayStillEnter(player, party) || Entering.refused(player)) return;
  if (party.raid) {
    party.raid.enter(player);
    return;
  }
  Shared.options(player, `Is your party ready? Members: ${party.members.length}. Mode: ${Shared.MODES[party.mode].name}.`,
    "Yes, let's go!", () => {
      if (!mayStillEnter(player, party) || party.raid || !party.isLeader(player) || Entering.refused(player)) return;
      if (party.mode === "hard" && !party.members.every(Stats.canPlayHard)) {
        player.sendMessage(HARD_LOCKED);
        return;
      }
      Raid.begin(player)?.enter(player);
    },
    "Cancel.", () => {});
}

/**
 * Logging out in Ver Sinhaza leaves the party too (the HUD and lists follow), and its raid if they never went in: they
 * have no place in it to come back to, and it would never be empty. Inside, the raid sees the logout itself.
 */
function logoutFromLobby({ player }) {
  // A logout settles a deferred exit itself (below): a later login owes no second one.
  deferredExits.delete(player);
  const raid = Raid.raidOf(player);
  if (raid) {
    if (player.getArea?.() !== raid.area) raid.remove(player);
    return;
  }
  leaveParty(player);
  const applied = Parties.applicationOf(player);
  if (applied) {
    applied.withdraw(player);
    refreshParty(applied);
  }
}

module.exports = function registerTheatreLobby(api) {
  Shared.bind(api);
  api.persistAttribute(ATTR.WARNED);
  api.persistAttribute(ATTR.NO_CRYSTAL_PROMPT);
  api.persistAttribute(ATTR.MET_STRANGER);
  api.persistAttribute(USED_NOTICE_BOARD_ATTRIBUTE, false);
  api.persistAttribute(Parties.DEFAULT_MODE_ATTRIBUTE, "normal");
  api.onNpcInteraction("Mysterious Stranger", { "Talk-to": talkToStranger });
  api.onZoneEnter(Shared.VER_SINHAZA, enterVerSinhaza);
  api.onZoneExit(Shared.VER_SINHAZA, leaveVerSinhaza);
  api.onCustomEvent("gameframe:ready", showAfterPlay);
  api.onPlayerLogout(logoutFromLobby);
  api.onCustomEvent("tob:let-go", letGo);
  api.onCustomEvent("tob:stayed-out", stayedOut);
  api.onPlayerLogin(syncNoticeBoardFlag);
  api.onPlayerLogin(loginWithDeferredExit);
  api.onServerStartup(announceActivity);
  Shared.onObject(api, Shared.OBJECT.NOTICE_BOARD, readNoticeBoard);
  Shared.onObject(api, Shared.OBJECT.ENTRANCE, useEntrance);
  api.onInterfaceActionClick(resumeButton);
  api.onInterfaceActionButton(INFO_ARROW_UIDS, clickPartyArrow);
  api.onCustomEvent("interface:closed", partyHandoverClosed);
  api.onCustomEvent("interface:opened", endPreferencePrompt);
};

Object.assign(module.exports, {
  ATTR, LIST_BUTTONS_UID, LIST_UID, INFO_UID, LIST_BUTTON, INFO_BUTTON, openOverview, openInformation, rowText, memberLine, clickListButton, clickInformation, resumeButton,
  LIST_ROW_UIDS, GROUPING_ACTIVITY, announceActivity,
  useEntrance, refreshHud, leaveParty, syncPartyOnLogin,
});
