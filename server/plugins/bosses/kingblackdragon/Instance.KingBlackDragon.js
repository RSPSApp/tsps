"use strict";

/**
 * The paid private King Black Dragon lair (docs/king-black-dragon.md): right-click "Private"
 * (slot 5) on `dragonkinginlever` (1816) opens the recorded prompt ("Enter a private King Black
 * Dragon lair?" / "Pay 50,000 coins." / "Cancel."), takes 50,000 coins from inventory first and
 * any remainder from the bank with the recorded spam payment line(s), pulls the lever without the
 * public lever's pull/landing lines, lands in an owned multi-combat PrivateArea with a normal
 * King Black Dragon (16-tick respawn), credits the easy Wilderness Diary task, and shows the
 * lost-items warning in chat and in a message box.
 *
 * Captured on live OSRS rev 243 (normal world, 2026-12-16):
 * https://rsprox.com/recordings/4e067f435fb347878b852d8f71da2924/ (t1358, t1433-1441, t1449, t1455-1460).
 */

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const KBD_ENTRANCE_LEVER_OBJECT_ID = 1816; // dragonkinginlever
const ENTRANCE_LEVER_TILE = [3067, 10253, 0];
const KING_BLACK_DRAGON_LAIR = [2271, 4680, 0];
const SPIDER_ROOM_LEVER_LANDING = [3067, 10254, 0];
const KBD_SPAWN = [2269, 4697, 0];

const PRIVATE_FEE = 50000;
const PRIVATE_INSIDE_ATTRIBUTE = "king-black-dragon:private-inside";
/** Wiki (King Black Dragon infobox: |respawn = 16, 9.6s). */
const PRIVATE_RESPAWN_TICKS = 16;
/** Standard 30-minute floor lifetime inside a paid boss instance (destroyed immediately on exit). */
const GROUND_ITEM_DESPAWN_TICKS = 3000;

const PROMPT_TITLE = "Enter a private King Black Dragon lair?";
const PROMPT_PAY = "Pay 50,000 coins.";
const PROMPT_CANCEL = "Cancel.";
const WARNING_MESBOX = "<col=7f0000>Any items you leave in here will be lost.</col>";
const WARNING_CHAT = "<col=ef1020>Any items you leave in here will be lost.</col>";
const WARNING_CONTINUE_TICKS = 2;

let api = null;
let core = null;
let hasOtherSession = () => false;
let InstanceArea = null;

const activeRooms = new Set();
const pendingPulls = new Map();

function alive(player) {
  return player != null && player.isRegistered?.() !== false && !player.isLoggingOut?.()
    && player.isDyingReturn?.() !== true && (player.getHitpoints?.() ?? 0) > 0;
}

function atLocation(location, tile) {
  return !!location
    && location.getX() === tile[0]
    && location.getY() === tile[1]
    && location.getZ() === tile[2];
}

function at(object, tile) {
  return atLocation(object?.getLocation?.(), tile);
}

function clearStalePull(player) {
  const pullTask = pendingPulls.get(player);
  if (pullTask && (pullTask.finished || player.getAttribute?.("agility.obstacle") !== pullTask)) {
    pendingPulls.delete(player);
  }
}

function instanceClass() {
  if (InstanceArea) return InstanceArea;
  const { PrivateArea, Boundary, Location } = core;
  InstanceArea = class KbdPrivateLair extends PrivateArea {
    constructor(owner) {
      super([new Boundary(2240, 2303, 4672, 4735, 0)]);
      this.owner = owner;
      this.isKbdInstance = true;
      this.boss = null;
    }

    getName() {
      return "King Black Dragon Lair";
    }

    isMulti() {
      return true;
    }

    groundItemDespawnDelay() {
      return GROUND_ITEM_DESPAWN_TICKS;
    }

    spawnBoss() {
      if (this.isDestroyed()) return null;
      const [x, y, z] = KBD_SPAWN;
      const npc = api.spawnNpc({ id: core.NpcIdentifiers.KING_BLACK_DRAGON, x, y, z, wanderRadius: 0 });
      if (!npc) return null;
      npc.__skipDefaultRespawn = true;
      if (!npc.isRegistered?.()) {
        api.removeNpc(npc);
        return null;
      }
      try {
        this.enter(npc);
      } catch (error) {
        try {
          if (this.hasMember(npc)) this.leave(npc, false);
        } finally {
          api.removeNpc(npc);
        }
        throw error;
      }
      this.boss = npc;
      return npc;
    }

    cleanup() {
      core.TaskManager.cancelTasks(this);
      const combat = this.owner.getCombat?.();
      if (this.boss && combat?.getTarget?.() === this.boss) combat.reset();
      if (this.boss && combat?.getAttacker?.() === this.boss) combat.setUnderAttack(null);
      if (this.boss) {
        const npc = this.boss;
        this.boss = null;
        npc.getCombat?.().reset?.();
        npc.getCombat?.().getHitQueue?.().clear?.();
        npc.getCombat?.().setUnderAttack?.(null);
        api.removeNpc(npc);
      }
    }

    postLeave(mobile, logout) {
      if (mobile.isPlayer?.()) {
        try {
          mobile.setAttribute(PRIVATE_INSIDE_ATTRIBUTE, logout === true);
          if (logout === true) mobile.setLocation?.(new Location(...SPIDER_ROOM_LEVER_LANDING));
          this.cleanup();
        } finally {
          activeRooms.delete(this);
          super.postLeave(mobile, logout);
        }
        return;
      }
      try {
        super.postLeave(mobile, logout);
      } finally {
        if (this.boss === mobile) this.boss = null;
      }
    }
  };
  return InstanceArea;
}

