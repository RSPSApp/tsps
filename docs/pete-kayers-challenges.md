# Pete Kayer's Challenges

The safe, solo PvP tutorial in the Ferox Enclave
([Wiki](https://oldschool.runescape.wiki/w/Pete_Kayer%27s_Challenges)), issue #7855. Built: Pete's menu,
the session every challenge runs in, Prayer Protection, Power of Freezes, Special Attacks, Gear Switching, Combo
Eating, Taste Vengeance, the load-out menu, the two fights with Pete, and the rewards.

Recordings from revisions 242 and 243 show Pete at 3139,3630 facing south (243/930110 and 242/930066, read by
the reviewer of #9101; they are not on rsprox.net). So do 22 on rsprox.com, found by his cache name. None of them shows
his menu or a challenge, so that behaviour is the Wiki's and the cache's (revision 243), and the lines marked "ours" are
placeholders for a recording's.

## Pete in the enclave

`Conversation.PeteKayer.js`, on the Wiki's words (Transcript:Pete Kayer, in `npc-dialogues.json`). He says who he is
once, kept in the cache's own varbit `pvptut_tutor_intro_chat_complete`; after that Talk-to goes straight to his
options. Asking to be taught, or for more challenges, opens his menu. Asked to prove his skills, he kills Bowman67
(16578), who appears for that player alone. Every 20 to 34 ticks he calls out one of four lines to passers-by, the
same one twice running if it falls so. Fourteen recordings on rsprox.com have two or more calls in a row, 26 waits in
all: from 20 ticks (cb8fc6dc@804-824) to 34 (8cb176f8@5500-5534), 27 on average. The general chatter (`NpcChatter`) knows
three of the four lines, so `npc-chatter.json` leaves him to this file.

Information > "How am I doing for rewards?" hands over what finished challenges left, noted, at a total level of 750,
and says what came. What doesn't fit waits. Reclaim-items always finds him holding nothing, because a challenge
gives everything back as it ends.

Deadman worlds refuse Pete (Wiki: "The challenges are not accessible on Deadman Mode worlds") with his own line and
message box.

## The menu

Pete (16576, at 3139,3630 beside his crate) opens interface 970 on Challenges, or from what he says. The client draws all of it:
the pages, ticks and padlocks come from the completion varbits. The server answers two buttons,
`tutorial_btn_loadout` (see Load-outs) and `tutorial_btn_start`, whose sub is the challenge's index in enum 6013. The
server repeats the client's padlock rule. During combat with another player Start is refused with "You can't do that
while you're under attack!" (ours; `server/plugins/combat/EnteringInCombat.js`).

## A challenge

`server/plugins/minigames/petekayer/Session.PeteKayer.js`. The player is moved to a private copy of the
arena, the walled yard on map 41,92 (2651-2670, 5922-5939), or for a fight with Pete the room on map 43,92
(2777-2789, 5913-5925), with the exit portals behind its side walls. Both came into the cache between 30 September and 9
December 2026. The yard is built from the enclave's ruins and has the ivy, broken armour, blood and arrows of the Wiki's
picture of the second challenge, and trees to hide behind. The player's items, combat stats, spellbook,
autocast spell, attack styles, energy, timers, poison and unused Vengeance are held by
`minigames/belongings/Stash.Belongings.js`, which Last Man Standing also uses. A pet waits outside. Hitpoints and the stats in the
challenge's `pvp_tutorial` row replace theirs, and no experience is gained. Varp 5850
(`pvptut_active_tutorial`) holds the row while the challenge runs and -1 otherwise; the client raises its
prayer levels and shows the scoreboard (972) from it. The scoreboard is mounted in `overlay_hud`, like the other
minigames' overlays: `pvp_icons` is as wide as the window, which puts it behind the minimap.

Every prayer the levels allow can be used in a challenge, learnt or not, with Zeal in Piety's place. That is the
client's own rule: cs2 10157 answers 2 while varp 5850 is set in an instance, 10195 then reads the prayer's param 2775,
which is 2 for all of them, and 10194 draws it as learnt. Last Man Standing's param (2679) works the same way.

Everything is given back on every way out: Pete's Quick-exit, anything else that moves the player off the
copy, and logging out. Teleports are refused, as in Last Man Standing. An item that reaches the player in the
arena leaves with them, also from its ground; what a challenge hands out does not, not even from an open Guide
prices window. The Grand Exchange, shops, presets and `::rares` stay shut in a challenge (live has none of them
inside), and nothing in one can be alched. No bank, deposit box or other deposit opens in one, and nobody can trade with a player in one (ours: live has neither inside).

A save made during a challenge (a timed one, a restart, a crash) holds the player's own character beside Pete, as
the PvP Arena's saves do, so no plugin is needed to read it. An item gained in the arena is in it too, or in the
bank when the inventory has no room. An Ultimate Ironman has no bank: theirs comes back at the login instead, as after
a logout (ours).

What Pete and the opponents say is Transcript:Pete Kayer's Challenges, in the data file (`Talk.PeteKayer.js`). A
challenge waits while something is being said in the chat box, until it is read or walked away from; a round of Combo
Eating that has begun does not. The lines the page marks as overhead are marked so in the data too: one that opens a
talk is said over the speaker's head as the chat box opens, one that ends it once the chat box is closed. A partner
calls over a player who keeps away.

## Prayer Protection

`Prayer.PeteKayer.js`. The partner is seven NPCs (16611-16617), one a weapon. It changes into another one,
then attacks. A protection prayer against the right style takes 40% off, as the client's page says, and
counts. Seven complete the challenge (Wiki: they needn't be in a row), on every visit; he then speeds up, and
the scoreboard counts a score and keeps the best. He attacks only a player standing beside him; stepping away
puts an attack off, and it comes with the same weapon on the way back. The player's
hitpoints and prayer points are filled each tick (Wiki: "Your health never depletes").

He says how each attack went, with words of their own for the Voidwaker and the granite maul. Once the seven are done,
talking to him ends the challenge. The first completion gives 20 blighted super restores.

## Power of Freezes

`Freeze.PeteKayer.js`, on the row's own kit and the Ancient spellbook. The kit's runes are the cache's copies
(`fake_deathrune` and the rest), which a challenge's spells take in place of real ones. The words are the Wiki's
(Transcript:Pete Kayer's Challenges); a stage waits until Pete is heard out or walked away from.

| Stage | Partners | Ends with |
| --- | --- | --- |
| 1 | one | a stay under him while he is frozen |
| 2 | one, who plants seeds to step east or west while frozen | a count of three, spoken by Pete, frozen and out of his sight |
| 3 | two, both with seeds | the same, with both frozen |

The partners only use ranged, and Protect from Missiles takes 40% off, as Pete tells the player to use it. They can't be
beaten: their hitpoints fill each tick. A freeze ends more than ten tiles away, and no seed goes on flowers already
there. One Ice Barrage can catch both partners, as in multicombat, because Pete says to draw them together and freeze
them both. A player who falls starts that stage over. After stage 3, Pete's Talk-to offers it again or the way out. The first
completion gives 100 blighted ancient ice sacks and 100 blighted entangle sacks.

## Load-outs

`Loadouts.PeteKayer.js`, interface 971. Three tabs: Expert for the final fight, Intermediate for the one before it, and
Combo Eating. It opens from Load-outs beside Start in Pete's menu, on that challenge's tab, from "Can I customise my
load-outs?", from Load-outs on his crate, and from Load-out on Combo Eating's supply crate.

The client draws a tab from the `pvptut_loadout_*` varbits, where a slot holds an item's place in the tab's list (enums
6002 to 6004). It moves things in its own copy before it tells the server, so the server follows the same rules as its
scripts: a click in the list adds to the first free slot, a click on something held discards it, a drag swaps two slots
if both things fit, and one onto a full slot from the list goes to the next free one. A two-handed weapon has no worn
slot in the cache, so it is only ever carried. Until the player changes a tab it holds the Wiki's kit for it (Equipment,
"Account build loadouts"). The cache has kits of its own, in the challenges' rows and enum 6008, with the same things laid
out differently: Expert wears the Virtus robes and carries the Masori armour there. Its fights also have 11 and 12 sharks,
over the menu's own limit of ten, where the Wiki has an anglerfish, and in Intermediate mithril seeds too. I found no
recording of this menu on rsprox.net or rsprox.com, so what live starts with isn't checked.

The limits are the cache's (enums 5999 and 6000): 10 sharks, 3 Saradomin brews, 2 super restores and 2 karambwan for the
fights, 9 of each food for Combo Eating, and one of anything else. The menu takes more than that, marks it and asks for it
to be discarded; the challenge leaves it out. A load-out is saved with the player, by item id, once a click or
a drag has changed it. A saved tab that isn't a whole load-out counts as one never changed.

The Expert tab shows the spellbook in `pvptut_loadout_c_spellbook`, which by its name is Combo Eating's, so the server
sends it there as well. Combo Eating's own tab always says Ancient Magicks, and its list does nothing. The client reads
0 as a spellbook not picked yet, and calls it Ancient Magicks; it writes Standard Spellbook only for a value it has no
name for, so the server sends 4 for that one.

## Combo Eating

`Combo.PeteKayer.js`. The kit is the player's load-out, which starts as the Wiki's: nine each of
shark, Saradomin brew and karambwan, and a supply crate whose Open fills the same slots again. Stepping up to Blink
begins a stage; Walter Blue freezes the player, and the opponents' hits are fixed, because the Wiki says a stage always plays
out the same way. Each stage is a list of ticks in the data file.

| Stage | Opponents | Survived by |
| --- | --- | --- |
| 1 | Blink: godsword, then its special into a granite maul special | shark and karambwan |
| 2 | Dave's elder maul, then Daryl's dragon dagger special | shark, brew and karambwan |
| 3 | the same, a tick faster | the same |
| 4 | two dark bows, then dragon claws and Dharok's, then two dark bows | the same, on the Wiki's ticks |

Stage 4 is the Wiki's table, tick for tick and hit for hit. Eating as it says leaves 5 hitpoints after each
pair, with the server's own food. After stage 4, Pete's Talk-to offers the extended challenge or the way out. It begins
at once, where the player stands, and counts attacks survived: Kinetic Katara's Fire Surge, with Combo Cameron's whip
and granite maul now and then. A player who falls in it asks him again.

A stage that would kill the player starts over instead; nobody dies in any challenge. Brews don't lift
hitpoints over 99 here, and the row's level 1 Prayer rules out overhead prayers (both from the client's page).
The first completion gives 100 blighted manta rays and 50 blighted karambwans. The kit stays behind, and so
do the fuller brews its doses pour into.

## Special Attacks

`Special.PeteKayer.js`. Stage 1 has the row's own kit, an Armadyl godsword and a granite maul. After it the player
carries the client's list for this challenge (enum 6015) with nothing wielded. Special energy costs nothing here.

| Stage | Opponents | Ends with |
| --- | --- | --- |
| 1 | Blink | the godsword's special, then the granite maul's within 3 ticks; later than that he is back to full |
| 2 | Dave, Double Decimation Daryl, Xx I DBOW I xX, Kinetic Katara and I D CLAW U | each struck by a special he has no prayer up against |
| 3 | Kevin | the same, five times; they needn't be in a row |

Six others practise on each other around the arena the whole time (`Showcase.PeteKayer.js`), and Pete says to mimic
them. What each uses on whom is from their Wiki pages:

| | On | With |
| --- | --- | --- |
| Daniel | Rowenna | an ordinary attack with the Armadyl godsword, then two granite maul specials |
| Rowenna | Daniel | two granite maul specials, then an ordinary attack with the Armadyl godsword |
| Adam | Kimmie | the dragon claws' special, then the granite maul's |
| Kimmie | Adam | the dark bow's special, then the dragon thrownaxe's |
| Jack and Kate | each other | an ordinary attack with the abyssal whip, then the dragon dagger's special |

Each move has the animation, graphics and projectiles that a player's has, and the weapon in hand changes with it; the
dark bow's and the thrownaxe's come from the two weapons' own files. They do all of it in a world that has
`SpecialAttacks` switched off, too. The six make no sound. Nobody can attack them, and they strike nobody else.
Hide, their one option, takes one away for this attempt, and the other of the pair then stops too.

From stage 2 an opponent prays against the weapon the player holds, by what its special deals: melee, ranged, or
magic for the Voidwaker. He needs a moment to see it. The five fall to a weapon drawn in the special's own tick or
the one before; Kevin only to one drawn in the same tick. Their prayers take 40% off, as a player's would, where a
monster's would block the hit. In stages 1 and 2 a special that does what is asked always beats its opponent, and
nothing else does. Nobody strikes the player in the three stages, but one who does reach 0 hitpoints is filled up and
goes on, since the server takes no clicks from a player at 0. Talking to Pete repeats what the stage asks for and hands its kit again, for a player who has
dropped or used up some of it.

Then comes the extended training. Kevin can be practised on: Start-practice and Stop-practice turn his defence on and off; Toggle prayers and
Toggle movement choose what it is made of. The scoreboard counts the specials in a row that got past a prayer he had
up, and keeps the best. Talking to Pete offers more of it or the way out. A player who has completed the challenge can
ask him in any stage to start this extended training straight away. The first completion gives 20 blighted super
restores.

Vengeance can be used in the extended training, against Larry and Joe (`Fighters.PeteKayer.js`): the update of 25
November 2026 brought both, in the cache as in the Wiki's changes. The Lunar spellbook is lent when the training begins.
The kit's rune pouch pays for Vengeance, as long as it is carried, and the cooldown is the ordinary 30 seconds, since the
5 seconds are Taste Vengeance's. Neither the Wiki nor the client asks for Taste Vengeance to be complete, as they do for
the two fights with Pete.

| | Wields | Hitpoints | Attack speed | Strikes back with |
| --- | --- | --- | --- | --- |
| Larry | an Armadyl godsword | 99 | 6 ticks | three ordinary blows of up to 25, then the godsword's special for 45 to 55 |
| Joe | a Voidwaker and an Avernic defender | 99 | 4 ticks | three ordinary blows of up to 25, then the Voidwaker's special for 45 to 60 |

What they wield, their hitpoints, speed and defences (200 against stab, slash and crush, none against magic and ranged)
are the cache's; so is the Kevin of the extended training (16985), who is the same but for his number. No source says how
the two fight, so that is ours: they strike back at a player who attacks them, one at a time, come after them, and leave
off when the player turns to another, hasn't attacked for 16 ticks, or falls. Then they walk home and are whole again.
Their hitpoints are real and they don't pray, so any blow can beat them; they come back after a moment, and it doesn't
count on the scoreboard.

## Gear Switching

`Gear.PeteKayer.js`. The sparring partner wears one style's gear (three npcs, 16608 to 16610) and prays against that
style. He doesn't hit back, and can't be beaten.

| Stage | He | An attack counts when |
| --- | --- | --- |
| 1 | stays in ranged gear | it isn't ranged; one is enough |
| 2 | changes after every attack, never twice to the same | it comes within 10 ticks, in a style he doesn't pray against, in all of that style's gear; eight in a row |
| 3 | the same | the same, within 7 ticks |
| 4 | the same | it is the counter to what he wears by the combat triangle, within 10 ticks; eight in a row |
| 5 | the same | the same, within 7 ticks |

A full set is the body, the legs and the weapon. Too slow, too little of the gear or the wrong style sets the streak
back to 0, and Pete says which it was. An attack that misses counts like any other. His prayer takes 40% off, as a
player's would. The time stands still while Pete is being listened to. Talking to him repeats what the stage asks for,
and makes the kit whole again for a player who has lost some of it.

Then he can be practised on by the last stage's rules. Increase speed and Lower speed give the player less time or
more, from 6 to 12 ticks. The scoreboard counts the streak and keeps the best. The first completion gives 20 blighted
super restores.

## Taste Vengeance

`Vengeance.PeteKayer.js`. Six opponents, one after the other, each beaten by what he does to the player. The Lunar
spellbook is lent, Vengeance costs no runes (the kit's rune pouch pays for that spell alone) and its cooldown is 5 seconds
instead of 30.

| Stage | He | Beaten by |
| --- | --- | --- |
| 1 TankTester | uses the godsword's special, once the player stands next to him | Vengeance |
| 2 DharokFan | swings Dharok's greataxe, once the player stands next to him | Vengeance and a special |
| 3 2Fast4U | throws three dragon knives, then uses the godsword's special | Vengeance, cast after the third knife: an earlier one goes on a knife |
| 4 2Fast4U | throws three dragon knives, then uses the Voidwaker's special | Vengeance and a special |
| 5 2Fast4U | the same, and prays against the weapon he sees | the same, with the special from a weapon he hasn't seen yet |
| 6 UrSpadeIsMine | shoots a dragon crossbow for 0 to 4; a shot of about 30 is followed by the Voidwaker's special; prays too | the same |

Vengeance has to rebound his heavy attack, and the special has to land within 4 ticks of that, before or after. In the
stages that need a special Pete calls when such an attack is coming. Anything else leaves him on his feet: a blow of
the player's own takes all but his last hitpoint, and he is whole again once the moment has passed. If the player dies
in the same moment, it counts as a win; dying otherwise starts the stage again. He waits while Pete is being listened
to. Hand to hand he reaches the player from a side only, not off a corner or through a wall, like anyone else in the
game, and he strikes on the tick he steps up; standing off a corner in the first two stages, he takes that one step
himself.

Pete explains the scenario, lets the player leave (he asks first, if the challenge isn't done) and, once it is done,
starts the extended training: Kasper fights with a whip, a crossbow and ice barrage, prays against the weapon he sees
and follows a hard hit with the Voidwaker's special. He changes for each blow right after the last one: a tick in one of
the cache's six half-changed outfits (16998 to 17003, `pvptut_vengeance_extended_npc_more_*_than_*`), then wholly in one
of its four whole ones. From the whip or the crossbow the new weapon is already in his hand in that first tick. After a
barrage it is still the staff, and the new weapon shows a tick later; the outfit between the barrage's and the
crossbow's (17003) even looks the same as the whole one for magic. The cache has none of its own to or from the
special's. From the barrage to the special he wears the one that leads to the whip, whose Karil's top the special's
outfit has as well; from the whip or the crossbow to the special, and from the special to anything, he changes in one go.
In this training his hitpoints are real, and he comes back when beaten. The scoreboard calls it "Free for all". The
first completion gives 100 blighted vengeance sacks.

`magic:vengeance-cooldown` { player, seconds } is the core's hook for the shorter cooldown ([vengeance.md](vengeance.md)).

## The fights with Pete

`Fight.PeteKayer.js` is the course of both, `Rival.PeteKayer.js` how Pete fights. Pete's Penultimate Challenge lends the
Intermediate load-out, Pete's Final Challenge the Expert one, each with the spellbook picked for it.

Pete stands in the room to be talked to. "I am ready to fight." or his Fight option starts it: "Get Ready...", then
"Start!". Winning or losing brings him back, with the player's levels, load-out and special energy as they were at the
start, and planted flowers and dropped supplies gone. The box counts the damage dealt; his own healing doesn't lower
it. Beating him takes about 650 damage, or about 1,000 at full strength (Wiki), and that is what sizes his food. If both
fall together the player has won (Wiki). A portal, reached from the tile beside the wall, is the way out at any time.

| He | Penultimate | Final |
| --- | --- | --- |
| Strikes with | abyssal tentacle, dragon crossbow, Ice and Blood Barrage, dragon claws' special | halberd, Voidwaker and its special, Zaryte crossbow, Ice and Blood Barrage |
| Changes outfit | 2 ticks before a blow, by way of a half-changed one: from the crossbow to the claws that is the one with the tentacle, and from the barrage to the crossbow one that looks like his whole magic outfit | 1 tick before; the rest of the time he wears his tank gear. Now and then he gets it wrong |
| Prays against a weapon | after 3 ticks | after 3 |
| Waits between blows, besides the weapon's own speed | up to 4 ticks | 4 to 12 |
| Can't strike after a meal for | 3 ticks | 5 (Wiki) |
| Once the player is frozen | stays near | walks under them, and steps out to strike (Wiki) |

His outfits are the cache's own NPCs (`pvptut_medium_boss_*`, `pvptut_expert_boss_*`), and what they add to his attack and
defence is in their params. His levels stay those of a player with potions and prayers up, and Magic stays 99 (Mod Goblin,
quoted by the Wiki). His hits are the engine's own, so protection prayers take 40% off and Vengeance answers them. He prays
against the weapon in the player's hand: a staff is feared for magic, and a weapon's special only while there is energy
for it. Frozen beside the player, at full strength he may plant a mithril seed to step away. The server's monster data
(`monsters-complete.json`) calls all his forms aggressive, so the arena's `npcAggression` keeps the engine from attacking
for him as well.

Ice Barrage and Blood Barrage cost no runes in a fight, and Vengeance none once Taste Vengeance is complete (Wiki).
A mithril seed can be planted with Pete on the same tile: `mithril-seeds:npc-on-tile` { player, npc, allow } is the seeds'
hook for that. Elsewhere an NPC on the tile is still in the way. The room's whole floor is decoration without clipping,
which no longer stops a seed anywhere, as it doesn't stop a fire. On live, two rsprox.net recordings each have a seed
planted on such decoration: 468 (revision 233, normal members' world 367, tick 4455, tile 2954,3224) and 1604 (revision
225, world 479, PvP Arena (Legacy Duels), tick 191). In 1604 the game also put a clipped one under the player, and at
ticks 339 and 341 refused the seed with "You can't plant your flowers here.", though the walls it put round the duellists
may be the reason as well. Along this room's walls no seed takes, the player's or
Pete's: a wall on the tile is scenery like any other.

Each win earns 2 of Pete's vouchers, or 5 for the Final, up to 25 in all. He hands them over when asked about rewards, with
one ancient fabric for the first Final win; his crate has the rest.

## The kits

A kit is the cache's own copies of real items (`br_ags`, `fake_deathrune`). `server/plugins/items/ItemCopies.js`
gives a copy the special attack, ammunition and potion of the item it copies. Last Man Standing and these challenges
both register them, so either works in a world without the other. A special that asks which weapon is held
(`CombatSpecial.weaponIdFor`) is told the original, so the dragon knives' special works with the copies as well. A
weapon the special itself names stays itself, as an ornamented one with a look of its own does. The noxious halberd's
needs poison or venom, which nothing in the challenges gives.

## Rewards

| Part | What it does | Where |
| --- | --- | --- |
| Ancient fabric (`pvptut_fabric`) | Used on an imbued Saradomin, Zamorak or Guthix cape: the imbued ancient cape. On their Deadman versions: the Deadman one. For good | `server/plugins/items/data/ornament-kits.json` |
| Fabric on an imbued god max cape | The imbued ancient max cape and hood, for good; it needs the matching hood | `fabric` in `server/plugins/items/data/skillcapes.json`, `MaxCape.SkillCapes.js` |
| Imbued ancient cape on a max cape and hood | The same pair; a knife takes it apart | `combined` in `skillcapes.json` |
| Pete's vouchers (`pvptut_reward_voucher`) | Used on Justine: a Last Man Standing point each, the whole stack at once (ours) | `server/plugins/minigames/lms/Rewards.LastManStanding.js` |
| Justine's tradeable rewards | Sold after a Last Man Standing win or the final challenge | the same file |
| Pete's crate (loc 62533, at 3138,3633) | Loot gives an ancient fabric after the final challenge, at a total level of 750 | `server/plugins/minigames/PeteKayersChallenges.plugin.js` |

The imbued capes, ancient ones included, need 75 Magic to wear, the cache's own requirement (params 434 and
436), and the ancient max cape and hood 99 in everything, as the other god max capes do
(`server/data/definitions/item-gameplay.json`).

The final challenge's completion is the cache's own varbit, `pvptut_boss_expert_complete` (16248). The
client's `br_reward_shop_*` scripts show the tradeable rewards on varp 262 (wins) above 0 or that varbit
at 1; Justine and the crate read the same varbit on the server.

## Ours

- Where the player, the partner and Pete stand in the yard.
- Prayer Protection's timing (an attack every 4 ticks, 3 once the seven are done, the weapon shown 2 ticks
  before), its hits' sizes,
  and an unprotected attack setting the score back to 0. The numbers are in
  `server/plugins/minigames/data/pete-kayers-challenges.json`.
- Power of Freezes' numbers: how long the stay and the count last (a tick a number), the partners' hits, speed and
  places, a seed every 4 ticks to a random side, and that they can't be beaten. Prayer points fill with the hitpoints between stages. Also the two options once it is complete, and that Pete's
  Talk-to repeats what a stage asks for.
- Combo Eating's hits and ticks in stages 1 to 3 (sized so exactly that food survives), where the opponents
  stand, the full hitpoints and kit and the short pause between stages, the extended challenge's hits, which tick each call falls on,
  and Pete's praise every 5 attacks survived.
- How often Pete and the partners call out in a challenge, and what Talk-to does in the middle of a stage.
- That an overhead line after a talk's others waits until the chat box is closed, and the 5 ticks Power of Freezes'
  last two partners stay to be heard.
- Bowman67's place, and the ticks and hits he falls to.
- Where the six who practise around Special Attacks' arena stand, that the two of a pair take turns, a combination every
  12 ticks, how soon the second weapon follows the first, that Kimmie shoots dragon arrows, what their hits come to,
  that these never wear them down, that a pair stops when one is hidden, and that a hidden one is back at the next
  attempt. The 12 ticks hold two attacks and a pause. The cache has an attack speed for each of the six, 6 ticks for
  Daniel and Rowenna, 4 for Adam and Kimmie, 3 for Jack and Kate; how live uses it isn't known.
- That the six make no sound: nothing shows what live plays for them.
- Special Attacks' ticks (how long the maul may follow the godsword, how soon a weapon is seen), where the opponents
  stand, how many arrows, knives and thrownaxes there are, that energy costs nothing, and that stage 1's kit gives
  way to the list in stage 2.
- All of how Larry and Joe fight, where they stand, that they don't pray, and that they come back when beaten. Also that
  the Lunar spellbook comes with the extended training, and that the rune pouch pays for Vengeance alone and only there.
  Larry's examine text on the live game is "Likes to be in a corner.", which may say where he stands there, or be a joke
  on a name. Here he stands in the open, beside Kevin and Joe.
- Kevin's practice: his answers to the four options, how he moves, and what scores. That Pete is the one to ask for it
  straight away, and the words: the Wiki only says it can be done, and these are Taste Vengeance's.
- Gear Switching's ticks (how long there is for each attack, and how far the partner can be sped up or slowed down),
  that he changes the tick after an attack or once it is too late, that he always prays against the style he wears,
  what counts as a full set, and his answers to the two options. Also that an attack which misses counts, that the
  clock stands still while Pete is listened to, that a ranged attack in stage 1 gets the line for clicking him away,
  that the attack which ends a stage gets no praise, that practice without a streak has no "Too slow!", and that prayer
  points are full at each stage and whenever Pete is asked.
- Taste Vengeance's hit sizes (but for the crossbow's 0 to 4 and its hard hit of about 30), attack speeds and how
  often the crossbow hits hard, how far apart the rebound and the special may land, how fast he answers a weapon with
  a prayer, that a special which counts always hits for its most, that the player's own blows leave him a hitpoint,
  that he walks up to the player from the third stage on, by the shortest way round walls and round Pete, that Pete
  only calls in the stages that need a special, that the rune pouch pays for Vengeance alone, and all of how Kasper
  fights in the extended training, with when he changes (right after his last blow) and that he is half-changed for one
  tick.
- How Pete fights, but for what the table and the text above it name as the Wiki's: when he picks which weapon, how
  long he waits between blows, that he does so in his tank gear in the Final, how fast he answers a weapon with a prayer, how often he notices the player's, when and
  what he eats, how his food is made up, his special energy (100, and 10 more every 25 ticks, as with a Lightbearer), how close he keeps, and how often he
  gets an outfit wrong or plants a seed. The numbers were tried against simulated players, so that a careful one can win.
- That prayers and a special made ready go out when a fight ends, won or lost, and that no seed takes along the room's
  walls. I found no recording of a seed planted beside a wall. Also that a seed refused for an NPC on the tile gets the
  recorded line for scenery; the one for flowers is the Wiki's.
- Which damage gets which of Pete's words after a loss, the ticks of "Get Ready..." and of his fall, and where the two
  stand at the start.
- That a win's vouchers and the first ancient fabric are handed over with the other rewards, vouchers for several wins in
  one go.
- That what a challenge lends can be worn at any level. Gear Switching raises every combat stat but Defence. In the
  cache the fighter torso's copy asks for 40 of it and the rune platelegs' copy for none; `item-gameplay.json` asks for
  40 for the platelegs and the black d'hide body and 20 for the mystic pieces, and for none for the torso.
- What makes a player "eligible for rewards": a total level of 750 and supplies not yet claimed.
- That what is over an item's limit in a load-out stays behind; the value that shows Standard Spellbook; the sound of
  a click that discards (Last Man Standing's); and that the menu opens on Expert unless it is opened for a challenge.
- That a load-out for the fights with Pete may hold less food than its kit, or something else in the food's place. The
  Wiki says of the first that "the amount of food cannot be swapped or exchanged", and the same of the second's supplies
  ([revision 15436282](https://oldschool.runescape.wiki/w/Pete_Kayer%27s_Challenges?oldid=15436282)). The cache's menu
  gives the food Add and Discard like everything else, has no slot that is fixed, and warns only of too many (client
  scripts 9934, 9944 and 9947). Its limits are exactly the two kits' amounts, so more food can't be had, which is how the
  sentence is read here.
- That the supplies are noted, that a challenge's supplies come together or wait until all of them fit (a full
  stack counts as no room), the line that says so, and no teleporting out.
- "You apply the ancient fabric." and the crate's four lines.
- The line for exchanged vouchers is the recorded one for Last Man Standing points earned.
- The crate gives a fabric on every Loot; the Wiki sets no limit.

## Not done

- The locked imbued god capes, "(l)", don't take the fabric: the Wiki names only the unlocked ones. The
  cache has a locked imbued ancient cape (34637) but no locked max cape.
- Pete's shorter conversation that opens with "Can I practice fighting please?": the Wiki doesn't know when he uses it.
- Kinetic Katara's Stop option in the extended challenge: no source says what it does.
