"use strict";

// Golem crafting, worked as a player works it: a bag of furs from the bank, then on Wyrmscraig sunstone from the monolith, a base on a free
// plinth, its four sides shaped, a core and a fur in, and the golem's gift picked up, until the furs are gone. Where the plinths are, what a
// golem takes and what its varbits say is `sdk.data`'s (bossFight("Golem crafting")).

const { apart, nearest, rub, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Golem crafting";
/** What it works with, and what it travels with, by how the name begins. */
const HAMMER = "Hammer";
const toolsOf = ({ chisel, travel }) => [chisel, HAMMER, travel.there.item, travel.back.item];
/** Furs for one trip: the rest of the bag is for four sunstones, a core and a gift. */
const FURS_CARRIED = 18;
/** Near enough to the plinths to see them. */
const AT_WORK = 20;
const TRAVEL_TICKS = 3000;
const ACT_TICKS = 6;
const MINE_TICKS = 200;
/** A side takes twenty ticks, or fifteen when it is clicked along. */
const SIDE_TICKS = 30;
const CLICK_EVERY = 2;
const WALK_TICKS = 12;
const FRUITLESS = 8;

const BESIDE = { north: [0, 1], east: [1, 0], south: [0, -1], west: [-1, 0] };

const held = (sdk, name) => sdk.client.read.getInventory({ notes: false }).filter((item) => item.name === name).length;
const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);
const furIn = (sdk, { furs }) => furs.find((name) => held(sdk, name) > 0) ?? null;
const spot = ({ at }) => ({ x: at[0], y: at[1] });
const atWork = (sdk, { plinths }) => {
  const me = sdk.client.read.getPlayer();
  return me.z === plinths[0].at[2] && apart(me, spot(plinths[0])) <= AT_WORK;
};
const owns = (sdk, start) => [...sdk.client.read.getInventory({ notes: false }), ...sdk.client.read.getEquipment()].some(({ name }) => name.startsWith(start));

/** The plinths as they stand: `stage` 0 empty, 1 to 4 a base with so many sides less one shaped, 5 ready for its core. */
function plinthsOf(sdk, { plinths, strokes, options }) {
  const locs = sdk.client.read.getNearbyLocs({ radius: SCENE });
  return plinths.map((plinth) => ({
    ...plinth,
    stage: sdk.client.read.getVarbit(plinth.stage),
    open: plinth.sides.filter(({ progress }) => sdk.client.read.getVarbit(progress) < strokes).map(({ name }) => name),
    loc: locs.find((loc) => loc.x === plinth.at[0] && loc.y === plinth.at[1] && loc.options.some((option) => Object.values(options).includes(option))),
  }));
}

/** What to do next: finish what stands, shape what is begun, begin a new one with the stone for it, or mine. */
function next({ stages, stones, cores, base }) {
  const working = stages.some((stage) => stage > 0);
  if (stages.includes(5)) return cores > 0 ? "core" : stones > 0 ? "chisel" : "mine";
  if (working) return "shape";
  if (cores === 0 && stones > base) return "chisel";
  return cores > 0 && stones >= base ? "start" : "mine";
}

/** Steps onto the tile beside a plinth on this side; whether it stands there. */
async function stand(sdk, plinth, side) {
  const { read, write } = sdk.client;
  const tile = { x: plinth.at[0] + BESIDE[side][0], y: plinth.at[1] + BESIDE[side][1] };
  const there = () => apart(read.getPlayer(), tile) === 0;
  if (!there()) write.walk(tile.x, tile.y);
  return there() || until(sdk, there, WALK_TICKS);
}

const jobs = {
  async mine({ sdk, state }, { cores, stages }) {
    const { stone, base } = state.facts;
    const wanted = (stages.includes(5) ? 0 : base) + (cores > 0 ? 0 : 1);
    const loc = sdk.client.read.findNearbyLoc(stone.object, { option: stone.option, radius: SCENE });
    if (!loc) return false;
    sdk.client.write.interactLoc(loc.x, loc.y, loc.id, stone.option);
    const before = held(sdk, stone.item);
    await until(sdk, () => held(sdk, stone.item) >= wanted || sdk.client.read.getInventory().length >= 28, MINE_TICKS);
    return held(sdk, stone.item) > before;
  },
  async chisel({ sdk, state }) {
    const { chisel, stone, core } = state.facts;
    const bag = sdk.client.read.getInventory({ notes: false });
    sdk.client.write.useItemOnItem(bag.find(({ name }) => name === chisel).slot, bag.find(({ name }) => name === stone.item).slot);
    return until(sdk, () => held(sdk, core.item) > 0, ACT_TICKS);
  },
  async start({ sdk, state }, { plinths }) {
    // The last golem stands on its plinth for a while: the other one first.
    const [plinth] = plinths.filter(({ loc }) => loc).sort((a, b) => Number(a.at === state.last) - Number(b.at === state.last));
    if (!plinth) return false;
    sdk.client.write.interactLoc(plinth.loc.x, plinth.loc.y, plinth.loc.id, state.facts.options.start);
    const varbit = state.facts.plinths.find(({ at }) => at === plinth.at).stage;
    return until(sdk, () => sdk.client.read.getVarbit(varbit) > 0, WALK_TICKS);
  },
  async shape({ sdk, state }, { plinths }) {
    const { read, write, actions } = sdk.client;
    const plinth = plinths.find(({ stage }) => stage > 0);
    const me = read.getPlayer();
    const beside = plinth.open.map((name) => ({ name, x: plinth.at[0] + BESIDE[name][0], y: plinth.at[1] + BESIDE[name][1] }));
    const side = nearest(me, beside);
    if (!side || !plinth.loc || !(await stand(sdk, plinth, side.name))) return false;
    const { progress } = plinth.sides.find(({ name }) => name === side.name);
    const before = read.getVarbit(progress);
    for (let tick = 0; tick < SIDE_TICKS && read.getVarbit(progress) < state.facts.strokes; tick++) {
      // Clicking along brings each stroke forward by a tick.
      if (tick % CLICK_EVERY === 0) write.interactLoc(plinth.loc.x, plinth.loc.y, plinth.loc.id, state.facts.options.shape);
      await actions.waitForTicks(1);
    }
    return read.getVarbit(progress) > before;
  },
  async core({ sdk, state, log }, { plinths }) {
    const { read, write } = sdk.client;
    const plinth = plinths.find(({ stage }) => stage === 5);
    const fur = furIn(sdk, state.facts);
    if (!plinth.loc || !(await stand(sdk, plinth, plinth.front))) return false;
    write.interactLoc(plinth.loc.x, plinth.loc.y, plinth.loc.id, state.facts.options.core);
    const cores = held(sdk, state.facts.core.item);
    if (!(await until(sdk, () => held(sdk, state.facts.core.item) < cores, ACT_TICKS))) return false;
    state.last = plinth.at;
    state.made += 1;
    log(`Golem ${state.made}, with a ${fur}`);
    return true;
  },
};

