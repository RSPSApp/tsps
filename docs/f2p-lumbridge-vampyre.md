# Cook's Assistant, Sheep Shearer and Vampyre Slayer

Issue: https://github.com/RSPSApp/tsps/issues/600

Behaviour references: [Cook's Assistant](https://oldschool.runescape.wiki/w/Cook%27s_Assistant), [Sheep Shearer](https://oldschool.runescape.wiki/w/Sheep_Shearer), [Vampyre Slayer](https://oldschool.runescape.wiki/w/Vampyre_Slayer), [Count Draynor](https://oldschool.runescape.wiki/w/Count_Draynor), [Lumbridge Castle range](https://oldschool.runescape.wiki/w/Cooking_range_(Lumbridge_Castle)). Wiki range and Count mechanics were also accessible through OSRS Index's attributed Wiki mirrors. IDs were checked against this checkout's revision 241 cache, including gamevals and the actual map placements.

## Sanitized recording facts

RSProx recording **1718** supplies both Lumbridge quest fast paths:

- Cook uses NPC 4626, quest varp 29 with stages 0 → 1 → 2. His all-ingredients handover is a two-item statement (group 11), showing flour 1933 and milk 1927. He completes only after continuing past his final response about not holding his breath. The scroll shows cake 1891 as its model and awards 1 quest point and 300 Cooking XP; no cake is given.
- Fred uses quest varp 179, with stages 0 → 1 → 21. Even when carrying all 20 wool balls, the player accepts the quest with Yes before the fast-path dialogue. After handing over 20 balls, the player says that is the last of them and Fred says he had better pay them. Completion follows that final line. Scroll model 1735 is shears, rewards are 1 quest point, 150 Crafting XP and 60 coins.

### Vampyre Slayer

The current game (after the 30 June 2026 dialogue rewrite) is recorded in RSProx archive captures **105381** (revision 241, full route), **105341** (revision 240, full route with repeated coffin visits), **105579** (revision 241, start and Dr Harlow) and **105337** (candles and the sealed coffin). These ids are from the local archive, not rsprox.net/database. **3275** and **1710** (older dialogue) still supply the mechanics they alone show.

**Quest state.** Varp 178: 0 → 1 (Yes) → 2 (Harlow's "buy ush a beer") → 3. A second varp, `vampire_secondary` (5662), holds `morgan_extra_dialogue` (varbit 15608, set with Morgan's last line about the legends), `harlow_given_beer` (15609) and `harlow_given_stake` (15610). `morgan_postquest_dialogue` (15611) is the multi-npc varbit that turns Morgan into his post-quest form.

**Dr Harlow.** If the player already holds a beer when he asks for one, the menu "Alright, here you go.|No. I think you've had enough." follows. A beer used on him is handed over too. After the beer, a later talk opens on "So, about Count Draynor..."; the journal reads "I should see what he can tell me about killing vampyres." in between. No animation plays at the handover (3275 had one). After the stake, each topic leads to a menu of the other two and "I'd best get going.".

**Morgan's cupboard** (2612 at 3096,3269,1). Open: "You open the cupboard.", animation 536 and sound 58 a tick later, the open loc 2613 the tick after. Search splits by quest stage. In-quest (105381, a fresh-account playthrough recorded after the 2026-06-30 rewrite): sound 2582 and an item box with "The cupboard contains garlic. You take a clove.", then "You take a clove of garlic from the cupboard." for a further clove; the box's chat line is the only one. After the quest (3202, rev 232, 2025-08-28, its player post-quest): game messages instead — "The cupboard contains garlic. You take a clove." (t14960), then "You take a clove of garlic." (t14962) — with no box and no sound. A full inventory shows the no-room mesbox at any stage (3202 t15295, captured post-quest). Searching before starting the quest is unrecorded; it follows the post-quest form.

**Stairs.** Climbing down arrives at 3077,9771, or 3078,9771 from the stair's east column, and climbing up keeps the column too. Neither tile is a candle.

**Coffin and fight.** The basement is private. The coffin is 46237 at 3077,9775; from opening it (11208), the rising Count (3482, animation 3114) appears 4 ticks later as the loc becomes the invisible 26209, and the active Count (3481, animation 3115, at 3078,9774) 9 ticks later as the coffin closes again. He swings the tick after. Off the quest and after it, a message box: "The coffin is sealed shut."; while he is up, a game message: "You should probably deal with the vampyre!". Garlic: "The vampyre seems to be weakened by the garlic you're carrying."

**Killing blow.** From the last hit: the stake message, animation 806 and the Count's change to 16278 (`count_draynor_done`) after 1 tick; animation 836 and sound 882 after 2; removal after 4; completion after 5, with jingle 154, 3 quest points and 4,825 Attack XP.

**Candles** (locs 11472/11473). Standing on one burns two ticks later, at most once in eight ticks: "The candles on the floor burn your feet!", a shout ("Eeek!", "Gah!", "Ow!" or "Oooch!") and the player's own hurt sound. No damage.

The captured Cook's Assistant route (1718, cycles 7083–7095), Sheep Shearer route (1718, 7731–7741), and Vampyre Slayer route (3275, 21929–22225) have no scripted camera movement, look-at or shake packets. Their earlier/later camera packets belong to other content in those recordings. No extra quest camera is introduced.

Raw recordings and account names are deliberately excluded.

## Implemented checks

From `server/`, after building:

```sh
node --test tests/lumbridge-vampyre-parity.test.cjs tests/climb-links.test.cjs tests/npc-dialogues.test.cjs tests/cooking-gauntlets.test.cjs
```

The focused tests cover delayed rewards, partial ingredient deliveries and interrupted conversations, duplicate prevention, partial wool deliveries, sheep regrowth, native spinning amount selection, Harlow's beer/stake progression and banked stake checks, tools required to finish the Count, his private coffin sequence, garlic stat reductions, regeneration, remaining in the basement, and the special range's quest gate and food-specific burn levels. The Count's -97.5% combat XP bonus comes from `npc-combat-xp-bonuses.json` ([combat-xp-bonus.md](combat-xp-bonus.md)).

## Shearing sheep

[rsprox captures](https://rsprox.net/database) of the Shear option and of shears used on a sheep
(recordings **1619**, **1620** and **1621**, revision 225; **3276**, an event world on revision 234;
Leagues recordings **69**, **96** and **1718** agree) show:

- The shearing animation (893) and sound 761 (delay 10) play at once. "You get some wool.", the
  wool and the sheared sheep (the same colour's `sheepsheered*` npc) follow **two ticks** after the
  animation, in every attempt.
- Shears used on a sheep that has no wool yet: "This sheep has already been shorn." and the sheep
  says "Baa!" (recording 1621). No capture shows shears used on a sheep in the two ticks before
  its wool comes off; here it answers the same way.
- The Thing (`sheep_shearer_the_thing`): animation 893 with sound 760, the Thing's
  `the_thing_shear` animation (3570) with sound 686 a tick later (recordings 1620, 1718), and
  "The... whatever it is... manages to get away from you!" on the third tick (recording 1620,
  the only attempt that shows the message).

The [Sheep](https://oldschool.runescape.wiki/w/Sheep) page gives the regrowth: wool is back after
**50 ticks**, or **100 ticks** for Zanaris' sheep, and shearing elsewhere always succeeds. The
[Zanaris sheep](https://oldschool.runescape.wiki/w/Sheep_(Zanaris)) have no Shear option but take
shears, fail **25%** of the time with "The sheep manages to get away from you!", and both colours
(5843, 5844) turn into the dark-grey sheared sheep 5845. No capture covers Zanaris, so its
failure message uses the two-tick timing of a successful shear.

```sh
node --test tests/qh-f2p-basics-parity.test.cjs tests/lumbridge-vampyre-parity.test.cjs
```

Checked with the agent MCP: shears used from the next tile gave the wool and the sheared sheep two
ticks after the click was processed, and the wool grew back 50 ticks after that (about 100 in Zanaris,
where one of six attempts got away and left the sheep shearable). Shears on a shorn sheep gave the
captured message and "Baa!", and The Thing reared a tick after the click and got away on the third.

## Remaining evidence limits

No capture picks either option of Harlow's held-beer menu, loses the stake, or talks to Harlow after the quest; those follow the Wiki transcript. Garlic's drain and its return by one point every five ticks follow the Count Draynor Wiki page (Mod Ash); no fight is long enough to check them. The cupboard's Close and a full inventory at the cupboard or the stake are uncaptured. The Count's long encounter timeout is not implemented, and it and the exact Cooking success curve below the published burn thresholds need further OSRS measurements. No recording exercises the normal wool-gathering path. Existing gathering plugins still own wheat milling, milk collection and ingredient floor spawns.

## Cowbell amulet follow-up

The Ides of Milk now attaches `ides-of-milk/CowbellAmulet.Quest.js`. [Cowbell amulet](https://oldschool.runescape.wiki/w/Cowbell_amulet) mechanics are implemented for inventory and worn actions. Charges are saved on each individual item under `cowbell-amulet:charges` (absent means zero), with selected/worn charges mirrored to cache varbit 20097. Air runes add chosen amounts up to 1,000; stale amount prompts cannot charge an amulet the player no longer holds. Uncharge refunds runes only with room to hold them. Blocked teleports consume no charge.

Recording **4153**, ticks 815 and 820, confirms the no-air warning uses a plain messagebox, while Ring shows the charged amulet model 33104 in an item statement, plus sound 2192 at delays 0, 8 and 16. Ring emits `ides-of-milk:cowbell-ring` for the boss encounter. Milking a dairy cow fills the first empty bucket after two ticks and the next ones every eight, with or without a cowbell amulet ([cooks-assistant](quests/cooks-assistant/README.md)); using a bucket on the cow shares the same interaction. The bottomless milk bucket fills a use every seven ticks, or six with either cowbell amulet worn; after the last empty bucket the milking goes on into it (rsprox 911393, ticks 1652-1673).

Milking with no bucket at Gillie Groats's two cows opens her talk (rsprox 3179 ticks 11994-12002, 911370 tick 2524); the other dairy cows, Zanaris's included, answer "You'll need an empty bucket to collect the milk."

The Zanaris cow answers Talk-to, and Steal-cowbell there is a talk that ends with the bell, without a roll or Thieving XP (rsprox 424 ticks 12021 and 12122-12141).

A failed Steal-cowbell kicks the player a tile sideways and stuns them on the tick of the op; two ticks later the cow says "MOO" and 1 damage lands (rsprox 75 ticks 20202-20212, 910449 ticks 11324-11326, all Leagues V). Which side they are kicked to is ours, an even chance: three kicks do not settle it. A cowbell comes one tick after the grab (976042 ticks 2439-2440, 971238 ticks 2786-2787). Before Cold War the refusal is a message box (911400 tick 588, Deadman).

Additional RSProx searches for item 33104, sequence 13811 and charge/check messages found no charged teleport. The only item-33104 recording was 4153 (reward/Ring model). Animation search results 4222 and 4242 decode to bank-management recordings without the teleport being played. The teleport uses the revision 241 cache's `human_cowboss_teleport` animation 13811 and graphic 3603, but its precise landing tile and timing still need a live OSRS teleport capture. Check/charge wording outside 4153 is also not captured.

```sh
node --test tests/cowbell-amulet-parity.test.cjs
```

## In-game verification

The worktree's own agent MCP (`49802`) was exercised with a fresh test account:

- Cook's fast route completed through the real dialogue manager. The dual-item statement appeared, varp 29 became 2 only after the final Continue, Cooking XP increased by 300, and the consumed ingredients left no cake in inventory.
- Count Draynor's basement began empty. Opening the coffin established a private area, raised coffin-form 3482 and then active Count 3481, and garlic produced the captured weakening message. The real combat kill consumed the stake, added exactly 4,825 Attack XP, set varp 178 to 3 and left the player in the basement with the hammer and garlic intact.
- Fred's fast route showed the Yes prompt and varp 179 stage 1 before the pre-collected-wool dialogue. The plain handover statement and both closing lines played. The final Continue set varp 179 to 21, added exactly 150 Crafting XP, removed the 20 balls and awarded exactly 60 coins.

The live checks do not establish every optional branch, precise client animation rendering, or the uncaptured charged-amulet teleport. Those limits remain as listed above.
