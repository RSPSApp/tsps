/**
 * Yama's attacks in phases 1 and 2 (Wiki: Yama/Strategies, with the captured animations, spot
 * animations, projectiles and hit timings):
 * - The rotation: one standard attack in the phase's opening element, then a special of the other
 *   element, after which his standard attacks take that element; then three standard attacks and
 *   a special, over and over, each special the other element from the last. Void flares stand in
 *   for one shadow special a phase (the 2nd or 3rd shadow one if the phase opened with a shadow
 *   special, the 1st or 2nd if with fire) and change nothing. Which of the two is one roll a fight (captured: the same
 *   in both phases of 4 kills), and so is the opening element (captured: both phases of all 4 kills open alike, with
 *   the same glyphs). They come round again every third shadow turn, the flares' own counting as one (a player's
 *   report of a "full turn of the glyphs"; no live phase is long enough to show it).
 * - A standard attack is a swing if the player is next to him, else magic (fire) or ranged
 *   (shadow): 46 at most; Protect from Melee lets 6 through, the others block it all (the
 *   fight's rules: a contract changes them).
 * - Phase 1's specials: the flaming rock (fire) and the shadow spike; phase 2's: Meteor Strike
 *   and Shadow Stomp, each with one of his lines (captured: 16 of 16 phase 2 specials, none of 19 in phase 1). Standing on a glyph of the element blocks them.
 * Phase 3 (PhaseThree in Fight.Yama) uses the standard attacks here with its own rules.
 */
const Common = require("./Common.Yama");
const Hits = require("./Hits.Yama");
const Glyphs = require("./Glyphs.Yama");
const Flares = require("./Flares.Yama");

const STYLE_OF = { fire: "magic", shadow: "ranged" };
const OTHER = { fire: "shadow", shadow: "fire" };

function animate(npc, id, delay = 0) {
  npc.performAnimation(new Common.core.Animation(id, delay));
}

/** One of Yama's lines for the moment (Wiki transcript; data overheads). */
function say(fight, moment) {
  const lines = Common.data.overheads[moment];
  if (lines?.length && fight.yama) fight.yama.forceChat(lines[Math.floor(Math.random() * lines.length)]);
}

/** Whether the player stands next to Yama (where he swings instead). */
function adjacent(fight) {
  const yama = fight.yama;
  const at = yama.getLocation();
  const p = fight.player.getLocation();
  const size = yama.getSize();
  const dx = p.getX() < at.getX() ? at.getX() - p.getX() : Math.max(0, p.getX() - (at.getX() + size - 1));
  const dy = p.getY() < at.getY() ? at.getY() - p.getY() : Math.max(0, p.getY() - (at.getY() + size - 1));
  return dx + dy === 1 && p.getZ() === at.getZ();
}

// ------------------------------------------------------------------ the rotation

/**
 * A phase's rotation: the opening element, and when void flares stand in. The flares come before the `flareShadow`th
 * shadow special (2nd or 3rd after a shadow opening, 1st or 2nd after fire, rolled once for the fight) and again
 * every `flares.repeatEveryShadows` shadow turns after it (the flares' turn is one of them).
 */
function startRotation(fight) {
  // One roll a fight: phase 2 opens as phase 1 did, on the same glyphs (captured, 4 of 4).
  fight.openingElement ??= Math.random() < 0.5 ? "fire" : "shadow";
  const opening = fight.openingElement;
  const firstSpecial = OTHER[opening];
  fight.flareChoice ??= Math.random() < 0.5 ? 0 : 1;
  fight.rotation = {
    opening, element: opening, lastSpecial: null, specials: 0, sinceSpecial: 0,
    shadows: 0, flareShadow: (firstSpecial === "shadow" ? 2 : 1) + fight.flareChoice, hazards: 0,
  };
  return firstSpecial;
}

/** Where the hazards' alternation starts (captured): a wave before the second special after a fire first special, streaks after a shadow one. */
function firstHazardTurn(firstSpecial) {
  return firstSpecial === "fire" ? 0 : 1;
}

/** Whether void flares come as the next shadow turn (`shadows` counts the specials and the flares). */
function flaresDue(rotation) {
  const next = rotation.shadows + 1;
  return next >= rotation.flareShadow && (next - rotation.flareShadow) % Common.data.specials.flares.repeatEveryShadows === 0;
}

/** When the special after this attack falls, for the hazard before it. */
function nextSpecialIn(fight) {
  const { rotation } = fight;
  if (!rotation) return null;
  const attacksLeft = rotation.specials === 0 ? 1 - rotation.sinceSpecial : Common.rules(fight).standardsPerSpecial - rotation.sinceSpecial;
  return attacksLeft;
}

