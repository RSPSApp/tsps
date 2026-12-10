"use strict";

// Bot script: Sailing by shipwreck salvaging. It boards its boat at The Pandemonium, takes the helm and steers for
// the nearest raised shipwreck its Sailing level allows, lowers the sails beside it, deploys its salvaging hook and
// drops the salvage when the bag is full, then the next wreck. Through the player SDK only.

const near = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
// A hook reaches 8 tiles from the deck; the boat stops a little inside that.
const STOP_TILES = 5;
const SALVAGE = /salvage$/i;

/** The helm heading (0-15) from one tile to another: angle 0 is south, 512 west, 1024 north, clockwise. */
function headingTo(from, to) {
  const angle = Math.round(Math.atan2(-(to.x - from.x), -(to.y - from.y)) * (2048 / (2 * Math.PI))) & 2047;
  return Math.round(angle / 128) & 15;
}

/** The nearest raised wreck its level allows within `range` tiles of the boat, or null. */
function nearestWreck(wrecks, at, level, range) {
  return wrecks
    .filter((wreck) => wreck.level <= level && wreck.z === at.z && near(wreck, at) <= range)
    .sort((a, b) => near(a, at) - near(b, at))[0] ?? null;
}

async function board({ sdk, actions }) {
  const S = sdk.server;
  const { dock } = S.sailing(S.self());
  const walked = await actions.walkTo(dock.x, dock.y, 2, { z: dock.z, timeoutTicks: 3000 });
  if (!walked.success) throw new Error(`Cannot get to The Pandemonium: ${walked.message}`);
  await actions.interactLoc(/^Gangplank$/, "Board");
  await sdk.waitForCondition(() => S.sailing(S.self()).aboard, 10).catch(() => null);
  if (!S.sailing(S.self()).aboard) throw new Error("Could not board the boat");
}

/** Takes the helm and steers for the wreck until the boat is within STOP_TILES of it, then lowers the sails. */
async function sail({ sdk, actions, log }, wreck) {
  const S = sdk.server;
  const self = S.self();
  log(`Sailing to a ${wreck.name} at ${wreck.x},${wreck.y}`);
  await actions.interactLoc(/^Helm$/, "Navigate");
  let last = S.sailing(self).at;
  let still = 0;
  for (let ticks = 0; ticks < 1500; ticks += 3) {
    const at = S.sailing(self).at;
    if (!at) throw new Error("Not on the boat");
    if (near(at, wreck) <= STOP_TILES) break;
    sdk.sendSetHeading(headingTo(at, wreck));
    await sdk.waitForTicks(3);
    still = near(S.sailing(self).at ?? at, last) === 0 ? still + 3 : 0;
    last = S.sailing(self).at ?? at;
    if (still >= 30) throw new Error("The boat makes no headway (land in the way?)");
  }
  await actions.interactLoc(/^Sails$/, "Un-set");
  await actions.interactLoc(/^Helm$/, "Escape").catch(() => null);
}

async function run(ctx) {
  const { sdk, actions, params, log, state } = ctx;
  const S = sdk.server;
  const self = S.self();
  if (!S.giveBoat(self, "raft")) throw new Error("The bot has no boat");
  const level = S.maxLevel(self, "sailing");
  const xpAtStart = sdk.getSkillXp("Sailing");
  while (!params.xp || sdk.getSkillXp("Sailing") - xpAtStart < params.xp) {
    if (!S.sailing(self).aboard) await board(ctx);
    if (sdk.getInventory().length >= 28) {
      for (const name of new Set(sdk.getInventory().map((item) => item.name))) if (SALVAGE.test(name)) await actions.dropItem(name);
    }
    const at = S.sailing(self).at;
    const wreck = nearestWreck(S.shipwrecks(), at, level, params.range);
    if (!wreck) {
      log(`No shipwreck for Sailing ${level} within ${params.range} tiles`);
      await sdk.waitForTicks(50);
      continue;
    }
    if (near(at, wreck) > STOP_TILES + 2) await sail(ctx, wreck);
    const hook = sdk.getNearbyLocs({ radius: 10 }).find((loc) => /salvaging hook/i.test(loc.name) && (loc.options ?? []).includes("Deploy"));
    if (!hook) throw new Error("The boat has no salvaging hook");
    const before = sdk.getInventory().length;
    await actions.interactLoc(hook, "Deploy");
    // Salvage comes in until the bag is full or the wreck sinks.
    await sdk.waitForCondition(() => sdk.getInventory().length >= 28 || !S.shipwrecks().some((each) => each.x === wreck.x && each.y === wreck.y), 300).catch(() => null);
    state.salvaged = (state.salvaged ?? 0) + Math.max(0, sdk.getInventory().length - before);
  }
  return "stop";
}

const sailing = {
  id: "sailing",
  group: "skilling",
  name: "Sailing: shipwreck salvaging",
  members: true,
  description: "Boards its boat at The Pandemonium, sails to the nearest raised shipwreck its level allows and salvages it with its hook.",
  params: {
    range: { type: "number", label: "How far it sails for a wreck (tiles)", default: 150, min: 10, max: 400 },
    xp: { type: "number", label: "Sailing XP to gain before it stops (0 = forever)", default: 0, min: 0 },
  },
  setup: { skills: { sailing: 15 } },
  progress: () => true,
  run,
};

module.exports = {
  name: "SailingScript",
  description: "Player script: Sailing, shipwreck salvaging.",
  members: true,
  script: sailing,
  headingTo,
  nearestWreck,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(sailing));
  },
};
