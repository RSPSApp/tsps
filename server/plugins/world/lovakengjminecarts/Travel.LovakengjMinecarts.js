/**
 * Riding the Lovakengj Minecart Network (Wiki: Lovakengj_Minecart_Network, the conductors'
 * transcripts):
 * - Travel on a conductor or a station's minecart, or "Can I go for a ride?" in their talk, opens
 *   the destination list: the fare, twelve stations and Cancel (the cache's generic menu);
 * - a ride costs 20 coins from the pack (taken on selection), free once The Forsaken Tower is complete,
 *   when the conductors' talk is their after-the-quest one; without them the conductor says
 *   "Minecart rides are 20 coins."; one ride at a time;
 * - picking the station the player is at gets the conductor's "already there" line, and no charge;
 * - the ride is a fade to the destination's cart.
 * The six conductors the generated spawns lack (the stations added in 2024) are placed here.
 */
const Common = require("./Common.LovakengjMinecarts");
const { OVERLAY_ATMOSPHERE_UID, sceneLayers, holds } = require("../AtmosphereOverlay");
const { isThere, maySetOff, talkMaySetOff, tileOf } = require("../LastClick");

const MAIN_MODAL_TARGET_UID = (161 << 16) | 16;
const CHATBOX_TARGET_UID = (162 << 16) | 568;
const MAIN_MODAL_OPEN = 2524;
const MENU_SCRIPT = 217;
const MENU_LAST_INDEX = 512;
const MENU_OPTIONS_CHILD = 3;
const PAUSE_BUTTON_EVENTS = 1;
const OPEN_ACTION = /Lovakengj Minecart Network interface opens/i;
const COINS = 995;
const BUSY = 12393;
const MINIMAP_STATE = 6719, MINIMAP_OFF = 2;
const CART_SOUND = 1112, CART_DELAY = 5;
const RESTORE_CHAT = 2158;
const SOUND_TICK = 2, RETURN_TICK = 4, CLOSE_TICK = 6;

const FADE_OVERLAY = 174;
const FADE_MESSAGE = (FADE_OVERLAY << 16) | 4;
const BOSS_BAR = 12401, HEALTH_MAXIMUM = 6100, EXTRA_BAR = 5991;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;

const pendingMenus = new WeakMap();
const cartMounts = new WeakSet();
const refusals = new WeakMap();
const deferredMenus = new WeakMap();
/** Players mid-ride: one ride at a time, whatever else they click meanwhile. */
const riding = new WeakMap();
const AFTER_QUEST = "standard-dialogue-after-completing-the-forsaken-tower";

function conductorOf(npc) {
  return Common.ids.conductors.get(npc?.getId?.()) ?? null;
}

const isConductor = (npcId, npc) => Common.ids.conductors.has(npcId) || Boolean(conductorOf(npc));

/** After The Forsaken Tower the conductors offer the ride without the fare (their own variant). */
function chooseVariant({ player, npcId, npc }) {
  if (!isConductor(npcId, npc) || !Common.freeRides(player)) return null;
  return AFTER_QUEST;
}

/** "If the player (does not) have 20 coins in their inventory:" for the conductors; free rides have them. */
function answerCondition({ player, npcId, npc, text }) {
  if (!isConductor(npcId, npc)) return null;
  const value = String(text).toLowerCase();
  if (!value.includes("coins in their inventory")) return null;
  const has = Common.freeRides(player) || player.getInventory().getAmount(COINS) >= Common.data.fare;
  return value.includes("does not") ? !has : has;
}

