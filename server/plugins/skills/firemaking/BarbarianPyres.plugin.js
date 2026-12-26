"use strict";

/**
 * Barbarian funeral pyres (Wiki: Funeral pyre (Barbarian); Barbarian Training "Pyre ships").
 *
 * The cache places "Pyre site" (25286, Construct) pairs on the shore of the lake by Otto's
 * Grotto, each beside a "Boat station" (25287) in the water. Constructing a pyre ship needs an
 * axe, logs, chewed or mangled bones and a tinderbox or bow (Wiki); magic logs need 85 Crafting
 * and 85 Firemaking (75.9 Crafting, 303.8 Firemaking experience). The site itself never changes:
 * the boat is built on its station, and eight recorded normal-world ships in five recordings
 * (rsprox_transcripts 242/920531, 243/921356, 243/921978 (two ships), 243/923369 and 243/923548
 * (three)) all run the same station sequence with nothing in between: carved log (25288), 4 ticks
 * (3 in 920531, both 921978 ships and 923369, 4 in the other four), carved log (25289), 4, pyre boat
 * (25290), 4, with bones (25291), 4, on fire (25292), 6, launched (25293), 2, ready (25294), 2,
 * sinking (25295), 1, back to the empty station. One use of logs on the site (or Construct) runs
 * it all. Normal-world rev 243, 9d2729d2b4e6440a9ecc7e8781d5c267: the builder carves at
 * 9390, 9393 and 9397, then starts lighting at 9401 when the bones appear, before ignition at 9405.
 *
 * The bones going on the boat announce "barbarian-pyre:built" { player, logsId, bonesId }: the
 * diary credits chewed bones on magic logs, Barbarian Training any chewed-bones ship. Lighting it
 * releases the spirit on the same tick (every recorded ship): chewed bones a peaceful spirit
 * (brut_ascending_spirit, its ascend sequence, gone when the boat launches) and its item reward,
 * on one tile per station whichever site was used (all six peaceful ships: 2503,3499 for the
 * face-0 station at 2503,3498 and 2507,3518 for the face-1 station at 2506,3516); mangled bones a
 * ferocious barbarian spirit (its appear sequence; Wiki: Elite pyre clue and Ferocious barbarian
 * spirit) on the builder's own tile (both ships in 243/921978: at 2502,3498 and at 2507,3519, each
 * the tile of the player it turns to face), which expires after roughly 3 minutes. It must be killed
 * before its builder can start another ship (Wiki: Barbarian Training); one that expired, or whose
 * builder has died or logged out since, no longer counts.
 * After Barbarian Training's firemaking is finished (Otto has been told), chewed bones store
 * 3× Prayer experience for the next burials. The count follows the logs: 1, 2, 3, 4, then 5,
 * and it stacks up to 200 (Wiki: Chewed bones). Mangled bones store nothing. Altars do not
 * spend a charge; burying and the bonecrusher do. Giant bones, bull bones, and Hopespear's
 * bones never come through that burial.
 */

const PYRE_SITE = 25286;
const BOAT_STATION = 25287;
const CARVED_LOG = 25288;
const CARVED_LOG_SHAPED = 25289;
const PYRE_BOAT = 25290;
const PYRE_BOAT_BONES = 25291;
const PYRE_LIT = 25292;
const PYRE_LAUNCHED = 25293;
const PYRE_READY = 25294;
const PYRE_SINKING = 25295;
/** A site's boat station lies within this many tiles of it (map: 2503,3498 / 2506,3516 / 2518,3517). */
const STATION_SEARCH_RADIUS = 3;
/** Ticks after the carving starts at which the station shows each loc (the five recordings). */
const PYRE_TIMELINE = Object.freeze([
  [4, CARVED_LOG_SHAPED],
  [8, PYRE_BOAT],
  [12, PYRE_BOAT_BONES],
  [16, PYRE_LIT],
  [22, PYRE_LAUNCHED],
  [24, PYRE_READY],
  [26, PYRE_SINKING],
  [27, BOAT_STATION],
]);
/** Boat station face -> the peaceful spirit's tile, offset from the station (recorded, see above). */
const SPIRIT_OFFSET_BY_FACE = new Map([[0, [0, 1]], [1, [1, 2]]]);
const PEACEFUL_SPIRIT_SEQUENCE = "brut_ascending_spirit";
const FEROCIOUS_SPIRIT_SEQUENCE = "brut_angry_spirit_appear";

