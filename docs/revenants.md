# Revenants

`server/plugins/npcs/Revenants.plugin.js`, with its parts in `server/plugins/npcs/revenants/`, covers the revenants' combat (`Combat.Revenants.js`), their shared drop table (`Drops.Revenants.js`, dropped by `Loot.Revenants.js`), the bracelet of ethereum (`Bracelet.Revenants.js`), the amulet of avarice and the Revenant maledictus. The caves (entrances, fee, exits, scroll) are in [Revenant Caves](revenant-caves.md).

**Sources:**
- **OSRS captures** (rsprox): fights with a revenant hellhound, pyrefiend and dragon, deaths in the caves, and the bracelet's charging, check and toggle;
- **the OSRS Wiki:** "Revenants", "Revenants/Strategies" (Mod Ash on healing), "Bracelet of ethereum", and the "Revenants/Drops" template (rates "provided by Jagex");
- **this cache:** each revenant's animation list, labelled with the sequence names rsprox prints.

## Combat

| | Captured | Ours |
|---|---|---|
| Style | Adjacent hellhound and pyrefiend: melee and Magic; Ranged (projectile 206) at a distant player | Adjacent: melee, or Magic against Protect from Melee. At range: Magic, or Ranged against Protect from Magic (Wiki: Magic by default, reacting to protection prayers) |
| Magic | Projectile 1415 (delay 51, heights 172 → 124), area sound 162; impact graphic 1454 (delay 56, height 124) with sound 163, or splash 85 with sound 227 | The same; also hits up to 9 other players on the target's tile (Wiki) |
| Ranged | Projectile 206 (heights 80 → 124, progress 32, from cycle 35) | The same |
| Heal | Graphic 1221, reset animation, sound 3887 | +20 HP instead of attacking when below half HP with the heal ready; 15-tick cooldown; 8–25 heals per spawn (Mod Ash) |
| Animations | Hellhound 6579 / 6578 / 6558 (death sound 3718); pyrefiend 1582, cast 7820, 1581 / 1580 (death sound 697); dragon 80 for Magic | The others from their cache lists: imp 169/170/172, goblin 6184/6183/6182, hobgoblin 164/165/167, cyclops 4652/4651/4653, demon 64 (cast 69)/65/67, ork 4320 (ranged 6972, magic 6982)/4322/4321, dark beast 2731/2732/2733, knight 390 (ranged 6600, magic 1978)/388/836 |

