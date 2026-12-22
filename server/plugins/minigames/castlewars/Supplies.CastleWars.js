"use strict";

/**
 * Castle Wars supplies: instant table withdrawals, game-only potions and an unlimited rune pouch.
 */

const { boostSkill, restoreSkillToBaseWithFormula } = require("../../items/ConsumableEffects");

const TAKE_FIVE_CLICK = 2;
const POTION_AREA = "castle-wars";
const SPELLBOOK_PARAM = 336;
const LUNAR_SPELLBOOK_INDEX = 2;
const CASTLE_WARS_POUCH_PARAM = 2259;

let api;
let core;
let data;
let game;
let suppliedSpells;

function giveSupply(player, itemId, amount, message) {
  if (!game.requirePlaying(player)) return;
  if (itemId === data.RUNE_POUCH && player.getInventory().contains(itemId)) {
    player.sendMessage("You already have a Castle Wars rune pouch.");
    return;
  }
  const count = Math.min(amount, player.getInventory().getFreeSlots());
  if (count <= 0) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  player.getInventory().adds(itemId, itemId === data.RUNE_POUCH ? 1 : count);
  player.sendMessage(message);
}

function takeSupply(event) {
  const { player, object, clickType } = event;
  const supply = data.SUPPLY_TABLES[object.getId()];
  if (!supply || !game.inGameBounds(object.getLocation())) {
    return;
  }
  event.handled = true;
  if (!game.requirePlaying(player)) return;
  const [itemId, message] = supply;
  giveSupply(player, itemId, clickType === TAKE_FIVE_CLICK ? 5 : 1, message);
}

function giveStartingPouch({ player }) {
  giveSupply(player, data.RUNE_POUCH, 1, "Your rune pouch supplies unlimited combat runes during Castle Wars.");
}

function supplyRunes(event) {
  if (!game.isPlaying(event.player) || !event.player.getInventory().contains(data.RUNE_POUCH)) return;
  if (suppliedSpells.get(event.spellbook)?.has(event.spellId)) { event.bypass = true; return; }
  if (event.spellbook !== core.MagicSpellbook.LUNAR) return;
  // Existing spells use either their cache widget id or their spell-item id.
  const name = core.CacheDefinitions.getSpellName(event.spellId, event.spellId);
  const spell = name && core.CacheDefinitions.getSpellByName(name);
  const params = spell && core.CacheDefinitions.getItem(spell.itemId).params;
  if (params?.get(SPELLBOOK_PARAM) === LUNAR_SPELLBOOK_INDEX && params.get(CASTLE_WARS_POUCH_PARAM) === 1) event.bypass = true;
}

function inActiveArena(player) {
  return game.isPlaying(player) && player.getArea() === game.gameArea && game.inGameBounds(player.getLocation());
}

function noCombatExperience(event) {
  if (inActiveArena(event.player) && event.player.getAttribute(data.COMBAT_XP_DISABLED_ATTRIBUTE) === true
    && [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.RANGED, core.Skill.MAGIC, core.Skill.HITPOINTS].includes(event.skill)) {
    event.allow = false;
  }
  if (event.skill === core.Skill.MAGIC && game.isPlaying(event.player) && event.player.getInventory().contains(data.RUNE_POUCH)) {
    event.allow = false;
  }
}

function applyBrew(player) {
  const { Skill } = core;
  for (const skill of Skill.values()) {
    if (skill !== Skill.HITPOINTS) restoreSkillToBaseWithFormula(player, skill, 8, 0.25);
  }
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]) boostSkill(player, skill, 5, 0.15);
  boostSkill(player, Skill.RANGED, 4, 0.1);
  boostSkill(player, Skill.MAGIC, 1, 0.1);
  api.emitCustomEvent("potions:apply-stamina", { player });
}

