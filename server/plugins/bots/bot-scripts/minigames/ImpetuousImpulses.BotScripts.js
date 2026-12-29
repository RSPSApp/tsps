"use strict";

// Impetuous Impulses, played as a player plays it: it hunts the implings of Puro-Puro with a net and jars, pushing through the wheat where that
// is shorter, trades what it caught with Elnock for his magic net and repellent and for more jars, and banks the rest in Zanaris. The maze, the
// implings and the offers are `sdk.data`'s (bossFight("Impetuous Impulses")).

const { apart, inBox, nearest, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Impetuous Impulses";
const TRAVEL_TICKS = 3000;
const ENTER_TICKS = 25;
const EXIT_TICKS = 15;
const TRADE_TICKS = 20;
const PUSH_TICKS = 14;
/** A push through the wheat takes about as long as running so many tiles. */
const PUSH_COST = 14;
/** An impling worth a tier more may be so many tiles farther; the one it is after keeps this much of a lead. */
const TIER_TILES = 5;
const KEEP_TILES = 8;
/** Ticks without a step before it clicks again. */
const IDLE_TICKS = 2;
const PACK_SLOTS = 28;
/** It goes to Elnock with no empty jar left; with fewer than so many after trading, it gives him its commonest for more. */
const JARS_WANTED = 6;
/** Slots a trade for jars needs beyond the one it frees. */
const JAR_ROOM = 2;
/** Empty jars it sets out with. */
const JARS_TAKEN = 10;

const key = (x, y) => `${x},${y}`;
const held = (sdk, name) => sdk.client.read.getInventory({ notes: false }).filter((item) => item.name === name).reduce((sum, { count }) => sum + count, 0);
const owns = (sdk, name) => [...sdk.client.read.getInventory({ notes: false }), ...sdk.client.read.getEquipment()].some((item) => item.name === name);

/** What it should have in hand and has in its pack: the staff on the way to Zanaris, its net there. */
function handful(sdk, { zanaris, maze, net }) {
  const { read } = sdk.client;
  const me = read.getPlayer();
  const there = inBox(me, zanaris.box) || inBox(me, maze);
  const wanted = there ? [net.magic, net.plain] : zanaris.staffs;
  if (read.getEquipment().some(({ name }) => wanted.includes(name))) return null;
  return read.getInventory({ notes: false }).find(({ name }) => wanted.includes(name)) ?? null;
}

/** The maze as steps: where a walk goes from each tile, and the wheat one can push through. */
function chart(sdk, { maze, wheat }) {
  const { read, queries } = sdk.client;
  const steps = queries.walkMap(maze);
  const stalks = new Map(read.getNearbyLocs({ radius: SCENE }).filter(({ name, options }) => name === wheat.object && options.includes(wheat.option)).map((loc) => [key(loc.x, loc.y), loc]));
  return { steps, stalks };
}

/** From here to everywhere: tiles walked, with a push for each stalk crossed. By tile: `{ cost, from, push }`. */
function reach({ steps, stalks }, me) {
  const found = new Map([[key(me.x, me.y), { cost: 0, from: null, push: null, x: me.x, y: me.y }]]);
  const rings = [[key(me.x, me.y)]];
  for (let cost = 0; cost < rings.length; cost++) {
    for (const at of rings[cost] ?? []) {
      const here = found.get(at);
      if (here.cost !== cost) continue;
      const go = (x, y, more, push) => {
        const to = key(x, y);
        if ((found.get(to)?.cost ?? Infinity) <= cost + more) return;
        found.set(to, { cost: cost + more, from: at, push, x, y });
        (rings[cost + more] ??= []).push(to);
      };
      for (const { x, y } of steps[at] ?? []) go(x, y, 1, null);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const stalk = stalks.get(key(here.x + dx, here.y + dy));
        if (stalk && steps[key(here.x + 2 * dx, here.y + 2 * dy)]) go(here.x + 2 * dx, here.y + 2 * dy, PUSH_COST, stalk);
      }
    }
  }
  return found;
}

/** The cheapest tile from which something there is in reach. */
function beside(found, { x, y }) {
  let best = null;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const tile = found.get(key(x + dx, y + dy));
    if (tile && (!best || tile.cost < best.cost)) best = tile;
  }
  return best;
}

/** The first stalk on the way to a tile, with the tile to push it from; null when the way is open. */
function firstPush(found, tile) {
  let push = null;
  for (let at = tile; at?.from; at = found.get(at.from)) if (at.push) push = { stalk: at.push, from: found.get(at.from), to: at };
  return push;
}

