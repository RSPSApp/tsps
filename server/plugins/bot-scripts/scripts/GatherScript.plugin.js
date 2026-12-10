"use strict";

// Player script: gather from objects or NPCs (trees, rocks, fishing spots, stalls) in an area,
// and when the inventory is full drop, bank or stop. One script for every gathering skill:
// woodcutting is target=Oak option="Chop down", fishing kind=npc target="Fishing spot" option=Net.
const gather = {
  id: "gather",
  group: "skilling",
  name: "Gather (any skill)",
  description: "Clicks an option on the nearest matching object or NPC in an area until the inventory is full, then drops, banks or stops. Covers woodcutting, mining, fishing, thieving stalls and the like.",
  params: {
    target: { type: "string", label: "Object or NPC name (e.g. Oak, Copper rocks)", default: "Tree" },
    option: { type: "string", label: "Option to click (e.g. Chop down, Mine, Net)", default: "Chop down" },
    kind: { type: "choice", label: "Object or NPC", choices: ["object", "npc"], default: "object" },
    area: { type: "tile", label: "Where to gather (x y plane); empty for here" },
    radius: { type: "number", label: "How far from the area to look", default: 12, min: 1, max: 30 },
    whenFull: { type: "choice", label: "When the inventory is full", choices: ["drop", "bank", "stop"], default: "drop" },
    bank: { type: "tile", label: "Bank tile for whenFull=bank" },
    keep: { type: "list", label: "Items never dropped or banked (tools)", default: ["axe", "pickaxe", "net", "rod", "harpoon", "bait", "feather", "tinderbox", "knife", "coins"] },
    trips: { type: "number", label: "Inventories to fill (0 = forever)", default: 0, min: 0 },
  },
  tasks: [
    {
      name: "make room",
      when: ({ sdk }) => sdk.getInventory().length >= 28,
      async run(ctx) {
        const { sdk, actions, params, log } = ctx;
        ctx.state.gatherTrips = (ctx.state.gatherTrips ?? 0) + 1;
        if (params.trips && ctx.state.gatherTrips >= params.trips) return "stop";
        const kept = (name) => params.keep.some((word) => name.toLowerCase().includes(word.toLowerCase()));
        if (params.whenFull === "stop") return "stop";
        if (params.whenFull === "drop") {
          for (const name of new Set(sdk.getInventory().map((item) => item.name))) {
            if (!kept(name)) await actions.dropItem(name);
          }
          return undefined;
        }
        await ctx.runScript("bank_items", { ...(params.bank ? { bank: params.bank } : {}), keep: sdk.getInventory().map((i) => i.name).filter(kept) });
        log(`Banked trip ${ctx.state.gatherTrips}`);
        return undefined;
      },
    },
    {
      name: "go to the area",
      when: ({ sdk, params }) => params.area && Math.max(Math.abs(sdk.getPlayer().x - params.area.x), Math.abs(sdk.getPlayer().y - params.area.y)) > params.radius,
      async run({ actions, params }) {
        const walked = await actions.walkTo(params.area.x, params.area.y, 3);
        if (!walked.success) throw new Error(`Could not reach the area: ${walked.message}`);
      },
    },
    {
      name: "gather",
      async run({ sdk, actions, params, log }) {
        const result = await actions.gather(params.target, params.option, { npc: params.kind === "npc" });
        if (!result.success) {
          log(result.message);
          await sdk.waitForTicks(3);
        }
      },
    },
  ],
};

function registerScript(event) {
  event.register(gather);
}

module.exports = {
  name: "GatherScript",
  description: "Player script that gathers from objects or NPCs for any gathering skill.",
  script: gather,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScript);
  },
};