const CHEWED_BONES = 11338;
const MANGLED_BONES = 11337;
const TINDERBOX = 590;
const FEROCIOUS_SPIRIT_LIFETIME_TICKS = 300;
const PEACEFUL_SPIRIT_RARE_CHANCE = 256;
// Ours: no recording tries a second ship with the spirit alive.
const SPIRIT_ALIVE_MESSAGE = "You must defeat the ferocious barbarian spirit before you can build another pyre ship.";

/** Chewed-bones peaceful spirit table (Wiki). Amount bounds are inclusive. */
const PEACEFUL_SPIRIT_REWARDS = Object.freeze([
  { id: 100, weight: 8, amount: [2, 2] }, // Ranarr potion (unf), noted
  { id: 11473, weight: 4 }, // Anti-poison supermix(2)
  { id: 11507, weight: 4 }, // Antifire mix(1)
  { id: 11505, weight: 4 }, // Antifire mix(2)
  { id: 11477, weight: 4 }, // Fishing mix(2)
  { id: 11467, weight: 4 }, // Prayer mix(1)
  { id: 11465, weight: 4 }, // Prayer mix(2)
  { id: 11471, weight: 4 }, // Superattack mix(1)
  { id: 11469, weight: 4 }, // Superattack mix(2)
  { id: 11487, weight: 4 }, // Super str. mix(1)
  { id: 11485, weight: 4 }, // Super str. mix(2)
  { id: 11499, weight: 4 }, // Super def. mix(1)
  { id: 11497, weight: 4 }, // Super def. mix(2)
  { id: 560, weight: 18, amount: [8, 15] }, // Death runes
  { id: 565, weight: 10, amount: [4, 7] }, // Blood runes
  { id: 9145, weight: 6, amount: [5, 5] }, // Silver bolts
  { id: 892, weight: 6, amount: [10, 10] }, // Rune arrows
  { id: 9144, weight: 6, amount: [10, 10] }, // Runite bolts
  { id: 1602, weight: 8, amount: [2, 2] }, // Diamonds, noted
  { id: 9418, weight: 6, amount: [2, 2] }, // Mith grapple
  { id: 816, weight: 6, amount: [20, 20] }, // Adamant darts (p)
  { id: 867, weight: 6, amount: [20, 20] }, // Adamant knives
]);
const PEACEFUL_SPIRIT_REWARD_WEIGHT = PEACEFUL_SPIRIT_REWARDS.reduce((sum, row) => sum + row.weight, 0);

/** Stored 3× burials, keyed by the same log ids as PYRE_LOGS (Wiki: Chewed bones). */
const BURIAL_CHARGES = "barbarian-pyre:burial-charges";
const MAX_BURIAL_CHARGES = 200;
const BURIAL_BONUS_SCALE = 3;
const BURIAL_BONUS_MESSAGE = "You gain extra prayer experience as the ancestral barbarian spirits watch over you.";
const BURIAL_CHARGES_BY_LOG = new Map([
  [1511, 1], [2862, 1],
  [1521, 2], [1519, 2],
  [6333, 3], [10810, 3], [1517, 3],
  [6332, 4], [1515, 4], [32904, 4],
  [1513, 5], [32907, 5], [19669, 5], [32910, 5],
]);

/** Wiki Table/Pyre ships: logs -> { craft, firemaking, craftXp, firemakingXp }. */
const PYRE_LOGS = new Map([
  [1511, { craft: 11, firemaking: 11, craftXp: 10, firemakingXp: 40 }], // logs
  [2862, { craft: 11, firemaking: 11, craftXp: 10, firemakingXp: 40 }], // achey tree
  [1521, { craft: 25, firemaking: 25, craftXp: 15, firemakingXp: 60 }], // oak
  [1519, { craft: 40, firemaking: 40, craftXp: 22.5, firemakingXp: 90 }], // willow
  [6333, { craft: 45, firemaking: 45, craftXp: 26.2, firemakingXp: 105 }], // teak
  [10810, { craft: 52, firemaking: 52, craftXp: 31.2, firemakingXp: 125 }], // arctic pine
  [1517, { craft: 55, firemaking: 55, craftXp: 33.7, firemakingXp: 135 }], // maple
  [6332, { craft: 60, firemaking: 60, craftXp: 39.3, firemakingXp: 157.5 }], // mahogany
  [1515, { craft: 70, firemaking: 70, craftXp: 50.6, firemakingXp: 202.5 }], // yew
  [32904, { craft: 76, firemaking: 76, craftXp: 61.2, firemakingXp: 245 }], // camphor
  [1513, { craft: 85, firemaking: 85, craftXp: 75.9, firemakingXp: 303.8 }], // magic
  [32907, { craft: 90, firemaking: 90, craftXp: 80, firemakingXp: 320 }], // ironwood
  [19669, { craft: 95, firemaking: 95, craftXp: 87, firemakingXp: 350 }], // redwood (plain logs; 19672 is redwood pyre logs)
  [32910, { craft: 97, firemaking: 97, craftXp: 105, firemakingXp: 420 }], // rosewood
]);

