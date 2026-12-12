const { CLASS_ATTRIBUTE, getClassById } = require("./Catalog.CharacterClasses");
const Layout = require("./Layout.CharacterClasses");

const APPEARANCE_GROUP = 679;
const NATIVE_OPTIONS_GROUP = 219;
const NATIVE_MESSAGE_GROUP = 229;
const PENDING = "pending";
// Preserves onboarding on relog if the account store could not record the new account's state.
const RECOVERY_ATTRIBUTE = "character-classes:pending-recovery";
const PERMANENCE = "Your class is permanent across this account.";
const rowByButton = new Map(Layout.rows.map((row) => [row.button, row]));
const groupByButton = new Map(Layout.groups.map((group) => [group.tab, group]));
const PICKER_BUTTONS = [Layout.reviewButton, Layout.backButton, Layout.confirmButton, ...rowByButton.keys(), ...groupByButton.keys()];
const MAX_NATIVE_OPTIONS = 5;
const sessions = new WeakMap();
let api;

function isOpen(player, session) {
  return session.native
    ? player.getPacketSender().getChatboxOwner() === session
    : player.getInterfaceId() === Layout.GROUP_ID;
}

function refresh(player, session) {
  const out = player.getPacketSender();
  const { C, uid } = Layout;
  const { selected, confirming } = session;
  for (const group of Layout.groups) {
    const active = session.group === group;
    out.sendInterfaceDisplayState(uid(group.view), !active);
    out.sendInterfaceDisplayState(uid(group.active), !active);
    if (group.scrollbar !== undefined) out.sendInterfaceDisplayState(uid(group.scrollbar), !active);
  }
  for (const row of Layout.rows) {
    const active = row.entry === selected;
    out.sendInterfaceDisplayState(uid(row.active), !active);
    out.sendInterfaceDisplayState(uid(row.detailIcon), !active);
    out.sendInterfaceColour(uid(row.label), active ? 0xffffff : 0xe8dfd0);
  }
  out.sendString(selected?.name ?? "Class details", uid(C.DETAIL_NAME));
  out.sendString(selected?.category ?? "", uid(C.DETAIL_CATEGORY));
  const description = selected?.summary ?? "Select a class on the left.";
  out.sendString(description, uid(C.DESCRIPTION));
  out.sendInterfaceDisplayState(uid(C.DESCRIPTION), !description);
  out.sendInterfaceDisplayState(uid(C.EXPERIENCE_LABEL), !selected?.experience.length);
  out.sendString(selected?.experience.join("<br>") ?? "", uid(C.EXPERIENCE));
  out.sendInterfaceDisplayState(uid(C.PERKS_LABEL), !selected?.gameplay.length);
  out.sendString(selected?.gameplay.join("<br>") ?? "", uid(C.PERKS));
  out.sendInterfaceDisplayState(uid(C.REVIEW), !selected || confirming);
  out.sendInterfaceDisplayState(uid(C.BACK), !confirming);
  out.sendInterfaceDisplayState(uid(C.CONFIRM), !confirming);
  out.sendString(confirming ? `Lock in ${selected.name} for this account? This choice is permanent.` : PERMANENCE, uid(C.STATUS));
}

function nativePrompt(player, session, title, options) {
  const pairs = options.flatMap(([label, select]) => [label, () => {
    if (sessions.get(player) === session && !session.saving) select();
  }]);
  player.getPacketSender().withChatboxOwner(session, () => api.sendMultiChatboxPrompt(player, title, ...pairs));
}

function nativeClassMenu(player, session, group, page = 0) {
  const pageSize = group.rows.length < MAX_NATIVE_OPTIONS ? MAX_NATIVE_OPTIONS - 1 : MAX_NATIVE_OPTIONS - 2;
  const pageCount = Math.ceil(group.rows.length / pageSize);
  const start = page * pageSize;
  const options = group.rows.slice(start, start + pageSize).map(({ entry }) => [
    entry.name, () => nativeReview(player, session, entry, () => nativeClassMenu(player, session, group, page)),
  ]);
  if (page > 0) options.push(["Previous page", () => nativeClassMenu(player, session, group, page - 1)]);
  else options.push(["Back", () => nativeCategories(player, session)]);
  if (page + 1 < pageCount) options.push(["Next page", () => nativeClassMenu(player, session, group, page + 1)]);
  else if (page > 0) options.push(["Back to categories", () => nativeCategories(player, session)]);
  const title = `${group.name} classes${pageCount > 1 ? ` (${page + 1}/${pageCount})` : ""}`;
  nativePrompt(player, session, title, options);
}

