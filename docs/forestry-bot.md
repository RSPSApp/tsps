# Forestry bot

`forestry` (`server/plugins/bots/bot-scripts/minigames/Forestry.BotScripts.js`, the events in `ForestryEvents.BotScripts.js`) cuts trees
with a forestry kit on and takes part in every event that comes of it, for Anima-infused bark. Where to cut and what each event looks
like come from `sdk.data.server.bossFight("Forestry")` (`server/plugins/minigames/forestry/Facts.Forestry.js`, from `forestry.json`).

- Parameters: `grove` (Draynor's willows, Seers' maples, Edgeville's yews), `logs` (bank or drop) and `events` (0 = forever).
- Plans: `forestry_solo`, and `forestry-group` for several at the same willows, which is how the events pay best.

How it plays each event, from what is on screen alone:

- **Struggling sapling**: keeps every recipe the sapling may still want and rules out what does not fit the percentage it gives.
- **Rising roots**: the glowing root first.
- **Flowering bushes**: tries bushes until two answer, then carries pollen between them until they close.
- **Entlings**: gives the cut each one calls for, in turns when it is two.
- **Pheasants**: takes the egg from the nest just left, and steps back before a bird lands on the other.
- **Poachers**: disarms the trap that has been there longest, unless somebody is at it already.
- **Enchantment ritual**: stands on the circle that shares neither its colour nor its shape.
- **Beehive**: cuts five logs, builds, and cuts again.
- **Leprechaun**: stands in each rainbow and spends the luck on the trees; he banks its logs when its bag is full.