const NON_FIREMAKING_BOWS = new Set([
  "twisted bow", "cursed goblin bow", "dark bow", "crystal bow", "ogre bow",
  "rain bow", "starter bow", "signed oak bow",
]);

let api;
let core;
/** Boat station tile key -> { player, logsId, bonesId, spiritTile, object, spirit }. */
const pyres = new Map();
/** Player -> the ferocious spirits holding up their next ship; each disappears after about three minutes. */
const spirits = new Map();

function itemName(itemId) {
  try {
    return String(core.ItemDefinition.forId(itemId)?.getName?.() ?? "");
  } catch {
    return "";
  }
}

function isAxe(itemId) {
  const name = itemName(itemId).toLowerCase();
  return name.endsWith("axe") && !name.includes("pickaxe") && !name.includes("battleaxe")
    && !name.includes("thrownaxe") && !name.includes("halberd");
}

function isBow(itemId) {
  const name = itemName(itemId).toLowerCase();
  return name.endsWith("bow") && !name.includes("crossbow") && !NON_FIREMAKING_BOWS.has(name);
}

// Match the carried axe to its Barbarian carving sequence, not the ordinary canoe animation.
function carvingSequence(axeId) {
  const name = core.CacheDefinitions.getObjNames().get(axeId);
  if (!name) return null;
  const axe = name === "trail_gilded_axe" ? "gilded_axe" : name;
  return core.CacheDefinitions.getSeqId("brut_human_canoeing_carve_" + axe);
}

// Do not let a later stage replace a new action or follow a player away from the site.
const CARVE_DELAYS = new Map([[CARVED_LOG, 0], [CARVED_LOG_SHAPED, 1], [PYRE_BOAT, 2]]);
function animateBuilder(use, stage) {
  const { player, site, axeId } = use;
  const lighting = stage === PYRE_BOAT_BONES;
  if (!lighting && !CARVE_DELAYS.has(stage)) return;
  if (!player.isRegistered() || player.getHitpoints() <= 0 || !near(site, player)
      || player.getAnimationGeneration() !== use.generation) return;
  const inventory = player.getInventory();
  if (lighting ? !hasLighter(inventory) : !inventory.contains(axeId)) return;
  const id = lighting ? core.CacheDefinitions.getSeqId("human_createfire") : use.carve;
  if (!Number.isInteger(id) || id < 0) return;
  const animation = new core.Animation(id);
  // Constructor arguments 1 and 2 select priority rather than sequence delay.
  animation.delay = CARVE_DELAYS.get(stage) ?? 0;
  player.performAnimation(animation);
  use.generation = player.getAnimationGeneration();
}

function carriedLog(inventory) {
  for (const [id] of PYRE_LOGS) {
    if (inventory.contains(id)) return id;
  }
  return null;
}

/** `multiplier` is content's chance rules on the helm ("drops:chance", a league's boosted drops). */
function rollPeacefulReward(random = Math.random, multiplier = 1) {
  if (Math.floor(random() * PEACEFUL_SPIRIT_RARE_CHANCE / multiplier) === 0) {
    return { id: 11335, amount: 1 }; // Dragon full helm, 1/256 pre-roll
  }

  let roll = Math.floor(random() * PEACEFUL_SPIRIT_REWARD_WEIGHT);
  for (const row of PEACEFUL_SPIRIT_REWARDS) {
    roll -= row.weight;
    if (roll < 0) {
      const [min, max] = row.amount ?? [1, 1];
      return { id: row.id, amount: min + Math.floor(random() * (max - min + 1)) };
    }
  }
  return { id: 11335, amount: 1 };
}