function openMenu(player, from) {
  deferredMenus.delete(player);
  if (riding.has(player)) return;
  const labels = Common.data.stations.map((station) => station.label);
  // Both recorded menus have these rows. Cancel has no station, so a pick just closes the list.
  labels.push("(Cancel)");
  const price = Common.freeRides(player) ? "Free" : Common.data.fare + " coins";
  const sender = player.getPacketSender();
  const menu = Common.ids.menu;
  sender.sendInterfaceRemoval();
  sender.sendClientScript(MAIN_MODAL_OPEN, -1, -1);
  sender.sendInterface(menu);
  sender.sendClientScript(MENU_SCRIPT, "Minecart rides: " + price, labels.join("|"), 1);
  sender.sendInterfaceFlagsRange((menu << 16) | MENU_OPTIONS_CHILD, 0, MENU_LAST_INDEX, PAUSE_BUTTON_EVENTS, 0);
  const pending = {
    force: player.getForceMovementGeneration?.(),
    generation: player.getMovementQueue().getBlockMovementGeneration?.(),
    from, at: tileOf(player), serial: player.getTeleportSerial?.(),
    mainOpens: player.getInterfaceOpens?.(), starts: player.getTeleportStarts?.(),
    mount: sender.getSubInterfaceAt(MAIN_MODAL_TARGET_UID),
    opens: sender.getInterruptibleInterfaceOpens?.(),
  };
  if (pending.mount) cartMounts.add(pending.mount);
  pendingMenus.set(player, pending);
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, pending, false); }
    execute() {
      // A direct sub-interface close need not emit interface:closed.
      if (refusals.get(player) === pending) {
        if (player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET_UID) === pending.chat && !unavailable(player)) return;
        endRefusal(player);
        return this.stop();
      }
      if (pendingMenus.get(player) !== pending) return this.stop();
      if (invalidMenu(player, pending)) {
        retire(player, pending);
        return this.stop();
      }
      if (!pending.checked) {
        pending.checked = true;
        claimBusy(player, pending);
      }
    }
  })());
}

/** A line from a station's conductor (their transcript variant, or one line). */
function conductorSays(player, station, { variant = null, line = null }) {
  if (variant) {
    Common.api.emitCustomEvent("npc-dialogue:start", { player, npcId: station.npcId, variant, exact: true, handled: false });
    return;
  }
  const { DialogueChainBuilder, NpcDialogue, EndDialogue } = Common.core;
  const chain = new DialogueChainBuilder();
  chain.add(new NpcDialogue(0, station.npcId, line));
  chain.add(new EndDialogue(1));
  player.getDialogueManager().startDialogues(chain);
}

function refuseFare(player, from) {
  if (from) conductorSays(player, from, { line: Common.data.messages.fare });
  else player.sendMessage(Common.data.messages.fare);
}

// Menu and ride share a single write. Never adopt a pre-existing 1.
function claimBusy(player, owner) {
  const sender = player.getPacketSender();
  if (owner.write == null && sender.getVarbit(BUSY) === 0) {
    sender.sendVarbit(BUSY, 1);
    owner.write = sender.getBusyWrites();
  }
}

function releaseBusy(player, owner) {
  const write = owner.write;
  if (write == null) return;
  owner.write = null;
  const out = player.getPacketSender();
  const { Bank, Task, TaskManager } = Common.core;
  function finishBusy() {
    if (out.getBusyWrites() !== write) return true;
    if (player.isTeleportingReturn() || player.getMovementQueue().isMovementBlocked()) return false;
    const next = pendingMenus.get(player) ?? refusals.get(player) ?? riding.get(player)?.owner;
    if (next && next !== owner) next.write = write;
    else if (!out.isBusyModal() && player.getInterfaceId() !== Bank.MAIN_INTERFACE_ID) out.sendVarbit(BUSY, 0);
    return true;
  }
  if (finishBusy()) return;
  // A non-busy teleport can hand straight to a movement-only obstacle.
  // Let both finish, even if the teleport cancels the player's tasks.
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, owner, false); }
    execute() {
      if (!player.isRegistered() || finishBusy()) this.stop();
    }
  })());
}

// Unlike a fire-and-forget fade, the ride must retain the exact mount returned
// before interface-open hooks can replace it, even with the same group.
function openRideFade(player, out, scope) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  const sender = player.getPacketSender();
  sender.sendString("", FADE_MESSAGE);
  const mount = sender.mountSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
  // A scope protects the repeat, but the first reset must also leave an
  // existing boss or standard health bar alone.
  if (!sender.getVarbit(BOSS_BAR) && !sender.getVarbit(HEALTH_MAXIMUM) && sender.getVarp(EXTRA_BAR) !== 1) {
    if (out && sender.getVarp(EXTRA_BAR) === -1) sender.sendConfig(EXTRA_BAR, 0);
    Common.api.emitCustomEvent("boss-hud:reset", { player, scope });
  }
  return mount;
}

function leaving(player) {
  return !player.isRegistered() || player.isLoggingOut?.() || !Common.core.World.isPlayerSessionConnected(player);
}

function deadOrMoving(player) {
  return player.isDyingReturn?.() || player.getHitpoints() <= 0 || player.isTeleportingReturn() || player.getForceMovement?.();
}

