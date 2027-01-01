"use strict";

/**
 * Powered staves (docs/powered-staves.md): staves with a built-in spell that is the only one they
 * cast, whatever is selected or autocast. One charge a cast; an emptied staff becomes its
 * uncharged version. Shared by the staff plugins in this directory; each keeps its own charging,
 * checking and uncharging, which differ from staff to staff.
 *
 * `definePoweredStaff(api, config)`:
 * - `name`: the staff's name in messages; `chargesKey`: the item meta holding its charges;
 *   `maxCharges`.
 * - `pairs`: [[chargedId, unchargedId], ...]. Only these staves attack with the built-in spell.
 * - `maxHit(player)`, `attackSpeed`, `range` (Longrange adds `LONGRANGE_EXTRA`), `levelRequired`.
 * - `spell(core)`: the spell's look - `castAnimation`, `startGraphic`, `castSound` (sound id),
 *   `impactSound` (sound id, an area sound at the target when the hit lands) and
 *   `castProjectile(cast, castOn)`.
 * - `hitDelay(attacker, target)`: the delay to give the hit (default: the usual magic delay). For a hit live
 *   shows N ticks after the cast, `hitDelayFor(core, target, N)`.
 * - `impact(attacker, target, accurate, hit)`: when set, the impact (or splash) is sent with the cast,
 *   delayed to the projectile's arrival, as live does; return { graphic, areaSound }. Otherwise
 *   `endGraphic` is shown when the hit lands, and a miss splashes, as for spellbook spells.
 * - `landSound`: a sound the caster hears when the hit lands.
 * - `onHitCalc(hit)`, `onHitLanded(hit)`: the staff's own effects (life leech, venom).
 * - `specialId`: while this special is armed the resolver steps aside, so the special's own
 *   method attacks.
 * - `canAttack(player, target)`: false refuses (after sending its own message).
 * - `called`: the staff's name mid-sentence ("the warped sceptre"), for the refusal on a player.
 * - `pvpPlaces`: where its spell can be used on a player (default `PVP_PLACES`), or `ANYWHERE`.
 * - `useChargeAt`: "canAttack" (default) or "start".
 * - `noChargesMessage`, `ranOutMessage`, `chargeUsed(player, staff, left)`, `emptied(player)`.
 * - Every staff's method carries `poweredStaff: true` and `poweredStaffCharged(player)` (the dwarf
 *   multicannon's accuracy reads both: an uncharged staff is no powered staff to it).
 * - `swapWhenEmpty`: false keeps an emptied staff charged (a revenant weapon keeps its deposit).
 * - `chargeless`: true for a staff that never needs charges (the Dawnbringer): it always casts, no charge is
 *   spent, and `chargesKey`, `maxCharges` and the charge messages are not needed.
 */

const LONGRANGE_EXTRA = 2;
/** Live's impact and splash sounds are area sounds this far round the target. */
const IMPACT_SOUND_RANGE = 10;
/** Every built-in staff spell is recognisable by this flag (Surok's powered staff check). */
const POWERED_STAFF_SPELL = "poweredStaffSpell";
/** Every item id a configured powered staff answers to (charged and uncharged), for content that has only the item. */
const poweredStaffItemIds = new Set();

/**
 * Where a powered staff works on another player (docs/powered-staves.md). Wiki, Powered staff (revision 15414781): "the
 * only way" is Castle Wars, the TzHaar Fight Pit, Soul Wars and Clan Wars, whose page has the free-for-all portal too; and
 * Combat ring (revision 14913428), in a house's combat room: "All weapons" and spells. Each names itself in "combat:safe-pvp".
 */
const PVP_PLACES = Object.freeze(["Castle Wars", "TzHaar Fight Pit", "Soul Wars", "Clan Wars", "Combat room"]);
/** Thammaron's and the accursed sceptre. */
const ANYWHERE = "anywhere";
/** A staff no page lets loose on players. */
const NOWHERE = Object.freeze([]);

function clamp(value, max) {
  return Math.max(0, Math.min(max, Math.floor(Number(value) || 0)));
}

