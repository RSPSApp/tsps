/**
 * The cell at Port Roberts, where its market guards put thieves (PortRobertsMarket.Thieving.js). Wiki:
 * https://oldschool.runescape.wiki/w/Jail_Guard_(Port_Roberts), its transcript, and /w/Cell_door_(Port_Roberts).
 *
 * The cache has the door and the guard in two forms on varbit `port_roberts_in_jail`: outside the cell the door says "Open"
 * and the guard "Talk-to", inside "Picklock" and "Bribe". A prisoner gets out by picking the lock (no lockpick needed), by
 * paying the guard 500 coins, or by teleporting. "Yes, and don't ask again." is varbit `port_roberts_jail_quick_escape`:
 * the next bribe is paid without asking.
 *
 * Whoever is in the cell is a prisoner, so nothing has to be cleared when they leave, whichever way they go.
 *
 * We found no recording of anybody in the cell on rsprox.net or rsprox.com. Ours: the lock's odds (the first try's at the
 * H.A.M. jail door, whose cell holds caught thieves too and where a lockpick helps too; the Wiki has other figures for the
 * cells of Port Sarim and Ape Atoll), its seven-tick tries that go on until it gives (that door's too), its lines and sound
 * (the Ardougne Sewers gate's, rsprox 1625), that picking it gives no experience (the Wiki's lists of locks leave it out),
 * that a bribed prisoner stands outside the door at once, and the door's "The door is locked." to anybody outside.
 */
const Common = require("./Common.Thieving");

const CELL = Object.freeze({ minX: 1883, maxX: 1885, minY: 3272, maxY: 3274, levels: [0] });
const CELL_TILE = Object.freeze([1884, 3273, 0]);
const OUTSIDE = Object.freeze([1886, 3273, 0]);
const BRIBE = 500;
/** Paid without asking from now on ("Yes, and don't ask again."). */
const QUICK_ESCAPE_ATTRIBUTE = "port-roberts:quick-escape";

const GUARD = Object.freeze({ world: "port_roberts_jail_guard", talk: "port_roberts_jail_guard_talk", bribe: "port_roberts_jail_guard_bribe" });
const VARIANT = Object.freeze({
  outside: "standard-dialogue-outside-of-the-cell",
  imprisoned: "standard-dialogue-while-imprisoned",
  poor: "standard-dialogue-without-enough-coins",
});
const PAID = "You pay the guard 500 coins and she lets you out of the cell.";
/** The coin pile on that box, by cache name (the transcript's "Coins 250"). */
const COINS_PILE = "coins_250";

const LOCK = Object.freeze({
  ticks: 7,
  animation: "human_lockedchest",
  sound: 2402,
  bare: Object.freeze([10, 252]),
  lockpick: Object.freeze([60, 300]),
  attempt: "You attempt to pick the lock.",
  failed: "You fail to pick the lock.",
  picked: "You manage to pick the lock.",
  locked: "The door is locked.",
});

/** Prisoners at the lock: the task of each one's last click on it. */
const picking = new WeakMap();

const varbit = (name) => Common.core.CacheDefinitions.getVarbitId(name);
const npcId = (name) => Common.core.CacheDefinitions.getNpcId(name);
const isGuard = (id) => Object.values(GUARD).some((name) => npcId(name) === id);

function inCell(location) {
  const x = location.getX();
  const y = location.getY();
  return location.getZ() === 0 && x >= CELL.minX && x <= CELL.maxX && y >= CELL.minY && y <= CELL.maxY;
}

const isDoor = (object) => {
  const at = object?.getLocation?.();
  return object?.getId?.() === Common.core.CacheDefinitions.getLocId("port_roberts_cell_door") && at.getX() === CELL.maxX;
};

const canPay = (player) => player.getInventory().getAmount(Common.core.ItemIdentifiers.COINS) >= BRIBE;

/** The Wiki's success chart: low at level 1 to high at 99, rounded, plus one, out of 256. */
function chartChance(level, [low, high]) {
  const value = Math.floor(low * (99 - level) / 98 + high * (level - 1) / 98 + 0.5);
  return Math.max(0, Math.min(1, (value + 1) / 256));
}

/** Being in the cell is what makes a prisoner: the door and the guard show it, at a login there too, and leaving ends it. */
const imprisoned = ({ player }) => player.getPacketSender().sendVarbit(varbit("port_roberts_in_jail"), 1);
const released = ({ player }) => player.getPacketSender().sendVarbit(varbit("port_roberts_in_jail"), 0);

function lockUp(player) {
  // The guard's line, and a trade the other player accepted under it.
  player.getPacketSender().sendInterfaceRemoval();
  player.moveTo(new Common.core.Location(...CELL_TILE));
}

// ---------------------------------------------------------------- the guard

function chooseVariant({ player, npcId: id }) {
  if (!isGuard(id)) return null;
  if (!inCell(player.getLocation())) return VARIANT.outside;
  return canPay(player) ? VARIANT.imprisoned : VARIANT.poor;
}

/** Takes the 500 coins and puts the prisoner outside; false if they are no longer in the cell or can't pay. */
function pay(player) {
  if (!inCell(player.getLocation()) || !canPay(player)) return false;
  player.getInventory().deleteNumber(Common.core.ItemIdentifiers.COINS, BRIBE);
  player.moveTo(new Common.core.Location(...OUTSIDE));
  return true;
}

