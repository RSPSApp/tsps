# Logging out

How the logout button and a lost connection end a session, and the live OSRS facts behind them.

## Logout button

- The press is queued and answered on the next game tick (`World.answerLogoutRequest`), not when
  the packet arrives. Live sends `logout_withreason reason=requested` 0-2 ticks after the click.
- Plugins refuse first through `onCanLogout` (Fight Caves mid-wave); an empty `reason` refuses with no message (the
  [Inferno](./inferno.md#logging-out)'s wave start, after its line). Then the combat check: a
  player hit in the last **16 ticks** is refused with
  "You can't log out until 10 seconds after the end of combat." (an `engine` message). Nothing
  else is sent with a refusal. Only hits taken count: a player who hits an NPC can still log out
  before it hits back, as on live (checked in game).
- An ordinary attack marks the hit by itself. Damage a fight's own script puts on the hit queue counts
  once it calls `Combat.markHeldHit` as it lands (the Judge of Yama, the Leviathan, Zulrah's tail whip).
  A player's explosion or lightning bolt on another player counts the same way, also while an agility obstacle holds it back.
- An accepted logout sends the logout response, closes the socket and leaves the world on the
  same tick.
- A hit from a fight's script (a monster's special on a tile, a stomp, a hazard it makes) counts as it lands, like
  its ordinary attack, a hit for 0 too. Damage that names an NPC source counts by itself; a script that names none
  marks it with `HitDamage.markAttack()`, and neither changes who the player is fighting. Poison and other effects
  over time, a rebound, the player's own damage and scenery or traps with no monster don't count: live lets a player
  log out 10 ticks after a boss's poison splat (rsprox_transcripts/227/02121.txt ticks 43-61; a Leagues world, and it
  shows only that poison doesn't hold). No recording has a logout click right after nothing but a special on a tile, so
  that it counts follows the rule for the attack.
- Scripted damage doesn't count where leaving has a rule of its own that settles the fight. An ordinary attack still
  counts there.
  - The Theatre of Blood and the Tombs of Amascut: leaving a fight is a death (below). Their damage helpers also serve
    the puzzles, mazes and bleeds, which have no attacker. A boss's hit there has a mark that only Dinh's bulwark reads
    ([dinhs-bulwark.md](./dinhs-bulwark.md#which-hits-are-a-monsters)).
  - The Chambers of Xeric: a raider who logs out is put back in while the raid goes on
    ([chambers-of-xeric.md](./chambers-of-xeric.md)).
  - The Gauntlet and the Fortis Colosseum: leaving ends the run and loses what it earned
    ([gauntlet.md](./gauntlet.md), [fortis-colosseum.md](./fortis-colosseum.md)).
  - Barbarian Assault: leaving ends the match, and the wave is lost.

## Lost connection

- A player whose connection closes is queued for removal and leaves on the next tick, unless
  they were hit in the last 16 ticks. Then they stay in the world, can still be attacked and
  fight back, until combat ends or **60 seconds** (100 ticks) pass (`Player.readyToLeaveWorld`). The 60 seconds count
  from when a fight first held them, so standing in a hazard doesn't keep anyone longer.
- `onPlayerDisconnect` hooks fire when the player leaves the world, not when the socket closes,
  so area and minigame state stays in place while a disconnected player is held.
- `forcedLogoutTimer.start(0)` still removes a player at once (bots, Castle Wars, Pest Control),
  unless they are dying or a kill's rewards are due to them.

## Leaving as a death

- The Theatre of Blood and the Tombs of Amascut count leaving a fight as a death for Hardcore players too
  ([ironman.md](./ironman.md)). `Player.wasRemovedByServer` tells a session the server ended (a kick, an update, an
  error in the player's turn) from one the player ended, so that only the latter counts.

## A lost connection

- A client that pings (every 5 s) and then sends nothing for 30 s is dropped as `idle_timeout`. When the check itself comes
  late, the server stood still and hasn't read what was sent meanwhile, so the 30 s start again.

## Dying

- A death finishes before the player leaves the world. From the killing blow to the respawn (5 ticks),
  the logout button is refused with "You need to wait a few moments before you can log out.", and a
  player whose connection closes, or who is kicked, banned, forced out or logged out by a server
  update, stays until the death is done and leaves on that same tick (`Player.heldByDeath`).
  The logout save then holds the death's outcome.
- They are saved where the death brought them back, as with the connection up. A boss room, a minigame or a private quest
  scene gives its own logout spot only to a player who leaves the world from inside it (`Player.leaveAreaBehind`,
  `QuestScenes.end`). A quest that moves the player as its own scene closes asks `standsIn` (`QuestScenes.js`) first.
  The same goes for a teleport that lands on the tick they leave: they are saved where it landed.
- The name stays taken meanwhile, so a new login gets "Your account is already logged in."
- A death that fails ends at once and holds nobody. One that never ends holds a leaving player for 10
  ticks; then it is dropped and they are saved with the items they are carrying.
- A server shutdown doesn't wait: it saves every player as they are ([player saves](./player-saves.md)).
- A player who has left the world can't die in it (`Player.appendDeath`).

## Rewards of a kill

- A player leaves once the rewards due to them are settled. Loot keys, coins, pets, Slayer kills and counts
  come as the victim's or the monster's death ends, so until then every way out waits as it does for a
  death: the button is refused with the same line, and a closed connection, a kick, a forced logout or a
  server update stays until the end of that death (`Player.heldByRewards`). The combat hold comes first.
- It holds the killer, everyone else whose damage counts for the kill and, for a monster in an instance,
  everyone in that instance (`Task.owes` of `NPCDeathTask` and `PlayerDeathTask`), bots included. A
  monster that changes form instead of dying holds nobody.
- At most **20 ticks**, counted from the first refused click or from joining the removal queue; kills that
  follow one another without a break don't extend it. It ends on the first tick nothing is owed, so a
  later kill starts it again. The longest death here, Skotizo's, takes 19.
- A kill settled after that still pays its items: loot keys, coins, blood money, crates and emblems go on
  the floor as the killer's, and a pet is insured in their save (or given to their new login).
- A task that pays players later can hold them the same way by overriding `Task.owes`. The Nightmare's and Nex's fights do, for everyone present when the boss died, until her death scene ends ([The Nightmare](./nightmare.md), [Nex](./nex.md)).

- What a kill dropped in a private room stays the leaving player's, also when a fight holds them there first
  ([npc-drops.md](./npc-drops.md#leaving-a-private-room)).

## Sources

- rsprox captures: 2,415 `logout:logout` clicks in 2,296 recordings (rev 223-239). Refusals
  stop at 15 ticks after the player's last hit taken; logouts succeed from 16 ticks on. The
  refusal text, with its number, was checked in 98 places.
- OSRS Wiki, Logout button: the 60 second timer before the game forcibly logs out a player who
  disconnects during combat.

- "You need to wait a few moments before you can log out." is a live line (rsprox 227/00069,
  227/910251, 228/02178), but no recording has a logout click during a death and the Wiki says
  nothing about one: refusing it, with this line, is our choice. So is refusing it while a kill is settled.

## Not done yet

- Reconnecting to a held player. Live sends a `reconnect` packet that resumes the same character
  (57 in the captures); here a new login while held gets "Your account is already logged in."
- Fight Caves: live accepts the logout and pauses the run at the end of the wave
  (`tzhaar_fightcave_logout` varbit); tsps refuses it until the wave ends.
- Escape with nothing open should open the logout tab.
