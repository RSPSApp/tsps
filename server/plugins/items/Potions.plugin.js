const {
  restoreRunEnergy,
  curePoisonAndVenom,
  curePoison,
  boostSkill,
  lowerSkillByCurrent,
  lowerSkillByMax,
  restoreSkillToBaseWithFormula,
} = require("./ConsumableEffects");
const { TimerKey } = require("../../src/main/typescript/elvarg/util/timers/TimerKey");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { ChatType } = require("../../src/main/typescript/elvarg/net/protocol/ClientProtocol");
const { Sound } = require("../../src/main/typescript/elvarg/game/Sound");
const { Sounds } = require("../../src/main/typescript/elvarg/game/Sounds");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Graphic } = require("../../src/main/typescript/elvarg/game/model/Graphic");
const { World } = require("../../src/main/typescript/elvarg/game/World");
const { EffectTimer } = require("../../src/main/typescript/elvarg/game/model/EffectTimer");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { HitDamage } = require("../../src/main/typescript/elvarg/game/content/combat/hit/HitDamage");
const { HitMask } = require("../../src/main/typescript/elvarg/game/content/combat/hit/HitMask");
const { ItemIds } = require("../../src/main/typescript/elvarg/util/IdEnums");
const { ItemIdentifiers: Items } = require("../../src/main/typescript/elvarg/util/ItemIdentifiers");
const CameraShake = require("../interface/CameraShake.plugin");
const PlayerHitSounds = require("../combat/PlayerHitSounds.plugin");
const { allowsBlightedItems, isBlightedItem } = require("./BlightedItems");
/** Each potion's recorded drink line, by its cache name without the dose (data/potion-drink-lines.json). */
const DRINK_LINES = require("./data/potion-drink-lines.json").lines;
const {
  DragonfireProtectionTier,
  processDragonfireProtection,
  setDragonfireProtection,
  initDragonfireProtectionCoreAccess,
} = require("../combat/DragonfireProtection");

let pluginApi;

const DRINK_ANIMATION = new Animation(829);
const DEFAULT_EMPTY_ITEM = ItemIds.VIAL;
const NO_EMPTY_ITEM = -1;
/** Barcrawl reward: the guard's automatic vial-smashing toggle (barbarian guard). */
const AUTO_SMASH_VIALS_VARBIT = 5668;
const STAMINA_DURATION_MS = 2 * 60 * 1000;
/** Extended stamina potion (Wiki): 40% run energy and a 4-minute drain cut per dose. */
const EXTENDED_STAMINA_ENERGY = 40;
const EXTENDED_STAMINA_DURATION_MS = 4 * 60 * 1000;
/** A ring of endurance spends one charge per stamina dose and two per extended dose (Wiki). */
const EXTENDED_STAMINA_RING_CHARGES = 2;
const DIVINE_DURATION_MS = 5 * 60 * 1000;
/** A divine potion's cost: a 10 hitsplat with the hurt voice, under an electric shock (skeleton_killerwatt_electricshock). */
const DIVINE_DAMAGE = 10;
const DIVINE_SHOCK_GRAPHIC = 560;
const OVERLOAD_DURATION_MS = 5 * 60 * 1000;
const OVERLOAD_REFRESH_MS = 15 * 1000;
/** rsprox captures (234/00820 t3942, 234/03282, 234/03285 t14958): from the sip, a shock every 2 ticks five times, each one's damage the tick after. */
const OVERLOAD_PULSE_TICKS = 2;
const OVERLOAD_PULSES = 5;
const OVERLOAD_SHOCK_ANIMATION = 3170;

const ATTR_STAMINA_END = "potions:stamina:end";
const ATTR_STAMINA_ACC = "potions:stamina:acc";
/** Set once the stamina effect's "about to expire" line has gone out, until a new dose. */
const ATTR_STAMINA_WARNED = "potions:stamina:warned";
const ATTR_DIVINE_STATE = "potions:divine:state";
const ATTR_OVERLOAD_STATE = "potions:overload:state";
const ATTR_MENAPHITE_STATE = "potions:menaphite:state";
const ATTR_PRAYER_REGEN_STATE = "potions:prayer-regen:state";
const ATTR_PRAYER_ENHANCE = "potions:prayer-enhance";
/** Prayer enhance: a prayer point every 6 ticks. */
const PRAYER_ENHANCE_INTERVAL_MS = 6 * 600;
/** Areas a potion can be limited to, and what a player is told outside them. */
const AREA_MESSAGES = {
  "chambers-of-xeric": "You can only sip this potion while inside the Chambers of Xeric.",
  // Wiki: one line for each of The Blood Moon Rises' Vampyrium supplies.
  "vampyrium": "Given you're not in a hostile environment where supplies aren't highly limited, you don't see any need to consume something as disgusting as this.",
};
/**
 * The 60-second cycle that decays the combat skills' temporary boosts by one (Wiki), as a time on the
 * game-tick clock (boostClock). Not saved: ATTR_BOOST_CYCLE_LEFT carries it to the next login. Other
 * skills' boosts drain on the drain timer's phase instead (ATTR_DRAIN_TIMER, sendBoostDrainTimer).
 */
const ATTR_BOOST_CYCLE = "potions:boost-cycle";
/** The boost cycle's time left as the save was made, in whole 15-second segments, 0: not running. */
const ATTR_BOOST_CYCLE_LEFT = "potions:boost-cycle-left";
/**
 * The "Boosts draining" countdown at its last send (4518) while something was boosted, without the 50 ticks Preserve
 * adds, so it can be 0 or less under Preserve; null once nothing is boosted.
 */
const ATTR_DRAIN_TIMER = "potions:drain-timer";
/** Set by a login that resumed ATTR_DRAIN_TIMER, until its first send. Not saved. */
const ATTR_DRAIN_TIMER_RESUMED = "potions:drain-timer-resumed";
/** Wiki (Temporary skill boost): "combat skills are on a separate timer to non-combat skills". */
const COMBAT_BOOST_SKILLS = new Set([Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC]);
/** Whether Preserve has already stretched the current boost cycle. */
const ATTR_BOOST_CYCLE_PRESERVED = "potions:boost-cycle-preserved";
/** When Preserve was last switched on. */
const ATTR_PRESERVE_SINCE = "potions:preserve-since";
/** The last time Preserve was on and past its 15-second warm-up: it still counts for 13 seconds after that. */
const ATTR_PRESERVE_WARM_AT = "potions:preserve-warm-at";
/** When the save was made; timed effects are paused while offline. */
const ATTR_PAUSED_AT = "potions:paused-at";
const PERSISTED_ATTRIBUTES = [ATTR_STAMINA_END, ATTR_STAMINA_ACC, ATTR_STAMINA_WARNED, ATTR_DIVINE_STATE, ATTR_OVERLOAD_STATE, ATTR_MENAPHITE_STATE, ATTR_PRAYER_REGEN_STATE, ATTR_PRAYER_ENHANCE, ATTR_PAUSED_AT];

const BOOST_DECAY_MS = 60 * 1000;
/** Wiki (Temporary skill boost): Preserve stretches the cycle to 90 seconds once it has been on 15. */
const PRESERVE_EXTENSION_MS = 30 * 1000;
const PRESERVE_WARMUP_MS = 15 * 1000;
// Wiki (Preserve): "Players can turn off Preserve when there are less than 13 seconds left until the next buff
// drain, and still keep the full effect."
const PRESERVE_TURN_OFF_GRACE_MS = 13 * 1000;
const MENAPHITE_DURATION_MS = 5 * 60 * 1000;
const MENAPHITE_RESTORE_INTERVAL_MS = 15 * 1000;
/** Wiki: one Prayer point every 12 ticks (7.2s) for 8 minutes, 66 points total. */
const PRAYER_REGEN_INTERVAL_MS = 12 * 600;

/**
 * tracking_potions_sipped: one per dose of a potion, from the inventory or a chugging barrel, sent
 * right after the drink line and at login (rsprox index, rev 228+: every vial potion's sip, Egniol,
 * rejuvenation and moonlight potions included; rec 238/04242 barrel doses +1 each, login 0 -> 318).
 * Food, beers and other drinks, and the Blood Moon and Chambers of Xeric potions never move it.
 */
const SIPPED_VARP = "tracking_potions_sipped";
const ATTR_POTIONS_SIPPED = "potions:sipped";

const POTION_BY_ITEM_ID = new Map();
const REGISTERED_POTIONS = [];

function isItemId(value) {
  return Number.isInteger(value) && value > 0;
}

function byKey(key) {
  const value = ItemIds[key];
  return isItemId(value) ? value : null;
}

function doseChain(...keys) {
  return keys.map(byKey).filter(isItemId);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getSkillManager(player) {
  return player.getSkillManager();
}

function getMaxLevel(player, skill) {
  return getSkillManager(player).getMaxLevel(skill);
}

function getCurrentLevel(player, skill) {
  return getSkillManager(player).getCurrentLevel(skill);
}

function setCurrentLevel(player, skill, level) {
  getSkillManager(player).setCurrentLevels(skill, level);
}

function heal(player, amount, extraCap = 0) {
  const current = getCurrentLevel(player, Skill.HITPOINTS);
  const baseMax = getMaxLevel(player, Skill.HITPOINTS);
  const max = Math.max(current, baseMax + Math.max(0, extraCap));
  player.setHitpoints(clamp(current + amount, 0, max));
}

function damageButKeepAlive(player, amount) {
  const current = getCurrentLevel(player, Skill.HITPOINTS);
  const next = Math.max(1, current - Math.max(0, amount));
  player.setHitpoints(next);
}

/**
 * The anti-venoms' spam lines (none for the antipoisons: 473 recorded drinks send only "You drink some of
 * your antipoison potion."). Anti-venom: "It cures your venom." when venomed (rsprox_transcripts/235/03340.txt),
 * else "It grants you immunity from poison." (234/00799.txt); anti-venom+ and extended: "It grants you immunity
 * from venom." (226/01637.txt, 224/01439.txt).
 */
/** The disease varp steps a Sanfew dose takes off and the immunity it leaves (recorded: -50, 15 minutes). */
const SANFEW_DISEASE_CURE = 50;
const SANFEW_DISEASE_IMMUNITY = 50;
/** The steps one Relicym's balm dose takes off (see its registration). */
const RELICYMS_DISEASE_CURE = 17;
const ANTI_VENOM_LINE = (wasVenomed) => (wasVenomed ? "It cures your venom." : "It grants you immunity from poison.");
const ANTI_VENOM_PLUS_LINE = () => "It grants you immunity from venom.";
const ANTI_VENOM_DOSE_SOURCE = "potions:anti-venom";
const ANTI_VENOM_PLUS_DOSE_SOURCE = "potions:anti-venom-plus";
const EXTENDED_ANTI_VENOM_PLUS_DOSE_SOURCE = "potions:extended-anti-venom-plus";

function applyPoisonImmunity(player, seconds, message = true, fullVenomCure = false, line = null, source) {
  const wasVenomed = player.isVenomed();
  if (wasVenomed && !fullVenomCure) {
    // No line of its own: venomed antipoison drinks send only the drink line (rsprox 234/03280.txt:69820,
    // 223/00014.txt:133172, 227/00572.txt:565041, 234/00787.txt:52834: venom to poison, then that line).
    curePoison(player);
    return;
  }
  curePoisonAndVenom(player);
  // Wiki (7 April 2016): drinking any kind of antipoison will no longer
  // decrease your poison immunity, so a weaker dose never shortens the timer.
  const timer = player.getCombat().getPoisonImmunityTimer();
  const remaining = timer.secondsRemaining();
  if (remaining < seconds) {
    timer.start(seconds, source);
  }
  if (message && line) {
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, line(wasVenomed));
  }
}

/** Read-only dose provenance/venom query; equipment's brief flag is deliberately separate. */
function poisonProtection(request) {
  request.antiVenomPlus = false;
  const player = request.player;
  if (!player?.isPlayer?.()) return;
  const clock = player.getCombat().getPoisonClock();
  request.antiVenomPlus = clock.getDoseSource() === ANTI_VENOM_PLUS_DOSE_SOURCE && clock.isDoseVenomImmune();
}

function applyAntifire(player, seconds, tier = DragonfireProtectionTier.ANTIFIRE, label = "antifire potion") {
  setDragonfireProtection(player, { tier, seconds, label });
  player.getPacketSender().sendEffectTimer(seconds, EffectTimer.ANTIFIRE);
}

/** How long a dose of each keeps dragonfire off, and whether it stops it outright (Wiki); a mix does as its potion. */
const ANTIFIRES = new Map([
  ["Antifire potion", { seconds: 360 }], ["Extended antifire", { seconds: 720 }],
  ["Super antifire", { seconds: 180, super: true }], ["Extended super antifire", { seconds: 360, super: true }],
]);
const antifireOf = (name) => ANTIFIRES.get(name) ?? ANTIFIRES.get(name.replace(/ mix$/, "")) ?? ANTIFIRES.get(name.replace(/ mix$/, " potion"));

function antifire(name) {
  const { seconds, super: stopsAll } = ANTIFIRES.get(name);
  return stopsAll ? (player) => applyAntifire(player, seconds, DragonfireProtectionTier.SUPER_ANTIFIRE, "super antifire potion")
    : (player) => applyAntifire(player, seconds);
}

/** Wiki, each antifire's page: "It may only be used after starting Dragon Slayer I". The line is the antifire potion's; that the others say the same is ours. */
const ANTIFIRE_REFUSAL = "You must have started the Dragon Slayer I quest to drink this potion.";

/** Drunk by anybody where no quests are loaded, and where the world lifts the quests' other requirements. */
function mayDrinkAntifire(player) {
  if (pluginApi.getPluginConfig("quests:equipment-requirements", true) === false) return true;
  const request = { player, name: "Dragon Slayer I", started: null };
  pluginApi.emitCustomEvent("quest:is-started", request);
  return request.started !== false;
}

const PRAYER_BONUS_WORN = [
  Items.RING_OF_THE_GODS_I_, Items.RING_OF_THE_GODS_I__2, Items.RING_OF_THE_GODS_I__3,
  Items.RING_OF_THE_GODS_I__4, Items.RING_OF_THE_GODS_I__5, Items.RING_OF_THE_GODS_I__6,
];

/** Wiki: a ring of the gods (i), a carried holy wrench, or a Prayer cape (or max cape) worn or
 * carried - it acts as a holy wrench - boosts prayer restores. */
function hasPrayerRestoreBonus(player) {
  const cape = { player, skill: "PRAYER", inventory: true, result: false };
  pluginApi?.emitCustomEvent("skillcape:has-perk", cape);
  return cape.result === true || player.getInventory?.()?.contains?.(Items.HOLY_WRENCH) === true ||
    PRAYER_BONUS_WORN.some((itemId) => player.getEquipment?.()?.contains?.(itemId) === true);
}

/** Prayer potion: 7 + 25% (27% with the bonus); super restore: 8 + 25% (27%). */
function applyPrayerRestore(player, isSuperRestore) {
  restorePrayer(player, isSuperRestore ? 8 : 7, hasPrayerRestoreBonus(player) ? 0.27 : 0.25);
}

/** Drinking plays only the drink sound: prayer-restoring potions add no prayer recharge sound. */
function restorePrayer(player, flat, percent) {
  const max = getMaxLevel(player, Skill.PRAYER);
  const restored = Math.floor(flat + max * percent);
  const cap = Math.max(max, getCurrentLevel(player, Skill.PRAYER));
  getSkillManager(player).increaseCurrentLevel(Skill.PRAYER, restored, cap);
}

/**
 * A dose that cures says so, diseased or not. One that leaves some of a stronger disease (Slash Bash's 75) gives "You feel
 * slightly better." instead (rsprox.com e56637e7af85445dae01523129a7e314, revision 243: 75 -> 25 at tick 1829, and the
 * cured lines with the next dose, tick 1836).
 */
function sanfewLines(player) {
  const disease = { player, value: 0 };
  pluginApi?.emitCustomEvent("disease:state", disease);
  const cured = disease.value > SANFEW_DISEASE_CURE
    ? [{ text: "You feel slightly better.", game: true }]
    : [{ text: "You're cured from disease.", game: true }, "You've become immunised against disease."];
  return ["You're temporarily immunised against poison.", ...cured];
}

/** The lines a potion sends before its drink line, read before its effect. */
function leadLinesOf(potion, player) {
  return typeof potion.leadLines === "function" ? potion.leadLines(player) : potion.leadLines ?? [];
}

/** Sanfew serum (Wiki): 4 + 30% to every stat, prayer 4 + 30% (32% with the bonus). */
function applySanfewRestore(player) {
  restorePrayer(player, 4, hasPrayerRestoreBonus(player) ? 0.32 : 0.3);
  for (const skill of Skill.values()) {
    if (skill === Skill.HITPOINTS || skill === Skill.PRAYER) {
      continue;
    }
    restoreSkillToBaseWithFormula(player, skill, 4, 0.3);
  }
}

function applyRestorePotion(player) {
  for (const skill of [Skill.ATTACK, Skill.DEFENCE, Skill.STRENGTH, Skill.RANGED, Skill.MAGIC]) {
    restoreSkillToBaseWithFormula(player, skill, 10, 0.3);
  }
}

function applySuperRestore(player) {
  applyPrayerRestore(player, true);
  for (const skill of Skill.values()) {
    if (skill === Skill.HITPOINTS || skill === Skill.PRAYER) {
      continue;
    }
    restoreSkillToBaseWithFormula(player, skill, 8, 0.25);
  }
}

function applySaradominBrew(player) {
  const hpBoost = Math.floor(2 + getMaxLevel(player, Skill.HITPOINTS) * 0.15);

  boostSkill(player, Skill.DEFENCE, 2, 0.2);
  heal(player, hpBoost, hpBoost);

  lowerSkillByCurrent(player, Skill.ATTACK, 2, 0.1, 0);
  lowerSkillByCurrent(player, Skill.STRENGTH, 2, 0.1, 0);
  lowerSkillByCurrent(player, Skill.RANGED, 2, 0.1, 0);
  lowerSkillByCurrent(player, Skill.MAGIC, 2, 0.1, 0);
}

/**
 * Armadyl brew (Wiki): Hitpoints +2 + 10% of base, which may lift them above base by that much, Ranged boosted
 * by 4 + 10% of base, and Attack, Strength, Defence and Magic lowered by 2 + 10% of their current levels.
 * rsprox rec 4100 (rev 237) tick 4703 at 99: Attack/Strength/Defence/Magic 88, Hitpoints 110, Ranged 112.
 */
function applyArmadylBrew(player) {
  const hpBoost = Math.floor(2 + getMaxLevel(player, Skill.HITPOINTS) * 0.1);

  boostSkill(player, Skill.RANGED, 4, 0.1);
  heal(player, hpBoost, hpBoost);

  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.MAGIC]) {
    lowerSkillByCurrent(player, skill, 2, 0.1, 0);
  }
}

/** Vampyrium supplies follow the same stat formulas as their Wiki equivalents. */
function applyRankFrothyPotion(player) {
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]) {
    boostSkill(player, skill, 5, 0.15);
  }
}

function applyFoulChunkyPotion(player) {
  applySuperRestore(player);
  applyPrayerRegeneration(player);
}

function applyRancidSlimyPotion(player) {
  const hpBoost = Math.floor(2 + getMaxLevel(player, Skill.HITPOINTS) * 0.15);
  boostSkill(player, Skill.DEFENCE, 2, 0.2);
  heal(player, hpBoost, hpBoost);
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.MAGIC, Skill.RANGED]) {
    lowerSkillByCurrent(player, skill, 1, 0);
  }
}

function applyJarOfCongealedBlood(player) {
  for (const skill of [Skill.HITPOINTS, Skill.PRAYER]) {
    const max = getMaxLevel(player, skill);
    if (getCurrentLevel(player, skill) < max) setCurrentLevel(player, skill, max);
  }
  restoreRunEnergy(player, 100);
}

/**
 * `hpDamage(currentHp)` is the brew's Hitpoints cost; the Zamorak mix passes its own (Wiki). The brew's (Wiki, Zamorak
 * brew): it lowers "current Hitpoints by 12%, rounded down, though it will not lower a player's Hitpoints below the
 * minimum of 1"; the page's formula and table give floor(Hitpoints x 12/100), with no flat part.
 * Defence drops by 2 + 10% of the current level (Wiki; rsprox 234/00831 at base 99: 116 -> 103,
 * 103 -> 91). Prayer gains 10% of the base level (rsprox 237/04060 at base 99: 71 -> 80, 79 -> 88).
 */
function applyZamorakBrew(player, hpDamage = (hp) => Math.floor(hp * 0.12)) {
  boostSkill(player, Skill.ATTACK, 2, 0.2);
  boostSkill(player, Skill.STRENGTH, 2, 0.12);

  lowerSkillByCurrent(player, Skill.DEFENCE, 2, 0.1, 0);

  damageButKeepAlive(player, hpDamage(getCurrentLevel(player, Skill.HITPOINTS)));

  const maxPrayer = getMaxLevel(player, Skill.PRAYER);
  const prayerBoost = Math.floor(maxPrayer * 0.1);
  getSkillManager(player).increaseCurrentLevel(Skill.PRAYER, prayerBoost, maxPrayer);
}

/**
 * Guthix rest (Wiki): heals 5, up to 5 above base only from full health; 5% run energy; poison -1.
 * Returns what the dose did, for its drink lines (guthixRestLines).
 */
function applyGuthixRest(player) {
  const current = getCurrentLevel(player, Skill.HITPOINTS);
  const base = getMaxLevel(player, Skill.HITPOINTS);
  const extraCap = current >= base ? 5 : 0;
  const atMaximum = current >= base + extraCap;
  if (!atMaximum) heal(player, 5, extraCap);
  const energyRestored = player.getRunEnergy() < 100;
  restoreRunEnergy(player, 5);
  curePoison(player, 1);
  return { atMaximum, energyRestored };
}

/**
 * rsprox captures: local 1002634 (rev 243) ticks 8753-8759 drinks a (3), (2) and (1) at base 69 Hitpoints:
 * at 98.75% run energy and below the boost, "You drink the herbal tea.", "The potion restores some energy.",
 * "The tea boosts your hitpoints." (Hitpoints 74); then twice at 74 and 100% energy, the drink line and
 * "Your hitpoints are already boosted to maximum.". rsprox.net 1858 (rev 227) drinks a (3) at 99/99 and full
 * energy: the drink and boost lines only. All spam, with no doses-left or finished line and no
 * tracking_potions_sipped; the last cup leaves the empty cup. Ours: the boost line for a heal below base
 * Hitpoints (no recording drinks one there).
 */
