/**
 * The wyverns' icy breath, shared by the skeletal (SkeletalWyvern.plugin.js) and Fossil Island
 * (FossilWyverns.plugin.js) wyverns. Wiki Dragonfire: Protect from Magic without a shield cuts the
 * breath to 20, an elemental, mind or dragonfire shield, a dragonfire ward or an ancient wyvern shield
 * to 10; an anti-dragon shield and antifire do nothing. Each wyvern's unprotected maximum is its own
 * Wiki infobox value.
 *
 * The freeze (Wiki Dragonfire: 6.6 seconds, "preventing attacking and movement"; Skeletal_Wyvern/
 * Strategies, citing Mod Ash): with a shield it is 1 in 7, and only the ancient wyvern shield stops it.
 * Without one "the chance to be frozen ... is determined by one's Magic defensive bonuses", so the
 * wyvern's Magic accuracy roll against the player's Magic defence roll stands in for it (the formula is
 * not published: a guess). Protect from Magic gets no 1 in 7 (per reviewer's reading of rsprox 1843,
 * 1857 and local 1000342: 88 of 431 prayed breaths froze; with a shield 18 of 101 in locals 1000221
 * and 1000230).
 *
 * Live (per reviewer's reading of rsprox 3038 ticks 637-648 and 1132-1133): the shield or prayer line
 * is a spam message on the breath's tick; the freeze comes one tick later, before the damage, with
 * "You've been frozen!", and drops the player's target. Attacking while frozen is answered with
 * "You're frozen and can't move!".
 */
const Dragonfire = require("../../combat/DragonfireProtection");

const PROTECTED_MAX = Object.freeze({ prayer: 20, shield: 10 });
const FREEZE_TICKS = 11; // 6.6 seconds
/** With a shield (not the ancient wyvern shield) the breath freezes 1 time in 7 (Mod Ash, via the Wiki). */
const FREEZE_DENOMINATOR_SHIELD = 7;
/** The spotanim slot a shield charged by the breath glows in: the breath's impact is in slot 0. */
const SHIELD_GLOW_SLOT = 1;
/** The breath's impact graphic (cache wyvern_skeleton_impact_breath). */
const IMPACT_SPOTANIM = 502;
const FREEZE_KIND = "icy-breath";

const MESSAGES = Object.freeze({
  shield: "Your shield absorbs most of the wyvern's icy breath!",
  prayer: "Your prayer resists some of the wyvern's icy breath!",
  frozen: "You've been frozen!",
  frozenAttack: "You're frozen and can't move!",
});

/** Shields that cut the breath to 10 (Wiki). The anti-dragon shield is not among them. */
const BREATH_SHIELDS = new Set([
  "Elemental shield", "Mind shield", "Dragonfire shield", "Dragonfire ward", "Ancient wyvern shield",
]);
const FREEZE_IMMUNE_SHIELD = "Ancient wyvern shield";
const SHIELD_SLOT = 5;

/** The freeze timer a wyvern's breath put on each player, so only that freeze refuses attacks. */
const breathFreezes = new WeakMap();

/** The breath's maximum for a wyvern whose unprotected maximum is `unprotected`. */
function breathMax(unprotected, { shield, prayer }) {
  if (shield) return Math.min(unprotected, PROTECTED_MAX.shield);
  if (prayer) return Math.min(unprotected, PROTECTED_MAX.prayer);
  return unprotected;
}

function shieldName(player) {
  const item = player.getEquipment().get(SHIELD_SLOT);
  const def = item && item.getId() > 0 ? item.getDefinition() : null;
  return def && !def.isNoted() ? def.getName() : "";
}

/**
 * Whether this breath freezes `player`: never with the ancient wyvern shield, 1 in 7 with another
 * breath shield, otherwise the wyvern's Magic accuracy roll against the player's Magic defence (guess).
 */
function rollsFreeze(api, character, player, name) {
  if (name === FREEZE_IMMUNE_SHIELD) return false;
  if (BREATH_SHIELDS.has(name)) return api.core.Misc.randomInclusive(0, FREEZE_DENOMINATOR_SHIELD - 1) === 0;
  const { AccuracyFormulasDpsCalc, CombatType } = api.core;
  return AccuracyFormulasDpsCalc.rollAccuracy(character, player, CombatType.MAGIC) === true;
}

