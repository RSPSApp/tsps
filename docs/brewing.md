# Brewing

Brewing is the members part of Cooking: ales and cider fermented in the vats of Keldagrim (the Laughing Miner, upstairs), Port Phasmatys (below The Green Ghost), Aldarin (the Moonrise Brewery) and Burgh de Rott (below Myreque's Rest, after The Blood Moon Rises). `server/plugins/skills/Brewing.plugin.js` (`members: true`) registers its units in `server/plugins/skills/brewing/`:

- `Common.Brewing.js` - the breweries and brews, the box helpers and each player's vats, barrels and presses.
- `Vats.Brewing.js` - the vats, valves and barrels, the fermenting on the farming grid and Forgettable Tale's Kelda stout.
- `Press.Brewing.js` - the apple presses beside the vats and in the Tree Gnome Stronghold's orchard.
- `Tutors.Brewing.js` - Blandebir, Metarialus, Lucrezia and the basement Vasile's ale yeast.
- `Kegs.Brewing.js` - calquat kegs: cut from the fruit, drunk a pint at a time and poured into beer glasses.

The breweries, the orchard press and the brews are in `server/plugins/skills/data/brewing.json`, by cache gameval (revision 243). The boxes name each brew as the vat's examine does ("This vat is filled with mature cider."); the barrel and keg examines drop the apostrophes of Greenman's and Wizard's and write Cider. Tests: `server/tests/brewing.test.cjs`.

## Sources

- **The OSRS Wiki:** [Brewing](https://oldschool.runescape.wiki/w/Brewing?oldid=15364563), [Fermenting Vat](https://oldschool.runescape.wiki/w/Fermenting_Vat?oldid=15387825), [Barrel (brewing)](https://oldschool.runescape.wiki/w/Barrel_(brewing)?oldid=15222715), [Valve (brewing)](https://oldschool.runescape.wiki/w/Valve_(brewing)?oldid=15312617), [Ale yeast](https://oldschool.runescape.wiki/w/Ale_yeast?oldid=15388989), [The stuff](https://oldschool.runescape.wiki/w/The_stuff?oldid=15387830), [Apple press](https://oldschool.runescape.wiki/w/Apple_press?oldid=15264834), [Apple mush](https://oldschool.runescape.wiki/w/Apple_mush?oldid=15182686), [Calquat keg](https://oldschool.runescape.wiki/w/Calquat_keg?oldid=15184270), [Asgarnian ale (keg)](https://oldschool.runescape.wiki/w/Asgarnian_ale_(keg)?oldid=15187901), [Cider (keg)](https://oldschool.runescape.wiki/w/Cider_(keg)?oldid=15187904), [Kelda stout](https://oldschool.runescape.wiki/w/Kelda_stout?oldid=15273757), [Kelda Stout (barrel)](https://oldschool.runescape.wiki/w/Kelda_Stout_(barrel)?oldid=15312930), [Forgettable Tale...](https://oldschool.runescape.wiki/w/Forgettable_Tale...?oldid=15413443) and its [transcript](https://oldschool.runescape.wiki/w/Transcript:Forgettable_Tale...?oldid=15278851), the tutors' transcripts ([Blandebir](https://oldschool.runescape.wiki/w/Transcript:Blandebir?oldid=14289266), [Metarialus](https://oldschool.runescape.wiki/w/Transcript:Metarialus?oldid=15079255), [Lucrezia](https://oldschool.runescape.wiki/w/Transcript:Lucrezia?oldid=15162893), [Vasile](https://oldschool.runescape.wiki/w/Transcript:Vasile?oldid=15248015)), [Vasile](https://oldschool.runescape.wiki/w/Vasile?oldid=15318836) and [Myreque's Rest](https://oldschool.runescape.wiki/w/Myreque%27s_Rest?oldid=15318695).
- **The cache (revision 243):** the locs, varbits (vats 736, 737, 11383, 11385; barrels 738, 739, 11384, 11386), their multiloc tables, the examines and the items.
- **rsprox 378 (revision 231):** the valve with an empty vat at Port Phasmatys, and Metarialus wandering.
- **rsprox 1098 (revision 237):** Lucrezia wandering.
- **Bandit-HaxUnit's local rsprox recording 20261104T143745-d73fc6a (revision 242):** Forgettable Tale's Kelda stout brewed at Keldagrim: its boxes at the vat, valve and barrel and their ticks (cited below as "the recording").
- **Video, cited by timestamp below (the current brewery from 2024-11 on):** [CmpuChlD32U](https://www.youtube.com/watch?v=CmpuChlD32U) (2026), [SQ_Zqm3NQLo](https://www.youtube.com/watch?v=SQ_Zqm3NQLo) (2024-11), [w5XQtb3DGjU](https://www.youtube.com/watch?v=w5XQtb3DGjU) (2025), [JRTWn3vSwk4](https://www.youtube.com/watch?v=JRTWn3vSwk4) (2026), [G0Yep8st6VM](https://www.youtube.com/watch?v=G0Yep8st6VM) (2025) and [i73YlA4oifM](https://www.youtube.com/watch?v=i73YlA4oifM) (2026); of the older brewery [eYE2AjFZsvs](https://www.youtube.com/watch?v=eYE2AjFZsvs) (2024-05) and [Ba8yJpZs4dk](https://www.youtube.com/watch?v=Ba8yJpZs4dk) (2022). A rework between May and November 2024 brought the boxes, one use per ingredient and the barrel's Check.

## The vat

- **One use adds the whole ingredient:** both buckets of water, both barley malts or all four of the main ingredient (one oak root for Axeman's folly, the Wiki's recipe), each with an item box: "You add some water to the vat." (CmpuChlD32U 06:42, SQ_Zqm3NQLo 15:33), "You add some barley malt to the vat." (CmpuChlD32U 06:45), "You add The Stuff to the mixture in the vat." (CmpuChlD32U 06:48), "You add some harralander to the vat." (CmpuChlD32U 06:49), "You add some hammerstone hops to the vat." (SQ_Zqm3NQLo 20:24), "You add some chocolate dust to the vat." (w5XQtb3DGjU 03:44) and "You add a pot of ale yeast into the vat and the contents begin to ferment." (CmpuChlD32U 06:54). Ours: the other main ingredients' boxes follow those three recorded ones. The water's buckets come back empty; the yeast leaves its pot.
- **A tick after the click** the items leave, the vat changes and the box opens (the recording, ticks 4644, 4656, 4667 and 4677). Ours: the checks and refusals come on the click, and another use before then does nothing.
- **Cider's apple mush:** ours, the four buckets go in with one use, with "You add some apple mush to the vat.", as the ales' ingredients do on video (no video shows cider in the current brewery); the buckets come back empty.
- **Order:** ales take the water, the malt, optionally the stuff (right after the malt only, never in cider: Wiki), the main ingredient and the yeast; cider takes the apple mush and the yeast.
- **The Cooking level** (boosts count: Wiki) is checked when the main ingredient goes in, ours: no source says when.
- **Fermenting:** the yeast starts brewing_1; the brew moves on at the player's 640-minute growth ticks (Wiki), on Farming's grid and per-player offset (`farming:growth-clock` with `minutes: 640`, at the world's farming growth rate as the hardwood trees on the same cycle are; a brew started at another rate takes the new one for the rest of its time, as Farming's patches do): brewing_2 from the first tick (Wiki: the second stage at the next growth tick) and done on the third (Wiki: three 640-minute cycles).
- **The stuff** adds 0-13 more ticks, drawn uniformly when the yeast goes in. Ours: the Wiki's Brewing page gives 3-16 cycles with the stuff and no distribution, and its Ale yeast page says 135 hours (about 12.7 cycles), which disagrees.
- **The outcome** (Wiki: Brewing outcomes) is 16/128 bad, 6/128 mature (82/128 with the stuff) and the rest normal; cider cannot take the stuff, so it matures at 6/128 (the Wiki's "5%"). It is rolled when the brew is done, ours: no source says when.

## The valve

- **A finished brew** fills the empty barrel with eight pints: "You turn the valve, filling the barrel with mature Axeman's Folly." (CmpuChlD32U 06:25), "... with Dwarven Stout." (SQ_Zqm3NQLo 19:23). The batch's Cooking XP (the Wiki's per brew) comes with it, the same for normal and mature (CmpuChlD32U 06:25, 07:42 and 07:55; SQ_Zqm3NQLo 19:23; Ba8yJpZs4dk 09:05).
- **An empty vat:** "There's no point in doing that as the vat is empty." a tick after the click, with no animation or sound (rsprox 378). The Kelda stout's outcome comes a tick after the click too (the recording, ticks 5838-5839). Ours: every other outcome follows those recordings over a 2024 video of the older brewery, which fills the barrel two ticks after the turn (eYE2AjFZsvs 08:31.5-08:32.6).
- **Turned early,** the vat is emptied and the brew lost, into the barrel as unfermented liquid to be drained (Wiki: Brewing; Barrel (brewing)). Ours: the line "You turn the valve, filling the barrel with unfermented liquid.", the recorded line's shape with the barrel's examine.
- **Bad ale and bad cider** go into the barrel the same way, with no XP (ours: the Wiki gives XP only for the finished brews) and the line "... filling the barrel with bad ale." (ours, the same shape).
- **A barrel that is not empty** refuses the valve: "The barrel needs to be empty before you turn the valve." The tutors say "Mind it's an empty barrel, though."; the line is ours.

## The barrel

- **Check:** "There are eight pints of mature Axeman's Folly in the barrel." (CmpuChlD32U 06:26), the number as a word.
- **A beer glass** takes one pint a use, with an item box of the filled glass: "You fill the glass with mature Axeman's Folly. There are now seven pints left in the barrel." down to "There is now one pint left in the barrel." and "The barrel is now empty." (CmpuChlD32U 06:27-06:30; SQ_Zqm3NQLo 19:43). A glass on an empty barrel: "The barrel is empty." (w5XQtb3DGjU 01:03).
- **A calquat keg** holds four pints (Wiki: Calquat keg). Ours: a keg takes up to four of what is left, with "You fill the keg with Chef's Delight. There are now three pints left in the barrel.", the glass line's shape.
- **A tick after the click** the glass fills and its box opens (the recording, ticks 5848-5849). Ours: the checks and refusals come on the click.
- **Drain** empties bad ale, bad cider and unfermented liquid (Wiki: Barrel (brewing)). Ours: the line "You drain the barrel." and "The contents of this barrel can only be drained." for a glass or keg used on them (the Wiki: "it can only be drained").
- **Ours:** the barrel's low three bits count the pints left less one; all eight show the same loc.

## Burgh de Rott

The Wiki adds the brewery below Myreque's Rest after The Blood Moon Rises. The cache has it only in a plane-2 copy of the inn's cellar, so after the quest the trapdoor's Climb-down lands there (3490, 9631, 2) and that copy's ladder climbs back up (ours: no trapdoor recording comes from a player past the quest, so the landing tile is the plane-0 one). Vasile (15771, shown as 15772 at `myq6` 178) is spawned at (3493, 9629, 2) and wanders two tiles, ours: no source gives his tile; the other tutors wander (rsprox 378, 1098). A vat, valve, barrel or press of this brewery used before the quest answers "Nothing interesting happens." (ours: the game's own reply to a use that does nothing, so a player who reaches it early learns nothing invented).

## The apple press

The five presses stand beside the four vats and in the apple orchard outside the Tree Gnome Stronghold (Wiki: Apple press; the orchard's own locs, `mourning_orchard_applebarrel_empty` and `_mush`, at 2484, 3374), each with its own state. The Wiki's page puts the Burgh de Rott press below the inn (its map pin is the trapdoor); its tile (3493, 9625, 2) is the cache's, in the plane-2 cellar. Four cooking apples go in with one use (i73YlA4oifM 04:46; Ba8yJpZs4dk 01:48), Cooking 14 (boosts count) and no XP (Wiki: Apple mush). The press shows full, a loc of the player's own over the map's empty one, and the player crushes (`human_applecrush`, ours: the cache's name for it; the videos show the crush, no recording gives the id), with `squish_apples` twice and `liquid` with the mush (the Wiki's sound table). 15 ticks after the apples went in (Wiki; the 2022 video's timer gives about 12-13) the mush fills an empty bucket the player carries by itself (Ba8yJpZs4dk 01:58: the bucket turned to apple mush with no click), or waits in the press for a bucket used on it. Ours: the second squish three ticks after the first; no line for any of it, as none is recorded; the refusals "You need a Cooking level of 14 to make apple mush.", "You need four cooking apples to fill the press." and "The press is already full.", which follow the vat's (the usual level line, what one use takes and what the press shows); apples left crushing at a logout are mush waiting at the next login.

## The tutors

Their words are the generated transcripts; `Tutors.Brewing.js` answers the pot-and-money conditions and fills the pot on the purchase step (25 coins; 5 ecto-tokens at Metarialus, Wiki: Ale yeast). A pot used on a tutor jumps to "Do you have any spare ale yeast?" (Wiki: Ale yeast; CmpuChlD32U 06:51). Blandebir's transcript returns to his menu after the purchase, "No, that's too much I'm afraid." and each refusal (G0Yep8st6VM 1:53:45 shows it after "I don't have an empty pot I'm afraid."), and Lucrezia's and Vasile's transcripts end these branches with "shows other options", which Lucrezia's video shows as her menu (CmpuChlD32U 07:25-07:32). So Blandebir, Lucrezia and the basement Vasile return to their menu after the purchase, "too much" and a refusal, however the talk started; the dialogue engine reads "other options" after the purchase and "too much" as the offer's two options again, and a talk started by a pot has not shown the menu, so `Tutors.Brewing.js` starts the menu. Metarialus's offer is recorded (CmpuChlD32U 05:17, with ghostspeak) and his line without a pot or tokens is the transcript's; the rest of his branch is ours, mirrored from Blandebir's: "I don't have an empty pot I'm afraid.", "I don't have enough ectotokens I'm afraid." or "That's a good deal - please fill my pot with ale yeast for 5 ectotokens." / "No, that's too much I'm afraid." in the multi-chatbox prompt the transcript menus use (the transcript is marked incomplete there). Each line goes back to his menu, as his own line without a pot or tokens does, as each of Blandebir's does and as Lucrezia's menu returns after the purchase (CmpuChlD32U 07:25-07:32); with the ghostspeak amulet taken off by then the talk ends there (ours: without it his talk is only the wail, which has no menu). The basement Vasile plays Transcript:Vasile's brewery talk.

## Calquat kegs

A knife on a calquat fruit makes an empty keg (the Wiki's recipe: no delay, the knife kept; ours: no line, as none is recorded). A full keg is drunk a pint at a time with the effects of a glass of its brew (Wiki: each keg's page), through Potions (`potions:register-copy` with `of` set to the glass and `pours: false`, so Potions never pours a keg); ours: the last pint leaves the empty keg. Every pint, the last too, sends its glass's drink lines, never Potions' doses-left or "You have finished your potion.". No Wiki page or rsprox.net recording gives the lines of Axeman's folly, Slayer's respite, their mature brews or the mature moonlight mead; ours: Axeman's folly and Slayer's respite send the ale line Asgarnian ale and Chef's delight send, "You drink the ale. You feel slightly reinvigorated..." / "...and slightly dizzy too.", and the mature brews keep their young brew's lines, as the other mature brews do ([Potion drink lines](potion-drink-lines.md)).

A beer glass used on a full keg takes one of its pints, and a glass of the brew cannot go back in (Wiki: [Asgarnian ale (keg)](https://oldschool.runescape.wiki/w/Asgarnian_ale_(keg)?oldid=15187901)). Ours: the line "You fill the glass with Chef's Delight." (the barrel's glass line without its count, as the keg shows its own), the last pint leaving the empty keg and "Nothing interesting happens." for a glass of the brew or another keg used on a keg (the Wiki describes pouring only into glasses).

## Forgettable Tale's Kelda stout

Brewing owns the Keldagrim vat; the quest plugs in through `brewing:quest-brew` (it allows the Kelda hops in and gives the brew time), `brewing:brewed`, `brewing:valve` and `brewing:poured` (its stages), and asks for the vat with `brewing:vat-state` (Rind's talk). The Kelda stout uses the vat's own values 68-71 (the cache's Keldagrim table). With Brewing switched off in the world configuration nothing answers the Keldagrim vat, so the Kelda stout cannot be brewed; an old save keeps its stout until Brewing is on.

- The boxes are the current ones: "You add some kelda hops to the vat." (JRTWn3vSwk4 04:43; the recording, tick 4667), the yeast box (04:48; tick 4677), "You turn the valve, releasing one pint of Kelda Stout into the barrel." (05:06; tick 5839), "You fill the glass with Kelda Stout. The barrel is now empty." (05:12; tick 5849); the barrel's option is Level (the cache; G0Yep8st6VM 2:59:30) with "There is one pint of Kelda Stout in the barrel." (2:59:35), though the Wiki's Kelda Stout (barrel) page says it became Check on 25 September 2024.
- It brews in 15 minutes (the Wiki's 15-20; the 2025 stream took about 10). Ours: brewing_2 halfway, so both of the cache's brewing stages show during the 15 minutes.
- Turned early it is refused and kept: "The contents of the vat haven't finished fermenting yet." (G0Yep8st6VM 2:48:47).
- It needs Cooking 22 and gives 6 Cooking XP (Wiki: Kelda stout, whose XP cites no source and came in on 24 July 2026). The recording shows no Cooking XP at the valve or the glass (its only Cooking stat is the one at login) and JRTWn3vSwk4 shows none, which disagrees; the Wiki's 6 XP stays, as TSPS prefers the Wiki where sources conflict. Ours: the level (boosts count) is checked as the hops go in and the XP comes at the valve, as for the ales.
- Another brewery's vat refuses the hops with the transcript's "These special hops need to be brewed in the Keldagrim brewery. Oh well...", and the hops before the malt with "This isn't the right time to be adding Kelda hops." (the transcript's line, which the other ingredients' refusals follow, ours).
- Ours: a calquat keg on its barrel answers "Kelda Stout can only be poured into a beer glass." (Wiki: a beer glass is the only way to empty it).
- A save from before Brewing kept the vat in the quest's attributes; the first login hands it to Brewing (`brewing:migrate`) and clears them. From the brewed stage on only the barrel goes, as the old code left the vat at 71 after the valve and the glass. Ours: a vat left with one of two buckets or malts counts as filled, so nothing a mid-quest player put in is lost.

## Ours

The choices no source covers, with their reasons (Forgettable Tale's are in its section):

- **Refusals:** "This isn't the right time to be adding water." (the same for each ingredient, the quest transcript's Kelda hops line), "You need two buckets of water for the vat." and the like (one use adds the whole ingredient, so a player carrying less is told what it takes), "You need a Cooking level of 54 to brew Chef's Delight." (the usual level line).
- **The level check when the main ingredient goes in:** the ingredient decides the brew, so that is the first moment the level that applies is known.
- **The outcome rolled when the brew is done:** the Wiki names the outcomes of the final stage.
- **The stuff's 0-13 extra ticks, uniform:** the Wiki's range, which gives no distribution.
- **A league's faster farming ticks speed up the brews too** (Farming's `farming:player-growth-rate`): brewing runs on the farming timer (Mod Ash, on the Wiki's Brewing page) and the leagues' guides show the 640-minute cycle five times faster; no source says whether brewing follows it.
- **Cider's apple mush in one use:** as the ales' ingredients go in on video; no video shows cider in the current brewery.
- **The other main ingredients' boxes** ("You add some asgarnian hops to the vat." and so on): the three recorded ones (harralander, hammerstone hops and chocolate dust) share one shape, which the others follow.
- **The valve's tick for every other outcome:** the recorded empty vat's and Kelda stout's, over the older brewery's two ticks on video.
- **The stuff, the ales' main ingredients, the apple mush and a keg a tick after the click too:** as the recorded water, malt, Kelda hops, yeast and glass, which use the same vat and barrel.
- **A use whose item is gone by its tick does nothing more, and a logout in between leaves all as it was:** the click took nothing, so nothing is lost.
- **A use's refusal on the click, and another use before its tick doing nothing:** no recording shows a use refused or a second use while one waits; a refused use takes nothing, so nothing waits for the next tick, and a second use would pass the same checks as the first before either took anything. The valve's refusal of an empty vat stays a tick later (rsprox 378).
- **The early, bad and full-barrel valve lines, Drain, the drain-only barrel, the keg line:** the recorded lines' shapes.
- **No XP for bad ale:** the Wiki gives XP only for the finished brews.
- **The plane-2 cellar and Vasile's tile:** the cache's only brewery copy; no recording from a player past the quest.
- **"Nothing interesting happens." at Burgh de Rott before the quest:** the game's own reply.
- **The apple press details and Metarialus's lines after his offer:** as above.
- **Kegs:** a keg takes up to four pints, the last pint leaves the empty keg, the glass line for a pint poured from a keg and "Nothing interesting happens." for a glass or keg used on a keg: as above.
- **The drink lines of Axeman's folly and Slayer's respite (and their kegs):** the ale line Asgarnian ale and Chef's delight send, as no source gives theirs; the mature brews and the mature moonlight mead keep their young brew's lines, as the other mature brews do.
- **Cider as "cider" and "mature cider" in the boxes:** the vat examines' names, as the other brews' recorded boxes match their vat examines ("mature Axeman's Folly"); no video shows cider in the current brewery.

## Not built

- The animations and sounds at the vat, valve and barrel, which the recording shows for the Kelda stout.
- Partly filled kegs used on a barrel.
- Moving the player onto the press while crushing.
