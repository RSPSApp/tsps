/**
 * The mansion of Jimmy Dazzler's client: the way there and back, its guards and guests, and what they do to a thief.
 *
 * Sources: the user's two revision 243 recordings (local 1003249 ticks 980-2857, 1003250 ticks 1270-3750), 17 catches
 * between them. The mansion is the shared world.
 *
 * - **Sight:** a guard catches a player within 6 tiles (the two on the long side paths, 1001 and 1005, within 8), on its
 *   plane, with a line of sight from the player to the guard; facing and movement do not matter. All 16 guard catches
 *   fit. A guest does the same from 3 tiles (one catch, 1003250 tick 3346, from 3; unseen at 5 a tick before). The cat is
 *   never noticed (Wiki, Ratcatchers). 1005 has no catch of its own; it takes 1001's range, whose mirror image it is.
 * - **Caught:** the spell of Jimmy's: the player casts it at the guard, a puff of smoke two ticks later, and on the
 *   fourth tick the player is back at the last checkpoint: the gates; north of the trellises once one was climbed; the
 *   south-east room once the ladder inside was taken down. The rats caught stay caught.
 * - **Patrols:** one leg every 20 ticks on a common clock, back and forth. A guard not at its stop by the end of a leg is
 *   put there. The legs of 1004 and 1005 beyond what was seen, and 1006's, mirror 1000, 1001 and 1002. Each guard's
 *   place on the clock is 1003250's; 1003249 had others, as guards stand still while nobody is near.
 *
 * Ours: how a way out counts as escaping (`ratcatch_var` 40 was recorded on the trellis; the gates do the same here),
 * and the trellis' top before the rats are caught, which climbs back down to the garden.
 */
const { STAGE, ATTRIBUTE, VARBIT } = require("./State.Ratcatchers");
const { died } = require("../../world/Landing");

const BOUNDS = { minX: 2815, maxX: 2880, minY: 5056, maxY: 5119 };
const GATES = [2848, 5064, 0];
const CHECKPOINTS = [GATES, [2846, 5111, 0], [2860, 5089, 0]];
/** Ground floor inside, around the ladder: reached only by coming down it. */
const INSIDE = { minX: 2856, maxX: 2866, minY: 5085, maxY: 5101 };
const OUTSIDE_ARDOUGNE = [2662, 3304, 0];
const DIRECTIONS_FROM = { minX: 2420, maxX: 2730, minY: 3200, maxY: 3500 };

const LOC = Object.freeze({ GATE: 10318, TRELLIS_TOP: 10319, TRELLIS: 10323 }); // vc_ornaterailing, vc_blank_trellis_top_trigger, vc_trellis_base
const REACH_SEQ = "human_reachforladder";

const GUARD_RANGE = 6;
const LONG_RANGE = { 1001: 8, 1005: 8 };
const GUEST_RANGE = 3;
const GUESTS = new Set([4577, 4578, 4579, 4580, 4581, 4582, 4583, 4584, 4585, 11980, 12100]);
const ALI_MORRISANE = 4585;
const WINK = "Ali Morrisane spots you, gives you a knowing wink, and looks the other way.";
const WINK_COOLDOWN = 50;

const LEG_TICKS = 20;
/** Each guard's stops (x - 2800, y - 5000) and its place on them when the clock reads 0; a lone stop stands, facing. */
const PATROLS = Object.freeze({
  998: { stops: [[49, 87]], face: [49, 86] },
  999: { stops: [[46, 87]], face: [45, 87] },
  1000: { stops: [[40, 74], [40, 67], [27, 67]], phase: 3 },
  1001: { stops: [[40, 76], [40, 84]], phase: 1 },
  1002: { stops: [[28, 94], [26, 100], [24, 98]], phase: 2 },
  1003: { stops: [[44, 107], [36, 107], [36, 105], [29, 105], [29, 102], [24, 97]], phase: 8 },
  1004: { stops: [[55, 74], [55, 67], [68, 67]], phase: 3 },
  1005: { stops: [[55, 76], [55, 84]], phase: 1 },
  1006: { stops: [[67, 94], [69, 100], [71, 98]], phase: 2 },
  1007: { stops: [[51, 107], [59, 107], [59, 105], [65, 105], [65, 102], [71, 97]], phase: 6 },
  1008: { stops: [[47, 92], [45, 92], [45, 96], [42, 96], [42, 99], [47, 99], [47, 102]], phase: 4 },
  1009: { stops: [[48, 92], [50, 92], [50, 96], [53, 96], [53, 99], [48, 99], [48, 102]], phase: 8 },
});

