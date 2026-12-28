/**
 * The shades, as recorded (rsprox 232/03119 [39]-[170], 232/03118; shades-of-mortton.json
 * `shades`; rising on players timed from 232/03118 and local recordings):
 * - a shadow rises into its shade (the same NPC: a transformation, with shade_rise) when it is hit,
 *   or, hunting a player, once they are in reach: it walks up to them as a shadow;
 * - it stands still for 2 ticks, and attacks 6 ticks after rising; one that has to walk after its
 *   player attacks as soon as it reaches them;
 * - a shade with nothing to fight sinks back into its shadow about 68 ticks later;
 * - every shade leaves its remains (Loar remains for a Loar shade...), as its only drop.
 */
const Common = require("./Common.ShadesOfMortton");
const { replaceRoll } = require("../../npcs/SlayerDrops.NpcDrops");

/** Risen shades: npc -> { fought: the tick of its last fight, rising: { at (tick), tile } until its first attack is due }. */
const risen = new Map();
let tick = 0;
let byShadow = null;

/** shadow id -> { shade id, remains id }, from the cache's names. */
function pairs() {
  if (byShadow) return byShadow;
  byShadow = new Map();
  for (const { shadow, shade, remains } of Common.data.shades) {
    const shadowId = Common.npcId(shadow);
    if (shadowId != null) byShadow.set(shadowId, { shade: Common.npcId(shade), remains: Common.objId(remains) });
  }
  return byShadow;
}

function pairOf(npcId) {
  for (const [shadow, pair] of pairs()) {
    if (shadow === npcId || pair.shade === npcId) return pair;
  }
  return null;
}

const isShadow = (npc) => pairs().has(npc?.getId?.());
const fighting = (npc) => !!npc.getCombat?.()?.getTarget?.();

/** The shadow becomes its shade where it stands. */
function rise(npc) {
  if (risen.has(npc)) return;
  const pair = pairs().get(npc.getId());
  if (!pair?.shade) return;
  npc.setNpcTransformationId(pair.shade);
  npc.performAnimation(new Common.core.Animation(Common.data.riseAnimation));
  npc.getMovementQueue().reset();
  npc.getMovementQueue().setBlockMovement(true);
  npc.getCombat().setAttackDelay(Common.data.firstAttackTicks);
  risen.set(npc, { fought: tick, rising: { at: tick, tile: npc.getLocation() } });
}

function sink(npc) {
  risen.delete(npc);
  npc.setNpcTransformationId(-1);
}

/** Recorded: the first hit on a shadow raises it. */
function hitTaken({ npc }) {
  if (isShadow(npc)) rise(npc);
}

/**
 * Asked as an attacker in reach of its target is about to swing, before its attack delay is read: a
 * shadow rises instead, and the delay it takes holds the swing back.
 */
function attackTiming({ attacker }) {
  if (attacker.isNpc() && isShadow(attacker)) rise(attacker);
}

/** Rising: free to walk after 2 ticks; its first attack is due after 6, or at once when it has walked. */
function risingTick(npc, state) {
  const { at, tile } = state.rising;
  const age = tick - at;
  if (age === Common.data.riseTicks) npc.getMovementQueue().setBlockMovement(false);
  if (age < Common.data.riseTicks) return;
  const left = npc.getLocation().equals(tile) ? Common.data.firstAttackTicks - age : 0;
  // Set each tick, so a hit landing meanwhile (its flinch) doesn't put the attack off.
  npc.getCombat().setAttackDelay(left);
  if (left <= 0) state.rising = null;
}

/** Each tick: shades finish rising, and those left alone long enough sink. */
function process() {
  tick++;
  for (const [npc, state] of risen) {
    if (!npc.isRegistered()) {
      risen.delete(npc);
      continue;
    }
    // Dying: its death holds it still now.
    if (npc.getHitpoints() <= 0) continue;
    if (state.rising) risingTick(npc, state);
    if (fighting(npc)) state.fought = tick;
    else if (tick - state.fought >= Common.data.revertTicks) sink(npc);
  }
  return true;
}

/** Their remains are a shade's only drop (Wiki: always). */
function drops(event) {
  const zealot = Common.data.zealot;
  if (event?.drops && zealot.npcs.some((name) => Common.npcId(name) === (event.npcId ?? event.npc?.getId?.()))) {
    // Wiki: an Undead Zealot always drops bleached bones, on top of its tertiary scroll roll.
    event.drops.push({ itemId: Common.objId(zealot.bones), amount: 1 });
    return;
  }
  const pair = pairOf(event?.npcId ?? event?.npc?.getId?.());
  if (!pair?.remains || !event.drops) return;
  replaceRoll(event.drops, [{ itemId: pair.remains, amount: 1 }]);
}

function died({ npc }) {
  risen.delete(npc);
}

function attachShades(api) {
  api.onNpcHitModify(hitTaken);
  api.onAttackTiming(attackTiming);
  api.onNpcDeath(died);
  api.onCustomEvent("npc-drops:roll", drops);
  Common.every(process);
}

module.exports = { attachShades, rise, sink, hitTaken, process, drops, risen, pairOf };
