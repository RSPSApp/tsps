/**
 * Crystal armour (https://oldschool.runescape.wiki/w/Crystal_equipment#Crystal_armour).
 *
 * Each charged piece boosts the crystal bow and bow of Faerdhinen: helm
 * +5% accuracy / +2.5% damage, body +15% / +7.5%, legs +10% / +5% (30% / 15%
 * for the full set). Pieces start at 2,500 charges, lose one per successful
 * hit received and turn inactive at zero, losing their bonus; an inactive
 * piece can still be worn. Crystal shards add 100 charges each up to 20,000
 * (CrystalShards.js). A worn elven or celestial signet gives each piece a 10%
 * chance to keep its charge.
 *
 * Every Elven Clan colour (CrystalRecolour.plugin.js) and the Deadman pieces
 * behave as the base piece. Pieces are sung at a singing bowl
 * (CrystalSinging.plugin.js), and Revert returns the seeds while forfeiting
 * the loaded charges and the colour.
 *
 * Crystal blessing (https://oldschool.runescape.wiki/w/Crystal_blessing), worn in the ammunition
 * slot, for a Demonic Pacts character (EchoItems.js): the armour's accuracy and damage bonus also
 * applies to every melee attack (unarmed too) and to powered staves' built-in spells, and each
 * active piece worn adds +20 magic attack and +2% magic damage to the worn bonuses. It is a bonus
 * provider, so Tumeken's shadow, whose provider registers after this one, multiplies them (Wiki:
 * Demonic Pacts League/Echo bosses and echo equipment). A Raging Echoes character's blessing works with
 * melee only (the old version): no powered staves and no magic bonuses.
 */
const BankCharges = require("./BankCharges");
const { promptShards, chargesWith, CHARGES_PER_SHARD } = require("./CrystalShards");
const { isPoweredStaffSpell } = require("./PoweredStaff");
const { inDemonicPacts, inRagingEchoes } = require("./EchoItems");

const START_CHARGES = 2500;
const MAX_CHARGES = 20000;
const CHARGES_META_KEY = "crystal-armour";
const SIGNET_SAVE_CHANCE = 0.10;
const BLESSING_MAGIC_ATTACK = 20;
const BLESSING_MAGIC_DAMAGE = 2;
const MAGIC_ATTACK = 3; // BonusManager.ATTACK_MAGIC
const MAGIC_DAMAGE = 12; // BonusManager.MAGIC_STRENGTH among the "other" bonuses
/** The full set of active pieces in the equipment effects panel (enum 3047). */
const SET_TEXT = 24;
/** Colours with their own ids: every Elven Clan but Meilyr, whose colour is the base piece's, and Deadman. */
const COLOURS = ["hefin", "ithell", "iorwerth", "trahaearn", "cadarn", "crwys", "amlodd", "deadman"];

const PIECES = [
  { slotName: "HEAD", itemName: "Crystal helm", gameval: "crystal_helmet", accuracy: 0.05, damage: 0.025, label: "crystal helm", seeds: 1 },
  { slotName: "BODY", itemName: "Crystal body", gameval: "crystal_chestplate", accuracy: 0.15, damage: 0.075, label: "crystal body", seeds: 3 },
  { slotName: "LEG", itemName: "Crystal legs", gameval: "crystal_platelegs", accuracy: 0.10, damage: 0.05, label: "crystal legs", seeds: 2 },
];

let core = null;
let pluginApi = null;
let inactiveByActive = new Map();
let activeByInactive = new Map();
let activeIds = new Set();
let pieceByItemId = new Map();
let crystalWeaponIds = new Set();
let signetIds = new Set();

function charges(item) {
  const saved = Number(item.getMetaValue?.(CHARGES_META_KEY)?.charges);
  if (Number.isFinite(saved)) {
    return Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved)));
  }
  return activeIds.has(item?.getId?.()) ? START_CHARGES : 0;
}

