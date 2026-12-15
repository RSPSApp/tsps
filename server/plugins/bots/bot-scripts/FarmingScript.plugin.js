"use strict";

// Bot script: farm the allotments or the herb patch at a farming spot. Each patch is tended by what it offers, as a
// player sees it: Rake the weeds, plant the seeds on a bare patch, Harvest or Pick what has grown, Clear what died.
// The crop is noted at the tool leprechaun and the weeds dropped; between jobs it waits for the crops to grow.
// Seeds come from the bank, else the Grand Exchange. Through the player SDK only.

const { supply } = require("./Banking.BotScripts");

const TOOLS = { rake: 5341, dibber: 5343, spade: 952, secateurs: 5329 };
const HERB_SEEDS = /^(guam|marrentill|tarromin|harralander|ranarr|toadflax|irit|avantoe|kwuarm|snapdragon|cadantine|lantadyme|dwarf weed|torstol) seed$/i;
const FALADOR = { x: 3055, y: 3307, z: 0 };
// Seeds for this many plantings of every patch are fetched at once.
const SEED_TRIPS = 5;
const TENDS = ["Rake", "Harvest", "Pick", "Clear"];

/** The patches a seed goes in, and how many seeds a patch takes. */
const patchFor = (seed) => (HERB_SEEDS.test(seed) ? { name: /^herb patch$/i, seeds: 1 } : { name: /^allotment$/i, seeds: 3 });

/** What to do with a patch now, from its name and options: an option to click, "plant", or null (growing). */
function nextStep(loc, bare) {
  const option = TENDS.find((entry) => (loc.options ?? []).includes(entry));
  if (option) return option;
  return bare.test(loc.name) ? "plant" : null;
}

async function noteCrop({ sdk, actions }, seed) {
  const crop = sdk.getInventory().find((item) => !/seed|rake|dibber|spade|secateurs|weeds|bucket|coins/i.test(item.name) && item.name !== seed);
  if (crop) await actions.useItemOnNpc(crop.name, /^tool leprechaun$/i);
}

async function run(ctx) {
  const { sdk, actions, params, log, state } = ctx;
  const S = sdk.server;
  const self = S.self();
  const seed = params.seed;
  const patch = patchFor(seed);
  // Its tools come with its account (the plan's setup: the farming default plan).
  const missing = Object.entries(TOOLS).filter(([, id]) => !(S.inventory(self) ?? []).some((item) => item?.id === id)).map(([name]) => name);
  if (missing.length) throw new Error(`Missing ${missing.join(", ")}: a farmer's account starts with its tools (the plan's setup)`);
  const area = params.area ?? FALADOR;
  const walked = await actions.walkTo(area.x, area.y, 4, { z: area.z ?? 0, timeoutTicks: 2000 });
  if (!walked.success) throw new Error(`Cannot get to the patches: ${walked.message}`);
  // Its patches: the ones in view now, by loc id (every tile of a patch is the same loc).
  state.patches ??= [...new Set(sdk.getNearbyLocs({ radius: 12 }).filter((loc) => patch.name.test(loc.name)).map((loc) => loc.id))];
  if (!state.patches.length) throw new Error(`No ${patch.name.source.replace(/[\^$\\/i]/g, "")} here`);
  state.harvests ??= 0;
  log(`Farming ${seed} in ${state.patches.length} patch(es)`);
  while (!params.harvests || state.harvests < params.harvests) {
    for (const weeds of sdk.getInventory().filter((item) => /^weeds$/i.test(item.name)).slice(0, 1)) await actions.dropItem(weeds.name);
    if (sdk.getInventory().length >= 26) await noteCrop(ctx, seed);
    let acted = false;
    for (const id of state.patches) {
      const loc = sdk.getNearbyLocs({ radius: 12 }).find((entry) => entry.id === id);
      const step = loc ? nextStep(loc, patch.name) : null;
      if (!step) continue;
      if (step === "plant") {
        if (sdk.countInventoryItems(new RegExp(`^${seed}$`, "i")) < patch.seeds) await supply(ctx, { [seed]: patch.seeds * state.patches.length * SEED_TRIPS });
        await actions.walkTo(area.x, area.y, 4, { z: area.z ?? 0 });
        await actions.useItemOnLoc(new RegExp(`^${seed}$`, "i"), loc);
      } else {
        await actions.interactLoc(loc, step);
        if (step === "Harvest" || step === "Pick") {
          // The crop comes a few at a time until the patch is bare.
          await sdk.waitForCondition(() => !nextStep(sdk.getNearbyLocs({ radius: 12 }).find((entry) => entry.id === id) ?? loc, patch.name)?.match(/Harvest|Pick/), 120).catch(() => null);
          state.harvests += 1;
          log(`Harvest ${state.harvests}`);
        }
      }
      await sdk.waitForSettle(20);
      acted = true;
      break;
    }
    if (!acted) await sdk.waitForTicks(50); // everything is growing
  }
  await noteCrop(ctx, seed);
  return "stop";
}

const farming = {
  id: "farming",
  name: "Farming patches",
  members: true,
  description: "Tends the allotments or herb patch at a farming spot: rakes, plants, harvests and clears them as they need it, notes the crop at the tool leprechaun.",
  params: {
    seed: { type: "string", label: "Seed to plant (Potato seed, Guam seed ...)", default: "Potato seed" },
    area: { type: "tile", label: "The patches (x y plane); empty for Falador's" },
    harvests: { type: "number", label: "Harvests before it stops (0 = forever)", default: 0, min: 0 },
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "FarmingScript",
  description: "Player script: allotment and herb farming.",
  members: true,
  script: farming,
  nextStep,
  patchFor,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(farming));
  },
};
