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
/** No time to heal with less than this until it must be elsewhere. */
const PRESSED_TICKS = 7;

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

/** Whether the tile it is on is no place to be within a few ticks. */
function pressed(me, bad) {
  if (bad) for (let ahead = 1; ahead <= PRESSED_TICKS; ahead += 1) if (bad(me.x, me.y, ahead) > 0) return true;
  return false;
}

const inReach = (map, foes, me, distance) => foes.filter(({ npc, body }) => {
  const tiles = Stand.gap(body, me.x, me.y);
  return !body.leave && npc.hitpoints >= WORTH_HITPOINTS && tiles > 0 && tiles <= distance && Stand.strikes(map, { ...body, uses: "ranged", range: distance, told: false }, me.x, me.y);
}).sort((a, b) => b.npc.hitpoints - a.npc.hitpoints);

/**
 * Whether to spare the last one standing: hurt, with only one left whose blows one prayer stops, it is worth more as something to heal
 * on than dead. `foes` as the siege has them; one that `raises` others or answers to the prayer is none to keep.
 */
function sparing(sdk, me, foes) {
  if (foes.length !== 1 || me.maxHitpoints - me.hitpoints < HURT) return false;
  const [{ npc, body }] = foes;
  return npc.hitpoints >= WORTH_HITPOINTS && !body.reads && !body.raises && !body.told && !body.still && toolOf(sdk) !== null;
}

/**
 * One tick of it: `held`, whether the healing weapon is in hand now, and `shot`, whether it fired. `loads`: the ticks until the next shot;
 * `bad`: what being on a tile so many ticks from now costs, as Stand.choose has it; `main`: the reach of the weapon it fights with, remembered here while the other is in hand.
 */
function siphon(sdk, visit, { map, foes, me, loads, tick, distance, bad = null }) {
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
    if (loads <= DRAW_TICKS && ready && !pressed(me, bad) && inReach(map, foes, me, tool.distance).length && Gear.equip(sdk, tool.id)) {
      visit.siphon = { main: weapon, distance, at: tick };
      return { shot: true, distance };
    }
    return { shot: false, distance };
  }
  // In hand without its having drawn it (a restart): nothing to go back to.
  if (!known) return { shot: false, distance };
  const [target] = inReach(map, foes, me, tool.distance);
  const fired = known.fired || energy < tool.special.drain;
  if (!fired && target && !pressed(me, bad) && tick - known.at <= HELD_TICKS) {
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

/**
 * While there is something to hit once each and as soon as can be (`quick`), the healing weapon does it if it shoots faster than the one it
 * fights with, which it takes in hand again after. Its reach and the ticks between two of its shots while it is in hand, else null.
 */
function hasten(sdk, visit, quick, distance) {
  const { data } = sdk;
  const weapon = Gear.weaponId(sdk);
  const known = visit.hastened;
  if (!quick) {
    if (known && weapon !== known.main) Gear.equip(sdk, known.main);
    else visit.hastened = null;
    return known && weapon !== known.main ? { distance: known.distance, every: known.every } : null;
  }
  const tool = toolOf(sdk);
  const speed = (id) => data.db.item(id)?.attackSpeed ?? Infinity;
  if (!known) {
    if (!tool || weapon === tool.id || speed(tool.id) >= speed(weapon)) return null;
    // Rapid takes a tick off.
    visit.hastened = { main: weapon, distance, every: speed(weapon) - 1 };
  }
  if (weapon !== tool.id) Gear.equip(sdk, tool.id);
  return { distance: tool.distance, every: speed(tool.id) - 1 };
}

module.exports = { hasten, siphon, sparing, toolOf };
