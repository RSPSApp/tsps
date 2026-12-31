# Stealing artefacts bot

The minigame is `server/plugins/minigames/StealingArtefacts.plugin.js` and its units; its sources are in `Common.StealingArtefacts.js`.

The `stealing_artefacts` script (plan `stealing_artefacts_solo`) hears from Captain Khaled which house it is, climbs to the drawers, picks their lock and runs the artefact back. The houses, drawers and the guards' posts and patrol bounds are `sdk.data.server.bossFight("Stealing artefacts")` (`Facts.StealingArtefacts.js`).

- It walks to the house and runs back, so it has the energy where the guards are.
- With an artefact it looks 14 ticks ahead at where it could run and where the guards would be, and takes the way that gets it farthest without one beside it. Guards pursue within 8 tiles. The script estimates safe spots and returns from the five northern routes, the south-east patrol, the two fixed bridge posts and the south-west guard's wandering bounds. At the ground-floor drawer it tries the lock after 40 ticks even if the forecast stays blocked.
- When no way is clear it waits where no guard sees it, or up the house's ladder. After 120 ticks it takes chances and after 320 it runs straight: a catch only costs another errand.

The planner keeps up to 64 alternatives per tick. Two paths to the same tile can draw the bridge guard in different directions. In the four seeded scenarios the bot delivered eight artefacts and was caught once.
