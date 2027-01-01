"use strict";

/**
 * The Grouping Board (Inspect): the party list (tfa_partylist, 977) and a party's details
 * (tfa_partydetails, 976), and the lobby overlay's party names (tfa_lobby, 975).
 *
 * Captured: opening the list, Make Party, the details screen's refresh, tab and accept clicks,
 * tfa_mycontroller (5913) and tfa_client_partystatus (16386). The cache scripts give the rest
 * (docs/fractured-archive.md): both screens count their rows from their onload script, so every
 * redraw opens the interface again, as live does; the details screen asks for a refresh (sub 1)
 * every ~17 ticks by itself. Not captured (our wording): the prompts and refusals.
 *
 * Player groups (the Grouping plugin, docs/grouping.md; not an OSRS feature, and unrelated to this
 * board's name): a group's leader making a party brings the group members waiting in the lobby,
 * and a member applying to it is accepted at once. Without a group (or that plugin) nothing changes.
 */

const Shared = require("./Shared.FracturedArchive");
const Parties = require("./Parties.FracturedArchive");
const Records = require("./Records.FracturedArchive");

const { SCRIPT } = Shared;
const { RIGHTS } = Parties;

/** 977:1's buttons (enum 6059). */
const LIST_BUTTON = { REFRESH: 0, MY_PARTY: 1, FILTER: 2 };
/** 976:1's buttons (enum 6057 and the row scripts). */
const DETAILS_BUTTON = {
  BACK: 0, REFRESH: 1, UNBLOCK: 2, SIZE: 3, COMPLETIONS: 4, MODE: 5, PRIMARY: 6,
  MEMBERS_TAB: 7, APPLICANTS_TAB: 8, SPECTATING: 9,
  KICK_FIRST: 10, MOVE_UP_FIRST: 18, MOVE_DOWN_FIRST: 26, ACCEPT_FIRST: 34, REJECT_FIRST: 41,
};
const DETAILS_BUTTON_LAST = 47;
/** The details screen's panels (10060's last argument): new parties open on the applicants. */
const TAB = { MEMBERS: 0, APPLICANTS: 1 };
const PAUSEBUTTON = 1 << 0;
/** The name the Grouping plugin knows the raid by (its activities drop "The", as Royal Titans). */
const GROUPING_ACTIVITY = "Fractured Archive";

const ATTR = {
  /** The party whose details the player has open (not saved). */
  VIEWING: "fractured-archive:viewing-party",
  /** What the details screen's buttons have stood for since the player opened it (`noteShown`; not saved). */
  SHOWN: "fractured-archive:details-shown",
  TAB: "fractured-archive:details-tab",
  /** The list's Friends/Clan Only filter (varbit 16380, which the row script reads). */
  FRIENDS_FILTER: "fractured-archive:friends-filter",
};

// ---------------------------------------------------------------- the lobby overlay

/** 975:5 lists the party's eight slots, "-" where empty; 16386 says 0 no party, 1 party, 2 go in. */
function refreshOverlay(player) {
  const party = Parties.partyOf(player);
  const sender = player.getPacketSender();
  const lines = Array.from({ length: Shared.MAX_PARTY_SIZE }, (_, i) =>
    (party?.members[i] ? Shared.displayName(party.members[i]) : "-"));
  sender.sendString(lines.join("<br>"), Shared.id("component", "LOBBY_NAMES"));
  sender.sendVarbit(Shared.id("varbit", "PARTY_STATUS"), !party ? 0 : party.raid?.canJoin() ? 2 : 1);
  sender.sendConfig(Shared.id("varp", "CONTROLLER"), party ? party.controller : -1);
}

/**
 * "fractured-archive:party-changed": a raider has left the party, or its raid is over and no "Step Inside Now!" is left. The
 * members in the lobby see it, also on the party's screen if they have that open: they may lead now, which changes what its
 * buttons do.
 */
function showPartyChange({ party }) {
  for (const member of party.members) {
    if (party.raid?.hasMember(member)) continue;
    refreshOverlay(member);
    if (isViewing(member, party)) openDetails(member, party);
  }
}

function refreshParty(party) {
  if (!party) return;
  for (const member of party.members) {
    if (party.raid?.hasMember(member)) continue;
    refreshOverlay(member);
    if (isViewing(member, party)) openDetails(member, party);
  }
  for (const applicant of party.applicants) {
    if (isViewing(applicant, party)) openDetails(applicant, party);
  }
}