function guthixRestLines(itemId, outcome) {
  const lines = ["You drink the herbal tea."];
  if (outcome?.energyRestored) lines.push("The potion restores some energy.");
  lines.push(outcome?.atMaximum ? "Your hitpoints are already boosted to maximum." : "The tea boosts your hitpoints.");
  return lines;
}

/** Prayer restore that may over-heal by up to `overPercent` above base (ancient/forgotten brew). */
function restorePrayerOverheal(player, flat, percent, overPercent = 0.05) {
  const max = getMaxLevel(player, Skill.PRAYER);
  const cap = max + Math.floor(max * overPercent);
  const restored = Math.floor(flat + max * percent);
  getSkillManager(player).increaseCurrentLevel(Skill.PRAYER, restored, cap);
}

/** Ancient brew / forgotten brew (Wiki): Magic boost, prayer restore and an Attack/Strength/Defence drain. */
function applyAncientBrew(player, magicFlat, magicPercent) {
  boostSkill(player, Skill.MAGIC, magicFlat, magicPercent);
  restorePrayerOverheal(player, 2, 0.1);
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]) {
    lowerSkillByCurrent(player, skill, 2, 0.1);
  }
}

/**
 * The stats a Menaphite remedy restores. Not Hitpoints: the Wiki's "combat stats (excluding prayer)" are the ones that
 * can be drained, its Hitpoints page lists every way to heal and the remedy isn't one, and RuneLite's item stats
 * (ItemStatChanges) give the remedy these five.
 */
const MENAPHITE_SKILLS = [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC];

/** Menaphite remedy (Wiki): 6 + 16% of each, never above base. */
function restoreCombatStats(player) {
  for (const skill of MENAPHITE_SKILLS) {
    const max = getMaxLevel(player, skill);
    if (getCurrentLevel(player, skill) >= max) {
      continue;
    }
    getSkillManager(player).increaseCurrentLevel(skill, Math.floor(max * 0.16) + 6, max);
  }
}

function applyMenaphiteRemedy(player) {
  // Dispels locked divine boosts so they decay normally (Wiki).
  player.setAttribute(ATTR_DIVINE_STATE, null);
  restoreCombatStats(player);
  const now = Date.now();
  player.setAttribute(ATTR_MENAPHITE_STATE, {
    endsAt: now + MENAPHITE_DURATION_MS,
    nextRestoreAt: now + MENAPHITE_RESTORE_INTERVAL_MS,
  });
}

function processMenaphite(player) {
  const state = player.getAttribute(ATTR_MENAPHITE_STATE);
  if (!state) {
    return;
  }
  const now = Date.now();
  if (now >= state.endsAt) {
    player.setAttribute(ATTR_MENAPHITE_STATE, null);
    return;
  }
  if (now >= state.nextRestoreAt) {
    restoreCombatStats(player);
    state.nextRestoreAt = now + MENAPHITE_RESTORE_INTERVAL_MS;
    player.setAttribute(ATTR_MENAPHITE_STATE, state);
  }
}

/**
 * The potion's timer, as recorded (rsprox_transcripts/239/04269.txt, 239/04288.txt, 231/02990.txt, normal worlds):
 * prayer_regeneration_potion_timer starts at 66 and steps down every 12 ticks, a Prayer point each step. At 3 steps
 * left, "Your Prayer Regeneration potion has almost run out!"; at 0, "The effects of your Prayer Regeneration potion
 * have worn off." A drink while it runs starts it again at 66. Dying zeroes it with the same worn-off line
 * (239/04272.txt, 239/04288.txt). The worn-off line has sound 2607 every time (12 of 12); the warning has none.
 */
const PRAYER_REGEN_STEPS = 66;
const PRAYER_REGEN_WARNING_STEPS = 3;
const PRAYER_REGEN_WARNING = "<col=ff3045>Your Prayer Regeneration potion has almost run out!";
const PRAYER_REGEN_WORN_OFF = "<col=ff3045>The effects of your Prayer Regeneration potion have worn off.";

/**
 * The client's timer for the potion: prayer_regeneration_potion_timer (11361) holds the steps left. Live sends it on
 * every change: 0 -> 66 on a drink (rsprox_transcripts/231/02990.txt:8541), a step down every 12 ticks, 57 -> 66 on a
 * re-drink (239/04272.txt:13136) and -> 0 on expiry or death (239/04272.txt:65174-65180), before the line.
 */
const PRAYER_REGEN_TIMER_VARBIT = "prayer_regeneration_potion_timer";

function sendPrayerRegenerationTimer(player, steps) {
  const id = pluginApi?.core?.CacheDefinitions?.getVarbitId?.(PRAYER_REGEN_TIMER_VARBIT);
  if (Number.isInteger(id)) player.getPacketSender().sendVarbit(id, steps);
}

/** Wiki: restores one Prayer point every 12 ticks; never over max. */
function applyPrayerRegeneration(player) {
  const now = Date.now();
  player.setAttribute(ATTR_PRAYER_REGEN_STATE, {
    left: PRAYER_REGEN_STEPS,
    endsAt: now + PRAYER_REGEN_STEPS * PRAYER_REGEN_INTERVAL_MS,
    nextRestoreAt: now + PRAYER_REGEN_INTERVAL_MS,
  });
  sendPrayerRegenerationTimer(player, PRAYER_REGEN_STEPS);
}

/**
 * dragon_potion_finished: live's sound with the line of a divine, overload, Prayer Regeneration or prayer enhance dose
 * running out.
 */
const EFFECT_ENDED_SOUND = 2607;

function playEffectEnded(player) {
  player.getPacketSender().sendSoundEffect(EFFECT_ENDED_SOUND, 1, 0, 1);
}

function endPrayerRegeneration(player) {
  if (!player.getAttribute(ATTR_PRAYER_REGEN_STATE)) return;
  player.setAttribute(ATTR_PRAYER_REGEN_STATE, null);
  sendPrayerRegenerationTimer(player, 0);
  player.sendMessage(PRAYER_REGEN_WORN_OFF);
  playEffectEnded(player);
}

/** On login the client's timer starts at 0: a potion still running shows its steps again. */
function resumePrayerRegenerationTimer({ player }) {
  const left = player.getAttribute(ATTR_PRAYER_REGEN_STATE)?.left;
  if (Number.isInteger(left) && left > 0) sendPrayerRegenerationTimer(player, left);
}

function clearPrayerRegeneration({ player }) {
  endPrayerRegeneration(player);
}

function processPrayerRegeneration(player) {
  const state = player.getAttribute(ATTR_PRAYER_REGEN_STATE);
  if (!state) {
    return;
  }
  const now = Date.now();
  // A state saved before the step count existed has only its end time: the steps that still allows.
  const steps = Number.isInteger(state.left) ? state.left : Math.ceil((state.endsAt - now) / PRAYER_REGEN_INTERVAL_MS);
  if (steps <= 0) {
    endPrayerRegeneration(player);
    return;
  }
  if (now < state.nextRestoreAt) {
    return;
  }
  const max = getMaxLevel(player, Skill.PRAYER);
  getSkillManager(player).increaseCurrentLevel(Skill.PRAYER, 1, max);
  const left = steps - 1;
  if (left <= 0) {
    endPrayerRegeneration(player);
    return;
  }
  sendPrayerRegenerationTimer(player, left);
  if (left === PRAYER_REGEN_WARNING_STEPS) player.sendMessage(PRAYER_REGEN_WARNING);
  state.left = left;
  state.nextRestoreAt = now + PRAYER_REGEN_INTERVAL_MS;
  player.setAttribute(ATTR_PRAYER_REGEN_STATE, state);
}

/** Skills pinned by an active overload/divine state; their controllers reset them every tick. */
function timedEffectSkillIndexes(player) {
  const pinned = new Set();
  if (player.getAttribute(ATTR_OVERLOAD_STATE)) {
    for (const skill of OVERLOAD_SKILLS) {
      pinned.add(skill.getIndex());
    }
  }
  const divine = player.getAttribute(ATTR_DIVINE_STATE);
  if (divine && Array.isArray(divine.targets)) {
    for (const entry of divine.targets) {
      if (Number.isInteger(entry?.skillIndex)) {
        pinned.add(entry.skillIndex);
      }
    }
  }
  // Other items can hold a boost (the saturated heart's Magic): "stats:boost-held" { player, held }.
  pluginApi.emitCustomEvent("stats:boost-held", { player, held: pinned });
  return pinned;
}

/**
 * Wiki: temporary boosts drop one point toward base (the core's resting level, with a permanent
 * boost) every minute on a continuous cycle, which Preserve stretches to 90 seconds. This is the
 * combat skills' cycle; the others drain at sendBoostDrainTimer. Prayer points
 * are not covered, and Hitpoints above base drop on the core's Hitpoints timer; lowered stats are
 * restored by the core (Player.processStatRestoration).
 */
function processBoostDecay(player) {
  notePreserveWarm(player, boostClock());
  // An area can hold temporary boosts indefinitely (Rogues' Den); the cycle resumes on leaving.
  const pause = { player, allowed: true };
  pluginApi.emitCustomEvent("stats:boost-decay", pause);
  if (!pause.allowed) return;
  const now = boostClock();
  const nextDecayAt = Number(player.getAttribute(ATTR_BOOST_CYCLE));
  if (!Number.isFinite(nextDecayAt) || nextDecayAt <= 0) {
    // The restore timer's send arms it on the overlay's grid first (sendBoostDrainTimer, earlier
    // in the tick); only a player that gets no send (a bot) starts it here.
    player.setAttribute(ATTR_BOOST_CYCLE, now + BOOST_DECAY_MS);
    return;
  }
  if (now < nextDecayAt) {
    return;
  }
  if (preserveStretchesCycle(player, now, nextDecayAt)) {
    player.setAttribute(ATTR_BOOST_CYCLE, nextDecayAt + PRESERVE_EXTENSION_MS);
    player.setAttribute(ATTR_BOOST_CYCLE_PRESERVED, true);
    return;
  }
  player.setAttribute(ATTR_BOOST_CYCLE_PRESERVED, false);
  const elapsed = now - nextDecayAt;
  player.setAttribute(ATTR_BOOST_CYCLE, nextDecayAt + BOOST_DECAY_MS * (Math.floor(elapsed / BOOST_DECAY_MS) + 1));

  drainBoosts(player, true);
}

/**
 * The skills above their resting level (the core's, with a permanent boost: where a boost stops decaying), combat
 * ones or the others: not Hitpoints, Prayer or a held boost.
 */
function decayingSkills(player, combat) {
  const pinned = timedEffectSkillIndexes(player);
  return Skill.values().filter((skill) => skill !== Skill.HITPOINTS && skill !== Skill.PRAYER
    && COMBAT_BOOST_SKILLS.has(skill) === combat && !pinned.has(skill.getIndex())
    && getCurrentLevel(player, skill) > getSkillManager(player).getRestingLevel(skill));
}

function drainBoosts(player, combat) {
  for (const skill of decayingSkills(player, combat)) setCurrentLevel(player, skill, getCurrentLevel(player, skill) - 1);
}

/** `stat_boosts_hud_update_restore_down_timer`: (period, ticks left) of the boost drain cycle. */
const RESTORE_DOWN_TIMER_SCRIPT = 4518;
const TICK_MS = 600;
const BOOST_DECAY_TICKS = BOOST_DECAY_MS / TICK_MS;
const PRESERVE_DECAY_TICKS = (BOOST_DECAY_MS + PRESERVE_EXTENSION_MS) / TICK_MS;
/** The overlay's timers go out every 25 ticks. */
const SEND_TICKS = 25;
/**
 * Wiki (Temporary skill boost, since revision 15428644 of 2026-12-08; "five 12-second segments" before): the boost
 * cycle is four 15-second segments, and the one a logout interrupts starts again at login (10 seconds in, then 60 seconds
 * after logging in). So does live's: over a relog 65 ticks left became 75 (rsprox 234/03267 to 03276), 77 became 100
 * (234/03270 to 03267) and 31 became 50 (227/01856 to 01863).
 */
const BOOST_SEGMENT_TICKS = 25;
/**
 * Live drains boosts 25 ticks before the restore timer restores: in rsprox_transcripts/239/04288.txt
 * boosts drain at 925, 1025, 1125... and the restore timer reads 25 on each.
 */
const DRAIN_BEFORE_RESTORE_TICKS = 25;

/**
 * The boost cycle runs on game ticks, kept in milliseconds (600 a tick) so the Wiki's seconds stay
 * as written: 60 seconds is exactly 100 ticks, so a cycle stays on the 25-tick grid.
 */
function boostClock() {
  return World.getProcessCycle() * TICK_MS;
}

/**
 * The modified stats overlay's "Boosts draining" timer, sent alongside the restore timer. It runs on its own phase,
 * not the combat skills' drain's (rsprox_transcripts/239/04288.txt): the first send after a stat is boosted reads 25
 * short of a full period (54 of 54 boost starts read [100,75]), each send after that 25 less, wrapping to a full
 * period; with nothing boosted, or the last point draining this tick, a full period ([100,100] at 7725).
 *
 * Preserve, once it has been on for 15 seconds, adds 50 ticks to the period and to what is left, and takes them off
 * again as it goes off: 100, 75, 50 and 25 are followed by [150,125], [150,100], [150,75] and [150,50] (rsprox.net 3353,
 * 3374, 3285, 3359), and off again [150,125] by [100,50] and [150,75] by the wrap (3359 at 5375, 3285 at 3425).
 *
 * Boosts of skills other than the combat ones drain here, as the timer wraps to a full period: all 208 such
 * recorded drains sent with it read [100,100] (rsprox.net 820 at 3225, 4325), while combat drains read 100, 75, 50
 * and 25. None is recorded with Preserve on; that they follow the countdown then too is ours.
 */
function sendBoostDrainTimer({ player, remaining: restoreLeft }) {
  const now = boostClock();
  // Not running yet: after a login it resumes from the segment saved at logout, on the same tick
  // as the restore timer's first send so both stay on one grid; with none saved (a new player, an
  // older save) it starts where live drains, 25 ticks before the restore.
  if (!(Number(player.getAttribute(ATTR_BOOST_CYCLE)) > 0) && Number.isInteger(restoreLeft) && restoreLeft > 0) {
    const saved = player.getAttribute(ATTR_BOOST_CYCLE_LEFT);
    const ticks = Number.isFinite(saved) && saved > 0 ? Math.min(saved / TICK_MS, PRESERVE_DECAY_TICKS)
      : ((restoreLeft - DRAIN_BEFORE_RESTORE_TICKS + BOOST_DECAY_TICKS - 1) % BOOST_DECAY_TICKS) + 1;
    player.setAttribute(ATTR_BOOST_CYCLE, now + ticks * TICK_MS);
    player.setAttribute(ATTR_BOOST_CYCLE_LEFT, 0);
    player.setAttribute(ATTR_BOOST_CYCLE_PRESERVED, false);
  }
  const preserved = preserveWarm(player, now) ? PRESERVE_DECAY_TICKS - BOOST_DECAY_TICKS : 0;
  const period = BOOST_DECAY_TICKS + preserved;
  // An area holding boosts (Rogues' Den) pauses the cycle: nothing is draining there.
  const pause = { player, allowed: true };
  pluginApi.emitCustomEvent("stats:boost-decay", pause);
  // A login's first send repeats the last one before the logout, without Preserve's 50 (rsprox.com 196 to 197, 75;
  // 197 to 203, 50; 703 to 704 to 705, 25 each time, with a Mining boost held until the wrap after that).
  const resumed = Boolean(player.getAttribute(ATTR_DRAIN_TIMER_RESUMED));
  player.setAttribute(ATTR_DRAIN_TIMER_RESUMED, false);
  const last = player.getAttribute(ATTR_DRAIN_TIMER);
  const running = Number.isFinite(last);
  // An older save can hold Preserve's 50 as well.
  let left = running ? Math.min(last, BOOST_DECAY_TICKS) - (resumed ? 0 : SEND_TICKS) : BOOST_DECAY_TICKS - SEND_TICKS;
  if (running && !resumed && left + preserved <= 0) {
    left = BOOST_DECAY_TICKS;
    if (pause.allowed) drainBoosts(player, false);
  }
  const nextDecayAt = Number(player.getAttribute(ATTR_BOOST_CYCLE));
  const boosted = pause.allowed && (decayingSkills(player, false).length > 0 || combatBoostOutlastsTick(player, nextDecayAt, now));
  // Where boosts are held the phase waits.
  if (pause.allowed) player.setAttribute(ATTR_DRAIN_TIMER, boosted ? left : null);
  // Below 0 (a logout under Preserve): live's login sends nothing, and the next send wraps (rsprox.net 3390 to 3391).
  if (boosted && left + preserved < 0) return;
  player.getPacketSender().sendClientScript(RESTORE_DOWN_TIMER_SCRIPT, period, boosted ? left + preserved : period);
}

/** Whether this tick's decay (it runs after the send) drains: the cycle has ended and Preserve doesn't stretch it. */
function drainsThisTick(player, nextDecayAt, now) {
  return Number.isFinite(nextDecayAt) && nextDecayAt > 0 && nextDecayAt <= now && !preserveStretchesCycle(player, now, nextDecayAt);
}

/** Whether a combat skill is still boosted after this tick's decay. */
function combatBoostOutlastsTick(player, nextDecayAt, now) {
  const drain = drainsThisTick(player, nextDecayAt, now) ? 1 : 0;
  return decayingSkills(player, true).some((skill) => getCurrentLevel(player, skill) - drain > getSkillManager(player).getRestingLevel(skill));
}

/** Preserve, or Ruinous Powers' Berserker (Wiki: boosted combat stats last 50% longer), is on. */
function preserving(player) {
  const { PrayerHandler } = pluginApi.core;
  return PrayerHandler.isActivated(player, PrayerHandler.PRESERVE) === true || PrayerHandler.isActivated(player, PrayerHandler.BERSERKER) === true;
}

/** Whether Preserve is on and has been for 15 seconds. */
function preserveWarm(player, now) {
  const { PrayerHandler } = pluginApi.core;
  if (!preserving(player)) return false;
  return now - Number(player.getAttribute(ATTR_PRESERVE_SINCE)) >= PRESERVE_WARMUP_MS;
}

function notePreserveWarm(player, now) {
  if (preserveWarm(player, now)) player.setAttribute(ATTR_PRESERVE_WARM_AT, now);
}

/**
 * Preserve stretches a cycle once, when it has been on for 15 seconds as the cycle ends, or was
 * turned off (after its warm-up) under 13 seconds before. The 13 seconds run to the cycle's end
 * `cycleEnd`, as the drain timer counts them, though the tick processing it may come a little after;
 * a Preserve warm after that end (a cycle held by an area) counts from now.
 * Berserker uses the same stretch: `preserving` already counts it.
 */
function preserveStretchesCycle(player, now, cycleEnd) {
  if (player.getAttribute(ATTR_BOOST_CYCLE_PRESERVED)) return false;
  if (preserveWarm(player, now)) return true;
  const warmAt = Number(player.getAttribute(ATTR_PRESERVE_WARM_AT));
  if (!(warmAt > 0)) return false;
  const beforeEnd = cycleEnd - warmAt;
  return (beforeEnd >= 0 && beforeEnd < PRESERVE_TURN_OFF_GRACE_MS) || now - warmAt < PRESERVE_TURN_OFF_GRACE_MS;
}

function notePreserveActivated({ player, prayerId }) {
  const { PRESERVE, BERSERKER } = pluginApi.core.PrayerHandler;
  if (prayerId === PRESERVE || prayerId === BERSERKER) player.setAttribute(ATTR_PRESERVE_SINCE, boostClock());
}

/**
 * A stamina effect from something other than a stamina potion (the Egniol potion): the usual four minutes, no energy of
 * its own here, and never doubled by a ring of endurance. It still goes through potions:stamina-effect, so the ring
 * forgets an effect it doubled earlier and a later unequip leaves this one alone.
 */
function startStamina(player) {
  applyStaminaRequest({ player, energy: 0, ringDoubles: false });
}

function applyStamina(player) {
  applyStaminaRequest({player});
}

function applyExtendedStamina(player) {
  applyStaminaRequest({
    player, energy: EXTENDED_STAMINA_ENERGY, durationMs: EXTENDED_STAMINA_DURATION_MS,
    charges: EXTENDED_STAMINA_RING_CHARGES,
  });
}

function applyStaminaRequest({player,energy=20,durationMs=STAMINA_DURATION_MS,charges=1,ringDoubles=true}) {
  // Ring of endurance doubles this by mutating the payload and spends `charges` (Wiki), unless the source says it
  // doesn't (the Agility cape's Stamina Boost).
  const request = { player, energy, durationMs, charges, ringDoubles };
  pluginApi.emitCustomEvent("potions:stamina-effect", request);
  restoreRunEnergy(player, request.energy);
  player.setAttribute(ATTR_STAMINA_END, Date.now() + request.durationMs);
  player.setAttribute(ATTR_STAMINA_ACC, 0);
  player.setAttribute(ATTR_STAMINA_WARNED, null);
  // Send the effect's remaining time now, so the orb/plugin know before the next running tick.
  player.getPacketSender().sendRunEnergy();
}

/**
 * Locks the boosted skills for five minutes. A locked Attack also keeps its level at the drink
 * (`base`), which the client reads from divineattack_potion_base.
 */
function applyDivine(player, baseEffect, affectedSkills) {
  baseEffect(player);

  // Each divine potion keeps its own five minutes (Wiki: each lasts "for 5 minutes"): a second one (divine ranging after
  // divine super combat) adds its skills with their own end, rather than dropping the first one's pinned boosts.
  const now = Date.now();
  const endsAt = now + DIVINE_DURATION_MS;
  const fresh = affectedSkills
    .filter(Boolean)
    .map((skill) => ({
      skillIndex: skill.getIndex(),
      target: getCurrentLevel(player, skill),
      endsAt,
      ...(skill === Skill.ATTACK ? { base: getCurrentLevel(player, Skill.ATTACK) } : {}),
    }));
  const previous = player.getAttribute(ATTR_DIVINE_STATE);
  const kept = (previous && Array.isArray(previous.targets) ? previous.targets : [])
    .filter((entry) => Number.isInteger(entry?.skillIndex) && !fresh.some((next) => next.skillIndex === entry.skillIndex))
    .map((entry) => ({ ...entry, endsAt: Number.isFinite(entry.endsAt) ? entry.endsAt : previous.endsAt }))
    .filter((entry) => entry.endsAt > now);
  const targets = [...kept, ...fresh];
  player.setAttribute(ATTR_DIVINE_STATE, {
    endsAt: Math.max(...targets.map((entry) => entry.endsAt)),
    targets,
  });
}

