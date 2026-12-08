"use strict";

/**
 * Barbarian funeral pyres (Wiki: Funeral pyre (Barbarian); Barbarian Training "Pyre ships").
 *
 * The cache places the "Pyre site" (25286) around the lake by Otto's Grotto. Its Construct
 * option carves the site; the state locs are 25263/25264 (carved log), 25265 (pyre boat),
 * 25266 (pyre boat with bones), 25267 (lit) and 25293 (floating). The Wiki's sequence is:
 * an axe and logs build the ship, bones go on it, then a tinderbox or bow lights it. Magic
 * logs need 85 Crafting and 85 Firemaking (75.9 Crafting, 303.8 Firemaking experience).
 *
 * Bones placed on a pyre boat announce "barbarian-pyre:built" { player, logsId, bonesId }: the
 * diary credits chewed bones on magic logs, Barbarian Training any chewed-bones ship. Mangled bones
 * spawn a ferocious barbarian spirit after the pyre begins to float (Wiki: Elite pyre clue and
 * Ferocious barbarian spirit); it expires after roughly 3 minutes.
 * Chewed bones also roll the peaceful spirit's item reward.
 * After Barbarian Training's firemaking is finished (Otto has been told), chewed bones store
 * 3× Prayer experience for the next burials. The count follows the logs: 1, 2, 3, 4, then 5,
 * and it stacks up to 200 (Wiki: Chewed bones). Mangled bones store nothing. Altars do not
 * spend a charge; burying and the bonecrusher do. Giant bones, bull bones, and Hopespear's
 * bones never come through that burial.
 */

const PYRE_SITE = 25286;
const CARVED_LOG = 25264;
const PYRE_BOAT = 25265;
const PYRE_BOAT_BONES = 25266;
const PYRE_LIT = 25267;
const PYRE_FLOATING = 25293;

const CHEWED_BONES = 11338;
const MANGLED_BONES = 11337;
const TINDERBOX = 590;
const FEROCIOUS_SPIRIT_LIFETIME_TICKS = 300;
const PEACEFUL_SPIRIT_RARE_CHANCE = 256;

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
/** Tile key -> { player, logsId, bonesId, object }. */
const pyres = new Map();
/** One-off pyre spirits disappear after about three minutes. */
const spirits = new Map();

const tileKey = (object) => `${object.getLocation().getX()},${object.getLocation().getY()},${object.getLocation().getZ()}`;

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

function hasAxe(inventory) {
  return inventory.getItems().some((item) => item && isAxe(item.getId()));
}

function carriedLog(inventory) {
  for (const [id] of PYRE_LOGS) {
    if (inventory.contains(id)) return id;
  }
  return null;
}

