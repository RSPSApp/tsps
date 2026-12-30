"use strict";

// The Gnome Restaurant's deliveries, run as a player runs them who has cooked ahead: a bag of dishes from the bank, a job from Gianne jnr., the
// order read off the Aluft Aloft box, the dish brought to whoever wants it, and back for the next. Who hands out jobs, what can be ordered
// and where the customers are is `sdk.data`'s (bossFight("Gnome Restaurant")).

const { apart, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Gnome Restaurant";
const BAG = 28;
/** Slots for the box and for tips. */
const KEPT_FREE = 5;
/** With less room than this for a tip it banks first. */
const TIP_SLOTS = 3;
const TRAVEL_TICKS = 3000;
const TRAVEL = { teleports: true, charters: true };
const ASK_TICKS = 40;
const GIVE_TICKS = 20;
const SEEK_TICKS = 5;
const WALK_UP_TICKS = 30;
const REFUSED_TICKS = 510;
const TICK_SECONDS = 0.6;
const FRUITLESS = 5;
/** What it pays its way with, carried when the bank has it: fares, and runes for the teleports it knows. */
const FARES = [["Coins", 10_000], ["Law rune", 50], ["Air rune", 200], ["Fire rune", 100], ["Water rune", 100], ["Earth rune", 100]];
/** An order as Gianne jnr. tells it (`Femi wants a toad batta`), and as the box does (`Your current customer is: Femi <br> Your current order is: a toad batta <br> ...`). */
const ORDERS = [/^(?<who>.+) wants an? (?<what>[^.<]+)/, /current customer is: (?<who>.+?) *<br>.*current order is: an? (?<what>.+?) *<br>/];

const bag = (sdk, which) => sdk.client.read.getInventory(which);
const held = (sdk, name) => bag(sdk, { notes: false }).find((item) => item.name === name) ?? null;
const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);

/** The order in what was said: `{ dish, customer }` of these jobs, or null. */
function orderIn(text, { customers, dishes }) {
  const { who, what } = ORDERS.map((line) => line.exec(text ?? "")?.groups).find(Boolean) ?? {};
  const customer = customers.find(({ name }) => name === who);
  const dish = dishes.find((name) => name.toLowerCase() === what?.toLowerCase());
  return dish && customer ? { dish, customer } : null;
}

/** How many of each dish to carry so that `room` slots hold as even a spread as the bank allows. */
function spread(dishes, banked, room) {
  const load = new Map();
  for (let left = room; left > 0;) {
    const more = dishes.filter((dish) => (banked.get(dish) ?? 0) > (load.get(dish) ?? 0)).slice(0, left);
    if (!more.length) break;
    for (const dish of more) load.set(dish, (load.get(dish) ?? 0) + 1);
    left -= more.length;
  }
  return load;
}

const walkThere = (sdk, [x, y, z], near) => sdk.client.actions.walkTo(x, y, near, { z, ...TRAVEL, timeoutTicks: TRAVEL_TICKS });
async function walk(sdk, tile, near, what) {
  const walked = await walkThere(sdk, tile, near);
  if (!walked.success) throw new Error(`Could not reach ${what}: ${walked.message}`);
}

/** Whether there is a way to a customer for this player: asked once each. */
async function canReach(sdk, state, { name, at }) {
  if (!state.reach.has(name)) {
    const { result } = await sdk.client.actions.planRoute(at[0], at[1], at[2], TRAVEL);
    state.reach.set(name, result === "planned");
  }
  return state.reach.get(name);
}

