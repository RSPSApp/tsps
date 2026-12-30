"use strict";

// The Sorceress's Garden, played as a player plays it who has watched the elementals: it has the apprentice send it in, waits at the gate
// of the best garden its Thieving opens until there is a way past every elemental (Patrols.BotScripts.js), picks the fruit, and after enough of
// them presses the juice and takes it to Osman. The gardens and the rounds are `sdk.data`'s (bossFight("Sorceress's Garden")).

const { apart, inBox, nearest, SCENE, told } = require("./Rounds.BotScripts");
const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { eyesOf, lapOf, phaseOf, unseenWay } = require("./Patrols.BotScripts");

const ACTIVITY = "Sorceress's Garden";
const BEST = "best";
const TRAVEL_TICKS = 3000;
const CLICK_TICKS = 15;
/** From a click on the gate to standing behind it. */
const GATE_TICKS = [2, 3];
/** With less run energy than this it walks the maze: running out of it half way leaves it standing where it did not plan to. */
const RUN_ENERGY = 35;
const LAST_ENERGY = 3;
/** A caught player hears so, and is out of the garden within these ticks. */
const CAUGHT_TICKS = 10;
const BAG = 28;
/** What keeps it running, and how many of them go along. */
const STAMINA = "Stamina potion(4)";
const POTIONS = 2;
const isStamina = /^Stamina potion/;

const items = (sdk, name) => sdk.client.read.getInventory({ notes: false }).filter((item) => item.name === name);
const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);
const at = (loc, [x, y]) => loc.x === x && loc.y === y;

/** The garden it plays: the one asked for, or the best one its level opens. */
const gardenFor = ({ gardens }, level, wanted) => gardens.find(({ name }) => name === wanted) ?? [...gardens].reverse().find((garden) => garden.level <= level) ?? null;

/** A garden's box with the tile behind its gate, which may lie just outside. */
const mazeOf = ({ area, gate: { inside: [x, y] } }) => ({ ...area, minX: Math.min(area.minX, x), maxX: Math.max(area.maxX, x), minY: Math.min(area.minY, y), maxY: Math.max(area.maxY, y) });

/** Whether it is anywhere in the gardens, the middle one included. */
const inside = ({ sdk, state }) => apart(sdk.client.read.getPlayer(), { x: state.facts.hub[0], y: state.facts.hub[1] }) <= SCENE;

/** The elementals in sight, each with its place on its round; one seen for the first time is not known yet. */
function watch({ sdk, state }) {
  const { read, queries } = sdk.client;
  const tick = read.tick();
  const { elementals } = state.garden;
  for (const { id, x, y } of read.getNearbyNpcs({ radius: SCENE })) {
    if (!elementals[id]) continue;
    const guard = state.guards.get(id) ?? {};
    if (!guard.lap) {
      guard.lap = lapOf(elementals[id]);
      const plane = (tile) => ({ ...tile, z: state.garden.area.z });
      guard.eyes = eyesOf(guard.lap, state.facts.sight, (from, to) => queries.projectileClear(read.self(), plane(from), plane(to)));
      state.guards.set(id, guard);
    }
    if (guard.tick === tick) continue;
    const lately = guard.tick === tick - 1;
    const phase = phaseOf(guard.lap, { x, y }, lately ? guard.at : null, lately ? guard.phase : -1);
    Object.assign(guard, { at: { x, y }, tick, phase });
  }
  return [...state.guards.values()].filter((guard) => guard.tick === tick && guard.phase >= 0);
}

/** The tiles beside the tree that can be walked to. */
function besideTree(walk, tree, { width = 1, length = 1 } = {}) {
  return Object.keys(walk).map((name) => { const [x, y] = name.split(",").map(Number); return { x, y }; }).filter(({ x, y }) => {
    const dx = Math.max(tree.x - x, 0, x - (tree.x + width - 1));
    const dy = Math.max(tree.y - y, 0, y - (tree.y + length - 1));
    return dx + dy === 1;
  });
}

const treeOf = ({ sdk, state }) => sdk.client.read.getNearbyLocs({ radius: SCENE }).find(({ id }) => id === state.garden.tree.id);

/** The way to the tree from `from`, with the elementals `later` ticks on, running or walking. */
function wayFrom(ctx, from, run, later = 0) {
  const { sdk, state } = ctx;
  const tree = treeOf(ctx);
  if (!tree) return null;
  state.walk ??= sdk.client.queries.walkMap(state.maze);
  const type = sdk.data.cache.locType(tree.id);
  return unseenWay({
    from, walk: state.walk, goals: besideTree(state.walk, tree, { width: type?.sizeX, length: type?.sizeY }),
    guards: watch(ctx).map(({ eyes, phase }) => ({ eyes, phase: phase + later })), run,
  });
}

