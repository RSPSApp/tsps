"use strict";

/**
 * The way to Zulrah and back, and what a kill or a death leaves behind.
 *
 * Wiki:
 * - "Sacrificial boat" (Board, Quick-Board) at the Zul-Andra pier takes the player to the shrine;
 *   it refuses while Zul-Gwenwynig still holds their items.
 * - Zulrah's loot lands under the player, and a Zul-Andra teleport scroll (11701, Read) appears
 *   beside them; reading it returns them to Zul-Andra (2196, 3056), as the loot's Zul-andra
 *   teleport scrolls do from anywhere.
 * - Damage dealt to Zulrah is capped at 50: anything higher hits for 45-50.
 * - On a death at the shrine, the items that would be lost are held by Priestess Zul-Gwenwynig:
 *   free to reclaim before 50 kills, then 100,000 coins each time. Dying anywhere (unsafe)
 *   before reclaiming them loses them for good.
 * Near-Reality: the boat's "Return to Zulrah's shrine?" choice, the priestess's lines when she
 * holds items or has none, logging in on the shrine putting the player back at the pier, the "Leave Zulrah's shrine?" choice on the scroll, where beside the
 * player the scroll lands, and the scroll-reading animation and graphic.
 */

const Shared = require("./Shared.Zulrah");
const Access = require("./Access.Zulrah");
const CombatAchievements = require("./CombatAchievements.Zulrah");
const Fight = require("./Fight.Zulrah");
const { MeleeSnakeling, MagicSnakeling } = require("./Hazards.Zulrah");
const { takeLost, UNSAFE_DEATH_EVENT } = require("../../world/gravestones/Extras.Gravestones");
const { sendBossKillCount } = require("../../interface/BossKillCount.plugin");
const { isPouch } = require("../../items/runepouch/Common.RunePouch");
const { examineItem } = require("../../../src/main/typescript/elvarg/game/content/ExaminePrice");

const DAMAGE_CAP = 50;
/**
 * rsprox 1161/3276/1157 (24 kills): "Fight duration" reads 3 ticks less than Zulrah's rise to its
 * death animation, and this hook runs 6 ticks after that animation starts (its death ticks).
 */
const KILL_TIMER_LAG_TICKS = 3 + 6;
const ZUL_ANDRA_SCROLL = "Zul-andra teleport";
const BOSS_NAME = "Zulrah";
const HALBERD_REACH = 2;
const CAPPED_DAMAGE = [45, 50];
const FREE_RETRIEVALS = 50;
const RETRIEVAL_FEE = 100000;
const COINS = 995;
const OWNER = "zulrah";
const RETRIEVAL_INVENTORY = 525;
const RETRIEVAL_SLOTS = 120;
const RETRIEVAL_IF1 = { unpaid: 5, paid: 6, empty: -1 };
const RETRIEVAL_PAID_SCRIPT = 3478;
const RETRIEVAL_MODAL_SCRIPT = 2524;
const RETRIEVAL_MODAL = 0;
const RETRIEVAL_TAKE_OP = 2;
const RETRIEVAL_EXAMINE_OP = 10;
const RETRIEVAL_EVENTS = (1 << 2) | (1 << 9) | (1 << 10);
const BOAT_TEXT = "The priestess rows you to Zulrah's shrine,<br>then hurriedly paddles away.";

const RETRIEVAL_COMPONENT = {};
const RETRIEVAL_VARP = {};


/** Logged in on the shrine with no fight left (it ended at logout): back by the boat. */
function returnFromShrine({ player }) {
  if (!Shared.inShrine(player.getLocation()) || Fight.fightOf(player)) return;
  player.moveTo(Shared.loc(Shared.PIER));
}

// ---------------------------------------------------------------- the boat

function heldItems(player) {
  const held = player.getAttribute(Shared.ATTR.RETRIEVAL);
  return Array.isArray(held?.items) ? held : null;
}

/** Generic read-only retrieval inventory; consumers must not inspect our saved attributes. */
function retrievalItems(request) {
  for (const [itemId, amount] of heldItems(request.player)?.items ?? []) request.items.push({itemId, amount});
}

