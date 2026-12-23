---
quest: Gertrude's Cat
key: gertrudes_cat
status: passed-with-issues
tested: 2026-11-24
tester: agent
model: claude-opus-5-5
commit:
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Gertrude's Cat

Rebuilt from a revision 242 capture of a whole run (the user's own recording, varp 180 0 → 6,
ticks 40-1197; cited below as "the capture") and rsprox.net recording 3222 (revision 232, after the
quest). The Wiki decides where it states a value; the capture decides timing, presentation and
wording the Wiki leaves out.

## What the capture shows

- **Start (ticks 40-65):** varp 180 becomes 1 and "You've started a new quest" is sent as the
  player's "Well, I suppose I could." is continued, before Gertrude's thanks.
- **The boys (ticks 148-290, 765-782):** the talk is worded from the clicked boy's side, and goes one
  of two ways, whichever boy is clicked (seven rsprox.com recordings, normal worlds, revisions 241-243):
  - **Alone:** he says every line, asks for 100 coins himself, and the menu reads "Fluffs' loss".
    `bc9ac9144ffa421585e144ea3511429f` ticks 944-999, `4dfe341f46a8418e9538f71cb8ec6564` ticks
    9088-9183 (local recording 1001963) and `d1e95306cf6a48ca9716ec84bde90087` ticks 407-481, all
    Shilop. The coins go and varp 180 becomes 2 as the coins box shows. After the player's "Fluffs ?"
    he gives both directions, "I play at..." and the broken fence.
  - **With his brother:** the brother chips in ("our secret play area", "10 coins.", "We play at...")
    and the clicked boy answers "10 coins?!", names the price and defends him ("If you want to hurt my
    brother..."); the menu reads "Fluffs loss". Shilop `f580d17cd2a646819c3e4574a06fbf7f` ticks
    2958-3023 and `b3ad9e0e3b004712aa75126a9c0300e8` ticks 1335-1414, Wilough
    `734ba552922f49e581c0b293a7f2b3f1` ticks 480-617 and `7f956b11db934176b73f133eb84d4960` ticks
    9129-9239, and Wilough in the capture. The coins go and varp 180 becomes 2 as the last line is
    continued.
  - Inferred: which one plays is decided as the talk opens, by whether the clicked boy has his brother
    in line of sight. The market stalls stand between them in the three talks alone, and not in the
    four together; the distance between them doesn't separate the two. Wilough alone is not recorded:
    he gets Shilop's lines.
  - Either way "You decide it's best not to hurt the boy." is a message box. After paying, the clicked
    boy says where Fluffs is (stage 2); once Fluffs is found (recorded at stage 5) the clicked boy
    boasts and the other says "He can you know!", ending in a message box.
  - Live also has the `busy` varbit (12393) on from the tick after the first talk opens until it ends
    (`4dfe341f` ticks 9090-9183, `f580d17c` 2959-3023); it is not sent here.
- **The broken fence:** see [agility-shortcuts.md](../../agility-shortcuts.md#varrock-broken-fence-the-lumber-yard).
- **Lumber yard search (ticks 386-408):** barrels and the loose crate (locs `gertrudeempty_*`):
  "You search the barrel." / "You search the crate.", BUSY, then "You find nothing." 4 ticks later.
  The mewing crates are `kittens_mew` NPCs: "You search the crate.", then 4 ticks later "You find
  nothing." or the message box "You find a kitten! You carefully place it in your backpack."; the
  kitten is in the backpack once the box is continued (tick 579). Both finds were the same crate
  (3305,3500); the Wiki says each player's crate is fixed and random, which the server follows.
- **Fluffs (ticks 418-525):** Pick-up and Stroke: the player's `human_pickupfloor` on arrival,
  BUSY, two ticks later Fluffs' `cat_attack` with "Hisss!" overhead facing the player, a tick later
  the player's "Ouch!" overhead, and the hint as a message box 4 ticks after that; BUSY clears as the
  box is continued and clicks in between do nothing. Pick-up's hint follows the stage (thirsty,
  hungry, afraid); Stroke is "Perhaps the cat wants something?" at every stage, after the quest too
  (3222 tick 12362). Talk-to is "Miaoww" overhead. After the quest Pick-up is the player's line
  "Oh, it looks like Fluffs has returned. I'd better leave her alone." (3222 tick 12285).
  Talk-to with a catspeak amulet worn, after the hand-in, goes by the player's own cat: with them or
  not ([Transcript:Gertrude's cat (NPC)](https://oldschool.runescape.wiki/w/Transcript:Gertrude%27s_cat_(NPC))),
  or in the bank ("You've put one of my children in your bank?", 3222 ticks 12488-12498). A carried cat comes out to
  follow, as that page says, and speaks with its own head. Ours: with another pet or a quest's companion (Zanik) following it stays carried.
- **Milk and sardine (ticks 449-480):** `human_pickupfloor`, the item goes, and a tick later the
  stage moves (and the empty bucket comes back) with Fluffs' "Mew!" overhead. No chat message.
- **Seasoning the sardine:** doogle leaves on a raw sardine is the message box "You rub the doogle leaves
  over the sardine." Both items stay until it is continued; then the leaves go, the seasoned sardine takes
  the raw one's slot and the chat says "Nothing interesting happens." (rsprox.com, normal worlds, revision
  243: `d1e95306cf6a48ca9716ec84bde90087` ticks 379-386 and `b3ad9e0e3b004712aa75126a9c0300e8` ticks
  1310-1317). The transcript page's "all over the sardines" is not what live sends. Inferred: a box closed
  any other way changes nothing, and the sardine used on the leaves does the same. Live also has the `busy`
  varbit (12393) on while the box is up, until it is continued; it is not sent here.
- **Dropping the kitten (ticks 606-615):** "You place the kitten on the floor.", BUSY, the kitten
  (`lostkitten`) appears on the player's tile and mews a tick later, 6 ticks on the message box
  "The kitten has run off!", and it is gone 2 ticks after the box. It is found in its crate again.
- **Returning the kitten (ticks 665-678):** varp 180 becomes 5 at once; the kitten appears on the
  player's tile; Fluffs purrs at +2 and the kitten at +3; at +6 both walk off towards the ladder for
  five ticks; at +11 both are gone and "Fluffs has run off home with her offspring." shows as a message
  box. BUSY holds until it is continued. Six rsprox.com recordings (normal worlds, revisions 242 and
  243) show the walk: both make for 3311,3509, one step a tick, diagonally if they can, else east, else
  south, and neither steps onto the other or past its corner, so whichever is nearer leads. Fluffs is
  back 10 ticks after she goes, on her spawn tile 3306,3512 wherever she stood before:
  `4dfe341f46a8418e9538f71cb8ec6564` ticks 9350-9371, `f580d17cd2a646819c3e4574a06fbf7f` ticks
  3248-3269, `734ba552922f49e581c0b293a7f2b3f1` ticks 858-879 and `7f956b11db934176b73f133eb84d4960`
  ticks 9408-9429 (there a tile off it); `d1e95306cf6a48ca9716ec84bde90087` ticks 675-686 and
  `b3ad9e0e3b004712aa75126a9c0300e8` ticks 1591-1602 left before she was back. In all six live turns BUSY
  on a tick after the hand-over (`4dfe341f` tick 9351 for 9350); ours turns it on with the hand-over. Live
  also re-sends the recent-quests varp 6230 on the hand-over tick, which is not sent here.
- **The reward (ticks 852-872):** the hug and "Gertrude gives you a kitten." are message boxes. As
  the second is continued, varp 180 becomes 6, the follower varps are set and the kitten appears
  following the player with "Miaow!" and then "Meeooow!" a tick later. Five ticks on, "... and some
  food!" with the chocolate cake and stew; four ticks after that the quest points, the completion
  message, jingle and scroll (model `kittenobject_dummy`; "1 Quest Point", "1,525 Cooking XP",
  "A Kitten", "A Chocolate Cake", "Some Stew"). The model has zoom 400 and is placed at 79,126, and the
  jingle is 152, in six rsprox.com recordings (normal worlds, revisions 242 and 243):
  `4dfe341f46a8418e9538f71cb8ec6564` tick 9460, `f580d17cd2a646819c3e4574a06fbf7f` tick 3356,
  `d1e95306cf6a48ca9716ec84bde90087` tick 788, `b3ad9e0e3b004712aa75126a9c0300e8` tick 1694,
  `734ba552922f49e581c0b293a7f2b3f1` tick 1014 and `7f956b11db934176b73f133eb84d4960` tick 9553.
  Still different from those six: live raises the quest points (varp 101) with the scroll, ours 9 ticks
  earlier with the kitten; and live also silences the music (song 147) with the jingle, has the `busy`
  varbit (12393) on from Gertrude's talk until the scroll or the rating prompt closes, fills the run
  energy (not seen in `734ba552`), runs script 5931 with struct 4499, pulses varp 456, moves the
  recent-quests varps (6230 on) with the kitten and the recently completed ones (6237 and 6238) with the
  scroll, and opens the rating prompt (interface 983) with varp 6239 set to 60.
- **After the quest (ticks 878-893):** asking Gertrude for another kitten while the first is
  following gets "Aren't you still raising that other kitten?...".
- **The kitten's Interact menu (ticks 918-964, rsprox.net 3219 and 3216):** see
  [Cat Interact](#the-kittens-interact-menu) below.

## Gertrude's kittens after the quest

The Gertrude plugin (`server/plugins/npcs/Gertrude.plugin.js`) sells them, after the Wiki's Gertrude
page: 100 coins, a random colour unless the Ring of Charos(a) is worn (then the colour choice, and
her "[Charm]" option is offered only then). "Yes please." and her right-click "Kitten" (quick buy)
take the coins and hand the kitten over as the reward does: it follows, or goes into the backpack with
a follower out, or under the player when that is full; "Gertrude gives you another kitten." is a message
box. Three rsprox.com recordings show the talk (revision 243, normal worlds):
`80cba5f127af4c4386b941ff3c5959b6` ticks 190-221, `e0026b105b1d48278e5baae56c8e26da` ticks 3933-3969
and `6cbc34148cb44d7a987e99ce44e5965a` ticks 3009-3044. Before Ratcatchers she asks only "Is there
anything I can do for you?"; once it is complete she first asks "Did you ever get to talk to those
ratcatchers I told you about?" (rsprox.net 3219, revision 232, normal world, ticks 11516-11520, and its
sale at ticks 12558-12576). The coins, the kitten and the box come on the click past "Thanks.", and the
kitten says "Miaow!" once as it appears (Transcript:Kitten lists "Meeooow!" too; no recording has it
here). A completed quick buy is in no public recording: its
kitten does the same. She refuses ("Aren't you still
raising...") while a kitten or normal cat (or hell-kitten, hellcat) follows or is in the backpack or
a bank; a bank placeholder is no cat, and an overgrown cat doesn't count. The quick buy without
coins: "I'll want 100 coins for a kitten." (3219 tick 12513, head `chatsad1`); while raising one, the
refusal has the head of her talk (3219 tick 11695), which is inferred. Live also holds `busy` (12393)
through the talk in the three rsprox.com recordings (`e0026b10` ticks 3934-3969); ours does not.

## The kitten's Interact menu

`server/plugins/npcs/pets/CatInteract.Pets.js`, from the capture (no catspeak amulet) and 3219/3216:

- "Interact with kitten": Stroke, Chase Vermin, Guess age, Shoo away; an adult cat's "Interact
  with cat" has no Guess age (3216 tick 5486).
- **Stroke (918-924):** "You softly stroke your cat.", the player's `human_pickupfloor` and the
  kitten's `cat_rollingover` at once; 3 ticks later "Purr...purr..." overhead with the `purr` sound
  (340) and the player's "That cat sure loves to be stroked." (chathap1). BUSY until it is continued.
  An adult cat: "Who's a good cat then?" and the cat's "Me! Me! Scratch me behind the ears."
  (Transcript:Cat; 3216 tick 5489-5494).
- **Guess age (943-946):** the player's "I wonder how old you are..." (chatneu1), then the message
  box "After taking a good look at your kitten you guess that its age is: 0 minutes. And approximate
  time until fully adult: 3 hours  00 minutes, assuming you look after it." (the double space is
  live's). Both from the growth count (90 seconds each, 120 to adult), rounded down: 3219's "1
  minute"/"2 hours 58 minutes", "28 minutes"/"2 hours 31 minutes", "1 hour 13 minutes"/"1 hour 46
  minutes".
- **Shoo away (952-956; 3219 tick 23993-24012):** "Are you sure you want to shoo away the cat?"
  (Yes I am.|No I'm not.). No: "You choose not to shoo away the cat." (spam). Yes: the player's
  "Shoo cat!" overhead; a tick later "The cat has run away.", the kitten's "Meeeooow!" with sound 339,
  and the follower varps clear.
- **Journal (ticks 73, 278, 601, 703):** the recorded lines for stages 1, 2, 4 and 5.

## Current server implementation

`server/plugins/quests/quests/GertrudesCat.Quest.js` plays the above; the words come from the
"Gertrude's Cat" and "Gertrude" transcript pages as osrsreboxed-db's capture sources correct them.
Ours, with no source:

- Stage 3's journal repeats stage 2's (not recorded); the finished journal strikes every recorded line.
- Before the boys are paid, Fluffs' Pick-up gives the stage-2 hint.
- Without 100 coins, "Okay then, I'll pay." ends the talk (neither source shows the boys' answer).
- A full backpack at the reward or the kitten find leaves the item at the player's feet; with a
  follower already out, the kitten goes into the backpack (the Wiki: either a follower or an item).

At the final hand-in an equipped Ring of Charos(a) still offers the server's kitten-colour picker.

## Recorded differences

- The fence's south approach starts from 3308,3491: this cache blocks the fence tile live walks onto.
- Gertrude's chatheads name 7284 (`gertrude_quest`); live names the base 3500, whose varp-180
  transform that is (7284 and 7723 share its head models).
- The kitten's feeding still words it differently: live sends "The kitten gobbles up the fish." with
  "Purr!" (capture tick 1189). Left for a follow-up.
- After "Yes I am." live's kitten walks off for 4 ticks and is removed at +5 (3219 tick 24012); ours
  is removed with its "Meeeooow!" at +1.
- The broken fence's north crossing lands on 3308,3493, one tile short of live's 3308,3494: live
  starts on the fence tile, which this cache blocks, so ours starts one tile south and keeps live's
  two-tile move with the climb over the fence (issue 6772).
- No quest rating box (983) follows the scroll, as for every quest on this server.

## Findings

- **open** Varp 181's random-crate selection is an approximation.

## Runs

### 2026-11-24 · agent · claude-opus-5-5

- **Start:** fresh account `gcfresh1`, placed beside Gertrude with `::tele` once; 200 coins, a bucket
  of milk and a raw sardine supplied before the baseline. Quest Helper 06da90f followed step by step.
- **Route:** doogle leaves from the ground behind the house, both boys with every option (refuse,
  then pay Shilop), the broken fence both ways, the ladder up and down, every Fluffs option at
  stages 2-5, wrong items, several crates, the kitten dropped and found again, the return, Gertrude.
- **Result:** varp 180 0 → 6; QP 0 → 1, Cooking 0 → 1,525 XP; cake and stew; the kitten following
  (varp 447/448 set, object 1556); rewards once on repeat talks; relog and the saved stage 6 kept.
- **Issues found and fixed in the same branch:** no start message, Fluffs' catspeak talk without
  the amulet after the hand-in, no "Nothing interesting happens." for wrong items, an empty chatbox
  with "Miaoww".
- **Not checked:** the vision screenshots and clip (the headless client did not log in twice);
  the full-inventory reward in game (covered by tests).

### 2026-10-23 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q048); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** fresh.
- **Result:** varp 180 = 6; QP +1, Cooking +1,525 XP, kitten, cake, stew.
- **Checked:** post-quest kitten purchase, relog, logout/offline.
- **Not checked:** Full-bag and cancellation branches unchecked; Overlay not certified.
- **PRs:** [#1124](https://github.com/RSPSApp/tsps/pull/1124).