/** One move towards a tile of the maze: through the first stalk in the way, else `arrive()`. */
async function towards(sdk, state, found, tile, arrive) {
  const { read, write, actions } = sdk.client;
  const me = read.getPlayer();
  const push = firstPush(found, tile);
  if (!push) return arrive();
  if (apart(me, push.from) > 0) {
    write.walk(push.from.x, push.from.y);
    await actions.waitForTicks(1);
    return undefined;
  }
  write.interactLoc(push.stalk.x, push.stalk.y, push.stalk.id, state.facts.wheat.option);
  await actions.waitForCondition(() => { const now = read.getPlayer(); return apart(now, push.to) === 0 && !now.movementBlocked; }, PUSH_TICKS).catch(() => null);
  return undefined;
}

/** What it would take of an offer: the pay it holds all of; null when it cannot pay. */
function payable(sdk, { implings }, { pay }) {
  if (pay) return pay.every(({ item, amount }) => held(sdk, item) >= amount) ? pay : null;
  const common = implings.find(({ jar }) => held(sdk, jar) > 0);
  return common ? [{ item: common.jar, amount: 1 }] : null;
}

/** The offer it would take now: what it does not have yet and wants, then jars while it is short of them. */
function wantedOffer(sdk, facts) {
  const tools = facts.exchange.list.filter(({ pay, give }) => pay && !owns(sdk, give.item) && payable(sdk, facts, { pay }));
  if (tools.length) return tools[0];
  const jars = facts.exchange.list.find(({ give }) => give.item === facts.jar);
  const room = PACK_SLOTS - sdk.client.read.getInventory().length;
  return held(sdk, facts.jar) < JARS_WANTED && room >= JAR_ROOM && payable(sdk, facts, jars) ? jars : null;
}

