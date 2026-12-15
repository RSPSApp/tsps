"use strict";

// Bot script: Mahogany Homes contracts. It asks Amy in Falador for a contract of its tier, gets the planks and
// steel bars the job takes (from its bank, else bought at the Grand Exchange), goes to the client's home and
// repairs, removes and builds each highlighted piece, then tells the client for the reward and the tea, and again.
// Through the player SDK only.

const { withdraw, supply } = require("./Banking.BotScripts");

const HAMMER = 2347;
const SAW = 8794;
const AMY = { x: 2989, y: 3366, z: 0 };
// A client can be in any of the four cities: the trip may take boats (their fares in coins) and many minutes.
const TRIP_TICKS = 3000;
const FARES = 5000;
const TIERS = [
  { name: "Beginner", level: 1 },
  { name: "Novice", level: 20 },
  { name: "Adept", level: 50 },
  { name: "Expert", level: 70 },
];

/** The tier: the one named, or the highest the bot's Construction allows. */
function chooseTier(level, wanted) {
  const named = TIERS.findIndex((tier) => tier.name.toLowerCase() === String(wanted).toLowerCase());
  if (named >= 0) return named;
  return TIERS.reduce((best, tier, index) => (tier.level <= level ? index : best), 0);
}

async function askAmy({ sdk, actions }, tier) {
  const walked = await actions.walkTo(AMY.x, AMY.y, 4, { timeoutTicks: TRIP_TICKS });
  if (!walked.success) throw new Error(`Cannot get back to Amy: ${walked.message}`);
  const talking = await actions.talkTo(/^Amy$/);
  if (!talking.success) throw new Error(`Amy: ${talking.message}`);
  await actions.navigateDialog(["I'd like a construction contract.", new RegExp(`^${TIERS[tier].name} Contract`)]);
  await actions.dismissBlockingUI();
  await sdk.waitForTicks(1);
}

/** Amy only gives work to someone with a house: a starter house from the nearest estate agent, for 1,000 coins. */
async function buyHouse({ sdk, actions, log }) {
  const S = sdk;
  await withdraw({ sdk, actions }, { Coins: 1000 });
  const coins = sdk.countInventoryItems(/^coins$/i);
  if (coins < 1000) throw new Error("Not enough coins for a house");
  const bought = () => sdk.countInventoryItems(/^coins$/i) <= coins - 1000;
  // The nearest agent first; one that can't be reached (behind a desk) is passed over for the next.
  for (const agent of S.npcClusters("names", ["estate agent"], S.location(S.self())).slice(0, 4)) {
    await actions.walkTo(agent.x, agent.y, 1, { z: agent.z });
    if (!(await actions.talkTo(/^Estate agent$/)).success) continue;
    await actions.navigateDialog(["How can I get a house?", "Yes please!"]);
    await actions.dismissBlockingUI();
    if (bought()) break;
  }
  if (!bought()) throw new Error("No estate agent sold a house");
  log("Bought a starter house");
}

// The furniture's options as the home's display shows them: Remove, Repair and Build (op2, op3, op4).
const OPTION = { remove: 2, repair: 3, build: 4 };

/** The piece in view, on this floor; at the home first, and upstairs when it isn't downstairs (Jess's home). */
async function findPiece({ sdk, actions }, home, loc) {
  const inView = () => sdk.getNearbyLocs({ radius: 24 }).find((entry) => entry.id === loc) ?? null;
  for (const z of [0, 1]) {
    if (inView()) return inView();
    const walked = await actions.walkTo(home.x, home.y, 4, { z, timeoutTicks: TRIP_TICKS });
    if (!walked.success && z === 0) throw new Error(`Cannot get to the client's home: ${walked.message}`);
  }
  return inView();
}

const PLANKS = ["Plank", "Oak plank", "Teak plank", "Mahogany plank"];
const WORK_OPTION = [[/^repair$/i, "repair", 3], [/^remove$/i, "remove", 2], [/^build$/i, "build", 4]];
const GO_SEE = /go see (\S+)/i;
const TIER_IN_LINE = /(Beginner|Novice|Adept|Expert) Contract/i;

/**
 * Amy's contract as she tells it (her dialogue is in the chat box, and the game message repeats it): "Please could you go see Sarah
 * along the south wall of Varrock", "Novice Contract: Go see Sarah ...", "You're currently on a Novice Contract. Go see Sarah". The
 * tier is in the line when she says it, else the one the script asked for (`asked`).
 */
function contractFromChat(sdk, after = 0, asked = 0) {
  const lines = sdk.getChat({ types: ["game", "typed"], limit: Infinity }).filter((entry) => entry.serial > after);
  for (const line of lines.reverse()) {
    const text = String(line.text).replace(/<[^>]*>/g, "");
    const see = GO_SEE.exec(text);
    if (!see || !/amy|contract/i.test(text) && !/^Amy\|/.test(text)) continue;
    const tier = TIER_IN_LINE.exec(text);
    return { tier: tier ? TIERS.findIndex((each) => each.name.toLowerCase() === tier[1].toLowerCase()) : asked, client: see[1].replace(/[^A-Za-z]/g, "") };
  }
  return null;
}

/** What is wrong in the home, as the client's display shows it: the pieces whose options are Repair, Remove or Build. */
function jobsInView(sdk) {
  const jobs = [];
  for (const loc of sdk.getNearbyLocs({ radius: 24 })) {
    for (const [pattern, work, op] of WORK_OPTION) {
      if ((loc.options ?? []).some((label) => pattern.test(label))) jobs.push({ loc: loc.id, x: loc.x, y: loc.y, name: loc.name, work, op });
    }
  }
  // Removing comes first (it clears the space), then repairs, then building.
  const rank = { remove: 0, repair: 1, build: 2 };
  return jobs.sort((a, b) => rank[a.work] - rank[b.work]);
}

