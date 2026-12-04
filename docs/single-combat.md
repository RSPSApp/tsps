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

An aggressive NPC that has taken a player but not hit them yet holds them in single-way combat for 8 ticks
(the PJ timer's length), so a second one doesn't take them while the first walks in (`NpcAggression`). Ours: no
recording shows the walk-in window (the druids' Bind lands on its cast tick); this reads the Wiki's single-way
rule, one monster at a time, as holding from when the monster takes the player.

## An NPC set on one player, hit by another

A second player may attack an NPC once 8 ticks have passed since the first player's last hit on it, whether
or not the NPC is still set on, or attacking, the first player. What the NPC then does depends on its own
attacks (`CombatFactory.handleRetaliation`):

- It turns on the second player on the first of their hits that lands once its own attack has been due for
  8 ticks: its attack speed + 8 ticks after its last attack. A hit that does no damage counts.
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

## Sources

rsprox captures ([rsprox.net database](https://rsprox.net/database)), "Attack" on NPCs and
players:

- `I'm already under attack.` follows the click on the same tick in 650+ attempts. Live OSRS sends
  it as a spam-filter message; tsps has no filterable message type yet, so it is a game message.
- `Someone else is fighting that.` is a game message on the click's tick or the next (about 110
  attempts), with no attack after it.
- `Someone else is already fighting <name>.` follows "Attack" on a player, on the click's tick.
