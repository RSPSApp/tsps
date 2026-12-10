"use strict";

// Bot script: a Nex teammate. It waits in the Ancient Prison's safe room for its owner, follows them through the
// Ancient Barrier (the public chamber, or the owner's private fight, which it joins by name: the owner must have it
// as a friend) and fights Nex the way the Wiki's small-team strategy goes: Protect from Missiles in her shadow phase
// and Protect from Magic otherwise, Piety or Rigour, the mage she calls killed first, brews and restores to stay up.
// It leaves with its owner: once they are gone it stops. Through the player SDK only.

const BARRIER = { x: 2908, y: 5202, z: 0 };
const CHAMBER = { minX: 2910, maxX: 2940, minY: 5188, maxY: 5218 };
const inChamber = (at) => at && at.x >= CHAMBER.minX && at.x <= CHAMBER.maxX && at.y >= CHAMBER.minY && at.y <= CHAMBER.maxY;

/** The protection prayer for the phase: her shadow phase is ranged, the rest of her attacks magic. */
const protectionFor = (phase) => (phase === "shadow" ? "Protect from Missiles" : "Protect from Magic");

/** Who to hit: the mage she called (it must die before she can be hurt again), else Nex. */
const targetFor = (fight) => fight?.mage ?? "Nex";

/** Follows the owner through the barrier: Pass (normal) into the public chamber, Pass (private) and Join their fight. */
async function followIn({ sdk, actions, params, log }, owner) {
  const S = sdk.server;
  await actions.walkTo(BARRIER.x, BARRIER.y, 2);
  const barrier = sdk.findNearbyLoc(/^Ancient Barrier$/i, { radius: 6 });
  if (!barrier) throw new Error("No Ancient Barrier here (the bot is not in the Ancient Prison)");
  if (S.instance(owner)) {
    await actions.interactLoc(barrier, "Pass (private)");
    await actions.navigateDialog([/join/i]);
    if (sdk.getPrompt()) sdk.sendTextDialog(params.owner);
    await sdk.waitForTicks(4);
    if (!S.nexFight(S.self())) log(`Could not join ${params.owner}'s fight: they must have this bot as a friend`);
  } else {
    await actions.interactLoc(barrier, "Pass (normal)");
    await actions.navigateDialog([/^yes/i]);
    await sdk.waitForTicks(3);
  }
}

/** One turn of the fight: prayers, eating and drinking, and the right target. */
async function fightTurn({ sdk, actions, params }, fight) {
  const S = sdk.server;
  const self = S.self();
  const me = sdk.getPlayer();
  const protect = protectionFor(fight.phase);
  if (!sdk.isPrayerActive(protect)) sdk.sendTogglePrayer(protect);
  const boost = params.role === "ranged" ? "Rigour" : "Piety";
  if (!sdk.isPrayerActive(boost)) sdk.sendTogglePrayer(boost);
  if (me.hitpoints < me.maxHitpoints * 0.55) await actions.eatFood(/saradomin brew|anglerfish|shark/i);
  if (sdk.getPrayerState().points < 25) await actions.eatFood(/super restore|prayer potion/i);
  const target = targetFor(fight);
  const fighting = S.target(self);
  if (!fighting || S.npcId(fighting) < 0 || !new RegExp(`^${target}$`, "i").test(sdk.getNearbyNpc(S.index(fighting))?.name ?? "")) {
    await actions.attack(new RegExp(`^${target}$`, "i")).catch(() => null);
  }
}

async function run(ctx) {
  const { sdk, params, log } = ctx;
  const S = sdk.server;
  const self = S.self();
  if (!params.owner) throw new Error("A Nex teammate needs an owner (the player it fights for)");
  log(`Waiting for ${params.owner} at the Ancient Barrier`);
  for (;;) {
    const owner = S.player(params.owner);
    if (!owner) return "stop"; // its player logged out: so does it
    const fight = S.nexFight(self);
    if (fight) {
      await fightTurn(ctx, fight);
      await sdk.waitForTicks(2);
      continue;
    }
    if (S.nexFight(owner) || inChamber(S.location(owner))) {
      await followIn(ctx, owner);
      continue;
    }
    await sdk.waitForTicks(5);
  }
}

const slots = (item, count) => Array.from({ length: count }, () => item);

const KITS = {
  melee: {
    equipment: ["Torva full helm", "Torva platebody", "Torva platelegs", "Osmumten's fang", "Avernic defender", "Amulet of torture", "Infernal cape", "Primordial boots", "Ferocious gloves"],
    potion: "Super combat potion(4)",
  },
  ranged: {
    equipment: ["Armadyl helmet", "Armadyl chestplate", "Armadyl chainskirt", "Twisted bow", ["Dragon arrow", 1000], "Necklace of anguish", "Ava's assembler", "Pegasian boots", "Barrows gloves"],
    potion: "Ranging potion(4)",
  },
};

const nexTeammate = {
  id: "nex_teammate",
  group: "combat",
  name: "Nex teammate",
  members: true,
  description: "Waits for its player in the Ancient Prison, follows them into Nex's chamber and fights her: phase prayers, the called mage first, brews and restores.",
  params: {
    owner: { type: "string", label: "The player it fights for" },
    role: { type: "choice", label: "Role", choices: ["melee", "ranged"], default: "melee" },
  },
  // Its kit and levels, logged in at the safe room by the barrier.
  setup: (params) => {
    const kit = KITS[params.role] ?? KITS.melee;
    return {
      skills: { attack: 99, strength: 99, defence: 99, ranged: 99, magic: 99, hitpoints: 99, prayer: 99 },
      equipment: kit.equipment,
      // One slot each (none of them stacks).
      inventory: [...slots("Saradomin brew(4)", 12), ...slots("Super restore(4)", 8), ...slots(kit.potion, 2), ...slots("Anglerfish", 6)],
      replace: ["inventory", "equipment"],
      location: [2904, 5203, 0],
    };
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "NexTeammateScript",
  description: "Player script: a Nex teammate.",
  members: true,
  script: nexTeammate,
  protectionFor,
  targetFor,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(nexTeammate));
  },
};
