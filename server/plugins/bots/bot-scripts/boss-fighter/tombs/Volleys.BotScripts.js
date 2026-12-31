"use strict";

/** A prayer has to be clicked so many ticks before what it is to stop lands. */
const CLICK_LAG = 2;

/** The style of the volley that lands next (`room.volleys`: by projectile, and the ticks each is in the air), or of the last one. */
function style({ room: { volleys }, known, projectiles, tick }) {
  const flying = projectiles.filter(({ id }) => volleys.styles[id]).sort((a, b) => a.tick - b.tick);
  const next = flying.find((one) => one.tick + volleys.lands - CLICK_LAG >= tick);
  if (next) known.volley = volleys.styles[next.id];
  return known.volley ?? "magic";
}

module.exports = { CLICK_LAG, style };
