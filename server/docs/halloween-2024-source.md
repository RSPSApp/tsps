# 2024 Halloween event: Pumpkin by numbers

`plugins/world/PumpkinByNumbers.plugin.js` runs the
[2024 Halloween event](https://oldschool.runescape.wiki/w/2024_Halloween_event) at the South Falador Farm.

**It is switched off.** `halloween-2024` in `plugins/world/data/events.json` has `"enabled": false`, because live ran it
once, from 16 October to 13 November 2024, and has not brought it back. Whether and when it runs here is the server
owner's choice: set `enabled` and give it a window in the future, or turn it on for a while with
`::forceevent halloween-2024 on` (`off` or `auto` to stop).

## The event

| Stage (`hw24_main`) | What happens |
|---|---|
| 0 | Marika can't put her pumpkin picture right alone; crows have moved the plants |
| 5, 7 | The player has heard her out, or said no |
| 10 | They help; she has yet to hand over the picture map |
| 15, 17 | Sixteen wrong pumpkins to harvest; 17 from the eighth, when the bin looks half full |
| 20 | All sixteen are in the bin |
| 25, 27 | A pumpkin to take from the bin and carve; 27 once one is carved |
| 30, 32 | It is on the scarecrow; the crows have settled on it instead of leaving |
| 35, 37, 40 | Postie Pete brings the seed packets |
| 45 | Sixteen seeds to plant by the map's numbers |
| 50, 52 | All planted, then grown |
| 55, 57 | A sound, and the ghost cat's visit |
| 60, 63 | The rewards; finished |

Progress is one player attribute (`halloween-2024:progress`), and the varbits are written from it. They drive the
cache's own multilocs and multinpcs, so each player sees their own field, bin, scarecrow and crows. Marika throwing a
pumpkin into the bin is sent only to the player who threw it to her.

The rewards are a carved pumpkin head, the scarecrow shirt and the scarecrow for a player-owned house, with two noted
pumpkins and halloween masks of each colour. All earlier Halloween items open at Diango. Afterwards the bin, the table
and the scarecrow stay in use while the event runs.

## Sources

- **Recording:** [rsprox.net 1686](https://rsprox.net/download/1686), revision 226, a normal world, 24 October 2024:
  someone plays the whole event. The stages, varbits, tiles, animations, sounds, projectiles, menus, the camera and cues
  of the three scenes, and the ticks of all of these are read off it. So are these:
  - The picture map opens beside whatever the player does (ticks 220 and 237), not as a window that stops them. The
    player did nothing else while it was open; that one can walk and harvest meanwhile follows from how it is opened.
  - Marika's turn to a player who throws her a pumpkin is in her own update, which everybody near gets; the throw, her
    catch and the bin are sent to that player only. As she comes into view in 1689 (tick 0) and 1693 (tick 146) she
    stands turned to the south-east, with no throw sent. That others had thrown to her is worked out from this. She
    stays turned to a patch until the next throw, and turns back to her field after the last one, the last seed and a
    talk.
  - The bin gives one pumpkin at a time during the event (tick 488), and as many as fit after it (tick 965).
  [1693](https://rsprox.net/download/1693) (31 October) walks past the field twice; with 1686 it gives each crow's nine by
  nine tiles. [1689](https://rsprox.net/download/1689) (27 October) only has Marika and the dog on the same tiles. Both are
  of revision 226 and a normal world too. A search by number found no other on rsprox.net. Those on rsprox.com are of
  revision 241 and later, long after the event.
- **Caches:** OpenRS2 [1953](https://archive.openrs2.org/caches/runescape/1953) of 23 October 2024, inside the event,
  and [1943](https://archive.openrs2.org/caches/runescape/1943), the last one before it. Names come from
  Joshua-F/osrs-dumps commit `3744a6e25912a2802d3f98cbe1caecac66aa4687`.
- **Dialogue:** the Wiki's transcript, which `data/definitions/event-dialogues.json` already holds. Where it
  says "same as above" the earlier lines are played, and the numbers and names in brackets are filled in. Two lines that
  Marika would say twice in a row are said once. Of the recording's 99 lines two differ from it, and those two are the
  recording's here: "I'd love to have seeds and bank notes delivered straight to me!", and "Let me take them back."
  without a second full stop.
- **Wiki pages** of the event, its items, people and scenery: the reward list, the examine texts, and the messages the
  recording doesn't show (the table before its time, without a pumpkin and with a carved one, and an uncarved pumpkin
  on the scarecrow). The line for an onion used on the dog is on the dog's page, which doesn't say in which of its two
  events it was heard; the 2026 event says it too.

## Assets

`scripts/import-halloween-2024.cjs` compares the two caches and writes `halloween-2024-archive.json` and
`halloween-2024-map.json` in `plugins/world/seasonal/data/`. From `server/`, after `yarn build`:

```sh
node scripts/import-halloween-2024.cjs --cache <1953's cache folder> --before <1943's> --dumps <osrs-dumps checkout> [--check]
```

- **Items:** live has since blanked the map, the seed packets and the 70 pumpkins, so the archive carries them under
  their own ids. It is installed only while the event runs ([definition-archives.md](definition-archives.md)).
- **The ground:** what the event changed on its four map squares is applied to the squares of the running cache, as live
  has rebuilt parts of two of them since.
- **The map's window** was interface 889, which today's cache uses for something else. Its parts are served as a window
  of our own, 30224.
- **Everything else** (people, scenery, animations, varbits, rewards) is still in the running cache. The importer checks
  that it is unchanged, and `--check` compares with the committed files instead of writing them.

Outside the event the 72 items are nameless here, so any a player still carries, banks or left on the ground, in a grave
or in Death's Office are removed when the window closes, or at their next login. A server restart inside a dated window
removes nothing. `::forceevent` is forgotten at a restart, so the event is off after it, and the next login takes them.

Archives go to web clients in one packet of at most 65,535 bytes. This event fits beside any one other, but not beside
all six; their windows do not overlap.

## Choices without a source

1. The event is off, and its window is live's own of 2024.
2. An account under 24 hours of play gets the pumpkins and masks later from Marika, while the event runs. That is the
   rule of the later events; the Wiki gives none for this one.
3. The conversations at stages 27, 32, 37 and 57, where the recording's player never stopped. A scene whose chat is
   closed ends, and Marika tells it again.
4. After the player has agreed to help, her first question stops before "There's just one problem."
5. "Familiar with Gnome Restaurant" means that either gnome's training has begun.
6. "Sounds muted" means that the master or the sound effects volume is at zero.
7. A player who understands the ghost cat reads "Marika!" and hears the same meow as one who doesn't.
8. Any Harvest click after the harvest is done gets one of Marika's lines about the wrong patch.
9. A harvest is dropped if the player walks off before the pumpkin is picked, and a second click replaces the first.
10. Which of Marika's lines about a wrong seed comes is random. The first names the colour held, the others the colour
    and number the patch needs.
11. The table's own option carves the first uncarved pumpkin in the inventory.
12. A head taken off the scarecrow is not given back.
13. The bin says "You don't have enough inventory space." to a full inventory, and does nothing before stage 20.
14. The examine texts of Postie Pete and the crow in the scenes are those of the Wiki's pages for their other ids.
15. Leftover event items are removed outside the event.
16. A player who walks or teleports off on the way back to Marika, or opens a bank or another window there, isn't spoken
    to; she says it when they next talk to her. Further than 32 tiles from her nobody throws a pumpkin or is called over.
17. The picture map closes when a scene begins, as it would cover it.
18. A player whose stack of noted pumpkins or masks can't take two more is told which stack it is. The Wiki has only the
    line for too few free slots, which wouldn't help them.
19. When the event ends, its open menus close, and a choice or a harvest still under way counts for nothing.

Completing it also unlocks the earlier Halloween music, by the rule the other Halloween events follow
(`HolidayUnlocks.Music.js`).

## Not built

- **RuneLite:** a RuneLite client can't be sent the map's window or a replacement map square. It gets the squares'
  changed objects one by one (`NativeClientMap.ts`) and keeps the ground of its own cache.

## Tests

`tests/halloween-2024-event.test.cjs` plays the event with real players, from the first talk to the scroll. It also covers
every refusal, two players on the field at once, a full inventory, full stacks, an account under 24 hours of play, each scene's cast
and every way out of it (logout, a lost connection, death, a closed chat, the event's end), and what happens to leftover
items. `tests/halloween-2024-field.test.cjs` has players in the running world, by the packets their client sends: the map
open while they work, the ticks on which Marika speaks and turns, leaving her in every pause, and menus and harvests that
the event's end finds open.
`tests/event-window-restores-world.test.cjs` opens and closes the event around people in the field, and
`tests/music-holiday-tracks.test.cjs` has the music.
