/**
 * A cannon's lifetime (captured rsprox.com 84ffdbe8 & cache structs 341/342): 2,490 ticks after
 * setup or repair it breaks and needs repairing; 1,000 more ticks unrepaired and it is gone, to
 * be reclaimed from Nulodion. It stays up while its owner is logged out. "Pick-up" takes it back,
 * parts and balls, as captured.
 */
const Cannon = require("./Common.DwarfCannon");
const Data = require("./Data.DwarfCannon");
const Ammo = require("./Ammo.DwarfCannon");

/** Captured: BROKEN and REPAIRED (rsprox.com 84ffdbe8 t3031, t3038); NO_SPACE is ours. */
const MESSAGE = {
  BROKEN: "<col=ef1020>Your cannon has broken!",
  REPAIRED: "You repair your cannon, restoring it to working order.",
  NO_SPACE: "You need more inventory space to pick up your cannon.",
};
/** Captured: the pick-up line is spam; the decay line is red, on the tick it goes or at login (rsprox 1511, 1512). */
const PICKED_UP = "You pick up the cannon. It's really heavy.";
const LOST = "<col=ef1020>Your cannon has decayed. Speak to Nulodion to get a new one!";

/** Every tick the cannon stands. */
function tick(cannon) {
  cannon.age++;
  if (cannon.age >= Data.LOSE_TICKS) lose(cannon);
  else if (!cannon.broken && cannon.age >= Data.BREAK_TICKS && cannon.stage === 4) breakDown(cannon);
}

function breakDown(cannon) {
  cannon.broken = true;
  cannon.direction = 0;
  // Reset barrel to north, keep firing flag (varp 1) intact so repair resumes firing, and set varbit 13672 (mcannon_decayed).
  Cannon.animate(cannon, Cannon.KINDS[cannon.kind].turn);
  Cannon.setLoc(cannon, Cannon.KINDS[cannon.kind].broken);
  Cannon.sendVars(cannon);
  cannon.player?.sendMessage(MESSAGE.BROKEN);
  Cannon.startTimer(cannon, Data.TIMER.BROKEN);
}

/** Gone: parts and loaded ammunition wait at Nulodion (Wiki). */
function lose(cannon) {
  const wasBroken = cannon.broken;
  Cannon.forget(cannon);
  const { player } = cannon;
  if (player) markLost(player, cannon.kind, cannon.stage, cannon.steel, cannon.granite, wasBroken);
}

function markLost(player, kind, stage, steel = 0, granite = 0, wasBroken = false) {
  const lost = steel || granite ? { kind, stage, steel, granite } : { kind, stage };
  // Wiki (Nulodion): he recovers "multiple cannons at once if the player has lost multiple cannons before talking with him".
  const others = Cannon.lostCannons(player);
  player.setAttribute(Cannon.LOST_ATTRIBUTE, others.length > 0 ? { ...lost, others } : lost);
  player.setAttribute(Cannon.STATE_ATTRIBUTE, null);
  Cannon.clearVars(player, wasBroken);
  player.sendMessage(LOST);
}

function canRepair(player, cannon) {
  if (cannon.gone || !cannon.broken || cannon.player !== player || player.isRegistered?.() === false) return false;
  if (player.isDyingReturn?.() || (typeof player.getHitpoints === "function" && player.getHitpoints() <= 0)) return false;
  return (player.getPrivateArea?.() ?? null) === cannon.area && player.getLocation().isWithinDistance(cannon.centre, 2);
}

/**
 * "Repair" on the owner's broken cannon (captured, rsprox.com 84ffdbe8 t3037-t3038): marks the
 * player busy (varbit 12393), plays animation 6845 and synth sound 1770, then one tick later
 * clears busy, restores the cannon, updates varbit 2180 to the current tick, clears varbit 13672
 * (mcannon_decayed), and sends the spam line.
 */
function repair({ player, object }) {
  const cannon = Ammo.ownCannon(player, object);
  if (cannon === null) return false;
  if (!cannon) return true;
  if (!cannon.broken || cannon.repairPending || !canRepair(player, cannon)) return true;
  cannon.repairPending = true;
  player.getMovementQueue().reset();
  player.getPacketSender().sendVarbit(Data.VARBIT.BUSY, 1);
  player.performAnimation(new Cannon.core.Animation(Data.REPAIR_ANIMATION));
  player.getPacketSender().sendSound(Data.SOUND.REPAIR, 1, 0);
  Cannon.later(1, () => {
    cannon.repairPending = false;
    if (player.isRegistered?.() !== false) player.getPacketSender().sendVarbit(Data.VARBIT.BUSY, 0);
    if (!canRepair(player, cannon)) return;
    cannon.broken = false;
    cannon.age = 0;
    cannon.setupTime = Cannon.core.World.getProcessCycle();
    Cannon.setLoc(cannon, Cannon.KINDS[cannon.kind].locs[3]);
    Cannon.save(cannon);
    Cannon.sendVars(cannon);
    player.getPacketSender().sendTypedMessage(Cannon.core.ChatType.SPAM, MESSAGE.REPAIRED);
    Cannon.startTimer(cannon, Data.TIMER.DECAY);
  });
  return true;
}