/** One piece: walk to it and click its Repair, Remove or Build. A "You need N planks" reply fetches them and tries again. */
async function work(ctx, job, tier) {
  const { sdk, actions } = ctx;
  await actions.walkTo(job.x, job.y, 1);
  for (let attempt = 0; attempt < 2; attempt++) {
    const after = sdk.getChat({ limit: Infinity }).at(-1)?.serial ?? 0;
    sdk.sendInteractLoc(job.x, job.y, job.loc, job.op);
    await sdk.waitForSettle(15);
    await sdk.waitForTicks(2);
    const reply = sdk.getChat({ types: ["game"], limit: Infinity }).filter((entry) => entry.serial > after).map((entry) => String(entry.text)).find((text) => /^You need /.test(text));
    const planks = reply && /You need (\d+) /.exec(reply);
    if (!planks) {
      if (reply && /steel bar/i.test(reply)) await supply(ctx, { "Steel bar": 3 });
      else if (reply && /plank/i.test(reply)) await supply(ctx, { [PLANKS[tier]]: 10 });
      else return;
      continue;
    }
    await supply(ctx, { [PLANKS[tier]]: Number(planks[1]) + 4 });
  }
}

async function run(ctx) {
  const { sdk, actions, params, log, state } = ctx;
  const S = sdk;
  const self = S.self();
  const tier = chooseTier(S.maxLevel(self, "construction"), params.tier);
  // Its hammer and saw come with its account (the plan's setup: the mahogany_homes default plan).
  if (![HAMMER, SAW].every((id) => (S.inventory(self) ?? []).some((item) => item?.id === id))) throw new Error("No hammer and saw: a builder's account starts with them (the plan's setup)");
  state.contracts ??= 0;
  // The script's own notebook keeps the contract across a restart (Amy only offers a new one when none is held).
  const NOTE = "script:mahogany_homes";
  state.contract ??= S.attribute(self, NOTE);
  while (!params.contracts || state.contracts < params.contracts) {
    if (!state.contract) {
      const after = sdk.getChat({ limit: Infinity }).at(-1)?.serial ?? 0;
      await askAmy(ctx, tier);
      state.contract = contractFromChat(sdk, after, tier);
      if (!state.contract && !state.boughtHouse) {
        // "You'll need a house of your own before we can give you work."
        state.boughtHouse = true;
        await buyHouse(ctx);
        continue;
      }
      if (!state.contract) throw new Error("Amy gave no contract");
      S.setAttribute(self, NOTE, state.contract);
      log(`${TIERS[state.contract.tier].name} contract for ${state.contract.client}`);
    }
    const contract = state.contract;
    // The client's home: where that person stands (the map and the city Amy names tell a player the same).
    const home = S.npcClusters("names", [contract.client.toLowerCase()], S.location(self))[0];
    if (!home) throw new Error(`Cannot find ${contract.client}'s home`);
    await supply(ctx, { [PLANKS[contract.tier]]: 12, "Steel bar": 3 });
    await withdraw(ctx, { Coins: FARES });
    // A long trip can end early (a stop at a route's break); keep going until the home is near.
    for (let leg = 0; leg < 6; leg++) {
      const here = S.location(self);
      if (Math.max(Math.abs(here.x - home.x), Math.abs(here.y - home.y)) <= 8) break;
      const walked = await actions.walkTo(home.x, home.y, 4, { z: home.z ?? 0, timeoutTicks: TRIP_TICKS });
      if (!walked.success) log(`Walk to ${contract.client}'s home stopped: ${walked.message}`);
    }
    let jobs = jobsInView(sdk);
    for (const z of jobs.length ? [] : [1]) {
      // Some homes (Jess's) keep the work upstairs.
      await actions.walkTo(home.x, home.y, 4, { z, timeoutTicks: TRIP_TICKS });
      jobs = jobsInView(sdk);
    }
    const before = jobs.length;
    for (const job of jobs) await work(ctx, job, contract.tier);
    const left = jobsInView(sdk).length;
    if (left && left >= before) throw new Error("The contract's work does not get done");
    if (left) continue;
    // Everything done: the client pays, and a cup of tea.
    const talking = await actions.talkTo(new RegExp(`^${contract.client}$`, "i"));
    if (!talking.success) throw new Error(`${contract.client}: ${talking.message}`);
    await actions.navigateDialog([]);
    await actions.dismissBlockingUI();
    state.contract = null;
    S.setAttribute(self, NOTE, null);
    state.contracts += 1;
    log(`Contract ${state.contracts} done`);
  }
  return "stop";
}

const mahoganyHomes = {
  id: "mahogany_homes",
  name: "Mahogany Homes",
  members: true,
  description: "Takes Mahogany Homes contracts from Amy in Falador, gets the planks and steel bars, fixes and furnishes the client's home and collects the reward.",
  params: {
    tier: { type: "choice", label: "Contract tier", choices: ["best", ...TIERS.map((entry) => entry.name)], default: "best" },
    contracts: { type: "number", label: "Contracts before it stops (0 = forever)", default: 0, min: 0 },
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "MahoganyHomesScript",
  description: "Player script: Mahogany Homes.",
  members: true,
  script: mahoganyHomes,
  chooseTier,
  contractFromChat,
  jobsInView,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(mahoganyHomes));
  },
};
