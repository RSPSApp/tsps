// Scatter Ashes (https://oldschool.runescape.wiki/w/Purging_staff): 25% special energy, on the
// Arceuus spellbook. The special is a demonbane spell cast: the best of Dark, Superior and
// Inferior Demonbane the player can cast — what the world's spell locks leave open (A Kingdom
// Divided closes Dark and Superior), the Magic level and the runes — with its cast
// animation/graphics, Magic XP and spell range (10 tiles). A non-demon target is refused before
// anything is spent; without the spellbook, level or runes for any demonbane spell the special
// is refused too, both with the lines below, disarming it. When the hit kills the demon, the
// demon shows the staff's own `vfx_ignite_staff_01_2x2` with the caster's `ignited_staff_01`
// synth, the energy it spent is refunded and the next attack comes 3 ticks sooner.
//
// Live (revision 243 capture): 19 Scatter Ashes casts at Yama's void flares,
// each `sa_attack` 1->0, `tracking_special_attacks_used` +1 and `sa_energy` -250 at the cast
// (ticks 418, 647, 717, 1207, 1215, 1402, 1465, 1468, 1531, 1534, 2176, 2184, 2387, 2767, 2775,
// 3108, 3111, 3180, 3183); the cast plays `human_spellcast_demonbane` and
// `dark_demonbane_cast_spotanim`, pays Dark Demonbane's 7 fire + 2 soul runes, and lands 3 ticks
// later (418 -> 421). Every one killed its flare: at that landing tick `sa_energy` +250 refunds
// it, the flare shows `vfx_ignite_staff_01_2x2` and the caster hears `ignited_staff_01`, and the
// next cast comes 3 ticks after the cast (418 -> 421, 1207 -> 1210, 1465 -> 1468,
// 1531 -> 1534, 3108 -> 3111, 3183 -> 3186) rather than 5 (1468 -> 1472 was the click's doing).
// A landing that does not kill shows neither effect (public 235/03315 ticks 3029 and 3269,
// 235/03323 tick 6417).
// Casts at a distance without walking in: 6 tiles at 1465, 9 tiles in rsprox transcripts
// 235/03323. Public rsprox.net 235/03315 ticks 2832-2834 (standard spellbook, kourend
// hellhound): "You lack the requirements to cast a demonbane spell!", `sa_attack` 1->0, no
// energy spent; ticks 2862-2863 and 2914-2915 (kourend skeleton): "You can't use this special
// attack against non-demon enemies.", likewise disarmed and nothing spent.
module.exports = function registerPurgingStaffSpecialAttack(api) {
  const { CombatSpecial, CombatSpells, Graphic, ItemIdentifiers, MagicCombatMethod, MagicSpellbook, PluginManager, Skill, Sound, Sounds, Spell } = api.core;

  const DRAIN = 25;
  /** Wiki: the next attack can be used three ticks earlier (and is processed at the hit's landing). */
  const KILL_ATTACK_DELAY_REDUCTION = 3;
  const NON_DEMON_MESSAGE = "You can't use this special attack against non-demon enemies.";
  const NO_SPELL_MESSAGE = "You lack the requirements to cast a demonbane spell!";
  /** The killing hit's own effect: `vfx_ignite_staff_01_2x2` on the demon, `ignited_staff_01` to the caster. */
  const KILL_GRAPHIC = new Graphic(2812);
  const KILL_SOUND = new Sound(9315, 1, 5, 0);
  /** Strongest first: Scatter Ashes uses the best demonbane spell the player can cast. */
  const DEMONBANE_SPELLS = [CombatSpells.DARK_DEMONBANE, CombatSpells.SUPERIOR_DEMONBANE, CombatSpells.INFERIOR_DEMONBANE];
  /** player -> the energy this cast drained, for the kill refund: set in start(), read in hits(). */
  const drainedByPlayer = new WeakMap();

  function isDemon(target) {
    return target?.isNpc?.() === true && target.getAsNpc().getCurrentDefinition().hasAttribute("demon");
  }

  /**
   * Whether the world's spell locks allow this spell: A Kingdom Divided closes Dark and Superior Demonbane and
   * leaves Ghostly Grasp and Inferior Demonbane open (ArceuusQuestLock). Those hooks refuse with their own line,
   * so the player's messages are silenced for the query: the selection only asks, and a spell the special did not
   * pick must not speak for it.
   */
  function spellAllowed(player, spell) {
    const own = Object.prototype.hasOwnProperty.call(player, "sendMessage");
    const sendMessage = player.sendMessage;
    player.sendMessage = () => {};
    try {
      return PluginManager.emitSpellDisabled(player, spell.getSpellbook(), spell.spellId(), spell) !== true;
    } finally {
      if (own) player.sendMessage = sendMessage;
      else delete player.sendMessage;
    }
  }

  /** The spell's world lock, Magic level and runes (staves, tomes and rune pouches counted), without side effects. */
  function canCastSpell(player, spell) {
    if (!spellAllowed(player, spell)) {
      return false;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.MAGIC) < spell.levelRequired()) {
      return false;
    }
    const items = spell.itemsRequired(player);
    if (!Array.isArray(items) || items.length === 0) {
      return true;
    }
    const needed = spell.itemsToConsume(player, items);
    const short = Spell.inventoryShortfall(player, needed);
    return short.length === 0 || PluginManager.checkSpellRuneSource(player, short) === true;
  }

  function bestDemonbaneSpell(player) {
    if (player.getSpellbook() !== MagicSpellbook.ARCEUUS) {
      return null;
    }
    return DEMONBANE_SPELLS.find((spell) => canCastSpell(player, spell)) ?? null;
  }

  function refuse(player, message) {
    player.sendMessage(message);
    player.setSpecialActivated(false);
    CombatSpecial.updateBar(player);
    // The clicked target is given up, as live does: the weapon's melee attack does not follow the refusal.
    player.getCombat().reset();
  }

  /** The demon died to the Scatter Ashes hit: show it, refund the energy it spent and bring the next attack forward. */
  function rewardKill(player, target, drained) {
    target.performGraphic(KILL_GRAPHIC);
    Sounds.sendSound(player, KILL_SOUND);
    if (drained > 0) {
      player.incrementSpecialPercentage(drained);
      CombatSpecial.updateBar(player);
    }
    const combat = player.getCombat();
    combat.setAttackDelay(combat.getAttackDelay() - KILL_ATTACK_DELAY_REDUCTION);
  }

  class PurgingStaffCombatMethod extends MagicCombatMethod {
    /** Pursuit asks quietly; canAttack owns the refusal lines and the disarm. */
    canPursue() {
      return true;
    }

    canAttack(character, target) {
      if (!character.isPlayer()) {
        return false;
      }
      const player = character.getAsPlayer();
      if (!isDemon(target)) {
        refuse(player, NON_DEMON_MESSAGE);
        return false;
      }
      const spell = bestDemonbaneSpell(player);
      if (!spell) {
        refuse(player, NO_SPELL_MESSAGE);
        return false;
      }
      // The cast is this demonbane spell: the roll, the cast and the landing all read the selected spell.
      const combat = player.getCombat();
      combat.setCastSpell(spell);
      const admitted = super.canAttack(character, target);
      if (!admitted && combat.getCastSpell() === spell) {
        combat.setCastSpell(null);
      }
      return admitted;
    }

    start(character, target) {
      if (character.isPlayer()) {
        const player = character.getAsPlayer();
        const before = player.getSpecialPercentage();
        CombatSpecial.drain(player, DRAIN);
        drainedByPlayer.set(player, Math.max(0, before - player.getSpecialPercentage()));
      }
      super.start(character, target);
    }

    /**
     * Every special carries on with the weapon's normal attack afterwards. The magic cast teardown would reset
     * combat for a player who is not autocasting (live 235/03323 tick 6418: the staff swings in melee), so only
     * the temporary cast is cleared and recorded.
     */
    finished(character) {
      const combat = character.getCombat();
      const current = combat.getCastSpell();
      combat.setCastSpell(null);
      combat.setPreviousCast(current);
    }

    hits(character, target) {
      const hits = super.hits(character, target);
      const player = character.isPlayer() ? character.getAsPlayer() : null;
      const drained = player ? (drainedByPlayer.get(player) ?? 0) : 0;
      if (player) {
        drainedByPlayer.delete(player);
      }
      for (const hit of hits ?? []) {
        let rewarded = false;
        for (const damage of hit.getHits?.() ?? []) {
          // Health is taken off the target after the landing, so watch the splat itself: the kill is
          // the hit whose damage brought the demon to 0 (a hit after it deals none).
          damage.onApplied?.((damageTaken) => {
            if (rewarded || !(damageTaken > 0) || !(target.getHitpoints?.() <= 0)) {
              return;
            }
            rewarded = true;
            rewardKill(player, target, drained);
          });
        }
      }
      return hits;
    }
  }

  api.registerCombatSpecial({
    id: "purging_staff",
    itemIds: [ItemIdentifiers.PURGING_STAFF, ItemIdentifiers.PURGING_STAFF_2],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    traits: {
      hitCount: 1,
      accuracyMultiplier: 1,
      damageMultiplier: 1,
      rollAttackType: "magic",
      damageType: "magic",
    },
    combatMethod: new PurgingStaffCombatMethod(),
  });
};