function unavailable(player) {
  return player.isLeavingWorld?.() || leaving(player) || deadOrMoving(player);
}

// f50eb361 t10003 pays on selection. As on charter ships, land before logout or shutdown saves.
function ride(player, from, to, owner = {}) {
  if (riding.has(player) || unavailable(player)) return false;
  if (from && from.key === to.key) {
    if (to.alreadyThere) {
      const sender = player.getPacketSender();
      sender.sendClientScript(RESTORE_CHAT);
      conductorSays(player, to, { variant: to.alreadyThere });
      const chat = sender.getSubInterfaceAt(CHATBOX_TARGET_UID);
      if (chat && owner.mount) {
        claimBusy(player, owner);
        cartMounts.add(chat);
        owner.chat = chat;
        refusals.set(player, owner);
      }
    }
    return false;
  }
  if (!Common.freeRides(player)) {
    const inventory = player.getInventory();
    if (inventory.getAmount(COINS) < Common.data.fare) {
      refuseFare(player, from);
      return false;
    }
    inventory.delete(COINS, Common.data.fare);
    inventory.refreshItems?.();
  }

  const { Task, TaskManager } = Common.core;
  const layers = sceneLayers(player), hud = {};
  const sender = player.getPacketSender();
  let minimapWrite = null;
  function restore() {
    if (minimapWrite !== null && minimapWrite === sender.getMinimapStateWrites?.()
        && sender.getVarbit(MINIMAP_STATE) === MINIMAP_OFF) sender.sendVarbit(MINIMAP_STATE, 0);
    minimapWrite = null;
    releaseBusy(player, owner);
  }
  const movement = player.getMovementQueue();
  const starts = player.getTeleportStarts?.();
  let at = tileOf(player), serial = player.getTeleportSerial?.(), tick = 0;
  movement.setBlockMovement(true);
  movement.reset();
  const generation = movement.getBlockMovementGeneration?.();
  function releaseMovement() {
    if (generation === movement.getBlockMovementGeneration?.()) movement.setBlockMovement(false);
  }

  const task = new (class extends Task {
    constructor() { super(1, player, false); this.owner = owner; }
    interrupted() {
      return deadOrMoving(player) || starts !== player.getTeleportStarts?.()
        || serial !== player.getTeleportSerial?.() || !isThere(player, { from: at });
    }
    land() {
      releaseMovement();
      at = Common.toLocation(to.arrive);
      player.moveTo(at);
      serial = player.getTeleportSerial?.();
    }
    landNow() {
      if (tick < Common.data.travelTicks && !this.interrupted()) this.land();
      this.stop();
    }
    execute() {
      // A lost connection can leave the passenger in combat until logout is allowed.
      if (leaving(player)) return this.landNow();
      if (this.interrupted()) return this.stop();
      tick++;
      if (tick === 1 && holds(player, layers.black()) && sender.getVarbit(MINIMAP_STATE) === 0) {
        sender.sendVarbit(MINIMAP_STATE, MINIMAP_OFF);
        minimapWrite = sender.getMinimapStateWrites?.();
      }
      if (tick === SOUND_TICK) sender.sendSoundEffect(CART_SOUND, 1, CART_DELAY, 127);
      if (tick === Common.data.travelTicks) this.land();
      if (tick === RETURN_TICK) {
        restore();
        layers.lift(() => openRideFade(player, false, hud), false);
      }
      if (tick === CLOSE_TICK) this.stop();
    }
    stop() {
      super.stop();
      if (riding.get(player) !== this) return;
      riding.delete(player);
      releaseMovement();
      restore();
      layers.close();
    }
  })();
  riding.set(player, task);
  TaskManager.submit(task);
  claimBusy(player, owner);
  sender.sendClientScript(RESTORE_CHAT);
  layers.darken(() => openRideFade(player, true, hud));
  return true;
}

function leave({ player }) {
  deferredMenus.delete(player);
  riding.get(player)?.landNow();
  endRefusal(player);
  const pending = pendingMenus.get(player);
  if (pending) retire(player, pending);
}

function shutdown() {
  for (const player of Common.core.World.getPlayers()) if (player) leave({ player });
}

// Close only this list. A new main, a creation menu or an input prompt belongs to its opener.
function retire(player, pending) {
  closeMenu({ player });
  const sender = player.getPacketSender();
  if (pending.mount) sender.closeSubInterfaceMount(pending.mount);
  if (sender.getSubInterfaceAt(MAIN_MODAL_TARGET_UID)?.groupId === Common.ids.menu) return;
  if (player.getInterfaceId() === Common.ids.menu) player.setInterfaceId(-1);
}

