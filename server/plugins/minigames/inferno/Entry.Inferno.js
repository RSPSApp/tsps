// Getting into and out of the Inferno.
// Rules: https://oldschool.runescape.wiki/w/The_Inferno#Getting_there
// TzHaar-Ket-Keh's talk is the wiki transcript (NpcDialogues plugin); this answers its
// conditions and carries out the fire cape hand-over.
const { landing } = require("../../world/Landing");
const capes = require("./CapeExchange.Inferno");
const { gone } = require("../../world/ScopedTalks");
const { CHAT, QUESTION, question, retire, uninterrupted } = require("./Replies.Inferno");
const run = require("./Run.Inferno");
const Entering = require("../../combat/EnteringInCombat");

let api;
let core;

const ATTR_SACRIFICED = "inferno:cape-sacrificed";
const KET_KEH = "TzHaar-Ket-Keh";
// "You hand over your cape to TzHaar-Ket-Keh." in the standard dialogue.
const HAND_OVER_STEP = "9TOkei";
// the_inferno_multi: drawn as the open chasm once the cape is sacrificed.
const INFERNO_ENTRANCE = 30352;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

const sacrificed = (player) => player.getAttribute(ATTR_SACRIFICED) === true;

function fireCape(player) {
  const { Equipment, ItemIdentifiers: Items } = core;
  if (player.getInventory().contains(Items.FIRE_CAPE)) return "inventory";
  if (player.getEquipment().get(Equipment.CAPE_SLOT)?.getId() === Items.FIRE_CAPE) return "equipped";
  return null;
}

function answerCondition({ player, definition, text }) {
  if (definition?.getName?.() !== KET_KEH) return null;
  const value = String(text).toLowerCase();
  if (value.includes("has not yet sacrificed")) return !sacrificed(player);
  if (value.includes("has sacrificed")) return sacrificed(player);
  if (value.includes("has not yet beaten the inferno")) return run.completions(player) === 0;
  if (value.includes("has beaten the inferno")) return run.completions(player) > 0;
  if (value.includes("fire cape in their inventory")) return fireCape(player) === "inventory";
  if (value.includes("fire cape equipped")) return fireCape(player) === "equipped";
  if (value.includes("does not have a fire cape")) return fireCape(player) === null;
  return null;
}

function handOverCape(event) {
  // A message step is announced twice: as an action, then as the message itself.
  if (event.kind !== "message" || event.stepId !== HAND_OVER_STEP) return;
  if (event.definition?.getName?.() !== KET_KEH) return;
  const { player } = event;
  if (sacrificed(player) || !capes.take(event, core.ItemIdentifiers.FIRE_CAPE)) {
    event.end = true;
    return;
  }
  player.setAttribute(ATTR_SACRIFICED, true);
  // `inferno:cape-sacrificed` { player } (a league's "Sacrifice a Fire Cape to access the Inferno").
  api.emitCustomEvent("inferno:cape-sacrificed", { player });
  showEntrance(player);
}

/**
 * Opens the chasm for this player. The multiloc's varbit and the stage that draws the
 * enterable chasm both come from the cache: the last stage whose loc has any options.
 */
function showEntrance(player) {
  if (!sacrificed(player)) return;
  // Preserve access for players who sacrificed their cape before the city gates were enforced.
  api.emitCustomEvent("mor-ul-rek:grant-access", { player });
  const { CacheDefinitions } = core;
  const loc = CacheDefinitions.getObject(INFERNO_ENTRANCE);
  if (!loc?.transforms || loc.transformVarbit === -1) return;
  // The last child is what a value past the list shows (30352: 30281, 30281, then 30282 with
  // "Jump-in" at 2), so it counts as a stage too.
  for (let stage = loc.transforms.length - 1; stage >= 0; stage--) {
    const child = loc.transforms[stage];
    if (child === -1 || !CacheDefinitions.getObject(child)?.actions?.some(Boolean)) continue;
    player.getPacketSender().sendVarbit(loc.transformVarbit, stage);
    return;
  }
}

function syncEntrance({ player }) {
  showEntrance(player);
}