const OVERLOAD_SKILLS = [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC];

function applyOverloadBoost(player, flat, percent) {
  for (const skill of OVERLOAD_SKILLS) {
    boostSkill(player, skill, flat, percent);
  }
}

/**
 * `area`: where the effect lives (the raid's potions): it ends, silently, once the player is no longer there.
 * `tier`: a raid overload's strength for the buff bar, 1 to 3 for (-), plain and (+).
 */
function applyOverload(player, flat = 5, percent = 0.15, area = null, tier = 0) {
  const now = Date.now();
  applyOverloadBoost(player, flat, percent);
  player.setAttribute(ATTR_OVERLOAD_STATE, {
    endsAt: now + OVERLOAD_DURATION_MS,
    nextBoostAt: now + OVERLOAD_REFRESH_MS,
    damageTick: -1,
    damageHitsRemaining: OVERLOAD_PULSES,
    flat,
    percent,
    ...(area ? { area } : {}),
    ...(tier ? { tier } : {}),
  });
}

/** Barbarian mixes heal 6 Hitpoints a dose; the attack, antipoison, Relicym's, strength, restore, energy and combat mixes heal 3 (Wiki). */
function applyMix(baseEffect, healAmount = 6) {
  return (player) => {
    baseEffect(player);
    heal(player, healAmount);
  };
}

function canDrink(player, itemId) {
  return pluginApi.emitCanDrink(player, itemId) !== false;
}

function canEat(player, itemId) {
  return pluginApi.emitCanEat(player, itemId) !== false;
}

/** "food:refusal-line" and "potions:refusal-line" { player, itemId, message }: whoever refused it may have their own line. */
function refusedLine(event, player, itemId, message) {
  const refused = { player, itemId, message };
  pluginApi.emitCustomEvent(event, refused);
  return refused.message;
}

/**
 * Why `player` may not drink a dose of `entry` here, as the drink path decides it (the canDrink
 * hooks, the potion's area, food permission, content unlocks, its own canUse); null when they may.
 */
function drinkPermissionRefusal(player, entry) {
  const itemId = entry.itemId;
  if (!canDrink(player, itemId)) return refusedLine("potions:refusal-line", player, itemId, "You cannot use potions here.");
  // Wiki (Blighted super restore): blighted potions are refused wherever blighted items are not allowed.
  if (isBlightedItem(pluginApi.core, itemId) && !allowsBlightedItems(pluginApi.core, player)) {
    return "The blighted potion can be used only in the Wilderness.";
  }
  if (entry.potion.area && !inArea(player, entry.potion.area)) return AREA_MESSAGES[entry.potion.area] ?? "You cannot use that here.";
  if (entry.potion.requiresFoodPermission && !canEat(player, itemId)) return refusedLine("food:refusal-line", player, itemId, "You cannot eat here.");
  const permission = { player, itemId, allowed: true, message: null };
  pluginApi.emitCustomEvent("potions:validate-drink", permission);
  if (permission.allowed === false) return permission.message ?? "You cannot use that here.";
  return null;
}

function drinkCanUseRefusal(player, entry) {
  if (entry.potion.canUse && !entry.potion.canUse(player)) {
    // A content potion's refusal can depend on the player (the surge potion's time left).
    const message = typeof entry.potion.canUseMessage === "function"
      ? entry.potion.canUseMessage(player) : entry.potion.canUseMessage;
    return message ?? "You need more than 50 Hitpoints to drink this potion.";
  }
  return null;
}

/** Every potion-specific restriction, including a potion's HP requirement. */
function drinkRefusal(player, entry) {
  const permissionRefusal = drinkPermissionRefusal(player, entry);
  if (permissionRefusal) return permissionRefusal;
  return drinkCanUseRefusal(player, entry);
}

/** Shared action timer and stun gates for ordinary drinks and the chugging barrel. */
function drinkTimerRefusal(player) {
  const timers = player.getTimers();
  if (timers.has(TimerKey.STUN)) {
    const check = { player, kind: "potion", allowed: false };
    pluginApi?.emitCustomEvent?.("stun:allow-consume", check);
    if (!check.allowed) return { kind: "stun", message: "You're currently stunned and cannot use potions." };
  }
  if (timers.has(TimerKey.POTION)) return { kind: "potion", message: null };
  return null;
}

function registerPotion(definition) {
  if (!definition || typeof definition.effect !== "function") {
    return;
  }

  const normalized = {
    name: definition.name,
    effect: definition.effect,
    canUse: typeof definition.canUse === "function" ? definition.canUse : null,
    canUseMessage: definition.canUseMessage ?? null,
    area: definition.area ?? null,
    requiresFoodPermission: Boolean(definition.requiresFoodPermission),
    shareable: definition.shareable !== false,
    // false: the drink keeps the potions' 3-tick delay but doesn't hold up eating (Wiki: Hunter's mixes).
    eatingDelay: definition.eatingDelay !== false,
    // false: the chugging barrel won't store it (Wiki: Chugging barrel refuses hunter mixes).
    chuggable: definition.chuggable !== false,
    // Drinks with their own animation and messages: { animation, messages(itemId, outcome) } in place of
    // the potion swig and "You have finished your potion.".
    drink: definition.drink ?? null,
    // Whether a dose counts towards tracking_potions_sipped: not for the drinks (registerDrink) or
    // potions kept to one area (the raids', the Blood Moon's, Castle Wars').
    sipped: definition.sipped ?? !definition.area,
    // A beverage (registerDrink): Bottomless Brew does not keep its doses. Potions with an area keep the perk.
    beverage: definition.beverage === true,
    // Spam lines sent before the potion's own drink line (rsprox: the Sanfew serum's immunity lines), or a
    // function (player) that picks them by what the dose is about to do.
    leadLines: Array.isArray(definition.leadLines) || typeof definition.leadLines === "function" ? definition.leadLines : [],
    // Whether automatic vial smashing breaks what the last dose leaves.
    smashable: definition.smashable === true,
    // null: nothing is left once the last dose is drunk.
    emptyItemId: definition.emptyItemId === null
      ? NO_EMPTY_ITEM
      : isItemId(definition.emptyItemId)
        ? definition.emptyItemId
        : DEFAULT_EMPTY_ITEM,
    entries: [],
  };

  for (const chain of definition.chains || []) addChain(normalized, chain, normalized.emptyItemId);

  if (normalized.entries.length > 0) {
    REGISTERED_POTIONS.push(normalized);
  }
}

/** One dose chain (most doses first) of a potion; the last dose leaves `emptyItemId`. */
function addChain(potion, chain, emptyItemId) {
  if (!Array.isArray(chain) || chain.length === 0) {
    return;
  }

  for (let index = 0; index < chain.length; index++) {
    const itemId = chain[index];
    if (!isItemId(itemId)) {
      continue;
    }

    const replacementId = index + 1 < chain.length
      ? chain[index + 1]
      : emptyItemId;

    const entry = {
      potion,
      itemId,
      chain,
      doses: chain.length - index,
      replacementId: isItemId(replacementId)
        ? replacementId
        : emptyItemId,
    };

    POTION_BY_ITEM_ID.set(itemId, entry);
    potion.entries.push(entry);
  }
}

/**
 * "potions:register-copy" `{ name | of, chain, emptyItemId?, pours?, animation? }`: a minigame's own copies
 * of a potion's doses (Last Man Standing's), drunk as the potion called `name` (or the one item `of` is a
 * dose of: Brewing's kegs drink as their glass), each dose leading to the copy's next and the last to
 * `emptyItemId` (the potion's own vessel when left out). `pours: false` keeps them out of pouring
 * (Brewing's kegs answer their own uses); `animation`, a seq id, is the copy's own drinking animation in
 * place of the potion's (Brewing's kegs). Sets `registered`.
 */
function registerCopy(request) {
  const potion = isItemId(request?.of)
    ? POTION_BY_ITEM_ID.get(request.of)?.potion
    : REGISTERED_POTIONS.find((candidate) => candidate.name === request?.name);
  if (!potion || !Array.isArray(request.chain) || request.chain.some((id) => POTION_BY_ITEM_ID.has(id))) return;
  addChain(potion, request.chain, isItemId(request.emptyItemId) ? request.emptyItemId : potion.emptyItemId);
  if (request.pours === false) for (const id of request.chain) POTION_BY_ITEM_ID.get(id).pours = false;
  if (Number.isInteger(request.animation)) for (const id of request.chain) POTION_BY_ITEM_ID.get(id).animation = request.animation;
  request.registered = true;
}

/** Content plugins register their drinks here to share dose handling, cooldowns and permissions. */
function registerContentPotion(request) {
  if (!Array.isArray(request?.chains) || !request.chains.every(Array.isArray)) return;
  const ids = request.chains.flat();
  if (typeof request?.name !== "string" || typeof request.effect !== "function" || !ids.length ||
      ids.some((id) => !isItemId(id) || POTION_BY_ITEM_ID.has(id)) || new Set(ids).size !== ids.length) return;
  registerPotion(request);
  request.registered = true;
}

/** A drink that is not a potion (beers, ales, spirits, teas, wines, cocktails): its dose is no sip. */
function registerDrink(definition) {
  registerPotion({ ...definition, sipped: false, beverage: true });
}

// https://oldschool.runescape.wiki/w/Free-to-play_Ironman_guide#Boosts
registerDrink({ name: "Beer", chains: [[Items.BEER]], emptyItemId: Items.BEER_GLASS,
  drink: { messages: () => ["You drink the beer. You feel slightly reinvigorated...", "...and slightly dizzy too."] },
  requiresFoodPermission: true, shareable: false, effect: (player) => {
    heal(player, 1);
    boostSkill(player, Skill.STRENGTH, 1, 0.02);
    lowerSkillByCurrent(player, Skill.ATTACK, 1, 0.06);
  } });

// Beer tankard (Wiki): heals 4, Strength +(2 + 4% of base), Attack -(2 + 10% of current), the empty
// Tankard left. rsprox captures (local 1001364 tick 3056, at 49 Attack / 63 Strength): human_eat, sound
// 2401, two spam lines, Attack 43, Strength 67. The lines are the recording's (rev 241 910002 tick 3056: "You
// quaff the beer. You feel reinvigorated..." / "...but very dizzy too."); the Wiki's "slightly" is not sent.
registerDrink({ name: "Beer tankard", chains: [[Items.BEER_TANKARD]], emptyItemId: Items.TANKARD,
  drink: { messages: () => ["You quaff the beer. You feel reinvigorated...", "...but very dizzy too."] },
  requiresFoodPermission: true, shareable: false, effect: (player) => {
    heal(player, 4);
    boostSkill(player, Skill.STRENGTH, 2, 0.04);
    lowerSkillByCurrent(player, Skill.ATTACK, 2, 0.1);
  } });

// https://oldschool.runescape.wiki/w/Cider and /w/Brewing
registerDrink({ name: "Cider", chains: [[Items.CIDER]], emptyItemId: Items.BEER_GLASS,
  drink: { messages: () => ["You drink the cider. You feel slightly reinvigorated...", "...and slightly dizzy too."] },
  requiresFoodPermission: true, shareable: false, effect: player => {
    heal(player, 1);
    boostSkill(player, Skill.FARMING, 1, 0);
    lowerSkillByCurrent(player, Skill.ATTACK, 2, 0.02);
    lowerSkillByCurrent(player, Skill.STRENGTH, 2, 0.02);
  } });

/** "You drink the <name>. You feel slightly reinvigorated..." / "...and slightly dizzy too." (spam). */
const reinvigoratedLines = (drinkName) => () => [`You drink the ${drinkName}. You feel slightly reinvigorated...`, "...and slightly dizzy too."];

// Brewed ales, from the Wiki's effects and rsprox captures of each drink (rec 3455 for Asgarnian ale,
// Bandit-HaxUnit's local rsprox recording 20261111T225402-5ab63b4 (revision 242) ticks 9-81 for the rest):
// human_eat, sound 2401, the lines, a beer glass.
/** Asgarnian ale (Wiki): Strength +2, Attack -(2 + 5% of current). */
function drinkAsgarnianAle(player) {
  boostSkill(player, Skill.STRENGTH, 2, 0);
  lowerSkillByCurrent(player, Skill.ATTACK, 2, 0.05);
}
/**
 * Greenman's ale: Herblore +1, Attack, Strength and Defence -(2 + 4% of current). The Wiki says 3; two
 * captures drain 4 at 55-57 (Bandit-HaxUnit's local rsprox recording 20261111T225402-5ab63b4 (revision 242)
 * tick 48) and 5 at 99 (rsprox_transcripts/229/00264.txt, the house ale), which 2 + 4% fits.
 */
function drinkGreenmansAle(player) {
  boostSkill(player, Skill.HERBLORE, 1, 0);
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]) lowerSkillByCurrent(player, skill, 2, 0.04);
}
/** Dragon bitter (Wiki): Strength +2, Attack -(2 + 5% of current); captured 54 -> 50 and 96 -> 90. */
function drinkDragonBitter(player) {
  boostSkill(player, Skill.STRENGTH, 2, 0);
  lowerSkillByCurrent(player, Skill.ATTACK, 2, 0.05);
}
/** Chef's delight (Wiki): Cooking +(1 + 5%), Attack and Strength -(2 + 5% of current); captured 60 -> 64 Cooking. */
function drinkChefsDelight(player) {
  boostSkill(player, Skill.COOKING, 1, 0.05);
  lowerSkillByCurrent(player, Skill.ATTACK, 2, 0.05);
  lowerSkillByCurrent(player, Skill.STRENGTH, 2, 0.05);
}
for (const [name, id, heals, effect, lines] of [
  ["Asgarnian ale", Items.ASGARNIAN_ALE, 1, drinkAsgarnianAle, reinvigoratedLines("ale")],
  ["Greenman's ale", Items.GREENMANS_ALE, 1, drinkGreenmansAle, () => ["You drink the Greenman's Ale.", "It has a strange taste."]],
  ["Dragon bitter", Items.DRAGON_BITTER, 1, drinkDragonBitter, reinvigoratedLines("Dragon Bitter")],
  ["Chef's delight", Items.CHEFS_DELIGHT, 1, drinkChefsDelight, reinvigoratedLines("ale")],
  // Grog (Wiki): heals 3, Strength +(1 + 4% of base), Attack -(3 + 5% of current); captured 50 -> 45, 54 -> 57.
  ["Grog", Items.GROG, 3, (player) => {
    boostSkill(player, Skill.STRENGTH, 1, 0.04);
    lowerSkillByCurrent(player, Skill.ATTACK, 3, 0.05);
  }, reinvigoratedLines("grog")],
]) {
  registerDrink({ name, chains: [[id]], emptyItemId: Items.BEER_GLASS, drink: { messages: lines },
    requiresFoodPermission: true, shareable: false, effect: (player) => { heal(player, heals); effect(player); } });
}

// Ales only a pub sells, from their Wiki pages. Bloody bracer (Rat & Bat, Slepe): heals 2, above the base level too,
// Prayer -(2 + 4%); rsprox.net 90 tick 10435 has both lines, the glass, 94 -> 96 Hitpoints and 95 -> 90 Prayer. Elven dawn (Hefin Inn): heals 1, Agility +1, Strength -1.
// Ours: the 4% is of the current level, as the other ales' are, and elven dawn's lines are the ales'.
registerDrink({ name: "Bloody bracer", chains: [[Items.BLOODY_BRACER]], emptyItemId: Items.BEER_GLASS,
  drink: { messages: () => ["You drink the Bloody Bracer.", "The tincture tastes great, but you feel an evil within you stir."] },
  requiresFoodPermission: true, shareable: false, effect: (player) => {
    heal(player, 2, 2);
    lowerSkillByCurrent(player, Skill.PRAYER, 2, 0.04);
  } });
registerDrink({ name: "Elven dawn", chains: [[Items.ELVEN_DAWN]], emptyItemId: Items.BEER_GLASS,
  drink: { messages: reinvigoratedLines("ale") },
  requiresFoodPermission: true, shareable: false, effect: (player) => {
    heal(player, 1);
    boostSkill(player, Skill.AGILITY, 1, 0);
    lowerSkillByCurrent(player, Skill.STRENGTH, 1, 0);
  } });

// Keg of beer (Wiki): heals 15, Strength +(2 + 10% of base), Attack -(5 + 50% of current). Bandit-HaxUnit's
// local rsprox recording 20261111T225402-5ab63b4 (revision 242) tick 139: viking_keg_drink_full, one spam
// line, sound 2401 twice, the keg gone, Attack 29 -> 10, and a camera shake (3, 0, 20, 2) that a camera reset
// ends 50 ticks later.
const KEG_SWAY_TICKS = 50;
// The reset task has its own key per player: other systems call TaskManager.cancelTasks(player) (quest
// boats, bots) and would otherwise drop the reset and leave the camera swaying.
const KEG_SWAY_KEYS = new WeakMap();
function kegSwayKey(player) {
  if (!KEG_SWAY_KEYS.has(player)) KEG_SWAY_KEYS.set(player, {});
  return KEG_SWAY_KEYS.get(player);
}
function drinkKegOfBeer(player) {
  heal(player, 15);
  boostSkill(player, Skill.STRENGTH, 2, 0.1);
  lowerSkillByCurrent(player, Skill.ATTACK, 5, 0.5);
  Sounds.sendSound(player, Sound.DRINK);
  // Ours: the sway is filed under the atmospheric camera shake setting.
  CameraShake.send(player.getPacketSender(), "atmospheric", 3, 0, 20, 2);
  // Another keg first starts the sway again, replacing the earlier reset.
  const { TaskManager, CountdownTask } = pluginApi.core;
  const key = kegSwayKey(player);
  TaskManager.cancelTasks(key);
  TaskManager.submit(new CountdownTask(key, KEG_SWAY_TICKS, () => {
    KEG_SWAY_KEYS.delete(player);
    player.getPacketSender().sendCameraReset();
  }));
}
/** Logout drops a pending keg reset; the client starts the next session with its camera reset. */
function cancelKegSway({ player }) {
  if (!KEG_SWAY_KEYS.has(player)) return;
  pluginApi.core.TaskManager.cancelTasks(KEG_SWAY_KEYS.get(player));
  KEG_SWAY_KEYS.delete(player);
}
registerDrink({ name: "Keg of beer", chains: [[Items.KEG_OF_BEER_2]], emptyItemId: null,
  drink: { animation: 1330, messages: () => ["You chug the keg. You feel reinvigorated...<br>... but extremely drunk too."] },
  requiresFoodPermission: true, shareable: false, effect: drinkKegOfBeer });

// Spirits (Wiki: Karamjan rum, Vodka, Whisky, Gin, Brandy): heal 5, Strength +(1 + 5% of base),
// Attack -(3 + 2% of current). rsprox captures (recs 4287, 4101, 4291): human_eat, sound 2401, the two
// spam lines, nothing left in the slot, and at 99/99 Attack 95 and Strength 104.
function drinkSpirit(player) {
  heal(player, 5);
  boostSkill(player, Skill.STRENGTH, 1, 0.05);
  lowerSkillByCurrent(player, Skill.ATTACK, 3, 0.02);
}
registerDrink({ name: "Karamjan rum", chains: [[Items.KARAMJAN_RUM], [Items.RUM_5]], emptyItemId: null,
  drink: { messages: () => ["You drink the rum. You feel slightly reinvigorated...", "...and slightly dizzy too."] },
  requiresFoodPermission: true, shareable: false, effect: drinkSpirit });
// Bandit-HaxUnit's local rsprox recording 20261111T225402-5ab63b4 (revision 242), ticks 94-129: "You drink the
// <name>. ..." and nothing left; at base Strength 58, Attack 41 -> 38 and Strength 53 -> 56 (vodka), capped at 61
// (whisky, gin).
for (const [name, id, drinkName] of [["Vodka", Items.VODKA, "vodka"], ["Whisky", Items.WHISKY, "whisky"],
  ["Gin", Items.GIN, "gin"], ["Brandy", Items.BRANDY, "brandy"]]) {
  registerDrink({ name, chains: [[id]], emptyItemId: null,
    drink: { messages: () => [`You drink the ${drinkName}. You feel slightly reinvigorated...`, "...and slightly dizzy too."] },
    requiresFoodPermission: true, shareable: false, effect: drinkSpirit });
}

// Gnome cocktails that make you dizzy, and their Blurberry Bar premades (Wiki pages of each: the
// premades drink "just like" their cocktail). Wizard blizzard: heals 5, Strength +(1 + 6% of base).
// Short green guy: heals 5, Strength +(1 + 5%). Choc saturday: heals 5, Strength +(2 + 5%).
// Blurberry special: heals 7, Strength +(2 + 5%). All lower Attack by 3 + 2% of current and leave a
// cocktail glass. rsprox captures (rec 3467 tick 20092 short green guy, rec 940 tick 10008 drunk
// dragon): sound 2401, the two spam lines (the first ends in a space), a cocktail glass, and at 99/99
// Attack 95 with Strength 104 (short green guy, the Wiki's +5) and 106 (drunk dragon); rec 3467 shows
// human_eat. Ours: drunk dragon's Strength +(2 + 6%), fitted to that +7 at 99 (the Wiki's 2 + 5% gives
// +6); the capture is its only level, so other levels follow the fit.
function gnomeCocktail(heals, strengthFlat, strengthPercent) {
  return (player) => {
    heal(player, heals);
    boostSkill(player, Skill.STRENGTH, strengthFlat, strengthPercent);
    lowerSkillByCurrent(player, Skill.ATTACK, 3, 0.02);
  };
}
for (const [name, ids, effect] of [
  ["Wizard blizzard", [Items.WIZARD_BLIZZARD, Items.PREMADE_WIZ_BLZD, Items.WIZARD_BLIZZARD_7], gnomeCocktail(5, 1, 0.06)],
  ["Short green guy", [Items.SHORT_GREEN_GUY, Items.PREMADE_SGG, Items.SHORT_GREEN_GUY_3], gnomeCocktail(5, 1, 0.05)],
  ["Drunk dragon", [Items.DRUNK_DRAGON, Items.PREMADE_DR_DRAGON, Items.DRUNK_DRAGON_3], gnomeCocktail(5, 2, 0.06)],
  ["Choc saturday", [Items.CHOC_SATURDAY, Items.PREMADE_CHOC_SDY, Items.CHOC_SATURDAY_3], gnomeCocktail(5, 2, 0.05)],
  ["Blurberry special", [Items.BLURBERRY_SPECIAL, Items.PREMADE_BLURB_SP, Items.BLURBERRY_SPECIAL_3], gnomeCocktail(7, 2, 0.05)],
]) {
  registerDrink({ name, chains: ids.map((id) => [id]), emptyItemId: Items.COCKTAIL_GLASS,
    drink: { messages: () => ["You drink the cocktail. It tastes great, ", "although you feel slightly dizzy."] },
    requiresFoodPermission: true, shareable: false, effect });
}