/** Out of the party, unless already inside the Archive with it (the raid handles that). */
function leaveParty(player) {
  const party = Parties.partyOf(player);
  if (!party || party.raid?.hasMember(player)) return;
  party.remove(player);
  party.raid?.dropFromRoster(player);
  refreshParty(party);
  refreshOverlay(player);
}

/** Leaving the lobby (or logging out there) leaves a party and withdraws an application. */
function leaveLobby(player) {
  leaveParty(player);
  withdrawApplication(player);
}

function withdrawApplication(player) {
  const applied = Parties.applicationOf(player);
  if (applied) {
    applied.withdraw(player);
    refreshParty(applied);
  }
}

// ---------------------------------------------------------------- 977: the party list

/** Whether they have this party's screen open now. One they closed, or that a prompt took the place of, stays closed. */
function isViewing(player, party) {
  return player.getAttribute(ATTR.VIEWING) === party.id && player.getInterfaceId() === Shared.id("iface", "PARTY_DETAILS");
}

/** Completions, shown on the details screen: the overall count the Alliance records keep. */
function completionsOf(player) {
  return Records.completionsOf(player);
}

/** A row: the eight names (leader first), members, preferred size and completions, mode, age. */
function rowText(party) {
  const names = Array.from({ length: Shared.MAX_PARTY_SIZE }, (_, i) =>
    (party.members[i] ? Shared.displayName(party.members[i]) : ""));
  const mode = party.mode === Parties.MODE.PRACTICE ? "Practice" : "Normal";
  return `${names.join("|")}|${party.members.length}|${party.preferredSize}|${party.preferredCompletions}|${mode}|${party.age()}`;
}

function openList(player) {
  const sender = player.getPacketSender();
  player.setAttribute(ATTR.VIEWING, null);
  player.setAttribute(ATTR.SHOWN, null);
  refreshOverlay(player);
  sender.sendInterface(Shared.id("iface", "PARTY_LIST"));
  const listed = Parties.listed();
  // The row with index 44 lays the list out, so it goes last.
  for (let row = 0; row < Shared.LIST_ROWS; row++) {
    const party = listed[row];
    sender.sendClientScript(SCRIPT.PARTY_ROW, row, party ? rowText(party) : "");
  }
  sender.sendInterfaceFlagsRange(Shared.id("component", "LIST_CONTENTS"), 0, 2, PAUSEBUTTON);
  sender.sendInterfaceFlagsRange(Shared.id("component", "LIST_ROWS"), 0, Shared.LIST_ROWS - 1, PAUSEBUTTON);
}

function clickList(player, slot) {
  if (slot === LIST_BUTTON.MY_PARTY) {
    let party = Parties.partyOf(player);
    if (!party) {
      party = Parties.create(player);
      player.setAttribute(ATTR.TAB, TAB.APPLICANTS);
      refreshOverlay(player);
      bringGroup(player, party);
    }
    openDetails(player, party);
  } else if (viewedParty(player)) {
    // Sent before a party's screen came over the list: it stays, with what its buttons have stood for.
    return;
  } else if (slot === LIST_BUTTON.FILTER) {
    const on = player.getAttribute(ATTR.FRIENDS_FILTER) === true;
    player.setAttribute(ATTR.FRIENDS_FILTER, !on);
    player.getPacketSender().sendVarbit(Shared.id("varbit", "FRIENDS_FILTER"), on ? 0 : 1);
    openList(player);
  } else {
    openList(player);
  }
}

/** A row clicked: the sub is the row index the script was sent with. */
function selectRow(player, row) {
  const party = Parties.listed()[row];
  if (!party) {
    if (!viewedParty(player)) openList(player);
    return;
  }
  openDetails(player, party);
}

// ---------------------------------------------------------------- 976: a party's details

/** name|combat|attack|strength|ranged|magic|defence|hitpoints|prayer|completions|practice. */
function memberLine(player) {
  const { Skill } = Shared.core();
  const skills = player.getSkillManager();
  const levels = [Skill.ATTACK, Skill.STRENGTH, Skill.RANGED, Skill.MAGIC, Skill.DEFENCE, Skill.HITPOINTS, Skill.PRAYER]
    .map((skill) => skills.getMaxLevel(skill));
  return `${Shared.displayName(player)}|${skills.getCombatLevel()}|${levels.join("|")}|${completionsOf(player)}|0`;
}

