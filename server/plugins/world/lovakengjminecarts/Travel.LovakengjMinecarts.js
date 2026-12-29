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
const { OVERLAY_ATMOSPHERE_UID, sceneLayers } = require("../AtmosphereOverlay");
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

const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;

const pendingMenus = new WeakMap();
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
  pendingMenus.set(player, {
    from, at: tileOf(player), serial: player.getTeleportSerial?.(),
    mainOpens: player.getInterfaceOpens?.(), starts: player.getTeleportStarts?.(),
    mount: sender.getSubInterfaceAt(MAIN_MODAL_TARGET_UID),
    opens: sender.getInterruptibleInterfaceOpens?.(),
  });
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

// Unlike a fire-and-forget fade, the ride must retain the exact mount returned
// before interface-open hooks can replace it, even with the same group.
function openRideFade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  return player.getPacketSender().mountSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
}

function unavailable(player) {
  return !player.isRegistered() || player.isLoggingOut?.() || !Common.core.World.isPlayerSessionConnected(player)
    || player.isDyingReturn?.() || player.getHitpoints() <= 0 || player.isTeleportingReturn() || player.getForceMovement?.();
}

// f50eb361 t10003 pays on selection. Interrupted trips keep that payment (inferred):
// never debit, refund or move a passenger from a stale callback after logout or death.
function ride(player, from, to) {
  if (riding.has(player) || unavailable(player)) return false;
  if (from && from.key === to.key) {
    if (to.alreadyThere) conductorSays(player, to, { variant: to.alreadyThere });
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
  const layers = sceneLayers(player);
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
    constructor() { super(1, player, false); }
    execute() {
      if (unavailable(player) || starts !== player.getTeleportStarts?.()
          || serial !== player.getTeleportSerial?.() || !isThere(player, { from: at })) return this.stop();
      tick++;
      if (tick === Common.data.travelTicks) {
        releaseMovement();
        at = Common.toLocation(to.arrive);
        player.moveTo(at);
        serial = player.getTeleportSerial?.();
        layers.lift(() => openRideFade(player, false));
      }
      if (tick === Common.data.travelTicks + 2) this.stop();
    }
    stop() {
      super.stop();
      if (riding.get(player) !== this) return;
      riding.delete(player);
      releaseMovement();
      layers.close();
    }
  })();
  riding.set(player, task);
  TaskManager.submit(task);
  layers.darken(() => openRideFade(player, true));
  return true;
}

function leave({ player }) {
  riding.get(player)?.stop();
  const pending = pendingMenus.get(player);
  if (pending) retire(player, pending);
}

function shutdown() {
  for (const player of Common.core.World.getPlayers()) if (player) leave({ player });
}

// Close only this list. A new main, a creation menu or an input prompt belongs to its opener.
function retire(player, pending) {
  pendingMenus.delete(player);
  const sender = player.getPacketSender();
  if (pending.mount) sender.closeSubInterfaceMount(pending.mount);
  if (sender.getSubInterfaceAt(MAIN_MODAL_TARGET_UID)?.groupId === Common.ids.menu) return;
  if (player.getInterfaceId() === Common.ids.menu) player.setInterfaceId(-1);
}

function beforeReply({ player, packet }) {
  const pending = pendingMenus.get(player);
  if (!pending || (packet?.type !== "dialogue_amount" && packet?.type !== "dialogue_input")) return;
  if (player.getPacketSender().hasInputPrompt()) retire(player, pending);
}

function covered({ player, type, targetUid }) {
  const pending = pendingMenus.get(player);
  if (pending && (type === 0 || type === 3 || targetUid === CHATBOX_TARGET_UID)) retire(player, pending);
}

function chooseOption(event) {
  if (event.groupId !== Common.ids.menu || event.childId !== MENU_OPTIONS_CHILD) return;
  const pending = pendingMenus.get(event.player);
  if (!pending) return;
  const { player } = event, sender = player.getPacketSender();
  // The open count also sees a prompt already answered since the previous tick.
  if (player.getInterfaceOpens?.() !== pending.mainOpens || player.getTeleportStarts?.() !== pending.starts
      || player.getInterfaceId() !== Common.ids.menu || sender.getInterruptibleInterfaceOpens?.() !== pending.opens
      || (pending.mount && sender.getSubInterfaceAt(MAIN_MODAL_TARGET_UID) !== pending.mount)
      || player.getMovementQueue().size?.() > 0 || sender.hasInputPrompt?.() || player.getTeleportSerial?.() !== pending.serial || player.getForceMovement?.() != null) {
    retire(player, pending);
    return;
  }
  event.handled = true;
  retire(player, pending);
  const index = event.slot ?? event.action;
  const to = Common.data.stations[index];
  if (to && maySetOff(player, { from: pending.at })) ride(player, pending.from, to);
}

function closeMenu({ player }) {
  pendingMenus.delete(player);
}

/** Any close of the list (a dialogue, a teleport, another interface): its pick is gone. */
function menuClosed({ player, interfaceId }) {
  if (interfaceId === Common.ids.menu) pendingMenus.delete(player);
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
  // The conversation closes its window as it ends; the list opens on the next tick.
  Common.later(1, () => {
    // A main opened after this conversation owns its current lifetime.
    if (event.player.getPacketSender().getSubInterfaceAt(MAIN_MODAL_TARGET_UID)) return;
    openMenu(event.player, station);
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
  api.onCustomEvent("player:input", beforeReply);
  api.onCustomEvent("interface:opened", covered);
  api.onCustomEvent("interface:close", closeMenu);
  api.onCustomEvent("interface:closed", menuClosed);
  api.onPlayerLogout(leave);
  api.onServerShutdown(shutdown);
  api.onServerStartup(onStartup);
}

module.exports = { attach, chooseVariant, answerCondition, openMenu, ride, chooseOption, menuClosed, travelNpc, travelCart, onAction, spawnConductors };
