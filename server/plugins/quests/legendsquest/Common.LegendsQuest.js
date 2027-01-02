/**
 * Legends' Quest: what its units share.
 *
 * State is live's: varp 139 (`legendsquest`) holds the stage. The user's capture "Legends' Quest"
 * (rev 243, one whole run, local recording 1003238) moves it 0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13,
 * 14, 15, 16, 17, 18, 19, 20, 22, 25, 30, 32, 35, 40, 45, 50, 55, 60, 65, 70, 75;
 * docs/quests/legends-quest lists the tick and the click behind each.
 *
 * The sub-state the varp does not hold (map sections, runes in the wall, gems on the rocks, crystal
 * pieces in the furnace, the rope on the winch, the bravery potion drunk) is kept in the attributes
 * below, under the keys the older plugin saved, so saves carry over.
 */
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const createTalks = require("./Talk.LegendsQuest");

const PAGE = "Legends' Quest";
const KEY = "legends_quest";
const VARP = 139;

const STAGE = Object.freeze({
  NOT_STARTED: 0,
  STARTED: 1, // Radimus's notes box continued (t238)
  MAPPED: 2, // "Well done! You have finished mapping..." continued (t645)
  BULLROARER: 3, // the forester's hand-over box continued (t1018)
  MET_GUJUO: 4, // "Gujuo approaches." (t1289)
  AGREED: 5, // "They mark the secret entrance to the caves..." continued (t1393)
  FOUND_CAVE: 6, // "...at first." at the mossy rocks (t1473)
  MET_UNGADULU: 7, // Ungadulu's first line across the flames continued (t1571)
  VESSEL: 8, // Gujuo's "The water contains special properties..." continued (t1793)
  SACRED_WATER: 10, // reed on the pool with the blessed bowl (t3251)
  BOOK_USED: 11, // Book of Binding on Ungadulu (t3387)
  DEMON_FIRE: 12, // Nezikchened beaten in the octagram (t3583)
  GERMINATED: 13, // the seeds in the bowl (t3716)
  POOL_DRIED: 14, // reed on the dried pool (t3792)
  SOURCE: 15, // Gujuo's first answer about the source continued (t3835)
  LOWER_CAVES: 16, // landed below the winch (t4803)
  HEART_CRYSTAL: 17, // the three pieces fused (t5373)
  RECESS: 18, // glowing crystal in the recess (t5416)
  ECHNED: 19, // "The shapeless form slowly floats towards you." (t5446)
  DAGGER: 20, // Echned's dagger taken (t5541)
  DEMON_SPRING: 22, // Nezikchened beaten at the spring (t7110)
  SOURCE_WATER: 25, // the bowl filled at the source (t7193)
  TOTEM: 30, // the Yommi totem lifted (t7922)
  DEMON_TOTEM: 32, // the corrupted pole's box continued, Nezikchened summoned (t8014)
  DEMON_FINAL: 35, // the final blow (t8136)
  REPLACED: 40, // the pole replaced (t8159)
  GILDED: 45, // Gujuo's gilded totem (t8174)
  RETURNED: 50, // Radimus takes the totem and the map (t8299)
  TRAINED_1: 55, // each of four training claims (t8363, t8377, t8388, t8398)
  TRAINED_2: 60,
  TRAINED_3: 65,
  TRAINED_4: 70,
  COMPLETE: 75, // Radimus's "Right, that's all the training I can offer you..." continued (t8401)
});

const NPC = Object.freeze({
  GUARD_1: 3951, // legends_guild_guard1
  GUARD_2: 3952, // legends_guild_guard2
  RADIMUS: 3953, // radimus_erkle: the multinpc both spawns are (shows 10712 below varp 50, 10713 from it)
  RADIMUS_HUT: 10712, // radimus_erkle_hut
  RADIMUS_GUILD: 10713, // radimus_erkle_guild
  FORESTER_M: 3954, // jungleforester_m
  FORESTER_F: 3955, // jungleforester_f
  GUJUO: 3956,
  UNGADULU: 3957, // ungadulu_good
  UNGADULU_POSSESSED: 3958, // ungadulu_bad
  NEZIKCHENED: 3962,
  VIYELDI: 3963,
  SAN_TOJALON: 3964,
  IRVIG_SENAY: 3965,
  RANALPH_DEVERE: 3966,
  BOULDER: 3967, // boulder_legends
  ECHNED_ZEKIN: 3968,
  DEATH_WING: 509,
});