/** "Pick-up": the parts added so far and every ball, in the same tick (captured). */
function pickUp({ player, object }) {
  const cannon = Ammo.ownCannon(player, object);
  if (cannon === null) return false;
  if (!cannon) return true;
  const Items = Cannon.core.ItemIdentifiers;
  const inventory = player.getInventory();
  const balls = [[Items.STEEL_CANNONBALL, cannon.steel], [Items.GRANITE_CANNONBALL, cannon.granite]].filter(([, amount]) => amount > 0);
  const returns = [
    ...Cannon.KINDS[cannon.kind].parts.slice(0, cannon.stage).map((id) => new Cannon.core.Item(id, 1)),
    ...balls.map(([id, amount]) => new Cannon.core.Item(id, amount)),
  ];
  const preview = new Cannon.core.Inventory(player).setItems(inventory.getCopiedItems());
  for (const item of returns) {
    if (preview.getAddableAmount(item) < item.getAmount()) {
      player.sendMessage(MESSAGE.NO_SPACE);
      return true;
    }
    preview.add(item, false);
  }
  const wasBroken = cannon.broken;
  player.getPacketSender().sendTypedMessage(Cannon.core.ChatType.SPAM, PICKED_UP);
  Cannon.forget(cannon);
  player.setAttribute(Cannon.STATE_ATTRIBUTE, null);
  Cannon.clearVars(player, wasBroken);
  for (const item of returns) inventory.add(item, true);
  player.getPacketSender().sendSound(Data.SOUND.PICK_UP, 1, 0);
  return true;
}

/** Back on: the cannon is still up (re-attach it), or it went with the server (lost). */
function reattach({ player }) {
  const loadX = Number(player.getAttribute(Cannon.LOAD_X_ATTRIBUTE) ?? 0);
  if (loadX > 0) player.getPacketSender().sendVarbit(Data.VARBIT.LOAD_X, loadX);
  const cannon = Cannon.cannonOf(player);
  if (cannon) {
    cannon.player = player;
    Cannon.resendVars(cannon);
    return;
  }
  const saved = player.getAttribute(Cannon.STATE_ATTRIBUTE);
  if (Cannon.isKind(saved?.kind)) markLost(player, saved.kind, saved.stage ?? 4, Cannon.savedBalls(saved.steel), Cannon.savedBalls(saved.granite));
}

/** Logged out: the cannon stays up, but stops firing (nobody to fire for). */
function detach({ player }) {
  const cannon = Cannon.cannonOf(player);
  if (!cannon) return;
  if (cannon.firing) cannon.firing = false;
  cannon.player = null;
}

/**
 * Its private area closes (its Ironman left, died or logged out): it goes too, to Nulodion. An owner on the way out of the
 * world is told at the next login.
 */
function areaClosing({ area }) {
  for (const cannon of [...Cannon.cannons.values()]) {
    if (cannon.area !== area) continue;
    if (cannon.player?.isLeavingWorld()) cannon.player = null;
    lose(cannon);
  }
}

/** ::cannondecay - the next decay step for your cannon: broken, then gone (testing). */
function fastForwardDecay({ player }) {
  const cannon = Cannon.cannonOf(player);
  if (!cannon) {
    player.sendMessage("You have no cannon set up.");
    return;
  }
  cannon.age = cannon.broken ? Data.LOSE_TICKS - 1 : Data.BREAK_TICKS - 1;
  player.sendMessage(cannon.broken ? "Your cannon will be gone next tick." : "Your cannon will break next tick.");
}

module.exports = function attachDecay(api) {
  api.persistAttribute(Cannon.STATE_ATTRIBUTE);
  api.persistAttribute(Cannon.LOST_ATTRIBUTE);
  api.persistAttribute(Cannon.RECOVERED_AMMO_ATTRIBUTE);
  api.onObjectInteraction("Dwarf multicannon", { "Pick-up": pickUp });
  api.onObjectInteraction("Broken multicannon", { Repair: repair, "Pick-up": pickUp });
  api.onObjectInteraction("Cannon base", { "Pick-up": pickUp });
  api.onObjectInteraction("Cannon stand", { "Pick-up": pickUp });
  api.onObjectInteraction("Cannon barrels", { "Pick-up": pickUp });
  api.onPlayerLogin(reattach);
  api.onPlayerLogout(detach);
  api.onCustomEvent("private-area:closing", areaClosing);
  api.registerCommand("cannondecay", fastForwardDecay, api.core.PlayerRights.DEVELOPER, "Break your cannon, or make a broken one disappear");
};

Object.assign(module.exports, { tick, breakDown, lose, repair, pickUp, reattach, detach, fastForwardDecay, MESSAGE, PICKED_UP, LOST });
