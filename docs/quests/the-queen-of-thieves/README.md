---
quest: The Queen of Thieves
key: the_queen_of_thieves
status: passed-with-issues
tested: 2026-12-02
tester: agent
model: claude-fable-5-2
commit: 34b562ac8
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# The Queen of Thieves

Played from Tomas Lawry to Lady Shauna's reward against an RSProx revision 242 recording of the whole quest. Stage values, messages, timings, the reward scroll and the NPCs that move afterwards now follow that recording.

## Findings

- **fixed** Stage varbit 6037 skipped live's 5 (first climb into the Warrens) and 9 (the Queen names herself), and moved when a conversation ended instead of on the recorded line.
- **fixed** The quest starts as Tomas says "Excellent.", not on "Yes.", and a poor looking man or woman moves it on as they name Robert O'Reilly, not on Talk-to; the start has its "You've started a new quest" message; walking off before those lines changes nothing. Their chat box carries their own name, not "Poor looking man/woman". Five public rsprox.com recordings show the start ([217b60fc](https://rsprox.com/recordings/217b60fcdf4c450c8b336b8448cf4714/?from=338&to=397#t345) t345 is one), two the talk (217b60fc t379-397, [d1745173](https://rsprox.com/recordings/d174517363d44f45a4cc72e23763a6b9/?from=405&to=425#t419) t405-425).
- **fixed** Before the quest and after it, the poor looking men and women talk about their own life ([Wiki transcript](https://oldschool.runescape.wiki/w/Transcript:Poor_looking_man)); they gave no answer. No recording shows this talk.
- **fixed** The manhole climb was taken by the generic ladder handler: no message, no stage change and a landing one tile west.
- **fixed** The manhole is climbed down the tick after the last step, and the ladder's message comes with its climb, two ticks after it. A player who walked up to the ladder has the busy varbit from its climb to the landing. Every walk up to either in five public rsprox.com recordings agrees, e.g. [427e2a86](https://rsprox.com/recordings/427e2a86dee6450c859eca6217a36def/?from=4073&to=4076#t4075) t4074-4076 and t3991-3994.
- **fixed** Councillor Hughes's chest was a private overlay; it is now the map's own Picklock chest with the recorded messages, animations and two-tick steps.
- **fixed** The chest follows five public rsprox.com recordings: the lock is tried two ticks after the last step (427e2a86 t4450-4452) but at once by a player already beside it ([186dbc79](https://rsprox.com/recordings/186dbc795b4348d0b8364e314ba15890/?from=2284&to=2290#t2284) t2284), and the player is held, with the busy varbit, until it closes ([217b60fc](https://rsprox.com/recordings/217b60fcdf4c450c8b336b8448cf4714/?from=1041&to=1051#t1044) t1044-1050), not until it opens. A death, a logout, or being moved by something other than the player part-way leaves no letter behind it. A teleport spell, tablet or Ectophial is refused, and not used up, while the player is held: ours, as no public recording shows one tried.
- **open** The lock can hold on live: "You fail to picklock the chest." with sound 2402, two ticks after the attempt, in two of the five recordings' seven tries. They don't show the chance, so ours always opens.
- **fixed** Conrad's murder, the tent doorway (a one-tile walk, kept by Devan until Conrad is dead), the item boxes for the stew and the letter, and the completion scroll (letter, reward lines, jingle, Lady Shauna's line when it closes).
- **fixed** Completion now shows Sophia Hughes and Tomas Lawry in Kourend Castle and removes Tomas from the port.
- **fixed** Wording: every line and menu five public recordings show (below) is now the dialogue dump's.
- **fixed** Chat heads: those 110 lines carry the animation live sends with each; the five recordings agree on every one. The heads go by the words, so a recorded line repeated in a talk none of them shows (for example the stew brought later, back to the Queen after walking off, Tomas during the quest) gets its recorded head there too: inferred. Lines none of them shows anywhere (declining, the Disciples of Yama question, "Do you have my stew yet?") keep the default head. The poor looking men get the heads recorded for a woman: our reading of a shared script.
- **open** Not in the recording, so kept as our reading: Devan turning the player away from the tent before Conrad is dead, declining his task (it still sets the task, as his line says Conrad can be found), the chest's refusal messages, and Conrad's last words (the Wiki's four; the one the recording has is worded as recorded, "Oh wow!").
- **fixed** Reward flag varbit 6038 reset to 0 after relog; fixed by bootstrap replay.
- **fixed** Continuing "Why are you still here?" opens Lady Shauna's usual menu, as in the two public rsprox.com recordings that continue it ([217b60fc](https://rsprox.com/recordings/217b60fcdf4c450c8b336b8448cf4714/?from=1303&to=1308#t1306) t1306, [d1745173](https://rsprox.com/recordings/d174517363d44f45a4cc72e23763a6b9/?from=1236&to=1243#t1240) t1240). It closed the chat.
- **open** Memoir charges/teleports, graceful recolour and letter-reading are not implemented.
- **open** Veos/Magoro transport attempts did nothing.

## Public recordings

All on rsprox.com, normal worlds, each playing the whole quest:

| Recording | Date | Revision | Ticks |
| --- | --- | --- | --- |
| [427e2a86](https://rsprox.com/recordings/427e2a86dee6450c859eca6217a36def/?from=3655&to=3738#t3738) | 2026-11-11 | 242 | 3655-4763 |
| [765b4881](https://rsprox.com/recordings/765b4881d8e34aedad9f98dd647ead40/?from=637&to=760#t760) | 2026-11-26 | 243 | 637-1990 |
| [186dbc79](https://rsprox.com/recordings/186dbc795b4348d0b8364e314ba15890/?from=1441&to=1558#t1558) | 2026-11-14 | 242 | 1441-2589 |
| [d1745173](https://rsprox.com/recordings/d174517363d44f45a4cc72e23763a6b9/?from=277&to=370#t370) | 2026-12-15 | 243 | 277-1240 |
| [217b60fc](https://rsprox.com/recordings/217b60fcdf4c450c8b336b8448cf4714/?from=247&to=345#t345) | 2026-12-16 | 243 | 247-1306 |

## Runs

### 2026-12-02 · agent · claude-fable-5-2

- **Source:** RSProx recording of the full quest, revision 242 (11 November 2026).
- **Start:** fresh account; Client of Kourend set complete, Thieving set to 20, one stew spawned, teleport to Tomas Lawry only.
- **Baseline:** varbit 6037 = 0, 6038 = 0, 12143 = 0, 12144 = 0, 12145 = 0; QP 1; Thieving 4,470 XP; inventory: stew.
- **Stages seen:** 1 on "Absolutely." (since 22 December 2026 on the line after it, as live), 3 on Robert's price, 4 on the stew, 5 down the manhole, 6 on Devan's task, 7 four ticks into the murder, 8 on Devan's line at the doorway, 9 (with 12145 = 1) as the Queen names herself, 10 on her instructions, 11 with the letter, 12 as Tomas takes it, 13 at the reward.
- **Result:** varbit 6037 = 13, 6038 = 1, 12143 = 1, 12144 = 1; QP 1->2, Thieving +2,000 XP, 2,000 coins, a memoir page; scroll lines as recorded.
- **Checked:** chest timing tick by tick and the emptied chest, doorway both ways, Lady Shauna's line on closing the scroll, repeat talk, relog, Tomas gone from the port and present with Sophia Hughes in the castle.
- **Not checked:** the client's view of the item boxes and scroll (read through the test tools only), the "Softly." murder, declining the quest, Memoir use.

### 2026-10-25 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q090); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** fresh: fresh at the canonical Tomas start.
- **Result:** varbit 6037 = 13; varbit 6038 = 1; QP 2->3, Thieving +2,000 XP, coins +2,000, Flute, Antique lamp.
- **Checked:** repeat dialogue, relog, logout/offline, reward-flag replay after relog.
- **Not checked:** Memoir use, other branches, recovery and overlay unclaimed.
- **PRs:** [#1154](https://github.com/RSPSApp/tsps/pull/1154).
