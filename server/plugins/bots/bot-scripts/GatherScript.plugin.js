"use strict";

// Bot script: gather from objects or NPCs (trees, rocks, fishing spots, stalls) in an area,
// and when the inventory is full drop, bank or stop. One script for every gathering skill:
// woodcutting is target=Oak option="Chop down", fishing kind=npc target="Fishing spot" option=Net.

// A full inventory that stays full, and a target that is never found, are given up on after this many tries.
const MAKE_ROOM_ATTEMPTS = 3;
const GATHER_ATTEMPTS = 10;

// A kept name matches a whole word of the item's name ("axe" keeps "Bronze axe", not "Waxed gloves"; "lobster pot" keeps the pot).
const keeper = (words) => {
  const escaped = (words ?? []).map((word) => String(word).trim()).filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = escaped.length ? new RegExp(`(^|[^a-z])(${escaped.join("|")})([^a-z]|$)`, "i") : null;
  return (name) => Boolean(pattern && pattern.test(name));
};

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
    keep: { type: "list", label: "Items never dropped or banked (tools); matched as whole words", default: ["axe", "pickaxe", "net", "rod", "harpoon", "lobster pot", "bait", "feather", "tinderbox", "knife", "hammer", "chisel", "coins"] },
    trips: { type: "number", label: "Inventories to fill (0 = forever)", default: 0, min: 0 },
  },
  tasks: [
    {
      name: "make room",
      when: ({ sdk }) => sdk.client.read.getInventory().length >= 28,
      async run(ctx) {
        const { sdk, params, log, state } = ctx;
        // One full inventory is one trip, however many passes it takes to empty it.
        if (!state.gatherFilling) {
          state.gatherFilling = true;
          state.gatherTrips = (state.gatherTrips ?? 0) + 1;
        }
        if (params.trips && state.gatherTrips >= params.trips) return "stop";
        if (params.whenFull === "stop") return "stop";
        const isKept = keeper(params.keep);
        const loose = () => [...new Set(sdk.client.read.getInventory().map((item) => item.name))].filter((name) => !isKept(name));
        if (params.whenFull === "drop") {
          for (const name of loose()) await sdk.client.actions.dropItem(name);
        } else {
          // Walk to the bank tile (when given), open a bank as a player does, deposit all but the kept items.
          if (params.bank) {
            const walked = await sdk.client.actions.walkTo(params.bank.x, params.bank.y, 2);
            if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
          }
          const opened = await sdk.client.actions.openBank();
          if (!opened.success) throw new Error(`Could not open a bank: ${opened.message}`);
          for (const name of loose()) await sdk.client.actions.depositItem(name, -1);
          await sdk.client.actions.closeBank();
        }
        // Check it worked: a full inventory that stayed full is a failure, retried and then given up on.
        if (sdk.client.read.getInventory().length >= 28) {
          state.makeRoomFails = (state.makeRoomFails ?? 0) + 1;
          log(`Inventory still full after ${params.whenFull} (attempt ${state.makeRoomFails} of ${MAKE_ROOM_ATTEMPTS})`);
          if (state.makeRoomFails >= MAKE_ROOM_ATTEMPTS) return "stop";
          await sdk.client.actions.waitForTicks(2);
          return undefined;
        }
        state.makeRoomFails = 0;
        state.gatherFilling = false;
        if (params.whenFull === "bank") log(`Banked trip ${state.gatherTrips}`);
        return undefined;
      },
    },
    {
      name: "go to the area",
      // Outside the radius, or after failed gathers: walk back to the middle of the area and look again.
      when: ({ sdk, params, state }) => params.area && ((state.gatherFails ?? 0) >= 2 || Math.max(Math.abs(sdk.client.read.getPlayer().x - params.area.x), Math.abs(sdk.client.read.getPlayer().y - params.area.y)) > params.radius),
      async run({ sdk, params, state }) {
        const walked = await sdk.client.actions.walkTo(params.area.x, params.area.y, 3);
        if (!walked.success) throw new Error(`Could not reach the area: ${walked.message}`);
        state.gatherFails = 0;
      },
    },
    {
      name: "gather",
      async run({ sdk, params, log, state }) {
        const result = await sdk.client.actions.gather(params.target, params.option, { npc: params.kind === "npc" });
        if (result.success) {
          state.gatherFails = 0;
          state.gatherGiveUp = 0;
          return undefined;
        }
        log(result.message);
        state.gatherFails = (state.gatherFails ?? 0) + 1;
        state.gatherGiveUp = (state.gatherGiveUp ?? 0) + 1;
        if (state.gatherGiveUp >= GATHER_ATTEMPTS) {
          log(`Nothing to gather after ${GATHER_ATTEMPTS} tries; stopping`);
          return "stop";
        }
        await sdk.client.actions.waitForTicks(3);
        return undefined;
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
