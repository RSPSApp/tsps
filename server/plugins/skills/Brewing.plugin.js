/**
 * Brewing (https://oldschool.runescape.wiki/w/Brewing), the members part of Cooking: the fermenting vats,
 * valves and barrels of Keldagrim, Port Phasmatys, Aldarin and Burgh de Rott (after The Blood Moon Rises),
 * their apple presses (and the Tree Gnome Stronghold orchard's), their tutors and calquat kegs, from
 * plugins/skills/data/brewing.json. See docs/brewing.md; the units are in brewing/.
 */
module.exports = {
  name: "Brewing",
  members: true,
  description: "Brewing ales and cider at the four breweries: vats, valves, barrels, apple presses, the tutors' ale yeast and calquat kegs.",
  register(api) {
    require("./brewing/Vats.Brewing")(api);
    require("./brewing/Press.Brewing")(api);
    require("./brewing/Tutors.Brewing")(api);
    require("./brewing/Kegs.Brewing")(api);
  },
};
