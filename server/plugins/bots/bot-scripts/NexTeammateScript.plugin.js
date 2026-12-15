"use strict";
const Briefing = require("./Briefing.BotScripts");

// Bot script: a Nex teammate. It waits in the Ancient Prison's safe room for its owner, follows them through the
// Ancient Barrier (the public chamber, or the owner's private fight, which it joins by name: the owner must have it
// as a friend) and fights Nex the way the Wiki's small-team strategy goes: Protect from Missiles in her shadow phase
// and Protect from Magic otherwise, Piety or Rigour, the mage she calls killed first, brews and restores to stay up.
// It leaves with its owner: once they are gone it stops. Through the player SDK only.

const BARRIER = { x: 2908, y: 5202, z: 0 };
const CHAMBER = { minX: 2910, maxX: 2940, minY: 5188, maxY: 5218 };
const inChamber = (at) => at && at.x >= CHAMBER.minX && at.x <= CHAMBER.maxX && at.y >= CHAMBER.minY && at.y <= CHAMBER.maxY;

// What a player knows of the fight, he reads from Nex's shouts in the chatbox ("Darken my shadow!", "Fumus, don't fail me!")
// and from the room (her NPC, the mage standing there). The script remembers them as a player would; nothing is handed in.
const PHASE_LINES = [
  [/^Fill my soul with smoke!$|^AT LAST!$/i, "smoke"],
  [/^Darken my shadow!$/i, "shadow"],
  [/^Flood my lungs with blood!$/i, "blood"],
  [/^Infuse me with the power of ice!$/i, "ice"],
  [/^NOW, THE POWER OF ZAROS!$/i, "zaros"],
];
const CALL_LINE = /^(.+), don't fail me!$/i;

/** Reads Nex's new shouts into the fight memory: `{ serial, phase, mage }`. Returns the memory. */
function learn(sdk, memory) {
  for (const line of sdk.getChat({ types: ["typed"], from: /^Nex$/i, limit: Infinity })) {
    if (line.serial <= memory.serial) continue;
    memory.serial = line.serial;
    const text = String(line.text).replace(/<[^>]*>/g, "").trim();
    const phase = PHASE_LINES.find(([pattern]) => pattern.test(text));
    if (phase) { memory.phase = phase[1]; memory.mage = null; continue; }
    const call = CALL_LINE.exec(text);
    if (call) memory.mage = call[1];
  }
  return memory;
}

/** The fight as the room shows it: Nex's NPC in view, the phase from her shouts, the called mage while it stands. */
function fightNow(sdk, memory) {
  const nex = sdk.findNearbyNpc?.(/^Nex$/i, { radius: 30 }) ?? null;
  learn(sdk, memory);
  if (!nex) { memory.phase = null; memory.mage = null; return null; }
  if (memory.mage && !sdk.findNearbyNpc(new RegExp(`^${memory.mage}$`, "i"), { radius: 30 })) memory.mage = null;
  return { phase: memory.phase, mage: memory.mage };
}

/** The protection prayer for the phase: her shadow phase is ranged, the rest of her attacks magic. */
const protectionFor = (phase) => (phase === "shadow" ? "Protect from Missiles" : "Protect from Magic");

/** Who to hit: the mage she called (it must die before she can be hurt again), else Nex. */
const targetFor = (fight) => fight?.mage ?? "Nex";

/** Follows the owner through the barrier: Pass (normal) into the public chamber, Pass (private) and Join their fight. */
async function followIn(ctx) {
  const { sdk, actions, params, log } = ctx;
  const S = sdk;
  await actions.walkTo(BARRIER.x, BARRIER.y, 2);
  const barrier = sdk.findNearbyLoc(/^Ancient Barrier$/i, { radius: 6 });
  if (!barrier) throw new Error("No Ancient Barrier here (the bot is not in the Ancient Prison)");
  if (params.private) {
    await actions.interactLoc(barrier, "Pass (private)");
    await actions.navigateDialog([/join/i]);
    if (sdk.getPrompt()) sdk.sendTextDialog(params.owner);
    await sdk.waitForTicks(4);
    if (!fightNow(sdk, ctx.state.nex ??= { serial: 0, phase: null, mage: null })) log(`Could not join ${params.owner}'s fight: they must have this bot as a friend`);
  } else {
    await actions.interactLoc(barrier, "Pass (normal)");
    await actions.navigateDialog([/^yes/i]);
    await sdk.waitForTicks(3);
  }
}

/** One turn of the fight: prayers, eating and drinking, and the right target. */
async function fightTurn({ sdk, actions, params }, fight) {
  const S = sdk;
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
  const S = sdk;
  const self = S.self();
  if (!params.owner) throw new Error("A Nex teammate needs an owner (the player it fights for)");
  log(`Waiting for ${params.owner} at the Ancient Barrier`);
  for (;;) {
    const brief = Briefing.of(sdk);
    if (brief.ownerOnline === false) return "stop"; // its player logged out: so does it
    const fight = fightNow(sdk, (ctx.state.nex ??= { serial: 0, phase: null, mage: null }));
    if (fight) {
      await fightTurn(ctx, fight);
      await sdk.waitForTicks(2);
      continue;
    }
    // The owner went through the barrier: into the public chamber, or (a private fight) out of the prison's safe room.
    const ownerAt = brief.ownerAt;
    const gone = ownerAt && (inChamber(ownerAt) || (params.private && Math.max(Math.abs(ownerAt.x - BARRIER.x), Math.abs(ownerAt.y - BARRIER.y)) > 15));
    if (gone) {
      await followIn(ctx);
      continue;
    }
    await sdk.waitForTicks(5);
  }
}

const nexTeammate = {
  id: "nex_teammate",
  name: "Nex teammate",
  members: true,
  description: "Waits for its player in the Ancient Prison, follows them into Nex's chamber and fights her: phase prayers, the called mage first, brews and restores.",
  params: {
    owner: { type: "string", label: "The player it fights for" },
    role: { type: "choice", label: "Role", choices: ["melee", "ranged"], default: "melee" },
    private: { type: "boolean", label: "The owner fights in their private chamber (the bot joins by name)", default: false },
    briefing: Briefing.PARAM,
  },
  progress: () => true,
  liveParams: true,
  onStart: (ctx) => Briefing.keep(ctx),
  run,
};

module.exports = {
  name: "NexTeammateScript",
  description: "Player script: a Nex teammate.",
  members: true,
  script: nexTeammate,
  protectionFor,
  targetFor,
  learn,
  fightNow,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(nexTeammate));
  },
};
