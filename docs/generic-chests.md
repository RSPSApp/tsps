# Generic chests

`server/plugins/objects/Chests.plugin.js` handles the cache's household chest family: every
`chestclosed*` loc whose `chestopen*` partner exists (`chestclosed` 375 / `chestopen` 378,
`chestclosed_khazard`, ...), and the Varrock chest (`fai_varrock_chest_closed` 5108 /
`fai_varrock_chest_open` 5109). Key, raid, Barrows and quest chests are not among them and keep
their own handlers.

## Live behaviour (rsprox captures)

Recordings: local 1001331 tick 474, local 1001332 ticks 724-740, local 1001397, local 1002612
ticks 26-35 (revisions 240-243) and rsprox.net 3231 ticks 4565-5000 (revision 232), mostly the
Lumbridge chest at 3192,3273. The Varrock pair does the same: rsprox.net 3220 ticks 1134-1139 (3271,3416,0)
and 3219 ticks 2090-2102 (3188,3359,1), both revision 232.
The Burgh de Rott pair (`burgh_chest_closed` 12768 / `burgh_chest_open` 12769) opens and closes the same
way (rsprox.net 3056 ticks 2952-2971 and 365 ticks 15178-15185, revision 231), but its Search finds garlic:
[In Aid of the Myreque](quests/in-aid-of-the-myreque/README.md#garlic-chests).

| Action | Handler tick | Next tick |
|---|---|---|
| Open (closed chest), after the arrive delay (walked up: step S, face S+1, this at S+2) | BUSY varbit (12393) 1, `human_openchest` (536), synth 52 (`chest_open`) | open loc replaces the closed one, BUSY 0 |
| Search (open chest) | "You search the chest but find nothing." (game message) | - |
| Shut (open chest) | `human_closechest` (535), synth 51 | closed loc back |

Open sends no chat line on these chests. Shut was only recorded without a walk, so it acts on the handler tick. Two clicks on one chest in the same tick swap it once.

The sinister chest ([key-chests.md](key-chests.md)) shows `chestopen` while it is open. Shut does nothing to it then
(`HeldOpen.js`): the key chest closes itself, back to its own closed loc.
