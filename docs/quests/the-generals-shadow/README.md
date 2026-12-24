---
quest: The General's Shadow
key: the_generals_shadow
status: passed-with-issues
tested: 2026-11-29
tester: agent
model: claude-sonnet-5-5
commit: 430ef596841a
cache: osrs-242_2026-11-03
start: fresh
travel: manual
---

# The General's Shadow

The miniquest was not implemented before. One run played it from Khazard to the Shadow sword, with
the sword reclaim, the repeat talks and a relog. The progress varp matched the capture at every
stage. It used `::tele` for some legs, and the listed branches were not played live.

Source: [rsprox 1694](https://rsprox.net/database) (revision 226), the only capture of the miniquest,
and the Wiki's [transcript](https://oldschool.runescape.wiki/w/Transcript:The_General%27s_Shadow),
imported through osrsreboxed-db.

## Findings

Newest first.

- **fixed** The Wiki words one Shantay scout line "headed for the jungle"; the capture says "a jungle".
  osrsreboxed-db#223 corrects it from the capture, and the imported line plays with its captured head (590).
- **open** The dialogue dumper splits the Sin Seer's "I lost the note." menu into two one-option menus,
  because the page writes the options and their conditions at one bullet depth. The quest plugin joins
  them. The same shape splits menus on other pages (Garden of Tranquillity, Wise Old Man, Swan Song).
- **open** No source for: the line shown when Fight Arena or Curse of the Empty Lord is missing, a
  scout talked to before the message, a told scout asked again while others are missing, and the crack
  before the leg is given. The plugin's choices are listed in its header.
- **open** `shadow_maj_seer_choice` is 2 for the bribe (captured). 1 for the plea is a guess.
- **open** Live rebuilds a second copy of the room for the leg throw; the server stays in the first.
- **fixed** The miniquest did not exist: General Khazard, the scouts and the cave crack had no
  behaviour, and the Khazard ghost stayed hidden with a ring of visibility on (`shadow_maj_visibility`). Fixed in #7017.

## Runs

### 2026-11-29 · agent · claude-sonnet-5-5

- **Start:** a test account given all six ghostly robes, a ring of visibility, a ghostspeak amulet and
  coins, with Fight Arena and Curse of the Empty Lord completed by `::quest`, placed south of Rellekka
  with `::tele`.
- **Route:** `travel_to` to the Sin Seer and back, then to the gnome and Falador scouts and to Shantay
  Pass. `::tele` was used past the Shantay Pass warning window, to the Karamja scout, back to Khazard,
  and to the Fishing Guild; from there `travel_to` walked into the Goblin Cave. `travel_to` also stopped
  on the Lumbridge Swamp stepping stone (loc 16513).
- **Result:** varp 976 read 16384 at the start, then 16389, 25605, 26639, 26767, 27023, 27535, 27604,
  27609 and 27614 at completion, which are the capture's values with the ring still worn. The fight ran
  on real combat with a whip until Bouncer reached 10 hitpoints; the finisher played; the account got
  the Shadow sword and 2,000 Slayer experience and lost the leg. Khazard's after-quest lines, the
  guardian's talk and sword replacement after a Destroy, and a relog were checked. A second account
  logged out mid-fight and came back beside the crack at stage 25 with the leg.
- **Client:** screenshots and clips showed Khazard appearing with the ring, the fade and both camera
  moves, the minimap hidden in the room, and the leg throw and death.
- **Automated:** `node --test tests/the-generals-shadow.test.cjs` (5 pass) also covers the refusals
  without the amulet, robes or requirements, the lost note, the lost leg, entering without the leg, the
  10-hitpoint floor and the teleport guards (added after the live run, not played live).
- **Not checked:** the Plead path, a death in the room, a real teleport out mid-fight, the full-inventory
  leg refusal, the safespot, the scouts' quest-dependent news after their quests, and sounds.
