"use strict";

// What the activities played in rounds share (the Wintertodt, Tempoross): when a job needs another click, going through a way with a
// question in it, and emptying what the game owes for its rounds into the bank.

/** So many ticks without a motion, a step or anything gained, and it clicks again. */
const IDLE_TICKS = 4;
/** A motion says it is at work, unless it is the one it clicked in and nothing was gained since; and with nothing gained for so long it clicks again all the same. */
const FRUITLESS_TICKS = 12;
const SCENE = 64;
const WAY_TICKS = 12;
const WAY_TRIES = 5;
const REWARD_TICKS = 100;
const TRAVEL_TICKS = 2000;
const BAG = 28;

const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const inBox = (tile, box) => tile.z === box.z && tile.x >= box.minX && tile.x <= box.maxX && tile.y >= box.minY && tile.y <= box.maxY;
/** The last lines the game itself sent, its messages and what is said by an NPC: anyone near by can type the same words, and those are another player's. */
const told = (sdk, limit) => sdk.client.read.getChat({ types: ["game", "typed"], limit });
const nearest = (from, list) => [...list].sort((a, b) => apart(from, a) - apart(from, b))[0] ?? null;

/** Whether it has the levels a tool asks for (`{ name, levels }`), as they are now: a boost counts. */
const canUse = (sdk, { levels }) => Object.entries(levels).every(([skill, level]) => sdk.client.read.getSkill(skill).level >= level);

/** What `due` keeps in a script's state. */
const NO_JOB = Object.freeze({ job: null, clickedAt: -Infinity, movedAt: -Infinity, gainedAt: -Infinity, motionBefore: -1, sign: "" });

/**
 * Whether a job wants a click now: it is a new one, or nothing has come of the last click for `patience` ticks. `sign` changes with
 * every step and every item gained; `motion` is the player's animation (-1 for none), and `works` says the job shows one while it goes on.
 */
function due(state, { tick, name, sign, motion, works, patience = IDLE_TICKS }) {
  if (sign !== state.sign) Object.assign(state, { sign, gainedAt: tick, movedAt: tick });
  else if (works && motion >= 0 && (motion !== state.motionBefore || state.gainedAt > state.clickedAt) && tick - Math.max(state.gainedAt, state.clickedAt) < FRUITLESS_TICKS) state.movedAt = tick;
  if (state.job === name && tick - Math.max(state.clickedAt, state.movedAt) < patience) return false;
  Object.assign(state, { job: name, clickedAt: tick, motionBefore: motion });
  return true;
}

/** Walks to a way in or out and takes it, answering its question with `way.confirm`; whether `arrived()` came true. */
async function takeWay({ sdk, log }, way, arrived, { ticks = WAY_TICKS } = {}) {
  const { read, write, actions } = sdk.client;
  const walked = await actions.walkTo(way.tile.x, way.tile.y, 2, { z: way.tile.z, timeoutTicks: TRAVEL_TICKS });
  if (!walked.success) throw new Error(`Could not reach the ${way.object}: ${walked.message}`);
  for (let tries = 0; tries < WAY_TRIES; tries++) {
    const loc = read.findNearbyLoc(way.object, { option: way.option });
    if (loc) write.interactLoc(loc.x, loc.y, loc.id, way.option);
    for (let waited = 0; waited < ticks; waited++) {
      await actions.waitForTicks(1);
      if (arrived()) return true;
      const dialog = read.getDialog();
      if (dialog?.options?.length) write.clickDialog(Math.max(0, dialog.options.indexOf(way.confirm)));
      else if (dialog) write.continueDialog();
    }
  }
  log(`Could not get through the ${way.object}`);
  return false;
}

/**
 * Searches what pays for the rounds until nothing is owed, putting it in the bank whenever the bag is full. `reward` is
 * `{ object, option, varbit, tool }`, `tool` being what it is searched with and who hands it out (`{ id, name, npc, option }`); `mine(item)` says which items it works with, of which it keeps those it came with.
 */
