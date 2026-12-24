"use strict";

/**
 * Slayer Partners (co-op Slayer, #6960): the `slayer_partner` panel, the invitation, and the
 * partnership itself.
 *
 * Sources. rsprox 67 (rev 227.1, a Leagues V world) and 724 (231.1) both open the panel — from the
 * gem's inventory Partner (`if_button4 com=149:0, sub=18, obj=4155`) and from the worn ring's fifth
 * op (`if_buttonx com=387:24, op=5`) — with `runclientscript 2524 [-1,-1]`, `if_opensub 161:16
 * id=68`, `if_settext 68:4` = "Current partner: <col=ff0000>(none)</col>", `if_settext 68:5` = the
 * rules below, then `runclientscript 746 ["New partner"]`: the cache's own script that writes the
 * button's label (68:7) and its op, so the label is data and it changes with the state. Neither
 * recording presses the button, so the panel's partnered form (the rules without the "Use the
 * button" line, the partner's name, the "Dismiss partner" button) is the 2024 devblog's screenshot,
 * and the invitation is the Wiki's and the update post's ("Type their name in to send an invite",
 * "Type their name in to send an invite!"), with the offer's own shape and three strings from the
 * devblog's and the reporter's screenshots: a chatbox statement "Sending partnership offer...",
 * then a dialogue titled "Slayer Partner offer: <name> (<combat level>)" with "Accept." and
 * "Decline.".
 *
 * Rules (Wiki: Slayer § Slayer Partners; Update: Slayer Partners):
 * - Entry points: the enchanted gem, the eternal gem, an equipped slayer ring and a slayer helmet.
 * - Neither player may hold an active task, choose a task from Mortimer, or have a partner already.
 * - The partnership survives logging out; either player dismisses it from the panel.
 * - Irons can't partner; Group Irons can partner with a member of their own group.
 * - The panel's own text gives no distance rule: the 30-tile, same-world rule is the update post's
 *   (shared kills, below; the points split is Tasks.complete's).
 *
 * The partnership is kept in PartnerStore.Slayer.js, one file for both sides, so a dismissal by
 * either player is the same fact for the other while they are offline.
 */
const Data = require("./Data.Slayer");
const Store = require("./PartnerStore.Slayer");
const Tasks = require("./Tasks.Slayer");
const Choice = require("./Choice.Slayer");
const { accountName, typedAccount } = require("../../interface/FriendsChatManager");

/** slayer_partner: the title (68:1) and the model (68:3) are drawn by the cache's own scripts. */
const PANEL = 68;
const uid = (group, child) => (group << 16) | child;
const PARTNER_LINE = uid(PANEL, 4);
const RULES_LINE = uid(PANEL, 5);
const BUTTON = uid(PANEL, 7);
/** The button's label and op: the cache script the capture runs with the string (IF_SETOP is op 1). */
const LABEL_SCRIPT = 746;
/** Run with [-1,-1] before the panel's if_opensub in both recordings, as other main modals do. */
const MODAL_SCRIPT = 2524;
const BUTTON_EVENTS = 1 << 1;

/** Captured verbatim (rsprox 67:16, 724:35951). */
const NONE = "<col=ff0000>(none)</col>";
const USE_BUTTON = "Use the button to set yourself a Slayer Partner.";
const RULES = "When receiving a slayer task whilst you have a partner, you will only be able to get a task that both of you are able to complete. Only the primary player's Block List is taken into account, and you must have a combined total of 15 available tasks to obtain one.<br><br>Killing creatures whilst partnered with someone will decrement both of your tasks simultaneously.<br><br>Points awarded for task completion is divided amongst the players by contribution.<br><br>If a player fails to contribute enough to the task, they will not receive any points or streak increments.";

/** Captured strings: the button with no partner (rsprox 746), the offer and its answers (screenshots). */
const NEW_PARTNER = "New partner";
const DISMISS_PARTNER = "Dismiss partner";
const SENDING = "Sending partnership offer...";
const ACCEPT = "Accept.";
const DECLINE = "Decline.";

