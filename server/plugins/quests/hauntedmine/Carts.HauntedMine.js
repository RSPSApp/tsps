"use strict";

/**
 * The Abandoned Mine's haunted mine carts (Wiki, Abandoned Mine: "Each cart moves along a
 * portion of the mine cart tracks ... If a cart bumps into the player, the player will be pushed
 * down the cart's route, periodically taking minor damage.").
 *
 * Routes and pauses are the recorded ones (rsprox 3062, 3063, 1846 (Leagues V) and the rev 243 run): each
 * cart rolls one tile a tick between its two ends and stands still at an end before turning
 * back. `home` is the cart's spawn tile in npc-spawns.json.
 */
const ROUTES = Object.freeze([
  { npc: "hauntedmine_cart1", home: [2727, 4509], far: [2727, 4491], pause: { home: 2, far: 2 } },
  { npc: "hauntedmine_cart2", home: [2697, 4498], far: [2711, 4498], pause: { home: 2, far: 2 } },
  { npc: "hauntedmine_cart3", home: [2715, 4516], far: [2715, 4530], pause: { home: 2, far: 2 } },
  // Recorded: this cart stands a tick longer at its home end (rsprox 3062, 13 turns).
  { npc: "hauntedmine_cart4", home: [2739, 4528], far: [2739, 4531], pause: { home: 3, far: 2 } },
]);
/** The carts' level, with a screen's width around the routes so a cart in view is a cart moving. */
const BOUNDS = Object.freeze({ minX: 2681, maxX: 2755, minY: 4475, maxY: 4547, plane: 0 });
/** Recorded exact move of a shoved player (ticks 714-731): client cycles 25 to 45. */
const SHOVE_CYCLES = Object.freeze({ startCycle: 25, endCycle: 45 });
const CART_HIT_SOUND = 1603; // cart_hit
/**
 * Recorded: 139 shoves, 116 with a hitsplat, of 0, 1 or 2, and no pattern to the others (the Wiki says only "periodically
 * taking minor damage"). Normal world 3062 adds 23/32 (139/171 pooled, 81.3%). Five in six is our estimate.
 */
const HIT_CHANCE = 5 / 6;
const MAX_HIT = 2;
/** How often a missing cart (a spawn reload, a world without the spawn) is looked for again. */
const RESCAN_TICKS = 50;

const { createShove } = require("./Shove.HauntedMine");

function createMineCarts(api) {
  const c = api.core;
  const shover = createShove(api);
  const carts = ROUTES.map((route) => {
    const id = c.CacheDefinitions.getNpcId(route.npc);
    if (!Number.isInteger(id)) throw new Error(`Haunted Mine carts: missing ${route.npc}`);
    return {
      id,
      route,
      dx: Math.sign(route.far[0] - route.home[0]),
      dy: Math.sign(route.far[1] - route.home[1]),
      length: Math.abs(route.far[0] - route.home[0]) + Math.abs(route.far[1] - route.home[1]),
      npc: null,
      /** Tiles from home, the way it is heading (1 towards `far`), ticks left standing still. */
      at: 0,
      heading: 1,
      wait: 0,
      movedAt: -1,
    };
  });
  let steppedAt = -1;
  let scannedAt = -Infinity;
  const now = () => c.World.getProcessCycle();

  function tileOf(cart, at = cart.at) {
    return new c.Location(cart.route.home[0] + cart.dx * at, cart.route.home[1] + cart.dy * at, BOUNDS.plane);
  }

  /** Binds each route to its world-spawned NPC, and puts the cart back on its route. */
  function findCarts() {
    if (carts.every((cart) => cart.npc?.isRegistered())) return;
    if (now() - scannedAt < RESCAN_TICKS) return;
    scannedAt = now();
    const missing = carts.filter((cart) => !cart.npc?.isRegistered());
    for (const cart of missing) cart.npc = null;
    for (const npc of c.World.getNpcs()) {
      if (!npc?.isRegistered?.() || npc.getOwner()) continue;
      const cart = missing.find((item) => !item.npc && item.id === npc.getId());
      if (!cart) continue;
      cart.npc = npc;
      cart.at = 0;
      cart.heading = 1;
      cart.wait = 0;
      npc.getMovementQueue().reset();
      npc.getMovementQueue().setBlockMovement(true);
      if (!npc.getLocation().equals(tileOf(cart))) npc.moveTo(tileOf(cart));
    }
  }

  /** One tick of every cart, run once a world cycle by the first player processed on the level. */
  function stepCarts() {
    if (steppedAt === now()) return;
    steppedAt = now();
    findCarts();
    for (const cart of carts) {
      if (!cart.npc?.isRegistered()) continue;
      if (cart.wait > 0) {
        cart.wait--;
        continue;
      }
      const next = tileOf(cart, cart.at + cart.heading);
      if (area.getPlayers().some((player) => player.isTeleportingReturn() && next.equals(player.getLocation()))) continue;
      cart.at += cart.heading;
      cart.movedAt = now();
      // Recorded as walk steps; a teleport without the jump flag walks the same tile on clients.
      cart.npc.teleportInView(next);
      const end = cart.at === cart.length ? "far" : cart.at === 0 ? "home" : null;
      if (end) {
        cart.wait = cart.route.pause[end];
        cart.heading = -cart.heading;
      }
    }
  }

  const alive = (player) => player.isRegistered() && player.getHitpoints() > 0 && !player.isDyingReturn?.();

  /** The cart that rolled onto the player's tile this tick, if any. */
  function cartOnto(player) {
    const at = player.getLocation();
    return carts.find((cart) => cart.movedAt === now() && cart.npc?.isRegistered() && cart.npc.getLocation().equals(at));
  }

  function tick(player) {
    stepCarts();
    const cart = alive(player) && !player.isTeleportingReturn() ? cartOnto(player) : null;
    if (!cart) {
      // The cart stopped, or the player was taken off the track some other way.
      shover.release(player);
      return;
    }
    // A cart that just reached an end has already turned: it pushed the way it came.
    const turned = cart.wait > 0;
    const travel = turned ? -cart.heading : cart.heading;
    shover.shove(player, cart.dx * travel, cart.dy * travel, { ...SHOVE_CYCLES, again: !turned });
    if (Math.random() >= HIT_CHANCE) return;
    const damage = Math.floor(Math.random() * (MAX_HIT + 1));
    player.getCombat().getHitQueue().addPendingDamage([
      new c.HitDamage(damage, damage ? c.HitMask.RED : c.HitMask.BLUE),
    ]);
    player.getPacketSender().sendSoundEffect(CART_HIT_SOUND);
  }

  class CartLevel extends c.Area {
    constructor() {
      super([new c.Boundary(BOUNDS.minX, BOUNDS.maxX, BOUNDS.minY, BOUNDS.maxY, BOUNDS.plane)]);
    }

    process(actor) {
      if (actor.isPlayer()) tick(actor.getAsPlayer());
    }

    postLeave(actor) {
      if (actor.isPlayer()) shover.release(actor.getAsPlayer());
    }
  }

  const area = new CartLevel();
  api.registerArea(area);
  return { area, carts, tick, tileOf };
}

module.exports = { createMineCarts, ROUTES, BOUNDS };
