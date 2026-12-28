/**
 * Dream Mentor (members).
 *
 * The words come from the "Dream Mentor" transcript page (plus the shared
 * "'Bird's-Eye' Jack" and "Cyrisus" pages' standard variants); this plugin
 * supplies the Talk-to dispatch for the fallen man/Cyrisus, 'Bird's-Eye' Jack
 * and the Oneiromancer, the food/spirit recovery loop, the chest-and-armour
 * check, the dream potion chain, the Dream Hall brazier and the four-monster
 * dream fight.
 *
 * Stage varbit 3618 "dream_prog" (varp 1003, bits 0-5; lookup-gameval.ts
 * dream_prog). Durable stages below are translated by nativeProgress; native 24
 * includes the fight, native 26 awaits the reward, and native 28 is complete:
 *   0 not started, 2 helping the fallen man, 6 his name is Cyrisus (both first
 *   thresholds met), 16 armour requested ('Bird's-Eye' Jack appears at the
 *   Lunar bank: NPC 6126 transforms to 3472 at even dream_prog 16-28), 18
 *   dressed, 20 fear revealed / meet the Oneiromancer, 22 plan agreed + dream
 *   vial given, 24 dream potion made, 26 inside the dream, 28 the fears are
 *   conquered, 30 complete. Odd values are unused.
 *
 * Sibling state mirrored to the cache varbits of varp 1003/1005: 3621
 * dream_health, 3622 dream_spirit, 3623 dream_armament, 3624
 * dream_banker_intro, 3634 dream_cyris_multi (1-3 shows Cyrisus 6124 beside
 * the Oneiromancer as 3469/3470/3471, 4-6 shows 6125 beside the Dream Hall
 * brazier; 0 hides both). Varbit 2430 lunar_brazier_lit lights the Dream Hall
 * ceremonial brazier (multiloc 17025 at 2072,3911).
 *
 * In the dream the player cannot use Prayer or any teleport, the ring of life and escape crystals included; the
 * lectern "at the north of the arena is the only way to leave" (Wiki: Dream Mentor 15350904). The Wiki has a line for
 * neither refusal here: the teleport's is Lunar Diplomacy's, which is the same Dream World, and the Prayer line is
 * ours.
 *
 * Rewards per the OSRS Wiki: 2 Quest points, 15,000 Hitpoints and 10,000 Magic
 * XP, a dreamy lamp, the seven Dream Mentor Lunar spells and Lunar Isle bank
 * access without a Seal of Passage.
 *
 * Source: OSRS Wiki "Dream Mentor" page, quick guide and transcript; every
 * cache id confirmed with scripts/lookup-gameval.ts and CacheDefinitions.
 *
 * Gaps / approximations:
 *  - The cave figure is the player's own (the world's 3465 is kept from
 *    spawning, as with Jack below): 3465 unconscious, 3466 barely conscious
 *    once fed awake, 3467 sitting once he gives his name, 3468 standing bare
 *    when he asks for armour (the guide: "standing up" before leaving the
 *    cave at 70 health / 72 spirit), and his dressed form by combat style
 *    (3469/3470/3471) once geared. The transition seqs 6281/6283/6286 are
 *    played on those thresholds and 6287 admire_himself once he is dressed
 *    and his health and spirit are both whole (975051 t2991-2994). The figure is
 *    there only while its player is in the cave (the cave's map extent,
 *    2336-2351,10356-10365,2), like a world NPC coming into view. Ours: he
 *    stays there, dressed, from the fear stage on and after the quest, as
 *    the cave-talk variants for those stages expect; no capture shows the
 *    cave then.
 *  - Cyrisus's bank is ../dreammentor/Bank.DreamMentor.js, which names its sources
 *    and its two guesses. That it also opens right after Jack hands over a chest
 *    is ours: the transcript only calls the later talk "reopening his bank".
 *  - A piece of the player's own used on the chest is noted for it as well, and
 *    kept: from before his bank was built.
 *  - Jack's "Using the bank" menu option does nothing during the armour errand.
 *    Once Cyrisus is dressed, but not yet well, Jack plays his ordinary banker
 *    menu (ours: no source has a talk for it).
 *  - The world's Jack at 2099,3921 stands on the unwalkable bank counter, so the
 *    quest spawns its own owner-only Jack on the bank floor at 2099,3919 while
 *    stages 16-29 run (same pattern as Lunar Diplomacy's Baba Yaga/Jack).
 *  - NPC Contact during the armour errand, before the player has the chest, plays
 *    "gearing-up-astral-contacting-cyrisus". With armour in the chest he judges
 *    each piece. The Wiki has one example of the varying lines for a wrong and a
 *    right set, so each place always gets that line; it has none for wrong boots,
 *    which get the legs' (ours).
 *  - In the dream (975051, see the constants) the multi-combat marker shows,
 *    the Inadequacy roars 10 ticks after the courage bar opens and then every 10
 *    ticks while fewer than 4 Doubts stand, each roar summoning a walking A Doubt
 *    (3477) about 4 ticks later; at 4 he is silent; every remaining Doubt vanishes when
 *    the Inadequacy dies (Wiki: The Inadequacy, A Doubt). Doubts never advance
 *    the boss order.
 *  - Cyrisus stands in the dream in his battle form (3462/3463/3464 by combat
 *    style). The player's damage fills his courage, 250 to full (varbit 3633 and
 *    the dream_couragebar); full, he attacks the boss once ("Take this!") and it
 *    empties. While it fills he speaks the not-full random overhead lines,
 *    casts Vengeance Other ("Have vengeance!"), heals 3 ("Hope you're okay,
 *    <name>") and teleports round the arena ("You shall never get me!") per the
 *    transcript's overhead section. Ours: the Doubts' walk
 *    radius, his line and special cadences, the bar's slot, and respawning him
 *    if he falls (no source has him die). His lines come from the overhead
 *    variants by forceChat on the spawned NPC, never without him present.
 *  - "Our lives" (11398) declares op1=Read in the cache loc and the Wiki page
 *    lists Read/Leave, but no source (Wiki "Our lives" and the Dream Mentor
 *    transcript, cache loc 11398) gives the Read text, so Read does nothing.
 *  - The vial/potion handovers use plain game messages.
 */