function inInstance(entity) {
  return entity?.getPrivateArea?.()?.isKbdInstance === true;
}

function create(owner) {
  const room = new (instanceClass())(owner);
  try {
    if (!room.spawnBoss()) throw new Error("KBD private lair spawn failed");
    activeRooms.add(room);
    return room;
  } catch (error) {
    discard(room);
    return null;
  }
}

function discard(room) {
  if (!room) return;
  activeRooms.delete(room);
  try {
    room.cleanup();
  } finally {
    room.destroy();
  }
}

function leave(player) {
  const room = player?.getPrivateArea?.();
  if (room?.isKbdInstance !== true || room.owner !== player) return false;
  room.leave(player, false);
  return true;
}

function bankEntries(player) {
  const { Bank } = core;
  const out = [];
  for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab !== Bank.BANK_SEARCH_TAB_INDEX) out.push({ tab, container: player.getBank(tab) });
  }
  return out;
}

function coinsIn(entries, coinId) {
  return entries.reduce((sum, { container }) => sum + container.getAmount(coinId), 0);
}

function snapshot(targets) {
  return targets.map(({ tab, container }) => ({
    tab,
    container,
    entries: container.getItems().map((item) => item && ({
      item,
      id: item.getId(),
      amount: item.getAmount(),
      meta: item.clone().getMeta(),
    })),
  }));
}

/**
 * Packs non-empty custom tabs contiguously and clamps currentBankTab without calling Bank.open()
 * while the bank UI is closed (Bank.refreshItems() calls Bank.reconfigureTabs(), which opens the
 * bank UI whenever currentBankTab > getTabCount() and only shifts one empty slot per pass).
 */
function syncBank(player) {
  const { Bank } = core;
  const packed = [];
  for (let k = 1; k < Bank.BANK_SEARCH_TAB_INDEX; k++) {
    const tab = player.getBank(k);
    if (!Bank.isEmpty(tab)) packed.push(tab);
  }
  for (let k = 1; k < Bank.BANK_SEARCH_TAB_INDEX; k++) {
    player.setBank(k, packed[k - 1] ?? new Bank(player));
  }
  const totalTabs = packed.length;
  if (Bank.isOpen(player)) {
    if (!player.isSearchingBank?.() && player.getCurrentBankTab() > totalTabs) {
      player.setCurrentBankTab(totalTabs);
      player.getBank(totalTabs).open();
      return;
    }
    player.getBank(player.getCurrentBankTab())?.refreshItems();
    return;
  }
  if (!player.isSearchingBank?.() && player.getCurrentBankTab() > totalTabs) {
    player.setCurrentBankTab(totalTabs);
  }
}

function restore(player, snapshots) {
  let touchedBank = false;
  let invContainer = null;
  for (const { tab, container, entries } of snapshots) {
    if (tab >= 0) {
      player.setBank(tab, container);
      touchedBank = true;
    } else {
      invContainer = container;
    }
    for (const entry of entries) {
      if (entry) entry.item.setId(entry.id).setAmount(entry.amount).setMeta(entry.meta);
    }
    container.setItems(entries.map((entry) => entry?.item ?? null));
  }
  if (invContainer) invContainer.refreshItems();
  if (touchedBank) syncBank(player);
}