// Poison chalice (https://oldschool.runescape.wiki/w/Poison_chalice): one of seven results, by the page's
// odds in 32, each with its line, and a cocktail glass left. No recording drinks one; its lines are spam as
// the kebab's same "very dodgy" line is (rsprox.net 1104 tick 20583).
/** Heals `percent` of base Hitpoints, never above base. */
function chaliceHeal(player, percent) {
  heal(player, Math.floor((getMaxLevel(player, Skill.HITPOINTS) * percent) / 100));
}
/** Takes `amount` Hitpoints, or none where that would kill (Wiki: "nullified at low health"). */
function chaliceHurt(player, amount) {
  const left = getCurrentLevel(player, Skill.HITPOINTS) - amount;
  if (left > 0) player.setHitpoints(left);
}
/**
 * The worst result's damage: the most of 49, 39, 29, 19 and 9 that leaves 3 Hitpoints, else none. The page says
 * only "up to 49"; the steps fit every hit a player reports on its talk page (39 at 42, 49 and 50 Hitpoints,
 * 49 at 58, 9 at 14 and 15).
 */
function chaliceWorstDamage(hitpoints) {
  return [49, 39, 29, 19, 9].find((damage) => hitpoints - damage >= 3) ?? 0;
}
const CHALICE_COMBAT_SKILLS = [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE];
const CHALICE_RESULTS = [
  { weight: 9, line: "You feel a lot better.", apply: (player) => {
    chaliceHeal(player, 15);
    boostSkill(player, Skill.THIEVING, 1, 0);
  } },
  { weight: 8, line: "You feel a little strange.", apply: (player) => {
    for (const skill of CHALICE_COMBAT_SKILLS) lowerSkillByCurrent(player, skill, 1, 0);
    boostSkill(player, Skill.CRAFTING, 1, 0);
  } },
  { weight: 7, line: "It has a slight taste of apricot.", apply: () => {} },
  { weight: 4, line: "It heals some health.", apply: (player) => chaliceHeal(player, 5) },
  { weight: 2, line: "That tasted a bit dodgy. You feel a bit ill.", apply: (player) =>
    chaliceHurt(player, Math.floor((getMaxLevel(player, Skill.HITPOINTS) * 5) / 100)) },
  // Ours: each skill rolls its own 1 to 3.
  { weight: 1, line: "That tasted very dodgy. You feel very ill.", apply: (player) => {
    chaliceHurt(player, chaliceWorstDamage(getCurrentLevel(player, Skill.HITPOINTS)));
    for (const skill of CHALICE_COMBAT_SKILLS) lowerSkillByCurrent(player, skill, 1 + Math.floor(Math.random() * 3), 0);
  } },
  { weight: 1, line: "Wow! That was amazing! You feel really invigorated.", apply: (player) => {
    chaliceHeal(player, 30);
    for (const skill of CHALICE_COMBAT_SKILLS) boostSkill(player, skill, 4, 0);
  } },
];
/** Rolls a result, applies it and returns its line. */
function drinkPoisonChalice(player) {
  let roll = Math.floor(Math.random() * CHALICE_RESULTS.reduce((sum, { weight }) => sum + weight, 0));
  const result = CHALICE_RESULTS.find(({ weight }) => (roll -= weight) < 0);
  result.apply(player);
  return result.line;
}
registerDrink({ name: "Poison chalice", chains: [[Items.POISON_CHALICE]], emptyItemId: Items.COCKTAIL_GLASS,
  drink: { messages: (_itemId, line) => [line] },
  requiresFoodPermission: true, shareable: false, effect: drinkPoisonChalice });

// Sailing drinks (Wiki pages of each; they heal nothing). rsprox captures (rec 237/04103, the same
// session for all): human_eat, sound 2401, two spam lines, the glass left. The cocktails drain
// Attack, Strength, Defence and Sailing 2 + 2% of current (captured 99 -> 96, 97 -> 94) and boost one
// skill by 1; the keg ales are flat (Whirlpool surprise Sailing 96 -> 99, Cooking 99 -> 101, Agility
// 99 -> 97; Horizon's lure Sailing +4, Thieving -2; Trawler's trust Fishing +2, Attack 98 -> 96;
// Perildance bitter Strength and Ranged +2, Magic 99 -> 97; Kraken ink stout Magic 98 -> 100, Attack
// 98 -> 96). Ours: Sailing +1 on Perildance bitter and Kraken ink stout, +2 on Trawler's trust (the
// Wiki's values; the capture's Sailing was already boosted by another drink), and the Wiki's missing
// Attack -2 on the stout (captured).
function sailingCocktail(boosted) {
  return (player) => {
    boostSkill(player, boosted, 1, 0);
    for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.SAILING]) lowerSkillByCurrent(player, skill, 2, 0.02);
  };
}
function flatDrink(boosts, drains) {
  return (player) => {
    for (const [skill, amount] of boosts) boostSkill(player, skill, amount, 0);
    for (const [skill, amount] of drains) lowerSkillByCurrent(player, skill, amount, 0);
  };
}
for (const [name, id, emptyItemId, lines, effect] of [
  ["Barnacle blaster", Items.BARNACLE_BLASTER, Items.COCKTAIL_GLASS,
    ["You drink the Barnacle blaster.", "It has a bit of a crunch to it."], sailingCocktail(Skill.FISHING)],
  ["Kraken colada", Items.KRAKEN_COLADA, Items.COCKTAIL_GLASS,
    ["You drink the Kraken colada.", "You find yourself feeling rather woozy."], sailingCocktail(Skill.SLAYER)],
  ["Sailor's mirage", Items.SAILORS_MIRAGE, Items.COCKTAIL_GLASS,
    ["You drink the Sailor's mirage.", "You feel something sharp in your mouth."], sailingCocktail(Skill.HUNTER)],
  ["Whirlpool surprise", Items.WHIRLPOOL_SURPRISE, Items.BEER_GLASS,
    ["You drink the rum cocktail. It tastes great!", "You feel inspired to both cook and sail!"],
    flatDrink([[Skill.COOKING, 2], [Skill.SAILING, 3]], [[Skill.AGILITY, 2]])],
  ["Horizon's lure", Items.HORIZONS_LURE, Items.BEER_GLASS,
    ["You drink the rich golden ale. It tastes like a fond memory.", "You feel optimistic about the future."],
    flatDrink([[Skill.SAILING, 4]], [[Skill.THIEVING, 2]])],
  ["Trawler's trust", Items.TRAWLERS_TRUST, Items.BEER_GLASS,
    ["You drink the refreshing beer. It tastes foamy and salty.", "You feel at one with the sea!"],
    flatDrink([[Skill.SAILING, 2], [Skill.FISHING, 2]], [[Skill.ATTACK, 2]])],
  ["Perildance bitter", Items.PERILDANCE_BITTER, Items.BEER_GLASS,
    ["You drink the deep red bitter. It tastes paradoxically sweet!", "You feel your muscles bulge and your sight become sharp!"],
    flatDrink([[Skill.SAILING, 1], [Skill.STRENGTH, 2], [Skill.RANGED, 2]], [[Skill.MAGIC, 2]])],
  ["Kraken ink stout", Items.KRAKEN_INK_STOUT, Items.BEER_GLASS,
    ["You drink the rich stout. It thickly coats the back of your throat.", "Somehow you feel more adept at magic."],
    flatDrink([[Skill.SAILING, 1], [Skill.MAGIC, 2]], [[Skill.ATTACK, 2]])],
]) {
  registerDrink({ name, chains: [[id]], emptyItemId, drink: { messages: () => lines },
    requiresFoodPermission: true, shareable: false, effect });
}

// Varlamore wines (Wiki item pages): each heals 16, boosts one skill by 1 (Tonameyo white restores 1
// Prayer instead) and drains Attack by 5 and one skill by 1. rsprox capture (rsprox.net 4101, tick
// 1138, Blackbird red at 99s): human_eat, sound 2401, the Wiki's line as two spam messages, the glass
// gone with nothing left, Attack 99 -> 94, Slayer 99 -> 98, Hunter 99 -> 100. The same recording
// drinks a Chilhuac red (tick 2837: Attack 94, Cooking 98, Firemaking 100) and a Tonameyo white (tick
// 3413: Attack 89 -> 84, a flat 5; Thieving 98; no Prayer change at full Prayer), with the same lines. Principum red, Fortis
// ash white and Xochipaltic rosé have a Drink op but no known effect (the Wiki: not obtainable).
function varlamoreWine(boosted, drained) {
  return (player) => {
    heal(player, 16);
    if (boosted === Skill.PRAYER) restorePrayer(player, 1, 0);
    else boostSkill(player, boosted, 1, 0);
    lowerSkillByCurrent(player, Skill.ATTACK, 5, 0);
    lowerSkillByCurrent(player, drained, 1, 0);
  };
}
// Varlamore ales and liquor (Wiki item pages; no capture drinks them). Ours: their Wiki line is sent
// as two spam messages, as the captured wines' are, and nothing is left, as the wines leave nothing.
/** Sunbeam ale: heals 1, Agility and Strength +1, Attack -(1 + 5% of current). */
function drinkSunbeamAle(player) {
  heal(player, 1);
  boostSkill(player, Skill.AGILITY, 1, 0);
  boostSkill(player, Skill.STRENGTH, 1, 0);
  lowerSkillByCurrent(player, Skill.ATTACK, 1, 0.05);
}
/** Steamforge brew: heals 1, Mining and Magic +1, Attack and Defence -(2 + 5% of current). */
function drinkSteamforgeBrew(player) {
  heal(player, 1);
  boostSkill(player, Skill.MINING, 1, 0);
  boostSkill(player, Skill.MAGIC, 1, 0);
  lowerSkillByCurrent(player, Skill.ATTACK, 2, 0.05);
  lowerSkillByCurrent(player, Skill.DEFENCE, 2, 0.05);
}
/**
 * Trapper's tipple (Wiki item page; heals 1 from the Wiki's Ale table): Hunter +2, Strength -1,
 * Attack -2, all flat.
 */
function drinkTrappersTipple(player) {
  heal(player, 1);
  boostSkill(player, Skill.HUNTER, 2, 0);
  lowerSkillByCurrent(player, Skill.STRENGTH, 1, 0);
  lowerSkillByCurrent(player, Skill.ATTACK, 2, 0);
}
/** Moon-lite: heals 5, Strength +(1 + 5%), Attack -(1 + 5% of current). */
function drinkMoonLite(player) {
  heal(player, 5);
  boostSkill(player, Skill.STRENGTH, 1, 0.05);
  lowerSkillByCurrent(player, Skill.ATTACK, 1, 0.05);
}
/** Sun-shine: heals 5, Strength +(1 + 5%), Attack -4. */
function drinkSunShine(player) {
  heal(player, 5);
  boostSkill(player, Skill.STRENGTH, 1, 0.05);
  lowerSkillByCurrent(player, Skill.ATTACK, 4, 0);
}
for (const [name, id, lines, effect] of [
  ["Blackbird red", Items.BLACKBIRD_RED, ["You drink the Blackbird red.", "Rich flavours flutter across your tongue."],
    varlamoreWine(Skill.HUNTER, Skill.SLAYER)],
  ["Chilhuac red", Items.CHILHUAC_RED, ["You drink the Chilhuac red.", "You feel a warmth spreading through you."],
    varlamoreWine(Skill.FIREMAKING, Skill.COOKING)],
  ["Eclipse red", Items.ECLIPSE_RED, ["You drink the Eclipse red.", "It tastes great, but maybe not 1,000 coins great."],
    varlamoreWine(Skill.WOODCUTTING, Skill.FLETCHING)],
  ["Ixcoztic white", Items.IXCOZTIC_WHITE, ["You drink the Ixcoztic white.", "The citrusy profile perfectly energises your palate."],
    varlamoreWine(Skill.FARMING, Skill.HERBLORE)],
  ["Metztonalli white", Items.METZTONALLI_WHITE, ["You drink the Metztonalli white.", "You find yourself feeling refreshed."],
    varlamoreWine(Skill.RUNECRAFTING, Skill.FIREMAKING)],
  ["Tonameyo white", Items.TONAMEYO_WHITE, ["You drink the Tonameyo white.", "You feel a divine warmth surround you."],
    varlamoreWine(Skill.PRAYER, Skill.THIEVING)],
  ["Chichilihui rosé", Items.CHICHILIHUI_ROS, ["You drink the Chichilihui rosé.", "A graceful calmness settles over you."],
    varlamoreWine(Skill.HERBLORE, Skill.FARMING)],
  ["Imperial rosé", Items.IMPERIAL_ROS, ["You drink the Imperial rosé.", "You find yourself captivated by the complex flavours."],
    varlamoreWine(Skill.SLAYER, Skill.AGILITY)],
  ["Sunbeam ale", Items.SUNBEAM_ALE, ["You drink the Sunbeam ale.", "It tastes wonderful and leaves you feeling energised."],
    drinkSunbeamAle],
  ["Steamforge brew", Items.STEAMFORGE_BREW, ["You drink the Steamforge brew.", "It has an odd metallic taste to it."],
    drinkSteamforgeBrew],
  ["Trapper's tipple", Items.TRAPPERS_TIPPLE,
    ["You drink the Trapper's Tipple and feel ready to catch some creatures.", "You feel less able to fight said creatures."],
    drinkTrappersTipple],
  ["Moon-lite", Items.MOON_LITE, ["You drink the Moonlite.", "It's very strong and leaves you feeling a bit dizzy."], drinkMoonLite],
  ["Sun-shine", Items.SUN_SHINE, ["You drink the Sunshine.", "It's got quite the kick to it!"], drinkSunShine],
]) {
  registerDrink({ name, chains: [[id]], emptyItemId: null, drink: { messages: () => lines },
    requiresFoodPermission: true, shareable: false, effect });
}

// Lizardkicker, the Shayzien ale from The Cloak and Stagger (Wiki item page and the Ale table; no
// capture drinks one): heals 0, Ranged +4, Strength and Magic -(2 + 4%), and the page's one line.
// Ours: the line is a spam message like the other bar drinks', and nothing is left (the Wiki names no
// glass; its options are Drink and Drop).
registerDrink({ name: "Lizardkicker", chains: [[Items.LIZARDKICKER]], emptyItemId: null,
  drink: { messages: () => ["You drink the Lizardkicker. It tastes like swampwater, but you feel like your eyesight has improved slightly."] },
  requiresFoodPermission: true, shareable: false,
  effect: (player) => {
    boostSkill(player, Skill.RANGED, 4, 0);
    lowerSkillByCurrent(player, Skill.STRENGTH, 2, 0.04);
    lowerSkillByCurrent(player, Skill.MAGIC, 2, 0.04);
  } });

// POH refreshments use the same consumption, cooldown and stat-boost rules as potions, with the
// cup's own drinking animation and messages (rsprox captures: human_drink_from_teacup_*, "You drink
// the cup of (milky) tea.", "You feel refreshed and ready for more building.").
for (const [id, cup, boost, animation] of [[Items.CUP_OF_TEA_9, Items.EMPTY_CUP_3, 1, 3702],
  [Items.CUP_OF_TEA_11, Items.PORCELAIN_CUP_2, 2, 3703], [Items.CUP_OF_TEA_13, Items.PORCELAIN_CUP_3, 3, 3704]]) {
  registerDrink({ name: "Cup of tea", chains: [[id], [id + 1]], emptyItemId: cup,
    requiresFoodPermission: true, effect: player => boostSkill(player, Skill.CONSTRUCTION, boost, 0),
    // rsprox: the first line is a game message, the second spam.
    drink: { animation, messages: (itemId) => [{ text: itemId === id ? "You drink the cup of tea." : "You drink the cup of milky tea.", game: true }, "You feel refreshed and ready for more building."] } });
}
// The house's own ales. The house Greenman's ale, Dragon bitter and cider are captured
// (rsprox_transcripts/229/00264.txt); Ours: the house Beer, Asgarnian ale and Chef's delight are taken
// to send their stock ale's lines, as the captured Greenman's ale and Dragon bitter do.
for (const [id, effect, emptyItemId = Items.BEER_GLASS_4, lines = undefined] of [
  [Items.BEER_3, player => { boostSkill(player, Skill.STRENGTH, 1, 0.02); lowerSkillByCurrent(player, Skill.ATTACK, 1, 0.06); }, undefined, reinvigoratedLines("beer")],
  [Items.CIDER_3, player => { boostSkill(player, Skill.FARMING, 1, 0); lowerSkillByCurrent(player, Skill.ATTACK, 2, 0); lowerSkillByCurrent(player, Skill.STRENGTH, 2, 0); }, undefined,
    // rsprox_transcripts/229/00264.txt (poh_cider): two spaces after the first sentence.
    () => ["You drink the cider.  You feel slightly reinvigorated...", "...and slightly dizzy too."]],
  [Items.ASGARNIAN_ALE_3, drinkAsgarnianAle, undefined, reinvigoratedLines("ale")],
  [Items.GREENMANS_ALE_3, drinkGreenmansAle, undefined, () => ["You drink the Greenman's Ale.", "It has a strange taste."]],
  [Items.DRAGON_BITTER_3, drinkDragonBitter, undefined, reinvigoratedLines("Dragon Bitter")],
  [Items.CHEFS_DELIGHT_3, drinkChefsDelight, undefined, reinvigoratedLines("ale")],
]) {
  registerDrink({ name: "House ale", chains: [[id]], emptyItemId, drink: lines ? { messages: lines } : undefined,
    requiresFoodPermission: true, effect: player => { heal(player, 1); effect(player); } });
}

// Four stock ales, each under its own name (the item's), as the mature brews below are. Each heals 1.
for (const [name, id, effect, lines] of [
  // Wiki: Wizard's mind bomb +2/+3 Magic, -1/-5 Attack, Strength and Defence. Its lines are captured
  // (Bandit-HaxUnit's local rsprox recording 20261111T225402-5ab63b4 (revision 242) tick 9: Magic 70 -> 73,
  // Attack 64 -> 60, Defence 61 -> 57, Strength 58 -> 55).
  ["Wizard's mind bomb", Items.WIZARDS_MIND_BOMB, player => { boostSkill(player, Skill.MAGIC, 2, 0.02); for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]) lowerSkillByCurrent(player, skill, 1, 0.05); },
    () => ["You drink the Wizard's Mind Bomb.", "You feel very strange."]],
  // Wiki: Dwarven stout +1 Mining and Smithing, -4% - 2 Attack, Strength and Defence; its lines are the Wiki's.
  ["Dwarven stout", Items.DWARVEN_STOUT, player => { boostSkill(player, Skill.MINING, 1, 0); boostSkill(player, Skill.SMITHING, 1, 0); for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]) lowerSkillByCurrent(player, skill, 2, 0.04); },
    () => ["You drink the Dwarven Stout. It tastes foul.", "It tastes pretty strong too."]],
  // Wiki: Axeman's folly +1 Woodcutting, -3 Attack and Strength. Ours: no Wiki page or rsprox.net
  // recording gives its lines, so it sends the ale line Asgarnian ale and Chef's delight send.
  ["Axeman's folly", Items.AXEMANS_FOLLY, player => { boostSkill(player, Skill.WOODCUTTING, 1, 0); for (const skill of [Skill.ATTACK, Skill.STRENGTH]) lowerSkillByCurrent(player, skill, 3, 0); },
    reinvigoratedLines("ale")],
  // Wiki: Bandit's brew +1 Thieving and Attack, -6% - 3 Strength and Defence. Ours: no Wiki revision or
  // rsprox.net recording gives its lines, so it sends the ale line Asgarnian ale and Chef's delight send.
  ["Bandit's brew", Items.BANDITS_BREW, player => { boostSkill(player, Skill.THIEVING, 1, 0); boostSkill(player, Skill.ATTACK, 1, 0); for (const skill of [Skill.STRENGTH, Skill.DEFENCE]) lowerSkillByCurrent(player, skill, 3, 0.06); },
    reinvigoratedLines("ale")],
]) {
  registerDrink({ name, chains: [[id]], emptyItemId: Items.BEER_GLASS, drink: { messages: lines },
    requiresFoodPermission: true, effect: player => { heal(player, 1); effect(player); } });
}

// Wiki: Moonlight mead heals 4 (mature 6) with no boosts or drains. Its two lines are spam (rsprox.net
// rec 365, rev 231); the mature mead's are not recorded, so it keeps the young mead's, as the other
// mature brews keep theirs (Ours).
const moonlightMeadLines = () => ["You drink the foul smelling brew.", "It tastes like something just died in your mouth."];
registerDrink({ name: "Moonlight mead", chains: [[Items.MOONLIGHT_MEAD]], emptyItemId: Items.BEER_GLASS,
  drink: { messages: moonlightMeadLines }, requiresFoodPermission: true, effect: (player) => heal(player, 4) });
registerDrink({ name: "Moonlight mead(m)", chains: [[Items.MOONLIGHT_MEAD_M_]], emptyItemId: Items.BEER_GLASS,
  drink: { messages: moonlightMeadLines }, requiresFoodPermission: true, effect: (player) => heal(player, 6) });
