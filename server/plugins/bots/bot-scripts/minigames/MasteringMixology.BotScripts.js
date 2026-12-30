"use strict";

// Mastering Mixology, played as a player plays it: herbs from the bank into paste, the paste into the hopper, then the three orders on the
// board mixed from the levers, each finished at the machine it asks for with a click on every cue, and all three on the belt at once for
// the bonus. Digweed that ripens meanwhile goes into the best of them. The lab is `sdk.data`'s (bossFight("Mastering Mixology")).

const { ask, talk, inBox, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Mastering Mixology";
const BAG = 28;
/** Slots kept free of herbs: three kinds of paste. */
const PASTE_SLOTS = 3;
const TRAVEL_TICKS = 3000;
const STAIRS_TICKS = 60;
const TALK_TICKS = 80;
const WALK_TICKS = 20;
const PULL_TICKS = 10;
const REFINE_TICKS = 80;
const STATION_TICKS = 60;
const HAND_IN_TICKS = 20;
const PICK_TICKS = 25;
const FRUITLESS = 8;

const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);
const bag = (sdk, which) => sdk.client.read.getInventory(which);
const inside = ({ sdk, state }) => [state.facts.room, state.facts.lobby].some((box) => inBox(sdk.client.read.getPlayer(), box));
const stock = (sdk, { hopperVarbit }) => sdk.client.read.getVarbit(hopperVarbit);

function ordersOf(sdk, { orders }) {
  return orders.map(({ type, modifier }, index) => ({ index, type: sdk.client.read.getVarbit(type), modifier: sdk.client.read.getVarbit(modifier) })).filter(({ type }) => type > 0);
}

