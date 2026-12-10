"use strict";

// Player script: Pyramid Plunder (Sophanem, members, Thieving 21+, Icthlarin's Little Helper started).
// Walks to the pyramid, searches the outer panels until one opens on the Guardian mummy's lobby,
// starts a run, and plays the eight rooms the way a player does: search the urns, open the Grand
// Gold Chest and the sarcophagus, pick the four doors until one leads on. When its bag is full of
// artefacts it sells them to Simon Templeton. Through the player SDK only.

const OUTSIDE = { x: 3289, y: 2801, z: 0 };
const ARTEFACTS = /^(ivory comb|pottery scarab|pottery statuette|stone seal|stone scarab|stone statuette|gold seal|golden scarab|golden statuette)$/i;
// The tomb's rooms and lobbies are on one far-off map square.
const inTomb = (me) => me.y >= 4400 && me.y <= 4520 && me.x >= 1900 && me.x <= 2000;

const names = (sdk) => sdk.getInventory().filter((item) => ARTEFACTS.test(item.name));

async function sellArtefacts({ sdk, actions, log }) {
  const simon = /Simon Templeton/i;
  await actions.walkTo(3302, 2790, 6).catch(() => null);
  let sold = 0;
  for (const item of names(sdk)) {
    const used = await actions.useItemOnNpc(item.name, simon);
    if (used.success) sold += 1;
    await sdk.waitForTicks(2);
    await actions.dismissBlockingUI();
  }
  log(`Sold ${sold} artefacts to Simon`);
}

/** From outside, get into room 1: search the four panels in turn (one leads to the Guardian mummy), then ask him to start. */
async function enter({ sdk, actions, log, state }) {
  await actions.walkTo(OUTSIDE.x, OUTSIDE.y, 3);
  state.tried ??= new Set();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (sdk.findNearbyNpc(/Guardian mummy/i, { radius: 12 })) {
      await actions.interactNpc(/Guardian mummy/i, "Start-minigame");
      await sdk.waitForTicks(4);
      return inTomb(sdk.getPlayer()) && !sdk.findNearbyNpc(/Guardian mummy/i, { radius: 12 });
    }
    if (inTomb(sdk.getPlayer())) {
      // An abandoned lobby: out through its door, and the next panel.
      await actions.interactLoc(/door|exit/i, "Leave Tomb").catch(() => null);
      await sdk.waitForTicks(4);
      if (inTomb(sdk.getPlayer())) await actions.walkTo(OUTSIDE.x, OUTSIDE.y, 3).catch(() => null);
      continue;
    }
    const panels = sdk.getNearbyLocs({ radius: 25 }).filter((loc) => /anonymous looking door/i.test(loc.name));
    if (!panels.length) {
      log("No outer panel near the pyramid");
      return false;
    }
    let next = panels.find((loc) => !state.tried.has(`${loc.x},${loc.y}`));
    if (!next) {
      state.tried.clear();
      next = panels[0];
    }
    state.tried.add(`${next.x},${next.y}`);
    await actions.interactLoc(next, "Search");
    await sdk.waitForTicks(5);
  }
  return false;
}

/** The speartrap across the room's entrance: Pass it (it may take a few tries) before anything inside can be reached. */
async function crossTrap({ sdk, actions }) {
  const start = sdk.getPlayer();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const trap = sdk.findNearbyLoc(/speartrap/i, { radius: 8, option: "Pass" });
    if (!trap) return;
    await actions.interactLoc(trap, "Pass");
    await sdk.waitForTicks(2);
    const now = sdk.getPlayer();
    if (Math.max(Math.abs(now.x - start.x), Math.abs(now.y - start.y)) >= 3) return;
  }
}

/** The nearest loc of a name offering an option that this room has not had done yet, by position. */
function nextLoc(sdk, name, option, done) {
  const me = sdk.getPlayer();
  return sdk.getNearbyLocs({ radius: 16 })
    .filter((loc) => name.test(loc.name) && (loc.options ?? []).includes(option) && !done.has(`${option}:${loc.x},${loc.y}`))
    .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0] ?? null;
}

/**
 * One room: search each urn once, the Grand Gold Chest, the sarcophagus, then the four doors until one
 * leads on. A looted container still offers Search (the options are the same for every player), so what
 * is done is remembered here. Returns true once the room changes or the tomb is left, false if stuck.
 */
async function room({ sdk, actions, log }) {
  await crossTrap({ sdk, actions });
  const start = sdk.getPlayer();
  const done = new Set();
  const tries = new Map();
  const act = async (loc, option) => {
    done.add(`${option}:${loc.x},${loc.y}`);
    await actions.interactLoc(loc, option);
  };
  for (let guard = 0; guard < 80; guard += 1) {
    const me = sdk.getPlayer();
    if (!inTomb(me) || Math.abs(me.y - start.y) > 20 || me.z !== start.z) return true; // out, or in the next room
    const urn = nextLoc(sdk, /^urn$/i, "Search", done);
    if (urn) { await act(urn, "Search"); continue; }
    const chest = nextLoc(sdk, /grand gold chest/i, "Search", done);
    if (chest) { await act(chest, "Search"); continue; }
    const lid = nextLoc(sdk, /sarcophagus/i, "Open", done);
    if (lid) { await act(lid, "Open"); continue; }
    const body = nextLoc(sdk, /sarcophagus/i, "Search", done);
    if (body) { await act(body, "Search"); continue; }
    // Everything is looted: pick the doors until one leads on (each a few times; a pick can fail).
    const door = nextLoc(sdk, /tomb door/i, "Pick-lock", done);
    if (!door) {
      await sdk.waitForTicks(3);
      if (guard > 60) break;
      continue;
    }
    const key = `Pick-lock:${door.x},${door.y}`;
    tries.set(key, (tries.get(key) ?? 0) + 1);
    await actions.interactLoc(door, "Pick-lock");
    await sdk.waitForTicks(3);
    if (tries.get(key) >= 3) done.add(key);
  }
  log("A room took too long");
  return false;
}

async function run(ctx) {
  const { sdk, params, log, state } = ctx;
  state.runs ??= 0;
  while (!params.runs || state.runs < params.runs) {
    if (names(sdk).length >= params.sellAt) await sellArtefacts(ctx);
    if (!inTomb(sdk.getPlayer()) && !(await enter(ctx))) {
      await sdk.waitForTicks(100);
      continue;
    }
    for (let rooms = 0; rooms < 8 && inTomb(sdk.getPlayer()); rooms += 1) {
      if (!(await room(ctx))) break;
    }
    state.runs += 1;
    log(`Run ${state.runs} done`);
  }
  return "stop";
}

const pyramidPlunder = {
  id: "pyramid_plunder",
  group: "minigames",
  name: "Pyramid Plunder",
  members: true,
  description:
    "Plays Pyramid Plunder in Sophanem: gets into the tomb through the Guardian mummy, loots each room's urns, chest and " +
    "sarcophagus, picks the doors on, and sells the artefacts to Simon Templeton.",
  params: {
    runs: { type: "number", label: "Runs before it stops (0 = forever)", default: 0, min: 0 },
    sellAt: { type: "number", label: "Sell to Simon once this many artefacts are in the bag", default: 20, min: 1, max: 28 },
  },
  setup: { skills: { thieving: 50 }, quests: { "Icthlarin's Little Helper": "complete" } },
  progress: () => true,
  run,
};

module.exports = {
  name: "PyramidPlunderScript",
  description: "Player script: Pyramid Plunder.",
  members: true,
  script: pyramidPlunder,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(pyramidPlunder));
  },
};