function burialCharges(player) {
  const value = player.getAttribute?.(BURIAL_CHARGES);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function firemakingFinished(player) {
  const request = { player, complete: false };
  api.emitCustomEvent("barbarian-training:firemaking-complete", request);
  return request.complete === true;
}

/** Chewed bones, after the firemaking lessons, add that log's burial charges up to 200. */
function addBurialCharges(player, logsId) {
  const grant = BURIAL_CHARGES_BY_LOG.get(logsId) ?? 0;
  if (grant <= 0 || !firemakingFinished(player)) return 0;
  const next = Math.min(MAX_BURIAL_CHARGES, burialCharges(player) + grant);
  player.setAttribute(BURIAL_CHARGES, next);
  return next;
}

/** "barbarian-pyre:burial-bonus": a hand burial or a bonecrusher crush spends one charge for 3× Prayer XP. */
function burialBonus(request) {
  if (!request?.player || burialCharges(request.player) <= 0) return;
  request.player.setAttribute(BURIAL_CHARGES, burialCharges(request.player) - 1);
  request.scale = BURIAL_BONUS_SCALE;
  request.player.sendMessage(BURIAL_BONUS_MESSAGE);
}

function rewardPeacefulSpirit(player, location, random = Math.random) {
  const rules = [];
  api.emitCustomEvent("drops:chance", { player, source: "Chewed bones", rules });
  const helm = rules.reduce((value, rule) => (rule.pattern.test("Dragon full helm") ? value * rule.multiplier : value), 1);
  const reward = rollPeacefulReward(random, helm);
  core.ItemOnGroundManager.registerNonGlobals(
    player,
    new core.Item(reward.id, reward.amount),
    location.clone(),
  );
  player.sendMessage(`A peaceful spirit leaves you ${itemName(reward.id)}.`);
  return reward;
}

function swap(object, id) {
  const next = new core.GameObject(id, object.getLocation().clone(), object.getType(), object.getFace(), object.getPrivateArea?.() ?? null);
  core.ObjectManager.register(next, true);
  return next;
}

function removeSpirit(use) {
  if (use.spirit?.isRegistered?.()) api.removeNpc(use.spirit);
  use.spirit = null;
}

function resetPyre(key, use) {
  if (pyres.get(key) !== use) return;
  removeSpirit(use);
  swap(use.object, BOAT_STATION);
  pyres.delete(key);
}

function disconnected({ player }) {
  for (const [key, use] of pyres) {
    if (use.player === player) resetPyre(key, use);
  }
  spirits.delete(player);
}

/** "player:died": the builder starts afresh, even if the spirit is still standing there. */
function died({ player }) {
  spirits.delete(player);
}

function spiritAlive(player) {
  return [...(spirits.get(player) ?? [])].some((npc) => npc.isRegistered() && !npc.isDyingFunction() && npc.getHitpoints() > 0);
}

function forgetSpirit(player, npc) {
  const owned = spirits.get(player);
  if (!owned) return;
  owned.delete(npc);
  if (owned.size === 0) spirits.delete(player);
}

function playSequence(npc, name) {
  const id = core.CacheDefinitions.getSeqId(name);
  if (Number.isInteger(id) && id >= 0) npc.performAnimation(new core.Animation(id));
}

function spawnSpirit(player, tile, npcId, sequence) {
  const npc = api.spawnNpc({
    id: npcId, x: tile.getX(), y: tile.getY(), z: tile.getZ(),
    // Keep the public-world encounter visible to nearby players, while owner suppresses the
    // ordinary world-spawn respawn path for this one-off plugin spawn.
    owner: player, wanderRadius: 0,
  });
  if (npc) playSequence(npc, sequence);
  return npc;
}

function spawnFerociousSpirit(player, tile) {
  if (!player.isRegistered?.()) return;
  const npc = spawnSpirit(player, tile, core.NpcIdentifiers.FEROCIOUS_BARBARIAN_SPIRIT, FEROCIOUS_SPIRIT_SEQUENCE);
  if (!npc) return;
  if (!spirits.has(player)) spirits.set(player, new Set());
  spirits.get(player).add(npc);
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(FEROCIOUS_SPIRIT_LIFETIME_TICKS); }
    execute() {
      if (npc.isRegistered?.()) api.removeNpc(npc);
      forgetSpirit(player, npc);
      this.stop();
    }
  })());
}

