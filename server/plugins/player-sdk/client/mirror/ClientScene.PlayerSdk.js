"use strict";

// The part of the world a player's client is shown: the players and NPCs in its view, as the client decoded them from the frames it
// was sent (PLAYER_SYNC and NPC_INFO, decoded into the mirror's scene by Scene.PlayerSdk.js with the client's own decoders). Reads
// about other players and NPCs are answered from this and from nothing else: an entity the client was not sent is unknown, and an
// entity is only what its update blocks carry: its tile, name and combat level, head icons and worn gear (the appearance block),
// health bar and hitsplats, who it faces, its animations and graphics. Never its inventory, bank, stats or target.
//
// Each entry keeps the entity's server object as `actor`, found by the index the client was sent (the SDK's handles are server
// objects; ClientQueries.handleOf), and used for that identity only.

const ClientView = require("./ClientView.PlayerSdk");
const Scene = require("./Scene.PlayerSdk");

const BAR_TICKS = 10; // a health bar stays up about six seconds after the last hit
// The animations a client sees when a combat spell is cast (standard, ancient, lunar and the god spells).
const CAST_ANIMATIONS = new Set([711, 710, 716, 717, 1161, 1162, 1163, 1164, 1165, 1166, 1167, 1168, 1978, 1979, 7855, 811, 1576, 1818]);
const CAST_TICKS = 3;
// What a client sees of a teleport: the caster's animation (standard, ancient, lunar, arceuus, tablet, lever, puro-puro) and its graphic.
const TELEPORT_ANIMATIONS = new Set([714, 1979, 1816, 3865, 4069, 4071, 3864, 2140, 6601]);
const TELEPORT_GRAPHICS = new Set([111, 392, 747, 1296, 678, 1039, 1118]);
const TELEPORT_TICKS = 4;
const DEATH_ANIMATIONS = new Set([836]); // a player's death
const DEATH_TICKS = 7;
// The graphic a freeze spell lands with, and how long it holds (the spell's rule, halved by Protect from Magic): Ice Rush, Burst,
// Blitz, Barrage, then Bind, Snare, Entangle.
const FREEZE_GRAPHICS = new Map([[361, 8], [363, 16], [367, 24], [369, 32], [181, 8], [180, 16], [179, 24]]);
const PROTECT_FROM_MAGIC_ICON = 2;
const PLAYER_INTERACTION_OFFSET = 0x10000; // a face-entity index above this is a player (PlayerSession.PLAYER_INTERACTION_OFFSET)
const cache = new WeakMap(); // observer -> { tick, decoded, syncs, scene }
const steps = new WeakMap(); // observer -> the client's own last tiles

function recentAnim(record, ids, ticks, now) {
  return !!record.anim && ids.has(record.anim.id) && now - record.anim.tick <= ticks;
}

/** Whether a freeze graphic the client saw still holds: its spell's length (halved by Protect from Magic), and it has not moved since. */
function frozen(record, now, protectMagic) {
  for (let i = record.spots.length - 1; i >= 0; i--) {
    const spot = record.spots[i];
    const length = FREEZE_GRAPHICS.get(spot.id);
    if (length === undefined) continue;
    if (record.frozenAt?.tick !== spot.tick) record.frozenAt = { tick: spot.tick, x: record.x, y: record.y };
    const held = protectMagic ? Math.floor(length / 2) : length;
    return now - spot.tick < held && record.x === record.frozenAt.x && record.y === record.frozenAt.y;
  }
  return false;
}

// Boat specs by world-entity config (the static deck data the client's world-entity config carries: its deck centre).
let decks;
function deckOf(configId) {
  if (!decks) {
    decks = new Map();
    for (const file of ["boats.json", "static-ships.json"]) {
      try {
        const data = require(`../../../skills/sailing/data/${file}`);
        for (const spec of Array.isArray(data) ? data : Object.values(data)) if (spec?.configId !== undefined) decks.set(spec.configId, spec);
      } catch {
        // no sailing data: boats are placed from their own tile
      }
    }
  }
  return decks.get(configId);
}

