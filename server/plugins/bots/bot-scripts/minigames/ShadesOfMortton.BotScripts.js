"use strict";

// Shades of Mort'ton, played as a player plays it: it slays the shades of the streets for their remains, burns those on the pyres with the logs
// it brought, opens the catacombs' chests with the keys that leaves, and banks and restocks for the next round. The shades, pyres and chests are
// `sdk.data`'s (bossFight("Shades of Mort'ton")).

const { apart, inBox, nearest, SCENE } = require("./Rounds.BotScripts");
const Supplies = require("../boss-fighter/Supplies.BotScripts");

const ACTIVITY = "Shades of Mort'ton";
const TRAVEL_TICKS = 3000;
/** It eats below this share of its hitpoints, and takes on no more shades below it without food. */
const EAT_AT = 0.5;
/** Ticks without a blow before it clicks its foe again. */
const CLICK_AGAIN_TICKS = 8;
const STEP_TICKS = 12;
/** Clicks a pyre gets before it tries another. */
const PYRE_TRIES = 10;
const PICKUP_TICKS = 10;
const PACK_SLOTS = 28;
/** Pack slots it needs for what a chest holds. */
const CHEST_ROOM = 3;

const tileOf = ([x, y, z]) => ({ x, y, z });
const held = (sdk, name) => sdk.client.read.getInventory({ notes: false }).filter((item) => item.name === name).reduce((sum, { count }) => sum + count, 0);
const health = (sdk) => { const { hitpoints, maxHitpoints } = sdk.client.read.getPlayer(); return hitpoints / maxHitpoints; };
const onMe = (me, npc) => npc.interactingPlayer && npc.interactingIndex === me.index;
const worn = (sdk) => health(sdk) < EAT_AT && Supplies.foodCount(sdk) === 0;

/** The best pyre logs it carries and can light. */
function logsOf(sdk, { logs }) {
  const { level } = sdk.client.read.getSkill("firemaking");
  return [...logs].reverse().find((one) => one.level <= level && held(sdk, one.item) > 0) ?? null;
}
const keysOf = (sdk, { catacombs }) => catacombs.chests.filter(({ key }) => held(sdk, key) > 0);

function shades(sdk, { shade }) {
  return sdk.client.read.getNearbyNpcs({ radius: SCENE }).filter((npc) => shade.names.includes(npc.name) && npc.options.includes("Attack") && npc.hitpoints > 0);
}

function attack(sdk, state, npc) {
  const { read, write } = sdk.client;
  const tick = read.tick();
  const patience = read.getPlayer().targetIndex === npc.index ? CLICK_AGAIN_TICKS * 3 : CLICK_AGAIN_TICKS;
  if (state.clicked === npc.index && tick - state.clickedAt < patience) return;
  Object.assign(state, { clicked: npc.index, clickedAt: tick });
  write.interactNpc(npc.index, "Attack");
}

/** Clicks a thing there and waits for what comes of it. */
async function click(sdk, { object, option, id }, [x, y], done, ticks = STEP_TICKS) {
  const { read, write, actions } = sdk.client;
  const loc = read.getNearbyLocs({ radius: SCENE }).find((near) => near.x === x && near.y === y && near.options.includes(option) && (id ? near.id === id : near.name === object));
  if (loc) write.interactLoc(loc.x, loc.y, loc.id, option);
  await actions.waitForCondition(done, ticks).catch(() => null);
  return done();
}

async function pickUp(sdk, lying) {
  const { write, actions } = sdk.client;
  const before = held(sdk, lying.name);
  write.pickup(lying.x, lying.y, lying.id);
  await actions.waitForCondition(() => held(sdk, lying.name) > before, PICKUP_TICKS).catch(() => null);
}

/** Its remains, and what a burnt shade left on the stand: a key or coins. */
function treasure(sdk, state) {
  const { read } = sdk.client;
  const { shade, catacombs, coins } = state.facts;
  const full = read.getInventory().length >= PACK_SLOTS;
  const wants = ({ name }) => (name === coins && state.burnt > 0 && (!full || held(sdk, coins) > 0))
    || (!full && (catacombs.chests.some(({ key }) => key === name) || (name === shade.remains && held(sdk, name) < state.logs)));
  return nearest(read.getPlayer(), read.getGroundItems({ radius: SCENE }).filter((lying) => wants(lying) && lying.z === read.getPlayer().z));
}

