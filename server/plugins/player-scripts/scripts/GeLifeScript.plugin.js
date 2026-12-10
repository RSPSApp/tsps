"use strict";

// Player script: Grand Exchange life. The people who stand around the exchange: bankstanders at the
// booths, alchemists, gem cutters, fletchers and stringers working a bag, bonfire tenders, and
// folk who stand and chat. One script with a `role`; a deployment plan (living-ge) fills the
// square with a mix. Items come with the account (a plan row's setup), nothing is spawned in the
// world. Through the player SDK only.

const GE = { x: 3164, y: 3488, z: 0 };
const ROLES = ["bankstander", "alcher", "crafter", "bonfire", "social"];
const LINES = [
  "anyone selling noted oak logs?", "buying rune scimitar 14k", "gl everyone", "this price is wild",
  "just got back from vorkath", "who has a spare tinderbox", "lol", "selling 10k lobsters", "wts dragon bones", "brb banking",
];

const between = (low, high) => low + Math.floor(Math.random() * (high - low + 1));

async function wander(ctx, radius) {
  const { bot } = ctx;
  return bot.walkTo(GE.x + between(-radius, radius), GE.y + between(-radius, radius), 1);
}

const roles = {
  async bankstander(ctx) {
    const { sdk, bot } = ctx;
    await wander(ctx, 4);
    if ((await bot.openBank()).success) {
      await sdk.waitForTicks(between(10, 40));
      await bot.closeBank();
    }
    await sdk.waitForTicks(between(20, 120));
  },
  async alcher(ctx) {
    const { sdk, bot, params } = ctx;
    const item = sdk.getInventory().find((entry) => !/coins|rune$|nature/i.test(entry.name) && (!params.item || new RegExp(params.item, "i").test(entry.name)));
    if (!item) return "stop";
    await bot.enchantItem(item.name, "High Level Alchemy");
    await sdk.waitForTicks(5);
    return undefined;
  },
  async crafter(ctx) {
    const { sdk, bot, params } = ctx;
    const first = sdk.findInventoryItem(new RegExp(params.item, "i"));
    const second = sdk.findInventoryItem(new RegExp(params.with, "i"));
    if (!first || !second) {
      // Back to the booth for more, then on.
      await bot.openBank();
      await bot.depositAll();
      await bot.withdrawItem(new RegExp(params.item, "i"), 14);
      await bot.withdrawItem(new RegExp(params.with, "i"), 14);
      await bot.closeBank();
      return undefined;
    }
    await bot.useItemOnItem(first.name, second.name);
    if (sdk.getCreationMenu()) await bot.makeFromMenu(new RegExp(params.product || ".", "i"), 28);
    await bot.waitForIdle(120);
    return undefined;
  },
  async bonfire(ctx) {
    const { sdk, bot } = ctx;
    const logs = sdk.findInventoryItem(/logs/i);
    if (!logs) return "stop";
    const fire = sdk.findNearbyLoc(/fire/i, { radius: 8 });
    if (!fire) {
      await bot.burnLogs(/logs/i);
      return undefined;
    }
    await bot.useItemOnLoc(logs.name, /fire/i);
    await bot.waitForIdle(120);
    return undefined;
  },
  async social(ctx) {
    const { sdk, bot, params } = ctx;
    await wander(ctx, 3);
    sdk.say(params.lines[between(0, params.lines.length - 1)]);
    await sdk.waitForTicks(between(60, 300));
  },
};

async function run(ctx) {
  const { params, sdk } = ctx;
  await ctx.bot.walkTo(GE.x, GE.y, 6);
  for (let turns = 0; !params.turns || turns < params.turns; turns += 1) {
    if ((await roles[params.role](ctx)) === "stop") return "stop";
    await sdk.waitForTicks(1);
  }
  return "stop";
}

const geLife = {
  id: "ge_life",
  group: "world",
  name: "Grand Exchange life",
  description:
    "Stands around the Grand Exchange as a bankstander, high alchemist, crafter (fletching, stringing, gems), bonfire tender or " +
    "chatter. Deploy several roles with the living-ge plan.",
  params: {
    role: { type: "choice", label: "Role", choices: ROLES, default: "bankstander" },
    item: { type: "string", label: "Alcher: only this item; crafter: the item used (name pattern)" },
    with: { type: "string", label: "Crafter: used on this item (name pattern, e.g. knife, bow string)" },
    product: { type: "string", label: "Crafter: product on the make menu (name pattern)" },
    lines: { type: "list", label: "Social: what they say", default: LINES },
    turns: { type: "number", label: "Rounds before it stops (0 = forever)", default: 0, min: 0 },
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "GeLifeScript",
  description: "Player script: life around the Grand Exchange.",
  script: geLife,
  ROLES, GE,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(geLife));
  },
};