/**
 * Ours: no capture, no Wiki page and no transcript has any refusal, offer-answer or confirmation
 * line for this feature, so these are written here and kept as plain as the rules allow.
 */
const MESSAGE = Object.freeze({
  ASK_NAME: "Enter the name of the player you wish to partner with:",
  UNKNOWN_NAME: "There's no player by that name.",
  NOT_ONLINE: "That player can't be invited right now.",
  SELF: "You can't partner with yourself.",
  PARTNERED: "You already have a Slayer partner.",
  TARGET_PARTNERED: "That player already has a Slayer partner.",
  TASK: "You can't partner up while either of you has a Slayer task.",
  CHOICE: "You can't partner up while either of you has a task choice from Mortimer to pick.",
  IRONMAN: "Ironmen can't partner with other players. Group Ironmen can partner with a member of their own group.",
  OFFER_GONE: "That partnership offer is no longer valid.",
  TARGET_BUSY: "That player is currently busy.",
  ACCEPTED: "You accepted {name}'s partnership offer.",
  ACCEPTED_BY: "{name} accepted your partnership offer.",
  DECLINED: "You declined {name}'s partnership offer.",
  DECLINED_BY: "{name} declined your partnership offer.",
  ENDED_OFFLINE: "Your Slayer partner wasn't here when your tasks were rolled, so you are no longer partners.",
  // Shared assignment: the Wiki gives the rules ("a message warning you", "both you and your partner
  // must cancel") but none of the lines.
  PARTNER_HAS_TASK: "Your Slayer partner still has a task. You both need to be without one before I can give you a new task.",
  AWAY_WARNING: "Your Slayer partner isn't on this world. If you ask me for a task again, you'll get one on your own and your partnership will end.",
  ENDED_AWAY: "Your Slayer partner wasn't on this world when you took a new task, so you are no longer partners.",
  ENDED_GROUP: "You and your Slayer partner are no longer in the same Ironman group, so you are no longer partners.",
  SHARED_TASK: "Your Slayer partner {name} got you both a new task: {task}.",
  // Shared kills: the Wiki says "You'll receive an in-game message" and gives no wording; no public
  // recording has it (capture search, MESSAGE_GAME "partner"/"too far", 1 Dec 2026).
  TOO_FAR: "Your Slayer partner is too far away to share this kill.",
});

/** The Ironman plugin's Group Ironman modes (Kinds.Grouping's list); the rest are Irons. */
const GROUP_MODES = Object.freeze(["group", "group-hardcore", "group-unranked"]);
const MAIN_PROFILE = "main";

let api = null;
let core = null;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

// --- Who is who

function profileOf(player) {
  return player?.getProfile?.() ?? MAIN_PROFILE;
}

/** The character's `profile|encoded` key, or null for a name accountName refuses. */
function identity(player) {
  const name = accountName(player?.getUsername?.());
  return name ? Store.keyOf(profileOf(player), String(name.encoded)) : null;
}

/** The name other players see: the chosen display name, or the login name as its owner spells it. */
function displayName(player) {
  return player?.getDisplayName?.() ?? player?.getUsername?.() ?? "";
}

/** A name for a stored partner key from the account itself, for an entry with no name saved. */
function nameFromKey(key) {
  const login = loginKeyOf(key);
  return login ? core.Misc.fixName(login.replace(/ /g, "_")) : "";
}

/** The normalised login name ("mike dev") a `profile|encoded` key holds, or "". */
function loginKeyOf(key) {
  const encoded = String(key).split("|")[1];
  if (!encoded) return "";
  return accountName(core.Misc.longToString(BigInt(encoded)))?.key ?? "";
}

