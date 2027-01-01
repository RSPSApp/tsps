# Blast Furnace

The dwarven furnace under Keldagrim (`server/plugins/minigames/BlastFurnace.plugin.js`). Behaviour is from the OSRS Wiki and the dwarves' Wiki transcripts. Where they say nothing, it follows Offline_Scape's port (Zenyte lineage, no licence); every fact taken only from there is marked **(RSPS)** below so it can be checked against live.

## How it works

- **Getting there:** the stairs in Keldagrim (loc 9084 at 2930, 10196) go down to 1939, 4958, and the stairs in the furnace (9138) go back up to 2931, 10196 **(RSPS: tiles)**.
- **The coffer** (loc 29330, a multiloc on varbit 5356 that is set while it holds coins) on [themed worlds](https://oldschool.runescape.wiki/w/Coffer_(Blast_Furnace)) offers Deposit coins and Cancel when carrying coins and the coffer is empty. If both balances are zero, it says "There are no coins in the coffer or your inventory." A funded coffer offers Withdraw coins on every world. Manual worlds never accept deposits. Deposit quotes carried coins and shows a receipt with the new total. Withdraw quotes the remaining coffer balance (wording inferred).
  - The dwarves charge 72,000 coins an hour, "deducted as long as you're in this room with us" (Dumpy's transcript), so 12 coins a tick.
  - The HUD is interface 474 in the overlay slot (161:8). Its script reads varbit 5357 for the amount.
- **The foreman** lets smiths under 60 Smithing use the furnace for 2,500 coins for ten minutes. This runs through his transcript, both Talk-to and the Pay option: the plugin answers its coin, Smithing and Ring of Charos(a) conditions, and takes the fee on the "Okay, you can use the furnace for ten minutes." line. With the ring, the haggle costs 1,250. At payment the foreman rechecks base level, coins and the negotiated discount’s ring. A failed recheck stops the sale without charging a higher price (local wording). The chromium-ingot option is hidden because that content isn't in this server.
- **The conveyor belt:** Put-ore-on loads every suitable ore you carry, and using one ore on the belt loads just that ore. It needs coins in the coffer, and the foreman's permit under level 60.
  - Put-ore-on runs the helper before asking "Add all your ore to the furnace?" Yes loads once. The second choice skips future questions for this login after a successful load. No keeps the ore. The login boundary is inferred (the [Wiki](https://oldschool.runescape.wiki/w/Blast_Furnace) records the toggle on 4 May 2017). Using a specific ore stays direct.
  - Confirmed dwarf-operated loads first appear at 1942, 4965 and land four ticks later (aaf0f478 t126–130, coal). Applying that timing to other confirmed metals is inferred. Direct loads run the helper at placement. Placement plays sound 2739. Landing plays 1054 (one sound for simultaneous loads from the same player, inferred).
  - Each ore needs the level of the bar it makes (coal needs 30, for steel).
  - The pot holds 28 primary ores (counted together), and 254 each of coal and tin. Pending conveyor loads count towards those limits; excess stays in the inventory. These capacities are documented on the [Blast Furnace page](https://oldschool.runescape.wiki/w/Blast_Furnace).
  - A full stack of 28 bars of any metal blocks further belt loading, including coal. The bars must be collected first; the refused load stays carried.
  - Pending ore is saved separately from the melting pot. Pot counters update when the load arrives. Logging out with only coal on the belt loses that pending coal, while coal already in the pot remains. Mixed pending loads survive logout and resume on return, rather than becoming pot contents immediately ([Wiki](https://oldschool.runescape.wiki/w/Blast_Furnace)).
  - Each ore type rides the belt as its own NPC (2924-2932). On a direct load it appears at 1942, 4966, moves one tile a tick for 3 tiles, falls into the pot (animation 2434) the next tick standing still on 1942, 4963, and is gone the tick after, when the load reaches the pot (rsprox 105653, ticks 515-520). Each step is an in-view NPC teleport (`teleportInView`), as for the Motherlode Mine pay-dirt: a plain `moveTo` every tick drops the ore from view for that tick, so it was never drawn after it spawned (issue 6665). The fall used to go out with the last step, so it played while the client was still walking the ore, a tile short of the pot (issue 7629).
- **Smelting** on dwarf-operated worlds happens one tick after each load lands, when the bars and Smithing XP arrive (aaf0f478 t167-168, a18434dd t177-178). It does not wait for other loads still on the belt: in 5945a72c iron lands at t562, steel is made at t563 and the next coal lands at t568. So iron that lands ahead of its coal becomes iron bars unless the pot already holds coal. A landed load is also smelted if the coffer is emptied or the player logs out in that tick (ours). Manual worlds smelt on landing and need an empty belt. Smelting uses half the coal of a furnace (Wiki), and iron always succeeds.
  - Bars that need coal are made first, so iron with coal in the pot becomes steel, and any iron left over becomes iron bars.
  - Ore waits in the pot until there's enough coal for it.
  - The dispenser holds 28 of each bar ([Bar dispenser](https://oldschool.runescape.wiki/w/Bar_dispenser)). Ore it has no room for stays in the pot and is smelted once bars are taken.
  - XP is given as the bars are made. Gold gives 56.2 XP with goldsmith gauntlets or a Smithing cape.
  - The pot's ore and the dispenser's bars are sent as varbits 941-959 (RuneLite `BLAST_FURNACE_*`). Melting Pot and Bar dispenser "Check" list them.
- **The bar dispenser** is loc 9092, a multiloc on varbit 936: 0 empty, 1 pouring, 2 hot, 3 cooled. The normal pour takes 2 ticks. Without gloves the bars then stay molten for 16 ticks before they cool **(RSPS: timings)**.
  - Molten bars need ice gloves or smiths gloves (i), or a bucket of water thrown on them (animation 2450).
  - A single remaining bar goes straight to its receipt. Otherwise Take opens the skillmulti "How many would you like to take?" menu ("What would you like to take?" when more than one metal is waiting), using take mode 17 and an available-quantity limit, and gives as many as fit in the free inventory slots, with a message box "You take 23 mithril bars from the dispenser." (a single bar: "You take one iron bar from the dispenser.").
  - On dwarf-operated worlds a smith already waiting to Take with cold gloves cools the bars on production (e5f91789 t170). One whose last step is on the production tick or later cools them a tick after that step, or when the normal pour ends if that is sooner (779bb087 steps and produces at t2081, cools at t2082). The number of bars makes no difference; a lone bar with the smith already in place is inferred from that rule. Without a waiting Take, gloves cool bars at the end of the normal pour.
  - Busy starts a tick after the menu or direct receipt opens. The final receipt keeps the dispenser cooled until it closes (5945a72c t3220-3224) unless a new pour starts. A newer action keeps its own busy flag.
  - Take clicked while the player's own ore is still on the belt or pouring waits, and shows the menu or takes the last bar when ready. Only a load that will pour bars waits (the belt runs, the coffer pays, the pot and belt hold a whole recipe); coal alone or a stalled belt still gets the empty-dispenser box. Walking off, or a dialogue or interface opened meanwhile, cancels the wait (ours); without cold gloves that tick gives the molten-bars box (ours, no capture without gloves).
- **Also:**
  - The sink fills a bucket of water (`human_pickuptable`, sound 2609, "You fill the bucket from the sink.").
  - The temperature gauge opens interface 30.
  - The machinery's looping animations are sent when you enter and again when the belt starts or stops: 2435 on the three belt pieces, 2436 on the two drive belts, two cogs and the gear box (rsprox 105653; live also re-sends them every tick, which this does not).
  - The anvil gate (9141) needs 60 Smithing; below that, Jorzik's transcript line plays instead.
  - The coffer, ore, bars and permit are saved on the `blast-furnace` attribute.

## Manual and dwarf-operated worlds

The existing world-zone tag mechanism selects the mode. The shipped global zone includes
`blast-furnace`, preserving dwarf operation for existing default deployments. Untagged worlds
operate manually. A `world.local.json` override that replaces `zones` must include the tag on
an unbounded zone to keep dwarf operation; use an untagged global zone to test manual work.
Only dwarf worlds require/deduct the coffer fee. Both retain the foreman's unboostable
base-60 exemption and under-60 permit. The furnace Area blocks PvP, including on PvP worlds.

`blastfurnace/Machinery.BlastFurnace.js` owns shared fuel, temperature and broken machinery:

- Level 30 Agility pedals move every player's loaded ore, use 0.5 run energy and give 1 XP
  per tick. Level 30 Strength pumping gives 2 XP per tick with fuel, even when pipes are broken.
- A level 30 Firemaker collects coke with a spade, then refuels the stove for 5 XP and gets
  the spade back. The stove changes between its three cache forms as fuel changes.
- Bars smelt only with fuel, intact machinery and sufficient heat. Overheating breaks the
  machinery and stops operators without damaging them (10 November 2021 update).
- A hammer and level 30 Crafting repair a broken drive belt, cogs or either pipe for 50 XP.
- The temperature gauge receives cache varbits 937–939. Recent operators, stokers, repairers
  and gauge readers receive contribution XP. The specific [Bar dispenser page](https://oldschool.runescape.wiki/w/Bar_dispenser)
  quotes Mod Ash's 1.5 XP per pour, including the owner, with a ten-tick cooldown; this is used
  over the general Blast Furnace page's older 1 XP-per-bar table.
- Operator tasks stop on movement, transformation, death, logout, exhaustion or shutdown;
  pumping is capped at the documented 100 minutes. Dwarves are absent from manual worlds;
  Stumpy and Pumpy use their cache machinery idle sequences on dwarf worlds.

Coal bags keep the OSRS two-click workflow: empty the bag through the existing StorageItems
action, then put its inventory coal on the belt. Put-ore-on never automatically empties the
bag. Coal exceeding the pot's capacity remains in the inventory. This path is regression-tested
against the real shared storage transfer; no new container store or automatic unloading is added.
Lead and cupronickel use shared Smithing recipes (two lead ore; two copper and one nickel).
Nickel is capped at 14, within the shared 28-primary-ore limit. Checking the pot offers contents or confirmed
destruction of owned ore, including pending conveyor NPCs, without deleting another player's
ore or any completed bars. Recipe definitions live in `plugins/skills/data/smithing.json`;
the two members recipes are hidden/refused on F2P worlds.

Pouring bars cannot be collected without cold gloves (on manual worlds, not with them either), and Take rechecks cooling when the menu callback runs.
Water cools all other players' hot bars within five tiles, including Ironmen, as the
Bar dispenser page's Mod Ash reference describes. The dispenser cap remains 28 per metal.

## Remaining source limits

- The manual heat scale/threshold (40 of 100), fuel decay (one load per 50 ticks), maximum
  fuel (30), break chance (1/500 active ticks), and recent-contribution window (100 ticks) are
  explicit estimates. The sources describe the mechanism but not those values; replace them
  when a live fighter/operator capture establishes the timings. They are not verified parity.
- Original dispenser timings and room travel tiles labelled **RSPS** above remain
  unverified against a live capture. The belt's timing is from rsprox 105653.
- Dwarf-operated captures 3278 and 1757 show Dumpy's nine-tick cycle: shovel-up with a
  15-client-cycle delay at tick 0, carried-coke form at tick 1, shovel-down with delay 15 at
  tick 2, and shovel-finish plus empty form at tick 4. The plugin reproduces this cycle.
  Captures also show Thumpy's `human_smithing` and Numpty's `emote_dance_headbang`, but their
  variable repair triggers/cadence remain unknown; no invented continuous idle loop is used.
- New manual refusals, empty-pot prompts and lead/cupronickel messages use unverified wording,
  labelled in code/data until a matching capture establishes the text.

## Verification

The Blast Furnace, Smithing and storage-item regression tests check paid and manual operation, fuel/pedals/heat gating, manual XP/cancellation, shared
contribution cooldown, overheating/repairs, room scoping, coal-bag capacity, lead/cupronickel,
confirmed pot emptying, stale-menu cooling checks, nearby shared cooling and F2P recipe gates.
Review regressions also cover pending conveyor ore through Take/re-entry, helper-only cooling,
integer-valued pedal energy across restarts, nickel limits and the captured Dumpy cycle.

## Conveyor and dispenser parity evidence

The [Blast Furnace page](https://oldschool.runescape.wiki/w/Blast_Furnace) documents the
collect-bars refusal, primary/secondary ore limits, and coal-only versus mixed-load logout
behaviour. The specific [Bar dispenser page](https://oldschool.runescape.wiki/w/Bar_dispenser)
confirms a separate 28-bar capacity for each metal; it resolves the general page's less
specific wording about bar capacity.

Rsprox captures establish the following additional facts:

- Recording **1757** has 28 runite bars, 16 runite ore and 20 coal in the furnace when a new
  coal load is refused with “You should collect your bars before making any more.” The
  refused load is not removed. Earlier successful coal loads update the pot's coal count
  after inventory removal, followed by smelting.
- Recording **3278** also shows the collect-bars refusal, the empty-belt message
  “You don't have anything suitable for putting into the blast furnace.”, and the
  noted-mithril-ore refusal “There would be no point in smelting that.”
- Recordings **96**, **1757** and **3278** show the take quantity menu with mode 17 and
  the title “How many would you like to take?”. A five-bar runite example offers five.
  Empty-dispenser responses say “The dispenser doesn't contain any bars.” Recording **3278**
  shows the take itself: “You take 23 mithril bars from the dispenser.” in a message box (the Wiki
  changelog: “A message displaying the numbers of bars withdrawn now appears”).
- “You throw the water over the bars.” and
  “You fill the bucket from the sink.” are spam-channel lines (recordings 96, 1757, 3278); the
  sink also plays `human_pickuptable` and sound 2609. The coffer's menu is titled
  “Select an option” (recordings 96, 3278).
- Recording **3278** shows water cooling on the same response tick: the throw animation,
  sound 1051, “You throw the water over the bars.”, one water bucket exchanged for an empty
  bucket, and hot state 2 becoming cooled state 3. Sound 1051 exists in the active cache.

These recordings are from Leagues V or Grid Master. They support the listed interaction
responses and ordering; their XP multipliers and automatic noting are not normal-world
behaviour. The conveyor travel time is from rev 241 recording 105653 (see "How it works");
the manual machinery estimates listed above remain unverified.

Regressions cover full-dispenser refusal and collection recovery, pending-load capacity,
delayed pot counters, coal-only logout loss, mixed-load persistence and resumption without
duplication, the empty/refusal messages, take-menu parameters and water-cooling feedback.

## Smithing catalyst

A carried Smithing catalyst is consumed for each coal bar produced and doubles that bar's
Smithing XP. Blast Furnace's existing reduced coal requirement is unchanged. If fewer catalysts
are carried than coal bars are made, the server applies them in its existing recipe order; this
allocation order and the precise retail inventory/belt reservation lifecycle are not established
by the source. Non-coal bars do not consume catalysts. See the [Smithing catalyst](https://oldschool.runescape.wiki/w/Smithing_catalyst)
and [Giants' Foundry update](https://oldschool.runescape.wiki/w/Update:Giants%27_Foundry).

## Rev 241/242 normal-world recordings

Seventeen local Blast Furnace recordings (rsprox 1001645, 1001650, 1001651, 1001653, 1001702,
1001707, 1001709, 1001768, 1001943, 1001957, 1001962, 1002015, 1002029, 1002134, 1002179,
1002185, 1002220; rev 241 and 242, normal worlds, every player wearing ice gloves) establish:

- The belt line is “Your ore goes onto the conveyor belt.” (spam, every load). The Leagues and
  Grid Master recordings above (rev 227-234) said “All your ore goes onto the conveyor belt.”
- A single bar is taken as “You take one iron bar from the dispenser.” (1001645 tick 170,
  1001653, 1001957, 1001962).
- With two metals waiting the menu title is “What would you like to take?” (1001645 tick 168).
- For the ice-gloves wearer varbit 936 goes 0→1 at the pour, then 1→2→3 within one tick two
  ticks later (1001943 ticks 75-77, 221-223), 2 then 3 a tick apart (1001943 ticks 127-130), or
  straight 1→3 a tick earlier (1001645 ticks 168, 265-266). The server keeps the two-tick pour
  and goes straight to 3.
- The player clicks the dispenser before the ore lands (1001645 tick 164, 1001943 tick 72) and
  the menu opens on the tick the state reaches 3, with no empty-dispenser box. That click is op1
  on the empty dispenser, whose cache label is "Check" (loc 9093); across 894 op1 clicks (`oploc1` in rev 241, `oploc1_v3` in rev 242) live
  answers it as Take, and with nothing coming it says “The dispenser doesn't contain any bars.”
  (33 times). op2 Check on a full dispenser shows the bar counts (1001957, 1002029).
- After the last bars are taken the state stays 3 for a few ticks and drops to 0 when the take
  message box closes (1001645 ticks 175-178); the server clears it at once. Not modelled.
- None of these recordings has a player without cold gloves, so the 16-tick molten timer stays
  unverified.

## Taking iron and steel together

Steel uses coal first when smelting. At the dispenser, **iron is the first choice**.
The menu uses the Smithing recipe list before applying the coal priority. Other mixed
orders are inferred. The quantity is capped again by the selected metal's stock.

- [Rev 242, world 495](https://rsprox.com/recordings/e5f91789ff874b0d9e54d05941f559c6/?from=169&to=173#t170)
  offers iron then steel at tick 170. Choosing 27 on the first button gives one iron.
  At [tick 1291](https://rsprox.com/recordings/e5f91789ff874b0d9e54d05941f559c6/?from=1290&to=1294#t1291)
  the same button offers 23 and gives 23 iron.
- [Rev 241, world 352](https://rsprox.com/recordings/aaf0f478a9954e2ea02b5c8ce10c21a0/?from=168&to=175#t168)
  leaves 27 steel after the iron is taken. [World 386](https://rsprox.com/recordings/4b72f2d7a9a941dfa076718969478247/?from=66&to=72#t66)
  offers 26 iron first, then gives the remaining single steel bar on Take without
  another quantity menu. [World 352, rev 242](https://rsprox.com/recordings/779bb0871f9d4f009bdf3ef55b998d92/?from=2078&to=2083#t2078)
  shows the same for one iron bar after an early Take.
