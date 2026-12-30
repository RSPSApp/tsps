"use strict";

// The Rogues' Den, played as a player plays it: it banks all it has, has Brian let it into the maze, follows the known way over the ledges and
// past the blades, disarms the traps that lie on it, blinds the last guard with flash powder and cracks a safe; what it finds goes to the bank
// and it goes in again. The way and the places are `sdk.data`'s (bossFight("Rogues' Den")).

const { apart, ask, inBox, nearest, talk, SCENE } = require("./Rounds.BotScripts");

const ACTIVITY = "Rogues' Den";
const ANSWERS = ["Ok that sounds good!", "Yes actually, what've you got?", "Yes."];
const TRAVEL_TICKS = 3000;
const TALK_TICKS = 60;
const DOOR_TICKS = 15;
/** Standing still for so long the last click came to nothing, and it clicks again. */
const PATIENCE = 6;
/** The same for a walk: one clicked while an obstacle still holds it is lost. */
const WALK_PATIENCE = 2;
/** Of a hundred, what it keeps of its run energy for the dash past the last guard. */
const DASH_ENERGY = 40;
/** Ticks a crack takes with the way out after it. */
const SAFE_TICKS = 15;
/** A guard blinded for fewer ticks than this gets another handful. */
const BLIND_LEFT = 3;

const tileOf = ([x, y, z = 1]) => ({ x, y, z });
const on = (me, [x, y]) => me.x === x && me.y === y;

function run(sdk, wanted) {
  const { read, write } = sdk.client;
  if (read.runToggled(read.self()) !== wanted) write.setRun(wanted);
}

/** Throws flash powder at a guard near enough to catch it who is not blinded already; true when it did. */
function blind(sdk, state, tick) {
  const { read, write } = sdk.client;
  const { guard, powder } = state.facts;
  const me = read.getPlayer();
  const held = read.getInventory({ notes: false }).find(({ name }) => name === powder);
  const seen = read.getNearbyNpcs({ radius: guard.throwRange }).filter(({ id, index }) => guard.ids.includes(id) && (state.blinded.get(index) ?? -Infinity) - tick < BLIND_LEFT);
  const target = nearest(me, seen);
  if (!held || !target) return false;
  write.useItemOnNpc(held.slot, target.index);
  state.blinded.set(target.index, tick + guard.blindTicks);
  return true;
}

/** One click for the step it is at; the maze does the rest. */
function take(sdk, state, step, tick) {
  const { read, write } = sdk.client;
  const [x, y] = step.to;
  if (step.kind === "pass" && blind(sdk, state, tick)) return;
  if (step.kind === "walk" || step.kind === "pass") {
    write.walk(x, y);
  } else if (step.kind === "take") {
    const item = read.getGroundItems({ radius: SCENE }).find((lying) => lying.name === state.facts.powder && lying.x === x && lying.y === y);
    if (item) write.pickup(item.x, item.y, item.id);
    else write.walk(x, y);
  } else if (step.kind === "dive") {
    // Not carried over: it did not stand against it. It steps up to it again.
    state.step--;
  } else {
    const [ox, oy] = step.at;
    const options = step.kind === "search" ? ["Search"] : null;
    const loc = read.getNearbyLocs({ radius: SCENE }).find((near) => near.x === ox && near.y === oy && near.options.length && (!options || near.options.includes(options[0])));
    if (loc) write.interactLoc(loc.x, loc.y, loc.id, options ? options[0] : loc.options[0]);
  }
}

/** Whether the step it is at is behind it. On a trap's tile it waits to hear that it is disarmed: a click before that would call the search off. */
function done(sdk, state, step, me) {
  if (step.kind === "take") return sdk.client.read.getInventory({ notes: false }).some(({ name }) => name === state.facts.powder);
  return on(me, step.to) && (step.kind !== "search" || state.disarmed);
}

