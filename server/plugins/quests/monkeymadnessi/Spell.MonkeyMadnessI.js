/**
 * Zooknock's two castings, for the amulet and for a greegree.
 *
 * Live, the chatbox closes for four ticks, then the light on him, the sound and the item box come on one tick:
 * rsprox.com 317dacf489ae4a2db13f59e894d3a491 (A) ticks 3186-3190 and 6557-6561, c083e0bca0444119b7e065a14d8b64d3 (B)
 * ticks 3393-3397, 6948-6952, 7129-7133 and 7201-7205. A click on Zooknock inside those ticks does nothing, neither
 * then nor afterwards: Talk-to at A 6558 and B 6949, a talisman used on him at B 7132 and 7204. One made on the tick
 * the box comes (A 3190, B 3397) works, and closes the box.
 * The amulet's items come with their box (A 3190, B 3397). A greegree is only shown by it, and enters the pack when the
 * talk is over (A 6673, B 7065, 7149 and 7223): Greegrees.MonkeyMadnessI gives it.
 *
 * So the player is held for the four ticks. That a walk or a teleport is dropped as those clicks are is ours: no public
 * recording has one there. Ours too: the spell doesn't depend on the conversation, so it is cast on time when something
 * else takes the chatbox. A logout gives the amulet's items at once; for a greegree Zooknock casts at the next talk.
 */
const SPELL = Object.freeze({ sound: 190, graphic: 160, height: 80, ticks: 4 });

module.exports = function createSpell(api, common) {
  const { CountdownTask, Graphic, TaskManager, World } = api.core;
  /** player -> { npc, give, hold }: the castings under way. */
  const casting = new Map();
  /** player -> { items, cycle }: what the last spell made and when, for the box that opens on that tick. */
  const given = new WeakMap();

  /** `give(player, leaving)` carries the spell out and returns the ids its box shows, or null when it can't. */
  function begin(player, npc, give) {
    const hold = player.getMovementQueue().reset().setBlockMovement(true).getBlockMovementGeneration();
    const spell = { npc, give, hold };
    casting.set(player, spell);
    TaskManager.submit(new CountdownTask(spell, SPELL.ticks, () => finish(player, spell)));
  }

  function finish(player, spell, leaving = false) {
    if (casting.get(player) !== spell) return;
    casting.delete(player);
    const movement = player.getMovementQueue();
    if (movement.getBlockMovementGeneration() === spell.hold) movement.setBlockMovement(false);
    if (player.getHitpoints() <= 0) return; // Zooknock keeps what he was handed, and casts at the next talk.
    const items = spell.give(player, leaving);
    if (!items) return;
    given.set(player, { items, cycle: World.getProcessCycle() });
    common.sound(player, SPELL.sound);
    spell.npc?.performGraphic(Graphic.delayed(SPELL.graphic, 0, SPELL.height));
  }

  /** The items the spell made on this very tick, or null. */
  function justGiven(player) {
    const last = given.get(player);
    return last?.cycle === World.getProcessCycle() ? last.items : null;
  }

  function dropInput(input) {
    if (casting.has(input.player)) input.handled = true;
  }

  function leave({ player }) {
    const spell = casting.get(player);
    if (spell) finish(player, spell, true);
  }

  api.onCustomEvent("player:world-input", dropInput);
  api.onPlayerLogout(leave);

  return { ticks: SPELL.ticks, begin, justGiven };
};
