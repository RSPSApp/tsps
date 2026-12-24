/**
 * Zalcano's own Combat Achievements (docs/combat-achievements.md): names and descriptions from the
 * cache, rules from each task's OSRS Wiki page.
 * - Perfect Zalcano: five credited kills in a row, staying in the room, none of them with a hit
 *   from a boulder, the glowing rock's blast, her shockwave as she stands or an orange symbol. Her
 *   pebbles and the floor under her don't count, nor does a symbol that hasn't started to hurt. A
 *   kill without credit neither adds to the row nor ends it; leaving or logging out ends it.
 * - Team Player: a golem's imbued tephra goes to the player (recording 237/04057 finishes it on
 *   that tick).
 * - The Spurned Hero: of the players there, nobody took more of her hitpoints by mining. Not the
 *   same as the MVP, whose damage to her armour counts too.
 * No failure lines are sent: no recording shows any of these fail.
 */
const Common = require("./Common.Zalcano");

const PERFECT_KILLS = 5;

/** Player -> perfect kills in a row in this stay. */
const row = new WeakMap();
/** Fight -> the players one of its hazards has hurt. */
const hurt = new WeakMap();

const complete = (player, task) => Common.api.emitCustomEvent("combat-achievements:complete", { player, task });

/** One of the hazards Perfect Zalcano names hurt the player. */
function hazardHit(fight, player) {
  row.delete(player);
  if (!hurt.has(fight)) hurt.set(fight, new WeakSet());
  hurt.get(fight).add(player);
}

/** The player left the prison: the row starts over. */
function left(player) {
  row.delete(player);
}

/** A golem's drops went to the player. */
function golemLoot(player, drops) {
  if (drops.some((drop) => drop.itemId === Common.ids.items.imbued)) complete(player, "Team Player");
}

/** The kill is shared out: `contributions` by the players there, `credited` those it counted for. */
function killed(fight, contributions, credited) {
  const most = Math.max(0, ...[...contributions.values()].map((entry) => entry.health));
  for (const player of credited) {
    if (!hurt.get(fight)?.has(player)) {
      const kills = (row.get(player) ?? 0) + 1;
      row.set(player, kills);
      if (kills >= PERFECT_KILLS) complete(player, "Perfect Zalcano");
    }
    if (most > 0 && contributions.get(player)?.health === most) complete(player, "The Spurned Hero");
  }
}

module.exports = { hazardHit, left, golemLoot, killed };