/** The orders nothing has been mixed for: not done, and with no potion of theirs (`begun`, by its index) in the bag or a machine. */
function toMix(orders, done, begun) {
  const left = [...begun];
  return orders.filter(({ index, type }) => {
    if (done.has(index)) return false;
    const at = left.indexOf(type);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

/** What the board asks for in all, by reagent. */
function pasteFor(orders, { potions, reagents, pastePerLetter }) {
  return Object.fromEntries(reagents.map(({ key }) => [key, orders.reduce((sum, { type }) => sum + potions.find(({ index }) => index === type).paste[key] * pastePerLetter, 0)]));
}

/** Which herbs to fetch for `room` slots: each for the paste there is least of, of the kind the bank has most of. */
function herbsFor(banked, amounts, herbs, room) {
  const have = { ...amounts };
  const left = new Map(banked.map(({ name, count }) => [name, count]));
  const load = new Map();
  for (let slot = 0; slot < room; slot++) {
    const usable = herbs.filter(({ item }) => (left.get(item) ?? 0) > 0);
    const [reagent] = [...new Set(usable.map((herb) => herb.reagent))].sort((a, b) => have[a] - have[b]);
    if (!reagent) break;
    const { item, paste } = usable.filter((herb) => herb.reagent === reagent).sort((a, b) => (load.has(b.item) - load.has(a.item)) || left.get(b.item) - left.get(a.item))[0];
    load.set(item, (load.get(item) ?? 0) + 1);
    left.set(item, left.get(item) - 1);
    have[reagent] += paste;
  }
  return load;
}

const seen = (sdk, { object, option }) => sdk.client.read.findNearbyLoc(object, { option, radius: SCENE });
function click(sdk, thing) {
  const loc = seen(sdk, thing);
  if (loc) sdk.client.write.interactLoc(loc.x, loc.y, loc.id, thing.option);
  return Boolean(loc);
}
const potionBy = (facts, key, id) => facts.potions.find((potion) => potion[key] === id);
const carried = (sdk, facts, key) => bag(sdk).map(({ id, slot }) => ({ slot, potion: potionBy(facts, key, id) })).filter(({ potion }) => potion);
const atMachines = (sdk, { stations }) => stations.map((station) => ({ station, type: sdk.client.read.getVarbit(station.potionVarbit) })).filter(({ type }) => type > 0);

/** Mixes one potion: its letters pulled in turn, then taken from the vessel. */
async function mix(sdk, facts, type) {
  const { read, write } = sdk.client;
  const { vessel, reagents, potions } = facts;
  const { paste, unfinished } = potions.find(({ index }) => index === type);
  const ready = () => read.getVarbit(vessel.varbit) === type;
  if (!ready()) {
    for (const { key, lever } of reagents) {
      for (let letter = 0; letter < paste[key]; letter++) {
        const clicked = read.tick();
        if (!click(sdk, { object: lever, option: "Operate" })) return false;
        await until(sdk, () => read.tick() > clicked && read.getPlayer().animation >= 0, PULL_TICKS);
        await sdk.client.actions.waitForTicks(1);
      }
    }
    if (!(await until(sdk, ready, PULL_TICKS))) return false;
  }
  const count = () => bag(sdk, { notes: false }).filter(({ id }) => id === unfinished).length;
  const before = count();
  write.interactLoc(vessel.at[0], vessel.at[1], vessel.id, vessel.option);
  return until(sdk, () => count() > before, WALK_TICKS);
}

/** Works a machine until its potion is out: the retort on every tick, the others when they flash. */
async function work(sdk, station) {
  const { read, actions } = sdk.client;
  const busy = () => read.getVarbit(station.potionVarbit) > 0;
  let answered = read.tick();
  for (let tick = 0; tick < STATION_TICKS && busy(); tick++) {
    const cue = station.cue && read.getGraphics({ sinceTick: answered + 1 }).find(({ id }) => id === station.cue.graphic);
    if (!station.cue || cue) click(sdk, { object: station.name, option: station.option });
    if (cue) answered = read.tick();
    await actions.waitForTicks(1);
  }
  return !busy();
}

const masteringMixology = {
  id: "mastering_mixology",
  name: "Mastering Mixology",
  description: "Makes paste of its herbs and fills the lab's orders three at a time, with a click on every cue, until the herbs are gone.",
  members: true,
  params: {
    rounds: { type: "number", label: "Boards of orders to fill (0 = until the herbs are gone)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), done: new Set(), rounds: 0, failed: 0 });
  },
  tasks: [
    {
      name: "done",
      when: ({ params, state }) => params.rounds > 0 && state.rounds >= params.rounds,
      run: () => "stop",
    },
    {
      name: "go down to the lab",
      when: (ctx) => !inside(ctx),
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { skill, stairs } = state.facts;
        if (sdk.client.read.getSkill(skill.name).level < skill.level) {
          log(`The society asks for ${skill.level} ${skill.name}`);
          return "stop";
        }
        const { tile } = stairs;
        const walked = await sdk.client.actions.walkTo(tile[0] ?? tile.x, tile[1] ?? tile.y, 3, { z: 0, teleports: true, charters: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the society: ${walked.message}`);
        click(sdk, stairs);
        if (!(await talk(sdk, [], () => inside(ctx), STAIRS_TICKS))) throw new Error("Nobody let it down the stairs");
        await sdk.client.actions.waitForTicks(3);
        return undefined;
      },
    },
    {
      name: "meet the supervisor",
      when: ({ sdk, state }) => sdk.client.read.getVarbit(state.facts.supervisor.metVarbit) === 0,
      async run({ sdk, state }) {
        const { name, option, metVarbit } = state.facts.supervisor;
        const met = () => sdk.client.read.getVarbit(metVarbit) > 0;
        await ask(sdk, { npc: name, option });
        if (!(await talk(sdk, [], met, TALK_TICKS))) throw new Error(`${name} did not explain the lab`);
      },
    },
    {
      name: "pick the digweed",
      when: ({ sdk, state }) => state.facts.digweed.varbits.some((varbit) => sdk.client.read.getVarbit(varbit) > 0) && bag(sdk).length < BAG && atMachines(sdk, state.facts).length === 0,
      async run({ sdk, state }) {
        const { digweed } = state.facts;
        const ripe = () => digweed.varbits.some((varbit) => sdk.client.read.getVarbit(varbit) > 0);
        if (!click(sdk, digweed)) await sdk.client.actions.waitForTicks(1);
        else await until(sdk, () => !ripe(), PICK_TICKS);
      },
    },
    {
      name: "hand in the orders",
      when: ({ sdk, state }) => {
        const orders = ordersOf(sdk, state.facts);
        const finished = carried(sdk, state.facts, "finished").length;
        return finished > 0 && (state.done.size === 0 || orders.every(({ index }) => state.done.has(index)));
      },
      async run({ sdk, state, log }) {
        const { facts } = state;
        const { read, write, actions } = sdk.client;
        const finished = carried(sdk, facts, "finished").sort((a, b) => b.potion.xp - a.potion.xp);
        const weed = bag(sdk, { notes: false }).find(({ name }) => name === facts.digweed.item);
        if (weed) {
          write.useItemOnItem(weed.slot, finished[0].slot);
          await actions.waitForTicks(2);
        }
        const resin = () => facts.reagents.map(({ resinVarp }) => read.getVarp(resinVarp));
        const before = String(resin());
        click(sdk, facts.conveyor);
        if (!(await until(sdk, () => String(resin()) !== before, HAND_IN_TICKS))) {
          if (++state.failed > FRUITLESS) throw new Error("The belt takes nothing");
          return;
        }
        state.failed = 0;
        if (state.done.size > 0) log(`Board ${++state.rounds}: ${finished.map(({ potion }) => potion.name).join(", ")}${weed ? ", one with digweed" : ""}; resin ${resin().join("/")}`);
        state.done.clear();
        await actions.waitForTicks(1);
      },
    },
    {
      name: "work the machines",
      when: ({ sdk, state }) => atMachines(sdk, state.facts).length > 0
        || (carried(sdk, state.facts, "unfinished").length > 0 && toMix(ordersOf(sdk, state.facts), state.done, carried(sdk, state.facts, "unfinished").map(({ potion }) => potion.index)).length === 0),
      async run({ sdk, state }) {
        const { facts } = state;
        const { read, write } = sdk.client;
        const open = ordersOf(sdk, facts).filter(({ index }) => !state.done.has(index));
        let [machine] = atMachines(sdk, facts);
        if (machine) click(sdk, { object: machine.station.name, option: machine.station.option });
        else {
          const [{ slot, potion }] = carried(sdk, facts, "unfinished");
          const order = open.find(({ type }) => type === potion.index);
          const station = facts.stations.find(({ modifier }) => modifier === order?.modifier) ?? facts.stations[0];
          const loc = seen(sdk, { object: station.name, option: station.option });
          write.useItemOnLoc(slot, loc.x, loc.y, loc.id);
          if (!(await until(sdk, () => read.getVarbit(station.potionVarbit) > 0, WALK_TICKS))) {
            if (++state.failed > FRUITLESS) throw new Error(`The ${station.name.toLowerCase()} takes nothing`);
            return;
          }
          machine = { station, type: potion.index };
        }
        state.failed = 0;
        if (!(await work(sdk, machine.station))) return;
        const filled = open.find(({ type, modifier }) => type === machine.type && modifier === machine.station.modifier);
        if (filled) state.done.add(filled.index);
      },
    },
    {
      name: "fill the hopper",
      when: ({ sdk, state }) => bag(sdk, { notes: false }).some(({ name }) => state.facts.reagents.some(({ paste }) => paste === name)) && !bag(sdk, { notes: false }).some(({ name }) => state.facts.herbs.some(({ item }) => item === name)),
      async run({ sdk, state }) {
        const { hopper, reagents } = state.facts;
        const pasted = () => bag(sdk, { notes: false }).some(({ name }) => reagents.some(({ paste, ...reagent }) => paste === name && stock(sdk, reagent) < hopper.holds));
        click(sdk, hopper);
        if (!(await until(sdk, () => !pasted(), WALK_TICKS)) && ++state.failed > FRUITLESS) throw new Error("The hopper takes nothing");
        await sdk.client.actions.waitForTicks(1);
        await sdk.client.actions.dismissBlockingUI();
      },
    },
    {
      name: "refine the herbs",
      when: ({ sdk, state }) => bag(sdk, { notes: false }).some(({ name }) => state.facts.herbs.some(({ item }) => item === name)),
      async run({ sdk, state }) {
        const herbs = () => bag(sdk, { notes: false }).filter(({ name }) => state.facts.herbs.some(({ item }) => item === name)).length;
        const before = herbs();
        click(sdk, state.facts.refiner);
        await until(sdk, () => herbs() === 0, REFINE_TICKS);
        if (herbs() === before && ++state.failed > FRUITLESS) throw new Error("The refiner takes nothing");
      },
    },
    {
      name: "mix the orders",
      when: ({ sdk, state }) => {
        const { facts } = state;
        const orders = ordersOf(sdk, facts);
        const wanted = toMix(orders, state.done, carried(sdk, facts, "unfinished").map(({ potion }) => potion.index));
        const need = pasteFor(wanted, facts);
        return wanted.length > 0 && facts.reagents.every((reagent) => stock(sdk, reagent) >= need[reagent.key]);
      },
      async run({ sdk, state }) {
        const [order] = toMix(ordersOf(sdk, state.facts), state.done, carried(sdk, state.facts, "unfinished").map(({ potion }) => potion.index));
        if (await mix(sdk, state.facts, order.type)) state.failed = 0;
        else if (++state.failed > FRUITLESS) throw new Error("The levers give nothing");
      },
    },
    {
      name: "fetch herbs",
      async run({ sdk, state, log }) {
        const { facts } = state;
        const { read, actions } = sdk.client;
        const walked = await actions.walkTo(facts.bank.x, facts.bank.y, 3, { z: facts.bank.z });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        // The potions of this board stay with it.
        const mine = new Set(facts.potions.flatMap(({ unfinished, finished }) => [unfinished, finished]));
        for (const name of new Set(bag(sdk).filter(({ id }) => !mine.has(id)).map((item) => item.name))) await actions.depositItem(name, -1);
        const amounts = Object.fromEntries(facts.reagents.map((reagent) => [reagent.key, stock(sdk, reagent)]));
        const load = herbsFor(read.getBankItems(), amounts, facts.herbs, BAG - bag(sdk).length - PASTE_SLOTS);
        for (const [name, amount] of load) await actions.withdrawItem(name, amount);
        await actions.closeBank();
        // With the hopper short of one paste and no herb for it, no more orders can be filled.
        const need = pasteFor(ordersOf(sdk, facts), facts);
        const lacks = facts.reagents.find(({ key }) => amounts[key] < need[key] && ![...load.keys()].some((name) => facts.herbs.find(({ item }) => item === name).reagent === key));
        if (load.size > 0 && !lacks) return undefined;
        log(`Out of herbs for ${lacks ? `${lacks.key} paste` : "paste"} after ${state.rounds} board${state.rounds === 1 ? "" : "s"}`);
        return "stop";
      },
    },
  ],
};

module.exports = { masteringMixology, toMix, herbsFor };
