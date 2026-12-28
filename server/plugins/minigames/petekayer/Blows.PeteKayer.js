/**
 * The blows of an opponent who strikes by a list of them, as in Taste Vengeance and in Special Attacks' extended
 * training. `attack` is one of data/pete-kayers-challenges.json's: { style, damage, ticks, anim, spot?, projectile?,
 * impact?, reach?, heavy? }. Vengeance that is up as one lands rebounds it.
 */
const Common = require("./Common.PeteKayer");
const Session = require("./Session.PeteKayer");

/** One of a range, both ends included. */
const roll = ([low, high]) => low + Math.floor(Math.random() * (high - low + 1));

/** The Voidwaker's damage is magic, but it has to reach. */
const isHandToHand = (attack) => attack.reach === true || attack.style === "MELEE";

/**
 * Whether the blow reaches the player, for which he steps up to them if he has to. He can strike on the tick he does, as
 * the engine's own NPCs do: a tick later, a player who keeps moving is out of reach again.
 */
function closeIn(session, npc, attack, isTaken) {
  const to = session.player.getLocation();
  if (!isHandToHand(attack) || Session.inReach(session, npc.getLocation(), to)) return true;
  const step = Session.stepTowards(session, npc, isTaken);
  return step !== null && Session.inReach(session, step, to);
}

/** What is seen of it as he strikes. */
function show(npc, player, attack) {
  const { Animation, Graphic, Projectile } = Common.core;
  npc.performAnimation(new Animation(attack.anim));
  if (attack.spot) npc.performGraphic(new Graphic(attack.spot));
  if (attack.projectile) Projectile.createProjectile(npc, player, attack.projectile, 41, 60, 43, 36).sendProjectile();
}

/** The blow lands for `rolled`, less what a protection prayer takes off. True when Vengeance rebounded it. */
function land(player, npc, attack, rolled) {
  const { CombatFactory, Graphic } = Common.core;
  const dealt = Session.deal(player, rolled, attack.style);
  if (attack.impact) player.performGraphic(new Graphic(attack.impact));
  if (dealt <= 0 || !player.hasVengeanceReturn()) return false;
  CombatFactory.handleVengeance(player, npc, dealt);
  return true;
}

module.exports = { roll, closeIn, show, land };
