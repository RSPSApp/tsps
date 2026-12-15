"use strict";
const { withHidden } = require("../../player-sdk/Reads.PlayerSdk");

// Bot script: Slayer. Gets a task from the best Slayer master the bot qualifies for (the master's
// own Assignment option and dialogue, as a player does), walks to the nearest spawns of the task
// monster and kills them with train_combat until the game says the task is done, then goes back for
// the next. Through the player SDK only; the monsters' places come from the world's NPC spawns
// (sdk.npcClusters).

// Masters, the strongest first: the combat level each asks for and where to stand to talk to them.
const MASTERS = [
  { name: "Duradel", combat: 100, slayer: 50, at: { x: 2869, y: 2982, z: 1 } },
  { name: "Nieve", combat: 85, slayer: 1, at: { x: 2432, y: 3423, z: 0 } },
  { name: "Chaeldar", combat: 70, slayer: 1, at: { x: 2445, y: 4431, z: 0 } },
  { name: "Vannaka", combat: 40, slayer: 1, at: { x: 3146, y: 9913, z: 0 } },
  { name: "Mazchna", combat: 20, slayer: 1, at: { x: 3510, y: 3507, z: 0 } },
  { name: "Turael", combat: 0, slayer: 1, at: { x: 2931, y: 3536, z: 0 } },
];
const NEW_TASK = /new task is to kill (\d+) (.+?)\.?$/i;
const OLD_TASK = /still hunting (.+?); you have (\d+) to go/i;
const DONE = "completed your task";
const strip = (text) => String(text ?? "").replace(/<[^>]*>/g, "").trim();

/** The master a bot goes to: the strongest one it meets the combat and Slayer levels of. */
function masterFor(combat, slayer, name) {
  if (name && name !== "best") return MASTERS.find((master) => master.name === name) ?? MASTERS[MASTERS.length - 1];
  return MASTERS.find((master) => combat >= master.combat && slayer >= master.slayer) ?? MASTERS[MASTERS.length - 1];
}

/** A task from what a master says: `{ name, count }` or null. */
function parseTask(text) {
  const line = strip(text);
  const fresh = NEW_TASK.exec(line);
  if (fresh) return { name: fresh[2].trim(), count: Number(fresh[1]) };
  const old = OLD_TASK.exec(line);
  if (old) return { name: old[1].trim(), count: Number(old[2]) };
  return null;
}

/** Names to look a task monster up under: "Aberrant spectres" is the spawn "aberrant spectre". */
function monsterNames(task) {
  const name = task.toLowerCase();
  const names = new Set([name]);
  if (name.endsWith("ies")) names.add(`${name.slice(0, -3)}y`);
  if (name.endsWith("ves")) names.add(`${name.slice(0, -3)}f`);
  if (name.endsWith("es")) names.add(name.slice(0, -2));
  if (name.endsWith("s")) names.add(name.slice(0, -1));
  return [...names];
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Talk to the master through Assignment and read the task off what is said. */
async function askForTask({ sdk, actions, log }, master) {
  await actions.walkTo(master.at.x, master.at.y, 3, { z: master.at.z });
  const talked = await actions.interactNpc(new RegExp(master.name, "i"), "Assignment");
  if (!talked.success) {
    log(`Could not ask ${master.name} for a task: ${talked.message}`);
    return null;
  }
  for (let turn = 0; turn < 12; turn += 1) {
    const dialog = sdk.getDialog();
    const task = parseTask(dialog?.text ?? "") ?? sdk.getChat({ types: ["game", "npc"], limit: 8 }).map((line) => parseTask(line.text)).find(Boolean);
    if (task) {
      await actions.dismissBlockingUI();
      return task;
    }
    if (dialog?.options?.length) sdk.sendClickDialog(0);
    else sdk.sendContinueDialog();
    await sdk.waitForTicks(2);
  }
  await actions.dismissBlockingUI();
  return null;
}

/** The names to attack for a task: the game's own list for it (birds: chicken, duck...), else the task's name. */
// Tasks the game's monster lists do not name, by the names of the monsters they count.
const TASK_MONSTERS = {
  birds: ["chicken", "rooster", "seagull", "terrorbird", "crow", "bird"],
};

function targetsOf(sdk, task) {
  const listed = withHidden(sdk).slayerTaskMonsters?.(task.name) ?? [];
  if (listed.length) return listed;
  return TASK_MONSTERS[task.name.toLowerCase()] ?? monsterNames(task.name);
}

async function walkToMonster({ sdk, actions, log }, task) {
  const S = withHidden(sdk);
  const at = { ...S.location(S.self()), z: 0 }; // spawns are on the ground plane; a bot upstairs walks down
  let spots = S.npcClusters("slayerTask", [task.name.toLowerCase()], at);
  if (!spots.length) spots = S.npcClusters("attackableNames", targetsOf(sdk, task), at);
  if (!spots.length) {
    log(`No spawns of ${task.name} found`);
    return false;
  }
  for (const spot of spots.slice(0, 3)) {
    const walked = await actions.walkTo(spot.x, spot.y, 6, { z: spot.z });
    if (walked.success) return true;
  }
  return false;
}

async function run(ctx) {
  const { sdk, actions, params, state, log } = ctx;
  for (let tasks = 0; !params.tasks || tasks < params.tasks; ) {
    const combat = sdk.getPlayer().combatLevel;
    const master = masterFor(combat, sdk.getSkill("slayer")?.baseLevel ?? 1, params.master);
    const task = await askForTask(ctx, master);
    if (!task) {
      await sdk.waitForTicks(100);
      continue;
    }
    state.task = task;
    log(`Slayer task from ${master.name}: ${task.count} ${task.name}`);
    if (!(await walkToMonster(ctx, task))) {
      // A task it cannot find is asked for again from the weakest master, who replaces it.
      state.task = null;
      await sdk.waitForTicks(50);
      tasks += 1;
      continue;
    }
    log(`Hunting ${targetsOf(sdk, task).join(", ")}`);
    await ctx.runScript("train_combat", {
      style: params.style, target: `^(${targetsOf(sdk, task).map(escapeRegex).join("|")})$`,
      until: DONE, radius: 30, food: params.food, loot: params.loot,
    });
    state.task = null;
    tasks += 1;
  }
  return "stop";
}

const slayer = {
  id: "slayer",
  name: "Slayer",
  members: true,
  description:
    "Takes a Slayer task from the best master the bot qualifies for, walks to the task monster's spawns, kills the task " +
    "with train_combat, and goes back for another.",
  params: {
    master: { type: "choice", label: "Slayer master", choices: ["best", ...MASTERS.map((master) => master.name)], default: "best" },
    style: { type: "choice", label: "Combat style", choices: ["melee", "ranged", "magic"], default: "melee" },
    food: { type: "string", label: "Food to eat (a regular expression); empty: anything edible" },
    loot: { type: "list", label: "Ground items to pick up", default: ["Coins"] },
    tasks: { type: "number", label: "Tasks to do before stopping (0 = forever)", default: 0, min: 0 },
  },
  progress: () => true,
  run,
};

module.exports = {
  name: "SlayerScript",
  description: "Bot script: Slayer tasks from a master, hunted with train_combat.",
  members: true,
  script: slayer,
  MASTERS, masterFor, parseTask, monsterNames,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ register }) => register(slayer));
  },
};
