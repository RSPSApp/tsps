"use strict";

// The part of the world a player's client is shown: the players and NPCs in its view (the same lists the server's per-tick
// update is built from: `getLocalPlayers`, `getLocalNpcs`), reduced to the fields a client draws. Reads about other players and
// NPCs are answered from this and from nothing else: an entity outside the view is unknown, and an entity is only its tile, name
// and combat level, head icons, health bar, who it faces, and its animation: never its inventory, bank, stats or target.
// Headless bots have no network session to receive the update, so the view is projected from the server's lists with the
// whitelist below; a client with a session is sent the same fields (PlayerSession.createPlayerView / the NPC views).

const VIEW_TILES = 15; // how far a client sees (the server's NPC view distance)
const BAR_TICKS = 10; // a health bar stays up about six seconds after the last hit
const TARGET_TICKS = 8; // a client keeps fighting who it last faced for a few ticks without a fresh face
// The animations a client sees when a combat spell is cast (standard, ancient, lunar and the god spells).
const CAST_ANIMATIONS = new Set([711, 710, 716, 717, 1161, 1162, 1163, 1164, 1165, 1166, 1167, 1168, 1978, 1979, 7855, 811, 1576, 1818]);
const CAST_TICKS = 3;
const cache = new WeakMap(); // observer -> { tick, scene }
const memories = new WeakMap(); // observer -> what the client remembers between ticks: bars, faces, its last steps

// The last animation each entity was told to play (what a client sees happen), noted once per entity as it comes into view.
const animations = new WeakMap(); // actor -> { id, tick }
function watchAnimation(actor, tick) {
  if (animations.has(actor)) return;
  animations.set(actor, { id: -1, tick: -Infinity });
  const play = actor.performAnimation?.bind(actor);
  if (!play) return;
  actor.performAnimation = (animation) => {
    if (animation) animations.set(actor, { id: animation.getId?.() ?? -1, tick: actor.world?.getProcessCycle?.() ?? tickNow() });
    return play(animation);
  };
}
let tickNow = () => 0;

const tile = (location) => ({ x: location.getX(), y: location.getY(), z: location.getZ() });

// The equipment slots a client draws on another player.
const WORN_SLOTS = [0, 1, 2, 3, 4, 5, 7, 9, 10];

function playerEntry(actor, maxHitpoints, FREEZE) {
  const location = actor.getLocation();
  const facing = actor.getInteractingMobile?.() ?? null;
  return {
    kind: "player", index: actor.getIndex(), ...tile(location), name: actor.getUsername?.() ?? null,
    combat: actor.getSkillManager?.()?.getCombatLevel?.() ?? 0,
    skull: actor.getHeadSkullIcon?.() ?? -1, prayerIcon: actor.getAppearance?.()?.getHeadHint?.() ?? -1,
    hp: actor.getHitpoints?.() ?? 0, maxHp: maxHitpoints, faces: facing, forced: actor.getForceMovement?.() != null,
    // The worn weapon and shield are in the appearance block every client is sent.
    weapon: actor.getEquipment?.()?.get?.(3)?.getId?.() ?? -1, shield: actor.getEquipment?.()?.get?.(5)?.getId?.() ?? -1,
    // Every worn item the appearance block shows (head, cape, neck, weapon, body, shield, legs, hands, feet; not ring or ammo), by slot.
    worn: WORN_SLOTS.map((slot) => actor.getEquipment?.()?.get?.(slot)?.getId?.() ?? -1),
    // What a client sees happen: the death animation, the teleport, the freeze graphic.
    dying: actor.isDyingReturn?.() === true, teleporting: actor.isTeleportingReturn?.() === true, frozen: actor.getTimers?.()?.has?.(FREEZE) === true,
  };
}

function npcEntry(actor) {
  const location = actor.getLocation();
  return {
    kind: "npc", index: actor.getIndex(), ...tile(location), typeId: actor.getId?.() ?? -1,
    hp: actor.getHitpoints?.() ?? 0, maxHp: actor.getMaxHitpoints?.() ?? 1, faces: actor.getInteractingMobile?.() ?? null,
    forced: actor.getExactMove?.() != null, headIcon: actor.getHeadIcon?.() ?? -1,
    dying: actor.isDyingReturn?.() === true, teleporting: false, frozen: false,
  };
}

function memoryOf(observer) {
  let memory = memories.get(observer);
  if (!memory) {
    memory = { tick: -1, bars: new Map(), faces: new Map(), casts: new Map(), tiles: [] };
    memories.set(observer, memory);
  }
  return memory;
}

