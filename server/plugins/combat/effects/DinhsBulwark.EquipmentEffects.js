/**
 * Dinh's bulwark's two styles (docs/dinhs-bulwark.md; https://oldschool.runescape.wiki/w/Dinh%27s_bulwark).
 * Pummel adds strength bonus from the wearer's defence bonuses. Block can't attack and takes 20% less damage
 * from what monsters hit with, from the eighth tick after the bulwark is put on. Going from Block to Pummel
 * holds the wearer's next attack back 8 ticks, whatever they wield by then. No combat spell can be cast with
 * it in either style, and a cannon's owner on Block keeps it from firing.
 */
const BLOCKED_SHARE = 0.8;
const SWITCH_TICKS = 8;
/** The Wiki's formula: a twelfth of what the stab, slash, crush and ranged defences have over 800, less 38. */
const DEFENCE_OVER = 800;
const DEFENCE_SHARE = 12;
const STRENGTH_LESS = 38;
/** The Wiki quotes this one without a full stop. */
const NO_SPELLS = "Your bulwark gets in the way";
const NO_CANNON = "Your bulwark shuns your cowardliness; stopping your cannon from firing.";

let api = null;

/** The players with a bulwark on, and the tick each put it on. */
const wornSince = new WeakMap();

function bind(pluginApi) {
  api = pluginApi;
}

/** `core`: for a caller that also runs where this plugin is switched off. */
function wearsBulwark(player, core = api.core) {
  const { Equipment, WeaponInterfaces } = core;
  const weapon = player.getEquipment().getItems()[Equipment.WEAPON_SLOT];
  return weapon?.getId() > 0 && weapon.getDefinition().getWeaponInterface() === WeaponInterfaces.BULWARK;
}

/** Whether `player` has a bulwark on in this style ("BULWARK_PUMMEL", "BULWARK_BLOCK"). */
function inStyle(player, style) {
  return wearsBulwark(player) && player.getFightType() === api.core.FightType[style];
}

/** Logging in with it on is not switching to it. */
function loggedIn({ player }) {
  if (wearsBulwark(player)) wornSince.set(player, -Infinity);
}

function equipmentChanged({ player }) {
  if (!wearsBulwark(player)) wornSince.delete(player);
  else if (!wornSince.has(player)) wornSince.set(player, api.core.World.getProcessCycle());
}

/** Ours: rounded down, as the Wiki's damage calculator does. */
function pummelStrength(entity, strengthBonus) {
  if (!entity.isPlayer() || !inStyle(entity.getAsPlayer(), "BULWARK_PUMMEL")) return strengthBonus;
  const { BonusManager } = api.core;
  const defence = entity.getAsPlayer().getBonusManager().getDefenceBonus();
  const total = defence[BonusManager.DEFENCE_STAB] + defence[BonusManager.DEFENCE_SLASH]
    + defence[BonusManager.DEFENCE_CRUSH] + defence[BonusManager.DEFENCE_RANGE];
  return strengthBonus + Math.max(0, Math.trunc((total - DEFENCE_OVER) / DEFENCE_SHARE) - STRENGTH_LESS);
}

function blockDamage(entity, hitDamage, { attacker } = {}) {
  if (!entity.isPlayer() || attacker?.isPlayer()) return;
  const player = entity.getAsPlayer();
  if (!inStyle(player, "BULWARK_BLOCK")) return;
  const since = wornSince.get(player) ?? -Infinity;
  if (api.core.World.getProcessCycle() - since < SWITCH_TICKS) return;
  hitDamage.multiplyDamage(BLOCKED_SHARE);
}

/** Only an attack of the wearer's own has a method: Retribution, a cannon and the like ask without one. */
function refuseAttack(event) {
  const { attacker, method } = event;
  if (!method || !attacker.isPlayer()) return;
  const player = attacker.getAsPlayer();
  if (!wearsBulwark(player)) return;
  if (method.type() === api.core.CombatType.MAGIC) {
    event.allow = false;
    event.message = NO_SPELLS;
  } else if (inStyle(player, "BULWARK_BLOCK")) {
    event.allow = false;
  }
}

function styleChanged({ player, from, to }) {
  const { FightType } = api.core;
  if (from === FightType.BULWARK_BLOCK && to === FightType.BULWARK_PUMMEL) {
    player.getCombat().extendAttackDelay(SWITCH_TICKS);
  }
}

/** The barrel goes on turning; the line is the filtered kind. */
function holdCannon(event) {
  if (!inStyle(event.player, "BULWARK_BLOCK")) return;
  event.allow = false;
  event.player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, NO_CANNON);
}

module.exports = function registerDinhsBulwarkEffects(pluginApi) {
  bind(pluginApi);
  pluginApi.onPlayerLogin(loggedIn);
  pluginApi.onCustomEvent("equipment:changed", equipmentChanged);
  pluginApi.onCustomEvent("combat:style-changed", styleChanged);
  pluginApi.onCustomEvent("dwarf-cannon:before-shot", holdCannon);
  pluginApi.registerMeleeStrengthBonusModifier(pummelStrength);
  pluginApi.registerIncomingDamageModifier(blockDamage, { reducesRoll: true });
  pluginApi.onCanAttack(refuseAttack);
};

module.exports.wearsBulwark = wearsBulwark;