const ITEM = Object.freeze({
  RADIMUS_NOTES: 714, // thkaramjamap
  RADIMUS_NOTES_COMPLETE: 715, // thkaramjamapcomp
  BULLROARER: 716,
  SCRAWLED_NOTE: 717,
  SCRIBBLED_NOTE: 718,
  SCRUMPLED_NOTE: 719,
  SKETCH: 720, // goldbowlpic
  GOLD_BOWL: 721, // goldbowl_empty
  BLESSED_BOWL: 722, // goldbowlbless_empty
  BOWL_WATER: 723, // gold bowl, plain water
  BOWL_PURE: 724, // gold bowl, pure water
  BLESSED_BOWL_WATER: 725, // blessed bowl, plain water
  BLESSED_BOWL_PURE: 726, // goldbowlbless_pure
  HOLLOW_REED: 727, // reed_hollow
  SOGGY_REED: 728,
  SHAMANS_TOME: 729,
  BINDING_BOOK: 730, // book_of_binding
  ENCHANTED_VIAL: 731,
  HOLY_WATER: 732,
  YOMMI_SEEDS: 735, // yommiseeds
  YOMMI_SEEDS_GERMINATED: 736, // yommiseeds_germ
  SNAKEWEED_MIXTURE: 737,
  ARDRIGAL_MIXTURE: 738, // ardrigal_sol
  BRAVERY_POTION: 739, // bravery_pot
  BLUE_HAT: 740, // viyeldihat
  CHUNK_OF_CRYSTAL: 741, // heartcrystal_sectiona (San Tojalon)
  HUNK_OF_CRYSTAL: 742, // heartcrystal_sectionb (Irvig Senay)
  LUMP_OF_CRYSTAL: 743, // heartcrystal_sectionc (Ranalph Devere)
  HEART_CRYSTAL: 744,
  HEART_CRYSTAL_GLOWING: 745, // heartcrystal_glow
  DARK_DAGGER: 746, // deathdagger
  GLOWING_DAGGER: 747,
  HOLY_FORCE: 748,
  YOMMI_TOTEM: 749, // thtotempole
  GILDED_TOTEM: 750, // thtotempolegift
  PAPYRUS: 970,
  CHARCOAL: 973,
  MACHETE: 975,
  OPAL_MACHETE: 6313,
  JADE_MACHETE: 6315,
  RED_TOPAZ_MACHETE: 6317,
  KNIFE: 946,
  ROPE: 954,
  VIAL: 229,
  VIAL_OF_WATER: 227,
  SNAKE_WEED: 1526,
  ARDRIGAL: 1528,
  GOLD_BAR: 2357,
  HAMMER: 2347,
  LOCKPICK: 1523,
  COINS: 995,
  LOGS: 1511,
  MAGIC_LOGS: 1513,
  ROCK: 1480, // swamprocks1, from the mining boulders
  UNPOWERED_ORB: 567, // stafforb
  SOUL_RUNE: 566,
  MIND_RUNE: 558,
  EARTH_RUNE: 557,
  LAW_RUNE: 563,
  SAPPHIRE: 1607,
  EMERALD: 1605,
  RUBY: 1603,
  DIAMOND: 1601,
  OPAL: 1609,
  JADE: 1611,
  RED_TOPAZ: 1613,
});

