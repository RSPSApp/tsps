"use strict";

/**
 * A mine where one spot at a time is the rock and the others are its idle loc (Ancient essence
 * crystals, Daeyalt essence): every `minTicks`-`maxTicks` the rock moves to a random other spot.
 * A miner at the spot it leaves is stopped by the Mining loop, which finds no rock there.
 * shortcut: the swap is a plain loc change with no sound or animation.
 */
/** `initial`: the spot the map already places the rock on (else one is chosen at startup). */
function createMovingRock({ spots, activeId, idleId, z, minTicks, maxTicks, initial = null }) {
  let core;
  let active = initial;
  let wait = 0;

  const locAt = (spot, locId) => core.MapObjects.get(locId, new core.Location(spot.x, spot.y, z), null);

  function swap(spot, fromId, toId) {
    const from = locAt(spot, fromId);
    if (!from) return false;
    core.MapObjects.remove(from);
    core.ObjectManager.deregister(from, false);
    core.ObjectManager.register(new core.GameObject(toId, from.getLocation().clone(), from.getType(), from.getFace(), null), true);
    return true;
  }

  const nextWait = (random = Math.random) => minTicks + Math.floor(random() * (maxTicks - minTicks + 1));

  /** Moves the rock to a random one of the other spots, or starts it at a random spot. */
  function move(random = Math.random) {
    const others = spots.filter((spot) => spot !== active);
    const target = others[Math.floor(random() * others.length)];
    if (!swap(target, idleId, activeId)) return false;
    if (active) swap(active, activeId, idleId);
    active = target;
    wait = nextWait(random);
    return true;
  }

  function tick() {
    // The map's regions may not be loaded yet at startup: try again next tick.
    if (!active || (--wait <= 0)) move();
  }

  function start() {
    if (initial) wait = nextWait();
    core.TaskManager.submit(new (class extends core.Task {
      constructor() {
        super(1);
      }
      execute() {
        tick();
      }
    })());
  }

  function attach(api) {
    core = api.core;
    api.onServerStartup(start);
  }

  return { attach, _test: { move, tick, SPOTS: spots, state: () => ({ active, wait }) } };
}

module.exports = { createMovingRock };
