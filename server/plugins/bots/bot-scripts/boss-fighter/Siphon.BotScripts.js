"use strict";

// A carried weapon whose special heals the one who deals it (the toxic blowpipe's Toxic Siphon): drawn between two shots of the main
// weapon when the player is hurt and the bar has enough, fired once at what is in its reach, and put away again.

const Gear = require("../pvp-fighter/Gear.BotScripts");
const Stand = require("./Stand.BotScripts");

/** Hurt by this much a special heals nothing in vain; with the bar full, less will do, for the bar fills no further. */
const HURT = 20;
const HURT_FULL = 8;
const FULL_BAR = 100;
/** What has less than this left dies of less than the special could do. */
const WORTH_HITPOINTS = 30;
/** Drawn this many ticks before the next shot: one for the weapon to be in hand, and its bar on screen. */
const DRAW_TICKS = 1;
/** Held longer than this without a shot, it goes back for the main weapon. */
const HELD_TICKS = 4;

/** The healing weapon it carries or holds, `{ id, special, distance }`, or null. */
function toolOf(sdk) {
  const { data } = sdk;
  const ids = [Gear.weaponId(sdk), ...sdk.client.read.getInventory().map(({ id }) => id)];
  for (const id of ids) {
    const special = id > 0 ? data.server.special(id) : null;
    if (special?.healRatio > 0) return { id, special, distance: data.db.item(id)?.ranged?.distance ?? 1 };
  }
  return null;
}

const inReach = (map, foes, me, distance) => foes.filter(({ npc, body }) => {
  const tiles = Stand.gap(body, me.x, me.y);
  return !body.leave && npc.hitpoints >= WORTH_HITPOINTS && tiles > 0 && tiles <= distance && Stand.strikes(map, { ...body, uses: "ranged", range: distance, told: false }, me.x, me.y);
}).sort((a, b) => b.npc.hitpoints - a.npc.hitpoints);

/**
 * One tick of it: `held`, whether the healing weapon is in hand now, and `shot`, whether it fired. `loads`: the ticks until the next shot;
 * `main`: the reach of the weapon it fights with, remembered here while the other is in hand.
 */
function siphon(sdk, visit, { map, foes, me, loads, tick, distance }) {
  const { read, write } = sdk.client;
  const tool = toolOf(sdk);
  if (!tool) return { shot: false, distance };
  const known = visit.siphon;
  const weapon = Gear.weaponId(sdk);
  const energy = read.specialEnergy(read.self());
  const hurt = me.maxHitpoints - me.hitpoints;
  if (weapon !== tool.id) {
    visit.siphon = null;
    const ready = energy >= tool.special.drain && hurt >= (energy >= FULL_BAR ? HURT_FULL : HURT);
    if (loads <= DRAW_TICKS && ready && inReach(map, foes, me, tool.distance).length && Gear.equip(sdk, tool.id)) {
      visit.siphon = { main: weapon, distance, at: tick };
      return { shot: true, distance };
    }
    return { shot: false, distance };
  }
  // In hand without its having drawn it (a restart): nothing to go back to.
  if (!known) return { shot: false, distance };
  const [target] = inReach(map, foes, me, tool.distance);
  const fired = known.fired || energy < tool.special.drain;
  if (!fired && target && tick - known.at <= HELD_TICKS) {
    if (!read.specialActive(read.self())) write.specialAttack();
    write.interactNpc(target.npc.index, "Attack");
    // The bar goes down as it fires.
    return { shot: true, distance: known.distance };
  }
  if (read.specialActive(read.self())) write.specialAttack();
  Gear.equip(sdk, known.main);
  visit.attackedAt = -Infinity;
  return { shot: false, distance: known.distance };
}

module.exports = { siphon };
