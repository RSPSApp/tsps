"use strict";

// The Tithe Farm, played as a player plays it: seeds from the table, then a loop of plots that it plants, waters at every stage and
// harvests, always at the plant that has waited longest, with the cans filled in the quiet moments, until the sack has its fruit.
// The plots, crops and what the sack holds are `sdk.data`'s (bossFight("Tithe Farm")); how a plant is doing shows in its own options.

const { apart, nearest, takeWay, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Tithe Farm";
const EMPTY_CAN = "Watering can";
const FULL_CAN = /^Watering can\([1-8]\)$|^Gricoller's can$/;
const DIBBER = "Seed dibber";
/** A plot as it is empty, growing or lost. */
const PLOT = /patch$|seedling$|plant$/;
/** Seeds for a sack and the plants that die; without an end, enough for a long day. */
const SPARE_SEEDS = 20;
const MANY_SEEDS = 1000;
const WORK_TICKS = 8;
const FILL_TICKS = 4;
const TABLE_TICKS = 20;
const TRAVEL_TICKS = 3000;
/** Plots this far apart in x share a lane, and are worked together. */
const LANE = 2;

const items = (sdk, name) => sdk.client.read.getInventory({ notes: false }).filter((item) => (name instanceof RegExp ? name.test(item.name) : item.name === name));
const count = (sdk, name) => items(sdk, name).reduce((sum, item) => sum + item.count, 0);
const inField = ({ sdk, state }) => {
  const { x, y, z } = sdk.client.read.getPlayer();
  return z === 0 && state.facts.field.some(([minX, maxX, minY, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY);
};
const keyOf = ([x, y]) => `${x},${y}`;
const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);

/** The nearest loc on one of `tiles` that `fits`. */
const standing = (sdk, tiles, fits) => nearest(sdk.client.read.getPlayer(), sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((loc) => fits(loc) && tiles.some(([x, y]) => loc.x === x && loc.y === y)));

/** The plots in the order they are worked: lane by lane, two columns to a lane, down one and up the next. */
function route(plots) {
  const columns = [...new Set(plots.map(([x]) => x))].sort((a, b) => a - b);
  const laneOf = ([x]) => Math.floor(columns.indexOf(x) / LANE);
  return [...plots].sort((a, b) => laneOf(a) - laneOf(b) || (laneOf(a) % 2 ? a[1] - b[1] : b[1] - a[1]) || a[0] - b[0]);
}

/**
 * The next plot to work and what to do there, or null while everything grows. `plots` are `{ key, does, since }` in working order, `does`
 * being "water", "harvest", "clear", "plant" or null. The plot it is at is finished first, then what has waited longest, water before fruit.
 */
function choose(plots, { at = null, planting = true } = {}) {
  const wanted = plots.filter(({ does }) => does && (does !== "plant" || planting));
  const here = wanted.find(({ key }) => key === at);
  if (here) return here;
  const oldest = (does) => wanted.filter((plot) => plot.does === does).sort((a, b) => a.since - b.since)[0];
  return oldest("water") ?? oldest("harvest") ?? oldest("clear") ?? wanted[0] ?? null;
}

/** How every plot it works is doing, as its loc shows it. */
function look({ sdk, state }) {
  const { patch, growth } = state.facts;
  const tick = sdk.client.read.tick();
  const locs = new Map(sdk.client.read.getNearbyLocs({ radius: SCENE }).filter(({ name }) => PLOT.test(name)).map((loc) => [keyOf([loc.x, loc.y]), loc]));
  return state.plots.map((tile) => {
    const key = keyOf(tile);
    const loc = locs.get(key);
    if (!loc) return { key, does: null, since: tick };
    if (state.seen.get(key)?.id !== loc.id) state.seen.set(key, { id: loc.id, since: tick });
    const does = loc.name === patch ? "plant" : ["water", "harvest", "clear"].find((what) => loc.options.includes(growth[what])) ?? null;
    return { key, loc, does, growing: loc.name !== patch && does !== "clear", since: state.seen.get(key).since };
  });
}

const titheFarm = {
  id: "tithe_farm",
  name: "Tithe Farm",
  description: "Plants, waters and harvests the best crop its level allows at the Tithe Farm, and fills the farmer's sack with the fruit, sack after sack.",
  members: true,
  params: {
    sacks: { type: "number", label: "Sacks to fill (0 = forever)", default: 0, min: 0 },
    plots: { type: "number", label: "Plants to keep going at once", default: 16, min: 1, max: 25 },
  },
  onStart({ sdk, state, params }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    const plots = route(facts.plots).slice(0, params.plots);
    Object.assign(state, { facts, plots, seen: new Map(), at: null, sacks: 0, crop: null });
  },
  tasks: [
    {
      name: "leave with the sacks filled",
      when: ({ params, state }) => params.sacks > 0 && state.sacks >= params.sacks,
      async run(ctx) {
        if (!inField(ctx)) return "stop";
        await takeWay(ctx, ctx.state.facts.entrance, () => !inField(ctx));
        return undefined;
      },
    },
    {
      name: "get seeds and go in",
      when: (ctx) => !inField(ctx),
      async run(ctx) {
        const { sdk, state, params, log } = ctx;
        const { read, write, actions } = sdk.client;
        const { crops, table, entrance, sack } = state.facts;
        const level = read.getSkill("farming").level;
        state.crop = [...crops].reverse().find((crop) => crop.level <= level);
        if (!state.crop || !items(sdk, DIBBER).length || !items(sdk, /^Watering can|^Gricoller's can$/).length) {
          log(state.crop ? "The farm asks for a seed dibber and watering cans" : `The farm asks for ${crops[0].level} farming`);
          return "stop";
        }
        const [x, y, z] = table.tile;
        const walked = await actions.walkTo(x, y, 2, { z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the farm: ${walked.message}`);
        if (!count(sdk, state.crop.seed)) {
          const loc = read.findNearbyLoc(table.object, { option: table.option });
          if (!loc) throw new Error("No seed table in sight");
          write.interactLoc(loc.x, loc.y, loc.id, table.option);
          await until(sdk, () => read.getDialog()?.options?.includes(state.crop.choice), TABLE_TICKS);
          write.clickDialog(read.getDialog()?.options?.indexOf(state.crop.choice) ?? 0);
          await actions.waitForTicks(2);
          write.countDialog(params.sacks > 0 ? params.sacks * (sack.holds + SPARE_SEEDS) : MANY_SEEDS);
          if (!(await until(sdk, () => count(sdk, state.crop.seed) > 0, TABLE_TICKS))) throw new Error("The table gave no seeds");
        }
        await takeWay(ctx, entrance, () => inField(ctx));
        Object.assign(state, { seen: new Map(), at: null });
        return undefined;
      },
    },
    {
      name: "farm",
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { read, write, actions } = sdk.client;
        const { sack, barrel, crops } = state.facts;
        // Picked up again in the field, it goes on with the crop it carries.
        state.crop ??= crops.find(({ seed, fruit }) => count(sdk, seed) || count(sdk, fruit)) ?? crops[0];
        const { seed, fruit } = state.crop;
        const plots = look(ctx);
        const growing = plots.filter((plot) => plot.growing).length;
        const carried = count(sdk, fruit);
        const missing = sack.holds - read.getVarbit(sack.varbit) - carried;
        const act = async (loc, click, done, ticks = WORK_TICKS) => {
          const walk = apart(read.getPlayer(), loc);
          click();
          return until(sdk, done, ticks + walk);
        };

        const seeds = count(sdk, seed);
        // The sack is full with this, or nothing more will grow.
        if (carried > 0 && (missing <= 0 || (!growing && !seeds))) {
          const loc = standing(sdk, sack.tiles, ({ options }) => options.includes(sack.option));
          if (loc && await act(loc, () => write.interactLoc(loc.x, loc.y, loc.id, sack.option), () => count(sdk, fruit) < carried) && missing <= 0) {
            state.sacks += 1;
            log(`Filled sack ${state.sacks}: ${read.getVarbit(sack.pointsVarbit)} points`);
          }
          await actions.dismissBlockingUI();
          return;
        }

        const next = choose(plots, { at: state.at, planting: seeds > 0 && growing < missing });
        const empty = items(sdk, EMPTY_CAN);
        const dry = !items(sdk, FULL_CAN).length;
        if (empty.length && (dry || !next)) {
          const loc = standing(sdk, barrel.tiles, ({ name }) => name === barrel.object);
          if (!loc) throw new Error("No water barrel in sight");
          // One click fills every empty can, one after the other.
          await act(loc, () => write.useItemOnLoc(empty[0].slot, loc.x, loc.y, loc.id), () => !items(sdk, EMPTY_CAN).length, empty.length * FILL_TICKS + WORK_TICKS);
          return;
        }
        if (!next) {
          if (!growing && !seeds) {
            // Out of seeds: it goes out for more.
            await takeWay(ctx, state.facts.entrance, () => !inField(ctx));
            return;
          }
          await actions.waitForTicks(1);
          return;
        }
        const { loc, key, does } = next;
        const changed = () => look(ctx).find((plot) => plot.key === key).loc?.id !== loc.id;
        const click = does === "plant"
          ? () => write.useItemOnLoc(items(sdk, seed)[0].slot, loc.x, loc.y, loc.id)
          : () => write.interactLoc(loc.x, loc.y, loc.id, state.facts.growth[does]);
        state.at = await act(loc, click, changed) ? key : null;
      },
    },
  ],
};

module.exports = { titheFarm, _test: { choose, route } };
