/**
 * The tunnel under Ape Atoll: the falling roof and the three floor traps.
 *
 * Sources:
 * - rsprox capture local 1003132 (rev 243), two walks (ticks 2590-2870 and 6225-6510): the shake, the
 *   rubble on the player's tile three ticks on, the hit a tick later and the end of the shake; each
 *   trap going off the tick after a step ends on it and its hit one tick after that.
 * - Wiki, Monkey Madness I "Tunnel dangers": every 15 seconds 4% of the current hitpoints, spikes 7.5%,
 *   the rock trap 20%, all rounded up; no rubble under the overhangs. An overhang is a tile the cache
 *   has a ceiling over: both recorded shakes without rubble ended on one, and none of the twenty
 *   recorded falls did.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
const PlayerHitSounds = require("../../combat/PlayerHitSounds.plugin");

const TUNNEL = Object.freeze({ minX: 2688, maxX: 2815, minY: 9088, maxY: 9151 });
/** The gnomes' end of it, where nothing falls. */
const CAMP = Object.freeze({ minX: 2783, minY: 9137 });

/** The recorded shakes came 20 to 32 ticks apart, 25 (the Wiki's 15 seconds) on average. */
const ROOF = Object.freeze({ min: 20, max: 30, fall: 3, hit: 4, calm: 5, share: 0.04, graphic: 302, rumble: 1678, crash: 1384 });
const SHAKE = Object.freeze({ min: 2, max: 5, axes: [0, 1, 2] });

const SPIKES = 4886;
const INDENTATIONS = 4882;
const ROCK = 4883;
const STALAGMITES = 4885;
const TRAPS = Object.freeze({
  spikes: { share: 0.075, animation: 1420, sound: 1383, poison: true },
  spears: { share: 0.075, animation: 459, sound: 1383 },
  rock: { share: 0.2, animation: 462, sound: 2477, reset: { animation: 463, ticks: 2 } },
});
/** In monkey form, as before: no public recording read has a hit in that form here. */
const MONKEY_FORM_HURT = Object.freeze({ sound: 521, delay: 20 });
const SPIKE_POISON = 4; // Ours: the recorded account was immune, so its strength is not known.