function debitBank(banks, coinId, amount) {
  let left = amount;
  let firstTab = -1;
  for (const { tab, container } of banks) {
    if (left <= 0) break;
    const take = Math.min(left, container.getAmount(coinId));
    if (take > 0) {
      if (firstTab < 0) firstTab = tab;
      container.deleted(coinId, take, false);
      left -= take;
    }
  }
  return { ok: left === 0, firstTab };
}

function refund(player, { fromInv, fromBank, bankTab }) {
  const coinId = core.ItemIdentifiers.COINS;
  const addToBank = (amount) => {
    const existingTab = core.Bank.getTabForItem(player, coinId);
    const targetTab = (Number.isInteger(existingTab) && existingTab >= 0 && player.getBank(existingTab)?.contains(coinId))
      ? existingTab
      : (Number.isInteger(bankTab) && bankTab >= 0 ? bankTab : 0);
    core.Bank.withoutLimit(player, () => {
      player.getBank(targetTab)?.add(new core.Item(coinId, amount), false);
    });
    syncBank(player);
  };
  if (fromBank > 0) addToBank(fromBank);
  if (fromInv > 0) {
    const inv = player.getInventory();
    if (inv.getFreeSlots() > 0 || (inv.contains(coinId) && inv.getAmount(coinId) <= 0x7fffffff - fromInv)) {
      inv.adds(coinId, fromInv);
    } else {
      addToBank(fromInv);
    }
  }
}

function sameContext(event, position, area) {
  const { player, object } = event;
  clearStalePull(player);
  if (!alive(player) || player.getPrivateArea?.() || player.getArea() !== area) return false;
  if (hasOtherSession(player) || pendingPulls.has(player)) return false;
  if (ObstacleRunner.isBusy(player) || player.isTeleportingReturn?.()) return false;
  if (!player.getLocation().equals(position)) return false;
  if (object?.getId?.() !== KBD_ENTRANCE_LEVER_OBJECT_ID || !at(object, ENTRANCE_LEVER_TILE)) return false;
  if (core.MapObjects?.exists && !core.MapObjects.exists(object)) return false;
  return true;
}

function bankUnlocked(event, position, area) {
  const pin = {
    player: event.player,
    feature: "kbd-instance",
    resume: () => {
      const player = event.player;
      const sender = player.getPacketSender();
      if (sameContext(event, position, area)
        && player.getInterfaceId() < 0
        && sender.getChatboxGroupId() < 0
        && !player.getEnteredAmountAction()
        && !player.getEnteredSyntaxAction()
        && !player.getDialogueManager().getCurrent()) {
        promptPrivate(event, position, area);
      }
    },
  };
  api.emitCustomEvent("bank-pin:guard", pin);
  return !pin.locked && sameContext(event, position, area);
}

function later(ticks, action, key = null) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), key, false);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

/** Recorded on landing (4e067f43 t1441, t1449): red chat line + red mesbox, then clickable mesbox. */
function warn(player, room) {
  const { StatementDialogue, DialogueChainBuilder } = core;
  player.sendMessage(WARNING_CHAT);
  StatementDialogue.send(player, WARNING_MESBOX, false);
  later(WARNING_CONTINUE_TICKS, () => {
    if (player.getPrivateArea?.() !== room || !alive(player) || player.getDialogueManager().getCurrent()) return;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, WARNING_MESBOX)));
  }, room);
}

function enterOnArrival(player, paid) {
  pendingPulls.delete(player);
  if (!alive(player)) {
    player.setLocation?.(new core.Location(...SPIDER_ROOM_LEVER_LANDING));
    return;
  }
  if (player.getPrivateArea?.() || hasOtherSession(player)) {
    refund(player, paid);
    player.moveTo(new core.Location(...SPIDER_ROOM_LEVER_LANDING));
    return;
  }
  const room = create(player);
  if (!room) {
    refund(player, paid);
    player.moveTo(new core.Location(...SPIDER_ROOM_LEVER_LANDING));
    player.sendMessage("The private lair could not be opened.");
    return;
  }
  try {
    room.enter(player);
    player.moveTo(new core.Location(...KING_BLACK_DRAGON_LAIR));
    player.setAttribute(PRIVATE_INSIDE_ATTRIBUTE, true);
  } catch (error) {
    try { leave(player); }
    finally {
      try { discard(room); }
      finally {
        refund(player, paid);
        player.moveTo(new core.Location(...SPIDER_ROOM_LEVER_LANDING));
      }
    }
    player.sendMessage("The private lair could not be opened.");
    return;
  }
  api.emitCustomEvent("diary:task", { player, diary: "wilderness", task: "enter-the-king-black-dragon-s-lair" });
  warn(player, room);
}

