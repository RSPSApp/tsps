/**
 * The Birds and the Wasps: what its units share. Stage is varbit 10992 (baw, varp 6248 bits 0-6). The values and
 * their order are live's: the user's capture TheBirdsAndTheWasps (local 1002658, rev 243) walks 0 -> 55 and
 * records every one of them (ticks 135, 141, 305, 701, 772, 1116, 1175, 1508, 1589, 1673, 1684).
 *
 * The quest's other varbits share varp 6248 and are the player's own, so they are kept in one persisted attribute
 * and sent again on login:
 * - baw_wasp_1/2/3_state (16841-16843) and baw_killer_wasp_1/2/3_state (16844-16846): each swarm's form for this
 *   player, 0 hidden, 1 a swarm, 2 furious (the multinpcs 16475-16478, 16876 and 16877 key on them).
 * - baw_birds_caught (16847, 0-5), baw_had_cider (16848) and the five talk/notification flags (16849-16853).
 */
const PAGE = "The Birds and the Wasps";
const BEA_PAGE = "Farmer Bea";
const KEY = "the_birds_and_the_wasps";

const VARP = 6248;
const VARBIT = 10992;

const STAGE = {
  NOT_STARTED: 0,
  STARTED: 5, // the Yes. option (135)
  BEES: 10, // "I'm sure I can help with that!" continued (141)
  BOX: 15, // the dealer's box handed over (305)
  DELIVERED: 20, // the box given to Bea (701); her cutscene not yet seen
  WASPS: 25, // the wasps' cutscene's last line continued (772)
  BIRDS_HEARD: 30, // wasp stings shown, the buzzards heard (1116)
  BIRDS: 35, // the buzzards' cutscene ended (1175)
  KILLERS_SEEN: 40, // feathers shown (1508); the killer wasps' cutscene plays
  DARTS: 45, // that cutscene ended (1589)
  FINISHING: 50, // the closing talk (1673)
  COMPLETE: 55, // quest complete (1684)
};

/** The quest's own varbits on varp 6248 (cache gamevals), with what they hold. */
const VARBITS = {
  WASP: [16841, 16842, 16843],
  KILLER: [16844, 16845, 16846],
  BIRDS_CAUGHT: 16847,
  HAD_CIDER: 16848,
  SPOKEN_WASPS: 16849,
  WASPS_CAUGHT: 16850,
  SPOKEN_BIRDS: 16851,
  BIRDS_CAUGHT_NOTICE: 16852,
  SPOKEN_DARTS: 16853,
};
const VARS_ATTRIBUTE = "baw:vars";

const NPC = {
  BEA_SPAWN: 3216, // baw_bea_multi: 3217 for stages 0-50, 3218 (Talk-to, Trade, Swap-darts) at 55
  BEA: 3217,
  BEA_DONE: 3218,
  DEALER_SPAWN: 3219, // baw_bee_dealer_multi: 3220 only at stages 10 and 15
  DEALER: 3220,
  BEA_SCENE: 3221,
  WASP_SCENE: 3222,
  KILLER_SCENE: 3223,
  BUZZARD_SCENE: 3224,
  BLACK_BUZZARD_SCENE: 3225,
  WASP: 3226, // a swarm (Catch)
  WASP_FURIOUS: 3227, // (Spray)
  KILLER: 5523,
  KILLER_FURIOUS: 8665,
  WASP_SPAWNS: [16475, 16476, 16477],
  KILLER_SPAWNS: [16478, 16876, 16877],
  BUZZARD_SPAWN: 16878, // 16879 "Honey Buzzard" from stage 35
  BUZZARD: 16879,
  BLACK_BUZZARD_SPAWN: 16880, // 16881 "Black Honey Buzzard" from stage 45
  BLACK_BUZZARD: 16881,
};