function near(object, player) {
  return object.isWithinInteractionDistance(player.getLocation());
}

/** The site's boat station: its tile key and the loc standing there (in use: `use` is set). */
function stationFor(site) {
  const at = site.getLocation();
  for (let dx = -STATION_SEARCH_RADIUS; dx <= STATION_SEARCH_RADIUS; dx++) {
    for (let dy = -STATION_SEARCH_RADIUS; dy <= STATION_SEARCH_RADIUS; dy++) {
      const tile = new core.Location(at.getX() + dx, at.getY() + dy, at.getZ());
      const key = `${tile.getX()},${tile.getY()},${tile.getZ()}`;
      if (pyres.has(key)) return { key, use: pyres.get(key) };
      const object = core.MapObjects.getObjectsAt(tile, null).find((o) => o.getId() === BOAT_STATION);
      if (object) return { key, object };
    }
  }
  return null;
}

/** The peaceful spirit's tile beside a station; the used site for a face no station has. */
function spiritTileFor(station, site) {
  const offset = SPIRIT_OFFSET_BY_FACE.get(station.getFace());
  if (!offset) return site.getLocation().clone();
  const at = station.getLocation();
  return new core.Location(at.getX() + offset[0], at.getY() + offset[1], at.getZ());
}

function carriedBones(inventory) {
  if (inventory.contains(CHEWED_BONES)) return CHEWED_BONES;
  return inventory.contains(MANGLED_BONES) ? MANGLED_BONES : null;
}

function hasLighter(inventory) {
  return inventory.getItems().some((item) => item && (item.getId() === TINDERBOX || isBow(item.getId())));
}

function construct(event) {
  const { player, object } = event;
  if (!player || !object || object.getId() !== PYRE_SITE) return false;
  return buildPyre(player, object, carriedLog(player.getInventory()));
}

/** Wiki: use logs on the pyre site to pick which logs the pyre is built from. */
function itemOnSite(event) {
  const { player, object, objectId, itemId } = event;
  if (!player || !object || objectId !== PYRE_SITE || !PYRE_LOGS.has(itemId)) return false;
  event.handled = true;
  return buildPyre(player, object, itemId);
}

function buildPyre(player, site, logsId) {
  if (!near(site, player)) return true;
  const station = stationFor(site);
  if (!station) return true;
  if (station.use) {
    player.sendMessage("There is already a pyre here.");
    return true;
  }
  if (spiritAlive(player)) {
    player.sendMessage(SPIRIT_ALIVE_MESSAGE);
    return true;
  }
  const inventory = player.getInventory();
  const axe = inventory.getItems().find(item => item && isAxe(item.getId()));
  if (!axe) {
    player.sendMessage("You need an axe to carve the pyre.");
    return true;
  }
  if (logsId == null || !inventory.contains(logsId)) {
    player.sendMessage("You need some logs to build the pyre.");
    return true;
  }
  const row = PYRE_LOGS.get(logsId);
  if (player.getSkillManager().getCurrentLevel(core.Skill.CRAFTING) < row.craft) {
    player.sendMessage(`You need a Crafting level of at least ${row.craft} to build that pyre.`);
    return true;
  }
  if (player.getSkillManager().getCurrentLevel(core.Skill.FIREMAKING) < row.firemaking) {
    player.sendMessage(`You need a Firemaking level of at least ${row.firemaking} to light that pyre.`);
    return true;
  }
  const bonesId = carriedBones(inventory);
  if (bonesId == null) {
    player.sendMessage("You need some chewed or mangled bones to put on the pyre.");
    return true;
  }
  if (!hasLighter(inventory)) {
    player.sendMessage("You need a tinderbox or a bow to light the pyre.");
    return true;
  }
  inventory.deleteNumber(logsId, 1);
  player.getSkillManager().addExperiences(core.Skill.CRAFTING, row.craftXp);
  const spiritTile = spiritTileFor(station.object, site);
  const use = {
    player, site, logsId, bonesId, spiritTile, object: swap(station.object, CARVED_LOG), spirit: null,
    axeId: axe.getId(), carve: carvingSequence(axe.getId()), generation: player.getAnimationGeneration(),
  };
  pyres.set(station.key, use);
  player.sendMessage("You place the logs on the pyre.");
  core.TaskManager.submit(pyreTimeline(station.key, use));
  animateBuilder(use, CARVED_LOG);
  return true;
}