/** What `observer`'s client shows now: `{ self, players: [entry], npcs: [entry], of(actor) }`. Entries carry the whitelisted fields and the server object (`actor`, for the SDK's own handle use only). */
function clientScene(core, observer) {
  const tick = core.World.getProcessCycle?.() ?? 0;
  tickNow = () => core.World.getProcessCycle?.() ?? 0;
  const cached = cache.get(observer);
  if (cached && cached.tick === tick) return cached.scene;
  const maxOf = (actor) => Number(actor.getSkillManager?.()?.getMaxLevel?.(core.Skill.HITPOINTS) ?? 0) || 1;
  // A headless bot is never given the per-tick local lists (they are built for sessions), so the view is the server's own
  // neighbourhood query at the client's view distance: players and NPCs on its plane and in its area, within VIEW_TILES.
  const here = observer.getLocation();
  const area = observer.getPrivateArea?.() ?? null;
  const inView = (actor) => {
    const at = actor.getLocation();
    return actor !== observer && at.getZ() === here.getZ() && (actor.getPrivateArea?.() ?? null) === area
      && Math.max(Math.abs(at.getX() - here.getX()), Math.abs(at.getY() - here.getY())) <= VIEW_TILES;
  };
  const others = (core.World.getNearbyPlayersForUpdate(observer) ?? []).filter((actor) => inView(actor) && actor.isRegistered?.() !== false);
  const players = [observer, ...others].map((actor) => ({ ...playerEntry(actor, maxOf(actor), core.TimerKey.FREEZE), actor }));
  const npcs = core.World.getNpcsNear(here, VIEW_TILES, area).map((actor) => ({ ...npcEntry(actor), actor }));
  // On a boat a client sees itself on the deck and the boat's own tile.
  const { BoatManager } = require("../../src/main/typescript/elvarg/game/content/sailing/BoatManager");
  players[0].aboard = BoatManager.getBoatAboard(observer) != null;
  const root = players[0].aboard ? BoatManager.rootLocation(observer) : null;
  players[0].boat = root ? tile(root) : null;
  const memory = memoryOf(observer);
  const everyone = [...players, ...npcs];
  for (const entry of everyone) watchAnimation(entry.actor);
  const byActor = new Map(everyone.map((entry) => [entry.actor, entry]));
  if (memory.tick !== tick) {
    memory.tick = tick;
    for (const entry of everyone) {
      const actor = entry.actor;
      // A bar is drawn when a hit lands or the server shows it, and stays up a while; the client keeps the last value it was sent.
      if ((actor.getTickHits?.()?.length ?? 0) > 0 || actor.isHealthBarShown?.() === true) memory.bars.set(actor, { hp: entry.hp, max: entry.maxHp, tick });
      // Who an entity faces stays as the client last saw it for a few ticks.
      if (entry.faces) memory.faces.set(actor, { faces: entry.faces, tick });
    }
    memory.tiles.push({ tick, x: players[0].x, y: players[0].y, z: players[0].z });
    while (memory.tiles.length > 4) memory.tiles.shift();
  }
  for (const entry of everyone) {
    const bar = memory.bars.get(entry.actor);
    entry.bar = bar && tick - bar.tick <= BAR_TICKS ? bar : null;
    const played = animations.get(entry.actor);
    entry.casting = !!played && CAST_ANIMATIONS.has(played.id) && tick - played.tick <= CAST_TICKS;
    const seen = memory.faces.get(entry.actor);
    if (!entry.faces && seen && tick - seen.tick <= TARGET_TICKS && byActor.has(seen.faces)) entry.faces = seen.faces;
  }
  for (const actor of memory.bars.keys()) if (!byActor.has(actor)) memory.bars.delete(actor);
  for (const actor of memory.casts.keys()) if (!byActor.has(actor)) memory.casts.delete(actor);
  for (const actor of memory.faces.keys()) if (!byActor.has(actor)) memory.faces.delete(actor);
  const scene = { tick, self: players[0], players, npcs, of: (actor) => byActor.get(actor) ?? null, steps: memory.tiles };
  cache.set(observer, { tick, scene });
  return scene;
}

/** The bar's fraction in the client's 30 steps (1 = full). */
function healthRatio(entry) {
  if (!entry.bar) return 1; // no bar up: a client has nothing to read
  const max = entry.bar.max || 1;
  return Math.min(1, Math.max(0, Math.ceil((entry.bar.hp / max) * 30) / 30));
}

/** Where the client stands: its own tile (a client always knows it; a lighter read than the whole scene). */
function ownTile(observer) {
  return tile(observer.getLocation());
}

module.exports = { clientScene, healthRatio, ownTile };
