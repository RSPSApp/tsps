/**
 * Dinh's bulwark's two styles (docs/dinhs-bulwark.md; https://oldschool.runescape.wiki/w/Dinh%27s_bulwark).
 * Pummel adds strength bonus from the wearer's defence bonuses. Block can't attack and takes 20% less damage
 * from monsters, from the eighth tick after the bulwark is put on. Going from Block to Pummel or to
 * another weapon holds the next attack back 8 ticks. No combat spell can be cast with it in either style, and
 * a cannon's owner on Block keeps it from firing.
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
/** The style last chosen for each kind of weapon (FightType.COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE): { category: style }. */
const STYLES_ATTRIBUTE = "combat:style-by-category";

let api = null;

/** The blazing bulwark's glow, as it is put on and, in spotanim slot 1, with Shield Bash (league_4_dinhs_bulwark_glow_idle). */
const BLAZING_GRAPHIC = 2623;

/** The players with a bulwark on, and the tick each put it on. */
const wornSince = new WeakMap();
/** The hits Block has been asked about as they were worked out, not to be cut again as they land. */
const asked = new WeakSet();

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

function isBlazing(itemId) {
  const { DINHS_BLAZING_BULWARK, DINHS_BLAZING_BULWARK_3 } = api.core.ItemIdentifiers;
  return itemId === DINHS_BLAZING_BULWARK || itemId === DINHS_BLAZING_BULWARK_3;
}

/** With Shield Bash: beside the graphic that a hit puts in slot 0. */
function glowWithSpecial(player) {
  if (api && isBlazing(player.getEquipment().getItems()[api.core.Equipment.WEAPON_SLOT]?.getId())) {
    player.performGraphicInSlot(1, new api.core.Graphic(BLAZING_GRAPHIC));
  }
}

function equipmentChanged({ player, equipped, itemId }) {
  if (equipped && isBlazing(itemId)) player.performGraphic(new api.core.Graphic(BLAZING_GRAPHIC));
  if (wearsBulwark(player)) {
    if (!wornSince.has(player)) wornSince.set(player, api.core.World.getProcessCycle());
  } else if (wornSince.delete(player) && leftOnBlock(player)) {
    player.getCombat().extendAttackDelay(SWITCH_TICKS);
  }
}

/** Asked of the bulwark's own remembered style: the next weapon's may be assigned already, or not yet. */
function leftOnBlock(player) {
  const { FightType, WeaponInterfaces } = api.core;
  const style = player.getAttribute(STYLES_ATTRIBUTE)?.[WeaponInterfaces.BULWARK.getCategory()];
  return style === FightType.BULWARK_BLOCK.getChildId();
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
  asked.add(hitDamage);
  if (!entity.isPlayer() || attacker?.isPlayer()) return;
  const player = entity.getAsPlayer();
  if (!inStyle(player, "BULWARK_BLOCK")) return;
  const since = wornSince.get(player) ?? -Infinity;
  if (api.core.World.getProcessCycle() - since < SWITCH_TICKS) return;
  hitDamage.multiplyDamage(BLOCKED_SHARE);
}

/** "combat:damage-apply": a monster's hit that is rolled by no attack (a stomp, a special on a tile) is only seen as it lands. */
function blockDirectDamage({ target, hit }) {
  if (target.isPlayer() && !asked.has(hit) && hit.isMonsterHit()) blockDamage(target, hit, { attacker: hit.getSource() });
}

/**
 * For a fight that goes on from what its hit deals (a heal, a drain, a count, Vengeance): Block takes its share of `hit`
 * now, as it is dealt, and not again as it lands. Returns the hit, unchanged for anybody who isn't on Block.
 */
function blockNow(player, hit) {
  if (api) blockDirectDamage({ target: player, hit }); // this plugin may be switched off
  return hit;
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
  pluginApi.onCustomEvent("combat:damage-apply", blockDirectDamage);
  pluginApi.onCanAttack(refuseAttack);
};

module.exports.wearsBulwark = wearsBulwark;
module.exports.blockNow = blockNow;
module.exports.glowWithSpecial = glowWithSpecial;