/** Yama's turn in phases 1 and 2: what it was, "special", "flares" or "standard". */
function attack(fight) {
  const { rotation } = fight;
  const rules = Common.rules(fight);
  const dueSpecial = rotation.specials === 0 ? rotation.sinceSpecial >= 1 : rotation.sinceSpecial >= rules.standardsPerSpecial;
  if (dueSpecial) return special(fight);
  rotation.sinceSpecial++;
  standard(fight, rules.randomElement ? (Math.random() < 0.5 ? "fire" : "shadow") : rotation.element);
  return "standard";
}

function special(fight) {
  const { rotation } = fight;
  rotation.specials++;
  rotation.sinceSpecial = 0;
  const element = rotation.lastSpecial ? OTHER[rotation.lastSpecial] : OTHER[rotation.opening];
  // The flares are an extra special: they take their turn, and the hazards', but not an element's.
  if (element === "shadow" && flaresDue(rotation)) {
    rotation.shadows++;
    summonFlares(fight);
    return "flares";
  }
  if (element === "shadow") rotation.shadows++;
  rotation.lastSpecial = element;
  rotation.element = element;
  if (fight.phase === 1) {
    if (element === "fire") rockfall(fight);
    else spike(fight);
  } else if (element === "fire") meteor(fight);
  else stomp(fight);
  return "special";
}

// ------------------------------------------------------------------ standard attacks

/** A standard attack: a swing on an adjacent player, else a cast of `element`. */
function standard(fight, element) {
  if (adjacent(fight)) {
    swing(fight);
    return;
  }
  cast(fight, STYLE_OF[element], element);
}

/** Wretched Strength (a contract's): Yama's accurate roll grows by the whole percent of health he misses. */
function wretchedPercent(fight) {
  const rules = Common.rules(fight);
  if (!rules.wretched || !fight.yama) return 0;
  const missing = Math.max(0, rules.hp - Math.max(0, fight.yama.getHitpoints()));
  return Math.floor(100 * missing / rules.hp);
}

function cast(fight, style, element) {
  const { attacks } = Common.data;
  const rules = Common.rules(fight);
  const spec = attacks[style];
  const { yama, player } = fight;
  const phase = String(fight.phase);
  animate(yama, spec.anim, spec.animDelay);
  yama.performGraphic(Hits.graphic(spec.spot, { delay: spec.spotDelay }));
  player.performGraphicInSlot(spec.impactSlot, Hits.graphic(spec.impact));
  const hit = Hits.strike(yama, player, style, rules.maxHit, spec.hitDelay, {
    penetration: rules.penetration.cast[phase], bonusPercent: wretchedPercent(fight),
    guard: () => Glyphs.absorbs(fight, element), source: element,
  });
  poisonAfter(fight, hit, spec.hitDelay);
}

/** The axe swing: the target, and everyone within three tiles of them (solo: the target). */
function swing(fight) {
  const { attacks } = Common.data;
  const rules = Common.rules(fight);
  const { yama, player } = fight;
  animate(yama, attacks.melee.anim);
  const hit = Hits.strike(yama, player, "melee", rules.maxHit, attacks.melee.hitDelay, {
    penetration: rules.penetration.melee[String(fight.phase)], bonusPercent: wretchedPercent(fight), source: "melee",
  });
  // The swing poisons as it starts, a tick before it lands (captured: 9 of 9).
  if (hit.isAccurate()) Hits.poison(player, attacks.poison.damage);
  return hit;
}

/**
 * A cast that beats the player's defence poisons a tick after it lands, prayed against or not (docs/yama.md, Standard
 * attacks); a miss does not, nor one a glyph soaked up.
 */
function poisonAfter(fight, hit, delay) {
  if (!hit.isAccurate()) return;
  fight.at(delay + 1, () => {
    if (!hit.__yamaStrike.soaked) Hits.poison(fight.player, Common.data.attacks.poison.damage);
  });
}

// ------------------------------------------------------------------ phase 1 specials

