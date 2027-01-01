/**
 * Followers, ownership, storage and pet-specific behaviour.
 *
 * Ownership is item-backed: a pet item in the inventory, any bank tab, or an active
 * follower is the durable record; `pets.owned` remembers which pets Probita insures
 * for reclaim. Variants chosen with Metamorphosis persist in `pets:variant` keyed by
 * pet family, and are re-applied when the follower is summoned.
 */
const { NPC } = require("../../src/main/typescript/elvarg/game/entity/impl/npc/NPC");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { Sound } = require("../../src/main/typescript/elvarg/game/Sound");
const { Sounds } = require("../../src/main/typescript/elvarg/game/Sounds");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { Bank } = require("../../src/main/typescript/elvarg/game/model/container/impl/Bank");
const { PlayerDeathTask } = require("../../src/main/typescript/elvarg/game/task/impl/PlayerDeath");
const { Misc } = require("../../src/main/typescript/elvarg/util/Misc");
const { NpcIdentifiers } = require("../../src/main/typescript/elvarg/util/NpcIdentifiers");
const { ItemIdentifiers } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");
const Recovery = require("./pets/Recovery.Pets");
const Acquisition = require("./pets/Acquisition.Pets");
const Dust = require("./pets/Dust.Pets");
const Call = require("./pets/Call.Pets");
const CatchUp = require("./pets/CatchUp.Pets");
const Hidden = require("./pets/Hidden.Pets");
const Dialogue = require("./pets/Dialogue.Pets");
const RiftGuardian = require("./pets/RiftGuardian.Pets");
const TombsOfAmascut = require("./pets/TombsOfAmascut.Pets");
const Beaver = require("./pets/Beaver.Pets");
const GiantSquirrel = require("./pets/GiantSquirrel.Pets");
const Rocky = require("./pets/Rocky.Pets");
const RockGolem = require("./pets/RockGolem.Pets");
const Phoenix = require("./pets/Phoenix.Pets");
const CatInteract = require("./pets/CatInteract.Pets");
const CatTalk = require("./pets/CatTalk.Pets");
const Chase = require("./pets/Chase.Pets");
const Dogs = require("./pets/Dogs.Pets");
const DogFood = require("./pets/DogFood.Pets");
const { growthClock } = require("./pets/GrowthClock.Pets");
const { catStages } = require("./pets/CatStages.Pets");

const CAT_STAGES = catStages({ NpcIdentifiers, ItemIdentifiers });
const { chaseVermin } = Chase;

const CURRENT_PET_ATTRIBUTE = "pets:current";
// dog_update_dig_small, the dig live's adult dogs play; the Bloodhound's frames fit it.
const DOG_DIG = 14499;
// As far as an NPC can be clicked (NPCOptionPacketListener).
const DIG_REACH_TILES = 24;
/** The item of the follower the player logged out with; re-summoned on login. */
const LAST_PET_ATTRIBUTE = "pets:last";
/** Durable active follower, independent of physical inventory/bank item copies. */
const ACTIVE_PET_ATTRIBUTE = "pets:active-item";
const VARIANT_ATTRIBUTE = "pets:variant";
/** Pet families whose Metamorphosis forms the player has permanently unlocked. */
const MORPH_UNLOCK_ATTRIBUTE = "pets:morph-unlocks";
/** The kitten/cat growth, hunger and attention record; see the cat section. */
const CAT_ATTRIBUTE = "pets:cat";
/** How many fish the player has fed Gull toward its Gulliver metamorphosis (Wiki). */
const GULL_FED_ATTRIBUTE = "pets:gull-fed";
/** Every pet item the player has ever been awarded; Probita reclaims from it. */
const OWNED_ATTRIBUTE = "pets.owned";

const INTERACTION_ANIM = new Animation(827);
// RSProx229/2783 and239/4288: Lil' Zik pickup queues synth2582 with delay20.
// Keep the delay local to pet pickup; other uses of PICK_UP_ITEM are unchanged.
const PET_PICKUP_SOUND = new Sound(Sound.PICK_UP_ITEM.getId(), Sound.PICK_UP_ITEM.getVolume(), 20, Sound.PICK_UP_ITEM.getLoopType());
const FOLLOWER_INDEX_VARP = 447;
const FOLLOWER_ITEM_VARP = 448;
const MAX_XP = 200000000;
// RSProx229/2783 and239/4288: locked Lil' Zik Metamorphosis, on arrival.
const SANGUINE_DUST_UNLOCK = {permanent: true, name: "sanguine dust",
  message: "You need to earn sanguine dust from the Theatre of Blood Challenge Mode to do that."};
// Pets whose cached options include "Emote" cycle through their boss's own animations (Wiki:
// Butch, Wisp, Yami, Orion, Gull). The cycle and cooldown live on the follower NPC instance,
// so re-summoning resets them the way OSRS's re-summoned follower does.
const PET_EMOTE_COOLDOWN_TICKS = 8; // "several seconds" (0.6s a tick); no exact figure captured.
const PET_EMOTE_WAIT_MESSAGE = "You must wait a moment before your pet can do another emote.";
let pluginApi = null;
/** world.json pluginConfig: how many times likelier every skilling pet roll is (1, the default, is OSRS). */
const SKILLING_PET_MULTIPLIER_CONFIG = "Pets:skillingPetMultiplier";
let TaskClass = null;
let TaskManagerRef = null;
let NPCRespawnTaskRef = null;
let ItemDefinitionClass = null;