/** The main-world tile under a deck tile, from the boat's position, angle and deck centre (Boat.deckTileToWorld, as the client places it). */
function deckTileToWorld(boat, x, y) {
  const spec = deckOf(boat.configId);
  if (!spec) return { x: Math.floor(boat.fineX / 128), y: Math.floor(boat.fineY / 128) };
  const localX = (x - boat.scene.regionX * 8) * 128 + 64 - spec.deckCentreX;
  const localY = (y - boat.scene.regionY * 8) * 128 + 64 - spec.deckCentreY;
  const radians = (boat.orientation * Math.PI) / 1024;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: Math.floor((boat.fineX + localX * cos + localY * sin) / 128), y: Math.floor((boat.fineY + localY * cos - localX * sin) / 128) };
}

/** The boat whose deck scene a tile is in, or null. */
function boatAt(scene, x, y) {
  for (const boat of scene.boats.values()) if (boat.scene && Scene.inDeck(boat, x, y)) return boat;
  return null;
}

/** The server object behind an index the client was sent (the SDK's handles are server objects): identity only, nothing is read from it. */
function actorOf(core, kind, index) {
  const actor = kind === "player" ? core.World.getPlayers().get(index) : core.World.getNpcs().get(index);
  return actor && actor.getIndex?.() === index ? actor : null;
}

/** `clock` is the client's own, which runs on between two frames (an idle bot is sent one every few ticks). */
function entryOf(core, record, now, clock) {
  const looks = record.appearance;
  const equipment = looks?.equipment ?? [];
  const bar = record.bar && now - record.bar.tick <= BAR_TICKS ? { hp: record.bar.health, max: record.bar.width || 30, tick: record.bar.tick } : null;
  const bars = Scene.barsAt(record, clock * Scene.CYCLES_PER_TICK);
  const prayerIcon = looks?.headIconPrayer ?? -1;
  const entry = {
    kind: record.kind, index: record.index, x: record.x, y: record.y, z: record.z,
    faces: null, rawFaces: record.faces, forced: record.forcedUntil > now, bar, bars,
    casting: recentAnim(record, CAST_ANIMATIONS, CAST_TICKS, now),
    teleporting: recentAnim(record, TELEPORT_ANIMATIONS, TELEPORT_TICKS, now)
      || record.spots.some((spot) => TELEPORT_GRAPHICS.has(spot.id) && now - spot.tick <= TELEPORT_TICKS),
    frozen: frozen(record, now, prayerIcon === PROTECT_FROM_MAGIC_ICON),
    dying: (!!record.bar && record.bar.health === 0 && now - record.bar.tick <= DEATH_TICKS)
      || (record.kind === "player" && recentAnim(record, DEATH_ANIMATIONS, DEATH_TICKS, now)),
    chat: record.chat, anim: record.anim, hits: record.hits, spots: record.spots,
    actor: actorOf(core, record.kind, record.index),
  };
  if (record.kind === "player") {
    const worn = equipment.slice(0, 9);
    while (worn.length < 9) worn.push(-1);
    Object.assign(entry, {
      name: looks?.name ?? null, combat: looks?.combatLevel ?? 0, skull: looks?.headIconPk ?? -1, prayerIcon,
      weapon: equipment[3] ?? -1, shield: equipment[5] ?? -1,
      // Every worn item the appearance block shows (head, cape, neck, weapon, body, shield, legs, hands, feet; not ring or ammo).
      worn,
    });
  } else {
    Object.assign(entry, {
      typeId: record.typeId, name: record.custom?.name ?? null,
      headIcon: record.headIcons?.length ? record.headIcons[0].spriteId : -1,
      enabledOps: record.enabledOps ?? null, // the NPC_INFO enabled-ops byte, or null when none was sent (Scene.opShown)
    });
  }
  return entry;
}

/** Who an entity faces: the index its last face-entity block named, if the client has that entity. */
function facedBy(core, decoded, raw) {
  if (raw < 0) return null;
  const kind = raw >= PLAYER_INTERACTION_OFFSET ? "player" : "npc";
  const index = kind === "player" ? raw - PLAYER_INTERACTION_OFFSET : raw;
  return (kind === "player" ? decoded.players : decoded.npcs).has(index) ? actorOf(core, kind, index) : null;
}

