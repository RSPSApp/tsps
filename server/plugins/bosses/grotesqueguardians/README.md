# Grotesque Guardians

The plugin's units: `Roof` (the roof instance, entrance, bell, exit and hits), `Fight` (the
normal four phases and their hazards), `Combat` (the normal attacks), `Kills` (deaths, loot and
kill count), `CombatAchievements` (the tasks the fight decides: [docs/combat-achievements.md](../../../../docs/combat-achievements.md)), `Retrieval` (the magical chest that keeps a death's items:
[docs/gravestones.md](../../../../docs/gravestones.md#the-grotesque-guardians-magical-chest)), `Echo` (the Leagues VI Echo's entry) and `EchoFight` (the Echo encounter).

## The Echo (Leagues VI)

A League character carrying the Morytania echo orb who answers Yes at the Roof Entrance goes up
4 ticks later to a private roof where Dusk (Echo) is already waiting; no task is needed, 75
Slayer is. The encounter is not the normal four phases: Dusk stays in the middle and is joined by
Dawn below 90% and Definitely Not Dusk below about 65%, and below a third he leaps south, flinging the player
against the bell, and leaves echoing flames from then on. `EchoFight.GrotesqueGuardians.js` says
what each attack does; the numbers are in `data/grotesque-guardians.json` `echo`, and the facts
and their sources in [docs/echo-grotesque-guardians.md](../../../../docs/echo-grotesque-guardians.md).

The shared Echo service ([docs/echo-bosses.md](../../../../docs/echo-bosses.md)) dresses each
gargoyle in its Echo appearance and profile, holds the encounter's token and adds the Echo
equipment roll, kill count and time on completion. The Guardians' normal table is rolled once, on
Dusk's middle tile. Leaving, disconnecting, death and the roof closing end the encounter; leaving while Dusk dies still
completes it.

Developer commands: `::echogg` puts a League character on the top floor by the Roof Entrance with
the roof unlocked and the orb in hand; `::echogghp <hitpoints>` sets Dusk (Echo)'s hitpoints.
