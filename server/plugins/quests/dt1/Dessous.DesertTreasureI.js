/**
 * Dessous (3459), the blood warrior of Desert Treasure I: his fight, from the rsprox capture of a
 * full run (rev 243, ticks 7070-7245) and the Wiki (Dessous).
 *
 * - Melee: animation 1264 every 3 ticks, max hit the definition's 19 (Wiki; capture hits of 17,
 *   18 and 19). He uses it under Protect from Magic as under no prayer.
 * - The bats, under Protect from Melee (Wiki: he "will detect a player's protection prayers and
 *   switch attack style accordingly"; the bat attack is "half Magic, half Ranged" and comes with
 *   "bats flying towards the player with Dessous saying Hssssssssssss"): capture tick 7109, the
 *   tick after Protect from Melee went up: "Hssssssssssss", animation 1914, area sound 1899
 *   (radius 10) and projectile 350 along the ground to the player's tile; 5 and 5 land on 7112,
 *   three ticks on, one hit of each kind, so Protect from Magic or Missiles takes one away. His
 *   next swing came ten ticks after the cast (7119): the bats take that long to recover from.
 * - Teleports (Wiki: "If players try to hit Dessous from a long distance away, he will teleport
 *   next to them"): every ten ticks from his rising (7090, 7100, ... 7230) while his target is
 *   out of his reach he jumps to the free tile beside them nearest him, with graphic 86 on the
 *   tile he left and the one he lands on, area sound 1931 (radius 10) and his 1264, and swings
 *   the tick after. Beside the player the timer passes with nothing (7110, 7120). The Wiki's
 *   "after three teleports he returns to his grave" was not seen in the capture (fourteen jumps,
 *   none sent him home) and is not modelled.
 * - He drops nothing (capture: no ObjAdd at his death; the quest hands the diamond out through
 *   Malak).
 */