function definePoweredStaff(api, config) {
  const core = api.core;
  for (const pair of config.pairs) for (const id of pair) poweredStaffItemIds.add(Number(id));
  const unchargedByCharged = new Map(config.pairs);
  const chargedByUncharged = new Map(config.pairs.map(([charged, uncharged]) => [uncharged, charged]));
  const spells = new WeakMap();
  let method = null;

  const weaponOf = (player) => player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT] ?? null;
  const isCharged = (id) => unchargedByCharged.has(Number(id));
  const isStaff = (id) => isCharged(id) || chargedByUncharged.has(Number(id));
  const chargesOf = (item) => (config.chargeless ? Infinity : clamp(item?.getMetaValue?.(config.chargesKey), config.maxCharges));

  function wields(player, chargedOnly = false) {
    const id = weaponOf(player)?.getId?.();
    return chargedOnly ? isCharged(id) : isStaff(id);
  }

  /** Stores charges and swaps between the charged and uncharged staff to match. */
  function setCharges(item, value) {
    const charges = clamp(value, config.maxCharges);
    item.setMetaValue(config.chargesKey, charges > 0 ? charges : undefined);
    const id = item.getId();
    if (charges > 0 && chargedByUncharged.has(id)) item.setId(chargedByUncharged.get(id));
    if (charges <= 0 && unchargedByCharged.has(id) && config.swapWhenEmpty !== false) item.setId(unchargedByCharged.get(id));
    return charges;
  }

  /**
   * "item:fill-charges" { player, item, handled }: content that hands out a staff ready to use
   * (the PvP Arena's load-outs) asks for a full one: charged, at its most charges.
   */
  function fillCharges(event) {
    if (config.chargeless || !isStaff(event.item?.getId?.())) return;
    setCharges(event.item, config.maxCharges);
    event.handled = true;
  }

  function spellFor(player) {
    let spell = spells.get(player);
    if (spell) return spell;
    const look = config.spell(core);
    spell = new core.CombatNormalSpell({
      spellId: () => config.pairs[0][0],
      maximumHit: () => config.maxHit(player),
      castAnimation: look.castAnimation,
      startGraphic: look.startGraphic ?? (() => null),
      castProjectile: look.castProjectile ?? (() => null),
      // Sent with the cast when the staff times its own impact.
      endGraphic: config.impact ? () => null : (look.endGraphic ?? (() => null)),
      castSound: look.castSound,
      impactSound: look.impactSound,
      // Powered staves pay only the damage-based experience.
      baseExperience: () => 0,
      levelRequired: () => config.levelRequired ?? 1,
    });
    spell[POWERED_STAFF_SPELL] = true;
    spells.set(player, spell);
    return spell;
  }

  /** Takes a charge; an emptied staff becomes the uncharged one. */
  function useCharge(player) {
    const staff = weaponOf(player);
    if (!staff || config.chargeless) return;
    // Content may spare the charge (a league relic): the question every powered staff asks.
    // `extra`: charges given back on top (Demonic Pacts' Regenerate above 100%), up to the staff's most.
    const consume = { player, itemId: staff.getId(), skip: false, extra: 0, magic: true };
    api.emitCustomEvent("combat:consume-charge", consume);
    if (consume.skip) {
      if (consume.extra > 0) setCharges(staff, chargesOf(staff) + consume.extra);
      return;
    }
    const left = setCharges(staff, chargesOf(staff) - 1);
    config.chargeUsed?.(player, staff, left);
    if (left > 0 || config.swapWhenEmpty === false) return;
    player.getEquipment().refreshItems();
    player.getUpdateFlag().flag(core.Flag.APPEARANCE);
    config.emptied?.(player);
    if (config.ranOutMessage) player.sendMessage(config.ranOutMessage);
  }

  function sendImpact(attacker, target, accurate, hit) {
    const impact = config.impact(attacker, target, accurate, hit);
    if (impact?.graphic) target.performGraphic(impact.graphic);
    const sound = impact?.areaSound;
    const at = target.getLocation?.();
    if (sound && at) {
      core.Sounds.playAreaSound({
        soundId: sound.id, x: at.getX(), y: at.getY(), level: at.getZ(), delay: sound.delay ?? 0, radius: IMPACT_SOUND_RANGE,
      });
    }
  }

  function buildMethod() {
    const { MagicCombatMethod, PendingHit } = core;
    return new (class extends MagicCombatMethod {
      canAttack(character, target) {
        const player = character.getAsPlayer();
        if (!wields(player, true) || chargesOf(weaponOf(player)) <= 0) {
          player.sendMessage(config.noChargesMessage);
          player.getCombat().reset();
          return false;
        }
        if (refuses(player, target) || (config.canAttack && config.canAttack(player, target) === false)) {
          player.getCombat().reset();
          return false;
        }
        player.getCombat().setCastSpell(spellFor(player));
        if (config.useChargeAt !== "start") useCharge(player);
        return true;
      }

      start(character, target) {
        if (config.useChargeAt === "start") useCharge(character.getAsPlayer());
        super.start(character, target);
      }

      // A staff's built-in cast is not heard like a spellbook spell: live keeps the wielder's synth
      // even against a player (rsprox 101597, anim 1167 with synth 178).
      sendCastSound(character, _target, sound) {
        MagicCombatMethod.sendPrivateAndAreaCastSound(character, sound);
      }

      /** While the staff is worn: an empty one is refused by canAttack, which says why. */
      canPursue(character) {
        return wields(character.getAsPlayer());
      }

      hits(character, target) {
        const spell = spellFor(character.getAsPlayer());
        const delay = config.hitDelay ? config.hitDelay(character, target) : MagicCombatMethod.hitDelay(character, target, spell);
        // The built-in spell is never the staff's special (the resolver steps aside for that).
        const hit = new PendingHit(character, target, this, { delay, ordinary: true }).setSpell(spell);
        spell.onHitCalc(hit);
        config.onHitCalc?.(hit);
        if (config.impact) sendImpact(character, target, hit.isAccurate(), hit);
        return [hit];
      }

      handleAfterHitEffects(hit) {
        const attacker = hit.getAttacker();
        if (config.impact) {
          hit.getSpell()?.finishCast(attacker, hit.getTarget(), hit.isAccurate(), hit.getTotalDamage(), hit.getSpellContext());
        } else {
          super.handleAfterHitEffects(hit);
        }
        if (config.landSound && attacker?.isPlayer?.()) {
          core.Sounds.sendSound(attacker, new core.Sound(config.landSound, 1, 0, 0));
        }
        config.onHitLanded?.(hit);
      }

      attackSpeed() {
        return config.attackSpeed;
      }

      attackDistance(character) {
        // Longrange is the powered staff's defensive style.
        const longrange = character.getFightType?.()?.getStyle?.() === core.FightStyle.DEFENSIVE;
        return config.range + (longrange ? LONGRANGE_EXTRA : 0);
      }

      /** Keeps attacking: the staff casts on its own, unlike a single manual cast. */
      finished(character) {
        const combat = character.getCombat();
        combat.setPreviousCast(spellFor(character.getAsPlayer()));
        combat.setCastSpell(null);
      }
    })();
  }

  function getMethod() {
    // Flags other content reads off the method (the dwarf multicannon).
    return method ?? (method = Object.assign(buildMethod(), { poweredStaff: true, poweredStaffCharged }));
  }

  /** Whether this staff can't be used on `target`, a player, here; says so. */
  function refuses(player, target) {
    return refusesPlayer(api, player, target, config.called, config.pvpPlaces);
  }

  /** Whether the player's worn staff has a charge to cast with. */
  function poweredStaffCharged(player) {
    return wields(player, true) && chargesOf(weaponOf(player)) > 0;
  }

  function resolve(attacker) {
    if (!attacker?.isPlayer?.()) return null;
    const player = attacker.getAsPlayer();
    if (!wields(player)) return null;
    if (config.specialId && player.isSpecialActivated?.() === true
        && player.getCombatSpecial?.()?.getId?.() === config.specialId) {
      return null;
    }
    return getMethod();
  }

  /**
   * "powered-staff:spell" { player, spell: null }: for the worn staff's special, its built-in
   * spell, `charges`, `useCharge()`, `refusesPlayer(target)`, `attackDistance(character)`,
   * `hitDelay(target)` and `sendImpact(target, accurate)` (when the staff times its own impact).
   */
  function answerSpell(request) {
    const player = request?.player;
    if (!player || request.spell != null || !wields(player)) return;
    request.spell = spellFor(player);
    request.charges = chargesOf(weaponOf(player));
    request.useCharge = () => useCharge(player);
    request.refusesPlayer = (target) => refuses(player, target);
    request.attackDistance = (character) => getMethod().attackDistance(character);
    request.hitDelay = (target) => (config.hitDelay
      ? config.hitDelay(player, target)
      : core.MagicCombatMethod.hitDelay(player, target, request.spell));
    request.sendImpact = config.impact ? (target, accurate) => sendImpact(player, target, accurate) : null;
  }

  return {
    resolver: { resolve },
    answerSpell,
    method: getMethod,
    spellFor,
    useCharge,
    refusesPlayer: refuses,
    chargesOf,
    setCharges,
    fillCharges,
    weaponOf,
    wields,
    isStaff,
    isCharged,
    chargedByUncharged,
    unchargedByCharged,
  };
}

