/**
 * Underground Pass: what its units share.
 *
 * State is live's: varp 161 (`upass`) holds the stage 0-11 and varp 162 (`ibanmulti`) holds the
 * progress bits, as the cache's varbits 9114-9143 lay them out. The user's capture "Underground Pass"
 * (rev 243.1, one whole run) moves varp 161 through every value in order; docs/quests/underground-pass
 * lists the ticks.
 *
 * Koftik is six NPCs (caveguide1-6, 4528/4529/4530/8977/4531/4532), each shown while its upass_koftik_*
 * varbit is 0 and hidden at 1; King Lathas (9228) shows while varbit 9016 allows it. The lair's
 * NPCs (Iban, Kardia, the soulless, the demons, the monks and the slaves) show while varp 161 <= 9.
 */
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const PlayerHitSounds = require("../../combat/PlayerHitSounds.plugin");
const { holdSceneClicks } = require("../QuestScenes");
const { taken } = require("../../world/Landing");
const createChats = require("./Chats.UndergroundPass");

const PAGE = "Underground Pass";
const KEY = "underground_pass";

const VARP = 161;
const VARP_BITS = 162;

const STAGE = Object.freeze({
  NOT_STARTED: 0,
  STARTED: 1, // Lathas's "There's only one way to find out" (capture t35)
  KOFTIK: 2, // Koftik outside: "Anyway, head on in..." (t182)
  BRIDGE: 3, // the bridge falls as the player crosses (t637)
  WELL: 4, // climbed down the well after the four orbs (t2410)
  BOULDER: 5, // the boulder is pushed into the pit (t3278)
  LAIR: 6, // through the temple doors into Iban's lair (t3858)
  NILOOF: 7, // Niloof's "She lives on the platforms above" (t4104)
  CHEST: 8, // the witch's chest searched (t4417)
  TEMPLE: 9, // the temple doors pulled open (t5709)
  DOLL: 10, // the doll thrown into the pit (t5752)
  COMPLETE: 11, // King Lathas told (t5958)
});

/** Bit positions in varp 162 (cache varbits 9114-9143). */
const BIT = Object.freeze({
  FOUND_BRIDGE: 0, // 9114 upass_found_bridge
  VENOM: 1, // 9115 venom_on_doll (Kalrag's blood)
  DOVE: 2, // 9116 dove_on_doll
  ASHES: 3, // 9117 ashes_on_doll
  SHADOW: 4, // 9118 shadow_on_doll
  ORB: [5, 6, 7, 8], // 9119-9122 caveorb_1..4 (thrown into the furnace)
  GAVECAT: 9, // 9123
  SEEN_TEMPLE: 10, // 9124
  LATHAS_MET: 11, // 9125
  CRATE_FOOD: 12, // 9126
  PALADIN_FOOD: 13, // 9127
  BADGE: [14, 15, 16], // 9128-9130 paladinbadge_1..3 (thrown into the blood well)
  READ_JOURNAL: 17, // 9131
  READ_WELL: 18, // 9132
  READ_IBAN_BOOK: 19, // 9133
  BREW_TOMB: 21, // 9134
  KOFTIK_CHAT: 22, // 9135
  CAVE_UNICORN: 23, // 9136
  DWARF_FOOD: 24, // 9137
  KOFTIK_OUTSIDE: 25, // 9138 (bits 25-26)
  KOFTIK_BRIDGE: 27, // 9139
  KOFTIK_GRID: 28, // 9140
  KOFTIK_MAZE: 29, // 9141
  KOFTIK_TEMPLE: 30, // 9142
  KOFTIK_END: 31, // 9143
});

const NPC = Object.freeze({
  KOFTIK_OUTSIDE: 4528, // caveguide1
  KOFTIK_BRIDGE: 4529, // caveguide2
  KOFTIK_GRID: 4530, // caveguide3
  KOFTIK_MAZE: 8977, // caveguide4
  KOFTIK_TEMPLE: 4531, // caveguide5 (in the lair)
  KOFTIK_END: 4532, // caveguide6
  KOFTIK_HEAD: 8976, // caveguide_vis
  LATHAS: 9228, // kinglathas (shows 9005)
  LATHAS_HEAD: 9005,
  SLAVES: [8677, 9203, 9204, 9205, 9206, 9207, 9208], // cave_slave1..7
  PALADINS: [9210, 9211, 9212], // upass_paladin1..3
  SOULMAN: 9213,
  WITCH: 9214, // Kardia
  CAT: 9215, // cavewitchcat
  KALRAG: 9216,
  OTHAINIAN: 9217,
  DOOMION: 9218,
  HOLTHION: 9219,
  MONK: 9220, // ibanmonk
  IBAN: 9221,
  BOULDER: 4543,
  NILOOF: 4551, // upassdwarf1
  KLANK: 4552, // upassdwarf2
  KAMEN: 4553, // upassdwarf3
});