function cleared({ player, reason }) {
  if (reason !== "interface") return;
  deferredMenus.delete(player);
  const pending = pendingMenus.get(player);
  if (pending) retire(player, pending);
}

function beforeReply(event) {
  const { player, packet, clickedMount } = event;
  // The refusal may have been forgotten before this packet left the turn queue.
  if (cartMounts.has(clickedMount) && player.getPacketSender().getSubInterfaceAt(clickedMount.targetUid) !== clickedMount) {
    event.handled = true;
    return;
  }
  const pending = pendingMenus.get(player);
  if (packet?.type !== "dialogue_amount" && packet?.type !== "dialogue_input") return;
  if (!player.getPacketSender().hasInputPrompt()) return;
  deferredMenus.delete(player);
  if (pending) retire(player, pending);
}

function endRefusal(player) {
  const owner = refusals.get(player);
  if (!owner) return;
  refusals.delete(player);
  releaseBusy(player, owner);
}

function covered({ player, type, targetUid }) {
  if (targetUid === CHATBOX_TARGET_UID) endRefusal(player);
  const pending = pendingMenus.get(player);
  if (pending && (type === 0 || type === 3 || targetUid === CHATBOX_TARGET_UID)) retire(player, pending);
}

function invalidMenu(player, pending) {
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  return unavailable(player) || movement.isMovementBlocked() || movement.size?.() > 0
    || player.getForceMovementGeneration?.() !== pending.force
    || movement.getBlockMovementGeneration?.() !== pending.generation || !isThere(player, { from: pending.at })
    || player.getTeleportStarts?.() !== pending.starts || player.getTeleportSerial?.() !== pending.serial
    || player.getInterfaceOpens?.() !== pending.mainOpens || player.getInterfaceId() !== Common.ids.menu
    || sender.getInterruptibleInterfaceOpens?.() !== pending.opens || sender.hasInputPrompt?.()
    || (pending.mount && sender.getSubInterfaceAt(MAIN_MODAL_TARGET_UID) !== pending.mount);
}

function chooseOption(event) {
  // A packet queued on the previous list or refusal cannot answer a new one.
  const chat = refusals.get(event.player)?.chat;
  if (chat && event.groupId === chat.groupId && "clickedMount" in event && event.clickedMount !== chat
      && event.player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET_UID) === chat) {
    event.handled = true;
    return;
  }
  if (event.groupId !== Common.ids.menu || event.childId !== MENU_OPTIONS_CHILD) return;
  const pending = pendingMenus.get(event.player);
  if (!pending) return;
  if (pending.mount && "clickedMount" in event && event.clickedMount !== pending.mount) {
    event.handled = true;
    return;
  }
  const { player } = event, sender = player.getPacketSender();
  if (invalidMenu(player, pending)) {
    retire(player, pending);
    return;
  }
  event.handled = true;
  // Keep the client list mounted through the selection packets, but clear
  // its server id first so maySetOff checks every other reason to be busy.
  pendingMenus.delete(player);
  player.setInterfaceId(-1);
  const index = event.slot ?? event.action;
  const to = Common.data.stations[index];
  if (!to || !maySetOff(player, { from: pending.at }) || !ride(player, pending.from, to, pending)) {
    if (refusals.get(player) !== pending) releaseBusy(player, pending);
  }
  if (pending.mount) sender.closeSubInterfaceMount(pending.mount);
}

function closeMenu({ player }) {
  const pending = pendingMenus.get(player);
  pendingMenus.delete(player);
  if (pending) releaseBusy(player, pending);
}

/** Any close of the list (a dialogue, a teleport, another interface): its pick is gone. */
function menuClosed({ player, interfaceId }) {
  if (refusals.get(player)?.chat.groupId === interfaceId) endRefusal(player);
  if (interfaceId !== Common.ids.menu || !pendingMenus.has(player)) return;
  closeMenu({ player });
  const sender = player.getPacketSender();
  if (player.getInterfaceId() === -1 && !sender.hasInputPrompt() && !sender.getSubInterfaceAt(CHATBOX_TARGET_UID)) {
    sender.sendClientScript(RESTORE_CHAT);
  }
}

