/**
 * Regicide: what its units share.
 *
 * State is live's: varp 328 (`regicide_quest`) holds the stage 0-15 and varp 329 holds the quest's varbits
 * 8444-8459 (bit layout below, from the cache). The user's capture "Regicide" (rev 243.1, the quest from the
 * King's message to the end) moves varp 328 through 1-15 in order; docs/quests/regicide lists the ticks.
 *
 * Shown by these varbits (cache multinpc/multiloc): the catapult guard (regicide_tyras_lazy_guard 1114) while
 * regicide_given_rabbit is 0; the Elf Tracker (889) while varp 328 <= 12; the old camp's footprints (2004)
 * as 34960 at stages 0-5, 34961 at 6-8, hidden from 9.
 */
const PAGE = "Regicide";
const KEY = "regicide";

const VARP = 328;
const VARP_BITS = 329;

const STAGE = Object.freeze({
  NOT_STARTED: 0,
  MESSAGE: 1, // the King's message
  STARTED: 2, // "Yes." to Lathas (t211)
  SCOUTS: 3, // Essyllt's last line continued (t1112)
  IORWERTH: 4, // Iorwerth's "...tracker currently working in that area" (t1286)
  TRACKER_REFUSED: 5, // the tracker's "As I was saying..." (t1385)
  PENDANT_SHOWN: 6, // "You show the tracker the crystal pendant." (t1614)
  FOOTPRINTS: 7, // the footprints' box (t1642)
  FOREST: 8, // the tracker's "These forests aren't always as dense" (t1660)
  GUARD: 9, // the old camp guard's last hit (t1795)
  CAMP: 10, // into Tyras Camp through the forest (t1877)
  BOOK: 11, // Iorwerth gives the book (t2235)
  TYRAS: 12, // the tent burns (t4464)
  SCROLL: 13, // Iorwerth gives the scroll (t4622)
  ARIANWYN: 14, // Arianwyn opens the letter (t4770)
  COMPLETE: 15, // the king reads it (t4835)
});

/** Varp 329's fields: name -> [first bit, width] (varbits 8444-8459, cache). */
const FIELD = Object.freeze({
  KOFTIK_FOOD: [0, 1], // 8444
  DOWN_WELL: [1, 1], // 8445
  SEEN_GUARD: [2, 1], // 8446
  GIVEN_RABBIT: [3, 1], // 8447
  HAD_TAR: [4, 1], // 8448
  CHEMIST_CHAT: [5, 1], // 8449
  BOW_COUNT: [6, 3], // 8450
  SPRING_COUNT: [12, 3], // 8452
  READ_BOOK: [15, 1], // 8453
  FUSE_CHAT: [17, 1], // 8455
  BARREL_CHAT: [18, 1], // 8456
  SULPHUR_CHAT: [19, 1], // 8457
  QUICKLIME_CHAT: [20, 1], // 8458
  NAPHTHA_CHAT: [21, 1], // 8459
});

const NPC = Object.freeze({
  LATHAS: 9228, // kinglathas, shown as 9005
  KOFTIK: 3413, // caveguide7, by the Well of Voyage
  IDRIS: 3414, // regicide_good_elf1
  ESSYLLT: 3415, // regicide_evil_elf1
  MORVRAN: 3416, // regicide_evil_elf2
  IORWERTH: 638, // lord_iorwerth, shown as 8758
  TRACKER: 889, // regicide_old_camp_tracker, shown as 8761
  OLD_CAMP_GUARD: 639, // regicide_old_camp_guard (the forest fight; the tent scene's three)
  CAMP_GUARD: 3433, // regicide_tyras_camp_guard, at the camp's north gap
  TYRAS_GUARD: 3434, // regicide_tyras_guard, in the camp
  TENT_GUARD: 3436, // regicide_tyras_camp_tent_guard
  HINING: 3437, // regicide_general_hining
  QUARTERMASTER: 3438, // regicidegeneralshopkeeper
  LAZY_GUARD: 1114, // regicide_tyras_lazy_guard, by the catapult (shown as 8762)
  CHEMIST: 1146,
  ARIANWYN: 3432, // regicide_good_elf3
});