const LOC = Object.freeze({
  JUNGLE_TREE_LOGS: 2887, // kharazi_jungle_tree_logs
  JUNGLE_TREE_1: 2889, // kharazi_jungle_tree1 -> stump 2891
  JUNGLE_TREE_2: 2890, // kharazi_jungle_tree2 -> stump 1353
  JUNGLE_STUMP_1: 2891,
  JUNGLE_STUMP_2: 1353,
  JUNGLE_PLANT_1: 2892, // kharazi_jungle_plant1 -> 2894
  JUNGLE_PLANT_2: 2893,
  JUNGLE_PLANT_SLASHED: 2894,
  GUILD_DOOR_L: 2896, // legendsguilddoorl
  GUILD_DOOR_R: 2897,
  GUILD_DOOR_OPEN_L: 2898,
  GUILD_DOOR_OPEN_R: 2899,
  CAVE_ROCK_1: 2900, // lgshamancaverock1
  CAVE_ROCK_2: 2901,
  CAVE_ROCK_3: 2902,
  CAVE_EXIT_R: 2903, // shaman_entrance_caver
  CAVE_EXIT_L: 2904,
  CRATE: 2905,
  TABLE: 2906,
  BED: 2907,
  FIRE_WALL_STRAIGHT: 2908, // lqfirewall_straight
  FIRE_WALL_DIAGONAL: 2909, // lqfirewall_diagonal
  DESK: 2910,
  BOOKCASE: 2911, // shaman_bookcase
  LOCK_GATE_L: 2912, // lglockpickgatebottoml
  LOCK_GATE_R: 2913,
  LOCK_GATE_OPEN_A: 2914,
  LOCK_GATE_OPEN_B: 2915,
  TRIAL_CREVICE: 2918,
  MINE_BOULDER_1: 2919, // mine_test_boulder1
  MINE_BOULDER_2: 2920,
  MINE_BOULDER_3: 2921,
  MINE_BOULDER_RUBBLE: 10793, // boulder4
  STRENGTH_GATE_L: 2922, // lgstrengthtrialgatel
  STRENGTH_GATE_R: 2923,
  STRENGTH_GATE_OPEN_A: 2924,
  STRENGTH_GATE_OPEN_B: 2925,
  CRUMBLED_WALL: 2926, // crumbled_wall
  MARKED_WALL: 2927, // lgancientwalldoor
  CARVED_ROCK: 2928, // lg_gemplacerock
  BURIED_SKELETON: 2929,
  MAGIC_GATE: 2930, // lgmagictrialgateclosed
  MAGIC_GATE_OPEN: 2931, // lgmagictrialgateopen
  WINCH: 2934, // lg_winchdown_norope
  WINCH_ROPE: 2935, // lg_winchdown_rope
  TOTEM_POLE: 2936, // lg_ord_totem_pole (the base loc in the jungle)
  TOTEM_POLE_GOOD: 2937, // lg_totem_pole_good
  TOTEM_POLE_EVIL: 2938, // lg_totem_pole_evil
  GUILD_TOTEM: 2638, // lg_totem_pole_legends
  SOURCE_POOL: 2941, // lgwaterpool (under the Boulder)
  SACRED_WATER: 2942, // sacred_water
  SACRED_WATER_POLLUTED: 2943, // sacred_water_polluted
  TALL_REEDS: 2944,
  YOMMI_BABY: 2945,
  YOMMI_SAPLING: 2946,
  YOMMI_SAPLING_DEAD: 2947,
  YOMMI_ADULT: 2948,
  YOMMI_ADULT_DEAD: 2949,
  YOMMI_FELLED: 2950,
  YOMMI_FELLED_ROTTEN: 2951,
  YOMMI_TRIMMED: 2952,
  YOMMI_TRIMMED_ROTTEN: 2953,
  YOMMI_TOTEM: 2954,
  YOMMI_TOTEM_ROTTEN: 2955,
  FERTILE_SOIL: 2956,
  DAMAGED_EARTH: 2957,
  CLIMBING_ROPE: 2958,
  ROCKY_LEDGE_1: 2959, // rocky_ledge
  ROCKY_LEDGE_2: 2960, // rocky_ledge1
  ROCKY_LEDGE_3: 2961, // rocky_ledge2
  CLIMB_ROCK_1: 2962, // viycaves_climbrock1
  CLIMB_ROCK_2: 2963,
  CLIMB_ROCK_3: 2964,
  DRAGONS_EYE_ROCK: 2965,
  FURNACE: 2966, // furnace_legendsquest
  RECESS: 2969, // heart_recess_empty
  RECESS_FULL: 2970, // heart_recess_full
  FORCE_BARRIER: 2971, // legendsquest_force_barrier
  CAVE_SHORTCUT: 53242, // legends_quest_cave_shortcut
  INVISWALL: 38848,
  GUILD_GATE_L: 2391,
  GUILD_GATE_R: 2392,
  GUILD_GATE_OPEN_L: 1573,
  GUILD_GATE_OPEN_R: 1574,
});