- **Freeze (unverified, Near-Reality's numbers):** the Wiki says the Magic attack can freeze, but no capture shows one. Each accurate Magic hit has a 1-in-9 chance of a 7-tick freeze with Ice Barrage's impact graphic. The player then can't be frozen by a revenant for 20 seconds.
- **Attack sounds:** only the captured ones play (hellhound 3717, pyrefiend 696).
- **Ranged animation:** a revenant without a ranged animation in its cache list uses its attack animation for Ranged; no capture shows its own.
- **Hit delays:** melee lands on the attack tick; Magic and Ranged use the player formulas for their distance (Magic `1 + ⌊(1 + d) / 3⌋`, Ranged `1 + ⌊(3 + d) / 6⌋`).
- **Attack range 12:** in rsprox 1681 (revision 226, world 367, a normal world) tick 98, a revenant hobgoblin on 3241,10093 casts revenant magic (projectile 1415) at the player 12 tiles away on 3242,10081. That is the player's tile when the cast starts: every projectile's destination is the target's tile at the end of the tick before. 1679 tick 269 shows the same cast from another player. In the 16 normal-world recordings 1674–1689, all 21 attacks on the recorder have it in sight from its own side (as `CombatRange` checks an NPC's sight) and within 12 tiles. Apart from closing in to melee (in-sight steps at 2–5 tiles that end next to the player), a revenant steps toward its target only when it has no sight (at 8, 11, 12 and 13 tiles), so nothing there caps the range. The Wiki gives none. With the default max range of 7, a revenant keeps a target standing up to 19 tiles from its spawn (Wiki: Aggressiveness), and lets go of one further out. Since no revenant sets its own hunt range, it also notices a player up to 12 tiles from where it stands (`NpcDefinition.getHuntRangeFor`).
- **Knight safespot (#8361):** from the knight spawn at 3228,10221, the guides lure the knight east along row 10225 and stand on 3244,10225, past the rock at 3243,10225. Two videos show this: "QUICKEST Rev Knight Safespot GUIDE" (youtube.com/watch?v=SCu8IOK0TTA, 0:06–0:12) and "Perfect Rev Knight Safespot". Their minimaps were matched to this cache's clipping. The knight stops at 3242,10225 with no line of sight. That tile is 16 tiles from the spawn. With the old attack range of 8 (aggression range 15), the knight let go of the player as they reached it and walked home. `revenant-knight-safespot.test.cjs` runs the scene with every plugin loaded.
- **Retreating (not done):** later in the first guide, the player steps further from the spawn. The knight does not walk home but ends up against the rocks south of the spot (0:13–0:21), which looks like OSRS's retreat away from the attacker (osrs-docs: Retreat). Ours walks home by the shortest path, as every NPC here does.

## Bracelet of ethereum
- **Charging:** use revenant ether on it, up to 16,000. Charging and "Check" send "The bracelet has 100 (<col=007f00>0.6%</col>) charges, it will not absorb ether from defeated revenants." (captured).
- **Toggle-absorption:** "Your bracelet will now automatically absorb ether from defeated revenants." / "…will no longer…" (captured). It's saved per player. With it on, a defeated revenant's ether goes into the worn bracelet; otherwise it drops.
- **Worn options:** both the charged and the uncharged bracelet offer "Check" and "Toggle absorption" (no hyphen) in the equipment tab (cache params 451-452); they do what the inventory's Check and Toggle-absorption do.
- **While worn charged:**
  - each revenant attack keeps 25% of its damage and costs a charge (Wiki: −75%; the rounding down is ours);
  - revenants don't start fights with the wearer (tolerant), but fight back.
- **Uncharge** returns the ether. **Dismantle** (uncharged) gives 250 ether (Wiki).
- **Death:** the bracelet is never kept. A charged one lost to a player drops uncharged with its ether beside it (Wiki). Any other death loses it whole, still charged, with the rest of the lost items: to the item retrieval service, the grave, or the floor where there is neither (outside an instance). Recording 3276 (rev 234, a Grid Master event world, ticks 6350-6354): after a monster's kill it comes back from Death as 21816, with no loose ether.
- **Our wording:** "Your bracelet of ethereum has run out of charges.", the uncharge and dismantle messages, the full-bracelet message, and "it will absorb" in the check message.

## Drops
- **The formula:** with `A = ⌊2200 / ⌊√combat⌋⌋` and `B = 15 + ⌊(combat + 60)² / 200⌋`, a roll of 0 to A−1 gives:
  - **0:** the ancient artefact table (40 weights, or 22 when skulled, which removes the dragon med helm and cuts the emblem);
  - **below min(A, B):** the main table (198 weights);
  - **otherwise:** coins (1 to `1 + 25⌊√combat⌋`).
- **Separate rolls:**
  - **unique table:** `1/(A × 26.667)`; skulled `/0.55`; on a Slayer task `×5` (via `slayer:on-task`), except a Ghosts task, which revenants count for without this boost (Wiki, Revenants). Avarice 2/5, each weapon 1/5.
  - **blighted secondary:** `100/(250 − combat)`;
  - **looting bag**, and the imp, goblin and hobgoblin champion scrolls (1/5000).
- **Ether:** always, 2 to `(⌊√combat⌋ + 1) × 2`, in even amounts.
- **Placement:** drops land under the revenant for the killer, put down by NpcDrops (`npc-drops:place`) like any other kill's loot, so a worn ring of wealth with Currency collection on takes the coins into the pack (#8338). The killer's loot messages name them (rsprox 3395 tick 539: "Valuable drop: Larran's key (138,506 coins)"). An amulet of avarice notes eligible main-table loot, but secondary supply rolls and uniques remain unnoted. The table source is preserved because the same manta ray or restore can also occur on the main table.
- **Whose loot it is:** whoever dealt the most damage gets all of it, an Ironman too, whether others helped or not ([Wiki, Revenants](https://oldschool.runescape.wiki/w/Revenants), change of 25 March 2026). The caves drop it themselves (`npc-drops:claim`), outside the shared-kill filter of [Ironman mode](ironman.md). `server/tests/iron-shared-wilderness-kills.test.cjs` checks it.
- **Not included:** the Wilderness Slayer totems (Larran's key and the enchantment are in: [slayer.md](slayer.md)).

## Revenant maledictus

`Maledictus.Revenants.js`, from a captured fight (spawn to loot) and the Wiki.

**Spawning:**
- Each revenant killed in the caves adds its combat level to a world total. The boss spawns when a roll out of the "flat spawn rate" lands under that total (Wiki). The rate isn't published, so **10,000 is ours** (Near-Reality uses the same).
- After a spawn the total resets, and none appears for 45 minutes (Wiki). It despawns after 10 minutes if still alive.
- **Where:** one of the Wiki's 11 chambers. The tiles are Near-Reality's, checked walkable; the captured spawn (3213, 10098) is 4 tiles from the southern ork tile.
- **Announcement:** players in the caves get "<col=ef1020>A superior revenant has been awoken in the {north/middle/south} of the caves.." (captured). Within 64 tiles a hint arrow points at it, at its tile from afar and at the boss once in view (captured, refreshed every 2 ticks).
- **Testing:** `::maledictus` (developer) spawns it at your tile.

**Combat:**
- **Multi-combat:** it's multi-combat inside the singles caves (Wiki). The core now lets an NPC be marked multi-combat (`NPC.setMultiCombat`, `CombatFactory.multiCombatBetween`). Attack speed is 5 (captured), and it attacks every player within 15 tiles.

| Attack | Captured | Ours |
|---|---|---|
| Standard (Ranged) | Animation 9282, area sound 488, projectile 2033 (cycles 30 → 90, heights 400 → 50, angle 10, progress 32) at every player, graphic 474 (delay 90, height 16); the hit 3 ticks later | The same; max hit 30 (monster data) |
| Ice | Animation 9278, area sound 487; graphic 382 on each player's tile with sound 177; 3 ticks later "You have been frozen in place by the Revenant Maledictus' attack!", graphic 2035 and sound 168 | The same, for players still on their tile, with a Magic hit. **The freeze lasting 10 ticks is ours.** |
| Air surge | Animation 9277 (delay 30), area sound 483 (delay 58), projectile 1456 to one player's tile (cycles 58 → 150); 5 ticks later graphic 134 at the centre, 2034 on the 4 diagonals (delay 15) and 12 edge tiles (delay 30), sound 223 at 0/15/30 | The same. Damage up to 25 (Wiki), **25/17/9 by distance from the centre is ours**, typeless |
| Blood | Not captured | Animation 9279 (the cache's `npc_revenant_superior_attack_heal`), graphic 382 on each tile (**ours**, as for Ice); 3 ticks later a Magic hit on players still there, healing it by half (Wiki) |

- **Rotation:** the capture shows Ice, 3 standard, surge, 2 standard, Ice, 3 standard, surge. Ours: 2–3 standard attacks between specials, never the same special twice running (Wiki: it "cycles through" them).

**Loot** (Wiki; the announcements are captured):
- **Top damage dealer:** an Ancient emblem or totem (**50/50 is ours**), plus two rolls on the revenant dragon's table (without its ether). They lie on the boss's centre tile, 2 tiles in from its south-west tile (captured in all four rev 235 kills).
- **Everyone else who hurt it, and a sole damage dealer:** a Blighted super restore(4) and 2 of one blighted food, under them. The Wiki gives it to "all other players"; the four rev 235 kills (rsprox_transcripts/235/03387.txt, 03388.txt, 03393.txt, 03396.txt) show a damage dealer alone in the recording, and so top, receiving the pack on their own tile. So the top damage dealer gets it only when nobody else dealt damage; with others present it is the Wiki's rule. An Ironman who is not the top damage dealer gets no pack: "The Iron account will still only receive a drop if they are the MvP" (Wiki, Revenants, 25 March 2026). No recording shows a top damage dealer in a group. Whether the others' packs are announced to the top damage dealer is not captured.
- **Amulet of avarice:** the top damage dealer's own amulet notes the main-table items of its two dragon-table rolls, as for any revenant; the emblem or totem, the secondary supply and unique rolls and the others' supplies stay unnoted (rsprox_transcripts/235/03393.txt tick 172 and 03396.txt tick 635: noted bracelet and runes beside an unnoted emblem or totem, sacks and supplies).
- **Announcements** (captured, rsprox_transcripts/235/03387.txt, 03388.txt, 03393.txt, 03396.txt, 241/900071.txt; the Wiki says nothing): "<col=005f00>{name} received a drop: {2 x }{item}</col> <col=106f10>(Revenant maledictus)</col>" goes to the other players for the top damage dealer's emblem or totem, never to the top damage dealer; the dragon-table rolls are announced to no one; each damage dealer's supply pack is announced to its owner (whether also to the others is not captured, so it goes to everyone). Chat order (all four solo kills, the helper's view in 241/900071.txt): the surge line, the "Valuable drop" lines, the collection log line for a new item, the packs' lines, and last the emblem or totem to the others. The top damage dealer sees their own piles as "Valuable drop: ..." when the loot notification setting asks (the same setting as every kill, value from the item's worth, so the coin figure can differ from live's).

**Amulet of avarice and Forinthry surge** (`Avarice.Revenants.js`, Wiki):
- **Amulet:** +20% accuracy and damage against revenants in the caves. Worn anywhere, it keeps the wearer skulled until 20 minutes after it comes off ([Skulling](skulling.md)).
- **Forinthry surge:** the top damage dealer, if wearing the amulet, gets 15% more for 30 minutes. Applied one after the other (**ours**; the Wiki doesn't say how they combine). Taking the amulet off ends it (Wiki), and putting it back on doesn't bring it back. So does anything that puts worn gear aside and returns it: Last Man Standing, an unranked duel, a preset swap (**ours**; no source says what live does there).
- **Wording** (captured, rsprox_transcripts/235/03393.txt, 03396.txt): granted, "<col=006000>You feel the power of Forinthry Surge granting you additional strength against the revenants.</col>"; killing it without the amulet worn, "<col=7f007f>You can't have Forinthry Surge without wearing an Amulet of Avarice</col>" (03387.txt, 03388.txt). No recording shows it granted while a surge is already active, so that case uses the same line.
- **Check on the worn amulet** (captured, rsprox 3394 tick 236, rev 235, a Grid Master world; Wiki: it "can be checked to show the Surge's time remaining"): "You have less than 26 mins of Forinthry surge left." as a game message, with 25 min 9.5 s left (live sends the end in varp 3347, on a whole minute), so the minutes are rounded up. "1 min" is **ours**, after the running-out line. Without a surge it says "Nothing interesting happens.", like any worn option without an answer: neither the Wiki nor a recording found on rsprox.net or rsprox.com shows what live says then.
- **The surge's skull:** while it lasts, the skull over the player is the surge's own, `headicons_pk` frame 3 (`SkullType.FORINTHRY_SURGE`), and with one to five loot keys frames 15 to 19 (`LootKeys.plugin.js`). The frames are the cache's, matched to the images on the Wiki's [Skull (status)](https://oldschool.runescape.wiki/w/Skull_(status)). rsprox 3395 (rev 235, a Grid Master world) shows 3 over a player with the surge, and 0 from the tick it ends. A red skull stays red (**ours**), and Daimon's Crater's risk skulls and the Fight Pits champion's skull are drawn over it, whatever the surge or the keys do meanwhile.
- **Running out** (captured, rsprox 3395 ticks 969, 1269, 1368 and 1471): "<col=7f007f>You have 5 mins of Forinthry Surge left.</col>", the same for "2 mins" and "1 min" (all three on the spam channel), then "<col=7f007f>You have lost your Forinthry Surge.</col>" as a game message. Taking the amulet off uses the last line too, at once; a Grid Master recording gives 30 seconds first (Follow-ups). A surge that runs out while logged out ends without a line (**ours**).

## Spawns
- **Revenants:** the 30 spawn tiles from each revenant's Wiki location map, replacing the 15 the server had. Per type: 4 imps, demons, pyrefiends and orks; 2 of each other type. The Revenants/Strategies counts per area add up to the same 30. Every revenant seen in the captures was within 8 tiles of one of these tiles.
- **Ghosts:** five uninteractable ghosts (NPC 10474, no name or options), at the middle of where each was seen wandering in the captures. Their wander radius matches the observed spread (3–12 tiles). The Wiki only says "numerous ghosts", so these positions and the count are approximate.

## Follow-ups
- passing the surge on by killing a surged player, and a world hop taking a minute off it (both Wiki);
- 30 seconds to put the amulet back on before the surge is lost. rsprox 3396 (rev 235, a Grid Master world) shows it: at ticks 651 and 678 the amulet comes off with "<col=7f007f>Removing the Amulet of Avarice stops Forinthry Surge; re-equip it within 30 seconds or lose Forinthry Surge permanently.</col>"; put back on at tick 662, "<col=006000>You feel the power of Forinthry Surge as the Amulet of Avarice is equipped.</col>", with the end unchanged; left off, the surge is lost at tick 728, 50 ticks later. The Wiki says only that taking it off removes the buff, and no recording of it from a normal world was found, so ours still ends it at once;
- the revenant weapons' ether charges;
- the drop delay: OSRS shows the loot 5 ticks after the death animation, and our NPC death task uses 2.
