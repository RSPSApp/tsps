"use strict";

// The Gauntlet stores carried items, including for Ultimate Ironmen (Wiki: The Gauntlet).
// A full stall holds item transfers until each snapshot's save has actually finished writing.
const Shared = require("./Shared.Gauntlet");
const { besideInventory, hold } = require("../../interface/WindowItems");
const { taken } = require("../../world/Landing");
const ESCROW_ATTRIBUTE = "gauntlet:equipment-escrow";
const LEGACY_ECHO_ATTRIBUTE = "gauntlet:echo-equipment-escrow";
const pending = new WeakMap();
const locked = new WeakSet();

function snapshot(container) {
  return container.getItems().map(item => item && item.getId() >= 0
    ? { id: item.getId(), amount: item.getAmount(), meta: Shared.core().Item.cloneMeta(item.getMeta?.()) } : null);
}

function decode(rows, count) {
  if (!Array.isArray(rows) || rows.length !== count || rows.some(row => row !== null &&
    (!row || typeof row !== "object" || !Number.isInteger(row.id) || row.id < 0 || !Shared.core().CacheDefinitions.hasItem(row.id)
      || !Number.isSafeInteger(row.amount) || row.amount <= 0 || row.amount > 2147483647
      || (row.meta != null && (typeof row.meta !== "object" || Array.isArray(row.meta)))))) return null;
  return rows.map(row => row ? new (Shared.core().Item)(row.id, row.amount, row.meta) : new (Shared.core().Item)(-1, 0));
}

function has(player) {
  return !!(pending.has(player) || player.getAttribute(ESCROW_ATTRIBUTE) || player.getAttribute(LEGACY_ECHO_ATTRIBUTE));
}

function lock(player, held) {
  const movement = player.getMovementQueue();
  movement.reset();
  movement.walkToReset?.();
  movement.setBlockMovement(held);
  if (held) { locked.add(player); player.getCombat().holdFullStall(true); }
  else { locked.delete(player); player.getCombat().releaseFullStall(); }
}

/** save() only queues a snapshot; flush(player) is the backend's durable-write/error boundary for them. */
function commit(player, done, failed) {
  try {
    const persistence = Shared.core().GameConstants.PLAYER_PERSISTENCE;
    if (!persistence?.flush) throw new Error("Gauntlet item storage requires durable player persistence");
    persistence.save(player, "gauntlet-equipment");
    const write = persistence.flush(player);
    if (write?.then) write.then(done).catch(failed);
    else done(); // Synchronous persistence implementations (the in-process fixture).
  } catch (error) { failed(error); }
}

function failed(player, error) {
  console.warn("[gauntlet] equipment save failed", player.getUsername(), error);
  player.sendMessage("Your Gauntlet items could not be saved. They remain protected; please reconnect to recover them.");
}

/**
 * The player puts their things aside for a run and, once that is saved, `enter` runs. Whoever isn't `run.coming` any more by
 * then has no run, whether the save worked or not: nothing was taken from them.
 */
function begin(run, enter) {
  const { player } = run;
  if (has(player)) throw new Error("Gauntlet equipment is already stored or recovering");
  if ([Shared.core().PlayerStatus.TRADING, Shared.core().PlayerStatus.DUELING].includes(player.getStatus?.())) {
    throw new Error("Finish trading or duelling before entering the Gauntlet");
  }
  player.closeInterruptibleInterfaces?.();
  player.getPacketSender().sendInterfaceRemoval?.();
  Shared.api().emitCustomEvent("belongings:put-aside", { player });
  // Before replacement, recovery keeps the real containers. An aborted entry must never
  // restore an older snapshot over items changed while its write was pending.
  const escrow = { version: 1, stored: false, inventory: snapshot(player.getInventory()), equipment: snapshot(player.getEquipment()) };
  lock(player, true);
  player.setAttribute(ESCROW_ATTRIBUTE, escrow);
  const state = { entering: true, cancelled: false };
  pending.set(player, state);
  commit(player, () => {
    pending.delete(player);
    // Logout already snapshots this safe escrow. Never write again from a removed old session.
    if (player.isRegistered?.() === false) { run.end("entry-failed", { fade: false, restore: false }); lock(player, false); return; }
    if (run.calledOff) return letGo(player);
    if (state.cancelled || run.stage === "ended") return recover(player);
    if (!run.coming()) return run.callOff();
    enter();
  }, error => {
    pending.delete(player);
    if (player.isRegistered?.() === false) { run.end("entry-failed", { fade: false, restore: false }); lock(player, false); return; }
    if (run.calledOff) return letGo(player);
    if (!run.coming()) return run.callOff();
    run.end("entry-failed", { fade: false });
    failed(player, error);
  });
}