const PETS = [
  { enumName: "WISP", petId: NpcIdentifiers.WISP_2, houseNpcId: NpcIdentifiers.WISP, morphId: 0, itemId: 28246, dialogue: -1,
    // Whisperer: melee, bind (summon leeches), special (screech, pet form) and death (pet form).
    // No awakened completion is recorded yet; keep the earned death step locked until one is available.
    emote: [10234, 10254, 10253, { anim: 10262, unlock: { attribute: "whisperer:awakened-kills", min: 1 } }] },
  { enumName: "BUTCH", petId: NpcIdentifiers.BUTCH_2, houseNpcId: NpcIdentifiers.BUTCH, morphId: 0, itemId: 28248, dialogue: -1,
    // Vardorvis: melee, spawn, entangle (start then end; the loop between is skipped), dash, then
    // the death emote after an awakened kill.
    emote: [10340, 10345, { anim: 10342, then: { anim: 10344, delay: 2 } }, 10341, { anim: 10347, unlock: { attribute: "vardorvis:awakened-kills", min: 1 } }] },
  { enumName: "BARON", petId: NpcIdentifiers.BARON_2, houseNpcId: NpcIdentifiers.BARON, morphId: 0, itemId: 28250, dialogue: -1 },
  { enumName: "LILVIATHAN", petId: NpcIdentifiers.LILVIATHAN_2, houseNpcId: NpcIdentifiers.LILVIATHAN, morphId: 0, itemId: 28252, dialogue: -1 },
  // Araxxor: coagulated venom metamorphoses Nid into Rax (Wiki).
  { enumName: "NID", petId: 13683, morphId: 13684, itemId: 29836, dialogue: -1 },
  { enumName: "RAX", petId: 13684, morphId: 13683, itemId: 29836, dialogue: -1,
    morphUnlock: { itemId: ItemIdentifiers.COAGULATED_VENOM, consume: true, name: "coagulated venom" } },
  { enumName: "SCURRY", petId: NpcIdentifiers.SCURRY_2, houseNpcId: NpcIdentifiers.SCURRY, morphId: 0, itemId: 28801, dialogue: -1 },
  // Cache241:8336 is poh_verzik_pet;8337 verzik_pet is the normal follower.
  { enumName: "LIL_ZIK", petId: NpcIdentifiers.LIL_ZIK_2, morphId: NpcIdentifiers.LIL_MAIDEN_2, itemId: ItemIdentifiers.LIL_ZIK, familyItemId: ItemIdentifiers.LIL_ZIK, dialogue: -1 },
  { enumName: "LIL_MAIDEN", petId: NpcIdentifiers.LIL_MAIDEN_2, morphId: NpcIdentifiers.LIL_BLOAT_2, itemId: ItemIdentifiers.LIL_MAIDEN, familyItemId: ItemIdentifiers.LIL_ZIK, dialogue: -1, morphUnlock: SANGUINE_DUST_UNLOCK },
  { enumName: "LIL_BLOAT", petId: NpcIdentifiers.LIL_BLOAT_2, morphId: NpcIdentifiers.LIL_NYLO_2, itemId: ItemIdentifiers.LIL_BLOAT, familyItemId: ItemIdentifiers.LIL_ZIK, dialogue: -1, morphUnlock: SANGUINE_DUST_UNLOCK },
  { enumName: "LIL_NYLO", petId: NpcIdentifiers.LIL_NYLO_2, morphId: NpcIdentifiers.LIL_SOT_2, itemId: ItemIdentifiers.LIL_NYLO, familyItemId: ItemIdentifiers.LIL_ZIK, dialogue: -1, morphUnlock: SANGUINE_DUST_UNLOCK },
  { enumName: "LIL_SOT", petId: NpcIdentifiers.LIL_SOT_2, morphId: NpcIdentifiers.LIL_XARP_2, itemId: ItemIdentifiers.LIL_SOT, familyItemId: ItemIdentifiers.LIL_ZIK, dialogue: -1, morphUnlock: SANGUINE_DUST_UNLOCK },
  { enumName: "LIL_XARP", petId: NpcIdentifiers.LIL_XARP_2, morphId: NpcIdentifiers.LIL_ZIK_2, itemId: ItemIdentifiers.LIL_XARP, familyItemId: ItemIdentifiers.LIL_ZIK, dialogue: -1, morphUnlock: SANGUINE_DUST_UNLOCK },
  // Tombs of Amascut: the eight guardian forms share one item. Their Metamorphosis is a menu, not a cycle
  // (pets/TombsOfAmascut.Pets.js, rsprox 1757 ticks 26423-26425), so none has a morphId here.
  { enumName: "TUMEKENS_GUARDIAN", petId: 11812, morphId: 0, itemId: 27352, dialogue: -1 },
  { enumName: "ELIDINIS_GUARDIAN", petId: 11813, morphId: 0, itemId: 27352, dialogue: -1 },
  { enumName: "ZEBO", petId: 11849, morphId: 0, itemId: 27352, dialogue: -1 },
  { enumName: "KEPHRITI", petId: 11848, morphId: 0, itemId: 27352, dialogue: -1 },
  { enumName: "BABI", petId: 11847, morphId: 0, itemId: 27352, dialogue: -1 },
  { enumName: "AKKHITO", petId: 11846, morphId: 0, itemId: 27352, dialogue: -1 },
  { enumName: "TUMEKENS_DAMAGED_GUARDIAN", petId: 11850, morphId: 0, itemId: 27352, dialogue: -1 },
  { enumName: "ELIDINIS_DAMAGED_GUARDIAN", petId: 11851, morphId: 0, itemId: 27352, dialogue: -1 },
  // The Fractured Archive: Orion and Orion (robed) share one family and collection log slot.
  { enumName: "ORION", petId: NpcIdentifiers.ORION, houseNpcId: NpcIdentifiers.ORION_3, morphId: NpcIdentifiers.ORION_2, itemId: ItemIdentifiers.ORION, familyItemId: ItemIdentifiers.ORION, dialogue: -1,
    // Ocellus: melee, smoke (the noloop projectile; _start loops forever) and untether, whose
    // unleash_in rise must be followed by unleash_out or the pet snaps back to the ground.
    emote: [14842, 14853, { anim: 14857, then: { anim: 14861, delay: 2 } }] },
  { enumName: "ORION_ROBED", petId: NpcIdentifiers.ORION_2, houseNpcId: NpcIdentifiers.ORION_4, morphId: NpcIdentifiers.ORION, itemId: ItemIdentifiers.ORION_3, familyItemId: ItemIdentifiers.ORION, dialogue: -1,
    emote: [14842, 14853, { anim: 14857, then: { anim: 14861, delay: 2 } }] },
  { enumName: "SMOL_HEREDIT", petId: NpcIdentifiers.SMOL_HEREDIT_2, morphId: 0, itemId: 28960, dialogue: -1, mainDrop: true },
  { enumName: "NEXLING", petId: NpcIdentifiers.NEXLING_2, houseNpcId: NpcIdentifiers.NEXLING, morphId: 0, itemId: 26348, dialogue: -1 },
  { enumName: "VORKI", petId: NpcIdentifiers.VORKI_2, houseNpcId: NpcIdentifiers.VORKI, morphId: 0, itemId: 21992, dialogue: -1 },
  // Phantom Muspah: each form change uses charged ice (Wiki, Metamorphosis).
  { enumName: "MUPHIN", petId: 12014, morphId: 12015, itemId: 27590, dialogue: -1,
    morphUnlock: { itemId: ItemIdentifiers.CHARGED_ICE, consume: true, name: "charged ice" } },
  { enumName: "MUPHIN_MELEE", petId: 12015, morphId: 12016, itemId: 27590, dialogue: -1,
    morphUnlock: { itemId: ItemIdentifiers.CHARGED_ICE, consume: true, name: "charged ice" } },
  { enumName: "MUPHIN_SHIELDED", petId: 12016, morphId: 12014, itemId: 27590, dialogue: -1,
    morphUnlock: { itemId: ItemIdentifiers.CHARGED_ICE, consume: true, name: "charged ice" } },
  // Soul Wars pets: free metamorphosis between two items (Wiki).
  { enumName: "LIL_CREATOR", petId: NpcIdentifiers.LIL_CREATOR_2, morphId: NpcIdentifiers.LIL_DESTRUCTOR_2, itemId: 25348, dialogue: -1, morphGroup: "lil-creator" },
  { enumName: "LIL_DESTRUCTOR", petId: NpcIdentifiers.LIL_DESTRUCTOR_2, morphId: NpcIdentifiers.LIL_CREATOR_2, itemId: 25350, dialogue: -1, morphGroup: "lil-creator" },
  { enumName: "JAL_NIB_REK", petId: 7675, morphId: 8011, itemId: 21291, dialogue: -1 },
  { enumName: "TZREK_ZUK", petId: 8011, morphId: 7675, itemId: 21291, dialogue: -1 },
  // Noon and Midnight are separate items but one free metamorphosis (Wiki).
  { enumName: "MIDNIGHT", petId: 7893, morphId: 7892, itemId: 21750, dialogue: -1, morphGroup: "noon" },
  { enumName: "NOON", petId: 7892, morphId: 7893, itemId: 21748, dialogue: -1, morphGroup: "noon" },
  { enumName: "HERBI", petId: NpcIdentifiers.HERBI_2, houseNpcId: NpcIdentifiers.HERBI, morphId: 0, itemId: 21509, dialogue: -1 },
  { enumName: "ABYSSAL_ORPHAN", petId: 5884, morphId: 0, itemId: 13262, dialogue: 202, mainDrop: true,
    getDialogue(player) {
      if (!player?.getAppearance?.()?.isMale?.()) return 206;
      const ids = [202, 209];
      return ids[Misc.getRandom(ids.length - 1)];
    } },
  { enumName: "DARK_CORE", petId: 318, morphId: 8010, itemId: 12816, dialogue: 123 },
  { enumName: "CORPOREAL_CRITTER", petId: 8010, morphId: 318, itemId: 12816, dialogue: 123 },
  { enumName: "VENENATIS_SPIDERLING", petId: 5557, morphId: 11985, itemId: 13177, dialogue: 126 },
  { enumName: "VENENATIS_SPIDERLING_LEGACY", petId: 11985, morphId: 5557, itemId: 13177, dialogue: 126 },
  { enumName: "CALLISTO_CUB", petId: 5558, morphId: 11986, itemId: 13178, dialogue: 130 },
  { enumName: "CALLISTO_CUB_LEGACY", petId: 11986, morphId: 5558, itemId: 13178, dialogue: 130 },
  {
    enumName: "HELLPUPPY",
    // Cache241 distinguishes the world follower from its menagerie definition.
    petId: NpcIdentifiers.HELLPUPPY_2,
    houseNpcId: NpcIdentifiers.HELLPUPPY,
    morphId: 0,
    itemId: 13247,
    dialogue: 138,
    getDialogue() {
      const ids = [138, 143, 145, 150, 154];
      return ids[Misc.getRandom(ids.length - 1)];
    },
  },
  { enumName: "CHAOS_ELEMENTAL_JR", petId: 2055, morphId: 0, itemId: 11995, dialogue: 158 },
  { enumName: "SNAKELING", petId: NpcIdentifiers.SNAKELING_7, morphId: NpcIdentifiers.SNAKELING_8, itemId: ItemIdentifiers.PET_SNAKELING, familyItemId: ItemIdentifiers.PET_SNAKELING, dialogue: 162 },
  { enumName: "MAGMA_SNAKELING", petId: NpcIdentifiers.SNAKELING_8, morphId: NpcIdentifiers.SNAKELING_9, itemId: ItemIdentifiers.PET_SNAKELING_2, familyItemId: ItemIdentifiers.PET_SNAKELING, dialogue: 169 },
  { enumName: "TANZANITE_SNAKELING", petId: NpcIdentifiers.SNAKELING_9, morphId: NpcIdentifiers.SNAKELING_7, itemId: ItemIdentifiers.PET_SNAKELING_3, familyItemId: ItemIdentifiers.PET_SNAKELING, dialogue: 176 },
  // Cache vetionpet and vetionpet_2 follow (Metamorphosis); 5536 and 5537 are the menagerie's poh_ NPCs.
  { enumName: "VETION_JR", petId: 5559, houseNpcId: 5536, morphId: 5560, itemId: 13179, dialogue: 183 },
  { enumName: "VETION_JR_REBORN", petId: 5560, houseNpcId: 5537, morphId: 5559, itemId: 13179, dialogue: 189 },
  { enumName: "SCORPIAS_OFFSPRING", petId: 5561, morphId: 0, itemId: 13181, dialogue: 195 },
  {
    enumName: "TZREK_JAD",
    petId: 5893,
    morphId: 10625,
    itemId: 13225,
    dialogue: 212,
    getDialogue() {
      const ids = [212, 217];
      return ids[Misc.getRandom(ids.length - 1)];
    },
  },
  { enumName: "JALREK_JAD", petId: 10625, morphId: 5893, itemId: 13225, dialogue: 212, morphUnlock: { unlockFlag: "tzhaar-ket-rak:challenge-6", name: "TzHaar-Ket-Rak's sixth challenge" } },
  { enumName: "SUPREME_HATCHLING", petId: 6628, morphId: 0, itemId: 12643, dialogue: 220 },
  { enumName: "PRIME_HATCHLING", petId: 6629, morphId: 0, itemId: 12644, dialogue: 223 },
  { enumName: "REX_HATCHLING", petId: 6630, morphId: 0, itemId: 12645, dialogue: 231 },
  { enumName: "CHICK_ARRA", petId: 6631, morphId: 0, itemId: 12649, dialogue: 239 },
  { enumName: "GENERAL_AWWDOR", petId: 6632, morphId: 0, itemId: 12650, dialogue: 247 },
  {
    enumName: "COMMANDER_MINIANA",
    petId: 6633,
    morphId: 0,
    itemId: 12651,
    dialogue: 250,
    getDialogue(player) {
      if (player?.getEquipment?.()?.contains?.(11806)) return 252;
      return 250;
    },
  },
  { enumName: "KRIL_TINYROTH", petId: 6634, morphId: 0, itemId: 12652, dialogue: 254 },
  { enumName: "BABY_MOLE", petId: 6635, morphId: 10651, itemId: 12646, dialogue: 261 },
  { enumName: "BABY_MOLE_RAT", petId: 10651, morphId: 6635, itemId: 12646, dialogue: 261,
    morphUnlock: { items: [ItemIdentifiers.MOLE_CLAW, ItemIdentifiers.MOLE_SKIN], consume: true, name: "a mole claw and mole skin" } },
  { enumName: "PRINCE_BLACK_DRAGON", petId: 6636, morphId: 0, itemId: 12653, dialogue: 267 },
  // The cache's Kalphite princess item is 12647; 12654 is the duplicate id drops never use.
  // The item shows the walking form (cache kqpet_walking; Wiki, Kalphite Princess), so that is the one never changed.
  { enumName: "KALPHITE_PRINCESS", petId: 6638, morphId: 6637, itemId: 12647, dialogue: 279 },
  { enumName: "MORPHED_KALPHITE_PRINCESS", petId: 6637, morphId: 6638, itemId: 12647, dialogue: 271 },
  { enumName: "SMOKE_DEVIL", petId: NpcIdentifiers.SMOKE_DEVIL_2, morphId: NpcIdentifiers.SMOKE_DEVIL_5, itemId: ItemIdentifiers.PET_SMOKE_DEVIL, familyItemId: ItemIdentifiers.PET_SMOKE_DEVIL, dialogue: 288 },
  { enumName: "SMOKE_DEVIL_NORMAL", petId: NpcIdentifiers.SMOKE_DEVIL_5, morphId: NpcIdentifiers.SMOKE_DEVIL_2, itemId: ItemIdentifiers.PET_SMOKE_DEVIL_2, familyItemId: ItemIdentifiers.PET_SMOKE_DEVIL, dialogue: 288 },
  { enumName: "KRAKEN", petId: 6640, morphId: 0, itemId: 12655, dialogue: 291 },
  { enumName: "PENANCE_PRINCESS", petId: NpcIdentifiers.PENANCE_PET_2, houseNpcId: NpcIdentifiers.PENANCE_PET, morphId: 0, itemId: 12703, dialogue: 296 },
  // Cache241 enum1711 identifies the physical items; keep the legacy family key for dust/saves.
  { enumName: "OLMLET", petId: NpcIdentifiers.OLMLET_2, morphId: NpcIdentifiers.PUPPADILE_2, itemId: ItemIdentifiers.OLMLET, familyItemId: ItemIdentifiers.OLMLET, dialogue: 298 },
  { enumName: "PUPPADILE", petId: NpcIdentifiers.PUPPADILE_2, morphId: NpcIdentifiers.TEKTINY_2, itemId: ItemIdentifiers.PUPPADILE, familyItemId: ItemIdentifiers.OLMLET, dialogue: 298, morphUnlock: { permanent: true, name: "metamorphic dust" } },
  { enumName: "TEKTINY", petId: NpcIdentifiers.TEKTINY_2, morphId: NpcIdentifiers.ENRAGED_TEKTINY_2, itemId: ItemIdentifiers.TEKTINY, familyItemId: ItemIdentifiers.OLMLET, dialogue: 298, morphUnlock: { permanent: true, name: "metamorphic dust" } },
  { enumName: "ENRAGED_TEKTINY", petId: NpcIdentifiers.ENRAGED_TEKTINY_2, morphId: NpcIdentifiers.VANGUARD_7, itemId: ItemIdentifiers.ENRAGED_TEKTINY, familyItemId: ItemIdentifiers.OLMLET, dialogue: 298, morphUnlock: { permanent: true, name: "metamorphic dust" } },
  { enumName: "VANGUARD_PET", petId: NpcIdentifiers.VANGUARD_7, morphId: NpcIdentifiers.VASA_MINIRIO_2, itemId: ItemIdentifiers.VANGUARD, familyItemId: ItemIdentifiers.OLMLET, dialogue: 298, morphUnlock: { permanent: true, name: "metamorphic dust" } },
  { enumName: "VASA_MINIRIO", petId: NpcIdentifiers.VASA_MINIRIO_2, morphId: NpcIdentifiers.VESPINA_2, itemId: ItemIdentifiers.VASA_MINIRIO, familyItemId: ItemIdentifiers.OLMLET, dialogue: 298, morphUnlock: { permanent: true, name: "metamorphic dust" } },
  { enumName: "VESPINA", petId: NpcIdentifiers.VESPINA_2, morphId: NpcIdentifiers.FLYING_VESPINA_2, itemId: ItemIdentifiers.VESPINA, familyItemId: ItemIdentifiers.OLMLET, dialogue: 298, morphUnlock: { permanent: true, name: "metamorphic dust" } },
  { enumName: "FLYING_VESPINA", petId: NpcIdentifiers.FLYING_VESPINA_2, morphId: NpcIdentifiers.OLMLET_2, itemId: ItemIdentifiers.FLYING_VESPINA, familyItemId: ItemIdentifiers.OLMLET, dialogue: 298, morphUnlock: { permanent: true, name: "metamorphic dust" } },
  { enumName: "SKOTOS", petId: NpcIdentifiers.SKOTOS_2, houseNpcId: NpcIdentifiers.SKOTOS, morphId: 0, itemId: 21273, dialogue: 298 },
  { enumName: "IKKLE_HYDRA", petId: NpcIdentifiers.IKKLE_HYDRA, morphId: NpcIdentifiers.IKKLE_HYDRA_2, itemId: 22746, dialogue: -1 },
  { enumName: "IKKLE_HYDRA_ELECTRIC", petId: NpcIdentifiers.IKKLE_HYDRA_2, morphId: NpcIdentifiers.IKKLE_HYDRA_3, itemId: 22746, dialogue: -1 },
  { enumName: "IKKLE_HYDRA_FIRE", petId: NpcIdentifiers.IKKLE_HYDRA_3, morphId: NpcIdentifiers.IKKLE_HYDRA_4, itemId: 22746, dialogue: -1 },
  { enumName: "IKKLE_HYDRA_EXTINGUISHED", petId: NpcIdentifiers.IKKLE_HYDRA_4, morphId: NpcIdentifiers.IKKLE_HYDRA, itemId: 22746, dialogue: -1 },
  // Cache `isFollower` ids: 2144/11159/11160 are the pet; 2143/11157/11158 are static copies.
  { enumName: "SRARACHA", petId: 2144, morphId: 11159, itemId: 23495, dialogue: -1 },
  { enumName: "SRARACHA_2", petId: 11159, morphId: 11160, itemId: 23495, dialogue: -1, morphUnlock: { itemId: ItemIdentifiers.BLUE_EGG_SAC, consume: true, name: "blue egg sac" } },
  { enumName: "SRARACHA_3", petId: 11160, morphId: 2144, itemId: 23495, dialogue: -1, morphUnlock: { itemId: ItemIdentifiers.ORANGE_EGG_SAC, consume: true, name: "orange egg sac" } },
  { enumName: "SMOLCANO", petId: NpcIdentifiers.SMOLCANO_2, morphId: 0, itemId: 23760, dialogue: -1 },
  { enumName: "LITTLE_NIGHTMARE", petId: NpcIdentifiers.LITTLE_NIGHTMARE_2, morphId: NpcIdentifiers.LITTLE_PARASITE_2, itemId: 24491, dialogue: -1 },
  // The metamorph keeps the Little nightmare item (24491); the cache's separate Little
  // parasite item is not what the metamorphosis returns.
  { enumName: "LITTLE_PARASITE_PET", petId: NpcIdentifiers.LITTLE_PARASITE_2, morphId: NpcIdentifiers.LITTLE_NIGHTMARE_2, itemId: 24491, dialogue: -1,
    morphUnlock: { itemId: ItemIdentifiers.PARASITIC_EGG, consume: true, name: "a parasitic egg" } },
  { enumName: "YOUNGLLEF", petId: NpcIdentifiers.YOUNGLLEF_2, morphId: NpcIdentifiers.CORRUPTED_YOUNGLLEF_2, itemId: 23757, dialogue: -1 },
  { enumName: "CORRUPTED_YOUNGLLEF", petId: NpcIdentifiers.CORRUPTED_YOUNGLLEF_2, morphId: NpcIdentifiers.YOUNGLLEF_2, itemId: 23757, dialogue: -1, morphUnlock: { attribute: "gauntlet:stats", path: ["completions", "corrupted"], min: 1, name: "a Corrupted Gauntlet completion" } },
  { enumName: "TINY_TEMPOR", petId: NpcIdentifiers.TINY_TEMPOR_2, morphId: 0, itemId: 25602, dialogue: -1 },
  { enumName: "ABYSSAL_PROTECTOR", petId: NpcIdentifiers.ABYSSAL_PROTECTOR_2, morphId: 0, itemId: 26901, dialogue: -1 },
  { enumName: "HUBERTE", petId: NpcIdentifiers.HUBERTE_2, morphId: 0, itemId: 30152, dialogue: -1 },
  { enumName: "MOXI", petId: NpcIdentifiers.MOXI_2, morphId: 0, itemId: 30154, dialogue: -1 },
  { enumName: "BRAN", petId: NpcIdentifiers.BRAN_2, morphId: 12595, itemId: 30622, dialogue: -1 },
  { enumName: "RIC", petId: 12595, morphId: NpcIdentifiers.BRAN_2, itemId: 30622, dialogue: -1 },
  { enumName: "YAMI", petId: NpcIdentifiers.YAMI_2, morphId: 0, itemId: 30888, dialogue: -1,
    // Yama: stomp, melee, ranged/magic, axe-spin (the cache's portal swing) and the standing idle.
    emote: [12148, 12146, 12144, 12147, 12153] },
  { enumName: "DOM", petId: NpcIdentifiers.DOM_2, morphId: 0, itemId: 31130, dialogue: -1 },
  // The follower Gulldamar look: 14931 carries the Metamorph option live.
  { enumName: "GULL", petId: NpcIdentifiers.GULL_7, morphId: 14932, itemId: 31285, dialogue: -1,
    emote: [12588] }, // The gryphon chick's own attack (Wiki: a single emote).
  { enumName: "GULLIVER", petId: 14932, morphId: NpcIdentifiers.GULL_7, itemId: 31285, dialogue: -1,
    morphUnlock: { attribute: "pets:gull-fed", path: [], min: 50, name: "to feed Gull 50 raw or cooked fish" },
    emote: [12552] }, // The gryphon boss's melee attack (Wiki: a single emote).
  // Beef, Maggot marquess, Mr McGroot and Aggy: the base NPC is the world follower (`isFollower`)
  // and the `_2` id is the menagerie copy, the reverse of the older pet pairs (cache 241).
  { enumName: "BEEF", petId: NpcIdentifiers.BEEF, houseNpcId: NpcIdentifiers.BEEF_2, morphId: 0, itemId: ItemIdentifiers.BEEF, dialogue: -1 },
  { enumName: "MAGGOT_MARQUESS", petId: NpcIdentifiers.MAGGOT_MARQUESS, houseNpcId: NpcIdentifiers.MAGGOT_MARQUESS_2, morphId: 0, itemId: ItemIdentifiers.MAGGOT_MARQUESS, dialogue: -1 },
  { enumName: "MR_MCGROOT", petId: NpcIdentifiers.MR_MCGROOT, houseNpcId: NpcIdentifiers.MR_MCGROOT_2, morphId: 0, itemId: ItemIdentifiers.MR_MCGROOT, dialogue: -1 },
  { enumName: "AGGY", petId: NpcIdentifiers.AGGY, houseNpcId: NpcIdentifiers.AGGY_2, morphId: 0, itemId: ItemIdentifiers.AGGY, dialogue: -1 },
  // The Wiki requires claiming the elite Western Provinces reward, not just task completion.
  { enumName: "CHOMPY_CHICK", petId: NpcIdentifiers.CHOMPY_CHICK_2, morphId: 0, itemId: 13071, dialogue: -1,
    requiredDiaryReward: { diary: "western", tier: "elite" } },
  { enumName: "BLOODHOUND", petId: NpcIdentifiers.BLOODHOUND_2, morphId: 0, itemId: 19730, dialogue: -1 },

  // Wintertodt's reward cart (followers are 7370, as in live captures). Each colour is its own item
  // and follower, unlocked with 250 firelighters (pets/Phoenix.Pets.js adds them).
  { enumName: "PHOENIX", petId: NpcIdentifiers.PHOENIX_2, houseNpcId: NpcIdentifiers.PHOENIX, morphId: 0, itemId: 20693, familyItemId: 20693, dialogue: -1 },
  { enumName: "HERON", petId: 6722, morphId: 10636, itemId: 13320, dialogue: -1, skill: Skill.FISHING, chance: 5000 },
  { enumName: "GREAT_BLUE_HERON", petId: 10636, morphId: 6722, itemId: 13320, dialogue: -1, skill: Skill.FISHING, chance: 5000, morphUnlock: { itemId: ItemIdentifiers.SPIRIT_FLAKES, permanent: true, name: "spirit flakes" } },
  {
    enumName: "BEAVER",
    petId: NpcIdentifiers.BEAVER_11,
    dialogueVariant: "standard-dialogue-normal-variant",
    // Each recolour, the pheasant and the fox are their own item (pets/Beaver.Pets.js adds them).
    morphId: 0,
    itemId: 13322,
    familyItemId: 13322,
    dialogue: -1,
    skill: Skill.WOODCUTTING,
    chance: 5000,
  },
  {
    enumName: "GREY_CHINCHOMPA",
    petId: NpcIdentifiers.BABY_CHINCHOMPA_6,
    houseNpcId: NpcIdentifiers.BABY_CHINCHOMPA_2,
    morphId: NpcIdentifiers.BABY_CHINCHOMPA_7,
    familyItemId: ItemIdentifiers.BABY_CHINCHOMPA,
    dialogueVariant: "standard-dialogue-black-grey-red",
    itemId: 13324,
    dialogue: -1,
    skill: Skill.HUNTER,
    chance: 3000,
  },
  {
    enumName: "RED_CHINCHOMPA",
    petId: NpcIdentifiers.BABY_CHINCHOMPA_5,
    houseNpcId: NpcIdentifiers.BABY_CHINCHOMPA,
    morphId: NpcIdentifiers.BABY_CHINCHOMPA_6,
    familyItemId: ItemIdentifiers.BABY_CHINCHOMPA,
    dialogueVariant: "standard-dialogue-black-grey-red",
    itemId: 13323,
    dialogue: -1,
    skill: Skill.HUNTER,
    chance: 4000,
  },
  {
    enumName: "BLACK_CHINCHOMPA",
    petId: NpcIdentifiers.BABY_CHINCHOMPA_7,
    houseNpcId: NpcIdentifiers.BABY_CHINCHOMPA_3,
    morphId: NpcIdentifiers.BABY_CHINCHOMPA_5,
    familyItemId: ItemIdentifiers.BABY_CHINCHOMPA,
    dialogueVariant: "standard-dialogue-black-grey-red",
    itemId: 13325,
    dialogue: -1,
    skill: Skill.HUNTER,
    chance: 5000,
  },
  {
    enumName: "ROCK_GOLEM",
    itemDefinesVariant: true,
    petId: NpcIdentifiers.ROCK_GOLEM_20,
    houseNpcId: NpcIdentifiers.ROCK_GOLEM_8,
    dialogueVariant: "standard-dialogue-normal-variant",
    morphId: 0,
    itemId: 13321,
    dialogue: -1,
    skill: Skill.MINING,
    chance: 5000,
  },
  {
    enumName: "GIANT_SQUIRREL",
    petId: NpcIdentifiers.GIANT_SQUIRREL_2,
    houseNpcId: NpcIdentifiers.GIANT_SQUIRREL,
    morphId: 0,
    itemId: 20659,
    dialogue: -1,
    skill: Skill.AGILITY,
    chance: 5000,
  },
  {
    enumName: "TANGLEROOT",
    petId: NpcIdentifiers.TANGLEROOT_2,
    houseNpcId: NpcIdentifiers.TANGLEROOT,
    morphId: 0,
    itemId: 20661,
    dialogue: -1,
    dialogueVariant: "standard-dialogue",
    dialogueForm: "normal",
    skill: Skill.FARMING,
    chance: 5000,
  },
  {
    enumName: "ROCKY",
    // skillpet_thieving follows the player (rsprox_transcripts/236/03963.txt); poh_skillpet_thieving is the house's.
    petId: NpcIdentifiers.ROCKY_2,
    houseNpcId: NpcIdentifiers.ROCKY,
    // Transcript:Rocky also has tanuki (Ziggy) and red panda (Red) sections; this follower is Rocky.
    // Berries change him into those forms (pets/Rocky.Pets.js).
    dialogueVariant: "standard-dialogue",
    morphId: 0,
    itemId: 20663,
    dialogue: -1,
    skill: Skill.THIEVING,
    chance: 5000,
  },
  {
    enumName: "SOUP",
    petId: NpcIdentifiers.SOUP,
    morphId: 0,
    itemId: 31283,
    dialogue: -1,
    skill: Skill.SAILING,
    // Sailors roll Soup per action's own chance (Salvaging passes petChance); the flat
    // base keeps the entry resolvable for the skill event registration.
    chance: 800000,
  },

  // Kitten items 1555-1560: the quest grants the kitten; the item is the durable form.
  // The cache gives the six kitten followers ids 5591-5596 but does not link item colour
  // to npc, so the parallel item/npc order is used and a colour mismatch is possible.
  // ponytail: no kitten growth timer; a kitten stays a kitten until grown elsewhere.
  { enumName: "PET_KITTEN", petId: 5591, morphId: 0, itemId: 1555, dialogue: -1, reclaimable: false },
  { enumName: "PET_KITTEN_2", petId: 5592, morphId: 0, itemId: 1556, dialogue: -1, reclaimable: false },
  { enumName: "PET_KITTEN_3", petId: 5593, morphId: 0, itemId: 1557, dialogue: -1, reclaimable: false },
  { enumName: "PET_KITTEN_4", petId: 5594, morphId: 0, itemId: 1558, dialogue: -1, reclaimable: false },
  { enumName: "PET_KITTEN_5", petId: 5595, morphId: 0, itemId: 1559, dialogue: -1, reclaimable: false },
  { enumName: "PET_KITTEN_6", petId: 5596, morphId: 0, itemId: 1560, dialogue: -1, reclaimable: false },

  // Adult, overgrown and hell cat stages. The Wiki infobox lists kitten NPCs/items, adult
  // NPCs/items and overgrown NPCs/items in the same colour order, so the parallel order is
  // the mapping. Felkrash trains overgrown cats into wily cats after Ratcatchers.
  { enumName: "PET_CAT", petId: 1619, morphId: 0, itemId: 1561, dialogue: -1, reclaimable: false },
  { enumName: "PET_CAT_2", petId: 1620, morphId: 0, itemId: 1562, dialogue: -1, reclaimable: false },
  { enumName: "PET_CAT_3", petId: 1621, morphId: 0, itemId: 1563, dialogue: -1, reclaimable: false },
  { enumName: "PET_CAT_4", petId: 1622, morphId: 0, itemId: 1564, dialogue: -1, reclaimable: false },
  { enumName: "PET_CAT_5", petId: 1623, morphId: 0, itemId: 1565, dialogue: -1, reclaimable: false },
  { enumName: "PET_CAT_6", petId: 1624, morphId: 0, itemId: 1566, dialogue: -1, reclaimable: false },
  { enumName: "OVERGROWN_CAT", petId: 5598, morphId: 0, itemId: 1567, dialogue: -1, reclaimable: false },
  { enumName: "OVERGROWN_CAT_2", petId: 5599, morphId: 0, itemId: 1568, dialogue: -1, reclaimable: false },
  { enumName: "OVERGROWN_CAT_3", petId: 5600, morphId: 0, itemId: 1569, dialogue: -1, reclaimable: false },
  { enumName: "OVERGROWN_CAT_4", petId: 5601, morphId: 0, itemId: 1570, dialogue: -1, reclaimable: false },
  { enumName: "OVERGROWN_CAT_5", petId: 5602, morphId: 0, itemId: 1571, dialogue: -1, reclaimable: false },
  { enumName: "OVERGROWN_CAT_6", petId: 5603, morphId: 0, itemId: 1572, dialogue: -1, reclaimable: false },
  { enumName: "HELL_KITTEN", petId: 5597, morphId: 0, itemId: 7583, dialogue: -1, reclaimable: false },
  { enumName: "HELLCAT", petId: 1625, morphId: 0, itemId: 7582, dialogue: -1, reclaimable: false },
  { enumName: "OVERGROWN_HELLCAT", petId: 5604, morphId: 0, itemId: 7581, dialogue: -1, reclaimable: false },
  // Wily and lazy cats (Wiki infoboxes, same colour order as the overgrown cats above).
  { enumName: "WILY_CAT", petId: NpcIdentifiers.WILY_CAT_2, morphId: 0, itemId: ItemIdentifiers.WILY_CAT_2, dialogue: -1, reclaimable: false },
  { enumName: "WILY_CAT_2", petId: NpcIdentifiers.WILY_CAT, morphId: 0, itemId: ItemIdentifiers.WILY_CAT, dialogue: -1, reclaimable: false },
  { enumName: "WILY_CAT_3", petId: NpcIdentifiers.WILY_CAT_3, morphId: 0, itemId: ItemIdentifiers.WILY_CAT_3, dialogue: -1, reclaimable: false },
  { enumName: "WILY_CAT_4", petId: NpcIdentifiers.WILY_CAT_4, morphId: 0, itemId: ItemIdentifiers.WILY_CAT_4, dialogue: -1, reclaimable: false },
  { enumName: "WILY_CAT_5", petId: NpcIdentifiers.WILY_CAT_5, morphId: 0, itemId: ItemIdentifiers.WILY_CAT_5, dialogue: -1, reclaimable: false },
  { enumName: "WILY_CAT_6", petId: NpcIdentifiers.WILY_CAT_6, morphId: 0, itemId: ItemIdentifiers.WILY_CAT_6, dialogue: -1, reclaimable: false },
  { enumName: "LAZY_CAT", petId: NpcIdentifiers.LAZY_CAT_2, morphId: 0, itemId: ItemIdentifiers.LAZY_CAT_2, dialogue: -1, reclaimable: false },
  { enumName: "LAZY_CAT_2", petId: NpcIdentifiers.LAZY_CAT, morphId: 0, itemId: ItemIdentifiers.LAZY_CAT, dialogue: -1, reclaimable: false },
  { enumName: "LAZY_CAT_3", petId: NpcIdentifiers.LAZY_CAT_3, morphId: 0, itemId: ItemIdentifiers.LAZY_CAT_3, dialogue: -1, reclaimable: false },
  { enumName: "LAZY_CAT_4", petId: NpcIdentifiers.LAZY_CAT_4, morphId: 0, itemId: ItemIdentifiers.LAZY_CAT_4, dialogue: -1, reclaimable: false },
  { enumName: "LAZY_CAT_5", petId: NpcIdentifiers.LAZY_CAT_5, morphId: 0, itemId: ItemIdentifiers.LAZY_CAT_5, dialogue: -1, reclaimable: false },
  { enumName: "LAZY_CAT_6", petId: NpcIdentifiers.LAZY_CAT_6, morphId: 0, itemId: ItemIdentifiers.LAZY_CAT_6, dialogue: -1, reclaimable: false },
  { enumName: "WILY_HELLCAT", petId: NpcIdentifiers.WILY_HELLCAT, morphId: 0, itemId: ItemIdentifiers.WILY_HELLCAT, dialogue: -1, reclaimable: false },
  { enumName: "LAZY_HELLCAT", petId: NpcIdentifiers.LAZY_HELLCAT, morphId: 0, itemId: ItemIdentifiers.LAZY_HELL_CAT, dialogue: -1, reclaimable: false },

  {
    enumName: "FIRE_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_15,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN,
    morphId: 0,
    itemId: 20665,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "AIR_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_16,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_2,
    morphId: 0,
    itemId: 20667,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "MIND_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_17,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_3,
    morphId: 0,
    itemId: 20669,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "WATER_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_18,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_4,
    morphId: 0,
    itemId: 20671,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "EARTH_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_19,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_5,
    morphId: 0,
    itemId: 20673,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "BODY_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_20,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_6,
    morphId: 0,
    itemId: 20675,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "COSMIC_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_21,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_7,
    morphId: 0,
    itemId: 20677,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "CHAOS_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_22,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_8,
    morphId: 0,
    itemId: 20679,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "NATURE_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_23,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_9,
    morphId: 0,
    itemId: 20681,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "LAW_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_24,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_10,
    morphId: 0,
    itemId: 20683,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "DEATH_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_25,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_11,
    morphId: 0,
    itemId: 20685,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "SOUL_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_26,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_12,
    morphId: 0,
    itemId: 20687,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "ASTRAL_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_27,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_13,
    morphId: 0,
    itemId: 20689,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  {
    enumName: "BLOOD_RIFT_GUARDIAN",
    petId: NpcIdentifiers.RIFT_GUARDIAN_28,
    houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_14,
    morphId: 0,
    itemId: 20691,
    familyItemId: ItemIdentifiers.RIFT_GUARDIAN,
    dialogue: -1,
    skill: Skill.RUNECRAFTING,
    chance: 8000,
  },
  { enumName: "WRATH_RIFT_GUARDIAN", petId: NpcIdentifiers.RIFT_GUARDIAN_30, houseNpcId: NpcIdentifiers.RIFT_GUARDIAN_29, morphId: 0, itemId: ItemIdentifiers.RIFT_GUARDIAN_15, familyItemId: ItemIdentifiers.RIFT_GUARDIAN, dialogue: -1, skill: Skill.RUNECRAFTING, chance: 8000 },
  // The Greatish guardian: no altar gives it, only the Guardian's eye (pets/RiftGuardian.Pets.js).
  { enumName: "GOTR_RIFT_GUARDIAN", petId: NpcIdentifiers.GREATISH_GUARDIAN_2, houseNpcId: NpcIdentifiers.GREATISH_GUARDIAN, morphId: 0, itemId: ItemIdentifiers.GREATISH_GUARDIAN, familyItemId: ItemIdentifiers.RIFT_GUARDIAN, dialogue: -1, skill: Skill.RUNECRAFTING, chance: 8000 },
];

// Cache puppy followers and their inventory forms have the same colour order;
// each real item is followed by its bank placeholder.
const FIRST_PUPPY_NPC_ID = NpcIdentifiers.LABRADOR_PUPPY;
const LAST_PUPPY_NPC_ID = NpcIdentifiers.YORKIE_PUPPY_3;
const FIRST_PUPPY_ITEM_ID = ItemIdentifiers.LABRADOR_PUPPY;
for (let npcId = FIRST_PUPPY_NPC_ID; npcId <= LAST_PUPPY_NPC_ID; npcId++) {
  PETS.push({ enumName: `SHELTER_PUPPY_${npcId}`, petId: npcId, morphId: 0,
    itemId: FIRST_PUPPY_ITEM_ID + (npcId - FIRST_PUPPY_NPC_ID) * 2,
    dialogue: -1, reclaimable: false, puppy: true });
}

const PET_BY_ID = new Map();
const PET_BY_HOUSE_ID = new Map();
const PET_BY_ITEM_ID = new Map();
const PET_BY_NAME = new Map();

for (const pet of PETS) {
  PET_BY_ID.set(pet.petId, pet);
  if (Number.isInteger(pet.houseNpcId)) PET_BY_HOUSE_ID.set(pet.houseNpcId, pet);
  PET_BY_NAME.set(pet.enumName, pet);
  if (Number.isInteger(pet.itemId) && !PET_BY_ITEM_ID.has(pet.itemId)) {
    PET_BY_ITEM_ID.set(pet.itemId, pet);
  }
}

const SKILLING_PETS = [
  PET_BY_NAME.get("HERON"),
  PET_BY_NAME.get("BEAVER"),
  PET_BY_NAME.get("GREY_CHINCHOMPA"),
  PET_BY_NAME.get("RED_CHINCHOMPA"),
  PET_BY_NAME.get("BLACK_CHINCHOMPA"),
  PET_BY_NAME.get("ROCK_GOLEM"),
  PET_BY_NAME.get("GIANT_SQUIRREL"),
  PET_BY_NAME.get("TANGLEROOT"),
  PET_BY_NAME.get("ROCKY"),
  PET_BY_NAME.get("SOUP"),
  ...PETS.filter((pet) => pet.enumName.endsWith("_RIFT_GUARDIAN")),
].filter((pet) => pet != null);

/** A skill has one pet whatever its colour; a morph group one pet across items; otherwise its item. */
function petFamily(pet) {
  if (pet.morphGroup) return `group:${pet.morphGroup}`;
  return pet.skill != null ? `skill:${normalizeSkillName(pet.skill)}` : `item:${pet.familyItemId ?? pet.itemId}`;
}

function getOwnedPetItems(player) {
  const owned = player.getAttribute(OWNED_ATTRIBUTE);
  return Array.isArray(owned) ? owned.filter((itemId) => getPetForItemId(itemId)).map((itemId) => {
    const pet = getPetForItemId(itemId);
    // Legacy ownership only stored the base item, even when the lost pet had a form.
    if (pet.familyItemId === itemId) {
      const variant = getPetByNpcId(getStoredVariant(player, pet));
      if (variant) return variant.itemId;
    }
    return itemId;
  }) : [];
}

function ownsPetFamily(player, pet) {
  const family = petFamily(pet);
  return getOwnedPetItems(player).some((itemId) => {
    const owned = getPetForItemId(itemId);
    return owned != null && petFamily(owned) === family;
  });
}

/** `announce`: false records the pet without the collection log sync (awardPet sends its lines first). */
function recordOwnership(player, pet, { announce = true } = {}) {
  if (pet?.reclaimable === false) return;
  const family = petFamily(pet);
  const owned = getOwnedPetItems(player);
  // One ownership record per pet family: a metamorphosis that changes the item (a
  // rift guardian's colour) replaces the old record instead of insuring both.
  const others = owned.filter((itemId) => {
    const other = getPetForItemId(itemId);
    return other == null || petFamily(other) !== family;
  });
  if (others.length === owned.length && owned.includes(pet.itemId)) return;
  player.setAttribute(OWNED_ATTRIBUTE, [...others, pet.itemId]);
  pluginApi.emitCustomEvent("persistence:save", { player, reason: "pet-insurance" });
  if (announce) syncCollectionLog(player, { silent: false });
}

/**
 * A new pet's lines, as recorded (rsprox_transcripts/234/03285.txt:287458-287462, 227/00101.txt:602776-602778,
 * 227/01857.txt:421583-421585): the red follow line, the purple insurance line (Wiki, Probita: "One-off pets are now
 * automatically insured upon receiving one"), then the collection log's.
 */
const FOLLOWED = "<col=ef1020>You have a funny feeling like you're being followed.</col>";
const WOULD_HAVE_BEEN_FOLLOWED = "<col=ef1020>You have a funny feeling like you would have been followed...</col>";
const INSURED = "<col=800080>Your new pet has been automatically insured. If lost, it can be reclaimed from Probita in Ardougne.</col>";

/** The collection log lists one item per pet: a skilling pet's base colour, never a morph. */
function collectionLogItemId(pet) {
  // A physical family's insurance/menagerie base need not be its Collection Log
  // item: chinchompas store under red, but the log lists grey.
  if (pet?.skill != null) {
    const base = SKILLING_PETS.find((candidate) => candidate.skill === pet.skill);
    return base?.itemId ?? pet.familyItemId ?? pet.itemId;
  }
  return pet?.familyItemId ?? pet?.itemId;
}

/**
 * Makes sure every owned pet is in the collection log (plugins/achievements/collectionlog/). Only a newly
 * recorded pet announces itself; login and reclaiming re-sync silently.
 */
function syncCollectionLog(player, { silent = true } = {}) {
  if (!player || !pluginApi) return;
  for (const itemId of getOwnedPetItems(player)) {
    const logId = collectionLogItemId(getPetForItemId(itemId));
    if (Number.isInteger(logId)) pluginApi.emitCustomEvent("collection-log:obtain", { player, itemId: logId, ensure: true, silent });
  }
}

/** One pet item into the backpack, or the ground when there is no space. */
function deliverPetItem(player, itemId) {
  if (!player.getInventory().isFull()) {
    player.getInventory().adds(itemId, 1);
    return true;
  }
  ItemOnGroundManager.registerNonGlobal(player, new Item(itemId));
  return false;
}

/** A pet won by someone who has left the world: insured in their save, for Probita to return, or given to their new login. */
function insureForAbsent(player, pet) {
  const name = player.getUsername();
  const online = World.getPlayerByName(name);
  if (online) return awardPet(online, pet.itemId);
  if (!pet.mainDrop && ownsPetFamily(player, pet)) return false;
  if (pet.reclaimable === false || pet.mainDrop) {
    ItemOnGroundManager.registerNonGlobal(player, new Item(pet.itemId));
    return true;
  }
  const update = (save) => {
    const owned = save.attributes?.[OWNED_ATTRIBUTE];
    save.attributes = { ...(save.attributes ?? {}), [OWNED_ATTRIBUTE]: [...new Set([...(Array.isArray(owned) ? owned : []), pet.itemId])] };
  };
  pluginApi.core.GameConstants.PLAYER_PERSISTENCE.updateOffline(name, update, "pet-insurance", player.getProfile())
    .catch((error) => console.warn(`[pets] could not insure ${name}'s pet`, error));
  return true;
}

/**
 * Awards a pet the way OSRS does: a follower if there is none, otherwise into the
 * backpack; a pet the player already owns is a "would have been followed" miss,
 * unless the pet is a main drop (Abyssal orphan, Smol Heredit) which always lands.
 */
function awardPet(player, itemId, { npc = null } = {}) {
  const pet = getPetForItemId(itemId);
  if (!pet) return false;
  // Conditions the drop table cannot express (a diary gate) are enforced here; the roll is
  // consumed without a pet so the source can never grant it early.
  if (!Acquisition.eligible(player, pet)) return false;
  if (player.hasLeftWorld?.()) return insureForAbsent(player, pet);
  if (ownsPetFamily(player, pet)) {
    if (pet.mainDrop) {
      deliverPetItem(player, pet.itemId);
      return true;
    }
    // rsprox_transcripts/227/01751.txt:97166: red, as the follow line.
    player.sendMessage(WOULD_HAVE_BEEN_FOLLOWED);
    return false;
  }
  recordOwnership(player, pet, { announce: false });
  const announce = () => {
    if (pet.reclaimable !== false) player.sendMessage(INSURED);
    syncCollectionLog(player, { silent: false });
  };
  // "pets:obtained" { player, itemId, skill, experience, npc }: a new pet (a league's "Obtain any Skilling Pet", a clan
  // broadcast); `skill` and `experience` a skilling pet's, `npc` the NPC whose drop it was (null elsewhere).
  pluginApi?.emitCustomEvent?.("pets:obtained", {
    player,
    itemId: pet.itemId,
    skill: pet.skill?.getName?.() ?? null,
    experience: pet.skill != null ? player.getSkillManager?.()?.getExperience?.(pet.skill) ?? null : null,
    npc,
  });
  const following = player.getAttribute?.(CURRENT_PET_ATTRIBUTE)?.isRegistered?.() === true;
  if (following && player.getInventory().isFull()) {
    // OSRS then loses the pet to Probita; the owned record lets her return it.
    player.sendMessage("You have a funny feeling like you would have been followed... Probita can help.");
    announce();
    return true;
  }
  if (following) {
    player.getInventory().adds(pet.itemId, 1);
    player.sendMessage("You feel something weird sneaking into your backpack.");
    announce();
    return true;
  }
  const dropped = drop(player, pet.itemId, true);
  announce();
  return dropped;
}

/**
 * `pets:award` { player, itemId, source }: content-owned sources (a minigame reward,
 * a gamble) ask the follower system to deliver a pet through the normal award path.
 */
function awardPetRequest(request) {
  if (!request?.player || !Number.isInteger(request.itemId)) return;
  request.awarded = awardPet(request.player, request.itemId);
}

/**
 * `pets:summon` { player, itemId, following }: content that hands a pet over in person (Gertrude's first
 * kitten) drops it as the player's follower, with no award, insurance or "followed" lines. With a
 * follower already out it goes into the inventory (or under the player when that is full), as a
 * reward drop does; `summoned` says the pet system took it, `following` whether it now follows. Both
 * answer what the player has afterwards, also when the drop fails part-way.
 */
function summonPetRequest(request) {
  const player = request?.player;
  if (!player || !Number.isInteger(request.itemId) || !getPetForItemId(request.itemId)) return;
  const before = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  const held = petItemCount(player, request.itemId);
  try {
    drop(player, request.itemId, true, { silent: true });
  } finally {
    const current = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
    request.summoned = (current != null && current !== before) || petItemCount(player, request.itemId) > held;
    request.following = current?.isRegistered?.() === true && getPetByNpcId(current.getId())?.itemId === request.itemId;
    request.pet = request.following ? current : null;
  }
}

/** How many of this pet item the player has in the inventory and dropped on the ground. */
function petItemCount(player, itemId) {
  const dropped = World.getItems().filter((entry) => entry?.getItem().getId() === itemId
    && !entry.isPendingRemoval() && ItemOnGroundManager.isOwner(player.getUsername(), entry));
  return player.getInventory().getAmount(itemId) + dropped.length;
}

/** Does the player hold this pet item anywhere (follower, inventory, bank)? */
function holdsPetItem(player, itemId) {
  if (holdsPetItemOutsideHouse(player, itemId)) return true;
  // Somewhere else that keeps pets (a player-owned house's menagerie) answers for its own.
  const request = { player, itemId, held: false };
  pluginApi?.emitCustomEvent("pets:held-elsewhere", request);
  return request.held;
}

/** Probita's "Let's have a look...": every insured pet the player no longer has comes back. */
/**
 * "pets:current" { player, pet }: answers with the player's follower in the world, if any
 * (Temple Trekking's followers won't leave while one wanders).
 */
function answerCurrentPet(request) {
  const pet = request?.player?.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  if (!pet?.isRegistered?.()) return;
  request.pet = pet;
  request.oneOff = getPetByNpcId(pet.getId())?.reclaimable !== false;
}

/** "pets:rat-pits-cat" { player, cat }: the following cat's stage and follower, if any. */
function answerRatPitsCat(request) {
  const player = request?.player;
  if (!player) return;
  const npc = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  if (!npc?.isRegistered?.() || npc.getOwner?.() !== player) return;
  const info = catInfoOf(getPetByNpcId(npc.getId()));
  if (!info) return;
  request.cat = { npc, stage: info.stage, colour: info.colour };
}

/**
 * "pets:owns" { player, itemId, owns }: whether the player owns the pet that item is (or one of
 * its family), as the Font of Consumption asks before it rolls an unsired.
 */
function answerOwnsPet(request) {
  const pet = getPetForItemId(request?.itemId);
  if (pet && request.player && ownsPetFamily(request.player, pet)) request.owns = true;
}

function answerPetDefinitions(request) {
  request.pets = PETS;
}
/** The menagerie's NPC for a pet whose forms share one item: the chosen one, as a drop would show it. */
function answerHouseNpc(request) {
  const pet = PET_BY_ITEM_ID.get(request.itemId);
  if (!pet || pet.familyItemId) return;
  const form = PET_BY_ID.get(getStoredVariant(request.player, pet)) ?? pet;
  request.npcId = form.houseNpcId ?? form.petId;
}

function answerPetEligibility(request) {
  request.eligible = Acquisition.eligible(request.player, getPetForItemId(request.itemId));
}

function releasePet(request) {
  const { player, npc } = request;
  if (!npc || !getPetByNpcId(npc.getId()) || player?.getAttribute?.(CURRENT_PET_ATTRIBUTE) !== npc
      || npc.getOwner?.() !== player) return;
  const pet = getPetByNpcId(npc.getId());
  despawnPetNpc(npc);
  player.setAttribute(CURRENT_PET_ATTRIBUTE, null);
  player.setAttribute(LAST_PET_ATTRIBUTE, null);
  player.setAttribute(ACTIVE_PET_ATTRIBUTE, null);
  if (pet.puppy) Dogs.letGo(player, pet);
  Dogs.stop(player);
  syncFollowerIndex(player, null);
  request.released = true;
}

function reclaimPets(event) {
  if (event.npcId !== NpcIdentifiers.PROBITA || event.action !== "open_interface" || event.target !== "Pet Insurance") {
    return;
  }
  event.handled = true;
  event.end = true;
  Recovery.open(event);
}

/**
 * Boss pets come straight to the killer instead of landing on the floor. A boss whose loot waits for a claim (the Royal
 * Titans' corpses) holds its death roll back ("pets:hold-for-claim" { player, npc, npcId, claim, hold }): its pet then
 * comes with the claim's own roll (marked `claim` on npc-drops:roll), to whoever claims, not to the last hitter.
 */
function awardDroppedPets({ player, npc, npcId, drops, claim }) {
  if (!player || !Array.isArray(drops)) return;
  const hold = { player, npc, npcId, claim: claim === true, hold: false };
  pluginApi?.emitCustomEvent?.("pets:hold-for-claim", hold);
  if (hold.hold === true) return;
  for (let index = drops.length - 1; index >= 0; index--) {
    const itemId = drops[index]?.itemId ?? drops[index]?.id;
    if (!getPetForItemId(itemId)) continue;
    drops.splice(index, 1);
    awardPet(player, itemId, { npc });
  }
}

/**
 * "pets:extensions" { pets, services }: asked once as this plugin registers, before it hooks its
 * pets' NPC ids, so another plugin can add pets of its own (Plugin Hub plugins load first, from
 * plugins/imported/). A listener pushes rows like this table's onto `pets`:
 *   { petId, itemId, enumName?, morphId?, dialogue?, reclaimable?, ... }
 * petId is the follower's NPC id and itemId the item it is summoned from; any other fields stay
 * on the row, for the adding plugin to read back (its "pets:interact" handler gets the row as
 * `pet`). `services` lends the ownership helpers such a plugin needs: getOwnedPetItems(player),
 * holdsPetItem(player, itemId), getPetForItemId(itemId) and getPetByNpcId(npcId). A second
 * register (tests) replaces the previous extension pets.
 */
function addExtensionPets(api) {
  for (let index = PETS.length - 1; index >= 0; index--) {
    const pet = PETS[index];
    if (!pet.extension) continue;
    PETS.splice(index, 1);
    PET_BY_ID.delete(pet.petId);
    PET_BY_NAME.delete(pet.enumName);
    if (PET_BY_ITEM_ID.get(pet.itemId) === pet) PET_BY_ITEM_ID.delete(pet.itemId);
  }
  const request = { pets: [], services: { getOwnedPetItems, holdsPetItem, getPetForItemId, getPetByNpcId } };
  api.emitCustomEvent?.("pets:extensions", request);
  addPets(request.pets);
}

/** The rows of "pets:extensions" that are pets now; the others are said in the console. */
function addPets(rows) {
  const added = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || !Number.isInteger(row.petId) || !Number.isInteger(row.itemId)) {
      console.error("[pets] an extension pet needs whole-number petId and itemId; skipped", row);
      continue;
    }
    if (PET_BY_ID.has(row.petId) || PET_BY_ITEM_ID.has(row.itemId)) {
      console.error(`[pets] extension pet NPC ${row.petId} or item ${row.itemId} is already a pet's; skipped`);
      continue;
    }
    const pet = { morphId: 0, dialogue: -1, ...row, enumName: row.enumName ?? `EXTENSION_${row.petId}`, extension: true };
    PETS.push(pet);
    PET_BY_ID.set(pet.petId, pet);
    PET_BY_NAME.set(pet.enumName, pet);
    PET_BY_ITEM_ID.set(pet.itemId, pet);
    added.push(pet);
  }
  return added;
}