function bribe({ player, npc, npcId: id }) {
  if (!isGuard(id)) return false;
  if (player.getAttribute(QUICK_ESCAPE_ATTRIBUTE) === true && pay(player)) {
    player.getDialogueManager().startDialogues(new Common.core.DialogueChainBuilder().add(
      new Common.core.ItemStatementDialogue(0, Common.core.CacheDefinitions.getObjId(COINS_PILE), PAID),
    ));
    return true;
  }
  Common.api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId: id, variant: chooseVariant({ player, npcId: id }) });
  return true;
}

function chosen({ player, npcId: id, option }) {
  if (!isGuard(id) || option !== "Yes, and don't ask again.") return;
  if (!inCell(player.getLocation()) || !canPay(player)) return;
  player.setAttribute(QUICK_ESCAPE_ATTRIBUTE, true);
  showQuickEscape(player);
}

/** "You pay the guard 500 coins and she lets you out of the cell.": the coins go and the prisoner is out as its box shows. */
function paid(action) {
  if (!isGuard(action.npcId) || action.text !== PAID) return;
  if (pay(action.player)) action.box = { items: [Common.core.CacheDefinitions.getObjId(COINS_PILE)] };
  else {
    action.handled = true;
    action.end = true;
  }
}

function showQuickEscape(player) {
  player.getPacketSender().sendVarbit(varbit("port_roberts_jail_quick_escape"), 1);
}

function login({ player }) {
  if (player.getAttribute(QUICK_ESCAPE_ATTRIBUTE) === true) showQuickEscape(player);
}

// ---------------------------------------------------------------- the door

const rattle = (player) => player.getPacketSender().sendSound(LOCK.sound, 1, 0);

function say(player) {
  rattle(player);
  player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, LOCK.attempt);
}

/** Picklock, from inside: a try every seven ticks until the lock gives or the prisoner does something else. */
function pickLock({ player, object }) {
  if (!isDoor(object)) return false;
  if (!inCell(player.getLocation())) {
    player.sendMessage(LOCK.locked);
    return true;
  }
  const from = player.getLocation().clone();
  player.setPositionToFace(new Common.core.Location(...OUTSIDE));
  say(player);
  // Keyed to the player, so walking off or another click ends it. A second click on the lock repeats the line and leaves the
  // seven ticks running, as at H.A.M.'s trapdoor (rsprox.net 3199: clicked at ticks 13131, 13134 and 13137, open at 13138).
  const last = picking.get(player);
  const task = new (class PickCellLock extends Common.core.Task {
    constructor() {
      super(1, player.getIndex(), false);
      /** The cycle the next try falls on. Another click stops the last one's task as it comes in; anything else in between starts the clock again. */
      this.due = last?.stoppedAt === Common.core.World.getProcessCycle() ? last.due : null;
    }
    execute() {
      if (!player.isRegistered() || player.busy() || !player.getLocation().equals(from)) return this.leave();
      const cycle = Common.core.World.getProcessCycle();
      if (this.due === null) {
        this.due = cycle + LOCK.ticks - 1;
        player.performAnimation(new Common.core.Animation(Common.core.CacheDefinitions.getSeqId(LOCK.animation)));
        rattle(player);
      }
      if (this.due > cycle) return;
      this.due = null;
      const inventory = player.getInventory();
      const lockpick = inventory.contains(Common.core.ItemIdentifiers.LOCKPICK) || inventory.contains(Common.core.ItemIdentifiers.HAIR_CLIP);
      const level = player.getSkillManager().getCurrentLevel(Common.core.Skill.THIEVING);
      const roll = { player, success: Math.random() < chartChance(level, lockpick ? LOCK.lockpick : LOCK.bare) };
      Common.api.emitCustomEvent("thieving:roll", roll);
      if (!roll.success) {
        player.sendMessage(LOCK.failed);
        return say(player);
      }
      this.leave();
      player.performAnimation(new Common.core.Animation(-1));
      player.sendMessage(LOCK.picked);
      Common.api.emitCustomEvent("door:open", { player, object, handled: false });
    }
    stop() {
      this.stoppedAt = Common.core.World.getProcessCycle();
      super.stop();
    }
    /** Over for good: the next click starts a new try. */
    leave() {
      picking.delete(player);
      this.stop();
    }
  })();
  picking.set(player, task);
  Common.core.TaskManager.submit(task);
  return true;
}

/** `player:interaction-cleared` and `player:emote`: eating, dropping, wielding, an attack or an emote ends the picking. */
function interrupt({ player }) {
  picking.get(player)?.leave();
}

/** `door:toggle`: Open is only shown outside the cell, and the door is locked. */
function openDoor(event) {
  if (event.handled || !isDoor(event.object) || inCell(event.player.getLocation())) return;
  event.handled = true;
  event.player.setPositionToFace(event.object.getLocation());
  event.player.sendMessage(LOCK.locked);
}

module.exports = function attach(api) {
  api.persistAttribute(QUICK_ESCAPE_ATTRIBUTE, false);
  api.onZoneEnter(CELL, imprisoned);
  api.onZoneExit(CELL, released);
  api.onNpcDialogueVariant(chooseVariant);
  api.onCustomEvent("npc-dialogue:choice", chosen);
  api.onCustomEvent("npc-dialogue:action", paid);
  api.onNpcInteraction("Jail Guard", { Bribe: bribe });
  api.onObjectInteraction("Cell door", { Picklock: pickLock });
  api.onCustomEvent("door:toggle", openDoor);
  api.onCustomEvent("player:interaction-cleared", interrupt);
  api.onCustomEvent("player:emote", interrupt);
  api.onPlayerLogin(login);
};
module.exports.lockUp = lockUp;
module.exports._test = { CELL, CELL_TILE, OUTSIDE, BRIBE, LOCK, PAID, QUICK_ESCAPE_ATTRIBUTE, chartChance, inCell };
