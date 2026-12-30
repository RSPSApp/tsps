/**
 * Farming: patches, growth, tools and storage, Tithe Farm, the Farming Guild and Hespori.
 * The parts live in ./farming/ (see Farming.md); Patches.Farming attaches every hook but the charcoal furnaces'.
 */
module.exports = {
  name: "Farming",
  description: "Farming: patches, crop growth, tools and storage, Tithe Farm, the Farming Guild and Hespori.",
  config: {
    "Farming:tickRateMultiplier": require("./SkillActions").tickRateConfig("raking and harvesting"),
    "Farming:growthMultiplier": {
      type: "number", label: "Crop growth speed", default: 1, min: 0, max: 60_000, exclusiveMin: true,
      help: "Makes crops and seedlings grow this many times faster. 1 is the normal speed. A Grid Master world defaults to 5 here. Weeds, compost bins and Tithe Farm keep theirs. Crops already planted keep the growth they have done and continue at the new speed.",
    },
  },
  members: true,
  register(api) {
    api.onCustomEvent("farming:query-content", answerContent);
    api.onCustomEvent("farming:register-crop", require("./farming/Data.Farming").registerCrop);
    require("./farming/Core.Farming").init(api);
    require("./farming/Charcoal.Farming").attach(api); // before Patches, whose login draws what is near
    require("./farming/Patches.Farming").attach(api);
  },
};

function answerContent(request) {
  const data = require("./farming/Data.Farming");
  const patches = require("./farming/Patches.Farming");
  request.patches = {
    find: (player, id) => data.CACHE.patches.find(patch => patch.id === id && patches.nearPatch(player, patch)),
    stateFor: patches.stateFor,
    syncPatch: patches.syncPatch,
  };
  request.patchModel = { resetWillowBranches: require("./farming/Model.Farming").resetWillowBranches };
  request.herbs = () => [...data.CROPS.values()].filter(crop => crop.type === "HERB")
    .map(({ seed, produce }) => ({ seed, produce }));
}