function openDetails(player, party) {
  if (party.raid?.hasMember(player)) return;
  const sender = player.getPacketSender();
  const rights = party.rightsOf(player);
  player.setAttribute(ATTR.VIEWING, party.id);
  noteShown(player, party);
  sender.sendInterface(Shared.id("iface", "PARTY_DETAILS"));
  // Eight member rows, leader first: the footer counts applicants from the ninth row on.
  for (let index = 0; index < Shared.MAX_PARTY_SIZE; index++) {
    const member = party.members[index];
    sender.sendClientScript(SCRIPT.PARTY_MEMBER, rights, member ? memberLine(member) : "");
  }
  for (const applicant of party.applicants.slice(0, Parties.APPLICANT_ROWS)) {
    sender.sendClientScript(SCRIPT.PARTY_APPLICANT, memberLine(applicant));
  }
  const tab = player.getAttribute(ATTR.TAB) ?? TAB.MEMBERS;
  sender.sendClientScript(SCRIPT.PARTY_FOOTER, rights, party.preferredCompletions, party.mode, party.preferredSize,
    party.spectating ? 0 : 1, tab);
  sender.sendInterfaceFlagsRange(Shared.id("component", "DETAILS_BUTTONS"), 0, DETAILS_BUTTON_LAST, PAUSEBUTTON);
}

/**
 * A click on the details screen carries only its button's number, and may be on its way as somebody leaves and the rows move
 * up. So it is kept what the main button (by the viewer's rights) and each member's and applicant's row (by `placeOf`, so
 * not only the name) have stood for since the player opened the screen. A click on one that hasn't always stood for the
 * same is answered by a question that names what it does now: see `clickDetails`.
 */
function noteShown(player, party) {
  const before = player.getAttribute(ATTR.SHOWN);
  const placeAt = (players) => (_, row) => (players[row] ? party.placeOf(players[row]) : null);
  const rights = party.rightsOf(player);
  const buttons = [
    // An Apply is to the leader on the screen: it isn't drawn again for someone who has yet to apply.
    rights === RIGHTS.CAN_APPLY ? `apply ${party.placeOf(party.leader)}` : rights,
    ...Array.from({ length: Shared.MAX_PARTY_SIZE }, placeAt(party.members)),
    ...Array.from({ length: Parties.APPLICANT_ROWS }, placeAt(party.applicants)),
  ];
  const shown = {
    party: party.id,
    buttons: buttons.map((is, index) => {
      if (!before) return { is, changed: false };
      // Straight from another party's screen: this click may still be for that one.
      if (before.party !== party.id) return { is, changed: true };
      const was = before.buttons[index];
      // An emptied row remembers who was in it.
      if (is === null) return was;
      return { is, changed: was.changed || (was.is !== null && was.is !== is) };
    }),
  };
  player.setAttribute(ATTR.SHOWN, shown);
  return shown;
}

/**
 * Asks about the party in place of its screen. Clicks that were already on their way to the screen are dropped, so the
 * next one can only come from the screen that is drawn after the answer. No answer counts outside the lobby.
 */
function ask(player, title, ...options) {
  player.getPacketSender().sendInterfaceRemoval();
  player.setAttribute(ATTR.VIEWING, null);
  player.setAttribute(ATTR.SHOWN, null);
  Shared.options(player, title, ...options.map((option) => (typeof option !== "function" ? option : () => {
    if (Shared.inLobby(player.getLocation())) option();
  })));
}

function openPartyOrList(player, party) {
  if (Parties.byId(party.id)) openDetails(player, party);
  else openList(player);
}

function viewedParty(player) {
  const viewing = player.getAttribute(ATTR.VIEWING);
  return viewing ? Parties.byId(viewing) : null;
}

/** Where every main screen is mounted, also those that don't count as the player's open interface (the chat channel's Setup). */
const MAIN_SCREEN_UID = (161 << 16) | 16;
/** The numbers asked for in place of a party's screen. */
const numberPrompts = new WeakSet();

function promptNumber(player, title, maximum, apply) {
  // Another screen can have come over the party's in this very tick.
  if (player.getPacketSender().getSubInterfaceAt(MAIN_SCREEN_UID)?.groupId !== Shared.id("iface", "PARTY_DETAILS")) return;
  player.getPacketSender().sendInterfaceRemoval();
  const action = {
    // "(or 0 to clear it)".
    acceptsZero: true,
    execute: (value) => {
      numberPrompts.delete(action); // answered: the party's screen may open again
      if (Shared.inLobby(player.getLocation())) apply(Math.max(0, Math.min(maximum, value | 0)));
    },
  };
  numberPrompts.add(action);
  player.setEnteredAmountAction(action);
  player.getPacketSender().sendEnterAmountPrompt(title);
}