/** Installed plugins can register pets once their cache IDs resolve. */
function registerPets(api, { pets }) {
  addLatePets(api, pets);
}

function replacePet({ player, npc, npcId, itemId }) {
  if (npc && player.getAttribute(CURRENT_PET_ATTRIBUTE) === npc) replaceFollowerNpc(player, npc, npcId, itemId);
}

function addLatePets(api, rows) {
  const added = addPets(rows).map((pet) => pet.petId);
  if (added.length) for (let clickType = 1; clickType <= 5; clickType++) api.onNpcClick(added, clickType, handlePetClick);
}

function getPetByNpcId(id) {
  return PET_BY_ID.get(id) ?? null;
}

function getPetForItemId(itemId) {
  return PET_BY_ITEM_ID.get(itemId) ?? null;
}

function getPetDisplayName(pet) {
  if (!pet) {
    return "pet";
  }
  const name = ItemDefinitionClass?.forId?.(pet.itemId)?.getName?.();
  if (typeof name === "string" && name.trim() && name.toLowerCase() !== "null") return name;
  return Misc.capitalizeWords(pet.enumName.toLowerCase().replace(/_/g, " "));
}

function normalizeSkillName(skill) {
  const skillName =
    skill?.getName?.() ??
    skill?.name ??
    (typeof skill === "number" && typeof Skill?.[skill] === "string" ? Skill[skill] : null);
  if (typeof skillName === "string" && skillName.length > 0) {
    return skillName.toLowerCase().replace(/_/g, " ");
  }
  if (typeof skill === "number" && typeof Skill?.[skill] === "string") {
    return Skill[skill].toLowerCase().replace(/_/g, " ");
  }
  return String(skill).toLowerCase().replace(/_/g, " ");
}

