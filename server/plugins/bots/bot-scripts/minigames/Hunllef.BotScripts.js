"use strict";

// The fight with the Hunllef, a tick at a time, from what is on screen: which way it turned says what to pray against, the prayer over its
// head which weapon to hold, and the floor and the tornadoes where to stand. What each of those looks like is `sdk.data`'s
// (bossFight("The Gauntlet")).

const Prayers = require("../pvp-fighter/Prayers.BotScripts");

/** Tiles it runs in a tick, and how many ticks of running it looks ahead. */
const STRIDE = 2;
const AHEAD = 4;
/** It eats below this, or below the other with a spare moment. */
const EAT_AT = 45;
const SNACK_AT = 70;
const DRINK_AT = 25;
/** A shot is worth this much of what standing still for it costs. */
const STAND_FOR = 15;
/** What standing somewhere costs. */
const COST = { hurts: 40, tornado: 30, close: 8, under: 60, warned: 6, corner: 1, far: 0.5, step: 0.2 };

const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
/** Tiles between a tile and a body of that size with its south-west corner there: 0 is under it. */
const gap = (tile, body, size) => Math.max(0, body.x - tile.x, tile.x - (body.x + size - 1), body.y - tile.y, tile.y - (body.y + size - 1));
const key = ({ x, y }) => `${x},${y}`;

/** What it keeps through one fight: the style to pray against, and since when the floor warns. */
const newFight = (facts) => ({ style: facts.opens, turnedAt: -1, warnedAt: null, readyAt: -Infinity, clickedAt: -Infinity, ateAt: -Infinity });

function pray({ sdk, state }, against, own) {
  const P = sdk.data.server.prayers;
  const me = sdk.client.read.self();
  const canUse = (id) => Prayers.isOn(sdk, state, id) || sdk.client.queries.canPray(me, id);
  const own_ = { melee: [P.PIETY, P.CHIVALRY, P.ULTIMATE_STRENGTH], ranged: [P.RIGOUR, P.EAGLE_EYE], magic: [P.AUGURY, P.MYSTIC_MIGHT] }[own] ?? [];
  const wanted = [sdk.data.server.protectingPrayer(against), own_.find(canUse)].filter((id) => Number.isInteger(id) && canUse(id));
  for (const id of Prayers.managed(sdk)) if (!wanted.includes(id)) Prayers.set(sdk, state, id, false);
  // One that was put out by its orb goes straight back on.
  state.prayerRefusals = {};
  for (const id of wanted) Prayers.set(sdk, state, id, true);
}

/** Where the tornadoes will be when the player has run for so many ticks: each comes a step a tick to where the player was. */
const chase = (tornado, to) => ({ x: tornado.x + Math.sign(to.x - tornado.x), y: tornado.y + Math.sign(to.y - tornado.y) });

/**
 * The tile to run to this tick (its own to stand), looking a few ticks ahead: every way it can go, with the tornadoes after it and the
 * floor turning. `floor` answers what a tile is in so many ticks.
 */
function bestStep({ me, tornadoes, boss, size, inside, floor }) {
  let ways = [{ at: me, first: null, cost: 0, tornadoes }];
  for (let ahead = 1; ahead <= AHEAD; ahead++) {
    const next = new Map();
    for (const way of ways) {
      // They step to where the player stood, then the player goes.
      const moved = way.tornadoes.map((tornado) => chase(tornado, way.at));
      for (let dx = -STRIDE; dx <= STRIDE; dx++) {
        for (let dy = -STRIDE; dy <= STRIDE; dy++) {
          const at = { x: way.at.x + dx, y: way.at.y + dy };
          if (!inside(at)) continue;
          const reach = gap(at, boss, size);
          let cost = way.cost + (dx || dy ? COST.step : 0) + (reach === 0 ? COST.under : Math.max(0, reach - 4) * COST.far);
          const look = floor(at, ahead);
          if (look) cost += look === "hurts" ? COST.hurts : COST.warned;
          for (const tornado of moved) {
            const away = apart(at, tornado);
            if (away === 0) cost += COST.tornado;
            else if (away <= 2) cost += COST.close / away;
          }
          const first = way.first ?? at;
          const id = `${key(at)},${apart(first, me) === 0}`;
          const known = next.get(id);
          if (!known || known.cost > cost) next.set(id, { at, first, cost, tornadoes: moved });
        }
      }
    }
    ways = [...next.values()];
  }
  const best = (list) => list.reduce((least, way) => (way.cost < least.cost ? way : least), { cost: Infinity, first: me });
  const { first, cost } = best(ways);
  return { first, cost, stay: best(ways.filter((way) => apart(way.first, me) === 0)).cost };
}