module.exports = function registerDreamMentorQuest(api) {
  const {
    Animation,
    Area,
    Boundary,
    CacheDefinitions,
    CountdownTask,
    ItemDefinition,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectDefinition,
    ObjectIdentifiers,
    PrayerHandler,
    Skill,
    TaskManager,
  } = api.core;
  const { registerQuest, refreshQuestList, startTranscript, loadTranscripts } = require("../QuestRuntime");
  const { refuseTeleport, silenceEscapes } = require("../lunardiplomacy/Dream.LunarDiplomacy");
  const { hammerIds } = require("../../items/Hammers");
  const registerCave = require("../dreammentor/Cave.DreamMentor");
  const createCyrisusBank = require("../dreammentor/Bank.DreamMentor");

  const PAGE = "Dream Mentor";
  const JACK_PAGE = "'Birds-Eye' Jack";
  const START_HOOK = "quest:dream-mentor:start";

  // ==========================================================================
  // Ids
  // ==========================================================================

  // Varbits (lookup-gameval.ts dream).
  const VARBIT_STAGE = 3618; // dream_prog, varp 1003 bits 0-5
  const VARBIT_HEALTH = 3621; // dream_health, bits 9-15
  const VARBIT_SPIRIT = 3622; // dream_spirit, bits 16-22
  const VARBIT_ARMAMENT = 3623; // dream_armament, bits 23-29
  const VARBIT_BANKER_INTRO = 3624; // dream_banker_intro, bit 30
  /** Set as the first dream begins (rsprox.com 5ec3ef854ec5496cb5149b778364657c t3869) and kept: Quest Helper then sends the dreamer back in by the brazier and Cyrisus, not to make another potion. */
  const VARBIT_DREAM_SEEN = 3625; // dream_cutscene_seen
  const VARBIT_CYRIS_MULTI = 3634; // dream_cyris_multi, varp 1005 bits 8-10
  const VARBIT_DAMAGE_DEALT = 3633; // dream_damagedealt, varp 1005 bits 0-7: the player's damage toward Cyrisus's next blow
  const VARBIT_BRAZIER_LIT = 2430; // lunar_brazier_lit, varp 675 bit 9

  const STAGE_STARTED = 2;
  const STAGE_NAMED = 6;
  const STAGE_ARMOUR = 16;
  const STAGE_DRESSED = 18;
  const STAGE_FEAR = 20;
  const STAGE_VIAL = 22;
  const STAGE_POTION = 24;
  const STAGE_DREAM = 26;
  const STAGE_DEFEATED = 28;
  const STAGE_COMPLETE = 30;

  // Health: four meals wake him, and Quest Helper has the player feed him to 40, 70 and, once he is dressed, 100.
  // Spirit: the Wiki names 72 "before you leave the cave" for his armour; the steps before it are ours, beside the health.
  const WAKE_HEALTH = 20;
  const NAME_HEALTH = 40;
  const NAME_SPIRIT = 40;
  const ARMOUR_HEALTH = 70;
  const ARMOUR_SPIRIT = 72;
  const CHECKPOINT_1_SPIRIT = 20;
  const CHECKPOINT_2_SPIRIT = 60;
  const HEALTH_PER_FOOD = 5;
  const SPIRIT_PER_TALK = 10;
  const COMBAT_REQUIREMENT = 85;

  const FALLEN_MAN_NPC_ID = NpcIdentifiers.FALLEN_MAN; // 3465
  const FALLEN_MAN_BARE_NPC_ID = NpcIdentifiers.FALLEN_MAN_2; // 3466
  const CYRISUS_SITTING_NPC_ID = NpcIdentifiers.CYRISUS_4; // 3467
  const CYRISUS_STANDING_NPC_ID = NpcIdentifiers.CYRISUS_5; // 3468
  const CYRISUS_RANGER_NPC_ID = NpcIdentifiers.CYRISUS_6; // 3469
  const CYRISUS_MELEE_NPC_ID = NpcIdentifiers.CYRISUS_7; // 3470
  const CYRISUS_CASTER_NPC_ID = NpcIdentifiers.CYRISUS_8; // 3471
  const JACK_NPC_ID = NpcIdentifiers.BIRDS_EYE_JACK; // 3472
  const ONEIROMANCER_NPC_ID = NpcIdentifiers.ONEIROMANCER; // 3835
  const INADEQUACY_NPC_ID = NpcIdentifiers.THE_INADEQUACY; // 3473
  const EVERLASTING_NPC_ID = NpcIdentifiers.THE_EVERLASTING; // 3474
  const UNTOUCHABLE_NPC_ID = NpcIdentifiers.THE_UNTOUCHABLE; // 3475
  const ILLUSIVE_NPC_ID = NpcIdentifiers.THE_ILLUSIVE; // 3476
  const A_DOUBT_NPC_ID = NpcIdentifiers.A_DOUBT; // 3477 dream_razorbeast
  // In-dream battle forms (cache: hp 202, vislevel 126, op2 hidden).
  const CYRISUS_BATTLE_IDS = [NpcIdentifiers.CYRISUS, NpcIdentifiers.CYRISUS_2, NpcIdentifiers.CYRISUS_3]; // 3462 ranger, 3463 melee, 3464 caster
  const BATTLE_CYRISUS_BY_STYLE = {
    melee: NpcIdentifiers.CYRISUS_2,
    mage: NpcIdentifiers.CYRISUS_3,
    ranged: NpcIdentifiers.CYRISUS,
  };

  const CAVE_NPC_IDS = new Set([
    FALLEN_MAN_NPC_ID,
    FALLEN_MAN_BARE_NPC_ID,
    CYRISUS_SITTING_NPC_ID,
    CYRISUS_STANDING_NPC_ID,
    CYRISUS_RANGER_NPC_ID,
    CYRISUS_MELEE_NPC_ID,
    CYRISUS_CASTER_NPC_ID,
  ]);
  // Cave forms by recovery (cache npc 3465-3468 and the dressed 3469-3471):
  // the world's spawn is the plain 3465 at this tile (npc-spawns.json).
  const CAVE_CYRISUS_TILE = { x: 2348, y: 10362, z: 2 };
  /** The fallen man's cave, from its map: the floor and torches east of its entrance at 2341,10355. */
  const CAVE_AREA = new Boundary(2336, 2351, 10356, 10365, 2);
  const WAKE_TRANSITION_SEQ = 6281; // dream_cyrisus_barely_conscious_transition
  const SIT_UP_TRANSITION_SEQ = 6283; // dream_cyrisus_sit_up_transition
  const STAND_UP_TRANSITION_SEQ = 6286; // dream_cyrisus_stand_up_transition
  const ADMIRE_SEQ = 6287; // dream_cyrisus_admire_himself: once dressed and restored
  const OUTSIDE_CYRISUS_IDS = new Set([
    CYRISUS_RANGER_NPC_ID,
    CYRISUS_MELEE_NPC_ID,
    CYRISUS_CASTER_NPC_ID,
  ]);
  const BOSS_ORDER = [INADEQUACY_NPC_ID, EVERLASTING_NPC_ID, UNTOUCHABLE_NPC_ID, ILLUSIVE_NPC_ID];

  const CHEST_ITEM_ID = ItemIdentifiers.CYRISUSS_CHEST; // 11158
  const VIAL_EMPTY_ITEM_ID = ItemIdentifiers.DREAM_VIAL_EMPTY_; // 11151
  const VIAL_WATER_ITEM_ID = ItemIdentifiers.DREAM_VIAL_WATER_; // 11152
  const VIAL_HERB_ITEM_ID = ItemIdentifiers.DREAM_VIAL_HERB_; // 11153
  const DREAM_POTION_ITEM_ID = ItemIdentifiers.DREAM_POTION; // 11154
  const GROUND_ASTRAL_ITEM_ID = ItemIdentifiers.GROUND_ASTRAL_RUNE; // 11155
  const ASTRAL_SHARDS_ITEM_ID = ItemIdentifiers.ASTRAL_RUNE_SHARDS; // 11156
  const DREAMY_LAMP_ITEM_ID = ItemIdentifiers.DREAMY_LAMP; // 11157
  const GOUTWEED_ITEM_ID = ItemIdentifiers.GOUTWEED; // 3261
  const ASTRAL_RUNE_ITEM_ID = ItemIdentifiers.ASTRAL_RUNE; // 9075
  const PESTLE_ITEM_ID = ItemIdentifiers.PESTLE_AND_MORTAR; // 233
  const TINDERBOX_ITEM_ID = ItemIdentifiers.TINDERBOX; // 590
  const VIAL_ITEM_IDS = new Set([VIAL_EMPTY_ITEM_ID, VIAL_WATER_ITEM_ID, VIAL_HERB_ITEM_ID]);

  const OUR_LIVES_OBJECT_ID = ObjectIdentifiers.OUR_LIVES; // 11398
  const BRAZIER_UNLIT_OBJECT_ID = ObjectIdentifiers.CEREMONIAL_BRAZIER_3; // 16810
  const BRAZIER_LIT_OBJECT_ID = ObjectIdentifiers.CEREMONIAL_BRAZIER_4; // 16811
  const SINK_OBJECT_IDS = new Set([
    ObjectIdentifiers.SINK_18, // 16704
    ObjectIdentifiers.SINK_19, // 16705
  ]);

  // The ids in his bank: the guide marks Torag's platelegs 100 and Kalphite Queen's chainbody there.
  const ARMOUR_SETS = {
    melee: {
      head: ItemIdentifiers.DRAGON_MED_HELM,
      body: ItemIdentifiers.AHRIMS_ROBETOP,
      legs: ItemIdentifiers.AHRIMS_ROBESKIRT,
      feet: ItemIdentifiers.RANGER_BOOTS,
      weapon: ItemIdentifiers.ABYSSAL_WHIP,
    },
    ranged: {
      head: ItemIdentifiers.SPLITBARK_HELM,
      body: ItemIdentifiers.KARILS_LEATHERTOP,
      legs: ItemIdentifiers.TORAGS_PLATELEGS_100,
      feet: ItemIdentifiers.ADAMANT_BOOTS,
      weapon: ItemIdentifiers.MAGIC_SHORTBOW,
    },
    mage: {
      head: ItemIdentifiers.ROBIN_HOOD_HAT,
      body: ItemIdentifiers.DRAGON_CHAINBODY_2,
      legs: ItemIdentifiers.BLACK_DHIDE_CHAPS,
      feet: ItemIdentifiers.INFINITY_BOOTS,
      weapon: ItemIdentifiers.ANCIENT_STAFF,
    },
  };
  const ARMOUR_SLOT_BY_ITEM = new Map();
  for (const set of Object.values(ARMOUR_SETS)) {
    for (const [slot, itemId] of Object.entries(set)) ARMOUR_SLOT_BY_ITEM.set(itemId, slot);
  }
  /** The player's own pieces, and chests saved before his bank was built, have these two under other ids. */
  const SAVED_ITEM_IDS = new Map([
    [ItemIdentifiers.TORAGS_PLATELEGS, ItemIdentifiers.TORAGS_PLATELEGS_100],
    [ItemIdentifiers.DRAGON_CHAINBODY, ItemIdentifiers.DRAGON_CHAINBODY_2],
  ]);
  /** What Cyrisus says of each place's piece when it is wrong. */
  const COMPLAINTS = {
    head: "I can't stand the item of headgear",
    body: "What's with the body armour?",
    legs: "I'd much rather have something else protecting my legs",
    feet: "The footwear has to go",
    weapon: "I'm not all that good at using the type of weapon",
  };
  /** The lines of the same talk that are only for a set with something wrong in it. */
  const NOT_YET_RIGHT = ["I've put the clothes back in the chest", "But not too good either", "Well, I'm confused, any tips?"];

  // 3634 values by combat style (cache: 1->3470 melee, 2->3471 caster,
  // 3->3469 ranger; 4-6 at the brazier).
  const CYRIS_OUTSIDE_VALUE = { melee: 1, mage: 2, ranged: 3 };
  const CYRIS_BRAZIER_VALUE = { melee: 4, mage: 5, ranged: 6 };
  const CYRIS_CONTENT_BY_STYLE = {
    melee: CYRISUS_MELEE_NPC_ID,
    mage: CYRISUS_CASTER_NPC_ID,
    ranged: CYRISUS_RANGER_NPC_ID,
  };

  const DREAM_ENTRY = new Location(1824, 5156, 2);
  /** The arena's whole floor on the map; nothing around it can be walked on. */
  const DREAM_ARENA = new Boundary(1809, 1840, 5136, 5167, 2);
  const PRAYER_REFUSED = "You can't use Prayer in the dream.";
  const DREAM_EXIT = new Location(2074, 3913, 0);
  const BOSS_TILES = [
    { x: 1824, y: 5144, z: 2 },
    { x: 1824, y: 5146, z: 2 },
    { x: 1824, y: 5150, z: 2 },
    { x: 1824, y: 5152, z: 2 },
  ];

  // Fight values from rsprox_transcripts/243/975051.txt (members, revision 243, 24 December 2026; values as quoted in
  // PR #10642's reviews, the transcript is not available to us): the first roar 10 ticks after the courage bar opens
  // (t3881, t3891), then a roar every 10 ticks while fewer than 4 Doubts stand, each with a Doubt about 4 after it
  // (t3891-3925), and none at 4 (t3921 to the boss's death at t3966); Cyrisus's courage fills with 250 damage, he
  // strikes once and it empties; he teleports, heals 3 and casts Vengeance while it fills. Ours: the Doubts' walk
  // radius, the ally's line and special cadences and the courage bar's slot.
  const FIRST_ROAR_TICKS = 10;
  const ROAR_EVERY_TICKS = 10;
  const DOUBT_AFTER_ROAR_TICKS = 4;
  const MAX_DOUBTS = 4;
  const DOUBT_WANDER_RADIUS = 5;
  const COURAGE_FULL = 250;
  const FIGHT_TICK_TICKS = 4;
  const ALLY_NOT_FULL_LINE_EVERY = 6;
  const ALLY_SPECIAL_EVERY = 8;
  const ALLY_HEAL = 3;
  const KEEP_TARGET_FLAG = "combat:keep-target";
  // dream_couragebar (520): its ten "couragebarN" layers (children 3, 5, ... 21) start hidden.
  const COURAGE_BAR = 520;
  const COURAGE_SEGMENTS = 10;
  const HUD_UID = (161 << 16) | 8;
  const OVERHEAD = {
    inadequacy: "cyrisus-courage-overhead-dialogue",
    attacking: "cyrisus-courage-overhead-dialogue-when-attacking",
    healing: "cyrisus-courage-overhead-dialogue-healing-the-player",
    teleporting: "cyrisus-courage-overhead-dialogue-teleporting",
    vengeance: "cyrisus-courage-overhead-dialogue-casting-vengeance",
    notFull: "cyrisus-courage-overhead-dialogue-randomly-when-courage-isn-t-full",
  };
  const ALLY_TILE = { x: 1821, y: 5155, z: 2 };
  const ALLY_TELEPORT_TILES = [
    { x: 1827, y: 5158, z: 2 },
    { x: 1821, y: 5142, z: 2 },
    { x: 1828, y: 5148, z: 2 },
    { x: 1822, y: 5162, z: 2 },
  ];
  const DOUBT_OFFSETS = [[-1, 0], [5, 0], [2, -1], [2, 5]];
  const ONEIROMANCER_TILE = { x: 2149, y: 3867 };
  const JACK_BANK_TILE = { x: 2099, y: 3919 };
  /** Jack's own booth in the Lunar Isle bank; the Sirsal Bankers serve the two west of it. */
  const JACK_BOOTH = { id: 16700, x: 2099, y: 3920 }; // lunar_moonclan_bankbooth
  const JACK_BOOTH_EMPTY = "There doesn't seem to be anyone working at this booth.";

  const RANDOM_CONVO_ACTIONS = new Set(["u0G8_8", "FGAqZp", "m-cazF", "o18slu", "g_2AMh"]);

  const HEALTH_ATTRIBUTE = "quest.dream_mentor.health";
  const SPIRIT_ATTRIBUTE = "quest.dream_mentor.spirit";
  const ARMAMENT_ATTRIBUTE = "quest.dream_mentor.armament";
  const LAST_FOOD_ATTRIBUTE = "quest.dream_mentor.last-food";
  const WOKEN_ATTRIBUTE = "quest.dream_mentor.woken";
  const NAME_KNOWN_ATTRIBUTE = "quest.dream_mentor.name-known";
  const CHECKPOINT_1_ATTRIBUTE = "quest.dream_mentor.spirit-checkpoint-1";
  const CHECKPOINT_2_ATTRIBUTE = "quest.dream_mentor.spirit-checkpoint-2";
  const CHEST_TAKEN_ATTRIBUTE = "quest.dream_mentor.chest-taken";
  const CHEST_ITEMS_ATTRIBUTE = "quest.dream_mentor.chest-items";
  const ARMOUR_STYLE_ATTRIBUTE = "quest.dream_mentor.armour-style";
  const CHECKPOINT_ATTRIBUTE = "quest.dream_mentor.gear-checkpoint";
  const FEAR_TOLD_ATTRIBUTE = "quest.dream_mentor.fear-told";
  const BANKER_INTRO_ATTRIBUTE = "quest.dream_mentor.banker-intro";
  const BRAZIER_ATTRIBUTE = "quest.dream_mentor.brazier-lit";
  const INTRO_PENDING_ATTRIBUTE = "quest.dream_mentor.intro-pending";
  const BOSS_INDEX_ATTRIBUTE = "quest.dream_mentor.boss-index";
  const CONVO_ATTRIBUTE = "quest.dream_mentor.convo-active";
  const COURAGE_ATTRIBUTE = "quest.dream_mentor.courage";

  const bosses = new WeakMap();
  const doubts = new WeakMap();
  const ally = new WeakMap();
  const fightAttempt = new WeakMap();
  const fightState = new WeakMap();
  let quest;
  const cyrisusBank = createCyrisusBank(api, { slotByItem: ARMOUR_SLOT_BY_ITEM, mayOpen: mayOpenBank, picks: chestItems, setPicks: setChestItems });

  // ==========================================================================
  // State helpers
  // ==========================================================================

  function stageOf(player) {
    return quest.getStage(player);
  }

  function setStage(player, value) {
    if (quest.getStage(player) === value) return;
    quest.setStage(player, value);
  }

  function numberAttribute(player, key) {
    const value = Number(player.getAttribute(key));
    return Number.isFinite(value) ? value : 0;
  }

  function healthOf(player) {
    return Math.max(0, Math.min(100, numberAttribute(player, HEALTH_ATTRIBUTE)));
  }

  function spiritOf(player) {
    return Math.max(0, Math.min(100, numberAttribute(player, SPIRIT_ATTRIBUTE)));
  }

  function armamentOf(player) {
    return Math.max(0, Math.min(100, numberAttribute(player, ARMAMENT_ATTRIBUTE)));
  }

  function setHealth(player, value) {
    const was = restored(player);
    player.setAttribute(HEALTH_ATTRIBUTE, value | 0);
    player.getPacketSender().sendVarbit(VARBIT_HEALTH, value | 0);
    publishProgress(player);
    admireIfRestored(player, was);
  }

  function setSpirit(player, value) {
    const was = restored(player);
    player.setAttribute(SPIRIT_ATTRIBUTE, value | 0);
    player.getPacketSender().sendVarbit(VARBIT_SPIRIT, value | 0);
    publishProgress(player);
    admireIfRestored(player, was);
  }

  /** Dressed, he admires himself as his health and spirit are both whole (975051 t2991-2994). */
  function admireIfRestored(player, wasRestored) {
    if (!wasRestored && restored(player) && stageOf(player) >= STAGE_DRESSED) ensureCaveCyrisus(player, ADMIRE_SEQ);
  }

  /** The main varbit has steps of the recovery that are no saved stage: sent as he gets better. */
  function publishProgress(player) {
    player.getPacketSender().sendVarbit(VARBIT_STAGE, nativeProgress(stageOf(player), player));
  }

  const restored = (player) => healthOf(player) >= 100 && spiritOf(player) >= 100;

  function addSpirit(player, amount) {
    setSpirit(player, Math.min(100, spiritOf(player) + amount));
  }

  function nameKnown(player) {
    return player.getAttribute(NAME_KNOWN_ATTRIBUTE) === true || stageOf(player) >= STAGE_NAMED;
  }

  const held = (player, itemId, amount = 1) =>
    player.getInventory().getAmount(itemId) >= amount;
  const banked = (player, itemId) => (player.getBanks?.() ?? []).some((bank) => bank?.getAmount?.(itemId) > 0);

  function hasAnyVial(player) {
    for (const itemId of VIAL_ITEM_IDS) if (held(player, itemId)) return true;
    return false;
  }

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function meetsRequirements(player) {
    return (
      questComplete(player, "lunar_diplomacy") &&
      questComplete(player, "eadgars_ruse") &&
      player.getSkillManager().getCombatLevel() >= COMBAT_REQUIREMENT
    );
  }

  function isEdible(itemId) {
    const actions = CacheDefinitions.getItem(itemId)?.inventoryActions ?? [];
    return actions.some((action) => typeof action === "string" && /^(eat|drink)$/i.test(action));
  }

  function resolvedObjectId(event) {
    if (typeof event.definition?.getId === "function") return event.definition.getId();
    const resolved = ObjectDefinition.forPlayer(event.objectId, event.player);
    return resolved?.getId?.() ?? event.objectId;
  }

  /**
   * The style whose levels give the player his combat level, weighed as Quest Helper's CyrisusArmourSet does.
   * Settled once Cyrisus is dressed; until then it follows the levels, as the set the guide marks does.
   */
  function armourStyle(player) {
    const dressed = stageOf(player) >= STAGE_DRESSED;
    const saved = player.getAttribute(ARMOUR_STYLE_ATTRIBUTE);
    if (dressed && ARMOUR_SETS[saved]) return saved;
    const skills = player.getSkillManager();
    const melee = skills.getMaxLevel(Skill.ATTACK) + skills.getMaxLevel(Skill.STRENGTH);
    const ranged = skills.getMaxLevel(Skill.RANGED) * 1.5;
    const magic = skills.getMaxLevel(Skill.MAGIC) * 1.5;
    let style = "mage";
    if (melee >= ranged && melee >= magic) style = "melee";
    else if (ranged > melee && ranged > magic) style = "ranged";
    if (dressed) player.setAttribute(ARMOUR_STYLE_ATTRIBUTE, style);
    return style;
  }

  function cyrisusNpcId(player) {
    return CYRIS_CONTENT_BY_STYLE[armourStyle(player)] ?? CYRISUS_MELEE_NPC_ID;
  }

  /** The cave form for his recovery: unconscious, barely conscious, sitting, standing bare, then dressed by style. */
  function caveCyrisusForm(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_DRESSED) return cyrisusNpcId(player);
    if (stage >= STAGE_ARMOUR) return CYRISUS_STANDING_NPC_ID;
    if (nameKnown(player)) return CYRISUS_SITTING_NPC_ID;
    if (player.getAttribute(WOKEN_ATTRIBUTE) === true) return FALLEN_MAN_BARE_NPC_ID;
    return FALLEN_MAN_NPC_ID;
  }

  function chestItems(player) {
    const raw = player.getAttribute(CHEST_ITEMS_ATTRIBUTE);
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(Object.entries(raw)
      .map(([slot, itemId]) => [slot, SAVED_ITEM_IDS.get(itemId) ?? itemId])
      .filter(([slot, itemId]) => ARMOUR_SLOT_BY_ITEM.get(itemId) === slot));
  }

  function setChestItems(player, items) {
    player.setAttribute(CHEST_ITEMS_ATTRIBUTE, items);
    sendChestVarbits(player);
  }

  /** What the chest holds or, once he is dressed, what he took from it: live keeps those values after the quest. */
  function sendChestVarbits(player) {
    const stage = stageOf(player);
    if (stage >= STAGE_DRESSED) cyrisusBank.sendVarbits(player, ARMOUR_SETS[armourStyle(player)]);
    else cyrisusBank.sendVarbits(player, stage === STAGE_ARMOUR ? chestItems(player) : {});
  }

  function mayOpenBank(player) {
    return stageOf(player) === STAGE_ARMOUR && held(player, CHEST_ITEM_ID);
  }

  const carriesArmour = (player) => held(player, CHEST_ITEM_ID) && Object.keys(chestItems(player)).length > 0;
  const pieceCorrect = (player, slot) => chestItems(player)[slot] === ARMOUR_SETS[armourStyle(player)][slot];
  const gearCorrect = (player) => Object.keys(COMPLAINTS).every((slot) => pieceCorrect(player, slot));

  function isBrazierLit(player) {
    if (player.getAttribute(BRAZIER_ATTRIBUTE) === true) return true;
    // Death clears the attribute but leaves varbit 2430 set, so recover the
    // attribute from the varbit here (mirrors LunarDiplomacy's isBrazierLit)
    // or the brazier reads "already lit" while the dialogue treats it as unlit.
    if (player.getPacketSender().getVarbit(VARBIT_BRAZIER_LIT) > 0) {
      player.setAttribute(BRAZIER_ATTRIBUTE, true);
      return true;
    }
    return false;
  }

  function variantSteps(variant) {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[variant];
    return Array.isArray(steps) ? steps : [];
  }

  function syncVarbits(player) {
    const sender = player.getPacketSender();
    const stage = stageOf(player);
    sender.sendVarbit(VARBIT_HEALTH, healthOf(player));
    sender.sendVarbit(VARBIT_SPIRIT, spiritOf(player));
    sender.sendVarbit(VARBIT_ARMAMENT, armamentOf(player));
    sender.sendVarbit(VARBIT_BANKER_INTRO, player.getAttribute(BANKER_INTRO_ATTRIBUTE) === true ? 1 : 0);
    sender.sendVarbit(VARBIT_DREAM_SEEN, stage >= STAGE_DREAM ? 1 : 0);
    sender.sendVarbit(VARBIT_DAMAGE_DEALT, courageOf(player));
    sendChestVarbits(player);
    const style = player.getAttribute(ARMOUR_STYLE_ATTRIBUTE);
    let cyris = 0;
    if (style && stage >= STAGE_FEAR && stage < STAGE_COMPLETE) {
      cyris =
        stage >= STAGE_POTION && stage < STAGE_DEFEATED
          ? CYRIS_BRAZIER_VALUE[style]
          : CYRIS_OUTSIDE_VALUE[style];
    }
    sender.sendVarbit(VARBIT_CYRIS_MULTI, cyris || 0);
    if (stage >= STAGE_STARTED) {
      sender.sendVarbit(VARBIT_BRAZIER_LIT, isBrazierLit(player) ? 1 : 0);
    }
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I found a fallen man in the caves north of the Lunar Isle mine</str>",
        "<str>and helped him recover. His name was Cyrisus.</str>",
        "<str>He was afraid of combat, so the Oneiromancer and I helped him</str>",
        "<str>enter a shared dream, where he conquered his fears.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_DEFEATED) {
      return [
        "<str>I helped Cyrisus recover in the Lunar Isle mine and face his</str>",
        "<str>fear of combat in a shared dream.</str></str>",
        "",
        "I should speak to the <col=800000>Oneiromancer</col> about what we achieved.",
      ];
    }
    if (stage >= STAGE_DREAM) {
      return [
        "<str>I helped Cyrisus recover in the Lunar Isle mine and make the</str>",
        "<str>Potion of Shared Dreaming.</str></str>",
        "",
        "I must defeat the monsters of <col=800000>Cyrisus's</col> fears in the dream:",
        "the <col=800000>Inadequacy</col>, the <col=800000>Everlasting</col>, the <col=800000>Untouchable</col>",
        "and the <col=800000>Illusive</col>.",
      ];
    }
    if (stage >= STAGE_POTION) {
      return [
        "<str>I helped Cyrisus recover in the Lunar Isle mine and the</str>",
        "<str>Oneiromancer agreed to help him face his fear of combat.</str></str>",
        "",
        "I should light the <col=800000>ceremonial brazier</col> in the <col=800000>Dream Hall</col> with a",
        "tinderbox and speak to <col=800000>Cyrisus</col> beside it to enter the dream.",
      ];
    }
    if (stage >= STAGE_VIAL) {
      return [
        "<str>I helped Cyrisus recover in the Lunar Isle mine and the</str>",
        "<str>Oneiromancer agreed to help him face his fear of combat.</str></str>",
        "",
        "I need to make the <col=800000>Potion of Shared Dreaming</col>: water, goutweed",
        "and a ground astral rune in the <col=800000>dream vial</col>.",
      ];
    }
    if (stage >= STAGE_FEAR) {
      return [
        "<str>I helped Cyrisus recover and gave him a set of armour from</str>",
        "<str>his bank chest.</str></str>",
        "",
        "Cyrisus told me he is afraid of combat. I should meet him at the",
        "<col=800000>Oneiromancer</col> south-east of the Lunar Isle bank.",
      ];
    }
    if (stage >= STAGE_DRESSED && !restored(player)) {
      return [
        "<str>I found a fallen man in the caves north of the Lunar Isle mine</str>",
        "<str>and helped him recover. His name was Cyrisus.</str></str>",
        "",
        "Cyrisus likes the armour I brought, but is not well yet. I still",
        "need to improve his <col=800000>health</col> and <col=800000>spirit</col>.",
      ];
    }
    if (stage >= STAGE_DRESSED) {
      return [
        "<str>I found a fallen man in the caves north of the Lunar Isle mine</str>",
        "<str>and helped him recover. His name was Cyrisus.</str></str>",
        "",
        "Cyrisus likes the armour I brought. I should speak to him again",
        "about his fear of combat.",
      ];
    }
    if (stage >= STAGE_ARMOUR) {
      return [
        "<str>I found a fallen man in the caves north of the Lunar Isle mine</str>",
        "<str>and helped him recover. His name was Cyrisus.</str></str>",
        "",
        "Cyrisus needs armour before he can leave. I should talk to",
        "<col=800000>'Bird's-Eye' Jack</col> at the <col=800000>Lunar Isle bank</col> about his chest.",
      ];
    }
    if (stage >= STAGE_NAMED) {
      return [
        "<str>I found a fallen man in the caves north of the Lunar Isle mine</str>",
        "<str>and helped him recover. His name is Cyrisus.</str></str>",
        "",
        "I still need to improve his <col=800000>health</col> and <col=800000>spirit</col>.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "<str>I found a fallen man in the caves north of the Lunar Isle mine</str>",
        "<str>and agreed to help him.</str></str>",
        "",
        "He needs food to improve his <col=800000>health</col> and conversation to lift",
        "his <col=800000>spirit</col>.",
      ];
    }
    return [
      "I can start this quest by talking to the <col=800000>fallen man</col> in the",
      "caves north of the <col=800000>Lunar Isle mine</col>.",
      "",
      "I must have completed <col=800000>Lunar Diplomacy</col> and <col=800000>Eadgar's Ruse</col>",
      "and have a combat level of 85.",
    ];
  }

  // ==========================================================================
  // Recovery: feeding and conversation
  // ==========================================================================

  function randomSpiritMenu() {
    const steps = variantSteps("spirit-possible-conversations");
    const menus = steps.filter(
      (step) => step?.type === "choice" && Array.isArray(step.options) && step.options.length
    );
    return menus.length ? [menus[Math.floor(Math.random() * menus.length)]] : [];
  }

  function startSpiritConversation(player) {
    const menu = randomSpiritMenu();
    if (!menu.length) return;
    player.setAttribute(CONVO_ATTRIBUTE, true);
    startTranscript(api, player, FALLEN_MAN_NPC_ID, PAGE, "spirit-possible-conversations", () => menu);
  }

  function recoveryChat(player, npcId) {
    const health = healthOf(player);
    const spirit = spiritOf(player);
    if (!nameKnown(player)) {
      if (health >= NAME_HEALTH && spirit >= NAME_SPIRIT) {
        player.setAttribute(NAME_KNOWN_ATTRIBUTE, true);
        setStage(player, STAGE_NAMED);
        ensureCaveCyrisus(player, SIT_UP_TRANSITION_SEQ);
        startTranscript(api, player, npcId, PAGE, "spirit-reaching-food-and-spirit-threshold");
        return;
      }
      if (spirit >= CHECKPOINT_1_SPIRIT && player.getAttribute(CHECKPOINT_1_ATTRIBUTE) !== true) {
        player.setAttribute(CHECKPOINT_1_ATTRIBUTE, true);
        publishProgress(player);
        startTranscript(api, player, npcId, PAGE, "spirit-checkpoint-reached");
        return;
      }
    } else {
      if (health >= ARMOUR_HEALTH && spirit >= ARMOUR_SPIRIT) {
        setStage(player, STAGE_ARMOUR);
        ensureCaveCyrisus(player, STAND_UP_TRANSITION_SEQ);
        startTranscript(api, player, npcId, PAGE, "spirit-reaching-both-thresholds-again");
        return;
      }
      if (spirit >= CHECKPOINT_2_SPIRIT && player.getAttribute(CHECKPOINT_2_ATTRIBUTE) !== true) {
        player.setAttribute(CHECKPOINT_2_ATTRIBUTE, true);
        startTranscript(api, player, npcId, PAGE, "spirit-checkpoint-reached-2");
        return;
      }
    }
    startSpiritConversation(player);
  }

  function feedFallenMan(player, npcId, itemId) {
    if (!isEdible(itemId)) {
      startTranscript(api, player, npcId, PAGE, "recovery-using-inedible-items-on-him");
      return;
    }
    if (healthOf(player) >= 100) {
      startTranscript(api, player, npcId, PAGE, "spirit-using-food-on-him-after-reaching-food-threshold");
      return;
    }
    if (player.getAttribute(LAST_FOOD_ATTRIBUTE) === itemId) {
      startTranscript(
        api,
        player,
        npcId,
        PAGE,
        nameKnown(player)
          ? "spirit-feeding-him-something-he-recently-ate-after-learning-his-name"
          : "recovery-feeding-him-something-he-recently-ate"
      );
      return;
    }
    if (!held(player, itemId)) return;
    player.getInventory().deleteNumber(itemId, 1);
    player.setAttribute(LAST_FOOD_ATTRIBUTE, itemId);
    const health = Math.min(100, healthOf(player) + HEALTH_PER_FOOD);
    const wakes = player.getAttribute(WOKEN_ATTRIBUTE) !== true && health >= WAKE_HEALTH;
    if (wakes) player.setAttribute(WOKEN_ATTRIBUTE, true);
    setHealth(player, health);
    if (wakes) {
      ensureCaveCyrisus(player, WAKE_TRANSITION_SEQ);
      startTranscript(api, player, npcId, PAGE, "recovery-waking-up");
      return;
    }
    startTranscript(
      api,
      player,
      npcId,
      PAGE,
      nameKnown(player)
        ? "spirit-using-edible-items-on-him-after-learning-his-name"
        : "recovery-using-edible-items-on-him"
    );
  }

  // ==========================================================================
  // Talk-to: the cave NPCs
  // ==========================================================================

  function talkCaveNpc(event) {
    const { player, npcId } = event;
    if (!CAVE_NPC_IDS.has(npcId)) return false;
    if (quest.isComplete(player)) {
      startTranscript(api, player, npcId, PAGE, "gearing-up-talking-to-cyrisus-again-2");
      return;
    }
    const stage = stageOf(player);
    if (stage === 0) {
      startTranscript(api, player, npcId, PAGE, "starting-off");
      return;
    }
    if (stage >= STAGE_FEAR) {
      startTranscript(api, player, npcId, PAGE, "gearing-up-talking-to-cyrisus-again-2");
      return;
    }
    if (stage >= STAGE_ARMOUR) {
      talkCaveNpcAtArmour(player, npcId);
      return;
    }
    if (player.getAttribute(WOKEN_ATTRIBUTE) !== true) {
      startTranscript(api, player, npcId, PAGE, "starting-off-talking-to-the-fallen-man");
      return;
    }
    recoveryChat(player, npcId);
  }

  /** What a transcript of Cyrisus being shown a chest answers to each place's piece, in the order it names them. */
  function verdicts(variant) {
    const steps = variantSteps(variant);
    const first = steps.findIndex((step) => step?.player === "There is...") + 1;
    return first > 0 ? Object.keys(COMPLAINTS).map((_, index) => steps[first + index * 2 + 1]) : [];
  }

  /** The talk over NPC Contact about the chest the player carries, piece by piece. */
  function judgeChest(player) {
    const stored = chestItems(player);
    const wrong = verdicts("gearing-up-showing-him-gear-through-astral-contact");
    wrong[3] = wrong[2]; // boots: the example's were right
    startTranscript(api, player, CYRISUS_SITTING_NPC_ID, PAGE, "gearing-up-showing-him-the-correct-gear-through-npc-contract", (steps) => {
      const right = verdicts("gearing-up-showing-him-the-correct-gear-through-npc-contract");
      const first = steps.findIndex((step) => step?.player === "There is...") + 1;
      const pieces = Object.keys(COMPLAINTS).flatMap((slot, index) => (stored[slot]
        ? [{ player: ItemDefinition.forId(stored[slot]).getName() }, (pieceCorrect(player, slot) ? right : wrong)[index]] : []));
      return [...steps.slice(0, first), ...pieces, ...steps.slice(first + right.length * 2)];
    });
  }

  /** Cyrisus on NPC Contact during the armour errand: his "visit the bank" lines, or what he thinks of the chest. */
  function contactCyrisus(event) {
    if (event.contactId !== 13 || event.handled) return;
    const { player } = event;
    if (stageOf(player) !== STAGE_ARMOUR) return;
    event.handled = true;
    if (carriesArmour(player)) {
      judgeChest(player);
      return;
    }
    startTranscript(api, player, CYRISUS_SITTING_NPC_ID, PAGE, "gearing-up-astral-contacting-cyrisus");
  }

  function talkCaveNpcAtArmour(player, npcId) {
    const stage = stageOf(player);
    if (stage === STAGE_ARMOUR) {
      if (!carriesArmour(player)) {
        startTranscript(api, player, npcId, PAGE, "gearing-up-talking-to-cyrisus-again");
        return;
      }
      startTranscript(api, player, npcId, PAGE, "gearing-up-bringing-him-gear-in-person");
      return;
    }
    if (!player.getAttribute(CHECKPOINT_ATTRIBUTE)) {
      player.setAttribute(CHECKPOINT_ATTRIBUTE, true);
      startTranscript(api, player, npcId, PAGE, "gearing-up-checkpoint-reached");
      return;
    }
    if (!restored(player)) {
      startSpiritConversation(player);
      return;
    }
    if (!player.getAttribute(FEAR_TOLD_ATTRIBUTE)) {
      startTranscript(api, player, npcId, PAGE, "gearing-up-fully-restored");
      return;
    }
    startTranscript(api, player, npcId, PAGE, "gearing-up-talking-to-cyrisus-again-2");
  }

  // ==========================================================================
  // Talk-to: Cyrisus outside the cave
  // ==========================================================================

  function talkCyrisus(event) {
    const { player, npcId } = event;
    // His cave figure shares the outside forms' name and, once dressed, their
    // ids: the player's own cave figure (and any pre-fear dressed form) takes
    // the cave talk, the Oneiromancer's and brazier multis the outside talk.
    if (npcId === CYRISUS_SITTING_NPC_ID || npcId === CYRISUS_STANDING_NPC_ID
      || (event.npc && ownedCaveCyrisus(player) === event.npc)
      || (OUTSIDE_CYRISUS_IDS.has(npcId) && stageOf(player) < STAGE_FEAR)) {
      return talkCaveNpc(event);
    }
    if (!OUTSIDE_CYRISUS_IDS.has(npcId)) return false;
    const stage = stageOf(player);
    // From the potion until his fears are conquered the one by the brazier is the only one shown (dream_cyris_multi 4-6).
    if (stage === STAGE_POTION) {
      startTranscript(api, player, npcId, PAGE, "dream-mentoring-talking-to-cyrisus-next-to-the-brazier");
      return;
    }
    if (stage === STAGE_DREAM) {
      startTranscript(api, player, npcId, PAGE, isBrazierLit(player)
        ? "cyrisus-courage-re-entering-the-dream-after-leaving"
        : "cyrisus-courage-trying-to-re-enter-with-the-brazier-unlit");
      return;
    }
    if (stage === STAGE_FEAR || stage === STAGE_VIAL) {
      startTranscript(api, player, npcId, PAGE, "dream-mentoring-talking-to-cyrisus-next-to-the-oneiromancer-first");
      return;
    }
    if (stage >= STAGE_DEFEATED) {
      startTranscript(api, player, npcId, PAGE, "finishing-up-talking-to-cyrisus-after-conquering-his-fears");
      return;
    }
    startTranscript(api, player, npcId, PAGE, "dream-mentoring-talking-to-cyrisus-next-to-the-oneiromancer-first");
  }

  // ==========================================================================
  // Talk-to: 'Bird's-Eye' Jack
  // ==========================================================================

  function talkJack(event) {
    const { player, npcId } = event;
    if (npcId !== JACK_NPC_ID) return false;
    const stage = stageOf(player);
    if (stage < STAGE_ARMOUR || stage >= STAGE_COMPLETE) return false;
    if (player.getAttribute(CHEST_TAKEN_ATTRIBUTE) !== true) {
      startTranscript(api, player, npcId, PAGE, "gearing-up-talking-to-birds-eye-jack");
      return;
    }
    if (stage === STAGE_ARMOUR) {
      const lost = !held(player, CHEST_ITEM_ID) && !banked(player, CHEST_ITEM_ID);
      startTranscript(api, player, npcId, PAGE, lost
        ? "gearing-up-getting-a-new-chest-after-losing-it" : "gearing-up-reopening-his-bank-with-the-chest-in-your-inventory");
      return;
    }
    if (stage >= STAGE_FEAR || restored(player)) {
      startTranscript(api, player, npcId, PAGE, "gearing-up-talking-to-birds-eye-jack-2");
      return;
    }
    // Without "Cyrisus in the mine", whose answer on this page is that he is back to full health.
    startTranscript(api, player, npcId, JACK_PAGE, "at-lunar-isle-bank",
      ([menu]) => menu.options.find((option) => option.text === "Using the bank").steps);
  }

  /**
   * The world's Jack (placeholder 6126) transforms to 3472 on the bank-counter
   * tile 2099,3921, which is not reachable, so the gear steps spawn an
   * owner-only 3472 on the walkable bank floor instead.
   */
  function ownedJack(player) {
    const world = api.getWorld();
    if (!world?.getNpcs) return null;
    for (const npc of (world.getNpcsOwnedBy?.(player) ?? world.getNpcs())) {
      if (npc?.getId?.() === JACK_NPC_ID && npc.getOwner?.() === player) return npc;
    }
    return null;
  }

  /** Nobody stands behind Jack's booth until the quest brings him there (rsprox, a Lunar Diplomacy run: the line below). */
  function jackBoothClosed(player, object) {
    const location = object?.getLocation?.();
    return object?.getId?.() === JACK_BOOTH.id && location?.getX() === JACK_BOOTH.x && location?.getY() === JACK_BOOTH.y
      && !quest.isComplete(player) && stageOf(player) < STAGE_ARMOUR;
  }

  function answerBoothClosed(request) {
    if (!request.player || !jackBoothClosed(request.player, request.object)) return;
    request.closed = true;
    request.message = JACK_BOOTH_EMPTY; // for an item used on it; useJackBooth answers its options
  }

  function useJackBooth(event) {
    if (!jackBoothClosed(event.player, event.object)) return false;
    event.player.sendMessage(JACK_BOOTH_EMPTY);
    return true;
  }

  function ensureJack(player) {
    if (quest.isComplete(player) || stageOf(player) < STAGE_ARMOUR) {
      removeOwnedJack(player);
      return;
    }
    const existing = ownedJack(player);
    if (existing) {
      const location = existing.getLocation?.();
      if (location?.getX?.() === JACK_BANK_TILE.x && location?.getY?.() === JACK_BANK_TILE.y) return;
      api.removeNpc(existing);
    }
    api.spawnNpc({
      id: JACK_NPC_ID,
      x: JACK_BANK_TILE.x,
      y: JACK_BANK_TILE.y,
      z: 0,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
  }

  function removeOwnedJack(player) {
    const npc = ownedJack(player);
    if (npc) api.removeNpc(npc);
  }

  /**
   * The world's cave man is one fixed 3465 for everybody (npc-spawns.json,
   * no multinpc over him), so his recovery form is the player's own figure
   * on that tile, as with Jack above; the world copy never spawns.
   */
  function ownedCaveCyrisus(player) {
    const world = api.getWorld();
    if (!world?.getNpcs) return null;
    for (const npc of (world.getNpcsOwnedBy?.(player) ?? world.getNpcs())) {
      if (CAVE_NPC_IDS.has(npc?.getId?.()) && npc.getOwner?.() === player) return npc;
    }
    return null;
  }

  function ensureCaveCyrisus(player, transitionSeq) {
    // Away from the cave (login elsewhere, a stage change over NPC Contact) there is nobody to show.
    if (!CAVE_AREA.inside(player.getLocation())) {
      removeOwnedCaveCyrisus(player);
      return null;
    }
    const formId = caveCyrisusForm(player);
    const existing = ownedCaveCyrisus(player);
    let npc = existing;
    const atTile = existing?.getLocation?.()?.getX?.() === CAVE_CYRISUS_TILE.x
      && existing?.getLocation?.()?.getY?.() === CAVE_CYRISUS_TILE.y;
    if (!existing || existing.getId?.() !== formId || !atTile) {
      if (existing) api.removeNpc(existing);
      npc = api.spawnNpc({
        id: formId,
        x: CAVE_CYRISUS_TILE.x,
        y: CAVE_CYRISUS_TILE.y,
        z: CAVE_CYRISUS_TILE.z,
        wanderRadius: 0,
        owner: player,
        ownerOnly: true,
      });
    }
    if (npc && transitionSeq) npc.performAnimation?.(new Animation(transitionSeq));
    return npc;
  }

  function removeOwnedCaveCyrisus(player) {
    const npc = ownedCaveCyrisus(player);
    if (npc) api.removeNpc(npc);
  }

  // ==========================================================================
  // Talk-to: the Oneiromancer
  // ==========================================================================

  function talkOneiromancer(event) {
    const { player, npcId } = event;
    if (npcId !== ONEIROMANCER_NPC_ID) return false;
    const stage = stageOf(player);
    if (stage < STAGE_FEAR || stage >= STAGE_COMPLETE) return false;
    if (stage === STAGE_FEAR) {
      startTranscript(api, player, npcId, PAGE, "dream-mentoring");
      return;
    }
    if (stage === STAGE_VIAL) {
      if (held(player, DREAM_POTION_ITEM_ID)) {
        startTranscript(api, player, npcId, PAGE, "dream-mentoring-talking-to-the-oneiromancer-after-making-the-potion");
        return;
      }
      if (hasAnyVial(player)) {
        startTranscript(api, player, npcId, PAGE, "dream-mentoring-talking-to-the-oneiromancer-again");
        return;
      }
      startTranscript(api, player, npcId, PAGE, "dream-mentoring-getting-a-new-dream-vial-if-lost");
      return;
    }
    if (stage === STAGE_POTION) {
      startTranscript(api, player, npcId, PAGE, "dream-mentoring-talking-to-the-oneiromancer-after-making-the-potion");
      return;
    }
    if (stage === STAGE_DREAM) {
      startTranscript(api, player, npcId, PAGE, "cyrisus-courage-talking-to-the-oneiromancer-after-entering-the-dream");
      return;
    }
    startTranscript(api, player, npcId, PAGE, "finishing-up-talking-to-the-oneiromancer");
  }

  // ==========================================================================
  // The dream
  // ==========================================================================

  /**
   * The world's own Inadequacy stands where the dreamer's does, and the world's
   * fallen man is one fixed 3465 where each player's recovering Cyrisus stands.
   * World NPCs come as somebody nears them, so both are kept from coming at
   * all: removed on the way in, the Inadequacy came back beside the dreamer's.
   */
  function keepWorldCopiesOut(event) {
    if (event.npcId === INADEQUACY_NPC_ID || event.npcId === FALLEN_MAN_NPC_ID) event.allow = false;
  }

  const aliveNpc = (npc) => !!npc && npc.isRegistered?.() === true && npc.getHitpoints?.() > 0;

  function despawnDoubts(player) {
    const set = doubts.get(player);
    if (set) {
      for (const npc of set) api.removeNpc(npc);
      doubts.delete(player);
    }
  }

  /**
   * Every fight exit (lectern, death, logout, reset) takes the boss, its Doubts and Cyrisus with it,
   * the untracked ones too: a boss just killed is no longer tracked but stays in the world through its
   * death. Winning (`sweep` false) leaves the last boss to finish dying where it fell.
   */
  function despawnBosses(player, sweep = true) {
    fightAttempt.set(player, (fightAttempt.get(player) ?? 0) + 1);
    const npc = bosses.get(player);
    if (npc) api.removeNpc(npc);
    bosses.delete(player);
    despawnDoubts(player);
    const friend = ally.get(player);
    if (friend) api.removeNpc(friend);
    ally.delete(player);
    closeCourageBar(player);
    if (sweep) reconcileBosses(player);
  }

  /**
   * Removes this player's arena bosses, tracked or not. A boss left over from
   * an earlier visit (or from before a relog, when its owner object is no
   * longer registered) would otherwise pile up on re-entry and answer
   * "This npc was not spawned for you".
   */
  function reconcileBosses(player) {
    const world = api.getWorld();
    if (world?.getNpcs) {
      for (const npc of world.getNpcs()) {
        if (!npc) continue;
        const id = npc.getId?.();
        if (!BOSS_ORDER.includes(id) && id !== A_DOUBT_NPC_ID && !CYRISUS_BATTLE_IDS.includes(id)) continue;
        const owner = npc.getOwner?.();
        if (owner === player || (owner && owner.isRegistered?.() === false)) api.removeNpc(npc);
      }
    }
    bosses.delete(player);
    doubts.delete(player);
    ally.delete(player);
  }

  /**
   * The first spoken line of an overhead variant, resolving its call branches
   * and random picks the way the dialogue runtime does. forceChat is how the
   * runtime speaks overhead lines over a bound NPC (NpcDialogues), and how
   * other quest fights play theirs; startTranscript would replace whatever
   * dialogue the player is in. Returns null when the variant has no line.
   */
  function overheadText(steps, player, branches, depth = 0) {
    if (depth > 4 || !Array.isArray(steps)) return null;
    for (const step of steps) {
      if (step?.type === "line" && step.text) {
        const name = player.getDisplayName?.() ?? player.getUsername?.() ?? "";
        return String(step.text).replace(/\[player ?name\]|<player ?name>/gi, name);
      }
      if (step?.type === "call" && branches?.[step.branch]) {
        const text = overheadText(branches[step.branch], player, branches, depth + 1);
        if (text) return text;
      }
      if (step?.type === "random" && Array.isArray(step.options) && step.options.length) {
        const pick = step.options[Math.floor(Math.random() * step.options.length)];
        const text = overheadText(pick.steps, player, branches, depth + 1);
        if (text) return text;
      }
    }
    return null;
  }

  /** Speaks a variant's line overhead on `npc`; no NPC present, no line. */
  function sayOverhead(npc, variant, player) {
    if (!aliveNpc(npc)) return;
    const record = loadTranscripts(api)?.[PAGE];
    const text = overheadText(record?.variants?.[variant], player, record?.branches);
    if (text) npc.forceChat?.(text);
  }

  function spawnAlly(player) {
    const existing = ally.get(player);
    if (aliveNpc(existing)) return existing;
    const npc = api.spawnNpc({
      id: BATTLE_CYRISUS_BY_STYLE[armourStyle(player)] ?? CYRISUS_BATTLE_IDS[1],
      x: ALLY_TILE.x,
      y: ALLY_TILE.y,
      z: ALLY_TILE.z,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (npc) {
      // Without it the open-world leash cancels his blow on a boss standing far from his own tile.
      npc.setFlag(KEEP_TARGET_FLAG, true);
      ally.set(player, npc);
    }
    return npc;
  }

  function spawnDoubt(player, boss) {
    const set = doubts.get(player) ?? new Set();
    const at = boss.getLocation();
    const [dx, dy] = DOUBT_OFFSETS[set.size % DOUBT_OFFSETS.length];
    const npc = api.spawnNpc({
      id: A_DOUBT_NPC_ID,
      x: at.getX() + dx,
      y: at.getY() + dy,
      z: at.getZ(),
      wanderRadius: DOUBT_WANDER_RADIUS,
      owner: player,
      ownerOnly: true,
    });
    if (npc) {
      set.add(npc);
      doubts.set(player, set);
    }
    return npc;
  }

  function spawnBoss(player, index) {
    const tile = BOSS_TILES[index] ?? BOSS_TILES[0];
    const npc = api.spawnNpc({
      id: BOSS_ORDER[index],
      x: tile.x,
      y: tile.y,
      z: tile.z,
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (npc) bosses.set(player, npc);
    player.setAttribute(BOSS_INDEX_ATTRIBUTE, index);
    return npc;
  }

  function enterDream(player) {
    const stage = stageOf(player);
    if (stage !== STAGE_POTION && stage !== STAGE_DREAM) return;
    reconcileBosses(player);
    if (held(player, DREAM_POTION_ITEM_ID)) player.getInventory().deleteNumber(DREAM_POTION_ITEM_ID, 1);
    player.moveTo(DREAM_ENTRY);
    if (stage < STAGE_DREAM) {
      setStage(player, STAGE_DREAM);
      player.setAttribute(INTRO_PENDING_ATTRIBUTE, true);
    }
    // A fresh entry restarts the fight and his courage from the beginning
    // (Wiki: leaving restarts the whole fight from The Inadequacy).
    player.setAttribute(BOSS_INDEX_ATTRIBUTE, 0);
    player.setAttribute(COURAGE_ATTRIBUTE, 0);
    player.getPacketSender().sendVarbit(VARBIT_DAMAGE_DEALT, 0);
    spawnBoss(player, 0);
    spawnAlly(player);
    startFightLoop(player);
  }

  function leaveDream(player) {
    despawnBosses(player);
    player.setAttribute(BOSS_INDEX_ATTRIBUTE, 0);
    player.moveTo(DREAM_EXIT);
  }

  class DreamArena extends Area {
    postEnter(mobile) {
      if (mobile.isPlayer()) PrayerHandler.deactivatePrayers(mobile);
    }

    canTeleport(player) {
      return refuseTeleport(api.core, player);
    }

    /** 975051: the multi-combat marker shows for the whole dream, so Cyrisus and the Doubts never lock the boss. */
    isMulti() {
      return true;
    }
  }

  /** The player's own cave figure comes and goes with them, as a world NPC comes into view. */
  class FallenManCave extends Area {
    postEnter(mobile) {
      if (mobile.isPlayer()) ensureCaveCyrisus(mobile);
    }

    postLeave(mobile) {
      if (mobile.isPlayer()) removeOwnedCaveCyrisus(mobile);
    }
  }

  const inArena = (player) => DREAM_ARENA.inside(player.getLocation());

  function refusePrayer(event) {
    if (!inArena(event.player)) return;
    event.disabled = true;
    event.message = PRAYER_REFUSED;
  }

  const courageOf = (player) => Math.max(0, Math.min(COURAGE_FULL, numberAttribute(player, COURAGE_ATTRIBUTE)));

  function setCourage(player, value) {
    player.setAttribute(COURAGE_ATTRIBUTE, Math.min(COURAGE_FULL, value));
    player.getPacketSender().sendVarbit(VARBIT_DAMAGE_DEALT, courageOf(player));
    drawCourageBar(player);
  }

  function drawCourageBar(player) {
    const filled = Math.floor((courageOf(player) * COURAGE_SEGMENTS) / COURAGE_FULL);
    const sender = player.getPacketSender();
    for (let segment = 1; segment <= COURAGE_SEGMENTS; segment++) {
      sender.sendInterfaceDisplayState((COURAGE_BAR << 16) | (1 + 2 * segment), segment > filled);
    }
  }

  function openCourageBar(player) {
    player.getPacketSender().sendSubInterface(HUD_UID, COURAGE_BAR, 1);
    drawCourageBar(player);
  }

  function closeCourageBar(player) {
    const sender = player.getPacketSender();
    const mount = sender.getSubInterfaceAt?.(HUD_UID);
    if (mount?.groupId === COURAGE_BAR) sender.closeSubInterfaceMount(mount);
  }

  /**
   * The fight's timers: the Inadequacy's roars and the Doubts that follow them,
   * and Cyrisus's part. Every step rechecks this attempt, the stage, the arena
   * and that the actors are still standing; leaving by any exit bumps the
   * attempt and takes the NPCs, so a stale timer does nothing.
   */
  function startFightLoop(player) {
    const attempt = (fightAttempt.get(player) ?? 0) + 1;
    fightAttempt.set(player, attempt);
    fightState.set(player, { lineIn: 0, specialIn: 0, specialStep: 0, teleportStep: 0 });
    openCourageBar(player);
    const running = () => fightAttempt.get(player) === attempt && player.isRegistered?.() !== false
      && player.getHitpoints?.() > 0 && stageOf(player) === STAGE_DREAM && inArena(player);
    const after = (ticks, run) => TaskManager.submit(new CountdownTask(player, ticks, run));

    /** Doubts of this fight still standing; the dead ones are dropped from the set. */
    const standing = () => {
      const living = doubts.get(player);
      if (living) for (const npc of [...living]) if (!aliveNpc(npc)) living.delete(npc);
      return living?.size ?? 0;
    };

    // The roar is the summons: at the cap he stays silent and looks again ten ticks on.
    const roar = () => {
      const boss = bosses.get(player);
      if (!running() || !aliveNpc(boss) || boss.getId?.() !== INADEQUACY_NPC_ID) return;
      if (standing() < MAX_DOUBTS) {
        sayOverhead(boss, OVERHEAD.inadequacy, player);
        after(DOUBT_AFTER_ROAR_TICKS, () => {
          if (!running() || bosses.get(player) !== boss || !aliveNpc(boss)) return;
          if (standing() < MAX_DOUBTS) spawnDoubt(player, boss);
        });
      }
      after(ROAR_EVERY_TICKS, roar);
    };

    const tick = () => {
      if (fightAttempt.get(player) !== attempt) return;
      if (player.isRegistered?.() === false || player.getHitpoints?.() <= 0) return;
      if (!running()) {
        despawnBosses(player);
        return;
      }
      after(FIGHT_TICK_TICKS, tick);
      const state = fightState.get(player);
      // Ours: he is put back if he fell; no source has him die in the dream.
      const friend = aliveNpc(ally.get(player)) ? ally.get(player) : spawnAlly(player);
      if (!state || !aliveNpc(friend)) return;
      const boss = bosses.get(player);
      const bossAlive = aliveNpc(boss) ? boss : null;
      const combat = friend.getCombat();
      if (courageOf(player) < COURAGE_FULL) {
        if (combat.getTarget()) combat.reset();
        if (++state.lineIn >= ALLY_NOT_FULL_LINE_EVERY) {
          state.lineIn = 0;
          sayOverhead(friend, OVERHEAD.notFull, player);
        }
      } else if (bossAlive && combat.getTarget() !== bossAlive) {
        combat.attack(bossAlive);
        sayOverhead(friend, OVERHEAD.attacking, player);
      }
      if (++state.specialIn < ALLY_SPECIAL_EVERY) return;
      state.specialIn = 0;
      const step = state.specialStep++ % 3;
      if (step === 0) {
        const tile = ALLY_TELEPORT_TILES[state.teleportStep++ % ALLY_TELEPORT_TILES.length];
        friend.moveTo(new Location(tile.x, tile.y, tile.z));
        sayOverhead(friend, OVERHEAD.teleporting, player);
      } else if (step === 1) {
        const maxHp = player.getSkillManager().getMaxLevel(Skill.HITPOINTS);
        if (player.getHitpoints() < maxHp) {
          player.setHitpoints(Math.min(maxHp, player.getHitpoints() + ALLY_HEAL));
          sayOverhead(friend, OVERHEAD.healing, player);
        }
      } else if (!player.hasVengeanceReturn?.() && typeof player.setHasVengeance === "function") {
        // Vengeance Other: the same effect the spell puts on its target.
        player.setHasVengeance(true);
        sayOverhead(friend, OVERHEAD.vengeance, player);
      }
    };
    after(FIRST_ROAR_TICKS, roar);
    after(FIGHT_TICK_TICKS, tick);
  }

  /** The player's blows on a fight NPC build Cyrisus's courage; Cyrisus's blow on the boss spends it. */
  function noteFightDamage({ attacker, target, hit }) {
    if (!attacker || !target) return;
    if (attacker.isNpc?.()) {
      noteAllyBlow(attacker, target, hit);
      return;
    }
    const player = attacker;
    if (!player.isPlayer?.() || stageOf(player) !== STAGE_DREAM || !inArena(player)) return;
    if (target !== bosses.get(player) && !doubts.get(player)?.has(target)) return;
    const damage = Math.max(0, Number(hit?.getTotalDamage?.() ?? 0));
    if (damage) setCourage(player, courageOf(player) + damage);
  }

  function noteAllyBlow(friend, target, hit) {
    const player = friend.getOwner?.();
    if (!player || ally.get(player) !== friend || bosses.get(player) !== target) return;
    // His damage counts for the dreamer, so a boss he alone finishes still pays out its death.
    const damage = Number(hit?.getTotalDamage?.() ?? 0);
    if (damage > 0) target.getCombat().addDamage(player, damage);
    friend.getCombat().reset();
    setCourage(player, 0);
  }

  function respawnDreamBossOnLogin(player) {
    if (stageOf(player) !== STAGE_DREAM) return;
    const location = player.getLocation();
    if (location.getZ() !== 2 || location.getY() < 5000) return;
    reconcileBosses(player);
    const index = Math.max(0, Math.min(BOSS_ORDER.length - 1, numberAttribute(player, BOSS_INDEX_ATTRIBUTE)));
    spawnBoss(player, index);
    // Doubts restart fresh on a relog; his courage is kept (ours).
    spawnAlly(player);
    startFightLoop(player);
  }

  // ==========================================================================
  // NPC dialogue conditions
  // ==========================================================================

  function answerCondition(event) {
    const { player, stepId } = event;
    switch (stepId) {
      case "akU__u":
      case "huoan9":
      case "TKFai5":
        return player.getInventory().isFull();
      case "ZqbSxp":
        return !held(player, CHEST_ITEM_ID); // it is in the player's bank: a lost one has its own talk
      case "n48ugZ":
        return stageOf(player) === STAGE_ARMOUR && !gearCorrect(player);
      case "yaQkbS":
        return stageOf(player) === STAGE_ARMOUR && gearCorrect(player);
      case "S9LK2E":
        return held(player, DREAM_POTION_ITEM_ID);
      case "XoukMz":
        return !held(player, DREAM_POTION_ITEM_ID) && !hasAnyVial(player);
      case "YveB34":
        return !held(player, DREAM_POTION_ITEM_ID) && hasAnyVial(player);
      default:
        return null;
    }
  }

  function handleCondition(event) {
    const { player, stepId } = event;
    if (stepId === "yaQkbS" && stageOf(player) === STAGE_ARMOUR) {
      player.setAttribute(ARMAMENT_ATTRIBUTE, 100);
      setStage(player, STAGE_DRESSED);
      ensureCaveCyrisus(player, restored(player) ? ADMIRE_SEQ : undefined);
      setChestItems(player, {});
    }
  }

  // ==========================================================================
  // Transcript hooks / choices / actions / lines
  // ==========================================================================

  function handleStartHook({ player, npcId, hook }) {
    if (hook !== START_HOOK || npcId !== FALLEN_MAN_NPC_ID) return;
    if (stageOf(player) !== 0) return;
    if (!meetsRequirements(player)) {
      player.sendMessage(
        "You must have completed Lunar Diplomacy and Eadgar's Ruse and have a combat level of 85 or higher to help this man."
      );
      return;
    }
    setStage(player, STAGE_STARTED);
  }

  function handleChoice(event) {
    const { player, npcId, option } = event;
    if (player.getAttribute(CONVO_ATTRIBUTE) === true) {
      player.setAttribute(CONVO_ATTRIBUTE, false);
      addSpirit(player, SPIRIT_PER_TALK);
    }
    if (option === "Yes, let's go!") {
      enterDream(player);
      return;
    }
    if (option === "Leave" && stageOf(player) === STAGE_DREAM) {
      leaveDream(player);
      return;
    }
    if (option === "Cyrisus." && npcId === ONEIROMANCER_NPC_ID && stageOf(player) === STAGE_FEAR) {
      player.setAttribute(ARMOUR_STYLE_ATTRIBUTE, armourStyle(player));
      setStage(player, STAGE_VIAL);
    }
  }

  function handleAction(event) {
    const { player, stepId } = event;
    if (stepId === "VXda0S") {
      event.handled = true;
      if (player.getAttribute(INTRO_PENDING_ATTRIBUTE) === true) {
        player.setAttribute(INTRO_PENDING_ATTRIBUTE, false);
        event.steps = variantSteps("cyrisus-courage");
      }
      return;
    }
    if (stepId === "ySo6Z3") {
      event.handled = true;
      event.end = true;
      if (!quest.isComplete(player)) quest.complete(player);
      return;
    }
    if (RANDOM_CONVO_ACTIONS.has(stepId)) {
      event.handled = true;
      const menu = randomSpiritMenu();
      if (menu.length) {
        player.setAttribute(CONVO_ATTRIBUTE, true);
        event.steps = menu;
      }
    }
  }

  function handleLine(event) {
    const { player, npcId } = event;
    const text = String(event.text ?? "");
    if (npcId === JACK_NPC_ID) {
      if (text.startsWith("I suppose you had better take this chest")
        || text.startsWith("Well, I don't suppose it would be a problem to give you another")) giveChest(player);
      // The last line before the bank opens, in each of his three talks about it.
      if (/^(I suppose you had better take this chest|Okay\. You best help him quickly|Thanks!$)/.test(text) && mayOpenBank(player)) {
        event.after = () => cyrisusBank.open(player);
      }
      return;
    }
    if (CAVE_NPC_IDS.has(npcId) && stageOf(player) === STAGE_ARMOUR) {
      const slot = Object.keys(COMPLAINTS).find((key) => text.startsWith(COMPLAINTS[key]));
      if (slot ? pieceCorrect(player, slot) : NOT_YET_RIGHT.some((line) => text.startsWith(line)) && gearCorrect(player)) event.skip = true;
      return;
    }
    if (npcId === ONEIROMANCER_NPC_ID && text.startsWith("Simple. I shall give you a vial")) {
      giveDreamVial(player);
      return;
    }
    if (npcId === ONEIROMANCER_NPC_ID && text.startsWith("Now that wasn't difficult, was it?")) {
      giveDreamVial(player);
      return;
    }
    if (CAVE_NPC_IDS.has(npcId) && text.startsWith("Excellent! Please, you go on ahead")) {
      player.setAttribute(FEAR_TOLD_ATTRIBUTE, true);
      setStage(player, STAGE_FEAR);
      return;
    }
    if (OUTSIDE_CYRISUS_IDS.has(npcId) && text.startsWith("See you there!")) {
      player.moveTo(DREAM_EXIT);
      player.setAttribute(BOSS_INDEX_ATTRIBUTE, BOSS_ORDER.length);
    }
  }

  function giveChest(player) {
    if (held(player, CHEST_ITEM_ID)) return;
    if (player.getInventory().isFull()) {
      player.sendMessage("You do not have enough space for the chest.");
      return;
    }
    player.getInventory().adds(CHEST_ITEM_ID, 1);
    player.setAttribute(CHEST_TAKEN_ATTRIBUTE, true);
    player.setAttribute(BANKER_INTRO_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_BANKER_INTRO, 1);
  }

  function giveDreamVial(player) {
    if (held(player, DREAM_POTION_ITEM_ID) || hasAnyVial(player)) return;
    if (player.getInventory().isFull()) {
      player.sendMessage("You do not have enough space for the vial.");
      return;
    }
    player.getInventory().adds(VIAL_EMPTY_ITEM_ID, 1);
  }

  // ==========================================================================
  // Items
  // ==========================================================================

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (!CAVE_NPC_IDS.has(npcId)) return;
    const stage = stageOf(player);
    if (stage < STAGE_STARTED || stage >= STAGE_FEAR || itemId === CHEST_ITEM_ID) return;
    event.handled = true;
    feedFallenMan(player, npcId, itemId);
  }

  function storeChestArmour(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (!pair.has(CHEST_ITEM_ID)) return false;
    const ownItemId = usedItemId === CHEST_ITEM_ID ? usedWithItemId : usedItemId;
    const itemId = SAVED_ITEM_IDS.get(ownItemId) ?? ownItemId;
    event.handled = true;
    const slot = ARMOUR_SLOT_BY_ITEM.get(itemId);
    if (!slot) {
      player.sendMessage("Cyrisus isn't going to want to wear that!");
      return true;
    }
    const stored = { ...chestItems(player) };
    stored[slot] = itemId;
    setChestItems(player, stored);
    // In OSRS Jack fills the chest from Cyrisus's own bank, so the player's gear is never used up.
    player.sendMessage(`You note the ${ItemDefinition.forId(itemId)?.getName?.() ?? "item"} for Cyrisus's chest. You keep your own.`);
    return true;
  }

  function brewVial(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (pair.has(GOUTWEED_ITEM_ID) && pair.has(VIAL_WATER_ITEM_ID)) {
      event.handled = true;
      if (!held(player, GOUTWEED_ITEM_ID) || !held(player, VIAL_WATER_ITEM_ID)) return true;
      player.getInventory().deleteNumber(GOUTWEED_ITEM_ID, 1);
      player.getInventory().deleteNumber(VIAL_WATER_ITEM_ID, 1);
      player.getInventory().adds(VIAL_HERB_ITEM_ID, 1);
      player.sendMessage("You add the goutweed to the dream vial.");
      return true;
    }
    if (pair.has(GROUND_ASTRAL_ITEM_ID) && pair.has(VIAL_HERB_ITEM_ID)) {
      event.handled = true;
      if (!held(player, GROUND_ASTRAL_ITEM_ID) || !held(player, VIAL_HERB_ITEM_ID)) return true;
      player.getInventory().deleteNumber(GROUND_ASTRAL_ITEM_ID, 1);
      player.getInventory().deleteNumber(VIAL_HERB_ITEM_ID, 1);
      player.getInventory().adds(DREAM_POTION_ITEM_ID, 1);
      player.sendMessage("You add the ground astral rune to the dream vial. The potion is ready.");
      if (stageOf(player) === STAGE_VIAL) setStage(player, STAGE_POTION);
      return true;
    }
    if (hammerIds(api.core).some((id) => pair.has(id)) && pair.has(ASTRAL_RUNE_ITEM_ID)) {
      event.handled = true;
      if (!held(player, ASTRAL_RUNE_ITEM_ID)) return true;
      // A rune taken from a larger stack frees no slot, and `adds` drops what has no room.
      const inventory = player.getInventory();
      if (inventory.getAddableAmount(new api.core.Item(ASTRAL_SHARDS_ITEM_ID, 1)) < 1 && inventory.getAmount(ASTRAL_RUNE_ITEM_ID) > 1) {
        inventory.full();
        return true;
      }
      inventory.deleteNumber(ASTRAL_RUNE_ITEM_ID, 1);
      inventory.adds(ASTRAL_SHARDS_ITEM_ID, 1);
      player.sendMessage("You hammer the astral rune into shards.");
      return true;
    }
    if (pair.has(PESTLE_ITEM_ID) && pair.has(ASTRAL_SHARDS_ITEM_ID)) {
      event.handled = true;
      if (!held(player, ASTRAL_SHARDS_ITEM_ID)) return true;
      player.getInventory().deleteNumber(ASTRAL_SHARDS_ITEM_ID, 1);
      player.getInventory().adds(GROUND_ASTRAL_ITEM_ID, 1);
      player.sendMessage("You grind the astral rune shards into dust.");
      return true;
    }
    return false;
  }

  function handleItemOnItem(event) {
    if (storeChestArmour(event)) return;
    brewVial(event);
  }

  function handleItemOnObject(event) {
    const { player, itemId } = event;
    if (itemId === VIAL_EMPTY_ITEM_ID && SINK_OBJECT_IDS.has(resolvedObjectId(event))) {
      event.handled = true;
      if (!held(player, VIAL_EMPTY_ITEM_ID)) return;
      player.getInventory().deleteNumber(VIAL_EMPTY_ITEM_ID, 1);
      player.getInventory().adds(VIAL_WATER_ITEM_ID, 1);
      player.sendMessage("You fill the dream vial with water.");
      return;
    }
    if (itemId !== TINDERBOX_ITEM_ID || stageOf(player) < STAGE_VIAL) return;
    const objectId = resolvedObjectId(event);
    if (objectId === BRAZIER_LIT_OBJECT_ID) {
      event.handled = true;
      player.sendMessage("The brazier is already lit.");
      return;
    }
    if (objectId !== BRAZIER_UNLIT_OBJECT_ID) return;
    event.handled = true;
    player.setAttribute(BRAZIER_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_BRAZIER_LIT, 1);
    player.sendMessage("You light the ceremonial brazier.");
  }

  // Wiki (Dreamy lamp): one wish of 15,000 XP in Strength, Ranged, Magic, Hitpoints or Defence.
  const DREAMY_LAMP_XP = 15000;
  const DREAMY_LAMP_SKILLS = [Skill.STRENGTH, Skill.RANGED, Skill.MAGIC, Skill.HITPOINTS, Skill.DEFENCE];

  function rubDreamyLamp(event) {
    const { player, slot } = event;
    if (event.itemId !== DREAMY_LAMP_ITEM_ID) return false;
    event.handled = true;
    api.emitCustomEvent("xpreward:open", {
      player,
      skills: DREAMY_LAMP_SKILLS,
      title: "Choose the stat you wish to be advanced!",
      onConfirm: (skill, name) => {
        const inventory = player.getInventory();
        // The lamp the wish was opened with, still in its slot (not dropped or moved meanwhile).
        if (inventory.get(slot)?.getId() !== DREAMY_LAMP_ITEM_ID) return null;
        // XP can be refused (an XP lock, a minigame, max XP): the lamp is kept, as A Kingdom Divided's lamps do.
        const skills = player.getSkillManager();
        const before = skills.getExperience(skill);
        skills.addExperience(skill, DREAMY_LAMP_XP, true);
        if (skills.getExperience(skill) === before) {
          player.sendMessage("You cannot gain experience in that skill right now.");
          return null;
        }
        inventory.deleteAtSlot(slot, 1);
        return `Your wish has been granted! You have been awarded 15,000 ${name} experience!`;
      },
    });
    return true;
  }

  function lookInChest(event) {
    const { player } = event;
    const names = Object.values(chestItems(player))
      .map((itemId) => ItemDefinition.forId(itemId)?.getName?.() ?? "something")
      .filter(Boolean);
    if (names.length === 0) {
      startTranscript(api, player, FALLEN_MAN_NPC_ID, PAGE, "gearing-up-looking-in-the-chest-while-it-s-empty");
      return;
    }
    player.sendMessage(`The chest contains: ${names.join(", ")}.`);
  }

  // ==========================================================================
  // Objects and NPC deaths
  // ==========================================================================

  function leaveLectern(event) {
    const { player } = event;
    if (event.objectId !== OUR_LIVES_OBJECT_ID) return;
    event.handled = true;
    // The only way out, so it also works for a player whom the quest does not expect here (ours).
    if (stageOf(player) !== STAGE_DREAM) {
      leaveDream(player);
      return;
    }
    startTranscript(api, player, cyrisusNpcId(player), PAGE, "cyrisus-courage-leaving-the-dream");
  }

  function handleNpcDeath(event) {
    // A Doubt's death only untracks it: it never advances the boss order
    // (Wiki: killing them is pointless; the Inadequacy may summon more).
    if (event.npcId === A_DOUBT_NPC_ID) {
      const owner = event.npc?.getOwner?.();
      const set = owner ? doubts.get(owner) : null;
      if (set && event.npc) set.delete(event.npc);
      return;
    }
    // Cyrisus falling is untracked here; the fight loop puts him back (ours).
    if (CYRISUS_BATTLE_IDS.includes(event.npcId)) {
      const owner = event.npc?.getOwner?.();
      if (owner && ally.get(owner) === event.npc) ally.delete(owner);
      return;
    }
    const index = BOSS_ORDER.indexOf(event.npcId);
    if (index === -1) return;
    // The blow may be Cyrisus's, not the player's; the boss is owner-only, so
    // its owner is the dreamer either way.
    const player = event.killer?.isPlayer?.() ? event.killer : event.npc?.getOwner?.();
    if (!player) return;
    // Only this attempt's standing boss, fallen to a dreamer still in the arena, moves the order on.
    if (!event.npc || bosses.get(player) !== event.npc || !inArena(player)) return;
    bosses.delete(player);
    if (stageOf(player) !== STAGE_DREAM) return;
    // All remaining Doubts die with the Inadequacy (Wiki: The Inadequacy).
    if (event.npcId === INADEQUACY_NPC_ID) despawnDoubts(player);
    if (index < BOSS_ORDER.length - 1) {
      spawnBoss(player, index + 1);
      return;
    }
    // The fight is won: his part is over, and the loop ends with the stage.
    despawnBosses(player, false);
    setStage(player, STAGE_DEFEATED);
    startTranscript(api, player, cyrisusNpcId(player), PAGE, "cyrisus-courage-defeating-the-illusive");
  }

  /** A death in the dream is a real death (Wiki): the fight's NPCs leave with the player. */
  function handlePlayerDeath({ player }) {
    despawnBosses(player);
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
    syncVarbits(player);
    respawnDreamBossOnLogin(player);
    ensureJack(player);
    ensureCaveCyrisus(player);
  }

  /** Jack and an unfinished dream fight's opponent are the player's own and leave with them. */
  function handleLogout({ player }) {
    removeOwnedJack(player);
    removeOwnedCaveCyrisus(player);
    despawnBosses(player);
  }

  function handleBootstrap({ player }) {
    syncVarbits(player);
    ensureJack(player);
    ensureCaveCyrisus(player);
  }

  /** Mirrors the sibling varbits after any stage change, including ::quest and complete(). */
  function handleStageChanged(event) {
    if (event?.key !== "dream_mentor" || !event.player) return;
    if ((event.stage | 0) === 0) {
      resetQuestState(event.player);
      return;
    }
    syncVarbits(event.player);
    ensureJack(event.player);
    ensureCaveCyrisus(event.player);
  }

  /** ::quest reset / a fresh start drops the recovery counters and dream spawns. */
  function resetQuestState(player) {
    for (const key of [
      HEALTH_ATTRIBUTE,
      SPIRIT_ATTRIBUTE,
      ARMAMENT_ATTRIBUTE,
      LAST_FOOD_ATTRIBUTE,
      WOKEN_ATTRIBUTE,
      NAME_KNOWN_ATTRIBUTE,
      CHECKPOINT_1_ATTRIBUTE,
      CHECKPOINT_2_ATTRIBUTE,
      CHEST_TAKEN_ATTRIBUTE,
      CHEST_ITEMS_ATTRIBUTE,
      ARMOUR_STYLE_ATTRIBUTE,
      CHECKPOINT_ATTRIBUTE,
      FEAR_TOLD_ATTRIBUTE,
      BANKER_INTRO_ATTRIBUTE,
      BRAZIER_ATTRIBUTE,
      INTRO_PENDING_ATTRIBUTE,
      BOSS_INDEX_ATTRIBUTE,
      CONVO_ATTRIBUTE,
      COURAGE_ATTRIBUTE,
    ]) {
      player.setAttribute(key, null);
    }
    despawnBosses(player);
    removeOwnedJack(player);
    removeOwnedCaveCyrisus(player);
    syncVarbits(player);
    ensureCaveCyrisus(player);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  function persistDreamAttributes() {
    for (const attribute of [
      HEALTH_ATTRIBUTE,
      SPIRIT_ATTRIBUTE,
      ARMAMENT_ATTRIBUTE,
      LAST_FOOD_ATTRIBUTE,
      WOKEN_ATTRIBUTE,
      NAME_KNOWN_ATTRIBUTE,
      CHECKPOINT_1_ATTRIBUTE,
      CHECKPOINT_2_ATTRIBUTE,
      CHEST_TAKEN_ATTRIBUTE,
      CHEST_ITEMS_ATTRIBUTE,
      ARMOUR_STYLE_ATTRIBUTE,
      CHECKPOINT_ATTRIBUTE,
      FEAR_TOLD_ATTRIBUTE,
      BANKER_INTRO_ATTRIBUTE,
      BRAZIER_ATTRIBUTE,
      INTRO_PENDING_ATTRIBUTE,
      BOSS_INDEX_ATTRIBUTE,
      CONVO_ATTRIBUTE,
      COURAGE_ATTRIBUTE,
    ]) {
      api.persistAttribute(attribute, null); // resetQuestState's value
    }
  }

  persistDreamAttributes();

  // Quest Helper's steps: 4 feeds him awake, 6 talks, 8 feeds him to 40 and talks, 12 feeds him to 70 and talks, 16 is
  // his armour and then the last meals and talks, 18 what he fears, 24 the potion and all dream fights, 26 the
  // Oneiromancer again; the cache completes at 28. Saved 26/28/30 keep their encounter/reward meanings; no native
  // completion is published before the reward.
  function nativeProgress(stage, player) {
    stage |= 0;
    if (stage >= STAGE_COMPLETE) return 28;
    if (stage >= STAGE_DEFEATED) return 26;
    if (stage >= STAGE_VIAL) return 24; // from the empty vial on
    if (stage === STAGE_DRESSED && player?.getAttribute && !restored(player)) return STAGE_ARMOUR;
    if (stage === STAGE_NAMED) return 12;
    if (stage !== STAGE_STARTED) return stage;
    if (player?.getAttribute?.(WOKEN_ATTRIBUTE) !== true) return 4;
    return player.getAttribute(CHECKPOINT_1_ATTRIBUTE) === true ? 8 : 6;
  }

  quest = registerQuest(api, {
    combatNpcIds: () => BOSS_ORDER,
    key: "dream_mentor",
    name: "Dream Mentor",
    varpId: 1003,
    varbitId: VARBIT_STAGE,
    varbitValue: nativeProgress,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [77, 128],
    scrollItemId: DREAM_POTION_ITEM_ID,
    rewardText: ["2 Quest Points", "New Lunar Spells", "15,000 Hitpoints XP", "10,000 Magic XP", "A Dreamy Lamp"],
    questPoints: 2,
    xpRewards: [
      { skillId: Skill.HITPOINTS.getIndex(), amount: 15000, label: "Hitpoints" },
      { skillId: Skill.MAGIC.getIndex(), amount: 10000, label: "Magic" },
    ],
    rewardItemId: DREAMY_LAMP_ITEM_ID,
    rewardItemLabel: "Dreamy lamp",
    otherRewards: [
      "Access to the Lunar spells Monster Examine, Humidify, Hunter Kit, Stat Spy, Dream, Plank Make and Spellbook Swap",
      "'Birds-Eye' Jack lets you use the Lunar Isle bank without a Seal of Passage",
    ],
    buildJournal,
    onReward: grantReward,
  });

  registerCave(api);
  cyrisusBank.register();
  api.onCanSpawnNpc(keepWorldCopiesOut);
  api.onNpcInteraction("Fallen Man", { "Talk-to": talkCaveNpc });
  api.onNpcInteraction("Cyrisus", { "Talk-to": talkCyrisus });
  api.onNpcInteraction("Oneiromancer", { "Talk-to": talkOneiromancer });
  api.onNpcInteraction("'Bird's-Eye' Jack", { "Talk-to": talkJack });
  api.onCustomEvent("bank:booth-closed", answerBoothClosed);
  api.onObjectInteraction("Bank booth", { Bank: useJackBooth, Use: useJackBooth, Collect: useJackBooth });
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:condition", handleCondition);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("magic:npc-contact-selected", contactCyrisus);
  api.onItemOnNpc(handleItemOnNpc, { noted: false });
  api.onItemOnItem(handleItemOnItem, { noted: false });
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemAction("Cyrisus's chest", { "Look-in": lookInChest });
  api.onItemAction("Dreamy lamp", { Rub: rubDreamyLamp });
  api.onObjectInteraction("Our lives", { Leave: leaveLectern });
  api.registerArea(new DreamArena([DREAM_ARENA]));
  api.registerArea(new FallenManCave([CAVE_AREA]));
  api.onPrayerDisabled(refusePrayer);
  silenceEscapes(api, inArena);
  api.onNpcDeath(handleNpcDeath);
  api.onPlayerDeath(handlePlayerDeath);
  api.onCombatHitResolved(noteFightDamage);
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onCustomEvent("player:bootstrap-complete", handleBootstrap);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.HITPOINTS, 15000);
    player.getSkillManager().addExperiences(Skill.MAGIC, 10000);
  }
};
