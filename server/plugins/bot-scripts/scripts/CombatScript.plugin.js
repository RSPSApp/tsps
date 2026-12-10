"use strict";

// Player script: train combat. Fights attackable NPCs whose combat level suits the bot, eats when
// hurt, rests when out of food, buries bones, picks up loot, moves on to the nearest group of
// suitable monsters when none are left, and wears the best gear it carries. One script for melee,
// ranged and magic, and for Slayer-style hunts of one named monster. It reads and clicks only
// through the player SDK (sdk.server for the world's NPC spawns).

// The monsters a bot trains on, by the level of the weakest of what it trains (the original
// framework's stages): `npc` is the combat level band of the opponents.
const STAGES = [
  { minLevel: 1, npc: { min: 1, max: 5 } },
  { minLevel: 10, npc: { min: 2, max: 13 } },
  { minLevel: 20, npc: { min: 9, max: 27 } },
  { minLevel: 40, npc: { min: 20, max: 45 } },
  { minLevel: 60, npc: { min: 45, max: 100 } },
];
const MELEE = ["attack", "strength", "defence"];
// Attack style buttons on the combat tab (0-3) that train each melee skill.
const STYLE_SLOT = { attack: 0, strength: 1, defence: 3 };
// Metals worst to best, for ranking armour and weapons of one kind; weapon types best first.
const METALS = ["bronze", "iron", "steel", "black", "mithril", "adamant", "rune", "dragon"];
const WEAPONS = ["scimitar", "longsword", "battleaxe", "warhammer", "mace", "shortsword", "axe", "dagger"];
const ARMOUR = ["full helm", "med helm", "platebody", "chainbody", "platelegs", "plateskirt", "kiteshield", "sq shield", "boots", "gloves"];
const CLUSTER_SPREAD = 4;

const lower = (text) => String(text ?? "").toLowerCase();
const metalRank = (name) => METALS.findIndex((metal) => lower(name).startsWith(`${metal} `));
const kindOf = (name, kinds) => kinds.find((kind) => lower(name).includes(kind));

function stageFor(level) {
  return [...STAGES].reverse().find((stage) => level >= stage.minLevel) ?? STAGES[0];
}

function skillsOf(sdk) {
  const level = (name) => sdk.getSkill(name)?.baseLevel ?? 1;
  return { level, melee: Math.min(...MELEE.map(level)) };
}

/** What it trains: `style` "ranged"/"magic", else the lowest melee skill (or the one asked for). */
function trainedSkill(sdk, params) {
  if (params.style === "ranged") return "ranged";
  if (params.style === "magic") return "magic";
  if (params.trains !== "lowest") return params.trains;
  const { level } = skillsOf(sdk);
  return [...MELEE].sort((a, b) => level(a) - level(b))[0];
}

function opponentBand(sdk, params, skill) {
  if (params.minLevel || params.maxLevel) return { min: params.minLevel || 1, max: params.maxLevel || 126 };
  const { level } = skillsOf(sdk);
  return stageFor(level(skill)).npc;
}

const FOOD_NAMES = /^(cooked|trout|salmon|tuna|lobster|swordfish|shark|anglerfish|manta|anchovies|shrimps|sardine|herring|pike|bread|cake|pie|pizza|meat|chicken)/i;
const isFood = (item) => (item.options ?? []).includes("Eat") || FOOD_NAMES.test(item.name);

function foodIn(sdk, params) {
  if (params.food) return sdk.findInventoryItem(new RegExp(params.food, "i"));
  return sdk.getInventory().find(isFood) ?? null;
}

function hurt(sdk, percent) {
  const me = sdk.getPlayer();
  return me.hitpoints <= Math.max(1, Math.floor((me.maxHitpoints * percent) / 100));
}

/** Whether another player or monster is already fighting this NPC. */
function claimed(npc, me) {
  return npc.interactingIndex >= 0 && npc.interactingIndex !== me.index;
}