function rollPeacefulReward(random = Math.random) {
  if (Math.floor(random() * PEACEFUL_SPIRIT_RARE_CHANCE) === 0) {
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

function rewardPeacefulSpirit(player, object, random = Math.random) {
  const reward = rollPeacefulReward(random);
  core.ItemOnGroundManager.registerNonGlobals(
    player,
    new core.Item(reward.id, reward.amount),
    object.getLocation().clone(),
  );
  player.sendMessage(`A peaceful spirit leaves you ${itemName(reward.id)}.`);
  return reward;
}

function swap(object, id) {
  const next = new core.GameObject(id, object.getLocation().clone(), object.getType(), object.getFace(), object.getPrivateArea?.() ?? null);
  core.ObjectManager.register(next, true);
  return next;
}

function resetPyre(key, use) {
  if (pyres.get(key) !== use) return;
  swap(use.object, PYRE_SITE);
  pyres.delete(key);
}

function disconnected({ player }) {
  for (const [key, use] of pyres) {
    if (use.player === player) resetPyre(key, use);
  }
}

function forgetSpirit(player, npc) {
  const owned = spirits.get(player);
  if (!owned) return;
  owned.delete(npc);
  if (owned.size === 0) spirits.delete(player);
}

function spawnFerociousSpirit(player, object) {
  if (!player.isRegistered?.()) return;
  const npc = api.spawnNpc({
    id: core.NpcIdentifiers.FEROCIOUS_BARBARIAN_SPIRIT,
    x: object.getLocation().getX(), y: object.getLocation().getY(), z: object.getLocation().getZ(),
    // Keep the public-world encounter visible to nearby players, while owner suppresses the
    // ordinary world-spawn respawn path for this one-off plugin spawn.
    owner: player, wanderRadius: 0,
  });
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

function buildPyre(player, object, logsId) {
  if (!near(object, player)) return true;
  const key = tileKey(object);
  if (pyres.has(key)) {
    player.sendMessage("There is already a pyre here.");
    return true;
  }
  const inventory = player.getInventory();
  if (!hasAxe(inventory)) {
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
  inventory.deleteNumber(logsId, 1);
  player.getSkillManager().addExperiences(core.Skill.CRAFTING, row.craftXp);
  const next = swap(object, PYRE_BOAT);
  pyres.set(key, { player, logsId, bonesId: null, object: next });
  player.sendMessage("You place the logs on the pyre.");
  return true;
}

function itemOnPyre(event) {
  const { player, objectId, itemId } = event;
  const object = event.object;
  if (!object || !player) return false;
  const use = pyres.get(tileKey(object));
  if (!use) return false;
  if (use.player !== player) {
    player.sendMessage("This pyre belongs to someone else.");
    event.handled = true;
    return true;
  }
  if (!near(object, player)) return false;

  if (objectId === PYRE_BOAT) {
    if (itemId !== CHEWED_BONES && itemId !== MANGLED_BONES) return false;
    if (player.getSkillManager().getCurrentLevel(core.Skill.FIREMAKING) < PYRE_LOGS.get(use.logsId).firemaking) {
      player.sendMessage(`You need a Firemaking level of at least ${PYRE_LOGS.get(use.logsId).firemaking} to light that pyre.`);
      event.handled = true;
      return true;
    }
    player.getInventory().deleteNumber(itemId, 1);
    use.bonesId = itemId;
    use.object = swap(object, PYRE_BOAT_BONES);
    player.sendMessage("You place the bones on the pyre.");
    api.emitCustomEvent("barbarian-pyre:built", { player, logsId: use.logsId, bonesId: itemId });
    event.handled = true;
    return true;
  }

  if (objectId === PYRE_BOAT_BONES) {
    if (itemId !== TINDERBOX && !isBow(itemId)) return false;
    if (player.getSkillManager().getCurrentLevel(core.Skill.FIREMAKING) < PYRE_LOGS.get(use.logsId).firemaking) {
      player.sendMessage(`You need a Firemaking level of at least ${PYRE_LOGS.get(use.logsId).firemaking} to light that pyre.`);
      event.handled = true;
      return true;
    }
    const row = PYRE_LOGS.get(use.logsId);
    player.getSkillManager().addExperiences(core.Skill.FIREMAKING, row.firemakingXp);
    use.object = swap(object, PYRE_LIT);
    player.sendMessage("You light the pyre.");
    if (use.bonesId === CHEWED_BONES) {
      rewardPeacefulSpirit(player, use.object);
      addBurialCharges(player, use.logsId);
    }
    // `barbarian-pyre:lit` { player, logsId } (a league's "Light a Barbarian Pyre Ship").
    api.emitCustomEvent("barbarian-pyre:lit", { player, logsId: use.logsId });
    event.handled = true;
    core.TaskManager.submit(new (class extends core.Task {
      constructor() { super(6); this.floating = false; }
      execute() {
        const key = tileKey(object);
        if (pyres.get(key) !== use) {
          this.stop();
        } else if (!this.floating) {
          use.object = swap(use.object, PYRE_FLOATING);
          this.floating = true;
          if (use.bonesId === MANGLED_BONES) spawnFerociousSpirit(use.player, use.object);
        } else {
          resetPyre(key, use);
          this.stop();
        }
      }
    })());
    return true;
  }

  return false;
}

function attach(registry) {
  api = registry;
  core = registry.core;
  registry.onObjectInteraction("Pyre site", { Construct: construct });
  registry.onItemOnObject(itemOnSite, { noted: false });
  registry.onItemOnObject(itemOnPyre, { noted: false });
  registry.onPlayerDisconnect(disconnected);
  registry.persistAttribute(BURIAL_CHARGES, 0);
  registry.onCustomEvent("barbarian-pyre:burial-bonus", burialBonus);
}

module.exports = {
  name: "BarbarianPyres",
  description: "Barbarian funeral pyres by Otto's Grotto: carve a pyre ship, load bones, light it, with the elite clue and ferocious barbarian spirit.",
  members: true,
  register: attach,
  _test: {
    PYRE_SITE, PYRE_BOAT, PYRE_BOAT_BONES, PYRE_LIT, PYRE_LOGS,
    PEACEFUL_SPIRIT_REWARDS, PEACEFUL_SPIRIT_REWARD_WEIGHT,
    construct, itemOnSite, itemOnPyre, pyres, isAxe, isBow, rollPeacefulReward, rewardPeacefulSpirit,
    BURIAL_CHARGES, MAX_BURIAL_CHARGES, BURIAL_CHARGES_BY_LOG, addBurialCharges, burialBonus,
  },
};