const impetuousImpulses = {
  id: "impetuous_impulses",
  name: "Impetuous Impulses",
  description: "Catches implings in Puro-Puro, trades them with Elnock for his tools and more jars, and banks the rest in Zanaris.",
  members: true,
  params: {
    trips: { type: "number", label: "Trips to the bank (0 = forever)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), chart: null, prey: null, trips: 0, restocked: false, lastTile: null, still: 0, trading: false });
  },
  tasks: [
    {
      name: "take it in hand",
      when: ({ sdk, state }) => handful(sdk, state.facts) !== null,
      async run({ sdk, state }) {
        sdk.client.write.useItem(handful(sdk, state.facts).slot, 1);
        await sdk.client.actions.waitForCondition(() => handful(sdk, state.facts) === null, 3).catch(() => null);
      },
    },
    {
      name: "put the better net on",
      when: ({ sdk, state }) => held(sdk, state.facts.net.magic) > 0 && !sdk.client.read.getEquipment().some(({ name }) => name === state.facts.net.magic),
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        write.useItem(read.getInventory({ notes: false }).find(({ name }) => name === state.facts.net.magic).slot, 1);
        await actions.waitForTicks(2);
      },
    },
    {
      name: "trade with Elnock",
      when: ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.maze) && (state.trading || held(sdk, state.facts.jar) === 0) && wantedOffer(sdk, state.facts) !== null,
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { trader, exchange } = state.facts;
        state.trading = true;
        state.chart ??= chart(sdk, state.facts);
        const me = read.getPlayer();
        if (me.movementBlocked) return void await actions.waitForTicks(1);
        const [x, y] = trader.tile;
        const open = () => read.isInterfaceOpen(exchange.group);
        if (!open()) {
          const found = reach(state.chart, me);
          const tile = beside(found, { x, y });
          if (!tile) throw new Error(`No way to ${trader.npc}`);
          await towards(sdk, state, found, tile, async () => {
            const npc = read.getNearbyNpcs({ radius: SCENE }).find(({ name }) => name === trader.npc);
            if (npc) write.interactNpc(npc.index, trader.option);
            else write.walk(tile.x, tile.y);
            await actions.waitForCondition(open, TRADE_TICKS).catch(() => null);
          });
          return undefined;
        }
        const offer = wantedOffer(sdk, state.facts);
        const before = held(sdk, offer.give.item);
        write.clickComponentWithOption(exchange.offers, 1, offer.slot);
        await actions.waitForCondition(() => read.getVarbit(exchange.chosenVarbit) > 0, 3).catch(() => null);
        write.clickComponentWithOption(exchange.confirm, 1, exchange.confirmSlot);
        await actions.waitForCondition(() => held(sdk, offer.give.item) > before, 4).catch(() => null);
        if (held(sdk, offer.give.item) > before) log(`Traded for ${offer.give.amount} ${offer.give.item.toLowerCase()}`);
        await actions.dismissBlockingUI();
        state.trading = wantedOffer(sdk, state.facts) !== null;
        return undefined;
      },
    },
    {
      name: "take the catch out",
      when: ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.maze) && held(sdk, state.facts.jar) === 0,
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { wayOut, maze } = state.facts;
        state.chart ??= chart(sdk, state.facts);
        const me = read.getPlayer();
        if (me.movementBlocked) return void await actions.waitForTicks(1);
        const portal = nearest(me, read.getNearbyLocs({ radius: SCENE }).filter(({ name, options }) => name === wayOut.object && options.includes(wayOut.option)));
        const found = reach(state.chart, me);
        const tile = portal && beside(found, portal);
        if (!tile) throw new Error("No way to the portal");
        await towards(sdk, state, found, tile, async () => {
          write.interactLoc(portal.x, portal.y, portal.id, wayOut.option);
          await actions.waitForCondition(() => !inBox(read.getPlayer(), maze), EXIT_TICKS).catch(() => null);
        });
        return undefined;
      },
    },
    {
      name: "hunt",
      when: ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.maze),
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { facts } = state;
        state.chart ??= chart(sdk, facts);
        const me = read.getPlayer();
        if (me.movementBlocked) return void await actions.waitForTicks(1);
        const { level } = read.getSkill("hunter");
        const found = reach(state.chart, me);
        const tier = (npc) => facts.implings.findIndex((impling) => impling.name === npc.name && impling.level <= level);
        const prey = read.getNearbyNpcs({ radius: SCENE }).filter((npc) => npc.options.includes(facts.catch) && tier(npc) >= 0)
          .map((npc) => ({ npc, tile: beside(found, npc) })).filter(({ tile }) => tile)
          .map((one) => ({ ...one, score: one.tile.cost - TIER_TILES * tier(one.npc) - (one.npc.index === state.prey ? KEEP_TILES : 0) }))
          .sort((a, b) => a.score - b.score)[0];
        const here = key(me.x, me.y);
        state.still = here === state.lastTile ? state.still + 1 : 0;
        state.lastTile = here;
        if (!prey) return void await actions.waitForTicks(1);
        await towards(sdk, state, found, prey.tile, async () => {
          // It flies on: the click follows it, until that comes to nothing.
          if (state.prey !== prey.npc.index || state.still >= IDLE_TICKS) {
            write.interactNpc(prey.npc.index, facts.catch);
            state.still = 0;
          }
          state.prey = prey.npc.index;
          await actions.waitForTicks(1);
        });
        return undefined;
      },
    },
    {
      name: "put the catch away",
      when: ({ sdk, state }) => !state.restocked && (held(sdk, state.facts.jar) === 0 || state.facts.implings.some(({ jar }) => held(sdk, jar) > 0)),
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { bank, implings, jar } = state.facts;
        const catches = implings.map((one) => ({ name: one.jar, amount: held(sdk, one.jar) })).filter(({ amount }) => amount > 0);
        const walked = await actions.walkTo(bank.x, bank.y, 3, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        for (const { name } of catches) await actions.depositItem(name, -1);
        const stored = read.getBankItems().find(({ name }) => name === jar)?.count ?? 0;
        const wanted = Math.min(stored, JARS_TAKEN - held(sdk, jar));
        if (wanted > 0) await actions.withdrawItem(jar, wanted);
        await actions.closeBank();
        state.restocked = true;
        if (!catches.length) return;
        state.trips++;
        log(`Trip ${state.trips}: banked ${catches.map(({ name, amount }) => `${amount} ${name.toLowerCase()}`).join(", ")}`);
      },
    },
    {
      name: "enough",
      when: ({ sdk, state, params }) => (params.trips > 0 && state.trips >= params.trips) || held(sdk, state.facts.jar) === 0,
      run({ sdk, state, log }) {
        if (held(sdk, state.facts.jar) === 0) log("It has no jars left");
        return "stop";
      },
    },
    {
      name: "to Puro-Puro",
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { circle, level, maze, net } = state.facts;
        if (read.getSkill("hunter").level < level) {
          log(`Puro-Puro asks for ${level} hunter`);
          return "stop";
        }
        if (!owns(sdk, net.plain) && !owns(sdk, net.magic)) {
          log("It has no net to catch implings with");
          return "stop";
        }
        const { zanaris } = state.facts;
        if (!inBox(read.getPlayer(), zanaris.box) && !zanaris.staffs.some((name) => owns(sdk, name))) {
          log("It has no staff to go to Zanaris with");
          return "stop";
        }
        const [x, y, z] = circle.beside;
        const walked = await actions.walkTo(x, y, 1, { z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the crop circle: ${walked.message}`);
        if (handful(sdk, state.facts)) return undefined;
        const loc = read.findNearbyLoc(circle.object, { radius: SCENE, option: circle.option });
        if (!loc) throw new Error("No crop circle in sight");
        write.interactLoc(loc.x, loc.y, loc.id, circle.option);
        await actions.waitForCondition(() => inBox(read.getPlayer(), maze), ENTER_TICKS).catch(() => null);
        Object.assign(state, { restocked: false, trading: false, prey: null });
        return undefined;
      },
    },
  ],
};

module.exports = { impetuousImpulses };