// Blood pint (Wiki): Attack and Strength +(4% + 2), Magic and Prayer -(4% + 2), no heal. rsprox.net rec
// 3056 (rev 231) tick 948 at 99s: human_eat, sound 2401, the two spam lines, a beer glass left, Attack and
// Strength 104, Prayer and Magic 94. The drain is of the base level: rec 1864 (rev 227) tick 3825 takes
// Magic 103 -> 98, where 4% of the current level would take 6.
registerDrink({ name: "Blood pint", chains: [[Items.BLOOD_PINT]], emptyItemId: Items.BEER_GLASS,
  drink: { messages: () => ["You drink the Blood Pint.", "It tastes unsurprisingly awful and makes you feel a bit sick."] },
  requiresFoodPermission: true, shareable: false, effect: (player) => {
    for (const skill of [Skill.ATTACK, Skill.STRENGTH]) boostSkill(player, skill, 2, 0.04);
    for (const skill of [Skill.MAGIC, Skill.PRAYER]) lowerSkillByMax(player, skill, 2, 0.04);
  } });
// Wiki: Slayer's respite boosts Slayer by 2 (mature 4) and drains Attack and
// Strength by floor(current * 0.02) + 2 (mature + 3); it heals 1 (mature 2). Ours: no Wiki page or
// rsprox.net recording gives their lines, so both send the ale line Asgarnian ale and Chef's delight
// send.
registerDrink({ name: "Slayer's respite", chains: [[Items.SLAYERS_RESPITE]], emptyItemId: Items.BEER_GLASS,
  drink: { messages: reinvigoratedLines("ale") }, requiresFoodPermission: true, effect: (player) => {
    heal(player, 1);
    boostSkill(player, Skill.SLAYER, 2, 0);
    for (const skill of [Skill.ATTACK, Skill.STRENGTH]) lowerSkillByCurrent(player, skill, 2, 0.02);
  } });
registerDrink({ name: "Slayer's respite(m)", chains: [[Items.SLAYERS_RESPITE_M_]], emptyItemId: Items.BEER_GLASS,
  drink: { messages: reinvigoratedLines("ale") }, requiresFoodPermission: true, effect: (player) => {
    heal(player, 2);
    boostSkill(player, Skill.SLAYER, 4, 0);
    for (const skill of [Skill.ATTACK, Skill.STRENGTH]) lowerSkillByCurrent(player, skill, 3, 0.02);
  } });

// Mature brews (Wiki: Brewing's table): one more of the boost and healing than the young brew, and one
// more drain at the base, except Dragon bitter(m), whose drain is the young one's. No recording drinks
// one, so each keeps its young brew's lines.
const DRAIN_ATTACK_STRENGTH = [Skill.ATTACK, Skill.STRENGTH];
const DRAIN_MELEE = [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE];
for (const [name, id, effect, lines] of [
  ["Asgarnian ale(m)", Items.ASGARNIAN_ALE_M_, player => { boostSkill(player, Skill.STRENGTH, 3, 0); lowerSkillByCurrent(player, Skill.ATTACK, 3, 0.05); },
    reinvigoratedLines("ale")],
  ["Greenman's ale(m)", Items.GREENMANS_ALE_M_, player => { boostSkill(player, Skill.HERBLORE, 2, 0); for (const skill of DRAIN_MELEE) lowerSkillByCurrent(player, skill, 3, 0.04); },
    () => ["You drink the Greenman's Ale.", "It has a strange taste."]],
  ["Dragon bitter(m)", Items.DRAGON_BITTER_M_, player => { boostSkill(player, Skill.STRENGTH, 3, 0); lowerSkillByCurrent(player, Skill.ATTACK, 2, 0.05); },
    reinvigoratedLines("Dragon Bitter")],
  ["Dwarven stout(m)", Items.DWARVEN_STOUT_M_, player => {
    boostSkill(player, Skill.MINING, 2, 0);
    boostSkill(player, Skill.SMITHING, 2, 0);
    for (const skill of DRAIN_MELEE) lowerSkillByCurrent(player, skill, 3, 0.04);
  }, () => ["You drink the Dwarven Stout. It tastes foul.", "It tastes pretty strong too."]],
  ["Axeman's folly(m)", Items.AXEMANS_FOLLY_M_, player => { boostSkill(player, Skill.WOODCUTTING, 2, 0); for (const skill of DRAIN_ATTACK_STRENGTH) lowerSkillByCurrent(player, skill, 3, 0.02); },
    reinvigoratedLines("ale")],
  ["Chef's delight(m)", Items.CHEFS_DELIGHT_M_, player => { boostSkill(player, Skill.COOKING, 2, 0.05); for (const skill of DRAIN_ATTACK_STRENGTH) lowerSkillByCurrent(player, skill, 3, 0.05); },
    reinvigoratedLines("ale")],
  ["Mature wmb", Items.MATURE_WMB, player => { boostSkill(player, Skill.MAGIC, 3, 0.02); for (const skill of DRAIN_MELEE) lowerSkillByCurrent(player, skill, 2, 0.05); },
    () => ["You drink the Wizard's Mind Bomb.", "You feel very strange."]],
  ["Mature cider", Items.MATURE_CIDER, player => { boostSkill(player, Skill.FARMING, 2, 0); for (const skill of DRAIN_ATTACK_STRENGTH) lowerSkillByCurrent(player, skill, 3, 0.02); },
    () => ["You drink the cider. You feel slightly reinvigorated...", "...and slightly dizzy too."]],
]) {
  registerDrink({ name, chains: [[id]], emptyItemId: Items.BEER_GLASS, drink: { messages: lines },
    requiresFoodPermission: true, shareable: false, effect: player => { heal(player, 2); effect(player); } });
}

// Core combat/stat potions.
registerPotion({
  name: "Attack potion",
  chains: [doseChain("ATTACK_POTION_4_", "ATTACK_POTION_3_", "ATTACK_POTION_2_", "ATTACK_POTION_1_")],
  effect: (player) => boostSkill(player, Skill.ATTACK, 3, 0.1),
});
registerPotion({
  name: "Strength potion",
  chains: [doseChain("STRENGTH_POTION_4_", "STRENGTH_POTION_3_", "STRENGTH_POTION_2_", "STRENGTH_POTION_1_")],
  effect: (player) => boostSkill(player, Skill.STRENGTH, 3, 0.1),
});
registerPotion({
  name: "Defence potion",
  chains: [doseChain("DEFENCE_POTION_4_", "DEFENCE_POTION_3_", "DEFENCE_POTION_2_", "DEFENCE_POTION_1_")],
  effect: (player) => boostSkill(player, Skill.DEFENCE, 3, 0.1),
});
registerPotion({
  name: "Combat potion",
  chains: [
    doseChain("COMBAT_POTION_4_", "COMBAT_POTION_3_", "COMBAT_POTION_2_", "COMBAT_POTION_1_"),
    doseChain("COMBAT_POTION_4__2", "COMBAT_POTION_3__2", "COMBAT_POTION_2__2", "COMBAT_POTION_1__2"),
  ],
  effect: (player) => {
    boostSkill(player, Skill.ATTACK, 3, 0.1);
    boostSkill(player, Skill.STRENGTH, 3, 0.1);
  },
});
registerPotion({
  name: "Super attack",
  chains: [doseChain("SUPER_ATTACK_4_", "SUPER_ATTACK_3_", "SUPER_ATTACK_2_", "SUPER_ATTACK_1_")],
  effect: (player) => boostSkill(player, Skill.ATTACK, 5, 0.15),
});
registerPotion({
  name: "Super strength",
  chains: [doseChain("SUPER_STRENGTH_4_", "SUPER_STRENGTH_3_", "SUPER_STRENGTH_2_", "SUPER_STRENGTH_1_")],
  effect: (player) => boostSkill(player, Skill.STRENGTH, 5, 0.15),
});
registerPotion({
  name: "Super defence",
  chains: [doseChain("SUPER_DEFENCE_4_", "SUPER_DEFENCE_3_", "SUPER_DEFENCE_2_", "SUPER_DEFENCE_1_")],
  effect: (player) => boostSkill(player, Skill.DEFENCE, 5, 0.15),
});
registerPotion({
  name: "Super combat potion",
  chains: [
    doseChain("SUPER_COMBAT_POTION_4_", "SUPER_COMBAT_POTION_3_", "SUPER_COMBAT_POTION_2_", "SUPER_COMBAT_POTION_1_"),
    doseChain("SUPER_COMBAT_POTION_4__2", "SUPER_COMBAT_POTION_3__2", "SUPER_COMBAT_POTION_2__2", "SUPER_COMBAT_POTION_1__2"),
  ],
  effect: (player) => {
    boostSkill(player, Skill.ATTACK, 5, 0.15);
    boostSkill(player, Skill.STRENGTH, 5, 0.15);
    boostSkill(player, Skill.DEFENCE, 5, 0.15);
  },
});
registerPotion({
  name: "Rank frothy potion",
  chains: [doseChain("RANK_FROTHY_POTION_4_", "RANK_FROTHY_POTION_3_", "RANK_FROTHY_POTION_2_", "RANK_FROTHY_POTION_1_")],
  emptyItemId: null,
  area: "vampyrium",
  // Its one recorded spam line, and nothing after it: no doses left or finished line (rsprox 239/04272.txt).
  drink: { messages: () => ["You drink the rank frothy potion. You feel oddly powerful."] },
  effect: applyRankFrothyPotion,
});
registerPotion({
  name: "Foul chunky potion",
  chains: [doseChain("FOUL_CHUNKY_POTION_4_", "FOUL_CHUNKY_POTION_3_", "FOUL_CHUNKY_POTION_2_", "FOUL_CHUNKY_POTION_1_")],
  emptyItemId: null,
  area: "vampyrium",
  // Its one recorded spam line, and nothing after it: no doses left or finished line (rsprox 239/04272.txt).
  drink: { messages: () => ["You drink the foul chunky potion. You feel oddly reinvigorated."] },
  effect: applyFoulChunkyPotion,
});
registerPotion({
  name: "Rancid slimy potion",
  chains: [doseChain("RANCID_SLIMY_POTION_4_", "RANCID_SLIMY_POTION_3_", "RANCID_SLIMY_POTION_2_", "RANCID_SLIMY_POTION_1_")],
  emptyItemId: null,
  area: "vampyrium",
  // Its one recorded spam line, and nothing after it: no doses left or finished line (rsprox 239/04272.txt).
  drink: { messages: () => ["You drink the rancid slimy potion. You feel oddly robust."] },
  effect: applyRancidSlimyPotion,
});
registerPotion({
  name: "Jar of congealed blood",
  chains: [[Items.JAR_OF_CONGEALED_BLOOD]],
  emptyItemId: null,
  area: "vampyrium",
  // Its one recorded spam line, and nothing after it: no doses left or finished line (rsprox 239/04272.txt).
  drink: { messages: () => ["You eat the congealed blood. It tastes better than expected and leaves you feeling fully refreshed."] },
  effect: applyJarOfCongealedBlood,
});
registerPotion({
  name: "Ranging potion",
  chains: [
    doseChain("RANGING_POTION_4_", "RANGING_POTION_3_", "RANGING_POTION_2_", "RANGING_POTION_1_"),
    doseChain("RANGING_POTION_4__2", "RANGING_POTION_3__2", "RANGING_POTION_2__2", "RANGING_POTION_1__2"),
  ],
  effect: (player) => boostSkill(player, Skill.RANGED, 4, 0.1),
});
registerPotion({
  name: "Super ranging potion",
  chains: [doseChain("SUPER_RANGING_4_", "SUPER_RANGING_3_", "SUPER_RANGING_2_", "SUPER_RANGING_1_")],
  effect: (player) => boostSkill(player, Skill.RANGED, 5, 0.15),
});
registerPotion({
  name: "Magic potion",
  chains: [doseChain("MAGIC_POTION_4_", "MAGIC_POTION_3_", "MAGIC_POTION_2_", "MAGIC_POTION_1_")],
  effect: (player) => boostSkill(player, Skill.MAGIC, 4, 0),
});
registerPotion({
  name: "Super magic potion",
  chains: [doseChain("SUPER_MAGIC_POTION_4_", "SUPER_MAGIC_POTION_3_", "SUPER_MAGIC_POTION_2_", "SUPER_MAGIC_POTION_1_")],
  effect: (player) => boostSkill(player, Skill.MAGIC, 5, 0.15),
});
registerPotion({
  name: "Bastion potion",
  chains: [doseChain("BASTION_POTION_4_", "BASTION_POTION_3_", "BASTION_POTION_2_", "BASTION_POTION_1_")],
  // Wiki Bastion potion: Ranged as a Ranging potion (4 + 10%), Defence as a super defence potion (5 + 15%).
  effect: (player) => {
    boostSkill(player, Skill.RANGED, 4, 0.1);
    boostSkill(player, Skill.DEFENCE, 5, 0.15);
  },
});
registerPotion({
  name: "Battlemage potion",
  chains: [doseChain("BATTLEMAGE_POTION_4_", "BATTLEMAGE_POTION_3_", "BATTLEMAGE_POTION_2_", "BATTLEMAGE_POTION_1_")],
  // Wiki Battlemage potion: Magic as a Magic potion (a flat 4), Defence as a super defence potion (5 + 15%).
  effect: (player) => {
    boostSkill(player, Skill.MAGIC, 4, 0);
    boostSkill(player, Skill.DEFENCE, 5, 0.15);
  },
});

registerPotion({
  name: "Prayer potion",
  chains: [
    doseChain("PRAYER_POTION_4_", "PRAYER_POTION_3_", "PRAYER_POTION_2_", "PRAYER_POTION_1_"),
    doseChain("PRAYER_POTION_4__2", "PRAYER_POTION_3__2", "PRAYER_POTION_2__2", "PRAYER_POTION_1__2"),
    doseChain("PRAYER_POTION_4__3", "PRAYER_POTION_3__3", "PRAYER_POTION_2__3", "PRAYER_POTION_1__3"),
  ],
  effect: (player) => applyPrayerRestore(player, false),
});
// Wiki: one Prayer point every 12 ticks for 8 minutes; cannot be shared or mixed.
registerPotion({
  name: "Prayer regeneration potion",
  chains: [[
    Items.PRAYER_REGENERATION_POTION_4_,
    Items.PRAYER_REGENERATION_POTION_3_,
    Items.PRAYER_REGENERATION_POTION_2_,
    Items.PRAYER_REGENERATION_POTION_1_,
  ]],
  shareable: false,
  effect: applyPrayerRegeneration,
});
registerPotion({
  name: "Restore potion",
  chains: [doseChain("RESTORE_POTION_4_", "RESTORE_POTION_3_", "RESTORE_POTION_2_", "RESTORE_POTION_1_")],
  effect: applyRestorePotion,
});
registerPotion({
  name: "Super restore",
  chains: [
    doseChain("SUPER_RESTORE_4_", "SUPER_RESTORE_3_", "SUPER_RESTORE_2_", "SUPER_RESTORE_1_"),
    doseChain("SUPER_RESTORE_4__2", "SUPER_RESTORE_3__2", "SUPER_RESTORE_2__2", "SUPER_RESTORE_1__2"),
    doseChain("BLIGHTED_SUPER_RESTORE_4_", "BLIGHTED_SUPER_RESTORE_3_", "BLIGHTED_SUPER_RESTORE_2_", "BLIGHTED_SUPER_RESTORE_1_"),
  ],
  effect: applySuperRestore,
});
registerPotion({
  name: "Saradomin brew",
  chains: [
    doseChain("SARADOMIN_BREW_4_", "SARADOMIN_BREW_3_", "SARADOMIN_BREW_2_", "SARADOMIN_BREW_1_"),
    doseChain("SARADOMIN_BREW_4__2", "SARADOMIN_BREW_3__2", "SARADOMIN_BREW_2__2", "SARADOMIN_BREW_1__2"),
  ],
  requiresFoodPermission: true,
  effect: applySaradominBrew,
});
registerPotion({
  name: "Armadyl brew",
  chains: [doseChain("ARMADYL_BREW_4_", "ARMADYL_BREW_3_", "ARMADYL_BREW_2_", "ARMADYL_BREW_1_")],
  effect: applyArmadylBrew,
});
registerPotion({
  name: "Zamorak brew",
  chains: [doseChain("ZAMORAK_BREW_4_", "ZAMORAK_BREW_3_", "ZAMORAK_BREW_2_", "ZAMORAK_BREW_1_")],
  effect: applyZamorakBrew,
});
registerPotion({
  name: "Guthix rest",
  chains: [doseChain("GUTHIX_REST_4_", "GUTHIX_REST_3_", "GUTHIX_REST_2_", "GUTHIX_REST_1_")],
  emptyItemId: Items.EMPTY_CUP,
  requiresFoodPermission: true,
  // Not a tracking_potions_sipped dose (local 1002634, rec 1858: no varp on any drink).
  sipped: false,
  drink: { messages: guthixRestLines },
  effect: applyGuthixRest,
});

registerPotion({
  name: "Fishing potion",
  chains: [doseChain("FISHING_POTION_4_", "FISHING_POTION_3_", "FISHING_POTION_2_", "FISHING_POTION_1_")],
  effect: (player) => boostSkill(player, Skill.FISHING, 3, 0),
});
registerPotion({
  name: "Hunter potion",
  chains: [doseChain("HUNTER_POTION_4_", "HUNTER_POTION_3_", "HUNTER_POTION_2_", "HUNTER_POTION_1_")],
  effect: (player) => boostSkill(player, Skill.HUNTER, 3, 0),
});
// Wiki (Super fishing potion, Pillar coral; Super hunter potion, Crystal impling: 80 Hunter or 74
// with one): a flat +6 a dose. rsprox.net rec 4100 (rev 237) tick 953 drinks a super fishing
// potion(3): human_eat, sound 2401, the drink and doses-left lines, a (2) left.
registerPotion({
  name: "Super fishing potion",
  chains: [doseChain("SUPER_FISHING_POTION_4_", "SUPER_FISHING_POTION_3_", "SUPER_FISHING_POTION_2_", "SUPER_FISHING_POTION_1_")],
  effect: (player) => boostSkill(player, Skill.FISHING, 6, 0),
});
registerPotion({
  name: "Super hunter potion",
  chains: [doseChain("SUPER_HUNTER_POTION_4_", "SUPER_HUNTER_POTION_3_", "SUPER_HUNTER_POTION_2_", "SUPER_HUNTER_POTION_1_")],
  effect: (player) => boostSkill(player, Skill.HUNTER, 6, 0),
});
registerPotion({
  name: "Agility potion",
  chains: [doseChain("AGILITY_POTION_4_", "AGILITY_POTION_3_", "AGILITY_POTION_2_", "AGILITY_POTION_1_")],
  effect: (player) => boostSkill(player, Skill.AGILITY, 3, 0),
});
registerPotion({
  name: "Energy potion",
  chains: [doseChain("ENERGY_POTION_4_", "ENERGY_POTION_3_", "ENERGY_POTION_2_", "ENERGY_POTION_1_")],
  // Wiki: 15% a dose since 19 August 2026 (was 10%); the energy mix follows it.
  effect: (player) => restoreRunEnergy(player, 15),
});
registerPotion({
  name: "Super energy",
  chains: [
    doseChain("SUPER_ENERGY_4_", "SUPER_ENERGY_3_", "SUPER_ENERGY_2_", "SUPER_ENERGY_1_"),
    doseChain("SUPER_ENERGY_4__2", "SUPER_ENERGY_3__2", "SUPER_ENERGY_2__2", "SUPER_ENERGY_1__2"),
  ],
  effect: (player) => restoreRunEnergy(player, 20),
});
// Wiki: 40% run energy a dose and nothing else (no stamina effect).
registerPotion({
  name: "Extreme energy potion",
  chains: [doseChain("EXTREME_ENERGY_POTION_4_", "EXTREME_ENERGY_POTION_3_", "EXTREME_ENERGY_POTION_2_", "EXTREME_ENERGY_POTION_1_")],
  effect: (player) => restoreRunEnergy(player, 40),
});
// The Gauntlet's potion (Wiki): restores prayer like a prayer potion, 40% run energy, and works
// as a stamina potion. The last dose leaves the Gauntlet's vial, which automatic smashing breaks (Wiki,
// The Gauntlet, changes of 2 July 2020); Gauntlet Prep swaps in the corrupted one.
registerPotion({
  name: "Egniol potion",
  chains: [doseChain("EGNIOL_POTION_4_", "EGNIOL_POTION_3_", "EGNIOL_POTION_2_", "EGNIOL_POTION_1_")],
  emptyItemId: 23879,
  smashable: true,
  effect: (player) => {
    applyPrayerRestore(player, false);
    restoreRunEnergy(player, 40);
    startStamina(player);
  },
});
registerPotion({
  name: "Stamina potion",
  chains: [doseChain("STAMINA_POTION_4_", "STAMINA_POTION_3_", "STAMINA_POTION_2_", "STAMINA_POTION_1_")],
  effect: applyStamina,
});
registerPotion({
  name: "Extended stamina potion",
  chains: [doseChain("EXTENDED_STAMINA_POTION_4_", "EXTENDED_STAMINA_POTION_3_", "EXTENDED_STAMINA_POTION_2_", "EXTENDED_STAMINA_POTION_1_")],
  effect: applyExtendedStamina,
});

