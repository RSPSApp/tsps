/**
 * The glyphs of phases 1 and 2, as captured: five 3x3 floor glyphs light up as a phase starts,
 * the three by the throne and to the south in the element of the phase's first special, the two
 * at the sides in the other. A player on a lit glyph's centre absorbs it on the next tick (even
 * passing over it): "You absorb a Glyph of Fire.", the immunity spot animation, the glyph going out
 * (a flash, then inactive), and 10 ticks of immunity to its element (Wiki). The tick's
 * absorbing comes before what lands on it (the fight's tick runs `process` first), so a special
 * landing on that tick is blocked. Fire burns for 2-12 and shadow drains 2-12 prayer, more the
 * closer Yama stands to the glyph (Wiki). An absorbed glyph lights again 96 ticks later (captured, 17 of
 * 17). The glyphs go out at the phase change and stay out in phase 3.
 */
const Common = require("./Common.Yama");
const Hits = require("./Hits.Yama");

const LOC_SHAPE = 10;
const OTHER = { fire: "shadow", shadow: "fire" };

/** Lights the phase's glyphs: `major` is the element of the three by the throne. */
function light(fight, major) {
  const { glyphs } = Common.data;
  fight.glyphs = [
    ...glyphs.major.map((tile) => ({ tile, element: major, lit: true })),
    ...glyphs.minor.map((tile) => ({ tile, element: OTHER[major], lit: true })),
  ];
  for (const glyph of fight.glyphs) place(fight, glyph, glyphs.ids[glyph.element]);
}

function place(fight, glyph, id) {
  const { GameObject, ObjectManager } = Common.core;
  const object = new GameObject(id, fight.session.tile([...glyph.tile, 0]), LOC_SHAPE, Common.data.glyphs.rotation, fight.session.area);
  ObjectManager.register(object, true);
  glyph.object = object;
}

/** A glyph goes out: its flash, then the inactive glyph a tick later (as captured). */
function putOut(fight, glyph) {
  const { ids } = Common.data.glyphs;
  glyph.lit = false;
  place(fight, glyph, ids.inactive);
  place(fight, glyph, glyph.element === "fire" ? ids.fireOut : ids.shadowOut);
  fight.at(1, () => place(fight, glyph, ids.inactive));
}

/**
 * An absorbed glyph lights again, if it is still this phase's (captured: 96 ticks after). Not in phase 3, where
 * the floor stays dark (captured: no glyph lit after the second Judge, in 4 kills, with absorbed ones still due).
 */
function relight(fight, glyph) {
  if (glyph.lit || fight.state !== "fighting" || fight.phase >= 3 || !(fight.glyphs ?? []).includes(glyph)) return;
  glyph.lit = true;
  place(fight, glyph, Common.data.glyphs.ids[glyph.element]);
}

/** Every glyph still lit goes out (the phase change). */
function putAllOut(fight) {
  for (const glyph of fight.glyphs ?? []) if (glyph.lit) putOut(fight, glyph);
}

/** Every glyph left as it is out of a fight: inactive, at once. */
function clear(fight) {
  for (const glyph of fight.glyphs ?? []) {
    glyph.lit = false;
    place(fight, glyph, Common.data.glyphs.ids.inactive);
  }
}

/** The glyph's value by how close Yama is to it: 12 adjacent, then 9, 6, and 2 from four tiles. */
function strength(fight, glyph) {
  const { byYamaDistance, farValue, size } = Common.data.glyphs;
  const yama = fight.yama;
  if (!yama) return farValue;
  const [gx, gy] = fight.session.worldTile(fight.session.tile([...glyph.tile, 0]));
  const [yx, yy] = fight.session.worldTile(yama.getLocation());
  const ySize = yama.getSize();
  const gap = (a, aSize, b, bSize) => Math.max(0, Math.max(a - (b + bSize - 1), b - (a + aSize - 1)));
  const distance = Math.max(gap(gx, size, yx, ySize), gap(gy, size, yy, ySize)) || 1;
  return byYamaDistance.find(([tiles]) => distance <= tiles)?.[1] ?? farValue;
}

/**
 * Each tick, before anything else of it: a player on a lit glyph's centre absorbs it. The tick sees where they
 * ended the one before, which is what makes the absorb come a tick after the step (captured).
 */
function process(fight) {
  const { player } = fight;
  const [x, y] = fight.session.worldTile(player.getLocation());
  for (const glyph of fight.glyphs ?? []) {
    if (glyph.lit && x === glyph.tile[0] + 1 && y === glyph.tile[1] + 1) absorb(fight, glyph);
  }
  for (const element of ["fire", "shadow"]) {
    if (fight.immunity[element] && fight.tick >= fight.immunity[element]) {
      fight.immunity[element] = 0;
      (fight.faded ??= {})[element] = fight.tick;
      player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, Common.data.glyphs.messages.fade[element]);
      player.getPacketSender().sendSound(Common.data.glyphs.fadeSound, 100, 0);
    }
  }
}

function absorb(fight, glyph) {
  const { glyphs } = Common.data;
  const { player } = fight;
  const rules = Common.rules(fight).glyphs;
  const value = strength(fight, glyph) * rules.strength;
  putOut(fight, glyph);
  fight.at(rules.relightTicks, () => relight(fight, glyph));
  (fight.priorImmunity ??= {})[glyph.element] = { tick: fight.tick, until: fight.immunity[glyph.element] };
  fight.immunity[glyph.element] = fight.tick + rules.immunityTicks;
  player.sendMessage(glyphs.messages.absorb[glyph.element]);
  player.performGraphicInSlot?.(glyphs.absorbSlot, Hits.graphic(glyphs.immunitySpot[glyph.element]));
  if (glyph.element === "fire") Hits.damage(player, value);
  else Hits.drainPrayer(player, value);
}

/**
 * Whether a glyph keeps `element` off the player now. `fading`: the arena's own waves and streaks still count a glyph
 * on the tick it fades (captured, 1 of 1: a wave soaked on the fade tick, the spike of that tick not). `beforeAbsorb`:
 * a flare's explosion reads the glyphs as they stood before this tick's absorb (captured, 1 of 1: absorbed on the
 * explosion tick, the blast still hurt and healed Yama).
 */
function immune(fight, element, { fading = false, beforeAbsorb = false } = {}) {
  const prior = fight.priorImmunity?.[element];
  const until = beforeAbsorb && prior?.tick === fight.tick ? prior.until : fight.immunity[element];
  return until > fight.tick || (fading && fight.faded?.[element] === fight.tick);
}

/** A hit's landing against the glyph: when `element`'s is up, its message, and true. */
function absorbs(fight, element, options) {
  if (!immune(fight, element, options)) return false;
  fight.player.sendMessage(Common.data.glyphs.messages.blocked[element]);
  return true;
}

/**
 * Damage soaked up by a glyph: the message and a 0 with the glyph's own splat (captured, 39 of 41; the
 * other 2 were a prayer switched on that same tick and show the plain 0).
 */
function blocked(fight, element, options) {
  absorbs(fight, element, options);
  Hits.damage(fight.player, 0, { soaked: true });
}

module.exports = { light, putAllOut, clear, process, immune, absorbs, blocked, strength };
