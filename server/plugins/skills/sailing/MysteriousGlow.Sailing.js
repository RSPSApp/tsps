/**
 * The mysterious glow, an ocean encounter (Wiki: Mysterious glow, rev 15197462; rsprox recordings, rev 231-238, with
 * eight whole chains, e.g. 235/944 t7273-7318). ClueTurtle.Sailing rolls the encounters.
 *
 * - A glow (sound 10969) waits 100 ticks. When its player's boat has it under or right beside the deck, it fades, gone the next tick, gives 8
 *   Sailing experience, and at once another appears near it, ahead of the boat, for twice as much (sound 10970).
 * - The last, which one goes by the Sailing level, or one with no open water for another, instead leaves an uncut gem
 *   on the deck (sound 2655): on a random tile of the deck's front row, its owner's for 100 ticks and gone after 200.
 * - A glow after the first that isn't reached goes after 16 to 18 ticks (5 recorded), and the chain ends with nothing.
 * Ours: that only the player it came for reaches it, that it does nothing in a Barracuda Trial, the gems' rates, and 64
 * as the least a last glow gives (the Wiki has no level for it).
 */
const { playSound } = require("./SailingContent.Sailing");
const seaCommon = require("./seacombat/Common.SeaCombat");
const { runs: trialRuns } = require("./barracudatrials/Common.BarracudaTrials");

const GLOW = 15115;
const ANIM_APPEAR = 13559; // random_event_glow_spawn01
const ANIM_FADE = 13560; // random_event_glow_despawn01
const SOUND_ENCOUNTER = 10969;
const SOUND_NEXT = 10970;
const SOUND_GEM = 2655;
const LIFETIME_TICKS = 100;
const NEXT_LIFETIME_TICKS = 17;
const FIRST_XP = 8;
/** The last glow's experience, by Sailing level. */
const LAST_XP = Object.freeze([[91, 2048], [81, 1024], [71, 512], [61, 256], [41, 128], [1, 64]]);
/**
 * How far the next glow is from the last. It may be anywhere in the half circle ahead of the boat: 48 recorded ones were
 * mostly 7 to 15 tiles off, as often to the side as ahead.
 */
const NEXT_DISTANCE = Object.freeze({ min: 7, max: 15 });
const NEXT_ATTEMPTS = 20;
/** Ours: the gems' weights by Sailing level. Recorded: sapphire and opal at 45 to 55, ruby and red topaz at 77. */
const GEMS = Object.freeze([
  { level: 91, weights: { UNCUT_RUBY: 4, UNCUT_DIAMOND: 3, UNCUT_DRAGONSTONE: 1 } },
  { level: 81, weights: { UNCUT_RUBY: 3, UNCUT_DIAMOND: 2 } },
  { level: 61, weights: { UNCUT_EMERALD: 1, UNCUT_RED_TOPAZ: 1, UNCUT_RUBY: 1 } },
  { level: 1, weights: { UNCUT_OPAL: 2, UNCUT_SAPPHIRE: 2, UNCUT_EMERALD: 1 } },
]);
const GEM_DESPAWN_TICKS = 200;
/**
 * How many tiles from the deck a glow is reached. By the boats' recorded positions (worldentity_info), of 56 reached
 * glows 18 were under the deck and 28 a tile from it on that tick; two tiles off they stay, e.g. 235/3837 t8319.
 */
const REACH = 1;

let api;
let core;
/** glow npc -> `{ owner, xp, left, reached }`: `left` its ticks to go, `reached` once it fades. */
const glows = new Map();

function add(player, tile, xp, left) {
  const npc = api.spawnNpc({ id: GLOW, x: tile.x, y: tile.y, z: tile.z, wanderRadius: 0 });
  if (!npc) return null;
  npc.performAnimation(new core.Animation(ANIM_APPEAR));
  glows.set(npc, { owner: player, xp, left, reached: false });
  return npc;
}

function spawn(player, tile) {
  const npc = add(player, tile, FIRST_XP, LIFETIME_TICKS);
  if (npc) playSound(player, SOUND_ENCOUNTER);
  return npc;
}

