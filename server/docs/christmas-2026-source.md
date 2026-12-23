# 2026 Christmas event: A Change of Claus

`plugins/world/ChangeOfClaus.plugin.js` runs the
[2026 Christmas event](https://oldschool.runescape.wiki/w/2026_Christmas_event) while its
calendar window (`christmas-2026` in `plugins/world/data/events.json`) is open:
16 December 2026 11:45:05 UTC to 13 January 2027 11:45:05 UTC. The start is the timestamp of
live's release cache (OpenRS2 2806); the end is the Wiki's end date at the same time of day.
`::forceevent christmas-2026 on` runs it off the calendar.

Live runs one Christmas event at a time, so the earlier plan to repeat Christmas 2025
(Christmas Din-Dins) from 10 December 2026 to 7 January 2027 is gone from the calendar.
Nothing of a player's 2025 progress or rewards changes, and finishing the 2026 event unlocks every
earlier Christmas item at Diango, the 2025 ones included, as the Wiki says it does.
`christmas-2025` keeps its 2025 window. It can still be forced on, but only with `christmas-2026`
forced off first: Din-Dins needs the Blue Moon Inn's usual scenery, which the snowy map replaces.

## The event

| Stage (`xmas26_main`) | What happens |
|---|---|
| 0 | Anti-Santa stands south of Varrock Palace (3214,3436) |
| 5 | Four decoration boxes around the square; he moves to the square once the first is up |
| 10 | He gives Santa's letter |
| 15 | The present box (3236,3432) shows, sealed by a five-letter lock |
| 20 | It is open: three presents with tags, for Felix, Madeline and Roland |
| 25 | Angela has her toy cat; Anti-Santa is in her house; talking to him plays the invasion |
| 30 | Minions are in Varrock; he explains Magic dust, which is used on the three of them |
| 35 | They have retreated; talking to him gives the rewards |
| 40 | Finished |

The varbits 17000 to 17014 are live's. Their values are fixed by the cache's multilocs and
multinpcs at 15, 20, 25 and 30; 5, 10, 35 and 40 are this server's own steps between those.
Progress is one player attribute (`christmas-2026:progress`), and the varbits are written from
it, so an event that closes and opens again continues where the player was.

## Sources

- **Cache:** [OpenRS2 cache 2807](https://archive.openrs2.org/caches/runescape/2807), live's
  cache of 16 December 2026 and one update after the cache this server runs on. Names come from
  Joshua-F/osrs-dumps commit `81fea55e41a2c35b05cc213e228df13ac6d17221`.
- **Dialogue:** the Wiki's transcript, which `data/definitions/event-dialogues.json` already
  holds. Its text is used unchanged. The one join is Anti-Santa's failsafe line, which the
  transcript splits over two boxes of the same sentence.
- **Recordings:** the recordings on [rsprox.com](https://rsprox.com) that name this event's NPCs
  (revision 243, 191 of them on 23 December 2026) are all of passers-by at stage 0. They give
  Anti-Santa's first tile (such as `13f13180`, `4541e88d`, `906d6a4b`), the children's tiles and
  wander areas (radius 2; `e0026b10` passes all three) and the snow. None shows a later stage.
- **Wiki pages** of the event, its NPCs, scenery and items: the other tiles, the lock's word,
  what each item does, the 24-hour rule and the reward list.

## Assets

`scripts/import-christmas-2026.cjs` compares the two caches and writes two files. From
`server/`, after `yarn build`:

```sh
node scripts/import-christmas-2026.cjs --cache <2807's cache folder> --dumps <osrs-dumps checkout> [--check]
```

It checks every symbol file's SHA-256, refuses a definition whose links or animations changed
between the caches, and `--check` compares with the committed files instead of writing them.

- `data/definitions/cache-additions.json`: the 19 items with their models, and the enums, DB
  rows and two scripts that list them (Diango, the costume room, the item styles). Items outlive
  the event, so every world installs them at startup, under live's ids.
- `plugins/world/seasonal/data/christmas-2026-archive.json`: 23 NPCs, 12 objects, their models,
  15 varbits, the lock's DB rows and the five snowy Varrock squares. Installed only while the
  event runs.

A box whose tile something else stands on when the event opens (a player's fire) is placed once the
tile is clear. A tree felled just before the map changes comes back as the new map's own.

[definition-archives.md](definition-archives.md) describes both kinds. When the server moves to
a cache that has these files, delete `cache-additions.json` and let the event use the cache.

Three STASH units that live's snowy map leaves out stay where they were, because a clue step
here still needs them.

## Choices without a source

No recording shows these, and the Wiki doesn't say. Each is in `christmas-2026-scene.json`
or named in the module that uses it.

- **Tiles:** where Anti-Santa stands while decorating (3217,3422) and when he explains the dust
  (3217,3430). His tiles by the present box (3234,3434) and in Angela's house (3238,3413) are
  read off the Wiki's screenshots.
- **The invasion cutscene:** the Wiki names its cast, order and the east gate. The camera, the
  paths, how many of each minion and the length are this server's.
- **Angela's "Moo!"**: every 15 ticks.
- **Santa's letter:** which line of the scroll the text starts on.
- **Animations** for opening a decoration box and using the dust: none is played.
- **"Have we met?"**: Anti-Santa takes the "never" branch for everyone, because no save records
  the earlier years' meetings.
- **The lock** opens with the right word whether or not the player has read the letter.
- **Finishing** opens the event scroll and names the three items. It plays no jingle and sends no
  "You've completed" or Diango message, as the 2025 event does here.
- **The plate in Angela's house** refuses to be taken, by hand or by Telekinetic Grab (Wiki), without
  a message.
- **After the event:** a leftover letter or Magic dust stays in the inventory.
- **An account under 24 hours of play** can finish; the partyhats, santa hats and crackers then
  wait with Anti-Santa until the window closes.

## Not built

- **Seasonal looks:** the winter outfits live gives about 425 other NPCs for the season.
- **Two sounds** (13683 and 13684) that this server's cache lacks.
- **Bonking other players with the wrapping paper.** The
  [Wiki](https://oldschool.runescape.wiki/w/Wrapping_paper) says whoever wears it can right-click
  another player to bonk them. It has no option name, animation or message, and no recording shows it.
- **Snow on the ground in RuneLite:** an official client can't load a replacement map square. It is
  sent the square's objects instead (`NativeClientMap.ts`), so its players see and use the snowy
  trees, crates and snowmen, on Varrock's ordinary ground.
- Cache changes of the same update that belong to other content (enums 1701, 4026 and 4992,
  struct 1783, inventory 637, dbrow 17369).

## Tests

`tests/christmas-2026-event.test.cjs` plays the event from start to finish and covers the calendar,
the lock, a full inventory, the 24-hour rule, a logout or death in the cutscene, the Diango unlocks,
the item options, the examine texts, the order of the login packets, and the change of map (walls along
the squares' borders, a fire on a box's tile, a felled tree, the objects an official client is sent). `tests/archived-definition-bytes.test.cjs` and
`tests/archived-definition-registry.test.cjs` cover the additions to the cache;
`ArchivedDefinitionsTest.kt` covers what the RuneLite gateway serves.
