# Zulrah

Zulrah, built from the [OSRS Wiki](https://oldschool.runescape.wiki/w/Zulrah) and [rotation guide](https://oldschool.runescape.wiki/w/Zulrah/Strategies), cache definitions and RSProx captures. Near-Reality's implementation is still the reference for values the captures do not settle, such as attack timings and many projectile placements.

Captures reviewed:
- Normal world: [rsprox 241/911521](https://rsprox.com/recordings/c3e724855b63454b9477ec92b5ecc275/) (rev 241, 2026-10-23, 20 multi-rotation kills, 2:45-4:01): full rotation 1 (including phases 7-10), full rotation 2 (including phases 9-10), full rotation 3 (phases 2-11), multiple closing phases, all combat and hazard sound packets (`sound_area_v2` and `synth_sound`), tail animation strike timings, 30-tick cloud duration, and south spawn coordinates.
- Leagues / Grid Master (77 fights, so damage numbers are not used from them):
  - RSProx #3276 (Grid Master): a whole rotation 4, its closing phase, and rotation 2's phases 2-8 (phases numbered as the Wiki does, the opening being phase 1).
  - #1157 (Leagues VI): rotation 1's phases 2-7.
  - #1161 (Leagues VI, 23 kills) and #820 (Grid Master, 47 kills): the opening and every rotation's first phases.
  - #3342: four one-phase kills and the warning at 50 kills that future item returns cost 100,000 coins.
  - None shows the daily resurrection.

Places are read relative to the middle place and the boat's landing tile (the fights are instanced): the player lands at (2268, 3068) in every one.

It is one plugin, `server/plugins/bosses/Zulrah.plugin.js`, which delegates to the units in `server/plugins/bosses/zulrah/`.

## Layout

| File | What it owns |
| --- | --- |
| `Shared.Zulrah.js` | Ids, tiles, the access varbit and helpers such as the fade and dialogues. |
| `Rotations.Zulrah.js` | The four rotations as data, and the order phases come in. |
| `Fight.Zulrah.js` | One player's fight: the shrine, Zulrah rising, its attacks, the tail, the dives. |
| `Hazards.Zulrah.js` | Venom clouds, snakelings and the snakelings' attacks. |
| `Shrine.*` | The boat, the teleport scrolls, kills and loot, the damage cap. |
| `Retrieval.*` | What Zul-Gwenwynig holds after a death, on the [shared retrieval service](gravestones.md#item-retrieval-services). |
| `Resurrection.Zulrah.js` | The Elite Western Provinces Diary's daily safe resurrection during an active fight. |
| `Commands.*` | Developer commands. |

## Getting there

**Access is earned** (`Access.Zulrah.js`). The player is accepted as the sacrifice by the High Priestess, then rowed out by the priestess. The stage is saved in the attribute `zulrah:access` (3: has been rowed out) and sent as varbit 4391. Two things read it:
- The pier's boat is multiloc 10068 at (2214, 3056). At 3 it becomes the Sacrificial boat (46242, Board and Quick-Board).
- The priestess is multinpc 2124. At 3 she becomes Zul-Gwenwynig (2033, Talk-to and Collect).

The server resolves both per player, so the options are handled by name.

**The boat:**
- Board asks "Return to Zulrah's shrine?" (Near-Reality); Quick-Board goes straight.
- It refuses while Zul-Gwenwynig holds the player's items: "I've got some stuff you left at the shrine earlier. …" (Near-Reality).
- The screen fades, the player lands at (2268, 3068), and "The priestess rows you to Zulrah's shrine, then hurriedly paddles away." shows. The fade closes with that box, and not before the second tick (rsprox.com c3e724855b63454b9477ec92b5ecc275 t7600-7602).
- Zulrah rises as soon as that dialogue is closed or the player moves (Wiki).
- Live, Board also locks the camera to watch Zulrah rise. Our protocol has no camera packets, so both options behave the same.

**The shrine:**
- It is a private area over the real island, (2250-2285, 3055-3085), multi-way, as the Inferno is.
- Teleporting, dying or logging out ends the fight and removes everything.
- Logging back in on the shrine, with no fight left, puts the player at the pier (2213, 3056), Near-Reality.

**Teleports:**
- `::teleports` has Zulrah under Bosses, landing at the Zul-andra teleport destination (2196, 3056), Wiki.
- The Zul-andra teleport scrolls from Zulrah's loot have their Teleport option.

## The fight

### Forms and attacks

| Form | NPC | Attacks (Wiki) | Defence (cache) |
| --- | --- | --- | --- |
| Green (serpentine) | 2042 | Ranged | Magic -45, Ranged +50 |
| Red (magma) | 2043 | The tail, typeless | Magic 0, Ranged +300 |
| Blue (tanzanite) | 2044 | Magic, sometimes Ranged | Magic +300, Ranged 0 |

**Ranged and Magic attacks:**
- Every 3 ticks, max hit 41.
- The Wiki says that after 3 minutes green-form attacks can unpredictably use Ranged or Magic. The Wiki gives no ratio, and in #3276 both green phases past 3 minutes are all Ranged (10 of 10 attacks), so each such attack is Ranged 9 times in 10 (an inference).
- Damage is rolled with the player's prayer as the attack starts (Wiki).
- An attack that lands envenoms (venom 6), even through prayer (Wiki).
- Projectiles: Ranged 1044, Magic 1046, from cycle 40 to 90 at any distance, heights 92 to 12, slope 0, progress 0 (rsprox; it prints the heights four times over, 370 and 50).
- Animation 5069.
- The blue form's attacks are Ranged 3 times in 10 (Near-Reality). The captures agree: 41 of 121 blue attacks were Ranged.
- An attack is skipped (it still counts) when a pillar blocks Zulrah's line of sight. This is not verified: the Wiki only suggests hiding behind a pillar in the blue phase.

**The tail (red form):**
- Zulrah looks at the player's tile, then strikes it (area sound 2720, range 2): 5 ticks after aim with anim 5807 (16/16) and 6 ticks after aim with anim 5806 (6/6) across all 11 complete tail phases (22 swings: `t7632, t7740, t7869, t8517, t8776, t9883, t10133, t10638, t10717, t10875, t10931`) in Kills 1, 2, 5, and 7 of normal-world 241/911521. It aims again 2 ticks after the first strike (11/11: +7 after 5807, +8 after 5806), and the dive or next step comes 3 ticks after the second strike (11/11: +8 after 5807, +9 after 5806), for 15-17 ticks total.
- Anyone within one tile of the aimed tile is hit; two tiles away is safe (Wiki).
- The four tiles beside the pillars, (2263/2264/2272/2273, 3072), are never hit (Near-Reality, the Wiki's safespot).
- In rotations 1 and 2, the first swing never reaches (2274, 3077) on the north-east tip (Near-Reality).
- A hit deals 20-30 typeless damage (Wiki; the two recorded hits were 22 and 28), stuns for 3 seconds, envenoms, and throws the player east, away from Zulrah, with anim 1157: 2 tiles after anim 5806, 1 after 5807. The player keeps facing west, toward Zulrah. All four recorded throws had the player east of Zulrah (Near-Reality threw them up to 4 tiles away from it). No message comes with the hit; "You're stunned!" is the movement code's reply to clicks while stunned, as in the captures.
- Near-Reality rolls 0-41; the Wiki says 20-30.
- It sets off Vengeance, which returns three quarters of the roll (15-22), not of the hitpoints the player had left (Wiki: Snake Rebound names the tail as the way to earn that task; Vengeance has not been cut to the player's hitpoints since 19 September 2013). Whether a ring of recoil answers the tail is not known, so it doesn't here.
- Which way Zulrah faces, and whether it uses anim 5806 or 5807, follows Near-Reality.

**The Jad phase** alternates Ranged and Magic, starting with the style the Wiki gives for the rotation.

**Damage taken:**
- Hits on Zulrah above 50 become 45-50 (Wiki, Mod Ash).
- Zulrah cannot be attacked from when it dives until it has resurfaced.
- Hits already on their way when it dives land together 6 ticks after the dive, 3 ticks after it resurfaces (rsprox, 63 of 63; the Wiki: "shortly after it resurfaces"). This uses the hit queue's generic `holdIncomingFor`.
- Melee only reaches it with a halberd (Wiki: since 7 May 2025 it is no longer immune to melee, but only halberds reach it).
  - Zulrah's west place is right beside the island, so a shorter melee weapon is refused with "I can't reach that!".
  - Near-Reality still zeroes all melee damage; that was not carried over.

**Animations:**
- The cache list for Zulrah was guessed wrong: the rise was set as its block animation.
- `npc-combat-defs.json` now gives attack 5069, block 5808 and death 5804, inferred from the sequences' lengths and priorities. For example, 5804 is 49 frames at priority 10, and 5808 is 9 frames at priority 5.
- Snakelings: attack 1741, block 1742, death 2408, spawn 2413.

### Places

Zulrah's south-west tile (Near-Reality, east and west corrected from the captures):

| Place | Tile |
| --- | --- |
| Middle | (2266, 3073) |
| South | (2266, 3062) |
| West | (2256, 3071) |
| East | (2276, 3071) |

**South** is confirmed from a normal-world recording (rsprox 241/911521, 26 fights): every orb, cloud, fireball and snakeling egg Zulrah throws from the south place starts on x 2267-2269, y 3065 (first at tick 7700). The other three places show the attack starting at the centre, plus or minus one tile across, and one tile in from the edge facing the player. That puts the south-west tile on (2266, 3062).
- The same recording's npc info agrees on middle, east and west.
- For the south place it telejumps Zulrah to a different tile each fight: (2273, 3058), (2278, 3061), (2277, 3057) or (2274, 3062). The attacks still start from y 3065, so the server keeps (2266, 3062).

**Facing:** Zulrah faces the player while it is up, except that it turns to the tile it spits a cloud or orb at, or whips its tail toward, until its next attack (rsprox: a face-angle with the face on the player cleared).

### Rotations

`Rotations.Zulrah.js` holds the Wiki's four rotations phase by phase: place, form, and what Zulrah does, in order. The regression suite checks them against the Wiki's list.

**The cycle:**
- The fight always opens in the middle in green form with four venom cloud barrages.
- Every rotation ends in the middle in green form with five Ranged attacks and four barrages. The Wiki counts this phase as the first of the next rotation.
- The next rotation is then picked at random, and may be the same one.
- The Wiki also warns that after the first rotation, a phase can differ from the expected phase. The available recordings did not capture this, and the Wiki does not specify the selection or odds, so this extra phase deviation is not modeled yet.

**Timing** (rsprox, 77 fights):
- Zulrah rises with anim 5071 and starts its first phase 11 ticks after rising (75 of 77; 13 in the others).
- It can be attacked 4 ticks after any rise.
- Each step (an attack, a barrage, an orb) starts 3 ticks after the last.
- A run of barrages or orbs takes a tick more before an attack or the dive (4 ticks, 63 of 63). Where orbs turn into barrages, or the other way, some phases wait that extra tick and others don't; the rotations mark those with a `wait` step. So does the closing phase between its attacks and its barrages (one recording).
- 3 ticks after a phase's last attack it dives (anim 5072); 4 after a barrage or orb.
- 3 ticks after the dive it moves to its next place in its next form and rises (anim 5073, sound 2496), all in one tick: a telejump.
- Its next phase starts 3 ticks after it rises.
- A tail phase takes 15-17 ticks depending on anim 5807 (+5) vs 5806 (+6).

**Still open:** the post-first-rotation phase deviation above. Its selection and probability need a longer RSProx capture or a more exact source before implementing it without inventing encounter behavior.

### Clouds and snakelings

**Venom clouds:**
- A barrage throws two clouds (projectile 1045): the first from cycle 40 to 90, the second from 45 to 120 at slope 10, both heights 92 to 5, aimed at the cloud's south-west tile (rsprox). They land 3 and 4 ticks after the barrage.
- Each cloud is loc 11700 on the tile south-west of its centre, covering 3x3 (Wiki).
- Anyone inside takes damage every tick without being envenomed (Wiki). It shows as a poison hitsplat; our hitsplats have no venom type.
- A barrage onto a cloud already there makes it last from then.
- Each cloud lasts 30 ticks (69/69 unbroken natural expirations in sampled ticks of Kills 1, 2, 5, and 7 of 241/911521, with 0/69 expiry sounds).
- Near-Reality's damage value: 1-4 a hit (the Wiki does not give the damage, and the player in 241/911521 avoided standing in clouds).

**Snakelings:**
- An orb (projectile 1047, cycle 40 to 120, heights 92 to 5) becomes a snakeling where it lands, 4 ticks later (rsprox).
- Melee is 2045 (max 15); magic is 2046 (max 13, projectile 1230 from cycle 10 to 30, heights 15 to 16, progress 92, rsprox). Both attack every 3 ticks (Wiki). Near-Reality's 15 for the magic one and its speed of 4 were not carried over.
- About half are magic (rsprox: 38 of 77). Near-Reality had a quarter.
- They rise with anim 2413 and attack 3 ticks later.
- They die after 67 ticks (Wiki: 40 seconds) or with Zulrah, turning into 2047 as they do (rsprox), and envenom like it.

**Tiles:** where each barrage and orb lands has now been checked against live captures for every phase of all four rotations (820/1161/3276/1157 plus normal-world 241/911521 for rotation 1 phases 7-10, rotation 2 phases 9-10, rotation 3 phases 2-11, and multiple closing phases). Fixed from them: the opening barrages' (2272, 3069) (Near-Reality: 3070) and cloud order, the orb at (2273, 3078) in rotation 1 phase 4 and rotation 2 phase 5 (Near-Reality: 3077), rotation 1 phase 7's `WAIT` and orbs (2272, 3069) and (2273, 3078) (Near-Reality: 2272, 3071 and 2273, 3077), rotation 3 phase 3's cloud (2272, 3069) (Near-Reality: 3070) and pair order, rotation 3 phase 7's `WAIT` and cloud pair order, rotation 3 phase 9's cloud pair order, and rotation 3 phase 11's orb (2273, 3072) (Near-Reality had 2263, 3072). Other fixes and caveats:
- Its typo'd (2273, 2075) is (2273, 3075) here.
- A few of its tiles, such as (2273, 3078), are on the shore by the island's north tips.
- A cloud there still covers the tip.
- A snakeling there is stuck, as the Wiki says some are. It still attacks if magic, and dies after its 40 seconds.

### Differences from Near-Reality's rotations

Near-Reality's tables were checked against the Wiki and corrected:
- **The closing phase was missing.** On a repeat, Near-Reality went straight to the four barrages without the five Ranged attacks before them.
- **Rotation 4's last phase had no dive,** so the next rotation started in blue form.
- **Rotation 4's attack counts:** phase 2 is 6 attacks, not 5. Phase 9 (middle, green) stays at Near-Reality's 5 Ranged attacks: both rotation-4 runs in #3276 have 5.
- **Rotation 1's typo'd cloud tile** (above).

## A kill

**Floor items.** What a kill leaves on the room's floor, tradeable or not, lasts 18,000 ticks, a scroll box 200 (rsprox 234/00820), through the room's `groundItemDespawnDelay`. What the player drops by hand lasts the ordinary 300. The usual 200 or 300 ticks apply everywhere else, and a pile that is moved out of the room takes them there, its age starting again.

**On the kill:**
- Zulrah dies with anim 5804.
- Its snakelings die and its clouds clear (Wiki).
- Attacks already thrown still land (Wiki).
- The kill is the player's however long ago they last attacked: only they can hurt Zulrah here. Elsewhere, damage counts towards a kill for 100 ticks, which would cost the kill to someone who stops attacking and waits for the tail to set off Vengeance.

**Loot:**
- The loot lands under the player (Wiki), through the drop plugin's new `npc-drops:location` event. A player who dies with Zulrah loses it with the shrine: [a death with the boss](npc-drops.md#a-death-with-the-boss).
- Zulrah rolls its table twice a kill, tertiary drops excluded (Wiki). The drop plugin now takes a table-level `rolls`, set for Zulrah in its Wiki corrections.

**After the kill:**
- A Zul-Andra teleport scroll (11701) appears beside the player (Wiki), on the first free tile from north-east (Near-Reality).
- Reading it asks "Leave Zulrah's shrine?" (Near-Reality), then teleports to Zul-Andra with the scroll animation 3864 and graphic 1039 (Near-Reality, both in the cache).

**Messages:**
- "Your Zulrah kill count is: N." and "Fight duration: m:ss.xx", 6 ticks after the death animation starts (its death ticks). The duration reads 3 ticks less than Zulrah's rise to its death animation (rsprox, 24 kills).
- The kill count and personal best are saved.
- A player who dies with Zulrah has the kill too ([npc-drops.md](npc-drops.md#a-kill-as-its-player-dies)).

## Dying

**Held items:**
- What a death at the shrine would drop is held by Priestess Zul-Gwenwynig (Wiki), with the message "Priestess Zul-Gwenwynig has retrieved some of your items. You can collect them from her at the pier in Zul-Andra."
- A looting bag's contents and a charged bracelet of ethereum are held too.
- What is kept on death is kept as usual. Untradeables go to her with the rest (rsprox 237/1161 lists a fire cape and a rune pouch). Her list has the inventory, then what was worn, then the looting bag's contents, the pouch in its inventory place (237/1161; Torfinn's in 229/02785 too). An Ultimate Ironman, who gets everything handed over directly, gets the rune pouch first (Wiki).

**Talk-to** while she holds items: "You left some stuff at Zulrah's shrine when you left earlier." (Near-Reality), then the same as Collect. Otherwise her Wiki transcript plays.

**Collect:**
- Collect opens the [shared retrieval service](gravestones.md#item-retrieval-services) (`gravestone_retrieval`, 602).
- It is free for the first 50 kills (`if1` 0, rsprox 237/01161 t18456), then costs 100,000 coins once per death (Wiki; `if1` 33, then 0 once paid, 227/910306 t29857-29870, from the bank).
- Ultimate Ironmen retrieve items directly, free, without opening the interface (Wiki).
- With nothing held: "I'm afraid I don't have anything for you to collect. …" (Near-Reality).

**Losing them:** an unsafe death anywhere else before collecting loses what she holds (Wiki). A death while carrying nothing droppable does not clear them.

**Daily resurrection:** with the Elite Western Provinces Diary complete, the first lethal hit during an active Zulrah fight each day restores all skills and lets the same fight continue. The limit resets at 00:00 UTC, but the player must log in after reset before using it again. It prevents the death, making the rescue safe for Hardcore accounts (Wiki). No capture of the rescue was available.

## Sounds

Sound effects verified across 1,223 sampled complete ticks of Kills 1, 2, 5, and 7 in normal-world [rsprox 241/911521](https://rsprox.com/recordings/c3e724855b63454b9477ec92b5ecc275/) (Zulrah's projectile cast sounds 213, 162, 790 and 788 emit from `Projectile.centreOf(npc)` to match TSPS's projectile origin, 1 tile inset from live's near-edge `[source]` tile; tail strike 2720 emits from `tailSoundTile()`, beside Zulrah's centre on the player's side, not at the aimed tile (see the table)):

| Event | Live packet(s) in sampled ticks |
| --- | --- |
| Zulrah's Ranged attack | Area 213 (range 4) from Zulrah (81/81), then synth 214 at delay 90 (81/81; Near-Reality had 224) |
| Zulrah's Magic attack | Area 162 (range 4) from Zulrah (46/46), then synth 163 at delay 90 (46/46) |
| Cloud barrage | Area 790 (range 7) when spat (62/62), area 1930 (range 4) at cloud centre when it lands (122/122); no sound on 30-tick expiry (0/69 unbroken lifetimes) |
| Snakeling orb | Area 788 (range 7) when spat (47/47), area 797 (range 3) at spawn tile when it lands (43/43) |
| Resurfacing | Area 2496 (range 9) at Zulrah's pre-telejump SW tile (45/45: 32 telejumps, 13 same-spot resurfaces) |
| Tail strike | Area 2720 (range 2) beside Zulrah's centre on the player's side, rarely on the player's own tile (6 of 145 swings): 5 out and 1 up or down by swing animation, 4 out and 2 up (3 up after a west 5807, one sample) for a player in the north-east or north-west corner (143 of 145 swings across 241/911521, 234/820, 234/3276, 237/1157 and 237/1161) |
| Snakelings' attacks | Melee: synth 794 (23/23); Magic: area 224 (range 3) at the snakeling's tile (73/73), no impact sound (0/73) |
| Zulrah and snakelings hit / death | Synth 796 on hit (246 hits) and synth 795 on death (45 deaths), handled via `npc-combat-sounds.json` (Near-Reality had misattributed 795/796 to cloud expiry) |

## Not carried over from Near-Reality

- Combat achievements, the boss timer, the advent calendar and loot broadcasts.
- The cannon restriction: this server has no cannon to place.
- The magic snakeling's max hit of 15, its attack speed of 4, and a melee snakeling attacking from 6 tiles away. The Wiki gives 13, 3 and melee range.
- Its 0-41 tail damage. The Wiki gives 20-30.

## Data and shared changes

- `npc-combat-defs.json`: animations for Zulrah's three forms and both snakelings.
- `plugins/npcs/NpcDrops.plugin.js`:
  - tables can have `rolls`;
  - the `npc-drops:location` event lets a plugin move where loot lands;
  - Zulrah's two rolls are set in its Wiki corrections.
- `plugins/interface/TeleportInterface.plugin.js`: Zulrah under Bosses.

## Developer commands

| Command | What it does |
| --- | --- |
| `::zulrah` | To the Zul-Andra pier. |
| `::zulrahfight [1-4]` | Straight onto the shrine, optionally forcing the first rotation. Zulrah rises when you move. |
| `::zulrahkill` | Kills the Zulrah you are fighting. |

## Unverified (for a capture to settle)

- **Timings:** settled by the captures above, except why some orb-to-barrage switches wait a tick and others don't, and what happens to a phase's attacks when the player is out of reach as it starts (in #3276 two such phases had 2 and 3 attacks instead of 4, the first one late).
- **Venom cloud damage:** the 1-4 per-tick damage range is still Near-Reality's (the player in 241/911521 avoided standing inside active clouds).
- **Line of sight:** whether a pillar blocking line of sight skips an attack.
- **Text:** the boat's "Return to Zulrah's shrine?" choice and the priestess's held/empty retrieval lines.
- **Rare mechanics:** the extra phase deviation after the first rotation is not implemented pending evidence for their selection and odds.
- **Resurrection:** the daily rescue still needs direct capture confirmation.

## For bots

`Facts.Zulrah.js` exports what a player can learn of the fight to `sdk.data.server.bossFight("Zulrah")`: the forms, the shots, the tail's wind-ups and the
rotations. The bot's kits carry `zulrah:access` 3 and a full Trident of the seas: a setup cannot charge an item, so one that starts empty
(the Trident of the swamp, the Serpentine helm) is of no use in a kit.