/**
 * The name to show for a partner: whoever is online right now, otherwise their chosen display
 * name, otherwise the name the pair was made under. Never only the stored name — a partner who
 * renames would keep their old name on the panel (review finding 3).
 */
function partnerName(key, stored) {
  const online = playerByKey(key);
  if (online) return displayName(online);
  const login = loginKeyOf(key);
  const chosen = login ? core.DisplayNames.entryOf(login)?.name : null;
  return chosen || stored || nameFromKey(key);
}

/** The player's partner as the store has it ({ key, name, since }), or null. */
function partnerOf(player) {
  const me = identity(player);
  if (!me) return null;
  const entry = Store.entryOf(me);
  return entry ? { key: entry.partner, name: partnerName(entry.partner, entry.name), since: entry.since } : null;
}

/** The logged-in player whose character is this `profile|encoded` key, or null. */
function playerByKey(key) {
  return core.World.getPlayers().search((other) => other != null
    && identity(other) === key) ?? null;
}

/** The player a typed name means (a display name, or a login name it still shows), or null. */
function playerByName(name) {
  const account = typedAccount(name);
  if (!account) return null;
  return core.World.getPlayers().search((other) => other != null
    && accountName(other.getUsername?.())?.encoded === account.encoded) ?? null;
}

// --- The panel

/** The three pieces of the panel for this player's state. */
function panelText(player) {
  const partner = partnerOf(player);
  if (!partner) return { line: `Current partner: ${NONE}`, body: `${USE_BUTTON}<br><br>${RULES}`, button: NEW_PARTNER };
  // The devblog's partnered screenshot: the name in white after the line's own orange label.
  return { line: `Current partner: <col=ffffff>${partner.name}</col>`, body: RULES, button: DISMISS_PARTNER };
}

/** Opens slayer_partner with this player's state, as the capture's open does. */
function open({ player }) {
  if (!player) return false;
  const state = panelText(player);
  const sender = player.getPacketSender();
  sender.sendClientScript(MODAL_SCRIPT, -1, -1);
  sender.sendInterface(PANEL);
  sender.sendString(state.line, PARTNER_LINE);
  sender.sendString(state.body, RULES_LINE);
  sender.sendClientScript(LABEL_SCRIPT, state.button);
  // Live sends no if_setevents and its client still answers the button; ours transmits an op only
  // with the flag set, so the op is enabled here rather than leaving the button dead in this client.
  sender.sendInterfaceFlagsRange(BUTTON, -1, -1, BUTTON_EVENTS);
  return true;
}

/** Refreshes the panel only for a player looking at it (a partner dismissed it from theirs). */
function refreshIfOpen(player) {
  if (player?.getInterfaceId?.() === PANEL) open({ player });
}

/** A click on 68:7: the button is the panel's only op, so it starts an invite or ends the partnership. */
function buttonClick(event) {
  const player = event?.player;
  // The button answers only while the panel is open, as the rewards' buttons do: a stray op packet
  // must not dismiss a partnership from anywhere.
  if (!player || player.getInterfaceId?.() !== PANEL) return true;
  if (partnerOf(player)) dismiss(player);
  else askName(player);
  return true;
}

// --- Inviting

/** The chatbox name prompt ("Type their name in to send an invite"): the panel closes for it. */
function askName(player) {
  player.getPacketSender().sendInterfaceRemoval();
  player.setEnteredSyntaxAction({ execute: (text) => invite(player, String(text ?? "").trim()) });
  player.getPacketSender().sendEnterInputPrompt(MESSAGE.ASK_NAME);
}

/** Who the inviter typed: refuses with a line, or sends the offer. */
function invite(player, typed) {
  if (!player || !typed) return false;
  const account = typedAccount(typed);
  if (!account) return tell(player, MESSAGE.UNKNOWN_NAME);
  const target = playerByName(typed);
  if (!target) return tell(player, MESSAGE.NOT_ONLINE);
  return offer(player, target);
}

