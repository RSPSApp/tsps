"use strict";

// The clicks of Castle Wars' bots, made as the game's handlers take them. Live, a bot's script
// makes them as a player's client does (castle_wars script); the tests that drive the bots' tree
// directly make them here, with a bot's reach and walk as the server would do them.
// Run after `yarn build`.

const { PluginManager } = require("../../dist/plugins/PluginManager");

const core = PluginManager.getCoreApi();
const WHIP = 4151;
const FIGHTER_TORSO = 10551;

/** A stand-in for the script's kit: a weapon and a body, so the bot counts as geared. */
function gear(player) {
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(WHIP, 1));
  player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(FIGHTER_TORSO, 1));
}

function clickObject(player, order) {
  const object = core.MapObjects.get(order.id, new core.Location(order.x, order.y, order.z), null);
  if (!object) return;
  const emit = () => PluginManager.emitObjectInteraction({
    player, object, objectId: order.id, clickType: order.option,
    location: { x: order.x, y: order.y, z: order.z },
    sourceLocation: { x: player.getLocation().getX(), y: player.getLocation().getY(), z: player.getLocation().getZ() },
    handled: false,
  });
  const here = player.getLocation();
  const near = here.getZ() === order.z && Math.max(Math.abs(here.getX() - order.x), Math.abs(here.getY() - order.y)) <= 1;
  if (near) emit();
  else player.getMovementQueue().walkToObject(object, { execute: emit });
}

/** `bots` is the module under test (its _test.engine); `gameOf()` the game the clicks reach. */
function install(bots, gameOf = () => null) {
  bots._test.engine.order = (player, order) => {
    switch (order.do) {
      case "walk":
        if (order.halt) player.getCombat().reset();
        else core.PathFinder.calculateWalkRoute(player, order.x, order.y);
        break;
      case "attack":
        player.getCombat().attack(order.target);
        break;
      case "object":
        clickObject(player, order);
        break;
      case "gear":
        gear(player);
        break;
      case "use":
        gameOf()?.useBandageOn?.(player, order.on);
        break;
      case "item":
        gameOf()?.useBandageOn?.(player, player);
        break;
      default:
        throw new Error(`unexpected order ${JSON.stringify(order)}`);
    }
  };
}

module.exports = { install, gear };