/** "interface:opened": a prompt ends unanswered when another screen opens. The client answers some of those with a 0 (script 4020). */
function endNumberPrompt({ player, targetUid }) {
  if (targetUid === MAIN_SCREEN_UID && numberPrompts.has(player.getEnteredAmountAction?.())) player.getPacketSender().abortInputPrompt();
}

/** Disband, leave, withdraw or apply, by the viewer's rights (976:56). */
function primaryAction(player, party) {
  const rights = party.rightsOf(player);
  if (rights === RIGHTS.LEADER) {
    const applicants = [...party.applicants];
    for (const member of party.disband()) {
      if (member !== player) member.sendMessage("Your party has disbanded.");
      refreshOverlay(member);
      if (isViewing(member, party)) openList(member);
    }
    for (const applicant of applicants) if (isViewing(applicant, party)) openList(applicant);
  } else if (rights === RIGHTS.MEMBER) {
    leaveParty(player);
    openList(player);
  } else if (rights === RIGHTS.APPLICANT) {
    party.withdraw(player);
    refreshParty(party);
    openDetails(player, party);
  } else if (rights === RIGHTS.CAN_APPLY) {
    const own = Parties.partyOf(player);
    if (own) {
      const { leader } = party;
      ask(player, "You are already in a party.",
        "Stay in my existing party.", () => openPartyOrList(player, party),
        "Quit that one and apply to this one.", () => {
          // Their group may have brought them into another party meanwhile, or somebody else may lead this one.
          const now = Parties.partyOf(player);
          if ((now && now !== own) || (Parties.byId(party.id) && party.leader !== leader)) tellChanged(player, party);
          else quitAndApply(player, party);
        });
      return;
    }
    apply(player, party);
  } else {
    openDetails(player, party);
  }
}

/** The other party may have gone in, filled up or ended meanwhile: then they keep the one they have. */
function quitAndApply(player, party) {
  if (party.takesApplicationOf(player)) leaveParty(player);
  apply(player, party);
}

function apply(player, party) {
  // The board takes applications in the lobby only.
  if (!Shared.inLobby(player.getLocation())) return;
  if (!enlist(party, player)) {
    player.sendMessage("You can't apply to this party right now.");
    openPartyOrList(player, party);
    return;
  }
  if (letsStraightIn(party, player)) {
    acceptAsLeader(party, player);
  } else {
    refreshParty(party);
  }
  openDetails(player, party);
}

/** An application to this party, withdrawing any other (whose screens follow). False if refused. */
function enlist(party, player) {
  const before = Parties.applicationOf(player);
  if (!party.apply(player)) return false;
  if (before && before !== party) refreshParty(before);
  return true;
}

/** The leader's Accept for one of the party's applicants. */
function acceptAsLeader(party, applicant) {
  answerApplicant(party.leader, party, applicant, true);
}

function answerApplicant(player, party, applicant, accept) {
  if (accept) {
    if (party.isFull()) {
      player.sendMessage("Your party is already full.");
    } else if (Parties.partyOf(applicant)) {
      party.withdraw(applicant);
      player.sendMessage(`${Shared.displayName(applicant)} appears to have joined another party.`);
    } else {
      party.accept(applicant);
      refreshOverlay(applicant);
    }
  } else {
    party.reject(applicant);
    applicant.sendMessage(`Your application to the party of ${Shared.displayName(party.leader)} has been rejected.`);
  }
  refreshParty(party);
  if (isViewing(applicant, party)) openDetails(applicant, party);
}

/** The leader's Kick for one of the party's members. Not for one with a place in the raid, who may have gone in as it was asked. */
function removeMember(party, member) {
  if (party.raid?.keepsPlaceOf(member)) {
    party.leader.sendMessage(`${Shared.displayName(member)} is inside the Archive.`);
  } else {
    member.sendMessage("You have been removed from the party.");
    leaveParty(member);
  }
  refreshParty(party);
}

/** The question for the main button, by the viewer's rights; there it does nothing if they can't apply. */
const PRIMARY_QUESTION = {
  [RIGHTS.LEADER]: () => "Disband your party?",
  [RIGHTS.MEMBER]: (leader) => `Leave the party of ${leader}?`,
  [RIGHTS.APPLICANT]: (leader) => `Withdraw your application to the party of ${leader}?`,
  [RIGHTS.CAN_APPLY]: (leader) => `Apply to the party of ${leader}?`,
};