function tell(player, text) {
  player?.getPacketSender?.().sendMessage?.(text);
  return false;
}

/** A line of our own, its `{name}` filled in (MESSAGE). */
function say(player, template, name) {
  player?.getPacketSender?.().sendMessage?.(template.replace("{name}", name));
}

/** Whether someone is there to answer an offer ("player:can-answer"). */
function canAnswer(player) {
  const query = { player, canAnswer: true };
  api.emitCustomEvent("player:can-answer", query);
  return query.canAnswer;
}

/**
 * Whether two players may partner: null when they may, otherwise the line saying why not. The
 * Wiki's conditions, checked in the order a player meets them.
 */
function refusal(inviter, target) {
  if (!inviter || !target) return MESSAGE.NOT_ONLINE;
  if (inviter === target) return MESSAGE.SELF;
  if (profileOf(inviter) !== profileOf(target)) return MESSAGE.NOT_ONLINE;
  // A target mid-conversation or holding an interface is not offered anything: the offer takes the
  // chatbox, and taking it away from a dialogue the target was answering would silently kill their
  // answer (review finding 1). The trade request's own refusal line, for the same situation.
  if (occupied(target) || !canAnswer(target)) return MESSAGE.TARGET_BUSY;
  if (partnerOf(inviter)) return MESSAGE.PARTNERED;
  if (partnerOf(target)) return MESSAGE.TARGET_PARTNERED;
  if (Tasks.current(inviter) || Tasks.current(target)) return MESSAGE.TASK;
  if (Choice.pending(inviter) || Choice.pending(target)) return MESSAGE.CHOICE;
  if (!ironsMayPartner(inviter, target)) return MESSAGE.IRONMAN;
  return null;
}

/**
 * Holding a dialogue, a main modal or a side modal (the player's own "blocking interface" test), or
 * typing into a chatbox prompt, which that test does not count but the offer would replace.
 */
function occupied(player) {
  return player?.hasBlockingInterface?.() === true || player?.getPacketSender?.().hasInputPrompt?.() === true;
}

/** Irons can't partner; Group Irons can partner with a member of their own group (Update post). */
function ironsMayPartner(a, b) {
  const modeA = ironmanMode(a);
  const modeB = ironmanMode(b);
  if (modeA === "none" && modeB === "none") return true;
  if (!GROUP_MODES.includes(modeA) || !GROUP_MODES.includes(modeB)) return false;
  const mine = { player: a, group: null };
  api.emitCustomEvent("grouping:get", mine);
  const theirs = { player: b, group: null };
  api.emitCustomEvent("grouping:get", theirs);
  return mine.group?.id != null && mine.group.id === theirs.group?.id;
}

function ironmanMode(player) {
  const query = { player, mode: "none" };
  api.emitCustomEvent("ironman:mode", query);
  return query.mode ?? "none";
}

/** Every offer waiting on an answer, by the target's key. */
const offers = new Map();
/** The offer this player is waiting on an answer to, by their own key. */
const waiting = new Map();

/**
 * Sends the offer: "Sending partnership offer..." to the inviter as the capture's screenshots show
 * it, and a titled Accept/Decline dialogue to the target. Both were uncaptured; see the header.
 */
