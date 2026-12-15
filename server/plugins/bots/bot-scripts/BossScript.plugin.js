"use strict";
const { withHidden } = require("../../player-sdk/Reads.PlayerSdk");

// Bot script: boss kills. Stocks up at the nearest bank (food and potions), walks to the boss's
// spawn, switches on the protection prayer for its attack style, kills it as many times as asked
// with train_combat (eat, loot, rest), and goes back to the bank when the food runs out. Through the
// player SDK only; the boss's place is where the world spawned it (sdk.npcClusters).
// Phase-by-phase fights (Nex, the raids) are not scripted yet: this fights a boss like any monster.

const PROTECT = { melee: "Protect from Melee", ranged: "Protect from Missiles", magic: "Protect from Magic" };
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const foodCount = (sdk, food) => sdk.countInventoryItems(new RegExp(food, "i"));

/** Bank for food (and a potion): what the bag lacks, up to `amount`. */
async function restock({ sdk, actions, log }, params) {
  const opened = await actions.openBank();
  if (!opened.success) {
    log(`No bank to restock at: ${opened.message}`);
    return false;
  }
  const have = foodCount(sdk, params.food);
  if (have < params.amount) {
    const result = await actions.withdrawItem(new RegExp(params.food, "i"), params.amount - have);
    if (!result.success) log(`No ${params.food} in the bank: ${result.message}`);
  }
  if (params.potion && !sdk.findInventoryItem(new RegExp(params.potion, "i"))) await actions.withdrawItem(new RegExp(params.potion, "i"), 1);
  await actions.closeBank();
  return foodCount(sdk, params.food) > 0;
}

async function walkToBoss({ sdk, actions, log }, params) {
  const S = withHidden(sdk);
  // Spawns are on the ground plane (a bot upstairs walks down to them), so ask from there.
  const me = S.location(S.self());
  const spots = S.npcClusters("attackableNames", [params.boss.toLowerCase()], { ...me, z: 0 });
  if (!spots.length) {
    log(`No ${params.boss} spawn found`);
    return false;
  }
  for (const spot of spots.slice(0, 3)) {
    const walked = await actions.walkTo(spot.x, spot.y, 6, { z: spot.z });
    if (walked.success) return true;
    log(`Cannot walk to ${params.boss} at ${spot.x},${spot.y},${spot.z}: ${walked.message}`);
  }
  return false;
}

async function run(ctx) {
  const { sdk, actions, params, state, log } = ctx;
  state.bossKills ??= 0;
  while (!params.kills || state.bossKills < params.kills) {
    if (params.food && foodCount(sdk, params.food) < Math.max(1, Math.floor(params.amount / 3))) {
      if (!(await restock(ctx, params))) {
        await sdk.waitForTicks(100);
        continue;
      }
    }
    if (!(await walkToBoss(ctx, params))) {
      await sdk.waitForTicks(100);
      continue;
    }
    if (params.protect !== "none") await actions.activatePrayer(PROTECT[params.protect]);
    const before = state.bossKills;
    await ctx.runScript("train_combat", {
      style: params.style, target: `^${escapeRegex(params.boss)}$`, radius: 30, food: params.food || undefined,
      loot: params.loot, until: "you (have )?(defeated|killed)|valuable drop", trips: 1, eatAt: 55,
    });
    state.bossKills += 1;
    log(`${params.boss}: kill ${state.bossKills}${before === state.bossKills ? " (none)" : ""}`);
    await actions.deactivateAllPrayers();
  }
  return "stop";
}

const boss = {
  id: "boss",
  name: "Boss",
  members: true,
  description:
    "Kills a boss: banks for food, walks to its spawn, prays against its attack style, fights with train_combat " +
    "(eat, loot, rest) and returns to the bank when the food is gone.",
  params: {
    boss: { type: "string", label: "Boss name as the game spawns it (e.g. Giant Mole, General Graardor)", default: "Giant Mole" },
    style: { type: "choice", label: "Combat style", choices: ["melee", "ranged", "magic"], default: "melee" },
    protect: { type: "choice", label: "Protection prayer", choices: ["none", "melee", "ranged", "magic"], default: "none" },
    food: { type: "string", label: "Food to bring (name pattern)", default: "shark" },
    amount: { type: "number", label: "How much food to bring", default: 20, min: 0, max: 28 },
    potion: { type: "string", label: "A potion to bring (name pattern); empty for none" },
    loot: { type: "list", label: "Ground items to pick up", default: ["Coins", "Bones"] },
    kills: { type: "number", label: "Kills before it stops (0 = forever)", default: 0, min: 0 },
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "BossScript",
  description: "Bot script: kill a boss, with banking and prayer.",
  members: true,
  script: boss,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(boss));
  },
};