/** Saved sub-state; the keys are the older plugin's, so its saves carry over. */
const ATTR = Object.freeze({
  MAP: "quest.legends_quest.map", // bits: 1 west, 2 middle, 4 east
  BOWL_USES: "quest.legends_quest.bowl_uses",
  RUNES: "quest.legends_quest.runes", // runes slid into the marked wall, 0-5
  ROPE: "quest.legends_quest.winch_rope", // 1 once a rope is on the winch
  BRAVERY: "quest.legends_quest.bravery", // 1 once the bravery potion is drunk
  VIYELDI: "quest.legends_quest.viyeldi", // 1 once Viyeldi is stabbed (the dark path)
  CRYSTALS: "quest.legends_quest.crystals", // bits: 1 chunk, 2 hunk, 4 lump in the furnace
  SOAKED: "quest.legends_quest.soaked", // 1 once holy water was thrown on Ungadulu
  GEMS: "quest.legends_quest.gems", // 7-bit mask of the gem room's rocks
});

/** Live's fade_overlay (174) values for script 948: [from colour, from alpha, to colour, to alpha, cycles]. */
const FADE = Object.freeze({ TO_BLACK: [0, 255, 0, 0, 50], FROM_BLACK: [0, 0, 0, 255, 50] });
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const ATMOSPHERE_UID = (161 << 16) | 1;
/** The client's `busy` varbit: live holds it at 1 through every scripted step of the quest. */
const BUSY_VARBIT = 12393;

/**
 * Locs shown to one player that they can click (an owner's object: the client is sent it alone, and
 * its clicks resolve to it). `show` replaces what that player sees on the tile, `clear` puts the
 * world's loc back.
 */
function createOwnLocs(api, later) {
  const { GameObject, Location, ObjectManager, MapObjects } = api.core;
  const shown = new WeakMap();
  const key = ([x, y, z = 0]) => `${x},${y},${z}`;
  const entries = (player) => {
    let map = shown.get(player);
    if (!map) shown.set(player, map = new Map());
    return map;
  };

  function clear(player, tile, { quiet = false } = {}) {
    const map = shown.get(player);
    const entry = map?.get(key(tile));
    if (!entry) return;
    map.delete(key(tile));
    ObjectManager.deregister(entry.object, true);
    if (quiet) return;
    const base = (MapObjects.getObjectsAt(entry.object.getLocation(), null) ?? []).find((object) => object.getType() === entry.object.getType());
    if (base) player.getPacketSender().sendObject(base);
  }

  /** Shows `id` on the tile; with `ticks` the world's loc returns after them. Returns the object. */
  function show(player, id, tile, { type = 10, face, ticks = 0 } = {}) {
    const [x, y, z = 0] = tile;
    const map = entries(player);
    const previous = map.get(key(tile));
    if (previous) ObjectManager.deregister(previous.object, true);
    const base = (MapObjects.getObjectsAt(new Location(x, y, z), null) ?? []).find((object) => object.getType() === type);
    const object = new GameObject(id, new Location(x, y, z), type, face ?? base?.getFace?.() ?? 0, null).setOwner(player);
    ObjectManager.register(object, true);
    const entry = { object };
    map.set(key(tile), entry);
    if (ticks > 0) {
      later(player, ticks, () => {
        if (shown.get(player)?.get(key(tile)) === entry) clear(player, tile);
      });
    }
    return object;
  }

  const idAt = (player, tile) => shown.get(player)?.get(key(tile))?.object.getId() ?? null;
  function clearAll(player, options) {
    for (const entry of [...(shown.get(player)?.values() ?? [])]) {
      const at = entry.object.getLocation();
      clear(player, [at.getX(), at.getY(), at.getZ()], options);
    }
  }
  const tileOf = (player, id) => {
    for (const { object } of shown.get(player)?.values() ?? []) {
      const at = object.getLocation();
      if (object.getId() === id) return [at.getX(), at.getY(), at.getZ()];
    }
    return null;
  };
  return { show, clear, clearAll, idAt, tileOf };
}