function offer(inviter, target) {
  const reason = refusal(inviter, target);
  if (reason) return tell(inviter, reason);
  const inviterKey = identity(inviter);
  const targetKey = identity(target);
  if (!inviterKey || !targetKey) return false;
  // One offer each way at a time: a second takes the first one's place rather than queueing, and
  // the replaced offer's Accept/Decline goes from its target's chatbox with it (review 2, PR #6971).
  dropOffer(waiting.get(inviterKey), { inviter: false });
  dropOffer(offers.get(targetKey));
  const offer_ = { inviter, target, inviterKey, targetKey };
  offers.set(targetKey, offer_);
  waiting.set(inviterKey, offer_);

  const { DialogueChainBuilder, OptionDialogue, StatementDialogue } = core;
  // Both boxes are owned by this offer, so ending it closes these two and never a dialogue either
  // player opened since (review 1, PR #6971).
  const inviterSender = inviter.getPacketSender();
  inviterSender.withChatboxOwner(offer_, () => StatementDialogue.send(inviter, SENDING, false));
  const menu = new OptionDialogue(0, {
    executeOption: (option) => {
      target.getPacketSender().sendInterfaceRemoval();
      if (Number(option) === 1) accept(offer_);
      else decline(offer_);
    },
  }, ACCEPT, DECLINE);
  menu.setTitle(`Slayer Partner offer: ${displayName(inviter)} (${inviter.getSkillManager?.().getCombatLevel?.() ?? 0})`);
  target.getDialogueManager().startDialogues(new DialogueChainBuilder().add(menu), offer_);
  return true;
}

/**
 * Forgets an offer and closes its boxes: the inviter's "Sending partnership offer..." and the
 * target's Accept/Decline, each only while that offer still owns the player's chatbox. `inviter` or
 * `target` false leaves that side alone (a player logging out, or a box about to be replaced).
 */
function dropOffer(offer_, { inviter = true, target = true } = {}) {
  if (!offer_) return;
  // Forgotten first, so the close below finds no offer when "interface:closed" comes back for it.
  if (offers.get(offer_.targetKey) === offer_) offers.delete(offer_.targetKey);
  if (waiting.get(offer_.inviterKey) === offer_) waiting.delete(offer_.inviterKey);
  if (inviter) closeBox(offer_.inviter, offer_);
  if (target) closeBox(offer_.target, offer_);
}

/** Closes the player's chatbox only while this offer owns it, so nothing they opened since is touched. */
function closeBox(player, offer_) {
  player?.getPacketSender?.().closeChatboxFor?.(offer_);
}

/** Whether an answered offer still stands: both players here, the offer unanswered, and still allowed. */
function offerStands(offer_) {
  if (!offer_) return false;
  if (offers.get(offer_.targetKey) !== offer_) return false;
  if (offer_.inviter?.isRegistered?.() === false || offer_.target?.isRegistered?.() === false) return false;
  return refusal(offer_.inviter, offer_.target) === null;
}

/**
 * "interface:close" (the client's own close, what Escape sends) and "interface:closed" (a group
 * closed by any route): the target answered the offer or walked away from it. An answer runs its
 * own callback first and takes the offer with it, so an offer still waiting a tick after the box
 * closed was closed without an answer: it ends, and the inviter's held "Sending partnership
 * offer..." box goes with it (review finding 2). The chatbox's own group is not always named on
 * the way out, which is why this listens to both events and checks the dialogue rather than an id.
 */
function interfaceClosed({ player }) {
  if (!player) return;
  const me = identity(player);
  const open = me ? offers.get(me) : null;
  if (!open || open.target !== player) return;
  later(player, 1, () => {
    // Only if the option box is really gone: a close of anything else leaves the offer up.
    if (offers.get(me) === open && player.getDialogueManager?.().isActive?.() !== true) dropOffer(open);
  });
}

/** Runs `action` after `ticks` game ticks, for this player only (Ferox's `later`). */
function later(player, ticks, action) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(ticks, player, false);
    }

    execute() {
      this.stop();
      if (player.isRegistered?.() !== false) action();
    }
  })());
}

/**
 * The target accepted: the partnership is made and both are told, in words of our own — no capture,
 * Wiki page or transcript has a line for this (see MESSAGE).
 */
