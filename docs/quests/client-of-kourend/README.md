---
quest: Client of Kourend
key: client_of_kourend
status: passed
tested: 2026-10-23
tester: agent
model:
commit:
cache: osrs-241_2026-10-20
start: checkpoint
travel:
---

# Client of Kourend

All five houses, the Munty door, orb collection and Dark Altar were played naturally and Veos completed the quest. Rewards were paid once and held through relog.

## Findings

- **fixed** The Munty door needed a cache-pair fix before the natural route could pass it.
- **open** Destroyed unused-lamp recovery remains under investigation.
- **fixed** Chat heads: 121 lines of the quest's page carry the animation live sends with each, as seven public rsprox.com recordings on normal worlds show them: 5c8ae8c829da478b939bae20312d2231, 80acaac968e048b783354933a3e92d69 (revision 242), 68af9cfd89fc42c7ba5ec91a8eedd215, 362027ef58c84ec5be3910eb33fc1a60 (241), a6d139491b9347aba9bc1bfa4d65f92c, fdc9b203a59649b395a57324299c9322 and 580bbfa57c3c4f9ab8a3d97b3b2c87d4 (243). None disagrees. The heads go by speaker and words, so a recorded line repeated in a talk none of them shows gets its recorded head there too: inferred. That includes the player's "Goodbye.", recorded as Veos's arrival talk ends (a6d139491b9347aba9bc1bfa4d65f92c t375), and "Can you take me somewhere?", "Where would you like to go?" and "As you wish.", recorded with Veos in Port Sarim (362027ef58c84ec5be3910eb33fc1a60 t696, t697, t704). Five of the lines are worded a little differently in the dump and have the head live sends at the same place: "As a matter of fact, [player name], I do...", "What is there to do in Lovakenj?", Regath's "Our library is something to behold..." and "Through its power...", and Veos's "Yes, I heard it too...". Lines none of them shows keep the default head.

## Revision 242 capture parity (#5157)

From the user's whole-quest rsprox captures: local 1001998 and 1002104 (revision 242.1) and
1001445 (revision 241, with X Marks the Spot before it). Ticks are 1001998's unless noted.