const ITEM = Object.freeze({
  ORBS: [1481, 1482, 1483, 1484], // caveorb1..4
  DAMP_CLOTH: 1485,
  RAILING: 1486, // caverailing
  UNICORN_HORN: 1487, // cave_unicorn_horn
  BADGES: [1488, 1489, 1490], // paladinbadge1..3
  CAT: 1491, // cavewitchcat
  DOLL: 1492, // ibandoll
  JOURNAL: 1493, // upass_journal (the journal on the floor by the spear traps)
  OLD_JOURNAL: 1494, // Kardia's book, the history of Iban
  GAUNTLETS: 1495, // klanks_gauntlets
  AMULETS: [1497, 1498, 1499], // othainian, doomion, holthion
  DOVE: 1496, // ibans_dove (held when found without the doll)
  SHADOW: 1500, // ibansshadow (held when found without the doll)
  DWARF_BREW: 1501, // upassdwarfbrew
  ASHES: 1502, // ibans_ashes (held when found without the doll)
  STAFF: 1409, // ibanstaff
  BROKEN_STAFF: 1410, // Iban's staff (broken): Koftik's replacement (Wiki: Iban's staff, Reobtaining)
  /** Every carried form of the staff (cache: 1409, 1410, (u) 12658, (o) 33330/33333, (u) (o) 33332; no placeholders). */
  STAFF_FORMS: Object.freeze([1409, 1410, 12658, 33330, 33332, 33333]),
  STEEL_ARROW: 886,
  STEEL_UNLIT: 2534, // steel_unlitarrow
  STEEL_LIT: 2535, // steel_litarrow
  ROPE: 954,
  PLANK: 960, // woodplank
  SPADE: 952,
  BUCKET: 1925,
  TINDERBOX: 590,
  MEAT_PIE: 2327,
  SALMON: 329,
  MEAT_PIZZA: 2293,
  BREAD: 2309,
  STEW: 2003,
  ATTACK_POTION_2: 123, // 2dose1attack
  PRAYER_POTION_2: 141, // 2doseprayerrestore
  SUPER_ATTACK_3: 145, // 3dose2attack
  RESTORE_3: 127, // 3dosestatrestore
  ZAMORAK_TOP: 1035, // zamrobetop
  ZAMORAK_BOTTOM: 1033, // zamrobebottom
  COINS: 995,
});

/** Synth sounds the capture plays (gameval -> id, rev 243). */
const SOUND = Object.freeze({
  climbing_loop: 2454, stumble_loop: 2493, fall_land: 2455, human_hit_1: 518, human_hit_2: 519, human_hit_3: 520,
  human_hit_4: 521, lockeddoor: 1631, speartrap: 1394, logtrap: 2471, stunned: 2727, locked: 2402, pick2: 2582,
  furnace: 2725, door_open: 62, grate_close: 68, balancing_ledge: 2451, log_balance: 2470, squeeze_in: 2489,
  rumbling: 1678, smash_machine: 1093, wolf_death: 911, scrape: 2410, jump_no_land: 2467, chest_open: 52,
  castlewars_putout: 1446, bigfire: 1344, kilrag_death: 542, bigdoor_open: 46, firewave_hit: 163, fire_lit: 2596,
  swing_across: 2494, arrowlaunch2: 2693, upass_bridgefall: 3159, portcullis_open: 83, portcullis_close: 82, springtrap_release: 2477, pool_plop: 1658,
  equip_hands: 2236, liquid: 2401, put_down: 2739,
});

/** Live's fade_overlay (174) values for script 948: [from colour, from alpha, to colour, to alpha, cycles]. */
const FADE = Object.freeze({ TO_BLACK: [0, 255, 0, 0, 50], FROM_BLACK: [0, 0, 0, 255, 50] });
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const ATMOSPHERE_UID = (161 << 16) | 1; // toplevel overlay_atmosphere, as QuestScenes mounts it
const MINIMAP_STATE_VARBIT = 6719;
/** Live's busy: 1 while the player is held, and while a chatbox is up. Shared with the obstacles and scenes. */
const BUSY_VARBIT = 12393;
const BANK_GROUP = 12, MAKE_MENU_GROUP = 270;

const BITS_ATTRIBUTE = "quest.underground_pass.ibanmulti";
/** Saves written by the old LostCity-shaped plugin (stage 0-10 and its own bit layout) are moved once. */
const SCHEMA_ATTRIBUTE = "quest.underground_pass.schema";
const LEGACY_BITS_ATTRIBUTE = "quest.underground_pass.bits";
const SCHEMA = 1;

/**
 * Old plugin bit -> varp 162 bit (old layout: quest_upass constants, see git history). Its 11 (started),
 * 17 (Koftik insane), 22 (met Koftik) and 30 (Kamen's free food) have no live bit and are dropped.
 */
const LEGACY_BIT_MAP = new Map([
  [1, BIT.VENOM], [2, BIT.DOVE], [3, BIT.ASHES], [4, BIT.SHADOW],
  [5, 5], [6, 6], [7, 7], [8, 8],
  [9, BIT.GAVECAT], [10, BIT.READ_JOURNAL], [12, BIT.CRATE_FOOD], [13, BIT.PALADIN_FOOD],
  [14, 14], [15, 15], [16, 16], [18, BIT.CAVE_UNICORN], [19, BIT.READ_IBAN_BOOK], [20, BIT.READ_WELL],
  [21, BIT.BREW_TOMB],
]);

/**
 * The Koftik bits live holds at each stage (1 hides that Koftik). The capture sets them on the
 * stage changes (t35, t182, t503, t637, t2410, t3278, t5752, t5830, t5958); a migrated save
 * takes them from its stage.
 */
function koftikBitsFor(stage, foundBridge) {
  if (stage < STAGE.STARTED) return 0;
  let outside = 0, bridge = 1, grid = 1, maze = 1, temple = 1, end = 1;
  if (stage >= STAGE.KOFTIK) bridge = 0;
  if (foundBridge || stage >= STAGE.BRIDGE) outside = 1;
  if (stage >= STAGE.BRIDGE) grid = 0;
  if (stage >= STAGE.WELL) { maze = 0; grid = 1; }
  if (stage >= STAGE.BOULDER) { maze = 1; temple = 0; }
  if (stage >= STAGE.DOLL) { temple = 1; outside = 0; end = 1; }
  if (stage >= STAGE.COMPLETE) bridge = 1;
  return (outside << BIT.KOFTIK_OUTSIDE) | (bridge << BIT.KOFTIK_BRIDGE) | (grid << BIT.KOFTIK_GRID)
    | (maze << BIT.KOFTIK_MAZE) | (temple << BIT.KOFTIK_TEMPLE) | (end << BIT.KOFTIK_END);
}