function accept(offer_) {
  // A replaced or finished offer is someone else's business now: touch neither player's boxes
  // (review 2, PR #6971).
  if (!isCurrent(offer_)) return tell(offer_?.target, MESSAGE.OFFER_GONE);
  if (!offerStands(offer_)) {
    dropOffer(offer_);
    return tell(offer_?.target, MESSAGE.OFFER_GONE);
  }
  dropOffer(offer_);
  // Each side's own name goes in, so the panel can say whose partner a player has while they are
  // offline; the store writes the other side's name into each entry.
  Store.pair(
    { key: offer_.inviterKey, name: displayName(offer_.inviter) },
    { key: offer_.targetKey, name: displayName(offer_.target) },
  );
  say(offer_.target, MESSAGE.ACCEPTED, displayName(offer_.inviter));
  say(offer_.inviter, MESSAGE.ACCEPTED_BY, displayName(offer_.target));
  refreshIfOpen(offer_.inviter);
  refreshIfOpen(offer_.target);
  return true;
}

/** The target declined: both are told, in words of our own. */
function decline(offer_) {
  if (!isCurrent(offer_)) return tell(offer_?.target, MESSAGE.OFFER_GONE);
  say(offer_.target, MESSAGE.DECLINED, displayName(offer_.inviter));
  say(offer_.inviter, MESSAGE.DECLINED_BY, displayName(offer_.target));
  dropOffer(offer_);
  return true;
}

/** Whether this is still the offer waiting on its target, not one replaced, answered or dropped. */
function isCurrent(offer_) {
  return offer_ != null && offers.get(offer_.targetKey) === offer_;
}

// --- Ending without the panel

/**
 * "slayer:tasks-rolled" (Choice.Slayer.js): Mortimer rolled this player's tasks. If their partner is
 * offline or on another world at that moment, the partnership ends (Wiki, Slayer changelog, 19
 * August 2026). The line saying so is ours; the changelog gives none.
 */
function tasksRolled({ player }) {
  const partner = partnerOf(player);
  if (!partner || playerByKey(partner.key)) return;
  if (Store.unpair(identity(player)) == null) return;
  tell(player, MESSAGE.ENDED_OFFLINE);
}

// --- Shared assignment (Wiki: Slayer § Receiving a task; Update: Slayer Partners)

/** Set (to the partner's key) once the player has been warned that a task now ends the partnership. */
const AWAY_WARNED_ATTRIBUTE = "slayer:partner-away-warned";

/**
 * "slayer:assignment-partner" (Tasks.partnerFor), asked before a master assigns:
 * - partner on this world: `partner` gets the same task — refused while they hold a task or an
 *   unpicked Mortimer roll ("both you and your partner must cancel to receive another one"). A Group
 *   Ironman's group is checked again, and the partnership ends if they no longer share it.
 * - partner offline or on another world: the first ask is refused with a warning; asking again ends the
 *   partnership and the task is the player's alone (Wiki: "Receiving a new task while your partner is
 *   offline or in another world will also end the partnership, though you'll receive a message
 *   warning you if this were about to happen").
 * - Mortimer: only a partner who has unlocked him shares his tasks (changelog, 19 August 2026), and an
 *   absent partner is the roll's own rule (tasksRolled), so neither gets the warning.
 */
function assignmentPartner(request) {
  const player = request?.player;
  const partner = player ? partnerOf(player) : null;
  if (!partner) return;
  const mortimer = request.master?.id === Data.MORTIMER;
  const other = playerByKey(partner.key);
  if (!other) {
    if (mortimer) return;
    if (player.getAttribute(AWAY_WARNED_ATTRIBUTE) !== partner.key) {
      player.setAttribute(AWAY_WARNED_ATTRIBUTE, partner.key);
      request.refused = MESSAGE.AWAY_WARNING;
      return;
    }
    player.setAttribute(AWAY_WARNED_ATTRIBUTE, null);
    if (Store.unpair(identity(player)) != null) tell(player, MESSAGE.ENDED_AWAY);
    return;
  }
  player.setAttribute(AWAY_WARNED_ATTRIBUTE, null);
  if (!ironsMayPartner(player, other)) {
    Store.unpair(identity(player));
    tell(player, MESSAGE.ENDED_GROUP);
    tell(other, MESSAGE.ENDED_GROUP);
    return;
  }
  if (mortimer && !Tasks.meetsMaster(other, request.master)) return;
  if (Tasks.current(other) || Choice.pending(other)) {
    request.refused = MESSAGE.PARTNER_HAS_TASK;
    return;
  }
  request.partner = other;
}

