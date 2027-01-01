# PvP bots: the behaviour to keep

What a PvP bot (`pvp_fighter`, and the minigame scripts that fight with it) does, written from
the outside: what a player standing next to it would see. A rewrite of the PvP bots is held to this
list. Each point says how it is checked; `tests/pvp-behaviour.test.cjs` plays real fights on the
whole server (`tests/helpers/pvp-behaviour.cjs`) and records only what anyone in the game could
see, so the tests do not depend on how the script is built.

The script knows only what a client knows: the client scene (players and NPCs in view, their
health bars, overhead prayers and worn weapons), hitsplats, chat, its own inventory, equipment,
skills, prayers and special bar, and what it remembers in `ctx.state`. Facts no client has (which
players are the plan's bots, a minigame's instance) come from the plan as parameters.

## Tuning: profiles and kits

- **Profiles** (`novice`, `standard`, `veteran`, `elite`) are skill: how fast it reacts
  (`targetReviewMs`, `prayerReviewMs`, `targetStyleReactionTicks`), when it eats (`eatAtHpRatio`),
  how often it tick-eats, specs, switches, freezes and steps, how far it chases
  (`chaseDistanceTiles`), and a `confidenceTier` (1-4) that gates what it tries at all.
- **Kits** are the account it logs in with (levels, gear, inventory, spellbook). The plan picks
  and gives the kit (a row's `setup`); the script reads what it carries. Its style follows from
  the kit: hybrid with an autocast spell, ranged with ammo or a thrown weapon, otherwise melee.

## The points

| # | Behaviour | What must hold | Checked by |
| --- | --- | --- | --- |
| 1 | **Engaging** | In the Wilderness, a bot attacks a player in reach (in level range, same floor, not fighting someone else in single combat), and fights back whoever attacks it. With no one in reach it wanders its hotspot. Hit by someone else while it may not attack its target, it turns on its attacker; an opponent it may not attack for 3 seconds is let go, and at once when the game says "Someone else is already fighting" them (it tries them again after 8 ticks). Attacked, it hits back within a few ticks: Auto Retaliate is on (a bot logs in with it off, so its script switches it on), and start-of-fight potions are drunk between hits, never before the first. | `engages`, `fights back`, `reacts`; `tests/pvp-fighter-stuck.test.cjs` |
| 2 | **Prayer switching** | From `standard` up it turns on the protection prayer for the style it sees its opponent fight with (the worn weapon), after a reaction delay its profile sets, never a wrong overhead, and an offensive prayer for its own style. Every profile uses Protect Item when eligible and keeps it on while fleeing. Some profiles use Smite against valuable gear. Prayer restored with a potion when low. With the `smarterPrayer` option on (off by default), it protects only against an opponent it has seen use a protection prayer in the fight, and uses Smite against anyone else. | `prayers`; `tests/pvp-fighter-smarter-prayer.test.cjs` |
| 3 | **Eating** | Eats when hit below its profile's threshold (food goes down, hitpoints up), never near full health; combo-eats at higher tiers. Between two bites it keeps its karambwans, unless it is critical or has no other food. | `eats`; `tests/pvp-fighter-eat.test.cjs` |
| 4 | **Tick-eating** | Veteran and elite eat on the tick a hit as large as the biggest they have taken would kill them. | unit test on the eat decision (fake `sdk`) |
| 5 | **Special attacks** | Spends the special bar on its opponent: with its weapon's special, or by switching to a spec weapon it carries, more often as a finisher; switches back to its main weapon afterwards (also when that weapon has a special of its own). It draws a carried spec weapon only when its opponent is at half health or below, or when the special could finish it. A heavy weapon without a special (rune two-handed sword, battleaxe, warhammer, ket-om), or with no energy left for it (godswords, elder maul, dragon and Statius's warhammer, barrelchest anchor), is drawn for one plain swing, only beside its opponent, when it hits harder than the weapon in hand and a strong hit could finish it; then its own weapon and shield go back on. | `specials`; `tests/pvp-fighter-stuck.test.cjs` |
| 6 | **Freezing and kiting** | A bot with a freeze spell (ancient ice spells, or Bind/Snare/Entangle from `standard` up on the normal book) freezes a melee opponent; ranged and magic bots step out of a frozen melee opponent's reach between hits. Frozen itself with a melee weapon and its opponent out of reach, it shoots with a ranged weapon it carries, and takes its own back when the freeze ends. | `freezes`; `tests/pvp-fighter-stuck.test.cjs` |
| 7 | **Retreat and teleport** | Out of food and hurt, it stops fighting and gets away. At the plan's `retreatChance` it teleports with what it carries (a teleport tablet, or a spell it has the runes for) at Wilderness level 20 or below, frozen or not: half the time on the spot, else after running for 3 to 5 seconds; deeper, it runs south first. A click that did not work is tried three times. Otherwise it runs. Once safe it stops, and the plan restocks it and puts it back: about 8 ticks after a teleport, also when it is attacked there; after a run, once nobody has attacked it for 50 ticks. | `retreats`, `teleports`; `tests/pvp-fighter-stuck.test.cjs` |
| 8 | **Vengeance** | On the lunar book with the runes and levels, it casts Vengeance in a fight (or as the opponent closes in). | `vengeance` |
| 9 | **Loadout** | The kit is the plan's: given at login (a row's `setup`), given back after a death (`onDeath: ["regear"]`) and after a kill (`onKill: ["restore"]`), and once it is out of food and has got away (`onOutOfFood: ["restore", "return"]`). A kit drawn with `escape: true` holds a way to teleport out. A mage's kit has runes for 96 casts, about two fights. The script never changes its account. | `after a kill the plan restores the bot`; `tests/plan-on-death.test.cjs`, `tests/plan-on-kill.test.cjs` |
| 10 | **Chatter** | It talks in a fight as a player types (`sdk.client.write.say`): a greeting, taunts on a cooldown, a line when its opponent prays or safes, one after a kill or its own death. Never a command. | `chatter` |
| 11 | **Bounty Hunter targets** | Through the Ferox portal into the fort, coins into the Coffer, through a gate; hunts the target its overlay names (else the nearest free player), fights it, and may leave through a gate when low on food. | `tests/minigame-bot-scripts.test.cjs`, live over the agent MCP |
| 12 | **Castle Wars roles** | Joins its team's portal, leaves the spawn room by what it can see, and plays its role (doorman, guard, flag, attacker), fighting the other team's players. | `tests/minigame-bot-scripts.test.cjs`, live over the agent MCP |
| 13 | **Safe ground** | In a fight it never steps from PvP ground onto safe ground (a bank on a PvP world, the Ferox Enclave and the strip by its barriers). Found on safe ground with food left and nobody on it, it walks back to where it last stood on PvP ground. | `tests/pvp-fighter-stuck.test.cjs`, `tests/player-sdk-ferox-safe-ground.test.cjs` |
| 14 | **Never locked up** | It eats before it clicks anything else on its turn. Eating, drinking and changing weapon drop the attack, so it clicks Attack again on the same turn, and again when its attack has been ready for four ticks with nothing coming of it. A mage out of runes draws another weapon, or hits with its staff. A staff that refuses its autocast (a Staff of the dead and an Ancient spell) is left alone after three clicks. | `out of runes`; `tests/pvp-fighter-stuck.test.cjs` |

## What the plan does, not the script

Who logs in, where (the hotspot), with which kit and profile, how many, and when they come and go;
re-gearing and restocking after a death or a kill; which players are its fellow bots (handed in as
the briefing's `bots`), and which fights between bots happen at all. See
[bot-deployment.md](bot-deployment.md).

**Bounty Hunter equipment.** For the crater the plan swaps parts of a drawn kit for Bounty Hunter versions, from
`plugins/player-sdk/plan/pvp/data/bounty-hunter-gear.json`. `always` lists what a kit's item becomes when the bot has
the levels for it; `sometimes` lists what one kit in four gets otherwise (the corrupted sets from 20 Defence, the
ornamented items, Morrigan's thrown weapons). The table covers all (bh) weapons and armour. It leaves out the elder
maul (or) (no kit has an elder maul), the ornamented dragon crossbow, scimitar and mace (no special attack here) and
the bounty hunter hats. A weapon there with a special attack is also in the script's `specWeapons`
(`pvp-fighter/data/combat.json`), or the bot would never draw it. Tests: `tests/bounty-hunter-bot-gear.test.cjs`.