registerPotion({
  name: "Antipoison",
  chains: [doseChain("ANTIPOISON_4_", "ANTIPOISON_3_", "ANTIPOISON_2_", "ANTIPOISON_1_")],
  effect: (player) => applyPoisonImmunity(player, 90),
});
registerPotion({
  name: "Superantipoison",
  chains: [doseChain("SUPERANTIPOISON_4_", "SUPERANTIPOISON_3_", "SUPERANTIPOISON_2_", "SUPERANTIPOISON_1_")],
  effect: (player) => applyPoisonImmunity(player, 360),
});
registerPotion({
  name: "Antidote+",
  chains: [doseChain("ANTIDOTE_4_", "ANTIDOTE_3_", "ANTIDOTE_2_", "ANTIDOTE_1_")],
  effect: (player) => applyPoisonImmunity(player, 540),
});
registerPotion({
  name: "Antidote++",
  chains: [doseChain("ANTIDOTE_4__3", "ANTIDOTE_3__3", "ANTIDOTE_2__3", "ANTIDOTE_1__3")],
  effect: (player) => applyPoisonImmunity(player, 720),
});
registerPotion({
  name: "Sanfew serum",
  // rsprox.net recs 433, 435 (rev 232) and 3034 (rev 231): the poison and disease immunity lines on
  // every drink, before the drink line: poisoned (433), diseased (3034) or neither (435). From rev
  // 237 the game line "You're cured from disease." comes between them, diseased or not
  // (237/01149.txt, 241/900122.txt tick 1926); the newest is followed. The varp takes 50 off and
  // leaves -50 (231/03034.txt: 39 -> -11 -> -50), fifteen minutes of immunity (the Disease plugin).
  leadLines: sanfewLines,
  chains: [
    doseChain("SANFEW_SERUM_4_", "SANFEW_SERUM_3_", "SANFEW_SERUM_2_", "SANFEW_SERUM_1_"),
    doseChain("SANFEW_SERUM_4__2", "SANFEW_SERUM_3__2", "SANFEW_SERUM_2__2", "SANFEW_SERUM_1__2"),
  ],
  effect: (player) => {
    applySanfewRestore(player);
    applyPoisonImmunity(player, 360, false);
    pluginApi?.emitCustomEvent("disease:cure", { player, amount: SANFEW_DISEASE_CURE, immunity: SANFEW_DISEASE_IMMUNITY });
  },
});
registerPotion({
  name: "Anti-venom",
  chains: [doseChain("ANTI_VENOM_4_", "ANTI_VENOM_3_", "ANTI_VENOM_2_", "ANTI_VENOM_1_")],
  effect: (player) => applyPoisonImmunity(player, 738, true, true, ANTI_VENOM_LINE, ANTI_VENOM_DOSE_SOURCE),
});
registerPotion({
  name: "Anti-venom+",
  chains: [doseChain("ANTI_VENOM_4__3", "ANTI_VENOM_3__3", "ANTI_VENOM_2__3", "ANTI_VENOM_1__3")],
  effect: (player) => applyPoisonImmunity(player, 900, true, true, ANTI_VENOM_PLUS_LINE, ANTI_VENOM_PLUS_DOSE_SOURCE),
});
registerPotion({
  name: "Extended anti-venom+",
  chains: [doseChain("EXTENDED_ANTI_VENOM_4_", "EXTENDED_ANTI_VENOM_3_", "EXTENDED_ANTI_VENOM_2_", "EXTENDED_ANTI_VENOM_1_")],
  effect: (player) => applyPoisonImmunity(player, 1062, true, true, ANTI_VENOM_PLUS_LINE, EXTENDED_ANTI_VENOM_PLUS_DOSE_SOURCE),
});

registerPotion({
  name: "Antifire potion",
  chains: [doseChain("ANTIFIRE_POTION_4_", "ANTIFIRE_POTION_3_", "ANTIFIRE_POTION_2_", "ANTIFIRE_POTION_1_")],
  effect: antifire("Antifire potion"),
  canUse: mayDrinkAntifire,
  canUseMessage: ANTIFIRE_REFUSAL,
});
registerPotion({
  name: "Extended antifire",
  chains: [doseChain("EXTENDED_ANTIFIRE_4_", "EXTENDED_ANTIFIRE_3_", "EXTENDED_ANTIFIRE_2_", "EXTENDED_ANTIFIRE_1_")],
  effect: antifire("Extended antifire"),
  canUse: mayDrinkAntifire,
  canUseMessage: ANTIFIRE_REFUSAL,
});
registerPotion({
  name: "Super antifire",
  chains: [doseChain("SUPER_ANTIFIRE_POTION_4_", "SUPER_ANTIFIRE_POTION_3_", "SUPER_ANTIFIRE_POTION_2_", "SUPER_ANTIFIRE_POTION_1_")],
  effect: antifire("Super antifire"),
  canUse: mayDrinkAntifire,
  canUseMessage: ANTIFIRE_REFUSAL,
});
registerPotion({
  name: "Extended super antifire",
  chains: [doseChain("EXTENDED_SUPER_ANTIFIRE_4_", "EXTENDED_SUPER_ANTIFIRE_3_", "EXTENDED_SUPER_ANTIFIRE_2_", "EXTENDED_SUPER_ANTIFIRE_1_")],
  effect: antifire("Extended super antifire"),
  canUse: mayDrinkAntifire,
  canUseMessage: ANTIFIRE_REFUSAL,
});

registerPotion({
  name: "Antipoison mix",
  chains: [doseChain("ANTIPOISON_MIX_2_", "ANTIPOISON_MIX_1_")],
  requiresFoodPermission: true,
  effect: applyMix((player) => applyPoisonImmunity(player, 90, false), 3),
});
registerPotion({
  name: "Anti-poison supermix",
  chains: [doseChain("ANTI_POISON_SUPERMIX_2_", "ANTI_POISON_SUPERMIX_1_")],
  requiresFoodPermission: true,
  effect: applyMix((player) => applyPoisonImmunity(player, 360, false)),
});
registerPotion({
  name: "Restore mix",
  chains: [doseChain("RESTORE_MIX_2_", "RESTORE_MIX_1_")],
  requiresFoodPermission: true,
  effect: applyMix(applyRestorePotion, 3),
});
registerPotion({
  name: "Super energy mix",
  chains: [doseChain("SUPER_ENERGY_MIX_2_", "SUPER_ENERGY_MIX_1_")],
  requiresFoodPermission: true,
  effect: applyMix((player) => restoreRunEnergy(player, 20)),
});
registerPotion({
  name: "Super restore mix",
  chains: [doseChain("SUPER_RESTORE_MIX_2_", "SUPER_RESTORE_MIX_1_")],
  requiresFoodPermission: true,
  effect: applyMix(applySuperRestore),
});
registerPotion({
  name: "Antidote+ mix",
  chains: [doseChain("ANTIDOTE_MIX_2_", "ANTIDOTE_MIX_1_")],
  requiresFoodPermission: true,
  effect: applyMix((player) => applyPoisonImmunity(player, 540, false)),
});
registerPotion({
  name: "Antifire mix",
  chains: [doseChain("ANTIFIRE_MIX_2_", "ANTIFIRE_MIX_1_")],
  requiresFoodPermission: true,
  effect: applyMix(antifire("Antifire potion")),
  canUse: mayDrinkAntifire,
  canUseMessage: ANTIFIRE_REFUSAL,
});
registerPotion({
  name: "Extended antifire mix",
  chains: [doseChain("EXTENDED_ANTIFIRE_MIX_2_", "EXTENDED_ANTIFIRE_MIX_1_")],
  requiresFoodPermission: true,
  effect: applyMix(antifire("Extended antifire")),
  canUse: mayDrinkAntifire,
  canUseMessage: ANTIFIRE_REFUSAL,
});
registerPotion({
  name: "Super antifire mix",
  chains: [doseChain("SUPER_ANTIFIRE_MIX_2_", "SUPER_ANTIFIRE_MIX_1_")],
  requiresFoodPermission: true,
  effect: applyMix(antifire("Super antifire")),
  canUse: mayDrinkAntifire,
  canUseMessage: ANTIFIRE_REFUSAL,
});
registerPotion({
  name: "Extended super antifire mix",
  chains: [doseChain("EXTENDED_SUPER_ANTIFIRE_MIX_2_", "EXTENDED_SUPER_ANTIFIRE_MIX_1_")],
  requiresFoodPermission: true,
  effect: applyMix(antifire("Extended super antifire")),
  canUse: mayDrinkAntifire,
  canUseMessage: ANTIFIRE_REFUSAL,
});
registerPotion({
  name: "Stamina mix",
  chains: [doseChain("STAMINA_MIX_2_", "STAMINA_MIX_1_")],
  requiresFoodPermission: true,
  effect: applyMix(applyStamina),
});

/**
 * Moonlight potion (Wiki): its strength comes from the drinker's Herblore level. Prayer: the
 * greater of 7 + 25% of the Prayer level and 7 + 30% of the Herblore level, nothing below 38
 * Herblore. Attack, Strength and Defence: 3 + 10% from 33 Herblore, 5 + 15% from 45 (Attack),
 * 55 (Strength) and 66 (Defence); from 70 Defence is 7 + 20% and held like a divine potion's for
 * five minutes, without the divine potions' damage.
 */
function applyMoonlightPotion(player) {
  const herblore = getCurrentLevel(player, Skill.HERBLORE);
  if (herblore >= 38) {
    const prayer = getMaxLevel(player, Skill.PRAYER);
    restorePrayer(player, Math.max(Math.floor(prayer * 0.25), Math.floor(herblore * 0.3)) + 7, 0);
  }
  if (herblore < 33) return;
  const tier = (from) => (herblore >= from ? [5, 0.15] : [3, 0.1]);
  boostSkill(player, Skill.ATTACK, ...tier(45));
  boostSkill(player, Skill.STRENGTH, ...tier(55));
  if (herblore >= 70) {
    applyDivine(player, (p) => boostSkill(p, Skill.DEFENCE, 7, 0.2), [Skill.DEFENCE]);
  } else {
    boostSkill(player, Skill.DEFENCE, ...tier(66));
  }
}

registerPotion({
  name: "Moonlight potion",
  chains: [doseChain("MOONLIGHT_POTION_4_", "MOONLIGHT_POTION_3_", "MOONLIGHT_POTION_2_", "MOONLIGHT_POTION_1_")],
  effect: applyMoonlightPotion,
});
/**
 * The shock every divine potion gives on the drink: the graphic, and 10 damage as a real hit (hitsplat
 * and health bar) that the drinker hears in their own hit voice.
 */
function divineShock(player) {
  player.performGraphic(new Graphic(DIVINE_SHOCK_GRAPHIC));
  const cycle = World.getProcessCycle();
  const pending = PENDING_SHOCKS.get(player);
  PENDING_SHOCKS.set(player, { cycle, damage: (pending?.cycle === cycle ? pending.damage : 0) + DIVINE_DAMAGE });
  const hit = new HitDamage(DIVINE_DAMAGE, HitMask.RED).onApplied((taken) => {
    PENDING_SHOCKS.delete(player);
    if (taken > 0) PlayerHitSounds.playOwnHurtSound(player);
  });
  player.getCombat().getHitQueue().addPendingDamage([hit]);
}

/** Divine shocks queued this tick and not landed yet: they land on the player's own hit phase. */
const PENDING_SHOCKS = new WeakMap();

function pendingShockDamage(player) {
  const pending = PENDING_SHOCKS.get(player);
  return pending?.cycle === World.getProcessCycle() ? pending.damage : 0;
}

function registerDivinePotion(definition) {
  registerPotion({
    ...definition,
    effect: (player) => {
      definition.effect(player);
      divineShock(player);
    },
    // An earlier dose's shock that hasn't landed yet counts: a chugging barrel's second divine dose can't take
    // the last Hitpoints. Other incoming hits don't.
    canUse: (player) => getCurrentLevel(player, Skill.HITPOINTS) - pendingShockDamage(player) > DIVINE_DAMAGE,
    canUseMessage: "You need more than 10 hitpoints to survive the power of a divine potion.",
  });
}

registerDivinePotion({
  name: "Divine super attack potion",
  chains: [doseChain("DIVINE_SUPER_ATTACK_POTION_4_", "DIVINE_SUPER_ATTACK_POTION_3_", "DIVINE_SUPER_ATTACK_POTION_2_", "DIVINE_SUPER_ATTACK_POTION_1_")],
  effect: (player) => applyDivine(player, (p) => boostSkill(p, Skill.ATTACK, 5, 0.15), [Skill.ATTACK]),
});
registerDivinePotion({
  name: "Divine super strength potion",
  chains: [doseChain("DIVINE_SUPER_STRENGTH_POTION_4_", "DIVINE_SUPER_STRENGTH_POTION_3_", "DIVINE_SUPER_STRENGTH_POTION_2_", "DIVINE_SUPER_STRENGTH_POTION_1_")],
  effect: (player) => applyDivine(player, (p) => boostSkill(p, Skill.STRENGTH, 5, 0.15), [Skill.STRENGTH]),
});
registerDivinePotion({
  name: "Divine super defence potion",
  chains: [doseChain("DIVINE_SUPER_DEFENCE_POTION_4_", "DIVINE_SUPER_DEFENCE_POTION_3_", "DIVINE_SUPER_DEFENCE_POTION_2_", "DIVINE_SUPER_DEFENCE_POTION_1_")],
  effect: (player) => applyDivine(player, (p) => boostSkill(p, Skill.DEFENCE, 5, 0.15), [Skill.DEFENCE]),
});
registerDivinePotion({
  name: "Divine ranging potion",
  chains: [doseChain("DIVINE_RANGING_POTION_4_", "DIVINE_RANGING_POTION_3_", "DIVINE_RANGING_POTION_2_", "DIVINE_RANGING_POTION_1_")],
  effect: (player) => applyDivine(player, (p) => boostSkill(p, Skill.RANGED, 4, 0.1), [Skill.RANGED]),
});
registerDivinePotion({
  name: "Divine magic potion",
  chains: [doseChain("DIVINE_MAGIC_POTION_4_", "DIVINE_MAGIC_POTION_3_", "DIVINE_MAGIC_POTION_2_", "DIVINE_MAGIC_POTION_1_")],
  effect: (player) => applyDivine(player, (p) => boostSkill(p, Skill.MAGIC, 4, 0), [Skill.MAGIC]),
});
registerDivinePotion({
  name: "Divine bastion potion",
  chains: [doseChain("DIVINE_BASTION_POTION_4_", "DIVINE_BASTION_POTION_3_", "DIVINE_BASTION_POTION_2_", "DIVINE_BASTION_POTION_1_")],
  effect: (player) =>
    applyDivine(
      player,
      (p) => {
        boostSkill(p, Skill.RANGED, 4, 0.1);
        boostSkill(p, Skill.DEFENCE, 5, 0.15);
      },
      [Skill.RANGED, Skill.DEFENCE]
    ),
});
registerDivinePotion({
  name: "Divine battlemage potion",
  chains: [doseChain("DIVINE_BATTLEMAGE_POTION_4_", "DIVINE_BATTLEMAGE_POTION_3_", "DIVINE_BATTLEMAGE_POTION_2_", "DIVINE_BATTLEMAGE_POTION_1_")],
  effect: (player) =>
    applyDivine(
      player,
      (p) => {
        boostSkill(p, Skill.MAGIC, 4, 0);
        boostSkill(p, Skill.DEFENCE, 5, 0.15);
      },
      [Skill.MAGIC, Skill.DEFENCE]
    ),
});
registerDivinePotion({
  name: "Divine super combat potion",
  chains: [doseChain("DIVINE_SUPER_COMBAT_POTION_4_", "DIVINE_SUPER_COMBAT_POTION_3_", "DIVINE_SUPER_COMBAT_POTION_2_", "DIVINE_SUPER_COMBAT_POTION_1_")],
  effect: (player) =>
    applyDivine(
      player,
      (p) => {
        boostSkill(p, Skill.ATTACK, 5, 0.15);
        boostSkill(p, Skill.STRENGTH, 5, 0.15);
        boostSkill(p, Skill.DEFENCE, 5, 0.15);
      },
      [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]
    ),
});
// Nightmare Zone's Overload (11730-11733) is drunk only in a dream: NightmareZone.plugin.js owns it.
registerPotion({
  name: "Overload (+)",
  chains: [doseChain("OVERLOAD_4__5", "OVERLOAD_3__5", "OVERLOAD_2__5", "OVERLOAD_1__5")],
  canUse: (player) => getCurrentLevel(player, Skill.HITPOINTS) > 50,
  effect: (player) => applyOverload(player, 6, 0.16),
});

registerPotion({
  name: "Ancient brew",
  chains: [doseChain("ANCIENT_BREW_4_", "ANCIENT_BREW_3_", "ANCIENT_BREW_2_", "ANCIENT_BREW_1_")],
  effect: (player) => applyAncientBrew(player, 2, 0.05),
});
registerPotion({
  name: "Forgotten brew",
  chains: [doseChain("FORGOTTEN_BREW_4_", "FORGOTTEN_BREW_3_", "FORGOTTEN_BREW_2_", "FORGOTTEN_BREW_1_")],
  effect: (player) => applyAncientBrew(player, 3, 0.08),
});
registerPotion({
  name: "Menaphite remedy",
  chains: [doseChain("MENAPHITE_REMEDY_4_", "MENAPHITE_REMEDY_3_", "MENAPHITE_REMEDY_2_", "MENAPHITE_REMEDY_1_")],
  effect: applyMenaphiteRemedy,
});

// Relicym's balm weakens disease (the Disease plugin) and the Nightmare parasite. No drink while
// diseased is recorded; the Wiki's dose counts (most disease in 3 doses, Slash Bash's 75 in 5) fix
// a dose between 17 and 18 of the varp's 30-tick steps, so 17. It gives no immunity (Wiki).
registerPotion({
  name: "Relicym's balm",
  chains: [doseChain("RELICYMS_BALM_4_", "RELICYMS_BALM_3_", "RELICYMS_BALM_2_", "RELICYMS_BALM_1_")],
  effect: (player) => pluginApi?.emitCustomEvent("disease:cure", { player, amount: RELICYMS_DISEASE_CURE }),
});

// ---------------------------------------------------------------- barbarian mixes of the potions above
// Wiki (Barbarian Training's mix table): a mix drinks as its potion and heals 3 or 6 per dose.
// Relicym's mix drinks as the balm and heals 3.

// Wiki (Magic essence): Magic +3.
registerPotion({
  name: "Magic essence",
  chains: [doseChain("MAGIC_ESSENCE_4_", "MAGIC_ESSENCE_3_", "MAGIC_ESSENCE_2_", "MAGIC_ESSENCE_1_")],
  effect: (player) => boostSkill(player, Skill.MAGIC, 3, 0),
});

/** A mix drinking as the registered potion `potionName` (or `effect`), healing `healAmount` per dose. */
function registerMix(name, potionName, healAmount, twoDose, oneDose, effect) {
  const potion = REGISTERED_POTIONS.find((candidate) => candidate.name === potionName);
  if (!potion) return;
  registerPotion({
    name,
    chains: [doseChain(twoDose, oneDose)],
    requiresFoodPermission: true,
    canUse: potion.canUse ?? undefined,
    canUseMessage: potion.canUseMessage ?? undefined,
    area: potion.area ?? undefined,
    effect: applyMix(effect ?? potion.effect, healAmount),
  });
}

/** Wiki (Zamorak mix): the brew's boosts and Prayer, but floor((HP - 1) / 8) damage, then the 6 heal. */
const zamorakMix = (player) => applyZamorakBrew(player, (hp) => Math.floor((hp - 1) / 8));

for (const [name, potionName, healAmount, key, effect] of [
  ["Relicym's mix", "Relicym's balm", 3, "RELICYMS_MIX"],
  ["Attack mix", "Attack potion", 3, "ATTACK_MIX"],
  ["Strength mix", "Strength potion", 3, "STRENGTH_MIX"],
  ["Energy mix", "Energy potion", 3, "ENERGY_MIX"],
  ["Defence mix", "Defence potion", 6, "DEFENCE_MIX"],
  ["Agility mix", "Agility potion", 6, "AGILITY_MIX"],
  ["Combat mix", "Combat potion", 3, "COMBAT_MIX"],
  ["Prayer mix", "Prayer potion", 6, "PRAYER_MIX"],
  ["Superattack mix", "Super attack", 6, "SUPERATTACK_MIX"],
  ["Fishing mix", "Fishing potion", 6, "FISHING_MIX"],
  ["Hunting mix", "Hunter potion", 6, "HUNTING_MIX"],
  ["Super str. mix", "Super strength", 6, "SUPER_STR_MIX"],
  ["Super def. mix", "Super defence", 6, "SUPER_DEF_MIX"],
  ["Ranging mix", "Ranging potion", 6, "RANGING_MIX"],
  ["Magic mix", "Magic potion", 6, "MAGIC_MIX"],
  ["Zamorak mix", "Zamorak brew", 6, "ZAMORAK_MIX", zamorakMix],
  ["Ancient mix", "Ancient brew", 6, "ANCIENT_MIX"],
  ["Magic essence mix", "Magic essence", 6, "MAGIC_ESSENCE_MIX"],
]) registerMix(name, potionName, healAmount, `${key}_2_`, `${key}_1_`, effect);

// ---------------------------------------------------------------- Chambers of Xeric gourd potions
// Not on the Wiki (to check against a capture): the boosts by strength (weak / normal / strong). Wiki:
// they can only be sipped inside the raid, and the gourd breaks when finished.

/** Gourd potion ids are 1-4 doses ascending; the chain runs 4 down to 1. */
function gourdChain(oneDose) {
  return [oneDose + 3, oneDose + 2, oneDose + 1, oneDose];
}

function registerGourd(name, oneDose, effect, canUse) {
  registerPotion({ name, chains: [gourdChain(oneDose)], emptyItemId: null, area: "chambers-of-xeric", effect, canUse });
}

const GOURD_STRENGTHS = [
  { suffix: " (-)", flat: 4, percent: 0.1, restore: [6, 0.2], enhanceTicks: 268, aid: [0.1, 0.05], overload: [4, 0.1] },
  { suffix: "", flat: 5, percent: 0.13, restore: [8, 0.25], enhanceTicks: 375, aid: [0.15, 0.075], overload: [5, 0.13] },
  { suffix: " (+)", flat: 6, percent: 0.16, restore: [11, 0.3], enhanceTicks: 483, aid: [0.2, 0.1], overload: [6, 0.16] },
];
const GOURD_FIRST_DOSE = {
  elder: [20913, 20917, 20921], twisted: [20925, 20929, 20933], kodai: [20937, 20941, 20945],
  revitalisation: [20949, 20953, 20957], prayerEnhance: [20961, 20965, 20969], xericsAid: [20973, 20977, 20981],
  overload: [20985, 20989, 20993], antipoison: [25754, 25758, 25762],
};
/** Wiki: the raid's antipoisons give 90 seconds, six minutes and nine minutes of immunity. */
const GOURD_ANTIPOISON_SECONDS = [90, 360, 540];

/** Xeric's aid: Defence and Hitpoints up (past the maximum), the other combat stats down. */
function applyXericsAid(player, [up, down]) {
  boostSkill(player, Skill.DEFENCE, 5, up);
  heal(player, Math.floor(getMaxLevel(player, Skill.HITPOINTS) * up), Math.floor(getMaxLevel(player, Skill.HITPOINTS) * up));
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.MAGIC, Skill.RANGED]) lowerSkillByCurrent(player, skill, 2, down);
}