/**
 * Tiles from the caster to the target's nearest tile, the distance projectile packets use: a large target is
 * not measured to its south-west corner (rsprox: seas trident on a size-2 lobster, Eye of Ayak on Tombs of
 * Amascut bosses; the Sanguinesti staff, #2568). Zero inside the footprint; each caller applies its own minimum.
 */
function distance(from, to, CombatPosition) {
  if (CombatPosition?.edgeDistance) return CombatPosition.edgeDistance(from, to);
  const at = from.getLocation(), corner = to.getLocation();
  const size = Math.max(1, to.getSize?.() ?? 1);
  const dx = Math.max(0, corner.getX() - at.getX(), at.getX() - (corner.getX() + size - 1));
  const dy = Math.max(0, corner.getY() - at.getY(), at.getY() - (corner.getY() + size - 1));
  return Math.max(dx, dy);
}

/** The tick live shows a hit on, after the cast, when its projectile ends at `endCycle` (30 cycles a tick). */
function ticksFor(endCycle) {
  return Math.max(1, Math.ceil(endCycle / 30));
}

/**
 * The delay to give a hit that live shows `ticks` after the cast. The engine shows a hit
 * `CombatFactory.hitProcessingDelay` after its delay: a tick against an NPC, none against a player
 * (PID decides there), so that much comes off.
 */