module.exports = function createTunnel(api, common) {
  const { Animation, CombatFactory, CountdownTask, Graphic, HitDamage, HitMask, Location,
    MapObjects, RegionManager, TaskManager } = api.core;
  /** player -> { tile, roof }: where they stood last tick and the ticks to the next fall. */
  const walkers = new Map();
  let running = false;

  const roll = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  const below = (player) => {
    const at = player.getLocation();
    return at.getZ() === 0 && at.getX() >= TUNNEL.minX && at.getX() <= TUNNEL.maxX
      && at.getY() >= TUNNEL.minY && at.getY() <= TUNNEL.maxY;
  };
  const after = (player, ticks, step) => TaskManager.submit(new CountdownTask(player, ticks, () => {
    if (walkers.has(player) && below(player)) step();
  }));

  /** The hit plays the player's own hurt voice: live, any of 518-521 (ticks 2600-2838, and
   *  rsprox.com c083e0bca0444119b7e065a14d8b64d3 ticks 2841-2943). */
  function hurt(player, share) {
    const damage = Math.ceil(player.getHitpoints() * share);
    if (damage < 1) return;
    const hit = new HitDamage(damage, HitMask.RED).onApplied((taken) => {
      if (!(taken > 0)) return;
      if (player.getNpcTransformationId() >= 0) common.sound(player, MONKEY_FORM_HURT.sound, MONKEY_FORM_HURT.delay);
      else PlayerHitSounds.playOwnHurtSound(player);
    });
    player.getCombat().getHitQueue().addPendingDamage([hit]);
  }

  // ==========================================================================
  // The roof
  // ==========================================================================

  /** A ceiling over the tile: the plane above it is drawn, so nothing can fall through. */
  function sheltered(location) {
    if (location.getX() >= CAMP.minX && location.getY() >= CAMP.minY) return true;
    return RegionManager.blocked(new Location(location.getX(), location.getY(), 1), null) === true;
  }

  function rumble(player) {
    const sender = player.getPacketSender();
    for (const axis of SHAKE.axes) CameraShake.send(sender, "apeAtollRockfall", axis, roll(SHAKE.min, SHAKE.max), 0, 0);
    common.sound(player, ROOF.rumble);
    let struck = false;
    after(player, ROOF.fall, () => {
      const tile = player.getLocation().clone();
      struck = !sheltered(tile);
      if (!struck) return;
      sender.sendGlobalGraphic(new Graphic(ROOF.graphic), tile);
      common.sound(player, ROOF.crash);
    });
    after(player, ROOF.hit, () => { if (struck) hurt(player, ROOF.share); });
    after(player, ROOF.calm, () => sender.sendCameraReset());
  }

  // ==========================================================================
  // The floor
  // ==========================================================================

  function animate(player, object, animation) {
    player.getPacketSender().sendObjectAnimation(object, new Animation(animation));
  }

  function spring(player, object, trap) {
    animate(player, object, trap.animation);
    common.sound(player, trap.sound);
    if (trap.reset) after(player, trap.reset.ticks, () => animate(player, object, trap.reset.animation));
    if (trap.poison && !CombatFactory.poisonEntity(player, SPIKE_POISON, 1) && !player.isPoisoned()) {
      player.sendMessage("You are immune to the poison coating the spikes.");
    }
    after(player, 1, () => hurt(player, trap.share));
  }

  /** The traps under a tile. The indentations are two tiles long, so they are looked for a tile back too. */
  function trapsAt(location) {
    const here = MapObjects.getObjectsAt(location, null);
    const found = [];
    for (const object of here) {
      if (object.getId() === SPIKES) found.push([object, TRAPS.spikes]);
      if (object.getId() === INDENTATIONS) found.push([object, TRAPS.spears]);
      if (object.getId() === ROCK) {
        const jaws = MapObjects.getObjectsAt(location, null).find(isJaws) ?? nearbyJaws(location);
        if (jaws) found.push([jaws, TRAPS.rock]);
      }
    }
    for (const [dx, dy, odd] of [[-1, 0, false], [0, -1, true]]) {
      const behind = MapObjects.getObjectsAt(location.transform(dx, dy), null)
        .find((object) => object.getId() === INDENTATIONS && (object.getFace() % 2 === 1) === odd);
      if (behind) found.push([behind, TRAPS.spears]);
    }
    return found;
  }

  const isJaws = (object) => object.getId() === STALAGMITES;

  /** The stalagmites either side of the rock are one object, stored at its south-west tile. */
  function nearbyJaws(location) {
    for (const [dx, dy] of [[-1, 0], [0, -1]]) {
      const jaws = MapObjects.getObjectsAt(location.transform(dx, dy), null).find(isJaws);
      if (jaws) return jaws;
    }
    return null;
  }

  function tread(player, location) {
    const traps = trapsAt(location);
    if (traps.length === 0) return;
    player.forceChat("Ouch!");
    for (const [object, trap] of traps) spring(player, object, trap);
  }

  // ==========================================================================
  // Every tick someone is down there
  // ==========================================================================

  function tick() {
    for (const [player, state] of walkers) {
      if (player.isRegistered?.() === false || !below(player)) {
        walkers.delete(player);
        continue;
      }
      if (player.getHitpoints() <= 0) continue;
      const at = player.getLocation();
      if (!at.equals(state.tile)) {
        state.tile = at.clone();
        tread(player, at);
      }
      if (--state.roof > 0) continue;
      state.roof = roll(ROOF.min, ROOF.max);
      if (at.getX() < CAMP.minX || at.getY() < CAMP.minY) rumble(player);
    }
    running = walkers.size > 0;
    return running;
  }

  function enter({ player }) {
    walkers.set(player, { tile: player.getLocation().clone(), roof: roll(ROOF.min, ROOF.max) });
    if (running) return;
    running = true;
    common.everyTick(tick);
  }

  function leave({ player }) {
    if (walkers.delete(player)) player.getPacketSender().sendCameraReset();
  }

  api.onZoneEnter(TUNNEL, enter);
  api.onZoneExit(TUNNEL, leave);
  api.onPlayerLogout(({ player }) => walkers.delete(player));

  return { sheltered, trapsAt, rumble };
};

module.exports._test = { TUNNEL, CAMP, ROOF, TRAPS };