function log(event, extra = {}) {
  if (pluginApi && typeof pluginApi.log === "function") {
    pluginApi.log(event, extra);
    return;
  }
  try {
    console.log(`[plugin:Pets] ${event}`, extra);
  } catch {
    // Best-effort logging only.
  }
}

// ---------------------------------------------------------------- variants

function getVariantMap(player) {
  const stored = player.getAttribute?.(VARIANT_ATTRIBUTE);
  return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
}

/** The stored npc id of the chosen metamorphosis form for this pet's family. */
function getStoredVariant(player, pet) {
  // Physical forms are authoritative, including old saves with a stale family preference.
  if (pet.itemDefinesVariant) return pet.petId;
  const variant = getVariantMap(player)[petFamily(pet)];
  // Older saves used the house definition as the follower. Resolve that legacy
  // form without registering actual menagerie NPCs as owned world pets.
  const variantPet = Number.isInteger(variant) ? getPetByNpcId(variant) ?? PET_BY_HOUSE_ID.get(variant) : null;
  return variantPet && petFamily(variantPet) === petFamily(pet) ? variantPet.petId : 0;
}

function setStoredVariant(player, pet, npcId) {
  player.setAttribute(VARIANT_ATTRIBUTE, { ...getVariantMap(player), [petFamily(pet)]: npcId });
}

/** Re-applies the chosen form to a freshly summoned follower. */
function applyStoredVariant(player, npc, pet) {
  if (pet.familyItemId) {
    // Old saves encoded every form as the base item plus a variant. Once ownership
    // records the real item, physical item identity wins over a family's later preference.
    const owned = player.getAttribute(OWNED_ATTRIBUTE);
    const legacy = pet.itemId === pet.familyItemId && Array.isArray(owned) && owned.includes(pet.familyItemId);
    const chosen = legacy ? getStoredVariant(player, pet) || pet.petId : pet.petId;
    setStoredVariant(player, pet, chosen);
    if (chosen !== npc.getRealId?.()) npc.setNpcTransformationId(chosen);
    return;
  }
  const variant = getStoredVariant(player, pet);
  if (variant && variant !== npc.getRealId?.()) {
    npc.setNpcTransformationId(variant);
  }
}

// ---------------------------------------------------------------- metamorphosis unlocks

function getMorphUnlocks(player) {
  const unlocks = player.getAttribute?.(MORPH_UNLOCK_ATTRIBUTE);
  return Array.isArray(unlocks) ? unlocks : [];
}

function unlockMorphFamily(player, family) {
  const unlocks = getMorphUnlocks(player);
  if (!unlocks.includes(family)) player.setAttribute(MORPH_UNLOCK_ATTRIBUTE, [...unlocks, family]);
}

/**
 * The Wiki Metamorphosis requirements. A form without a `morphUnlock` is free to change to;
 * item forms need the item (consumed unless `permanent`), `permanent` forms record the family
 * unlock once, and flag/attribute forms need the unlock content to have been completed.
 * Denied morphs never change the pet.
 */
function checkMorphUnlock(player, next) {
  const req = next?.morphUnlock;
  if (!req) return { ok: true };
  const family = petFamily(next);
  if (req.permanent && getMorphUnlocks(player).includes(family)) return { ok: true };
  if (req.unlockFlag && player.getAttribute?.(req.unlockFlag) === true) return { ok: true };
  if (req.attribute) {
    let value = player.getAttribute?.(req.attribute);
    for (const key of req.path ?? []) value = value?.[key];
    if (Number(value) >= (req.min ?? 1)) return { ok: true };
    return { ok: false, message: `You need ${req.name} to metamorphose your pet like that.` };
  }
  const itemIds = req.items ?? (req.itemId ? [req.itemId] : null);
  if (itemIds) {
    const missing = itemIds.filter((itemId) => !player.getInventory?.()?.contains?.(itemId));
    if (missing.length === 0) {
      return {
        ok: true,
        itemIds,
        consume: req.consume !== false,
        permanent: req.permanent === true,
      };
    }
    return { ok: false, message: `You need ${req.name} to metamorphose your pet like that.` };
  }
  return { ok: false, message: req.message ?? `You need to unlock ${req.name} first.` };
}

// ---------------------------------------------------------------- cats

/** The Wiki growth clock: one event per 90 s of following, three hours to an adult. */
const CAT_GROWTH_TICK = 150;
const CAT_KITTEN_GROWTH = 120;
/** The Wiki gives five to six hours for adult to overgrown; the upper bound is used. */
const CAT_ADULT_GROWTH = 240;
const CAT_FEED_MS = 24 * 60 * 1000;
const CAT_FEED_WARN_MS = 3 * 60 * 1000;
const CAT_ATTENTION_MS = 25 * 60 * 1000;
const CAT_ATTENTION_WARN_MS = 7 * 60 * 1000;
const CAT_WOOL_MS = 51 * 60 * 1000;
const CAT_STROKE_MS = 18 * 60 * 1000;
const CAT_STROKE_SATIATED_MS = 25 * 60 * 1000;
/** Wiki (Transcript:Kitten): the item-on-kitten lines and the purr they carry. */
const CAT_PURR = "Purr!";
const CAT_MILK_PURR = "Purpurr";
const CAT_PURR_SOUND = 340; // purr, the same sound the Stroke interaction uses
const CAT_GOBBLE = "The kitten gobbles up the fish.";
const CAT_LAP = "The kitten laps up the milk.";
const CAT_WOOL_LINE = "That kitten loves to play with that ball of wool. I think it is its favourite.";
/** The recorded item-on-kitten sequence: the player reaches down, the kitten rolls over, the line uses chathap2. */
const CAT_PICKUP_SEQ = "human_pickupfloor";
const CAT_ROLL_SEQ = "cat_rollingover";
const CAT_ITEM_LINE_HEAD = 568;
// Wiki "Wily cat" / "Lazy cat": a 50% and about 33% base success rate. Their extra
// activity-level roll is not modelled. Wiki "Overgrown cat": it "will lose its ability to
// catch vermin", so its chase never succeeds.
const CAT_RAT_CHANCE = {
  kitten: 0.1, hellkitten: 0.1,
  cat: 0.5, hellcat: 0.5,
  overgrown: 0, overgrown_hellcat: 0,
  wily: 0.5, wily_hellcat: 0.5,
  lazy: 1 / 3, lazy_hellcat: 1 / 3,
};
/**
 * Wiki "Hellcat": an adult, wily or lazy cat that catches seven hell-rats becomes a hellcat.
 * An overgrown cat "will lose its ability to catch vermin" (Wiki "Overgrown cat"); its
 * hell form comes from growing a hellcat or from hell-rat behemoths (CAT_BEHEMOTH_HELL_OF).
 */
const CAT_HELL_RATS = 7;
const CAT_INTO_HELLCAT_SOUND = 1008; // 100_cat_into_hellcat
const CAT_HELL_OF = { cat: "hellcat", wily: "wily_hellcat", lazy: "lazy_hellcat" };
/** Wiki "Hellcat": "killing the hell-rat behemoth seven times will yield the same result", and "have an overgrown cat kill seven hell-rat behemoths". */
const BEHEMOTH = "Hell-Rat Behemoth";
const CAT_BEHEMOTH_HELL_OF = { ...CAT_HELL_OF, overgrown: "overgrown_hellcat" };
const CAT_BASE_OF = { hellkitten: "kitten", hellcat: "cat", overgrown_hellcat: "overgrown", wily_hellcat: "wily", lazy_hellcat: "lazy" };
/** Felkrash's training (Wiki "Wily cat"): an overgrown cat, or an overgrown hellcat, becomes wily. */
const CAT_WILY_OF = { overgrown: "wily", overgrown_hellcat: "wily_hellcat" };
const CAT_WILY_STAGES = new Set(["wily", "wily_hellcat"]);
const CAT_LAZY_STAGES = new Set(["lazy", "lazy_hellcat"]);
/**
 * Wiki "Lazy cat": a wily cat turns lazy "after a random amount of time, usually under an
 * hour"; about 15 caught rats retrain it, and it turns wily again 5-10 minutes later. In
 * growth ticks (90 seconds each): up to 40 ticks, and 4-6 ticks for the retraining wait.
 */
const CAT_LAZY_MAX_TICKS = 40;
const CAT_RETRAIN_RATS = 15;
const CAT_RETRAIN_TICKS = [4, 6];
const CAT_NEXT_STAGE = {
  kitten: "cat",
  cat: "overgrown",
  hellkitten: "hellcat",
  hellcat: "overgrown_hellcat",
};
const CAT_HELL_STAGES = new Set(["hellkitten", "hellcat", "overgrown_hellcat", "wily_hellcat", "lazy_hellcat"]);

/**
 * One wily or lazy cat at a time (Wiki "Wily cat"), "if you first store your existing wily
 * cat in your menagerie" excepted: the follower, backpack and bank count, the menagerie not.
 */
const WILY_OR_LAZY_ITEMS = ["wily", "lazy", "wily_hellcat", "lazy_hellcat"].flatMap((stage) => CAT_STAGES[stage].items);
const HELL_CAT_ITEMS = [...CAT_HELL_STAGES].flatMap((stage) => CAT_STAGES[stage].items);

const CAT_BY_NPC = new Map();
const CAT_BY_ITEM = new Map();
for (const [stage, { npcs, items }] of Object.entries(CAT_STAGES)) {
  npcs.forEach((npcId, colour) => CAT_BY_NPC.set(npcId, { stage, colour }));
  items.forEach((itemId, colour) => CAT_BY_ITEM.set(itemId, { stage, colour }));
}

/** The cat stage a pet entry belongs to, or null for every other pet. */
function catInfoOf(pet) {
  if (!pet) return null;
  return CAT_BY_ITEM.get(pet.itemId) ?? CAT_BY_NPC.get(pet.petId) ?? null;
}

/** A wily or lazy cat, whose talk turns on its mood (catMood). */
const hasMood = (stage) => CAT_WILY_STAGES.has(stage) || CAT_LAZY_STAGES.has(stage);

function getCatState(player) {
  const state = player.getAttribute?.(CAT_ATTRIBUTE);
  return state && typeof state === "object" && !Array.isArray(state) ? state : null;
}

function setCatState(player, state) {
  player.setAttribute?.(CAT_ATTRIBUTE, state);
}

function clearCatState(player) {
  player.setAttribute?.(CAT_ATTRIBUTE, null);
}

const { start: scheduleCatTask, stop: stopCatTask } = growthClock(CAT_GROWTH_TICK, catTick, () => pluginApi?.core);

/** Starts (or resumes) the growth clock for a cat follower that just spawned. */
function trackCatFollower(player, npc, pet) {
  const info = catInfoOf(pet);
  if (!info) return;
  let state = getCatState(player);
  if (!state || state.stage !== info.stage) {
    // A traded or fresh cat gets a new record; a normal re-summon keeps the old one.
    state = {
      stage: info.stage,
      colour: info.colour,
      growth: 0,
      hungerAt: info.stage === "kitten" ? Date.now() + CAT_FEED_MS : 0,
      attentionAt: info.stage === "kitten" ? Date.now() + CAT_ATTENTION_MS : 0,
      lastStrokeAt: 0,
    };
  } else if (CAT_HELL_STAGES.has(info.stage)) {
    // The hell stages have one NPC; the base colour lives in the record.
    state.colour = Number.isInteger(state.colour) ? state.colour : 0;
  } else {
    state.colour = info.colour;
  }
  // Picking a pet up pauses the needs clock; give the full period back on re-summon.
  if (state.stage === "kitten" || state.stage === "hellkitten") {
    const now = Date.now();
    if (!(state.hungerAt > now)) {
      state.hungerAt = now + CAT_FEED_MS;
      state.hungerStage = 0;
    }
    if (!(state.attentionAt > now)) {
      state.attentionAt = now + CAT_ATTENTION_MS;
      state.attentionStage = 0;
    }
  } else if (hasMood(state.stage) && !(state.attentionAt > Date.now())) {
    state.attentionAt = Date.now() + CAT_ATTENTION_MS;
  }
  setCatState(player, state);
  scheduleCatTask(player);
}

