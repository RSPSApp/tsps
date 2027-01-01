/** Each attack's travel spotanim in the cache (chaoselemental_spotanim_*_travel); Discord's impact is 558. */
const ChaosElementalAttackType = {
  DISCORD: 557,
  DISARM: 551,
  TELEPORT: 554,
};

const SPECIAL_HIT_DELAY = 2;

/**
 * The players it has done these to in its life (its respawn is a new NPC without them), for its
 * Combat Achievements: Madness unequipped something of theirs (Hoarder), one of its attacks
 * damaged them (The Flincher).
 */
const DISARMED_ATTRIBUTE = "chaos-elemental:disarmed-players";
const DAMAGED_ATTRIBUTE = "chaos-elemental:damaged-players";

function markPlayer(npc, attribute, player) {
  if (!npc?.setAttribute) return;
  const players = npc.getAttribute(attribute) ?? new Set();
  players.add(player);
  npc.setAttribute(attribute, players);
}

/** Core classes, from api.core when the combat method is built. */
let Animation, CombatType, Equipment, Flag, Graphic, Item, Misc, PendingHit, Projectile, WeaponInterfaceManager;
let BonusManager;
let RegionManager;
let TaskManager;

/** The combat method, built on api.core's classes. */
function combatClass(api) {
  ({ Animation, CombatType, Equipment, Flag, Graphic, Item, Misc, PendingHit, Projectile, WeaponInterfaceManager } = api.core);
  BonusManager = api.getBonusManager();
  RegionManager = api.getRegionManager();
  TaskManager = api.getTaskManager();
  const { CombatMethod, Task } = api.core;
  const REGULAR_COMBAT_TYPES = [CombatType.MELEE, CombatType.RANGED, CombatType.MAGIC];

  class ChaosElementalTask extends Task {
    constructor(delay, execFunc, key, immediate) {
      super(delay, key, immediate);
      this.execFunc = execFunc;
    }

    execute() {
      this.execFunc();
      this.stop();
    }
  }

  class ChaosElementalCombatMethod extends CombatMethod {
    static MELEE_COMBAT_GFX = new Graphic(869, 0);
    static RANGED_COMBAT_GFX = new Graphic(867, 0);
    static MAGIC_COMBAT_GFX = new Graphic(868, 0);

    constructor() {
      super();
      this.currentAttack = ChaosElementalAttackType.DISCORD;
      this.currentCombatType = CombatType.MAGIC;
    }

    type() {
      return this.currentCombatType;
    }

    hits(character, target) {
      if (this.currentAttack !== ChaosElementalAttackType.DISCORD) {
        return [];
      }
      return [new PendingHit(character, target, this, this.landing ?? 2)];
    }

    start(character, target) {
      this.selectAttack();
      character.performAnimation(new Animation(character.getAttackAnim()));
      // 10 cycles a tile over its 8-tile reach instead of a flat 70; the hit (or the special's
      // effect) lands on the tick the orb does (#1862).
      const end = Projectile.arrivalCycles(character, target, 45, 10);
      this.landing = Projectile.ticksToLand(end);
      Projectile.createProjectile(character, target, this.currentAttack, 40, end, 31, 43).sendProjectile();

      if (this.currentAttack !== ChaosElementalAttackType.DISCORD) {
        const queuedAttack = this.currentAttack;
        TaskManager.submit(
          new ChaosElementalTask(
            this.landing,
            () => applyChaosElementalSpecial(queuedAttack, character, target),
            target,
            false
          )
        );
      }
    }

    attackDistance() {
      return 8;
    }

    finished() {
    }

    selectAttack() {
      // OSRS strategy notes Confusion is less frequent than Madness, so weight teleport lower.
      const specialRoll = Misc.getRandom(19);
      if (specialRoll === 0) {
        this.currentAttack = ChaosElementalAttackType.TELEPORT;
        this.currentCombatType = CombatType.MAGIC;
        return;
      }
      if (specialRoll <= 3) {
        this.currentAttack = ChaosElementalAttackType.DISARM;
        this.currentCombatType = CombatType.MAGIC;
        return;
      }

      this.currentAttack = ChaosElementalAttackType.DISCORD;
      this.currentCombatType = REGULAR_COMBAT_TYPES[Misc.getRandom(REGULAR_COMBAT_TYPES.length - 1)];
    }

    handleAfterHitEffects(hit) {
      if (!hit || !hit.getTarget()) {
        return;
      }
      const target = hit.getTarget();
      if (target.isPlayer?.() && Number(hit.getTotalDamage?.() ?? 0) > 0) markPlayer(hit.getAttacker?.(), DAMAGED_ATTRIBUTE, target.getAsPlayer());
      switch (this.currentCombatType) {
        case CombatType.MELEE:
          target.performGraphic(ChaosElementalCombatMethod.MELEE_COMBAT_GFX);
          break;
        case CombatType.RANGED:
          target.performGraphic(ChaosElementalCombatMethod.RANGED_COMBAT_GFX);
          break;
        case CombatType.MAGIC:
          target.performGraphic(ChaosElementalCombatMethod.MAGIC_COMBAT_GFX);
          break;
        default:
          break;
      }

    }
  }

  return ChaosElementalCombatMethod;
}

