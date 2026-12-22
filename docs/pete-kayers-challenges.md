# Pete Kayer's Challenges

The safe, solo PvP tutorial in the Ferox Enclave
([Wiki](https://oldschool.runescape.wiki/w/Pete_Kayer%27s_Challenges)), issue #7855. Built: Pete's menu,
the session every challenge runs in, Prayer Protection, and the rewards. The other five basic challenges
and the two fights are not, so nothing in the game completes the final challenge or hands out vouchers yet.

Recordings from revisions 242 and 243 show Pete at 3139,3630 facing south (243/930110 and 242/930066, read by
the reviewer of #9101; they are not on rsprox.net). None shows his menu or a challenge, so that behaviour is the
Wiki's and the cache's (revision 243), and the lines marked "ours" are placeholders for a recording's.

## The menu

Pete (16576, at 3139,3630 beside his crate) opens interface 970 on Challenges. The client draws all of it:
the pages, ticks and padlocks come from the completion varbits. The server answers one button,
`tutorial_btn_start`, whose sub is the challenge's index in enum 6013. The server repeats the client's
padlock rule, and Start on a challenge that isn't built does nothing.

## A challenge

`server/plugins/minigames/petekayer/Session.PeteKayer.js`. The player is moved to a private copy of the
arena, the walled yard on map 41,92 (2651-2670, 5922-5939). It came into the cache between 30 September and 9
December 2026, with map 43,92, where the fights' exit portals are. It is built from the enclave's ruins and has the
ivy, broken armour, blood and arrows of the Wiki's picture of the second challenge, and trees to hide behind. Their items, combat stats, spellbook, energy, timers, poison and unused Vengeance are held by
`minigames/belongings/Stash.Belongings.js`, which Last Man Standing also uses. A pet waits outside. Hitpoints and the stats in the
challenge's `pvp_tutorial` row replace theirs, and no experience is gained. Varp 5850
(`pvptut_active_tutorial`) holds the row while the challenge runs and -1 otherwise; the client raises its
prayer levels and shows the scoreboard (972) from it.

Everything is given back on every way out: Pete's Quick-exit, anything else that moves the player off the
copy, and logging out. Teleports are refused, as in Last Man Standing. An item that reaches the player in the
arena leaves with them, also from its ground; what a challenge hands out does not, not even from an open Guide
prices window. The Grand Exchange, shops, presets and `::rares` stay shut in a challenge (live has none of them
inside), and nothing in one can be alched.

A save made during a challenge (a timed one, a restart, a crash) holds the player's own character beside Pete, as
the PvP Arena's saves do, so no plugin is needed to read it. An item gained in the arena is in it too, or in the
bank when the inventory has no room.

Deadman worlds refuse Pete (Wiki: "The challenges are not accessible on Deadman Mode worlds") with his own
message box. What he says before it is not in yet.

## Prayer Protection

`Prayer.PeteKayer.js`. The partner is seven NPCs (16611-16617), one a weapon. It changes into another one,
then attacks. A protection prayer against the right style takes 40% off, as the client's page says, and
counts. Seven complete the challenge (Wiki: they needn't be in a row), on every visit; he then speeds up, and
the scoreboard counts a score and keeps the best. He attacks only a player standing beside him; stepping away
puts an attack off, and it comes with the same weapon on the way back. The player's
hitpoints and prayer points are filled each tick (Wiki: "Your health never depletes").

The first completion gives 20 blighted super restores, noted, at a total level of 750. They are handed over
when the challenge ends, however it ends; if the level or the room is short, they wait for the next time one does.

## Combo Eating

`Combo.PeteKayer.js`. The kit is the client's own (enum 6008): nine rows of shark, Saradomin brew and
karambwan, and a supply crate whose Open fills the same slots again. Stepping up to Blink begins a stage;
Walter Blue freezes the player, and the opponents' hits are fixed, because the Wiki says a stage always plays
out the same way. Each stage is a list of ticks in the data file.

| Stage | Opponents | Survived by |
| --- | --- | --- |
| 1 | Blink: godsword, then its special into a granite maul special | shark and karambwan |
| 2 | Dave's elder maul, then Daryl's dragon dagger special | shark, brew and karambwan |
| 3 | the same, a tick faster | the same |
| 4 | two dark bows, then dragon claws and Dharok's, then two dark bows | the same, on the Wiki's ticks |

Stage 4 is the Wiki's table, tick for tick and hit for hit. Eating as it says leaves 5 hitpoints after each
pair, with the server's own food. After stage 4 the extended challenge counts attacks survived: Kinetic
Katara's Fire Surge, with Combo Cameron's whip and granite maul now and then.

A stage that would kill the player starts over instead; nobody dies in any challenge. Brews don't lift
hitpoints over 99 here, and the row's level 1 Prayer rules out overhead prayers (both from the client's page).
The first completion gives 100 blighted manta rays and 50 blighted karambwans. The kit stays behind, and so
do the fuller brews its doses pour into. The challenge registers those brews itself, so it works in a world
without Last Man Standing.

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
- Combo Eating's hits and ticks in stages 1 to 3 (sized so exactly that food survives), where the opponents
  stand, the full hitpoints and kit and the short pause between stages, the extended challenge's hits, and
  the line for a stage lost.
- How the supplies are handed over, and no teleporting out.
- "You apply the ancient fabric." and the crate's four lines.
- The line for exchanged vouchers is the recorded one for Last Man Standing points earned.
- The crate gives a fabric on every Loot; the Wiki sets no limit.

## Not done

- Pete's Talk-to, Information and Reclaim-items, and what he and the opponents say in the challenges. The Wiki has
  his lines (Transcript:Pete Kayer); they come in a later change.
- Freeze, special attack, gear switch, vengeance, both fights, and the load-out menu (971), which the supply
  crate's Load-out also opens.
- The locked imbued god capes, "(l)", don't take the fabric: the Wiki names only the unlocked ones. The
  cache has a locked imbued ancient cape (34637) but no locked max cape.
- The crate's Load-outs option, which belongs to the load-out menu.
