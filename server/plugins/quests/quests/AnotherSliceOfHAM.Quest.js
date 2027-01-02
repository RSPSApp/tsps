/**
 * Another Slice of H.A.M. (members).
 *
 * The words come from the "Another Slice of H.A.M." transcript page. This file keeps the quest's state, its start, the
 * archaeological dig and who says what at which stage; the parts with their own map copies and followers are beside it:
 *   anothersliceofham/Village   the generals, Zanik's speech, the snipers and the kidnapping
 *   anothersliceofham/Tunnel    the H.A.M. tunnel with its guards and the two sergeants
 *   anothersliceofham/Railway   Sigmund, the rescue and the train line's opening
 *   anothersliceofham/Zanik     Zanik as a follower, and Oldak's spheres to the Goblin Village
 *   anothersliceofham/Journal   the quest journal
 *   anothersliceofham/Heads     whose head speaks, and how, where the shared table cannot tell
 *   anothersliceofham/Talk      its talks, over once their player is taken out of them
 *   anothersliceofham/Stage     what those share: the instance, the camera, the actors, hiding behind crates
 *
 * Stage varbit: 3550 "slice_quest" (varp 997, bits 0-10). The cache keys NPC multilocs to it, and the rsprox recording AnotherSliceOfHAM.bin
 * (rev 243.1, private: docs/quests/another-slice-of-ham/README.md) shows each change:
 *   1 started (on Alvijar's line, rsprox.com 70d75f90 t502), 2 Tegdak's tools in hand, 3 all six artefacts handed in, 4 the scribe sent us to the goblin generals,
 *   5 on the way to the Goblin Village, 6 the village is attacked, 7 both snipers dead, 8 Zanik kidnapped and the mace
 *   in hand, 9 the sergeants are coming along, 10 Sigmund defeated (untie Zanik), 11 complete.
 * 3551-3556 "slice_artifact_1..6": 0 in the ground, 1 dug up, 2 handed to Tegdak. 3557 "slice_zanik_at_dig" puts Zanik
 * at the dig. 3564 "slice_received_mace".
 *
 * Sources: the capture, the OSRS Wiki's quest page, quick guide and transcript, and the cache for ids and placements.
 * The requirements are the quick guide's: 15 Attack, 25 Prayer, Death to the Dorgeshuun, The Giant Dwarf, The Dig Site.
 *
 * Ours, not seen live: a save from before stage 10 meant "Sigmund defeated" is brought to the nearest stage on login.
 */
const createSliceStage = require("../anothersliceofham/Stage.AnotherSliceOfHAM");
const createSliceRailway = require("../anothersliceofham/Railway.AnotherSliceOfHAM");
const createSliceHeads = require("../anothersliceofham/Heads.AnotherSliceOfHAM");
const createSliceTalks = require("../anothersliceofham/Talk.AnotherSliceOfHAM");
const createSliceTunnel = require("../anothersliceofham/Tunnel.AnotherSliceOfHAM");
const createSliceVillage = require("../anothersliceofham/Village.AnotherSliceOfHAM");
const createSliceZanik = require("../anothersliceofham/Zanik.AnotherSliceOfHAM");
const sliceJournal = require("../anothersliceofham/Journal.AnotherSliceOfHAM");
const { createQuestions, clickedItem } = require("../../combat/TeleportQuestions");

