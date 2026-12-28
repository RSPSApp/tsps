/**
 * Desert Treasure II, Vardorvis' chapter: the Strangler infection in the Stranglewood, as rsprox 1703
 * (lines 36500-57800, ticks [1942]-[3089]) shows it.
 *
 * - The meter is dt2_stranglewood_infection (varbit 15099, varp 3951 bits 0-7, 0-100), on the HUD
 *   overlay 836 in the top-left slot (161:8). The HUD opens whenever the player is in the forest or
 *   the temple before drinking the Strangler serum ([1942], [2077], [2519], [2677], [3030]) and closes
 *   in the hideout, the ruins cutscene and the fades ([2041], [2101], [2670], [3024]).
 * - Each hit a Strangled lands raises it by twice its damage (a 3 adds 6, a 4 adds 8, a 1 adds 2:
 *   [2594]-[2655]); varp 3952 takes the tick of the last rise.
 * - A hit may also grip the player: "Some Strangler tendrils grip you in place!", spot anim 2527 and
 *   sound 7250 on the hit's tick, and no step for six ticks ([2594]-[2600], [2716]-[2723],
 *   [2785]-[2792], [2983]-[2989]). 8 of the ~70 hits outside the hideout gripped; the chance is
 *   ours (1 in 9).
 * - It falls by 5 on a 34-tick clock once 17 ticks have passed without a rise ([2049], [2831],
 *   [2967], [3035], [3069]; no fall 6 or 9 ticks after a rise, [2627], [2695]). The 17-tick quiet
 *   time is the shortest the capture shows; the real one may lie between 10 and 17.
 * - At 100 ([2668], [2742], [2913]): "You're almost overwhelmed by the Strangler infection, but you
 *   manage to retreat!" and anim 10394; two ticks later the meter is 0, the HUD closes and the screen
 *   fades; three more and the player stands at the last place they were uninfected, two more and the
 *   fade lifts, and the HUD comes back on the ninth tick. After the herbs that is 1159,3442 facing south;
 *   after the berries 1122,3314 facing north (Wiki: "if you become fully infected, you will respawn
 *   near here"). Before either, ours uses 1192,3404 beside Kasonde once the city is entered, else
 *   the boat's landing, 1194,3452 (the capture has no retreat before the herbs).
 * - Kasonde's first potion only lets the player board the boat; the Strangler serum ends the
 *   infection for good (Wiki: "permanent immunity"): drinking it sets 0 and closes the HUD ([3089]).
 *   The ruins cutscene also sets 0 as it ends ([2070]).
 * - Strange shrines (multiloc 49553, Inspect as 49548 while dt2_stranglewood is 12-38) restore run
 *   energy (Wiki, Strange shrine (The Stranglewood)). The capture never reaches one; how much they
 *   restore and whether they deplete is not recorded, so ours restores it all, with no message.
 */
const INFECTION_VARBIT = 15099;
/**
 * dt2_stranglewood_spawn (varp 3956 bits 2-3), the last part of the forest reached: 3 from the
 * boat landing, 2 once at the ruins, 1 at the temple, and it holds when walking back out of the
 * temple. 0 once out of the Stranglewood (rsprox 1703 [1939], [2041], [3023], [3139], [4172], [4215]).
 */