function candidates(sdk, params, band, radius, skip) {
  const me = sdk.getPlayer();
  const hunted = params.target ? new RegExp(params.target, "i") : null;
  const home = params.area;
  return sdk.getNearbyNpcs({ radius })
    .filter((npc) => (npc.options ?? []).includes("Attack") && !claimed(npc, me) && !skip?.has(npc.index))
    .filter((npc) => (hunted ? hunted.test(npc.name) : npc.combatLevel >= band.min && npc.combatLevel <= band.max))
    .filter((npc) => !home || Math.max(Math.abs(npc.x - home.x), Math.abs(npc.y - home.y)) <= params.radius)
    .sort((a, b) => a.distance - b.distance);
}

/** Wear the best metal armour and weapon it carries that it may wear and that beats what it has on. */
async function dress({ sdk, actions }) {
  const worn = sdk.getEquipment().filter(Boolean);
  const carried = sdk.getInventory()
    .filter((item) => (item.options ?? []).some((option) => /Wield|Wear/.test(option)) && metalRank(item.name) >= 0)
    .filter((item) => sdk.server.canWear(sdk.server.self(), item.id))
    .sort((a, b) => metalRank(b.name) - metalRank(a.name));
  for (const item of carried) {
    const kind = kindOf(item.name, [...WEAPONS, ...ARMOUR]);
    if (!kind) continue;
    const on = worn.find((slot) => kindOf(slot.name, [...WEAPONS, ...ARMOUR]) === kind);
    if (on && metalRank(on.name) >= metalRank(item.name)) continue;
    if ((await actions.equipItem(item.name)).success) return true;
  }
  return false;
}

async function eatOrRest(ctx) {
  const { sdk, actions, params, state } = ctx;
  const food = foodIn(sdk, params);
  if (food) {
    await actions.eatFood(food.name);
    return;
  }
  // No food: stop fighting and stand still until it has recovered (it heals about a point a minute).
  state.restUntil = sdk.tick() + 500;
  await actions.waitForIdle(10);
  await sdk.waitForTicks(20);
}

// The spell a magic trainer casts: Wind Strike, from the staff of air and mind runes it starts with.
// ponytail: one spell at every level; stronger strikes and bolts when magic training matters.
const SPELL = "Wind Strike";

/** A magic trainer casts on what it fights (it has no autocast); others leave the fight to the game. */
async function cast({ sdk, actions, params }, npc) {
  if (params.style !== "magic" || !npc) return false;
  return (await actions.castSpell(npc, SPELL)).success;
}

async function setStyle(ctx, skill) {
  const { sdk, params } = ctx;
  if (!MELEE.includes(skill) || params.style !== "melee") return;
  const slot = STYLE_SLOT[skill];
  if (sdk.getCombatStyle()?.slot !== slot) sdk.sendSetCombatStyle(slot);
}

async function moveToCluster(ctx, band, skill) {
  const { sdk, actions, state, params, log } = ctx;
  const S = sdk.server;
  const me = S.location(S.self());
  const levels = [];
  for (let level = band.min; level <= band.max; level += 1) levels.push(String(level));
  state.avoid ??= new Map();
  const now = sdk.tick();
  // A named target is looked up by name (every attackable monster whose name fits), else by level.
  let spots;
  if (params.target) {
    const hunted = new RegExp(params.target, "i");
    spots = S.npcClusters("attackableNames", S.npcClusterKeys("attackableNames").filter((name) => hunted.test(name)), me);
  } else {
    spots = S.npcClusters("combatLevels", levels, me);
  }
  spots = spots.filter((cluster) => (state.avoid.get(cluster.key) ?? 0) < now);
  if (!spots.length) return false;
  // The nearest few: trainers at one place crowd it, so pick among them.
  const spot = spots[Math.floor(Math.random() * Math.min(spots.length, CLUSTER_SPREAD))];
  state.avoid.set(spot.key, now + 1000);
  log(`Looking for ${skill} opponents at ${spot.x}, ${spot.y}`);
  const result = await actions.walkTo(spot.x, spot.y, 6);
  if (!result.success) state.avoid.set(spot.key, now + 1000);
  return true;
}