/** The index of whoever in view faces the client itself (players first), or -1. */
function facingSelf(decoded) {
  const self = decoded.localIndex + PLAYER_INTERACTION_OFFSET;
  for (const record of decoded.players.values()) if (record.faces === self && record.index !== decoded.localIndex) return record.index;
  for (const record of decoded.npcs.values()) if (record.faces === self) return record.index;
  return -1;
}

/** Everyone the client has in view, `self` first among the players. */
function inView(core, decoded, own, self, now, clock) {
  const entry = (record) => Object.assign(entryOf(core, record, now, clock), { faces: facedBy(core, decoded, record.faces) });
  const players = self ? [self] : [];
  for (const record of decoded.players.values()) if (record !== own) players.push(entry(record));
  const npcs = [...decoded.npcs.values()].map(entry);
  const byActor = new Map([...players, ...npcs].filter((each) => each.actor).map((each) => [each.actor, each]));
  return { players, npcs, byActor };
}

/**
 * What `observer`'s client shows now: `{ self, players: [entry], npcs: [entry], of(actor), steps }`, `self` first in `players`;
 * `self` is null until the client has been sent its first frames. Entries carry what the update blocks show and the server object
 * (`actor`, for the SDK's own handle identity only).
 */
function clientScene(core, observer) {
  const tick = core.World.getProcessCycle?.() ?? 0;
  const cached = cache.get(observer);
  const decoded = ClientView.track(observer, core.World).scene;
  // Something that reads during a tick, before this client is sent it, sees the last one: that must not be kept for the rest of the tick.
  if (cached && cached.tick === tick && cached.decoded === decoded && cached.syncs === decoded.syncs) return cached.scene;
  const now = decoded.tick;
  const clock = Math.max(now, tick);
  const own = decoded.players.get(decoded.localIndex);
  const self = own ? entryOf(core, own, now, clock) : null;
  // Most reads need `self` alone, so everyone else in view is worked out when first asked for.
  let view = null;
  const seen = () => (view ??= inView(core, decoded, own, self, now, clock));
  if (self) {
    self.faces = facedBy(core, decoded, self.rawFaces);
    // On a boat a client sees itself on the deck, and where the boat is on the sea.
    const boat = boatAt(decoded, self.x, self.y);
    self.aboard = !!boat;
    self.boat = boat ? { ...deckTileToWorld(boat, self.x, self.y), z: 0 } : null;
    let walked = steps.get(observer);
    if (!walked) steps.set(observer, (walked = []));
    if (walked.at(-1)?.tick === tick) walked.pop();
    walked.push({ tick, x: self.x, y: self.y, z: self.z });
    while (walked.length > 4) walked.shift();
  }
  const scene = {
    tick, self, steps: steps.get(observer) ?? [],
    get players() { return seen().players; },
    get npcs() { return seen().npcs; },
    get attackerIndex() { return facingSelf(decoded); },
    of: (actor) => (self && actor === self.actor ? self : seen().byActor.get(actor) ?? null),
  };
  cache.set(observer, { tick, decoded, syncs: decoded.syncs, scene });
  return scene;
}

/** The bar's fraction (1 = full, and 1 when no bar is up: a client has nothing to read). */
function healthRatio(entry) {
  if (!entry.bar) return 1;
  return Math.min(1, Math.max(0, entry.bar.hp / (entry.bar.max || 30)));
}

/** Where the client stands: its own tile as its player sync placed it, or null before its first frames. */
function ownTile(observer) {
  const { World } = require("../../../../src/main/typescript/elvarg/game/World");
  const self = clientScene({ World }, observer).self;
  return self ? { x: self.x, y: self.y, z: self.z } : null;
}

module.exports = { PLAYER_INTERACTION_OFFSET, clientScene, healthRatio, ownTile, deckTileToWorld, boatAt, deckOf };
