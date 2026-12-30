# The Mastering Mixology bot

`mastering_mixology` (plan `mastering_mixology_solo`) goes down to the Alchemical Society's lab under Aldarin, lets Clanila and Supervisor Lalo say their piece the first time, turns herbs from the lobby's bank into paste, fills the hopper, and then fills the three orders on the board at once: it mixes each from the levers, finishes it at the retort, agitator or alembic (clicking the retort every tick and the others on their cue) and puts all three on the belt for the bonus. Digweed that ripens goes into the best potion of the board. It stops when a paste the board needs runs out and the bank has no herb for it.

It uses whatever herbs the bank holds, each load for the paste there is least of, the most plentiful herb first. The orders, the mixer and the machines are read from the lab's varbits; the potions, herbs and machines themselves are `sdk.data.server.bossFight("Mastering Mixology")`, from the plugin's own tables (`Facts.Mixology.js`). Spending the resin is not covered.

Test: `server/tests/mastering-mixology-bot.test.cjs`.
