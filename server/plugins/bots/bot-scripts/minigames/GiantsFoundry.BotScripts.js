"use strict";

// The Giants' Foundry, worked as a player works it: a commission from Kovac, the mould that suits its two words, two metals mixed half and half in
// the crucible, and the preform under the tool each stage wants, warmed in the lava or cooled in the waterfall to stay in that tool's heat. What the
// preform needs next is on the player's own screen (varbits); the moulds, metals and tools are `sdk.data`'s (bossFight("Giants' Foundry")).

const Supplies = require("../boss-fighter/Supplies.BotScripts");
const { talk, ask, takeWay, inBox, nearest, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Giants' Foundry";
const WALK_TICKS = 25;
const TALK_TICKS = 40;
/** The metal takes some ticks to run into the mould. */
const POUR_TICKS = 20;
/** Clicks in a row that come to nothing before it gives up. */
const FRUITLESS = 6;
/** A tool or a pool that changes nothing for so long is clicked again. */
const IDLE_TICKS = 9;
/** Heat to spare inside the edge of a tool's zone, and how much of the last tick's change comes again while it walks off. */
const MARGIN = 12;
const OVERRUN = 2.2;
/** A sword this far into its shaping takes no longer than so many ticks. */
const SHAPE_TICKS = 1500;

/** The slots of what is held: a weapon and a shield. */
const HANDS = [3, 5];

const me = (sdk) => sdk.client.read.getPlayer();
const held = (sdk, name) => sdk.client.read.getInventory({ notes: false }).filter((item) => item.name === name).reduce((sum, { count }) => sum + count, 0);
const worn = (sdk, name) => sdk.client.read.getEquipment().some((item) => item.name === name);
const shows = (sdk, varbit) => sdk.client.read.getVarbit(varbit);

function station(sdk, object, option) {
  return nearest(me(sdk), sdk.client.read.getNearbyLocs({ radius: SCENE }).filter((near) => near.name === object && near.options.includes(option)));
}

/** Clicks a station and waits for what comes of it. */
async function click(sdk, object, option, done, ticks = WALK_TICKS) {
  const loc = station(sdk, object, option);
  if (!loc) throw new Error(`No ${object} in sight`);
  sdk.client.write.interactLoc(loc.x, loc.y, loc.id, option);
  return sdk.client.actions.waitForCondition(done, ticks).then(() => true, () => false);
}

/** The bars to melt: half and half of the two best metals it has for that, else a full load of the best one. */
function bestAlloy(sdk, { metals, crucible: { capacity } }, owned) {
  const { level } = sdk.client.read.getSkill("smithing");
  const known = metals.filter((metal) => metal.level <= level).reverse();
  const half = known.filter(({ bar }) => owned(bar) >= capacity / 2).slice(0, 2);
  const whole = known.find(({ bar }) => owned(bar) >= capacity);
  if (half.length === 2) return half.map(({ bar }) => ({ name: bar, amount: capacity / 2 }));
  return whole ? [{ name: whole.bar, amount: capacity }] : null;
}

/** The part of each tab that suits the commission best, of those it knows and can handle. */
function bestParts(sdk, { moulds, varbits }) {
  const { level } = sdk.client.read.getSkill("smithing");
  const words = varbits.words.map((varbit) => moulds.words[shows(sdk, varbit)]);
  const suits = (part) => words.reduce((sum, { of, less }) => sum + Math.max(0, less ? -part[of] : part[of]), 0);
  return moulds.parts.map(({ list }) => list.filter((part) => part.level <= level && (part.unlock === null || shows(sdk, part.unlock) > 0)).sort((a, b) => suits(b) - suits(a))[0]);
}

/** Where the shaping stands: the stage's tool, the heat it works in and how far the stage has to go. */
function stageNow(sdk, facts) {
  const { varbits, stages, tools, zone, finished } = facts;
  const difficulty = shows(sdk, varbits.difficulty);
  const completion = shows(sdk, varbits.completion);
  const count = stages.findLast(({ from }) => difficulty >= from).count;
  const stage = Math.min(count - 1, Math.floor((completion * count) / finished));
  const tool = tools[stage === 0 ? 0 : shows(sdk, varbits.seeds + stage - 1)];
  const width = zone.widest - Math.trunc(difficulty * zone.narrower);
  const start = tool.centre - Math.trunc(width / 2);
  return { tool, start, end: start + width, left: ((stage + 1) * finished) / count - completion, completion, temperature: shows(sdk, varbits.temperature) };
}

/** The heat to start a stage at: enough for what is left of it, or as much as its zone holds. */
function wantedHeat({ tool, start, end, left }) {
  const change = Math.ceil(left / tool.progress) * tool.heat;
  // A tool that cools the preform starts hot, one that heats it starts cold; a short stage starts in the middle of what does.
  return change < 0 ? Math.min(end - MARGIN, start + MARGIN - change) : Math.max(start + MARGIN, end - MARGIN - change);
}

/** Works the preform until it is finished or ruined. */
async function shape(sdk, facts) {
  const { read, write, actions } = sdk.client;
  const { varbits, finished, heater, cooler, sweetSpot } = facts;
  const over = () => shows(sdk, varbits.completion) >= finished || shows(sdk, varbits.quality) <= 0 || !worn(sdk, facts.preform);
  const use = ({ object, option }) => { const loc = station(sdk, object, option); if (loc) write.interactLoc(loc.x, loc.y, loc.id, option); };
  let job = null, target = 0, changedAt = read.tick(), before = null, spotSeen = read.tick();
  for (let ticks = 0; ticks < SHAPE_TICKS && !over(); ticks++) {
    const now = stageNow(sdk, facts);
    const step = before ? now.temperature - before.temperature : 0;
    if (!before || now.completion !== before.completion || Math.abs(step) > 1) changedAt = read.tick();
    const fits = now.temperature > now.start && now.temperature < now.end;
    // The next blow, wherever it lands, still finds the preform in the zone.
    const lasts = fits && now.temperature + now.tool.heat > now.start && now.temperature + now.tool.heat < now.end;
    const warming = job === heater || job === cooler;
    const reached = warming && (job === heater ? now.temperature + step * OVERRUN >= target : now.temperature + step * OVERRUN <= target);
    let next = job;
    if (warming) {
      if (reached) next = now.tool;
    } else if (job !== now.tool || !lasts) {
      target = wantedHeat(now);
      next = lasts || (fits && now.left <= now.tool.progress) ? now.tool : now.temperature < target ? heater : cooler;
    }
    const spot = read.getWidgetScripts().findLast(({ scriptId }) => scriptId === sweetSpot.script);
    const quick = next === job && job === now.tool && spot?.args[0] === sweetSpot.open && spot.tick > spotSeen;
    if (quick) spotSeen = spot.tick;
    if (next !== job || quick || read.tick() - changedAt > IDLE_TICKS) {
      if (read.getDialog()) await actions.dismissBlockingUI();
      use(next);
      job = next;
      changedAt = read.tick();
    }
    before = now;
    await actions.waitForTicks(1);
  }
}

const giantsFoundry = {
  id: "giants_foundry",
  name: "Giants' Foundry",
  description: "Makes giant swords for Kovac in the Giants' Foundry: takes commissions, sets the mould, melts bars from the bank and works the preform with the right tool at the right heat.",
  members: true,
  params: {
    swords: { type: "number", label: "Swords to make (0 = until the bars are gone)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), made: 0, failed: 0 });
  },
  tasks: [
    {
      name: "to the foundry",
      when: ({ sdk, state }) => !inBox(me(sdk), state.facts.room),
      async run({ sdk, state, log }) {
        const { entrance, room } = state.facts;
        if (!(await takeWay({ sdk, log }, entrance, () => inBox(me(sdk), room), { ticks: WALK_TICKS }))) return "stop";
        return undefined;
      },
    },
    {
      name: "hand in the sword",
      when: ({ sdk, state: { facts } }) => worn(sdk, facts.preform) && (shows(sdk, facts.varbits.completion) >= facts.finished || shows(sdk, facts.varbits.quality) <= 0),
      async run({ sdk, state, params, log }) {
        const { kovac, preform, varbits } = state.facts;
        const quality = shows(sdk, varbits.quality);
        await sdk.client.actions.dismissBlockingUI();
        await ask(sdk, { npc: kovac.name, option: kovac.handIn });
        if (!(await talk(sdk, [], () => !worn(sdk, preform), TALK_TICKS))) {
          if (++state.failed > FRUITLESS) throw new Error("Kovac does not take the sword");
          return undefined;
        }
        Object.assign(state, { made: state.made + 1, failed: 0 });
        log(`Sword ${state.made}, of quality ${quality}, is Kovac's`);
        // His report, and whether it wants another commission.
        const enough = params.swords > 0 && state.made >= params.swords;
        const { read, actions } = sdk.client;
        await actions.waitForCondition(() => read.getDialog() !== null, FRUITLESS).catch(() => null);
        await talk(sdk, [enough ? "No." : "Yes."], () => read.getDialog() === null, TALK_TICKS);
        return enough ? "stop" : undefined;
      },
    },
    {
      name: "take the preform",
      when: ({ sdk, state: { facts } }) => shows(sdk, facts.varbits.stored) === 1,
      async run({ sdk, state }) {
        const { storage, preform } = state.facts;
        if (!(await click(sdk, storage, "Take-preform", () => worn(sdk, preform))) && ++state.failed > FRUITLESS) throw new Error("It cannot take the preform");
      },
    },
    {
      name: "shape the preform",
      when: ({ sdk, state: { facts } }) => worn(sdk, facts.preform),
      run: ({ sdk, state }) => shape(sdk, state.facts),
    },
    {
      name: "take a commission",
      when: ({ sdk, state: { facts } }) => shows(sdk, facts.varbits.words[0]) === 0,
      async run({ sdk, state }) {
        const { kovac, varbits } = state.facts;
        await ask(sdk, { npc: kovac.name, option: kovac.commission });
        if (shows(sdk, varbits.words[0]) === 0 && ++state.failed > FRUITLESS) throw new Error("Kovac gives no commission");
        await sdk.client.actions.dismissBlockingUI();
      },
    },
    {
      name: "pick up the preform",
      when: ({ sdk, state: { facts: { varbits, jig } } }) => shows(sdk, varbits.mould) >= jig.states.poured,
      async run({ sdk, state }) {
        const { jig, preform, varbits, water, gloves } = state.facts;
        const cooled = shows(sdk, varbits.mould) === jig.states.cooled;
        if (!cooled && !gloves.some((name) => worn(sdk, name)) && held(sdk, water) === 0) await Supplies.restock(sdk, [{ name: water, amount: 1 }]);
        // The preform takes both hands.
        for (const { slot, name } of sdk.client.read.getEquipment()) if (HANDS.includes(slot) && name !== preform) await sdk.client.actions.unequipItem(name);
        const taken = await click(sdk, cooled ? jig.cooled : jig.poured, "Pick-up", () => worn(sdk, preform));
        if (!taken && ++state.failed > FRUITLESS) throw new Error("It cannot pick the preform up");
      },
    },
    {
      name: "set the mould",
      when: ({ sdk, state: { facts: { varbits, jig } } }) => shows(sdk, varbits.mould) === jig.states.empty,
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { jig, moulds, varbits } = state.facts;
        const component = (child) => (moulds.interface << 16) | child;
        await click(sdk, jig.empty, "Setup", () => read.isInterfaceOpen(moulds.interface));
        for (const [tab, part] of bestParts(sdk, state.facts).entries()) {
          write.clickComponentWithOption(component(moulds.tabs), 1, tab * moulds.slotsPerTab);
          await actions.waitForCondition(() => shows(sdk, varbits.tab) === tab, FRUITLESS).catch(() => null);
          write.clickComponentWithOption(component(moulds.list), 1, (part.number - 1) * moulds.slotsPerPart);
          await actions.waitForCondition(() => shows(sdk, moulds.parts[tab].varbit) === part.number, FRUITLESS).catch(() => null);
        }
        write.clickComponent(component(moulds.set));
        await actions.waitForCondition(() => shows(sdk, varbits.mould) !== jig.states.empty, FRUITLESS).catch(() => null);
        if (shows(sdk, varbits.mould) === jig.states.empty && ++state.failed > FRUITLESS) throw new Error("It cannot set the mould");
      },
    },
    {
      name: "pour the metal",
      when: ({ sdk, state: { facts } }) => molten(sdk, facts) >= facts.crucible.capacity,
      async run({ sdk, state }) {
        const { crucible, varbits, jig } = state.facts;
        await sdk.client.actions.dismissBlockingUI();
        if (!(await click(sdk, crucible.full, "Pour", () => shows(sdk, varbits.mould) >= jig.states.poured, WALK_TICKS + POUR_TICKS)) && ++state.failed > FRUITLESS) throw new Error("It cannot pour the metal");
      },
    },
    {
      name: "melt the bars",
      when: ({ sdk, state: { facts } }) => facts.metals.some(({ bar }) => held(sdk, bar) > 0),
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { crucible, metals } = state.facts;
        const metal = metals.findLast(({ bar }) => held(sdk, bar) > 0);
        const before = held(sdk, metal.bar);
        await actions.dismissBlockingUI();
        await click(sdk, molten(sdk, state.facts) > 0 ? crucible.partial : crucible.empty, "Fill", () => read.getCreationMenu());
        if (read.getCreationMenu()) write.makeItem(new RegExp(`^${metal.bar}$`, "i"), Math.min(before, crucible.capacity - molten(sdk, state.facts)));
        await actions.waitForCondition(() => held(sdk, metal.bar) < before, FRUITLESS * 2).catch(() => null);
        if (held(sdk, metal.bar) === before && ++state.failed > FRUITLESS) throw new Error(`The crucible takes no ${metal.bar}`);
      },
    },
    {
      name: "fetch bars",
      async run({ sdk, state, log }) {
        const { read, actions } = sdk.client;
        const { crucible, metals } = state.facts;
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        await actions.depositAll();
        const banked = (name) => read.getBankItems().filter((item) => item.name === name).reduce((sum, { count }) => sum + count, 0);
        // A crucible left part full is filled up with whatever it has most of.
        const missing = crucible.capacity - molten(sdk, state.facts);
        const alloy = missing === crucible.capacity ? bestAlloy(sdk, state.facts, banked)
          : metals.filter(({ bar, level }) => level <= read.getSkill("smithing").level && banked(bar) >= missing).slice(-1).map(({ bar }) => ({ name: bar, amount: missing }));
        if (!alloy?.length) {
          await actions.closeBank();
          log(state.made > 0 ? `Out of bars after ${state.made} sword${state.made > 1 ? "s" : ""}` : `It has not the ${crucible.capacity} bars a sword takes`);
          return "stop";
        }
        for (const { name, amount } of alloy) await actions.withdrawItem(name, amount);
        await actions.closeBank();
        return undefined;
      },
    },
  ],
};

const molten = (sdk, { metals }) => metals.reduce((sum, { varbit }) => sum + shows(sdk, varbit), 0);

module.exports = { giantsFoundry };
