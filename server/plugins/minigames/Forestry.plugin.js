/**
 * Forestry (https://oldschool.runescape.wiki/w/Forestry): chopping near other woodcutters with
 * a forestry kit brings events that pay Anima-infused bark. Built from rsprox recordings
 * (plugins/minigames/data/forestry.json); the units are in ./forestry/:
 * - Spawns: when and where an event appears and who it rewards;
 * - Sapling: the Struggling Sapling;
 * - Entlings: the Friendly Ent, pruning the entlings;
 * - Roots: Rising Roots.
 * Its events run on free-to-play worlds too (Wiki: Forestry); ForestryMembers.plugin.js adds the rest.
 */
const Common = require("./forestry/Common.Forestry");
const Spawns = require("./forestry/Spawns.Forestry");
const Sapling = require("./forestry/Sapling.Forestry");
const Entlings = require("./forestry/Entlings.Forestry");
const Roots = require("./forestry/Roots.Forestry");
const Forester = require("./forestry/Forester.Forestry");

module.exports = {
  name: "Forestry",
  description: "Adds Forestry's free-to-play woodcutting events, the Struggling Sapling, the Friendly Ent and Rising Roots, which pay Anima-infused bark.",
  register(api) {
    Common.init(api);
    Spawns.attachSpawns(api);
    Sapling.attachSapling(api);
    Entlings.attachEntlings(api);
    Roots.attachRoots(api);
    Forester.attachForester(api);
  },
};