const KOFTIK_MASK = (3 << BIT.KOFTIK_OUTSIDE) | (1 << BIT.KOFTIK_BRIDGE) | (1 << BIT.KOFTIK_GRID)
  | (1 << BIT.KOFTIK_MAZE) | (1 << BIT.KOFTIK_TEMPLE) | (1 << BIT.KOFTIK_END);

/** The old save's stage and bits, moved onto live's layout (old stages are live's minus one). */
function migrateLegacy(oldStage, oldBits) {
  const stage = oldStage > 0 ? Math.min(STAGE.COMPLETE, oldStage + 1) : 0;
  let bits = 0;
  for (const [from, to] of LEGACY_BIT_MAP) if ((oldBits >>> from) & 1) bits |= 1 << to;
  if (stage >= STAGE.BRIDGE) bits |= 1 << BIT.FOUND_BRIDGE;
  bits = (bits & ~KOFTIK_MASK) | koftikBitsFor(stage, (bits >>> BIT.FOUND_BRIDGE) & 1);
  return { stage, bits: bits | 0 };
}

/**
 * The pass's ground, [x1, x2, y1, y2, z]: the upper pass and the maze (x 2370-2500, y 9550-9730; the quest's own tiles
 * run y 9559-9725, and north of it lies the Stronghold Slayer Cave), the lower lair west of them (x 2300-2369,
 * y 9581-9950, clear of Song of the Elves' area at y 9570-9580) and Iban's lair (plane 1). The Area and the
 * Mysterious Voice both use it.
 */
const PASS_BOXES = Object.freeze([
  [2370, 2500, 9550, 9730, 0], [2300, 2369, 9581, 9950, 0], [2100, 2200, 4540, 4760, 1],
]);
/** Whether a location is in the pass (PASS_BOXES). */
function inPass(location) {
  const x = location.getX(), y = location.getY(), z = location.getZ();
  return PASS_BOXES.some(([x1, x2, y1, y2, plane]) => z === plane && x >= x1 && x <= x2 && y >= y1 && y <= y2);
}