/** One step of a cremation: logs on an empty pyre, remains on the logs, fire. */
async function burn(sdk, state) {
  const { read, actions } = sdk.client;
  const { pyre, shade } = state.facts;
  const me = read.getPlayer();
  const pyres = read.getNearbyLocs({ radius: SCENE }).filter(({ options }) => options.some((option) => Object.values(pyre.options).includes(option)));
  const at = (tile) => pyres.find(({ x, y }) => tile && x === tile[0] && y === tile[1]);
  if (!state.pyre || !at(state.pyre)) {
    const empty = nearest(me, pyres.filter(({ name, options }) => name === pyre.object && options.includes(pyre.options.logs)));
    if (!empty) {
      const { x, y, z } = tileOf(pyre.tile);
      const walked = await actions.walkTo(x, y, 6, { z, timeoutTicks: TRAVEL_TICKS });
      if (!walked.success) throw new Error(`Could not reach the pyres: ${walked.message}`);
      return;
    }
    Object.assign(state, { pyre: [empty.x, empty.y], tries: 0 });
  }
  // It stays with the pyre it has begun; another player may have it, though.
  if (++state.tries > PYRE_TRIES) return void (state.pyre = null);
  const offers = (option) => at(state.pyre)?.options.includes(option);
  const go = (option, done) => click(sdk, { object: at(state.pyre).name, option }, state.pyre, done);
  if (offers(pyre.options.logs)) {
    const logs = logsOf(sdk, state.facts).item, before = held(sdk, logs);
    if (await go(pyre.options.logs, () => held(sdk, logs) < before)) await actions.waitForTicks(1);
  } else if (offers(pyre.options.remains)) {
    const before = held(sdk, shade.remains);
    if (await go(pyre.options.remains, () => held(sdk, shade.remains) < before)) await actions.waitForTicks(1);
  } else if (offers(pyre.options.fire)) {
    const before = read.getSkill("firemaking").experience;
    if (await go(pyre.options.fire, () => read.getSkill("firemaking").experience > before)) {
      state.burnt++;
      state.pyre = null;
      await actions.waitForTicks(pyre.ticks);
    }
  } else await actions.waitForTicks(1);
}

/** Into the catacombs, a chest for each kind of key it has, and out again; one errand, as nothing there follows it. */
async function openChests(sdk, state, log) {
  const { read, actions } = sdk.client;
  const { catacombs } = state.facts;
  const { way, inside, door, room, out, entry } = catacombs;
  const me = () => read.getPlayer();
  if (!inBox(me(), inside)) {
    const { x, y, z } = tileOf(way.tile);
    const walked = await actions.walkTo(x, y, 1, { z, timeoutTicks: TRAVEL_TICKS });
    if (!walked.success) throw new Error(`Could not reach the catacombs: ${walked.message}`);
    const leaf = read.findNearbyLoc(way.object, { radius: 8, option: way.option });
    if (!leaf || !(await click(sdk, way, [leaf.x, leaf.y], () => inBox(me(), inside)))) throw new Error("The catacombs stay shut");
  }
  const hasKey = keysOf(sdk, state.facts).length > 0;
  const hasRoom = PACK_SLOTS - read.getInventory().length >= CHEST_ROOM - 1;
  if (hasKey && hasRoom) {
    if (!inBox(me(), room)) return void await click(sdk, door, door.tile, () => inBox(me(), room));
    const { key: name, ...chest } = keysOf(sdk, state.facts)[0];
    const loc = nearest(me(), read.getNearbyLocs({ radius: SCENE }).filter((near) => near.id === chest.id && inBox(near, room)));
    const before = held(sdk, name);
    if (loc && (await click(sdk, chest, [loc.x, loc.y], () => held(sdk, name) < before))) state.opened++;
    await actions.waitForTicks(1);
    await actions.dismissBlockingUI();
    return;
  }
  if (inBox(me(), room)) return void await click(sdk, door, door.tile, () => !inBox(me(), room));
  const [x, y, z] = entry;
  await actions.walkTo(x, y, 1, { z });
  if (await click(sdk, out, out.tile, () => !inBox(me(), inside))) log(`Out of the catacombs, ${state.opened} chests opened in all`);
}