/** Picks up what a golem left. */
async function takeGifts(sdk, { gifts }) {
  const { read, write } = sdk.client;
  const gift = read.getGroundItems({ radius: AT_WORK }).find(({ name }) => gifts.includes(name));
  if (!gift || read.getInventory().length >= 28) return false;
  const before = held(sdk, gift.name);
  write.pickup(gift.x, gift.y, gift.id);
  return until(sdk, () => held(sdk, gift.name) > before, WALK_TICKS);
}

const golemCrafting = {
  id: "golem_crafting",
  name: "Golem crafting",
  description: "Mines sunstone on Wyrmscraig and makes golems of it, a bag of furs at a time, picks up what they give and banks it.",
  members: true,
  params: {
    golems: { type: "number", label: "Golems to make (0 = until the furs are gone)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), made: 0, failed: 0, last: null, checked: false });
  },
  tasks: [
    {
      name: "check the levels",
      when: ({ state }) => !state.checked,
      run({ sdk, state, log }) {
        const { skill, stone } = state.facts;
        const lacks = [skill, stone.skill].find(({ name, level }) => sdk.client.read.getSkill(name).level < level);
        state.checked = true;
        if (!lacks) return undefined;
        log(`Golems ask for ${lacks.level} ${lacks.name}`);
        return "stop";
      },
    },
    {
      name: "take the gifts",
      when: ({ sdk, state }) => atWork(sdk, state.facts) && sdk.client.read.getGroundItems({ radius: AT_WORK }).some(({ name }) => state.facts.gifts.includes(name)) && sdk.client.read.getInventory().length < 28,
      run: async ({ sdk, state }) => void (await takeGifts(sdk, state.facts)),
    },
    {
      name: "make golems",
      when: ({ sdk, state, params }) => furIn(sdk, state.facts) !== null && toolsOf(state.facts).slice(0, 2).every((tool) => owns(sdk, tool)) && !(params.golems > 0 && state.made >= params.golems),
      async run(ctx) {
        const { sdk, state } = ctx;
        const { facts } = state;
        if (!atWork(sdk, facts)) {
          const [x, y, z] = facts.stone.at;
          await rub(sdk, facts.travel.there);
          const walked = await sdk.client.actions.walkTo(x, y, 3, { z, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach the plinths: ${walked.message}`);
          return;
        }
        const plinths = plinthsOf(sdk, facts);
        const seen = { plinths, stages: plinths.map(({ stage }) => stage), stones: held(sdk, facts.stone.item), cores: held(sdk, facts.core.item), base: facts.base };
        const does = next(seen);
        if (await jobs[does](ctx, seen)) state.failed = 0;
        else if (++state.failed > FRUITLESS) throw new Error(`Nothing comes of it: ${does}`);
        else await sdk.client.actions.waitForTicks(2);
      },
    },
    {
      name: "bank and take more furs",
      async run({ sdk, state, params, log }) {
        const { read, actions } = sdk.client;
        const { facts } = state;
        const { x, y, z } = facts.bank;
        if (apart(read.getPlayer(), facts.bank) > AT_WORK) await rub(sdk, facts.travel.back);
        const walked = await actions.walkTo(x, y, 4, { z, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        await actions.depositAll();
        const done = params.golems > 0 && state.made >= params.golems;
        const stock = read.getBankItems();
        const short = done ? [] : toolsOf(facts).filter((tool) => !owns(sdk, tool) && !stock.some(({ name }) => name.startsWith(tool)));
        const furs = facts.furs.flatMap((name) => stock.filter((item) => item.name === name));
        if (done || short.length || !furs.length) {
          await actions.closeBank();
          if (!done) log(short.length ? `It has no ${short.join(", no ").replace(/\(/g, "")}` : `Out of furs after ${state.made} golem${state.made === 1 ? "" : "s"}`);
          return "stop";
        }
        for (const tool of toolsOf(facts)) if (!owns(sdk, tool)) await actions.withdrawItem(stock.find(({ name }) => name.startsWith(tool)).name, 1);
        let room = FURS_CARRIED;
        for (const { name, count } of furs) {
          if (room <= 0) break;
          await actions.withdrawItem(name, Math.min(room, count));
          room -= count;
        }
        await actions.closeBank();
        if (!furIn(sdk, facts)) throw new Error("The bank gives no furs");
        return undefined;
      },
    },
  ],
};

module.exports = { golemCrafting, next };