const tasks = [
  {
    name: "finished",
    when: ({ sdk, state, params }) => {
      if (!params.until) return false;
      const until = new RegExp(params.until, "i");
      const lines = sdk.getChat({ types: ["game"], limit: 30 });
      // Only what is said from now on counts, not the last task's message.
      if (state.chatSerial === undefined) {
        state.chatSerial = lines.length ? lines[lines.length - 1].serial : 0;
        return false;
      }
      const fresh = lines.filter((line) => line.serial > state.chatSerial);
      if (fresh.length) state.chatSerial = fresh[fresh.length - 1].serial;
      return fresh.some((line) => until.test(String(line.text).replace(/<[^>]*>/g, "")));
    },
    run: () => "stop",
  },
  {
    name: "rest",
    when: ({ state, sdk }) => state.restUntil > sdk.tick(),
    async run({ sdk, state, params }) {
      await sdk.waitForTicks(10);
      const me = sdk.getPlayer();
      if (me.hitpoints >= (me.maxHitpoints * params.startAt) / 100 || foodIn(sdk, params)) state.restUntil = 0;
    },
  },
  {
    name: "eat",
    when: ({ sdk, params }) => hurt(sdk, params.eatAt) && sdk.getPlayer().inCombat,
    run: eatOrRest,
  },
  {
    name: "heal",
    when: ({ sdk, params }) => hurt(sdk, params.startAt) && !!foodIn(sdk, params),
    run: eatOrRest,
  },
  {
    name: "dress",
    when: ({ sdk, state }) => !sdk.getPlayer().inCombat && (state.dressed ?? 0) < sdk.tick() - 200,
    async run(ctx) {
      ctx.state.dressed = ctx.sdk.tick();
      if (ctx.params.dress) await dress(ctx);
    },
  },
  {
    name: "bury bones",
    when: ({ sdk, params }) => params.bury && !sdk.getPlayer().inCombat && !!sdk.findInventoryItem(/bones/i),
    async run({ sdk }) {
      const bones = sdk.findInventoryItem(/bones/i);
      if (bones) {
        sdk.sendUseItem(bones.slot, "Bury");
        await sdk.waitForTicks(2);
      }
    },
  },
  {
    name: "loot",
    when: ({ sdk, params }) => !sdk.getPlayer().inCombat && params.loot.length > 0 && params.loot.some((name) => sdk.findGroundItem(new RegExp(name, "i"), { radius: 6 })),
    async run({ sdk, actions, params }) {
      for (const name of params.loot) {
        const item = sdk.findGroundItem(new RegExp(name, "i"), { radius: 6 });
        if (item) {
          await actions.pickupItem(item);
          return;
        }
      }
    },
  },
  {
    name: "fight",
    when: ({ sdk }) => sdk.getPlayer().inCombat,
    async run(ctx) {
      const { sdk, state, params } = ctx;
      // Keep the style on what it trains, then let the fight run a few ticks.
      await setStyle(ctx, trainedSkill(sdk, params));
      state.idleSince = null;
      await cast(ctx, sdk.getNearbyNpc(sdk.getPlayer().targetIndex));
      await sdk.waitForTicks(3);
    },
  },
  {
    name: "find target",
    when: () => true,
    async run(ctx) {
      const { sdk, actions, state, params, log } = ctx;
      const skill = trainedSkill(sdk, params);
      const band = opponentBand(sdk, params, skill);
      await setStyle(ctx, skill);
      if (params.trips && (state.kills ?? 0) >= params.trips) return "stop";
      const here = candidates(sdk, params, band, params.radius, state.skip);
      if (here.length) {
        const result = params.style === "magic" ? await actions.castSpell(here[0], SPELL) : await actions.attack(here[0]);
        if (result.success) {
          state.kills = (state.kills ?? 0) + 1;
          state.idleSince = null;
        } else {
          // Out of reach (a cage, a fence): look elsewhere for a while.
          state.skip ??= new Set();
          state.skip.add(here[0].index);
        }
        return undefined;
      }
      state.idleSince ??= sdk.tick();
      if (sdk.tick() - state.idleSince < params.waitTicks) {
        await sdk.waitForTicks(3);
        return undefined;
      }
      state.idleSince = null;
      if (!(await moveToCluster(ctx, band, skill))) {
        log(`No ${params.target || `level ${band.min}-${band.max}`} monsters to train on`);
        await sdk.waitForTicks(50);
      }
      return undefined;
    },
  },
];

