"use strict";

// The Mess, played as a player plays it: it picks the dish the soldiers would like most for the work it takes, takes what a batch of it needs
// from the cupboards, cooks it step by step and serves it. The stations, dishes and steps are `sdk.data`'s (bossFight("The Mess")).

const { inBox, nearest, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "The Mess";
const TRAVEL_TICKS = 3000;
/** Ticks for a station across the kitchen, and for something made in hand. */
const WALK_TICKS = 20;
const HAND_TICKS = 5;
const PACK_SLOTS = 28;
/** Clicks in a row that come to nothing before it gives a batch up. */
const FRUITLESS = 6;

const held = (sdk, id) => sdk.client.read.getInventory({ notes: false }).filter((item) => item.id === id).reduce((sum, { count }) => sum + count, 0);
const slotOf = (sdk, id, not = -1) => sdk.client.read.getInventory({ notes: false }).find((item) => item.id === id && item.slot !== not)?.slot ?? -1;

function station(sdk, object, option) {
  const loc = nearest(sdk.client.read.getPlayer(), sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((near) => near.name === object && (!option || near.options.includes(option))));
  if (!loc) throw new Error(`No ${object} in sight`);
  return loc;
}

/** Waits for a click to come to something, giving `answer` when it is asked. */
async function comesTo(sdk, done, ticks, answer) {
  const { read, write, actions } = sdk.client;
  for (let waited = 0; waited < ticks && !done(); waited++) {
    const dialog = read.getDialog();
    if (answer && dialog?.options?.includes(answer)) write.clickDialog(dialog.options.indexOf(answer));
    await actions.waitForTicks(1);
  }
  return done();
}

/** The dish worth most for the clicks it takes, by how the soldiers like it now. */
function bestDish(sdk, { dishes, bars }, level) {
  const shown = sdk.client.read.getWidgetItems(bars.inventory);
  const worth = ({ id, experience, raw, steps }) => experience * ((shown.find((item) => item.id === id)?.amount ?? bars.full) / bars.full) / (raw.length + steps.length);
  return dishes.filter((dish) => dish.level <= level).sort((a, b) => worth(b) - worth(a))[0] ?? null;
}

/** Takes one of these from where it is kept. */
async function take(sdk, { object, option, id, answer }) {
  const before = held(sdk, id);
  const loc = station(sdk, object, option);
  sdk.client.write.interactLoc(loc.x, loc.y, loc.id, option);
  return comesTo(sdk, () => held(sdk, id) > before, WALK_TICKS, answer);
}

/** One step of the recipe: in hand, at the sink or in the oven. */
async function make(sdk, { stations }, step) {
  const { write } = sdk.client;
  const slot = slotOf(sdk, step.use);
  const before = held(sdk, step.use);
  if (step.on) {
    const loc = station(sdk, stations[step.on]);
    write.useItemOnLoc(slot, loc.x, loc.y, loc.id);
    return comesTo(sdk, () => held(sdk, step.use) < before, WALK_TICKS);
  }
  const made = held(sdk, step.makes);
  write.useItemOnItem(slot, slotOf(sdk, step.with, slot));
  return comesTo(sdk, () => held(sdk, step.makes) > made, HAND_TICKS + (step.ticks ?? 0), step.answer);
}

const theMess = {
  id: "the_mess",
  name: "The Mess",
  description: "Cooks meat pies, stews and pineapple pizzas for the soldiers in the Mess of Hosidius, whichever they like most.",
  members: true,
  params: {
    dishes: { type: "number", label: "Dishes to serve (0 = until stopped)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, { facts, dish: null, wanted: 0, gathered: false, served: 0, failed: 0, ours: new Set(facts.stock.map(({ id }) => id)) });
    for (const { steps } of facts.dishes) for (const step of steps) for (const id of [step.makes, step.burnt]) if (id !== undefined) state.ours.add(id);
  },
  tasks: [
    {
      name: "to the kitchen",
      when: ({ sdk, state }) => !inBox(sdk.client.read.getPlayer(), state.facts.hall),
      async run({ sdk, state }) {
        const [x, y, z] = state.facts.kitchen;
        const walked = await sdk.client.actions.walkTo(x, y, 1, { z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the Mess: ${walked.message}`);
        Object.assign(state, { dish: null });
      },
    },
    {
      name: "pick a dish",
      when: ({ state }) => state.dish === null,
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { level } = read.getSkill("cooking");
        const dish = bestDish(sdk, state.facts, level);
        if (!dish) {
          log(`The soldiers' plainest dish asks for ${Math.min(...state.facts.dishes.map((one) => one.level))} cooking`);
          return "stop";
        }
        const pack = read.getInventory();
        const wanted = Math.floor((PACK_SLOTS - pack.filter(({ id }) => !state.ours.has(id)).length - (dish.tool ? 1 : 0)) / dish.raw.length);
        if (wanted < 1) {
          log("Its pack is too full to cook");
          return "stop";
        }
        // What is left of the last batch, burnt or one short, is in the way, but for what this one needs: the bowls of the dough.
        const kept = new Map();
        for (const { slot, id } of pack) {
          if (!state.ours.has(id)) continue;
          const held = kept.get(id) ?? 0;
          if (dish.raw.includes(id) && held < wanted) {
            kept.set(id, held + 1);
            continue;
          }
          write.dropItem(slot);
          await actions.waitForTicks(1);
        }
        Object.assign(state, { dish, wanted, gathered: false, failed: 0 });
        return undefined;
      },
    },
    {
      name: "gather",
      when: ({ state }) => !state.gathered,
      async run({ sdk, state }) {
        const { dish, wanted, facts } = state;
        const lacks = dish.tool && held(sdk, dish.tool) === 0 ? dish.tool : dish.raw.find((id) => held(sdk, id) < wanted);
        if (lacks === undefined) return void (state.gathered = true);
        if (!(await take(sdk, facts.stock.find(({ id }) => id === lacks))) && ++state.failed > FRUITLESS) throw new Error("The cupboards give nothing");
      },
    },
    {
      name: "cook",
      // All of one step before the next: the last of the list comes first.
      when: ({ sdk, state }) => nextStep(sdk, state) !== undefined && state.failed <= FRUITLESS,
      async run({ sdk, state }) {
        state.failed = (await make(sdk, state.facts, nextStep(sdk, state))) ? 0 : state.failed + 1;
      },
    },
    {
      name: "serve",
      when: ({ sdk, state }) => held(sdk, state.dish.id) > 0,
      async run({ sdk, state, params, log }) {
        const { write } = sdk.client;
        const { dish, facts } = state;
        const before = held(sdk, dish.id);
        const loc = station(sdk, facts.stations.buffet.object, facts.stations.buffet.option);
        write.useItemOnLoc(slotOf(sdk, dish.id), loc.x, loc.y, loc.id);
        if (!(await comesTo(sdk, () => held(sdk, dish.id) < before, WALK_TICKS))) return undefined;
        state.served++;
        if (held(sdk, dish.id) === 0) log(`Served ${state.served} dishes, the last a ${dish.name.toLowerCase()}`);
        return params.dishes > 0 && state.served >= params.dishes ? "stop" : undefined;
      },
    },
    { name: "batch over", run: ({ state }) => void (state.dish = null) },
  ],
};

/** Whether something in the pack still waits for the water of this sink step: the bowl that comes back from the dough needs none. */
function needsWater(sdk, { steps }, { makes: water }) {
  const wet = new Set(steps.filter((step) => step.use === water || step.with === water).map((step) => (step.use === water ? step.with : step.use)));
  return [...wet].reduce((sum, id) => sum + held(sdk, id), 0) > held(sdk, water);
}

function nextStep(sdk, { dish }) {
  return dish.steps.findLast((step) => held(sdk, step.use) > 0 && (step.with === undefined || held(sdk, step.with) > 0)
    && (step.on !== "sink" || needsWater(sdk, dish, step)));
}

module.exports = { theMess };
