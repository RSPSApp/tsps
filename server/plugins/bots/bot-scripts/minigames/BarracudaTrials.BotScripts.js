"use strict";

// Sailing's Barracuda Trials, run after run: board the skiff, sail to a trial's master, choose a rank and sail its round past the lost
// supplies and errands. The rounds, places and ranks are `sdk.data`'s (bossFight("Barracuda Trials")).

const { talk } = require("./Rounds.BotScripts");
const { FINE, HEADING_ANGLE, chart, steer } = require("./Helmsman.BotScripts");

const ACTIVITY = "Barracuda Trials";
const CHILD_BITS = 16;
const VIEW = 32;
/** The master is spoken to, and rum handed over, from so far. */
const HAIL = 9;
const TRAVEL_TICKS = 6000;
const TALK_TICKS = 400;
const ANSWER_TICKS = 12;
const START_TICKS = 12;
/** Things change hands over so much water; an answer takes a few ticks. */
const REACH = 12;
const HAND_TICKS = 3;
/** So many stops ahead it plans, the slowest way (tiles a tick) it reckons with, and the longest a round may take. */
const MARKS_AHEAD = 5;
const SLOWEST = 1.5;
const ROUND_TICKS = 2000;
const UNDER_SAIL = 2;
/** Lying still so long it is aground; how near the next stop the planned way brings it, and for how long it follows that. */
const AGROUND_TICKS = 5;
const CLEAR_OFF = 4;
const CLEAR_TICKS = 12;
const BOARD_TRIES = 3;

const plain = (text) => text.replace(/<[^>]+>/g, "");
const boatOf = (sdk) => sdk.client.queries.getWorldEntities().find((entity) => entity.aboard) ?? null;

/** The rank to sail now: the lowest not beaten yet, up to the one asked for. */
function rankFor(sdk, course, highest) {
  const wanted = course.ranks.findIndex(({ name }) => name === highest);
  const beaten = (rank) => rank === 0 || sdk.client.read.getVarbit(course.beaten[rank]) === 1;
  for (let rank = 1; rank < wanted; rank++) if (!beaten(rank)) return rank;
  return wanted;
}

/** A course's chart, and each stop's distance by water, worked out once. */
function chartOf({ sdk, state }, course) {
  if (state.chart?.name !== course.name) {
    const sea = chart(sdk.client.queries.seaMap(course.waters));
    state.chart = { name: course.name, sea, far: new Map() };
  }
  const { sea, far } = state.chart;
  return {
    sea,
    farTo: (by) => {
      const id = by.join();
      if (!far.has(id)) far.set(id, sea.distances(by));
      return far.get(id);
    },
  };
}

/** Sails a rank's round to its end; `left()` says whether the trial still runs. */
async function sailRound(ctx, course, rank, left) {
  const { sdk, state } = ctx;
  const { read, write, actions } = sdk.client;
  const { pickup, crates } = state.facts;
  const { sea, farTo } = chartOf(ctx, course);
  let round = course.ranks[rank].round;
  let last = null;
  let still = 0;
  let clicked = -Infinity;
  let serial = read.getChat({ limit: 1 })[0]?.serial ?? -1;
  const until = read.tick() + ROUND_TICKS;
  while (left() && read.tick() < until) {
    const boat = boatOf(sdk);
    if (!boat) return;
    // What was handed over is said; its answer ends that errand.
    const answers = read.getChat({ limit: 10 }).filter((line) => line.serial > serial);
    if (answers.length) serial = Math.max(...answers.map((line) => line.serial));
    if (answers.some(({ text }) => new RegExp(course.handed, "i").test(text))) round = round.filter((stop) => stop !== round.find(({ use }) => use));
    round = round.filter(({ crate }) => crate === undefined || read.getVarbit(crates[crate]) === 1);
    if (round.length) {
      const x = boat.fineX / FINE, y = boat.fineY / FINE;
      const moved = last ? Math.hypot(x - last.x, y - last.y) : 0;
      last = { x, y };
      const marks = round.slice(0, MARKS_AHEAD).map((stop, i) => ({
        at: stop.at, within: stop.use ? HAIL : pickup, far: farTo(stop.by), on: round[i + 1] ? farTo(round[i + 1].by)(...stop.by) : 0,
      }));
      still = moved > 0 ? 0 : still + 1;
      const heading = steer(sea, { x, y, heading: Math.round(boat.angle / HEADING_ANGLE) & 15, speed: Math.max(moved, SLOWEST) }, marks);
      if (heading === null || still >= AGROUND_TICKS) {
        // On a rock: the planned way gets it clear, then it steers by itself again.
        await actions.sailTo(...round[0].by, CLEAR_OFF, { stop: false, timeoutTicks: CLEAR_TICKS });
        still = 0;
        last = null;
        // Where it is there already, that took no time.
        await actions.waitForTicks(1);
        continue;
      }
      if (heading !== (Math.round(boat.heading / HEADING_ANGLE) & 15) || boat.moveMode !== UNDER_SAIL) write.setHeading(heading);
      const [next] = round;
      if (next.use && read.tick() - clicked >= HAND_TICKS) {
        const loc = read.getNearbyLocs({ radius: REACH, ships: true }).find((one) => one.id === next.use && one.options.length);
        if (loc) {
          clicked = read.tick();
          write.interactLoc(loc.x, loc.y, loc.id, loc.options[0]);
        }
      }
    }
    await actions.waitForTicks(1);
  }
}