const trainCombat = {
  id: "train_combat",
  group: "combat",
  name: "Train combat",
  description:
    "Fights monsters that suit the bot's level (or one named monster), eats when hurt, rests with no food, buries bones, " +
    "picks up loot, moves to the nearest group of fitting monsters and wears the best gear it carries. Melee, ranged or magic.",
  params: {
    style: { type: "choice", label: "Style", choices: ["melee", "ranged", "magic"], default: "melee" },
    trains: { type: "choice", label: "Melee skill to train", choices: ["lowest", "attack", "strength", "defence"], default: "lowest" },
    target: { type: "string", label: "Only monsters with this name (a regular expression, e.g. rock crab); empty: by combat level" },
    minLevel: { type: "number", label: "Lowest opponent combat level (0 = from the stage)", default: 0, min: 0, max: 126 },
    maxLevel: { type: "number", label: "Highest opponent combat level (0 = from the stage)", default: 0, min: 0, max: 126 },
    area: { type: "tile", label: "Stay within this tile's radius (x y plane); empty: wherever the monsters are" },
    radius: { type: "number", label: "How far to look for monsters", default: 14, min: 3, max: 40 },
    food: { type: "string", label: "Food to eat (a regular expression); empty: anything edible" },
    eatAt: { type: "number", label: "Eat in a fight below this percent of hitpoints", default: 50, min: 10, max: 90 },
    startAt: { type: "number", label: "Do not start a fight below this percent of hitpoints", default: 60, min: 10, max: 100 },
    bury: { type: "boolean", label: "Bury bones", default: true },
    loot: { type: "list", label: "Ground items to pick up (names)", default: ["Coins"] },
    dress: { type: "boolean", label: "Wear better metal armour and weapons from the inventory", default: true },
    waitTicks: { type: "number", label: "Ticks to wait for monsters to come before walking on", default: 10, min: 0, max: 200 },
    until: { type: "string", label: "Stop when a game message matches this (a regular expression, e.g. completed your task)" },
    trips: { type: "number", label: "Kills before it stops (0 = forever)", default: 0, min: 0 },
  },
  // A deployed bot starts with gear any level can wear and food (dress wears better metal it is given).
  setup: (params) => ({
    equipment: {
      melee: ["Iron scimitar", "Iron full helm", "Iron platebody", "Iron platelegs", "Iron kiteshield"],
      ranged: ["Shortbow", ["Iron arrow", 1000], "Coif", "Leather body", "Leather chaps", "Leather vambraces"],
      magic: ["Staff of air", "Wizard hat", "Blue wizard robe"],
    }[params.style] ?? [],
    inventory: [...(params.style === "magic" ? [["Mind rune", 2000]] : []), ...Array(10).fill("Trout")],
  }),
  progress: () => true,
  // A script played inside another shares its state: each run starts its own count.
  onStart({ state }) {
    for (const key of ["kills", "idleSince", "restUntil", "chatSerial", "skip", "avoid", "dressed"]) delete state[key];
  },
  tasks,
};

module.exports = {
  name: "CombatScript",
  description: "Player script: train combat on the monsters that suit the bot, melee, ranged or magic.",
  script: trainCombat,
  STAGES,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(trainCombat));
  },
};
