"use strict";
const { withHidden } = require("../../player-sdk/Reads.PlayerSdk");

// Bot script: pickpocket people for Thieving. It goes to the nearest place the target is found, pickpockets
// the nearest one, eats when hurt from the stuns, opens its coin pouches before they reach 28, and drops what
// it does not keep when the bag is full. Stalls are the gather script (Steal-from). Through the player SDK only.

// Who a thief works on as it levels, by the Thieving level each needs.
const LADDER = [
  { npc: "Man", level: 1 },
  { npc: "Farmer", level: 10 },
  { npc: "Al Kharid warrior", level: 25 },
  { npc: "Master Farmer", level: 38 },
  { npc: "Guard", level: 40 },
  { npc: "Knight of Ardougne", level: 55 },
  { npc: "Paladin", level: 70 },
  { npc: "Hero", level: 80 },
];

const KEEP = /^(coins|coin pouch|.*seed|cake|bread|trout|salmon|lobster|swordfish|jug of wine|.*pie)$/i;
const exact = (name) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");

/** The target: the one named, or the best on the ladder the bot's level allows. */
function chooseTarget(level, wanted) {
  if (wanted && wanted !== "best") return wanted;
  const fitting = LADDER.filter((entry) => entry.level <= level);
  return fitting[fitting.length - 1].npc;
}

async function run(ctx) {
  const { sdk, actions, params, log, state } = ctx;
  const S = withHidden(sdk);
  const self = S.self();
  const name = chooseTarget(S.maxLevel(self, "thieving"), params.target);
  const pattern = exact(name);
  const xpAtStart = sdk.getSkillXp("Thieving");
  state.steals ??= 0;
  log(`Pickpocketing: ${name}`);
  while (!params.xp || sdk.getSkillXp("Thieving") - xpAtStart < params.xp) {
    const me = sdk.getPlayer();
    if (me.hitpoints <= Math.max(3, me.maxHitpoints / 2) && !(await actions.eatFood()).success && me.hitpoints <= 3) {
      // Out of food and nearly out of hitpoints: wait for them to come back rather than be stunned to death.
      await sdk.waitForTicks(100);
      continue;
    }
    const pouches = sdk.findInventoryItem(/^coin pouch$/i);
    if (pouches && (pouches.amount >= 26 || sdk.getInventory().length >= 28)) {
      sdk.sendUseItem(pouches.slot, (pouches.options ?? []).find((option) => /^open-all$/i.test(option)) ?? 1);
      await sdk.waitForTicks(2);
    }
    if (sdk.getInventory().length >= 28) {
      for (const item of new Set(sdk.getInventory().map((entry) => entry.name))) if (!KEEP.test(item)) await actions.dropItem(item);
      if (sdk.getInventory().length >= 28) return "stop";
    }
    if (!sdk.findNearbyNpc(pattern, { radius: 15, option: "Pickpocket" })) {
      const [where] = S.npcClusters("names", [name.toLowerCase()], S.location(self));
      if (!where) throw new Error(`No ${name} anywhere to pickpocket`);
      const walked = await actions.walkTo(where.x, where.y, 4, { z: where.z });
      if (!walked.success) throw new Error(`Cannot get to the ${name}s: ${walked.message}`);
      if (!sdk.findNearbyNpc(pattern, { radius: 15, option: "Pickpocket" })) await sdk.waitForTicks(10);
      continue;
    }
    const result = await actions.pickpocketNpc(pattern);
    if (result.success) state.steals += 1;
    else await sdk.waitForTicks(2);
  }
  log(`Done: ${state.steals} pickpockets`);
  return "stop";
}

const thieving = {
  id: "thieving",
  name: "Pickpocketing",
  members: true,
  description: "Pickpockets people for Thieving: a named NPC or the best its level allows, eating when hurt, opening coin pouches.",
  params: {
    target: { type: "string", label: "NPC to pickpocket (Man, Farmer, Guard ...) or best for its level", default: "best" },
    xp: { type: "number", label: "Thieving XP to gain before it stops (0 = forever)", default: 0, min: 0 },
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "ThievingScript",
  description: "Player script: pickpocketing.",
  members: true,
  script: thieving,
  chooseTarget,
  LADDER,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(thieving));
  },
};
