# Area-scoped content

Content that only applies where a player stands (the Wilderness, a minigame, a boss room) is
an `Area`, not a set of global hooks.

## Why

A global `onPlayerProcess` / `onCanAttack` / `onCanTeleport` / `onNpcAggressionTolerance`
runs for every player on every call and has to ask "am I in my area?" itself - O(players)
per tick per hook, even when the area is empty. `AreaManager` already resolves each actor's
area once, when they move, so an Area costs nothing for anyone outside it and gets reliable
`postEnter` / `postLeave` edges for free.

| | Global hook | Area |
| --- | --- | --- |
| `canAttack` per tick | O(players x hooks) | O(players) |
| Aggression tolerance per tick | O(players x npcs x hooks) | O(players x npcs) |
| Per-tick processing | O(players) | O(players in the area) |
| One more area plugin | +O(players) per tick per hot hook | +0 for players outside it |

## How

```js
function createArena(api) {
  class Arena extends api.core.Area {
    process(mobile) { /* per tick, actors in the area only */ }
    postLeave(mobile, logout) { /* reset UI, drop carried items */ }
    canAttack(attacker, target) { return null; }      // true / false / null = no opinion
    canTeleport(player, wildernessLevelLimit) { return null; }
    npcAggressionTolerance(player, npc) { return null; }
  }
  return new Arena(ARENA_BOUNDARIES);
}

register(api) {
  api.registerArea(createArena(api));
}
```

- Register with `api.registerArea`, not `AreaManager.areas.push`: it attributes the area's
  time to your plugin in `::pluginperf` and isolates a throw from the player's tick.
- Core asks the attacker's area, then the target's distinct area, before the global hooks;
  either area's `false` denies the attack. `null` falls through. Keep a global hook only
  for rules that genuinely span areas.
- An actor holds one area and the first registered match wins. A broad area (one that can
  cover the whole map) registers in `onServerStartup` so specific areas take priority.
  Moving actors recheck this priority; directly entered, unregistered instances retain ownership.
- Entering another area directly (`area.enter(player)`, as instances do) leaves the previous
  one first, so `postLeave` always fires. Judge the exit by having left, not by the tile: an
  instance can claim a player before moving them.
- Rules still read the actor's live state (tile, combat level); membership only decides who
  is asked, and can trail a teleport by a tick.
- Music in an area or instance comes from the area's `getMusicTrack(player)`, not `sendSong`.
  The session replaces a song sent on entry with the tile's music area (an instance's copied
  tiles), so follow [music.md](../music.md#music-areas).

The PvP preset plugin also asks an area's optional `canLoadPreset(player)` policy. `true`
permits re-gearing despite that area's teleport refusal, `false` refuses it, and `null` or
an absent method keeps the teleport fallback. Account, custom-event, wilderness, duel,
combat and global teleport vetoes still apply. Bounty Hunter's safe lobby permits loads
only while the player's live tile is inside the lobby; arena loads and lobby teleports
remain refused. The Fight Cave lets a player teleport out and refuses presets during a run.

See `plugins/areas/Wilderness.plugin.js` for the worked example.

The target area's optional `canFreeze(target, source)` policy is asked by `CombatFactory.freezeTicks`
after existing freeze/immunity and NPC resistance/explicit-immunity refusals. Only literal `false` prevents a
new freeze before duration listeners, timers, movement reset, messages and `combat:frozen`.
`null`, `undefined`, `true` or an absent method retain the canonical path; `true` does not
bypass immunity or resistance. The source may be null. Only the target's area is consulted,
through the existing profiled `PluginManager.callArea` dispatch; its logged exception-to-null
behavior stays unchanged. A policy does not remove existing freezes or immunity.

The attacker's area's optional `canHitSecondary(attacker, primary, candidate)` is asked for every
target an attack would hit besides its first (a barrage, a chinchompa). Only literal `false` spares
the candidate; `canAttack` is still asked about the same pair. Clan Wars' Single Spells uses it.

## Content spread across the map

An Area fits a compact zone with rules. Content scattered over the map (farming patches, bird
houses, hunting grounds) doesn't fit one: an actor holds one area at a time, and most of the
cost is usually not about location anyway. Instead:

- Sync per map square with `api.onPlayerMapSquareChange`, which fires once per 64x64 square
  crossed (walking or teleporting), not per tile.
- Drive timed work from one `core.Task` that visits only what is active (players with queued
  work, traps, glove holders), or spreads a per-player sweep over several ticks.
- Walk a player's own state, not every definition in the game.
