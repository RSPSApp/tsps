---
quest: Ratcatchers
key: ratcatchers
status: passed-with-issues
tested: 2026-12-22
tester: agent
model: claude-opus-5-6
commit: ca2cf8ed1c46
cache: osrs-243_2026-12-09
start: fresh
travel: travel_to between towns; every ladder, trellis, gate and pit by its own option
---

# Ratcatchers

A fresh account finished the whole quest without a stage change or a teleport command after the start (it cast teleport spells, as a player would). The run was made on the branch that rebuilt the quest, on top of the main commit above. The bugs it found are fixed below; the whole route has not been played again since.

## Sources

- Two whole-quest recordings of revision 243, local 1003249 (the cat following) and 1003250 (the cat carried). They are not on rsprox.net.
- Transcript:Ratcatchers and the Wiki pages Ratcatchers, Rat pole, Cat and Ali the Snake Charmer.

| What | Where |
|---|---|
| Stages, varbit 1404 from 5 to 127 (`WIRE` and the marks between them in `State.Ratcatchers.js`) | both recordings |
| Guards' rounds, spotting, checkpoints, the trellis | 1003249 ticks 1374-2847, 1003250 ticks 1777-3285 |
| The order sets varbit 1403: 1 "Be careful", 0 "Go get that nasty rat" | 1003250, 1003249 |
| The snake charmer's kit and price | 1003250 ticks 6885-6893 |
| The flute's notes and the rats on the pier | 1003249 ticks 5744-6580, 1003250 ticks 7309-7660 |

**From the Wiki, not recorded:** the cat fleeing or dying in the King Rat fight, milk as cat food, withdrawing by the ladder or Call follower, the tree message, the lost-item talks, the Ring of Charos(a), the rat pole falling to the floor.

**Ours, no source found:** hit chances in the King Rat fight, how often guards mutter, the pause between Ali Morrisane's winks, the wording of "Your fingers are not dexterous enough to play this.", the line for a player who can't pay the snake charmer, Remove-rat without a message, where exactly the first three rats appear, and guards being set on their rounds when the first player reaches their floor.

## Findings

- **open** The trellis' Look-up (loc 10323) answers "Nothing interesting happens."; no source says what live does.
- **open** The flute can be played with a weapon wielded. The Wiki's quick guide says to empty the hand slots; neither recording tries it.
- **open** "You are handed the rat pits manual." also shows to a player who holds one and gets none; not recorded.
- **open** Losing to the King Rat plays no jingle; the Wiki names one ("Long Live The Rat King"), no recording has it.
- **fixed** A cat killed by the King Rat wiped the growth of another cat that was following.
- **fixed** The snake charmer closed the deal with a player who couldn't pay, and gave nothing.
- **fixed** A hellcat said the ordinary cat's line at the wall (1003250 ticks 5157 and 5353).
- **fixed** The cat handed back after the fight ignored whether the pet system had already taken it.
- **fixed** A death during the smoke or the rat charm kept the scene's lock: the rat hole did nothing until a relog.
- **fixed** The side tabs stayed open during the smoke and the rat charm.
- **fixed** The three rats that appear before the rat charm's fade were missing.
- **fixed** A bottomless milk bucket was refused for the antipoison and the fight; the plain Ring of Charos halved the price.
- **fixed** The snake charmer's starter kit was never given outside The Feud.
- **fixed** Mansion guards skipped the leg after a jump, and stood in odd places when the first player came to their floor.
- **fixed** The "You've started a new quest" message was missing.
- **fixed** The charmer said he saw a kept flute to a player he had just given one.
- **fixed** Gertrude asked after the ratcatchers before the player had met them.
- **fixed** A coin in the bowl did nothing before The Face's story.
- **fixed** A logout between a poisoned hole and the player's line lost the cheese and the hole.

## Runs

### 2026-12-22 · agent · claude-opus-5-6

- **Start:** fresh account with Gertrude's Cat and Icthlarin's Little Helper done, The Giant Dwarf started, a cat and the quest's items.
- **Route:** Gertrude, the sewers, the Ardougne mansion, the Varrock warehouse, Keldagrim, Port Sarim, Pollnivneach, Port Sarim.
- **Result:** varbit 1404 = 127; quest points 3 to 5; Thieving +4,500 XP, once. Same after talking to every quest NPC again and after a relog; the save holds them. All four Rat Pits can be entered.
- **Not checked:** the cat's ambush on film in this run (filmed separately), Rat Pit fights, the cat dying in play, a logout during the rat charm.