GOURD_STRENGTHS.forEach((strength, tier) => {
  const { suffix, flat, percent } = strength;
  registerGourd(`Elder${suffix}`, GOURD_FIRST_DOSE.elder[tier], (player) => {
    for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]) boostSkill(player, skill, flat, percent);
  });
  registerGourd(`Twisted${suffix}`, GOURD_FIRST_DOSE.twisted[tier], (player) => boostSkill(player, Skill.RANGED, flat, percent));
  registerGourd(`Kodai${suffix}`, GOURD_FIRST_DOSE.kodai[tier], (player) => boostSkill(player, Skill.MAGIC, flat, percent));
  registerGourd(`Revitalisation${suffix}`, GOURD_FIRST_DOSE.revitalisation[tier], (player) => {
    for (const skill of Skill.values()) {
      if (skill !== Skill.HITPOINTS) restoreSkillToBaseWithFormula(player, skill, strength.restore[0], strength.restore[1]);
    }
  });
  registerGourd(`Prayer enhance${suffix}`, GOURD_FIRST_DOSE.prayerEnhance[tier], (player) => {
    const now = Date.now();
    player.setAttribute(ATTR_PRAYER_ENHANCE, { endsAt: now + strength.enhanceTicks * 600, nextAt: now + PRAYER_ENHANCE_INTERVAL_MS, area: RAID_AREA, tier: tier + 1 });
  });
  registerGourd(`Xeric's aid${suffix}`, GOURD_FIRST_DOSE.xericsAid[tier], (player) => applyXericsAid(player, strength.aid));
  const antipoison = suffix ? `Antipoison${suffix}` : "Antipoison potion";
  registerGourd(antipoison, GOURD_FIRST_DOSE.antipoison[tier], (player) => applyPoisonImmunity(player, GOURD_ANTIPOISON_SECONDS[tier]));
  registerGourd(`Overload${suffix} (Chambers of Xeric)`, GOURD_FIRST_DOSE.overload[tier],
    (player) => applyOverload(player, strength.overload[0], strength.overload[1], RAID_AREA, tier + 1),
    // Wiki (Overload (Chambers of Xeric)): more than 50 Hitpoints, as Overload (+) and the refusal text say.
    (player) => getCurrentLevel(player, Skill.HITPOINTS) > 50);
});

/**
 * The stamina effect's lines, as recorded (rsprox 224/01440, 231/00391, 237/01087 and 170 more recordings, 700+
 * times): "Your stamina enhancement is about to expire." with sound 3120 played three times on the tick
 * stamina_duration goes from 3 to 2 (20 ticks left), and "Your stamina enhancement has expired." with sound 3424 on
 * the tick it reaches 0 and stamina_active clears.
 */
const STAMINA_WARNING_MS = 20 * 600;
const STAMINA_WARNING = "<col=8f4808>Your stamina enhancement is about to expire.</col>";
const STAMINA_EXPIRED = "<col=8f4808>Your stamina enhancement has expired.</col>";
const STAMINA_WARNING_SOUND = 3120;
const STAMINA_WARNING_SOUND_LOOPS = 3;
const STAMINA_EXPIRED_SOUND = 3424;

/** Wiki: the stamina effect only slows the drain; MovementQueue applies the 30% modifier. */
function processStamina(player) {
  const endsAt = player.getAttribute(ATTR_STAMINA_END);
  if (!Number.isFinite(endsAt)) {
    return;
  }

  const now = Date.now();
  if (now >= endsAt) {
    player.setAttribute(ATTR_STAMINA_END, null);
    player.setAttribute(ATTR_STAMINA_ACC, 0);
    player.setAttribute(ATTR_STAMINA_WARNED, null);
    // Clear the client's stamina marker even if the player is standing still at full energy.
    player.getPacketSender().sendRunEnergy();
    player.sendMessage(STAMINA_EXPIRED);
    player.getPacketSender().sendSoundEffect(STAMINA_EXPIRED_SOUND, 1, 0, 1);
    return;
  }

  if (!player.getAttribute(ATTR_STAMINA_WARNED) && now >= endsAt - STAMINA_WARNING_MS) {
    player.setAttribute(ATTR_STAMINA_WARNED, true);
    player.sendMessage(STAMINA_WARNING);
    player.getPacketSender().sendSoundEffect(STAMINA_WARNING_SOUND, STAMINA_WARNING_SOUND_LOOPS, 0, 1);
  }
}

/** Wiki: with a stamina potion active, run energy drains at 30% of its normal rate. */
function staminaDrainModifier(entity, amount) {
  if (!entity?.isPlayer?.()) {
    return amount;
  }
  const endsAt = Number(entity.getAsPlayer().getAttribute(ATTR_STAMINA_END));
  return Number.isFinite(endsAt) && Date.now() < endsAt ? Math.floor(amount * 0.3) : amount;
}

/** Tells the client how long the stamina effect has left, so the run orb and Run Energy plugin agree. */
function staminaStatus(entity, status) {
  if (!entity?.isPlayer?.()) {
    return;
  }
  const endsAt = Number(entity.getAsPlayer().getAttribute(ATTR_STAMINA_END));
  const remainingMs = endsAt - Date.now();
  if (Number.isFinite(endsAt) && remainingMs > 0) {
    status.staminaTicks = Math.max(1, Math.ceil(remainingMs / 600));
    status.staminaMultiplier = 1;
  }
}

/** Remember drains as they happen, before the player's next restoration phase. */
function noteDivineDrain({ player, skill, previous, current }) {
  const state = player?.getAttribute(ATTR_DIVINE_STATE);
  if (!(current < previous) || !(state?.endsAt > Date.now()) || !Array.isArray(state.targets)) return;
  const entry = state.targets.find((target) => target?.skillIndex === skill?.getIndex());
  if (entry && current < entry.target) entry.target = current;
}

/**
 * The divine potions' lines, as recorded from revision 230 on (rsprox_transcripts/239/04263.txt, a normal world; 800
 * times over the recordings): at 30 ticks left "Your divine potion effect is about to expire." (a divine ranging
 * potion: "Your divine ranging potion is about to expire."), and at the end "The effects of the divine potion have worn
 * off." (no closing tag). One line for a potion's skills together. Dying clears the effect with no line
 * (237/01148.txt and seven more: the timers go to 0 after "Oh dear, you are dead!"). Each warning has sound 4195 with
 * three loops (369 of 369) and each worn-off line sound 2607 (303 of 303).
 */
const DIVINE_WARNING_MS = 30 * 600;
const DIVINE_WARNING_SOUND = 4195;
const DIVINE_WARNING_SOUND_LOOPS = 3;
const DIVINE_WARNING = "<col=ff3045>Your divine potion effect is about to expire.</col>";
const DIVINE_RANGING_WARNING = "<col=ff3045>Your divine ranging potion is about to expire.</col>";
const DIVINE_WORN_OFF = "<col=ff3045>The effects of the divine potion have worn off.";

function clearDivineOnDeath({ player }) {
  if (player?.getAttribute(ATTR_DIVINE_STATE)) player.setAttribute(ATTR_DIVINE_STATE, null);
}

function processDivine(player) {
  const state = player.getAttribute(ATTR_DIVINE_STATE);
  if (!state || !Array.isArray(state.targets)) {
    return;
  }

  // Each skill ends at its own potion's time (an older save holds one endsAt for all of them).
  const now = Date.now();
  const endOf = (entry) => (Number.isFinite(entry?.endsAt) ? entry.endsAt : state.endsAt);
  const expired = state.targets.filter((entry) => now >= endOf(entry));
  if (expired.length > 0) {
    for (const entry of expired) {
      const skill = Skill.values()[entry?.skillIndex];
      if (skill) {
        setCurrentLevel(player, skill, getMaxLevel(player, skill));
      }
    }
    state.targets = state.targets.filter((entry) => now < endOf(entry));
    if (state.targets.length === 0) player.setAttribute(ATTR_DIVINE_STATE, null);
    else player.setAttribute(ATTR_DIVINE_STATE, { ...state, endsAt: Math.max(...state.targets.map(endOf)) });
    player.sendMessage(DIVINE_WORN_OFF);
    playEffectEnded(player);
    if (state.targets.length === 0) return;
  }

  const warned = state.targets.filter((entry) => !entry.warned && now >= endOf(entry) - DIVINE_WARNING_MS);
  if (warned.length > 0) {
    for (const entry of warned) entry.warned = true;
    const rangingOnly = warned.every((entry) => entry.skillIndex === Skill.RANGED.getIndex());
    player.sendMessage(rangingOnly ? DIVINE_RANGING_WARNING : DIVINE_WARNING);
    player.getPacketSender().sendSoundEffect(DIVINE_WARNING_SOUND, DIVINE_WARNING_SOUND_LOOPS, 0, 1);
  }

  for (const entry of state.targets) {
    const skill = Skill.values()[entry?.skillIndex];
    if (skill) {
      const current = getCurrentLevel(player, skill);
      if (current !== entry.target) {
        // Drains, restoration and later boosts change the level being maintained.
        entry.target = current;
      }
    }
  }
}

/**
 * Whether a player is somewhere an area-limited potion works: the area's plugin answers
 * potions:area { player, area } by setting `inside`.
 */
function inArea(player, area) {
  const request = { player, area, inside: false };
  pluginApi.emitCustomEvent("potions:area", request);
  return request.inside === true;
}

/**
 * The raid's timed potions end when the player leaves it: both timers go to 0 with no line as raids_client_indungeon
 * does (rsprox_transcripts/234/03285.txt:288134, 234/00820.txt:321992).
 */
const RAID_AREA = "chambers-of-xeric";

function leftItsArea(player, state) {
  return typeof state.area === "string" && !inArea(player, state.area);
}

function processPrayerEnhance(player) {
  const state = player.getAttribute(ATTR_PRAYER_ENHANCE);
  if (!state) return;
  if (leftItsArea(player, state)) {
    player.setAttribute(ATTR_PRAYER_ENHANCE, null);
    return;
  }
  const now = Date.now();
  if (now >= state.endsAt) {
    player.setAttribute(ATTR_PRAYER_ENHANCE, null);
    // rsprox_transcripts/234/03285.txt:265414.
    player.sendMessage("<col=ff0000>Your prayer enhance effect has worn off.</col>");
    playEffectEnded(player);
    return;
  }
  if (now < state.nextAt) return;
  state.nextAt = now + PRAYER_ENHANCE_INTERVAL_MS;
  const max = getMaxLevel(player, Skill.PRAYER);
  if (getCurrentLevel(player, Skill.PRAYER) < max) getSkillManager(player).increaseCurrentLevel(Skill.PRAYER, 1, max);
}

function processOverload(player) {
  const state = player.getAttribute(ATTR_OVERLOAD_STATE);
  if (!state) {
    return;
  }

  if (leftItsArea(player, state)) {
    player.setAttribute(ATTR_OVERLOAD_STATE, null);
    return;
  }

  const now = Date.now();
  if (now >= state.endsAt) {
    player.setAttribute(ATTR_OVERLOAD_STATE, null);
    for (const skill of OVERLOAD_SKILLS) {
      setCurrentLevel(player, skill, getMaxLevel(player, skill));
    }
    heal(player, 50);
    // rsprox_transcripts/234/00820.txt:199330 (four times in revision 234; no closing tag).
    player.sendMessage("<col=ef1020>The effects of overload have worn off, and you feel normal again.");
    playEffectEnded(player);
    return;
  }

  if (state.damageHitsRemaining > 0) {
    // Counted from the sip's own cycle (0); a damage queued here shows on the next tick, after its shock.
    state.damageTick = (state.damageTick ?? -1) + 1;
    if (state.damageTick > 0 && state.damageTick % OVERLOAD_PULSE_TICKS === 0) {
      player.performAnimation(new Animation(OVERLOAD_SHOCK_ANIMATION));
      player.performGraphic(new Graphic(DIVINE_SHOCK_GRAPHIC));
      const hit = new HitDamage(10, HitMask.RED);
      hit.selfInflicted = true; // not for content to scale (a raid's extra damage)
      player.getCombat().getHitQueue().addPendingDamage([hit]);
      state.damageHitsRemaining--;
    }
  }
  if (now >= state.nextBoostAt) {
    applyOverloadBoost(player, state.flat, state.percent);
    state.nextBoostAt = now + OVERLOAD_REFRESH_MS;
  }
  player.setAttribute(ATTR_OVERLOAD_STATE, state);
}

function handlePotionDrink(player, itemId, slot, preserveInterface = false) {
  const entry = POTION_BY_ITEM_ID.get(itemId);
  if (!entry || !player) {
    return false;
  }

  const inventory = player.getInventory();
  if (
    slot < 0 ||
    slot >= inventory.capacity() ||
    inventory.getItems()[slot]?.getId?.() !== itemId
  ) {
    return true;
  }

  const permissionRefusal = drinkPermissionRefusal(player, entry);
  if (permissionRefusal) {
    player.sendMessage(permissionRefusal);
    return true;
  }

  const timerRefusal = drinkTimerRefusal(player);
  if (timerRefusal) {
    if (timerRefusal.message) player.sendMessage(timerRefusal.message);
    return true;
  }

  const canUseRefusal = drinkCanUseRefusal(player, entry);
  if (canUseRefusal) {
    player.sendMessage(canUseRefusal);
    return true;
  }

  const timers = player.getTimers();

  timers.extendOrRegister(TimerKey.POTION, 3);
  if (entry.potion.eatingDelay) timers.extendOrRegister(TimerKey.FOOD, 3);

  if (!preserveInterface) player.getPacketSender().sendInterfaceRemoval();
  const animation = entry.animation ?? entry.potion.drink?.animation;
  player.performAnimation(animation ? new Animation(animation) : DRINK_ANIMATION);
  Sounds.sendSound(player, Sound.DRINK);

  const meta = inventory.getItems()[slot]?.getMeta();
  const emptied = entry.replacementId === entry.potion.emptyItemId;
  const smashVial = emptied && (entry.replacementId === ItemIds.VIAL || entry.potion.smashable)
    && player.getPacketSender().getVarbit?.(AUTO_SMASH_VIALS_VARBIT) === 1;
  // "potions:dose": content may keep the dose (Grid Master's Bottomless Brew), and give the spam line
  // that then stands in for the doses left.
  const dose = { player, itemId, name: entry.potion.name, sipped: entry.potion.sipped !== false, beverage: entry.potion.beverage === true, keep: false, keptLine: null };
  pluginApi.emitCustomEvent("potions:dose", dose);
  // A listener may name the vessel the last dose leaves (dose.emptyItemId: the Corrupted Gauntlet's vial).
  const replacement = smashVial ? NO_EMPTY_ITEM : (emptied && dose.emptyItemId) || entry.replacementId;
  if (!dose.keep) inventory.setItem(slot, new Item(replacement, replacement === NO_EMPTY_ITEM ? 0 : 1, meta)).refreshItems();
  // Live sends the drink lines as spam (filterable): rsprox has "You drink some of your goading
  // potion." and its doses-left lines, the beer and cider lines, "You have finished your potion."
  // and the vial-smash line all as type=spam. A `{ text, game: true }` line is a game message
  // (the house's "You drink the cup of tea.").
  const spam = (text) => player.getPacketSender().sendTypedMessage(ChatType.SPAM, text);
  // Any lead lines, then the potion's own line, then its effect's lines, then the doses left (rsprox: e.g.
  // "You drink some of your antivenom potion." / "It grants you immunity from poison.").
  for (const lead of leadLinesOf(entry.potion, player)) {
    if (lead?.game === true) player.sendMessage(lead.text);
    else spam(lead);
  }
  const line = entry.potion.drink?.messages ? null : drinkLine(itemId);
  if (line) spam(line);
  // Every dose counts, with or without a drink line of its own in potion-drink-lines.json.
  if (!entry.potion.drink?.messages) countSip(player, itemId);
  // "potions:drinking": the dose is going ahead (every refusal is behind it); its effect follows, then "potions:drunk".
  pluginApi.emitCustomEvent("potions:drinking", { player, itemId, name: entry.potion.name });
  // An effect may return what the dose did, for drink lines that depend on it (Guthix rest's).
  const outcome = entry.potion.effect(player);

  if (entry.potion.drink?.messages) {
    const messages = entry.potion.drink.messages(itemId, outcome);
    messages.forEach((message, index) => {
      if (message?.game === true) player.sendMessage(message.text);
      else spam(String(message?.text ?? message));
      // After its first line, as the drink line (rsprox 238/04242: "You drink some of your goading potion.").
      if (index === 0) countSip(player, itemId);
    });
    if (messages.length === 0) countSip(player, itemId);
  } else if (dose.keep) {
    // Nothing was used up: no doses-left or finished line.
  } else if (smashVial) {
    // The finished line, then the smash (rsprox 236/03932.txt:72353-72354, 237/01104.txt:464410; 62 recorded).
    spam("You have finished your potion.");
    spam("You quickly smash the empty vial using the trick a Barbarian taught you.");
  } else if (emptied) {
    // The gourd line is spam too (rsprox local 1000495, rev 227: strong Xeric's aid(1) ticks 2216 and
    // 4476, strong revitalisation(1) tick 2325).
    spam(entry.potion.area === "chambers-of-xeric" ? "You have finished your potion. The gourd vial disintegrates." : "You have finished your potion.");
  } else {
    // rsprox: "You have 3 doses of potion left." / "You have 1 dose of potion left." (5,000+ recorded, spam).
    const left = dosesOf(entry.replacementId);
    if (left > 0) spam(`You have ${left} ${left === 1 ? "dose" : "doses"} of potion left.`);
  }
  if (dose.keep && dose.keptLine) spam(dose.keptLine);
  pluginApi.emitCustomEvent("potions:drunk", { player, itemId, name: entry.potion.name, meta });

  return true;
}

/** One more dose for tracking_potions_sipped, if `itemId` is a dose of a potion that counts. */
function countSip(player, itemId) {
  if (POTION_BY_ITEM_ID.get(itemId)?.potion.sipped) addSip({ player });
}

/** "potions:sip" `{ player }`: a dose a content plugin drinks itself (Wintertodt's rejuvenation potion). */
function addSip({ player }) {
  if (!player) return;
  const sipped = (Number(player.getAttribute(ATTR_POTIONS_SIPPED)) || 0) + 1;
  player.setAttribute(ATTR_POTIONS_SIPPED, sipped);
  sendSipped(player, sipped);
}

function sendSipped(player, sipped) {
  const varp = pluginApi?.core?.CacheDefinitions?.getVarpId?.(SIPPED_VARP);
  if (Number.isInteger(varp) && varp >= 0) player.getPacketSender().sendConfig(varp, sipped);
}

function sendPotionsSipped({ player }) {
  const sipped = Number(player.getAttribute(ATTR_POTIONS_SIPPED)) || 0;
  if (sipped > 0) sendSipped(player, sipped);
}

/** The counter for whoever shows it ("potions:sipped", the league summary's potions row). */
function answerPotionsSipped(query) {
  query.count = Number(query.player?.getAttribute(ATTR_POTIONS_SIPPED)) || 0;
}

/** The potions each Lunar share spell works on (Wiki: Stat Restore Pot Share, Boost Potion Share). */
const SHAREABLE = {
  restore: new Set([
    "Energy potion", "Prayer potion", "Restore potion", "Super energy", "Super restore", "Anti-venom",
    "Anti-venom+", "Extended anti-venom+", "Sanfew serum", "Stamina potion",
  ]),
  boost: new Set([
    "Agility potion", "Attack potion", "Bastion potion", "Battlemage potion", "Defence potion", "Fishing potion",
    "Magic potion", "Ranging potion", "Strength potion", "Super attack", "Super combat potion", "Super defence",
    "Super strength",
  ]),
};

/**
 * "potions:share" `{ player, slot, kind, targets }` from the Lunar share spells: the potion in
 * `slot` gives one dose to each eligible nearby target while it has doses, and the caster drinks one free.
 * Sets `valid` and `apply` (run once the spell is paid for), or `message` when it can't be shared.
 * Everyone given a dose, the caster included, gets a "potions:shared-dose" `{ player, name }`, not "potions:drunk".
 */
function sharePotion(request) {
  const { player, slot, kind, targets } = request;
  const item = player.getInventory().getItems()[slot];
  // The replacement below owns one drinkable vial in this slot. Some dose chains also list notes.
  const entry = item?.getAmount() === 1 && !item.getDefinition().isNoted()
    ? POTION_BY_ITEM_ID.get(item.getId()) : null;
  if (!entry || !entry.potion.shareable || !SHAREABLE[kind]?.has(entry.potion.name)) {
    request.message = kind === "restore"
      ? "You cannot use the spell on that object." // rsprox 4103, tick 762.
      : "This spell can only be cast on stat-boosting potions.";
    return;
  }
  // Every drinker passes the rules a normal drink does (a duel's No Drinks among them).
  const refusal = drinkRefusal(player, entry);
  if (refusal) {
    request.message = refusal;
    return;
  }
  // Only the other players' doses come out of the potion, so the spell needs one of them (Wiki).
  const eligible = targets.filter((target) => acceptsPotionShare(player, target) && drinkRefusal(target, entry) === null);
  if (eligible.length === 0) {
    request.noRecipients = true;
    request.message = "There is nobody nearby to share your potion with.";
    return;
  }
  request.valid = true;
  request.apply = () => {
    const sharers = eligible.slice(0, entry.doses);
    let current = entry;
    for (const target of sharers) {
      current.potion.effect(target);
      pluginApi.emitCustomEvent("potions:shared-dose", { player: target, name: entry.potion.name });
      target.sendMessage(`${player.getDisplayName()} shares a dose of ${entry.potion.name} with you.`);
      const next = POTION_BY_ITEM_ID.get(current.replacementId);
      player.getInventory().setItem(slot, new Item(current.replacementId, current.replacementId === NO_EMPTY_ITEM ? 0 : 1, item.getMeta()));
      if (!next) break;
      current = next;
    }
    entry.potion.effect(player);
    pluginApi.emitCustomEvent("potions:shared-dose", { player, name: entry.potion.name });
    player.getInventory().refreshItems();
  };
}

/** Both Lunar potion shares also work on members of the caster's Group Ironman group. */
function acceptsPotionShare(player, target) {
  if (target.getAttribute("accept-aid") !== false) return true;
  const group = { player, other: target, same: false, ironman: false };
  pluginApi.emitCustomEvent("grouping:same-group", group);
  return group.same && group.ironman;
}