function frozenByBreath(api, player) {
  const timer = player.getTimers().timers().get(api.core.TimerKey.FREEZE);
  return !!timer && timer.ticks() > 0 && breathFreezes.get(player) === timer;
}

/** The freeze, a tick after the breath: it holds the player, tells them and drops their target. */
function freeze(api, player) {
  if (!player.isRegistered() || player.getHitpoints() <= 0 || player.isUntargetable() || player.isNeedsPlacement()) return;
  const timers = player.getTimers().timers();
  const { TimerKey } = api.core;
  const before = timers.get(TimerKey.FREEZE);
  api.getCombatFactory().freezeTicks(player, FREEZE_TICKS, MESSAGES.frozen, null, FREEZE_KIND);
  const after = timers.get(TimerKey.FREEZE);
  if (!after || after === before || after.ticks() <= 0) return;
  breathFreezes.set(player, after);
  player.getCombat().reset(false);
}

function later(api, ticks, action) {
  const { Task, TaskManager } = api.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }

    execute() {
      this.stop();
      action();
    }
  })());
}

/**
 * The breath's hit from `character` on `target`, landing after `delay` ticks: its own damage table
 * (no accuracy roll, no generic prayer stage). On a player it also sends the shield or prayer line now,
 * charges a dragonfire shield or ward (Wiki: "one charge per ... icy breath attack from wyverns")
 * and rolls the freeze, which lands a tick later. `impactOnLanding` plays the impact graphic when the
 * hit lands (skeletal wyverns); the Fossil Island wyverns send theirs, delayed, on the attack tick.
 */
function breathHit(api, method, character, target, delay, unprotected, { impactOnLanding = false } = {}) {
  const { PendingHit, Misc, ChatType } = api.core;
  const hit = new PendingHit(character, target, method, { delay, rollAccuracy: false });
  hit.markProtectionBypassed();
  hit.wyvernBreath = true;
  hit.wyvernImpact = impactOnLanding;
  if (!target.isPlayer()) {
    hit.setTotalDamage(Misc.randomInclusive(0, unprotected));
    return hit;
  }
  const player = target.getAsPlayer();
  const PrayerHandler = api.getPrayerHandler();
  const name = shieldName(player);
  const shield = BREATH_SHIELDS.has(name);
  const prayer = PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MAGIC);
  hit.setTotalDamage(Misc.randomInclusive(0, breathMax(unprotected, { shield, prayer })));
  if (shield || prayer) {
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, shield ? MESSAGES.shield : MESSAGES.prayer);
  }
  Dragonfire.sendDragonfireMessages(player, Dragonfire.emitDragonfireBreath(character, player, [], SHIELD_GLOW_SLOT));
  if (rollsFreeze(api, character, player, name)) later(api, 1, () => freeze(api, player));
  return hit;
}

/** The impact graphic, for breaths that show it as the hit lands. */
function landBreath(api, hit) {
  if (!hit || !hit.wyvernBreath || !hit.wyvernImpact) return;
  const target = hit.getTarget();
  if (target) target.performGraphic(new api.core.Graphic(IMPACT_SPOTANIM));
}

/**
 * `onCanAttack`: a player a wyvern's breath froze can't attack until it thaws. Their own attack is
 * told so; an auto-retaliation is dropped without a word (Wiki Dragonfire: they fight back afterwards
 * only with auto-retaliate on, on a later hit).
 */
function refuseFrozenAttack(api, event) {
  const attacker = event.attacker;
  if (!event.method || !attacker?.isPlayer?.()) return;
  const player = attacker.getAsPlayer();
  if (!frozenByBreath(api, player)) return;
  event.allow = false;
  if (player.getCombat().isAutoRetaliating() !== true) event.message = MESSAGES.frozenAttack;
}

/** Hooks the frozen-player rule. Both wyvern plugins call it; a second hook refuses the same attacks. */
function register(api) {
  Dragonfire.initDragonfireProtectionCoreAccess(api);
  api.onCanAttack(refuseFrozenAttack.bind(null, api));
}

module.exports = {
  breathMax, breathHit, landBreath, shieldName, register, frozenByBreath, rollsFreeze,
  BREATH_SHIELDS, FREEZE_IMMUNE_SHIELD, FREEZE_TICKS, FREEZE_DENOMINATOR_SHIELD, PROTECTED_MAX, MESSAGES,
  IMPACT_SPOTANIM,
};