const sorceresssGarden = {
  id: "sorceress_s_garden",
  name: "Sorceress's Garden",
  description: "Slips past the elementals of the best garden its Thieving opens, picks the sq'irks, presses them and hands the juice to Osman, trip after trip.",
  members: true,
  params: {
    garden: { type: "string", label: "Garden", default: BEST, options: [BEST, "winter", "spring", "autumn", "summer"] },
    glasses: { type: "number", label: "Glasses of juice to a trip", default: 5, min: 1, max: 13 },
    trips: { type: "number", label: "Trips (0 = forever)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), garden: null, guards: new Map(), walk: null, way: null, trips: 0, picked: 0, caught: 0 });
  },
  tasks: [
    {
      name: "choose the garden",
      when: ({ state }) => !state.garden,
      run({ sdk, state, params, log }) {
        const level = sdk.client.read.getSkill(state.facts.skill.name).level;
        state.garden = gardenFor(state.facts, level, params.garden);
        state.maze = mazeOf(state.garden);
        const { brew } = state.facts;
        const missing = [brew.with, brew.glass].find((name) => !items(sdk, name).length);
        if (state.garden.level > level) log(`The ${state.garden.name} garden asks for ${state.garden.level} ${state.facts.skill.name}`);
        else if (missing) log(`The juice asks for a ${missing.toLowerCase()}`);
        else return undefined;
        return "stop";
      },
    },
    {
      name: "through the maze",
      when: ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.maze),
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { read, write, actions } = sdk.client;
        const { garden } = state;
        const me = read.getPlayer();
        const known = watch(ctx).length;
        const step = state.way?.findIndex(({ x, y }, index) => index === read.tick() - state.wayFrom && x === me.x && y === me.y) ?? -1;
        // Off its way, or an elemental came into sight that the way does not reckon with.
        if (step < 0 || known > state.known) Object.assign(state, { way: wayFrom(ctx, me, state.run && me.runEnergy > LAST_ENERGY), wayFrom: read.tick(), known });
        const now = read.tick() - state.wayFrom;
        const next = state.way?.[now + 1];
        const fruits = items(sdk, garden.fruit).length;
        if (next) {
          if (next.x !== me.x || next.y !== me.y) write.walk(next.x, next.y, state.run);
        } else if (state.way) {
          const tree = treeOf(ctx);
          write.interactLoc(tree.x, tree.y, tree.id, garden.tree.option);
        }
        await actions.waitForTicks(1);
        if (state.way && !next) await until(sdk, () => items(sdk, garden.fruit).length > fruits || !inBox(read.getPlayer(), state.maze), CLICK_TICKS);
        if (inBox(read.getPlayer(), state.maze)) return;
        state.way = null;
        // The fruit is in the pack a tick after the tree sends it back to the middle.
        await actions.waitForTicks(1);
        if (items(sdk, garden.fruit).length > fruits) state.picked += 1;
        else {
          state.caught += 1;
          log(`Seen by an elemental (${state.caught})`);
          await actions.waitForTicks(CAUGHT_TICKS);
        }
      },
    },
    {
      name: "press the juice",
      when: ({ sdk, state }) => {
        const { fruit, fruits } = state.garden;
        const ripe = Math.floor(items(sdk, fruit).length / fruits);
        const glasses = items(sdk, state.facts.brew.glass).length;
        return ripe > 0 && glasses > 0 && (ripe >= Math.min(state.glasses ?? glasses, glasses) || sdk.client.read.getInventory().length >= BAG);
      },
      async run({ sdk, state }) {
        const { read, write } = sdk.client;
        const { garden, facts } = state;
        const before = items(sdk, garden.juice).length;
        write.useItemOnItem(items(sdk, facts.brew.with)[0].slot, items(sdk, garden.fruit)[0].slot);
        if (!(await until(sdk, () => items(sdk, garden.juice).length > before, CLICK_TICKS))) throw new Error(`Could not press the ${garden.fruit}s: ${told(sdk, 1).at(-1)?.text}`);
      },
    },
    {
      name: "take the juice to Osman",
      when: ({ sdk, state }) => items(sdk, state.garden.juice).length > 0 && !items(sdk, state.facts.brew.glass).length,
      async run(ctx) {
        const { sdk, state, log } = ctx;
        const { read, write, actions } = sdk.client;
        const { buyers, exit } = state.facts;
        if (inside(ctx)) {
          const fountain = read.findNearbyLoc(exit.object, { option: exit.option, radius: SCENE });
          write.interactLoc(fountain.x, fountain.y, fountain.id, exit.option);
          await until(sdk, () => !inside(ctx), CLICK_TICKS * 2);
          return;
        }
        const [x, y, z] = buyers.tile;
        const walked = await actions.walkTo(x, y, 3, { z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach ${buyers.npcs[0]}: ${walked.message}`);
        const buyer = nearest(read.getPlayer(), read.getNearbyNpcs({ radius: SCENE }).filter(({ name, options }) => buyers.npcs.includes(name) && options.includes(buyers.option)));
        if (!buyer) throw new Error(`Neither ${buyers.npcs.join(" nor ")} is about`);
        const glasses = items(sdk, state.garden.juice).length;
        write.interactNpc(buyer.index, buyers.option);
        if (!(await until(sdk, () => !items(sdk, state.garden.juice).length, CLICK_TICKS * 2))) return;
        await actions.dismissBlockingUI();
        state.trips += 1;
        log(`Trip ${state.trips}: ${glasses} glasses of ${state.garden.juice}, ${state.picked} picked, seen ${state.caught} times`);
      },
    },
    {
      name: "done",
      when: ({ params, state }) => params.trips > 0 && state.trips >= params.trips,
      run: () => "stop",
    },
    {
      name: "fetch glasses and stamina",
      when: ({ sdk, state, params }) => !inside({ sdk, state }) && items(sdk, state.facts.brew.glass).length < params.glasses,
      async run({ sdk, state, params }) {
        const { actions } = sdk.client;
        const { bank, brew } = state.facts;
        const walked = await actions.walkTo(bank.x, bank.y, 3, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        await actions.withdrawItem(brew.glass, params.glasses - items(sdk, brew.glass).length);
        const potions = sdk.client.read.getInventory({ notes: false }).filter(({ name }) => isStamina.test(name)).length;
        if (potions < POTIONS) await actions.withdrawItem(STAMINA, POTIONS - potions);
        await actions.closeBank();
        if (!items(sdk, brew.glass).length) throw new Error(`No ${brew.glass.toLowerCase()} left in the bank`);
      },
    },
    {
      name: "to the gate",
      when: (ctx) => inside(ctx),
      async run(ctx) {
        const { sdk, state } = ctx;
        const { read, write, actions } = sdk.client;
        const { gate } = state.garden;
        const me = read.getPlayer();
        const [x, y] = gate.tile;
        if (!at(me, gate.tile)) {
          write.walk(x, y);
          await until(sdk, () => at(read.getPlayer(), gate.tile), CLICK_TICKS * 2);
          return;
        }
        if (Supplies.keepRunning(sdk, RUN_ENERGY)) await actions.waitForTicks(1);
        watch(ctx);
        await actions.waitForTicks(1);
        const behind = { x: gate.inside[0], y: gate.inside[1] };
        state.run = read.getPlayer().runEnergy >= RUN_ENERGY;
        if (!watch(ctx).length || !GATE_TICKS.every((later) => wayFrom(ctx, behind, state.run, later))) return;
        const loc = read.getNearbyLocs({ radius: SCENE }).find(({ id }) => id === gate.id);
        write.interactLoc(loc.x, loc.y, loc.id, gate.option);
        for (let waited = 0; waited < CLICK_TICKS && !inBox(read.getPlayer(), state.maze); waited++) {
          await actions.waitForTicks(1);
          watch(ctx);
        }
      },
    },
    {
      name: "have the apprentice send it in",
      async run(ctx) {
        const { sdk, state } = ctx;
        const { read, write, actions } = sdk.client;
        const { entrance } = state.facts;
        const { x, y, z } = entrance.tile;
        state.glasses = items(sdk, state.facts.brew.glass).length;
        // Right into the house: from the street he can't be reached.
        const walked = await actions.walkTo(x, y, 0, { z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the Sorceress's house: ${walked.message}`);
        const inHouse = () => read.getNearbyNpcs({ radius: SCENE }).find(({ name, options }) => name === entrance.npc && options.includes(entrance.option));
        await until(sdk, inHouse, CLICK_TICKS);
        const apprentice = inHouse();
        if (!apprentice) throw new Error("The apprentice is not in");
        write.interactNpc(apprentice.index, entrance.option);
        if (!(await until(sdk, () => inside(ctx), CLICK_TICKS * 2))) throw new Error(`The apprentice sends nobody in who has not helped Osman: ${read.getDialog()?.text ?? ""}`);
        await actions.waitForTicks(1);
      },
    },
  ],
};

module.exports = { sorceresssGarden, _test: { gardenFor } };