const ITEM = Object.freeze({
  BARREL: 3216, // regicide_barrel_empty
  BARREL_TAR: 3220,
  BARREL_NAPHTHA: 3221,
  MIX_SULPHUR: 3222, // regicide_barrel_naphtha_sulphar_mix
  MIX_QUICKLIME: 3223, // regicide_barrel_naphtha_quicklime_mix
  BOMB: 3218, // regicide_barrel_lid
  BOMB_FUSED: 3219, // regicide_barrel_lid_fused
  PENDANT: 3208, // regicide_crystal_pendant
  BOOK: 3230, // regicide_alchemy (Big Book of Bangs)
  SULPHUR: 3209, // regicide_sulphar
  SULPHUR_DUST: 3215,
  LIMESTONE: 3211,
  QUICKLIME: 3213,
  QUICKLIME_DUST: 3214, // pot of quicklime
  CLOTH: 3224, // regicide_cloth
  KINGS_MESSAGE: 3206,
  IORWERTHS_MESSAGE: 3207,
  RAW_RABBIT: 3226,
  COOKED_RABBIT: 3228,
  // Wiki (Roast rabbit): "Either roast rabbit or cooked rabbit is required for the quest Regicide."
  ROAST_RABBIT: 7223,
  POT: 1931,
  PESTLE: 233,
  COAL: 453,
  BALL_OF_WOOL: 1759,
  TINDERBOX: 590,
  BREAD: 2309,
  STEW: 2003,
  COINS: 995,
});

const LOC = Object.freeze({
  WELL: 4004, // regicide_voyage_temple_well1 (2008,4711,1)
  CAVE_EXIT: 4007, // regicide_voyage_temple_exit (2312,9623,0)
  FOOTPRINTS: 2004, // regicide_old_camp_footprints
  CROSS_OVER: [3937, 3938, 3939], // regicide_cross_over1-3
  CROSS_OVER_CAMP: [3999, 3998], // regicide_cross_over1/2_tyras_camp
  TENT_DOOR: 3980,
  TAR: 3975, // regicide_tar_collection
  SULPHUR: [3962, 3963, 3964], // regicide_sulphar1-3
  STILL: 4026,
  CATAPULT_LEVER: 3978, // regicide_catapult_right
  TRIPWIRE: 3921,
  WOODSPRING: 3922,
  PITFALL: [3923, 3924, 3925], // corner, mid, side
  HAND_HOLDS: 3927,
});

const SEQ = Object.freeze({
  TIGHTFIT: 1237, DOUBLE_SQUEEZE: 749, WALK_STYLE: 839, STEPOVER: 1236, PICKUP: 827, READBOOK: 1350,
  READBOOK_TURN: 3140, FURNACE: 899, GRIND: 364, LOOM: 2270, STUMBLE_BACK: 846, LONGCRAWL: 2796, BOW: 426,
  DEATH: 836, DIVE: 1115, STUMBLE: 764, GETUP: 534, REACH: 828, CATAPULT_WIND: 1239, CATAPULT_TRIGGER: 1240,
  CREATE_FIRE: 733,
});

/** Synth sounds the capture plays (gameval -> id, rev 243). */
const SOUND = Object.freeze({
  tob_transition_card: 3952, climbing_loop: 2454, forest_sidesqueeze: 1361, forest_doublesqueeze: 1348,
  forest_lowwall: 1358, jump: 2461, stumble_loop: 2493, fall_land: 2455, human_hit_2: 519, human_hit_3: 520,
  springtrap: 1368, pick2: 2582, furnace: 2725, sizzle: 2412, grind: 2608, loom_weave: 2587, catapult_winch: 1346,
  catapult_fire: 1343, barrel_incoming: 1342, bigfire: 1344, crystal_bow2: 1352, tol_homonculus_crying: 3424,
  low_pressure: 1364, mid_pressure: 1365, pressure_off: 1366, pressure_toohigh: 1367, valveturn: 1370,
  coalfill: 1347,
});

/** Live's fade_overlay (174) values for script 948: [from colour, from alpha, to colour, to alpha, cycles]. */
const FADE = Object.freeze({ TO_BLACK: [0, 255, 0, 0, 50], FROM_BLACK: [0, 0, 0, 255, 50] });
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const ATMOSPHERE_UID = (161 << 16) | 1;
const MINIMAP_STATE_VARBIT = 6719;
const BUSY_VARBIT = 12393;