const SPAWN_VARBIT = 15160;
const SPAWN_ZONE = { ruins: 2, temple: 1 };
const SPAWN_LANDING = 3;
const DISTURB_MESSAGE = "<col=e00a19>You disturb some of the Strangler tendrils...</col>";
const DISTURB_SHOUT = "<col=ff7373>!</col>";
const DISTURB_SOUND = 1183;
const DISTURB_GAP = 15;
const DISTURB_CHANCE = 1 / 20;
const DISTURB_RANGE = 8;
const LAST_RISE_VARP = 3952;
const HUD_GROUP = 836;
const HUD_UID = (161 << 16) | 8;
const MAX = 100;
const PER_DAMAGE = 2;
const DECAY = 5;
const DECAY_PERIOD = 34;
const DECAY_QUIET = 17;
const GRIP_CHANCE = 1 / 9;
const GRIP_TICKS = 6;
const GRIP_SPOT = 2527;
const GRIP_SOUND = 7250;
const GRIP_MESSAGE = "<col=e00a19>Some Strangler tendrils grip you in place!</col>";
const RETREAT_MESSAGE = "<col=e00a19>You're almost overwhelmed by the Strangler infection, but you manage to retreat!";
const RETREAT_ANIM = 10394;
/** Ticks after the hit: 0 and the fade, the move, the fade lifting, the HUD ([2668]-[2675], [2742]-[2749], [2913]-[2920]). */
const RETREAT = { reset: 2, move: 5, fadeIn: 7, hud: 9 };
/** Where a retreat lands, by the last checkpoint ([x, y, facing dx, facing dy]). */
const CHECKPOINTS = {
  berries: [1122, 3314, 0, 1],
  herb: [1159, 3442, 0, -1],
  city: [1192, 3404, 0, -1], // ours
  landing: [1194, 3452, 0, -1], // ours
};
/** The Strangled of the forest and the temple (cache 12268-12290, incl. the bear, boar and lynx). */
const STRANGLED_IDS = new Set(Array.from({ length: 23 }, (_, i) => 12268 + i));
/** The forest: the regions south of the river crossing (1088-1215, 3264-3471); the bounds are ours. */
const BOUNDS = [1088, 1215, 3264, 3471];
const SHRINE_LOCS = [49553, 49548];
const CHECKPOINT_ATTRIBUTE = "desert-treasure-ii:infection-checkpoint";
const SERUM_PROGRESS = 16;

const { died, onTheWay } = require("../../world/Landing");
const { sceneLayers } = require("../../world/AtmosphereOverlay");