function refusedBoarding(player) {
  if (!heldItems(player)) return false;
  Shared.npcSay(player, Shared.NPC.PRIESTESS, "I've got some stuff you left at the shrine earlier. You should get it back from me before sacrificing yourself again.");
  return true;
}

/**
 * Rowed out once the priestess's last line ("I shall now transport you to Zulrah's shrine...", or her
 * "Return to Zulrah's shrine?" Yes) has been read: the trip waits for the dialogue to close.
 */
function sailWhenRead({ player }) {
  const { Task, TaskManager } = Shared.core();
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player.getIndex(), false); }
    execute() {
      if (!player.isRegistered()) return void this.stop();
      if (player.getDialogueManager().isActive?.()) return;
      this.stop();
      if (!Access.refuseBoarding(player) && !refusedBoarding(player)) sail(player);
    }
  })());
}

function sail(player) {
  Shared.fade(player, true);
  Shared.later(player, 2, () => {
    Fight.start(player);
    Shared.fade(player, false);
    Shared.statement(player, BOAT_TEXT);
  });
}

function board({ player }) {
  if (Access.refuseBoarding(player) || refusedBoarding(player)) return true;
  Shared.options(player, "Return to Zulrah's shrine?", "Yes.", () => sail(player), "No.", () => {});
  return true;
}

function quickBoard({ player }) {
  if (Access.refuseBoarding(player) || refusedBoarding(player)) return true;
  sail(player);
  return true;
}

// ---------------------------------------------------------------- the teleport scroll

let scrollTeleport = null;

/** Reading a teleport scroll: anim 3864 and graphic 1039 (Near-Reality's, both in the cache). */
function scrollType() {
  if (scrollTeleport) return scrollTeleport;
  const { Animation, Graphic, Priority, TeleportType } = Shared.core();
  scrollTeleport = new TeleportType(3, new Animation(3864, Priority.HIGH), null, Animation.DEFAULT_RESET_ANIMATION, new Graphic(1039), null, null);
  return scrollTeleport;
}

function toZulAndra(player) {
  const { TeleportHandler } = Shared.core();
  const destination = Shared.loc(Shared.ZUL_ANDRA);
  if (!TeleportHandler.checkReqs(player, destination)) return false;
  TeleportHandler.teleport(player, destination, scrollType(), false);
  return true;
}

function readTeleport(event) {
  if (event.objectId !== Shared.OBJECT.TELEPORT) return;
  event.handled = true;
  const { player } = event;
  Shared.options(player, "Leave Zulrah's shrine?", "Yes.", () => toZulAndra(player), "No.", () => {});
}

/**
 * A Zul-andra teleport scroll read (Wiki: teleport to Zul-Andra), from the inventory or stored in
 * the Master scroll book: asked first where a warning applies (the boat at sea), spent on the yes.
 */
function readFrom(player, source) {
  const { TeleportHandler } = Shared.core();
  const destination = Shared.loc(Shared.ZUL_ANDRA);
  if (!source.has() || !TeleportHandler.checkReqs(player, destination)) return;
  TeleportHandler.confirm(player, destination, () => {
    if (!source.spend()) return;
    TeleportHandler.teleport(player, destination, scrollType(), false);
  }, 20, { item: source.item });
}

/** The Zul-andra teleport scrolls in Zulrah's loot. */
function readScroll({ player, itemId }) {
  const inventory = player.getInventory();
  readFrom(player, {
    item: itemId,
    has: () => inventory.contains(itemId),
    spend: () => inventory.contains(itemId) && (inventory.delete(itemId, 1), true),
  });
  return true;
}

/** "teleport-scroll:read": a stored Zul-andra teleport (the Master scroll book) reads like the inventory one. */
function readStoredScroll(request) {
  if (request.handled || Shared.core().ItemDefinition.forId(request.itemId)?.getName?.() !== ZUL_ANDRA_SCROLL) return;
  request.handled = true;
  readFrom(request.player, request.source);
}