module.exports = function createDesertTreasureIDessous(api) {
  const core = api.core;
  const { NpcIdentifiers } = core;

  const DESSOUS_ID = NpcIdentifiers.DESSOUS;
  const ATTACK_SPEED = 3;
  const MELEE_ANIMATION = 1264;
  const BATS = Object.freeze({
    chat: "Hssssssssssss",
    animation: 1914,
    sound: Object.freeze({ id: 1899, radius: 10 }),
    projectile: Object.freeze({ id: 350, startHeight: 10, endHeight: 5, speed: 60 }),
    damage: 5,
    hitDelay: 3,
    recovery: 10,
  });
  const TELEPORT = Object.freeze({
    every: 10,
    graphic: Object.freeze({ id: 86, height: 124 }),
    sound: Object.freeze({ id: 1931, radius: 10 }),
  });
  /** The tiles beside a target, in the order ties are broken. */
  const BESIDE = [[0, -1], [-1, 0], [1, 0], [0, 1]];

  const protectingFromMelee = (target) => target?.isPlayer?.() === true
    && core.PrayerHandler.isActivated(target, core.PrayerHandler.PROTECT_FROM_MELEE);

  /** Players who see a tile: same level and area, within 15 tiles. */
  function viewersOf(tile, area) {
    const viewers = [];
    core.World.forEachNetworkPlayer((player) => {
      const at = player.getLocation();
      if ((player.getPrivateArea?.() ?? null) !== area || at.getZ() !== tile.getZ()) return;
      if (Math.max(Math.abs(at.getX() - tile.getX()), Math.abs(at.getY() - tile.getY())) > 15) return;
      viewers.push(player);
    });
    return viewers;
  }

  function tileGraphic(tile, area, { id, height }) {
    const graphic = core.Graphic.delayed(id, 0, height);
    for (const viewer of viewersOf(tile, area)) viewer.getPacketSender().sendGraphic(graphic, tile);
  }

  function areaSound(npc, { id, radius }) {
    const tile = npc.getLocation();
    core.Sounds.playAreaSound({ soundId: id, source: npc, x: tile.getX(), y: tile.getY(), level: tile.getZ(), radius });
  }

  /** The bats: the hiss, the swing of 1914, the sound and the ground-borne 350 to the player's tile. */
  function releaseBats(npc, target) {
    const { Animation, Projectile } = core;
    npc.forceChat(BATS.chat);
    npc.performAnimation(new Animation(BATS.animation));
    areaSound(npc, BATS.sound);
    const { id, startHeight, endHeight, speed } = BATS.projectile;
    new Projectile(npc.getLocation().clone(), target.getLocation().clone(), null, id, 0, speed, startHeight, endHeight,
      target.getPrivateArea?.() ?? null).sendProjectile();
  }

  /** Whether this attack is the bats: decided as the attack's speed is read (before start), kept on the NPC. */
  const BATS_ATTRIBUTE = "dessous:bats";
  function decideBats(npc, target) {
    const bats = protectingFromMelee(target);
    npc.setAttribute?.(BATS_ATTRIBUTE, bats);
    return bats;
  }

  function createMethod() {
    const { Animation, CombatFactory, CombatMethod, CombatType, PendingHit } = core;

    return class DessousCombat extends CombatMethod {
      constructor() {
        super();
        this.style = CombatType.MELEE;
        this.bats = false;
      }

      type() {
        return this.style;
      }

      /**
       * The bats take ten ticks to recover from; a swing, three. The engine reads this before
       * start() and makes a fresh method per attack, so the choice is made here, from the target's
       * prayer, and kept on the NPC for start() and hits().
       */
      attackSpeed(npc) {
        const target = npc?.getCombat?.()?.getTarget?.();
        const bats = target ? decideBats(npc, target) : npc?.getAttribute?.(BATS_ATTRIBUTE) === true;
        return bats ? BATS.recovery : ATTACK_SPEED;
      }

      start(npc, target) {
        const decided = npc.getAttribute?.(BATS_ATTRIBUTE);
        this.bats = typeof decided === "boolean" ? decided : decideBats(npc, target);
        if (this.bats) {
          releaseBats(npc, target);
          return;
        }
        this.style = CombatType.MELEE;
        npc.performAnimation(new Animation(MELEE_ANIMATION));
      }

      hits(npc, target) {
        this.bats = npc.getAttribute?.(BATS_ATTRIBUTE) === true;
        if (!this.bats) {
          this.style = CombatType.MELEE;
          const hit = new PendingHit(npc, target, this, 0);
          CombatFactory.applyStyleDamage(hit, npc.getDefinition().getMaxHit());
          return [hit];
        }
        // Half Magic, half Ranged: one fixed 5 of each, three ticks on; the matching prayer takes its own away.
        const pair = [];
        for (const style of [CombatType.MAGIC, CombatType.RANGED]) {
          this.style = style;
          const hit = new PendingHit(npc, target, this, { delay: BATS.hitDelay, rollAccuracy: false, handleAfterHitEffects: false });
          CombatFactory.applyStyleDamage(hit, BATS.damage, { minHit: BATS.damage });
          pair.push(hit);
        }
        this.style = CombatType.MELEE;
        return pair;
      }
    };
  }

  /** The free tile beside the target nearest Dessous, or null when every side is blocked. */
  function landingTile(npc, target) {
    const at = target.getLocation();
    const from = npc.getLocation();
    const area = target.getPrivateArea?.() ?? null;
    const open = BESIDE
      .map(([dx, dy]) => new core.Location(at.getX() + dx, at.getY() + dy, at.getZ()))
      .filter((tile) => !core.RegionManager.blocked(tile, area)
        && core.RegionManager.canMove(tile.getX(), tile.getY(), at.getX(), at.getY(), at.getZ(), 1, 1, area));
    open.sort((a, b) => a.distanceToPoint(from.getX(), from.getY()) - b.distanceToPoint(from.getX(), from.getY()));
    return open[0] ?? null;
  }

  /** Every ten ticks: a target he cannot reach is jumped to; true when he moved. */
  function teleportIfOutOfReach(npc) {
    const combat = npc.getCombat();
    const target = combat.getTarget();
    if (!target?.isPlayer?.() || target.isRegistered?.() === false || target.getHitpoints?.() <= 0) return false;
    if (target.getLocation().getZ() !== npc.getLocation().getZ()) return false;
    if (core.CombatRange.canReach(npc, core.CombatFactory.getMethod(npc), target)) return false;
    const destination = landingTile(npc, target);
    if (!destination) return false;
    const area = target.getPrivateArea?.() ?? null;
    const from = npc.getLocation().clone();
    tileGraphic(from, area, TELEPORT.graphic);
    tileGraphic(destination, area, TELEPORT.graphic);
    areaSound(npc, TELEPORT.sound);
    npc.telejump(destination);
    npc.performAnimation(new core.Animation(MELEE_ANIMATION));
    // Placed this tick, his combat drops the target; he swings again on the next.
    class Resume extends core.Task {
      constructor() { super(1, npc, false); }
      execute() {
        this.stop();
        if (!npc.isRegistered() || npc.getHitpoints() <= 0 || target.isRegistered?.() === false) return;
        if (npc.getCombat().getTarget() !== target) npc.getCombat().attack(target);
      }
    }
    core.TaskManager.submit(new Resume());
    return true;
  }

  /** The ten-tick timer from his rising. */
  function track(npc) {
    // He never gives his target up for distance (the graveyard's edge dismisses him instead): a
    // kiting player is teleported to, not walked away from.
    npc.setFlag?.("combat:keep-target");
    let ticks = 0;
    class Teleports extends core.Task {
      constructor() { super(1, npc, false); }
      execute() {
        if (!npc.isRegistered()) {
          this.stop();
          return;
        }
        if (npc.getHitpoints() <= 0 || ++ticks % TELEPORT.every !== 0) return;
        teleportIfOutOfReach(npc);
      }
    }
    core.TaskManager.submit(new Teleports());
  }

  /** A Dessous raised by a pour (owner-only) is watched from his rising. */
  function trackSpawned({ npc }) {
    if (npc?.getId?.() === DESSOUS_ID && npc.getOwner?.()) track(npc);
  }

  function register() {
    api.registerNpcCombatMethodProvider?.([DESSOUS_ID], createMethod(), { singleton: false });
    api.onCustomEvent("npc:added", trackSpawned);
  }

  return { register, createMethod, landingTile, teleportIfOutOfReach, protectingFromMelee, BATS, TELEPORT, ATTACK_SPEED, MELEE_ANIMATION };
};
