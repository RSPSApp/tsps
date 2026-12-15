"use strict";

// The part of the world a player's client is shown: the players and NPCs in its view (the same lists the server's per-tick
// update is built from: `getLocalPlayers`, `getLocalNpcs`), reduced to the fields a client draws. Reads about other players and
// NPCs are answered from this and from nothing else: an entity outside the view is unknown, and an entity is only its tile, name
// and combat level, head icons, health bar, who it faces, and its animation: never its inventory, bank, stats or target.
// Headless bots have no network session to receive the update, so the view is projected from the server's lists with the
// whitelist below; a client with a session is sent the same fields (PlayerSession.createPlayerView / the NPC views).

const VIEW_TILES = 15; // how far a client sees (the server's NPC view distance)
const cache = new WeakMap(); // observer -> { tick, scene }

const tile = (location) => ({ x: location.getX(), y: location.getY(), z: location.getZ() });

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

/** What `observer`'s client shows now: `{ self, players: [entry], npcs: [entry], of(actor) }`. Entries carry the whitelisted fields and the server object (`actor`, for the SDK's own handle use only). */
function clientScene(core, observer) {
  const tick = core.World.getProcessCycle?.() ?? 0;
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
  const byActor = new Map([...players, ...npcs].map((entry) => [entry.actor, entry]));
  const scene = { tick, self: players[0], players, npcs, of: (actor) => byActor.get(actor) ?? null };
  cache.set(observer, { tick, scene });
  return scene;
}

/** The bar's fraction in the client's 30 steps (1 = full). */
function healthRatio(entry) {
  const max = entry.maxHp || 1;
  return Math.min(1, Math.max(0, Math.ceil((entry.hp / max) * 30) / 30));
}

module.exports = { clientScene, healthRatio };
