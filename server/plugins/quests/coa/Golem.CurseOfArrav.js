"use strict";

/**
 * The golem guard (14125, coa_mastaba_golem) behind the Uzer Mastaba's imposing doors.
 *
 * Recorded (rsprox local capture 2026-12-25, rev 243, ticks 8848-9176; four specials, alike to the tick):
 * - An ordinary attack every 4 ticks (seq 10776). A hit on it plays synth 7772 and no animation.
 * - Special: on an attack's tick seq 10777, a camera shake on all three axes (3) and synth 1465, and it stands still. It
 *   swings (seq 10776) 3, 5 and 7 ticks later and hits on the swing's own tick through Protect from Melee, unless the player has
 *   stepped away from it. The shake ends 8 ticks after it began, the golem moves again, and its next attack came 12 to 16
 *   ticks after the special began (12 when it had two tiles to walk).
 * - Death: seq 10779, gone 3 ticks later. A dead one was not there again on the way back up.
 *
 * Wiki (Golem guard): up to 18 with an ordinary hit and up to 30 with each of the special's three.
 *
 * ESTIMATE: 3 to 5 ordinary attacks before each special, as in the recording (3, 5, 3, 3); no source gives the rule.
 *
 * Live's mastaba is the player's own copy. Ours is the shared map, so each player who has yet to beat the golem gets one of
 * their own while they are in it.
 */

const { send: shake } = require("../../interface/CameraShake.plugin");

const GOLEM = 14125;
const TILE = { x: 3861, y: 4595 }; // where it stood, facing east, as the player came into the mastaba
const ATTACK_TICKS = 4;
const SEQ = { attack: 10776, special: 10777 };
const SPECIAL = { swings: [3, 5, 7], free: 8, next: 12, maxHit: 30, sound: 1465, shake: 3 };
const ATTACKS_BEFORE_SPECIAL = [3, 5];

const attacksBeforeSpecial = (random = Math.random) =>
  ATTACKS_BEFORE_SPECIAL[0] + Math.floor(random() * (ATTACKS_BEFORE_SPECIAL[1] - ATTACKS_BEFORE_SPECIAL[0] + 1));

module.exports = function golemGuard(api) {
  const { Animation, CombatFactory, CombatMethod, CombatType, Direction, PendingHit, Task, TaskManager } = api.core;
  const byPlayer = new Map();
  /** npc -> { left, special }: ordinary attacks to go, and the special being played. */
  const states = new WeakMap();

  const alive = (mobile) => mobile.isRegistered() && mobile.getHitpoints() > 0;

  function stateOf(npc) {
    let state = states.get(npc);
    if (!state) states.set(npc, state = { left: attacksBeforeSpecial(), special: null });
    return state;
  }

  /** Beside it, on any side of its 2x2 but not over a corner, as its ordinary attacks reach. */
  function besides(npc, player) {
    const at = npc.getLocation(), size = npc.getSize(), to = player.getLocation();
    if (at.getZ() !== to.getZ() || npc.getPrivateArea() !== player.getPrivateArea()) return false;
    const dx = Math.max(at.getX() - to.getX(), 0, to.getX() - (at.getX() + size - 1));
    const dy = Math.max(at.getY() - to.getY(), 0, to.getY() - (at.getY() + size - 1));
    return dx + dy <= 1;
  }

  class Special extends Task {
    constructor(npc, player, method) {
      super(1, npc, false);
      Object.assign(this, { npc, player, method, ticks: 0 });
      const queue = npc.getMovementQueue();
      queue.reset().setBlockMovement(true);
      this.hold = queue.getBlockMovementGeneration();
      npc.performAnimation(new Animation(SEQ.special));
      const sender = player.getPacketSender();
      for (const axis of [0, 1, 2]) shake(sender, "combat", axis, SPECIAL.shake, 0, 0);
      sender.sendSound(SPECIAL.sound, 1, 0);
    }

    execute() {
      this.ticks++;
      if (!alive(this.npc) || !alive(this.player) || this.ticks >= SPECIAL.free) {
        this.stop();
        return;
      }
      if (SPECIAL.swings.includes(this.ticks)) this.swing();
    }

    swing() {
      const { npc, player, method } = this;
      npc.setPositionToFace(player.getLocation());
      npc.performAnimation(new Animation(SEQ.attack));
      if (!besides(npc, player)) return;
      const hit = new PendingHit(npc, player, method, { delay: 0, rollAccuracy: true });
      CombatFactory.applyStyleDamage(hit, SPECIAL.maxHit, { bypassProtectionPrayer: true });
      player.getCombat().getHitQueue().addPendingHit(hit, api.core.World.getProcessCycle());
    }

    stop() {
      super.stop();
      const state = states.get(this.npc);
      if (state?.special !== this) return;
      state.special = null;
      const queue = this.npc.getMovementQueue();
      if (alive(this.npc) && queue.getBlockMovementGeneration() === this.hold) queue.setBlockMovement(false);
      if (this.player.isRegistered()) this.player.getPacketSender().sendCameraReset();
    }
  }

  class GolemCombat extends CombatMethod {
    type() { return CombatType.MELEE; }
    attackSpeed() { return ATTACK_TICKS; }
    attackDistance() { return 1; }

    start(npc, target) {
      const state = stateOf(npc);
      if (state.left > 0 || !target.isPlayer()) {
        if (state.left > 0) state.left--;
        npc.performAnimation(new Animation(SEQ.attack));
        return;
      }
      state.left = attacksBeforeSpecial();
      state.special = new Special(npc, target, this);
      npc.getCombat().setAttackDelay(SPECIAL.next);
      TaskManager.submit(state.special);
    }

    hits(npc, target) { return stateOf(npc).special ? [] : [new PendingHit(npc, target, this)]; }
  }

  function remove(player) {
    const npc = byPlayer.get(player);
    if (!npc) return;
    byPlayer.delete(player);
    states.get(npc)?.special?.stop();
    api.removeNpc(npc);
  }

  /** Puts the player's golem behind the doors, or takes it away. */
  function sync(player, wanted) {
    const npc = byPlayer.get(player);
    if (!wanted) {
      remove(player);
      return;
    }
    if (npc && (npc.isRegistered() || !npc.isDyingFunction())) return; // there, on its way, or dying
    byPlayer.set(player, api.spawnNpc({ id: GOLEM, ...TILE, z: 0, face: Direction.EAST.getId(), wanderRadius: 0, owner: player, ownerOnly: true }));
  }

  api.registerNpcCombatMethodProvider([GOLEM], GolemCombat);

  return { GOLEM, sync, remove, of: (player) => byPlayer.get(player) ?? null };
};

module.exports._test = { TILE, SPECIAL, ATTACKS_BEFORE_SPECIAL, attacksBeforeSpecial };