module.exports = function createInfection(api, ctx) {
  const { keys, inChapter, ghorrock, nextTicks } = ctx;
  /** player -> { value, lastRise, shown, retreating } (not saved: a relog starts clean). */
  const states = new WeakMap();
  /** Players in a Stranglewood area (the forest, the ruins, the temple). */
  const inside = new WeakSet();
  const progress = (p) => Number(p.getAttribute(keys.VARDORVIS_PROGRESS)) || 0;
  const cycle = () => api.core.World.getProcessCycle?.() ?? 0;
  const state = (p) => {
    let s = states.get(p);
    if (!s) states.set(p, s = { value: 0, lastRise: -Infinity, shown: false, retreating: false, spawn: 0 });
    return s;
  };

  /** Before the serum, in Vardorvis' chapter. */
  function susceptible(p) {
    return inChapter(p, "vardorvis") && progress(p) < SERUM_PROGRESS;
  }

  function send(p) {
    p.getPacketSender().sendVarbit(INFECTION_VARBIT, state(p).value);
  }

  function showHud(p) {
    const s = state(p);
    if (s.shown || s.retreating || !susceptible(p) || !inside.has(p)) return;
    s.shown = true;
    p.getPacketSender().sendSubInterface(HUD_UID, HUD_GROUP, 1);
    send(p);
  }

  function hideHud(p) {
    const s = state(p);
    if (!s.shown) return;
    s.shown = false;
    p.getPacketSender().closeSubInterface(HUD_UID);
  }

  function set(p, value) {
    const s = state(p);
    const next = Math.max(0, Math.min(MAX, value));
    if (next === s.value) return;
    s.value = next;
    send(p);
  }

  // ------------------------------------------------------------------ the areas

  /** A Stranglewood area's postEnter: the HUD, unless a scene holds it (the ruins before the city). */
  function setSpawn(p, value) {
    const s = state(p);
    if (s.spawn === value) return;
    s.spawn = value;
    p.getPacketSender().sendVarbit(SPAWN_VARBIT, value);
  }

  function areaEnter(p, { hidden = false, zone = "forest" } = {}) {
    inside.add(p);
    setSpawn(p, SPAWN_ZONE[zone] ?? (state(p).spawn || SPAWN_LANDING));
    if (hidden) hideHud(p);
    else showHud(p);
  }

  function areaLeave(p) {
    inside.delete(p);
    // Moving between the forest, the ruins and the temple leaves one area for another in the same tick.
    nextTicks(p, 1, () => { if (!inside.has(p)) setSpawn(p, 0); });
    hideHud(p);
  }

  /** Per tick in a Stranglewood area: the HUD follows the serum, and the meter falls. */
  function process(p) {
    if (!susceptible(p)) {
      hideHud(p);
      return;
    }
    const s = state(p), now = cycle();
    if (s.value > 0 && !s.retreating && now % DECAY_PERIOD === 0 && now - s.lastRise >= DECAY_QUIET) set(p, s.value - DECAY);
  }

  /**
   * The forest's tendrils: walking past them wakes a nearby Strangled, which shouts and attacks
   * (rsprox 1703 [2619], [2658], [2697], [2712], [3460]: the message, sound 1183 and a red "!"
   * overhead from a Strangled already standing nearby, which then fights). Before and after the serum.
   * shortcut: the tendril tiles are not in the capture, so a walk wakes one by chance, at most every
   * DISTURB_GAP ticks, as often as the capture's 10 wakes in about 400 ticks of walking.
   */
  function disturb(p) {
    const s = state(p), now = cycle();
    if (now - (s.lastDisturb ?? -Infinity) < DISTURB_GAP || (p.getMovementQueue?.()?.size?.() ?? 0) === 0) return;
    if (p.getCombat?.()?.getTarget?.() || Math.random() >= DISTURB_CHANCE) return;
    const here = p.getLocation();
    const npc = (p.getLocalNpcs?.() ?? []).find((n) => STRANGLED_IDS.has(n?.getId?.()) && n.getHitpoints?.() > 0
      && !n.getCombat?.()?.getTarget?.() && n.getLocation?.()?.getDistance?.(here) <= DISTURB_RANGE);
    if (!npc) return;
    s.lastDisturb = now;
    p.sendMessage(DISTURB_MESSAGE);
    p.getPacketSender().sendSound?.(DISTURB_SOUND, 0, 0);
    npc.forceChat?.(DISTURB_SHOUT);
    npc.getCombat?.()?.attack?.(p);
  }

  function inForest(location) {
    const x = location?.getX?.() ?? location?.x, y = location?.getY?.() ?? location?.y, z = location?.getZ?.() ?? location?.z ?? 0;
    return z === 0 && x >= BOUNDS[0] && x <= BOUNDS[1] && y >= BOUNDS[2] && y <= BOUNDS[3];
  }

  // ------------------------------------------------------------------ rises, grips and the retreat

  /** onCombatHitResolved: a Strangled's hit on a susceptible player in the Stranglewood. */
  function hitResolved({ attacker, target, hit }) {
    if (!attacker?.isNpc?.() || !target?.isPlayer?.()) return;
    const npc = attacker.getAsNpc?.() ?? attacker;
    if (!STRANGLED_IDS.has(npc.getId?.())) return;
    const p = target.getAsPlayer?.() ?? target;
    if (!inside.has(p) || !susceptible(p)) return;
    const damage = Number(hit?.getTotalDamage?.()) || 0;
    if (damage <= 0) return;
    rise(p, damage * PER_DAMAGE);
  }

  function rise(p, amount, grip = Math.random() < GRIP_CHANCE) {
    const s = state(p);
    if (s.retreating) return;
    s.lastRise = cycle();
    set(p, s.value + amount);
    p.getPacketSender().sendConfig?.(LAST_RISE_VARP, s.lastRise);
    if (grip) {
      p.sendMessage(GRIP_MESSAGE);
      p.performGraphic?.(api.core.Graphic.atHeight ? api.core.Graphic.atHeight(GRIP_SPOT, 100) : new api.core.Graphic(GRIP_SPOT, 100));
      p.getPacketSender().sendSound(GRIP_SOUND, 0, 0);
      p.getMovementQueue?.().reset?.();
      api.core.CombatFactory?.freezeTicks?.(p, GRIP_TICKS, null);
    }
    if (s.value >= MAX) retreat(p);
  }

  function retreat(p) {
    const s = state(p);
    s.retreating = true;
    const from = p.getLocation?.();
    p.sendMessage(RETREAT_MESSAGE);
    p.performAnimation?.(new api.core.Animation(RETREAT_ANIM));
    p.getMovementQueue?.().reset?.();
    const screen = sceneLayers(p);
    let there = onTheWay(p);
    nextTicks(p, RETREAT.reset, () => {
      s.value = 0;
      send(p);
      hideHud(p);
      if (there()) screen.darken(() => ghorrock.fadeOut(p));
    });
    nextTicks(p, RETREAT.move, () => {
      // A teleport out during the fade ends the retreat there: it must not pull the player back.
      // `inside` changes as areas process, so a move earlier this tick is caught by its distance.
      if (died(p) || !inside.has(p) || movedAway(from, p.getLocation?.())) return;
      ctx.leaveTemple?.(p);
      const [x, y, dx, dy] = CHECKPOINTS[checkpoint(p)];
      p.getCombat?.()?.reset?.();
      p.moveTo(new api.core.Location(x, y, 0));
      there = onTheWay(p); // asked anew: the retreat's own move is not the player leaving
      p.setPositionToFace?.(new api.core.Location(x + dx, y + dy, 0));
    });
    nextTicks(p, RETREAT.fadeIn, () => {
      if (there()) screen.show(() => ghorrock.fadeIn(p));
      else ghorrock.reopen(p, screen.black());
    });
    nextTicks(p, RETREAT.hud, () => {
      s.retreating = false;
      if (inForest(p.getLocation?.())) inside.add(p);
      if (inside.has(p)) showHud(p);
    });
  }

  function movedAway(from, to) {
    if (!from || !to) return false;
    const at = (l, k) => l[`get${k}`]?.() ?? l[k.toLowerCase()];
    return (at(from, "Z") ?? 0) !== (at(to, "Z") ?? 0)
      || Math.max(Math.abs(at(from, "X") - at(to, "X")), Math.abs(at(from, "Y") - at(to, "Y"))) > 16;
  }

  function checkpoint(p) {
    const saved = p.getAttribute(CHECKPOINT_ATTRIBUTE);
    if (CHECKPOINTS[saved]) return saved;
    return p.getAttribute(keys.STRANGLEWOOD_CITY_ENTERED) ? "city" : "landing";
  }

  /** The herbs or the berries picked: a retreat comes back here. */
  function setCheckpoint(p, which) {
    if (CHECKPOINTS[which]) p.setAttribute(CHECKPOINT_ATTRIBUTE, which);
  }

  /** The ruins cutscene's end ([2070]) and the serum ([3089]): 0, and the serum closes the HUD. */
  function reset(p) {
    const s = state(p);
    s.lastRise = -Infinity;
    if (s.value !== 0) {
      s.value = 0;
      send(p);
    }
    if (!susceptible(p)) hideHud(p);
  }

  // ------------------------------------------------------------------ the shrines

  function inspectShrine(p) {
    if (!inChapter(p, "vardorvis") || progress(p) < 6 || progress(p) > SERUM_PROGRESS) return false;
    p.setRunEnergy?.(100);
    p.getPacketSender().sendRunEnergy?.();
    return true;
  }

  /** The forest itself, an Area so only the players in it are processed. */
  function createArea() {
    class StranglewoodInfectionArea extends api.core.Area {
      getName() { return "The Stranglewood (infection)"; }
      postEnter(actor) { if (actor?.isPlayer?.()) areaEnter(actor.getAsPlayer?.() ?? actor); }
      postLeave(actor) { if (actor?.isPlayer?.()) areaLeave(actor.getAsPlayer?.() ?? actor); }
      process(actor) {
        if (!actor?.isPlayer?.()) return;
        const p = actor.getAsPlayer?.() ?? actor;
        process(p);
        if (inChapter(p, "vardorvis")) disturb(p);
      }
      canAttack(attacker, target) { return ctx.canAttack?.(attacker, target); }
    }
    return new StranglewoodInfectionArea([new api.core.Boundary(BOUNDS[0], BOUNDS[1], BOUNDS[2], BOUNDS[3], 0)]);
  }

  return {
    INFECTION_VARBIT, SPAWN_VARBIT, HUD_GROUP, CHECKPOINTS, SHRINE_LOCS, CHECKPOINT_ATTRIBUTE,
    createArea, areaEnter, areaLeave, process, hitResolved, rise, reset, setCheckpoint, inspectShrine,
    value: (p) => state(p).value, hudShown: (p) => state(p).shown,
  };
};