function nativeCategories(player, session) {
  session.selected = null;
  session.confirming = false;
  const { entry } = Layout.adventurer;
  nativePrompt(player, session, "Choose your class", [
    [entry.name, () => nativeReview(player, session, entry, () => nativeCategories(player, session))],
    ...Layout.groups.map((group) => [`${group.name} classes`, () => nativeClassMenu(player, session, group)]),
  ]);
}

function nativeConfirm(player, session, title = `Lock in ${session.selected.name} permanently?`) {
  nativePrompt(player, session, title, [
    [`Choose ${session.selected.name}`, () => void confirm(player, session)],
    ["Keep browsing", session.browse],
  ]);
}

function nativeReview(player, session, entry, browse) {
  session.selected = entry;
  session.confirming = true;
  session.browse = browse;
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = api.core;
  const statements = entry.summary ? [entry.summary] : [
    [`<col=ff981f>${entry.name} experience</col>`, ...entry.experience].join("<br>"),
    [`<col=ff981f>${entry.name} gameplay</col>`, ...entry.gameplay].join("<br>"),
  ];
  const chain = new DialogueChainBuilder().add(
    ...statements.map((text, index) => new StatementDialogue(index, text)),
    new ActionDialogue(statements.length, { execute: () => nativeConfirm(player, session) }),
  );
  player.getDialogueManager().startDialogues(chain, session);
}

function open(player) {
  const session = sessions.get(player);
  if (!session || session.saving || !player.isRegistered() || player.getInterfaceId() >= 0) return;
  if (session.native) {
    if (player.getPacketSender().getChatboxGroupId() < 0) nativeCategories(player, session);
    return;
  }
  player.setInterfaceId(Layout.GROUP_ID);
  const sender = player.getPacketSender();
  const expansion = Layout.MAIN_MODAL_EXPANSION;
  sender.sendInterfaceScript(expansion.scriptId, expansion.args);
  sender.sendSubInterface(Layout.MAIN_MODAL_UID, Layout.GROUP_ID, 0, { postScripts: [expansion] });
  session.expanded = true;
  refresh(player, session);
}

function schedule(player) {
  queueMicrotask(() => open(player));
}

function savePending(player, accountName) {
  try {
    api.core.Accounts.compareAndSetAttribute(accountName, CLASS_ATTRIBUTE, undefined, PENDING);
    player.setAttribute(RECOVERY_ATTRIBUTE, false);
    return api.core.Accounts.getAttribute(accountName, CLASS_ATTRIBUTE);
  } catch (error) {
    player.setAttribute(RECOVERY_ATTRIBUTE, true);
    api.log("could not save class onboarding", { error: String(error) });
    return PENDING;
  }
}

function login({ player, accountName, isNewLoginAccount, profile }) {
  if (!accountName || player.isPlayerBot?.() === true) return;
  // Older Browser Hosts checkpoint character saves without the account file.
  if (process.env.BROWSER_HOST === "1" && process.env.BROWSER_HOST_ACCOUNT_PERSISTENCE !== "1") return;
  let value = api.core.Accounts.getAttribute(accountName, CLASS_ATTRIBUTE);
  if (value === undefined && (isNewLoginAccount || player.getAttribute(RECOVERY_ATTRIBUTE) === true)) {
    value = savePending(player, accountName);
  }
  // The seasonal and Hardcore profiles use their own progression rules.
  if (profile !== "main") return;
  if (value === PENDING) {
    const native = player.getAttribute(api.core.NATIVE_CLIENT_ATTRIBUTE) === true;
    sessions.set(player, { accountName, native, group: Layout.groups[0], selected: null, confirming: false });
    // The appearance designer's login hook queues its mount first.
    queueMicrotask(() => schedule(player));
    return;
  }
  if (getClassById(value)) player.setAttribute(CLASS_ATTRIBUTE, value);
}

function finish(player, selected) {
  const session = sessions.get(player);
  sessions.delete(player);
  if (selected) {
    player.setAttribute(CLASS_ATTRIBUTE, selected.id);
    player.sendMessage(`Your class is now ${selected.name}.`);
  }
  if (isOpen(player, session)) {
    if (session.native) player.getPacketSender().closeChatboxFor(session);
    else player.getPacketSender().sendInterfaceRemoval();
  }
  if (session.expanded) player.getPacketSender().sendInterfaceScript(Layout.MAIN_MODAL_EXPANSION.scriptId, [-1, -1]);
  api.emitCustomEvent("account:creation-complete", { player });
}

