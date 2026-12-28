---
quest: Witch's House
key: witchs_house
status: passed-with-issues
tested: 2026-10-30
tester: agent
model: claude-haiku-5-5
commit: f4d1ea6cb
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Witch's House

A fresh playthrough from the Boy north of Taverley to quest complete passed: every stage (1 → 7) was reached, the rewards match the quest data, and the repeat talk and relog were checked. Open items are listed below.

## Recordings

Public recordings, all on normal worlds, named by their first eight characters below:

| Recording (rsprox.com) | Revision, world | The quest |
| --- | --- | --- |
| [bbe608fb79bc4b9f86aa8fd4676cd7f4](https://rsprox.com/recordings/bbe608fb79bc4b9f86aa8fd4676cd7f4/?from=306&to=506#t306) | 243, 506 | the whole quest, t306-975 |
| [ef3ac9a6ee9245f6afdce40dcc6918ac](https://rsprox.com/recordings/ef3ac9a6ee9245f6afdce40dcc6918ac/?from=278&to=478#t278) | 243, 388 | the whole quest, t278-927 |
| [b02447e64d874180a1f24c071b9dc04f](https://rsprox.com/recordings/b02447e64d874180a1f24c071b9dc04f/?from=5567&to=5767#t5567) | 242, 309 | t5567-6046: the start to a catch with the ball |
| [cc7613ae157e49439c48f565a249da63](https://rsprox.com/recordings/cc7613ae157e49439c48f565a249da63/?from=18019&to=18219#t18019) | 242, 439 | t18019-18606: the same |
| [4dfe341f46a8418e9538f71cb8ec6564](https://rsprox.com/recordings/4dfe341f46a8418e9538f71cb8ec6564/?from=441&to=641#t441) | 242, 317 | t441-1084: the same, with two catches |
| [b1bf9de76c2a4a679dc6cdd82a1ae867](https://rsprox.com/recordings/b1bf9de76c2a4a679dc6cdd82a1ae867/?from=718&to=918#t718) | 241, 394 | t718-1010: the start to the magnet |
| [bf3f07c44f3d4c619a55ff8593ae3984](https://rsprox.com/recordings/bf3f07c44f3d4c619a55ff8593ae3984/?from=17258&to=17458#t17258) | 242, 601 | t17258-17438: the start to the back door |

[rsprox.net 3246](https://rsprox.net/download/3246) (public, revision 233, world 367) is after the quest: the Boy's words then (t347), the potted plant with the key held (t679-682), the gate in Void knight gloves (t2312, t2497) and its shock without (t2504-2505), the basement boxes, the shut cupboard with the magnet held (t3158-3159) and the garden's back door (t5480).

## Findings

Newest first. One line each, linked to its issue or PR when there is one.

- **fixed** (2026-12-25, against the recordings above) The start's message, the chat heads, the message boxes, what ends a chatbox of the quest, the pot, the cupboard, dropped cheese and its sounds, the fountain before the diary, the gate's gloves and shock, the change from form to form, the end of the fight, second balls, the catch and the reward scroll. The numbers are in the comments of `WitchsHouse.Quest.js` and in `witchs-house-capture.test.cjs`.
- **open** (our choices, not recorded) What ends a chatbox of the quest; the ball and the shed key lost however a catch ends (a teleport, a death, a forced move or a logout as well as her own teleport), and no catch of a player whom one of those already has; no next form for a player who leaves the shed, dies or is in a forced move on the killing tick; a ball, magnet or shed key in the bank, a grave or Death's Office counted as had; the kill of a player who leaves while the wolf's body lies there; cheese dropped in the mouse's room anywhere but on 2903,3466.
- **open** The mouse leaves after a while (Wiki); no public recording has it, so ours stays until the magnet, another cheese or a logout.
- **fixed** (2026-12-28) The Diary comes back 22 ticks after it is taken and the ball after 92, in `ground-items.json`; it was 30 and 100. Recorded: 21 and 22 for the Diary, 83 to 94 for the ball.
- **closed** Nora patrols and catches players in the garden (#1763). The row was first read from rsprox 2963, 3246 and 3249; the public recordings above have four catches. A simulated route around the hedges reaches the fountain from any point of her patrol, walking or running.
- **closed** After completion the front door (2861) refused everyone. As the Wiki says, the house now opens again once Grim Tales is started, for a player with the door key, and the garden stays closed: rsprox 3246 (both quests done) has "This door is locked." without the key (tick 954), the way in with it (tick 1039) and "You have already returned the boy's ball." at the back door (tick 5480). The refusal before Grim Tales starts keeps "It would be rude to break into this house."; live's line there is not recorded.
- **open** Not checked by this run: the Boy's below-level-10 combat variant, the other shapeshifter death paths, the cupboard/box full-inventory paths, and reading the diary before the mouse step.
- **gone** (other code) `PlayerBots.plugin.js` failed to load in a fresh worktree (`Cannot find module 'standardwebhooks'`); the plugin has since been removed. Not quest code.
- **open** (travel_to / walk_to) `walk_to` stops at a closed door on the route (returns `stuck`); `travel_to` opens the same door. Recorded so the difference is known, not treated as a quest bug.

## Runs

Newest first. A rerun adds an entry; it never rewrites an older one.

### 2026-10-30 · agent · claude-haiku-5-5

- **Start:** fresh account Tester (all skills 99, empty inventory, quest varp 226 = 0, quest points varp 101 = 0, Hitpoints XP 13,034,431). Placed beside the Boy at 2928,3454 with `::tele` before the baseline, the only teleport used. Declared setup: 1 Cheese (item 1985) for the mouse hole.
- **Route:** Boy (start, stage 1) → potted plant 2867 Look-under for the Door key → front door 2861 → basement ladder 24718 → east-room boxes 24692 for Leather gloves (first search) → electric gate 2866 → cupboard 2868 for the Magnet (stage 2) → cheese on mouse hole 2870 → Magnet on the Mouse (stage 3, back door unlocked) → diary 2408 taken and read (stage 5) → fountain 2864 Check for the shed key (2411) → shed door 2863 → four shapeshifter forms (stage 6) → ball 2407 from the shed spawn → Boy hand-in (stage 7).
- **Result:** varp 226 = 7; quest points 4 (varp 101); Hitpoints XP 13,040,947 (+6,516). The quest grants 6,325; the extra 191 is ordinary Hitpoints XP from damage dealt in the fight (1.33 per damage, `CombatFactory.ts`; the four forms had 21+31+41+51 = 144 HP). The inventory is cleared on completion; repeat talk to the Boy gives "Thank you for getting my ball back!".
- **Relog:** logged out and back in; varp 226 = 7, quest points 4, Hitpoints XP unchanged, and the Boy's post-quest line persists.
- **Not checked:** an alternate route, the combat-level-10 start variant, recovery paths (mid-fight relog, full inventory at each search), and the live-OSRS behaviour of the open items above.