// PacketSender resets the main id before closing the mount, then announces interface:closed.
function menuChanging({ player, previousId, interfaceId }) {
  const pending = pendingMenus.get(player);
  if (pending && previousId === Common.ids.menu && interfaceId === -1) releaseBusy(player, pending);
}

/** Travel on a conductor: straight to the list. */
function travelNpc({ player, npc }) {
  const station = conductorOf(npc);
  if (!station) return false;
  openMenu(player, station);
  return true;
}

/** Travel on a station's minecart. */
function travelCart({ player, objectId, location }) {
  if (objectId !== Common.ids.minecart) return false;
  const at = location ? new Common.core.Location(location.x, location.y, location.z ?? 0) : player.getLocation();
  openMenu(player, Common.stationAt(at) ?? Common.stationAt(player.getLocation()));
  return true;
}

/** "(Lovakengj Minecart Network interface opens.)" in a conductor's talk. */
function onAction(event) {
  if (!OPEN_ACTION.test(String(event.text ?? "")) || !talkMaySetOff(event)) return;
  const station = Common.ids.conductors.get(event.npcId) ?? conductorOf(event.npc) ?? Common.stationAt(event.player.getLocation());
  event.handled = true;
  event.end = true;
  // The conversation closes its window as it ends. A newer main may
  // already be gone by the next tick, or may never have had a mount.
  const { player } = event;
  const mainOpens = player.getInterfaceOpens?.(), serial = player.getTeleportSerial?.();
  const movement = player.getMovementQueue(), sender = player.getPacketSender();
  const generation = movement.getBlockMovementGeneration?.(), starts = player.getTeleportStarts?.();
  const at = tileOf(player), opens = sender.getInterruptibleInterfaceOpens?.();
  deferredMenus.set(player, event);
  Common.later(1, () => {
    if (deferredMenus.get(player) !== event) return;
    deferredMenus.delete(player);
    if (unavailable(player) || serial !== player.getTeleportSerial?.() || mainOpens !== player.getInterfaceOpens?.()
        || starts !== player.getTeleportStarts?.() || !isThere(player, { from: at })
        || movement.isMovementBlocked() || movement.size?.() > 0 || generation !== movement.getBlockMovementGeneration?.()
        || opens !== sender.getInterruptibleInterfaceOpens?.() || sender.hasInputPrompt?.()
        || sender.getSubInterfaceAt(MAIN_MODAL_TARGET_UID) || sender.getSubInterfaceAt(CHATBOX_TARGET_UID)) return;
    openMenu(player, station);
  });
}

/** The six conductors the generated spawns don't have (skipped once they do). */
function spawnConductors(spawnedIds = generatedSpawnIds()) {
  for (const station of Common.data.stations) {
    if (!station.spawn || spawnedIds.has(station.npcId)) continue;
    const [x, y] = station.spawn;
    const npc = Common.api.spawnNpc({ id: station.npcId, x, y, z: 0, wanderRadius: 0 });
    if (npc) station.spawned = npc;
  }
}

/** NPC ids data/definitions/npc-spawns.json already places. */
function generatedSpawnIds() {
  const file = require("path").join(__dirname, "..", "..", "..", "data", "definitions", "npc-spawns.json");
  try {
    return new Set(JSON.parse(require("fs").readFileSync(file, "utf8")).map((spawn) => spawn.id));
  } catch {
    return new Set();
  }
}

function onStartup() {
  spawnConductors();
}

function attach(api) {
  api.onNpcDialogueVariant(chooseVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", onAction);
  for (const station of Common.data.stations) api.onNpcInteraction(station.name, { Travel: travelNpc });
  api.onObjectInteraction("Minecart", { Travel: travelCart });
  api.onInterfaceActionClick(chooseOption);
  api.onCustomEvent("player:interaction-cleared", cleared);
  api.onCustomEvent("player:input", beforeReply);
  api.onCustomEvent("interface:opened", covered);
  api.onCustomEvent("interface:close", closeMenu);
  api.onCustomEvent("interface:changed", menuChanging);
  api.onCustomEvent("interface:closed", menuClosed);
  api.onCustomEvent("player:leaving-world", leave);
  api.onPlayerLogout(leave);
  api.onServerShutdown(shutdown);
  api.onServerStartup(onStartup);
}

module.exports = { attach, chooseVariant, answerCondition, openMenu, ride, chooseOption, menuClosed, travelNpc, travelCart, onAction, spawnConductors };