/** "slayer:has-partner": whether the player has a partner, wherever that partner is. */
function hasPartner(request) {
  if (request?.player && partnerOf(request.player)) request.partnered = true;
}

/**
 * "slayer:partner-task-assigned" (Tasks.sharePartnerTask): both tasks are marked as shared with the
 * other, and the partner, who wasn't at the master, is told what it is (ours, see MESSAGE).
 */
function partnerTaskAssigned({ player, partner, task, amount, area }) {
  if (!player || !partner) return;
  Tasks.setPartnerTask(player, identity(partner));
  Tasks.setPartnerTask(partner, identity(player));
  const what = area
    ? `bring balance to ${amount} ${task?.displayName ?? ""} ${area.text}`
    : `kill ${amount} ${task?.displayName ?? ""}`;
  tell(partner, MESSAGE.SHARED_TASK.replace("{name}", displayName(player)).replace("{task}", what));
}

// --- Shared kills (Wiki: Slayer § Getting kills; Update: Slayer Partners)

/** "As long as they are within 30 tiles of one another and on the same world" (update post). */
const SHARE_DISTANCE = 30;

/** The private instance (core.PrivateArea) a player stands in, or null on the open map. */
function privateArea(player) {
  const area = player?.getArea?.();
  return area && core.PrivateArea && area instanceof core.PrivateArea ? area : null;
}

/**
 * A private instance holding one player ("a solo private instance, such as Brutus"). Its players are
 * the area's own list and the entities it added (PrivateArea.add keeps the second; Area.enter the first).
 */
function soloInstance(area) {
  if (!area) return false;
  const players = new Set(area.getPlayers?.() ?? []);
  for (const entity of area.entities ?? []) if (entity?.isPlayer?.()) players.add(entity);
  return players.size === 1;
}

/** Within 30 tiles on the same plane, and in the same instance (or both outside one). */
function closeEnough(a, b) {
  const here = a.getLocation?.();
  const there = b.getLocation?.();
  if (!here || !there || here.getZ() !== there.getZ()) return false;
  if (privateArea(a) !== privateArea(b)) return false;
  return Math.max(Math.abs(here.getX() - there.getX()), Math.abs(here.getY() - there.getY())) <= SHARE_DISTANCE;
}

/**
 * "slayer:partner-kill" { player, npc, killed, task, sharers } (Tasks.creditKill): a kill that counted for the killer's
 * task counts for their partner's too when it is still the task they share, the partner is on this
 * world within 30 tiles, and their task isn't done. A partner who has finished cannot contribute, and the
 * killer's own count is already taken (Wiki). Otherwise the killer is told the partner is too far, unless
 * the kill was in a solo private instance. A boss task's kill in an instance is the killer's alone
 * ("instanced boss Slayer Tasks, where only one player's kills will count"). Partners who split the kill (`sharers`)
 * each had it counted already, bracelets and all.
 */
function partnerKill({ player, npc, killed, task, sharers }) {
  const shared = player ? Tasks.partnerTask(player) : null;
  if (!shared) return;
  const partner = partnerOf(player);
  if (!partner || partner.key !== shared) return;
  const other = playerByKey(partner.key);
  // Offline or on another world: nothing to compare a distance with, and nothing said (ours).
  if (!other || Tasks.partnerTask(other) !== identity(player) || !Tasks.current(other)) return;
  if (sharers.includes(other)) return;
  const instance = privateArea(player);
  if (instance && task?.taskId === Data.BOSS_TASK_ID) return;
  if (!closeEnough(player, other)) {
    if (!soloInstance(instance)) tell(player, MESSAGE.TOO_FAR);
    return;
  }
  Tasks.creditPartnerKill(other, npc, killed);
}