async function confirm(player, session) {
  const { accountName, selected } = session;
  const { Accounts, GameConstants } = api.core;
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  session.saving = true;
  if (!session.native) player.getPacketSender().sendString("Saving your choice...", Layout.uid(Layout.C.STATUS));
  try {
    // The account file can outlive a newly created character's first save. Persist its
    // credentials before committing a permanent class to the primary name.
    persistence.requestSave(player, "character-class");
    await persistence.flush();
    if (sessions.get(player) !== session || !player.isRegistered()) return;
    let existing = Accounts.getAttribute(accountName, CLASS_ATTRIBUTE);
    if (existing === undefined) existing = savePending(player, accountName);
    if (existing === PENDING && Accounts.compareAndSetAttribute(accountName, CLASS_ATTRIBUTE, PENDING, selected.id)) {
      finish(player, selected);
      return;
    }
    const locked = getClassById(Accounts.getAttribute(accountName, CLASS_ATTRIBUTE));
    if (locked) {
      finish(player, locked);
      return;
    }
  } catch (error) {
    api.log("could not save class choice", { error: String(error) });
  } finally {
    session.saving = false;
  }
  if (sessions.get(player) !== session) return;
  if (session.native) {
    nativeConfirm(player, session, `Could not save. Lock in ${session.selected.name}?`);
  } else {
    if (!isOpen(player, session)) open(player);
    if (isOpen(player, session)) {
      player.getPacketSender().sendString("Your choice could not be saved. Try confirming again.", Layout.uid(Layout.C.STATUS));
    }
  }
}

function click({ player, buttonId, action, opId }) {
  const session = sessions.get(player);
  if (!session || session.native || !isOpen(player, session) || (opId ?? action) !== 1) return false;
  if (session.saving) return true;
  const group = groupByButton.get(buttonId);
  const row = rowByButton.get(buttonId);
  if (group && group !== session.group && !session.confirming) {
    session.group = group;
    session.selected = null;
  } else if (row && (row === Layout.adventurer || session.group.rows.includes(row)) && !session.confirming) session.selected = row.entry;
  else if (buttonId === Layout.reviewButton && session.selected) session.confirming = true;
  else if (buttonId === Layout.backButton && session.confirming) session.confirming = false;
  else if (buttonId === Layout.confirmButton && session.confirming && session.selected) {
    void confirm(player, session);
    return true;
  } else return true;
  refresh(player, session);
  return true;
}

function closed({ player }) {
  if (sessions.has(player)) schedule(player);
}

function creationPending(event) {
  if (sessions.has(event.player)) event.pending = true;
}

function blockAction(event) {
  if (sessions.has(event.player)) event.handled = true;
}

function blockWidget(event) {
  const { player, packet } = event;
  const session = sessions.get(player);
  if (!session) return;
  const group = packet.widgetId >>> 16;
  if ((group === Layout.GROUP_ID || group === APPEARANCE_GROUP) && group === player.getInterfaceId()) return;
  if (session.native && (group === NATIVE_OPTIONS_GROUP || group === NATIVE_MESSAGE_GROUP)
      && isOpen(player, session) && player.getPacketSender().isChatboxInterface(group)) return;
  event.handled = true;
}

function blockKeyboard({ player, packet }) {
  if (sessions.has(player)) packet.active = false;
}

function skip({ player }) {
  if (sessions.has(player)) finish(player, null);
}

function leave({ player }) {
  sessions.delete(player);
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  api.persistAttribute(RECOVERY_ATTRIBUTE, false);
  api.registerCustomInterface(Layout.definition);
  api.onInterfaceActionButton(PICKER_BUTTONS, click);
  api.onPlayerLogin(login);
  api.onPlayerLogout(leave);
  api.onPlayerDisconnect(leave);
  api.onCustomEvent("account:creation-pending", creationPending);
  api.onCustomEvent("account:skip-onboarding", skip);
  api.onCustomEvent("interface:closed", closed);
  api.onCustomEvent("player:world-input", blockAction);
  api.onCustomEvent("player:widget-action", blockWidget);
  api.onCustomEvent("player:before-movement-input", blockKeyboard);
  api.onCustomEvent("side-journal:shortcut", blockAction);
  api.onCommand(blockAction);
};
