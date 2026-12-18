// Retainer (https://oldschool.runescape.wiki/w/Rod_of_Ivandis, revision 15397984; Ivandis flail 15403675, Blisterwood
// flail 15403674, Hallowed flail 15387551; Special attacks 15421099): for 10% energy it holds a vampyre juvenile or
// juvinate that has half its hitpoints or less left (enum 1739: "50% or less hitpoints remaining"). The hold itself is
// plugins/npcs/vampyrejuveniles/Hold.VampyreJuveniles.js.
//
// rsprox 391 t6995-t6998 (blisterwood flail), 399 t47-t52 and 2503 t221-t223: on the attack tick after the orb click
// the drain, burgh_human_holding_cast (3547) and synth 1711; a tick later burgh_holding_cast_player_spot (604, slot 1,
// height 64) and projectile burgh_hold_travel (605, cycles 51 to 56, heights 43 and 31) at the vampyre as it is held;
// a tick after that the player stops attacking. A walk click on the tick after the cast is ignored (2503 t222: the
// player stays put). A refusal (391 t6946, 1637 t7058, 4288 t25346, hallowed flail) on the attack tick turns the
// special off and sends its message: no drain, no animation, no sound. The rod (1) leaves rod dust in the weapon slot,
// as the Wiki says.
//
// Ours: a rod charge goes on a hold only, as it lands, because a refusal costs no energy either. The rod casts with
// burgh_human_holding_cast and the hallowed flail with burgh_human_holding_cast_hallowed_flail, each with spotanim 604,
// because no recording shows either weapon's cast and the cache names those animations for them; 604 rather than the
// cache's burgh_holding_cast_player_spot_red (3807), because no recording shows when the red one plays. Every target
// with no held form (a player, any other NPC, a vampyre held already, turned feral by Guthix balance or taken by
// another cast that tick) gets the juvenile message, because it is the only line that names a wrong target. After a
// refusal the player keeps attacking without a new click, because no recording separates the two (in 391, 1637 and 4288
// the player clicks again) and the fight goes on as the player started it.
const DRAIN = 10;
const WRONG_TARGET_MESSAGE = "This spell can only be used on vampyre juveniles or vampyre juvinates.";
const TOO_HEALTHY_MESSAGE = "This spell only works against vampyres with less than half of their health remaining.";
const CAST_SOUND = 1711;
const CAST_SPOTANIM_SLOT = 1;
const CAST_SPOTANIM_HEIGHT = 64;
const PROJECTILE = { start: 51, end: 56, startHeight: 43, endHeight: 31 };