/** On a free tile beside the player, north-east first; under them if none is free. */
function placeTeleport(fight) {
  const { GameObject, ObjectManager, RegionManager, Location } = Shared.core();
  const at = fight.player.getLocation();
  let tile = null;
  for (let y = at.getY() + 1; y >= at.getY() - 1 && !tile; y--) {
    for (let x = at.getX() + 1; x >= at.getX() - 1; x--) {
      if (x === at.getX() && y === at.getY()) continue;
      if ((RegionManager.getClipping(x, y, 0, fight.area) & RegionManager.BLOCKED_MASK) === 0) {
        tile = new Location(x, y, 0);
        break;
      }
    }
  }
  fight.teleport = new GameObject(Shared.OBJECT.TELEPORT, tile ?? at.clone(), 10, 0, fight.area);
  ObjectManager.register(fight.teleport, true);
}

// ---------------------------------------------------------------- the kill

function formatTicks(ticks) {
  const seconds = ticks * 0.6;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds % 60).toFixed(2).padStart(5, "0")}`;
}

function onZulrahDeath({ npc }) {
  const fight = npc?.__zulrahFight;
  if (!fight || !Shared.isZulrah(npc) || fight.stage !== "fight") return;
  const player = fight.player;
  fight.onZulrahDeath();
  const kills = (Number(player.getAttribute(Shared.ATTR.KILLS)) || 0) + 1;
  player.setAttribute(Shared.ATTR.KILLS, kills);
  const ticks = Math.max(0, fight.duration() - KILL_TIMER_LAG_TICKS);
  CombatAchievements.killed(player, fight, kills, ticks);
  const best = Number(player.getAttribute(Shared.ATTR.BEST_TIME)) || 0;
  sendBossKillCount(player, `Your Zulrah kill count is: <col=ff0000>${kills}</col>.`);
  if (!best || ticks < best) {
    player.setAttribute(Shared.ATTR.BEST_TIME, ticks);
    Shared.api().emitCustomEvent("boss:personal-best", { player, boss: BOSS_NAME, ticks });
    player.sendMessage(`Fight duration: <col=ff0000>${formatTicks(ticks)}</col> (new personal best)`);
  } else {
    player.sendMessage(`Fight duration: <col=ff0000>${formatTicks(ticks)}</col>. Personal best: ${formatTicks(best)}`);
  }
  placeTeleport(fight);
}

/** Zulrah's loot lands under the player, not in the swamp. */
function lootUnderPlayer(event) {
  const fight = event.npc?.__zulrahFight;
  if (!fight || !Shared.isZulrah(event.npc)) return;
  event.location = fight.player.getLocation().clone();
}

function capDamage({ npc, hit }) {
  if (!Shared.isZulrah(npc) || !npc.__zulrahFight) return;
  // "zulrah:damage-cap" { player, uncapped }: content may lift the cap (the leagues).
  const cap = { player: npc.__zulrahFight.player, uncapped: false };
  Shared.api().emitCustomEvent("zulrah:damage-cap", cap);
  if (cap.uncapped) return;
  let capped = false;
  for (const part of hit.getHits()) {
    if (part.getDamage() <= DAMAGE_CAP) continue;
    part.setDamage(Shared.randomInt(Math.random, ...CAPPED_DAMAGE));
    capped = true;
  }
  if (capped) hit.updateTotalDamage();
}

/** Melee reaches Zulrah only with a halberd (Wiki); its west place is otherwise in reach. */
function outOfMeleeReach(event) {
  const { CombatType } = Shared.core();
  const method = event.method;
  if (!method || method.type() !== CombatType.MELEE) return false;
  return (method.attackDistance?.(event.attacker) ?? 1) < HALBERD_REACH;
}

/** Only the fight's own player, never while Zulrah is under the swamp, melee only by halberd. */
function onlyWhenSurfaced(event) {
  const npc = event.target?.__zulrahFight ? event.target : event.attacker?.__zulrahFight ? event.attacker : null;
  if (!npc) return;
  const fight = npc.__zulrahFight;
  const other = npc === event.target ? event.attacker : event.target;
  if (other?.isPlayer?.() && other !== fight.player) {
    event.allow = false;
    return;
  }
  if (npc !== fight.zulrah || npc !== event.target) return;
  if (!fight.attackable) {
    event.allow = false;
  } else if (outOfMeleeReach(event)) {
    event.allow = false;
    event.message = "I can't reach that!";
  }
}

// ---------------------------------------------------------------- death and retrieval

/**
 * A death at the shrine: what would drop is held by Zul-Gwenwynig. A later unsafe death
 * anywhere else, before collecting, loses what she holds.
 */
/** The game cycle of each player's death whose items she is taking, so one death's items gather and a new one starts over. */
const heldDeathCycle = new WeakMap();

function holdForPriestess(event) {
  const { player } = event;
  if (!diesAtShrine(player)) {
    if (event.shouldDropItems && heldItems(player)) {
      player.setAttribute(Shared.ATTR.RETRIEVAL, null);
    }
    return;
  }
  if (!event.dropEligible) return;
  hold(player, event.item);
  event.handled = true;
}

/** What holdForPriestess never sees: untradeables (rsprox 1161 has a fire cape and a rune pouch), a looting bag's contents and the like. */
function holdTheRest(event) {
  const { player } = event;
  if (!diesAtShrine(player)) {
    // Also when nothing was carried, which holdForPriestess never hears of; a raid's wipe sends no "player:died".
    if (heldItems(player)) player.setAttribute(Shared.ATTR.RETRIEVAL, null);
    return;
  }
  const rest = takeLost(event);
  for (const item of rest) hold(player, item);
  if (rest.length > 0) inCarriedOrder(player, event);
}

/**
 * Her list as recorded: the inventory (a rune pouch in its own place), what was worn, then what came out of a looting bag
 * (rsprox 237/01161 from tick 18456; Torfinn's in 229/02785 has the pouch in its place too).
 */
function inCarriedOrder(player, { layout }) {
  if (!layout) return;
  const held = heldItems(player);
  const slots = [...layout.inventory, ...layout.equipment];
  const place = (id) => {
    const slot = slots.indexOf(id);
    if (slot < 0) return slots.length;
    slots[slot] = -1;
    return slot;
  };
  const placed = held.items.map((entry) => ({ entry, at: place(entry[0]) }));
  held.items = placed.sort((a, b) => a.at - b.at).map(({ entry }) => entry);
  player.setAttribute(Shared.ATTR.RETRIEVAL, held);
}

function diesAtShrine(player) {
  return Fight.fightOf(player) != null || Shared.inShrine(player.getLocation());
}

function hold(player, item) {
  // A new death here (Zulrah's deaths are unsafe): what she held from the last one is lost (Wiki, Zulrah: "permanently
  // lost if the player dies an unsafe death before reclaiming them"), as Nex's chest does. The items came on top of it.
  const cycle = Shared.core().World.getProcessCycle();
  const newDeath = heldDeathCycle.get(player) !== cycle;
  heldDeathCycle.set(player, cycle);
  const held = (!newDeath && heldItems(player)) || { items: [], paid: false };
  const meta = item.getMeta?.();
  held.items.push(meta ? [item.getId(), item.getAmount(), JSON.parse(JSON.stringify(meta))] : [item.getId(), item.getAmount()]);
  player.setAttribute(Shared.ATTR.RETRIEVAL, held);
}

/** Whether what she holds came from the death being handled now (its items were taken this cycle). */
function heldFromThisDeath(player) {
  return heldItems(player) != null && heldDeathCycle.get(player) === Shared.core().World.getProcessCycle();
}

/**
 * Any unsafe death that gave her nothing new loses what she held: one with nothing to drop never reaches
 * holdForPriestess, which only sees items. "player:died" reaches every observer, after the drops.
 */
function loseUnclaimed({ player, itemsLost }) {
  if (itemsLost && heldItems(player) && !heldFromThisDeath(player)) player.setAttribute(Shared.ATTR.RETRIEVAL, null);
}

function announceHeld({ player }) {
  if (!Shared.inShrine(player.getLocation()) && !Fight.fightOf(player)) return;
  if (heldFromThisDeath(player)) player.sendMessage("Priestess Zul-Gwenwynig has retrieved some of your items. You can collect them from her at the pier in Zul-Andra.");
}

/** The fee: free for the first 50 kills, then 100,000 coins once per death (Wiki). */
function payFee(player, held) {
  if (held.paid) return true;
  if (isUltimateIronman(player) || (Number(player.getAttribute(Shared.ATTR.KILLS)) || 0) < FREE_RETRIEVALS) {
    held.paid = true;
    player.setAttribute(Shared.ATTR.RETRIEVAL, held);
    if (isRetrievalOpen(player)) player.getPacketSender().sendConfig(RETRIEVAL_VARP.if1, RETRIEVAL_IF1.paid);
    return true;
  }
  const inventory = player.getInventory();
  if (inventory.getAmount(COINS) < RETRIEVAL_FEE) {
    player.sendMessage("You need 100,000 coins in your inventory to reclaim your items.");
    return false;
  }
  inventory.delete(COINS, RETRIEVAL_FEE);
  held.paid = true;
  player.setAttribute(Shared.ATTR.RETRIEVAL, held);
  if (isRetrievalOpen(player)) {
    const sender = player.getPacketSender();
    sender.sendConfig(RETRIEVAL_VARP.if1, RETRIEVAL_IF1.paid);
    sender.sendInterfaceScript(RETRIEVAL_PAID_SCRIPT, [RETRIEVAL_FEE, 0]);
  }
  return true;
}

function isUltimateIronman(player) {
  const request = { player, mode: "none" };
  Shared.api().emitCustomEvent("ironman:mode", request);
  return request.mode === "ultimate";
}

function retrievalEntries(held) {
  return held.items.map(([id, amount, meta]) => (meta ? { id, amount, meta } : { id, amount }));
}

function isRetrievalOpen(player) {
  const sender = player.getPacketSender();
  return typeof sender.isSubInterfaceOpen === "function"
    && sender.isSubInterfaceOpen(RETRIEVAL_COMPONENT.items >>> 16);
}

function canOpenRetrieval(player) {
  const sender = player.getPacketSender();
  return ["sendInventory", "sendString", "sendInterfaceScript", "sendSubInterface", "sendInterfaceFlagsRange"]
    .every((method) => typeof sender[method] === "function");
}

function retrievalSummary(entries) {
  const value = entries.reduce((sum, { id, amount }) => {
    const guide = Shared.core().ItemDefinition.forId(id).getGrandExchangeValue?.() ?? 0;
    return sum + Math.max(0, guide) * amount;
  }, 0);
  return `Stack count: <col=ffffff>${entries.length}</col><br>Guide value: <col=ffffff>${value.toLocaleString("en-GB")}</col> (approximately)`;
}

function sendRetrievalContents(player, held) {
  const entries = retrievalEntries(held);
  const sender = player.getPacketSender();
  sender.sendInventory(RETRIEVAL_INVENTORY, RETRIEVAL_SLOTS, entries);
  sender.sendString(retrievalSummary(entries), RETRIEVAL_COMPONENT.discard);
}

function openRetrieval(player, held) {
  const paid = held.paid || (Number(player.getAttribute(Shared.ATTR.KILLS)) || 0) < FREE_RETRIEVALS;
  if (paid !== held.paid) {
    held.paid = paid;
    player.setAttribute(Shared.ATTR.RETRIEVAL, held);
  }
  player.__retrievalOwner = OWNER;
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval();
  sender.sendConfig(RETRIEVAL_VARP.if2, 0);
  sender.sendConfig(RETRIEVAL_VARP.if1, paid ? RETRIEVAL_IF1.paid : RETRIEVAL_IF1.unpaid);
  sendRetrievalContents(player, held);
  sender.sendInterfaceScript(RETRIEVAL_MODAL_SCRIPT, [-1, -1]);
  sender.sendSubInterface(RETRIEVAL_COMPONENT.mainModal, RETRIEVAL_COMPONENT.items >>> 16, RETRIEVAL_MODAL);
  sender.sendInterfaceFlagsRange(RETRIEVAL_COMPONENT.items, 0, RETRIEVAL_SLOTS - 1, RETRIEVAL_EVENTS);
}

function takeRetrievalEntry(player, entry) {
  const [id, amount, meta = null] = entry;
  const { Item } = Shared.core();
  const inventory = player.getInventory();
  const item = new Item(id, amount, meta);
  const moved = Math.min(amount, inventory.getAddableAmount(item));
  if (moved <= 0) return false;
  inventory.add(new Item(id, moved, meta), false);
  entry[1] -= moved;
  return true;
}

function finishRetrieval(player, held, refreshInterface = true, warnIfRemaining = true) {
  player.getInventory().refreshItems?.();
  held.items = held.items.filter(([, amount]) => amount > 0);
  player.setAttribute(Shared.ATTR.RETRIEVAL, held.items.length > 0 ? held : null);
  if (held.items.length > 0) {
    if (warnIfRemaining) player.sendMessage("You don't have enough inventory space to collect all of your items.");
  } else if (refreshInterface) player.getPacketSender().sendConfig(RETRIEVAL_VARP.if1, RETRIEVAL_IF1.empty);
  else player.sendMessage("You collect your items from the priestess.");
  if (refreshInterface) sendRetrievalContents(player, held);
  return true;
}

function takeAllRetrieval(player, held, refreshInterface = true, entries = held.items) {
  for (const entry of entries) takeRetrievalEntry(player, entry);
  return finishRetrieval(player, held, refreshInterface);
}

function retrievalButton({ player }) {
  if (player.__retrievalOwner !== OWNER || !isRetrievalOpen(player)) return false;
  const held = heldItems(player);
  if (!held) return false;
  if (!held.paid) payFee(player, held);
  else takeAllRetrieval(player, held);
  return true;
}

function retrievalItemAction(event) {
  const { player } = event;
  if (player.__retrievalOwner !== OWNER || !isRetrievalOpen(player)) return false;
  const held = heldItems(player);
  const entry = held?.items[event.slot];
  if (!entry) return false;
  const op = event.opId ?? event.action;
  if (op === RETRIEVAL_EXAMINE_OP) {
    examineItem(player, entry[0], entry[1]);
    return true;
  }
  if (op !== RETRIEVAL_TAKE_OP) return false;
  if (!held.paid) payFee(player, held);
  else {
    takeRetrievalEntry(player, entry);
    finishRetrieval(player, held, true, entry[1] > 0);
  }
  return true;
}

/** While she holds items, she says so and hands them back (Near-Reality); else her transcript. */
function talkTo({ player, npc }) {
  if (!heldItems(player)) return Access.talkToPriestess(player, npc);
  const { DialogueChainBuilder, NpcDialogue, ActionDialogue } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, Shared.NPC.PRIESTESS, "You left some stuff at Zulrah's shrine when you left earlier."),
    new ActionDialogue(1, { execute: () => collect({ player }) }),
  ));
  return true;
}

/** Straight into an Ultimate Ironman's inventory, the rune pouch comes first (Wiki, Priestess Zul-Gwenwynig). */
function pouchFirst(entries) {
  const { Item } = Shared.core();
  const pouch = ([id]) => isPouch(new Item(id));
  return [...entries.filter(pouch), ...entries.filter((entry) => !pouch(entry))];
}

function collect({ player }) {
  const held = heldItems(player);
  if (!held) {
    Shared.npcSay(player, Shared.NPC.PRIESTESS, "I'm afraid I don't have anything for you to collect. If I had any of your items, but you died before collecting them from me, I'd lose them.");
    return true;
  }
  if (isUltimateIronman(player) || !canOpenRetrieval(player)) {
    if (!payFee(player, held)) return true;
    takeAllRetrieval(player, held, false, isUltimateIronman(player) ? pouchFirst(held.items) : held.items);
    return true;
  }
  openRetrieval(player, held);
  return true;
}

/** The collection log's "Zulrah kills" are the shrine's own count. */
function collectionLogCount(request) {
  if (request.category === "Zulrah") request.count = Number(request.player.getAttribute(Shared.ATTR.KILLS)) || 0;
}

/**
 * "group-ironman:wipe-tradeables" { player, lost(id, amount) }: a leaver who stays a ranked Group
 * Ironman loses what Priestess Zul-Gwenwynig holds that they lose (Wiki, Group Ironman Mode: "Items in an Item
 * Retrieval Service").
 */
function wipeForGroupIronman({ player, lost }) {
  const held = heldItems(player);
  if (!held || typeof lost !== "function") return;
  const left = held.items.filter(([id, amount]) => !lost(id, amount));
  if (left.length !== held.items.length) player.setAttribute(Shared.ATTR.RETRIEVAL, left.length > 0 ? { ...held, items: left } : null);
}

module.exports = function registerZulrahShrine(api) {
  Shared.bind(api);
  const { CacheDefinitions } = Shared.core();
  RETRIEVAL_COMPONENT.items = CacheDefinitions.getComponentId("gravestone_retrieval:items");
  RETRIEVAL_COMPONENT.button = CacheDefinitions.getComponentId("gravestone_retrieval:button");
  RETRIEVAL_COMPONENT.discard = CacheDefinitions.getComponentId("gravestone_retrieval:discard");
  RETRIEVAL_COMPONENT.mainModal = CacheDefinitions.getComponentId("toplevel_osrs_stretch:mainmodal");
  RETRIEVAL_VARP.if1 = CacheDefinitions.getVarpId("if1");
  RETRIEVAL_VARP.if2 = CacheDefinitions.getVarpId("if2");
  api.onCustomEvent("collection-log:category-count", collectionLogCount);
  api.onCustomEvent("item-retrieval:items", retrievalItems);
  api.onCustomEvent("group-ironman:wipe-tradeables", wipeForGroupIronman);
  for (const key of Object.values(Shared.ATTR)) api.persistAttribute(key);
  api.registerNpcCombatMethodProvider([...Shared.FORM_IDS], Fight.idleMethod(), { singleton: false });
  api.registerNpcCombatMethodProvider([Shared.NPC.SNAKELING_MELEE], MeleeSnakeling(), { singleton: false });
  api.registerNpcCombatMethodProvider([Shared.NPC.SNAKELING_MAGIC], MagicSnakeling(), { singleton: false });
  api.onCustomEvent(Access.SAIL_EVENT, sailWhenRead);
  api.onPlayerLogin(returnFromShrine);
  api.onObjectInteraction(Shared.OBJECT.BOAT, { Board: board, "Quick-Board": quickBoard });
  api.onObjectInteraction(readTeleport);
  api.onItemAction(ZUL_ANDRA_SCROLL, { Teleport: readScroll });
  api.onCustomEvent("teleport-scroll:read", readStoredScroll);
  api.onNpcInteraction("Priestess Zul-Gwenwynig", { "Talk-to": talkTo, Collect: collect });
  api.onInterfaceActionButton?.(RETRIEVAL_COMPONENT.button, retrievalButton);
  api.onInterfaceActionButton?.(RETRIEVAL_COMPONENT.items, retrievalItemAction);
  api.onNpcDeath(onZulrahDeath);
  api.onCustomEvent("npc-drops:location", lootUnderPlayer);
  api.onNpcHitModify(capDamage);
  api.onCanAttack(onlyWhenSurfaced);
  api.onPlayerDeathItemDrop(holdForPriestess);
  api.onPlayerDeathDrops(holdTheRest);
  api.onPlayerDeath(announceHeld);
  api.onCustomEvent("player:died", loseUnclaimed);
  api.onCustomEvent(UNSAFE_DEATH_EVENT, ({ player }) => player.setAttribute(Shared.ATTR.RETRIEVAL, null));
};

module.exports.board = board;
module.exports.quickBoard = quickBoard;
module.exports.collect = collect;
module.exports.talkTo = talkTo;
module.exports.returnFromShrine = returnFromShrine;
module.exports.capDamage = capDamage;
module.exports.holdForPriestess = holdForPriestess;
module.exports.loseUnclaimed = loseUnclaimed;
module.exports.onZulrahDeath = onZulrahDeath;
module.exports.lootUnderPlayer = lootUnderPlayer;
module.exports.onlyWhenSurfaced = onlyWhenSurfaced;
module.exports.readTeleport = readTeleport;
module.exports.readScroll = readScroll;
module.exports.formatTicks = formatTicks;
module.exports.retrievalItems = retrievalItems;
module.exports.wipeForGroupIronman = wipeForGroupIronman;