function registerSupplyPotions() {
  for (const [copy, original] of data.AMMUNITION_ALIASES) core.ItemAliases.register(copy, original);
  api.emitCustomEvent("potions:register", { name: "Castlewars brew", chains: [data.BREW_DOSES], area: POTION_AREA, emptyItemId: null, effect: applyBrew });
}

function allowSupplyPotions(event) {
  if (event.area === POTION_AREA) event.inside = game.isPlaying(event.player);
}

/** Leave compatibility and projectile consumption to the ordinary dragon-ammunition path. */
function restrictCastleWarsAmmo(event) {
  if (!data.AMMUNITION_ALIASES.has(event.itemId) || inActiveArena(event.player)) return;
  event.allowed = false;
  if (!event.silent) event.player.sendMessage("You can only fire Castle Wars ammunition during a Castle Wars game.");
  event.player.getCombat().reset();
}

function checkCastleWarsAmmo(player, _amount, silent) {
  if (!core.Ammunition.firesFromAmmoSlot(player)) return null;
  const permission = { player, itemId: player.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getId(), silent, allowed: true };
  restrictCastleWarsAmmo(permission);
  return permission.allowed ? null : false;
}

function decrementCastleWarsAmmo() { return false; }

/** A tap is mounted on a wall: use the cardinal tile in front, rather than reaching diagonally. */
function routeToTap(event) {
  if (!game.inGameBounds(event.object.getLocation()) || event.definition?.getName() !== "Tap") return;
  const location = event.object.getLocation();
  const sides = [[-1, 0], [0, 1], [1, 0], [0, -1]];
  const candidates = sides.map(([dx, dy]) => new core.Location(location.getX() + dx, location.getY() + dy, location.getZ()))
    .filter((tile) => !core.RegionManager.blocked(tile, event.player.getPrivateArea()));
  candidates.sort((a, b) => Math.abs(a.getX() - event.sourceLocation.x) + Math.abs(a.getY() - event.sourceLocation.y)
    - Math.abs(b.getX() - event.sourceLocation.x) - Math.abs(b.getY() - event.sourceLocation.y));
  const tile = candidates[0];
  if (tile) event.destination = { x: tile.getX(), y: tile.getY(), z: tile.getZ() };
}

/** Shops stay shut in a game. */
function shopsInGame(event) {
  if (!game.isPlaying(event.player)) return;
  event.allow = false;
  if ("message" in event) event.message = "You can't open shops here.";
}

/** A shop left open in the waiting room closes as the game starts. */
function closeShop({ player }) {
  if (player.getStatus?.() === core.PlayerStatus.SHOPPING) player.getPacketSender().sendInterfaceRemoval();
}

module.exports = function attachCastleWarsSupplies(pluginApi, castleWars) {
  api = pluginApi;
  game = castleWars;
  core = api.core;
  data = castleWars.data;
  suppliedSpells = new Map();
  for (const spell of Object.values(core.CombatSpells)) {
    if (typeof spell?.spellId !== "function") continue;
    const book = spell.getSpellbook();
    if (!suppliedSpells.has(book)) suppliedSpells.set(book, new Set());
    suppliedSpells.get(book).add(spell.spellId());
  }
  api.onObjectInteraction(takeSupply);
  api.onObjectRoute(routeToTap);
  api.onSpellRuneBypass(supplyRunes);
  api.onCanGainExperience(noCombatExperience);
  api.registerRangedAmmoHandler({ checkAmmo: checkCastleWarsAmmo, decrementAmmo: decrementCastleWarsAmmo });
  api.onCustomEvent("ranged:ammo-permission", restrictCastleWarsAmmo);
  api.onServerStartup(registerSupplyPotions);
  api.onCustomEvent("castlewars:started-player", giveStartingPouch);
  api.onCustomEvent("potions:area", allowSupplyPotions);
  api.onCustomEvent("castlewars:started-player", closeShop);
  api.onCanShop(shopsInGame);
  api.onCustomEvent("custom-shops:can-open", shopsInGame);
};
