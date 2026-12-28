/**
 * The swinging axes (rsprox 3285):
 * - Large Tendrils rise on as many of the arena's eight edge quadrants as his hitpoints call for
 *   (Wiki: one above 690, two from 231 with a chance of a third, three below; awakened two, three
 *   from 1,000, four below: captured, the 1,000 an estimate), facing the centre, and wind up a tick later.
 * - Three ticks after rising they go and each throws its axe: the axe appears two tiles in from
 *   its tendril (a 3x3 spinning axe) and an axe stub plays on the tendril's spot for a tick. The
 *   axe stays there for that tick, gliding one tile on the client, then moves 2, 2, 2 and 1 tiles
 *   a tick and is gone the tick after.
 * - The cut's tile runs behind the drawn one: 1 tile out from the tendril's spot on the throw
 *   tick, then 2, 4, 6, 8 and 9 (data axes.reach), against the player's tile before they move,
 *   once per axe. So standing under a tendril or on the edge in front of it is not safe. Up to 35
 *   (96 awakened, Wiki), half through Protect from Melee. Awakened, each tendril also cuts whoever
 *   stands on its axe's first tile as it rises (no bleed, Wiki).
 * - The cut starts the shared bleed (Bleed.plugin.js, "combat:bleed") at 3 a hit (5 awakened, 2 in
 *   Desert Treasure II's own fight: Wiki "residual damage hits of 2", rsprox 1703), its
 *   damage counted against the fight; a cut while one runs starts nothing new. Every cut plays
 *   synth 7083, after the bleed's own start sound (rsprox 3285 t19533, 1703 t3598; 1156 t27026,
 *   t28212 without a bleed; two cuts in a tick play it twice, 1156 t27906).
 */
const Common = require("./Common.Vardorvis");

const DIRECTION_NAMES = {
  "0,1": "NORTH", "1,1": "NORTH_EAST", "1,0": "EAST", "1,-1": "SOUTH_EAST",
  "0,-1": "SOUTH", "-1,-1": "SOUTH_WEST", "-1,0": "WEST", "-1,1": "NORTH_WEST",
};

function axeCount(fight) {
  const { count } = Common.data.axes;
  const hp = Common.thresholdHp(fight);
  const rules = count[fight.awakened ? "awakened" : "normal"];
  const [, base, extra] = rules.find(([above]) => hp > above) ?? rules[rules.length - 1];
  return base + (extra && Math.random() < count.extraChance ? 1 : 0);
}

/** The way an anchor's tendril faces and its axe travels: towards the arena's centre. */
function heading([x, y]) {
  const [cx, cy] = Common.data.axes.centre;
  return [Math.sign(cx - (x + 1)), Math.sign(cy - (y + 1))];
}

function throwSet(fight) {
  const { axes, npcs } = Common.data;
  const anchors = Common.shuffle([...axes.anchors]).slice(0, axeCount(fight));
  const { session } = fight;
  Common.sound(fight.player, axes.sound);
  const tendrils = anchors.map((anchor) => {
    const [dx, dy] = heading(anchor);
    const tendril = session.spawn(npcs.largeTendril, [anchor[0], anchor[1], 0], DIRECTION_NAMES[`${dx},${dy}`]);
    tendril?.performAnimation(new Common.core.Animation(axes.tendrilAnim));
    return { anchor, tendril };
  });
  fight.tendrils = tendrils;
  // Awakened: "Swinging Axes will deal damage upon appearing" (Wiki). As they rise, the tiles of
  // the axe's first step are cut (rsprox 1156: including a tile beside a slanting tendril's own spot).
  if (fight.awakened) {
    for (const { anchor } of tendrils) cutPlayer(fight, { struck: new Set() }, step(anchor, axes.reach[0]), false);
  }
  fight.at(axes.windupTicks, () => {
    for (const { tendril } of tendrils) if (tendril?.isRegistered()) tendril.performAnimation(new Common.core.Animation(axes.windupAnim));
  });
  fight.at(axes.throwTicks, () => {
    for (const { tendril } of tendrils) if (tendril?.isRegistered()) Common.api.removeNpc(tendril);
    fight.tendrils = null;
    if (!fight.alive()) return;
    for (const { anchor } of tendrils) launch(fight, anchor);
  });
}

