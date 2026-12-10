# Yama

Yama (https://oldschool.runescape.wiki/w/Yama), solo, built from rsprox captures (https://rsprox.net/database), the OSRS Wiki and the cache. It is one plugin, `server/plugins/bosses/Yama.plugin.js`, with one unit per part in `server/plugins/bosses/yama/` and its data in `plugins/bosses/data/yama.json`.

Access requires completion of A Kingdom Divided. The Voice turns away players who have not completed it. This implementation is solo-only; the Wiki also allows a duo, which remains unsupported here. His contracts are in (see Contracts).

## Layout

| File | What it owns |
| --- | --- |
| `Common.Yama.js` | The data, a fight's rules (the plain fight's, or with a contract's laid over them), the saved attributes, the captured fade, music. |
| `Domain.Yama.js` | Yama's Domain: the instance, the way in and out, logging out inside, dying there. |
| `Voice.Yama.js` | The Voice of Yama: its talks, Travel, and the items it holds after a death. |
| `Throne.Yama.js` | Yama on his throne: his greetings, the contract, Challenge. |
| `Fight.Yama.js` | A fight: the summon, the phases, his stance, the HUD, the kill and its loot. |
| `Attacks.Yama.js` | His rotation, standard attacks and the specials of phases 1 and 2. |
| `Glyphs.Yama.js` | The glyphs: lighting, absorbing, immunity. |
| `Hazards.Yama.js` | Shadow waves, fire streaks and phase 3's Shadow Crash. |
| `Flares.Yama.js` | The void flares. |
| `Judge.Yama.js` | The phase change, the stepping stones, the Judge of Yama and the way back. |
| `PhaseThree.Yama.js` | Phase 3's turns. |
| `Contracts.Yama.js` | His contracts: Read, signing, the overlay, what a contract does to the challenger, the reward, the Purifying sigil. |
| `Hits.Yama.js` | The damage helpers: styled hits through prayer, burn, poison, roots, map animations. |
| `Commands.Yama.js` | Developer commands for testing. |

## The way in

| Step | What happens | Source |
| --- | --- | --- |
| Chasm (30236), Enter | The pick-up animation (827) a tick after arriving, the move to the Chasm's top floor (1435, 10077, 2) a tick later. A row in `plugins/world/data/loc-teleports.json`, with the Chasm's lifts. | capture |
| Chain shortcut (56242) | Already in `agility-shortcuts.json` (83 Agility). | capture |
| Voice of Yama, first talk | The Wiki's first-time transcript. As its menu comes up, varbit `chasm_voice_progress` (16284) goes to 2, which turns the Voice into the variant with Travel and Join. "Enter Yama's domain." / "Stay." | capture |
| Later talks | "Proceed or begone, human..." and the same menu. | capture |
| Travel | Straight into the domain. | capture |
| Join | Duo fights aren't in yet: "Yama does not yet accept challengers in pairs. Return alone, mortal." | ours |
| Entering | "You enter Yama's Domain." in a box with the fade out (`fade_overlay`), the minimap off a tick later, the move two ticks in (to (1503, 10050) in the copy, facing north), music 280 ("Sign Here", unlocked), then the fade in with the box again; the fade and the busy flag go when the player continues. The multiway indicator comes on. | capture |
| The instance | 11x7 chunks from chunk (181, 1256): every chunk of plane 0 and 36 of plane 1, unturned, as the capture's `rebuild_region` lists them. The Judge's arena is inside it. | capture |
| Glowing portal (56249), Leave | Back to the Voice behind the same fade, "You leave Yama's Domain." | Wiki (the portal); ours (the message and timing) |

Logging out in the domain, or a server stop, puts the player back by the Voice.

The Voice of Yama stands still (`wanderRadius` 0). The Chasm's NPC spawns (`npc-spawns.json`) were one plane too high: the Voice, the black demons and the lesser demons stood a floor above where the captures show them. All 45 now stand on the captured planes (black demons and the Voice on 0, greater demons on 1, lesser demons on 2).

## Yama on his throne

The throne NPC (123) shows Yama (124: Talk-to, Challenge) while varbit `yama_throne_state` (16286) is 0, and an empty throne (14157) during a fight.

| Talk-to | Variant (Wiki transcript) |
| --- | --- |
| Never offered the contract | First time: his questions, then the contract. |
| Offered, not signed | After backing out. |
| Signed, after a fight | After battle: victorious, defeated or escaped, once. |
| Signed | "Welcome, [name]. Have you come to challenge me?" |

The contract is offered once Yama says "Sign right here.", signed when he answers the second "Yes." ("Excellent... Challenge me when you are ready"). Challenge before signing plays the "right-click Challenge" variant. "Do you keep any record of our fights?" ends without the hiscores interface (not in tsps).

## The fight

| Tick | What happens | Source |
| --- | --- | --- |
| 0 | Yama on his throne snaps his fingers (12154, spot 3278); flames (56264) close the arena's mouth at (1502-1504, 10067). | capture |
| 2 | Yama (14176) appears at (1501, 10076), facing north (12156, spot 3279). | capture |
| 5 | He can be attacked: the throne empties (`yama_throne_state` 1) and the boss HUD shows his 2,500 hitpoints. | capture |
| 7 | The glyphs light up. | capture |
| 10 | His first attack. | capture |

### Leaving mid-fight

The flames (56264) on the arena's mouth: Pass asks "Flee the fight? Yama will count it as an escape." (Yes, flee. / No.), Quick Pass doesn't. Either walks the player through to the south side and ends the fight as an escape: Yama back on his throne, the glyphs out, the flames gone. Teleporting or logging out does the same. No source has what OSRS does here; it's ours.

### Phases 1 and 2

| What | How | Source |
| --- | --- | --- |
| Speed | An attack every 8 ticks. | capture, Wiki |
| Rotation | One standard attack in the opening element (fire or shadow, at random), then a special of the other element, after which his standard attacks take that element; then three standard attacks and a special, each special the other element from the last. | capture (79 kills), Wiki |
| Void flares | Stand in for one shadow special a phase: the 2nd or 3rd shadow one if the phase opened with a shadow special, the 1st or 2nd if with fire. The element stays. | Wiki, capture |
| Standard attacks | A swing at an adjacent player (12146, landing a tick later), else magic for fire (12144, spot 3246, 3247 on the player) or ranged for shadow (12144, spot 3243, 3244), landing 3 ticks later. 46 at most; Protect from Melee lets 6 through, the other prayers block it all (a prayer lets a share of the roll through, rounded down: 14% of a swing; captured: 70 prayed casts all hit 0). They can poison (from 20). | capture, Wiki; how often he poisons (1 in 4) is an estimate |
| Stance | After a melee hit he chases the player (magic defence -30); after magic or ranged he stands his ground (+60). | Wiki |
| Phase 1 specials | Fire: a flaming rock from above (12145, spot 3253, projectile 3254), landing 6 ticks later and setting the player alight (burn 10). Shadow: a shadow spike (12145, spot 3256, projectile 3257), 6 ticks, draining prayer. | capture; their 46 max and the prayer drain (a third of the damage) are estimates |
| Phase 2 specials | Meteor Strike (12148, spot 3270, the meteor marker 14182 two ticks in, the blast at six): death within a tile of its centre, 80 two tiles out, 40 three out, nothing further; burn 8. Shadow Stomp (12148, spot 3259, projectile 3260 two ticks in, the hit at five): up to 80, rooted 2 ticks, prayer drained. | capture; Wiki infobox and contract table (the strategy page still says 60) |
| Overheads | His lines with Meteor Strike and Shadow Stomp (and the phase 1 specials), from the transcript. | capture ("Colabi, infernus"), Wiki |
| Layout | Arena floor, glyphs, flare tiles: `plugins/bosses/data/yama.json`. | capture |

#### Glyphs

Five 3x3 floor glyphs light up two ticks after a phase starts (capture): the three by the throne and to the south in the element of the phase's first special, the two at the sides in the other (`floorkit_summoning03_full01` shadow, `full02` fire). A player on a glyph's centre absorbs it a tick later: "You absorb a Glyph of Fire.", the immunity spot animation (3280 / 3281), the glyph going out for the phase, and 10 ticks of immunity to its element ("The Glyph of Fire fades away." at the end). While immune, attacks and flares of that element do nothing ("The Glyph of Fire absorbs the damage from the attack."). A glyph of fire burns for 12, 9, 6 or 2 by how close Yama stands to it; a glyph of shadow drains as much prayer (Wiki). The glyphs go out at the phase change.

#### Hazards

Before every special but the phase's first, in turn (capture):

- **Shadow wave**, 10 ticks before: a diagonal wall sweeping the whole arena from the south-east or south-west, 2 tiles a tick (each tile's spot sent at once with its delay, 15 cycles a step: `vfx_shadow_wall_03` from the south-east, `_02` from the south-west, a step behind its mirror). On a tile as it passes: 16-20 and the protection prayers go off (Wiki: up to 20). Phase 2 sends both corners.
- **Fire streaks**, 9 ticks before: 8 rows (12 in phase 2) lit at their east or west edge for 3 ticks, then crossing at 2 tiles a tick. Walking through is safe; standing in one burns and binds (Wiki). Its 10 damage and 2-tick bind are estimates.

#### Void flares

Captured (rsprox 3285, 3340 and the phase 3 recordings below):

- Flares take four tiles in turn, (1510,10081), (1498,10073), (1495,10081), (1507,10073), from a random one; the turn carries on through the phases and is shared by pairs and single flares.
- A flare spawns with 12135 and can't be attacked until its charge bar (headbar 75) shows 3 ticks later (the earliest hit on one in the recordings is 4 ticks in). Two ticks after the bar is full it explodes (12136, a red or blue spot): the bar runs 630 cycles in phases 1 and 2 (26 ticks from spawn), 600 for phase 3's pair (25) and 360 for the flare a swing summons (17).
- The explosion heals Yama on that tick and hits the player a tick later. Wiki: 42-45 at full health (23-25 in phase 3), less as the flare is hurt. Captured: 1 less for every 4 hitpoints it has lost (11 from a flare on 16 of 71, 16 from one on 28 of 140), and the heal is the hit x 8 / 3, rounded down (9 explosions). Recorded difference: three full-health phase 3 explosions were 23, 25 and 27; the Wiki's 23-25 is used.

In phases 1 and 2 a pair is one fire and one shadow. A glyph of the flare's element blocks it. 140 hitpoints (Wiki). The heal (36 at full) is an estimate from the captured heal splats. Magic and standard ranged weapons always land their max hit on a flare (Wiki), the spell's own max: two Dark Demonbanes from a purging staff under Mark of Darkness, not one Undead Grasp. Flares take 200% of demonbane's effect and Yama 120% (Wiki), for demonbane weapons and spells alike: the plugin sets `combat:demonbane-vulnerability` on them, which `Demonbane.EquipmentEffects.js` and `CombatSpells` read.

### The Judge of Yama

At his next attack after 66.6% (1,666) and then 33.3% (833):

| Tick | What happens | Source |
| --- | --- | --- |
| 0 | Yama says one of his lines and slams the ground (12147, spot 3276). Flares and hazards go. | capture |
| 2 | The player starts to fall (12149); the glyphs go out. | capture |
| 4 | The HUD goes, the screen fades out. | capture |
| 6 | The player lands face down by the stepping stones, (1479, 10077) (12152, spot 3275); varbit `yama_transition_phase` 1; the Judge (14180) at the corridor's far end, praying Melee and Missiles (head icon 7). | capture |

- **Stepping stones** (56246, Jump): from where the player stands to any stone within 3 tiles (any way: ahead, two across, along a row), one jump a tick (12196, exact move over 27 cycles, sound 2461). (capture) Rsprox 3285 (104 jumps): the player is on the stone in the first update after the click, with the slide from the old tile in that same update, and the next jump can come on the next tick (78 did). Two clicks in one tick made one jump. Every captured jump is within 3 tiles; 6 away from a stone is "I can't reach that!" on the click's tick (t5013), and a stone out of reach from the landing walks the player towards it (t5007: a tile north, 4 away, no jump), so the Jump is an approach op of range 3. A click on the player's own stone does nothing (not captured on its own). The slide faces the stone: 1024 straight ahead, 1129/919 one tile across, 1216/832 two across. Wiki: a crossing "with no tick loss" beats the Judge's third attack. Tested in `tests/yama-stepping-stones.test.cjs`.
- **Fire surges**: while the player crosses, the Judge casts (69) every 4 ticks and two fire surges (13507) start at its end of the corridor, walking a tile a tick (up to 30 on the player's tile, spot 1466). (capture; the Wiki says 5 ticks) A water spell always lands its max hit on one and puts it out (Wiki: Yama/Strategies); other attacks are refused. Its 100 hitpoints and the refusal message are estimates: the cache gives it none.
- **On the platform**: a fireball every 5 ticks at the player's tile (1446 marking it, projectile 2855, 2856 as it lands 4 ticks later): 18-22 there, 13-18 to the Judge if it lands under it; the cavern shakes on its 5th and 13th (5-7). (capture, Wiki)
- **Its prayers**: Missiles always, Melee until hit by magic, then Magic until hit by melee (head icon 6). Every other hit lands at its max. (Wiki)
- **Its death** (9042, sound 5023): five ticks later Yama is back in the centre, the player falls and lands in front of the throne, (1504, 10086), and the next phase starts three ticks after that. (capture)

### Phase 3

Yama stays in the centre and attacks every 7 ticks, alternating ranged and magic from the element of the glyphs that were more abundant in phase 2, or swinging at an adjacent player, which summons a void flare (Wiki). Protection prayers let 22 of a swing and 3 of a cast through (Wiki): 48% and 8% of the roll, rounded down (captured: 22 prayed casts hit 0, 1 or 2; two prayed swings both 19). His defence bonuses rise (Wiki infobox).

**Shadow Crash** (captured): three rocks in a line through the player (`vfx_player_yama_falling_rock_impact01`, the sides 3 tiles away; diagonal 2), cardinal, diagonal, cardinal, 3 ticks apart from 2 ticks after his turn; 3 ticks after each, their shadows close in on the middle in a bowtie (7 wide 3 tiles out, then 5, 3, the centre), up to 20 on it (Wiki). A step to the side of the centre is safe.

His turns (captured: 73 phase 3s in rsprox 3285, 3340, 788, 799, 3284, 3347, 3386 and 3389; the first is 10 ticks after `yama_transition_phase` returns to 0), 10 a cycle:

| Turn | What |
| --- | --- |
| 0, 7 | A Shadow Crash in place of the cast: his cast animation (12144) with no spell. |
| 3 | The same in the first cycle; from the second the crash comes beside a cast. |
| 8 | Two flares (71 hitpoints, Wiki). |
| 1, 3, 4 | A shadow wave from both corners at once; the first cycle has only turn 3's. A cycle's later waves cross a column east or west at random (Wiki). |
| any | A swing at an adjacent player cancels that turn's crash and summons one flare. |

The element changes with each real cast only.

## Contracts

Sources: Wiki (Yama#Contracts, the contracts' pages, Purifying sigil); rsprox 799 (the five sigil contracts and Shard), 3347 (Oathplate), 3386 (Catalyst, Familiar), 3389 (Familiar, ten times), 3431 and 800 (Read). The recordings are from an event world; where they and the Wiki disagree the Wiki is followed and the difference is listed below. Numbers are in `yama.json` under `rules` (the plain fight) and `contracts` (the baseline every contract shares, then each contract's own).

**Read** (captured): `yama_contract` (915) with the terms on components 10-15 and the reward on 17. Shard, Worm and Harmony have no recording; their lines are the Wiki's.

**Signing** (captured): a contract used on Yama on his throne plays the transcript's "Using items on Yama: any contract" talk. At "Yes." the contract leaves the inventory with "The <contract> burns up and Yama breathes a contented sigh...", the throne says "Good luck." and the fight starts as a Challenge does (same ticks). Oathplate Acquisition asks for the piece first: the skillmulti menu (mode 33), then "You picked Oathplate Legs, are you sure?" as an item box. The contract is spent there: a death or an escape loses it (Wiki, captured).

**Overlay** (captured): `yama_contract_fight` (914) on the atmosphere overlay with script 7879 (the contract, a model: 56228, 56230 or 56227), from the signing tick; sent again 8 ticks after each fade of the Judge's trips, whose fade uses the same slot. On the kill it closes with "<contract>, fulfilled." before the success count; on a death or an escape it closes with the fight.

**Every contract** (Wiki unless said): 7-tick attacks, 53 at most, his contract levels (attack 400, strength 402, defence 247, ranged 241, magic 275), the phase changes at 75% and 50% (captured), the Judge's fireballs two at a time every 3 ticks. Captured: phase 3's turn-3 crash comes beside a cast from the first cycle, and all three waves come in the first cycle (7, 22 or 23, 29 or 30 ticks in).

| Contract | Rules | Reward |
| --- | --- | --- |
| Divine severance | A protection prayer goes off once it has been on for 2 ticks; prayers block his standard attacks outright; phase 3's flares have 81 hitpoints, and one more of 81 comes every 20 ticks beside the usual ones (captured: rsprox 799); an explosion kills. | Purifying sigil (right), the contract again |
| Bloodied blows | 3,000 hitpoints; four flares, two of them hurt; a hit on a flare still always lands, but not always at its max; 5% of a cast through prayer in phase 3; Wretched Strength: the challenger's hit on Yama or a flare is at least their max x the percent of health they miss, his roll grows by the percent of his own; a second pair of flares on turn 3. | Purifying sigil (middle), the contract again |
| Glyphic attenuation | 2,875 hitpoints; +80 crush defence (+108 in phase 3) and +666 otherwise; a glyph protects for 3 ticks and burns or drains three times as much; the prayer bonus adds 1.55% damage a point and speeds the prayer drain up (a point per 60 - 2 x bonus of drain effect, 40 at least). | Purifying sigil (bottom), the contract again |
| Forfeit breath | 1% run energy every 4 ticks (25 units a tick, and none comes back by itself) and 1% per point of his damage; at 0% the challenger dies; phase 1 has phase 2's waves and streaks. | Purifying sigil (top), the contract again |
| Sensory clouding | 17% of a cast through prayer in every phase; he chases in every phase; an explosion kills (food eaten as it lands doesn't save the challenger); weapon ranges are halved. | Purifying sigil (left), the contract again |
| Oathplate, Shard, Catalyst, Worm, Harmony acquisition | Healing and prayer restoration halved; four flares in place of two, two of them on half their hitpoints in phases 1 and 2, and four in phase 3 too (captured: rsprox 799, Shard); Shadow Crash has five crashes. Shard: his standard attacks take a random element. Worm: phase 3's flares have 140 hitpoints. | The chosen oathplate piece; 45 shards; 2,000 aether catalyst; 250 diabolic worms; the soulflame horn |
| Familiar acquisition | 17% of a cast through prayer in phase 3; phase 3's flares have 81 hitpoints and one more of 81 comes every 20 ticks through the whole fight; phase 1 has phase 2's waves and streaks; food and potions heal and restore prayer by nothing (other healing is left alone: Wiki, "via consumables"); special attack energy returns twice as fast and special attacks always hit. | His loot as usual, Yami at 1/100, the contract again |

The sigil contracts also have two standard attacks before a special in place of three, and phase 1's specials land a tick sooner (Wiki, the contracts' pages; Yama/Strategies puts both on every contract, which is not followed). A reward contract leaves its reward in place of his standard loot; the unique and tertiary rolls stay (Wiki: uniques can drop from any contracted fight; rsprox 799: a dossier beside the reward on its six contract kills). The five sigil pieces, used on one another with all five carried, make the Purifying sigil (Wiki). Captured (rsprox 799, tick 4877): the item box "The sigil stitches together as the pieces touch, ...", the player's sequence 4462 with spot 759 and sound 140, and the sigil in the used piece's slot.

Recorded differences (the Wiki's value is used):

- Glyphic's glyph protection: the fade message came 2 ticks after the absorb in rsprox 799; Wiki 3.
- Forfeit's run energy fell 26 units a tick in rsprox 799 (183 packets), with no natural restoration; the Wiki's 1% every 4 ticks is 25 a tick, which is used, a tick at a time.
- Bloodied's phase 3 casts through prayer fit 6% in the scim.gg captures; Wiki 5%.

## Estimates

- The way out through the portal: its message and the fade's timing are ours.
- The Voice's lines about held items and the fee.
- The phase 1 specials' max hit (46) and the shadow specials' prayer drain (a third of the damage).
- How often he poisons (1 in 4).
- The fire streaks' damage (10) and bind (2 ticks); the waves' 16-20.
- The shares a prayer lets through (14%, 48%, 8%) are fitted to the Wiki's maxima and the captured hits.
- Contracts, from the scim.gg Yama simulator's captures where the Wiki gives no number: waves 28-35; 12% of a phase 3 cast through prayer; an explosion of 8-17 plus 7/16 of the flare's hitpoints; Sensory's 17%; Glyphic's 1.55% a prayer point and its drain resistance; Wretched Strength's arithmetic; Bloodied's second pair of flares; Divine's flare every 20 ticks.
- Contracts, ours: Familiar's share through prayer (Sensory's 17%) and its flare every 20 ticks (Divine's captured interval); the hurt half of Bloodied's flares start on half their hitpoints; a lethal explosion is still blocked by a glyph of its element; the second Judge fireball follows the first by a tick; the prayer bonus's damage applies to hits on Yama and his flares; under the acquisition contracts the halved healing also stops natural hitpoint regeneration; the burn and fulfilled lines print the contract's current name (title case since the 19 August 2026 rename; the recordings, rev 234-235, have the older lower-case names); a set of four flares alternates fire and shadow, hurt ones included; the acquisition contracts cut all healing and prayer restoration, not only a consumable's; the line when a sigil piece is used without all five; a contract held out before Yama's own is signed gets his offer of that one, as Challenge does.
- The Judge's fire spells' 100 hitpoints and the message when attacked without a water spell.
- Meteor Strike doesn't disable run, and the phase change doesn't show the camera shake.
- Fleeing through the flames (Pass, Quick Pass) and the Voice's Join line.

## Not in yet

- Duo fights.
- Contract rules the Wiki lists that are not in: under the acquisition contracts, Shadow Crash through the whole fight (here in phase 3 only) and more frequent waves and streaks; Oathplate's and Harmony's shadow pool left by the centre fireball; Shard's stronger incantations; Glyphic's disabled ruby and diamond bolt effects; Divine's continuous flares counting as specials for the next glyph attack; the sigil contracts' faster glyphs; Familiar's doubled energy for Death Charge and surge potions, and its phase 2 hazards a phase ahead; Forfeit's doubled phase 2 hazards; more frequent phase 3 flares under the acquisition contracts; the custom contract started with 100 noted pineapple pizzas. Each needs a recording of its timing first.
- What the Purifying sigil is then used for.
- Chat heads' expressions (the dialogue plays with the calm head).
- The hiscores interface from "Do you keep any record of our fights?".

## Testing

`node --test tests/yama.test.cjs tests/yama-contracts.test.cjs tests/yama-lockbox-overflow.test.cjs`

Developer commands: `::yamahp <hitpoints>` (1666 or 833 reach a phase change at his next attack), `::yamakill` (a hit of his remaining hitpoints from the player, in phase 3), `::yamajudgehp <hitpoints>`, `::yamajudgekill`, `::yamacontract <divine|bloodied|glyphic|forfeit|sensory|oathplate|shard|catalyst|worm|harmony|familiar>` (hands the contract over; use it on Yama).

Developers take no damage and keep everything on death. `::mortal` turns both off for the session (and back on), to test deaths and the Voice holding the items.