const roguesDen = {
  id: "rogues_den",
  name: "Rogues' Den",
  description: "Goes through the Rogues' Den maze to the wall safes for the rogue kit and equipment, run after run.",
  members: true,
  params: {
    runs: { type: "number", label: "Runs (0 = forever)", default: 0, min: 0 },
  },
  onStart({ sdk, state }) {
    Object.assign(state, { facts: sdk.data.server.bossFight(ACTIVITY), runs: 0, found: 0, step: 0, inside: false, told: false, last: null, stillSince: 0, clicked: null, disarmed: false, blinded: new Map() });
  },
  tasks: [
    {
      name: "through the maze",
      when: ({ sdk, state }) => inBox(sdk.client.read.getPlayer(), state.facts.maze),
      async run({ sdk, state }) {
        const { read, actions, write } = sdk.client;
        const { facts } = state;
        const tick = read.tick();
        const me = read.getPlayer();
        if (!state.inside) Object.assign(state, { inside: true, step: 0, clicked: null, disarmed: false, blinded: new Map() });
        state.disarmed ||= read.getNewChat().some(({ text }) => text === facts.disarmed);
        while (facts.route[state.step] && done(sdk, state, facts.route[state.step], me)) Object.assign(state, { step: state.step + 1, clicked: null, disarmed: false });
        const step = facts.route[state.step];
        if (!step) {
          const safe = nearest(me, read.getNearbyLocs({ radius: SCENE }).filter(({ name, options }) => name === facts.safe.object && options.includes(facts.safe.option)));
          if (!safe) throw new Error("No safe in sight");
          write.interactLoc(safe.x, safe.y, safe.id, facts.safe.option);
          await actions.waitForCondition(() => !inBox(read.getPlayer(), facts.maze), SAFE_TICKS).catch(() => null);
          return undefined;
        }
        if (!state.last || apart(me, state.last) > 0) state.stillSince = tick;
        state.last = { x: me.x, y: me.y };
        const dash = facts.route.findIndex(({ kind }) => kind === "pass") <= state.step;
        run(sdk, dash || read.runEnergy(read.self()) > DASH_ENERGY);
        if (state.clicked === null || tick - Math.max(state.clicked, state.stillSince) >= (step.kind === "walk" ? WALK_PATIENCE : PATIENCE)) {
          // A dive needs no click: it waits to be carried.
          if (step.kind !== "dive" || state.clicked !== null) take(sdk, state, step, tick);
          state.clicked = facts.route[state.step] === step ? tick : null;
        } else if (step.kind === "pass" && blind(sdk, state, tick)) state.clicked = tick - PATIENCE + 1;
        await actions.waitForTicks(1);
        return undefined;
      },
    },
    {
      name: "out again",
      when: ({ state }) => state.inside,
      async run({ sdk, state, params, log }) {
        const { read, actions } = sdk.client;
        await actions.waitForTicks(3);
        await actions.dismissBlockingUI();
        const prize = read.getInventory({ notes: false }).find(({ name }) => state.facts.prizes.includes(name));
        state.runs++;
        state.found += Number(Boolean(prize));
        state.inside = false;
        const { route } = state.facts;
        log(`Run ${state.runs}: ${prize ? prize.name : state.step >= route.length ? "the safe slipped" : `out at step ${state.step + 1} of ${route.length}`}, ${state.found} found in all`);
      },
    },
    {
      name: "bank it all",
      when: ({ sdk }) => sdk.client.read.getInventory().length > 0 || sdk.client.read.getEquipment().length > 0,
      async run({ sdk, state }) {
        const { read, write, actions } = sdk.client;
        const { bank } = state.facts;
        const walked = await actions.walkTo(bank.x, bank.y, 3, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the Den's bank: ${walked.message}`);
        const store = async () => {
          const opened = await actions.openBank();
          if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
          await actions.depositAll();
          await actions.closeBank();
        };
        await store();
        if (!read.getEquipment().length) return;
        for (const { slot } of read.getEquipment()) write.useEquipmentItem(slot);
        await actions.waitForTicks(2);
        await store();
      },
    },
    {
      name: "enough",
      when: ({ state, params }) => params.runs > 0 && state.runs >= params.runs,
      run: () => "stop",
    },
    {
      name: "to the maze",
      async run({ sdk, state, log }) {
        const { read, write, actions } = sdk.client;
        const { host, door, skills } = state.facts;
        const lacking = skills.find(({ name, level }) => read.getSkill(name).level < level);
        if (lacking) {
          log(`The maze asks for ${lacking.level} ${lacking.name}`);
          return "stop";
        }
        if (!state.told) {
          const { x, y, z } = tileOf(host.tile);
          const walked = await actions.walkTo(x, y, 3, { z, timeoutTicks: TRAVEL_TICKS });
          if (!walked.success) throw new Error(`Could not reach ${host.npc}: ${walked.message}`);
          await ask(sdk, host);
          await talk(sdk, ANSWERS, () => read.getDialog() === null, TALK_TICKS);
          await actions.dismissBlockingUI();
          state.told = true;
        }
        const { x, y, z } = tileOf(door.tile);
        await actions.walkTo(x, y - 1, 1, { z });
        const loc = read.getNearbyLocs({ radius: SCENE }).find((near) => near.x === x && near.y === y && near.options.includes(door.option));
        if (!loc) throw new Error("No doorway in sight");
        write.interactLoc(loc.x, loc.y, loc.id, door.option);
        const inside = await actions.waitForCondition(() => inBox(read.getPlayer(), state.facts.maze) || read.getDialog() !== null, DOOR_TICKS).catch(() => null);
        if (!inside || !inBox(read.getPlayer(), state.facts.maze)) {
          await talk(sdk, ANSWERS, () => read.getDialog() === null, TALK_TICKS);
          state.told = false;
        }
        return undefined;
      },
    },
  ],
};

module.exports = { roguesDen };
