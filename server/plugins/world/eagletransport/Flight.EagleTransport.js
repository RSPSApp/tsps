/**
 * The flights (Wiki: Eagle_transport_system): a rope lassoed round a giant eagle's neck - its
 * Quick-travel option, or a rope used on it. The network is a hub: the three eagles in the Eagles'
 * Peak eyrie fly out to the desert (Uzer), jungle (Feldip) and polar (Rellekka) eyries, and the
 * eagles there only fly back to the Peak. Eagles' Peak must be complete, and a rope carried; the
 * rope is kept.
 *
 * The far eyries' own eagles (1491-1493) are multinpcs the cache shows at eaglepeak_quest 40, which
 * the Eagles' Peak plugin sends on completion, so their spawns are the Quick-travel eagles there.
 * Without a rope the eagle refuses first, as live does at stage 20 (Eagles' Peak capture t1972). A flight is the
 * capture's (data "_flight"): the lasso and its sound, a fade out, the move, the fade back, then the player let go.
 */
const Common = require("./Common.EagleTransport");

const { gone } = require("../ScopedTalks");
const { sceneLayers, OVERLAY_ATMOSPHERE_UID } = require("../AtmosphereOverlay");

const flights = new Map();
const BUSY = 12393;
const fades = new WeakSet();

/** Where this eagle flies to: the Peak from a far eyrie, its eyrie from the Peak. Null if neither. */
function destination(npc) {
  const key = destinationEyrie(npc);
  if (!key) return null;
  return key === "peak" ? Common.data.peak.arrive : Common.data.eyries[key].arrive;
}

/** The eyrie a flight reaches: "peak" for a far eyrie's eagle, else its own key. */
function destinationEyrie(npc) {
  if (npc.__eagleHome) return "peak";
  const spawned = npc.getId?.();
  if (Object.values(Common.data.eyries).some((eyrie) => Common.ids.npcs[eyrie.eagle] === spawned)) return "peak";
  if (!Common.inBox(npc.getLocation(), Common.data.peak.box)) return null;
  const outbound = Object.entries(Common.data.eyries)
    .find(([, eyrie]) => Common.ids.npcs[eyrie.peakEagle] === spawned);
  return outbound ? outbound[0] : null;
}

/** The flight's fades and release: the common schedule, with its landing eyrie's own timing where it differs. */
function schedule(flight, eyrie, arrival) {
  const landing = arrival ?? flight.arrivals?.[eyrie] ?? {};
  return {
    fadeOut: flight.fadeOut,
    fadeIn: { ...flight.fadeIn, after: landing.fadeInAfter ?? flight.fadeIn.after },
    endAfter: landing.endAfter ?? flight.endAfter,
  };
}

// Item-on-NPC must use the clicked rope. Quick-travel picks one once, even if several are carried.
function carried(player, slot, rope) {
  const inventory = player.getInventory();
  return Number.isInteger(slot) && slot >= 0 && inventory.isSlotOccupied(slot)
    && inventory.getItems()[slot] === rope && rope?.getId() === Common.ids.objs.rope;
}

// Windows, prompts, the busy flag and another action's movement hold (a bullroarer swung on the way) don't stop a flight:
// core already refuses a click that one of them blocks.
function unavailable(player) {
  return gone(player) || player.isLeavingWorld?.() || player.isLoggingOut?.()
    || !Common.core.World.isPlayerSessionConnected(player);
}

/**
 * A rider stays on the departure tile until the move, then on the actual landing tile.
 * A save can therefore take the current location at any point, also in a server stop, which needs no step of its own:
 * one that is called off leaves the flight going.
 */
