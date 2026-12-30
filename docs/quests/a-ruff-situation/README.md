---
quest: A Ruff Situation
key: a_ruff_situation
status: passed
tested: 2026-10-30
tester: agent
model: claude-haiku-5-5
commit: f4d1ea6cb372953c5175b0ec281ca38251c4fc38
cache: osrs-241_2026-10-20
start: fresh
travel: Talia to Gertrude's house (Varrock); stray dog route to the den and the cook scene; goblin camp; third-puppy search; outlaw camp; Baraek for the paid-fur check
---

# A Ruff Situation

Fresh route with real dog routes, three puppies and a stuffed dog crafted from declared bear fur. The 2026-10-30 run also covered Baraek's paid-fur purchase and a relog after completion.

## Findings

- **fixed** Baraek's paid-fur dialogue gave neither fur nor payment; the fix is merged and verified live (100 → 80 coins, +1 fur). [#1238](https://github.com/RSPSApp/tsps/pull/1238)
- **open (unconfirmed)** After the den route ended, the stray dog walked off her den tile while the player waited. She was reachable again, and her Interact then started the cook route. Not confirmed as a bug; check the den end state if a rerun shows her missing from the den. Since 2026-12-26 she is put back on it as each stage comes on.

## As recorded

Two recordings of the whole quest are public, both revision 243 on normal worlds by accounts that had done Gertrude's Cat:
[A](https://rsprox.com/recordings/669f0e7b69064cc08e0d278cd38744bd/?from=1971&to=3482#t1971) (2026-12-12, world 566, ticks
1971 to 3482) and [B](https://rsprox.com/recordings/888015630a794f03acbd58de3a13f651/?from=300&to=1780#t300) (2026-12-22,
world 426, ticks 300 to 1780). Where they differ it says so.
The code is `server/plugins/quests/quests/ARuffSituation.Quest.js`, with the parts named below in `server/plugins/quests/ruff/`.

**Boxes.** A shows 255 chat boxes with words and B 254, the same but for one line only A's player clicked for (A t2320); three of
them come twice, so 252 and 251 without the repeats. Each repeat is a talk the player closed and began again: by a click on the dog (A t2587
and t2589, B t925 and t927), by a walk and a click on the goblins' puppy (A t2946 and t2948, B t1266 and t1269), and by a walk and a click
on the dog (A t3259 and t3271, B t1547 and t1560). All of A's, in order, are in `server/tests/helpers/a-ruff-situation-lines.cjs`
with interface, head, animation, name and words.
`server/tests/a-ruff-situation-lines.test.cjs` plays the whole quest, those three interruptions too, and must give exactly those.
The same bark has other heads from talk to talk, so the dog's lines are looked up by talk (`barks` in the quest's data file). Talia's
introduction sets varbit 15911 as she asks for someone worldly (A t2043).

**Two lines are not the player's.** "It bigger before." and "Picklenose not lie! Dog bigger before." are Picklenose's (head 16521). The Wiki's
transcript gives them to the player and `npc-dialogues.json`, which comes from osrsreboxed-db, repeats it; the quest corrects those two
steps until it is mended there.

**Heads with no public recording.** Talia's eight lines after the quest keep the animations main had. They come from the private captures
[the pair page](../../p2p-varlamore-pair-parity.md) names, whose ticks for these lines are not known: unverified. Every other line of
a variant neither recording plays has the transcript's words and the default presentation, but a whole sentence of four words or more
that one of them also has, by the same side.

**The den.** Each thing is one box, and what it shows a second one, which sets its flag (A t2327 to t2360, B t666 to t697).

**The sniff.** "The stray dog sniffs the air..." is an ordinary box with "Click here to continue", and stage 80 comes with its Continue: A shows it at
t2971 and continues it at t2974, B shows it at t1290, continues it at t1292 and has the stage at t1293.

**The dog who follows.** Varps 447 and 448 name her from stage 55 until the goblins are gone at 70 (A t2601 to t2944), with neither 15897
nor 15898 set. While a pet is out they stay the pet's, for the client gives a pet its menu only while they name it (ours: neither
recording has a pet out). She barks at the bank every six ticks and mutters in her den every ten. The goblins go four ticks into their dark, and the
talk goes on two ticks after (A t2940 to t2946, B t1260 to t1266). Their puppy is picked up as its line is continued, and is in the pack a tick later.