function createCommon(api) {
  const {
    StatementDialogue, ItemStatementDialogue, DoubleItemStatementDialogue, NpcDialogue, PlayerDialogue, ActionDialogue, TaskManager, CountdownTask, Animation, Graphic, Location, Item,
    GameObject, HitDamage, HitMask, ChatType, ItemOnGroundManager, WeaponInterfaceManager, Flag,
  } = api.core;
  const { giveReward } = require("../QuestRuntime");
  const talks = createTalks(api);

  let quest = null;
  let runnerReady = false;
  const stage = (player) => quest?.getStage(player) ?? 0;
  /** Stages only move forward. */
  function advance(player, value) {
    if (quest && value > quest.getStage(player)) quest.setStage(player, value);
  }
  const complete = (player) => stage(player) >= STAGE.COMPLETE;

  // ---- attributes ---------------------------------------------------------------------------
  const attr = (player, key) => Number(player.getAttribute(key)) | 0;
  const setAttr = (player, key, value) => player.setAttribute(key, value | 0);
  const hasFlag = (player, key, bit) => (attr(player, key) & bit) === bit;
  const setFlag = (player, key, bit) => setAttr(player, key, attr(player, key) | bit);

  // ---- inventory ----------------------------------------------------------------------------
  const inventory = (player) => player.getInventory();
  const has = (player, itemId, amount = 1) => inventory(player).getAmount(itemId) >= amount;
  const hasAny = (player, itemIds) => itemIds.some((itemId) => has(player, itemId));
  const wearing = (player, itemId) => player.getEquipment?.()?.contains?.(itemId) === true;
  /** Held or worn. */
  const carries = (player, itemId) => has(player, itemId) || wearing(player, itemId);
  const take = (player, itemId, amount = 1) => { inventory(player).delete(itemId, amount); };
  /** Adds what fits and drops the rest at the player's feet. */
  const give = (player, itemId, amount = 1) => giveReward(player, itemId, amount);
  function freeSlots(player) {
    const inv = inventory(player);
    return typeof inv.getFreeSlots === "function" ? inv.getFreeSlots() : inv.isFull() ? 0 : 28;
  }
  /** One of the item as the player hands it over: from the pack, the slot it was used from first, or as worn. Null without. */
  function offered(player, itemId, slot = -1) {
    for (const container of [inventory(player), player.getEquipment()]) {
      const items = container.getItems(), is = (item) => item?.getId() === itemId;
      const at = container === inventory(player) && is(items[slot]) ? slot : items.findIndex(is);
      if (at >= 0) return { container, slot: at, item: items[at] };
    }
    return null;
  }
  const stillOffered = (offer) => Boolean(offer) && offer.container.getItems()[offer.slot] === offer.item;
  /** Takes what was `offered`, or puts `toId` in its place: that very item, still where it was. False when it is not. */
  function takeOffered(player, offer, toId = -1) {
    if (!stillOffered(offer)) return false;
    const worn = offer.container === player.getEquipment();
    offer.container.set(offer.slot, (worn && toId !== ITEM.GLOWING_DAGGER) || toId < 0 ? new Item(-1, 0) : new Item(toId, 1));
    offer.container.refreshItems();
    if (!worn) return true;
    WeaponInterfaceManager.assign(player);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
    if (toId >= 0 && toId !== ITEM.GLOWING_DAGGER) give(player, toId);
    return true;
  }
  /** Swaps an item in its own slot, as live's inventory updates do. */
  function replaceInSlot(player, fromId, toId, amount) {
    const inv = inventory(player);
    const items = inv.getItems();
    const slot = items.findIndex((item) => item && item.getId() === fromId);
    if (slot < 0) return false;
    inv.set(slot, new Item(toId, amount ?? items[slot].getAmount?.() ?? 1));
    inv.refreshItems();
    return true;
  }

  // ---- chatbox ------------------------------------------------------------------------------
  /** Plays a variant of the quest's transcript page (Talk.LegendsQuest.js, as every chatbox here). */
  function play(player, npcId, variant, select, npc = null, page = PAGE) {
    return talks.play(player, npcId, { page, variant }, { npc, select });
  }
  /**
   * Plays chatbox entries in order: `{ text }` messagebox, `{ item, text }` objectbox,
   * `{ items: [a, b], text }` objectbox_double, `{ npc, text, name?, expression }`, `{ player: text, expression }`,
   * `{ run: (player) => {} }` a step run when the chain reaches it (it does not wait for a click).
   * `then(player)` runs when the last entry is continued, but no sooner than `soonest` ticks from now; `onEnd` however the chain goes.
   */
  function chain(player, entries, then, onEnd, soonest) {
    const manager = player.getDialogueManager();
    talks.show(player, entries.map((entry) => (index) => {
      if (entry.run) {
        // The manager stops on an action; step past it unless it opened something of its own.
        const step = new ActionDialogue(index, { execute: () => {
          entry.run(player);
          if (manager.getCurrent() === step) manager.advance();
        } });
        return step;
      }
      if (entry.items) return new DoubleItemStatementDialogue(index, entry.items[0], entry.items[1], entry.text);
      if (entry.item !== undefined) return new ItemStatementDialogue(index, entry.item, entry.text);
      if (entry.npc !== undefined) return new NpcDialogue(index, entry.npc, entry.text, entry.name, entry.expression);
      if (entry.player !== undefined) return new PlayerDialogue(index, entry.player, entry.expression);
      return new StatementDialogue(index, entry.text);
    }), then, onEnd, soonest);
  }
  const mesbox = (player, text, then, onEnd, soonest) => chain(player, [{ text }], then, onEnd, soonest);
  const itemBox = (player, item, text, then) => chain(player, [{ item, text }], then);
  const doubleBox = (player, items, text, then) => chain(player, [{ items, text }], then);
  /** A titled option menu: `options` is `[[text, (player) => {}], ...]`. */
  const menu = talks.menu;
  /** Closes the quest's own chatbox, if one is up. */
  const closeChat = talks.stop;

  // ---- timing -------------------------------------------------------------------------------
  /** Runs `fn` `ticks` ticks from now, unless the player has logged out by then. */
  function later(player, ticks, fn) {
    if (ticks <= 0) return fn(player);
    TaskManager.submit(new CountdownTask({ player, unit: "legends-quest" }, ticks, () => {
      if (player.isRegistered?.() === false) return;
      fn(player);
    }));
  }
  /** `later` for what gives, takes or advances: not for a player who has died, been moved or stepped away by then. */
  const after = talks.after;
  /** A world change undone on the world's clock: it runs whether or not the player is still logged in. */
  function worldLater(ticks, fn) {
    TaskManager.submit(new CountdownTask({ unit: "legends-quest:world" }, ticks, fn));
  }
  /**
   * Plays ObstacleRunner steps on the player (walk, move, tele, anim, msg, say, hit, sound, wait, run...;
   * see ObstacleRunner.Agility.js). The player cannot act until the steps end; `busyVarbit: true` also
   * holds the client's busy varbit, as live does through the quest's scripted steps.
   */
  function run(player, steps, options = {}) {
    if (!runnerReady) {
      ObstacleRunner.init(api);
      runnerReady = true;
    }
    return ObstacleRunner.run({ player, object: options.object }, steps.filter(Boolean), { busyVarbit: true, ...options });
  }
  const isBusy = (player) => ObstacleRunner.isBusy(player);
  const busy = (player, on) => player.getPacketSender().sendVarbit?.(BUSY_VARBIT, on ? 1 : 0);

  // ---- effects ------------------------------------------------------------------------------
  const anim = (mobile, id, delay = 0) => mobile.performAnimation(delay ? new Animation(id, delay) : new Animation(id));
  // Graphic(id, delay, height) reads heights 0-2 as a Priority, so a ground-level one passes no height.
  const gfx = (mobile, id, height = 0, delay = 0) =>
    mobile.performGraphic(height > 2 ? new Graphic(id, delay, height) : new Graphic(id, delay));
  /** A graphic on a tile (live's map_anim), for this player. */
  const tileGfx = (player, id, [x, y, z = 0], height = 0, delay = 0) =>
    player.getPacketSender().sendGraphic(height > 2 ? new Graphic(id, delay, height) : new Graphic(id, delay), new Location(x, y, z));
  const sound = (player, id, delay = 0, loops = 1) => player.getPacketSender().sendSoundEffect(id, loops, delay, 255);
  const message = (player, text) => player.sendMessage(text);
  /** A filterable game message (live's `type=spam`). */
  const spam = (player, text) => player.getPacketSender().sendTypedMessage(ChatType.SPAM, text);
  const moveTo = (player, [x, y, z = 0]) => player.moveTo(new Location(x, y, z));
  const at = ([x, y, z = 0]) => new Location(x, y, z);
  /** Damage on the player, as a red hitsplat. `attack`: a monster's, not the scenery's. */
  function hit(player, amount, { attack = false } = {}) {
    const damage = new HitDamage(amount, HitMask.RED);
    if (attack) damage.markAttack();
    player.getCombat().getHitQueue().addPendingDamage([damage]);
  }
  /**
   * A quest NPC's shout as live sends it: overhead on the NPC, and the same words to this player's chat as
   * "<name>: <text>" (the capture has both packets for Nezikchened and the three heroes).
   */
  function shout(player, npc, name, text) {
    npc?.forceChat?.(text);
    message(player, `${name}: ${text}`);
  }
  /** Live's fade_overlay; `close` takes it down after `close` ticks. */
  function fade(player, values, { close } = {}) {
    const sender = player.getPacketSender();
    const mount = sender.mountSubInterface(ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args: values }] });
    if (close) later(player, close, () => sender.closeSubInterface(ATMOSPHERE_UID));
    return mount;
  }

  // ---- the world as one player sees it ------------------------------------------------------
  /**
   * The quest's own-progress locs (the rope on the winch, the filled recess, the grown tree) are each
   * player's: the world's loc and its clipping stay as they are for everybody else.
   */
  const ownLocs = createOwnLocs(api, later);
  /** Carried or in the bank. */
  const ownsAnywhere = (player, itemId) => has(player, itemId)
    || (player.getBanks?.() ?? []).some((bank) => (bank?.getAmount?.(itemId) ?? 0) > 0);

  /** A ground item only this player sees, as live's obj_add_specific; `ticks` is its lifetime. */
  function privateItem(player, itemId, [x, y, z = 0], ticks, amount = 1) {
    return ItemOnGroundManager.registerLocation(player, new Item(itemId, amount), new Location(x, y, z), player.getPrivateArea?.() ?? null,
      { goesGlobal: false, despawnDelay: ticks });
  }

  // ---- the quest's own NPCs (Gujuo, Nezikchened, Echned Zekin, Viyeldi) -----------------------
  const spawned = new Map();
  /** Spawns an NPC only this player sees and fights; it goes when they log out. */
  function spawn(player, npcId, [x, y, z = 0], { wanderRadius = 0, face } = {}) {
    const npc = api.spawnNpc({ id: npcId, x, y, z, wanderRadius, face, owner: player, ownerOnly: true });
    if (!npc) return null;
    const set = spawned.get(player) ?? new Set();
    set.add(npc);
    spawned.set(player, set);
    return npc;
  }
  /** The player's live spawn of an id (entries the world already removed are dropped). */
  function findSpawn(player, npcId) {
    const set = spawned.get(player);
    if (!set) return null;
    let found = null;
    for (const npc of [...set]) {
      if (npc?.isRegistered?.() === false) set.delete(npc);
      else if (npc?.getId?.() === npcId) found = npc;
    }
    return found;
  }
  function despawn(player, npcId) {
    const set = spawned.get(player);
    if (!set) return;
    for (const npc of [...set]) {
      if (npcId !== undefined && npc?.getId?.() !== npcId) continue;
      api.removeNpc(npc);
      set.delete(npc);
    }
    if (!set.size) spawned.delete(player);
  }

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /**
   * What the units offer each other, filled in as each registers (`common.units.demon.summon(...)`):
   * the entry file registers them in dependency order.
   */
  const units = {};

  return {
    PAGE, KEY, STAGE, NPC, ITEM, LOC, ATTR, FADE, units,
    setQuest: (handle) => { quest = handle; },
    quest: () => quest,
    stage, advance, complete, attr, setAttr, hasFlag, setFlag,
    has, hasAny, wearing, carries, take, give, freeSlots, replaceInSlot, offered, stillOffered, takeOffered,
    talks, play, chain, mesbox, itemBox, doubleBox, menu, closeChat,
    later, after, worldLater, run, isBusy, busy,
    anim, gfx, tileGfx, sound, message, spam, moveTo, at, hit, shout, fade,
    ownsAnywhere, ownLocs, privateItem, spawn, findSpawn, despawn, questComplete,
  };
}

module.exports = { createCommon, PAGE, KEY, VARP, STAGE, NPC, ITEM, LOC, ATTR, FADE };