const shadesOfMortton = {
  id: "shades_of_mortton",
  name: "Shades of Mort'ton",
  description: "Slays the shades of Mort'ton, burns their remains on the pyres and opens the catacombs' chests with the keys, round after round.",
  members: true,
  params: {
    rounds: { type: "number", label: "Rounds (0 = until out of supplies)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, {
      facts: sdk.data.server.bossFight(ACTIVITY), list: Supplies.packed(sdk), logs: 0, burnt: 0, opened: 0, rounds: 0, pyre: null, tries: 0,
      clicked: null, clickedAt: -Infinity, ready: false,
    });
  },
  tasks: [
    {
      name: "eat",
      when: ({ sdk }) => health(sdk) < EAT_AT && Supplies.foodCount(sdk) > 0 && !sdk.client.queries.onCooldown(sdk.client.read.self(), "food"),
      async run({ sdk, state }) {
        Supplies.eat(sdk);
        state.clicked = null;
        await sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "in the catacombs",
      when: ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.catacombs.inside),
      run: ({ sdk, state, log }) => openChests(sdk, state, log),
    },
    {
      name: "fight back",
      when: ({ sdk, state }) => !worn(sdk) && shades(sdk, state.facts).some((npc) => onMe(sdk.client.read.getPlayer(), npc) && apart(npc, sdk.client.read.getPlayer()) <= 2),
      async run({ sdk, state }) {
        const me = sdk.client.read.getPlayer();
        const foes = shades(sdk, state.facts).filter((npc) => onMe(me, npc));
        const foe = foes.find(({ index }) => index === me.targetIndex) ?? nearest(me, foes);
        if (foe) attack(sdk, state, foe);
        await sdk.client.actions.waitForTicks(1);
      },
    },
    {
      name: "take what lies there",
      when: ({ sdk, state }) => state.ready && treasure(sdk, state) !== null,
      run: ({ sdk, state }) => pickUp(sdk, treasure(sdk, state)),
    },
    {
      name: "burn the remains",
      // Once begun, it burns all it has.
      when: ({ sdk, state }) => {
        const { shade, tinderbox } = state.facts;
        const remains = held(sdk, shade.remains);
        if (!state.ready || held(sdk, tinderbox) === 0) return false;
        if (state.pyre) return true;
        if (remains === 0 || !logsOf(sdk, state.facts)) return (state.burning = false);
        return (state.burning ||= remains >= state.logs || worn(sdk));
      },
      run: ({ sdk, state }) => burn(sdk, state),
    },
    {
      name: "slay shades",
      when: ({ sdk, state }) => state.ready && !worn(sdk) && logsOf(sdk, state.facts) !== null,
      async run({ sdk, state }) {
        const { read, actions } = sdk.client;
        const { streets, square } = state.facts;
        const me = read.getPlayer();
        const { x, y, z } = tileOf(square);
        if (!inBox(me, streets)) {
          const walked = await actions.walkTo(x, y, 5, { z, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach Mort'ton: ${walked.message}`);
          return;
        }
        const free = shades(sdk, state.facts).filter((npc) => inBox(npc, streets) && (npc.interactingIndex < 0 || onMe(me, npc)));
        const foe = free.find(({ index }) => index === me.targetIndex) ?? nearest(me, free);
        if (foe) attack(sdk, state, foe);
        await actions.waitForTicks(1);
      },
    },
    {
      name: "to the catacombs",
      when: ({ sdk, state }) => state.ready && !worn(sdk) && keysOf(sdk, state.facts).length > 0,
      run: ({ sdk, state, log }) => openChests(sdk, state, log),
    },
    {
      name: "round over",
      when: ({ state }) => state.ready,
      run({ state, params, log }) {
        state.rounds++;
        state.ready = false;
        log(`Round ${state.rounds}: ${state.burnt} remains burnt and ${state.opened} chests opened in all`);
        return params.rounds > 0 && state.rounds >= params.rounds ? "stop" : undefined;
      },
    },
    {
      name: "bank",
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { facts, list } = state;
        const short = (name) => held(sdk, name) < (list.find((item) => item.name === name)?.amount ?? 1);
        if (list.some(({ name }) => short(name)) || state.rounds > 0) {
          const { x, y, z } = facts.bank;
          const walked = await actions.walkTo(x, y, 3, { z, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
          await Supplies.restock(sdk, list);
        }
        const logs = logsOf(sdk, facts);
        if (!logs || held(sdk, facts.tinderbox) === 0) {
          log(logs ? "It has no tinderbox" : "It has no pyre logs that it can light");
          return "stop";
        }
        Object.assign(state, { ready: true, burning: false, pyre: null, logs: Math.min(held(sdk, logs.item), PACK_SLOTS - read.getInventory().length + 1) });
        return undefined;
      },
    },
  ],
};

module.exports = { shadesOfMortton };