module.exports = function registerAnotherSliceOfHAMQuest(api) {
  const questions = createQuestions(() => api.core);
  const {
    Animation,
    Graphic,
    Item,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
  } = api.core;
  const { getRegisteredQuests, giveReward, questStartMessage, registerQuest, refreshQuestList, startTranscript } = require("../QuestRuntime");
  const { ownsAnywhere } = require("../OwnedItems.Quests");
  const { talkMaySetOff } = require("../../world/LastClick");
  const { staying } = require("../../world/Landing");

  /** Zanik is the player's follower as she says it (rsprox.com 70d75f90 t998, f46dc501 t942). */
  const JOIN_LINE = "Sure thing! Come on";
  /** Alvijar's answer to "I'd love to help!": the quest starts as he gives it. */
  const START_LINE = "Perhaps now we can get this finished";

  // ==========================================================================
  // Varbits / stages / attribute keys
  // ==========================================================================

  const VARP_SLICE = 997; // "slice_quest" parent, bits 0-10 carry the stage
  const VARBIT_STAGE = 3550; // slice_quest
  const ARTIFACT_VARBITS = [3551, 3552, 3553, 3554, 3555, 3556]; // slice_artifact_1..6
  const VARBIT_REACHED_SNIPERS = 3560; // slice_reached_snipers
  const VARBIT_RECEIVED_MACE = 3564; // slice_received_mace

  /** Both come with the completion (rsprox.com 70d75f90 t2104, f46dc501 t2170): Zanik about the city, Grubfoot by the mine. */
  const VARBIT_ZANIK_IN_CITY = 3980; // dorgesh_zanik_in_city
  const VARBIT_GRUBFOOT_AT_ENTRANCE = 13600; // lotg_grubfoot_at_entrance
  const NEXT_QUEST_KEY = "land_of_the_goblins";

  const STAGE = Object.freeze({
    STARTED: 1, DIGGING: 2, ARTEFACTS: 3, SCRIBE: 4, VILLAGE: 5, AMBUSH: 6, SNIPERS_DEAD: 7, KIDNAPPED: 8, TUNNEL: 9,
    RAILWAY: 10, COMPLETE: 11,
  });

  const SPOTS_ATTRIBUTE = "quest.another_slice_of_ham.spots"; // bitmask of dug spots
  const HANDED_IN_ATTRIBUTE = "quest.another_slice_of_ham.handed-in";
  const DELIVERED_ATTRIBUTE = "quest.another_slice_of_ham.delivered"; // bitmask of spots handed to Tegdak
  const MACE_ATTRIBUTE = "quest.another_slice_of_ham.received-mace";
  const SPECIAL_ATTRIBUTE = "quest.another_slice_of_ham.mace-special-used";
  const SIGMUND_EXPOSED_ATTRIBUTE = "quest.another_slice_of_ham.sigmund-exposed"; // his speech on the tracks is heard
  const TRAIN_AGREEMENT_ATTRIBUTE = "quest.another_slice_of_ham.train-agreement";
  const TRAIN_OPEN_ATTRIBUTE = "quest.another_slice_of_ham.train-open";
  const REACHED_SNIPERS_ATTRIBUTE = "quest.another_slice_of_ham.reached-snipers";
  /** Written by saves from before the stages followed live (bit 1 archer, bit 2 mage): migrateLegacyStage only. */
  const SNIPERS_ATTRIBUTE = "quest.another_slice_of_ham.snipers-dead";

  // ==========================================================================
  // Npc ids (content ids: the cache transform resolution the dialogue index uses)
  // ==========================================================================

  const UR_TAG_NPC_IDS = new Set([
    NpcIdentifiers.UR_TAG, // 2315
    NpcIdentifiers.UR_TAG_2, // 5156
    NpcIdentifiers.UR_TAG_3, // 5326
  ]);
  const AMBASSADOR_ALVIJAR_NPC_ID = NpcIdentifiers.AMBASSADOR_ALVIJAR; // 5177
  const TEGDAK_NPC_ID = NpcIdentifiers.TEGDAK; // 5182
  const GOBLIN_SCRIBE_NPC_ID = NpcIdentifiers.GOBLIN_SCRIBE; // 2302
  const OLDAK_MULTI_NPC_ID = 11398; // dorgesh_oldak: the laboratory's, shown as 11384
  const OLDAK_NPC_IDS = new Set([NpcIdentifiers.OLDAK_3, OLDAK_MULTI_NPC_ID]);
  const GENERAL_NPC_IDS = new Set([
    NpcIdentifiers.GENERAL_BENTNOZE, // 669
    NpcIdentifiers.GENERAL_WARTFACE, // 670
  ]);
  const SERGEANT_NAMES = new Map([
    [NpcIdentifiers.SERGEANT_MOSSFISTS, "Sergeant Mossfists"], // 5161
    [NpcIdentifiers.SERGEANT_SLIMETOES, "Sergeant Slimetoes"], // 5162
  ]);
  const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
  const RED_GOBLIN_NPC_IDS = new Set(range(655, 661)); // goblin_red_soldier_2..8, General Bentnoze's
  const GREEN_GOBLIN_NPC_IDS = new Set(range(662, 668)); // goblin_green_soldier_2..8, General Wartface's
  const BUILDER_NPC_IDS = new Set([
    NpcIdentifiers.BUILDER, // 5178
    NpcIdentifiers.BUILDER_2, // 5179
    NpcIdentifiers.BUILDER_3, // 5180
    NpcIdentifiers.BUILDER_4, // 5181
  ]);

  // ==========================================================================
  // Item ids
  // ==========================================================================

  const TROWEL_ITEM_ID = ItemIdentifiers.TROWEL; // 676
  const SPECIMEN_BRUSH_ITEM_ID = ItemIdentifiers.SPECIMEN_BRUSH; // 670
  const COINS_ITEM_ID = ItemIdentifiers.COINS; // 995
  const DORGESH_KAAN_SPHERE_ITEM_ID = ItemIdentifiers.DORGESH_KAAN_SPHERE; // 10972
  const GOBLIN_VILLAGE_SPHERE_ITEM_ID = ItemIdentifiers.GOBLIN_VILLAGE_SPHERE; // 11060
  const ANCIENT_MACE_ITEM_ID = ItemIdentifiers.ANCIENT_MACE; // 11061

  // The six dig spots, in slice_artifact_1..6 order. Sources: cache item names
  // (11048 slice_artifact_1_clean ... 11059 slice_artifact_6_dirty) and the
  // hotspot multilocs 23290/23293/23296/23534/23301/23304 on varbits 3551-3556.
  const DIG_SPOTS = [
    {
      objectId: 23290, // nameless slice_artifact_hotspot_01 parent
      varbit: ARTIFACT_VARBITS[0],
      bit: 1 << 0,
      dirty: ItemIdentifiers.ARTEFACT, // 11049 -> armour shard
      clean: ItemIdentifiers.ARMOUR_SHARD, // 11048
      words: "an armour shard",
    },
    {
      objectId: 23293, // slice_artifact_hotspot_02 parent
      varbit: ARTIFACT_VARBITS[1],
      bit: 1 << 1,
      dirty: ItemIdentifiers.ARTEFACT_4, // 11055 -> shield fragment
      clean: ItemIdentifiers.SHIELD_FRAGMENT, // 11054
      words: "a shield fragment",
    },
    {
      objectId: 23296, // slice_artifact_hotspot_03 parent
      varbit: ARTIFACT_VARBITS[2],
      bit: 1 << 2,
      dirty: ItemIdentifiers.ARTEFACT_3, // 11053 -> helmet fragment
      clean: ItemIdentifiers.HELMET_FRAGMENT, // 11052
      words: "a helmet fragment",
    },
    {
      objectId: 23534, // slice_artifact_hotspot_04 parent
      varbit: ARTIFACT_VARBITS[3],
      bit: 1 << 3,
      dirty: ItemIdentifiers.ARTEFACT_5, // 11057 -> sword fragment
      clean: ItemIdentifiers.SWORD_FRAGMENT, // 11056
      words: "a sword fragment",
    },
    {
      objectId: 23301, // slice_artifact_hotspot_05 parent
      varbit: ARTIFACT_VARBITS[4],
      bit: 1 << 4,
      dirty: ItemIdentifiers.ARTEFACT_2, // 11051 -> axe head
      clean: ItemIdentifiers.AXE_HEAD, // 11050
      words: "an axe head",
    },
    {
      objectId: 23304, // slice_artifact_hotspot_06 parent
      varbit: ARTIFACT_VARBITS[5],
      bit: 1 << 5,
      dirty: ItemIdentifiers.ARTEFACT_6, // 11059 -> mace
      clean: ItemIdentifiers.MACE, // 11058
      words: "a mace",
    },
  ];
  const DIG_SPOT_BY_OBJECT = new Map(DIG_SPOTS.map((spot) => [spot.objectId, spot]));
  const DIG_SPOT_BY_DIRTY = new Map(DIG_SPOTS.map((spot) => [spot.dirty, spot]));
  const DIG_SPOT_BY_CLEAN = new Map(DIG_SPOTS.map((spot) => [spot.clean, spot]));

  // ==========================================================================
  // Object ids and tiles
  // ==========================================================================

  const DOORWAY_CITY_OBJECT_ID = ObjectIdentifiers.DOORWAY_17; // 23052 city -> station
  const DOORWAY_DIG_OBJECT_ID = ObjectIdentifiers.DOORWAY_18; // 23285
  const SPECIMEN_TABLE_OBJECT_ID = 23305; // the dig's own, not the Varrock Museum's
  const SAMPLE_TABLE_OBJECT_IDS = new Set([
    SPECIMEN_TABLE_OBJECT_ID,
    ObjectIdentifiers.SAMPLE_TABLE, // 23526
    ObjectIdentifiers.SAMPLE_TABLE_2, // 23527
  ]);
  const TIED_ZANIK_OBJECT_ID = ObjectIdentifiers.COL_FFFF00_ZANIK_COL; // 23284
  /** The hole by the cave's climbing rope: the multiloc and the ladder it shows at stages 8-10. */
  const HOLE_OBJECT_IDS = new Set([23279, 23282]);
  const LADDER_TO_RAILWAY_OBJECT_ID = ObjectIdentifiers.LADDER_306; // 23376
  const LADDER_TO_CAVES_OBJECT_ID = ObjectIdentifiers.LADDER_307; // 23377
  const LADDER_TRAIN_OBJECT_ID = ObjectIdentifiers.LADDER_308; // 23504
  const LADDER_TOWER_UP_OBJECT_ID = ObjectIdentifiers.LADDER_309; // 23531
  const LADDER_TOWER_DOWN_OBJECT_ID = ObjectIdentifiers.LADDER_310; // 23532
  const TUNNEL_CRATE_OBJECT_ID = ObjectIdentifiers.CRATE_204; // 23283
  const TOWER_CRATE_OBJECT_ID = 23533;
  const TUNNEL_DOOR_OBJECT_ID = 23378;

  const DIG_LANDING = new Location(2520, 5607, 0);
  const CITY_LANDING = new Location(2696, 5277, 1);
  const VILLAGE_LANDING = new Location(2955, 3507, 0);
  const CAVE_LANDING = new Location(3171, 9569, 0);
  /** The village as the snipers hold it: a player inside at stage 6 is in the fight. */
  const VILLAGE_FIGHT_ZONE = { minX: 2947, maxX: 2972, minY: 3493, maxY: 3516 };
  /** The quest's own maps, where nobody stands outside a copy: saves from before the copies can still be in them. */
  const TEMPLATE_ZONES = [
    { minX: 2384, maxX: 2423, minY: 5520, maxY: 5567, to: CAVE_LANDING },
    { minX: 2528, maxX: 2559, minY: 5504, maxY: 5527, to: CAVE_LANDING },
    { minX: 2432, maxX: 2463, minY: 5408, maxY: 5439, to: VILLAGE_LANDING },
  ];

  const DIG_ANIM = 2272;
  const DIG_SOUND = 2376;
  const CLEAN_ANIM = 6217;
  const CLEAN_SPOTANIM = 1054;
  const CLEAN_SOUND = 3575;
  const CLIMB_ANIM = 828;
  const HOLE_TICKS = 3;
  const DIG_TICKS = 4;
  /** From the brush to the clean find (rsprox.com 70d75f90 t651-661, f46dc501 t596-606). */
  const CLEAN_TICKS = 10;

  // ==========================================================================
  // Condition / action / message step ids (transcript page)
  // ==========================================================================

  const START_REQUIREMENT_CONDITION_ID = "puS7cf";
  const NO_TROWEL_CONDITION_IDS = new Set(["kwsK4j", "N8rI8b"]);
  const NO_BRUSH_CONDITION_IDS = new Set(["f2Mdf8", "LAyrwg", "qbL4Lo"]);
  const NO_SPACE_CONDITION_IDS = new Set(["eFC54U", "KeYJKb", "FVoDCv"]);
  const TROWEL_SPACE_CONDITION_ID = "dhKgeo";
  const BRUSH_SPACE_CONDITION_IDS = new Set(["5fNq2K", "5mdxLQ"]);
  const LOST_MACE_CONDITION_ID = "XUDGNK";
  const NO_COINS_CONDITION_ID = "j-3x-s";
  const HAS_COINS_CONDITION_ID = "F1JORu";

  const SCRIBE_MACE_MESSAGE_ID = "9s3LCG";
  const OLDAK_SPHERE_MESSAGE_ID = "h1DZgv";
  const OLDAK_BREAK_ACTION_ID = "swS9lx";
  const OLDAK_ARRIVE_ACTION_ID = "Tp-DHz";
  const OLDAK_RETURN_ACTION_ID = "Si-z0r";
  const PAY_COINS_ACTION_ID = "iF8XSH";
  const HAND_IN_ACTION_ID = "slice-hand-in"; // added by handInSteps, one per artefact
  const ANCIENT_MACE_SPECIAL_ID = "ancient_mace";

  /** The heads of the sergeants' lines, whichever of them says it (rsprox.com 70d75f90 t1724-1744, f46dc501 t1755-1777). */
  const SERGEANT_HEADS = [554, 588, 589, 588, 589, 589];
  /** Live's line for stage 9; the Wiki's transcript stops one short of it. */
  const DISTRACT_LINE = "We distract guards for you. If we see them, we attack them so you get past while we fighting!";

  // ==========================================================================
  // Quest state helpers
  // ==========================================================================

  let quest;

  function stageOf(player) {
    return quest.getStage(player);
  }

  function setStage(player, value) {
    if (quest.getStage(player) !== value) quest.setStage(player, value);
  }

  function hasItem(player, itemId, amount = 1) {
    return player.getInventory().getAmount(itemId) >= amount;
  }

  function addItem(player, itemId) {
    player.getInventory().adds(itemId, 1);
  }

  function hasTrowel(player) {
    return hasItem(player, TROWEL_ITEM_ID);
  }

  function hasBrush(player) {
    return hasItem(player, SPECIMEN_BRUSH_ITEM_ID);
  }

  function heldCleanSpot(player) {
    for (const spot of DIG_SPOTS) if (hasItem(player, spot.clean)) return spot;
    return null;
  }

  function heldDirtySpot(player) {
    for (const spot of DIG_SPOTS) if (hasItem(player, spot.dirty)) return spot;
    return null;
  }

  function dugSpots(player) {
    return Number(player.getAttribute(SPOTS_ATTRIBUTE)) || 0;
  }

  function handedIn(player) {
    return Number(player.getAttribute(HANDED_IN_ATTRIBUTE)) || 0;
  }

  /**
   * Bitmask of the artefacts Tegdak has taken. Saves written before the mask existed only
   * carry the count (the mask loads as its 0 default), so it is recovered as the first N
   * spots; the order is cosmetic there.
   */
  function deliveredSpots(player) {
    const mask = Number(player.getAttribute(DELIVERED_ATTRIBUTE)) || 0;
    if (mask !== 0 || handedIn(player) === 0) return mask;
    const count = Math.min(handedIn(player), DIG_SPOTS.length);
    let legacy = 0;
    for (let index = 0; index < count; index++) legacy |= DIG_SPOTS[index].bit;
    return legacy;
  }

  /** Lost only when the player has none anywhere: one in the bank, a grave or on the ground is still theirs. */
  function hasAncientMace(player) {
    return ownsAnywhere(api, player, ANCIENT_MACE_ITEM_ID);
  }

  /** Favour of the War God: the ancient mace must have launched its special at Sigmund. */
  function isAncientMaceSpecial(hit) {
    const method = hit?.getCombatMethod?.();
    const maceMethod = api.core.CombatSpecial?.getById?.(ANCIENT_MACE_SPECIAL_ID)?.getCombatMethod?.() ?? null;
    // The armed flag clears as soon as the swing has queued its hit (Combat.executeAttack);
    // the launched special is what the hit retains, so it identifies the mace's special.
    if (!method || !maceMethod) return false;
    return method === maceMethod;
  }

  function specialUsed(player) {
    return player.getAttribute(SPECIAL_ATTRIBUTE) === true;
  }

  function sigmundExposed(player) {
    return player.getAttribute(SIGMUND_EXPOSED_ATTRIBUTE) === true;
  }

  function questComplete(player, key) {
    const request = { player, key, complete: false };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  /** The wiki Quick guide requirements: 15 Attack, 25 Prayer and three quests. */
  function meetsRequirements(player) {
    const skills = player.getSkillManager();
    return (
      skills.getMaxLevel(Skill.ATTACK) >= 15 &&
      skills.getMaxLevel(Skill.PRAYER) >= 25 &&
      questComplete(player, "death_to_the_dorgeshuun") &&
      questComplete(player, "giant_dwarf") &&
      questComplete(player, "the_dig_site")
    );
  }

  function markMaceReceived(player) {
    player.setAttribute(MACE_ATTRIBUTE, true);
    player.getPacketSender().sendVarbit(VARBIT_RECEIVED_MACE, 1);
  }

  /**
   * The generals' gift. With no room for it, it waits until the player is back in the real village (`land`), where what
   * does not fit lies on the ground.
   */
  function receiveMace(player, land = false) {
    if (player.getAttribute(MACE_ATTRIBUTE) === true) return;
    if (!land && player.getInventory().isFull()) return;
    if (!hasAncientMace(player)) giveReward(player, ANCIENT_MACE_ITEM_ID);
    markMaceReceived(player);
  }

  function giveAncientMace(player) {
    if (!hasAncientMace(player)) {
      if (player.getInventory().isFull()) {
        player.sendMessage("You need free inventory space for the ancient mace.");
        return false;
      }
      addItem(player, ANCIENT_MACE_ITEM_ID);
      if (!hasAncientMace(player)) return false;
    }
    markMaceReceived(player);
    return true;
  }

  function reclaimMace(player) {
    if (stageOf(player) < STAGE.KIDNAPPED || hasAncientMace(player)) return;
    const inventory = player.getInventory();
    const coins = inventory.getAmount(COINS_ITEM_ID);
    if (coins < 1000) return;
    if (inventory.isFull() && coins !== 1000) {
      player.sendMessage("You need free inventory space for the ancient mace.");
      return;
    }
    // Keep payment and delivery together: the following transcript action can be interrupted.
    inventory.deleteNumber(COINS_ITEM_ID, 1000);
    if (!giveAncientMace(player)) inventory.adds(COINS_ITEM_ID, 1000);
  }

  /** Re-sends every quest varbit that login scripts can clobber. */
  function syncQuestVarbits(player) {
    const sender = player.getPacketSender();
    const spots = dugSpots(player);
    const delivered = deliveredSpots(player);
    for (let index = 0; index < ARTIFACT_VARBITS.length; index++) {
      const value = (delivered >> index) & 1 ? 2 : (spots >> index) & 1 ? 1 : 0;
      sender.sendVarbit(ARTIFACT_VARBITS[index], value);
    }
    zanik.syncDig(player);
    sender.sendVarbit(VARBIT_RECEIVED_MACE, player.getAttribute(MACE_ATTRIBUTE) === true ? 1 : 0);
    sender.sendVarbit(VARBIT_REACHED_SNIPERS, player.getAttribute(REACHED_SNIPERS_ATTRIBUTE) === true ? 1 : 0);
  }

  /**
   * Who is out and about after the quest. Ours: once Land of the Goblins is under way both are off with the player, and after it
   * Zanik is back in the city; no public recording has the varbits then.
   */
  function syncAfterQuest(player) {
    const done = stageOf(player) >= STAGE.COMPLETE;
    const next = getRegisteredQuests().find(({ key }) => key === NEXT_QUEST_KEY);
    const waiting = !next || next.getStage(player) === 0;
    player.getPacketSender()
      .sendVarbit(VARBIT_ZANIK_IN_CITY, done && (waiting || next.isComplete(player)) ? 1 : 0)
      .sendVarbit(VARBIT_GRUBFOOT_AT_ENTRANCE, done && waiting ? 1 : 0);
  }

  function handleStageChanged({ player, key, stage }) {
    if ((key === quest.key && stage >= STAGE.COMPLETE) || (key === NEXT_QUEST_KEY && stageOf(player) >= STAGE.COMPLETE)) syncAfterQuest(player);
  }

  // ==========================================================================
  // The quest's parts
  // ==========================================================================

  const talks = createSliceTalks(api);
  const heads = createSliceHeads(api);
  const scenes = createSliceStage(api, talks);
  const zanik = createSliceZanik(api, scenes, { stage: stageOf, STAGE, talks });
  const village = createSliceVillage(api, scenes, {
    STAGE, setStage, receiveMace, talks,
    dismissZanik: (player) => zanik.despawn(player),
    reachedSnipers(player) {
      player.setAttribute(REACHED_SNIPERS_ATTRIBUTE, true);
      player.getPacketSender().sendVarbit(VARBIT_REACHED_SNIPERS, 1);
    },
  });
  const railway = createSliceRailway(api, scenes, {
    stage: stageOf, STAGE, setStage, talks,
    isMaceSpecial: isAncientMaceSpecial,
    prayerBroken: specialUsed,
    setPrayerBroken: (player) => player.setAttribute(SPECIAL_ATTRIBUTE, true),
    metSigmund: sigmundExposed,
    setMetSigmund: (player) => player.setAttribute(SIGMUND_EXPOSED_ATTRIBUTE, true),
    complete(player) {
      player.setAttribute(TRAIN_OPEN_ATTRIBUTE, true);
      if (!quest.isComplete(player)) quest.complete(player);
    },
  });
  const tunnel = createSliceTunnel(api, scenes, { descend: railway.descend, talks });

  // ==========================================================================
  // Talk-to handlers
  // ==========================================================================

  function talkUrTag(event) {
    const { player, npcId } = event;
    if (!UR_TAG_NPC_IDS.has(npcId)) return false;
    const stage = stageOf(player);
    if (stage === 0) {
      // Ur-tag is shared with the earlier Dorgeshuun quests; only claim him once
      // this quest can actually be started.
      if (!meetsRequirements(player)) return false;
      talks.play(player, npcId, "starting-off-talking-to-ur-tag");
      return;
    }
    if (stage < STAGE.ARTEFACTS) {
      talks.play(player, npcId, "starting-off-talking-to-ambassador-alvijar-talking-to-ur-tag-after-starting-the-quest");
      return;
    }
    talks.play(player, npcId, "the-goblin-scribe-talking-to-ur-tag");
  }

  function talkAlvijar(event) {
    const { player, npcId } = event;
    if (npcId !== AMBASSADOR_ALVIJAR_NPC_ID) return false;
    const stage = stageOf(player);
    if (stage === 0) {
      if (!meetsRequirements(player)) return false;
      talks.play(player, npcId, "starting-off-talking-to-ambassador-alvijar");
      return;
    }
    if (stage < STAGE.ARTEFACTS) {
      talks.play(player, npcId, "starting-off-talking-to-ambassador-alvijar-talking-to-ambassador-alvijar-after-starting-the-quest");
      return;
    }
    if (stage >= STAGE.KIDNAPPED && stage < STAGE.COMPLETE) {
      talks.play(player, npcId, "upon-defeating-the-two-h-a-m-members-talking-to-ambassador-alvijar");
      return;
    }
    if (stage >= STAGE.COMPLETE) {
      // His own page's after-quest talks, not the quest page's scribe variant above.
      startTranscript(api, player, npcId, "Ambassador Alvijar", "after-another-slice-of-h-a-m");
      return;
    }
    talks.play(player, npcId, "the-goblin-scribe-talking-to-ambassador-alvijar");
  }

  function talkTegdak(event) {
    const { player, npcId } = event;
    if (npcId !== TEGDAK_NPC_ID) return false;
    const stage = stageOf(player);
    if (stage === 0 || stage >= STAGE.COMPLETE) return false; // Transcript:Tegdak's own standard dialogue
    if (stage === STAGE.STARTED) {
      talks.play(player, npcId, "the-archaeological-dig-talking-to-tegdak");
      return;
    }
    if (stage === STAGE.DIGGING) {
      if (heldCleanSpot(player)) {
        const inventory = player.getInventory(), serial = player.getTeleportSerial();
        const offers = DIG_SPOTS.filter((spot) => hasItem(player, spot.clean) && !(deliveredSpots(player) & spot.bit)).map((spot) => {
          const slot = inventory.getSlotForItemId(spot.clean);
          return { spot, slot, item: inventory.getItems()[slot] };
        });
        talks.play(player, npcId, "the-archaeological-dig-talking-to-tegdak-with-an-artefact", {
          select: (steps) => handInSteps(player, steps, offers),
          // Invalidate before the next line, including a move seen between two Continues.
          here: () => player.getTeleportSerial() === serial && offers.every((offer) => offer.taken || stillOffered(player, offer)),
        });
        return;
      }
      if (heldDirtySpot(player)) {
        talks.play(player, npcId, "the-archaeological-dig-talking-to-tegdak-with-an-unclean-artefact");
        return;
      }
      talks.play(player, npcId, handedIn(player) > 0
        ? "the-archaeological-dig-talking-to-tegdak-with-an-artefact-talking-to-tegdak-without-any-artefacts-and-delivering-at-least-one"
        : "the-archaeological-dig-talking-to-tegdak-talking-to-tegdak-without-any-artefacts-and-not-delivering-any-before");
      return;
    }
    if (stage === STAGE.ARTEFACTS) {
      talks.play(player, npcId, "the-archaeological-dig-talking-to-tegdak-after-handing-in-all-six-artefacts");
      return;
    }
    talks.play(player, npcId, "the-goblin-scribe-talking-to-tegdak");
  }

  /**
   * Live shows Tegdak every clean artefact the player holds in one conversation. The transcript writes the "another"
   * and "sixth" parts out once and points back to them, so the whole run is laid out here from its pieces.
   */
  function handInSteps(player, steps, offers) {
    const isCase = (step) => step.type === "condition";
    const artefacts = steps.filter(isCase);
    const [sixth, another] = artefacts[0].steps.filter(isCase);
    const run = offers.flatMap(({ spot }, index) => [
      ...(index ? another.steps.filter((step) => step.type !== "jump") : []),
      ...artefacts.find((step) => step.text.includes(spot.words)).steps.filter((step) => !isCase(step)),
      { type: "action", id: HAND_IN_ACTION_ID, target: offers[index] },
    ]);
    return [
      ...steps.filter((step) => !isCase(step)),
      ...run,
      ...(handedIn(player) + offers.length >= DIG_SPOTS.length ? sixth.steps : []),
    ];
  }

  function stillOffered(player, { spot, slot, item }) {
    return player.getInventory().getItems()[slot] === item && item?.getId() === spot.clean && item.getAmount() > 0;
  }

  function handIn(event) {
    const { player } = event;
    const { spot, slot } = event.target;
    // The one shown as the talk began, still where it was.
    if (!spot || stageOf(player) !== STAGE.DIGGING || !stillOffered(player, event.target) || deliveredSpots(player) & spot.bit) {
      return talks.stop(event);
    }
    event.handled = true;
    const delivered = deliveredSpots(player) | spot.bit;
    event.target.taken = true;
    player.getInventory().deleteAtSlot(slot, 1);
    player.setAttribute(HANDED_IN_ATTRIBUTE, handedIn(player) + 1);
    player.setAttribute(DELIVERED_ATTRIBUTE, delivered);
    player.getPacketSender().sendVarbit(spot.varbit, 2);
    if (handedIn(player) >= DIG_SPOTS.length) setStage(player, STAGE.ARTEFACTS);
  }

  function talkZanik({ player, npc, npcId }) {
    if (npcId !== zanik.DIG_ID && npcId !== zanik.FOLLOWER_ID) return false;
    return zanik.talk(player, npc, npcId);
  }

  function talkScribe(event) {
    const { player, npcId } = event;
    if (npcId !== GOBLIN_SCRIBE_NPC_ID || !zanik.isFollowing(player)) return false;
    const stage = stageOf(player);
    if (stage === STAGE.ARTEFACTS) {
      talks.play(player, npcId, "the-goblin-scribe-talking-to-the-goblin-scribe-with-zanik");
      return;
    }
    if (stage === STAGE.SCRIBE) {
      talks.play(player, npcId, "the-goblin-scribe-talking-to-the-goblin-scribe-with-zanik-talking-to-the-goblin-scribe-again");
      return;
    }
    return false;
  }

  function talkOldak(event) {
    const { player, npcId, npc } = event;
    if (!OLDAK_NPC_IDS.has(npcId) || !zanik.isFollowing(player)) return false;
    const variant = {
      [STAGE.ARTEFACTS]: "the-goblin-scribe-talking-to-oldak-with-zanik",
      [STAGE.SCRIBE]: "talking-to-oldak",
      [STAGE.VILLAGE]: "talking-to-oldak-returning-to-oldak-again",
    }[stageOf(player)];
    if (!variant) return false;
    talks.play(player, npcId, variant, { npc, onEnd: () => zanik.cutShort(player) });
  }

  function talkBuilder(event) {
    const { player, npcId } = event;
    if (!BUILDER_NPC_IDS.has(npcId)) return false;
    talks.play(player, npcId, "the-archaeological-dig-the-builders");
  }

  function talkGeneral(event) {
    const { player, npcId } = event;
    if (!GENERAL_NPC_IDS.has(npcId)) return false;
    const stage = stageOf(player);
    if (stage === STAGE.VILLAGE && zanik.isFollowing(player)) {
      village.playGenerals(player);
      return;
    }
    if (stage === STAGE.AMBUSH) {
      village.enterFight(player);
      return;
    }
    if (stage === STAGE.SNIPERS_DEAD) {
      village.replayKidnap(player);
      return;
    }
    if (stage >= STAGE.KIDNAPPED && stage < STAGE.COMPLETE) {
      receiveMace(player, true);
      talks.play(player, npcId, "upon-defeating-the-two-h-a-m-members-talking-to-the-generals");
      return;
    }
    return false;
  }

  /** Zanik asks a village goblin who leads them; another in the other colour disagrees. */
  function talkGoblin({ player, npcId, npc }) {
    if (!RED_GOBLIN_NPC_IDS.has(npcId) && !GREEN_GOBLIN_NPC_IDS.has(npcId)) return false;
    if (stageOf(player) !== STAGE.VILLAGE || !zanik.isFollowing(player)) return false;
    talks.play(player, npcId, "talking-to-oldak-talking-to-goblins-around-the-village", { npc });
  }

  /** "[Wartface/Bentnoze]": the first name is a green goblin's side of the story, the second a red one's. */
  function goblinLine(event, line) {
    const red = RED_GOBLIN_NPC_IDS.has(event.npcId);
    event.text = line.replace(/\[(\w+)\/(\w+)\]/g, (_, green, other) => (red ? other : green));
    if (!String(event.step?.speaker ?? "").startsWith("Goblin")) return;
    const opposed = event.step.speaker !== "Goblin";
    event.speakerName = "Goblin";
    event.speakerId = opposed ? (red ? GREEN_GOBLIN_NPC_IDS : RED_GOBLIN_NPC_IDS).values().next().value : event.npcId;
  }

  /**
   * The sergeants take turns, the one talked to first (rsprox.com 70d75f90 t1723 Mossfists, f46dc501 t1754 Slimetoes): the
   * transcript was written down with Slimetoes.
   */
  function sergeantLines(npcId, steps) {
    const lines = [...steps, { type: "line", speaker: "Sergeant Mossfists", text: DISTRACT_LINE }];
    const [first, second] = npcId === NpcIdentifiers.SERGEANT_MOSSFISTS ? ["Sergeant Mossfists", "Sergeant Slimetoes"] : ["Sergeant Slimetoes", "Sergeant Mossfists"];
    let said = 0;
    return lines.map((step) => (step.speaker
      ? { ...step, speaker: step.speaker === "Sergeant Slimetoes" ? first : second, expression: SERGEANT_HEADS[said++] } : step));
  }

  function talkSergeant(event) {
    const { player, npcId, npc } = event;
    if (!SERGEANT_NAMES.has(npcId)) return false;
    if (scenes.stateOf(player)) return tunnel.talkToSergeant(player, npc) ? undefined : false;
    const stage = stageOf(player);
    if (stage === STAGE.KIDNAPPED) {
      talks.play(player, npcId, "talking-to-the-sergeants-in-the-lumbridge-swamp", { npc, select: (steps) => sergeantLines(npcId, steps) });
      return;
    }
    if (stage !== STAGE.TUNNEL) return false;
    talks.play(player, npcId, player.getLocation().getY() >= 9000
      ? "talking-to-the-sergeants-in-the-lumbridge-swamp-talking-to-the-sergeants-in-the-lumbridge-swamp-caves"
      : "talking-to-the-sergeants-in-the-lumbridge-swamp-talking-to-the-sergeants-on-the-surface-again",
    { npc });
  }

  // ==========================================================================
  // NPC dialogue conditions
  // ==========================================================================

  function answerCondition(event) {
    const { player, npcId, stepId } = event;
    if (stepId === START_REQUIREMENT_CONDITION_ID) {
      return UR_TAG_NPC_IDS.has(npcId) || npcId === AMBASSADOR_ALVIJAR_NPC_ID ? !meetsRequirements(player) : null;
    }
    if (npcId === TEGDAK_NPC_ID) {
      if (NO_TROWEL_CONDITION_IDS.has(stepId)) return !hasTrowel(player);
      if (NO_BRUSH_CONDITION_IDS.has(stepId)) return !hasBrush(player);
      if (NO_SPACE_CONDITION_IDS.has(stepId)) return player.getInventory().isFull();
      if (stepId === TROWEL_SPACE_CONDITION_ID || BRUSH_SPACE_CONDITION_IDS.has(stepId)) return !player.getInventory().isFull();
    }
    if (GENERAL_NPC_IDS.has(npcId)) {
      if (stepId === LOST_MACE_CONDITION_ID) return !hasAncientMace(player);
      if (stepId === NO_COINS_CONDITION_ID) return !hasItem(player, COINS_ITEM_ID, 1000);
      if (stepId === HAS_COINS_CONDITION_ID) return hasItem(player, COINS_ITEM_ID, 1000);
    }
    return null;
  }

  /** The replacement tools the transcript's branch hands over. */
  function handleConditionChosen(event) {
    const { player, npcId, stepId } = event;
    if (npcId !== TEGDAK_NPC_ID || stageOf(player) !== STAGE.DIGGING) return;
    if (stepId === TROWEL_SPACE_CONDITION_ID && !hasTrowel(player)) addItem(player, TROWEL_ITEM_ID);
    if (BRUSH_SPACE_CONDITION_IDS.has(stepId) && !hasBrush(player)) addItem(player, SPECIMEN_BRUSH_ITEM_ID);
  }

  // ==========================================================================
  // Transcript action / line hooks
  // ==========================================================================

  /** The message and the stage come with Alvijar's line, not with the "Yes." two lines before it (rsprox.com 70d75f90 t502, f46dc501 t427). */
  function startQuest(player) {
    if (!meetsRequirements(player) || stageOf(player) !== 0) return;
    setStage(player, STAGE.STARTED);
    player.setAttribute(TRAIN_AGREEMENT_ATTRIBUTE, true);
    zanik.syncDig(player);
    player.sendMessage(questStartMessage(player, quest.name));
  }

  function handleAction(event) {
    const { player, npcId, stepId } = event;
    switch (stepId) {
      case HAND_IN_ACTION_ID:
        handIn(event);
        return;
      case SCRIBE_MACE_MESSAGE_ID:
        event.box = { items: [ANCIENT_MACE_ITEM_ID] };
        return;
      case OLDAK_SPHERE_MESSAGE_ID:
        event.box = { items: [GOBLIN_VILLAGE_SPHERE_ITEM_ID] };
        return;
      case OLDAK_BREAK_ACTION_ID:
        if (!OLDAK_NPC_IDS.has(npcId)) return;
        if (stageOf(player) !== STAGE.SCRIBE || !zanik.isFollowing(player)) {
          return talks.stop(event);
        }
        if (!talkMaySetOff(event)) return talks.stop(event);
        setStage(player, STAGE.VILLAGE);
        // "...and one to bring you back here."
        giveReward(player, DORGESH_KAAN_SPHERE_ITEM_ID);
        event.wait = (resume) => zanik.travel(player, resume);
        return;
      case OLDAK_ARRIVE_ACTION_ID:
        if (OLDAK_NPC_IDS.has(npcId)) zanik.fall(player);
        return;
      case OLDAK_RETURN_ACTION_ID:
        if (!OLDAK_NPC_IDS.has(npcId) || stageOf(player) !== STAGE.VILLAGE || !zanik.isFollowing(player) || !talkMaySetOff(event)) return talks.stop(event);
        event.wait = (resume) => zanik.travel(player, resume);
        return;
      case PAY_COINS_ACTION_ID:
        // The payment and the mace in one; the transcript's "receive" after it is only its wording.
        if (GENERAL_NPC_IDS.has(npcId) && stageOf(player) < STAGE.COMPLETE) reclaimMace(player);
        return;
      default:
    }
  }

  function handleLine(event) {
    const { player, npcId } = event;
    if (event.playing?.page !== talks.PAGE) return;
    if (!scenes.stateOf(player)) heads.setSpeaker(event);
    heads.setAnimation(event, SERGEANT_NAMES.has(npcId));
    const line = String(event.text ?? "");
    if (line.startsWith(START_LINE)) {
      event.before = () => startQuest(player);
      return;
    }
    if (npcId === TEGDAK_NPC_ID && line.startsWith("Here, take this trowel")) {
      event.before = () => {
        if (stageOf(player) !== STAGE.STARTED) return;
        if (!hasTrowel(player)) giveReward(player, TROWEL_ITEM_ID);
        if (!hasBrush(player)) giveReward(player, SPECIMEN_BRUSH_ITEM_ID);
        setStage(player, STAGE.DIGGING);
      };
      return;
    }
    if (npcId === TEGDAK_NPC_ID && line.startsWith(JOIN_LINE)) {
      event.before = () => { if (stageOf(player) === STAGE.ARTEFACTS) zanik.follow(player); };
      return;
    }
    if (npcId === GOBLIN_SCRIBE_NPC_ID) {
      if (line.startsWith("I'd rather not travel")) {
        event.after = () => { if (stageOf(player) === STAGE.ARTEFACTS) setStage(player, STAGE.SCRIBE); };
      }
      return;
    }
    if (RED_GOBLIN_NPC_IDS.has(npcId) || GREEN_GOBLIN_NPC_IDS.has(npcId)) return goblinLine(event, line);
    if (!SERGEANT_NAMES.has(npcId) || scenes.stateOf(player)) return;
    // "Sergeant Mossfists/Slimetoes": whichever of them is talked to.
    if (String(event.step?.speaker ?? "").includes("/")) {
      event.speakerName = SERGEANT_NAMES.get(npcId);
      event.speakerId = heads.SPEAKERS[event.speakerName];
    }
    if (line === DISTRACT_LINE) event.before = () => { if (stageOf(player) === STAGE.KIDNAPPED) setStage(player, STAGE.TUNNEL); };
  }

  // ==========================================================================
  // Digging, cleaning, hand-in items
  // ==========================================================================

  function act(player, anim, sound) {
    player.performAnimation(new Animation(anim));
    player.getPacketSender().sendSoundEffect(sound, 1, 0, 255);
  }

  function digSpot(player, spot) {
    if (stageOf(player) !== STAGE.DIGGING || dugSpots(player) & spot.bit) return;
    if (player.getInventory().isFull()) {
      player.sendMessage("You need more inventory space to store the artefact.");
      return;
    }
    act(player, DIG_ANIM, DIG_SOUND);
    player.setAttribute(SPOTS_ATTRIBUTE, dugSpots(player) | spot.bit);
    addItem(player, spot.dirty);
    talks.play(player, TEGDAK_NPC_ID, "the-archaeological-dig-digging-up-an-artefact");
    // The spade work shows before the hole does.
    scenes.Scenes.later(player, DIG_TICKS, () => syncQuestVarbits(player));
  }

  /** The players at the table -> the find they are brushing. */
  const cleaning = new WeakMap();

  /**
   * The clean find takes the dirty one's place in the pack once it is brushed. Ours: a player who has left the table by then,
   * or no longer has the find where it was, has it uncleaned; the recorded players stood still.
   */
  function cleanArtefact(player, spot, slot) {
    if (stageOf(player) < STAGE.DIGGING || !hasItem(player, spot.dirty) || cleaning.has(player)) return;
    if (!hasBrush(player)) {
      talks.play(player, TEGDAK_NPC_ID, "the-archaeological-dig-attempting-to-clean-an-artefact-without-a-brush");
      return;
    }
    act(player, CLEAN_ANIM, CLEAN_SOUND);
    player.performGraphic(new Graphic(CLEAN_SPOTANIM));
    talks.play(player, TEGDAK_NPC_ID, "the-archaeological-dig-cleaning-an-artefact-on-the-specimen-table");
    const find = player.getInventory().getItems()[slot];
    const table = player.getLocation().clone();
    const there = staying(player);
    cleaning.set(player, spot);
    scenes.Scenes.later(player, CLEAN_TICKS, () => {
      cleaning.delete(player);
      const inventory = player.getInventory();
      if (!there() || player.getForceMovement() || !table.equals(player.getLocation()) || !hasBrush(player)
        || inventory.getItems()[slot] !== find || find?.getId() !== spot.dirty) return;
      inventory.setItem(slot, new Item(spot.clean, 1)).refreshItems();
    });
  }

  function handleItemOnObject(event) {
    const { player, itemId, objectId } = event;
    if (itemId === TROWEL_ITEM_ID) {
      const spot = DIG_SPOT_BY_OBJECT.get(objectId);
      if (!spot) return;
      event.handled = true;
      digSpot(player, spot);
      return;
    }
    if (!SAMPLE_TABLE_OBJECT_IDS.has(objectId)) return;
    const spot = DIG_SPOT_BY_DIRTY.get(itemId);
    if (!spot) return;
    event.handled = true;
    cleanArtefact(player, spot, event.itemSlot ?? player.getInventory().getSlotForItemId(itemId));
  }

  function handleItemOnNpc(event) {
    const { player, npcId, itemId } = event;
    if (npcId !== TEGDAK_NPC_ID || stageOf(player) !== STAGE.DIGGING) return;
    if (
      itemId === TROWEL_ITEM_ID ||
      itemId === SPECIMEN_BRUSH_ITEM_ID ||
      DIG_SPOT_BY_DIRTY.has(itemId) ||
      DIG_SPOT_BY_CLEAN.has(itemId)
    ) {
      return;
    }
    event.handled = true;
    talks.play(player, npcId, "the-archaeological-dig-using-an-item-that-isn-t-an-artefact-on-tegdak");
  }

  function handleItemDropPolicy(event) {
    const spot = DIG_SPOT_BY_DIRTY.get(event.itemId) ?? DIG_SPOT_BY_CLEAN.get(event.itemId);
    if (!spot) return;
    const { player } = event;
    if (stageOf(player) !== STAGE.DIGGING) return;
    event.handled = true;
    event.dropToGround = false;
    if (hasItem(player, event.itemId)) player.getInventory().deleteNumber(event.itemId, 1);
    player.setAttribute(SPOTS_ATTRIBUTE, dugSpots(player) & ~spot.bit);
    player.getPacketSender().sendVarbit(spot.varbit, 0);
    talks.play(player, TEGDAK_NPC_ID, "the-archaeological-dig-dropping-an-artefact");
  }

  /** Route item: breaking the sphere is the quest's Goblin Village teleport. */
  function describeTeleports({ list }) {
    list.push({ path: ["Items", "Goblin village sphere"], key: "goblin-village", name: "Goblin Village (Another Slice of H.A.M. route)", location: VILLAGE_LANDING.clone() });
  }

  function breakRouteSphere(event) {
    const { player } = event;
    if (stageOf(player) !== STAGE.SCRIBE || !zanik.isFollowing(player)) return false;
    const source = clickedItem(event);
    if (!source.current()) return false;
    // Wiki (Goblin village sphere): it "does not work beyond level 20 Wilderness"; checked before it is used up.
    const { TeleportHandler, TeleportType } = api.core;
    if (!TeleportHandler.checkReqs(player, VILLAGE_LANDING, 20)) return true;
    TeleportHandler.confirm(player, VILLAGE_LANDING, () => {
      if (!source.spend()) return;
      setStage(player, STAGE.VILLAGE);
      zanik.despawn(player);
      TeleportHandler.teleport(player, VILLAGE_LANDING.clone(), TeleportType.NORMAL, false, () => zanik.bring(player));
    }, 20, { item: GOBLIN_VILLAGE_SPHERE_ITEM_ID, guard: questions.guard(player, source) });
    return true;
  }

  // ==========================================================================
  // Object and ladder interactions
  // ==========================================================================

  function useDoorway(player, to) {
    player.moveTo(to.clone());
    zanik.bring(player);
  }

  function enterStation(player) {
    if (stageOf(player) >= STAGE.KIDNAPPED) {
      talks.play(player, NpcIdentifiers.UR_TAG, "upon-defeating-the-two-h-a-m-members-attempting-to-enter-the-rail-station-via-dorgesh-kaan");
      return;
    }
    useDoorway(player, DIG_LANDING);
  }

  function handleObjectInteraction(event) {
    const { player, objectId, location } = event;
    const stage = stageOf(player);
    switch (objectId) {
      case DOORWAY_CITY_OBJECT_ID:
        // Outside the quest the doorway leads to the platform (LocTeleports); during it, to the dig.
        if (stage === 0 || stage >= STAGE.COMPLETE) return;
        event.handled = true;
        enterStation(player);
        return;
      case DOORWAY_DIG_OBJECT_ID:
        if (location?.x === 2489 && location?.y === 5536) return; // the platform's own exit: LocTeleports
        event.handled = true;
        useDoorway(player, CITY_LANDING);
        return;
      case TUNNEL_CRATE_OBJECT_ID:
        if (tunnel.hideBehind(player, new Location(location.x, location.y, location.z ?? 0))) event.handled = true;
        return;
      case TOWER_CRATE_OBJECT_ID:
        if (village.hideBehind(player)) event.handled = true;
        return;
      case TIED_ZANIK_OBJECT_ID:
        if (railway.untie(player)) event.handled = true;
        return;
      default:
        if (HOLE_OBJECT_IDS.has(objectId) && climbIntoHole(player)) event.handled = true;
    }
  }

  function handleDoor(event) {
    if (event.objectId === TUNNEL_DOOR_OBJECT_ID && tunnel.useDoor(event.player)) event.handled = true;
  }

  /** Down the hole by the climbing rope: the guarded tunnel, or straight to the tracks once Sigmund has been met there. */
  function climbIntoHole(player) {
    const stage = stageOf(player);
    if (stage < STAGE.TUNNEL || stage > STAGE.RAILWAY || scenes.stateOf(player)) return false;
    player.getMovementQueue().reset().setBlockMovement(true);
    player.performAnimation(new Animation(CLIMB_ANIM));
    scenes.Scenes.fade(player, true);
    const there = staying(player);
    scenes.Scenes.later(player, HOLE_TICKS, () => {
      player.getMovementQueue().setBlockMovement(false);
      // Dead or taken elsewhere on the way: left there.
      if (!there()) return scenes.Scenes.closeFade(player);
      if (sigmundExposed(player) || stageOf(player) === STAGE.RAILWAY) railway.descend(player);
      else tunnel.enter(player);
    });
    return true;
  }

  const LADDERS = new Map([
    ...[...HOLE_OBJECT_IDS].map((id) => [id, climbIntoHole]),
    [LADDER_TO_CAVES_OBJECT_ID, tunnel.climbOut],
    [LADDER_TO_RAILWAY_OBJECT_ID, tunnel.climbDown],
    [LADDER_TRAIN_OBJECT_ID, railway.climbOut],
    [LADDER_TOWER_UP_OBJECT_ID, (player) => village.climb(player, true)],
    [LADDER_TOWER_DOWN_OBJECT_ID, (player) => village.climb(player, false)],
  ]);

  function handleLaddersClimb(event) {
    if (LADDERS.get(event.objectId)?.(event.player)) event.handled = true;
  }

  // ==========================================================================
  // Login and the player's tick
  // ==========================================================================

  const within = (zone, at) => at.getX() >= zone.minX && at.getX() <= zone.maxX && at.getY() >= zone.minY && at.getY() <= zone.maxY;

  /**
   * Saves from before the live stage order used 6 for "both snipers dead" and 10 for the railway descent. The current
   * order never stores 6 with both snipers dead, nor 10 without the mace special, so those pairs can only be old saves.
   */
  function migrateLegacyStage(player) {
    const stage = stageOf(player);
    if (stage === STAGE.AMBUSH && (Number(player.getAttribute(SNIPERS_ATTRIBUTE)) || 0) === 3) setStage(player, STAGE.SNIPERS_DEAD);
    else if (stage === STAGE.RAILWAY && !specialUsed(player)) setStage(player, STAGE.TUNNEL);
    if (stage === 0 || stage >= STAGE.COMPLETE) return;
    const zone = TEMPLATE_ZONES.find((candidate) => within(candidate, player.getLocation()));
    if (zone) player.moveTo(zone.to.clone());
  }

  function handleLogin({ player }) {
    migrateLegacyStage(player);
    syncQuestVarbits(player);
    syncAfterQuest(player);
    refreshQuestList(player);
  }

  function handleLogout({ player }) {
    zanik.forget(player);
  }

  function handleProcess({ player }) {
    if (stageOf(player) === STAGE.AMBUSH && !scenes.stateOf(player) && !player.getPrivateArea?.() && player.getHitpoints() > 0
      && player.getLocation().getZ() === 0 && within(VILLAGE_FIGHT_ZONE, player.getLocation())) {
      village.enterFight(player, player.getLocation());
      return;
    }
    zanik.process(player);
  }

  // ==========================================================================
  // Registration
  // ==========================================================================

  api.persistAttribute(SPOTS_ATTRIBUTE);
  api.persistAttribute(HANDED_IN_ATTRIBUTE);
  api.persistAttribute(DELIVERED_ATTRIBUTE, 0);
  api.persistAttribute(MACE_ATTRIBUTE);
  api.persistAttribute(SPECIAL_ATTRIBUTE);
  api.persistAttribute(SIGMUND_EXPOSED_ATTRIBUTE, false);
  api.persistAttribute(TRAIN_AGREEMENT_ATTRIBUTE, false);
  api.persistAttribute(TRAIN_OPEN_ATTRIBUTE, false);
  api.persistAttribute(REACHED_SNIPERS_ATTRIBUTE, false);
  api.persistAttribute(SNIPERS_ATTRIBUTE);

  quest = registerQuest(api, {
    key: "another_slice_of_ham",
    name: "Another Slice of H.A.M.",
    varpId: VARP_SLICE,
    varbitId: VARBIT_STAGE,
    startedValue: STAGE.STARTED,
    completionValue: STAGE.COMPLETE,
    completionJingleId: 153,
    completionJingleLengthMs: 9955,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    scrollTitle: "You have completed Another Slice of H.A.M.",
    questPoints: 1,
    scrollItemId: ANCIENT_MACE_ITEM_ID,
    xpRewards: [
      { skillId: Skill.MINING.getIndex(), amount: 3000, label: "Mining" },
      { skillId: Skill.PRAYER.getIndex(), amount: 3000, label: "Prayer" },
    ],
    otherRewards: ["An Ancient Mace", "Dorgeshuun Train Access"],
    buildJournal: (player, handle) => sliceJournal(handle.getStage(player), handedIn(player)),
    onReward(player) {
      const skills = player.getSkillManager();
      skills.addExperiences(Skill.MINING, 3000);
      skills.addExperiences(Skill.PRAYER, 3000);
    },
  });

  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:condition", handleConditionChosen);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onItemOnObject(handleItemOnObject, { noted: false });
  api.onItemOnNpc(handleItemOnNpc, { noted: false });
  api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
  questions.attach(api);
  api.onItemAction("Goblin village sphere", { Break: breakRouteSphere });
  api.onItemDropPolicy(handleItemDropPolicy);
  api.onObjectInteraction(handleObjectInteraction);
  api.onCustomEvent("door:toggle", handleDoor);
  api.onCustomEvent("ladders:climb", handleLaddersClimb);
  api.onNpcInteraction("Ur-tag", { "Talk-to": talkUrTag });
  api.onNpcInteraction("Ambassador Alvijar", { "Talk-to": talkAlvijar });
  api.onNpcInteraction("Tegdak", { "Talk-to": talkTegdak });
  api.onNpcInteraction("Zanik", { "Talk-to": talkZanik });
  api.onNpcInteraction("Goblin scribe", { "Talk-to": talkScribe });
  api.onNpcInteraction("Oldak", { "Talk-to": talkOldak });
  api.onNpcInteraction("Builder", { "Talk-to": talkBuilder });
  api.onNpcInteraction("General Wartface", { "Talk-to": talkGeneral });
  api.onNpcInteraction("General Bentnoze", { "Talk-to": talkGeneral });
  api.onNpcInteraction("Goblin", { "Talk-to": talkGoblin });
  api.onNpcInteraction("Sergeant Mossfists", { "Talk-to": talkSergeant });
  api.onNpcInteraction("Sergeant Slimetoes", { "Talk-to": talkSergeant });
  api.onPlayerLogin(handleLogin);
  api.onPlayerLogout(handleLogout);
  api.onPlayerProcess(handleProcess);
};