/** Asks for a job and takes it, or turns it down when it does not carry the dish or cannot get to the customer; whether it has the box. */
async function takeJob(sdk, state) {
  const { read, write, actions } = sdk.client;
  const { gianne, box, confirmRefusal } = state.facts;
  const { option, take, decline } = state.tier;
  state.answer = null;
  const npc = read.getNearbyNpcs({ radius: SCENE }).find(({ name }) => name === gianne.name);
  if (!npc) return false;
  write.interactNpc(npc.index, option);
  let refusing = false;
  let last = "";
  let judged = false;
  for (let tick = 0; tick < ASK_TICKS; tick++) {
    await actions.waitForTicks(1);
    const dialog = read.getDialog();
    if (held(sdk, box.item) && !dialog) return true;
    if (dialog?.options?.length) {
      const pick = refusing ? confirmRefusal : take;
      if (dialog.options.includes(pick)) write.clickDialog(dialog.options.indexOf(pick));
      else if (dialog.options.includes(decline)) write.clickDialog(dialog.options.indexOf(decline));
    } else if (dialog) {
      last = dialog.text ?? last;
      const order = orderIn(last, state.tier);
      if (order && !judged) {
        judged = true;
        const carries = held(sdk, order.dish) !== null;
        if (!carries) state.missing = order.dish;
        refusing = !carries || !(await canReach(sdk, state, order.customer));
        if (refusing) state.log(`Turned down: ${order.dish} for ${order.customer.name}`);
      }
      write.continueDialog();
    } else if (last) break;
  }
  if (refusing) {
    // An easy delivery lifts the wait for another hard one.
    if (state.tier === state.wanted && state.wanted !== state.facts.tiers.easy) state.tier = state.facts.tiers.easy;
    else state.refusedUntil = read.tick() + REFUSED_TICKS;
    return false;
  }
  state.answer = last;
  return Boolean(held(sdk, box.item));
}