const SPELL = Object.freeze({ cast: 108, travel: 109, impact: 110, smoke: 188, sounds: [[127, 0], [126, 100]] });
/** The guards' idle lines come only as a leg starts, about one start in twelve over both recordings (the rate is ours). */
const MUTTER_CHANCE = 1 / 12;
const RAT_HUNT = 491;
const SPOTTED = "You've been spotted and teleported a small distance away.";
const HALT = "Halt thief!";
const GUEST_CRY = "A Thief!";
const STAY = "You decide to stay in the garden.";
const TREE = "If you cut down this tree the guards will hear you, and that would compromise your stealth mission!";

/** The stop a guard is on its way to, or stands at, in leg `leg`: back and forth over its stops. */
function stopAt({ stops, phase = 0 }, leg) {
  if (stops.length === 1) return stops[0];
  const period = 2 * (stops.length - 1);
  const index = (((leg + phase) % period) + period) % period;
  return stops[index < stops.length ? index : period - index];
}

/** A tile a tick from one stop towards the next, diagonally first, as the movement queue steps. */
function onTheWay([x, y], [toX, toY], ticks) {
  const step = (from, to) => from + Math.sign(to - from) * Math.min(Math.abs(to - from), ticks);
  return [step(x, toX), step(y, toY)];
}

const within = ({ minX, maxX, minY, maxY }, at) => at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY;
const inMansion = (at) => within(BOUNDS, at);