function catTick(player) {
  if (!player || player.getHitpoints?.() <= 0) return false;
  const npc = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  const pet = npc?.isRegistered?.() ? getPetByNpcId(npc.getId()) : null;
  const info = pet ? catInfoOf(pet) : null;
  if (!info || player.getAttribute?.(CURRENT_PET_ATTRIBUTE) !== npc) return false;
  const state = getCatState(player);
  if (!state || state.stage !== info.stage) return false;
  if (CAT_WILY_STAGES.has(info.stage) || CAT_LAZY_STAGES.has(info.stage)) return wilyCatTick(player, npc, info, state);
  // Fully grown cats need no clock: no further stage and no needs.
  if (!CAT_NEXT_STAGE[info.stage]) return false;

  state.growth = (Number(state.growth) || 0) + 1;
  const now = Date.now();
  if (info.stage === "kitten" || info.stage === "hellkitten") {
    if (catNeedsTick(player, state, now) === false) return false;
  }
  const threshold = info.stage === "kitten" || info.stage === "hellkitten"
    ? CAT_KITTEN_GROWTH
    : CAT_ADULT_GROWTH;
  if (state.growth >= threshold) advanceCatStage(player, npc, info, state);
  setCatState(player, state);
  return true;
}

/** Hunger and attention, per the Wiki timers; false when the kitten runs away. */
function catNeedsTick(player, state, now) {
  if (state.hungerAt && now >= state.hungerAt) {
    if (!state.hungerStage) {
      state.hungerStage = 1;
      state.hungerAt = now + CAT_FEED_WARN_MS;
      player.sendMessage("Your kitten is hungry.");
    } else if (state.hungerStage === 1) {
      state.hungerStage = 2;
      state.hungerAt = now + CAT_FEED_WARN_MS;
      player.sendMessage("Meeeooowww!");
    } else {
      runAwayCat(player);
      return false;
    }
  }
  if (state.attentionAt && now >= state.attentionAt) {
    if (!state.attentionStage) {
      state.attentionStage = 1;
      state.attentionAt = now + CAT_ATTENTION_WARN_MS;
      player.sendMessage("Your kitten wants attention.");
    } else if (state.attentionStage === 1) {
      state.attentionStage = 2;
      state.attentionAt = now + CAT_ATTENTION_WARN_MS;
      player.sendMessage("Meeeooowww...");
    } else {
      runAwayCat(player);
      return false;
    }
  }
  return true;
}

function stagePetIds(stage, colour) {
  const table = CAT_STAGES[stage];
  const index = Math.max(0, Math.min(colour | 0, table.npcs.length - 1));
  return { npcId: table.npcs[index], itemId: table.items[index] };
}

/** Swaps the follower for the next stage in place, keeping owner, area and variant. */
function replaceFollowerNpc(player, npc, npcId, itemId, location = npc.getLocation().clone()) {
  despawnPetNpc(npc);
  const replacement = NPC.create(npcId, location);
  replacement.setPet(true);
  replacement.setOwner(player);
  replacement.setFollowing(player);
  replacement.setMobileInteraction(player);
  replacement.setArea(player.getArea());
  spawnPetNpc(replacement);
  player.setAttribute(CURRENT_PET_ATTRIBUTE, replacement);
  player.setAttribute(LAST_PET_ATTRIBUTE, itemId);
  player.setAttribute(ACTIVE_PET_ATTRIBUTE, itemId);
  syncFollowerIndex(player, replacement);
}

function advanceCatStage(player, npc, info, state) {
  const nextStage = CAT_NEXT_STAGE[info.stage];
  if (!nextStage) return;
  const { npcId, itemId } = stagePetIds(nextStage, state.colour);
  state.stage = nextStage;
  state.growth = 0;
  state.hungerAt = 0;
  state.attentionAt = 0;
  setCatState(player, state);
  replaceFollowerNpc(player, npc, npcId, itemId);
  const grown = { cat: "a cat", overgrown: "an overgrown cat", hellcat: "a hellcat", overgrown_hellcat: "an overgrown hellcat" }[nextStage];
  player.sendMessage(`Your kitten has grown into ${grown}.`);
}

/** Same colour, another stage: the follower swaps in place and the record follows. */
function changeCatStage(player, npc, state, stage) {
  const { npcId, itemId } = stagePetIds(stage, state.colour);
  state.stage = stage;
  state.growth = 0;
  state.hellRats = 0;
  state.lazyRats = 0;
  state.lazyIn = 0;
  state.wilyIn = 0;
  if (!(state.attentionAt > Date.now())) state.attentionAt = Date.now() + CAT_ATTENTION_MS;
  setCatState(player, state);
  replaceFollowerNpc(player, npc, npcId, itemId);
}

function between(minimum, maximum) {
  return minimum + Math.floor(Math.random() * (maximum - minimum + 1));
}

/**
 * A wily cat's clock runs down to laziness whatever the player does; a lazy cat that has
 * caught enough rats turns wily again a few minutes later. Neither grows any further.
 */
function wilyCatTick(player, npc, info, state) {
  state.growth = (Number(state.growth) || 0) + 1;
  if (CAT_WILY_STAGES.has(info.stage)) {
    if (!(state.lazyIn > 0)) state.lazyIn = between(1, CAT_LAZY_MAX_TICKS);
    if (state.growth >= state.lazyIn) {
      changeCatStage(player, npc, state, info.stage === "wily" ? "lazy" : "lazy_hellcat");
      return true;
    }
  } else if (state.wilyIn > 0 && state.growth >= state.wilyIn) {
    changeCatStage(player, npc, state, info.stage === "lazy" ? "wily" : "wily_hellcat");
    return true;
  }
  setCatState(player, state);
  return true;
}

/** Rats a lazy cat catches retrain it: past the Wiki's ~15, the wait to turn wily starts. */
function countLazyRat(state) {
  state.lazyRats = (Number(state.lazyRats) || 0) + 1;
  if (state.lazyRats >= CAT_RETRAIN_RATS && !(state.wilyIn > 0)) {
    state.wilyIn = (Number(state.growth) || 0) + between(CAT_RETRAIN_TICKS[0], CAT_RETRAIN_TICKS[1]);
  }
}

/** A hellcat of any stage anywhere but the menagerie stops another cat turning (Mod Ash, Wiki "Hellcat"). */
function ownsOtherHellcat(player) {
  return HELL_CAT_ITEMS.some((itemId) => holdsPetItemOutsideHouse(player, itemId));
}

/** The follower, backpack or bank holds this pet item (a house's menagerie aside). */
function holdsPetItemOutsideHouse(player, itemId) {
  const current = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  if (current?.isRegistered?.() && getPetByNpcId(current.getId())?.itemId === itemId) return true;
  if (player.getInventory?.()?.contains?.(itemId)) return true;
  const banks = player.getBanks?.() ?? [];
  for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab !== Bank.BANK_SEARCH_TAB_INDEX && banks[tab]?.contains?.(itemId)) return true;
  }
  return false;
}

/** A grown cat's hell-rat catches, and behemoths killed, count toward the hellcat; the seventh turns it. */
function countHellRat(player, npc, info, state, hellOf = CAT_HELL_OF) {
  const hellStage = hellOf[info.stage];
  if (!hellStage) return false;
  state.hellRats = (Number(state.hellRats) || 0) + 1;
  setCatState(player, state);
  if (state.hellRats < CAT_HELL_RATS || ownsOtherHellcat(player)) return false;
  // "A cat that has become a hellcat will continue to age as normal" (Wiki, Mod Ash): only
  // the stage changes; growth, laziness and retraining progress carry over.
  const { npcId, itemId } = stagePetIds(hellStage, state.colour);
  state.stage = hellStage;
  state.hellRats = 0;
  setCatState(player, state);
  replaceFollowerNpc(player, npc, npcId, itemId);
  // RFD-EvilDave capture tick 1583: the line, the new form's call and its sound, in the tick the hell-rat dies.
  player.sendMessage("Your cat suddenly transforms!");
  player.getAttribute(CURRENT_PET_ATTRIBUTE)?.forceChat?.("Meoooooow!");
  player.getPacketSender().sendSoundEffect(CAT_INTO_HELLCAT_SOUND, 1, 0);
  return true;
}

/** Find an eligible carried or following cat for Felkrash to name. */
function answerNamingCandidate(request) {
  const player = request?.player;
  if (!player || request.candidate) return;
  const eligible = info => CAT_WILY_STAGES.has(info?.stage) || CAT_LAZY_STAGES.has(info?.stage);
  const follower = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  if (follower?.isRegistered?.() && follower.isVisible?.() && follower.isPet?.()
      && follower.getOwner?.() === player && !World.getRemoveNPCQueue().includes(follower)
      && (player.getPrivateArea?.() ?? null) === (follower.getPrivateArea?.() ?? null)
      && player.getLocation()?.getZ() === follower.getLocation()?.getZ()
      && (player.getLocalNpcs?.() ?? []).includes(follower)
      && eligible(catInfoOf(getPetByNpcId(follower.getId())))) {
    request.candidate = {kind:'follower', npc:follower};
    return;
  }
  const items = player.getInventory?.()?.getItems?.() ?? [];
  for (let slot=0; slot<items.length; slot++) {
    const item = items[slot], info = item && CAT_BY_ITEM.get(item.getId());
    if (eligible(info)) { request.candidate = {kind:'inventory', slot, item}; return; }
  }
}

/**
 * "pets:wily-cat-status" { player, overgrown, wily }: whether the player has an overgrown cat
 * with them (following or carried) to train, and whether they already have a wily or lazy cat.
 */
function answerWilyCatStatus(request) {
  const player = request?.player;
  if (!player) return;
  request.wily = WILY_OR_LAZY_ITEMS.some((itemId) => holdsPetItemOutsideHouse(player, itemId));
  request.overgrown = trainableCat(player) != null;
}

/** The overgrown cat Felkrash would train: the follower first, else one in the backpack. */
function trainableCat(player) {
  const npc = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  const following = npc?.isRegistered?.() ? catInfoOf(getPetByNpcId(npc.getId())) : null;
  if (following && CAT_WILY_OF[following.stage]) return { npc, info: following };
  const items = player.getInventory?.()?.getItems?.() ?? [];
  for (let slot = 0; slot < items.length; slot++) {
    const info = items[slot] ? CAT_BY_ITEM.get(items[slot].getId()) : null;
    if (info && CAT_WILY_OF[info.stage]) return { slot, info };
  }
  return null;
}

/**
 * "pets:train-wily-cat" { player, trained }: Felkrash's training. An overgrown cat becomes a
 * wily cat of its colour (an overgrown hellcat a wily hellcat), unless one is already owned.
 */
function trainWilyCat(request) {
  const player = request?.player;
  if (!player || WILY_OR_LAZY_ITEMS.some((itemId) => holdsPetItemOutsideHouse(player, itemId))) return;
  const cat = trainableCat(player);
  if (!cat) return;
  const stage = CAT_WILY_OF[cat.info.stage];
  if (cat.npc) {
    const state = getCatState(player) ?? { colour: cat.info.colour };
    changeCatStage(player, cat.npc, state, stage);
    scheduleCatTask(player);
  } else {
    // The carried cat's record (its colour, for a hell cat) follows it to the new stage.
    const state = getCatState(player);
    const colour = state?.stage === cat.info.stage && CAT_HELL_STAGES.has(cat.info.stage) ? state.colour : cat.info.colour;
    if (state?.stage === cat.info.stage) setCatState(player, { ...state, stage, growth: 0, hellRats: 0, lazyRats: 0, lazyIn: 0, wilyIn: 0 });
    player.getInventory().setItem(cat.slot, new Item(stagePetIds(stage, colour).itemId));
    player.getInventory().refreshItems();
  }
  request.trained = true;
}

/**
 * "pets:cat-lost" { player, itemId }: a carried cat that died away from its owner takes its growth record with it. The one
 * record is the follower's while a cat follows, and may be that of another carried cat of another stage.
 */
function forgetCat({ player, itemId }) {
  const npc = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  if (npc?.isRegistered?.() && !isBeingRemoved(npc) && catInfoOf(getPetByNpcId(npc.getId()))) return;
  const lost = CAT_BY_ITEM.get(itemId)?.stage, record = getCatState(player)?.stage;
  if (lost && record && lost !== record) return;
  clearCatState(player);
  stopCatTask(player);
}

/** "pets:cats" { player, cats }: every cat with the player, the follower ({ stage, npc }) before the carried ones ({ stage, itemId, npcId }). `banked` says if a bank tab holds one. */
function answerCats(request) {
  const player = request?.player;
  if (!player) return;
  const npc = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  const following = npc?.isRegistered?.() && !isBeingRemoved(npc) ? catInfoOf(getPetByNpcId(npc.getId())) : null;
  if (following) request.cats.push({ stage: following.stage, npc });
  for (const item of player.getInventory?.()?.getItems?.() ?? []) {
    const info = item ? CAT_BY_ITEM.get(item.getId()) : null;
    if (info) request.cats.push({ stage: info.stage, itemId: item.getId(), npcId: getPetForItemId(item.getId())?.petId });
  }
  request.banked = (player.getBanks?.() ?? []).some((bank, tab) => tab !== Bank.BANK_SEARCH_TAB_INDEX && bank
    && [...CAT_BY_ITEM.keys()].some((id) => bank.getAmount(id) > 0));
}

/** "pets:is-cat-food" { itemId, food }: whether a cat eats this fish. */
function answerCatFood(request) {
  request.food = catItemIsFood(request.itemId);
}

function runAwayCat(player) {
  const npc = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  if (npc) despawnPetNpc(npc);
  player.setAttribute?.(CURRENT_PET_ATTRIBUTE, null);
  player.setAttribute?.(LAST_PET_ATTRIBUTE, null);
  player.setAttribute?.(ACTIVE_PET_ATTRIBUTE, null);
  clearCatState(player);
  stopCatTask(player);
  syncFollowerIndex(player, null);
  player.sendMessage("Your kitten runs away.");
}

/** A combat death permanently removes the following cat (Wiki "Cat"). */
function killRatPitsCat(request) {
  const player = request?.player;
  if (!player) return;
  const npc = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  if (!npc?.isRegistered?.() || npc.getOwner?.() !== player) return;
  const info = catInfoOf(getPetByNpcId(npc.getId()));
  if (!info) return;
  despawnPetNpc(npc);
  player.setAttribute?.(CURRENT_PET_ATTRIBUTE, null);
  player.setAttribute?.(LAST_PET_ATTRIBUTE, null);
  player.setAttribute?.(ACTIVE_PET_ATTRIBUTE, null);
  clearCatState(player);
  stopCatTask(player);
  syncFollowerIndex(player, null);
  request.killed = true;
}

/**
 * "pets:rat-pits-advance-growth" { player, minutes, advanced }: advance the following
 * kitten/cat by the Wiki's 90-second growth unit (15 min -> 10 units, half -> 5 units).
 */
function advanceRatPitsGrowth(request) {
  const player = request?.player;
  const minutes = Number(request?.minutes) || 0;
  if (!player || minutes <= 0) return;
  const npc = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  if (!npc?.isRegistered?.() || npc.getOwner?.() !== player) return;
  const pet = getPetByNpcId(npc.getId());
  const info = catInfoOf(pet);
  if (!info || !CAT_NEXT_STAGE[info.stage]) return;
  let state = getCatState(player);
  if (!state || state.stage !== info.stage) {
    trackCatFollower(player, npc, pet);
    state = getCatState(player);
  }
  if (!state || state.stage !== info.stage) return;
  const growth = Math.max(1, Math.round(minutes * 60 / 90));
  state.growth = (Number(state.growth) || 0) + growth;
  const threshold = info.stage === "kitten" || info.stage === "hellkitten"
    ? CAT_KITTEN_GROWTH
    : CAT_ADULT_GROWTH;
  if (state.growth >= threshold) advanceCatStage(player, npc, info, state);
  else setCatState(player, state);
  request.advanced = true;
}

function shooCat(player, npc) {
  despawnPetNpc(npc);
  player.setAttribute?.(CURRENT_PET_ATTRIBUTE, null);
  player.setAttribute?.(LAST_PET_ATTRIBUTE, null);
  player.setAttribute?.(ACTIVE_PET_ATTRIBUTE, null);
  clearCatState(player);
  stopCatTask(player);
  syncFollowerIndex(player, null);
}

/**
 * A cat's food by its whole name, so no lobster pot or mounted shark. Wiki, Kitten: any raw or cooked fish that isn't only
 * caught by Barbarian or aerial fishing, in Neypotzli or in Camdozaal; frog spawn, roe and caviar; of the eels a cooked cave eel.
 */
const CAT_FOOD = new RegExp(`^((raw|cooked|poison|seasoned|blighted) )?(${[
  "shrimps", "anchovies", "sardine", "herring", "mackerel", "trout", "pike", "salmon", "tuna", "lobster", "swordfish", "monkfish",
  "shark", "karambwanji", "karambwan", "anglerfish", "dark crab", "manta ray", "sea turtle", "cod", "bass", "minnow", "rainbow fish",
  "harpoonfish", "giant krill", "haddock", "yellowfin", "halibut", "bluefin", "marlin", "swordtip squid", "jumbo squid",
].join("|")})$|^(frog spawn|roe|caviar|cave eel)$`, "i");

/** Whether a cat eats it; not as a note. */
function catItemIsFood(itemId) {
  const item = ItemDefinitionClass?.forId?.(itemId);
  return !!item && !item.isNoted?.() && CAT_FOOD.test(item.getName?.() ?? "");
}

/** The kitten's overhead purr and sound, shared by feeding and the ball of wool (Transcript:Kitten). */
function kittenPurr(player, npc, line) {
  npc.forceChat(line);
  player.getPacketSender().sendSoundEffect(CAT_PURR_SOUND, 1, 0);
}

function catSeq(name) {
  return pluginApi.core.CacheDefinitions.getSeqId(name);
}

function startWoolLine(player) {
  const { DialogueChainBuilder, PlayerDialogue } = pluginApi.core;
  player.getDialogueManager().startDialogues(
    new DialogueChainBuilder().add(new PlayerDialogue(0, CAT_WOOL_LINE, CAT_ITEM_LINE_HEAD)));
}

/** Commit the colour and follower together with milk consumption. */
function revertHellKitten(player, npc, state) {
  const baseStage = CAT_BASE_OF[state.stage];
  const { npcId, itemId: baseItemId } = stagePetIds(baseStage, state.colour);
  state.stage = baseStage;
  setCatState(player, state);
  replaceFollowerNpc(player, npc, npcId, baseItemId);
}

