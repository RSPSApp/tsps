/** The crate and the balloonist share a chat target. Only the original window may answer. */
const Common = require("./Common.BalloonTransport");
const { taken } = require("../Landing");
const { tileOf } = require("../LastClick");
const { onNextLine } = require("../NextLine");
const MENU = 219;
const CHAT = (162 << 16) | 568;
const questions = new Map();
const mounts = new WeakSet();
const amounts = new WeakSet();

/**
 * Even a prompt answered between two ticks, or a move back onto this very tile, ends a trip.
 * `underWindows`: windows and prompts opened meanwhile leave it standing.
 */
function checkpoint(player, amount = null, paid = false, underWindows = false) {
  const sender = player.getPacketSender();
  const at = tileOf(player), serial = player.getTeleportSerial?.(), starts = player.getTeleportStarts?.();
  const opens = sender.getInterruptibleInterfaceOpens?.(), interfaces = player.getInterfaceOpens?.();
  const forced = player.getForceMovementGeneration?.() ?? 0;
  const blocked = player.getMovementQueue?.()?.getBlockMovementGeneration?.() ?? 0;
  // Paid flights settle in the logout hook, after movement may already have been reset.
  return (logout = false) => (logout || player.isRegistered?.() !== false)
    && (paid || !player.isLeavingWorld?.())
    && (player.getForceMovementGeneration?.() ?? 0) === forced
    && (paid || (player.getMovementQueue?.()?.getBlockMovementGeneration?.() ?? 0) === blocked)
    && !taken(player) && !player.getForceMovement?.() && at.equals(player.getLocation())
    && player.getTeleportSerial?.() === serial && player.getTeleportStarts?.() === starts
    && (underWindows || (sender.getInterruptibleInterfaceOpens?.() === opens && player.getInterfaceOpens?.() === interfaces
      && (amount ? player.getEnteredAmountAction?.() === amount && !player.getEnteredSyntaxAction?.()
        : sender.hasInputPrompt?.() !== true)));
}

function endQuestion(player, box = questions.get(player)) {
  if (!box || questions.get(player) !== box) return;
  questions.delete(player);
  const sender = player.getPacketSender(), manager = player.getDialogueManager();
  if (box.amount) {
    if (player.getEnteredAmountAction() === box.amount) player.setEnteredAmountAction(null);
    return;
  }
  if (sender.getChatboxOwner() === box.owner) {
    Common.core.MultiChatboxPrompt.forget(player);
    sender.closeChatboxFor(box.owner, box.mount);
  }
  if (manager.getOwner() === box.owner) manager.reset();
}

function watch(player, box) {
  if (questions.get(player) !== box) return;
  if (!box.current()) return endQuestion(player, box);
  Common.later(1, () => watch(player, box));
}

function pin(player, owner, amount, transcript = false, underWindows = false) {
  const sender = player.getPacketSender(), here = checkpoint(player, amount, false, underWindows);
  const mount = sender.getSubInterfaceAt(CHAT);
  if (mount) mounts.add(mount);
  const box = { owner, mount, amount, transcript, underWindows, current: () => here() && (underWindows || player.getInterfaceId() < 0)
    && sender.getSubInterfaceAt(CHAT) === mount && (amount || sender.getChatboxOwner() === owner) };
  questions.set(player, box);
  Common.later(1, () => watch(player, box));
}

function question(player, show) {
  const sender = player.getPacketSender(), owner = {};
  if (!sender.withChatboxOwner) return show(owner);
  const result = sender.withChatboxOwner(owner, () => show(owner));
  if (sender.getChatboxOwner() === owner) pin(player, owner);
  return result;
}

function askAmount(player, title, execute) {
  const action = { execute };
  amounts.add(action);
  player.setEnteredAmountAction(action);
  player.getPacketSender().sendEnterAmountPrompt(title);
  if (player.getEnteredAmountAction) pin(player, null, action);
}

function beforeInput(input) {
  const { player, packet, clickedMount, clickedAmount } = input;
  const sender = player.getPacketSender(), box = questions.get(player);
  if (packet.type === "dialogue_amount" && "clickedAmount" in input) {
    const current = player.getEnteredAmountAction();
    if (clickedAmount !== current && (amounts.has(clickedAmount) || amounts.has(current))) input.handled = true;
  }
  // MultiChatboxPrompt owns queued mount checks for its menus. Still retire an
  // invalid question before the core can invoke the option callback.
  const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
    : packet.type === "widget_action" ? packet.groupId : -1;
  const reply = group >= 0 && group !== MENU;
  if (reply && clickedMount !== undefined && (box || mounts.has(clickedMount))) {
    const current = sender.getSubInterfaceAt(CHAT), next = onNextLine(input);
    if (!next && clickedMount !== current && (mounts.has(clickedMount)
        || (mounts.has(current) && group === current.groupId))) input.handled = true;
  }
  if (box && !box.current()) {
    if (reply && box.owner && sender.getChatboxOwner() === box.owner
        && group === sender.getChatboxGroupId()) input.handled = true;
    endQuestion(player, box);
  }
}

/** Let the transcript advance once, then pin the next line before another queued reply. */
function continueTalk(event) {
  const { player, groupId } = event, box = questions.get(player);
  if (groupId === MENU || !box?.transcript || groupId !== box.mount?.groupId) return;
  event.handled = true;
  if (!onNextLine(event) && event.clickedMount !== undefined && event.clickedMount !== box.mount) return;
  if (!box.current()) return endQuestion(player, box);
  player.getDialogueManager().handleResume(event.buttonId, event.action);
  if (player.getPacketSender().getChatboxOwner() === box.owner) pin(player, box.owner, null, true, box.underWindows);
  else endQuestion(player, box);
}

function shutdown() {
  for (const player of questions.keys()) endQuestion(player);
}

function logout({ player }) {
  endQuestion(player);
}

function attach(api) {
  api.onCustomEvent("player:input", beforeInput);
  api.onInterfaceActionClick(continueTalk);
  api.onPlayerLogout(logout);
  api.onServerShutdown(shutdown);
}

module.exports = { attach, question, askAmount, checkpoint, questions, endQuestion, pin };