/** Fights for one tick. `arena` is the floor's south-west tile. */
function fightTurn(ctx, fight, { facts, mode, arena }) {
  const { sdk } = ctx;
  const { read, write } = sdk.client;
  const { boss: shows, items } = mode;
  const tick = read.tick();
  const me = read.getPlayer();
  const npcs = read.getNearbyNpcs({ radius: facts.floor.size + 4 });
  const boss = npcs.find((npc) => shows.protects[npc.id] ?? shows.protects[npc.shownId]);
  if (!boss) return;
  // It turns after every fourth attack, to the style of the next four.
  const turn = facts.turns[boss.animation];
  if (turn && boss.animationTick > fight.turnedAt) Object.assign(fight, { style: turn, turnedAt: boss.animationTick });

  const guarded = shows.protects[boss.shownId] ?? shows.protects[boss.id];
  const pack = read.getInventory();
  const worn = read.getEquipment();
  const weapons = Object.entries(facts.weapons).flatMap(([kind, weapon]) => {
    const tier = Math.max(...items[kind].map((id, index) => (pack.some((item) => item.id === id) || worn.some((item) => item.id === id) ? index : -1)));
    return tier < 0 ? [] : [{ ...weapon, id: items[kind][tier], tier, inHand: worn.some((item) => item.id === items[kind][tier]) }];
  });
  // One it does not guard against; the one in hand if it will do.
  const [weapon] = weapons.sort((a, b) => (a.style === guarded) - (b.style === guarded) || b.tier - a.tier || b.inHand - a.inHand);
  pray(ctx, fight.style, weapon?.style);
  if (weapon && !weapon.inHand) write.useItem(pack.find((item) => item.id === weapon.id).slot, "Wield");

  // Eating costs an attack, so it is done before one is due or in need.
  if (tick - fight.ateAt >= 3) {
    const food = pack.find(({ id }) => id === items.paddlefish || id === items.comboFish);
    if (food && (me.hitpoints < EAT_AT || (me.hitpoints < SNACK_AT && !worn.length))) {
      write.useItem(food.slot, 1);
      fight.ateAt = tick;
    }
    const potion = pack.find(({ name }) => /^Egniol potion/.test(name));
    if (potion && me.prayerPoints < DRINK_AT) write.useItem(potion.slot, 1);
  }

  const { size, body } = facts.floor;
  const inside = ({ x, y }) => x >= arena.x && y >= arena.y && x < arena.x + size && y < arena.y + size;
  const looks = new Map();
  for (const loc of read.getNearbyLocs({ radius: size + 2 })) if (loc.id === shows.warns || loc.id === shows.hurts) looks.set(key(loc), loc.id === shows.hurts ? "hurts" : "warns");
  const warning = [...looks.values()].includes("warns");
  if (!warning) fight.warnedAt = null;
  else fight.warnedAt ??= tick;
  const third = boss.hitpoints / boss.maxHitpoints;
  const lasts = shows.warnTicks[third > 2 / 3 ? 0 : third > 1 / 3 ? 1 : 2];
  // A tile that warns hurts from the tick after it has turned.
  const floor = (tile, ahead) => {
    const look = looks.get(key(tile));
    return look === "warns" && tick + ahead - fight.warnedAt >= lasts ? "hurts" : look;
  };
  const tornadoes = npcs.filter(({ id }) => id === shows.tornado).map(({ x, y }) => ({ x, y }));
  const plan = bestStep({ me, tornadoes, boss, size: body, inside, floor });
  const reach = gap(me, boss, body);
  // With its weapon ready it stands for the shot, unless that is what hurts.
  const shoots = weapon && reach > 0 && reach <= weapon.reach && tick >= fight.readyAt && plan.stay - plan.cost < STAND_FOR;
  if (apart(plan.first, me) > 0 && !shoots) {
    write.walk(plan.first.x, plan.first.y, true);
    fight.walked = true;
    return;
  }
  if (!shoots || !(fight.walked || me.targetIndex !== boss.index || tick - fight.clickedAt >= weapon.speed)) return;
  write.interactNpc(boss.index, "Attack");
  Object.assign(fight, { clickedAt: tick, walked: false, readyAt: tick + weapon.speed });
}

module.exports = { newFight, fightTurn, bestStep };