function createCommon(api) {
  const {
    DialogueChainBuilder, StatementDialogue, ItemStatementDialogue, DoubleItemStatementDialogue, NpcDialogue,
    PlayerDialogue, ActionDialogue, Task, TaskManager, CountdownTask, Animation, Graphic, Location, Item, HitDamage, HitMask, CreationMenu,
  } = api.core;

  let quest = null;
  const stage = (player) => quest?.getStage(player) ?? 0;
  /** Stages only move forward. */
  function advance(player, value) {
    if (quest && value > quest.getStage(player)) quest.setStage(player, value);
  }

  // ---- varp 162 ----------------------------------------------------------------------------
  // Older saves can store integers as decimal digits. Never coerce an arbitrary attribute.
  function savedInt(player, key, min, max) {
    const raw = player.getAttribute(key);
    const value = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
    return Number.isInteger(value) && value >= min && value <= max ? value : null;
  }
  const savedBits = (player, key) => (savedInt(player, key, -0x80000000, 0xffffffff) ?? 0) | 0;
  const bits = (player) => savedBits(player, BITS_ATTRIBUTE);
  function sendBits(player) {
    player.getPacketSender().sendConfig(VARP_BITS, bits(player));
  }
  function writeBits(player, value) {
    player.setAttribute(BITS_ATTRIBUTE, value | 0);
    sendBits(player);
  }
  const hasBit = (player, bit) => ((bits(player) >>> bit) & 1) === 1;
  function setBit(player, bit, on = true) {
    const mask = 1 << bit;
    const next = on ? bits(player) | mask : bits(player) & ~mask;
    if (next !== bits(player)) writeBits(player, next);
  }
  /** Sets the Koftik varbits (1 hides that Koftik): `{ outside, bridge, grid, maze, temple, end }`. */
  function koftik(player, values) {
    let next = bits(player);
    const put = (bit, width, value) => {
      const mask = ((1 << width) - 1) << bit;
      next = (next & ~mask) | ((value << bit) & mask);
    };
    if (values.outside !== undefined) put(BIT.KOFTIK_OUTSIDE, 2, values.outside);
    if (values.bridge !== undefined) put(BIT.KOFTIK_BRIDGE, 1, values.bridge);
    if (values.grid !== undefined) put(BIT.KOFTIK_GRID, 1, values.grid);
    if (values.maze !== undefined) put(BIT.KOFTIK_MAZE, 1, values.maze);
    if (values.temple !== undefined) put(BIT.KOFTIK_TEMPLE, 1, values.temple);
    if (values.end !== undefined) put(BIT.KOFTIK_END, 1, values.end);
    if (next !== bits(player)) writeBits(player, next);
  }
  const orbsDestroyed = (player) => BIT.ORB.filter((bit) => hasBit(player, bit)).length;
  const badgesThrown = (player) => BIT.BADGE.filter((bit) => hasBit(player, bit)).length;
  const dollElements = (player) => [BIT.VENOM, BIT.DOVE, BIT.ASHES, BIT.SHADOW].filter((bit) => hasBit(player, bit)).length;

  /** Login: move an old save once, then publish varp 162 (varp 161 goes out with every quest's varp). */
  function login(player) {
    if (player.getAttribute(SCHEMA_ATTRIBUTE) == null || savedInt(player, SCHEMA_ATTRIBUTE, 0, SCHEMA) === 0) {
      const oldStage = quest ? quest.getStage(player) : 0;
      const oldBits = savedBits(player, LEGACY_BITS_ATTRIBUTE);
      if (oldStage > 0 || oldBits !== 0) {
        const moved = migrateLegacy(oldStage, oldBits);
        player.setAttribute(BITS_ATTRIBUTE, moved.bits);
        if (quest && moved.stage !== oldStage) quest.setStage(player, moved.stage);
      }
      player.setAttribute(LEGACY_BITS_ATTRIBUTE, null);
      player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA);
    }
    sendBits(player);
  }

  // ---- inventory ---------------------------------------------------------------------------
  const inventory = (player) => player.getInventory();
  const has = (player, itemId, amount = 1) => inventory(player).getAmount(itemId) >= amount;
  function freeSlots(player) {
    const inv = inventory(player);
    return typeof inv.getFreeSlots === "function" ? inv.getFreeSlots() : inv.isFull() ? 0 : 28;
  }
  /** The slot an action is offered from: the one clicked, else the first with the item. */
  function slotOf(player, id, clicked) {
    const items = inventory(player).getItems();
    return items[clicked]?.getId?.() === id ? clicked : items.findIndex((item) => item && item.getId() === id);
  }
  /** One of an item out of the slot it was offered from; false when it is there no more. */
  function takeFrom(player, slot, id) {
    const inv = inventory(player);
    if (inv.getItems()[slot]?.getId?.() !== id) return false;
    inv.deleteAtSlot(slot, 1);
    return true;
  }
  /** Swaps an item in its own slot. */
  function replaceInSlot(player, fromId, toId, amount, slot = slotOf(player, fromId)) {
    const inv = inventory(player);
    const items = inv.getItems();
    if (items[slot]?.getId?.() !== fromId) return false;
    inv.set(slot, new Item(toId, amount ?? items[slot].getAmount?.() ?? 1));
    inv.refreshItems();
    return true;
  }

  // ---- chatbox -----------------------------------------------------------------------------
  const chats = createChats(api);
  // A second writer can take over even when the value on the client stays the same.
  const busyWrites = new WeakMap(), mapWrites = new WeakMap(), fades = new WeakMap();
  function busy(player, on) {
    const sender = player.getPacketSender();
    if (!on && busyWrites.get(player) !== sender.getBusyWrites()) return;
    sender.sendVarbit(BUSY_VARBIT, on ? 1 : 0);
    if (on) busyWrites.set(player, sender.getBusyWrites());
    else busyWrites.delete(player);
  }
  /** Players a scene or an obstacle of the quest holds: its own end clears busy. */
  const sceneHeld = new WeakSet();
  /** Of these, those whose clicks do nothing (QuestScenes' holdSceneClicks): Escape, tabs, emotes, the run orb, items. */
  const clicksHeld = new WeakSet();
  holdSceneClicks(api, (player) => clicksHeld.has(player));
  /**
   * Busy down for a player who is let go, unless a window that is busy itself (Settings, Equipment Stats, the bank) is up:
   * that clears it as it closes. One on the way out with a teleport keeps the teleport's own until it lands.
   */
  function free(player) {
    if (player.getPacketSender().isBusyModal() || player.getInterfaceId() === BANK_GROUP) return;
    busy(player, false);
  }
  /** Players in a step of a scene or an obstacle: a box opened there leaves a window or a chatbox that is up alone. */
  const stepping = new WeakSet();
  function inStep(player, fn) {
    stepping.add(player);
    try { return fn(); } finally { stepping.delete(player); }
  }
  /** A box with no Continue, up while a scene plays. */
  const HELD = Object.freeze({});
  const heldBox = (player, text) => player.getPacketSender().withChatboxOwner(HELD, () => StatementDialogue.send(player, text, false));
  const closeHeldBox = (player) => chats.close(player, HELD);

  /**
   * One box or menu of the quest's (Chats.UndergroundPass.js). As live has them, busy goes up the tick after it opens and
   * comes down as it closes, by its Continue (rsprox.com 8034ff95 t1700-1706, t1753-1758) or by the player walking off
   * (c8df92f4 t2712-2715). `busyUp`: a scene that ends with it has busy up already. `closed` runs once with that, however
   * it closes.
   */
  function openBox(player, { busyUp = false, closed = null, menu = false } = {}) {
    const last = chats.current(player);
    if (last?.answering && last.box) busyUp = busyUp || last.busyUp; // the next box of the same exchange
    if (player.isLeavingWorld?.() || (stepping.has(player) && (chats.covered(player) || chats.foreign(player, HELD)))) {
      closed?.(player);
      if (busyUp && !sceneHeld.has(player)) free(player);
      return null;
    }
    const box = chats.begin(player, { box: true, owner: Object.freeze({}), busyUp, closed, answering: false, menu });
    box.ended = () => settle(box);
    chats.watch(box, () => {
      if (!box.busyUp) { box.busyUp = true; busy(player, true); }
    });
    return box;
  }
  /**
   * Busy down and the box's own `closed`, unless the next box, an obstacle or a scene has the player by now. A talk that takes
   * the box over (`takesOver`) keeps both up until it ends itself.
   */
  function settle(box) {
    const { player } = box, now = chats.current(player);
    if (now !== box && now?.takesOver && !now.over) {
      now.ended = () => {
        box.closed?.(player);
        if (box.busyUp && !sceneHeld.has(player)) free(player);
      };
      return;
    }
    box.closed?.(player);
    if (box.busyUp && (now === box || !now?.box || now.over) && !sceneHeld.has(player)) free(player);
  }
  /** The box's last Continue or a menu's option: runs `then`, unless the player is out of it. */
  function answerBox(box, then) {
    if (box.over) return;
    if (box.menu ? chats.menuLost(box) : chats.lost(box)) return chats.end(box);
    box.over = box.answering = true;
    try { then?.(box.player); } finally { box.answering = false; }
    settle(box);
  }
  /** A walk or a Continue ends the box on its own tick. A menu's option closes it before it is answered, so its watch looks. */
  function boxClosed({ player }) {
    const box = chats.current(player);
    if (box?.box && !box.menu && !box.over && !box.answering && player.getPacketSender().getChatboxGroupId() < 0) chats.end(box);
  }
  api.onCustomEvent("interface:closed", boxClosed);

  /**
   * Plays chatbox entries in order: `{ text }` messagebox, `{ item, text }` objectbox,
   * `{ items: [a, b], text }` objectbox_double, `{ npc, text, expression }`, `{ player: text, expression }`,
   * `{ run: (player) => {} }` a step run when the chain reaches it. `then` runs on the last Continue; `options` are
   * openBox's.
   */
  function chain(player, entries, then, options) {
    const box = openBox(player, options);
    if (!box) return null;
    const builder = new DialogueChainBuilder();
    let index = 0;
    for (const entry of entries) {
      if (entry.run) builder.add(new ActionDialogue(index++, { execute: () => entry.run(player) }));
      else if (entry.items) builder.add(new DoubleItemStatementDialogue(index++, entry.items[0], entry.items[1], entry.text));
      else if (entry.item !== undefined) builder.add(new ItemStatementDialogue(index++, entry.item, entry.text));
      else if (entry.npc !== undefined) builder.add(new NpcDialogue(index++, entry.npc, entry.text, entry.expression));
      else if (entry.player !== undefined) builder.add(new PlayerDialogue(index++, entry.player, entry.expression));
      else builder.add(new StatementDialogue(index++, entry.text));
    }
    // The closing step takes the last box down once it has run, and nothing that has come in its place.
    const manager = player.getDialogueManager();
    const last = new ActionDialogue(index, { execute: () => {
      answerBox(box, then);
      if (manager.getCurrent() !== last) return;
      player.getPacketSender().closeChatboxFor(box.owner);
      if (manager.getCurrent() === last) manager.reset();
    } });
    builder.add(last);
    manager.startDialogues(builder, box.owner);
    chats.remember(box);
    return box;
  }
  const mesbox = (player, text, then, options) => chain(player, [{ text }], then, options);
  const itemBox = (player, item, text, then, options) => chain(player, [{ item, text }], then, options);
  const doubleBox = (player, items, text, then, options) => chain(player, [{ items, text }], then, options);
  /** A titled option menu: `options` is `[[text, (player) => {}], ...]`. */
  function menu(player, title, options) {
    const box = openBox(player, { menu: true });
    if (!box) return null;
    player.getDialogueManager().reset?.();
    const pairs = [], sender = player.getPacketSender();
    for (const [text, action] of options) pairs.push(text, () => answerBox(box, action));
    sender.withChatboxOwner(box.owner, () => api.sendMultiChatboxPrompt(player, title, ...pairs));
    chats.remember(box);
    box.opens = sender.getInterruptibleInterfaceOpens();
    return box;
  }
  /**
   * A make menu: `make(amount)` on its answer, unless another window is over it by then. It is up for as long as its player is
   * still where they are now: a death, a teleport or a move takes it down.
   */
  function makeMenu(player, title, item, { onClose, ...options }, make) {
    if (player.isLeavingWorld?.()) return onClose();
    const there = here(player), sender = player.getPacketSender();
    let unchanged;
    const menu = new CreationMenu(title, [item], { execute: (_item, amount) => {
      const covered = chats.windowed(player, MAKE_MENU_GROUP, true) || sender.hasInputPrompt();
      onClose();
      if (there() && unchanged() && !covered) make(amount);
    } }, { ...options, onClose });
    sender.sendCreationMenu(menu);
    unchanged = watchWindows(player);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, menu, false); }
      execute() {
        if (player.getCreationMenu() !== menu) return this.stop();
        if (there() && unchanged() && !chats.windowed(player, MAKE_MENU_GROUP, true) && !sender.hasInputPrompt()) return;
        this.stop();
        for (const { groupId, targetUid } of sender.getOpenSubInterfaces()) if (groupId === MAKE_MENU_GROUP) sender.closeSubInterface(targetUid);
        if (player.getCreationMenu() === menu) player.setCreationMenu(null);
      }
    })());
  }
  // A replacement can open and close between ticks, including during logout.
  const cleared = new WeakMap();
  function interactionCleared({ player, reason }) {
    if (reason === "interface") cleared.set(player, {});
  }
  api.onCustomEvent("player:interaction-cleared", interactionCleared);
  // Logout cleanup can release movement before this quest is called. A later active hold still wins.
  function ownHold(player, generation) {
    const queue = player.getMovementQueue();
    return queue.getBlockMovementGeneration() === generation
      || (player.isLoggingOut() && !queue.isMovementBlocked());
  }
  function watchWindows(player, expected = 0) {
    const sender = player.getPacketSender(), opens = player.getInterfaceOpens();
    const windows = sender.getInterruptibleInterfaceOpens() + expected, mark = cleared.get(player);
    return () => mark === cleared.get(player) && opens === player.getInterfaceOpens()
      && windows === sender.getInterruptibleInterfaceOpens();
  }
  /** Whether the player is still where they are now, for an answer that comes later. */
  function here(player) {
    const serial = player.getTeleportSerial?.(), starts = player.getTeleportStarts();
    const force = player.getForceMovementGeneration?.();
    return () => !chats.away(player) && force === player.getForceMovementGeneration?.()
      && player.getTeleportStarts() === starts && player.getTeleportSerial?.() === serial;
  }
  /**
   * An amount prompt with busy up until it is answered or gone. It is over, with no answer, when its player is out of it or a
   * chatbox or a window comes over it; only its own action is dropped, so another prompt keeps its answer.
   */
  function askAmount(player, title, answer) {
    if (player.isLeavingWorld?.()) return;
    const sender = player.getPacketSender(), there = here(player);
    const covered = () => !unchanged() || sender.getChatboxGroupId() >= 0 || chats.windowed(player, -1, true);
    const action = {
      acceptsZero: true,
      execute: (amount) => { if (there() && !covered()) answer(Math.max(0, Math.trunc(Number(amount)) || 0)); },
    };
    chats.rememberAmount(action);
    player.setEnteredAmountAction(action);
    sender.sendEnterAmountPrompt(title);
    const unchanged = watchWindows(player);
    busy(player, true);
    const writes = busyWrites.get(player);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, action, false); }
      execute() {
        if (player.isRegistered?.() === false) return this.stop();
        const asking = player.getEnteredAmountAction() === action;
        if (asking && there() && !covered()) return;
        if (asking) {
          if (player.getEnteredSyntaxAction?.()) player.setEnteredAmountAction(null);
          else sender.abortInputPrompt();
        }
        this.stop();
        const chat = chats.current(player);
        if (writes === busyWrites.get(player) && !(chat?.box && !chat.over) && !sceneHeld.has(player)) free(player);
      }
    })());
  }

  // ---- timing and effects -------------------------------------------------------------------
  /**
   * A timed scene: `[[tick, fn], ...]`, ticks counted from now. It ends early, and `cut` runs once in place of the rest,
   * when the player dies, sets off on a teleport or is moved by anything but the scene itself; a logout just ends it.
   * `chat`: the owner of the box it plays under, which another chatbox or a window over it ends too.
   * `search`: it opens a box at its end, so a chatbox, a prompt or a window that is up by then ends it.
   */
  function scene(player, steps, cut, { chat = null, search = false } = {}) {
    // A transcript starts its scene just before mounting the line. Held boxes are already mounted.
    let unchanged = watchWindows(player, chat && chat === chats.current(player)?.owner ? 1 : 0);
    const mark = cleared.get(player);
    const token = holds.get(player), sender = player.getPacketSender();
    const starts = player.getTeleportStarts();
    const last = Math.max(...steps.map(([tick]) => tick));
    const force = player.getForceMovementGeneration?.(), gliding = player.getForceMovement?.() ?? null;
    let tick = 0, serial = player.getTeleportSerial?.();
    const lost = () => {
      const moving = player.getForceMovement?.() ?? null;
      return taken(player) || starts !== player.getTeleportStarts()
        || (token && holds.get(player) === token && !ownHold(player, token.generation))
        || force !== player.getForceMovementGeneration?.()
        || player.getTeleportSerial?.() !== serial || (moving !== null && moving !== gliding)
        // Only a box can be covered: Equipment Stats, opened as a trap goes off, does not call its hit off.
        || (chat !== null && (mark !== cleared.get(player) || !unchanged() || chats.foreign(player, chat) || chats.covered(player)))
        || (search && (sender.getChatboxGroupId() >= 0 || sender.hasInputPrompt() || chats.windowed(player, -1, true)));
    };
    const task = new (class extends Task {
      constructor() { super(1, { player, unit: "underground-pass:scene" }, false); }
      execute() {
        if (player.isRegistered?.() === false) return this.stop();
        if (lost()) {
          this.stop();
          cut?.(player);
          return;
        }
        if (++tick >= last) this.stop();
        inStep(player, () => { for (const [at, fn] of steps) if (at === tick) fn(player); });
        unchanged = watchWindows(player); // A step can replace its own held box.
        serial = player.getTeleportSerial?.();
      }
    })();
    TaskManager.submit(task);
    // A consumed doll must settle before a save, even after World removes the player.
    return () => {
      task.stop();
      const interrupted = lost();
      cut?.(player);
      return !interrupted;
    };
  }
  /** One step of a scene, `ticks` ticks from now. */
  function later(player, ticks, fn, cut, options) {
    if (ticks <= 0) return fn(player);
    scene(player, [[ticks, fn]], cut, options);
  }
  /** What the client was sent, taken back `ticks` ticks from now wherever the player is by then. */
  function takeBack(player, ticks, fn) {
    TaskManager.submit(new CountdownTask({ player, unit: "underground-pass" }, ticks, () => {
      if (player.isRegistered?.() !== false) fn(player);
    }));
  }
  /**
   * The pass as one Area, so its per-tick checks (the Mysterious Voice, the traps underfoot) run only for players
   * in it: PASS_BOXES. Areas run after movement, as the process hook did.
   */
  const passTicks = [];
  const aggressionRules = [];
  const attackRules = [];
  const { Area, Boundary } = api.core;
  if (Area && Boundary && typeof api.registerArea === "function") {
    class PassArea extends Area {
      /** Iban's bolts fall by the tick. */
      runsEveryTurnForBots() { return true; }

      process(actor) {
        if (!actor?.isPlayer?.()) return;
        const player = actor.getAsPlayer();
        for (const fn of passTicks) fn(player);
      }
      /** False keeps an NPC off a player (onPassAggression); null leaves the definition's own rule. */
      npcAggression(player, npc) {
        return aggressionRules.some((fn) => fn(player, npc) === false) ? false : null;
      }
      /** False refuses an attack in the pass (onPassCanAttack); null leaves it to the usual checks. */
      canAttack(attacker, target, method) {
        return attackRules.some((fn) => fn(attacker, target, method) === false) ? false : null;
      }
    }
    api.registerArea(new PassArea(PASS_BOXES.map(([x1, x2, y1, y2, z]) => new Boundary(x1, x2, y1, y2, z))));
  }
  /** Runs fn(player) each tick for every player in the pass. */
  const onPassTick = (fn) => passTicks.push(fn);
  /** fn(player, npc) returning false keeps that NPC from aggressing the player in the pass. */
  const onPassAggression = (fn) => aggressionRules.push(fn);
  /** fn(attacker, target, method) returning false refuses that attack in the pass. */
  const onPassCanAttack = (fn) => attackRules.push(fn);

  /** A world change undone on the world's clock: it runs whether or not the player is still logged in. */
  function worldLater(ticks, fn) {
    TaskManager.submit(new CountdownTask({ unit: "underground-pass:world" }, ticks, fn));
  }
  const anim = (mobile, id) => mobile.performAnimation(new Animation(id));
  // Graphic(id, delay, height) reads heights 0-2 as a Priority, so a ground-level one passes no height.
  const gfx = (mobile, id, height = 0, delay = 0) =>
    mobile.performGraphic(height > 2 ? new Graphic(id, delay, height) : new Graphic(id, delay));
  const sound = (player, id, delay = 0, loops = 1) => player.getPacketSender().sendSoundEffect(id, loops, delay, 255);
  const message = (player, text) => player.sendMessage(text);
  const moveTo = (player, [x, y, z = 0]) => player.moveTo(new Location(x, y, z));
  /** Live's fade_overlay; `close` takes it down after `close` ticks. */
  function fade(player, values, { close } = {}) {
    const sender = player.getPacketSender();
    const mount = sender.mountSubInterface(ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args: values }] });
    fades.set(player, mount);
    if (close) takeBack(player, close, () => { if (sender.getSubInterfaceAt(ATMOSPHERE_UID) === mount) sender.closeSubInterface(ATMOSPHERE_UID); });
    return mount;
  }
  /** Takes the fade down, if it is still up. */
  function closeFade(player) {
    const sender = player.getPacketSender();
    if (fades.has(player) && sender.getSubInterfaceAt(ATMOSPHERE_UID) === fades.get(player)) sender.closeSubInterface(ATMOSPHERE_UID);
  }
  /** Player -> { owner, serial }: the chatbox their fade goes with. */
  const fading = new WeakMap();
  function lookAtFade(player) {
    const sender = player.getPacketSender(), box = fading.get(player);
    if (!box) return;
    const up = sender.getChatboxGroupId() >= 0 && sender.getChatboxOwner() === box.owner;
    if (up && !taken(player) && player.getTeleportSerial?.() === box.serial) return;
    fading.delete(player);
    closeFade(player);
  }
  /**
   * The fade stays up as long as the chatbox that is up now: down as it closes, or a tick after another takes its place or the
   * player dies, teleports or is moved.
   */
  function fadeWithChat(player) {
    fading.set(player, { owner: player.getPacketSender().getChatboxOwner(), serial: player.getTeleportSerial?.() });
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, fading, false); }
      execute() {
        lookAtFade(player);
        if (!fading.has(player) || player.isRegistered?.() === false) this.stop();
      }
    })());
  }
  function fadeClosed({ player }) { lookAtFade(player); }
  api.onCustomEvent("interface:closed", fadeClosed);
  /** A scene cut short (a death, a teleport): its held box, its fade and its busy go. */
  function letGo(player) {
    closeHeldBox(player);
    closeFade(player);
    free(player);
  }

  // ---- holds -------------------------------------------------------------------------------
  /** Player -> their hold: { generation }, the movement queue's as it began. */
  const holds = new WeakMap();
  /** Live's busy while the player is held still (a jump, a scene). `clicks: false` leaves their other clicks to them. */
  function hold(player, { clicks = true, quiet = false } = {}) {
    const queue = player.getMovementQueue();
    queue.reset();
    queue.setBlockMovement(true);
    const token = { generation: queue.getBlockMovementGeneration?.() };
    holds.set(player, token);
    sceneHeld.add(player);
    if (clicks) clicksHeld.add(player);
    if (!quiet) busy(player, true);
    return token;
  }
  function release(player, token, keepBusy = false) {
    if (holds.get(player) !== token) return;
    holds.delete(player);
    sceneHeld.delete(player);
    clicksHeld.delete(player);
    // A newer hold (a teleport's) is left alone.
    const queue = player.getMovementQueue();
    if (queue.getBlockMovementGeneration?.() === token.generation) queue.setBlockMovement(false);
    if (!keepBusy) free(player);
  }
  const held = (player) => holds.has(player);
  /** Ends a hold whose scene was cut short: its held box, its fade and its busy go too. */
  const cutShort = (token) => (player) => {
    if (holds.get(player) !== token) return;
    release(player, token, true);
    letGo(player);
  };

  // ---- obstacles ---------------------------------------------------------------------------
  /**
   * An obstacle's run (ObstacleRunner), with the player's clicks held until it ends. `busyVarbit`: busy for the whole run.
   * `toBox`: its last step opens a box that takes busy over. `scene`: it plays under a held box, and ends with it when
   * another chatbox or a window comes over that. A death, a teleport from its cast on, or a forced move that is not its own
   * ends any run, and that forced move goes on; none begins during one. A server stop completes a run without its steps
   * (Agility's shutdown hook), and may be called off: what they had up goes then too.
   */
  function runObstacle(player, steps, { object, onFinish, busyVarbit = false, toBox = false, scene: underBox = false, ...options } = {}) {
    // Logout closes windows before the obstacle hook. Remember replacements even after they close.
    const unchanged = watchWindows(player), starts = player.getTeleportStarts();
    let force = player.getForceMovementGeneration?.();
    // MobileList removes the player before onLogout settles the obstacle and saves.
    const interrupted = (fastForward = false) => (player.isRegistered?.() === false && !(fastForward && player.isLoggingOut?.()))
      || taken(player) || force !== player.getForceMovementGeneration?.()
      || (underBox && (chats.foreign(player, HELD) || chats.covered(player)
        || !unchanged())) || starts !== player.getTeleportStarts();
    if (player.getForceMovement?.() || interrupted()) {
      letGo(player);
      onFinish?.(false);
      return null;
    }
    // `gliding`: the run's own forced move, its last.
    let played = false, gliding = null;
    const own = steps.filter(Boolean).flatMap((step) => {
      if (step.run) return { ...step, run: (...args) => inStep(player, () => step.run(...args)) };
      if (step.varbit?.[0] === BUSY_VARBIT) return { run: () => step.varbit[1] ? busy(player, true) : free(player) };
      if (!step.move) return step;
      // As the runner lands a move, with a look at the movement it made.
      const landing = step.ticks === 0 ? [] : [{ wait: step.ticks ?? 1 }, { tele: step.move }];
      const rememberMove = () => {
        gliding = player.getForceMovement();
        force = player.getForceMovementGeneration?.();
      };
      return [{ ...step, ticks: 0 }, { run: rememberMove }, ...landing];
    });
    own.push({ run: () => { played = true; } });
    sceneHeld.add(player);
    clicksHeld.add(player);
    if (busyVarbit || toBox) busy(player, true);
    const task = ObstacleRunner.run({ player, object }, own, { ...options, onFinish: (completed) => {
      sceneHeld.delete(player);
      clicksHeld.delete(player);
      if (!completed || !played) letGo(player);
      else if (busyVarbit) free(player);
      else if (toBox && !(chats.current(player)?.box && !chats.current(player).over)) free(player);
      onFinish?.(completed);
    } });
    // submit runs the first tick synchronously. Guard subsequent ticks and logout/shutdown
    // before the runner can land, award XP or call onFinish(true).
    function guard(action, fastForward = false) {
      return () => {
        if (task.finished) return;
        const moving = player.getForceMovement?.();
        const outside = moving && moving !== gliding;
        if (!outside && ownHold(player, task.holdGeneration)
          && !task.movedElsewhere() && !interrupted(fastForward)) return action.call(task);
        task.finish(false);
        // The runner clears forced movement on release. Give the outside task its move back.
        if (outside) player.setForceMovement(moving);
      };
    }
    task.execute = guard(task.execute);
    task.fastForward = guard(task.fastForward, true);
    return task;
  }
  /** Damage the pass deals the player, with their own hurt sound (human_hit_1-4, delay 20). */
  function hurt(player, amount) {
    if (amount <= 0 || player.getHitpoints() <= 0) return;
    const hit = new HitDamage(amount, HitMask.RED);
    if (typeof hit.onApplied === "function") hit.onApplied((dealt) => { if (dealt > 0) PlayerHitSounds.playOwnHurtSound(player); });
    player.getCombat().getHitQueue().addPendingDamage([hit]);
  }

  function minimap(player, off) {
    const sender = player.getPacketSender();
    if (!off && mapWrites.get(player) !== sender.getMinimapStateWrites()) return;
    sender.sendVarbit(MINIMAP_STATE_VARBIT, off ? 2 : 0);
    if (off) mapWrites.set(player, sender.getMinimapStateWrites());
    else mapWrites.delete(player);
  }

  /**
   * The quest's fighters spawn as their multinpc base ids (upass_paladin1-3, kalrag, the demons, ibanmonk), whose
   * definitions carry no monsters-complete stats: those are keyed on the shown ids. Without them the base ids
   * fight with a max hit of 1 and never aggress, so each base id takes its shown form's combat fields once the
   * definitions are loaded (each spawn copies them again; eight small copies). The definitions carry no
   * per-id alias to another id's stats, and NPC.setCombatOverride has no aggression, so this follows Animal
   * Magnetism's trees (Items.AnimalMagnetism.js, Object.assign on NpcDefinition.forId).
   */
  const SHOWN_FORM = new Map([
    [9210, 8987], [9211, 8988], [9212, 8989], [9216, 8993], [9217, 8994], [9218, 8995], [9219, 8996], [9220, 8997],
  ]);
  const KEEP = new Set(["id", "name", "actions", "size", "walkRadius", "respawn", "attackable"]);
  function inheritCombat() {
    const { NpcDefinition } = api.core;
    for (const [base, shown] of SHOWN_FORM) {
      const from = NpcDefinition.forId(shown);
      const to = NpcDefinition.forId(base);
      if (!from || !to) continue;
      for (const [key, value] of Object.entries(from)) if (!KEEP.has(key)) to[key] = value;
    }
  }

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  return {
    PAGE, KEY, STAGE, BIT, NPC, ITEM, SOUND, FADE,
    setQuest: (handle) => { quest = handle; },
    quest: () => quest,
    stage, advance, savedInt, bits, hasBit, setBit, koftik, sendBits, orbsDestroyed, badgesThrown, dollElements, login,
    has, freeSlots, replaceInSlot, chain, mesbox, itemBox, doubleBox, menu, heldBox, closeHeldBox,
    chats, HELD, here, makeMenu, askAmount, slotOf, takeFrom, busy, free, hurt, closeFade, fadeWithChat, letGo,
    hold, release, held, cutShort, runObstacle,
    later, scene, takeBack, worldLater, onPassTick, onPassAggression, onPassCanAttack, inPass, anim, gfx, sound, message, moveTo, fade, minimap, questComplete, inheritCombat, SHOWN_FORM,
  };
}

module.exports = {
  createCommon, PAGE, KEY, VARP, VARP_BITS, STAGE, BIT, NPC, ITEM, SOUND, FADE,
  BITS_ATTRIBUTE, SCHEMA_ATTRIBUTE, LEGACY_BITS_ATTRIBUTE, koftikBitsFor, migrateLegacy, PASS_BOXES, inPass,
};