function handleItemOnCat(event) {
  const { player, target: npc, itemId } = event;
  const pet = getPetByNpcId(npc?.getId?.());
  const info = catInfoOf(pet);
  if (!info || !player || player.getAttribute?.(CURRENT_PET_ATTRIBUTE) !== npc) return;
  // "pets:item-on-cat" { player, npc, itemId, slot, handled }: a cat that is busy with something else (a fight) answers for itself.
  const request = { player, npc, itemId, slot: event.slot, handled: false };
  pluginApi?.emitCustomEvent?.("pets:item-on-cat", request);
  if (request.handled) {
    event.handled = true;
    return;
  }
  const state = getCatState(player);
  if (!state || state.stage !== info.stage) return;

  // Wiki (Transcript:Kitten, Ball of wool): the kitten purrs and the player comments; the wool
  // stays in the inventory and the attention timer is put back 51 minutes. Captures 3213/3216/
  // 3219: the reach and face at once, the roll a tick later, the purr a tick after that and the
  // player's line (chathap2) six ticks after the click.
  if (itemId === ItemIdentifiers.BALL_OF_WOOL) {
    if (state.stage !== "kitten" && state.stage !== "hellkitten") return;
    event.handled = true;
    state.attentionAt = Date.now() + CAT_WOOL_MS;
    state.attentionStage = 0;
    setCatState(player, state);
    CatInteract.playItemResponse(player, npc, [
      { at: 1, run: () => npc.performAnimation(new Animation(catSeq(CAT_ROLL_SEQ))) },
      { at: 2, run: () => kittenPurr(player, npc, CAT_PURR) },
      { at: 6, run: () => startWoolLine(player) },
    ]);
    return;
  }

  if (itemId === ItemIdentifiers.BUCKET_OF_MILK) {
    if (state.stage === "hellkitten") {
      event.handled = true;
      player.getInventory().deleteNumber(itemId, 1);
      player.getInventory().adds(ItemIdentifiers.BUCKET, 1);
      revertHellKitten(player, npc, state);
      const reverted = player.getAttribute(CURRENT_PET_ATTRIBUTE);
      CatInteract.playItemResponse(player, reverted, [{
        at: 1,
        run: () => {
          player.sendMessage(CAT_LAP);
          kittenPurr(player, reverted, CAT_MILK_PURR);
          player.sendMessage("Your cat returns to its original colour.");
        },
      }]);
      return;
    }
    // An adult hell-cat only transforms (Transcript:Hellcat: no lap line and no overhead).
    if (CAT_HELL_STAGES.has(state.stage)) {
      event.handled = true;
      player.getInventory().deleteNumber(itemId, 1);
      player.getInventory().adds(ItemIdentifiers.BUCKET, 1);
      const baseStage = CAT_BASE_OF[state.stage];
      const { npcId, itemId: baseItemId } = stagePetIds(baseStage, state.colour);
      state.stage = baseStage;
      setCatState(player, state);
      replaceFollowerNpc(player, npc, npcId, baseItemId);
      player.sendMessage("Your cat returns to its original colour.");
      return;
    }
    if (state.stage === "kitten") {
      event.handled = true;
      player.getInventory().deleteNumber(itemId, 1);
      player.getInventory().adds(ItemIdentifiers.BUCKET, 1);
      state.hungerAt = Date.now() + CAT_FEED_MS;
      state.hungerStage = 0;
      setCatState(player, state);
      // Captures 3219: the reach and swap at once, the lap and purr a tick later.
      CatInteract.playItemResponse(player, npc, [
        { at: 1, run: () => { player.sendMessage(CAT_LAP); kittenPurr(player, npc, CAT_MILK_PURR); } },
      ]);
    }
    return;
  }

  if ((state.stage !== "kitten" && state.stage !== "hellkitten") || !catItemIsFood(itemId)) return;
  event.handled = true;
  player.getInventory().deleteNumber(itemId, 1);
  state.hungerAt = Date.now() + CAT_FEED_MS;
  state.hungerStage = 0;
  setCatState(player, state);
  // Captures 3213/3216/3219: the reach and item removal at once, the gobble and purr a tick later.
  CatInteract.playItemResponse(player, npc, [
    { at: 1, run: () => { player.sendMessage(CAT_GOBBLE); kittenPurr(player, npc, CAT_PURR); } },
  ]);
}

/** Feeding Gull raw or cooked fish counts toward the 50 needed for Gulliver (Wiki). */
function handleGullFeed(event) {
  const { player, target: npc, itemId } = event;
  const pet = getPetByNpcId(npc?.getId?.());
  if (!pet || pet.enumName !== "GULL" || !player) return;
  if (player.getAttribute?.(CURRENT_PET_ATTRIBUTE) !== npc || !catItemIsFood(itemId)) return;
  const fed = Math.min(50, (Number(player.getAttribute(GULL_FED_ATTRIBUTE)) || 0) + 1);
  player.setAttribute(GULL_FED_ATTRIBUTE, fed);
  player.getInventory().deleteNumber(itemId, 1);
  event.handled = true;
  player.sendMessage(fed >= 50
    ? "Gull has eaten enough and is ready to metamorphose."
    : `Gull eats the fish. (${fed}/50)`);
}

/** The stroke's attention clock (Wiki); CatInteract plays what the player sees. False with no cat record. */
function strokeCat(player, npc) {
  const pet = getPetByNpcId(npc?.getId?.());
  const info = catInfoOf(pet);
  const state = getCatState(player);
  if (!info || !state || state.stage !== info.stage) return false;
  const now = Date.now();
  const satiated = state.lastStrokeAt && now - state.lastStrokeAt < 60_000;
  state.lastStrokeAt = now;
  state.attentionAt = now + (satiated ? CAT_STROKE_SATIATED_MS : CAT_STROKE_MS);
  state.attentionStage = 0;
  setCatState(player, state);
  return true;
}

/**
 * A wily or lazy cat's hidden mood (Wiki: it falls when the cat gets no attention for long, as a kitten's does, and
 * stroking or rat catching mends it). Ours: the kitten's clocks. It misses attention 18 minutes after a stroke or a
 * catch (25 after a second stroke within a minute, or after it is called out with its clock run out) and minds 7 later.
 */
function catMood(player) {
  const missedAt = Number(getCatState(player)?.attentionAt) || 0;
  const neglected = Date.now() - missedAt;
  if (!missedAt || neglected < 0) return "happy";
  return neglected < CAT_ATTENTION_WARN_MS ? "content" : "unhappy";
}

/** What a cat's talk turns on: a kitten's second warnings, and a grown cat's last half hour before it is overgrown (ours). */
function catNeeds(player) {
  const state = getCatState(player);
  const kitten = state?.stage === "kitten" || state?.stage === "hellkitten";
  return {
    hungry: kitten && state.hungerStage >= 2,
    lonely: kitten && state.attentionStage >= 2,
    growingFat: Boolean(state) && !kitten && Boolean(CAT_NEXT_STAGE[state.stage]) && state.growth >= CAT_ADULT_GROWTH - 20,
  };
}

const ownsTrainingMedal = (player) => [ItemIdentifiers.CAT_TRAINING_MEDAL, ItemIdentifiers.CAT_TRAINING_MEDAL_2]
  .some((itemId) => holdsPetItemOutsideHouse(player, itemId));

/** A catch counts on the cat's own record; the total, for the player's praise at 10, 50 and 100 (Chase.Pets). */
function countCatch(player, info) {
  const state = getCatState(player);
  if (!state || state.stage !== info.stage) return 0;
  state.ratsCaught = (Number(state.ratsCaught) || 0) + 1;
  if (hasMood(info.stage)) {
    state.attentionAt = Math.max(Number(state.attentionAt) || 0, Date.now() + CAT_STROKE_MS);
  }
  setCatState(player, state);
  return state.ratsCaught;
}

/**
 * Ticks from a caught rat going to its return, by NPC id, where a recording differs from its own respawn: the common rat
 * (2854) in all 10 catches (rsprox 243/930115 ticks 450 and 453; 232/3216 tick 5854, 232/3219 tick 27165). A hell-rat's
 * 5 is its own (npc-combat-defs.json).
 */
const CAUGHT_RESPAWN_TICKS = Object.freeze({ [NpcIdentifiers.RAT_6]: 3 });

function removeVermin(vermin) {
  despawnPetNpc(vermin);
  const respawnTicks = CAUGHT_RESPAWN_TICKS[vermin.getId?.()] ?? vermin.getDefinition?.()?.getRespawn?.() ?? 0;
  if (respawnTicks > 0 && TaskManagerRef?.submit && NPCRespawnTaskRef) {
    TaskManagerRef.submit(new NPCRespawnTaskRef(vermin, respawnTicks));
  }
}

/** What a catch does to the cat itself: a lazy cat's retraining, and the hell-rats that turn a cat hellish. */
function afterCatch(player, npc, info, name) {
  const state = getCatState(player);
  if (state && state.stage === info.stage && CAT_LAZY_STAGES.has(info.stage)) {
    countLazyRat(state);
    setCatState(player, state);
  }
  if (name === BEHEMOTH) {
    if (state?.stage === info.stage) countHellRat(player, npc, info, state, CAT_BEHEMOTH_HELL_OF);
    return;
  }
  if (name !== "Hell-Rat") return;
  if (state?.stage === info.stage && countHellRat(player, npc, info, state)) return;
  if (info.stage !== "kitten") return;
  // Chasing a hell-rat turns any kitten into the generic Hell-kitten (Wiki, Cat).
  const { npcId, itemId } = stagePetIds("hellkitten", state?.colour ?? 0);
  if (state) {
    state.stage = "hellkitten";
    state.growth = 0;
    setCatState(player, state);
  }
  replaceFollowerNpc(player, npc, npcId, itemId);
  player.sendMessage("Your kitten catches the hell-rat and turns into a hell-kitten.");
}

/** The cat at the player's heels, or null; not one that is leaving the world this tick. */
function followingCat(player) {
  const npc = player?.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  if (!npc?.isRegistered?.() || isBeingRemoved(npc) || npc.getOwner?.() !== player) return null;
  const info = catInfoOf(getPetByNpcId(npc.getId()));
  return info ? { npc, info } : null;
}

/**
 * "pets:behemoth-killed" { player }: the following cat has killed a hell-rat behemoth. It is one catch on its record, as Mod
 * Ash says ("they only count as 1 despite being big", Wiki "Cat training medal"), and one of the seven that make a hellcat.
 */
function countBehemoth({ player }) {
  const cat = followingCat(player);
  if (!cat) return;
  countCatch(player, cat.info);
  afterCatch(player, cat.npc, cat.info, BEHEMOTH);
}

/** "pets:cat-fed" { player, npcId }: their cat, that NPC, ate in a fight. A kitten's hunger starts again, as after any other meal. */
function fedInFight({ player, npcId }) {
  const state = getCatState(player), stage = catInfoOf(getPetByNpcId(npcId))?.stage;
  if (!state || state.stage !== stage || (stage !== "kitten" && stage !== "hellkitten")) return;
  state.hungerAt = Date.now() + CAT_FEED_MS;
  state.hungerStage = 0;
  setCatState(player, state);
}

/**
 * "pets:place" { player, location, pet }: puts the following cat on that tile of its owner's area, as another NPC, and `pet`
 * answers which. Live brings a cat behind a curtain and back as a new NPC each time (rsprox 3213 ticks 105 and 319).
 */
function placeCat(request) {
  const { player, location } = request, cat = followingCat(player);
  if (!cat) return;
  const { npcId, itemId } = stagePetIds(cat.info.stage, cat.info.colour);
  replaceFollowerNpc(player, cat.npc, npcId, itemId, location);
  request.pet = player.getAttribute(CURRENT_PET_ATTRIBUTE);
}

/** Cats are generic pets: they run off on death rather than waiting to catch up. The shelter's dogs have rules of their own (onDogOwnerDied). */
function onCatOwnerDeath({ player }) {
  const npc = player?.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  const pet = getPetByNpcId(npc?.getId?.());
  if (!pet || pet.reclaimable !== false || pet.puppy || pet.dog || PlayerDeathTask.costsNothing(player)) return;
  runOff(player, npc, pet);
}

/**
 * "player:died": a grown dog runs off on an unsafe death (Wiki "Dog", Loss; "including TOA wipes", Talk:Dog, 7 October 2026)
 * and stays on a safe one. Dangerous is what costs a Hardcore Ironman the status (`player:death-dangerous`), in the Theatre, the
 * Tombs, the Archive and The Blood Moon Rises too. Ours: also when the party survives the death, and at a logout from the
 * Theatre or the Tombs that counts as one ("player:died-away", at the next login, with the dog out again or not yet).
 * A puppy always waits (Wiki "Puppy": "not lost on death and will respawn with the player").
 */
function onDogOwnerDied({ player, itemsLost, dangerous = itemsLost }) {
  const npc = player?.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  const pet = npc ? getPetByNpcId(npc.getId()) : getPetForItemId(player?.getAttribute?.(ACTIVE_PET_ATTRIBUTE));
  if (dangerous && pet?.dog && !PlayerDeathTask.costsNothing(player)) runOff(player, npc, pet);
}

function runOff(player, npc, pet) {
  despawnPetNpc(npc);
  player.setAttribute?.(CURRENT_PET_ATTRIBUTE, null);
  player.setAttribute?.(LAST_PET_ATTRIBUTE, null);
  player.setAttribute?.(ACTIVE_PET_ATTRIBUTE, null);
  if (catInfoOf(pet)) {
    clearCatState(player);
    stopCatTask(player);
  }
  syncFollowerIndex(player, null);
  player.sendMessage("Your pet runs off.");
}

// ---------------------------------------------------------------- follower

function chooseSpawnLocation(player) {
  const tiles = [];
  const outterTiles = player?.outterTiles?.() ?? [];
  for (const tile of outterTiles) {
    if (RegionManager.blocked(tile, player.getPrivateArea())) {
      continue;
    }
    tiles.push(tile);
  }
  if (tiles.length === 0) {
    return player.getLocation().clone();
  }
  return tiles[Misc.getRandom(tiles.length - 1)];
}

function canSummonPetHere(player, reward, petNpcId = -1) {
  if (reward) {
    return true;
  }
  if (Hidden.hides(player, petNpcId)) return false;
  const area = player.getArea?.();
  if (!area || typeof area.allowSummonPet !== "function") {
    return true;
  }
  return area.allowSummonPet(player) !== false;
}

function findOwnedPetItemSource(player) {
  if (!player) {
    return null;
  }

  const petItems = Array.from(PET_BY_ITEM_ID.values()).filter(
    (pet) => Number.isInteger(pet?.itemId) && pet.itemId > 0
  );

  const inventory = player.getInventory?.();
  for (const pet of petItems) {
    if (inventory?.contains?.(pet.itemId)) {
      return { itemId: pet.itemId, source: "inventory", bankTab: -1 };
    }
  }

  const banks = player.getBanks?.() ?? [];
  for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab === Bank.BANK_SEARCH_TAB_INDEX) {
      continue;
    }
    const bank = banks[tab];
    if (!bank) {
      continue;
    }
    for (const pet of petItems) {
      if (bank.contains?.(pet.itemId)) {
        return { itemId: pet.itemId, source: "bank", bankTab: tab };
      }
    }
  }

  return null;
}

function spawnPetNpc(npc) {
  if (World.getNpcs().add(npc)) {
    return {
      mode: "direct",
      alreadyQueued: false,
      addNpcQueueSize: World.getAddNPCQueue().length,
    };
  }

  const addQueue = World.getAddNPCQueue();
  const alreadyQueued = addQueue.includes(npc);
  if (!alreadyQueued) {
    addQueue.push(npc);
  }

  return {
    mode: "queued",
    alreadyQueued,
    addNpcQueueSize: addQueue.length,
  };
}

/** The NPC is queued to leave the world this tick. */
function isBeingRemoved(npc) {
  return World.getRemoveNPCQueue().includes(npc);
}

function despawnPetNpc(npc) {
  if (!npc) {
    return {
      removedFromAddQueue: false,
      queuedForRemoval: false,
      registered: false,
    };
  }
  CatTalk.stop(npc);

  const addQueue = World.getAddNPCQueue();
  let removedFromAddQueue = false;
  for (let index = addQueue.indexOf(npc); index !== -1; index = addQueue.indexOf(npc)) {
    addQueue.splice(index, 1);
    removedFromAddQueue = true;
  }

  let queuedForRemoval = false;
  const registered = typeof npc.isRegistered === "function" ? npc.isRegistered() : false;
  if (registered) {
    const removeQueue = World.getRemoveNPCQueue();
    if (!removeQueue.includes(npc)) {
      removeQueue.push(npc);
      queuedForRemoval = true;
    }
  }

  return {
    removedFromAddQueue,
    queuedForRemoval,
    registered,
  };
}

// External followers use the same menu ownership as pets without changing pet saves.
function syncExternalFollower({ player, npc }) {
  if (!player || (npc && (npc.getOwner?.() !== player || !npc.isRegistered?.()))) return;
  const pet = player.getAttribute(CURRENT_PET_ATTRIBUTE);
  syncFollowerIndex(player, pet?.isRegistered?.() ? pet : npc);
}

function syncFollowerIndex(player, pet) {
  const index = pet?.isRegistered?.() ? pet.getIndex?.() ?? -1 : -1;
  const definition = pet ? getPetByNpcId(pet.getId()) : null;
  player?.getPacketSender?.().sendConfig(FOLLOWER_INDEX_VARP, index > 0 ? (pet.getId() << 16) | index : -1);
  player?.getPacketSender?.().sendConfig(FOLLOWER_ITEM_VARP, index > 0 ? definition?.itemId ?? -1 : -1);
}

function drop(player, itemId, reward, { silent = false } = {}) {
  const username = player?.getUsername?.() ?? null;
  const pet = getPetForItemId(itemId);
  if (!pet) {
    log("drop_not_pet_item", { username, itemId, reward });
    return false;
  }

  const existingPet = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  if (existingPet && !existingPet.isRegistered?.()) {
    log("drop_clear_stale_current_pet", {
      username,
      itemId,
      stalePetId: existingPet.getId?.() ?? null,
    });
    player.setAttribute?.(CURRENT_PET_ATTRIBUTE, null);
  }

  // "pets:can-drop": another follower (a quest's companion) can refuse the pet its place, with `message`.
  const request = { player, itemId, reward, message: null };
  if (!reward) pluginApi?.emitCustomEvent?.("pets:can-drop", request);
  if (request.message) {
    player.sendMessage(request.message);
    return true;
  }

  if (!player.getAttribute(CURRENT_PET_ATTRIBUTE)) {
    if (!canSummonPetHere(player, reward, pet.petId)) {
      log("drop_blocked_by_area", {
        username,
        itemId,
        petNpcId: pet.petId,
        area: player.getArea?.()?.getName?.() ?? null,
        reward,
      });
      return Hidden.refuseDrop(player);
    }

    const location = chooseSpawnLocation(player);
    const npc = NPC.create(pet.petId, location);
    npc.setPet(true);
    npc.setOwner(player);
    npc.setFollowing(player);
    npc.setMobileInteraction(player);
    npc.setArea(player.getArea());
    applyStoredVariant(player, npc, pet);
    const spawnResult = spawnPetNpc(npc);
    player.setAttribute(CURRENT_PET_ATTRIBUTE, npc);
    log(spawnResult.mode === "direct" ? "drop_spawn_added" : "drop_spawn_queued", {
      username,
      itemId: pet.itemId,
      petNpcId: pet.petId,
      x: location.getX?.() ?? null,
      y: location.getY?.() ?? null,
      z: location.getZ?.() ?? null,
      addNpcQueueSize: spawnResult.addNpcQueueSize,
      spawnMode: spawnResult.mode,
      alreadyQueued: spawnResult.alreadyQueued,
      npcRegistered: npc.isRegistered?.() ?? null,
      npcIndex: npc.getIndex?.() ?? null,
    });

    const activeItemId = getPetByNpcId(npc.getId())?.itemId ?? pet.itemId;
    player.setAttribute(LAST_PET_ATTRIBUTE, activeItemId);
    player.setAttribute(ACTIVE_PET_ATTRIBUTE, activeItemId);
    syncFollowerIndex(player, npc);
    setTimeout(() => {
      const index = npc.getIndex?.() ?? -1;
      const inWorld = index > 0 ? World.getNpcs().get(index) === npc : false;
      log("drop_spawn_postcheck", {
        username,
        itemId: pet.itemId,
        petNpcId: pet.petId,
        spawnMode: spawnResult.mode,
        npcRegistered: npc.isRegistered?.() ?? null,
        npcIndex: index,
        inWorld,
        addNpcQueueSize: World.getAddNPCQueue().length,
        removeNpcQueueSize: World.getRemoveNPCQueue().length,
      });
      if (player.getAttribute?.(CURRENT_PET_ATTRIBUTE) === npc) {
        syncFollowerIndex(player, npc);
      }
    }, 1200);

    // A reward's lines are awardPet's to send (the log after the follow and insurance lines).
    recordOwnership(player, getPetByNpcId(npc.getId()) ?? pet, { announce: !reward });
    trackCatFollower(player, npc, pet);
    Dogs.track(player, pet);
    if (reward) {
      if (!silent) player.sendMessage(FOLLOWED);
    } else {
      player.getInventory().deleteNumber(pet.itemId, 1);
      Sounds.sendSound(player, Sound.DROP_ITEM);
      // Live clears the animation; bending down is the pick-up's (rsprox 265 tick 3583, 2783, 2785).
      player.performAnimation(new Animation(-1));
      player.setPositionToFace(npc.getLocation());
    }
  } else if (reward) {
    if (!player.getInventory().isFull()) {
      player.getInventory().adds(pet.itemId, 1);
    } else {
      ItemOnGroundManager.registerNonGlobal(player, new Item(pet.itemId));
    }
    if (!silent) player.sendMessage("@dre@You've received a pet!");
  } else {
    const currentPet = player.getAttribute(CURRENT_PET_ATTRIBUTE);
    log("drop_already_has_pet", {
      username,
      itemId,
      currentPetId: currentPet?.getId?.() ?? null,
      currentPetRegistered: currentPet?.isRegistered?.() ?? null,
    });
    // rsprox_transcripts/232/03153.txt:10326 (Drop on a pet with one out; 229/00265:24055, the menagerie, the same).
    player.sendMessage("You already have a follower.");
  }

  return true;
}

