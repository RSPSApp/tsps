# Loading the map after a teleport

After a teleport the client keeps the last scene on screen (`client/render/SceneFrameHold.ts`) until the squares near the player are built and on the graphics card. Three things keep that short. They change when the map is built and sent, never what it looks like. All of it is ours: the official client works differently.

## Built while the animation plays

The server tells the player's own client where the teleport lands, as soon as it can't be called off:

- `TeleportHandler.teleport` does it as a standard teleport starts. Combat-interruptible trips can be cancelled until landing, so they load on arrival. The home and minigame teleport's own cast does it when it locks (tick 21 of 24), a long item cast 10 ticks before it lands. A new teleport with a cast of its own calls `TeleportHandler.announceDestination(player, destination)` once the player can no longer stop it; without that call it still works, and loads on landing.
- The message is the plugin channel `teleport:destination` with `{ x, y, level }`, sent only to the teleporting player. The RuneLite gateway drops it and older browser tabs ignore it.
- The replaced map regions there (`MapRegionReplacementManager`) go out just before it, and the landing leaves those out. A teleport within the present scene sends none: the client has them.

`GameRenderer.prepareTeleport` builds the near squares and `client/render/EarlySceneLoads.ts` keeps them for 10 seconds. On landing, a square is used only if building it now would give the same result: same settings, runtime changes, varbits and varps. Otherwise it is built as before. So the first visit of a session to a square with objects the server places on arrival (Varrock's 50,53) still builds that square on landing.

## Reused from an earlier visit

`client/game/worker/MapSquareCache.ts` stores built squares in the browser. Runtime changes (loc overrides, spawned and added locs, terrain edits, replaced regions) inside a square or its six-tile border are part of its key; before, such a square was never stored. Only the last changed version of a square is kept, so felled trees don't push other squares out. A change that can't be placed still means "don't store".

Storing happens after the square is handed over, once the worker has been idle for half a second (`SquareSaves.ts`), from a copy (about 1 ms per MB, and a square is up to 45 MB). Past the preset's limit for those copies, it is stored first, and a changed square is not stored. So Low, phones and tablets, with no room for copies, never store a square with runtime changes.

## Uploaded faster while nothing moves

A frame normally copies at most 2 MB of new map geometry, so that walking stays smooth. While the last scene is held, `mapUploadBudget` allows more:

| Preset | Per square in a held frame | Copies waiting to be stored, per worker | Builds during the animation |
|---|---|---|---|
| High | 64 MB | 96 MB | yes |
| Medium | 32 MB | 48 MB | yes |
| Low, and any phone or tablet | 8 MB | none | no |

A phone builds nothing early because the old and new scene would be in memory together.

`RenderDataWorkerPool` gives a square to the worker that built it last if that one is free, else to the next free one, ahead of distant scenery and minimaps. Builds of one square run in turn: a loc update, or a repeat because a loc changed meanwhile, waits for the one before it and finds its data on the same worker.