/** The bones go on the boat; false when they are no longer carried (the pyre is abandoned). */
function loadBones(use) {
  const { player, bonesId } = use;
  if (!player.getInventory().contains(bonesId)) return false;
  player.getInventory().deleteNumber(bonesId, 1);
  player.sendMessage("You place the bones on the pyre.");
  api.emitCustomEvent("barbarian-pyre:built", { player, logsId: use.logsId, bonesId });
  return true;
}

/** The boat is lit: Firemaking experience, and the spirit is released on the same tick. */
function lightPyre(use) {
  const { player } = use;
  if (!hasLighter(player.getInventory())) return false;
  player.getSkillManager().addExperiences(core.Skill.FIREMAKING, PYRE_LOGS.get(use.logsId).firemakingXp);
  player.sendMessage("You light the pyre.");
  if (use.bonesId === CHEWED_BONES) {
    use.spirit = spawnSpirit(player, use.spiritTile, core.NpcIdentifiers.PEACEFUL_BARBARIAN_SPIRIT, PEACEFUL_SPIRIT_SEQUENCE);
    rewardPeacefulSpirit(player, use.spiritTile);
    addBurialCharges(player, use.logsId);
  } else {
    spawnFerociousSpirit(player, player.getLocation().clone());
  }
  // `barbarian-pyre:lit` { player, logsId } (a league's "Light a Barbarian Pyre Ship").
  api.emitCustomEvent("barbarian-pyre:lit", { player, logsId: use.logsId });
  return true;
}

/** Runs the station through PYRE_TIMELINE, one tick at a time, until it is empty again. */
function pyreTimeline(key, use) {
  return new (class extends core.Task {
    constructor() { super(1); this.ticks = 0; this.step = 0; }
    execute() {
      if (pyres.get(key) !== use) { this.stop(); return; }
      this.ticks++;
      while (this.step < PYRE_TIMELINE.length && PYRE_TIMELINE[this.step][0] <= this.ticks) {
        const id = PYRE_TIMELINE[this.step++][1];
        const abandoned = (id === PYRE_BOAT_BONES && !loadBones(use)) || (id === PYRE_LIT && !lightPyre(use));
        if (id === BOAT_STATION || abandoned) {
          resetPyre(key, use);
          this.stop();
          return;
        }
        if (id === PYRE_LAUNCHED) removeSpirit(use);
        use.object = swap(use.object, id);
        animateBuilder(use, id);
      }
    }
  })();
}

function attach(registry) {
  api = registry;
  core = registry.core;
  registry.onObjectInteraction("Pyre site", { Construct: construct });
  registry.onItemOnObject(itemOnSite, { noted: false });
  registry.onPlayerDisconnect(disconnected);
  registry.persistAttribute(BURIAL_CHARGES, 0);
  registry.onCustomEvent("barbarian-pyre:burial-bonus", burialBonus);
  registry.onCustomEvent("player:died", died);
}

module.exports = {
  name: "BarbarianPyres",
  description: "Barbarian funeral pyres by Otto's Grotto: carve a pyre ship, load bones, light it, with the elite clue and ferocious barbarian spirit.",
  members: true,
  register: attach,
  _test: {
    PYRE_SITE, BOAT_STATION, CARVED_LOG, CARVED_LOG_SHAPED, PYRE_BOAT, PYRE_BOAT_BONES, PYRE_LIT,
    PYRE_LAUNCHED, PYRE_READY, PYRE_SINKING, PYRE_TIMELINE, PYRE_LOGS,
    PEACEFUL_SPIRIT_REWARDS, PEACEFUL_SPIRIT_REWARD_WEIGHT,
    construct, itemOnSite, pyres, isAxe, isBow, spiritTileFor, rollPeacefulReward, rewardPeacefulSpirit,
    BURIAL_CHARGES, MAX_BURIAL_CHARGES, BURIAL_CHARGES_BY_LOG, addBurialCharges, burialBonus,
  },
};
