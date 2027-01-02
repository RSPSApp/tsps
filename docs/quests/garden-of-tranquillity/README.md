---
quest: Garden of Tranquillity
key: garden_of_tranquillity
status: in-progress
tested: 2026-12-03
tester: agent
model: claude-opus-5-5
commit: 54dd0b63d
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Garden of Tranquillity

Aligned with a whole run of the quest on live, the user's RSProx recording
`GardenOfTraquility.bin` (revision 243, SHA-256 `1166a434…fab9609e`, varbit 961 `garden_quest`
0 → 60, ticks 100-8332). Ticks below are the recording's. Where the Wiki states a value it decides;
the recording decides timing, presentation and wording the Wiki leaves out. The tests are
`server/tests/garden-of-tranquillity-capture.test.cjs` (through the real packet path) and
`server/tests/garden-of-tranquillity-scenes.test.cjs` (both cutscenes); `qh728-q047.test.cjs`
walks the whole quest on a stub. Dialogue wording comes from RSPSApp/osrsreboxed-db
(capture-sources for "Garden of Tranquillity").

## Capture facts

- **Start (ticks 131-133):** "Yes." starts it: varbit 961 = 10, the List and "You've started a new
  quest". The List's Read opens interface 132; each line is struck once its plant is planted or
  statue placed (179, 6876). Destroy on the List or trolley shows each item's own note, "You can get
  another ... from Queen Ellamaria in Varrock." (1788, 1795).
- **The Wise Old Man (337-579):** the diplomacy test is interface 133; every attempt is shuffled. A
  wrong run fails (10 → 30, 438); the retake opens straight after "here goes then-" and six of seven
  right passes (464-503). The pass is a message box with the activated ring (579).
- **Palace patches:** op1 rakes (a swing a tick after arriving, a stroke every 4 ticks, 0 → 3, weeds
  and 4 XP each; a full pack rakes without weeds, 185-200); raked weeds grow back a stage each growth
  tick while empty (678, 1197, 1695); seeds on a raked patch: dibbing, then 3 ticks later the patch
  at 4 and a spam line (6010-6013); a stage each growth tick to 7 (6186, 6686, 7186). The client
  sends each patch's multiloc base id. Inspect (op2) on each of the nine is the Queen's "I want you
  to grow ... there." (5916-6177); on the empty plinths, "I want you to place a statue of ... there."
  (142, 6458). The orchid pots take compost (0 → 1, the bucket back) then seeds (1 → 4). The sapling
  goes in with `human_dig` and `digspade`, a tick later varbit 985 = 4, a spam line, the pot back
  (6061-6063).
- **The White Tree shoot (2441-2449):** Dantaera's line; on its continue `garden_cut_shoot` and the
  prune sound; 4 ticks later the message, varbit 976 = 2 and the shoot. Potting and watering are a
  spam line each (2454, 2457).
- **The ring and the roses (2624-3203):** the ring down the Edgeville well: the throw on arrival, the
  ring gone a tick later, the splash line, varbit 966 and `pool_plop` 4 ticks after. Fishing: the cast,
  the hook 4 ticks later, then a roll every 4 ticks from 3 after the hook; the player sings
  "la-de-da" at +11 and "dum-de-dum" at +19 after the hook (later lines are the Wiki's). Brother
  Althric talks once after the ring is gone (977 → 2); a rose's Take-seed is `garden_picking`, 2 ticks
  later four seeds in an item box. With the bush's seeds already held, "There doesn't seem to be any
  seeds on this rosebush." (3196, 3203).
- **Bernald's vines (3368-3632):** a cure on the vines: the treat line, `farming_plant_cure` and its
  sound; 6 ticks later the result line, the empty vial in the cure's slot, varbit 988 (2 plain, 4
  strong). The strong cure (3489-3497): hammer on essence, pestle on shards (spam), dust in the cure,
  each on the click with its sound, the result in the ingredient's slot. The gardeners' seed
  hand-overs are item boxes (Bernald 3632, Elstan 3770, Lyra 4748, Kragen 5744).
- **Lyra's and Kragen's crops:** once grown, "Perhaps I should check the onions/cabbages ..." and
  varbit 968/971 = 2 (4684, 5678). Crops planted before Lyra or Kragen asks do not count (Wiki), so
  their allotment's own varbit (969/970, 974/975) stays 0 until one is planted after the request.
