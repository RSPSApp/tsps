"use strict";

// Player script: make things. Banks for the tools and inputs a method needs, walks to where it is done
// (a range, a furnace, an anvil, a wheel, anywhere for bones and herbs), makes the whole bag with
// the clicks a player makes, banks the product, and again until the bank runs out. 214 methods:
// cooking, firemaking, smelting, smithing, fletching, crafting, spinning, herblore, bones and
// runecrafting (make/data/make-methods.json). Through the player SDK only.

const { METHODS, patternOf, roundsPerBag } = require("./make/Methods.BotScripts");

const FIRE = /fire|range|stove|cooking pot/i;
const USE_ON_LOC = { cook: FIRE, smelt: /furnace/i, spin: /spinning wheel/i };
const INVENTORY_OPTION = { bury: "Bury", scatter: "Scatter", clean: "Clean" };

async function stock(ctx, method) {
  const { sdk, actions, log } = ctx;
  const opened = await actions.openBank();
  if (!opened.success) {
    log(`No bank to stock from: ${opened.message}`);
    return false;
  }
  const rounds = roundsPerBag(method);
  await actions.depositAll();
  for (const key of method.tools) {
    if (!(await actions.withdrawItem(patternOf(key), 1)).success) log(`No ${key} to withdraw`);
  }
  for (const [key, amount] of Object.entries(method.inputs)) {
    const result = await actions.withdrawItem(patternOf(key), amount * rounds);
    if (!result.success) log(`No ${key} left in the bank`);
  }
  await actions.closeBank();
  return Object.keys(method.inputs).every((key) => sdk.findInventoryItem(patternOf(key)));
}

const has = (sdk, key) => sdk.findInventoryItem(patternOf(key));

/** One pass over the bag: true while there is something left to make. */
async function makeOnce(ctx, method) {
  const { sdk, actions } = ctx;
  const { verb, product, other } = method.make;
  const inputs = Object.keys(method.inputs);
  const main = inputs.find((key) => has(sdk, key));
  if (!main) return false;
  const item = has(sdk, main);
  if (INVENTORY_OPTION[verb]) {
    sdk.sendUseItem(item.slot, INVENTORY_OPTION[verb]);
    await sdk.waitForTicks(2);
    return true;
  }
  if (verb === "burn") return (await actions.burnLogs(patternOf(main))).success;
  if (verb === "tend") return (await actions.useItemOnLoc(item.name, /fire/i)).success && (await actions.makeFromMenu(/./, 28).catch(() => ({ success: true }))).success !== false;
  if (verb === "smith") return (await actions.smithAtAnvil(patternOf(product), patternOf(main))).success;
  if (verb === "fletch" && /logs?$/i.test(item.name)) return (await actions.fletchLogs(patternOf(product), patternOf(main))).success;
  if (verb === "craft" && /leather/i.test(item.name)) return (await actions.craftLeather(patternOf(product), patternOf(main))).success;
  if (verb === "craft" && /bar$/i.test(item.name)) return (await actions.craftJewelry(patternOf(product), patternOf(main))).success;
  if (USE_ON_LOC[verb]) {
    if (!(await actions.useItemOnLoc(item.name, USE_ON_LOC[verb])).success) return false;
    return (await actions.makeFromMenu(patternOf(product), 28)).success;
  }
  // The rest use one item on another (a knife on logs, water on flour, a chisel on a gem).
  const partner = inputs.find((key) => key !== main && has(sdk, key)) ?? method.tools.find((key) => has(sdk, key)) ?? other;
  const second = partner ? has(sdk, partner) : null;
  if (!second) return false;
  const used = await actions.useItemOnItem(item.name, second.name);
  if (!used.success) return false;
  if (sdk.getCreationMenu()) return (await actions.makeFromMenu(patternOf(product), 28)).success;
  await sdk.waitForTicks(4);
  return true;
}

async function runecraft(ctx, method) {
  const { sdk, actions, log } = ctx;
  const talisman = method.tools[0];
  const ruins = await actions.useItemOnLoc(patternOf(talisman), /mysterious ruins/i);
  if (!ruins.success) log("No ruins to enter");
  await sdk.waitForTicks(6);
  return (await actions.interactLoc(/altar/i, "Craft-rune")).success;
}

async function run(ctx) {
  const { sdk, actions, params, log, state } = ctx;
  const method = METHODS.get(params.method);
  state.rounds ??= 0;
  while (!params.rounds || state.rounds < params.rounds) {
    if (!(await stock(ctx, method))) {
      log(`Out of ${Object.keys(method.inputs).join(", ")} for ${method.activity}`);
      return "stop";
    }
    // The nearest site that can be reached; one that cannot (a toll gate, a locked door) is left
    // for the next round and the bot tries the next nearest.
    const me = sdk.getPlayer();
    const near = [...method.sites].sort((a, b) => Math.hypot(a.at[0] - me.x, a.at[1] - me.y) - Math.hypot(b.at[0] - me.x, b.at[1] - me.y));
    state.skipSites ??= new Set();
    const candidates = near.filter((site) => !state.skipSites.has(site.at.join(",")));
    if (!candidates.length) {
      log(`No way to reach ${method.activity}`);
      return "stop";
    }
    const site = candidates[0];
    const walked = await actions.walkTo(site.at[0], site.at[1], 3, { z: site.at[2] });
    if (walked?.success === false) {
      log(`Cannot reach ${site.at.join(",")}: ${walked.message}`);
      state.skipSites.add(site.at.join(","));
      continue;
    }
    if (method.make.verb === "rc") await runecraft(ctx, method);
    else {
      for (let guard = 0; guard < 60 && (await makeOnce(ctx, method)); guard += 1) {
        // The product of a whole stack arrives over time; wait for the bag to settle.
        await actions.waitForIdle(60);
      }
    }
    state.rounds += 1;
    log(`${method.activity}: bag ${state.rounds} done`);
  }
  return "stop";
}

const make = {
  id: "make",
  group: "skilling",
  name: "Make (cook, smith, fletch, craft, herblore ...)",
  description:
    "Banks for what a method needs, goes where it is made, makes the whole bag (cook, burn, smelt, smith, fletch, craft, " +
    "spin, mix, clean, bury, runecraft) and banks the product; repeats until the bank runs out.",
  params: {
    method: { type: "choice", label: "Method", choices: [...METHODS.keys()], default: "smelt-bronze" },
    rounds: { type: "number", label: "Bags to make before it stops (0 = until the bank runs out)", default: 0, min: 0 },
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "MakeScript",
  description: "Player script: the make methods (cooking to runecrafting) from the bank.",
  script: make,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(make));
  },
};
