# Stealing artefacts bot

The minigame is `server/plugins/minigames/StealingArtefacts.plugin.js` and its units; its sources are in `Common.StealingArtefacts.js`.

The `stealing_artefacts` script (plan `stealing_artefacts_solo`) hears from Captain Khaled which house it is, climbs to the drawers, picks their lock and runs the artefact back. The houses, drawers and the guards' posts are `sdk.data.server.bossFight("Stealing artefacts")` (`Facts.StealingArtefacts.js`).

- It walks to the house and runs back, so it has the energy where the guards are.
- With an artefact it looks 14 ticks ahead at where it could run and where the guards would be, and takes the way that gets it farthest without one beside it. A guard comes for it from 8 tiles and turns back 5 tiles from its post.
- When no way is clear it waits where no guard sees it, or up the house's ladder. After 120 ticks it takes chances and after 320 it runs straight: a catch only costs another errand.

It brings back about one artefact in two (40 to 50% with the test's settings); the western houses, whose only street is a guard's post, cost it the most.
