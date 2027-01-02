# The Inferno

`server/plugins/minigames/Inferno.plugin.js` runs the minigame: `inferno/Run.Inferno.js` (the arena,
waves, supports and Jads), `inferno/Monsters.Inferno.js` (each creature), `inferno/Zuk.Inferno.js`
(wave 69), `inferno/Entry.Inferno.js` (the chasm in and out), `inferno/CombatAchievements.Inferno.js`
(the tasks and the run's length), and `inferno/CapeExchange.Inferno.js` (TzHaar-Ket-Keh's gamble).
Rules come from the OSRS Wiki (<https://oldschool.runescape.wiki/w/Inferno>,
<https://oldschool.runescape.wiki/w/JalTok-Jad>, <https://oldschool.runescape.wiki/w/TzKal-Zuk>,
<https://oldschool.runescape.wiki/w/Yt-HurKot>) and, where the recordings disagree, from the
recordings. A tick is 0.6 s.

## The recordings

Five RSProx files from four live runs (rev 243, December 2026): the first run, wave 1 to the cape,
recorded in two files because a logout was requested during wave 65 (waves 1-65, then 66-69 from the
next login); a third run to wave 5 where two pillars were crushed and a second jump-in was made; a
fourth to wave 9 with the blob pinned at (2273,5348) and the player attacking from five directions,
one Jal-ImKot digging 11 times; and a fifth to wave 8 repeating that with the blob at (2266,5338).
Six runs of ours were recorded the same way, the last with the whole of this parity pass in and taken
to the cape (waves 1, 2, 62, 63 and 66-69, Zuk killed).

## The arena

- **The way in** is a leap, not a teleport: two force-movement waypoints at client cycles 15 and 255,
  which arcs the player over ~8 ticks. Landing animation 4367 on (2270,5344), the arena's centre;
  leaving puts the player near (2495,5113), within 2 tiles.
- **The three rocky supports** are 3x3: `rocky_support_multi` 30353 at (2257,5349), 30355 at
  (2274,5351) and 30354 at (2267,5335).
- **Spawning.** A wave's creatures take the recording's nine tiles, one per creature and no tile twice
  in a wave, at random: (2258,5353), (2260,5347), (2262,5335), (2258,5330), (2272,5330), (2280,5333),
  (2280,5346), (2279,5353), (2273,5341). All 189 wave-start spawns of the first run landed on those
  nine, each of the five creature types using every one.
- **The arena stays in view.** The NPC view distance is 64 inside it and given back on leaving; live
  never drops a support or a healer from the client's NPC list, and ours dropped them at 14-16 tiles.

## Waves

- **A wave ends with the last body.** The next wave comes 6 ticks after that removal tick, not after
  the killing hit, and every completion sends "Wave completed!", the song to silence (147) and jingle
  76 - wave 66's included, before the pillars come down.
- **The track restarts.** The Inferno track (500) comes back 8 ticks after the completion, two after
  the next wave's message, and is replayed every ~501 ticks (live's samples: 501, 501, 503), so a long
  wave's music never stops. Both jingles clear the session's track first, so they carry no song of
  their own. This is Area mode, the mode of the recordings; on Single and Shuffle the player's own song
  goes on, and plays again after each jingle (ours; not recorded).

## Monsters