/**
 * No run after all, before the kit replaced anything: what the player carries is all theirs and stays as it is, and so does
 * where they are. A death or a teleport that has them frees their movement itself.
 */
function letGo(player) {
  player.setAttribute(ESCROW_ATTRIBUTE, null);
  player.setAttribute(require("./RunState.Gauntlet").ATTR_RUN, null);
  if (!locked.delete(player)) return;
  player.getCombat().releaseFullStall();
  if (!taken(player)) player.getMovementQueue().setBlockMovement(false);
}

/** What the player came by since the save the escrow is from: all they have now that no run hands out. */
function ownSince(player) {
  const kit = require("./Items.Gauntlet").allItemIds();
  return [...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems(), ...besideInventory(player)]
    .filter(item => !kit.has(item.getId())).map(item => item.clone());
}

/**
 * Restore by replacement, never addition, so a saved recovery can be retried without duplication.
 * At a `login` the player may have been on other worlds since: what they came by there stays theirs,
 * and they are moved to the lobby only from where a run left them (`move`).
 */
function recover(player, { login = false, move = true } = {}) {
  const inFlight = pending.get(player);
  if (inFlight) { inFlight.cancelled = true; return true; }
  const key = player.getAttribute(ESCROW_ATTRIBUTE) ? ESCROW_ATTRIBUTE : LEGACY_ECHO_ATTRIBUTE;
  const escrow = player.getAttribute(key);
  if (!escrow) { if (locked.has(player)) lock(player, false); return false; }
  lock(player, true);
  const inventory = decode(escrow.inventory, player.getInventory().getItems().length);
  const equipment = decode(escrow.equipment, player.getEquipment().getItems().length);
  if (escrow.version !== 1 || !inventory || !equipment) {
    player.sendMessage("Your Gauntlet equipment recovery needs assistance. Your saved items have been preserved.");
    return true;
  }
  if (escrow.stored !== false) {
    const own = login ? ownSince(player) : [];
    // Emptied before a window closes: what it holds is the run's, and goes with the rest.
    Shared.clearItems(player);
    Shared.api().emitCustomEvent("price-checker:close", { player });
    // The same, as a save kept it beside the inventory (PlayerSave).
    player.setAttribute("inventory:window-items", null);
    player.getInventory().setItems(inventory).refreshItems();
    player.getEquipment().setItems(equipment).refreshItems();
    hold(player, own); // What has no room waits beside the inventory, until the recovery is saved.
    player.resetAttributes(); // Combat interface, bonuses and appearance must use the restored gear.
    lock(player, true); // resetAttributes releases movement; the recovery write is still pending.
  }
  player.setAttribute(key, null);
  player.setAttribute(require("./RunState.Gauntlet").ATTR_RUN, null);
  if (move) player.moveTo(Shared.loc(Shared.LOBBY));
  pending.set(player, { entering: false });
  const shape = () => JSON.stringify([snapshot(player.getInventory()), snapshot(player.getEquipment())]);
  let savedShape = shape();
  const finish = () => {
    // Legacy reorder packets may still rearrange slots while transfers are held. Commit the
    // new arrangement before unlocking, but never start another write from a removed session.
    if (player.isRegistered?.() !== false && shape() !== savedShape) {
      savedShape = shape();
      return commit(player, finish, saveFailed);
    }
    pending.delete(player);
    lock(player, false);
    if (login && player.isRegistered?.() !== false) Shared.api().emitCustomEvent("window-items:return", { player });
  };
  const saveFailed = error => {
    pending.delete(player);
    // The write may have succeeded before another write failed. Keep the record and the transfer lock
    // either way. What is carried now is the recovered whole, so a reconnect leaves it as it is.
    player.setAttribute(key, { ...escrow, stored: false, inventory: snapshot(player.getInventory()), equipment: snapshot(player.getEquipment()) });
    failed(player, error);
  };
  commit(player, finish, saveFailed);
  return true;
}

/** The only point at which originals may be replaced, after the durable save and entry fade. */
function replace(run) {
  const { player } = run, escrow = player.getAttribute(ESCROW_ATTRIBUTE);
  if (JSON.stringify(snapshot(player.getInventory())) !== JSON.stringify(escrow.inventory)
    || JSON.stringify(snapshot(player.getEquipment())) !== JSON.stringify(escrow.equipment)) {
    throw new Error("Carried items changed during Gauntlet entry; please try again");
  }
  escrow.stored = true;
}