module.exports = function attachMansion(api, { state, talk, cats, Scenes }) {
  const { Animation, CacheDefinitions, Graphic, Location, NpcIdentifiers, Projectile, RegionManager, World } = api.core;
  const JIMMY = NpcIdentifiers.JIMMY_DAZZLER;
  /** Players being caught or carried off: nobody spots them again until they stand somewhere new. */
  const away = new WeakSet();
  const winks = new WeakMap();
  const floors = new WeakMap();

  const seq = (name) => new Animation(CacheDefinitions.getSeqId(name));
  const distance = (a, b) => Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
  const checkpoint = (player) => Number(player.getAttribute(ATTRIBUTE.CHECKPOINT)) || 0;
  const reach = (player, value) => { if (checkpoint(player) < value) player.setAttribute(ATTRIBUTE.CHECKPOINT, value); };

  /** Stands the player still, the click they were walking to forgotten. */
  function halt(player) {
    const movement = player.getMovementQueue();
    movement.walkToReset();
    movement.reset().setBlockMovement(true);
  }

  /** The screen goes dark, the player is moved three ticks on and it clears again (ticks 990-996 of 1003249). */
  function carry(player, tile, arrived) {
    away.add(player);
    halt(player);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => {
      player.getMovementQueue().setBlockMovement(false);
      if (died(player)) return;
      player.moveTo(new Location(...tile));
      arrived?.();
    });
    Scenes.later(player, 4, () => { away.delete(player); Scenes.fade(player, false); });
  }

  function arrive(player) {
    carry(player, GATES, () => player.setAttribute(ATTRIBUTE.CHECKPOINT, 0));
  }

  function escape(player) {
    carry(player, OUTSIDE_ARDOUGNE, () => { if (state.stage(player) === STAGE.MANOR_CLEARED) state.mark(player, 40); });
  }

  // ---- being seen ----

  function spotted(player, npc, cry) {
    away.add(player);
    halt(player);
    npc.getMovementQueue().reset();
    npc.setPositionToFace(player.getLocation());
    npc.forceChat(cry);
    player.performGraphic(Graphic.atHeight(SPELL.cast, 92));
    npc.performGraphic(Graphic.atHeight(SPELL.impact, 124, 100));
    Projectile.createProjectile(player, npc, SPELL.travel, 61, 100, 31, 31).withAngle(16).withProgress(128).sendProjectile();
    for (const [sound, delay] of SPELL.sounds) player.getPacketSender().sendSoundEffect(sound, 1, delay);
    state.varbit(player, VARBIT.CAUGHT, 1);
    state.varbit(player, VARBIT.BUSY, 1);
    Scenes.later(player, 2, () => player.performGraphic(Graphic.atHeight(SPELL.smoke, 124, 10)));
    Scenes.later(player, 3, () => {
      player.sendMessage(SPOTTED);
      Scenes.fade(player, true);
    });
    Scenes.later(player, 4, () => {
      player.getMovementQueue().setBlockMovement(false);
      // A teleport under way when the guard cried out has carried the player off already.
      if (inMansion(player.getLocation())) player.moveTo(new Location(...CHECKPOINTS[checkpoint(player)]));
      state.varbit(player, VARBIT.CAUGHT, 0);
      state.varbit(player, VARBIT.BUSY, 0);
      Scenes.fade(player, false);
      away.delete(player);
    });
  }

  function watch(player) {
    const at = player.getLocation();
    if (at.getZ() === 0 && within(INSIDE, at)) reach(player, 2);
    const floor = inMansion(at) ? at.getZ() : -1;
    if (floors.get(player) !== floor) {
      floors.set(player, floor);
      if (floor >= 0) return wake(player);
    }
    if (away.has(player) || floor < 0 || player.getHitpoints() <= 0) return;
    for (const npc of World.getNpcsNear(at, Math.max(GUARD_RANGE, ...Object.values(LONG_RANGE)), null)) {
      const id = npc.getId();
      const guard = PATROLS[id] !== undefined;
      if (!guard && !GUESTS.has(id)) continue;
      const to = npc.getLocation();
      if (to.getZ() !== at.getZ() || distance(at, to) > (guard ? LONG_RANGE[id] ?? GUARD_RANGE : GUEST_RANGE)) continue;
      if (!RegionManager.canProjectileMove(at.getX(), at.getY(), to.getX(), to.getY(), at.getZ(), 1, 1, null)) continue;
      if (id === ALI_MORRISANE && cats.questComplete(player, "the_feud")) {
        wink(player);
        continue;
      }
      spotted(player, npc, guard ? HALT : GUEST_CRY);
      return;
    }
  }

  /** Wiki (Ratcatchers, Changes): Ali looks the other way for a player who has finished The Feud. Ours: how often he winks. */
  function wink(player) {
    const now = World.getProcessCycle();
    if (now < (winks.get(player) ?? 0)) return;
    winks.set(player, now + WINK_COOLDOWN);
    player.sendMessage(WINK);
  }

  // ---- the rounds ----

  const mutters = talk.variant("jimmy-dazzler-s-task-at-the-manor-guards")[0].options.map((option) => option.steps[0].text);

  const jumped = new WeakSet();
  function put(npc, tile) {
    npc.getMovementQueue().reset();
    npc.telejump(tile);
    jumped.add(npc);
  }

  /** Ours: guards stand still while nobody is on their floor, so the first to come finds them where their rounds have them. */
  function wake(player) {
    const at = player.getLocation(), plane = at.getZ();
    if ([...World.getPlayers()].some((other) => other && other !== player && inMansion(other.getLocation()) && other.getLocation().getZ() === plane)) return;
    const clock = World.getProcessCycle(), leg = Math.floor(clock / LEG_TICKS);
    for (const npc of World.getNpcsNear(at, 64, null)) {
      const round = PATROLS[npc.getId()];
      if (!round || npc.getLocation().getZ() !== plane) continue;
      const [x, y] = onTheWay(stopAt(round, leg - 1), stopAt(round, leg), clock % LEG_TICKS);
      const tile = new Location(2800 + x, 5000 + y, plane);
      if (!npc.getLocation().equals(tile)) put(npc, tile);
    }
  }

  function patrol(npc) {
    const round = PATROLS[npc.getId()];
    if (!round) return;
    if (World.getProcessCycle() % LEG_TICKS === 0 && Math.random() < MUTTER_CHANCE) npc.forceChat(mutters[Math.floor(Math.random() * mutters.length)]);
    if (!npc.isScriptedMovement()) npc.setScriptedMovement(true);
    const clock = World.getProcessCycle(), leg = Math.floor(clock / LEG_TICKS);
    const tile = ([x, y]) => new Location(2800 + x, 5000 + y, npc.getLocation().getZ());
    const at = npc.getLocation(), stop = tile(stopAt(round, leg));
    if (round.stops.length === 1) {
      if (!at.equals(stop)) npc.telejump(stop);
      if (clock % LEG_TICKS === 0) npc.setPositionToFace(new Location(2800 + round.face[0], 5000 + round.face[1], at.getZ()));
      return;
    }
    // A jumped NPC takes no step on the same tick: it walks on from the next (1003249 ticks 1374-1377).
    if (jumped.delete(npc) && !at.equals(stop) && clock % LEG_TICKS !== 0) npc.getMovementQueue().addCheckpoint(stop);
    if (clock % LEG_TICKS !== 0 || at.equals(stop)) return;
    const from = tile(stopAt(round, leg - 1));
    if (!at.equals(from)) return put(npc, from);
    npc.getMovementQueue().reset();
    npc.getMovementQueue().addCheckpoint(stop);
  }

  class Mansion extends api.core.Area {
    process(mobile) {
      if (mobile.isPlayer()) watch(mobile);
      else if (mobile.isNpc()) patrol(mobile);
    }
    postLeave(mobile) { if (mobile.isPlayer()) { winks.delete(mobile); floors.delete(mobile); } }
    canTeleport() { return null; }
    getMusicTrack() { return RAT_HUNT; }
  }
  api.registerArea(new Mansion([0, 1].map((plane) => new api.core.Boundary(BOUNDS.minX, BOUNDS.maxX, BOUNDS.minY, BOUNDS.maxY, plane))));

  // ---- its gates and trellises ----

  function climbTrellis({ player, location }) {
    player.performAnimation(seq(REACH_SEQ));
    Scenes.later(player, 1, () => {
      if (died(player)) return;
      player.moveTo(new Location(location.x, location.y - 1, 1));
      reach(player, 1);
      state.advance(player, STAGE.JIMMY_TASK, STAGE.AT_MANOR);
    });
  }

  function climbDownTrellis({ player, location }) {
    player.performAnimation(seq(REACH_SEQ));
    if (state.stage(player) >= STAGE.MANOR_CLEARED) return escape(player);
    Scenes.later(player, 1, () => died(player) || player.moveTo(new Location(location.x, location.y + 2, 0)));
  }

  function openGates({ player }) {
    talk.talk(player, JIMMY, "jimmy-dazzler-s-task-at-the-manor-leaving-through-the-gates", ([menu]) => {
      const [leave, stay] = menu.options;
      return [{ ...menu, options: [
        { ...leave, steps: [talk.run(escape)] },
        { ...stay, steps: [talk.run((who) => who.sendMessage(STAY))] },
      ] }];
    });
  }

  function interact(event) {
    const { player, objectId, location } = event;
    if (!player || !location || !inMansion(new Location(location.x, location.y, location.z))) return;
    const action = String(event.option ?? event.definition?.getActions?.()?.[event.clickType - 1] ?? "").toLowerCase();
    if (objectId === LOC.GATE) openGates(event);
    else if (objectId === LOC.TRELLIS && action !== "look-up") climbTrellis(event);
    else if (objectId === LOC.TRELLIS_TOP) climbDownTrellis(event);
    else if (action.startsWith("chop")) player.sendMessage(TREE);
    else return;
    event.handled = true;
  }
  api.onObjectInteraction(interact);

  // ---- the directions ----

  function readDirections(event) {
    const { player } = event;
    if (!player || state.stage(player) < STAGE.JIMMY_TASK) return;
    event.handled = true;
    if (inMansion(player.getLocation())) {
      talk.talk(player, JIMMY, "jimmy-dazzler-s-task-at-the-manor-reading-the-directions-while-at-the-mansion");
      return;
    }
    talk.talk(player, JIMMY, "jimmy-dazzler-s-task-reading-the-scroll");
  }
  api.onItemAction("Directions", { Read: readDirections });

  return {
    arrive,
    inArdougne: (player) => player.getLocation().getZ() === 0 && within(DIRECTIONS_FROM, player.getLocation()),
  };
};
Object.assign(module.exports, { inMansion, stopAt, onTheWay, PATROLS, LEG_TICKS, CHECKPOINTS, GUARD_RANGE });