class Flight {
  constructor(player, eyrie, to, rope, use) {
    const arrival = use ? Common.data.flight.ropeArrivals[eyrie] : null;
    this.player = player;
    this.eyrie = eyrie;
    this.to = arrival?.tile ?? to;
    this.rope = rope;
    this.tick = 0;
    this.timing = schedule(Common.data.flight, eyrie, arrival);
    // Busy comes with the lasso. A rope used on the eagle and Quick-travel to the jungle have it a tick later.
    this.busyLate = use || eyrie === "jungle";
    this.sender = player.getPacketSender();
    // Boarding a boat, among others, leaves its finished fade up. Ours opens over whatever was there before the flight.
    this.layers = sceneLayers(player, this.sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID));
    this.session = player.getSession();
    this.movement = player.getMovementQueue();
    this.at = player.getLocation().clone();
    this.serial = player.getTeleportSerial?.();
    this.starts = player.getTeleportStarts?.();
    this.force = player.getForceMovementGeneration?.();
  }

  start(npc) {
    const { player, movement } = this;
    const { Animation, Task, TaskManager } = Common.core;
    const { flight } = Common.data;
    flights.set(player, this);
    player.__eagleTravelling = this;
    movement.setBlockMovement(true);
    this.hold = movement.getBlockMovementGeneration?.();
    movement.reset();
    player.setPositionToFace?.(npc.getLocation());
    this.lasso = new Animation(Common.ids.seqs.lasso, flight.lassoDelay);
    player.performAnimation(this.lasso);
    this.sender.sendSoundEffect(flight.lassoSound, 1, 0);
    if (!this.busyLate) this.takeBusy();
    const ride = this;
    this.task = new (class extends Task {
      constructor() { super(1, ride, false); }
      execute() {
        try {
          ride.advance();
        } catch (error) {
          this.stop();
          throw error;
        }
      }
      stop() {
        super.stop();
        ride.cancel();
      }
    })();
    TaskManager.submit(this.task);
  }

  /** A window or scene that already holds the flag keeps it. */
  takeBusy() {
    if (this.sender.getVarbit?.(BUSY)) return;
    this.sender.sendVarbit(BUSY, 1);
    this.busyWrites = this.sender.getBusyWrites?.();
    this.busy = true;
  }

  /** The flight's own rope is still carried. It may be dragged to another slot on the way. */
  ropeKept() {
    return carried(this.player, this.player.getInventory().getItems().indexOf(this.rope), this.rope);
  }

  /** The rider has left: moved, dying or logging out. */
  departed() {
    const { player } = this;
    return unavailable(player) || player.getSession() !== this.session || !this.at.equals(player.getLocation())
      || this.serial !== player.getTeleportSerial?.() || this.starts !== player.getTeleportStarts?.()
      || this.force !== player.getForceMovementGeneration?.();
  }

  interrupted() {
    return this.departed() || (!this.landed && (!this.ropeKept() || !Common.questComplete(this.player)));
  }

  fade(out, cycles) {
    const args = out ? [0, 255, 0, 0, cycles] : [0, 0, 0, 255, cycles];
    const open = () => {
      const mount = this.sender.mountSubInterface(OVERLAY_ATMOSPHERE_UID, Common.FADE_OVERLAY, 1, {
        postScripts: [{ scriptId: Common.FADE_SCRIPT, args }],
      });
      fades.add(mount);
      this.mount = mount;
      // An interface-open hook may have ended this flight before mountSubInterface returned.
      if (flights.get(this.player) !== this) this.sender.closeSubInterfaceMount(mount);
      return mount;
    };
    if (out) this.layers.darken(open);
    else this.layers.lift(open);
  }

  /** Ends an interrupted flight. A rider who is still there is told that the rope is gone. */
  abandon() {
    const ropeLost = !this.landed && !this.departed() && !this.ropeKept();
    this.cancel();
    if (ropeLost) this.player.sendMessage(Common.message("ropeLost"));
  }

  redraw() {
    if (this.interrupted()) return this.abandon();
    // Play replaces the gameframe. Keep the original tile, serials and flight clock.
    if (!fades.has(this.mount) || this.sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID) !== this.mount) return;
    const black = this.tick < Common.data.flight.moveTicks + this.timing.fadeIn.after;
    this.fade(black, 0);
  }

  stopLasso() {
    if (!this.lasso) return;
    if (this.player.isLastAppliedAnimation?.(this.lasso) !== false) {
      this.player.performAnimation(new Common.core.Animation(-1));
    }
    this.lasso = null;
  }

  advance() {
    const { player, to, eyrie } = this;
    if (flights.get(player) !== this) return;
    if (this.interrupted()) return this.abandon();
    const { fadeOut, fadeIn, endAfter } = this.timing;
    const afterMove = ++this.tick - Common.data.flight.moveTicks;
    if (this.tick === 1 && this.busyLate) this.takeBusy();
    if (this.tick === fadeOut.after) this.fade(true, fadeOut.cycles);
    if (afterMove === 0) {
      this.at = Common.toLocation(to);
      player.moveTo(this.at.clone());
      this.serial = player.getTeleportSerial?.();
      if (flights.get(player) !== this || !this.at.equals(player.getLocation())) return this.cancel();
      this.landed = true;
      this.stopLasso();
      Common.api.emitCustomEvent("eagle-transport:arrived", { player, eyrie, to });
      if (eyrie === "desert") {
        Common.api.emitCustomEvent("diary:task", { player, diary: "desert", task: "travel-to-the-desert-via-eagle" });
      }
    }
    if (afterMove === fadeIn.after) this.fade(false, fadeIn.cycles);
    if (afterMove === endAfter) this.cancel();
  }

  cancel() {
    const { player, movement } = this;
    if (flights.get(player) !== this) return;
    flights.delete(player);
    player.__eagleTravelling = null;
    if (this.task?.isRunning()) this.task.stop();
    this.layers.close();
    // Even a second write of 1 transfers the flag to its new writer.
    if (this.busy && this.sender.getBusyWrites?.() === this.busyWrites && !this.sender.isBusyModal?.()) {
      this.sender.sendVarbit(BUSY, 0);
    }
    if (!player.isDyingReturn?.() && player.getHitpoints() > 0) {
      this.stopLasso();
      if (this.hold === movement.getBlockMovementGeneration?.()) movement.setBlockMovement(false);
    }
  }
}