function hitDelayFor(core, target, ticks) {
  return Math.max(0, ticks - core.CombatFactory.hitProcessingDelay({ getTarget: () => target }));
}

/**
 * True, and says so, when `target` is a player and the fight is not in one of `places`. Asked by the method itself, so a
 * special, an autocast and a retaliation meet it too, before a charge or energy is spent. `called`: the staff mid-sentence.
 */
function refusesPlayer(api, player, target, called, places = PVP_PLACES) {
  if (!target?.isPlayer?.() || places === ANYWHERE) return false;
  if (places.length > 0) {
    const fight = { attacker: player, target, safe: false, place: null };
    api.emitCustomEvent("combat:safe-pvp", fight);
    if (fight.safe === true && places.includes(fight.place)) return false;
  }
  player.sendMessage(`You can't use ${called} against other players.`);
  return true;
}

/** True for a built-in powered staff spell (from this helper). */
function isPoweredStaffSpell(spell) {
  return spell?.[POWERED_STAFF_SPELL] === true;
}

/** True for an item (or item id) one of the configured powered staffs answers to. */
function isPoweredStaffItem(itemOrId) {
  const id = typeof itemOrId === "number" ? itemOrId : Number(itemOrId?.getId?.() ?? -1);
  return poweredStaffItemIds.has(id);
}

