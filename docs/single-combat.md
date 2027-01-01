# Single combat

Outside multi-combat areas, `CombatFactory.canAttackPermission` turns an attack away for two
different reasons, and each has its own response and message.

| Situation | Response | Message | What happens |
|---|---|---|---|
| Something else is fighting you | `ALREADY_UNDER_ATTACK` | `I'm already under attack.` | The attack waits and goes ahead once you are free (also covers your own last hit still landing after a kill). Sent once per attack. |
| An NPC is fighting someone else | `TARGET_IN_COMBAT` | `Someone else is fighting that.` | The attack stops. |
| A player is fighting someone else | `TARGET_IN_COMBAT` | `Someone else is already fighting <name>.` | The attack stops. |

An NPC whose player target another is fighting gives it up too, but walks in first, as a player does on a
fought NPC: it keeps following, untold, and drops the target the tick after it arrives in reach (at once if it
already is). One that stops short without reaching them (held back by its range from its spawn, or blocked) gives
them up then. In an rsprox capture (rev 243, Edgeville Dungeon chaos druids, #6922), the player switched from one
druid to another (tick 192); the new one cast on them at 193, and the first kept following them, was beside them
at 198 and gave up at 199.

## Players fighting players

In single-way combat an attack holds both players (Wiki: [PJ timer](https://oldschool.runescape.wiki/w/PJ_timer),
[PvP world](https://oldschool.runescape.wiki/w/PvP_world)): the one attacked, and the one attacking, hit back or not.
Nobody else may attack either of them for 20 ticks in the Wilderness, singles-plus included, or 16 on a PvP world
(`Combat.pvpPjTimerMs`, `Combat.holdsOffPvp`). Every hit starts it again, a kill's too.

- Somebody who has not been hit back may still turn on another player.
- When the player attacked stands in multi-combat, the attacker in single-way is not held until they hit back.
- Whoever is already fighting the attacker goes on, player or monster: a fight that comes out of multi-combat is not
  ended by a hold on somebody else. For players that is the last one to hit them, a 0 included, for as long as the timer
  runs from that hit; a monster's hit since does not change it.
- A swing at a monster ends the attacker's hold (Jagex, PJ Timer Beta & Chat Changes, 1 December 2021): "if Player A
  should attack the NPC themselves in this time, the PJ Timer will be removed".
- In Bounty Hunter and Deadman only the player attacked is held (`pvp:pj-timer` answers `both: false`). For Deadman that
  is our choice: the Wiki's PJ timer page and Jagex's newest post (Deadman: Annihilation, 10 November 2025) support it;
  Chambers of Xeric (5 January 2017), Poll 70 (30 April 2020) and Deadman: Armageddon - First Look (21 May 2024) lean the
  other way (docs/deadman-mode-preparation.md, "PJ timer").
- Anywhere else players may fight, only the player attacked is held, for 10 ticks as before.

Ours, where the Wiki says nothing:

- The attacker is held from the swing, not from when the first arrow or spell lands.
- Someone who has attacked two players may be hit back by both.
- In singles-plus a monster may still attack the attacker (below).
- Attacking a monster with a cannon, or with a special that is no swing, ends the attacker's hold too, and so does
  hurting one with dynamite(p).
- A player's explosion (Flask of Fervour) or lightning bolt (Thunder khopesh) changes nobody's hold: it lets neither its
  player nor anybody else attack somebody they couldn't attack before.

No recording shows a third player trying it.

An aggressive NPC that has taken a player but not hit them yet holds them in single-way combat for 8 ticks
(the PJ timer's length), so a second one doesn't take them while the first walks in (`NpcAggression`). Ours: no
recording shows the walk-in window (the druids' Bind lands on its cast tick); this reads the Wiki's single-way
rule, one monster at a time, as holding from when the monster takes the player.

## Singles-plus combat

Single-way combat in which a player attacking another goes before a monster that player is fighting. It applies in
the Wilderness Agility Course and the dungeon under it (world.json zones tagged `singles-plus`), the Revenant
Caves, and Artio's, Calvar'ion's and Spindel's lairs (`Area.isSinglesPlus`). `AreaManager.inSinglesPlus` answers it
and `AreaManager` sends the icon (varbit 5961, `singleway_plus_indicator`). Multi-combat wins where both apply.

From the Wiki ([Singles-plus combat](https://oldschool.runescape.wiki/w/Singles-plus_combat),
[PJ timer](https://oldschool.runescape.wiki/w/PJ_timer)); no recording shows a player interrupting a monster fight:

- A player may attack one a monster is fighting. On the first swing the monster stops, and no player may attack it
  for 12 seconds (20 ticks) (`CombatFactory.interruptMonsterFight`).
- A player a monster is fighting may attack another player at once.
- Artio, Calvar'ion and Spindel (`CombatFactory.UNINTERRUPTED_FLAG`) and the Revenant maledictus (always multi) keep
  attacking. Their hits don't free the player for a third one to attack.
- Two players fighting each other can't be joined by a third, as in single-way combat.

Ours, where the Wiki says nothing:

- The monster on a player who starts the fight keeps attacking them until the other player hits back, which interrupts
  it like any other.
- The interrupted monster attacks nobody during its 12 seconds.
- The tile of the player being attacked decides whether the rule applies.
- Another player's thrall counts as that player's attack, not as a monster.

The places and the course's edges are captured (the icon is on over the whole course in rsprox 449-461 and in the
dungeon in 458 and 459). The dungeon isn't a `pvp` zone here, so only the icon shows there.

## An NPC set on one player, hit by another

A second player may attack an NPC once 8 ticks have passed since the first player's last hit on it, whether
or not the NPC is still set on, or attacking, the first player. What the NPC then does depends on its own
attacks (`CombatFactory.handleRetaliation`):

- It turns on the second player on the first of their hits that lands once its own attack has been due for
  8 ticks: its attack speed + 8 ticks after its last attack. A hit that does no damage counts. Ours: a spell of
  theirs that splashes turns it from its cast, from 7 ticks after its attack was due ([A splash](#a-splash)).
- One that never attacked the first player (it could not reach them on a safespot) has only its flinch
  from their hit to wait out: it turns on a hit from 8 ticks after that flinch ended, which is 10 ticks
  after the first player's last hit for a 4-tick NPC. A second player who attacks the moment they are
  allowed (8 ticks) can land one hit before that; their next hit turns it.
- Until it turns it stays set on the first player, but does not attack them while the second player's hits
  keep coming (it is the second player's in single-way combat, `ALREADY_UNDER_ATTACK`).
- After turning it waits half its attack speed before attacking, as any NPC that is hit does.

A first player who keeps hitting it from a safespot keeps it: the second player is refused and never lands
a hit. Multi-combat is unchanged (the NPC turns on the first hit), as is an NPC fighting another NPC.

rsprox captures, all 4-tick NPCs in single-way combat:

| Recording | World | NPC | Last attack on the first player | Second player's hits without a turn | Turn | Attack on the second player |
|---|---|---|---|---|---|---|
| 225/01611 | regular | Varrock guard | t170 | t174, 178 | t182 (a 0) | t184 |
| 229/02787 | regular | Brown bear | t765 | t769, 773 | t777 | dies t778 |
| 227/01718 | Leagues V | Mugger | t7873 | t7880 | t7885 | t7887 |
| 234/03275 | Grid Master | Young dark wizard | t5534 | t5539, 5543 | t5548 | t5550 |

The two regular-world rows alone would also fit a turn 8 ticks after the second player's first hit; the
mugger (5 ticks after it) and the wizard (9) rule that out and fit the NPC's own last attack + 12.

The guard, bear and wizard make no attack on the first player between the second player's first hit and
the turn. Wiki ([PJ timer](https://oldschool.runescape.wiki/w/PJ_timer), "Outside of the Wilderness"): an NPC
hit by a player has the same 4.8-second timer, during which it "cannot attack or be attacked by other
players"; the Wiki does not say when it turns.

Ours: every recording is a 4-tick NPC turning 12 ticks after its last attack, read here as attack speed + 8
for other speeds. No recording shows a second player hitting an NPC the first is safespotting, or one
that had been hit but never attacked: that case applies the same rule to the flinch, the only attack
delay such an NPC has. In an unpublished rsprox capture (rev 227, Leagues V, Lumbridge cows) a cow another
player had hit, and which never attacked them, refused the recorded player 3 ticks after that hit and
turned on their first hit 15 ticks after the other player's last.

## Flinching

An NPC hit while it is out of combat waits half its attack speed, rounded down, before it attacks
(`CombatFactory.handleRetaliation`). It is out of combat when it has no target, and also when it still has
one but its own attack has been due for 8 ticks: an NPC a player hits and then hides from keeps them as its
target for as long as they stand in its aggression range, so the target alone cannot decide it.

| The NPC | Flinches again on a hit from |
|---|---|
| Was hit and could not attack (the player hid) | floor(attack speed / 2) + 8 ticks after that hit |
| Did attack | attack speed + 8 ticks after its last attack |
| Has taken a player and not attacked yet (walking in, or held off by a safespot) | any hit, once it has gone 8 ticks without an attack being held back |

A hit that lands sooner leaves its attack as it was, so it attacks as soon as it can reach the player. A
4-tick NPC that a player hits from beside it and hides from can be hit again 10 ticks after the last hit
without ever attacking; at 9 ticks it attacks them on the tick their hit lands.

Wiki ([Flinching](https://oldschool.runescape.wiki/w/Flinching)): the delay "is half of its attack speed
(rounded down)"; if the player is out of range when it ends an 8-tick in-combat timer starts, for
floor(attack speed / 2) + 8 ticks in all; if the monster attacks, the timer restarts from when it can attack
again, attack speed + 8.

rsprox captures, 4-tick melee NPCs hit again after some ticks without an attack of their own (the player out of
reach, or in the Spider's case the NPC held in place; the hits are melee, spells and a cannon). "Due" is the
NPC's last attack + 4 where it had attacked, marked (a), and otherwise an earlier hit + 2, read as a flinch;
the hit is the tick its hitsplat shows:

| Recording | NPC | Attack due | Next hit | Due for | NPC's next attack |
|---|---|---|---|---|---|
| local 1001571 (rev 241) | Greater demon | t4193 (a) | t4201 | 8 | t4203: flinched |
| local 1001571 (rev 241) | Greater demon | t4179 | t4187 | 8 | t4189: flinched |
| 226/01702 | Spider | t9517 | t9525 | 8 | t9527: flinched |
| local 1001970 (rev 242) | Blue dragon | t5103 (a) | t5113 | 10 | t5115: flinched |
| local 1001569 (rev 241) | Kalphite Worker | t9301 | t9308 | 7 | t9308: the hit's own tick |
| local 1001972 (rev 242) | Blue dragon | t7042 (a) | t7049 | 7 | t7049: the hit's own tick |
| local 1001594 (rev 241) | Blue dragon | t12239 (a) | t12246 | 7 | t12246: the hit's own tick |

So the eighth tick is included, and the 8 ticks run from the attack being due, not from the last hit (the
Kalphite Worker's two hits were 9 ticks apart). Both sides of the boundary have a row measured from a real
attack. A hit that does not
flinch leaves the timer alone: a Kalphite Worker in local 1001569 hit at t9271 (flinch, due t9273), t9279 and
t9287 attacked at t9289, flinched by the third hit 14 ticks after it was due.

Ours: the rule applies to every NPC and every attacker, and reads the Wiki's "out of range when the delay
ends" as the NPC's attack having been due for 8 ticks, the same measure the turn on a second player uses
above. The recordings are all 4-tick melee NPCs; other speeds follow the Wiki's formula unrecorded. In
multi-combat an out-of-combat NPC that turns on a second player's hit flinches as well.

### A splash

A player's spell that splashes never lands, and the flinch doesn't wait for it. Wiki (Flinching): "the
retaliation delay starts one tick after the attack instead of when the projectile lands on them". So a 4-tick NPC
faces the caster the tick after the cast and can attack two ticks later, from any distance
(`Combat.onPlayerSplash`, `CombatFactory.handleRetaliation`). rsprox.com, all rev 242 on normal worlds, the
first splash on an NPC that nothing had happened to for 12 ticks or more:

| Recording | NPC | Cast | Faces the caster | Attacks |
|---|---|---|---|---|
| `4487ef3bc22947f2b46496b584cf5619` | Kalphite Worker, four tiles away | t12545 | t12546 | t12548 |
| `8e594d46e4b24c0cb04f499e7d7470ff` | Giant rat, five tiles away | t2663 | t2664 | t2666 |
| `34d74acb07254b9fb1c3921d9cedfe00` | Basilisk | t153 | t154 | t156 |
| `d2e6df2a7e2243528ea6bfa8ac7ae4b6` | Basilisk | t4361 | t4362 | t4364 |
| `d48ef77421e04219ac2ddb500042cd8d` | Bloodveld | t458 | t459 | t461 |
| `7328ec504b94480ca2a57879f7893d18` | Hobgoblin | t766 | t767 | t769 |

A barrage counts for each NPC it splashed on by itself, and one with any hit that lands is answered from the
landing. A splash cast on the tick a hit has landed leaves the delay from that hit as it is. One that no cast
announced (what a Royal Titans water spell adds on the elementals beside its target, say) is still answered as it
arrives. Ours: whether the NPC is out of combat is asked of that same later tick, so a splash cast 7 ticks after
its attack was due flinches it again, or turns it on a second player. A splash on a player keeps starting the delay as it arrives: the Wiki
speaks of an "opponent", and I have measured none on a player.

## Sources

rsprox captures ([rsprox.net database](https://rsprox.net/database)), "Attack" on NPCs and
players:

- `I'm already under attack.` follows the click on the same tick in 650+ attempts. Live OSRS sends
  it as a spam-filter message; tsps has no filterable message type yet, so it is a game message.
- `Someone else is fighting that.` is a game message on the click's tick or the next (about 110
  attempts), with no attack after it.
- `Someone else is already fighting <name>.` follows "Attack" on a player, on the click's tick.