const BITS_ATTRIBUTE = "quest.regicide.varp329";
/** The old plugin's catapult flag; dropped at login (the guard is back by now). */
const LEGACY_BRIBED_ATTRIBUTE = "quest.regicide.guard_bribed";

/** MovementQueue.IGNORE_CLIPPING_FLAG. */
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { taken } = require("../../world/Landing");
const createGuard = require("./Guard.Regicide");

function createCommon(api) {
  const {
    StatementDialogue, ItemStatementDialogue, TaskManager, CountdownTask, Animation, Graphic, Location, Item, HitDamage, HitMask,
  } = api.core;
  const { giveReward } = require("../QuestRuntime");

  let quest = null;
  const stage = (player) => quest?.getStage(player) ?? 0;
  /** Stages only move forward. */
  function advance(player, value) {
    if (quest && value > quest.getStage(player)) quest.setStage(player, value);
  }

  // ---- varp 329 ----------------------------------------------------------------------------
  const bits = (player) => Number(player.getAttribute(BITS_ATTRIBUTE)) | 0;
  const sendBits = (player) => player.getPacketSender().sendConfig(VARP_BITS, bits(player));
  function field(player, name) {
    const [bit, width] = FIELD[name];
    return (bits(player) >>> bit) & ((1 << width) - 1);
  }
  function setField(player, name, value) {
    const [bit, width] = FIELD[name];
    const mask = ((1 << width) - 1) << bit;
    const next = (bits(player) & ~mask) | ((Math.max(0, Math.min((1 << width) - 1, value | 0)) << bit) & mask);
    if (next === bits(player)) return;
    player.setAttribute(BITS_ATTRIBUTE, next | 0);
    sendBits(player);
  }
  const flag = (player, name) => field(player, name) === 1;
  const setFlag = (player, name, on = true) => setField(player, name, on ? 1 : 0);
  /** A 3-bit failure counter (regicide_bow_count, regicide_spring_count), held at 7. */
  const count = (player, name) => setField(player, name, Math.min(7, field(player, name) + 1));

  function login(player) {
    if (player.getAttribute(LEGACY_BRIBED_ATTRIBUTE) != null) player.setAttribute(LEGACY_BRIBED_ATTRIBUTE, null);
    // regicide_given_rabbit only holds while the guard eats (Catapult's timer); a relog finds him back.
    if (flag(player, "GIVEN_RABBIT")) setFlag(player, "GIVEN_RABBIT", false);
    sendBits(player);
  }

  // ---- inventory ---------------------------------------------------------------------------
  const inventory = (player) => player.getInventory();
  const has = (player, itemId, amount = 1) => inventory(player).getAmount(itemId) >= amount;
  const wearing = (player, id) => player.getEquipment?.()?.contains?.(id) === true;
  const banked = (player, id) => (player.getBanks?.() ?? []).some((bank) => (bank?.getAmount?.(id) ?? 0) > 0);
  /** Held, worn or banked. */
  const owns = (player, id) => has(player, id) || wearing(player, id) || banked(player, id);
  /** Every copy held, worn or banked goes (the search tab is a view, not a store); the open bank redraws. */
  function takeEverywhere(player, id) {
    while (has(player, id)) take(player, id);
    const equipment = player.getEquipment?.();
    const { Equipment, Flag } = api.core;
    const worn = equipment?.getItems?.().findIndex((item) => item?.getId() === id) ?? -1;
    if (worn >= 0) {
      equipment.set(worn, Equipment.NO_ITEM);
      equipment.refreshItems();
      api.getBonusManager?.()?.update(player);
      player.getUpdateFlag().flag(Flag.APPEARANCE);
    }
    const Bank = api.core.Bank;
    const banks = (player.getBanks?.() ?? []).filter((bank, index) => bank && index !== Bank?.BANK_SEARCH_TAB_INDEX);
    for (const bank of banks) {
      for (const item of [...bank.getItems()]) {
        if (item?.getId() !== id || !(item.getAmount() > 0)) continue;
        const amount = item.getAmount();
        bank.deleteItemContainer(new Item(id, amount), bank.getItems().indexOf(item), false, inventory(player));
        if (player.isSearchingBank?.()) Bank.removeFromBankSearch(player, new Item(id, amount), false);
      }
    }
    if (Bank?.isOpen?.(player)) {
      if (player.isSearchingBank()) player.getBank(Bank.BANK_SEARCH_TAB_INDEX).refreshItems();
      else player.getBank(player.getCurrentBankTab()).refreshItems();
    }
  }
  /** The rabbit the guard takes: cooked or roast (Wiki: Roast rabbit), whichever is held, cooked first. */
  const heldRabbit = (player) => [ITEM.COOKED_RABBIT, ITEM.ROAST_RABBIT].find((id) => has(player, id)) ?? null;
  function freeSlots(player) {
    const inv = inventory(player);
    return typeof inv.getFreeSlots === "function" ? inv.getFreeSlots() : inv.isFull() ? 0 : 28;
  }
  const give = (player, id, amount = 1) => giveReward(player, id, amount);
  const take = (player, id, amount = 1) => { inventory(player).delete(id, amount); };
  const slotOf = (player, id) => inventory(player).getItems().findIndex((item) => item?.getId() === id);
  const inSlot = (player, slot, id) => inventory(player).getItems()[slot]?.getId() === id;
  // Check identity at hand-over and before a second packet can put the same item
  // back. The first drag may have been rejected or rearranged a different container.
  const clicks = new WeakMap(), tracked = new WeakMap();
  function offer(player, id, slot = slotOf(player, id)) {
    const item = inventory(player).getItems()[slot];
    if (!item || item.getId() !== id) return null;
    const token = { id, slot, valid: () => tracked.get(item) === token
      && inventory(player).getItems()[slot] === item && item.getId() === id && item.getAmount() > 0 };
    tracked.set(item, token);
    return token;
  }
  const inputs = new Set([ITEM.BARREL, ITEM.BARREL_TAR, ITEM.LIMESTONE, ITEM.BOMB_FUSED, ITEM.COOKED_RABBIT, ITEM.ROAST_RABBIT]);
  function inventoryInput({ player, packet }) {
    if (packet.type === "inventory_move" || packet.type === "widget_drag") {
      const from = packet.from ?? packet.sourceSlot, to = packet.to ?? packet.targetSlot;
      const items = inventory(player).getItems();
      for (const item of [items[from], items[to]]) {
        const token = tracked.get(item);
        if (token && !token.valid()) tracked.delete(item);
      }
    } else if (inputs.has(packet.itemId) && ["inventory_use_on", "item_on_object", "item_on_npc"].includes(packet.type)) {
      clicks.set(player, offer(player, packet.itemId, packet.slot));
    }
  }
  api.onCustomEvent("player:input", inventoryInput);
  function clicked({ player, itemId, itemSlot, slot = itemSlot }) {
    const click = clicks.get(player);
    clicks.delete(player);
    if (!click) return offer(player, itemId, slot);
    return click.id === itemId && click.slot === slot && click.valid() ? click : null;
  }
  /** Takes the item offered from `slot`; false, and no other copy goes, when it is no longer there. */
  function takeFrom(player, slot, id) {
    if (!inSlot(player, slot, id)) return false;
    inventory(player).deleteAtSlot(slot);
    return true;
  }
  /** Swaps an item in its own slot (the capture's objs updates keep the slot). */
  function replaceInSlot(player, fromId, toId, slot = slotOf(player, fromId)) {
    const inv = inventory(player);
    if (!inSlot(player, slot, fromId)) return false;
    inv.set(slot, new Item(toId, 1));
    inv.refreshItems();
    return true;
  }

  // ---- chatbox -----------------------------------------------------------------------------
  /** The quest's chatboxes: `showBox`, `play`, `talking` and `clear` are Guard.Regicide.js's. */
  const guard = createGuard(api);
  const mesbox = (player, text, closed) => guard.showBox(player, new StatementDialogue(0, text), closed);
  const itemBox = (player, item, text, closed) => guard.showBox(player, new ItemStatementDialogue(0, item, text), closed);

  // ---- timing and effects -------------------------------------------------------------------
  /** Runs `fn` `ticks` ticks from now, unless the player has logged out by then. Returns the timer, for a caller that may stop it. */
  function later(player, ticks, fn) {
    if (ticks <= 0) return fn(player);
    const timer = new CountdownTask({ player, unit: "regicide" }, ticks, () => {
      if (player.isRegistered?.() === false) return;
      fn(player);
    });
    TaskManager.submit(timer);
    return timer;
  }
  /**
   * Whether a scene line due a few ticks on may still open: the player is alive (not mid-death or respawned) and
   * still within sight of `npc`, so a death or teleport in the wait never opens the chat at the respawn or in Varrock.
   */
  function present(player, npc, range = 15) {
    if (player.isRegistered?.() === false || taken(player) || player.getForceMovement() != null) return false;
    if (!npc || npc.isRegistered?.() === false) return false;
    const [a, b] = [player.getLocation(), npc.getLocation()];
    return a.getZ() === b.getZ() && Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY())) <= range;
  }
  /**
   * A line somebody in a scene says by themselves: `speak` as soon as nothing is open that it would take the place of,
   * `gone` once the player is no longer there. `on` is whether the scene still stands; a talk begun
   * meanwhile is in its place.
   */
  function whenClear(player, npc, { on, speak, gone }) {
    const box = guard.ownBox(player);
    if (!on() || (guard.talking(player) && !box)) return;
    if (!present(player, npc)) return gone();
    if (!box && guard.clear(player)) return speak();
    later(player, 1, () => whenClear(player, npc, { on, speak, gone }));
  }
  const anim = (mobile, id, delay = 0) => mobile.performAnimation(new Animation(id, delay));
  const gfx = (mobile, id, height = 0, delay = 0) =>
    mobile.performGraphic(height > 2 ? new Graphic(id, delay, height) : new Graphic(id, delay));
  const sound = (player, id, delay = 0, loops = 1) => player.getPacketSender().sendSoundEffect(id, loops, delay, 255);
  const message = (player, text) => player.sendMessage(text);
  const busy = (player, on) => player.getPacketSender().sendVarbit(BUSY_VARBIT, on ? 1 : 0);
  const at = ([x, y, z = 0]) => new Location(x, y, z);
  const moveTo = (player, tile) => player.moveTo(at(tile));
  function hurt(player, amount) {
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(amount, HitMask.RED)]);
  }
  /** Live's fade_overlay; `close` takes it down after `close` ticks. */
  function fade(player, values, { close } = {}) {
    const sender = player.getPacketSender();
    const mount = sender.mountSubInterface(ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args: values }] });
    if (close) later(player, close, () => sender.closeSubInterfaceMount(mount));
    return mount;
  }
  const minimap = (player, off) => player.getPacketSender().sendVarbit(MINIMAP_STATE_VARBIT, off ? 2 : 0);
  /**
   * Walks an NPC along `tiles` step by step (straight segments, as the capture's walks go). Scripted walks
   * step over what the map blocks (MovementQueue's ignore-clipping flag), so a scene never stalls on a tree.
   */
  function walkNpc(npc, ...tiles) {
    const queue = npc?.getMovementQueue?.();
    if (!queue) return;
    queue.reset?.();
    npc.setFlag?.(IGNORE_CLIPPING_FLAG, true);
    const z = npc.getLocation().getZ();
    for (const [x, y] of tiles) queue.addSteps(new Location(x, y, z));
  }
  /** An obstacle as ObstacleRunner steps (it holds the player and restores movement at the end). */
  const run = (player, steps, options = {}) => ObstacleRunner.run({ player }, steps.filter(Boolean), options);

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  return {
    PAGE, KEY, STAGE, FIELD, NPC, ITEM, LOC, SEQ, SOUND, FADE, BUSY_VARBIT,
    setQuest: (handle) => { quest = handle; },
    quest: () => quest,
    stage, advance, bits, sendBits, field, setField, flag, setFlag, count, login,
    has, wearing, owns, freeSlots, give, take, takeFrom, slotOf, inSlot, offer, clicked, takeEverywhere, replaceInSlot, heldRabbit,
    guard, mesbox, itemBox,
    later, present, whenClear, anim, gfx, sound, message, busy, at, moveTo, hurt, fade, minimap, run, questComplete, walkNpc,
  };
}

module.exports = {
  createCommon, PAGE, KEY, VARP, VARP_BITS, STAGE, FIELD, NPC, ITEM, LOC, SEQ, SOUND, FADE, BITS_ATTRIBUTE,
  LEGACY_BRIBED_ATTRIBUTE,
};