- **Jal-Ak** splits on the tick its body is removed, never on the killing blow, with the trio's first
  attack 3 ticks later. The formation follows `AKREK_BUCKETS` (11 direction cases for the player's
  offset from the blob's south-west tile) and `AKREK_CHAINS` (an ordered fallback per case): each
  AkRek takes the first tile of its chain that is free and the first anyway once it is exhausted, so
  Ket and Xil stack in the east as live's do. Replayed over the recordings' 56 splits it lands 46/56
  with the pillars, the player's tile and the recorded occupancy fed in (43/56 without them). The trio
  faces the player as an entity every run tick - live's `facing player=` blocks - so the client turns
  them as the player moves, and they keep that facing while they walk. With its whole chain
  blocked it takes the first tile anyway, unless that is inside a support or the wall (nothing could reach it there
  and the wave would never end): then the corpse's own tile.
- **Jal-Zek's revive** is one tick: the line "Jal-Zek uses his power to trigger the rebirth of a
  fallen foe.", animation 7611, `zanik_resurrection` (1095, range 10) and the spawn at the tile it
  faces. Its next attack is 8 ticks out, and it holds the corpse facing until one tick before it.
  `tzhaar_heal` (444) is a *map animation on the revival tile* at height 150, not a spotanim on the
  creature. The odds are the Wiki's 1/10 per attack with no cooldown (one recorded
  wave revived twice 20 ticks apart), and only this wave's dead can be raised. A revive plays no attack
  sound, and a plain hit on a mager plays 7609 (`jalakxil_ready`, 52 cycles of delay), not the
  resurrect sequence: 7699 and 7703 carry no block animation in `npc-combat-defs.json` so the engine
  cannot add one.
- **Jal-ImKot's dig clock** is 50 ticks after it appears - the wave's opening or its own revival, the
  four recorded revived diggers all dug at revival + 49 - then 40-60 between digs, and every swing it
  makes past its first 30 ticks re-arms it, so one trading blows never goes down. No recorded dig
  caught a digger swinging: all 24 came 26-39 ticks after its last attack.
- **Its rise tile** is its north-east tile on the player if that fits, else south-west, else
  north-west or south-east, checked against the pillars and the arena, and read from the player's tile
  one tick before the dig, not at the rise. The rise is `NPC.telejump` on the dig's third tick, so
  animation 7601 and `mole_burrow_up` (1644) land with it; the meleer then holds that tile for the
  three-tick animation before stepping off - a random cardinal step a tick, as any NPC over its
  target takes, so it can stay over the player a few ticks - and its first attack is rise + 9 (see below).
  `mole_burrow_down` (1641) plays on the dig. Both burrow sounds are area sounds of range 10.