/**
 * The chasm (6x6 from 2493,5124) lies in an enclosed pit whose edge can't be walked to. rsprox
 * 20261116T222326 (three jumps): the player walks to 2496,5115 on the walkway from TzHaar-Ket-Keh
 * and jumps the tick after arriving, whichever side they came from.
 */
const JUMP_TILE = { x: 2496, y: 5115 };

function routeToChasm(event) {
  if (event.objectId !== INFERNO_ENTRANCE) return;
  event.destination = { x: JUMP_TILE.x, y: JUMP_TILE.y, z: 0 };
}

/**
 * The jump and the fall, as recorded (rsprox 20261116T222326, three runs, the same each time; the
 * Inferno's own entries too), in ticks from the jump: the player leaps 11 tiles north into the chasm
 * (seq 6723, an exact move whose waypoints sit at client cycles 15 and 255 - half a tick to start,
 * eight ticks to arrive), then message boxes without a continue tell the fall while the screen fades
 * out and back in around the landing. The player is held still until the last box closes.
 */
const FALL = {
  jumpAnim: 6723,
  leapTiles: 11,
  leapStartCycles: 15,
  leapEndCycles: 255,
  boxes: [
    [5, "You jump into the fiery cauldron of the Inferno. Your heart is<br>pulsating."],
    [11, "You fall and fall and feel the temperature rising."],
    [14, "Your heart is in your throat..."],
    [16, "You hit the ground in the centre of The Inferno."],
  ],
  fadeOutTicks: 6,
  landTicks: 16,
  fadeInTicks: 17,
  // The capture never shows the overlay closed: calibrated, 2 ticks on.
  fadeCloseTicks: 19,
  releaseTicks: 26,
};
const ATTR_FALLING = "inferno:falling";
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;

// Each fall holds its own token, so a fall ended early (death, logout) leaves its later steps inert.
const falling = (player) => player.getAttribute(ATTR_FALLING) != null;

function later(token, ticks, action) {
  const { Task, TaskManager } = core;
  const task = new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }

    execute() {
      this.stop();
      action();
    }
  })();
  token.tasks.push(task);
  TaskManager.submit(task);
}

/** The screen fading out (white) or back in, over `cycles` client cycles. */
function fade(player, out, cycles = FADE_CYCLES) {
  const args = out ? [0, 255, 0, 0, cycles] : [0, 0, 0, 255, cycles];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
}

function jumpIn({ player }) {
  if (!sacrificed(player)) {
    player.sendMessage("You'll need to sacrifice a fire cape to TzHaar-Ket-Keh before you can enter the Inferno.");
    return true;
  }
  if (run.sessionOf(player) || falling(player) || gone(player) || player.getMovementQueue().isMovementBlocked() || Entering.refused(player)) return true;
  fall(player);
  return true;
}

function fall(player) {
  const { ForceMovement, ForceMovementTask, Location, StatementDialogue, TaskManager } = core;
  const from = player.getLocation().clone();
  const queue = player.getMovementQueue(), sender = player.getPacketSender();
  queue.setBlockMovement(true);
  queue.reset();
  const token = { tasks: [], generation: queue.getBlockMovementGeneration(), chat: sender.getSubInterfaceAt(CHAT),
    overlay: sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID) };
  player.setAttribute(ATTR_FALLING, token);
  const current = () => player.getAttribute(ATTR_FALLING) === token;
  const leap = landing(new ForceMovementTask(player, 1,
    new ForceMovement(from, new Location(0, FALL.leapTiles, 0), FALL.leapStartCycles, FALL.leapEndCycles, 0, FALL.jumpAnim)),
    player, () => current() && player.isRegistered() && player.getHitpoints() > 0 && !player.isDyingReturn?.());
  token.tasks.push(leap);
  TaskManager.submit(leap);
  function live() {
    if (!current()) return false;
    if (!gone(player) && (!token.landed || run.sessionOf(player) === token.landed)) return true;
    release(player);
    return false;
  }
  for (const [ticks, text] of FALL.boxes) {
    later(token, ticks, () => {
      if (!live() || sender.getSubInterfaceAt(CHAT) !== token.chat || sender.isBusyModal()
          || player.getInterfaceId() === core.Bank.MAIN_INTERFACE_ID) return;
      StatementDialogue.send(player, text, false);
      token.chat = sender.getSubInterfaceAt(CHAT);
      token.shown = true;
    });
  }
  function draw(out) {
    if (!live() || sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID) !== token.overlay) return;
    fade(player, out);
    token.overlay = sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID);
    token.faded = true;
  }
  later(token, FALL.fadeOutTicks, () => draw(true));
  later(token, FALL.landTicks, () => {
    if (!live()) return;
    run.enter(player);
    token.landed = run.sessionOf(player);
  });
  later(token, FALL.fadeInTicks, () => draw(false));
  later(token, FALL.fadeCloseTicks, () => live() && clearFade(sender, token));
  later(token, FALL.releaseTicks, () => current() && release(player));
}