function applyChaosElementalSpecial(attackType, character, target) {
  if (!target?.isPlayer?.()) {
    return;
  }

  const player = target.getAsPlayer();
  if (attackType === ChaosElementalAttackType.DISARM) {
    if (disarmChaosElemental(player)) markPlayer(character, DISARMED_ATTRIBUTE, player);
    return;
  }

  if (attackType === ChaosElementalAttackType.TELEPORT) {
    const destination = findChaosTeleportDestination(character, player);
    if (!destination) {
      return;
    }
    player.moveTo(destination);
    player.sendMessage("The Chaos elemental has teleported you.");
  }
}

/** Madness: up to four worn items into the inventory, the weapon first. Whether it took any. */
function disarmChaosElemental(player) {
  const inventory = player.getInventory();
  const equipment = player.getEquipment();
  const candidateSlots = getChaosDisarmSlots(player);

  let removedItems = 0;
  for (const slot of candidateSlots) {
    if (removedItems >= 4) {
      break;
    }

    const equippedItem = equipment.getItems()[slot];
    if (!equippedItem?.isValid?.() || !canInventoryReceive(inventory, equippedItem)) {
      continue;
    }

    equipment.set(slot, new Item(-1, 0));
    inventory.add(equippedItem.clone(), false);
    removedItems++;
  }

  if (removedItems <= 0) {
    return false;
  }

  equipment.refreshItems();
  inventory.refreshItems();
  WeaponInterfaceManager.assign(player);
  BonusManager.update(player);
  player.getUpdateFlag().flag(Flag.APPEARANCE);
  player.sendMessage("The Chaos elemental disarms you.");
  return true;
}

function getChaosDisarmSlots(player) {
  const equipmentItems = player.getEquipment().getItems();
  const orderedSlots = [];
  const randomSlots = [];

  if (equipmentItems[Equipment.WEAPON_SLOT]?.isValid?.()) {
    orderedSlots.push(Equipment.WEAPON_SLOT);
  }

  for (let slot = 0; slot < player.getEquipment().capacity(); slot++) {
    if (slot === Equipment.WEAPON_SLOT) {
      continue;
    }
    if (equipmentItems[slot]?.isValid?.()) {
      randomSlots.push(slot);
    }
  }

  shuffleInPlace(randomSlots);
  return orderedSlots.concat(randomSlots);
}

function canInventoryReceive(inventory, item) {
  return inventory.getFreeSlots() > 0 || (item.getDefinition().isStackable() && inventory.contains(item.getId()));
}

function findChaosTeleportDestination(character, player) {
  const current = player.getLocation();
  const npcLocation = character?.getLocation?.();
  const privateArea = player.getPrivateArea?.();
  const currentDistance = npcLocation ? current.getDistance(npcLocation) : -1;
  const preferred = [];
  const fallback = [];

  for (let offsetX = -4; offsetX <= 4; offsetX++) {
    for (let offsetY = -4; offsetY <= 4; offsetY++) {
      if (offsetX === 0 && offsetY === 0) {
        continue;
      }

      const candidate = current.transform(offsetX, offsetY);
      if (RegionManager.blocked(candidate, privateArea)) {
        continue;
      }
      if (npcLocation && candidate.equals(npcLocation)) {
        continue;
      }

      if (npcLocation && candidate.getDistance(npcLocation) > currentDistance) {
        preferred.push(candidate);
      } else {
        fallback.push(candidate);
      }
    }
  }

  const choices = preferred.length > 0 ? preferred : fallback;
  if (choices.length <= 0) {
    return null;
  }
  return choices[Misc.getRandom(choices.length - 1)];
}

function shuffleInPlace(values) {
  for (let i = values.length - 1; i > 0; i--) {
    const swapIndex = Misc.getRandom(i);
    const current = values[i];
    values[i] = values[swapIndex];
    values[swapIndex] = current;
  }
}

const Banks = require("./Banks.Bosses");

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const bossFight = {
  npc: "Chaos Elemental",
  restingStyle: "magic",
  bank: Banks.EDGEVILLE,
  // Ours: it stands in the open, so these are the ground the fight stays on, where to wait for it and the way up to it.
  lair: { minX: 3238, maxX: 3286, minY: 3908, maxY: 3950, z: 0 },
  centre: [3261, 3921, 0],
  entrance: { tile: [3240, 3905, 0], inside: [3261, 3918, 0] },
};

module.exports = {
  bossFight,
  DISARMED_ATTRIBUTE,
  DAMAGED_ATTRIBUTE,
  name: "ChaosElemental",
  description: "The Chaos Elemental's special attacks: discord, disarm and teleport.",
  members: true,
  register(api) {
    const { NpcIdentifiers } = api.core;
    api.registerNpcCombatMethodProvider(
      [
        NpcIdentifiers.CHAOS_ELEMENTAL,
        NpcIdentifiers.CHAOS_ELEMENTAL_JR_,
        NpcIdentifiers.CHAOS_ELEMENTAL_JR_2,
        NpcIdentifiers.CHAOS_ELEMENTAL_2,
      ],
      combatClass(api),
      { singleton: false }
    );
  },
  _test: { combatClass, applyChaosElementalSpecial, ChaosElementalAttackType },
};