function pickup(player, npc, { auto = false } = {}) {
  if (!npc || !player) {
    return false;
  }

  const pet = getPetByNpcId(npc.getId());
  if (
    !pet ||
    !npc.isPet?.() ||
    npc.getOwner?.()?.getIndex?.() !== player.getIndex?.() ||
    // NPC removal is queued until the world update. A second click on the same
    // follower can arrive before that removal; only the active follower may
    // transfer its item, so the queued duplicate cannot mint another copy.
    player.getAttribute(CURRENT_PET_ATTRIBUTE) !== npc
  ) {
    return false;
  }

  if (player.getInventory().isFull()) {
    if (!auto) {
      player.sendMessage("You don't have enough inventory space to pick up your follower."); // rsprox 3153 tick 278
      return true;
    }
    // A logout cannot leave the follower behind: OSRS banks a pet with no inventory room.
    const bank = player.getBank?.(Bank.getTabForItem(player, pet.itemId));
    if (!bank || bank.adds(pet.itemId, 1) === false) {
      player.sendMessage("You don't have enough inventory or bank space for your pet.");
      return true;
    }
  } else {
    player.getInventory().adds(pet.itemId, 1);
  }

  if (pet.puppy && !auto) player.getPacketSender().sendInterfaceRemoval();
  player.getMovementQueue().reset();
  player.performAnimation(INTERACTION_ANIM);
  const despawnResult = despawnPetNpc(npc);
  log("pickup_despawn", {
    username: player?.getUsername?.() ?? null,
    petNpcId: npc.getId?.() ?? null,
    petIndex: npc.getIndex?.() ?? null,
    removedFromAddQueue: despawnResult.removedFromAddQueue,
    queuedForRemoval: despawnResult.queuedForRemoval,
    registered: despawnResult.registered,
    addNpcQueueSize: World.getAddNPCQueue().length,
    removeNpcQueueSize: World.getRemoveNPCQueue().length,
  });

  // No chat line, here or on the drop: none in 95 recorded pick-ups of a follower, nor in about 80 drops (rsprox 265, 2783, 2785 and others).
  if (pet.puppy) player.getPacketSender().sendSoundEffect(2582, 1, 20);
  else Sounds.sendSound(player, PET_PICKUP_SOUND);
  // The physical item now represents the pet; snapshots must not also restore a follower.
  player.setAttribute(ACTIVE_PET_ATTRIBUTE, null);
  // The item now in hand is the current form; a cross-item morph replaces the record.
  recordOwnership(player, pet);
  if (catInfoOf(pet)) stopCatTask(player);
  Dogs.stop(player);
  player.setAttribute(CURRENT_PET_ATTRIBUTE, null);
  if (!auto) player.setAttribute(LAST_PET_ATTRIBUTE, null);
  syncFollowerIndex(player, null);
  return true;
}

/** Logout/disconnect detaches the runtime NPC; the active descriptor needs no storage slot. */
function returnFollowerOnLogout(player) {
  const npc = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  const pet = npc ? getPetByNpcId(npc.getId()) : null;
  if (!pet || npc.getOwner?.() !== player) return;
  player.setAttribute(LAST_PET_ATTRIBUTE, pet.itemId);
  player.setAttribute(ACTIVE_PET_ATTRIBUTE, pet.itemId);
  despawnPetNpc(npc);
  if (catInfoOf(pet)) stopCatTask(player);
  Dogs.stop(player);
  player.setAttribute(CURRENT_PET_ATTRIBUTE, null);
  syncFollowerIndex(player, null);
}

function morph(player, npc) {
  if (!npc || !player?.getAttribute?.(CURRENT_PET_ATTRIBUTE)) {
    return false;
  }

  const pet = getPetByNpcId(npc.getId());
  if (!pet) {
    return false;
  }

  if (player.getAttribute(CURRENT_PET_ATTRIBUTE) !== npc) {
    return false;
  }

  if (npc.getOwner?.() !== player || player.isRegistered?.() === false || player.busy?.()) return true;

  const request = {player, npc, pet, action: "Metamorphosis", handled: false};
  pluginApi?.emitCustomEvent?.("pets:interact", request);
  if (request.handled) return true;
  if (pet.morphId === 0) return false;

  const next = getPetByNpcId(pet.morphId);
  if (!next || petFamily(next) !== petFamily(pet)) {
    // A cycle must stay within the pet's family so the item and ownership never change.
    player.sendMessage("Your pet can't change like that.");
    return true;
  }
  const unlock = checkMorphUnlock(player, next);
  if (!unlock.ok) {
    // A denied morph must leave the active pet form unchanged.
    player.sendMessage(unlock.message);
    return true;
  }
  npc.setNpcTransformationId(pet.morphId);
  setStoredVariant(player, pet, pet.morphId);
  player.setAttribute(ACTIVE_PET_ATTRIBUTE, next.itemId);
  player.setAttribute(LAST_PET_ATTRIBUTE, next.itemId);
  if (pet.familyItemId) {
    recordOwnership(player, next);
    syncFollowerIndex(player, npc);
  }
  if (unlock.consume && unlock.itemIds) {
    for (const itemId of unlock.itemIds) player.getInventory().deleteNumber(itemId, 1);
    if (unlock.permanent) unlockMorphFamily(player, petFamily(next));
  }
  player.sendMessage("Your pet endures metamorphosis and transforms.");
  return true;
}

function interact(player, npc, action = "Interact") {
  if (!npc || !player?.getAttribute?.(CURRENT_PET_ATTRIBUTE)) {
    return false;
  }

  const pet = getPetByNpcId(npc.getId());
  if (!pet) {
    return false;
  }

  if (player.getAttribute(CURRENT_PET_ATTRIBUTE) !== npc) {
    return false;
  }

  const request = { player, npc, pet, action, handled: false };
  pluginApi?.emitCustomEvent?.("pets:interact", request);
  if (request.handled) return true;

  // Cats talk on Talk-to, and get the OSRS Interact menu (Stroke / Chase Vermin / Guess age / Shoo away) on Interact.
  if (catInfoOf(pet)) {
    if (String(action).toLowerCase() === "talk-to") {
      CatTalk.talk(player, npc);
      return true;
    }
    return CatInteract.open(player, npc, pet);
  }

  // Missing or ambiguous source variants remain a no-op; never guess a quest,
  // item-use or Menagerie overhead branch from an NPC-index candidate.
  return true;
}

/** The animation for one pet emote step, or null when its unlock (an awakened-kill death emote) is not met. */
function petEmoteStep(player, pet, index) {
  const step = pet.emote[index % pet.emote.length];
  if (typeof step === "number") return step;
  if (!step.unlock) return step.anim;
  const value = Number(player.getAttribute(step.unlock.attribute)) || 0;
  return value >= (step.unlock.min ?? 1) ? step.anim : null;
}

/** Plays a two-part emote's second half (Orion's unleash_out after the unleash_in rise). */
function schedulePetEmoteFollowUp(npc, then) {
  if (!TaskClass || typeof TaskManagerRef?.submit !== "function") return;
  TaskManagerRef.submit(new (class extends TaskClass {
    constructor() { super(then.delay, npc, false); }
    execute() {
      this.stop();
      if (npc.isRegistered?.() !== false) npc.performAnimation(new Animation(then.anim));
    }
  })());
}

/** The follower's "Emote" option: play the next boss animation in the pet's cycle, on a cooldown. */
function handlePetEmote(player, npc, pet) {
  const sequence = pet?.emote;
  if (!Array.isArray(sequence) || sequence.length === 0) return false;
  const state = npc.__petEmote || (npc.__petEmote = { tick: -PET_EMOTE_COOLDOWN_TICKS, index: 0 });
  const now = World.getProcessCycle();
  if (now - state.tick < PET_EMOTE_COOLDOWN_TICKS) {
    player.sendMessage(PET_EMOTE_WAIT_MESSAGE);
    return true;
  }
  // Advance past steps the player has not unlocked yet (the awakened-kill death emote).
  for (let i = 0; i < sequence.length; i++) {
    const anim = petEmoteStep(player, pet, state.index);
    state.index = (state.index + 1) % sequence.length;
    if (anim == null) continue;
    npc.performAnimation(new Animation(anim));
    const then = sequence[(state.index + sequence.length - 1) % sequence.length]?.then;
    if (then) schedulePetEmoteFollowUp(npc, then);
    state.tick = now;
    break;
  }
  return true;
}

/** The follower's "Dig" option, on the player's own following pet: the Bloodhound's and the shelter's dogs'. */
function isDigOption(player, npc, definition, clickType) {
  return player?.getAttribute(CURRENT_PET_ATTRIBUTE) === npc && npc.getOwner?.() === player
    && String(definition?.getActions?.()?.[clickType - 1] ?? "").toLowerCase() === "dig";
}

/**
 * The dig is on the player's own tile wherever the dog is (Transcript:Bloodhound), so the click takes no
 * walk: it reaches as far as the client shows the pet, over walls and through a freeze.
 */
function reachForDig(event) {
  if (!isDigOption(event.player, event.npc, event.definition, event.clickType)) return;
  event.range = DIG_REACH_TILES;
  event.ignoreProjectileClip = true;
}

/** Whether a clue scroll's step is dug up here: the pet stands in for the spade. */
function digUpStep(player) {
  const dig = { player, pet: true, allow: true };
  pluginApi.emitCustomEvent("treasure-trails:pet-dig", dig);
  return !dig.allow;
}

/**
 * The dog at work, as live's dogs are recorded (rsprox 241/911415 t1319, 241/900102 t607, 242/920303
 * t9684): put on its owner's tile, the dig and "Ruff ruff!" on the same tick. It follows again from there.
 */
function showPetDig(player, npc) {
  const here = player.getLocation();
  const elsewhere = npc.getPrivateArea() !== player.getPrivateArea() || npc.getLocation().getZ() !== here.getZ();
  if (elsewhere) {
    // Left behind on another floor or in another instance: it comes over as a recalled follower does.
    replaceFollowerNpc(player, npc, npc.getId(), getPetByNpcId(npc.getId()).itemId, here.clone());
    npc = player.getAttribute(CURRENT_PET_ATTRIBUTE);
  } else if (!npc.getLocation().equals(here)) {
    // A telejump keeps it in view: a moveTo drops it from every client for the tick, dig and line unseen.
    npc.telejump(here.clone());
    npc.setMobileInteraction(player);
  }
  npc.performAnimation(new Animation(pluginApi.core.CacheDefinitions.getSeqId("dog_update_dig_small") ?? DOG_DIG));
  npc.forceChat("Ruff ruff!");
}

/** The Dig option: the dog digs whether or not anything is buried (Transcript:Bloodhound). */
function digForClue(player, npc) {
  showPetDig(player, npc);
  if (!digUpStep(player)) player.sendMessage("Your dog can only dig loose soil, often found on the trail of treasure.");
  return true;
}

/**
 * Call follower digs too where a step is buried (Wiki "Call follower"), and says whether it did. A
 * player with something open digs nothing, as their spade could not be clicked either.
 */
function digOnCall(player, npc) {
  const definition = npc.getCurrentDefinition(player);
  const clickType = (definition?.getActions?.() ?? []).indexOf("Dig") + 1;
  if (!clickType || player.busy() || !digUpStep(player)) return false;
  showPetDig(player, npc);
  return true;
}

/** Which pet action a click maps to, from the NPC's cached options, then the click index. */
function handlePetClick(event) {
  if (!event?.player || !event.npc || !getPetByNpcId(event.npcId)) {
    return false;
  }
  // Pickup queues removal until the World tick; late native clicks can still
  // resolve that NPC. Consume them here instead of falling through to generic
  // NPC dialogue. Ordinary non-pet world NPCs keep their existing handlers.
  if (event.npc.isPet?.() && (event.player.getAttribute(CURRENT_PET_ATTRIBUTE) !== event.npc
      || event.npc.getOwner?.() !== event.player || !event.npc.isRegistered?.()
      || World.getRemoveNPCQueue().includes(event.npc))) return true;
  const action = String(event.definition?.getActions?.()?.[event.clickType - 1] ?? "");
  const lower = action.toLowerCase();
  if (lower === "pick-up") return pickup(event.player, event.npc);
  if (lower === "pet") return interact(event.player, event.npc, "Pet");
  if (lower === "metamorphosis" || lower === "metamorph") return morph(event.player, event.npc);
  if (lower === "talk-to" || lower === "interact" || lower === "stroke" || lower === "locking") {
    return interact(event.player, event.npc, action);
  }
  if (lower === "chase") {
    const pet = getPetByNpcId(event.npcId);
    return catInfoOf(pet) ? chaseVermin(event.player, event.npc, pet) : false;
  }
  if (lower === "emote") {
    return handlePetEmote(event.player, event.npc, getPetByNpcId(event.npcId));
  }
  if (isDigOption(event.player, event.npc, event.definition, event.clickType)) return digForClue(event.player, event.npc);
  if (action) return false;
  // The client injects Talk-to/Metamorphosis/Pick-up on pet definitions that predate them.
  if (event.clickType === 1) return interact(event.player, event.npc);
  if (event.clickType === 2) return morph(event.player, event.npc) || pickup(event.player, event.npc);
  return pickup(event.player, event.npc);
}

function pickUpAction(event) {
  return pickup(event.player, event.npc);
}

function morphAction(event) {
  return morph(event.player, event.npc);
}

/** Re-summons the pet the player logged out with; a normal relog rebuilds at most one. */
function restoreFollowerOnLogin(player) {
  if (!player) return false;
  const existing = player.getAttribute?.(CURRENT_PET_ATTRIBUTE);
  if (existing && !existing.isRegistered?.()) {
    player.setAttribute(CURRENT_PET_ATTRIBUTE, null);
  }
  if (player.getAttribute?.(CURRENT_PET_ATTRIBUTE)) return false;

  const activeItem = player.getAttribute?.(ACTIVE_PET_ATTRIBUTE);
  if (Number.isInteger(activeItem) && getPetForItemId(activeItem)) {
    // An existing duplicate item is separate property, not a temporary logout copy.
    return drop(player, activeItem, true, { silent: true });
  }
  if (activeItem != null) player.setAttribute(ACTIVE_PET_ATTRIBUTE, null);
  // Legacy saves represented the follower as pets:last plus a temporary physical item.
  const last = player.getAttribute?.(LAST_PET_ATTRIBUTE);
  const itemId = Number.isInteger(last) ? last : null;
  if (itemId && player.getInventory?.().contains?.(itemId)) {
    if (drop(player, itemId, true, { silent: true })) {
      player.getInventory().deleteNumber(itemId, 1);
      return true;
    }
  }
  // A logout with a full backpack banks the follower; take it back out on login.
  const banks = player.getBanks?.() ?? [];
  for (let tab = 0; itemId && tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab === Bank.BANK_SEARCH_TAB_INDEX) continue;
    const bank = banks[tab];
    if (!bank?.contains?.(itemId)) continue;
    if (drop(player, itemId, true, { silent: true })) {
      player.getBank(tab).deleteNumber(itemId, 1);
      return true;
    }
    break;
  }
  return false;
}

/** rune id -> rift guardian colour, chinchompa npc id -> baby chinchompa colour; filled at register. */
const SKILL_PET_VARIANTS = new Map();

function skillPetHandler(skill) {
  return (event) => onSkill(event.player, skill, event);
}

function onPetItemDropPolicy(event) {
  if (!event?.player) return;
  if (drop(event.player, event.itemId, false)) {
    event.handled = true;
  }
}

function onPetPlayerLogout({ player }) {
  returnFollowerOnLogout(player);
}

function onPetPlayerDisconnect({ player }) {
  returnFollowerOnLogout(player);
}

function onPetPlayerLogin({ player }) {
  syncFollowerIndex(player, player.getAttribute?.(CURRENT_PET_ATTRIBUTE));
  restoreFollowerOnLogin(player);
  syncCollectionLog(player);
}

/**
 * Rolls a skill's pet at the Wiki rate, 1 in (base - level * 25), fifteen times as
 * likely at 200M XP. Emitters pass the action's base as petBase (or a finished
 * petChance), how many rolls it earned (rift guardians roll per essence), and the
 * runeId / npcId that picks the pet's colour. No rate means the action can't roll.
 */
function onSkill(player, skill, { petBase, petChance, rolls = 1, runeId, npcId, petRolled = false } = {}) {
  if (petRolled) return false;
  const pet =
    SKILL_PET_VARIANTS.get(`rune:${runeId}`) ??
    SKILL_PET_VARIANTS.get(`npc:${npcId}`) ??
    SKILLING_PETS.find((candidate) => candidate.skill === skill);
  if (!pet || !player) return false;
  // Activity plugins may exclude a source even if a generic gatherer emitted a rate.
  const eligibility = {player, skill, eligible: true};
  pluginApi?.emitCustomEvent?.("pets:skilling-eligibility", eligibility);
  if (eligibility.eligible !== true) return false;
  let chance = petChance;
  if (!(Number.isFinite(chance) && chance > 0) && Number.isFinite(petBase) && petBase > 0) {
    const skills = player.getSkillManager();
    chance = (petBase - skills.getMaxLevel(skill) * 25) / (skills.getExperience(skill) >= MAX_XP ? 15 : 1);
  }
  if (!(Number.isFinite(chance) && chance > 0)) return false;
  chance = Math.max(1, chance / skillingPetMultiplier());
  let hit = false;
  for (let roll = 0; roll < Math.max(1, rolls | 0) && !hit; roll++) {
    hit = Math.random() < 1 / chance;
  }
  if (!hit) return false;
  // No world-wide line: live sends only the player's own (rsprox_transcripts/227/01857.txt:421576-421590, Rocky).
  awardPet(player, pet.itemId);
  return true;
}