function clearFade(sender, token) {
  if (token.faded && sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID) === token.overlay) {
    sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
  }
  token.faded = false;
}

function release(player) {
  const token = player.getAttribute(ATTR_FALLING);
  if (!token) return;
  player.setAttribute(ATTR_FALLING, null);
  for (const task of token.tasks) task.stop();
  const queue = player.getMovementQueue(), sender = player.getPacketSender();
  if (queue.getBlockMovementGeneration() === token.generation) queue.setBlockMovement(false);
  clearFade(sender, token);
  if (token.shown && sender.getSubInterfaceAt(CHAT) === token.chat) sender.closeInterface(token.chat.groupId);
}

/** Mid-fall nothing teleports the player out: they are in the air over the chasm. */
function noTeleportMidFall(event) {
  if (!falling(event.player)) return;
  event.allow = false;
}

/**
 * Logging out mid-fall: before the landing the jump is undone, back on the walkway, so nobody
 * logs back in standing in the chasm; after it, the run's own logout rules apply.
 */
function fallLogout({ player }) {
  if (!falling(player)) return;
  const landed = player.getAttribute(ATTR_FALLING).landed;
  release(player);
  if (!landed) player.moveTo(new core.Location(JUMP_TILE.x, JUMP_TILE.y, 0));
}

/**
 * Dying mid-fall (poison already ticking, say) ends the fall: the normal death takes the player
 * home, and nothing later in the fall may carry them into a run.
 */
function fallDeath({ player }) {
  release(player);
}

// Shutdown saves without logout. Undo a leap over the pit, but leave a live arena
// playable if persistence fails and the world continues.
function shutdown() {
  for (const player of core.World.getPlayers()) {
    if (!player) continue;
    capes.forget({ player });
    retire({ player });
    fallLogout({ player });
    run.checkpoint(player);
  }
}

function exitCave({ player }) {
  const session = run.sessionOf(player);
  if (!session) return false;
  const sender = player.getPacketSender(), valid = uninterrupted(player);
  let mount;
  // Asked before the menu is taken down, which would take a window opened since with it.
  const current = () => {
    if (session === run.sessionOf(player) && valid()) return true;
    if (sender.getSubInterfaceAt(CHAT) === mount) sender.closeInterface(QUESTION);
    return false;
  };
  if (core.MultiChatboxPrompt.showPrompt("Inferno", player, "Really leave?",
    ["Yes - really leave.", () => leaveNow(player), "No, I'll stay.", () => {}], current)) {
    mount = sender.getSubInterfaceAt(CHAT);
    question(player, mount);
  }
  return true;
}

/** The cave exit's Quick-exit: out without being asked. */
function quickExit({ player }) {
  if (!run.sessionOf(player)) return false;
  leaveNow(player);
  return true;
}

function leaveNow(player) {
  if (!gone(player) && !player.getMovementQueue().isMovementBlocked()) run.leave(player);
}

module.exports = {
  ATTR_SACRIFICED, INFERNO_ENTRANCE,
  init, answerCondition, handOverCape, syncEntrance, routeToChasm, jumpIn, exitCave, quickExit,
  CHAT, OVERLAY_ATMOSPHERE_UID, shutdown, release, noTeleportMidFall, fallLogout, fallDeath, fade, FALL, JUMP_TILE,
};
