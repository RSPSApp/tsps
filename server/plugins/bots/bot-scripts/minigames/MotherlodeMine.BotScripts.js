"use strict";

// The Motherlode Mine, played as a player plays it: it mines pay-dirt at the nearest vein, feeds the hopper, hammers a wheel loose when
// none turns, and once the sack has no room for another bagful it empties that into the bank. Where things are and what the sack holds is
// `sdk.data`'s (bossFight("Motherlode Mine")).

const { apart, inBox, nearest, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Motherlode Mine";
const BAG = 28;
/** What it works with, kept out of the bank. */
const TOOLS = /pickaxe|hammer/i;
const HAMMER = /hammer/i;
/** Veins near by it weighs by the walk, not as the crow flies. */
const WEIGHED = 6;
const START_TICKS = 12;
const IDLE_TICKS = 8;
const VEIN_TICKS = 200;
const WASH_TICKS = 40;
const STRUT_TICKS = 100;
const SEARCH_TICKS = 15;
const TRAVEL_TICKS = 3000;

const inMine = ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.lair);
const items = (sdk, name) => sdk.client.read.getInventory({ notes: false }).filter((item) => (name instanceof RegExp ? name.test(item.name) : item.name === name));
const sackOf = (sdk, { sack }) => sdk.client.read.getVarbit(sack.varbit);
const roomOf = (sdk, { sack }) => (sdk.client.read.getVarbit(sack.biggerVarbit) > 0 ? sack.biggerHolds : sack.holds);
const locsOf = (sdk, { object, option }) => sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((loc) => loc.name === object && loc.options.includes(option));
const at = (loc, [x, y]) => loc.x === x && loc.y === y;

/** The live vein with the shortest walk. */
function veinFor(sdk, { vein }) {
  const me = sdk.client.read.getPlayer();
  const live = locsOf(sdk, vein).filter((loc) => vein.tiles.some((tile) => at(loc, tile)));
  const walk = (loc) => {
    const { result, tiles } = sdk.client.queries.findPath(loc.x, loc.y);
    return result === "planned" ? tiles : Infinity;
  };
  const [best] = live.sort((a, b) => apart(me, a) - apart(me, b)).slice(0, WEIGHED).map((loc) => ({ loc, steps: walk(loc) })).sort((a, b) => a.steps - b.steps);
  return best && best.steps < Infinity ? best.loc : null;
}

/** Whether the sack is to be emptied before more is mined: another bagful does not fit, or its last visit is not finished. */
function sackDue(sdk, state) {
  if (sackOf(sdk, state.facts) === 0) state.emptying = false;
  if (sackOf(sdk, state.facts) + state.washing > roomOf(sdk, state.facts) - (BAG - items(sdk, TOOLS).length)) state.emptying = true;
  return state.emptying;
}

async function click(sdk, loc, option) {
  sdk.client.write.interactLoc(loc.x, loc.y, loc.id, option);
  await sdk.client.actions.waitForTicks(1);
}

const until = (sdk, condition, ticks) => sdk.client.actions.waitForCondition(condition, ticks).then(() => true, () => false);