- **Jal-MejRah** attacks at 4 tiles (the Wiki's "only 4 squares"). Each bite drains 3 run energy (the
  Wiki's "3 run energy per hit") on its attack's tick, not as it lands, unless Protect from Missiles
  covers it: the drain goes by the engine's own prayer read for the bite, after that tick's clicks.
  Live, both runs: none of the 105 bites under the prayer drained, each of the 74 drains came on its
  attack's tick and none on its landing tick, the prayer switched on during the attack's tick stopped
  all 18 such drains and switched off during it let all 9 through. A bite that lands drains one point
  off every combat stat on a chance - the Wiki's "a chance to drain all combat stats by 1 on every
  successful hit" - and the bat keeps nothing for itself. A missed bite drains no stat; run energy goes
  either way ("every hit").
- **Jal-Nib** nest in the 3x3 centred on (2266,5346), at most two per tile, facing south, and walk to
  a support at once. Each wave's nibblers take the standing supports in turn; with every support down
  they go for the player instead. Their attacks on a support are audible (`lavabeast_attack` 595, area,
  range 7, at the nibbler); the 597 belongs to the player's hits on the pillar, which the engine sends.
- **Projectiles.** Every creature's shot uses its recorded tuple - start cycle, angle, progress, start
  and end height in the packet's quarters - and flies 8 cycles a tile, not the engine's default. Jal-Zek
  28/0/32/400->124, Jal-Xil 60/16/0/256->124, Jal-Ak 28/16/32/160->124 on magic and 10/16/32/160->124
  on a rock, AkRek-Mej 28/16/32/80->124, AkRek-Xil 10/16/32/80->124, Jal-MejRah 10/16/128/200->124.
  The impact graphic goes out with the cast, delayed by the flight, and the hit is queued with the
  cast to land `floor(cycles / 30)` ticks out: of the 1,515 recorded shots whose flight is not a whole
  number of ticks, 1,512 splat on the rounded-down tick and none on the rounded-up one alone.
- **Protection prayers are read on the attack's tick**, as for most monsters: the shot is queued as it
  is fired, so the engine reads the prayer then (after that tick's clicks), and whatever is up as it
  lands does not matter. Live, over every creature's shots: a prayer up on the attack's tick and down
  by the impact blocked all 492 such shots; one up at the impact only let 18 of 34 through for damage.
  This is what makes off-tick flicking between a Jal-Xil and a Jal-Zek work. Jal-Ak picks its style
  off the prayer up three ticks before its shot (the Wiki's "3 ticks before each attack"; live: 226 of
  226 shots), then that shot is blocked or not by the prayer up as it fires, like the others. JalTok-Jad keeps its own
  rule (below): its shot leaves three ticks after its tell, and the prayer is read then.
- **Attack sounds are per style**, with the delays live sends: Jal-Xil's `snipe` (598) delay 50 when
  shooting and 0 when swinging; `magmaquiris_attack` (595) on the blob family's magic and melee, nothing
  on a rock; AkRek-Mej 595 with `barrage_impact` (3528), AkRek-Ket 595, AkRek-Xil's `rock_impact`
  (3403); `magma_bite` (291) delay 15 for the bat. Four ids (7693, 7694, 7695, 7698) lose their
  `attack` entry in `npc-combat-sounds.json` so the engine cannot play a second sound beside the
  method's, and 7702, 7703 and 7704 gain death sounds (`magmaquiris_death` 599, `dragon_death` 409).
  Both come from the table's generator, not from the file: `mine-npc-combat-sounds.mjs` scopes those
  ids for the three attack sounds it no longer mines (`SCOPED_SOUNDS`), and a re-mine fills the three
  summoned forms' missing death from the wave monster they are a form of (`SOUNDS_LIKE`).

## JalTok-Jad

- **Wave 67** has one Jad at (2265,5347): first attack 4 ticks after it spawns, cadence 8, five healers
  at half health. **Wave 68** has three, spawned on one tick at (2274,5346), (2268,5335) and
  (2265,5347), first attacks at +4, +7 and +10, cadence 9, three healers each. A melee swing delays only
  the attack that follows it (4 ticks), not the cadence.
- **Yt-HurKot** are called once, when a Jad first drops to half health, and never respawn when it heals
  back to full. Each heals on its own 4-tick clock for 15-24, staggered a tick apart at spawn, and the
  heal puts `tzhaar_heal` (444) on the *Jad* at height 256, where live draws it.
- **They stand beside the Jad, never on it.** A healer walks to the tile just outside the 5x5 body on
  the side it is already on, and heals from 2 tiles out. Live's 566 recorded healer tiles put none of
  them inside a Jad's footprint (16 of its 17 healers never came closer than one tile) and its 53 heals
  came 38 times from one tile and 15 from two; a five-healer Jad challenge adds 15 more, 12 from one
  tile and 3 from two, each with `tzhaar_heal` (444) on the Jad that tick. Routing them at the Jad's own
  tile, which is what the Fight Caves routine here does, walked them onto it. Their head is the Jad's
  from the spawn on and stays there - live's 166 healer `facing` blocks carry no reset - which takes a
  held entity facing, since the engine clears a plain interaction once its target stands more than two
  tiles off.
- **A healer drawn onto the player never heals its Jad again**, even perched at melee distance of it:
  what makes "run through Jad to trap the healers behind" work. The recording ends every healer's
  healing for good on the tick the player's hit lands - the three that healed stopped at once (healing
  on 146-174, 148 and 148-168, then hit for 56, 40 and 17), and the other two never healed at all (one
  hit at 155, one only ever aggroed).
- **They die with the body.** A Jad's death animation plays, and 6 ticks later its removal and every
  healer's go out on the same tick; ours used to drop them on the killing blow.

## Wave 69 and TzKal-Zuk

- **The transition** is a staged 22 ticks: the message box 10 ticks after wave 68 completes, the fade
  and silence, the teleport to (2271,5356), the camera turned north (`cam_lookat` (2268,5368) at
  height 140, `cam_moveto` (2275,5347) at 1000, rate 100), the roof and TzHaar-Ket-Keh's held line, Zuk
  and the glyph, the two walls falling with their explosion, the roar, then the cutscene off with
  `Wave: 69`, the chatbox shut, the walls as fallen rocks (state 3) and the health overlay.
- **Zuk** attacks first 21 ticks after he appears, then every 10, and every 7 once he is enraged at 240
  hitpoints, with his own line. His first summon set lands 80 ticks after he appears, after the glyph
  has completed a rotation. His own hit reaction (`zuk_defend` 7565) is delayed by the recorded
  weapon's flight, `5 x the player's chebyshev distance + 36`.
- **His health bar** over his head is headbar 22, 160 wide (the Corporeal Beast's), not the default
  0 the rest of the Inferno has.
- **The fireball is decided as it is fired.** Covered at the launch, it is locked onto the glyph and
  nothing in flight changes it; exposed, it flies at the player wherever they go. The flight is
  measured off all 116 recorded fireballs: start 50, end `10 x the muzzle-to-player chebyshev + 16`,
  height 390 to 124, with the glyph's block animation (7568, carrying the flight as its delay) and the
  hit sound riding it. Every attack sends `fireblast_cast_and_fire` (155) at the muzzle (2271,5367) and
  `fireblast_hit` (156) at the impact.
- **The Ancestral Glyph** rests and sweeps on row 5360: west first, a 60-tick period, five ticks at
  rest at the centre before its first sweep and three at each wall (the movement queue eats a tick of
  each: live's six and five position-ticks), so Zuk's attacks meet it at one of six anchors (x 2257,
  2263, 2267, 2273, 2277, 2283) and the Wiki's four safespots (2260, 2266, 2276, 2282 at y 5358) hold.
  Its cover is the middle +-2 on rows 5356-5358, the Wiki's 5x3 section. The glyph itself carries 600
  hitpoints and Zuk's own attacks do not wear it down; the fighters he summons go for it before the
  player.
- **His healers** - four Jal-MejJak at 240 hitpoints, with the enrage line - drop their blasts 5-8
  tiles in front of themselves, each landing as `wild_falloff_meteor_blast` (659) on its tile with
  `fireblast_hit` (156) at range 8, and a blast already in the air still lands past its healer's death.
  They face Zuk while healing him, turn to the player when first aggroed, and that turn stops the
  player's attack on them.
- **His death and the exit.** The death block waits for his death animation's tick - the health HUD
  closes, the run's length is paid, silence and jingle 76 play - and the exit 5 ticks later carries the
  jingle once more. Zuk and the glyph stay until that exit. No "Wave completed!" line: the cape and
  16,440 TokKul are handed over by TzHaar-Ket-Keh, and Jal-Nib-Rek rolls at 1/100.

## A TzKal-Zuk Slayer task

- **The task** comes from Hot Stuff's offer once the player has killed Zuk ([slayer.md](slayer.md)).
- **Every creature of the run counts as on task** (`slayer:on-task-match`, by `__infernoRun`): the Slayer
  helmet's bonus, and each kill's own Slayer XP without taking a kill off the task (rsprox 198, a Leagues V run, x16).
  That is the creature's hitpoints but for two: Jal-Ak gives 41 (40 hitpoints; varbit 13670 on 189 recorded kills, as
  rsprox 183 tick 242) and Jal-ImKot 81 (75 hitpoints). 81 is the Wiki's value: varbit 13670 reads 80.6 on every
  recorded Jal-ImKot kill (rsprox 227/1754 tick 14443), a difference under 1 that is left as it is.
- **Without a task**, a Tzkal slayer helmet boosts as it would on one, here and in the Fight Cave, once the player has
  shown one to TzHaar-Ket-Keh (Wiki: Tzkal slayer helmet (i), Transcript:TzHaar-Ket-Keh; `SlayerHelmet.Inferno.js`). It
  gives no Slayer XP and no better pet chance, and it stops while the player no longer has the grandmaster points. No
  recording was found, so these are ours: he endorses as his "Very well." line is continued past (not if he is gone, the player is dead or they are more than 5
  tiles apart by then), for good, shown a helmet
  again he says it all again, and he takes a plain helmet as well as an imbued one (Combat Achievements says "When imbued").
- **Zuk gives 101,890 Slayer XP**, not his 1,200 hitpoints, with "You are granted an extra reward of 100k Slayer XP
  for slaying TzKal-Zuk." (rsprox 199: one drop of 101,890 x16, on the tick of his kill count line, after it). The
  credit comes with the kill count line through `slayer:credit-kill`, and his death event gives no second one.
- **A lost run ends it** - a death, the leave prompt, the escape crystal, or being moved out of the arena by
  something else (a command teleport, another plugin's move: the run is over, `player_in_inferno` 0 and the
  task gone, as in the Fight Caves' area hook) - without using points: "You no longer
  have a slayer task as you left the Inferno." (ours, the Fight Cave's line; no recording loses a task). A win takes
  one kill off a task of 2 or 3.

## The run's length

On Zuk's killing hit, the run's `Duration:` goes out - h:mm:ss over an hour, with centiseconds when
precise timing is on - against the player's best, then the kill count. `(new personal best)` is only
said when the run beats the best that is saved: `inferno:best-ticks` and the run's clock are persistent
attributes, so a kill after a logout, or a run resumed after a pause, is measured against the record
and not against nothing. Live's own resumed run reports `Duration: 1:59:05` for about 21 minutes of
play: its clock spans the pause, and so does ours.

The clock is saved as two numbers, neither of which is a process cycle (those restart at 0 with the
server, which made the duration, and any best cut from it, whatever the two counters happened to
differ by): `inferno:elapsed-ticks`, the ticks the run had run for, and `inferno:paused-at-ms`, the
epoch millisecond they were counted at, both written together at every wave's end and when the run is
put away. On the next login the ticks spent logged out are added to them, 600 ms a tick, so the printed
length is the whole span from the run's first wave - the 1:59:05 above, not its 21 minutes. They go
together because a save need not come from the logout: a shutdown or a crash keeps whatever clock was
written last, and a fresh count beside the epoch of an earlier pause would put that pause in the length
a second time.

## The rocky supports

- **Their health bar is damage.** Each support's maximum is 255 with a no-regen flag, and varbits
  5655, 5656 and 5657 (varp 1573's first three bytes) carry the damage taken, 0-255 - the cache's 256
  transforms, 64 damage each, not a rescaled stage.
- **A collapse is loud and crushes.** Every collapse plays `100_cauldron_explodes` (1021) as an area
  sound of range 10 at its south-west tile + (1,1), and halves the current hitpoints of anything within
  a tile of its 3x3 footprint, rounded down, with a Jal-Nib beside it dying outright. Two live samples:
  100 -> 50 and 23 -> 11.
- **That includes the three that come down with the Jad wave.** The scripted collapse at wave 66's
  completion is the same event - same animation 7561, same sound, same reach - so it crushes too. Only
  a pillar destroyed by damage during the run bars "Nibblers, Begone!".

## Logging out

A logout clicked mid-wave sends varbit 1548 and the red "Your logout request has been received. The
minigame will be paused at the end of this wave.<br>If you try to log out before that, you will have to
repeat this wave." (each part with its own colour tag: rsprox 3958, 3959, 3960); the wave then completes as usual, 1548 goes to 2 with "The Inferno has been paused.
You may now log out.", and the run is saved at the wave it would have played next, with the supports'
damage, so the next login resumes there. A logout forced with a wave under way repeats that wave. A
logout never pays TokKul.

"You can no longer log out at the start of a wave during the Inferno" (Wiki, Inferno, 15 March 2018). The first click still
asks for the pause; the next ones are refused until 20 ticks after the last "Wave completed!", which is 14 after the new
wave's line. "You cannot logout at the start of a wave!" comes once, and further clicks are ignored in silence.
- **Length:** rsprox 206 (Leagues V) has a click on every tick and leaves on the 20th; 2110 leaves on the 20th too, refused on
  the 19th. 3960, a normal world, is refused 8 to 11 ticks after its completion. 2101 and 2102 were refused 13 and 16 ticks
  after theirs with the player already out of the Inferno, so the count is from the completion. Ours lets go on leaving.
- **Not held:** the first wave of a run or of a login (3959, normal world; 205) and a paused run (2107, 2118).
- **Ours:** closing the client isn't held, as no recording shows it, so nobody is kept in by this. The Fight Caves have no
  such hold: the Wiki names only the Inferno, and no recording shows one there.

Once TzKal-Zuk is down the run is won, from the tick his killing hit lands: a connection lost then is the win, as a
death on that tick is, and as an escape crystal or the cave exit is before the pay-out. The cape and the TokKul that don't
fit in the pack of a player whose connection is gone wait for the next login, also while the fight still holds them in the
world; those of a player who is dying come back at the respawn. Anybody else finds them at their feet. What is laid on the
floor is said, with a message of ours. A server stop runs no logout: one that completes before the pay-out saves wave 69 to be fought again.

A TokKul stack near its limit of 2,147,483,647 takes what it can, and the rest goes the same way as a reward with no slot: at
the player's feet, or kept for the respawn or the next login. That holds for a lost run's TokKul too. The Wiki (Infernal cape, Trivia)
has the cape and the TokKul of a full pack on the ground. For a stack near its limit it says nothing and no public recording
shows one, so this is ours, as in the Fight Cave, the Fight Pit and TzHaar-Ket-Rak's challenges.

`player_in_inferno` (11878) is 1 from the landing or the login into a run until the player is put out (rsprox 3958 tick 233,
3961 ticks 1 and 23). Put out with TokKul, the player hears "Well done in Inferno, you can take this TokKul as reward." (3961
tick 23).

Somebody saved over the chasm, in the middle of the leap, by a server stop is put back on the walkway at the next login, as
a logout there does it.

The resumed run leaves the player on the tile they logged out on, as live's did (out and back in on
the same tile north of a support, not the arena's middle). Live's resumed run sent the Inferno track on
the login's 4th recorded tick and "Wave: 66" on its 15th; ours now does the same (one sample).
A login back into a saved run goes straight to the arena, with no welcome screen, as the Fight Caves'
does: live's opened the gameframe (164) with no welcome screen (378), where its login outside opened
both.

## Where this goes against the Wiki

Three rules follow the recordings where the Wiki's wording reads the other way, and say so next to the
code:

- **The healers' heal reach is 2 tiles** from the Jad's 5x5 footprint, where the Wiki puts it at melee
  distance: 15 of live's 53 heals came from two tiles, and 3 of a five-healer Jad challenge's 15. They
  also stand beside the body, never on it.
- **A healer drawn onto the player never heals its Jad again**, even at melee distance of it, where the
  Wiki has a healer in combat with the player still healing: every healer of the five-healer fight stops
  for good on the tick the player's hit lands.
- **A Jal-MejJak bombards the band in front of itself**, 5-8 tiles south of the healer and within 4
  tiles of its own column, wherever the player is standing: live's 63 blasts land there, so a player
  hugging the south wall outruns them. The Wiki's "bombard the player's area" is read as the arena the
  player walks in, not the tiles around them.

Two more are not set against the Wiki's wording, and are worth writing down:

- **The meleer's first attack after a rise is 9 ticks** from the tick the rise starts. The Wiki gives "a
  six game tick delay before the Jal-ImKot attacks after resurfacing" and names no origin for those six:
  this patch reads them from the end of the three-tick rise animation, so 6 + 3 = 9, and live's first
  attack is rise + 9 on 16 of its 24 recorded rises. Which end the six count from is the reading, not
  something the page states.
- **The dig clock is re-armed by the meleer's own attacks** past its first 30 ticks: the Wiki's "reset
  whenever the Jal-ImKot enters combat with the player" is read as its own swing, since none of the 24
  recorded digs caught a digger swinging and the one swing between two digs pushed the next one out past
  it.

The Jal-MejRah's stat sap is the one number the Wiki does not give: its "chance" is set to one bite in
ten, which is what the recordings show, and every combat stat drops by one when it fires.

## Not covered

- **The split rule's bucket edges.** Buckets C, E, G, H and the exact diagonals are each witnessed by a
  single recorded row, and F and H are extended to `dx == -1` and `dy == -2` so the unwitnessed
  near-west and due-south offsets do not fall to the default east staircase. No recorded row contradicts
  the code; more recordings would sharpen the edges.
- **The nibbler's death sound** (`lavabeast_death` 596) has no hook to play from, and the report that
  nibblers face south instead of the pillar did not reproduce.
- **An unblocked fireball.** Live's player never left the shield's row, so the exposed-at-launch damage
  (its roll at impact, the arrival rounding) follows our other ranged hits and the Wiki, not a
  measurement. The 5-tile shield reach and the 5356-5358 rows are the same: live only ever showed the
  player covered on 5358 within 2 tiles of the glyph's middle.
- **One kill.** Every Zuk figure comes from a single kill; the transition, the blast geometry and the
  heal thresholds are one sample each.
- **A command out mid-run.** Players can't teleport out, but nothing ends the run or a TzKal-Zuk task when a
  command such as `::tele` moves the player out of the arena. The next login drops the saved run, not the task. The
  Fight Cave's area hook ends both.
- **Four accepted differences.** The exit's music: live restarts the Inferno track there and our
  ~501-tick replay brings it back a wave-message later. The boss HUD's varps 1682/1683 are the
  pre-existing `BossHud.plugin.js`. One eat sound (`skeleton_killerwatt` 560) is the engine's. And the
  gift box shows item 6529, the TokKul actually handed over, because this cache has no 6534.

## Testing

`server/tests/inferno.test.cjs` (it needs a build, as every `server/tests/*.cjs` does) covers the wave
flow, the nine spawn tiles, the split rule and its fallbacks, the trio's facing, the revive, the dig
clock and the rise, the Jad trio, the transition, the shield decided at the launch, the glyph's sweep,
the healer's turn, the run's length and its best, the supports' bar and their crush, the view distance,
the task match and the pet roll. The four suites that share the arena -
`inferno-combat-achievements-style`, `tzhaar-ket-rak`, `bestiary` and `combat-status-death-edges` - pass
too. The timings above were checked in game against the live runs, wave for wave, five times: once per
round of notes, the last with all of this in.

## Bots

- `boss_fighter` with `boss: "tzkal-zuk"` plays all 69 waves and TzKal-Zuk from outside the Inferno, and packs again at Mor Ul Rek's
  bank. What the monsters use, the order to kill them in, their animations, the shield's path, Zuk's blows and when he calls a set are
  `inferno/Facts.Inferno.js` and `FACTS` of `inferno/Zuk.Inferno.js`, read through `sdk.data.server.bossFight("TzKal-Zuk")`.
- In the waves it stands behind the supports, where a look-ahead (`bot-scripts/boss-fighter/Stand.BotScripts.js`) says the least gets
  past one prayer. It remembers what each monster had left when its health bar is gone again, and heals with the blowpipe's special.
- Against Zuk (`Shelter.BotScripts.js`) it is behind the shield on the tick of each blow. Of a set it draws Jal-Zek first and leaves
  Jal-Xil to the shield until Zek is dead or the shield is under 45%: two at once on the player strike together, and one prayer stops
  only one, so then the ranger, whose shots the prayer is not for, goes first. Auto Retaliate is off meanwhile. It holds Zuk above 240 hitpoints while a set is out or due, so that none comes while he is enraged. Each Jal-MejJak is shot once.
- A shot goes out before it walks, and it does not heal while a blow is due where it stands.
