/**
 * Tutorial Island - "Learning the Ropes", as recorded on OSRS (docs/tutorial-island.md).
 *
 * Progress is the OSRS `tutorial` varp value; the step data (texts, arrows, hint pictures,
 * flashing tabs, highlights, the island's own skilling) is in data/tutorial-island.json. The
 * instructors' words are the Wiki transcripts, played by NpcDialogues. Units:
 *  - Common: the data, progress and shared helpers
 *  - Interface: what each step shows, and the tab clicks that complete steps
 *  - Instructors: transcript variants, conditions and hand-outs (with the Ironman tutor)
 *  - Skills: the pond, tree, fire and range; gating mining, smelting and smithing
 *  - Combat: the equipment steps, the rats, Wind Strike, the level cap and no dying
 *  - Paths: doors, gates, ladders, the bank and the poll booth
 *  - Leave: starting, the skip offer, the Home Teleport off the island and the starter kit
 *
 * On in the shipped world.json, as in OSRS; a world turns it off with "plugins": { "TutorialIsland": false }
 * in its world.local.json.
 */
const Common = require("./tutorialisland/Common.TutorialIsland");

/** Other plugins query the loaded tutorial, including worlds using legacy plugin switches. */
function availability(query) { query.available = true; }

function answerActive(query) { query.active = Boolean(query.player && Common.isActive(query.player)); }

module.exports = {
  name: "TutorialIsland",
  description: "The Tutorial Island onboarding for new players: guided steps, starter items and the route to Lumbridge.",
  config: {
    "TutorialIsland:allowSkip": {
      type: "boolean", label: "Allow skipping Tutorial Island", default: true,
      help: "The Gielinor Guide offers new players to skip the island, which misses some starter items and steps. Turn off to make everyone complete it.",
    },
    "TutorialIsland:starterKit": {
      type: "json", label: "Starter kit", defaultText: "The OSRS starter kit (bronze tools and weapons, runes, food)",
      help: "The items new players get on finishing or skipping the island, replacing the OSRS kit, e.g. [{ \"id\": 1351, \"amount\": 1 }, { \"id\": \"COINS\", \"amount\": 5000 }]. An id is an item id or an item name such as BRONZE_AXE; amount defaults to 1, up to 2147483647. What doesn't fit the inventory goes to the bank, or to the floor (noted where it can be) for an Ultimate Ironman. An empty list gives nothing; the 25 bank coins are still given.",
    },
  },
  register(api) {
    Common.init(api);
    api.onCustomEvent("tutorial:availability", availability);
    api.onCustomEvent("tutorial:is-active", answerActive);
    require("./tutorialisland/Interface.TutorialIsland")(api);
    require("./tutorialisland/Instructors.TutorialIsland")(api);
    require("./tutorialisland/Skills.TutorialIsland")(api);
    require("./tutorialisland/Combat.TutorialIsland")(api);
    require("./tutorialisland/Paths.TutorialIsland")(api);
    require("./tutorialisland/Leave.TutorialIsland")(api);
  },
};