/** The tile `out` tiles from a tendril's spot towards the centre. */
function step(anchor, out) {
  const [dx, dy] = heading(anchor);
  return [anchor[0] + dx * out, anchor[1] + dy * out];
}

function launch(fight, anchor) {
  const { axes, npcs } = Common.data;
  const { session } = fight;
  const [dx, dy] = heading(anchor);
  const face = DIRECTION_NAMES[`${dx},${dy}`];
  const start = [anchor[0] + dx * axes.inset, anchor[1] + dy * axes.inset];
  const axe = session.spawn(npcs.axe, [start[0], start[1], 0], face);
  if (!axe) return;
  axe.setScriptedMovement?.(true);
  axe.performAnimation(new Common.core.Animation(axes.spinAnim));
  const stub = session.spawn(npcs.axeStatic, [anchor[0], anchor[1], 0], "SOUTH");
  stub?.performAnimation(new Common.core.Animation(axes.staticAnim));
  fight.at(1, () => stub?.isRegistered() && Common.api.removeNpc(stub));
  fight.axes.push({ npc: axe, anchor, at: start, dx, dy, tick: 0, step: 0, held: true, struck: new Set() });
}

function covers([x, y], player, session) {
  const size = Common.data.axes.size;
  const [px, py] = Common.siteTile(session.area, player.getLocation());
  return px >= x && px < x + size && py >= y && py < y + size;
}

function cutPlayer(fight, axe, tile, bleed) {
  const { player, session } = fight;
  if (axe.struck.has(player) || player.getHitpoints() <= 0 || !covers(tile, player, session)) return;
  axe.struck.add(player);
  const { maxHit } = Common.data.axes;
  Common.strike(fight.boss, player, "melee", maxHit[fight.awakened ? "awakened" : "normal"], 0, {
    prayerShare: Common.data.axes.prayerShare, accurate: true,
    onApplied: (amount) => fight.recordDamage(amount),
  });
  if (bleed) startBleed(player, fight.awakened, fight);
  Common.sound(player, Common.data.axes.cutSound);
}

/** Each tick: every axe cuts at its reach, then moves on (or goes, after its last step). */
function process(fight) {
  if (fight.axes.length === 0) return;
  const { steps, reach } = Common.data.axes;
  for (const axe of [...fight.axes]) {
    if (!axe.npc.isRegistered()) {
      fight.axes.splice(fight.axes.indexOf(axe), 1);
      continue;
    }
    const out = reach[Math.min(axe.tick++, reach.length - 1)];
    if (!fight.over) cutPlayer(fight, axe, step(axe.anchor, out), true);
    // On the tick it appears it only glides one tile on the client; its tile stays (captured).
    if (axe.held) {
      axe.held = false;
      axe.npc.exactMove(axe.npc.getLocation(), { endOffsetX: axe.dx, endOffsetY: axe.dy });
      continue;
    }
    if (axe.step >= steps.length) {
      Common.api.removeNpc(axe.npc);
      fight.axes.splice(fight.axes.indexOf(axe), 1);
      continue;
    }
    const length = steps[axe.step++];
    axe.at = [axe.at[0] + axe.dx * length, axe.at[1] + axe.dy * length];
    axe.npc.exactMove(fight.session.tile([axe.at[0], axe.at[1], 0]));
    axe.npc.performAnimation(new Common.core.Animation(Common.data.axes.spinAnim));
  }
}

function clear(fight) {
  for (const { tendril } of fight.tendrils ?? []) if (tendril?.isRegistered()) Common.api.removeNpc(tendril);
  fight.tendrils = null;
  for (const axe of fight.axes) if (axe.npc.isRegistered()) Common.api.removeNpc(axe.npc);
  fight.axes = [];
}

// ------------------------------------------------------------------ the bleed

/** The cut's bleed: the shared one, ended by his death (Fight.fell), with this fight's damage credit. */
function startBleed(player, awakened, fight) {
  const { bleed } = Common.data.axes;
  const request = {
    target: player,
    damage: bleed.damage[fight?.quest ? "quest" : awakened ? "awakened" : "normal"],
    onDamage: (amount) => fight?.recordDamage(amount),
  };
  Common.api.emitCustomEvent("combat:bleed", request);
}

module.exports = { throwSet, process, clear, startBleed };