async function emptyReward({ sdk, log }, { reward, bank }, mine) {
  const { read, write, actions } = sdk.client;
  const owed = () => read.getVarbit(reward.varbit);
  const walked = await actions.walkTo(bank.x, bank.y, 5, { z: bank.z, timeoutTicks: TRAVEL_TICKS });
  if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
  const { tool } = reward;
  // What it came with, not a second axe or torch it was given.
  const kept = new Set(read.getInventory().filter(mine).map(({ id }) => id));
  if (tool) kept.add(tool.id);
  const hasTool = () => read.getInventory().some(({ id }) => id === tool.id);
  const full = () => read.getInventory().length >= BAG;
  const bankRest = async () => {
    const opened = await actions.openBank();
    if (!opened.success) throw new Error(`Could not open the bank: ${opened.message}`);
    const rest = new Map(read.getInventory().filter(({ id }) => !kept.has(id)).map((item) => [item.id, item]));
    for (const item of rest.values()) await actions.depositItem(item, -1);
    await actions.closeBank();
  };
  // Nothing is handed out to a full bag.
  if (full()) await bankRest();
  if (tool && !hasTool()) {
    const giver = read.getNearbyNpcs({ radius: SCENE }).find((npc) => npc.id === tool.npc);
    if (!giver) throw new Error(`Nobody in sight has a ${tool.name}`);
    write.interactNpc(giver.index, tool.option);
    await actions.waitForCondition(hasTool, WAY_TICKS * 2).catch(() => null);
    // It may have taken the last slot.
    if (full()) await bankRest();
  }
  while (owed() > 0) {
    const before = owed();
    const source = read.findNearbyLoc(reward.object, { radius: SCENE, option: reward.option });
    if (!source) throw new Error(`No ${reward.object} in sight`);
    write.interactLoc(source.x, source.y, source.id, reward.option);
    await actions.waitForCondition(() => owed() === 0 || full(), REWARD_TICKS).catch(() => null);
    await actions.dismissBlockingUI();
    log(`Took ${before - owed()} rewards from the ${reward.object.toLowerCase()}`);
    await bankRest();
    if (owed() === before) throw new Error(`The ${reward.object.toLowerCase()} gives nothing`);
  }
}

/** Ticks for someone to come into view (they may have wandered off, or be back from the dead in a minute), and to begin to speak. */
const SEEN_TICKS = 100;
const ANSWER_TICKS = 20;

/** Clicks through whatever is said, giving these answers where it is asked, until `done()`; whether that came true. */
async function talk(sdk, answers, done, ticks) {
  const { read, write, actions } = sdk.client;
  for (let waited = 0; waited < ticks; waited++) {
    if (done()) return true;
    const dialog = read.getDialog();
    if (dialog?.options?.length) write.clickDialog(Math.max(0, dialog.options.findIndex((option) => answers.includes(option))));
    else if (dialog) write.continueDialog();
    await actions.waitForTicks(1);
  }
  return done();
}

/** Walks up to someone and talks to them. */
async function ask(sdk, { npc: name, option }) {
  const seen = () => sdk.client.read.getNearbyNpcs({ radius: SCENE }).find((one) => one.name === name && one.options.includes(option));
  // Just arrived, it may not have come into view yet.
  await sdk.client.actions.waitForCondition(() => Boolean(seen()), SEEN_TICKS).catch(() => null);
  const npc = seen();
  if (!npc) throw new Error(`No ${name} in sight`);
  sdk.client.write.interactNpc(npc.index, option);
  await sdk.client.actions.waitForCondition(() => sdk.client.read.getDialog() !== null, ANSWER_TICKS).catch(() => null);
}

/** From the rub to standing where it leads. */
const RUB_TICKS = 10;
/** Having moved so far in one tick is a teleport, not a walk. */
const LEAP = 15;

/** Rubs a carried piece of jewellery (`item` is how its name begins) for one of its places; whether it brought the player away. */
async function rub(sdk, { item, place }) {
  const { read, write, actions } = sdk.client;
  const piece = read.getInventory({ notes: false }).find(({ name }) => name.startsWith(item));
  if (!piece) return false;
  const from = read.getPlayer();
  write.useItemSubOption(piece.slot, "Rub", place);
  const gone = () => { const me = read.getPlayer(); return me.z !== from.z || apart(me, from) > LEAP; };
  const went = await actions.waitForCondition(gone, RUB_TICKS).then(() => true, () => false);
  // It lands with its last motion still going.
  await actions.waitForTicks(2);
  return went;
}

module.exports = { told, talk, ask, rub, IDLE_TICKS, NO_JOB, SCENE, apart, inBox, nearest, canUse, due, takeWay, emptyReward };