/** Cache enum 5583: every potion, mix and unfinished potion to its dose enum (0 = the empty vial, 1-4 doses). */
const POTION_DOSE_ENUM = 5583;
/** Pouring between vessels (rsprox captures: combining, dividing). */
const POUR_SOUND = 2401;
const DOSE_WORDS = ["", "one", "two", "three", "four"];

/**
 * The vessels of a potion's family by dose, `byDose[0]` the empty one, from the cache's dose enum;
 * drinks it lacks (Guthix rest, the CoX gourds) use their registered chain, whose last dose leaves
 * its own empty vessel (a copy's may differ from the potion's). `pours` is false for a copy kept
 * out of pouring.
 */
function doseFamily(itemId) {
  const { CacheDefinitions } = pluginApi.core;
  const enumId = CacheDefinitions.getEnumValues(POTION_DOSE_ENUM).get(itemId);
  if (Number.isInteger(enumId)) {
    const values = CacheDefinitions.getEnumValues(enumId);
    const byDose = [0, 1, 2, 3, 4].map((dose) => values.get(dose) ?? -1);
    return { key: enumId, byDose, doses: byDose.indexOf(itemId), max: byDose.slice(1).filter((id) => id > 0).length };
  }
  const entry = POTION_BY_ITEM_ID.get(itemId);
  const empty = entry ? POTION_BY_ITEM_ID.get(entry.chain[entry.chain.length - 1])?.replacementId : -1;
  if (!entry || !(empty > 0) || entry.chain.length !== 4) return null;
  return { key: entry.chain, byDose: [empty, ...[...entry.chain].reverse()], doses: entry.doses, max: 4, pours: entry.pours !== false };
}

const PRESET_REFUSAL = "Preset items cannot be used for this.";

/** Preset, untradeable and unbankable copies carry restrictions that pouring must neither shed nor invent. */
function restrictedVessel(item) {
  const { Item } = pluginApi.core;
  return item.isPresetItem?.() === true
    || item.getMetaValue?.(Item.PRESET_META) === true
    || item.getMetaValue?.(Item.UNTRADEABLE_META) === true
    || item.getMetaValue?.(Item.UNBANKABLE_META) === true;
}

const sameMeta = (a, b) => JSON.stringify(a.getMeta() ?? null) === JSON.stringify(b.getMeta() ?? null);

function pourMessage(player, text) {
  player.getPacketSender().sendSound(POUR_SOUND, 1, 0).sendTypedMessage(pluginApi.core.ChatType.SPAM, text);
}

/**
 * One potion used on another of its kind pours into the target, leaving any excess in the source
 * ("You have combined the liquid into four doses."); used on its empty vessel it is shared out,
 * the larger half staying ("You divide the liquid between the vessels."). rsprox captures.
 */
function pourPotion(event) {
  const { player, usedItemId, usedWithItemId, usedItemSlot, usedWithItemSlot } = event;
  const inventory = player.getInventory();
  const sourceItem = inventory.getItems()[usedItemSlot];
  const targetItem = inventory.getItems()[usedWithItemSlot];
  if (usedItemSlot === usedWithItemSlot || sourceItem?.getId() !== usedItemId || targetItem?.getId() !== usedWithItemId ||
      sourceItem.getAmount() !== 1 || targetItem.getAmount() !== 1) return;
  const source = doseFamily(usedItemId);
  const target = doseFamily(usedWithItemId);
  if (source?.pours === false || target?.pours === false) return;
  const { Item } = pluginApi.core;
  const potion = source ?? target;
  const potionSlot = source ? usedItemSlot : usedWithItemSlot;
  const emptySlot = source ? usedWithItemSlot : usedItemSlot;
  if (potion && potion.max > 1 && potion.doses >= 2 && inventory.getItems()[emptySlot].getId() === potion.byDose[0]) {
    event.handled = true;
    // Both halves carry the potion's marks, as drinking does. An empty vessel with marks of its own
    // would lose them, so only an unmarked one (or one marked alike) takes part.
    const potionItem = inventory.getItems()[potionSlot];
    const vessel = inventory.getItems()[emptySlot];
    if ((restrictedVessel(potionItem) || restrictedVessel(vessel)) && vessel.getMeta() != null && !sameMeta(potionItem, vessel)) {
      player.sendMessage(PRESET_REFUSAL);
      return;
    }
    inventory.setItem(potionSlot, new Item(potion.byDose[Math.ceil(potion.doses / 2)], 1, potionItem.getMeta()));
    inventory.setItem(emptySlot, new Item(potion.byDose[Math.floor(potion.doses / 2)], 1, potionItem.getMeta()));
    inventory.refreshItems();
    pourMessage(player, "You divide the liquid between the vessels.");
    return;
  }
  if (!source || !target || source.key !== target.key || source.max < 2 || source.doses < 1 || target.doses < 1) return;
  event.handled = true;
  const transferred = Math.min(source.doses, source.max - target.doses);
  if (transferred === 0) return;
  // Doses from a marked vessel into an unmarked one (or the reverse) would shed or invent marks.
  if ((restrictedVessel(sourceItem) || restrictedVessel(targetItem)) && !sameMeta(sourceItem, targetItem)) {
    player.sendMessage(PRESET_REFUSAL);
    return;
  }
  inventory.setItem(usedItemSlot, new Item(source.byDose[source.doses - transferred], 1, sourceItem.getMeta()));
  inventory.setItem(usedWithItemSlot, new Item(target.byDose[target.doses + transferred], 1, targetItem.getMeta()));
  inventory.refreshItems();
  pourMessage(player, `You have combined the liquid into ${DOSE_WORDS[target.doses + transferred]} doses.`);
}

const doses = (name) => [1, 2, 3, 4].map((dose) => `${name}${dose}`);
/** These empty to a vial too, though no dose enum lists them: water, coconut milk, blood, and unfinished or quest mixes. */
const EMPTYABLE_VIALS = ["vial_water", "vial_coconut_milk", "vial_blood", "fairytale2_starflowervial",
  "unfinished_weapon_poison+", "unfinished_weapon_poison++", "unfinished_antidote+", "unfinished_antidote++", "rogues_purse_sol",
  "ii_anchovy_oil", "ii_imp_repellent", "grim_shrinking_potion",
  ...[1, 2].flatMap((step) => [1, 2, 3, 4].map((dose) => `sanfew_salve_step_${step}_${dose}_dose`)),
  ...["oliveoil", "sacred_oil", "mort_serum_perm", "burgh_unfinished_guthix_balance_"].flatMap(doses)];

/**
 * A registered drink whose "Drink" is not its first op (Karamjan rum's is its fourth, rsprox rec
 * 4287: inventory:items op6). The first op stays with the onItemFirstAction hook.
 */
function drinkFromLaterOp(event) {
  const { player, itemId, slot, clickType } = event;
  if (clickType === 1 || pluginApi.core.CacheDefinitions.getItem(itemId)?.inventoryActions?.[clickType - 1] !== "Drink") return;
  if (handlePotionDrink(player, itemId, slot) !== false) event.handled = true;
}

/** "Empty" on a potion or a filled vial: the empty vessel, "You empty the vial." (rsprox captures). */
function emptyVessel(event) {
  const { player, itemId, slot, clickType } = event;
  const { CacheDefinitions, Item } = pluginApi.core;
  if (CacheDefinitions.getItem(itemId)?.inventoryActions?.[clickType - 1] !== "Empty") return;
  const family = doseFamily(itemId);
  const mix = POTION_BY_ITEM_ID.get(itemId);
  // A two-dose barbarian mix is not in the four-dose enum, so Empty uses the vial the drink already leaves.
  const empty = family && family.doses >= 1 ? family.byDose[0]
    : mix && mix.doses >= 1 && mix.potion.emptyItemId > 0 ? mix.potion.emptyItemId
    : EMPTYABLE_VIALS.some((name) => CacheDefinitions.getObjId(name) === itemId) ? CacheDefinitions.getObjId("vial_empty") : -1;
  const inventory = player.getInventory();
  if (empty <= 0 || inventory.getItems()[slot]?.getId() !== itemId) return;
  event.handled = true;
  inventory.setItem(slot, new Item(empty, 1, inventory.getItems()[slot].getMeta())).refreshItems();
  player.getPacketSender().sendTypedMessage(pluginApi.core.ChatType.SPAM, "You empty the vial.");
}

/**
 * "persistence:snapshot": every save, not only a logout's, holds the timed effects as paused when it was made, so the next
 * login has the time left then, a server stop's (which logs nobody out) and a crash's last save included. The player's
 * own effects run on: a stop that is called off has changed nothing.
 */
function pauseTimedEffects({ player, save }) {
  // Still paused: a save made before the login has resumed them.
  save.attributes[ATTR_PAUSED_AT] = player.getAttribute(ATTR_PAUSED_AT) ?? Date.now();
  // The boost cycle is kept in whole 15-second segments (BOOST_SEGMENT_TICKS); the one in progress starts again at
  // login. One not armed again since the last login keeps the segment it was saved with.
  const cycle = Number(player.getAttribute(ATTR_BOOST_CYCLE));
  if (!(cycle > 0)) return;
  const left = cycle - boostClock();
  const segment = BOOST_SEGMENT_TICKS * TICK_MS;
  save.attributes[ATTR_BOOST_CYCLE_LEFT] = left > 0 ? Math.min(PRESERVE_DECAY_TICKS * TICK_MS, Math.ceil(left / segment) * segment) : 0;
}

/** Shifts every running effect by the time spent offline, so a relog resumes it. */
function resumeTimedEffects({ player }) {
  // The boost cycle restarts from ATTR_BOOST_CYCLE_LEFT at the restore timer's first send
  // (sendBoostDrainTimer); a time from another session's clock means nothing here. The drain
  // timer's phase (ATTR_DRAIN_TIMER, saved) carries over: live's boosted logins send 25, 50 or 75
  // at login, not always 75 (rsprox_transcripts/233/00461.txt, 232/03154.txt, 230/00340.txt).
  player.setAttribute(ATTR_DRAIN_TIMER_RESUMED, Number.isFinite(player.getAttribute(ATTR_DRAIN_TIMER)));
  player.setAttribute(ATTR_BOOST_CYCLE, null);
  player.setAttribute(ATTR_BOOST_CYCLE_PRESERVED, false);
  const pausedAt = player.getAttribute(ATTR_PAUSED_AT);
  player.setAttribute(ATTR_PAUSED_AT, null);
  if (!Number.isFinite(pausedAt) || pausedAt <= 0) return;
  const offline = Math.max(0, Date.now() - pausedAt);
  const staminaEnd = Number(player.getAttribute(ATTR_STAMINA_END));
  if (Number.isFinite(staminaEnd) && staminaEnd > 0) player.setAttribute(ATTR_STAMINA_END, staminaEnd + offline);
  for (const key of [ATTR_DIVINE_STATE, ATTR_OVERLOAD_STATE, ATTR_MENAPHITE_STATE, ATTR_PRAYER_REGEN_STATE, ATTR_PRAYER_ENHANCE]) {
    const state = player.getAttribute(key);
    if (!state || typeof state !== "object") continue;
    for (const field of ["endsAt", "nextBoostAt", "nextRestoreAt", "nextAt"]) {
      if (Number.isFinite(state[field])) state[field] += offline;
    }
    // A divine state's skills each carry their own end.
    for (const entry of Array.isArray(state.targets) ? state.targets : []) {
      if (Number.isFinite(entry?.endsAt)) entry.endsAt += offline;
    }
    player.setAttribute(key, state);
  }
}

/** The hitpoints orb's "Cure", on the desktop orbs and the mobile toplevel's (gameval names). */
const HEALTH_ORB_CURE_COMPONENTS = ["orbs:healthbutton", "orbs_osm:healthbutton"];
/** Packed ids of interface components, by gameval name; ones this cache lacks are left out. */
function componentIds(api, names) {
  return names.map((name) => api.core.CacheDefinitions.getComponentId(name)).filter(Number.isInteger);
}

/** Wiki Poison/Venom: prefer stronger treatment, including partial Guthix rest. */
const CURE_POTIONS = new Map([
  ["Guthix rest", 0],
  ["Antipoison", 1], ["Antipoison mix", 1],
  ["Superantipoison", 2], ["Sanfew serum", 2], ["Anti-poison supermix", 2],
  ["Antidote+", 3], ["Antidote+ mix", 3],
  ["Antidote++", 4], ["Anti-venom", 5], ["Anti-venom+", 6],
  ["Extended anti-venom+", 7],
]);

const TICKS_PER_MINUTE = 100;

/** The doses that keep dragonfire off or cure poison, as `{ itemId, antifireTicks, superAntifire }` or `{ itemId, curesPoison }`: sdk.data.db.item's `potion`. */
function potionEffects() {
  const effects = [];
  for (const [itemId, { potion }] of POTION_BY_ITEM_ID) {
    const fire = antifireOf(potion.name);
    if (fire) effects.push({ itemId, antifireTicks: fire.seconds * TICKS_PER_MINUTE / 60, superAntifire: fire.super === true });
    else if (CURE_POTIONS.get(potion.name) > 0) effects.push({ itemId, curesPoison: true });
  }
  return effects.sort((a, b) => a.itemId - b.itemId);
}

/**
 * Prefer the strongest potion, then the least-dosed vessel of that family,
 * keeping the first slot for a dose tie. Different equally strong families
 * retain their existing inventory order pending captured priority evidence.
 * Consumption still uses the ordinary drink handler and its restrictions.
 */
function cureFromHealthOrb({ player }) {
  if (!player) return;
  const poisoned = player.isPoisoned?.() || player.isVenomed?.();
  const parasite = { player, active: false };
  pluginApi.emitCustomEvent("nightmare:parasite-orb-eligible", parasite);
  const items = player.getInventory().getItems();
  if (parasite.active) {
    // The Wiki supports either remedy; balm-first is the TSPS selection policy.
    let selected = null;
    for (let slot = 0; slot < items.length; slot++) {
      const itemId = items[slot]?.getId?.() ?? -1;
      const entry = POTION_BY_ITEM_ID.get(itemId);
      if (!entry || pluginApi.core.ItemDefinition.forId(itemId).isNoted()) continue;
      const priority = entry.potion.name === "Relicym's balm" ? 2 : entry.potion.name === "Sanfew serum" ? 1 : 0;
      if (!priority) continue;
      if (!selected || priority > selected.priority ||
          (entry.potion === selected.entry.potion && entry.doses < selected.entry.doses)) {
        selected = { entry, priority, itemId, slot };
      }
    }
    if (selected) {
      handlePotionDrink(player, selected.itemId, selected.slot);
      return;
    }
  }
  if (!poisoned) return;
  let selected = null;
  for (let slot = 0; slot < items.length; slot++) {
    const itemId = items[slot]?.getId?.() ?? -1;
    if (itemId <= 0) continue;
    const entry = POTION_BY_ITEM_ID.get(itemId);
    const strength = entry && CURE_POTIONS.get(entry.potion.name);
    if (strength === undefined || !entry || pluginApi.core.ItemDefinition.forId(itemId).isNoted()) continue;
    if (!selected || strength > selected.strength ||
        (entry.potion === selected.entry.potion && entry.doses < selected.entry.doses)) {
      selected = { entry, strength, itemId, slot };
    }
  }
  if (selected) {
    handlePotionDrink(player, selected.itemId, selected.slot);
    return;
  }
  const fallback = { player, handled: false };
  pluginApi.emitCustomEvent("poison:cure-from-orb", fallback);
  if (!fallback.handled) player.sendMessage("You haven't got anything capable of curing your poison.");
}

/**
 * "potions:dose-family" `{ itemId, family }`: an unnoted potion's family for decanting, from the cache's
 * dose enum where it has one (`doseFamily`): `{ byDose, doses, max }`, `byDose[0]` the empty vessel.
 * Left null for anything else.
 */
function answerDoseFamily(request) {
  const family = request?.itemId > 0 ? doseFamily(request.itemId) : null;
  if (!family || family.doses <= 0) return;
  request.family = { byDose: [...family.byDose], doses: family.doses, max: family.max };
}

/** The recorded "You drink some of ..." line for a potion item, or null where none is recorded. */
function drinkLine(itemId) {
  const name = pluginApi?.core?.CacheDefinitions?.getItem?.(itemId)?.name;
  return name ? DRINK_LINES[name.replace(/\(\d+\)$/, "")] ?? null : null;
}

/** The doses a potion item holds, from its name's "(N)"; 0 when it has none. */
function dosesOf(itemId) {
  const name = pluginApi?.core?.CacheDefinitions?.getItem?.(itemId)?.name ?? "";
  const match = /\((\d+)\)$/.exec(name);
  return match ? Number(match[1]) : 0;
}

/** Apply an existing potion's gameplay effect without consuming a dose or counting a sip.
 * Drinks and environmental rewards use the same restoration/immunity rules as potion items. */
function applyContentEffect(request) {
  if (!request.player || typeof request.name !== "string" || request.applied) return;
  const potion = REGISTERED_POTIONS.find(p => p.name === request.name);
  if (!potion || typeof potion.effect !== "function") return;
  potion.effect(request.player);
  request.applied = true;
}

module.exports = {
  name: "Potions",
  drinkLine,
  description: "Handles drinking potions: dose items, stat boosts and drains, antidotes, restores, stamina, anti-fire and other effects, and their timers.",
  isPotionItem(itemId) {
    return POTION_BY_ITEM_ID.has(itemId);
  },
  _test: {
    applyPrayerRestore, applySanfewRestore, applyAncientBrew, restorePrayerOverheal, applyDivine, divineShock, processDivine,
    applyMenaphiteRemedy, processMenaphite, applyPrayerRegeneration, processPrayerRegeneration, clearPrayerRegeneration,
    resumePrayerRegenerationTimer,
    clearDivineOnDeath,
    applyRankFrothyPotion, applyFoulChunkyPotion, applyRancidSlimyPotion, applyJarOfCongealedBlood,
    processBoostDecay, notePreserveActivated, sendBoostDrainTimer, curePoisonAndVenom, pauseTimedEffects, resumeTimedEffects,
    processStamina, staminaDrainModifier, staminaStatus,
    findPotionEntry: (itemId) => POTION_BY_ITEM_ID.get(itemId) ?? null,
    registeredPotions: () => REGISTERED_POTIONS,
    registerCopy,
    cureFromHealthOrb,
  },
  potionEffects,
  getPotionName(itemId) {
    return POTION_BY_ITEM_ID.get(itemId)?.potion?.name ?? null;
  },
  /** `{ potion, entry, doses, emptyItemId }` for a dose item; `emptyItemId` respects copied potions. */
  doseOf(itemId) {
    const entry = POTION_BY_ITEM_ID.get(itemId);
    if (!entry) return null;
    const lastDose = POTION_BY_ITEM_ID.get(entry.chain[entry.chain.length - 1]);
    return {
      potion: entry.potion,
      entry,
      doses: entry.doses,
      emptyItemId: lastDose?.replacementId ?? entry.potion.emptyItemId,
    };
  },
  countSip,
  leadLinesOf,
  drinkRefusal,
  drinkPermissionRefusal,
  drinkCanUseRefusal,
  drinkTimerRefusal,
  register(api) {
    api.registerRunEnergyDrainModifier(staminaDrainModifier);
    api.registerRunEnergyStatusModifier(staminaStatus);
    api.onCustomEvent("potions:apply-stamina", applyStaminaRequest);
    api.onCustomEvent("potions:apply-effect", applyContentEffect);
    api.onCustomEvent("potions:dose-family", answerDoseFamily);
    api.onCustomEvent("potions:register-copy", registerCopy);
    api.onCustomEvent("potions:register", registerContentPotion);
    api.onCustomEvent("potions:poison-protection", poisonProtection);
    api.onCustomEvent("potions:share", sharePotion);
    api.onCustomEvent("prayer:activated", notePreserveActivated);
    api.onCustomEvent("stats:restore-timer-sent", sendBoostDrainTimer);
    pluginApi = api;
    initDragonfireProtectionCoreAccess(api);
    PERSISTED_ATTRIBUTES.forEach((key) => api.persistAttribute(key));
    api.persistAttribute(ATTR_BOOST_CYCLE_LEFT, 0);
    api.persistAttribute(ATTR_PRAYER_REGEN_STATE, null);
    api.persistAttribute(ATTR_DRAIN_TIMER, null);
    api.onCustomEvent("persistence:snapshot", pauseTimedEffects);
    api.onPlayerLogout(cancelKegSway);
    api.onPlayerLogin(resumeTimedEffects);
    api.onPlayerLogin(resumePrayerRegenerationTimer);
    api.persistAttribute(ATTR_POTIONS_SIPPED);
    api.onPlayerLogin(sendPotionsSipped);
    api.onCustomEvent("potions:sipped", answerPotionsSipped);
    api.onCustomEvent("potions:sip", addSip);
    // "player:died" reaches every death; `onPlayerDeath` stops at the first handler (a quest's own respawn).
    api.onCustomEvent("player:died", clearPrayerRegeneration);
    api.onCustomEvent("player:died", clearDivineOnDeath);
    // { player }: a divine potion's hold ended early, with no line (a TzHaar-Ket-Rak challenge won).
    api.onCustomEvent("potions:end-divine", clearDivineOnDeath);
    api.onItemOnItem(pourPotion, { noted: false });
    api.onItemAction(drinkFromLaterOp);
    api.onItemAction(emptyVessel);
    api.onItemFirstAction((event) => {
      const { player, itemId, slot, preserveInterface } = event;
      return handlePotionDrink(player, itemId, slot, preserveInterface);
    });
    api.onInterfaceActionButton(componentIds(api, HEALTH_ORB_CURE_COMPONENTS), cureFromHealthOrb);
    api.onCustomEvent("skills:current-level-changed", noteDivineDrain);

    api.onPlayerProcess(({ player }) => {
      processStamina(player);
      processDivine(player);
      processOverload(player);
      processMenaphite(player);
      processPrayerRegeneration(player);
      processPrayerEnhance(player);
      processBoostDecay(player);
      processDragonfireProtection(player);
    });

    api.log("registered", {
      potionEntries: POTION_BY_ITEM_ID.size,
      potionGroups: REGISTERED_POTIONS.length,
    });
  },
};