/**
 * What a click on this button does to whom, for those that change who is in the party or its list: where `noteShown` keeps
 * the button, the question that names it, whether it still can, and doing it. Null for any other button, and an empty row.
 */
function choiceFor(player, party, slot) {
  if (slot === DETAILS_BUTTON.PRIMARY) return primaryChoice(player, party, 0);
  if (!party.isLeader(player)) return null;
  if (slot >= DETAILS_BUTTON.KICK_FIRST && slot < DETAILS_BUTTON.MOVE_UP_FIRST) {
    const row = slot - DETAILS_BUTTON.KICK_FIRST;
    const member = party.members[row];
    if (member === player) return primaryChoice(player, party, 1 + row);
    const place = member && party.placeOf(member);
    return member && {
      index: 1 + row,
      question: `Remove ${Shared.displayName(member)} from your party?`,
      stands: () => party.isLeader(player) && party.placeOf(member) === place,
      act: () => removeMember(party, member),
    };
  }
  if (slot >= DETAILS_BUTTON.ACCEPT_FIRST && slot <= DETAILS_BUTTON_LAST) {
    const accept = slot < DETAILS_BUTTON.REJECT_FIRST;
    const row = slot - (accept ? DETAILS_BUTTON.ACCEPT_FIRST : DETAILS_BUTTON.REJECT_FIRST);
    const applicant = party.applicants[row];
    const name = applicant && Shared.displayName(applicant);
    const place = applicant && party.placeOf(applicant);
    return applicant && {
      index: 1 + Shared.MAX_PARTY_SIZE + row,
      question: accept ? `Accept ${name} into your party?` : `Reject the application of ${name}?`,
      stands: () => party.isLeader(player) && party.placeOf(applicant) === place,
      act: () => answerApplicant(player, party, applicant, accept),
    };
  }
  return null;
}

function primaryChoice(player, party, index) {
  const rights = party.rightsOf(player);
  const leader = Shared.displayName(party.leader);
  const own = Parties.partyOf(player);
  const place = party.placeOf(player);
  // Quitting is part of this question: a second one right after it could take an answer that was meant for the first.
  const quits = rights === RIGHTS.CAN_APPLY && own;
  const question = quits ? `Quit your party and apply to the party of ${leader}?` : PRIMARY_QUESTION[rights]?.(leader);
  return question && {
    index,
    question,
    stands: () => party.rightsOf(player) === rights && party.placeOf(player) === place && Parties.partyOf(player) === own,
    act: () => primaryAction(player, party),
    confirmed: quits ? () => quitAndApply(player, party) : null,
  };
}

function tellChanged(player, party) {
  player.sendMessage("The party has changed. Check the list and try again.");
  openPartyOrList(player, party);
}

function askFirst(player, party, { question, stands, act, confirmed }) {
  const { leader } = party;
  ask(player, question,
    "Yes.", () => {
      if (!Parties.byId(party.id) || party.leader !== leader || !stands()) {
        tellChanged(player, party);
        return;
      }
      openDetails(player, party);
      player.setAttribute(ATTR.SHOWN, null); // every button starts afresh
      (confirmed ?? act)();
    },
    "No.", () => openPartyOrList(player, party));
}

function clickDetails(player, slot) {
  const party = viewedParty(player);
  if (slot === DETAILS_BUTTON.BACK || !party) {
    openList(player);
    return;
  }
  const choice = choiceFor(player, party, slot);
  if (choice) {
    // Noted again here, for a change that hasn't drawn the screen.
    if (noteShown(player, party).buttons[choice.index].changed) askFirst(player, party, choice);
    else choice.act();
    return;
  }
  const leader = party.isLeader(player);
  if (slot === DETAILS_BUTTON.UNBLOCK && leader) {
    party.blocked.clear();
    refreshParty(party);
  } else if (slot === DETAILS_BUTTON.SIZE && leader) {
    promptNumber(player, "Set a preferred party size (or 0 to clear it)", Shared.MAX_PARTY_SIZE, (value) => {
      if (!party.isLeader(player)) return;
      party.preferredSize = value;
      refreshParty(party);
      openDetails(player, party);
    });
  } else if (slot === DETAILS_BUTTON.COMPLETIONS && leader) {
    promptNumber(player, "Set a preferred number of completions (or 0 to clear it)", 9999, (value) => {
      if (!party.isLeader(player)) return;
      party.preferredCompletions = value;
      refreshParty(party);
      openDetails(player, party);
    });
  } else if (slot === DETAILS_BUTTON.MEMBERS_TAB || slot === DETAILS_BUTTON.APPLICANTS_TAB) {
    player.setAttribute(ATTR.TAB, slot === DETAILS_BUTTON.MEMBERS_TAB ? TAB.MEMBERS : TAB.APPLICANTS);
    openDetails(player, party);
  } else if (slot === DETAILS_BUTTON.SPECTATING && leader) {
    party.spectating = !party.spectating;
    refreshParty(party);
  } else if (slot >= DETAILS_BUTTON.MOVE_UP_FIRST && slot < DETAILS_BUTTON.ACCEPT_FIRST && leader) {
    const up = slot < DETAILS_BUTTON.MOVE_DOWN_FIRST;
    party.move(slot - (up ? DETAILS_BUTTON.MOVE_UP_FIRST : DETAILS_BUTTON.MOVE_DOWN_FIRST), up ? -1 : 1);
    refreshParty(party);
  } else {
    // Refresh, the mode label, an empty row, or a leader's button for someone else: the client waits on a
    // pause button until the screen is drawn again.
    openDetails(player, party);
  }
}