function remove(npc) {
  glows.delete(npc);
  if (npc.isRegistered?.()) core.World.getRemoveNPCQueue().push(npc);
}

const sailingLevel = (player) => player.getSkillManager().getCurrentLevel(core.Skill.SAILING);

function lastXp(level) {
  return (LAST_XP.find(([from]) => level >= from) ?? LAST_XP[LAST_XP.length - 1])[1];
}

/** The item id of the gem a chain leaves at this Sailing level. */
function rollGem(level, random = Math.random) {
  const { weights } = GEMS.find((row) => level >= row.level) ?? GEMS[GEMS.length - 1];
  const entries = Object.entries(weights);
  let roll = random() * entries.reduce((sum, [, weight]) => sum + weight, 0);
  const [gem] = entries.find(([, weight]) => (roll -= weight) < 0) ?? entries[entries.length - 1];
  return core.ItemIdentifiers[gem];
}

/** A tile for the glow after the one at `from`, or null when there's no open water for it. */
function nextTile(boat, from, random) {
  for (let attempt = 0; attempt < NEXT_ATTEMPTS; attempt++) {
    const distance = NEXT_DISTANCE.min + random() * (NEXT_DISTANCE.max - NEXT_DISTANCE.min);
    const radians = (boat.angle * Math.PI) / 1024 + (random() - 0.5) * Math.PI;
    const x = Math.round(from.getX() - Math.sin(radians) * distance);
    const y = Math.round(from.getY() - Math.cos(radians) * distance);
    if (core.BoatManager.isSailable(x, y, boat.level)) return { x, y, z: boat.level };
  }
  return null;
}

/** The gem, on the deck's front row (a deck's bow is its lowest y). */
function dropGem(player, boat, random) {
  const deck = core.BoatManager.getSpec(boat).walkableDeck;
  const bow = Math.min(...deck.map((tile) => tile.y));
  const row = deck.filter((tile) => tile.y === bow);
  const tile = row[Math.floor(random() * row.length)];
  const at = new core.Location(boat.deckBaseX + tile.x, boat.deckBaseY + tile.y, player.getLocation().getZ());
  core.ItemOnGroundManager.registerLocation(player, new core.Item(rollGem(sailingLevel(player), random), 1), at,
    player.getPrivateArea(), { despawnDelay: GEM_DESPAWN_TICKS });
}

/** The boat of the player a glow came for, when it is near enough. */
function reacher(npc, owner) {
  if (trialRuns.has(owner)) return undefined;
  const boat = core.Sailing.instanceAboard(owner);
  return boat && boat.level === npc.getLocation().getZ() && seaCommon.distanceToBoat(npc, boat) <= REACH ? boat : undefined;
}

function reach(npc, glow, boat, random) {
  const { owner, xp } = glow;
  glow.reached = true;
  npc.performAnimation(new core.Animation(ANIM_FADE));
  const tile = xp < lastXp(sailingLevel(owner)) ? nextTile(boat, npc.getLocation(), random) : null;
  const next = tile && add(owner, tile, xp * 2, NEXT_LIFETIME_TICKS);
  if (!next) dropGem(owner, boat, random);
  playSound(owner, next ? SOUND_NEXT : SOUND_GEM);
  owner.getSkillManager().addExperiences(core.Skill.SAILING, xp);
}

function onTick(random = Math.random) {
  // A copy: a glow reached now adds the next, whose ticks start with the next tick.
  for (const [npc, glow] of [...glows]) {
    if (!npc.isRegistered?.()) glows.delete(npc);
    else if (glow.reached || !glow.owner.isRegistered()) remove(npc);
    else {
      const boat = reacher(npc, glow.owner);
      if (boat) reach(npc, glow, boat, random);
      else if (--glow.left <= 0) remove(npc);
    }
  }
}

module.exports = {
  glows,
  spawn,
  rollGem,
  onTick,
  attach(pluginApi) {
    api = pluginApi;
    core = api.core;
  },
};
