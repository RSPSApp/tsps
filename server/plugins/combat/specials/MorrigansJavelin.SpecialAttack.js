// TODO: ported from xrsps-typescript; untested.
module.exports = function registerMorrigansJavelinSpecialAttack(api) {
  const { Animation, CombatSpecial, Equipment, Flag, HitDamage, HitMask, Item, ItemIdentifiers, Projectile, RangedCombatMethod, Sound, Sounds, Task, TaskManager, WeaponInterfaceManager } = api.core;

  const DRAIN = 50;
  const ACCURACY_MULTIPLIER = 1.5;
  const BLEED_FRACTION = 0.75;
  const BLEED_CHUNK = 10;
  const BLEED_INTERVAL_TICKS = 1;
  const ANIMATION = new Animation(11467); // WEAPON_MORRIGANS_JAVELIN_SPECIAL01
  const BLEED_TASK_KEY_ATTRIBUTE = "combat:bleed:task-key";
  // Wiki (Morrigan's javelin): the target's chatbox, with the first damage and with each later one.
  const BLEED_STARTS = "You start to bleed as a result of the javelin strike.";
  const BLEED_CONTINUES = "You continue to bleed as a result of the javelin strike.";
  const JAVELIN_ITEM_IDS = [
    ItemIdentifiers.MORRIGANS_JAVELIN,
    ItemIdentifiers.MORRIGANS_JAVELIN_2,
    ItemIdentifiers.MORRIGANS_JAVELIN_3,
    ItemIdentifiers.MORRIGANS_JAVELIN_BH_,
    ItemIdentifiers.MORRIGANS_JAVELIN_BH__2,
  ];

  function applyBleed(attacker, target, damage) {
    if (!attacker.isPlayer() || !target.isPlayer()) {
      return;
    }

    let remainingDamage = Math.floor(Math.floor(damage) * BLEED_FRACTION);
    if (remainingDamage <= 0) {
      return;
    }

    // ponytail: one active bleed per target; upstream stacks simultaneous bleeds.
    const player = target.getAsPlayer();
    const previousKey = player.getAttribute?.(BLEED_TASK_KEY_ATTRIBUTE);
    if (previousKey) {
      TaskManager.cancelTasks(previousKey);
    }
    const bleedTaskKey = {};
    player.setAttribute?.(BLEED_TASK_KEY_ATTRIBUTE, bleedTaskKey);

    const clear = () => player.setAttribute?.(BLEED_TASK_KEY_ATTRIBUTE, null);
    let line = BLEED_STARTS;

    TaskManager.submit(new (class extends Task {
      constructor() {
        super(BLEED_INTERVAL_TICKS, bleedTaskKey);
      }

      execute() {
        if (!attacker.isRegistered() || !target.isRegistered() || target.getHitpoints() <= 0) {
          clear();
          this.stop();
          return;
        }
        const damageToDeal = Math.min(BLEED_CHUNK, remainingDamage);
        remainingDamage -= damageToDeal;
        target.getCombat().getHitQueue().addPendingDamage([new HitDamage(damageToDeal, HitMask.RED).markStatusDamage().setSource(attacker)]);
        player.sendMessage(line);
        line = BLEED_CONTINUES;
        if (remainingDamage <= 0) {
          clear();
          this.stop();
        }
      }
    })());
  }

  class MorrigansJavelinCombatMethod extends RangedCombatMethod {
    canAttack(character, target) {
      if (!character.isPlayer()) {
        return false;
      }
      return JAVELIN_ITEM_IDS.includes(
        CombatSpecial.weaponIdFor(character.getAsPlayer())
      );
    }

    start(character, target) {
      const player = character.getAsPlayer();
      CombatSpecial.drain(player, DRAIN);
      player.performAnimation(ANIMATION);
      Sounds.sendSound(character, Sound.THROW_DART);
      // Phantom Strike throws Morrigan's own javelin (SpotanimID.MORRIGANS_JAVELIN_TRAVEL 1620);
      // 1622 is Araxxor's magic projectile.
      Projectile.createProjectile(character, target, 1620, 30, 60, 40, 36).sendProjectile();
      MorrigansJavelinCombatMethod.decrementThrownWeapon(player, 1);
    }

    handleAfterHitEffects(hit) {
      if (!hit.isAccurate() || Math.floor(hit.getTotalDamage()) <= 0) {
        return;
      }
      applyBleed(hit.getAttacker(), hit.getTarget(), hit.getTotalDamage());
    }

    static decrementThrownWeapon(player, amount) {
      const item = player.getEquipment().get(Equipment.WEAPON_SLOT);
      // Wiki: the Bounty Hunter one has unlimited throws (BountyHunterWeapons.plugin.js keeps it on an ordinary throw).
      if (item.getId() === ItemIdentifiers.MORRIGANS_JAVELIN_BH_) return;
      item.decrementAmountBy(amount);

      if (item.getAmount() <= 0) {
        player.sendMessage("You have run out of ammunition!");
        player.getEquipment().set(Equipment.WEAPON_SLOT, new Item(-1));
        WeaponInterfaceManager.assign(player);
        player.getUpdateFlag().flag(Flag.APPEARANCE);
      }

      player.getEquipment().refreshItems();
    }
  }

  // A bleed cure ("combat:clear-bleed") also ends this bleed, which keeps its own task outside the shared
  // one (Bleed.plugin.js).
  api.onCustomEvent?.("combat:clear-bleed", (event) => {
    const player = event.target;
    const key = player?.getAttribute?.(BLEED_TASK_KEY_ATTRIBUTE);
    if (!key) return;
    TaskManager.cancelTasks(key);
    player.setAttribute?.(BLEED_TASK_KEY_ATTRIBUTE, null);
    event.cleared = true;
  });

  api.registerCombatSpecial({
    id: "morrigans_javelin",
    itemIds: JAVELIN_ITEM_IDS,
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: ACCURACY_MULTIPLIER,
    traits: {
      hitCount: 1,
      accuracyMultiplier: ACCURACY_MULTIPLIER,
      damageMultiplier: 1,
      rollAttackType: "ranged",
      damageType: "ranged",
    },
    combatMethod: new MorrigansJavelinCombatMethod(),
  });
};