module.exports = function registerRetainerSpecialAttack(api) {
  const {
    Animation, BonusManager, CacheDefinitions, CombatSpecial, CountdownTask, Equipment, Flag, Graphic, Item, ItemIdentifiers,
    MeleeCombatMethod, Projectile, Sound, Sounds, TaskManager, WeaponInterfaceManager,
  } = api.core;

  /** Rods from 10 charges down to 1. */
  const ROD_IDS = [
    ItemIdentifiers.ROD_OF_IVANDIS_10_,
    ItemIdentifiers.ROD_OF_IVANDIS_9_,
    ItemIdentifiers.ROD_OF_IVANDIS_8_,
    ItemIdentifiers.ROD_OF_IVANDIS_7_,
    ItemIdentifiers.ROD_OF_IVANDIS_6_,
    ItemIdentifiers.ROD_OF_IVANDIS_5_,
    ItemIdentifiers.ROD_OF_IVANDIS_4_,
    ItemIdentifiers.ROD_OF_IVANDIS_3_,
    ItemIdentifiers.ROD_OF_IVANDIS_2_,
    ItemIdentifiers.ROD_OF_IVANDIS_1_,
  ];
  const FLAIL_IDS = [ItemIdentifiers.IVANDIS_FLAIL, ItemIdentifiers.BLISTERWOOD_FLAIL, ItemIdentifiers.HALLOWED_FLAIL];

  function castAnimation(weaponId) {
    const name = weaponId === ItemIdentifiers.HALLOWED_FLAIL ? "burgh_human_holding_cast_hallowed_flail" : "burgh_human_holding_cast";
    return new Animation(CacheDefinitions.getSeqId(name));
  }

  function refuse(player, message) {
    player.sendMessage(message);
    player.setSpecialActivated(false);
    CombatSpecial.updateBar(player);
  }

  /** A rod loses a charge; its last one leaves rod dust in the weapon slot. */
  function spendCharge(player) {
    const equipment = player.getEquipment();
    const index = ROD_IDS.indexOf(equipment.get(Equipment.WEAPON_SLOT)?.getId?.() ?? -1);
    if (index < 0) return;
    const next = ROD_IDS[index + 1] ?? ItemIdentifiers.ROD_DUST;
    equipment.setItem(Equipment.WEAPON_SLOT, new Item(next, 1));
    equipment.refreshItems();
    BonusManager.update(player);
    player.getUpdateFlag().flag(Flag.APPEARANCE);
    WeaponInterfaceManager.assign(player);
  }

  /** The tick after the cast: the hold and, only if it took, the player's spotanim, the projectile and a rod charge. */
  function land(player, target) {
    if (!player.isRegistered()) return;
    const request = { player, npc: target, held: false };
    api.emitCustomEvent("vampyres:hold", request);
    if (!request.held) return;
    player.performGraphicInSlot(CAST_SPOTANIM_SLOT, Graphic.atHeight(CacheDefinitions.getSpotanimId("burgh_holding_cast_player_spot"), CAST_SPOTANIM_HEIGHT));
    Projectile.createProjectile(player, target, CacheDefinitions.getSpotanimId("burgh_hold_travel"), PROJECTILE.start,
      PROJECTILE.end, PROJECTILE.startHeight, PROJECTILE.endHeight).sendProjectile();
    spendCharge(player);
  }

  /**
   * Two ticks after the cast the player may walk again and stops attacking: the next attack takes a new click. Only
   * the cast's own lock is let go (`lock` is null when the player was held still by something else).
   */
  function stop(player, target, lock) {
    const movement = player.getMovementQueue();
    if (lock !== null && movement.getBlockMovementGeneration() === lock) movement.setBlockMovement(false);
    if (player.isRegistered() && player.getCombat().getTarget() === target) player.getCombat().reset(false);
  }

  class RetainerCombatMethod extends MeleeCombatMethod {
    hits() {
      return null;
    }

    start(character, target) {
      this.castRetainer(character, target, DRAIN);
    }

    castRetainer(character, target, energy) {
      if (!character.isPlayer() || !target) return false;
      const player = character.getAsPlayer();
      const request = { npc: target, heldId: null };
      if (target.isNpc()) api.emitCustomEvent("vampyres:held-form", request);
      if (request.heldId == null) {
        refuse(player, WRONG_TARGET_MESSAGE);
        return;
      }
      if (target.getHitpoints() * 2 > target.getMaxHitpoints()) {
        refuse(player, TOO_HEALTHY_MESSAGE);
        return;
      }
      const weaponId = CombatSpecial.weaponIdFor(player);
      CombatSpecial.drain(player, energy);
      player.setSpecialActivated(false);
      CombatSpecial.updateBar(player);
      player.performAnimation(castAnimation(weaponId));
      Sounds.sendSound(player, new Sound(CAST_SOUND, 1, 0, 0));
      api.emitCustomEvent("vampyres:reserve", { npc: target });
      const movement = player.getMovementQueue();
      const lock = movement.isMovementBlocked() ? null : movement.setBlockMovement(true).getBlockMovementGeneration();
      // Keyed on the cast, not the player, so another system's cancelTasks(player) cannot leave the lock on.
      const cast = {};
      TaskManager.submit(new CountdownTask(cast, 1, () => land(player, target)));
      TaskManager.submit(new CountdownTask(cast, 2, () => stop(player, target, lock)));
      return true;
    }
  }

  api.registerCombatSpecial({
    id: "retainer",
    itemIds: [...ROD_IDS, ...FLAIL_IDS],
    drainAmount: DRAIN,
    strengthMultiplier: 1,
    accuracyMultiplier: 1,
    combatMethod: new RetainerCombatMethod(),
  });
};