/** Whether a click from the list or a party's screen isn't too late: a party's screen may have come over the list, but nothing else. */
function stillUp(player, group) {
  const [list, details] = ["PARTY_LIST", "PARTY_DETAILS"].map((name) => Shared.id("iface", name));
  const screen = player.getInterfaceId();
  return screen === details || (screen === list && group === list);
}

/** A pause button on either screen: the component and the child resumed. They count in the lobby only, as the questions do. */
function resumeButton(event) {
  const { player, buttonId } = event;
  const slot = Number.isInteger(event.action) ? event.action : -1;
  const clicked = [["LIST_CONTENTS", clickList], ["LIST_ROWS", selectRow], ["DETAILS_BUTTONS", clickDetails]]
    .find(([component]) => Shared.id("component", component) === buttonId);
  if (!clicked) return;
  if (stillUp(player, buttonId >>> 16) && Shared.inLobby(player.getLocation())) clicked[1](player, slot);
  event.handled = true;
}

// ---------------------------------------------------------------- player groups (the Grouping plugin)

/** At startup: the most players the raid takes, for the groups' size checks. */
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

/** A member of the leader's group is accepted at once, unless rejected before or the party is full. */
function letsStraightIn(party, player) {
  return !party.isFull() && !party.blocked.has(player.getUsername()) && inLeadersGroup(player, party);
}

/** A group member joins a new party only from where they could apply, and from no other party. */
function canBring(party, member) {
  return !party.isFull() && Shared.inLobby(member.getLocation()) && !Parties.partyOf(member);
}

/**
 * A group's leader making a party: each member online who could join is accepted in the group's
 * order while there's room; the others are told how to follow, and a leader whose group is too
 * big for the raid is told so.
 */
function bringGroup(leader, party) {
  const group = groupOf(leader);
  if (!group.isLeader) return;
  if (group.fits === false && group.message) leader.sendMessage(group.message);
  for (const member of group.members ?? []) {
    if (member === leader) continue;
    if (canBring(party, member) && enlist(party, member)) {
      acceptAsLeader(party, member);
    } else {
      member.sendMessage(`${Shared.displayName(leader)} has made a Fractured Archive party for your group. Apply at the Grouping Board and you'll be let straight in.`);
    }
  }
}

function sendFilter({ player }) {
  player.getPacketSender().sendVarbit(Shared.id("varbit", "FRIENDS_FILTER"), player.getAttribute(ATTR.FRIENDS_FILTER) === true ? 1 : 0);
}

function inspectBoard({ player }) {
  openList(player);
  return true;
}

module.exports = function registerGrouping(api) {
  Shared.bind(api);
  api.persistAttribute(ATTR.FRIENDS_FILTER, false);
  api.onPlayerLogin(sendFilter);
  api.onServerStartup(announceActivity);
  api.onObjectInteraction("Grouping Board", { Inspect: inspectBoard });
  api.onInterfaceActionClick(resumeButton);
  api.onCustomEvent("fractured-archive:party-changed", showPartyChange);
  api.onCustomEvent("interface:opened", endNumberPrompt);
};

Object.assign(module.exports, {
  ATTR, LIST_BUTTON, DETAILS_BUTTON, TAB, GROUPING_ACTIVITY, refreshOverlay, refreshParty, leaveParty, leaveLobby, withdrawApplication,
  openList, openDetails, rowText, memberLine, clickList, clickDetails, resumeButton, announceActivity,
});
