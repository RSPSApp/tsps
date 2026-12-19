"use strict";

// Bot script: gather from objects or NPCs (trees, rocks, fishing spots, stalls) in an area,
// and when the inventory is full drop, bank or stop. One script for every gathering skill:
// woodcutting is target=Oak option="Chop down", fishing kind=npc target="Fishing spot" option=Net.
const gather = {
  id: "gather",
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
      when: ({ sdk }) => sdk.client.read.getInventory().length >= 28,
      async run(ctx) {
        const { sdk, params, log } = ctx;
        ctx.state.gatherTrips = (ctx.state.gatherTrips ?? 0) + 1;
        if (params.trips && ctx.state.gatherTrips >= params.trips) return "stop";
        const kept = (name) => params.keep.some((word) => name.toLowerCase().includes(word.toLowerCase()));
        if (params.whenFull === "stop") return "stop";
        if (params.whenFull === "drop") {
          for (const name of new Set(sdk.client.read.getInventory().map((item) => item.name))) {
            if (!kept(name)) await sdk.client.actions.dropItem(name);
          }
          return undefined;
        }
        // Walk to the bank tile (when given), open a bank as a player does, deposit all but the kept items.
        if (params.bank) {
          const walked = await sdk.client.actions.walkTo(params.bank.x, params.bank.y, 2);
          if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
        }
        const opened = await sdk.client.actions.openBank();
        if (!opened.success) throw new Error(`Could not open a bank: ${opened.message}`);
        for (const name of new Set(sdk.client.read.getInventory().map((item) => item.name))) {
          if (!kept(name)) await sdk.client.actions.depositItem(name, -1);
        }
        await sdk.client.actions.closeBank();
        log(`Banked trip ${ctx.state.gatherTrips}`);
        return undefined;
      },
    },
    {
      name: "go to the area",
      when: ({ sdk, params }) => params.area && Math.max(Math.abs(sdk.client.read.getPlayer().x - params.area.x), Math.abs(sdk.client.read.getPlayer().y - params.area.y)) > params.radius,
      async run({ sdk, params }) {
        const walked = await sdk.client.actions.walkTo(params.area.x, params.area.y, 3);
        if (!walked.success) throw new Error(`Could not reach the area: ${walked.message}`);
      },
    },
    {
      name: "gather",
      async run({ sdk, params, log }) {
        const result = await sdk.client.actions.gather(params.target, params.option, { npc: params.kind === "npc" });
        if (!result.success) {
          log(result.message);
          await sdk.client.actions.waitForTicks(3);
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
  description: "Bot script that gathers from objects or NPCs for any gathering skill.",
  script: gather,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScript);
  },
};
