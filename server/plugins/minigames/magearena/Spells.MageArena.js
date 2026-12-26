"use strict";

/**
 * Charging the god spells (https://oldschool.runescape.wiki/w/Mage_Arena): a god spell may only
 * be cast outside the Mage Arena once it has been cast 100 times inside the arena on a battle
 * mage - a splash counts. One persisted counter per god, `mage-arena:charge:<god>`, doubles as
 * the unlock flag (>= 100), so it survives logout. The gate rides `onSpellDisabled`, which
 * `Spell.canCast` consults before consuming runes (server/src/.../magic/Spell.ts), so a locked
 * spell is truly cancelled without core edits. `canCast` may be asked several times a tick, so
 * the refusal message is throttled.
 */

const { World } = require("../../../src/main/typescript/elvarg/game/World");

const CASTS_REQUIRED = 100;
const ARENA = Object.freeze({ minX: 3089, maxX: 3117, minY: 3921, maxY: 3946, z: 0 });
/** What a god's varp holds once its spell is unlocked (RSProx 235/3344, tick 4457: 99, 100, 1000). */
const UNLOCKED_VARP_VALUE = 1000;
const DENY_MESSAGE_INTERVAL_TICKS = 2;

/** Spell ids of the three god spells (core CombatSpells). */
const SARADOMIN_STRIKE = 1190;
const CLAWS_OF_GUTHIX = 1191;
const FLAMES_OF_ZAMORAK = 1192;
/** Battle mage NPC ids (core NpcIdentifiers BATTLE_MAGE/_2/_3). */
const BATTLE_MAGE_IDS = new Set([1610, 1611, 1612]);

const GODS = Object.freeze([
  Object.freeze({ name: "Saradomin Strike", summoned: "a Saradomin Strike", spellId: SARADOMIN_STRIKE, counter: "mage-arena:charge:saradomin", varp: 268 }),
  Object.freeze({ name: "Claws of Guthix", summoned: "the Claws of Guthix", spellId: CLAWS_OF_GUTHIX, counter: "mage-arena:charge:guthix", varp: 269 }),
  Object.freeze({ name: "Flames of Zamorak", summoned: "the Flames of Zamorak", spellId: FLAMES_OF_ZAMORAK, counter: "mage-arena:charge:zamorak", varp: 270 }),
]);
const GOD_BY_SPELL = new Map(GODS.map((god) => [god.spellId, god]));

const lastDeniedAt = new WeakMap();

function inArena(player) {
  const at = player?.getLocation?.();
  return at != null && at.getZ() === ARENA.z
    && at.getX() >= ARENA.minX && at.getX() <= ARENA.maxX
    && at.getY() >= ARENA.minY && at.getY() <= ARENA.maxY;
}

function chargeOf(player, god) {
  return Math.min(CASTS_REQUIRED, Math.max(0, Number(player.getAttribute(god.counter)) || 0));
}

function isUnlocked(player, god) {
  return chargeOf(player, god) >= CASTS_REQUIRED;
}

/**
 * The message box that follows the unlock line on the same tick, its text logged to the chat as a
 * mesbox line first (RSProx 235/3344 ticks 4457 and on: messagebox 229, for all three gods).
 */
function chargedBoxText(god) {
  return `Congratulations. Your ability to summon ${god.summoned} has<br>improved. You may now use this spell outside of the Arena.`;
}

function showChargedBox(player, god) {
  if (!api) return;
  player.getDialogueManager().startDialogues(new api.core.DialogueChainBuilder().add(
    new api.core.StatementDialogue(0, chargedBoxText(god)),
  ));
}

function sendCounter(player, god, value) {
  player.getPacketSender().sendConfig(god.varp, value);
}

/** At login: the casts so far, or 1000 for an unlocked spell. */
function sendCounters({ player }) {
  for (const god of GODS) sendCounter(player, god, isUnlocked(player, god) ? UNLOCKED_VARP_VALUE : chargeOf(player, god));
}

/** One resolved cast on a battle mage. Returns true when it counted. */
function awardCast(player, god) {
  const current = chargeOf(player, god);
  if (current >= CASTS_REQUIRED) return false;
  const next = current + 1;
  player.setAttribute(god.counter, next);
  sendCounter(player, god, next);
  if (next === CASTS_REQUIRED) {
    sendCounter(player, god, UNLOCKED_VARP_VALUE);
    // RSProx 235/3344: "You can now cast Claws of Guthix outside the Arena." (also Saradomin Strike, Flames of Zamorak).
    player.sendMessage(`You can now cast ${god.name} outside the Arena.`);
    showChargedBox(player, god);
  }
  return true;
}

/** A spell hit resolved (it lands after this, splash or not); count it if it qualifies. */
function hitResolved({ attacker, target, hit }) {
  if (attacker?.isPlayer?.() !== true || target?.isNpc?.() !== true) return;
  if (!BATTLE_MAGE_IDS.has(target.getId?.())) return;
  if (!inArena(attacker)) return;
  const god = GOD_BY_SPELL.get(hit.getSpell()?.spellId());
  if (god) awardCast(attacker, god);
}

function sendLockedMessage(player, god) {
  const now = World.getProcessCycle();
  if (now < (lastDeniedAt.get(player) ?? 0)) return;
  lastDeniedAt.set(player, now + DENY_MESSAGE_INTERVAL_TICKS);
  player.sendMessage(
    `You need to cast ${god.name} 100 times inside the Mage Arena before you can cast it outside.`
  );
}

/** Block a locked god spell outside the arena; the cast is cancelled by Spell.canCast. */
function spellDisabled(event) {
  const god = GOD_BY_SPELL.get(event.spellId);
  if (!god || !event.player) return;
  if (inArena(event.player) || isUnlocked(event.player, god)) return;
  // Content may lift the requirement ("magic:spell-unlocked", a league relic that unlocks every spell).
  const unlock = { player: event.player, spellId: event.spellId, unlocked: false };
  api?.emitCustomEvent?.("magic:spell-unlocked", unlock);
  if (unlock.unlocked === true) return;
  event.disabled = true;
  sendLockedMessage(event.player, god);
}

let api = null;

module.exports = function registerSpells(pluginApi) {
  api = pluginApi;
  api.persistAttribute(GODS[0].counter);
  api.persistAttribute(GODS[1].counter);
  api.persistAttribute(GODS[2].counter);
  api.onPlayerLogin(sendCounters);
  api.onSpellDisabled(spellDisabled);
  api.onCombatHitResolved(hitResolved);
};

Object.assign(module.exports, {
  // Kolodion's progress lines read the same counters.
  GODS,
  CASTS_REQUIRED,
  chargeOf,
  _test: {
    ARENA,
    CASTS_REQUIRED,
    GODS,
    BATTLE_MAGE_IDS,
    inArena,
    chargeOf,
    isUnlocked,
    awardCast,
    chargedBoxText,
    hitResolved,
    spellDisabled,
  },
});
