"use strict";

// Forestry, played as a player plays it: it cuts trees near others with a forestry kit on, and leaves them for whatever comes out of the
// woods (ForestryEvents.BotScripts.js), which pays in Anima-infused bark. Where to cut and what the events look like are `sdk.data`'s
// (bossFight("Forestry")).

const { EVENTS, isLog } = require("./ForestryEvents.BotScripts");
const { apart, nearest } = require("./Rounds.BotScripts");

const ACTIVITY = "Forestry";
const TRAVEL_TICKS = 3000;
const SIGHT = 15;
/** How far from the middle of its grove it takes a tree. */
const GROVE = 12;
/** A free slot is what a mulch, an egg or pollen goes in. */
const NEARLY_FULL = 27;
const BAG = 28;
/** Standing about for so long, it clicks again. */
const IDLE_TICKS = 4;
/** An event out of sight for so long is over: its gift comes a few ticks after it has gone. */
const OVER_TICKS = 6;

const plain = (text) => String(text ?? "").replace(/<br>/g, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const place = ({ params, state }) => state.facts.groves[params.grove];

/** What is around the player this tick. */
function look(ctx) {
  const { read } = ctx.sdk.client;
  const { state } = ctx;
  const me = read.getPlayer();
  const bag = read.getInventory();
  const dialog = read.getDialog();
  return {
    facts: state.facts, tick: read.tick(), me, bag, full: bag.length >= NEARLY_FULL,
    npcs: read.getNearbyNpcs({ radius: SIGHT }).map((npc) => ({ ...npc, name: plain(npc.name) })), locs: read.getNearbyLocs({ radius: SIGHT }), players: read.getNearbyPlayers({ radius: SIGHT }),
    said: read.getNewChat().map(({ text }) => plain(text)), box: dialog && !dialog.options?.length ? plain(dialog.text) : null, question: dialog?.options?.length ? dialog.options : null,
  };
}

/** A click for a job: again when the job is a new one, or it has stood about for `patience` ticks. */
function clicker({ sdk, state }, view) {
  const { me, bag, tick } = view;
  const sign = `${me.x},${me.y} ${bag.map(({ id }) => id).join()}`;
  if (sign !== state.sign || sdk.client.read.animating(sdk.client.read.self())) Object.assign(state, { sign, busyAt: tick });
  return (job, click, patience = IDLE_TICKS) => {
    if (state.job === job && tick - Math.max(state.clickedAt, state.busyAt) < patience) return;
    Object.assign(state, { job, clickedAt: tick });
    click();
  };
}

function chop(ctx, view) {
  const { chop: option } = view.facts;
  const { tree, at: [x, y] } = place(ctx);
  const at = (loc) => `tree ${loc.x} ${loc.y}`;
  if (view.said.includes("I can't reach that!")) ctx.state.beyondReach.add(ctx.state.job);
  const standing = nearest(view.me, view.locs.filter((loc) => loc.name === tree && !ctx.state.beyondReach.has(at(loc)) && loc.options.includes(option) && apart(loc, { x, y }) <= GROVE));
  if (standing) ctx.click(at(standing), () => ctx.sdk.client.write.interactLoc(standing.x, standing.y, standing.id, option));
}

/** The event in sight, begun, counted and closed; its name, or null with none (or one that would not pay). */
function follow({ state, log }, view) {
  const name = Object.keys(EVENTS).find((one) => EVENTS[one].seen(view)) ?? null;
  const { bark } = state.facts;
  for (const line of view.said) {
    const [, amount] = line.match(new RegExp(`awarded ([\\d,]+) ${bark}`)) ?? [];
    if (amount && state.event) state.event.bark += Number(amount.replace(/,/g, ""));
    if (state.event && /aren't eligible for full rewards/.test(line)) state.event.late = true;
  }
  if (state.event && (name ? name !== state.event.name : view.tick - state.event.seenAt > OVER_TICKS)) {
    log(`${state.event.name}: ${state.event.bark} bark`);
    // One it came back to as it ended is none it took part in.
    if (state.event.bark > 0) state.events++;
    Object.assign(state, { event: null, memory: null });
  }
  if (name && !state.event) Object.assign(state, { event: { name, bark: 0, late: false, seenAt: view.tick }, memory: null, job: null });
  if (name) state.event.seenAt = view.tick;
  return state.event?.late ? null : name;
}

const forestry = {
  id: "forestry",
  name: "Forestry",
  description:
    "Cuts trees with a forestry kit on and takes part in every event that comes of it: feeds the sapling, cuts the roots, tends the bushes, " +
    "prunes the entlings, builds beehives, saves the fox and so on, for Anima-infused bark.",
  activity: "forestry",
  params: {
    grove: { type: "choice", label: "Trees", choices: ["willow", "maple", "yew"], default: "willow" },
    logs: { type: "choice", label: "With the logs", choices: ["bank", "drop"], default: "bank" },
    events: { type: "number", label: "Events to take part in (0 = forever)", default: 0, min: 0 },
  },
  onStart({ sdk, state, params }) {
    const facts = sdk.data.server.bossFight(ACTIVITY);
    Object.assign(state, { facts, event: null, memory: null, events: 0, job: null, clickedAt: 0, busyAt: 0, sign: "", beyondReach: new Set() });
    const { read } = sdk.client;
    const { level, tree } = facts.groves[params.grove];
    if (read.getSkill("woodcutting").level < level) throw new Error(`It takes level ${level} Woodcutting to cut a ${tree.toLowerCase()}`);
    if (![...read.getInventory({ notes: false }), ...read.getEquipment()].some(({ name }) => name === facts.kit)) throw new Error(`Nothing comes of cutting trees without a ${facts.kit.toLowerCase()}`);
  },
  tasks: [
    {
      name: "make room",
      when: ({ sdk, state }) => !state.event && sdk.client.read.getInventory().length >= NEARLY_FULL && sdk.client.read.getInventory({ notes: false }).some(isLog),
      async run(ctx) {
        const { sdk, params } = ctx;
        const { read, actions } = sdk.client;
        const names = new Set(read.getInventory({ notes: false }).filter(isLog).map(({ name }) => name));
        if (params.logs === "drop") {
          for (const name of names) await actions.dropItem(name);
          return;
        }
        const { bank: [x, y, z] } = place(ctx);
        const walked = await actions.walkTo(x, y, 3, { z, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        const opened = await actions.openBank();
        if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
        for (const name of names) await actions.depositItem(name, -1);
        await actions.closeBank();
      },
    },
    {
      name: "go to the trees",
      when: (ctx) => {
        const [x, y, z] = place(ctx).at;
        const me = ctx.sdk.client.read.getPlayer();
        return !ctx.state.event && (me.z !== z || apart(me, { x, y }) > GROVE);
      },
      async run(ctx) {
        const [x, y, z] = place(ctx).at;
        const walked = await ctx.sdk.client.actions.walkTo(x, y, 4, { z, teleports: true, charters: true, timeoutTicks: TRAVEL_TICKS });
        if (!walked.success) throw new Error(`Could not reach the trees: ${walked.message}`);
      },
    },
    {
      name: "woodcutting",
      async run(ctx) {
        const { sdk, params, state } = ctx;
        const { write, actions } = sdk.client;
        const view = look(ctx);
        const name = follow(ctx, view);
        if (params.events && state.events >= params.events) return "stop";
        const now = { ...ctx, click: clicker(ctx, view) };
        const spare = view.bag.length >= BAG && view.bag.find(isLog);
        if (view.box) write.continueDialog();
        if (name && name !== "beehive" && spare) await actions.dropItem(spare.name);
        else if ((name ? EVENTS[name].play(now, view) : "chop") === "chop") chop(now, view);
        await actions.waitForTicks(1);
        return undefined;
      },
    },
  ],
};

module.exports = { forestry };
