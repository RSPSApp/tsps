"use strict";

// One tick of shooting several enemies from where the look-ahead (Stand.BotScripts) says the least of what they do gets past one prayer:
// the Fortis Colosseum's waves and the Inferno's. Who they are and when each strikes is the caller's to say.

const { hasten, siphon, sparing, toolOf } = require("./Siphon.BotScripts");
const Stand = require("./Stand.BotScripts");

/** Without a shot for this long it grows impatient: each tick more a shot is worth this much more, and it looks for a place this much further off. */
const PATIENCE_TICKS = 12;
const IMPATIENCE = 0.5;
const FURTHER_TILES = 12;
const STEP_TICKS = 2;

const inShotOf = (map, foes, me, distance) => foes.filter(({ body }) => {
  const tiles = Stand.gap(body, me.x, me.y);
  return !body.leave && tiles > 0 && tiles <= distance && Stand.strikes(map, { ...body, uses: "ranged", range: distance, told: false }, me.x, me.y);
}).sort((a, b) => a.body.order - b.body.order || a.body.hitpoints - b.body.hitpoints);

/** Auto Retaliate off: it walks a player who only stands behind something out to whoever shoots at it. */
function standFirm({ client: { read, write } }, state) {
  if (!read.autoRetaliate(read.self())) return;
  write.setAutoRetaliate(false);
  state.retaliates = true;
}

/** Outside, Auto Retaliate as it was. */
function atEase({ client: { write } }, state) {
  if (!state.retaliates) return;
  write.setAutoRetaliate(true);
  state.retaliates = false;
}

/**
 * Prays, then shoots or walks. `foes`: `{ npc, body }`, the body as Stand.choose takes it; `coming`: bodies without an NPC yet;
 * `style`: what to pray against; `own` and `distance`: the player's weapon's; `worth`, `every`, `shot`, `share`, `bad`, `covers` and `within` as Stand.choose has them.
 */
function siege({ sdk, state }, skill, fight, me, tick, { map, foes, coming = [], style, own, distance: reach, worth, within = Stand.WITHIN_TILES, quick = false, ...how }) {
  const { read, write, queries } = sdk.client;
  const { visit } = state;
  standFirm(sdk, state);
  const loads = queries.attackDelay(read.self());
  // Whom it has shot at: it shows on the shooter's own weapon first.
  visit.fired ??= new Map();
  if (loads > (visit.loaded ?? 0) && visit.aimedAt != null) visit.fired.set(visit.aimedAt, tick);
  visit.loaded = loads;
  const fast = hasten(sdk, visit, quick, reach);
  // What heals it goes between two shots, and is no reason to stand elsewhere.
  const { shot: healing, distance: main } = fast ? { shot: false, distance: fast.distance } : siphon(sdk, visit, { map, foes, me, loads, tick, distance: reach, bad: how.bad });
  // The last one is kept to heal on, from where that weapon reaches it.
  const spares = !coming.length && sparing(sdk, me, foes);
  const distance = spares ? toolOf(sdk).distance : main;
  // A shot at one who is healed again gets it nowhere; with all of them better left alone it does not wait for one.
  if (visit.shotAt == null || spares || foes.every(({ body }) => body.leave) || (loads > 0 && !visit.healed)) visit.shotAt = tick;
  const idle = Math.max(0, tick - visit.shotAt - PATIENCE_TICKS);
  const held = visit.stand && (visit.stand.x !== me.x || visit.stand.y !== me.y) ? visit.stand : null;
  visit.stand = Stand.choose(map, me, [...foes.map(({ body }) => body), ...coming], {
    ...how, ...(fast ? { every: fast.every } : {}), reach: distance, waits: loads, held, worth: worth + idle * IMPATIENCE, within: within + (idle ? FURTHER_TILES : 0),
  });
  const [target] = spares ? [] : inShotOf(map, foes, me, distance);
  // One who flicks has the prayer for its own shots on only as one goes out.
  fight.pray(sdk, state, { style, fighting: !skill.flicks || (loads <= 1 && !!target) }, own, skill);
  if (healing) {
    visit.attackedAt = -Infinity;
    return;
  }
  // A shot that is ready goes out first; it walks while the next one loads.
  if (visit.stand && (visit.stand.now || !(target && loads <= 0))) {
    if (visit.walkedTo?.x !== visit.stand.x || visit.walkedTo?.y !== visit.stand.y || fight.clickDue(visit, "stand", tick, STEP_TICKS)) write.walk(visit.stand.x, visit.stand.y, true);
    visit.walkedTo = visit.stand;
    visit.attackedAt = -Infinity;
    return;
  }
  visit.walkedTo = null;
  if (!target) {
    // Once clicked it goes on shooting by itself: at one to be left alone it has to be stopped.
    if (foes.some(({ npc, body }) => body.leave && npc.index === me.targetIndex)) write.walk(me.x, me.y, true);
    return;
  }
  visit.healed = target.body.healed;
  visit.aimedAt = target.npc.index;
  if (fight.attackDue(sdk, visit, me, target.npc, tick)) write.interactNpc(target.npc.index, "Attack");
}

/** Forgets where it stood and what it waited for: the wave is over. */
function rest(visit) {
  visit.stand = null;
  visit.shotAt = null;
}

module.exports = { siege, rest, standFirm, atEase };