/** The world's skilling pet multiplier; 1 (the OSRS rate) when unset or not above 1. */
function skillingPetMultiplier() {
  const multiplier = Number(pluginApi?.getPluginConfig?.(SKILLING_PET_MULTIPLIER_CONFIG, 1));
  return Number.isFinite(multiplier) && multiplier > 1 ? multiplier : 1;
}

/** A gatherer may resolve its normal pet opportunity before delivering the resource. */
function rollSkillingPet(event) {
  if (event.handled) return;
  event.handled = true;
  onSkill(event.player, event.skill, event);
}

function fillSkillPetVariants({ ItemIdentifiers, NpcIdentifiers: Npcs }) {
  if (!PET_BY_NAME.has("QUETZIN")) {
    const pet = { enumName: "QUETZIN", petId: Npcs.QUETZIN_2, houseNpcId: Npcs.QUETZIN, morphId: 0, itemId: ItemIdentifiers.QUETZIN, dialogue: -1 };
    PETS.push(pet); PET_BY_ID.set(pet.petId, pet); PET_BY_NAME.set(pet.enumName, pet); PET_BY_ITEM_ID.set(pet.itemId, pet);
    PET_BY_HOUSE_ID.set(pet.houseNpcId, pet);
  }
  for (const pet of PETS) {
    if (!pet.enumName.endsWith("_RIFT_GUARDIAN")) continue;
    const runeId = ItemIdentifiers[pet.enumName.replace("_RIFT_GUARDIAN", "_RUNE")];
    if (Number.isInteger(runeId)) SKILL_PET_VARIANTS.set(`rune:${runeId}`, pet);
  }
  SKILL_PET_VARIANTS.set(`npc:${Npcs.HERBIBOAR}`, PET_BY_NAME.get("HERBI"));
  SKILL_PET_VARIANTS.set(`npc:${Npcs.QUETZIN}`, PET_BY_NAME.get("QUETZIN"));
  SKILL_PET_VARIANTS.set(`npc:${Npcs.WYRMSCRAIG_GOAT}`, PET_BY_NAME.get("MR_MCGROOT"));
  SKILL_PET_VARIANTS.set(`npc:${Npcs.CHINCHOMPA}`, PET_BY_NAME.get("GREY_CHINCHOMPA"));
  SKILL_PET_VARIANTS.set(`npc:${Npcs.CARNIVOROUS_CHINCHOMPA}`, PET_BY_NAME.get("RED_CHINCHOMPA"));
  SKILL_PET_VARIANTS.set(`npc:${Npcs.BLACK_CHINCHOMPA}`, PET_BY_NAME.get("BLACK_CHINCHOMPA"));
}

/** The beaver's other forms, each its own item and follower (pets/Beaver.Pets.js). */
function addBeaverForms({ CacheDefinitions }) {
  const base = PET_BY_NAME.get("BEAVER");
  for (const pet of Beaver.rows(base, CacheDefinitions)) {
    if (PET_BY_ID.has(pet.petId) || PET_BY_ITEM_ID.has(pet.itemId)) continue;
    PETS.push(pet); PET_BY_ID.set(pet.petId, pet); PET_BY_NAME.set(pet.enumName, pet); PET_BY_ITEM_ID.set(pet.itemId, pet);
  }
}

/** The giant squirrel's other forms, each its own item and follower (pets/GiantSquirrel.Pets.js). */
function addGiantSquirrelForms({ CacheDefinitions }) {
  const base = PET_BY_NAME.get("GIANT_SQUIRREL");
  for (const pet of GiantSquirrel.rows(base, CacheDefinitions)) {
    if (PET_BY_ID.has(pet.petId) || PET_BY_ITEM_ID.has(pet.itemId)) continue;
    PETS.push(pet); PET_BY_ID.set(pet.petId, pet); PET_BY_NAME.set(pet.enumName, pet); PET_BY_ITEM_ID.set(pet.itemId, pet);
    if (Number.isInteger(pet.houseNpcId)) PET_BY_HOUSE_ID.set(pet.houseNpcId, pet);
  }
}

/** Rocky's berry forms, Red and Ziggy, each its own item and follower (pets/Rocky.Pets.js). */
function addRockyForms({ CacheDefinitions }) {
  for (const pet of Rocky.rows(PET_BY_NAME.get("ROCKY"), CacheDefinitions)) {
    if (PET_BY_ID.has(pet.petId) || PET_BY_ITEM_ID.has(pet.itemId)) continue;
    PETS.push(pet); PET_BY_ID.set(pet.petId, pet); PET_BY_NAME.set(pet.enumName, pet); PET_BY_ITEM_ID.set(pet.itemId, pet);
    if (Number.isInteger(pet.houseNpcId)) PET_BY_HOUSE_ID.set(pet.houseNpcId, pet);
  }
}

/** Rock golem ore colours, each its own physical item and follower. */
function addRockGolemForms({ CacheDefinitions }) {
  for (const pet of RockGolem.rows(PET_BY_NAME.get("ROCK_GOLEM"), CacheDefinitions)) {
    if (PET_BY_ID.has(pet.petId) || PET_BY_ITEM_ID.has(pet.itemId)) continue;
    PETS.push(pet); PET_BY_ID.set(pet.petId, pet); PET_BY_NAME.set(pet.enumName, pet); PET_BY_ITEM_ID.set(pet.itemId, pet);
    if (Number.isInteger(pet.houseNpcId)) PET_BY_HOUSE_ID.set(pet.houseNpcId, pet);
  }
}

/** The phoenix's colours, each its own item and follower (pets/Phoenix.Pets.js). */
function addPhoenixForms({ CacheDefinitions }) {
  for (const pet of Phoenix.rows(PET_BY_NAME.get("PHOENIX"), CacheDefinitions)) {
    if (PET_BY_ID.has(pet.petId) || PET_BY_ITEM_ID.has(pet.itemId)) continue;
    PETS.push(pet); PET_BY_ID.set(pet.petId, pet); PET_BY_NAME.set(pet.enumName, pet); PET_BY_ITEM_ID.set(pet.itemId, pet);
    if (Number.isInteger(pet.houseNpcId)) PET_BY_HOUSE_ID.set(pet.houseNpcId, pet);
  }
}

/** The dogs the shelter's puppies grow into (pets/Dogs.Pets.js). */
function addGrownDogs({ CacheDefinitions }) {
  for (const pet of Dogs.rows(PETS.filter((row) => row.puppy), CacheDefinitions)) {
    if (PET_BY_ID.has(pet.petId) || PET_BY_ITEM_ID.has(pet.itemId)) continue;
    PETS.push(pet); PET_BY_ID.set(pet.petId, pet); PET_BY_NAME.set(pet.enumName, pet); PET_BY_ITEM_ID.set(pet.itemId, pet);
  }
}

/**
 * Roaming menagerie pets must be the cache's house NPCs (`poh_*`, isFollower false). Follower
 * NPCs hide every option on any client whose follower index is not that NPC (the client
 * `isFollower` menu check). Explicit houseNpcId rows stay; the rest are filled from the cache
 * gameval, as Phoenix.Pets.js already maps `poh_phoenix_pet`.
 */
const HOUSE_NPC_ALIASES = {
  venenatispet_legacy: "poh_venenatis_pet_legacy",
  callistopet_legacy: "poh_callisto_pet_legacy",
  core_pet: "poh_corepet",
  corp_pet: "poh_corppet",
  venenatispet: "poh_venenatis_pet",
  callistopet: "poh_callisto_pet",
  scorpiapet: "poh_scorpia_pet",
  jadpet: "poh_jadpet",
  bloodhoundpet: "poh_bloodhoundpet",
  chompy_bird_pet: "poh_chompybird_pet",
  raids_olm_pet: "poh_olm_pet",
  skillpetwc: "poh_skillpetwc",
};

function fillHouseNpcIds({ CacheDefinitions }) {
  const names = CacheDefinitions.getNpcNames();
  for (const pet of PETS) {
    if (Number.isInteger(pet.houseNpcId)) continue;
    const followerName = names.get(pet.petId);
    const candidates = [];
    if (followerName) {
      candidates.push("poh_" + followerName);
      if (HOUSE_NPC_ALIASES[followerName]) candidates.push(HOUSE_NPC_ALIASES[followerName]);
      if (followerName.startsWith("sarachnispet")) candidates.push("poh_menagerie_" + followerName);
    }
    let houseId = null;
    for (const name of candidates) {
      const id = CacheDefinitions.getNpcId(name);
      if (Number.isInteger(id) && CacheDefinitions.getNpc(id)?.isFollower === false) {
        houseId = id;
        break;
      }
    }
    if (houseId == null && CacheDefinitions.getNpc(pet.petId)?.isFollower === false) houseId = pet.petId;
    if (!Number.isInteger(houseId)) continue;
    pet.houseNpcId = houseId;
    PET_BY_HOUSE_ID.set(houseId, pet);
  }
}

/** The player's own active follower, free to change form now. */
function isOwnFollower(player, npc) {
  return player?.getAttribute?.(CURRENT_PET_ATTRIBUTE) === npc && npc?.getOwner?.() === player
    && npc.isRegistered?.() !== false && player.busy?.() !== true;
}

/** Changes the follower to another form of its pet, keeping the item and insurance records in step. */
function transformFollower(player, npc, next) {
  const pet = getPetByNpcId(npc.getId());
  npc.setNpcTransformationId(next.petId);
  if (pet) setStoredVariant(player, pet, next.petId);
  player.setAttribute(ACTIVE_PET_ATTRIBUTE, next.itemId);
  player.setAttribute(LAST_PET_ATTRIBUTE, next.itemId);
  recordOwnership(player, next);
  syncFollowerIndex(player, npc);
}

let World;
let RegionManager;
let ItemOnGroundManager;

module.exports = {
  name: "Pets",
  description: "Pet followers: summoning, dismissing, item-backed ownership, storage, Probita reclaim, Metamorphosis variants and pet-specific behaviour.",
  config: {
    "Pets:skillingPetMultiplier": {
      type: "number", label: "Skilling pet multiplier", default: 1, min: 1,
      help: "Makes every skilling pet roll this many times likelier. 1 is the normal rate; values of 1 or less change nothing.",
    },
  },
  register(api) {
    World = api.getWorld();
    RegionManager = api.getRegionManager();
    ItemOnGroundManager = api.getItemOnGroundManager();
    pluginApi = api;
    Recovery.attach(api, {pets: PETS, getOwnedPetItems, getPetForItemId, petFamily, getPetDisplayName, syncCollectionLog});
    Acquisition.attach(api);
    Dust.attach(api, {getPetByNpcId, petFamily, getMorphUnlocks, unlockMorphFamily});
    Call.attach(api, {currentAttribute: CURRENT_PET_ATTRIBUTE, getPetByNpcId, canSummonPetHere, replaceFollowerNpc, digOnCall});
    Hidden.attach(api, {currentAttribute: CURRENT_PET_ATTRIBUTE, getPetByNpcId, chooseSpawnLocation, catInfoOf});
    CatchUp.attach(api, {currentAttribute: CURRENT_PET_ATTRIBUTE, getPetByNpcId, canSummonPetHere});
    Dialogue.attach(api, {currentAttribute: CURRENT_PET_ATTRIBUTE, catInfoOf, getPetByNpcId});
    CatInteract.attach(api, {currentAttribute: CURRENT_PET_ATTRIBUTE, catInfoOf, getPetByNpcId, getCatState, strokeCat, chaseVermin, shooCat, removing: isBeingRemoved, kittenGrowth: CAT_KITTEN_GROWTH});
    CatTalk.attach(api, {currentAttribute: CURRENT_PET_ATTRIBUTE, catInfoOf, getPetByNpcId, catMood, catNeeds, ownsMedal: ownsTrainingMedal,
      kittenAge: (player) => CatInteract.kittenAge(getCatState(player)), duration: CatInteract.duration});
    Chase.attach(api, {currentAttribute: CURRENT_PET_ATTRIBUTE, catInfoOf, getPetByNpcId, removing: isBeingRemoved, removeVermin, countCatch, afterCatch,
      catchChance: (stage) => CAT_RAT_CHANCE[stage] ?? 0.1, nameOf: (npc) => npc.getDefinition?.()?.getName?.() ?? ""});
    Dogs.attach(api, {currentAttribute: CURRENT_PET_ATTRIBUTE, getPetByNpcId, removing: isBeingRemoved, replaceFollowerNpc, holdsPetItem});
    DogFood.attach(api, {currentAttribute: CURRENT_PET_ATTRIBUTE, getPetByNpcId, removing: isBeingRemoved, feed: Dogs.feed});
    TaskClass = api.core?.Task ?? null;
    TaskManagerRef = api.core?.TaskManager ?? null;
    NPCRespawnTaskRef = api.core?.NPCRespawnTask ?? null;
    ItemDefinitionClass = api.core?.ItemDefinition ?? null;
    fillSkillPetVariants(api.core);
    addBeaverForms(api.core);
    addGiantSquirrelForms(api.core);
    addRockyForms(api.core);
    addRockGolemForms(api.core);
    addPhoenixForms(api.core);
    addGrownDogs(api.core);
    addExtensionPets(api);
    fillHouseNpcIds(api.core);
    api.persistAttribute(OWNED_ATTRIBUTE);
    api.persistAttribute(LAST_PET_ATTRIBUTE);
    api.persistAttribute(ACTIVE_PET_ATTRIBUTE, null);
    api.persistAttribute(VARIANT_ATTRIBUTE);
    api.persistAttribute(MORPH_UNLOCK_ATTRIBUTE);
    api.persistAttribute(CAT_ATTRIBUTE);
    api.persistAttribute(GULL_FED_ATTRIBUTE);

    for (const skill of new Set(SKILLING_PETS.map((pet) => pet.skill))) {
      api.onCustomEvent(`${normalizeSkillName(skill)}:success`, skillPetHandler(skill));
    }
    api.onCustomEvent("npc-drops:roll", awardDroppedPets);
    api.onCustomEvent("pets:skilling-roll", rollSkillingPet);
    api.onCustomEvent("npc-dialogue:action", reclaimPets);
    api.onCustomEvent("pets:current", answerCurrentPet);
    api.onCustomEvent("pets:sync-follower", syncExternalFollower);
    api.onCustomEvent("pets:cat-lost", forgetCat);
    api.onCustomEvent("pets:cats", answerCats);
    api.onCustomEvent("pets:is-cat-food", answerCatFood);
    api.onCustomEvent("pets:rat-pits-cat", answerRatPitsCat);
    api.onCustomEvent("pets:rat-pits-advance-growth", advanceRatPitsGrowth);
    api.onCustomEvent("pets:rat-pits-cat-died", killRatPitsCat);
    api.onCustomEvent("pets:owns", answerOwnsPet);
    api.onCustomEvent("pets:register", registerPets.bind(null, api));
    api.onCustomEvent("pets:replace-follower", replacePet);
    api.onCustomEvent("pets:definitions", answerPetDefinitions);
    api.onCustomEvent("pets:house-npc", answerHouseNpc);
    api.onCustomEvent("pets:eligible", answerPetEligibility);
    api.onCustomEvent("pets:release", releasePet);
    api.onCustomEvent("pets:award", awardPetRequest);
    api.onCustomEvent("pets:summon", summonPetRequest);
    api.onCustomEvent("pets:wily-cat-status", answerWilyCatStatus);
    api.onCustomEvent("pets:naming-candidate", answerNamingCandidate);
    api.onCustomEvent("pets:train-wily-cat", trainWilyCat);
    api.onCustomEvent("pets:behemoth-killed", countBehemoth);
    api.onCustomEvent("pets:cat-fed", fedInFight);
    api.onCustomEvent("pets:place", placeCat);
    api.onItemDropPolicy(onPetItemDropPolicy);
    api.onItemOnNpc(handleItemOnCat);
    api.onItemOnNpc(handleGullFeed);
    api.onNpcRoute(reachForDig);

    const petNpcIds = Array.from(PET_BY_ID.keys());
    for (let clickType = 1; clickType <= 5; clickType++) {
      api.onNpcClick(petNpcIds, clickType, handlePetClick);
    }
    api.onAnyNpcInteraction({ "Pick-up": pickUpAction, Metamorphosis: morphAction, Metamorph: morphAction });

    api.onPlayerLogout(onPetPlayerLogout);
    api.onPlayerDisconnect(onPetPlayerDisconnect);
    api.onPlayerLogin(onPetPlayerLogin);
    api.onPlayerDeath(onCatOwnerDeath);
    api.onCustomEvent("player:died", onDogOwnerDied);
    api.onCustomEvent("player:died-away", onDogOwnerDied);
    RiftGuardian.attach(api, {pets: PETS, skill: Skill.RUNECRAFTING, world: World, currentAttribute: CURRENT_PET_ATTRIBUTE,
      activeAttribute: ACTIVE_PET_ATTRIBUTE, lastAttribute: LAST_PET_ATTRIBUTE, getPetByNpcId, setStoredVariant, recordOwnership, syncFollowerIndex});
    Beaver.attach(api, {getPetForItemId, recordOwnership, setStoredVariant, transformFollower, isOwnFollower});
    GiantSquirrel.attach(api, {getPetForItemId, recordOwnership, setStoredVariant, transformFollower, isOwnFollower});
    Rocky.attach(api, {transformFollower, isOwnFollower});
    RockGolem.attach(api, {recordOwnership, setStoredVariant, transformFollower, isOwnFollower});
    Phoenix.attach(api, {getPetForItemId, recordOwnership, setStoredVariant, transformFollower, isOwnFollower});
    TombsOfAmascut.attach(api, {world: World, currentAttribute: CURRENT_PET_ATTRIBUTE, activeAttribute: ACTIVE_PET_ATTRIBUTE,
      lastAttribute: LAST_PET_ATTRIBUTE, getPetByNpcId, setStoredVariant});

    api.log("registered", {
      pets: PETS.length,
      skillingPets: SKILLING_PETS.length,
    });
  },


  // Exposed for tests/pets.test.cjs; nothing else reads them.
  __internals: {
    PETS,
    addExtensionPets,
    onSkill,
    skillingPetMultiplier,
    PET_BY_ID,
    PET_BY_ITEM_ID,
    petFamily,
    getStoredVariant,
    applyStoredVariant,
    checkMorphUnlock,
    morph,
    interact,
    pickup,
    drop,
    handlePetClick,
    handlePetEmote,
    petEmoteStep,
    awardPet,
    getOwnedPetItems,
    catInfoOf,
    getCatState,
    setCatState,
    catTick,
    trackCatFollower,
    handleItemOnCat,
    handleGullFeed,
    strokeCat,
    chaseVermin,
    shooCat,
    runAwayCat,
    stagePetIds,
    CAT_STAGES,
  },
};
