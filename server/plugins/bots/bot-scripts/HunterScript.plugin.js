"use strict";
const { withHidden } = require("../../player-sdk/Reads.PlayerSdk");

// Bot script: trap birds with snares or chinchompas with box traps. At the nearest place the creature lives it
// lays as many traps as its Hunter level allows on free tiles, resets each one that caught something or failed
// (Reset: the catch taken and the trap laid again), picks up a trap that collapsed, and drops the bones and meat
// when the bag fills. It remembers where it laid its traps, as a player does. Through the player SDK only.

const BIRD_SNARE = 10006;
const BOX_TRAP = 10008;

const CREATURES = [
  { name: "Crimson swift", level: 1, trap: "Bird snare", item: BIRD_SNARE },
  { name: "Copper longtail", level: 9, trap: "Bird snare", item: BIRD_SNARE },
  { name: "Cerulean twitch", level: 11, trap: "Bird snare", item: BIRD_SNARE },
  { name: "Tropical wagtail", level: 19, trap: "Bird snare", item: BIRD_SNARE },
  { name: "Chinchompa", level: 53, trap: "Box trap", item: BOX_TRAP },
  { name: "Carnivorous chinchompa", level: 63, trap: "Box trap", item: BOX_TRAP },
];
const TRAP_LOCS = /^(bird snare|box trap|shaking box)$/i;
const JUNK = /^(bones|raw bird meat)$/i;

/** The creature: the one named, or the best the bot's Hunter level allows. */
function chooseCreature(level, wanted) {
  if (wanted && wanted !== "best") return CREATURES.find((entry) => entry.name.toLowerCase() === wanted.toLowerCase()) ?? null;
  const fitting = CREATURES.filter((entry) => entry.level <= level);
  return fitting[fitting.length - 1] ?? null;
}

/** Traps a hunter may have laid at once (the Hunter skill's rule since the August 2026 update). */
const trapLimit = (level) => Math.min(5, Math.max(2, 1 + Math.floor(level / 20)));

const key = (tile) => `${tile.x},${tile.y}`;
const locAt = (sdk, tile) => sdk.getNearbyLocs({ radius: 15 }).find((loc) => loc.x === tile.x && loc.y === tile.y && TRAP_LOCS.test(loc.name)) ?? null;

/** A tile near home with no object and no trap on it that the bot can stand on. */
function freeTile(sdk, S, self, home, traps) {
  const taken = new Set([...sdk.getNearbyLocs({ radius: 12 }).map(key), ...traps]);
  const me = sdk.getPlayer();
  const tiles = [];
  for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) {
    const tile = { x: home.x + dx, y: home.y + dy, z: home.z };
    if (!taken.has(key(tile)) && !S.tileBlocked(self, tile)) tiles.push(tile);
  }
  return tiles.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0] ?? null;
}

/** Tends one laid trap: Reset a catch or a miss, pick up a collapsed one. True if it clicked something. */
async function tend(ctx, traps, spot, creature) {
  const { sdk, actions } = ctx;
  const [x, y] = spot.split(",").map(Number);
  const loc = locAt(sdk, { x, y });
  if (loc) {
    if (!(loc.options ?? []).includes("Reset")) return false; // still waiting for a catch
    await actions.interactLoc(loc, "Reset");
    await sdk.waitForTicks(4);
    return true;
  }
  traps.delete(spot);
  const fallen = sdk.getGroundItems({ radius: 15 }).find((item) => item.x === x && item.y === y && item.id === creature.item);
  if (fallen) await actions.pickupItem(fallen);
  return Boolean(fallen);
}

async function run(ctx) {
  const { sdk, actions, params, log, state } = ctx;
  const S = withHidden(sdk);
  const self = S.self();
  const level = S.maxLevel(self, "hunter");
  const creature = chooseCreature(level, params.creature);
  if (!creature) throw new Error(`No creature '${params.creature}' to hunt`);
  if (creature.level > level) throw new Error(`${creature.name} needs Hunter ${creature.level}; the bot has ${level}`);
  // Its traps come with its account (the plan's setup: the hunter default plan); it sets as many as it carries.
  const carried = (S.inventory(self) ?? []).reduce((sum, item) => sum + (item?.id === creature.item ? item.amount ?? 1 : 0), 0);
  if (carried < 1) throw new Error(`No ${creature.trap.toLowerCase()} to set: a hunter's account starts with them (the plan's setup)`);
  const limit = Math.min(trapLimit(level), carried);
  const [home] = S.npcClusters("names", [creature.name.toLowerCase()], S.location(self));
  if (!home) throw new Error(`No ${creature.name} anywhere to hunt`);
  const walked = await actions.walkTo(home.x, home.y, 3, { z: home.z });
  if (!walked.success) throw new Error(`Cannot get to the ${creature.name}s: ${walked.message}`);
  log(`Hunting ${creature.name} with ${limit} ${creature.trap.toLowerCase()}s`);
  const traps = new Set(state.traps ?? []);
  const xpAtStart = sdk.getSkillXp("Hunter");
  while (!params.xp || sdk.getSkillXp("Hunter") - xpAtStart < params.xp) {
    state.traps = [...traps];
    if (sdk.getInventory().length >= 27) {
      for (const name of new Set(sdk.getInventory().map((item) => item.name))) if (JUNK.test(name)) await actions.dropItem(name);
    }
    let busy = false;
    for (const spot of [...traps]) if (await tend(ctx, traps, spot, creature)) { busy = true; break; }
    if (busy) continue;
    const trap = sdk.findInventoryItem(new RegExp(`^${creature.trap}$`, "i"));
    if (traps.size < limit && trap) {
      const tile = freeTile(sdk, S, self, home, traps);
      if (tile && (await actions.walkTo(tile.x, tile.y, 0)).success) {
        sdk.sendUseItem(trap.slot, "Lay");
        const laid = await sdk.waitForCondition(() => locAt(sdk, tile), 8).then(() => true, () => false);
        if (laid) traps.add(key(tile));
        continue;
      }
    }
    await sdk.waitForTicks(3);
  }
  return "stop";
}

const hunter = {
  id: "hunter",
  name: "Hunter traps",
  members: true,
  description: "Lays bird snares or box traps where a creature lives, as many as its Hunter level allows, and resets them as they catch or fail.",
  params: {
    creature: { type: "string", label: "Creature (Crimson swift, Tropical wagtail, Carnivorous chinchompa ...) or best for its level", default: "best" },
    xp: { type: "number", label: "Hunter XP to gain before it stops (0 = forever)", default: 0, min: 0 },
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "HunterScript",
  description: "Player script: Hunter trapping.",
  members: true,
  script: hunter,
  chooseCreature,
  trapLimit,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(hunter));
  },
};