**The dog's walks** (den: A t2267, B t615; Cooks' Guild: A t2393, B t732; outlaws: A t2974, B t1293). From the tick her stage
comes on she looks round every third tick. She makes her near sound twice ("Whine" to the den, "Sniff sniff" after), then
runs a leg. At each stop, a player within 3 tiles gets the near sound and she sets off three ticks later; one further off gets
"Arf arf!" once, and nothing on the next look. The last stop needs the player within 3 tiles too: the stage follows one tick
later (two at the Cooks' Guild). `server/tests/helpers/a-ruff-situation-walks.cjs` has all six walks tick by tick. On the way to
the Cooks' Guild a banker (16525) and a guard (16526) of the player's own mind her: 1, 3 and 7 ticks after her sniff at
3182,3440, and 1 and 3 after the one at 3165,3463. The guard is by the bank at stages 15 to 30 and about it from 35 to 100, as the
cache's NPCs 16491 and 16492 turn on the quest's varbit.

**Scenes.** Ticks from the first, dark one.

| Scene | Player moved | Actors | Camera | Light | First line | Recorded |
| --- | --- | --- | --- | --- | --- | --- |
| The first puppy | 2 | 2 | 3 | 5 | 6 | A t2521, B t860 |
| The outlaws | 2 | 3 | 3 | 5 | 6 | A t3104, B t1423 |
| The third puppy | 2 | 2 | 2 | 2 | 3 | A t3238, B t1525 |
| The shelter | 2 | 2 | 3 | 5 | 7 | A t3303, B t1591 |

Busy begins at dark and ends as the player is let go. A death, teleport, forced move, another chat or a window ends the scene and lets go of the player (ours: no public
recording leaves one); the dog at its place starts it again. "Bark bark." and "Woof woof!" in the first scene are the only two boxes of the recordings without "Click here to continue"
(A t2533 and t2544, B t872 and t882); every other box waits for its Continue.

A puppy is in the pack two ticks after its line closes; it is dark two ticks later and the real map comes two after that.
From the third puppy the player is put at 3136,3475 (A t3257, B t1544) and takes a step north to 3136,3476 with "Is that all of them?" (A t3259, B t1547).

**Where the recordings differ: the light.** After the real map the light, and the line with it, comes two ticks on in A and three in B:

| After | Real map | Client has built it | Light |
| --- | --- | --- | --- |
| the first puppy | A t2585, B t922 | A t2587, B t924 | A t2587, B t925 |
| the third puppy | A t3257, B t1544 | A t3259, B t1546 | A t3259, B t1547 |
| the last word | A t3475, B t1759 | A t3477, B t1761 | A t3477, B t1762 |

So a puppy's next line is six ticks after it is in the pack in A and seven in B. Both clients report their map at +2. The reason for the extra tick in B is unknown. The server keeps a fixed +2 fallback and reads no map completion event.

**Scene transitions still missing.** At A2523/B862 the server omits five zero-valued camera-shake channels, the player headbar removal and the player sequence reset. The headbar removal and sequence reset also differ on return at A2585/B922.
At A3107/3240 and B1426/1527 the server omits five zero-valued camera-shake channels, player headbar removals and sequence resets. The headbar removal and sequence reset also differ on return at A3257/B1544.
At shelter entry (A3305/B1593) the same five shake resets, headbar removal and sequence reset are missing. Headbar removal and sequence reset also differ at A3475/B1759. The server clears busy when it opens the scroll. B keeps it through the scroll until B1769.

On an uninterrupted run after Chase's last line the client has the quest done at once, and the reward and scroll come two ticks after the light: six ticks after the
line in A (t3473 to t3479), seven in B (t1757 to t1764). Live takes the quest off the list of recent quests in progress with that
first varbit (A t3473, B t1757); here `Recent.QuestRuntime` sees the saved stage, which changes with the reward.

**The fight** (A t3164, B t1483). The first outlaw comes for the player. The dog takes on the second, who stays put until the
player attacks him. She barks every six ticks and bites two ticks later. Five of seven bites drew four distinct replies.
"Come on, I don't want to attack a dog." followed zeros at A3172 and A3178, "Can I get a hand over here?" followed 1 at A3184,
"Why did I give up my firemaking apprenticeship for this!" followed 1 at B1491 and "Leave me alone!" followed 0 at B1497.

After the first outlaw's lethal hit (A3188/B1502), the second parried with 388 without speaking. At A3190 index 50760
took 0 (hit 13, fill 30). At B1503 index 45185 took 2 (hit 17, fill 27). The player clicked at A3193/B1504.
HUD 1682 showed 20/20 at A3193 and 19/20 at B1505. The server infers silence once the first outlaw falls and restores
one point two ticks after a bite, then any remaining point at the next bark if still unengaged. Other damage cancels recovery.
Uniform draws from 0, 1 and 2 and from the six Wiki pleas are assumptions. The camp radius of 15 tiles is a server choice.
A kill counts for the owner even without a credited attacker. After death or departure the camp dog can resume the rescue.
A saved character outside the staging tiles stays where they logged out.

**The shelter.** Talia, Chase and Sky wander for everyone. At 120 the player sees Blaze, Vinny and Rumi and Chase offers Adopt.
The adoption conversation checks its owner. A tick after the final reply the player must still be beside Chase with no other window open.

**Remaining differences.**
The earlier smoke route credits both kills directly. The complete replay sets both outlaws to zero HP without damage credit.
The goblin waiting spot (15898), waiting puppies at 45 and 100, the Varrock limit, ordinary bank dog 16494 and cat equipment dialogue remain open.
The generated dialogue inherits the spelling “apprencticeship”. Both data corrections belong in osrsreboxed-db.

The first scene and shelter each face west on entry and return (A2523/2585/3305/3475 and B862/922/1593/1759). The player faces west on outlaw entry (A3106/B1425), north at combat (A3164/B1483) and west on rescue return (A3257/B1544).
Login only resumes on scene staging or route tiles. Elsewhere the player returns to the dog or shelter independently.

**The outlaws.** Both have 20 Hitpoints, attack with 390 and parry with 388; hit 3533, attack 2500, death 3532. `monsters-complete.json` gives
16528 13 Hitpoints and neither animation; its home is osrsreboxed-db (live: 20, A t3193, B t1505). Until it is mended there the quest sets
these on its own two outlaws and on no other NPC: for a maintainer to replace.

**Ours, with no public recording:**

- Scoped dialogue checks movement and replacement windows before continuing. Pet release and the later purchase questions have separate handlers.
- The craft choice checks the grain and fur objects in their clicked slots. The stuffed dog consumes those slots immediately.
  Grain only triggers the pouch menu. Shared Leather Crafting takes four furs by id two ticks later and can spend different copies.
  Moving the same object away and back between checks is invisible.
- The words of every refusal, reminder and talk the two runs did not have are the Wiki's.
- A dismissed dog waits in her den with varbit 15897 set: the name (`dogq_stray_follower`) and the cache's NPC 16503 suggest it.
- At stage 66 the goblins resume after the gift. Before the fourth tick of the fade, interruption leaves the gift resumable. Once the goblins have left, the puppy is available.
  A replacement fade retains its own mount. The delayed pickup checks the talk again before granting the puppy.
- How often she barks for a player who stays away: every 12 ticks.
- A full pack: the puppy stays, and the scene plays again.
- At exactly stage 100, clicking the dog advances the save to 105. Normal rescue sets both stages together.
- Picking up a real pet while the dog follows leaves varps 447 and 448 at -1 until the next stage change. The dog remains clickable.
- A last scene cut short after the last line: the reward at once, and the scroll when nothing else is open.

**Not sent:** clientscripts 5931 and 4871.
Nor 917, which comes with the scroll (A t3479, B t1764).
The scenes play on the real map's tiles, in an area of the player's own, where live plays them in a copy of the map.

## Runs

### 2026-10-30 · agent · claude-haiku-5-5

- **Source:** full start-to-finish run from `upstream/main` `f4d1ea6cb`, after the 2026-10-25 pass. The quest's own file had not changed since that pass; this run was made because shared transcript and chatbox code changed on 2026-10-30.
- **Start:** fresh (varbit 15889 = 0, varp 5742 = 0, empty inventory).
- **Setup declared:** coins (100), grain, needle, thread and bear fur for the stuffed dog. Bear fur was supplied rather than taken from a grizzly drop.
- **Stages:** 0 → 5 (Talia) → 10 (Gertrude's "Gertrude.") → 15 (Gertrude's lost dogs) → 20 (dog leads) → 25 (den) → 30–35 (three den inspections) → 40 (cook scene) → 50 (first puppy) → 55 → 60 (goblin plan) → 65 (stuffed dog) → 75 (goblin trade, second puppy) → 80 (third search) → 85 (outlaw scene) → 90 (both outlaws killed) → 95 (rescue) → 120 (shelter handover).
- **Result:** varbit 15889 = 120; quest points varp 101 = 1; Crafting +1,000 XP (13,034,431 → 13,035,431).
- **Checked:** repeat dialogue with Talia before and after the relog; relog kept stage 120, quest points, Crafting XP and inventory; Baraek paid-fur purchase (100 → 80 coins, +1 fur, no quest-state change).
- **Not checked:** the grizzly bear fur drop itself; logout/offline after completion; Full recovery and overlay; the quest-points baseline (not recorded before start, account was fresh).
- **PRs:** [#1091](https://github.com/RSPSApp/tsps/pull/1091), [#1238](https://github.com/RSPSApp/tsps/pull/1238).

### 2026-10-25 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q099); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** fresh.
- **Result:** varbit 15889 = 120; QP +1, Crafting +1,000 XP.
- **Checked:** repeat dialogue (Talia), relog, logout/offline, paid-fur purchase branch.
- **Not checked:** Combat aid after real encounters; Full recovery and overlay unchecked.
- **PRs:** [#1091](https://github.com/RSPSApp/tsps/pull/1091), [#1238](https://github.com/RSPSApp/tsps/pull/1238).
