"use strict";

// Bot script: Mahogany Homes contracts. It asks Amy in Falador for a contract of its tier, gets the planks and
// steel bars the job takes (from its bank, else bought at the Grand Exchange), goes to the client's home and
// repairs, removes and builds each highlighted piece, then tells the client for the reward and the tea, and again.
// Through the player SDK only.

const { withdraw, supply } = require("./Banking.BotScripts");
const Briefing = require("./Briefing.BotScripts");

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

/** What the rest of the contract takes, by item name, as much as fits in the bag beside the tools. */
function materialsFor(todo, room) {
  const need = {};
  let total = 0;
  for (const job of todo) {
    if (!job.material || total + job.amount > room) continue;
    need[job.material] = (need[job.material] ?? 0) + job.amount;
    total += job.amount;
  }
  return need;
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

/** One piece of the contract: walk to it and click its Repair, Remove or Build. */
async function work(ctx, home, job) {
  const { sdk, actions } = ctx;
  const piece = await findPiece(ctx, home, job.loc);
  if (!piece) throw new Error(`Cannot find the client's furniture (loc ${job.loc})`);
  await actions.walkTo(piece.x, piece.y, 1);
  sdk.sendInteractLoc(piece.x, piece.y, piece.id, OPTION[job.work]);
  await sdk.waitForSettle(15);
  await sdk.waitForTicks(2);
}

/**
 * The contract in hand: what Amy told it and the broken fittings in the house. The plan reads it off the game and
 * keeps it in the script's briefing (a moment behind: a tick or two after the player's last click).
 */
async function contractNow(sdk) {
  await sdk.waitForTicks(3);
  return Briefing.of(sdk).contract ?? null;
}

async function run(ctx) {
  const { sdk, actions, params, log, state } = ctx;
  const S = sdk;
  const self = S.self();
  const tier = chooseTier(S.maxLevel(self, "construction"), params.tier);
  // Its hammer and saw come with its account (the plan's setup: the mahogany_homes default plan).
  if (![HAMMER, SAW].every((id) => (S.inventory(self) ?? []).some((item) => item?.id === id))) throw new Error("No hammer and saw: a builder's account starts with them (the plan's setup)");
  state.contracts ??= 0;
  while (!params.contracts || state.contracts < params.contracts) {
    let contract = await contractNow(sdk);
    if (!contract) {
      await askAmy(ctx, tier);
      contract = await contractNow(sdk);
      if (!contract && !state.boughtHouse) {
        // "You'll need a house of your own before we can give you work."
        state.boughtHouse = true;
        await buyHouse(ctx);
        continue;
      }
      if (!contract) throw new Error("Amy gave no contract");
      log(`${TIERS[contract.tier].name} contract for ${contract.client}`);
    }
    if (contract.todo.length) {
      await supply(ctx, materialsFor(contract.todo, 28 - 3));
      await withdraw(ctx, { Coins: FARES });
      const before = contract.todo.length;
      for (const job of contract.todo) {
        if (job.material && sdk.countInventoryItems(new RegExp(`^${job.material}$`, "i")) < job.amount) break;
        await work(ctx, contract.home, job);
      }
      if ((await contractNow(sdk))?.todo.length === before) throw new Error("The contract's work does not get done");
      continue;
    }
    // Everything done: the client pays, and a cup of tea.
    const talking = await actions.talkTo(new RegExp(`^${contract.client}$`, "i"));
    if (!talking.success) throw new Error(`${contract.client}: ${talking.message}`);
    await actions.navigateDialog([]);
    await actions.dismissBlockingUI();
    if (await contractNow(sdk)) throw new Error(`${contract.client} did not take the finished work`);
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
    briefing: Briefing.PARAM,
  },
  liveParams: true,
  onStart: (ctx) => Briefing.keep(ctx),
  progress: () => true,
  run,
};

module.exports = {
  name: "MahoganyHomesScript",
  description: "Player script: Mahogany Homes.",
  members: true,
  script: mahoganyHomes,
  chooseTier,
  materialsFor,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(mahoganyHomes));
  },
};
