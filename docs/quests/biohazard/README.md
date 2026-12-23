---
quest: Biohazard
key: biohazard
status: in-progress
tested:
tester: agent
model:
commit:
cache: osrs-242_2026-11-03
start:
travel:
---

# Biohazard

Native attempt stopped at stage 1 and logged out; no completion.

## Live capture (revision 242)

A complete run, start to finish, recorded with RSProx: `20261110T121228-5ab63b4` (revision 242.1,
world 360, SHA-256 `1c5b796f8939229ce34dbde7e604c35dee7ae412b0177a7c3733800dbd28f3df`). Ticks
below are that recording's. `Biohazard.Quest.js` follows it:

- **Start.** Stage 1, with "You've started a new quest", on Elena's "My father's friend Jerico is in
  communication with West Ardougne." (six public rsprox.com recordings, 3dbbd0ed t300), two lines after "Yes.".
- **Stages.** 1 → 2 on Jerico's "I have arranged for two of them to aid you with a rope ladder." (3dbbd0ed t395,
  a8eb6d76 t543), 10 → 12 with the box "The chemist gives you some touch paper." (3dbbd0ed t1163), 14 → 15 on Elena's
  "Yes. King Lathas of East Ardougne." (a8eb6d76 t1861); a player who leaves sooner has the talk again.
  The chemist's second touch paper "falls to ground with full inventory" (the Wiki's transcript).
- **After Omart.** Once he has named Jerico's pigeons (still stage 2; biohazard_met_omart 9104, 74938f9a t18983), both speak of the distraction: the Wiki's
  "Talking to Omart again" and "Talking to Jerico after talking to Omart".
