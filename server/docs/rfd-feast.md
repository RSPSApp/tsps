# Recipe for Disaster: opening feast

The quest starts as the Cook's "I have given you 100 coins…" line shows (capture tick
218): varp 678 = 1, "You've started a new quest" and the coins, not at the earlier "Yes.".
A player who closes the chat before that line has not started it. The Cook accepts the
four ingredients and awards the opening quest point before the player enters the dining
room. The hand-in opens Another Cook's Quest's completion scroll on its tick (354); once it is
closed, his next line brings live's "Honestly, you must go and look at the amazing feast
that's been prepared!" (tick 364). First entry then plays live's timed feast cutscene, as
the RFD-Start capture (revision 242) records it: introductions, Awowogei's kick, the
Mysterious Old Man taking the Duke away, Evil Bob taking Selim (or Osman), the player's
entrance, the Culinaromancer's attacks, and Aris's `TEMPUS CESSIT` spell. Then comes the
frozen-room handoff.

Sources:

- The RFD-Start capture: a full live run from the Cook's first talk through the feast,
  the frozen room and every guest's inspect conversation. Its camera, chat, chat history
  and overhead rows are in `tests/fixtures/rfd-feast-capture.json` (the player's name
  replaced by `<player>`).
- [OSRS Wiki opening guide](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Another_Cook%27s_Quest)
  and [canonical transcript](https://oldschool.runescape.wiki/w/Transcript:Recipe_for_Disaster/Another_Cook%27s_Quest).
- [Pinned Quest Helper RFDStart](https://github.com/Zoinkwiz/quest-helper/blob/06da90f982518a093f2fe1c9cfac5547fa7053d3/src/main/java/com/questhelper/helpers/quests/recipefordisaster/RFDStart.java)
  maps native 1850=2 to entering the dining room, and records 2→3 after it.
- Active `osrs-241_2026-10-20` cache: region 29:83 upper banquet layout and the
  existing NPC seat exports. Loc 12308 hides the chest before 1850=3, and 12354
  shows the finale portal only at 1850=4. All rescues reach 4; completion is 5.

## The timed cutscene

Live's feast is not a conversation. Each line is a chat box with an empty continue line
that the player cannot click. The scene moves on by itself, and most lines also show as
overhead text, split in two halves a few ticks apart. tsps plays the same timeline, keyed
by capture tick:

| Capture tick | What happens |
|---|---|
| 401-402 | Kitchen or large dining door: the council leaves, movement is held, fade out |
| 405 | The player is moved to 1869,5348 and becomes the invisible NPC 5264; the tabs hide; 1850=3 and the visibility varbits 1858-1866 = 1 |
| 406 | The cast spawns on its captured tiles; Selim 11561, or Osman 3388 without Beneath Cursed Sands |
| 407 | First camera move, fade in, jingle 4 |
| 409-543 | The Duke's welcomes, each answered by its guest (and the wandering monkey's steps) |
| 551-573 | "Awowogei?", the Ikik kick (an invisible NPC 716 speaks), the player runs in and is kicked back, then becomes themselves again at 573 |
| 583-609 | Aris is late; the Mysterious Old Man 6750 leads the Duke away |
| 609-634 | Evil Bob 390 takes the spymaster |
| 639-661 | The player walks in and talks with Skrach; the Culinaromancer 3400 arrives |
| 666-719 | Wind waves, the guests freeze (model-specific seqs), Aris 11891 casts |
| 722, 729 | White flashes |
| 733 | Aris's only logged line: "<player>, you must help me defeat this evil!" |
| 741 | Fade out |
| 744 | The frozen room: the player lands on 1866,5348 (live's 1866,5324, 24 tiles north in tsps's room), fade in, controls back 4 ticks later |

Only the lines live writes to the chat history (11 of them) are logged. The player's
scripted walks go in the captured straight lines and pass the shut kitchen door, as live
opens and closes it for the player. The regression in
`npc-dialogue-event-entrypoints-feast-pandemonium.test.cjs` checks every camera move, chat box, history
line, overhead and player tile against the fixture, tick for tick.

`recipe-for-disaster:feast-pending` is set when a new ingredient handover succeeds.
Unmarked internal-stage 4 saves with no rescue or finale progress recover that pending
entry on login, Cook retalk or dining-door use. Login recovery comes before frozen-room
routing and council spawning. Accounts with any recorded rescue, subquest stage,
legacy briefing/recipe state or finale progress keep that progress and their existing
rescue access. The native projection is 2 while pending, 3 in the frozen room, 4 when
all rescue flags are set, and 5 after completion.

While the feast is pending, Cook retalk uses the canonical pre-entry invitation. After
the feast, his first-time "what happened in the dining room" talk plays once and sets
`hundred_timebubble_exposition` (varbit 1854, varp 678 bit 22) as live does at capture
tick 1248; after that he goes straight to the rescue recipes.

Close, logout, death or leaving the area aborts the scene; a replaced dialogue does too,
until the scene has finished. The final step rechecks the same owner and scene before it
marks `recipe-for-disaster:feast-seen` and clears the pending flag. A retry replays the
feast without consuming ingredients or granting another point.

## The frozen room

Aris is live's NPC 4847: a multinpc on varbit 1850 that shows Aris 11890 while 1850 is 3
or 4, and nothing otherwise. Clicks reach her handlers as 11890 (`NPC.getContentId`).
Inspecting a frozen guest plays Aris's rescue explanation for that guest, as live does.
Talk-to on Aris is her own conversation ("Hi." / "Hello there adventurer. How can I
assist you?"); there is no rescue menu. The quest-helper milestones are set on the lines
where live sets them: dwarf 1892=10, Lumbridge Guide 1896=1, Evil Dave 1878=1, Pirate
Pete 1895=10 and Awowogei 1914=5. The guest visibility varbits 1858-1865 show each
unrescued guest, and 1866 the Culinaromancer.

Cache model checks establish the specific freeze/frozen pairs:

| Actor | Freeze / frozen | Cache prefix |
|---|---|---|
| Mountain Dwarf |3376 /3377|`100_dwarf`|
| Pirate Pete |3373 /3374|`100_pirate`|
| Wartface |3388 /3389|`100_gobtwo`|
| Bentnoze |3384 /3385|`100_gob`|
| Lumbridge Guide |3361 /3362|`100_guide`|
| Evil Dave |3367 /3368|`100_dave`|
| Sir Amik |3370 /3371|`100_sir`|
| Awowogei |3392 /3393|`100_monkey`|
| Skrach |3380 /3381|`100_ogre`|
| Culinaromancer |3364 /3365|`100_cul`|

Each pair matches that actor's seated-idle skeleton in the active cache. Human
teleport714, cast811, kick423, bow858, Panic2105, walking819 and Aris freeze3397
match the human rig. Evil Bob uses the teleport graphic without a human sequence.
The effects are cache `teleport_casting`111 and `100_rings_spot`601. The white
flash uses the existing fade overlay174/script948; its colour/transparency
arguments follow the pinned cache script. Frozen rescue actors retain their
existing IDs with native base-animation overrides, preserving their interactions.

The native regressions use actual Player/NPC/PrivateArea/DialogueManager, TaskManager,
PlayerSession and ClientConnection inputs. They cover both spymasters, the captured
timing, encoded NPC_INFO, effects and frozen poses, private visibility, native Close,
death, PlayerSave reload, stale final callbacks, replacement prompts, reward guards,
repeat entry and historical progress. The synthetic `rfd-opening-pre-feast-save.json`
fixture has the real pre-change save shape: stage 4, zero rescues, one opening point,
consumed ingredients and no feast flags.
Collect is the existing Grand Exchange collection box: native visible loc 12309
resolves its parent 12308 and uses op3 (`Bank, null, Collect, Buy-food, Buy-items`).

Known difference from live: the room keeps its 24-tile offset. No generated dialogue or other exported
JSON is modified; the transcript differences found against the capture are listed in
the PR for osrsreboxed-db.