/** Called only after the temporary kit and map have been installed successfully. */
function entered(run) {
  const escrow = run.player.getAttribute(ESCROW_ATTRIBUTE);
  const carried = [...escrow.inventory, ...escrow.equipment].filter(Boolean);
  Shared.api().emitCustomEvent("gauntlet:starting-kit", { player: run.player, carried });
  lock(run.player, false);
}

/**
 * A save taken during a run (an autosave, a crash, a restart) holds the player's own things and
 * levels, standing in the lobby, as recover() would leave them, instead of the run's kit with theirs
 * put aside. The save is then whole by itself, whether or not the plugin is on when it is next loaded.
 * The live player is not touched. A save from before this still holds the escrow, for recover().
 * Before the kit replaces their things (`stored` false) the save already has them, and is left as it is.
 */
function snapshotSave({ player, save }) {
  const key = player.getAttribute(ESCROW_ATTRIBUTE) ? ESCROW_ATTRIBUTE : LEGACY_ECHO_ATTRIBUTE;
  const escrow = player.getAttribute(key);
  if (!escrow || escrow.stored === false) return;
  const inventory = decode(escrow.inventory, player.getInventory().getItems().length);
  const equipment = decode(escrow.equipment, player.getEquipment().getItems().length);
  if (escrow.version !== 1 || !inventory || !equipment) return; // Kept as it is, for assistance.
  save.setInventory(inventory);
  save.setEquipment(equipment);
  // The rest is what recover()'s resetAttributes gives back.
  const { Skill, SkullType } = Shared.core();
  const skills = save.getSkills();
  for (const skill of Skill.values()) skills.level[skill.getIndex()] = player.getSkillManager().getRestingLevel(skill);
  save.setRunEnergy(100);
  save.setHasVengeance(false);
  save.setPoisonDamage(0);
  save.setVenomed(false);
  save.lastVenomDamage = undefined;
  save.setPoisonImmunityTimer(0);
  save.poisonClock = undefined;
  save.setSkullTimer(0);
  save.setSkullType(SkullType.WHITE_SKULL);
  save.setPosition(Shared.loc(Shared.LOBBY));
  const attributes = { ...(save.attributes ?? {}) };
  delete attributes[key];
  delete attributes[require("./RunState.Gauntlet").ATTR_RUN];
  save.attributes = attributes;
}

function refuseTransfer(event) {
  if (event.action === "bonus") return; // Equipment-stat reads never move an item.
  if (locked.has(event.player) || locked.has(event.target)) event.allow = false;
}
/** The Grand Exchange stays shut from the entry until the player's own things are back. */
function exchangeEntry(event) {
  if (locked.has(event.player) || has(event.player) || require("./RunState.Gauntlet").runOf(event.player)) event.allow = false;
}
/** Shops stay shut from the entry until the player's own things are back, as the Grand Exchange does. */
function shopsInRun(event) {
  if (!(locked.has(event.player) || has(event.player) || require("./RunState.Gauntlet").runOf(event.player))) return;
  event.allow = false;
  if ("message" in event) event.message = "You can't open shops here.";
}
function blockWidget(event) {
  if (locked.has(event.player)) event.handled = true;
}
function register(api) {
  api.persistAttribute(ESCROW_ATTRIBUTE, null);
  api.persistAttribute(LEGACY_ECHO_ATTRIBUTE, null);
  api.onCanBank(refuseTransfer);
  api.onCanBankItem(refuseTransfer);
  api.onCanShop(refuseTransfer);
  api.onCanShop(shopsInRun);
  api.onCustomEvent("custom-shops:can-open", shopsInRun);
  api.onCanTrade(refuseTransfer);
  api.onCanEquip(refuseTransfer);
  api.onCanUnequip(refuseTransfer);
  api.onCanUseItem(refuseTransfer);
  api.onCustomEvent("player:widget-action", blockWidget);
  api.onCustomEvent("grand-exchange:can-open", exchangeEntry);
  api.onCustomEvent("persistence:snapshot", snapshotSave);
}

function holdPlayer(player) { lock(player, true); }

module.exports = { ESCROW_ATTRIBUTE, LEGACY_ECHO_ATTRIBUTE, snapshot, decode, has, begin, letGo, replace, recover, entered, hold: holdPlayer, snapshotSave, register };
