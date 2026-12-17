---
quest: Eadgar's Ruse
key: eadgars_ruse
status: passed-with-issues
tested: 2026-12-06
tester: agent
model: claude-opus-5-5
commit: 1aafa37d8b
cache: osrs-241_2026-10-20
start: checkpoint
travel: travel_to
---

# Eadgar's Ruse

The end of the quest (stage 87 to 110) was played in game: fake man to Burntmeat, drawers, storeroom door, crate past the guards, then Sanfew. Before this fix the storeroom door could not be unlocked, so the quest could not be finished. The storeroom, drawers, thistle and hatch were checked against live RSProx recording [105679](https://rsprox.net/database) (rev 241, a full run of the quest) and LostCityRS/Content `quest_eadgar`. Stages 0 to 87 were not replayed in this run.

## Findings

- **open** Eadgar has no line at stage 85 ("Did you get that parrot back?"), and his stew exchange is missing: neither is in the transcript dump.
- **fixed** The storeroom door (3810) could never be unlocked: Doors.plugin answered its Open before the quest's handler ran. The quest now guards it through `door:toggle`: "You need to find the right key to open this door." until stage 90 with the key, then "You unlock the door." (sound 1631), stage 100, and the player walks through: the door opens onto 3811 with an inviswall on the doorway, carries the opener across and shuts two ticks later (recording 105679 tick 6351, 739 ticks 3751 and 4921). From inside it always lets the player out.
- **fixed** The storeroom had no guards' behaviour. The eight patrols (4148-4155) now walk their LostCity loops (every corner matches the recording), and each one spots a player on its own tile or one or two tiles ahead. The sleeping guard (4156) stays by the crate and wakes once the goutweed item box is closed. Either guard says "!" or "Hm?" and throws a rock (animation 284, projectile 290, sounds 2663 and 1499). Two ticks later the player is knocked out for 0-6 damage with the fade, then two ticks after that wakes at 2865,10088 with spot animation 291. These are the recording's ticks 6385, 6387, 6389 and 6390.
- **fixed** Goutweed from the crate was a chat line. It is now an item box (193), as recorded.
- **fixed** The kitchen drawers' Open searched for the key. Open now opens them (3816 to 3817, animation 536, sound 58, as recorded), Close shuts them (animation 535, sound 57, recording 739), and only Search on the open drawers finds the key. That happens only at stage 90, with no key held or banked (LostCity).
- **fixed** The troll thistle never moved. Each pick now moves it to another of its five grass patches (LostCity; the recordings show four of them), with sound 2581.
- **fixed** Drying, grinding and mixing had no animation or sound. Drying now plays the cooking animation 897 with the recorded cooking sound 2577 (the only recording hides the animation behind a troll fight, so 897 follows LostCity's cooking script); grinding plays 364 with 2608 and mixing 363 with 2608, as recorded.
- **fixed** Alco-chunks were used up on the hatch after Eadgar had already seen the parrot. They are kept now, and the hatch only says the parrot flew off.
- **fixed** The completion's Herblore XP ignored `experience: false` (quest packs).

## Runs

### 2026-12-06 · agent · claude-opus-5-5

- **Start:** existing account set to stage 87 with the fake man, placed beside Burntmeat with `::tele`. The server was restarted once for a fix, and the account was put back at the storeroom door at stage 90.
- **Route:** Burntmeat ("Yes! Look!"), then Open and Search on the kitchen drawers. `travel_to` down the stone staircase to the storeroom door, which unlocked. `travel_to` the crate: patrols caught the player several times and each time sent them back by the door. Searched the crate, closed the item box, and the sleeping guard knocked the player out to 2865,10088. Falador Teleport, then `travel_to` Sanfew ("Ask general questions.").
- **Result:** varp 335 went 87, 90, 100, 110. +11,000 Herblore XP, 1 quest point, burnt meat, and one goutweed taken. After a relog the stage was still 110, and Trollheim Teleport landed at 2890,3681.
- **Not checked:** stages 0 to 87 in game (the parrot, the supplies, the potion; these are covered by unit tests and earlier PRs), and how it looks in a client. `travel_to` from the storeroom to Taverley stopped at 2831,10076,2 ("blocked"), so the run teleported out as the recording did.