- **Own pages.** Outside their part Jerico, Omart, Nurse Sarah, the mourners and the chemist have only their own Wiki
  pages, and the couriers take and return vials only until Guidor has had them. Ours: Jerico's part ends as Elena has the
  distillator. Omart keeps "too risky to use the ladder again" after the quest, until Song of the Elves (Transcript:Omart:
  "Before Plague City and after SotE"; Kilron's page: "After the quest, you cannot use Omart's ladder").
- **Boxes.** Every Wiki `{{tbox}}` line is a message box (229) or, with the Wiki's picture, an
  item box (193, or 11 for Elena's sample and broline); its `{{mes}}` lines are chat ("The pigeons
  don't want to leave.", the gas mask/gown/trapdoor refusals, the empty cupboard and crate).
- **Cupboards** (Jerico 2056/2057, Nurse Sarah 2062/2063). Open: "You open the cupboard.", then
  human_openchest (536) and cupboard_open (58) once the arrive delay is over, the open loc the tick after: at once for
  a player already standing there (public recordings 3dbbd0ed t412-413, a8eb6d76 t559-560), a tick later after a walk
  (74-76, 385-387; 3dbbd0ed t689-691). Close (op 2, "Close"): message, human_closechest (535) and the sound at once, the shut
  loc a tick later (88-89, 411-412); Jerico's sound is 58, Nurse Sarah's door_close (60). Jerico's
  Search: the bird feed box, then the feed arrives with "Mmm, bird feed!" (79-80); already held, "I
  don't need any more bird feed." (84-85).
- **Watchtower** (37328 → 35947 at stage 2, its only op "Investigate"): Investigate with the feed
  throws it, with the cage on the ground (178-181). Stage 2 → 3.
- **Pigeon cage** Open beside the watchtower (204-212): stage 3 → 4, 424 → 425, three
  biopigeon_launch (72) projectiles from the player's tile to 2560,3304 / 2561,3305 / 2559,3303
  (start 5/15/25, end 126/146/106, slope 20, progress 10, heights 64 → 500/480/520 in wire units),
  the box five ticks without a continue, then again with one. No mourner animation is sent.
- **Rope ladder** (Omart 248-264, Kilron 646-657): the throw box at T (no continue), the ladder
  (2065) replaces both Wall locs (2066, rotations 1 and 3 at 2558/2557,3267) at T+1, the player
  faces the near ladder tile at T+2, the climb box (no continue) and human_reachforladder (828) at
  T+3, the landing at T+4 (2556,3267 west, 2559,3267 east; Omart's first crossing moves stage
  4 → 5 here), the walls back with the drop box at T+6, when the helper turns north. Omart's first
  crossing continues with Kilron's welcome.
  A player who teleports, dies or logs out during it stays on their side with no stage change, and the walls come
  back all the same.
- **Gas mask** in West Ardougne: Remove and swapping in another helmet are refused with "You
  should leave your gas mask on while you're in West Ardougne." (270, 275).
- **Yard fence** (2068 at 2541,3331): "You squeeze through the fence.", regicide_tightfit (1237)
  and a 76-cycle exact move to the other tile (304, 331).
- **Cauldron** (37327 → 35945 at stage 5, op "Inspect"): with the rotten apple, the apple box and
  the player's line, stage 5 → 6 (318-324).
- **HQ front door** (2036 at 2551,3320) is the mourner behind it: after the stew "Back away
  citizen. Several mourners are ill..." (468); in the medical gown "A doctor?..." and the door
  opens after "Head on in" (480-483); later, in the gown, it just opens (593).
- **Sickest mourner, his talk.** Attacking him needs no talk (a8eb6d76 t941, 3dbbd0ed t771). Talked to, he asks for a
  doctor and attacks on each answer (the Wiki; no public recording talks to him). The dialogue index has no entry for
  9008, so the quest starts his talk itself.
- **Sickest mourner** (9008): the key goes straight into the backpack with its item box (543).
  The upstairs gate with the key: "You use the key to open the gate." as it opens going in (557), and
  "The gate is locked. You need a key." in the chat as that box is continued (public recordings 3dbbd0ed t822-825,
  a8eb6d76 t972-976);
  nothing coming out (580); without it "The gate is locked. You need a key." (552).
  Ours: killed by a ring of recoil or Vengeance alone, which gives nobody the kill, he still gives the key to the player he
  was fighting (Wiki, Biohazard: "Rings of recoil work against the mourner, after talking to him he will attack you
  and the key will still drop.").
- **Distillator crate** (2064): item box, stage 6 → 7 (574).
- **Elena**: before the crossing "Hello friend. Any luck finding my distillator?" (29); with the
  distillator she takes it as she hands out the sample and vials, stage 7 → 10 (723); they land as liquid
  honey, ethenea, sulphuric broline and the sample, the first in the distillator's slot (3dbbd0ed t1011).
- **Spare copies** (the Wiki's item pages): throwing the feed takes every copy (the bank's too, which the Wiki does not name), and the cupboard then gives no more
  (ours: "I don't need any more bird feed."); Elena takes every distillator, Guidor every sample and touch paper and King
  Lathas every cage key, carried and banked; Guidor takes the vials carried; a vial given to the courier who brings it
  takes the copies in the bank.
- **Chancy's cut** for a vial he sold lands at the player's feet when it does not fit (the Wiki's transcript).
- **Throw** on the feed itself is the same throw beside the watchtower, and "I probably shouldn't waste it by throwing it
  here." anywhere else (the Wiki's transcript).
- **South-east Varrock**: the guard searches at the gate (2050/2051 at 3264,3405-3406) and the gate
  opens after "You may now pass." (944-959).
- **Elena's front door** (2054 → 2055 at 2592,3339) lets the player through and shuts two ticks later (3dbbd0ed
  t1744-1746, t1795-1797).
- **Guidor's door** (2032): without the priest gown Julie asks for a priest and
  biohazard_met_julie (9105) is set (1064-1071); in the gown it opens without a word (1077), lets
  the player through and shuts two ticks later (3dbbd0ed t1451-1453). Ours: on the way out it opens for everyone.
- **Guidor** takes the sample, the vials and the touch paper, and the stage moves 12 → 14, as he says "This result can
  only mean one thing..." (3dbbd0ed t1521, a8eb6d76 t1705). Ours: one of them gone since he looked for them ends the talk
  there.
- **Elena afterwards** asks about the king once; from then on she wishes she knew more (the Wiki's "again" talk).
- **Completion** (1241): the cage key leaves the backpack. The scroll shows the distillator (zoom 400, at 71,128) with
  jingle 152 and "3 Quest Points", "1,250 Thieving XP", "Full West Ardougne Access", "Combat Training Camp Access"
  (public recording a8eb6d76 t2035); "Do you need anything else adventurer?" opens as it is closed (t2037, and 3dbbd0ed
  t1955-1957). Ours: a player who left, died or began a teleport first is not asked.

- **Chat heads.** Every line the public recordings show has its recorded head (`server/plugins/quests/data/biohazard-chatheads.json`,
  by speaker and words; the talks and their ticks are in `biohazard-chat-heads.test.cjs`); the others keep the mood default.
  Julie, Varrock's guard and Hops after the quest are from rsprox.net 3220 (t78-80, t180-188) and 3218 (t3784, t6621), revision 232; Julie's
  request at Guidor's door counts then too (biohazard_met_julie, 3220 t187).
  The mourner behind the headquarters' door is 9009 (live 9231, 3dbbd0ed t731-738, a8eb6d76 t896-905). The same ticks
  also send the busy varbit (12393), the recent-quests varps (6230 on), scripts 5931 and 4871, varp 456 and songs, which
  this quest does not.

Not captured, kept as the plugin's own ("Ours" in the source): Investigate without feed, the
squeeze before the crossing, the way out of south-east Varrock with a vial, Elena at stages 2-4,
West Ardougne's bounds for the gas mask, a full backpack at the first hand-out. Kilron's
"Do you know where to find the Mourner Headquarters?" option was not offered at stage 7 (631-648);
the Wiki lists it unconditionally, so it stays.

## Findings

- **fixed** Mourners inside the headquarters, outside while wearing the medical gown, and the sickest mourner upstairs (9008) used the wrong transcripts; the sickest mourner's attack actions start the fight. The back door (2036 at 2551, 3328) stays locked from both sides with its transcript, and the trapdoor (8783 at 2542, 3327) is refused only during Biohazard, so Mourning's End Part I keeps it. Ardougne castle's main staircase (15645/15648 at 2571, 3295) arrives on walkable landings both ways. [Quick guide](https://oldschool.runescape.wiki/w/Biohazard/Quick_guide). Fixed in #3796.
- **fixed** Issue #3251: the pigeon distraction, the rope ladder crossings and the fence squeeze, aligned with the capture above along with the rest of the quest's scenes.
- **fixed** A courier who disposed of the wrong vial can be given a replacement.
- **fixed** Guidor moves the stage only as he gives his result.

## Runs

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q007); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Result:** stage 1 (varp 68).
- **Not checked:** No reward/QP/XP proof; Later source fixes do not validate the old run.
- **PRs:** [#1098](https://github.com/RSPSApp/tsps/pull/1098).