/** Whether every refund fits at once: a new stack takes a slot of its own, and a matching one needs room. */
function refundsFit(inventory, refunds) {
  const meta = (item) => JSON.stringify(item.getMeta?.() ?? null);
  const newStacks = refunds.filter((refund) => !inventory.getItems().some((held) =>
    held?.getId() === refund.getId() && meta(held) === meta(refund))).length;
  return newStacks <= inventory.getFreeSlots() &&
    refunds.every((refund) => inventory.getAddableAmount(refund) >= refund.getAmount());
}

const PRESET_TEXT = "Preset items cannot be used for this.";

/** Preset (and other untradeable or unbankable) copies keep their restrictions, so they never pay for charges. */
function restricted(item) {
  return !!item && (item.isPresetItem?.() === true || item.isUntradeable?.() === true || item.isUnbankable?.() === true);
}

/** How many of `id` can pay for a charge: the unrestricted copies. */
function plainAmount(inventory, id) {
  // A container without slots (a test stand-in) holds no restricted copies.
  if (typeof inventory.getItems !== "function") return inventory.getAmount(id);
  return inventory.getItems().reduce((total, item) =>
    (item?.getId() === id && !restricted(item) ? total + item.getAmount() : total), 0);
}

/** Takes `amount` of `id` from its unrestricted copies, leaving any restricted one alone. */
function takePlain(inventory, id, amount) {
  if (typeof inventory.getItems !== "function") {
    inventory.deleteNumber(id, amount);
    return;
  }
  let left = amount;
  inventory.getItems().forEach((item, slot) => {
    if (left <= 0 || item?.getId() !== id || restricted(item)) return;
    const taken = Math.min(left, item.getAmount());
    inventory.deleteAtSlot(slot, taken);
    left -= taken;
  });
}

/** Copies of the `amount` of `id` that takePlain would take now, each with its item's own data. */
function plainCopies(inventory, id, amount) {
  const copies = [];
  let left = amount;
  for (const item of inventory.getItems?.() ?? []) {
    if (left <= 0) break;
    if (item?.getId() !== id || restricted(item)) continue;
    const taken = Math.min(left, item.getAmount());
    copies.push(item.clone().setAmount(taken));
    left -= taken;
  }
  return copies;
}

/**
 * The revenant ether weapons' Uncharge and Dismantle ask on the destroy prompt first (DestroyItem's
 * "destroy-item:confirm"); Yes does the action without a chat message.
 */
const ETHER_PROMPT = Object.freeze({
  UNCHARGE_QUESTION: "Are you sure you want to uncharge it?",
  UNCHARGE_NOTE: "If you uncharge this weapon, all the revenant ether will be returned to your inventory.",
  DISMANTLE_QUESTION: "Are you sure you want to dismantle this weapon?",
  ETHER_NOTE: "Your weapon will be broken down for <col=ef1020>7500 Revenant ether</col>.",
  COMPONENTS_NOTE: "You will receive its components back.",
});
/** The destroy sound, which a confirmed Uncharge plays too. */
const UNCHARGE_SOUND = 2381;

function askFirst(api, player, item, question, note, confirm) {
  const slot = player.getInventory().getItems().indexOf(item);
  api.emitCustomEvent("destroy-item:confirm", { player, item, slot, question, note, confirm });
}

/** Dismantling for ether: the weapon's objectbox (`text`, wrapped as live sends it) first, then the prompt. */
function dismantleForEther(api, player, item, text, confirm) {
  const core = api.core;
  const chain = new core.DialogueChainBuilder()
    .add(new core.ItemStatementDialogue(0, item.getId(), text))
    .add(new core.ActionDialogue(1, { execute: () => askFirst(api, player, item, ETHER_PROMPT.DISMANTLE_QUESTION, ETHER_PROMPT.ETHER_NOTE, confirm) }));
  player.getDialogueManager().startDialogues(chain);
}

module.exports = { ETHER_PROMPT, UNCHARGE_SOUND, askFirst, dismantleForEther, definePoweredStaff, refundsFit, restricted, plainAmount, takePlain, plainCopies, PRESET_TEXT, distance, ticksFor, hitDelayFor, refusesPlayer, ANYWHERE, NOWHERE, PVP_PLACES, isPoweredStaffSpell, isPoweredStaffItem, LONGRANGE_EXTRA, IMPACT_SOUND_RANGE };