const motherlodeMine = {
  id: "motherlode_mine",
  name: "Motherlode Mine",
  description: "Mines pay-dirt on the lower level of the Motherlode Mine, washes it, mends the wheels and banks the ore, sack after sack.",
  members: true,
  params: {
    sacks: { type: "number", label: "Sacks to empty (0 = forever)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), washing: 0, emptying: false, sacks: 0, ores: 0, waited: 0 });
  },
  tasks: [
    {
      name: "done",
      when: ({ params, state }) => params.sacks > 0 && state.sacks >= params.sacks,
      run: () => "stop",
    },
    {
      name: "go to the mine",
      when: (ctx) => !inMine(ctx),
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { skill, bank } = state.facts;
        if (read.getSkill(skill.name).level < skill.level) {
          log(`Pay-dirt asks for ${skill.level} ${skill.name}`);
          return "stop";
        }
        const walked = await actions.walkTo(bank.x, bank.y, 4, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the mine: ${walked.message}`);
        return undefined;
      },
    },
    {
      name: "bank the ore",
      // Its hammer goes along: a wheel jams again soon enough.
      when: ({ sdk, state }) => sdk.client.read.getInventory().some(({ name }) => !TOOLS.test(name) && name !== state.facts.payDirt),
      async run({ sdk, state }) {
        const { read, actions } = sdk.client;
        const { bank } = state.facts;
        await actions.walkTo(bank.x, bank.y, 3, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        for (const name of new Set(read.getInventory().map((item) => item.name))) {
          if (TOOLS.test(name) || name === state.facts.payDirt) continue;
          state.ores += items(sdk, name).length;
          await actions.depositItem(name, -1);
        }
        await actions.closeBank();
      },
    },
    {
      name: "mend a wheel",
      when: ({ sdk, state }) => state.washing > 0 && locsOf(sdk, state.facts.strut).length >= state.facts.strut.count,
      async run({ sdk, state, log }) {
        const { read } = sdk.client;
        const { strut, crates } = state.facts;
        const me = read.getPlayer();
        if (!read.getEquipment().some(({ name }) => HAMMER.test(name)) && !items(sdk, HAMMER).length) {
          const crate = nearest(me, locsOf(sdk, crates).filter((loc) => crates.hammer.some((tile) => at(loc, tile))));
          if (!crate || items(sdk, /./).length >= BAG) throw new Error("Every wheel is jammed and it has no hammer");
          await click(sdk, crate, crates.option);
          await until(sdk, () => items(sdk, HAMMER).length > 0, WASH_TICKS);
          await sdk.client.actions.dismissBlockingUI();
          return;
        }
        const broken = nearest(me, locsOf(sdk, strut));
        await click(sdk, broken, strut.option);
        const mended = await until(sdk, () => !locsOf(sdk, strut).some((loc) => at(loc, [broken.x, broken.y])), STRUT_TICKS);
        if (mended) log("Mended a wheel");
      },
    },
    {
      name: "empty the sack",
      when: ({ sdk, state }) => !items(sdk, state.facts.payDirt).length && sackDue(sdk, state),
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { sack } = state.facts;
        // What is still in the water comes first: a sack that has it all takes one walk less.
        if (state.washing > 0) {
          const before = sackOf(sdk, state.facts);
          if (await until(sdk, () => sackOf(sdk, state.facts) > before, WASH_TICKS)) state.washing = 0;
          else if ((state.waited += 1) > 2) state.washing = 0;
          return;
        }
        state.waited = 0;
        const held = read.getInventory().length;
        const loc = nearest(read.getPlayer(), read.getNearbyLocs({ radius: SCENE }).filter(({ name, options }) => sack.objects.includes(name) && options.includes(sack.option)));
        await click(sdk, loc, sack.option);
        await until(sdk, () => read.getInventory().length > held, SEARCH_TICKS * 2);
        await actions.dismissBlockingUI();
        if (sackOf(sdk, state.facts) > 0) return;
        Object.assign(state, { emptying: false, sacks: state.sacks + 1 });
        log(`Emptied sack ${state.sacks}`);
      },
    },
    {
      name: "feed the hopper",
      when: ({ sdk, state }) => items(sdk, state.facts.payDirt).length > 0 && (sdk.client.read.getInventory().length >= BAG || state.emptying),
      async run({ sdk, state }) {
        const { payDirt, hopper } = state.facts;
        const dirt = items(sdk, payDirt).length;
        const loc = locsOf(sdk, hopper).find((one) => at(one, hopper.tile));
        if (!loc) {
          await sdk.client.actions.walkTo(hopper.tile[0], hopper.tile[1], 3);
          return;
        }
        const before = sackOf(sdk, state.facts);
        await click(sdk, loc, hopper.option);
        await until(sdk, () => items(sdk, payDirt).length < dirt, WASH_TICKS);
        await sdk.client.actions.dismissBlockingUI();
        const fed = dirt - items(sdk, payDirt).length;
        // Nothing taken: the last batch is still in the water, or the sack is full.
        if (fed === 0) {
          if (!(await until(sdk, () => sackOf(sdk, state.facts) > before, WASH_TICKS))) state.emptying = sackOf(sdk, state.facts) > 0;
          else state.washing = 0;
          return;
        }
        Object.assign(state, { washing: fed, sackBefore: sackOf(sdk, state.facts) });
      },
    },
    {
      name: "mine",
      async run({ sdk, state }) {
        const { read, actions } = sdk.client;
        const { vein, payDirt } = state.facts;
        await actions.dismissBlockingUI();
        const loc = veinFor(sdk, state.facts);
        if (!loc) {
          await actions.waitForTicks(START_TICKS);
          return;
        }
        await click(sdk, loc, vein.option);
        const walk = sdk.client.queries.findPath(loc.x, loc.y).tiles ?? 0;
        let gained = read.tick() + walk + START_TICKS;
        let dirt = items(sdk, payDirt).length;
        const giveUp = read.tick() + VEIN_TICKS;
        while (read.tick() < giveUp) {
          await actions.waitForTicks(1);
          if (state.washing > 0 && sackOf(sdk, state.facts) > state.sackBefore) state.washing = 0;
          if (read.getInventory().length >= BAG || !locsOf(sdk, vein).some((one) => at(one, [loc.x, loc.y]))) break;
          const now = items(sdk, payDirt).length;
          if (now > dirt || read.getPlayer().animation > 0) gained = Math.max(gained, read.tick() + IDLE_TICKS);
          dirt = now;
          if (read.tick() > gained) break;
        }
      },
    },
  ],
};

module.exports = { motherlodeMine, _test: { sackDue, veinFor } };
