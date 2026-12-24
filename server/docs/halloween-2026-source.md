# 2026 Halloween event: All Trick, No Treats

`plugins/world/AllTrickNoTreats.plugin.js` runs the
[2026 Halloween event](https://oldschool.runescape.wiki/w/2026_Halloween_event) while its
calendar window (`halloween-2026` in `plugins/world/data/events.json`) is open:
28 October to 18 November, at 11:45:05 UTC, the time of day of live's Wednesday updates.
`::forceevent halloween-2026 on` runs it off the calendar.

The 2026 window was over when this was written. It stays in the calendar as the event's own dates,
and the same dates in 2027 give players a run of it until live's 2027 event is known. The earlier
plan to repeat Halloween 2025 (Spook-a-thon) in 2026 is gone. A player's 2025 progress and rewards
do not change, `halloween-2025` keeps its 2025 window and can still be forced on, and starting the
costume part of the 2026 event unlocks every earlier Halloween item at Diango, the 2025 ones
included, as the Wiki says it does.

## The event

| Stage (`hw26_main`) | What happens |
|---|---|
| 0 | Angel and Henja, in their house in Rimmington, want everyone's sweets |
| 5 | Eight jack-o'-lanterns to smash |
| 10 | All smashed; the last one says to go back |
| 15 | Five children to spook, wearing three Halloween items; Diango's earlier rewards open |
| 20 | The children have run home, the adults have not |
| 25 | The Chemist's riddle |
| 30 | Answered: his sugar, the crate of old onions, five candy onions for the adults |
| 35 | Every adult has been sick |
| 40 | Angel has looked out of the window; talking to either gives the rewards |
| 45 | Finished |

The varbits are the cache's. Their counters and the one bit per lantern, child and adult drive its
multilocs and multinpcs. Nothing in the cache reads `hw26_main`; its values are live's (Recordings).
Progress is one player attribute (`halloween-2026:progress`), and the varbits are written from it.

Each player sees their own lanterns and trick-or-treaters. A child running home and an adult being
sick are copies only that player sees.

## Sources

- **Cache:** [OpenRS2 cache 2762](https://archive.openrs2.org/caches/runescape/2762), live's cache
  of 11 November 2026, inside the event. Names come from Joshua-F/osrs-dumps commit
  `2e62e4263fc115fe75e557c0b0ee7d8330b288c0`.
- **Dialogue:** the Wiki's transcript, which `data/definitions/event-dialogues.json` already holds,
  including the game messages. Its text is used unchanged, apart from filling in the number in
  "You need [x] free inventory slots".
- **Recordings:** 32 public recordings on [rsprox.com](https://rsprox.com) pass through Rimmington during the event. The trick-or-treaters'
  tiles and wander radius (3) are the middle and reach of the 456 places they were seen. For the
  fifth child and the second and fifth adults the middle is known to within a tile or two. None of
  these players plays the event.
- **The maintainers' recording of the whole event** (241/900136, which `Rewards.HalloweenEvents.js` and
  [halloween-2025-source.md](halloween-2025-source.md) cite too). It is not public, so its values here are the ones the
  maintainers' review of [#10052](https://github.com/RSPSApp/tsps/pull/10052) gives: the stages of `hw26_main`; the
  player's animations, and the crate's sound (2582); how a child flees and its fifth shout; how an adult is
  sick; when the last adult's line comes; the window scene's views, lines and ticks; the words of the riddle's box; and
  the messages, colours, jingle and scroll at the end. The review also found the sound of the Chemist's sugar (12845) in it.
- **Wiki pages** of the event and its items: the costume rule, the riddle's answer, where sugar
  melts, that the molten sugar is not used up, the 24-hour rule, the reward list, the examine texts, and
  the sounds of smashing (4393, on
  [Jack-O-Lantern](https://oldschool.runescape.wiki/w/Jack-O-Lantern_(2026_Halloween_event))), dipping (3299, on
  [Molten sugar](https://oldschool.runescape.wiki/w/Molten_sugar)) and eating (2393, on
  [Trick or treater](https://oldschool.runescape.wiki/w/Trick_or_treater)).

## Assets

`scripts/import-halloween-2026.cjs` compares the two caches and writes
`plugins/world/seasonal/data/halloween-2026-archive.json`. From `server/`, after `yarn build`:

```sh
node scripts/import-halloween-2026.cjs --cache <2762's cache folder> --dumps <osrs-dumps checkout> [--check]
```

The archive holds the trick-or-treaters' NPC definitions, whose ids live has since given to other
NPCs; the four foods, which live has since blanked; and Rimmington's decorated map square. The
lanterns and the crate are placed as objects on top of it. It is installed only while the event runs ([definition-archives.md](definition-archives.md)).
The rewards, the lanterns, the crate, the varbits, and every model and animation the archive names are
still in the running cache. The importer checks that they are unchanged, and `--check` compares with
the committed file instead of writing it.

Outside the event the four foods are nameless "Null" items here, so the ones a player still carries,
banks or left in a grave or Death's Office are removed when the window closes, or at their next login. A server restart during the
event removes nothing.

An archive is sent to web clients in one packet of at most 65,535 bytes. This event alone takes
31,819. The bundles of all six events together take 65,455, so a seventh cannot be added to
that. Their calendar windows do not overlap.

## Choices without a source

Each is in `halloween-2026-scene.json` or named in the module that uses it.

- **What counts as a costume:** any three worn items out of the earlier Halloween events' rewards, in
  any of their styles, and the original halloween masks. The Wiki says "Halloween event items"
  without a list. Its event page asks for at least three, its Trick or treater page and quick guide for four;
  three is used, so a player who follows either page can finish.
- **Where a frightened child goes:** straight away from the player, or the nearest way to that with four or
  five clear tiles. Each of the five shouts is as likely as the others.
- **In the window scene:** where the player, Angel and Henja stand and the tile Angel walks to; the height
  the camera looks at from its second view on, and its own height in the last; and that the screen
  fades in with the first view. A line the player doesn't click away closes with the next view, or
  as the screen fades out. Stage 40 comes with that fade, so someone who leaves earlier sees the scene again.
- **The riddle, solved without room for the sugar:** the Chemist gives it on the next visit, without
  asking again. "Come back when you do!" is all the transcript says.
- **The last adult's line** is dropped if the player opened a window, a conversation or a number box in the
  tick before it. The step is done either way.
- **Melting on a fire** plays the animation recorded on the range (897).
- **An account under 24 hours of play** gets the pumpkins and masks later from Angel or Henja, while
  the window is open. The Wiki only says "from TBD".

## Not built

- **The ground in RuneLite:** a RuneLite client can't load a replacement map square, so its players are sent the
  square's changed objects one by one (`NativeClientMap.ts`) and keep the ground of their own cache.

## Tests

`tests/halloween-2026-event.test.cjs` plays the event from start to finish. Tick tables cover a smashed
lantern, a fleeing child, a sick adult and the window scene. It also covers every way out of that scene (a logout, a
kick, a death, the event closing) on each of its ticks; a bank, a trade, a menu and a number box open when the last
adult's line is due; the calendar, the costume, the Chemist's own conversation, melting on a range, a fire and a
fireplace, a full inventory, the 24-hour rule, a child in a corner, the examine texts, the foods' removal (graves
included), the Destroy options, and the messages and scroll at the end.