- **The statues (6243-6852):** the trolley on a statue: the player steps aside, `human_pickupfloor`,
  the trolley stands where they stood, they go round and push the statue on (loaded at +13). Push,
  Pull and Big-push: `garden_statue_push` and `gt_cart_push` on the click, the trolley a tile a tick.
  Over the Lum (x 3243) or out of Falador's north gate (y 3392): "Much puffing and panting later..."
  over a fade, the player and trolley behind Varrock Palace 5 ticks later (6328-6335, 6697-6702).
  Place by the right plinth: the push, the statue up at +2, pick-up at +3, the message and the
  empty trolley gone at +4. Busy surrounds those four ticks. The first statue returns the trolley
  item. The second does not. All three public runs placed the king first. Applying the same rule
  in reverse is a local choice, and so is what cuts it short: a player who leaves (a logout, a lost
  connection, a server stop) at any of the four ticks has the statue placed. A death, a teleport or
  another scene before +2 stops it, and from +2 on it is placed.
- **The Falador guards' scene (6513-6672):** the first trolley on the statue of Saradomin plays it in
  a copy of the square; varbit 962 at +146, the trolley down at +152, the statue loaded at +159.
  Later loads are the plain sequence.
- **The finale (7831-8032):** the continue on Roald's "Lead on, peasant" starts it; it ends with the
  Queen's four lines, and the quest completes on the continue of the fourth. Roald's "Oww!!!" with
  the slap (7948) isn't in the dialogue dump.
  The [Wiki guide](https://oldschool.runescape.wiki/w/Garden_of_Tranquillity): "Don't open any interfaces
  after the end of the cutscene or walk away from the queen, otherwise you will have to fetch the king
  again." So an item used or a prompt answered once the cutscene is off (+187), with a message box of its
  own, ends the Queen's talk: the quest stays open, and talking to Roald plays the finale again. That a
  message box counts as an interface is our reading. Another talk or menu in her place, a death or a
  move away ends it too. Against the same sentence, All Settings, a bank,
  a trade window or an amount prompt over her lines leaves her talk up, as before.
  Ours: a box from before +187 does not end it. At the return she speaks over the box; one that comes
  back over a line of hers only covers it, and the line returns once the box is gone. Something else set
  off after +187 while that box still comes back ends the talk. A called-off server stop changes nothing.
  A player who dies or is moved away in the three ticks before the cutscene opens stays where that takes
  them, also when a called-off server stop ends the death early: the finale does not start, and talking to
  Roald plays it from the beginning.
  A level-up gained during the finale or Place waits until it is over (after the finale: until
  the completion scroll is closed), as live holds the quest's own Farming level-up. A diary tier
  finished then is told with them (ours).
- **After the quest:** the trellis is one tile each way between (3228,3471) and (3228,3470) (8065,
  8318). op1 on the grown White Tree picks a fruit: `picking_high`, 2 ticks later the spam line,
  `farming_pick` and the fruit (8324-8330), and the Varrock medium diary task. Eating it: "You eat
  the White Tree fruit." (8332).

## Differences from the recording

- **Recapture:** the Wiki's five minutes from loading (the transcript says two). The Wiki's words
  exist only for the statue of Saradomin.
- **Well odds:** not recorded. The 26 rolls held 19 times, dropped 6, came up once; the server uses
  1/4 drop and 1/10 catch from them until a Wiki value exists.
- **Crop reminders:** live sent them as the crops finished (32-38 minutes in, on the farming clock).
  Readiness follows actual Farming maturity at the requested patch, not a separate quest timer;
  configured growth rates therefore apply consistently.
- **Empty rosebush:** recorded with the seeds held and the ring back after permission; the server
  checks held seeds, which the recording can't tell apart from the ring rule.
- **Rosebush wording:** the Wiki transcript swaps red and pink in the Take-seed lines; the server
  names each bush's own colour, as the recording does (ticks 2719-2732).
- **Hidden loc ops** in both cutscenes: no server packet exists yet (issue #590); NPC and item ops are
  hidden.

## Findings

- **fixed** op1 on the grown White Tree went to raking (the base id's op1), so fruit couldn't be
  picked by clicking.
- **fixed** (self-review) a logout mid-planting lost the seeds or sapling; Take-seed granted Brother
  Althric's permission before his Charm talk; a Big-push across the Lum or Falador's gate faded once
  per remaining tile and pulled the player back; a trolley lost just before it was set down still
  loaded the statue; Place with a full pack, or a logout just after, lost the trolley.
- **fixed** (playthrough) Brother Althric's "Can I have some rosebush seeds, please?" with the ring
  worn played Kragen's snowdrop hand-over; live refuses and ends (2552-2553), and 977 goes to 1 on
  his "Nonsense..." (2560).
- **fixed** (playthrough) the Queen gave the trolley only from stage 40; live gave it at stage 10
  (159). Without the List her menu was "Can I have another list?" and Goodbye; live shows it with
  her three usual options (6191).
- **fixed** (playthrough) Place refused beside the east tile of the 2x1 Saradomin plinth, where live
  placed it (6848).
- **fixed** (playthrough) the gardeners' own four options (look after crops, advice, sell, that's
  all) closed the talk; they now play the gardener's Farming talk. Lyra's two orchid stacks into
  one free slot lost one; hand-overs now go to the ground when the pack is full.
- **fixed** (playthrough, osrsreboxed-db#184) Elstan's and Lyra's condition-first options showed
  their condition as the option text; the deal menus' Charm refusals went back one menu too far
  (live shows the deal menu again: 908, 1316, 1755); Lyra's "Whatever you've done..." and
  "*Yawn*..." lacked the player's line; King Roald's "Not really." sat under his first option and
  "I thought you were going." ended the wrong branch (7733-7736, 7807-7812).
- **fixed** (playthrough) the Queen's unfinished-patch lines named every unfinished patch in each
  line ("the the white rosebush, ..."); live names one per line, in a fixed order (6880-6897).
  Loading a save from before this branch reset fully grown roses; only the old picked-seeds marker
  (4) resets now.
- **fixed** (playthrough) "One suggests you learn a little patience" also played when everything was
  done; live skips it then (7689-7690). The quest scroll now has live's lines and model (8032).
  Skipping time with `agent:advance-time` now brings the crop reminders due.
- **fixed** (#8546, osrsreboxed-db#263) Lyra and Kragen lost their own options while their crop was
  due. Live opens one menu every time: the quest's question by how far the crop is, then the
  gardener's four (1451, 1770, 3765, 4744, 5740; rsprox.com 2004244 tick 3775, 2004257 ticks 369
  and 492). Elstan's reminder no longer shows beside "I have those marigolds for you."
- **fixed** (#8546) Elstan, Kragen and Bernald handed out more seeds with theirs banked or already
  planted, and Elstan, Lyra and Kragen still did after the quest. Seeds are replaced once they are
  neither carried, banked nor planted (Wiki: Elstan's and Lyra's "lost", Bernald's "inventory or bank").
  Ours: the same rule for Kragen, whose page has no condition; Elstan's seeds as the first option of the
  gardener menu; Farming's own talk for the gardeners after the quest. No recording has these talks.
- **fixed** (self-review, osrsreboxed-db#264) with a full pack, Kragen's and Bernald's replacement talks went
  into Elstan's hand-over and Alain's menu; each refuses with his own line (the Wiki's "above").

## Runs

Newest first. A rerun adds an entry; it never rewrites an older one.

### 2026-12-03 · agent · claude-opus-5-5

- **Start:** fresh account at Varrock Palace; setup aids before the start: Creature of
  Fenkenstrain completed, Farming 25, tools, seeds, teleport tabs and a games necklace; HP 40 set
  before the quest. Agility 35 set afterwards for the trellis. Tested 54dd0b63d with the stage
  gating of b7e018b60.
- **Route:** Ellamaria (0 → 10); the Wise Old Man's test failed once (→ 30) and passed on the
  retake (→ 40); Elstan, Lyra, Kragen, Dantaera and the White Tree shoot; the ring down the
  Edgeville well, Brother Althric and the rose seeds, the ring fished back; Bernald's vines with
  the plain and strong cures; every palace patch raked and planted, the pots composted, the White
  Tree planted; the king statue over the Lum and the statue of Saradomin (Falador scene) out of
  the north gate, both placed; Ellamaria (→ 50), King Roald, the finale (→ 60).
- **Result:** 2 quest points and 5,000 Farming XP once; the acorn, apple tree seed, 5 guam seeds,
  compost potion(4) and the activated ring. Stage 60 and the rewards kept over a relog and in the
  saved profile. Post-quest Ellamaria and Roald, the White Tree fruit and the trellis both ways
  work. Recovery: the List and trolley reissued after Destroy; a logout mid-haul resets the
  statue; an unplaced statue is taken back; the ring fished up with a full pack lands on the
  ground. The bugs it found are under Findings, fixed since.
- **Not checked:** the Falador scene on video (the clip started after it); the statue of
  Saradomin's recapture; the trolley with a full pack; the Quest Helper overlay; cutscene lines'
  pacing (the agent tool doesn't see them).

<!--
Copy this folder to docs/quests/<key with - for _>/ and fill it in, then run
`yarn docs:quests` to update the index. No local paths, raw logs or account passwords:
cite issues, PRs and https://rsprox.net/database captures instead.
-->


## Post-capture crop and trolley corrections

These fixes are based on the capture implementation from PR #7264, not a restoration of the
older transcript-only quest. The Falador and finale scenes, loading sequence, travel fade,
placement sequence, five-minute recapture, ring/quiz and White Tree work remain in place.
The original recording was not re-captured for this follow-up; the recorded facts above are
retained, with [the Wiki](https://oldschool.runescape.wiki/w/Garden_of_Tranquillity) defining the
requirement to grow the requested crop after agreeing to help.

Elstan/Lyra/Kragen now read detached Farming snapshots of the correct crop and farm after
agreement. Successful growth is remembered before a final manual pick clears the patch, or
before Overgrown harvests/replants it. Merely waiting, buying produce, using another farm,
or a dead crop is not proof. Elstan still needs a carried marigold. Existing accepted saves
retain their old planting timestamp as a lower bound; saves without one may need replanting.
The current transcript's Elstan condition/receive IDs are wired; one flower becomes four
seeds once, including a full pack where the consumed flower frees the reward slot.

Trolleys use the ordinary NPC walking queue for Push/Pull/Big-push, retaining per-tile
interpolation instead of disappearing between placement updates. They remain scripted,
owner-only scenery and may overlap actors while still obeying terrain collision. Duplicate
inputs cannot replace an unfinished push. A failed spawn keeps the inventory trolley and
source statue. The existing five-tick travel fade remains unchanged.

Verification: the real packet/capture tests now process trolley movement as the world does;
reminder fixtures use actual Farming patches instead of elapsed quest timers. Added crop,
harvest/relog, refusal, spawn-failure and movement regressions plus real Elstan dialogue and
Overgrown producer tests. No XP/growth multiplier, generated data or player saves are part
of this change. This is a bounded regression fix, not a new whole-quest visual acceptance run;
the other evidence gaps listed above remain.

### Old-save and crossing follow-up

Onion and cabbage saves with an already delivered crop reminder (varbit 2 or later)
retain the old growth credit even when their patch is now empty. Elstan has no such
reminder state and still needs qualifying growth and a carried marigold. This preserves
the old save contract; it does not retrospectively distinguish timer-era reminders from
successful harvests.

The travel fade starts on the tick the trolley enters the bridge/gate crossing tile,
with the backyard arrival five ticks later. The crossing step completes normally; the
remaining Big-push steps are discarded on the next task pass. Logout invalidates that
pending travel. The regression uses real World processing, including tasks before NPCs.

**Difference from the recording:** ordinary trolley steps are sent as walking updates;
the recording uses teleport updates. This follow-up restores the recorded crossing/fade
timing, not that presentation, and does not claim a new whole-quest visual playthrough.

## Accepting the quest (revision 243)

On normal world 550, [tick 626](https://rsprox.com/recordings/d2b57356b1204747934680bfd36a40b1/?from=625&to=627#t626)
shows the first menu choice and the start update together. On normal world 325, the
[choice at 518 and update at 519](https://rsprox.com/recordings/7c14bf15a5ec4c39bda004c1607d6323/?from=518&to=520#t519)
straddle a tick boundary. Both updates give the List, set stage 10, announce the start
and show the player reply. There is no added delay.

At ticks 626 and 519 live updates recent quests before recent starts and sends
the dialogue chat line before the List. Here recent starts go first and the
chat line follows the item. Live then sends quest_highlight_setup (4871, false),
an open shared difference. The reply here omits reset-background script 2379
and sends unbroken player text where live inserts a line break after "touch".

The opening conversation ends if the player dies, leaves, is moved or loses
the chatbox to another activity. A stale Yes cannot start the quest or award the
List. With a full pack the Queen refuses, and freeing a slot lets the player
try again. The transcript gives the refusal without specifying a stage. Keeping
stage 0 and withholding the start message until the List handover are inferred
safeguards, as is cancellation (no public recording of these cases used here).
Later conversations and cutscenes are unchanged.