/** One trial from its choice to its end. */
async function trial(ctx, course) {
  const { sdk, state, params, log } = ctx;
  const { read, write, actions } = sdk.client;
  const { selection, inTrial } = state.facts;
  const master = () => read.getNearbyNpcs({ radius: VIEW, ships: true }).find(({ id }) => course.master.npcs.includes(id));
  const met = master();
  if (!met) throw new Error(`${course.master.name} is not in sight`);
  if (read.getVarbit(course.ready) === 0) {
    write.interactNpc(met.index, "Talk-to");
    await actions.waitForCondition(() => read.getDialog() !== null, ANSWER_TICKS).catch(() => null);
    const ready = await talk(sdk, [], () => read.getVarbit(course.ready) === 1 && !read.getDialog(), TALK_TICKS);
    if (!ready) throw new Error(`${course.master.name} has not explained the ${course.name}`);
    return;
  }
  const rank = rankFor(sdk, course, params.rank);
  const { serial = -1 } = read.getChat({ limit: 1 })[0] ?? {};
  const said = () => read.getChat({ limit: 60 }).filter((line) => line.serial > serial).map(({ text }) => plain(text));
  write.interactNpc(met.index, "Start-trial");
  const chosen = await actions.waitForCondition(() => read.isInterfaceOpen(selection.group), ANSWER_TICKS).then(() => true, () => false);
  if (!chosen) throw new Error(`${course.master.name} would not start the trial: ${read.getDialog()?.text ?? said().at(-1)}`);
  write.clickComponentWithOption((selection.group << CHILD_BITS) | selection.ranks, 1, rank);
  const running = () => read.getVarbit(inTrial) > 0;
  const begun = await actions.waitForCondition(running, START_TICKS).then(() => true, () => false);
  if (!begun) throw new Error(`The ${course.ranks[rank].name} rank did not start: ${said().at(-1)}`);
  await actions.waitForTicks(2);
  await sailRound(ctx, course, rank, running);
  await actions.waitForTicks(1);
  const lines = said();
  const time = lines.find((line) => line.startsWith("Time: "));
  if (!time) throw new Error(`The round was not finished: ${lines.at(-1)}`);
  state.runs += 1;
  log(`${lines.find((line) => line.startsWith("You have completed"))} ${time}`);
}

const barracudaTrials = {
  id: "barracuda_trials",
  name: "Barracuda Trials",
  description: "Sails the Barracuda Trials in its own skiff: past every lost supply and errand, a rank higher each time one is beaten.",
  members: true,
  params: {
    trial: { type: "string", label: "Trial", default: "Tempor Tantrum", choices: ["Tempor Tantrum"] },
    rank: { type: "string", label: "Highest rank to sail", default: "Marlin", choices: ["Unranked", "Swordfish", "Shark", "Marlin"] },
    runs: { type: "number", label: "Trials to finish (0 = forever)", default: 0, min: 0 },
  },
  onStart({ sdk, state, params }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, { facts, course: facts.courses.find(({ name }) => name === params.trial), runs: 0 });
  },
  tasks: [
    { name: "done", when: ({ params, state }) => params.runs > 0 && state.runs >= params.runs, run: () => "stop" },
    {
      name: "board",
      when: ({ sdk }) => !boatOf(sdk),
      async run({ sdk }) {
        const { actions } = sdk.client;
        const dock = sdk.data.server.sailingDock();
        const walked = await actions.walkTo(dock.x, dock.y, 1, { z: dock.z, teleports: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the dock: ${walked.message}`);
        for (let tries = 0; tries < BOARD_TRIES && !boatOf(sdk); tries++) {
          await actions.interactLoc(/^Gangplank$/, "Board");
          await actions.waitForTicks(4);
        }
        if (!boatOf(sdk)) throw new Error("No boat of its own to board here");
      },
    },
    {
      name: "a trial",
      when: () => true,
      async run(ctx) {
        const { sdk, state } = ctx;
        const { read, actions } = sdk.client;
        const [x, y] = state.course.master.at;
        const helm = read.findNearbyLoc(/^Helm$/, { option: "Navigate" });
        if (helm) await actions.interactLoc(helm, "Navigate");
        const sailed = await actions.sailTo(x, y, HAIL, { timeoutTicks: TRAVEL_TICKS });
        if (!sailed.success) throw new Error(`Could not sail to ${state.course.master.name}: ${sailed.message}`);
        await actions.waitForTicks(2);
        await trial(ctx, state.course);
      },
    },
  ],
};

module.exports = { _test: { sailRound }, barracudaTrials };
