"use strict";

// Bot script: Wintertodt (members, Firemaking 50). Walks to the Doors of Dinh, goes in, and plays the
// round as a player does: lights and fixes the braziers, chops bruma roots, fletches them into
// kindling with a knife, and feeds the burning brazier; eats when the cold hurts. Between rounds it
// waits inside. Bring an axe, a knife, a tinderbox, a hammer and food (the account setup).
// Through the player SDK only.
// DRAFT: not verified live yet (round timing, round detection); see docs/living-world-port.md.

const CAMP = { x: 1630, y: 3957 };
const inPrison = (me) => me.x >= 1600 && me.x <= 1663 && me.y >= 3968 && me.y <= 4031;
const ROOT = /^bruma root$/i;
const KINDLING = /^bruma kindling$/i;

const count = (sdk, pattern) => sdk.getInventory().filter((item) => pattern.test(item.name)).length;

async function enter({ sdk, bot, log }) {
  await bot.walkTo(CAMP.x, CAMP.y, 3);
  const doors = await bot.interactLoc(/Doors of Dinh/i, "Enter");
  if (!doors.success) {
    log(`Could not enter the Doors of Dinh: ${doors.message}`);
    return false;
  }
  await sdk.waitForTicks(6);
  return inPrison(sdk.getPlayer());
}

/** Nearest loc of a name with an option, or null. */
const nearest = (sdk, name, option) => sdk.findNearbyLoc(name, { radius: 24, option });

async function eatIfCold({ sdk, bot, params }) {
  const me = sdk.getPlayer();
  if (me.hitpoints > Math.max(1, Math.floor((me.maxHitpoints * params.eatAt) / 100))) return false;
  const ate = await bot.eatFood(params.food ? new RegExp(params.food, "i") : undefined);
  return ate.success;
}

/** One pass of the round: the first thing that needs doing. */
async function turn(ctx) {
  const { sdk, bot, params } = ctx;
  if (await eatIfCold(ctx)) return;
  // A broken brazier is fixed, an unlit one lit: both are points and both keep the round going.
  if (sdk.findInventoryItem(/hammer/i) && nearest(sdk, /^brazier$/i, "Fix")) {
    await bot.interactLoc(/^brazier$/i, "Fix");
    return;
  }
  if (nearest(sdk, /^brazier$/i, "Light")) {
    await bot.interactLoc(/^brazier$/i, "Light");
    return;
  }
  const fuel = count(sdk, ROOT) + count(sdk, KINDLING);
  const burning = nearest(sdk, /^burning brazier$/i, "Feed");
  // Fletch the roots into kindling (worth more points) before feeding.
  if (params.fletch && count(sdk, ROOT) > 0 && sdk.findInventoryItem(/knife/i) && (fuel >= params.bag || !burning)) {
    await bot.useItemOnItem("Knife", "Bruma root");
    await bot.waitForIdle(40);
    return;
  }
  if (burning && fuel > 0 && (fuel >= params.bag || sdk.getInventory().length >= 27 || !nearest(sdk, /^bruma roots$/i, "Chop"))) {
    await bot.interactLoc(/^burning brazier$/i, "Feed");
    await bot.waitForIdle(120);
    return;
  }
  if (nearest(sdk, /^bruma roots$/i, "Chop") && sdk.getInventory().length < 28) {
    await bot.interactLoc(/^bruma roots$/i, "Chop");
    await bot.waitForIdle(40);
    return;
  }
  await sdk.waitForTicks(4);
}

async function run(ctx) {
  const { sdk, params, log, state } = ctx;
  state.rounds ??= 0;
  state.idleTurns ??= 0;
  while (!params.rounds || state.rounds < params.rounds) {
    if (!inPrison(sdk.getPlayer()) && !(await enter(ctx))) {
      await sdk.waitForTicks(100);
      continue;
    }
    const before = sdk.getSkillXp("firemaking") ?? 0;
    await turn(ctx);
    const gained = (sdk.getSkillXp("firemaking") ?? 0) > before;
    state.idleTurns = gained ? 0 : state.idleTurns + 1;
    // A round is some minutes of feeding; when nothing has come of many turns the round is over: count it.
    if (state.idleTurns >= params.patience) {
      state.rounds += 1;
      state.idleTurns = 0;
      log(`Round ${state.rounds} done`);
    }
  }
  return "stop";
}

const wintertodt = {
  id: "wintertodt",
  group: "minigames",
  name: "Wintertodt",
  members: true,
  description:
    "Plays Wintertodt behind the Doors of Dinh: lights and fixes the braziers, chops bruma roots, fletches kindling " +
    "and feeds the fire, and eats when the cold bites.",
  params: {
    rounds: { type: "number", label: "Rounds before it stops (0 = forever)", default: 0, min: 0 },
    fletch: { type: "boolean", label: "Fletch roots into kindling first (needs a knife)", default: true },
    food: { type: "string", label: "Food to eat (a name pattern); empty: anything edible" },
    eatAt: { type: "number", label: "Eat at this percent of hitpoints", default: 50, min: 5, max: 95 },
    bag: { type: "number", label: "Feed once the bag holds this much fuel", default: 12, min: 1, max: 27 },
    patience: { type: "number", label: "Turns with no Firemaking XP before a round counts as over", default: 40, min: 5 },
  },
  setup: { skills: { firemaking: 55, woodcutting: 40, hitpoints: 60 }, inventory: ["Bronze axe", "Knife", "Tinderbox", "Hammer"] },
  progress: () => true,
  run,
};

module.exports = {
  name: "WintertodtScript",
  description: "Bot script: Wintertodt.",
  members: true,
  script: wintertodt,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(wintertodt));
  },
};