function refresh(player) {
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

function useCharge(player, item) {
  const left = charges(item) - 1;
  if (left > 0) {
    item.setMetaValue(CHARGES_META_KEY, { charges: left });
    return;
  }
  item.setId(inactiveByActive.get(item.getId()));
  item.setMetaValue(CHARGES_META_KEY, undefined);
  refresh(player);
  player.sendMessage("Your crystal armour has run out of charges.");
}

function wornPieces(player) {
  const items = player.getEquipment().getItems();
  const worn = [];
  for (const piece of PIECES) {
    const slot = core.Equipment[`${piece.slotName}_SLOT`];
    const item = items[slot];
    if (item && activeIds.has(item.getId())) {
      worn.push({ piece, item });
    }
  }
  return worn;
}

function wieldingCrystalWeapon(player) {
  const weaponId = Number(player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId?.() ?? -1);
  return crystalWeaponIds.has(weaponId);
}

function wearingSignet(player) {
  const ring = player.getEquipment().getItems()[core.Equipment.RING_SLOT];
  return signetIds.has(Number(ring?.getId?.() ?? -1));
}

/** The blessing worn by a Demonic Pacts character, or, with `melee`, a Raging Echoes one too. */
function wearsBlessing(player, melee = false) {
  const ammo = player.getEquipment().getItems()[core.Equipment.AMMUNITION_SLOT];
  if (Number(ammo?.getId?.() ?? -1) !== core.ItemIdentifiers.CRYSTAL_BLESSING || !pluginApi) return false;
  return inDemonicPacts(pluginApi, player) || (melee && inRagingEchoes(pluginApi, player));
}

/** The attack's spell: the one being cast, or the one about to be (a powered staff's built-in spell). */
function attackSpell(player) {
  const combat = player.getCombat?.();
  return combat?.getCastSpell?.() ?? combat?.getSelectedSpell?.() ?? null;
}

/** The worn pieces' bonus for an attack of this style: "ranged" (the default), "melee" or "magic". */
function bonus(player, style = "ranged") {
  const applies = style === "ranged" ? wieldingCrystalWeapon(player)
    : style === "melee" ? wearsBlessing(player, true)
      : style === "magic" ? wearsBlessing(player) && isPoweredStaffSpell(attackSpell(player))
        : false;
  if (!applies) {
    return { accuracy: 0, damage: 0 };
  }
  let accuracy = 0;
  let damage = 0;
  for (const { piece } of wornPieces(player)) {
    accuracy += piece.accuracy;
    damage += piece.damage;
  }
  return { accuracy, damage };
}

function applyCrystalAccuracy(entity, value, style = "ranged") {
  if (!entity?.isPlayer?.()) {
    return value;
  }
  const { accuracy } = bonus(entity.getAsPlayer(), style);
  return accuracy > 0 ? value * (1 + accuracy) : value;
}

function applyCrystalDamage(entity, baseHit, style = "ranged") {
  if (!entity?.isPlayer?.()) {
    return baseHit;
  }
  const { damage } = bonus(entity.getAsPlayer(), style);
  return damage > 0 ? baseHit * (1 + damage) : baseHit;
}

const blessedMeleeAccuracy = (entity, value) => applyCrystalAccuracy(entity, value, "melee");
const blessedMeleeDamage = (entity, baseHit) => applyCrystalDamage(entity, baseHit, "melee");
const blessedMagicAccuracy = (entity, value) => applyCrystalAccuracy(entity, value, "magic");
const blessedMagicDamage = (entity, baseHit) => applyCrystalDamage(entity, baseHit, "magic");

/** With the crystal blessing: +20 magic attack and +2% magic damage a worn active piece. */
function blessingBonuses({ player, bonuses }) {
  if (!player || !wearsBlessing(player)) return;
  const pieces = wornPieces(player).length;
  if (!pieces) return;
  bonuses[MAGIC_ATTACK] += BLESSING_MAGIC_ATTACK * pieces;
  bonuses[MAGIC_DAMAGE] += BLESSING_MAGIC_DAMAGE * pieces;
}

function addSetText(request) {
  const player = request?.player;
  if (core && player?.getEquipment && wornPieces(player).length === PIECES.length) request.setTexts?.push(SET_TEXT);
}

/** One charge per piece for each successful hit received; the signet's 10% is rolled per piece (ours). */
function onIncomingDamage(entity, hitDamage, random = Math.random) {
  if (!entity?.isPlayer?.() || !(hitDamage?.getDamage?.() > 0)) {
    return;
  }
  const player = entity.getAsPlayer();
  const signet = wearingSignet(player);
  for (const { item } of wornPieces(player)) {
    if (signet && random() < SIGNET_SAVE_CHANCE) continue;
    useCharge(player, item);
  }
}

function chargesLabel(piece, item) {
  return `Your ${piece.label} has ${charges(item).toLocaleString("en-US")} charges remaining.`;
}

function checkCharges({ player, item }) {
  const piece = pieceByItemId.get(item?.getId?.());
  if (piece) {
    player.sendMessage(chargesLabel(piece, item));
  }
}

/** Asks how many shards to add; an inactive piece comes back in its own colour. */
function addShardCharges(event) {
  const { player } = event;
  const piece = [event.usedItem, event.usedWithItem].find((candidate) => {
    const id = candidate?.getId?.();
    return activeIds.has(id) || activeByInactive.has(id);
  });
  if (!piece) {
    return;
  }
  const shardId = core.ItemIdentifiers.CRYSTAL_SHARD;
  event.handled = true;
  if (player.getInventory().getAmount(shardId) <= 0) {
    return;
  }
  const left = charges(piece);
  if (left >= MAX_CHARGES) {
    player.sendMessage("Your crystal armour cannot hold any more charges.");
    return;
  }
  promptShards(player, piece, charges, shardId, (count) => {
    const now = charges(piece);
    if (activeByInactive.has(piece.getId())) {
      piece.setId(activeByInactive.get(piece.getId()));
    }
    piece.setMetaValue(CHARGES_META_KEY, { charges: chargesWith(now, count) });
    refresh(player);
  });
}

/** Revert: returns the crystal armour seeds but forfeits the loaded charges and any colour. */
function dismantle(event) {
  const { player, item } = event;
  const piece = pieceByItemId.get(item?.getId?.());
  if (!piece) {
    return;
  }
  const inventory = player.getInventory();
  const worn = event.interfaceId === core.Equipment.INVENTORY_INTERFACE_ID;
  if (inventory.getFreeSlots() + (worn ? 0 : 1) < piece.seeds) {
    player.sendMessage("You need more inventory space to revert the crystal armour.");
    return;
  }
  let slot = event.slot;
  if (worn) {
    if (!core.EquipPacketListener.unequip(player, event.slot)) {
      return;
    }
    slot = inventory.getItems().indexOf(item);
  }
  item.setMetaValue(CHARGES_META_KEY, undefined);
  inventory.deleteItem(item, slot);
  inventory.adds(core.ItemIdentifiers.CRYSTAL_ARMOUR_SEED, piece.seeds);
  refresh(player);
  player.sendMessage(`You revert the ${piece.label} to ${piece.seeds === 1 ? "a crystal armour seed" : `${piece.seeds} crystal armour seeds`}.`);
}

/** Every colour's active and inactive id of the piece: [active, inactive] pairs. */
function idPairs(piece) {
  const obj = (name) => core.CacheDefinitions.getObjId(name);
  const pairs = [[obj(piece.gameval), obj(`${piece.gameval}_inactive`)]];
  for (const colour of COLOURS) {
    pairs.push([obj(`${piece.gameval}_${colour}`), obj(`${piece.gameval}_inactive_${colour}`)]);
  }
  return pairs.filter(([active, inactive]) => active != null && inactive != null);
}

function attach(api) {
  pluginApi = api;
  core = api.core;
  const { CRYSTAL_BOW_ALL_WEAPON_IDS, BOW_OF_FAERDHINEN_IDS, isChargedCrystalBow } = require("../../src/main/typescript/elvarg/game/content/combat/ranged/CrystalBow");
  inactiveByActive = new Map();
  activeByInactive = new Map();
  pieceByItemId = new Map();
  for (const piece of PIECES) {
    for (const [active, inactive] of idPairs(piece)) {
      inactiveByActive.set(active, inactive);
      activeByInactive.set(inactive, active);
      pieceByItemId.set(active, piece);
      pieceByItemId.set(inactive, piece);
    }
  }
  activeIds = new Set(inactiveByActive.keys());
  crystalWeaponIds = new Set(BOW_OF_FAERDHINEN_IDS);
  for (const id of CRYSTAL_BOW_ALL_WEAPON_IDS) {
    if (isChargedCrystalBow(id)) {
      crystalWeaponIds.add(id);
    }
  }
  const { ELVEN_SIGNET, CELESTIAL_SIGNET, CELESTIAL_SIGNET_UNCHARGED_ } = core.ItemIdentifiers;
  signetIds = new Set([ELVEN_SIGNET, CELESTIAL_SIGNET, CELESTIAL_SIGNET_UNCHARGED_].filter((id) => id != null));
}

/**
 * A PvP death (Wiki, Crystal equipment: "Upon death in the Wilderness, the killer will receive
 * the seed form of the crystal equipment"): an unprotected piece reverts to its seeds as death
 * loot for the killer instead of being kept. A protected piece (event.kept) stays with the victim,
 * and a death that drops nothing (event.shouldDropItems false) leaves the piece alone. Preset
 * pieces never revert: they are lost on death for nobody's gain.
 *
 * The worn item itself becomes the seeds (charges and colour forfeited, as Revert does) and the
 * drop stays unhandled but eligible, so the seeds flow through the normal loot path — including
 * a killer's loot key — instead of bypassing it as extra drops would.
 */
function deathSeeds(event) {
  const item = event.item;
  const piece = pieceByItemId.get(item?.getId?.());
  if (!piece || event.kept || event.shouldDropItems === false) return;
  if (item.isLostOnDeath?.() === true || item.isPresetItem?.() === true) return;
  if (!core.PlayerDeathTask.isPvpDeath(event.player, event.killer)) return;
  item.setId(core.ItemIdentifiers.CRYSTAL_ARMOUR_SEED);
  item.setAmount(piece.seeds);
  item.setMetaValue?.(CHARGES_META_KEY, undefined);
  event.dropEligible = true;
}

/** `items:lost-to-pvp-killer` { item, wildernessLevel, lost }: an unprotected crystal piece is lost to the killer as seeds (preset pieces never are). */
function answerLostToPvpKiller(query) {
  const item = query?.item;
  if (!item || item.isLostOnDeath?.() === true || item.isPresetItem?.() === true) return;
  if (pieceByItemId.has(item.getId())) query.lost = true;
}

/** Every piece and colour shares one amount. */
const BANK_CHARGES = {
  group: 4337, attribute: "bank-charges:crystal-armour", max: MAX_CHARGES, step: CHARGES_PER_SHARD, materials: [["CRYSTAL_SHARD", 1]],
  read: charges, write: (item, count) => item.setMetaValue(CHARGES_META_KEY, { charges: count }),
};

module.exports = {
  name: "CrystalArmour",
  description: "Crystal armour in every colour: boosts crystal bow and Faerdhinen accuracy and damage (melee and powered staves too with the crystal blessing), loses charges when hit, takes shards and reverts to seeds.",
  members: true,
  register(api) {
    attach(api);
    api.registerRangedAttackAccuracyModifier(applyCrystalAccuracy);
    api.registerRangedHitModifier(applyCrystalDamage);
    api.registerMeleeAttackAccuracyModifier(blessedMeleeAccuracy);
    api.registerMeleeHitModifier(blessedMeleeDamage);
    api.registerMagicAttackAccuracyModifier(blessedMagicAccuracy);
    api.registerMagicHitModifier(blessedMagicDamage);
    api.registerBonusProvider({ apply: blessingBonuses });
    api.onCustomEvent("equipment:effects", addSetText);
    BankCharges.register(api, BANK_CHARGES);
    api.registerIncomingDamageModifier((entity, hitDamage) => onIncomingDamage(entity, hitDamage));
    api.onPlayerDeathItemDrop(deathSeeds);
    api.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);
    for (const piece of PIECES) {
      api.onItemAction(piece.itemName, { Check: checkCharges, Revert: dismantle });
      api.onItemAction(`${piece.itemName} (inactive)`, { Revert: dismantle });
      api.onItemOnItem("Crystal shard", piece.itemName, addShardCharges, { noted: false });
      api.onItemOnItem("Crystal shard", `${piece.itemName} (inactive)`, addShardCharges, { noted: false });
    }
  },
  _test: {
    addSetText, bonus, charges, useCharge, applyCrystalAccuracy, applyCrystalDamage, onIncomingDamage,
    PIECES, START_CHARGES, MAX_CHARGES, addShardCharges, dismantle, checkCharges,
    wearsBlessing, blessedMeleeAccuracy, blessedMeleeDamage, blessedMagicAccuracy, blessedMagicDamage, blessingBonuses,
    pieceOf: (id) => pieceByItemId.get(id), inactiveOf: (id) => inactiveByActive.get(id), activeOf: (id) => activeByInactive.get(id),
    deathSeeds, answerLostToPvpKiller,
  },
};