const gnomeRestaurant = {
  id: "gnome_restaurant",
  name: "Gnome Restaurant",
  description: "Delivers gnome dishes it has in the bank for Gianne jnr., around the Stronghold or all over the world, order after order.",
  members: true,
  params: {
    orders: { type: "string", label: "Which jobs to take", options: ["easy", "hard"], default: "easy" },
    deliveries: { type: "number", label: "Deliveries to make (0 = until the dishes are gone)", default: 0, min: 0 },
  },
  onStart({ sdk, state, params, log }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, { facts, log, wanted: facts.tiers[params.orders], tier: facts.tiers[params.orders], reach: new Map(), order: null, made: 0, failed: 0, refusedUntil: 0, missing: null, answer: null, stocked: false, none: new Set() });
  },
  tasks: [
    {
      name: "done",
      when: ({ params, state }) => params.deliveries > 0 && state.made >= params.deliveries,
      run: () => "stop",
    },
    {
      name: "read the box",
      when: ({ sdk, state }) => state.order === null && held(sdk, state.facts.box.item) !== null,
      async run({ sdk, state }) {
        const { read, write } = sdk.client;
        write.useItem(held(sdk, state.facts.box.item).slot, state.facts.box.option);
        const said = () => orderIn(read.getDialog()?.text, state.tier);
        if (await until(sdk, () => said() !== null || !held(sdk, state.facts.box.item), GIVE_TICKS)) {
          Object.assign(state, { order: said(), since: read.tick() });
          // Then it asks whether to tell where the customer is, which `sdk.data` has.
          if (state.order) write.continueDialog();
          if (state.order && (await until(sdk, () => read.getDialog()?.options?.includes(state.facts.box.enough), GIVE_TICKS))) write.clickDialog(read.getDialog().options.indexOf(state.facts.box.enough));
        }
        else if (++state.failed > FRUITLESS) throw new Error("The box does not say who wants what");
      },
    },
    {
      name: "deliver",
      when: ({ sdk, state }) => state.order !== null && held(sdk, state.facts.box.item) !== null,
      async run({ sdk, state, log }) {
        const { read, write } = sdk.client;
        const { dish, customer } = state.order;
        const [x, y, z] = customer.at;
        const me = read.getPlayer();
        const seen = () => read.getNearbyNpcs({ radius: SCENE }).find(({ name }) => name === customer.name);
        if (me.z !== z || apart(me, { x, y }) > SEEK_TICKS) {
          const walked = await walkThere(sdk, customer.at, 2);
          if (!walked.success) {
            // No other job is given before the time of this one is up.
            log(`No way to ${customer.name}: ${walked.message}`);
            state.reach.set(customer.name, false);
            await until(sdk, () => !held(sdk, state.facts.box.item), Math.ceil(state.tier.seconds / TICK_SECONDS));
            return;
          }
        }
        if (!held(sdk, dish) || !held(sdk, state.facts.box.item)) return;
        await until(sdk, () => Boolean(seen()), SEEK_TICKS);
        // Behind a shut door (a room of the Wizards' Tower) no click reaches them: it walks up to them, which opens it.
        if (state.failed && seen()) await sdk.client.actions.walkTo(seen().x, seen().y, 0, { z, timeoutTicks: WALK_UP_TICKS });
        const npc = seen();
        if (npc && held(sdk, dish)) write.useItemOnNpc(held(sdk, dish).slot, npc.index);
        if (npc && (await until(sdk, () => !held(sdk, state.facts.box.item), GIVE_TICKS))) {
          Object.assign(state, { order: null, failed: 0, made: state.made + 1, tier: state.wanted });
          // With a dish gone it stocks up again, or the next order may be for that one.
          state.stocked = state.wanted.dishes.every((one) => held(sdk, one) || state.none.has(one));
          log(`Delivery ${state.made}: ${dish} for ${customer.name}, in ${read.tick() - state.since} ticks`);
        } else if (++state.failed > FRUITLESS) throw new Error(`${customer.name} does not take the ${dish}`);
      },
    },
    {
      name: "too late",
      when: ({ sdk, state }) => state.order !== null && held(sdk, state.facts.box.item) === null,
      run({ state, log }) {
        log(`Too late with the ${state.order.dish} for ${state.order.customer.name}`);
        state.order = null;
      },
    },
    {
      name: "wait for another job",
      when: ({ sdk, state }) => sdk.client.read.tick() < state.refusedUntil,
      async run({ sdk }) {
        await sdk.client.actions.waitForTicks(10);
      },
    },
    {
      name: "take a job",
      when: ({ sdk, state }) => state.stocked === true && state.missing === null && BAG - bag(sdk).length > TIP_SLOTS,
      async run({ sdk, state }) {
        const { gianne } = state.facts;
        await walk(sdk, gianne.at, 3, gianne.name);
        if (await takeJob(sdk, state)) state.failed = 0;
        else if (state.missing === null && state.answer !== null && ++state.failed > FRUITLESS) throw new Error(`${gianne.name} gives no job: ${state.answer}`);
      },
    },
    {
      name: "bank",
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { bank, skill } = state.facts;
        if (read.getSkill(skill.name).level < skill.level) {
          log(`The restaurant asks for ${skill.level} ${skill.name}`);
          return "stop";
        }
        // The very tile: one beside it is off the platform, where the booths cannot be reached.
        await walk(sdk, [bank.x, bank.y, bank.z], 0, "the bank");
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        await actions.depositAll();
        const banked = new Map(read.getBankItems().map(({ name, count }) => [name, count]));
        const fares = FARES.filter(([name]) => banked.has(name));
        const load = spread(state.wanted.dishes, banked, BAG - KEPT_FREE - fares.length);
        for (const [name, amount] of load) await actions.withdrawItem(name, amount);
        for (const [name, amount] of fares) await actions.withdrawItem(name, Math.min(amount, banked.get(name)));
        await actions.closeBank();
        Object.assign(state, { stocked: true, missing: null, none: new Set(state.wanted.dishes.filter((dish) => !banked.has(dish))) });
        if (load.size > 0) return undefined;
        log(`Out of dishes after ${state.made} deliver${state.made === 1 ? "y" : "ies"}`);
        return "stop";
      },
    },
  ],
};

module.exports = { gnomeRestaurant, orderIn, spread };