function payPrivate(event, position, area) {
  const { player, object } = event;
  if (!sameContext(event, position, area)) return;
  const destination = new core.Location(...KING_BLACK_DRAGON_LAIR);
  if (!core.TeleportHandler.checkReqs(player, destination, Infinity)) return;

  const coinId = core.ItemIdentifiers.COINS;
  const inv = player.getInventory();
  const invBeforePin = inv.getAmount(coinId);
  if (invBeforePin < PRIVATE_FEE) {
    if (!bankUnlocked(event, position, area)) return;
    if (!core.TeleportHandler.checkReqs(player, destination, Infinity)) return;
  }

  const invCoins = inv.getAmount(coinId);
  const banks = invCoins < PRIVATE_FEE ? bankEntries(player) : [];
  const bankCoins = coinsIn(banks, coinId);
  // No capture records live's line for too few coins, so none is sent.
  if (invCoins + bankCoins < PRIVATE_FEE) return;

  const fromInv = Math.min(PRIVATE_FEE, invCoins);
  const fromBank = PRIVATE_FEE - fromInv;
  const touched = [...(fromInv > 0 ? [{ tab: -1, container: inv }] : []), ...(fromBank > 0 ? banks : [])];
  const before = snapshot(touched);
  const totalBefore = invCoins + bankCoins;

  let bankTab = -1;
  try {
    if (fromInv > 0) {
      if (inv.getAmount(coinId) < fromInv) throw new Error("KBD inventory fee debit failed");
      inv.deleted(coinId, fromInv, false);
    }
    if (fromBank > 0) {
      const result = debitBank(banks, coinId, fromBank);
      if (!result.ok) throw new Error("KBD bank fee debit failed");
      bankTab = result.firstTab;
    }
    const totalAfter = inv.getAmount(coinId) + coinsIn(banks, coinId);
    if (totalAfter !== totalBefore - PRIVATE_FEE) throw new Error("KBD fee debit total mismatch");

    api.emitCustomEvent("lever:teleport", {
      player,
      object,
      message: null,
      landed: null,
      destination,
      onArrival: () => enterOnArrival(player, { fromInv, fromBank, bankTab }),
    });
    const pullTask = player.getAttribute?.("agility.obstacle");
    if (!ObstacleRunner.isBusy(player) && player.getPrivateArea?.()?.isKbdInstance !== true) {
      throw new Error("KBD private lever pull did not start");
    }
    if (pullTask && player.getPrivateArea?.()?.isKbdInstance !== true) {
      pendingPulls.set(player, pullTask);
      const prevFinish = pullTask.onFinish;
      pullTask.onFinish = (completed) => {
        const wasPending = pendingPulls.get(player) === pullTask;
        if (wasPending) pendingPulls.delete(player);
        try {
          prevFinish?.(completed);
        } finally {
          if (wasPending && completed && player.getPrivateArea?.()?.isKbdInstance !== true) {
            player.setAttribute(PRIVATE_INSIDE_ATTRIBUTE, true);
            player.setLocation?.(new core.Location(...SPIDER_ROOM_LEVER_LANDING));
          }
        }
      };
    }
  } catch (error) {
    pendingPulls.delete(player);
    restore(player, before);
    player.sendMessage("The private lair could not be opened.");
    return;
  }

  if (fromInv > 0) inv.refreshItems();
  if (fromBank > 0) syncBank(player);

  const sender = player.getPacketSender();
  if (fromInv > 0) {
    sender.sendTypedMessage(core.ChatType.SPAM,
      `Payment has been taken from your inventory: ${fromInv.toLocaleString("en-GB")} x Coins`);
  }
  if (fromBank > 0) {
    sender.sendTypedMessage(core.ChatType.SPAM,
      `Payment has been taken from your bank: ${fromBank.toLocaleString("en-GB")} x Coins`);
  }
}

function promptPrivate(event, position, area) {
  if (!sameContext(event, position, area)) return;
  api.sendMultiChatboxPrompt(
    event.player,
    PROMPT_TITLE,
    PROMPT_PAY, () => payPrivate(event, position, area),
    PROMPT_CANCEL, () => {},
  );
}

function privateEntry(event) {
  const { player, object } = event;
  if (!object || object.getId?.() !== KBD_ENTRANCE_LEVER_OBJECT_ID || !at(object, ENTRANCE_LEVER_TILE)) return false;
  clearStalePull(player);
  if (!alive(player) || ObstacleRunner.isBusy(player) || pendingPulls.has(player) || player.getPrivateArea?.() || hasOtherSession(player)) {
    return true;
  }
  promptPrivate(event, player.getLocation().clone(), player.getArea());
  return true;
}

