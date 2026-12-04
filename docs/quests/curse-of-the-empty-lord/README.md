---
quest: Curse of the Empty Lord
key: curse_of_the_empty_lord
status: passed
tested: 2026-11-29
tester: agent
model: claude-sonnet-5-5
commit: f98e62c7fd29
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Curse of the Empty Lord

The latest run played all six ghosts of the third location sequence to completion, took more robes
and relogged. It did not play the first two sequences, and nothing was looked at in a client.

## Findings

Newest first. One line each, linked to its issue or PR when there is one. All fixed in #7026.

- **fixed** The robe, backstory bit and stage landed only once the player had asked where to go next
  (Viggora's on the last line); live gives them as the player continues past the ghost's gift line.
- **fixed** The location sequence was drawn on Valdez's first talk; live sets varbit 815 with his gift.
- **fixed** Completion played the quest scroll, jingle and message; live sends none of them.
- **fixed** The first talks used the default chat heads instead of live's animations.
- **fixed** The ghosts wandered five tiles from their spawns; live keeps them within one.
- **fixed** Transcript: Rennard said "[lad/lass]", Kharrim's Entrana directions lacked their second
  line, and "God Wars" was lower case (fixed in the osrsreboxed-db source and re-imported).

## Runs

Newest first. A rerun adds an entry; it never rewrites an older one.

### 2026-11-29 · agent · claude-sonnet-5-5

- **Start:** fresh account raised with `::master`, ring of visibility and ghostspeak amulet worn,
  placed at 2555,3442 with `::tele` (the only teleport command). Supplied: knife, Shantay passes,
  coins, amulets of glory and sharks.
- **Route:** Valdez (Glarial's Tomb), Rennard (desert Bandit Camp), Kharrim (Lava Maze), Lennissa
  (Tree Gnome Stronghold), Dhalak (Party Room, upstairs), Viggora (Edgeville Dungeon). `travel_to`
  and glory teleports; the Shantay and Wilderness warning screens were answered by hand.
- **Viggora:** any hit closes a player's chatbox, and the earth warriors beside this spot are
  aggressive, so the talk was finished with auto-retaliate off after lowering the hitpoints of the
  warrior on the player and killing it. Talks cut off by a hit granted nothing.
- **Result:** after each gift line varbit 13713 went 1, 2, 3, 4, 5, 6 with the matching backstory
  bit and robe piece; varbit 815 was set with Valdez's gift. Completion left varp 520 at 198630,
  miniquests completed at 1, and sent no message or interface. Viggora and Dhalak offered more
  robes; two hoods were taken from the chooser. Stage, varbits and robes survived a relog.
- **Compared with:** RSProx capture 20261113T055333-d73fc6a (revision 242), a whole run of the
  first sequence. All six first talks match it line for line.
- **Not checked:** the first and second sequences live (the unit test drives all three), the chat
  heads on screen, Valdez's robe-top amount prompt, full-inventory hand-overs, talking without a
  ghostspeak amulet or at a wrong spot, and Historian Minas. No recording shows a full inventory
  or any repeat talk, so those are unchanged from before.