const ITEM = {
  BEE_BOX: 34775,
  HAT: 34777, // bee hunter's hat
  STING: 34779,
  KILLER_STING: 34781,
  BROWN_FEATHER: 34783,
  BLACK_FEATHER: 34785,
  DART: 34787,
  KILLER_DART: 34789,
  SUPPLIES: 34791, // Bea's supplies
  CIDER: 5763,
  NET: 10010, // insect net (hunting_butterfly_net)
  MAGIC_NET: 11259,
  REPELLENT: 28,
  SNARE: 10006,
  BONES: 526,
  BEEKEEPER_HAT: 25129,
};

const LOC = {
  CRATE: 26249, // baw_equipment_crate: 33152 "Equipment crate" from stage 25
  CRATE_OPEN: 33152,
  GATE_LEFT: 33155,
  GATE_RIGHT: 33156,
  GATE_GAP: 33157, // baw_fencing_invisible_wall
};

/** Bea's farm: the fenced plot and the ridge north of it where the wasps, buzzards and hives are. */
const FARM = { minX: 3288, maxX: 3340, minY: 3344, maxY: 3415 };

function createCommon(api) {
  const { Equipment, Skill } = api.core;
  // Saved with the player: the swarms' forms, the bird count and the talk flags outlive a logout.
  api.persistAttribute(VARS_ATTRIBUTE, {});
  let quest = null;
  const stage = (player) => quest?.getStage(player) ?? 0;
  /** Stages only move forward. */
  function advance(player, value) {
    if (quest && value > quest.getStage(player)) quest.setStage(player, value);
  }

  // ---------------------------------------------------------------------------
  // The quest's own varbits
  // ---------------------------------------------------------------------------

  function vars(player) {
    const stored = player.getAttribute(VARS_ATTRIBUTE);
    return stored && typeof stored === "object" ? stored : {};
  }
  const getVar = (player, varbit) => Number(vars(player)[varbit] ?? 0) | 0;
  function setVar(player, varbit, value) {
    const next = { ...vars(player), [varbit]: value | 0 };
    if (!value) delete next[varbit];
    player.setAttribute(VARS_ATTRIBUTE, next);
    player.getPacketSender().sendVarbit(varbit, value | 0);
  }
  function sendVars(player) {
    const sender = player.getPacketSender();
    for (const [varbit, value] of Object.entries(vars(player))) sender.sendVarbit(Number(varbit), Number(value) | 0);
  }

  const inventory = (player) => player.getInventory();
  const has = (player, itemId, amount = 1) => inventory(player).getAmount(itemId) >= amount;
  const worn = (player, slot) => player.getEquipment().get(slot)?.getId?.();
  const wieldsNet = (player) => [ITEM.NET, ITEM.MAGIC_NET].includes(worn(player, Equipment.WEAPON_SLOT));
  const wearsHat = (player) => [ITEM.HAT, ITEM.BEEKEEPER_HAT].includes(worn(player, Equipment.HEAD_SLOT));
  const level = (player, skill) => player.getSkillManager().getCurrentLevel(skill);
  const inFarm = (location) => !!location && location.getZ() === 0 && location.getX() >= FARM.minX
    && location.getX() <= FARM.maxX && location.getY() >= FARM.minY && location.getY() <= FARM.maxY;

  /** The cider fills the run energy (Wiki, The Birds and the Wasps: a cider "which will fully restore run energy"). */
  const restoreRunEnergy = (player) => player.setRunEnergy(100);

  return {
    PAGE, BEA_PAGE, KEY, STAGE, VARBITS, NPC, ITEM, LOC, Skill,
    setQuest: (handle) => { quest = handle; },
    quest: () => quest,
    stage, advance, getVar, setVar, sendVars, has, wieldsNet, wearsHat, level, inFarm, restoreRunEnergy,
  };
}

module.exports = { createCommon, PAGE, BEA_PAGE, KEY, STAGE, VARP, VARBIT, VARBITS, NPC, ITEM, LOC, VARS_ATTRIBUTE };