function onNpcDeath({ npc }) {
  const room = npc?.getPrivateArea?.();
  if (room?.isKbdInstance !== true || room.boss !== npc || room.isDestroyed()) return;
  room.boss = null;
  let respawn = PRIVATE_RESPAWN_TICKS;
  const timing = { npc, ticks: respawn };
  api.emitCustomEvent("npc:respawn-ticks", timing);
  if (Number.isFinite(timing.ticks) && timing.ticks > 0) respawn = Math.max(1, Math.trunc(timing.ticks));
  later(respawn, () => {
    if (!room.isDestroyed() && room.getPlayers().length > 0 && room.boss == null) room.spawnBoss();
  }, room);
}

function onTeleportLanded({ player }) {
  if (!player) return;
  pendingPulls.delete(player);
  leave(player);
}

function onPlayerDeath({ player }) {
  pendingPulls.delete(player);
  leave(player);
}

function onPlayerLogout({ player }) {
  const pullTask = pendingPulls.get(player);
  if (pullTask) {
    pendingPulls.delete(player);
    const active = !pullTask.finished && player.getAttribute?.("agility.obstacle") === pullTask;
    if (active) {
      const movedElsewhere = pullTask.movedElsewhere?.() === true;
      pullTask.finish?.(false);
      if (!movedElsewhere) {
        player.setAttribute(PRIVATE_INSIDE_ATTRIBUTE, true);
        player.setLocation?.(new core.Location(...SPIDER_ROOM_LEVER_LANDING));
      }
    }
  }
  leave(player);
}

function onPlayerLogin({ player }) {
  if (player.getAttribute(PRIVATE_INSIDE_ATTRIBUTE) !== true) return;
  player.setAttribute(PRIVATE_INSIDE_ATTRIBUTE, false);
  player.moveTo(new core.Location(...SPIDER_ROOM_LEVER_LANDING));
}

function onDropClaim(event) {
  const room = event.npc?.getPrivateArea?.();
  if (room?.isKbdInstance === true && room.isDestroyed()) event.handled = true;
}

/** Wiki (Instance, King Black Dragon row): grave spawns beside the Lava Maze Dungeon's lever. */
function onGraveLocation(event) {
  const room = event.player?.getPrivateArea?.();
  if (room?.isKbdInstance !== true || room.owner !== event.player) return;
  const [x, y, z] = SPIDER_ROOM_LEVER_LANDING;
  event.tile = { x, y, z };
}

function onServerShutdown() {
  for (const player of [...pendingPulls.keys()]) onPlayerLogout({ player });
  for (const room of [...activeRooms]) {
    if (room.owner) room.leave(room.owner, true);
    else discard(room);
  }
}

function init(pluginApi, { hasOtherSession: checkOtherSession } = {}) {
  api = pluginApi;
  core = pluginApi.core;
  if (checkOtherSession) hasOtherSession = checkOtherSession;
  ObstacleRunner.init(api);
  api.persistAttribute(PRIVATE_INSIDE_ATTRIBUTE, false);
  api.onObjectInteraction("Lever", { Private: privateEntry });
  api.onNpcDeath(onNpcDeath);
  api.onPlayerDeath(onPlayerDeath);
  api.onCustomEvent("player:died", onPlayerDeath);
  api.onPlayerLogout(onPlayerLogout);
  api.onPlayerLogin(onPlayerLogin);
  api.onServerShutdown(onServerShutdown);
  api.onCustomEvent("teleport:landed", onTeleportLanded);
  api.onCustomEvent("npc-drops:claim", onDropClaim);
  api.onCustomEvent("gravestones:grave-location", onGraveLocation);
}

module.exports = {
  init,
  inInstance,
  leave,
  PRIVATE_FEE,
  PRIVATE_INSIDE_ATTRIBUTE,
  PRIVATE_RESPAWN_TICKS,
  PROMPT_TITLE,
  PROMPT_PAY,
  PROMPT_CANCEL,
  WARNING_MESBOX,
  WARNING_CHAT,
  _test: {
    instanceClass,
    create,
    discard,
    privateEntry,
    onNpcDeath,
    onPlayerDeath,
    onPlayerLogout,
    onPlayerLogin,
    onGraveLocation,
    onDropClaim,
    onTeleportLanded,
    onServerShutdown,
    activeRooms,
    pendingPulls,
  },
};