// A queued Continue can outlive both the refusal and its Play redraw.
const CHAT = (162 << 16) | 568;
const REFUSAL_GROUP = 229;
const CONTINUE_CHILD = 4;
const owners = new WeakSet();
const refusals = new WeakMap();

function rememberRefusal(player) {
  const sender = player.getPacketSender();
  const owner = sender.getChatboxOwner?.();
  if (!owners.has(owner)) return;
  const mount = sender.getSubInterfaceAt(CHAT);
  if (mount?.groupId === REFUSAL_GROUP) refusals.set(mount, owner);
}

function beforeInput(input) {
  const { player, packet, clickedMount } = input;
  const widget = packet.type === "widget_action";
  if (!widget && packet.type !== "dialogue_continue") return;
  const packed = packet.widgetId >>> 16;
  const group = widget ? packet.groupId : packed;
  // A contradictory declared group can capture no mount and later target a different line.
  if (widget && packet.widgetId != null && group !== packed
      && (group === REFUSAL_GROUP || packed === REFUSAL_GROUP)) {
    input.handled = true;
    return;
  }
  if (group !== REFUSAL_GROUP) return;
  const sender = player.getPacketSender();
  const current = sender.getSubInterfaceAt(CHAT);
  const owner = refusals.get(current);
  if (!owner && !refusals.has(clickedMount)) return;
  if (clickedMount !== undefined && clickedMount !== current) {
    input.handled = true;
    return;
  }
  input.handled = true;
  if (widget && (packet.childId !== CONTINUE_CHILD
      || (packet.widgetId != null && packet.widgetId !== ((REFUSAL_GROUP << 16) | CONTINUE_CHILD))
      || (packet.slot != null && packet.slot !== -1))) return;
  // Core's own answer would also close a bank, another window or a prompt beside the box.
  sender.closeChatboxFor(owner);
}

function fly(player, npc, use = null) {
  const to = destination(npc);
  if (!to) return false;
  if (player.__eagleTravelling || unavailable(player) || player.getMovementQueue().isMovementBlocked?.()) return true;
  const inventory = player.getInventory();
  const slot = use ? use.slot : inventory.getSlotForItemId(Common.ids.objs.rope);
  const rope = use ? use.item : inventory.getItems()[slot];
  if (!carried(player, slot, rope)) {
    player.sendMessage(Common.message("noRope"));
    return true;
  }
  if (!Common.questComplete(player)) {
    const owner = {};
    owners.add(owner);
    Common.box(player, Common.message("questIncomplete"), owner);
    rememberRefusal(player);
    return true;
  }
  const eyrie = destinationEyrie(npc);
  new Flight(player, eyrie, to, rope, Boolean(use)).start(npc);
  return true;
}

function quickTravel({ player, npc }) {
  return fly(player, npc);
}

function ropeOnEagle(event) {
  if (event.itemId !== Common.ids.objs.rope || !event.target) return;
  if (destination(event.target)) {
    event.handled = true;
    fly(event.player, event.target, event);
  }
}

function gameframeReady({ player }) {
  rememberRefusal(player);
  flights.get(player)?.redraw();
}

function attach(api) {
  for (const name of ["Desert eagle", "Jungle eagle", "Polar eagle"]) api.onNpcInteraction(name, { "Quick-travel": quickTravel });
  api.onItemOnNpc(ropeOnEagle);
  api.onCustomEvent("player:input", beforeInput);
  api.onCustomEvent("gameframe:ready", gameframeReady);
}

module.exports = { attach, destination, fly, ropeOnEagle };
