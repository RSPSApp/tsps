/** A queued reply belongs to the visit that displayed it. Native option menus already check their own mounts. */
const Common = require("./Common.LastManStanding");
const { gone } = require("../../world/ScopedTalks");

const CHAT = (162 << 16) | 568;
const CONTINUE = new Map([[193, 0], [217, 5], [229, 4], [231, 5]]);
const talks = new WeakMap();
const windows = new WeakMap();
const mounts = new WeakSet();
const amounts = new WeakSet();

function available(player) {
  return !gone(player) && !player.getMovementQueue().isMovementBlocked()
    && !player.getPacketSender().getVarbit(Common.varbitId("busy"));
}

/** A cancelled cast or a hold released between two packets still ends the visit. */
function checkpoint(player) {
  const sender = player.getPacketSender();
  const tile = player.getLocation().clone(), area = player.getPrivateArea();
  const serial = player.getTeleportSerial(), starts = player.getTeleportStarts();
  const forced = player.getForceMovementGeneration(), busy = sender.getBusyWrites();
  const block = player.getMovementQueue().getBlockMovementGeneration();
  const stash = player.getAttribute(Common.ATTRIBUTES.stash);
  const opens = player.getInterfaceOpens();
  return () => available(player) && tile.equals(player.getLocation()) && area === player.getPrivateArea()
    && serial === player.getTeleportSerial() && starts === player.getTeleportStarts()
    && forced === player.getForceMovementGeneration() && busy === sender.getBusyWrites()
    && block === player.getMovementQueue().getBlockMovementGeneration()
    && stash === player.getAttribute(Common.ATTRIBUTES.stash) && opens === player.getInterfaceOpens();
}

function shopAllowed(player) {
  return available(player) && !player.getAttribute(Common.ATTRIBUTES.stash);
}

/** Do not take coins from a replacement stack or add a purchase to one. */
function ask(player, title, id, execute) {
  const inventory = player.getInventory(), sender = player.getPacketSender();
  const stacks = inventory.getItems().flatMap((item, slot) => item.getId() === id
    ? [{ item, slot, amount: item.getAmount(), meta: JSON.stringify(item.getMeta()) }] : []);
  const held = inventory.getAmount(id), here = checkpoint(player);
  const action = {
    execute(amount) {
      if (player.getEnteredAmountAction() !== action) return;
      player.setEnteredAmountAction(null);
      if (!here() || !shopAllowed(player) || sender.getInterruptibleInterfaceOpens() !== opens
          || sender.getSubInterfaceAt(main()) !== modal || player.getEnteredSyntaxAction()
          || stacks.some(({ item, slot, amount, meta }) => inventory.getItems()[slot] !== item
            || item.getAmount() !== amount || JSON.stringify(item.getMeta()) !== meta)
          || inventory.getAmount(id) !== held || !Number.isSafeInteger(amount) || amount < 1) return;
      execute(amount);
    },
  };
  amounts.add(action);
  player.setEnteredAmountAction(action);
  sender.sendEnterAmountPrompt(title);
  const opens = sender.getInterruptibleInterfaceOpens(), modal = sender.getSubInterfaceAt(main());
}

function menu(player, title, ...choices) {
  const here = checkpoint(player);
  Common.core.MultiChatboxPrompt.showPrompt("LastManStanding", player, title, choices, here);
}

const main = () => Common.component("toplevel_osrs_stretch:mainmodal");

function open(player, name) {
  const sender = player.getPacketSender();
  sender.sendSubInterface(main(), Common.interfaceId(name), 0);
  const mount = sender.getSubInterfaceAt(main());
  if (!mount) return;
  mounts.add(mount);
  windows.set(player, { mount, here: checkpoint(player) });
}

function current(player, name) {
  const visit = windows.get(player);
  return visit && visit.mount.groupId === Common.interfaceId(name) && visit.here()
    && player.getPacketSender().getSubInterfaceAt(main()) === visit.mount;
}

function pin(player) {
  const visit = talks.get(player), sender = player.getPacketSender();
  if (!visit || sender.getChatboxOwner() !== visit.owner) return;
  const mount = sender.getSubInterfaceAt(CHAT);
  if (!CONTINUE.has(mount?.groupId)) return;
  visit.mount = mount;
  mounts.add(mount);
}

function start(player, chain) {
  if (!available(player)) return;
  const owner = {};
  talks.set(player, { owner, here: checkpoint(player) });
  player.getDialogueManager().startDialogues(chain, owner);
  pin(player);
}

function redraw({ player }) {
  pin(player);
}

function forget({ player }) {
  talks.delete(player);
  windows.delete(player);
  if (amounts.has(player.getEnteredAmountAction())) player.setEnteredAmountAction(null);
}

function beforeInput(event) {
  const { player, packet, clickedAmount, clickedMount } = event;
  if (packet.type === "dialogue_amount") {
    const current = player.getEnteredAmountAction();
    if (clickedAmount !== undefined && clickedAmount !== current && (amounts.has(clickedAmount) || amounts.has(current))) event.handled = true;
    return;
  }
  const widget = packet.type === "widget_action";
  if (!widget && packet.type !== "dialogue_continue") return;
  const group = packet.widgetId >>> 16, child = packet.widgetId & 0xffff;
  const targets = (mount) => mount && (mount.groupId === group || mount.groupId === packet.groupId);
  const visit = talks.get(player), window = windows.get(player);
  const chat = targets(visit?.mount), modal = targets(window?.mount);
  if (!chat && !modal && !mounts.has(clickedMount)) return;
  if (chat && !mounts.has(clickedMount) && player.getPacketSender().getChatboxOwner() !== visit.owner) return;
  if (widget && (group !== packet.groupId || child !== packet.childId)) {
    event.handled = true;
    return;
  }
  if (modal || !chat) {
    if (!modal || (clickedMount !== undefined && clickedMount !== window.mount) || !window.here()
        || player.getPacketSender().getSubInterfaceAt(main()) !== window.mount) event.handled = true;
    return;
  }
  const sender = player.getPacketSender(), manager = player.getDialogueManager();
  const mount = sender.getSubInterfaceAt(CHAT);
  if (visit.mount !== mount || sender.getChatboxOwner() !== visit.owner || manager.getOwner() !== visit.owner) {
    if (mounts.has(clickedMount)) event.handled = true;
    return;
  }
  event.handled = true;
  if (clickedMount !== undefined && clickedMount !== mount) return;
  if (widget) {
    if (child !== CONTINUE.get(group) || packet.buttonNum !== 1
        || (packet.slot !== undefined && packet.slot !== -1)) return;
  } else {
    // The SDK resumes the group itself. The wire reads the no-slot sentinel as an unsigned short.
    if (child !== 0 && child !== CONTINUE.get(group)) return;
    if (packet.childIndex !== -1 && packet.childIndex !== 0xffff && !(group === 193 && packet.childIndex === 0)) return;
  }
  if (!visit.here()) {
    sender.closeChatboxFor(visit.owner, mount);
    manager.reset();
    talks.delete(player);
    return;
  }
  manager.handleResume(packet.widgetId, packet.childIndex ?? -1);
  pin(player);
}

function attach(api) {
  api.onCustomEvent("player:input", beforeInput);
  api.onCustomEvent("gameframe:ready", redraw);
  api.onPlayerLogout(forget);
}

module.exports = { attach, menu, start, open, current, ask, checkpoint, available, shopAllowed };