// --- Dismissing

/**
 * Either player ends the partnership from the panel: both entries go, and the panel redraws in its
 * no-partner state for whoever is looking at it (ours: no capture shows what live does to the panel,
 * and a panel left saying "Dismiss partner" over a dismissed partner would be a lie).
 */
function dismiss(player) {
  const me = identity(player);
  if (!me) return false;
  const partnerKey = Store.unpair(me);
  if (partnerKey == null) return false;
  refreshIfOpen(player);
  const other = playerByKey(partnerKey);
  if (other) refreshIfOpen(other);
  return true;
}

// --- Entry points

const GEMS = ["Enchanted gem", "Eternal gem"];
const PARTNER = "Partner";

/** The gem's Partner op (Checks.Slayer.js keeps Check and Activate). */
function gemPartner(event) {
  return open(event);
}

/** "jewellery:action": the ring's Rub row and its fifth worn op (Jewellery.plugin.js). */
function jewelleryAction(event) {
  if (!event?.player || event.action !== PARTNER) return;
  if (open(event)) event.handled = true;
}

/** "slayer:partner" { player, handled }: the helmet's Partner op (SlayerHelmet.plugin.js). */
function openEvent(request) {
  if (!request?.player) return;
  request.handled = open(request) || request.handled === true;
}

/** A logout ends any offer this player was part of: an offer cannot outlive the player sending it. */
function logout({ player }) {
  if (!player) return;
  const me = identity(player);
  if (!me) return;
  // The other side's box goes; the leaving player's own client is going with them.
  dropOffer(waiting.get(me) ?? null, { inviter: false });
  dropOffer(offers.get(me) ?? null, { target: false });
}

function attach(pluginApi) {
  init(pluginApi);
  for (const gem of GEMS) pluginApi.onItemAction(gem, { Partner: gemPartner });
  pluginApi.onCustomEvent("jewellery:action", jewelleryAction);
  pluginApi.onCustomEvent("slayer:partner", openEvent);
  pluginApi.onCustomEvent("interface:close", interfaceClosed);
  pluginApi.onCustomEvent("interface:closed", interfaceClosed);
  pluginApi.onInterfaceActionButton(BUTTON, buttonClick);
  pluginApi.onPlayerLogout(logout);
  pluginApi.onCustomEvent("slayer:tasks-rolled", tasksRolled);
  pluginApi.onCustomEvent("slayer:assignment-partner", assignmentPartner);
  pluginApi.onCustomEvent("slayer:has-partner", hasPartner);
  pluginApi.onCustomEvent("slayer:partner-task-assigned", partnerTaskAssigned);
  pluginApi.onCustomEvent("slayer:partner-kill", partnerKill);
}

module.exports = {
  init,
  attach,
  open,
  panelText,
  buttonClick,
  askName,
  invite,
  offer,
  accept,
  decline,
  dismiss,
  partnerOf,
  refusal,
  identity,
  displayName,
  gemPartner,
  jewelleryAction,
  openEvent,
  logout,
  tasksRolled,
  assignmentPartner,
  hasPartner,
  partnerTaskAssigned,
  partnerKill,
  SHARE_DISTANCE,
  AWAY_WARNED_ATTRIBUTE,
  PANEL,
  PARTNER_LINE,
  RULES_LINE,
  BUTTON,
  LABEL_SCRIPT,
  MODAL_SCRIPT,
  BUTTON_EVENTS,
  NONE,
  RULES,
  USE_BUTTON,
  NEW_PARTNER,
  DISMISS_PARTNER,
  SENDING,
  ACCEPT,
  DECLINE,
  MESSAGE,
  _test: { waiting, offers },
};
