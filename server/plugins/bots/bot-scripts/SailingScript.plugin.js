"use strict";

// Bot script: Sailing by shipwreck salvaging. It boards its boat at The Pandemonium, takes the helm and sails (actions.sailTo) to
// the nearest raised shipwreck its Sailing level allows, lowers the sails beside it, deploys its salvaging hook and
// drops the salvage when the bag is full, then the next wreck. Through the player SDK only.

const near = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
// A hook reaches 8 tiles from the deck; the boat stops a little inside that.
const STOP_TILES = 5;
const SALVAGE = /salvage$/i;

/** The nearest wreck spot its level allows within `range` tiles of the boat, or null (the spots: `sdk.salvageSites()`). */
function nearestWreck(wrecks, at, level, range) {
  return wrecks
    .filter((wreck) => wreck.level <= level && wreck.z === at.z && near(wreck, at) <= range)
    .sort((a, b) => near(a, at) - near(b, at))[0] ?? null;
}

/** The raised wrecks in view: a "Shipwreck" loc with an Inspect option (a sunken one has none), with the level its spot takes. */
function raisedInView(sdk, spots) {
  const level = new Map(spots.map((spot) => [`${spot.x},${spot.y}`, spot.level]));
  return sdk.getNearbyLocs({ radius: 30 })
    .filter((loc) => /shipwreck/i.test(loc.name ?? "") && (loc.options ?? []).includes("Inspect"))
    .map((loc) => ({ x: loc.x, y: loc.y, z: loc.z, name: loc.name, level: level.get(`${loc.x},${loc.y}`) ?? 1 }));
}

async function board({ sdk, actions }) {
  const S = sdk;
  const { dock } = S.sailing(S.self());
  const walked = await actions.walkTo(dock.x, dock.y, 2, { z: dock.z, timeoutTicks: 3000 });
  if (!walked.success) throw new Error(`Cannot get to The Pandemonium: ${walked.message}`);
  await actions.interactLoc(/^Gangplank$/, "Board");
  await sdk.waitForCondition(() => S.sailing(S.self()).aboard, 10).catch(() => null);
  if (!S.sailing(S.self()).aboard) throw new Error("Could not board the boat");
}

/** Takes the helm and sails for the wreck (the route keeps the hull off the land) until within STOP_TILES of it. */
async function sail({ actions, log }, wreck) {
  log(`Sailing to a ${wreck.name} at ${wreck.x},${wreck.y}`);
  await actions.interactLoc(/^Helm$/, "Navigate");
  const sailed = await actions.sailTo(wreck.x, wreck.y, STOP_TILES, { timeoutTicks: 1500 });
  if (!sailed.success) throw new Error(`Cannot sail to the ${wreck.name}: ${sailed.message}`);
  await actions.interactLoc(/^Helm$/, "Escape").catch(() => null);
}

async function run(ctx) {
  const { sdk, actions, params, log, state } = ctx;
  const S = sdk;
  const self = S.self();
  if (!S.sailing(self).boats) throw new Error("The bot owns no boat (its plan's setup gives one: boat: \"raft\")");
  const level = S.maxLevel(self, "sailing");
  const xpAtStart = sdk.getSkillXp("Sailing");
  while (!params.xp || sdk.getSkillXp("Sailing") - xpAtStart < params.xp) {
    if (!S.sailing(self).aboard) await board(ctx);
    if (sdk.getInventory().length >= 28) {
      for (const name of new Set(sdk.getInventory().map((item) => item.name))) if (SALVAGE.test(name)) await actions.dropItem(name);
    }
    const at = S.sailing(self).at;
    // A raised wreck in view first; else sail to the nearest spot where one can rise (the wiki's map) and look again there.
    const spots = S.salvageSites();
    state.looked ??= new Map();
    let wreck = nearestWreck(raisedInView(sdk, spots), at, level, params.range);
    if (!wreck) {
      const fresh = spots.filter((spot) => (state.looked.get(`${spot.x},${spot.y}`) ?? -Infinity) < Date.now() - 120000);
      const spot = nearestWreck(fresh, at, level, params.range);
      if (!spot) {
        log(`No shipwreck spot for Sailing ${level} within ${params.range} tiles`);
        await sdk.waitForTicks(50);
        continue;
      }
      await sail(ctx, spot);
      state.looked.set(`${spot.x},${spot.y}`, Date.now());
      wreck = nearestWreck(raisedInView(sdk, spots), S.sailing(self).at ?? at, level, params.range);
      if (!wreck) continue;
    }
    if (near(S.sailing(self).at ?? at, wreck) > STOP_TILES + 2) await sail(ctx, wreck);
    const hook = sdk.getNearbyLocs({ radius: 10 }).find((loc) => /salvaging hook/i.test(loc.name) && (loc.options ?? []).includes("Deploy"));
    if (!hook) throw new Error("The boat has no salvaging hook");
    const before = sdk.getInventory().length;
    await actions.interactLoc(hook, "Deploy");
    // Salvage comes in until the bag is full or the wreck sinks.
    await sdk.waitForCondition(() => sdk.getInventory().length >= 28 || !raisedInView(sdk, spots).some((each) => each.x === wreck.x && each.y === wreck.y), 300).catch(() => null);
    state.salvaged = (state.salvaged ?? 0) + Math.max(0, sdk.getInventory().length - before);
  }
  return "stop";
}

const sailing = {
  id: "sailing",
  name: "Sailing: shipwreck salvaging",
  members: true,
  description: "Boards its boat at The Pandemonium, sails to the nearest raised shipwreck its level allows and salvages it with its hook.",
  params: {
    range: { type: "number", label: "How far it sails for a wreck (tiles)", default: 150, min: 10, max: 400 },
    xp: { type: "number", label: "Sailing XP to gain before it stops (0 = forever)", default: 0, min: 0 },
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "SailingScript",
  description: "Player script: Sailing, shipwreck salvaging.",
  members: true,
  script: sailing,
  nearestWreck,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(sailing));
  },
};
