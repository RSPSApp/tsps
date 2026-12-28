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
| 5 | Four decoration boxes around the square, each set up behind a fade; he moves to the square once the first is up |
| 10 | He gives Santa's letter |
| 15 | The present box (3236,3432) shows, sealed by a five-letter lock |
| 20 | It is open: three presents with tags, for Felix, Madeline and Roland |
| 25 | Angela has her toy cat; Anti-Santa is in her house; talking to him plays the invasion |
| 30 | Minions are in Varrock; he explains Magic dust, which is used on the three of them |
| 35 | They have retreated and he is back at the palace; talking to him gives the rewards |
| 40 | Finished; he stays there |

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
  (revision 243, 210 of them on 24 December 2026) are all of passers-by at stage 0. They give
  Anti-Santa's first tile (such as `13f13180`, `4541e88d`, `906d6a4b`), the children's tiles and
  wander areas (radius 2; `e0026b10` passes all three) and the snow. None shows a later stage.
- **Public videos of the live event**, whole playthroughs: [one](https://www.youtube.com/watch?v=dkMto4ZRUjo),
  [two](https://www.youtube.com/watch?v=sM1YurXRHRU) and [three](https://www.youtube.com/watch?v=_GfOBCgwrb8), and
  [one of the 2025 event](https://www.youtube.com/watch?v=zMOOL1CZhhk). They give what the recordings do not:
  Anti-Santa's other tiles, the fades and their ticks, the invasion's cameras, cast and paths, the dust, the chat lines
  and the scroll. "What the videos show" below lists each; they are read off the picture, so a tick or a tile can be one out.
- **Wiki pages** of the event, its NPCs, scenery and items: the other tiles, the lock's word,
  what each item does, the 24-hour rule and the reward list. The
  [jingle](https://oldschool.runescape.wiki/w/A_Merry_Christmas_(Christmas_2022)) the Wiki names for the Christmas events of 2022 to 2025.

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

## What the videos show

T is the tick of the click, or of the box before it closing. All of it is in `christmas-2026-scene.json`.

- **Setting up a box:** the screen fades out at T, the minimap goes dark at T+1, the box is up and the screen comes back
  at T+2, and "You set up the decorations." opens at T+4.
- **Santa's letter** opens on the plain message scroll (`messagescroll`, 220), its eight lines from the fourth on. The
  box's lock takes the word whether or not the player has read it.
- **Opening the present box:** the letter leaves the inventory and the screen fades at T, it comes back at T+2 with
  Anti-Santa beside the box, and the presents come with their message at T+4. The minimap stays.
- **The dust:** the minion turns to the player and speaks, standing still; as its line closes, small stars play on it (spot animation 1249,
  `gublinch_snow_spell`), it goes down, and it is gone two ticks later. The icefiend sinks into the ground
  (`pyrefiend_death`, 1580), the spider turns over (`spider_update_death`, 5329) and the crab pulls itself into its shell
  (`horror_crab_hide`, 1314). Each was compared with the videos frame by frame. After the last, "From the distance you hear shouting." opens on
  that same tick and the dust leaves the inventory.
  The stars and the fall go to the player who used the dust alone, as the minion is still there for everyone else. Their own
  gesture is seen by others, like any player's.
- **Anti-Santa's tiles:** (3219,3422) decorating, (3234,3433) by the present box, (3238,3411) in Angela's house,
  (3216,3426) when he explains the dust, and the palace again after the retreat. For that last talk the
  [event's page](https://oldschool.runescape.wiki/w/2026_Christmas_event) says he is "in the town square"; two of the
  videos show him by the palace, north of the fountain, and we follow them.
- **The invasion:** three shots over 30 ticks, an icefiend, four spiders and three crabs. The two cuts, the third shot's
  glide, each minion's path and where it starts are in the data.
- **The lines:** "You've started the Christmas event", the received items, last year's four when they were still locked
  (every earlier Christmas item for somebody without them, as Halloween's 241/900136 shows), the music track, "You've completed", and the line about Diango, with live's colours and links.
- **The scroll:** its title colour, its lines and its two models.

## Choices without a source

I found no recording of these on rsprox.net or rsprox.com, the videos don't settle them, and the Wiki doesn't say. Each is
in `christmas-2026-scene.json` or named in the module that uses it.

- **The dust's stars** play at the minion's own height. The effect's public recordings are of other content, on the
  ground at height 100.
- **Using the dust:** the videos show the player lean towards the minion with one arm out, twice over about 1.7 seconds,
  with empty hands. No sequence name in the cache fits, so we play the nearest by looks, `human_pickpocket` (881, 1.8
  seconds). Compared with it in our client: 385, 721, 897, 1633, 1649, 2009, 2281, 2295, 2332, 3705, 5300, 6291, 9457,
  10721 and 13436. The next nearest is 2295 (`farming_ingredient_sprinkle`), which stays bent all the way.
- **Setting up a box** plays no animation: in the video the player walks up and stands there until the screen is dark.
- **No sound** goes with the dust or the invasion. In other content live sends 3295 with these stars
  (`plugins/items/holidaytoys/Snow.HolidayToys.js`). A computer comparison didn't find it in the audio of the two videos that show
  the dust, but both have someone talking over it, so it may be there on live.
- **The invasion:** where the player waits meanwhile (3266,3428, unseen, a pet left outside), the view distance of 20 that
  keeps the cast in sight, and one spider's route once it has left the picture.
- **Leaving during a fade or the dust's two ticks** (a logout, a death, the event closing) does the step at once. The
  player can't walk or act in those ticks.
- **Angela's "Moo!"**: every 15 ticks.
- **"Have we met?"**: Anti-Santa takes the "never" branch for everyone, because no save records
  the earlier years' meetings.
- **The jingle** (297) is the one the Wiki gives for 2022 to 2025; it does not name 2026's yet.
- **Diango's items older than 2025** open without a line of their own. The one video with unlock lines shows only last
  year's four, and not whether that player had the older items already.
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
  another player to bonk them. It gives no option name, animation or message, and I found no recording of it
  on rsprox.net or rsprox.com.
- **Snow on the ground in RuneLite:** an official client can't load a replacement map square. It is
  sent the square's objects instead (`NativeClientMap.ts`), so its players see and use the snowy
  trees, crates and snowmen, on Varrock's ordinary ground.
- Cache changes of the same update that belong to other content (enums 1701, 4026 and 4992,
  struct 1783, inventory 637, dbrow 17369).

## Tests

`tests/christmas-2026-event.test.cjs` plays the event from start to finish and covers the calendar,
the lock, a full inventory, the 24-hour rule, the ticks of the fades, the dust and the invasion with leaving in
the middle of each, a logout or death in the cutscene, the lines and scroll at the end, the Diango unlocks,
the item options, the examine texts, the order of the login packets, and the change of map (walls along
the squares' borders, a fire on a box's tile, a felled tree, the objects an official client is sent). `tests/archived-definition-bytes.test.cjs` and
`tests/archived-definition-registry.test.cjs` cover the additions to the cache;
`ArchivedDefinitionsTest.kt` covers what the RuneLite gateway serves.