- **veos_progress (varbit 5619):** 1 at the start (348), 2 with the fifth owner's notes (1320), 3
  with "Well, I don't necessarily believe I have much of a choice!" (1498), 4 and the orb with "My
  client requires... another simple task." (1509), 5 at the shatter (1795), 6 with Veos's "ARGH!"
  (2093), 7 at completion (2127; the quest dbrow's `endstate`), 8 and 9 as each antique lamp is
  used (2140, 2150). The saved stages stay 1-5; 3 is the saved `client-of-kourend:task-offered`
  on stage 2, 6 is `client-of-kourend:veos-possessed` on stage 4 and the lamps are
  `client-of-kourend:lamps-used`.
- **Boxes** (the Wiki's `pic`/`pic2` agree): the scroll handed over in an objectbox with the
  scroll (348); the quill, every city's notes, the quill burning and "Veos removes the items..."
  in objectbox_double with scroll and quill (401, 477, 1304, 1468); the fifth city's whisper in a
  messagebox and also in chat with `<br>'Return to Veos...'` (1320); the orb refusal in an
  objectbox with the orb (1001445 tick 5054).
- **Store owners:** after the city's first answer the city's two-question menu shows again
  (Leenz 451-468, Horace 632-646, Jennifer 850-865, Munty 1058-1071, Regath 1259-1289), so the
  page's `{{tact|previous}}` there plays as the dump's `same` jump, both questions again (osrsreboxed-db capture
  source).
- **fixed** Once all five store owners have been asked, they give their ordinary talk again, without "Can I ask you about ...?". Horace's menu in the public rsprox.com recording 68af9cfd89fc42c7ba5ec91a8eedd215 (revision 241, normal world), progress 2, is "Who are you?", "Okay, let's trade." and "No, I'm fine." (tick 4871); no other recording talks to an owner already asked. Inferred: the same for the other four, and until the quest is done. Horace greets with live's chat head 555 (tick 4870), in every talk that opens with that line; the other four keep the head live greets with in the quest's talk (Leenz 568, Jennifer 567, Munty 554, Regath 555) until the quest is done, inferred for their ordinary talk. Open: whether an owner already asked keeps the question while others are left is not recorded.
- **Quill burning (1304):** the player's animation 4341 (urn_search_bit) and overhead "ARGH!" come
  with the box.
- **Orb (1793-1795):** Activate plays 2721 (wanted_crystal_ball_scan), spotanim 454 at height 92 and
  sound 1900; two ticks later the orb shatters into broken glass 1469 in an objectbox, with the
  player's overhead "Argh!", sound 2127 and the whisper in chat (1002104: 3991/3993). The whisper's
  box follows with the quote in `<col=000080>` (1001445 tick 5269).
- **fixed** The mysterious orb works seven tiles from the Dark Altar's tile (1715,3882), not six, and a player who stepped the tick before holds it up a tick after the click. The public rsprox.com recording 68af9cfd89fc42c7ba5ec91a8eedd215 (revision 241, normal world) has both: it runs onto 1708,3882 at tick 5263, clicks at 5264, the scan comes at 5265 and the orb shatters at 5267. The other five stood still for two ticks or more and scan on the click's tick: 5c8ae8c829da478b939bae20312d2231 (1793), 80acaac968e048b783354933a3e92d69 (3991), a6d139491b9347aba9bc1bfa4d65f92c (1662), fdc9b203a59649b395a57324299c9322 (1651) and 580bbfa57c3c4f9ab8a3d97b3b2c87d4 (16923). Ours: a second click before the shatter does nothing, and leaving, dying or teleporting in that time shatters nothing. Open: seven is the furthest use recorded, not live's limit (the nearest refusal recorded, at 1658,3810 on tick 5188, is 72 tiles away); live keeps `busy` until the shatter's chat closes, ours ends it at the shatter.
- **Possession (2093-2121):** Veos's "ARGH!" plays 4341 on Veos for this player only
  (npc_anim_specific); the next line plays spotanim 560 and 3170 on him. "Veos' Client" speaks
  with veos_controlled's head (2850) in `<col=000080>`, re-opened on each wrapped line.
- **fixed** A talk with Veos about his client that is cut short goes on where live picks it up, as the public rsprox.com recording 68af9cfd89fc42c7ba5ec91a8eedd215 (revision 241, normal world) shows; the other five never close these talks. After "Well, I don't necessarily believe I have much of a choice!" (progress 3 at tick 4997, closed at 4999) it goes from "Let's talk about your client..." (5007) to "What should I do now?" (5008) and the orb (5010). After Veos's "ARGH!" (6 at tick 5391, closed at 5394) it goes from the same option (5403) to "Veos, this isn't funny anymore..." (5405), without a second shock on Veos, and the journal has its own text (5394). Inferred: a talk closed later than those lines goes on from the same ones, and both are kept over a logout. Open: live clears `busy` as these talks close; ours never sets it for a talk.
- **Rewards (2127):** the scroll lists "1 Quest Point", "2 Antique Lamps", "Kourend Castle
  Teleport", "Kharedst's Memoirs" with the quill as its model. A lamp ends in a messagebox
  "<col=0000ff>Your wish has been granted!</col><br>You have been awarded 500 Slayer experience!".
- **fixed** The completion scroll shows the quill at zoom 400 and place 78,128 and plays jingle 152 ("quest complete 1"), as all six public rsprox.com recordings do (normal worlds): 68af9cfd89fc42c7ba5ec91a8eedd215 tick 5423, 5c8ae8c829da478b939bae20312d2231 tick 2127, 80acaac968e048b783354933a3e92d69 tick 4257, a6d139491b9347aba9bc1bfa4d65f92c tick 1818, fdc9b203a59649b395a57324299c9322 tick 1902 and 580bbfa57c3c4f9ab8a3d97b3b2c87d4 tick 17271. Open: live's quest rating prompt (interface 983) opens on the scroll's tick in the last three, and later in 5c8ae8c8 (2131) and 80acaac9 (4271); ours is not sent.
- **Journal:** live's text for every state, from 1001445 (ticks 3798-5478).
- **Port Sarim Veos (12148):** 1/3 before a trip to Kourend, 2/4 after (veos_visible_travel*,
  with the Port Piscarilius and Land's End options). 1001445 logs in visited with 4 and has 2 after
  X Marks the Spot; 1001998 and 1002104 log in with 2.

Recorded differences kept as the Wiki has them: Veos's first menu reads "Could you give me some
advice on Kourend?" (live "Could you tell me more about Kourend?"), his answer "I do..." (live
"I do."), Munty's "What is there to do in Lovakenj?" (live "Lovakengj"), and live's fifth Veos
option "Nothing, thanks." is not on the page.

## Veos travel regression (#2095)

The quest's shared travel option was empty because the NPC transcript has different Port Sarim and Piscarilius versions with the same label. The source exporter now uses validated page/variant/option anchors to the original Piscarilius conversation, and resolves its differently labelled Land's End and Stay references against the original Sarim replies. No dialogue text is authored in TSPS or copied into a source override. Only the Veos and Client of Kourend records change in the regenerated import.

Source fix: [osrsreboxed-db PR #36](https://github.com/RSPSApp/osrsreboxed-db/pull/36), stacked on #35 and #34, whose output is already imported. Two offline exports match across all 3,378 generated/audit files. The imported aggregate SHA256 is `0003e24294d701da272569a4edfb2f4ba599fc42fed94f5ede173073062a894e`; the dialogue index is unchanged.

Ordinary quest travel hands the chosen route to Ferries' existing voyage and marks Kourend visited only after an accepted handoff. Ferries owns Veos's membership refusal even with Quests disabled. Offline native tests cover both ports at every durable stage 0–5, Land's End, Stay, the free-world refusal, no fare, preserved quest progress and a rejected handoff. Cache variants 8630/10724 offer Talk-to, Port Piscarilius and Land's End; the Port Sarim return is tested through Talk-to's menu, without inventing a direct cache action. These checks start no gameplay server; no new live playthrough was performed.

## Runs

### 2026-10-23 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q010); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: linked fresh stage-0 route continued across a server restart.
- **Result:** durable stage 5; varbit 5619 = 9, varp 1566 = 4041; QP 1->2, memoirs x1, two lamps; orb consumed.
- **Checked:** repeat (Veos lost-reward option), relog, logout/offline.
- **Not checked:** Destroyed unused-lamp recovery, other recovery and overlay unchecked; A hung driver was replaced reusing the same actor (no reset).
- **PRs:** [#1101](https://github.com/RSPSApp/tsps/pull/1101).