/** The flaming rock (fire) and the shadow spike: a rock from above landing 6 ticks later. */
function fallingSpecial(fight, spec, element, onHit) {
  const { yama, player } = fight;
  const hitDelay = Common.rules(fight).phase1SpecialTicks;
  animate(yama, spec.anim);
  yama.performGraphic(Hits.graphic(spec.spot));
  player.sendMessage(spec.message);
  Hits.projectile(fight, yama, player, spec.projectile);
  if (spec.impact.delay) player.performGraphic(Hits.graphic(spec.impact.id, { delay: spec.impact.delay }));
  Hits.sound(player, spec.sound);
  fight.at(hitDelay, () => {
    if (!spec.impact.delay) player.performGraphic(Hits.graphic(spec.impact.id));
    if (Glyphs.immune(fight, element)) {
      Glyphs.blocked(fight, element);
      return;
    }
    const value = Hits.randomInt(spec.minHit ?? 0, spec.maxHit);
    Hits.damage(player, value, { source: element });
    // Captured: 14 of 14, both elements.
    if (value > 0) fight.at(1, () => Hits.poison(player, Common.data.attacks.poison.damage));
    onHit?.(value);
  });
}

function rockfall(fight) {
  const spec = Common.data.specials.rockfall;
  fallingSpecial(fight, spec, "fire", (value) => {
    if (value > 0) fight.at(1, () => Hits.burn(fight, spec.burn));
  });
}

function spike(fight) {
  const spec = Common.data.specials.spike;
  fallingSpecial(fight, spec, "shadow", (value) => Hits.drainPrayer(fight.player, value * spec.prayerDrainShare));
}

// ------------------------------------------------------------------ phase 2 specials

/** Meteor Strike: a 5x5 blast on the player's tile 6 ticks on; within a tile of its centre is death. */
function meteor(fight) {
  const spec = Common.data.specials.meteor;
  const { yama, player, session } = fight;
  animate(yama, spec.anim);
  yama.performGraphic(Hits.graphic(spec.spot));
  say(fight, "rockfall");
  const centre = session.worldTile(player.getLocation());
  fight.at(spec.warnTicks, () => {
    player.sendMessage(spec.message);
    Hits.holdRun(player, true, spec.noRun.varp);
    const half = (spec.npcSize - 1) >> 1;
    const marker = session.spawn(spec.npc, [centre[0] - half, centre[1] - half, 0], "SOUTH");
    if (marker) {
      marker.setFlag?.("combat:no-retaliate", true);
      animate(marker, spec.npcAnim);
      marker.performGraphic(Hits.graphic(spec.npcSpot));
      fight.at(spec.hitTicks - spec.warnTicks + 1, () => marker.isRegistered() && Common.api.removeNpc(marker));
    }
  });
  fight.at(spec.hitTicks, () => {
    Hits.holdRun(player, false, spec.noRun.varp);
    const [px, py] = session.worldTile(player.getLocation());
    const distance = Math.max(Math.abs(px - centre[0]), Math.abs(py - centre[1]));
    Hits.sound(player, { id: spec.sound.id });
    Hits.shake(fight, spec.shake);
    if (Glyphs.immune(fight, "fire")) {
      Glyphs.blocked(fight, "fire");
      return;
    }
    const band = spec.byDistance.find(([tiles]) => distance <= tiles);
    if (!band) return;
    const value = band[1] === "kill" ? player.getHitpoints() : band[1];
    Hits.damage(player, value, { source: "fire" });
    fight.at(1, () => Hits.burn(fight, spec.burn));
  });
}

/** Shadow Stomp: a shadow along the ground, up to 80, roots for 2 ticks and drains prayer. */
function stomp(fight) {
  const spec = Common.data.specials.stomp;
  const { yama, player } = fight;
  animate(yama, spec.anim);
  yama.performGraphic(Hits.graphic(spec.spot));
  say(fight, "stomp");
  fight.at(spec.warnTicks, () => {
    player.sendMessage(spec.message);
    Hits.projectile(fight, yama, player, spec.projectile);
    Hits.sound(player, spec.sound);
  });
  fight.at(spec.hitTicks, () => {
    player.performGraphic(Hits.graphic(spec.impact.id));
    if (Glyphs.immune(fight, "shadow")) {
      Glyphs.blocked(fight, "shadow");
      return;
    }
    const value = Hits.randomInt(0, spec.maxHit);
    Hits.damage(player, value, { source: "shadow" });
    Hits.root(player, spec.rootTicks);
    Hits.drainPrayer(player, value * spec.prayerDrainShare);
  });
}

// ------------------------------------------------------------------ void flares

function summonFlares(fight) {
  const { flares } = Common.data.specials;
  animate(fight.yama, flares.anim);
  fight.at(flares.spawnTicks, () => Flares.spawn(fight, Common.rules(fight).flares.count));
}

module.exports = { startRotation, firstHazardTurn, attack, standard, swing, cast, nextSpecialIn, adjacent, summonFlares, animate, say, wretchedPercent, STYLE_OF, OTHER };
