"use strict";
// Update: moves this folder to the newest deployed version, or leaves it exactly as it was.
const fs = require("node:fs");
const path = require("node:path");
const { backup } = require("./backup.cjs");
const build = require("./build.cjs");
const { gitIn } = require("./git.cjs");
const { layout, readInstall, readJson, writeInstall, writeJson } = require("./layout.cjs");
const { takeOut, putBack, readCarried, dropCarried } = require("./playerdata.cjs");
const { waitingCharacters } = require("./recovery.cjs");
const { PlayerError, step } = require("./report.cjs");
const source = require("./source.cjs");
const { ensureTool, moveInto, offers } = require("./tools.cjs");

const BUILDS = { "server-dist": "server/dist", "client-build": "client/build" };
const LOCKS = ["yarn.lock", "server/yarn.lock", "client/yarn.lock"];
const previousFolder = root => path.join(layout(root).data, "previous");

const defaultParts = {
  tools: async root => {
    const { questHelper, runelite } = readInstall(root);
    for (const name of ["node", ...(offers("git") ? ["git"] : []), "yarn", ...(questHelper ? ["jdk21"] : []), ...(runelite ? ["jdk17"] : [])]) await ensureTool(root, name);
  },
  dependencies: build.installDependencies, server: build.buildServer, cache: build.ensureCache, client: build.buildClient,
  extras: async () => [],
};

/** Checks out `sha` with the player's data in place. update.json says how to undo it until finishMove. */
async function move(root, sha, { git, dependencies }) {
  const { updateFile } = layout(root);
  // Left behind if an earlier update couldn't tidy up. Going back must never find a build older than this one.
  fs.rmSync(previousFolder(root), { recursive: true, force: true, maxRetries: 5 });
  const record = { from: git.text("rev-parse", "HEAD"), to: sha, dependencies };
  writeJson(updateFile, { ...record, stage: "carry" });
  const carried = takeOut(root, { git, target: sha });
  writeJson(updateFile, { ...record, stage: "moving" });
  for (const [name, place] of Object.entries(BUILDS)) {
    if (!fs.existsSync(path.join(root, place))) continue;
    fs.mkdirSync(previousFolder(root), { recursive: true });
    await moveInto(path.join(root, place), path.join(previousFolder(root), name));
  }
  git.text("reset", "-q", "--hard", sha);
  return putBack(root, carried, { git });
}

function finishMove(root) {
  fs.rmSync(layout(root).updateFile, { force: true });
  // The update is finished; what can't be deleted now goes at the start of the next one.
  try { fs.rmSync(previousFolder(root), { recursive: true, force: true, maxRetries: 5 }); } catch {}
  try { dropCarried(root); } catch {}
}

/** Undoes a move, however far it got. Safe to run again if this is cut off too. */
async function goBack(root, record, { git, parts, say }) {
  if (record.stage !== "carry") {
    fs.rmSync(path.join(root, ".git", "index.lock"), { force: true }); // Left by a git that was cut off.
    // Git records what it has written last, so after a cut-off checkout it doesn't know these files are its own.
    // inTheWay made sure none of them was the player's. An extra plugin left here would be loaded.
    for (const file of source.addedFiles(record.from, record.to, { git })) fs.rmSync(path.join(root, file), { force: true, maxRetries: 5 });
    git.text("reset", "-q", "--hard", record.from);
    const carried = readCarried(root);
    const replaced = carried ? putBack(root, carried, { git }).replaced : [];
    for (const { file, savedAs } of replaced) say(`${path.basename(file)} was changed after the update was cut off. That one is used; the older one is ${savedAs}`);
    for (const [name, place] of Object.entries(BUILDS)) {
      const kept = path.join(previousFolder(root), name);
      if (!fs.existsSync(kept)) continue;
      fs.rmSync(path.join(root, place), { recursive: true, force: true, maxRetries: 5 });
      await moveInto(kept, path.join(root, place));
    }
    if (record.dependencies) await parts.dependencies(root);
  }
  finishMove(root);
}

/** For Setup: moves a clone nobody has built yet to another version. */
async function moveTo(root, sha) {
  const git = gitIn(root);
  await source.fetchCommit(root, sha, { git });
  const blocked = source.inTheWay(root, sha, { git });
  if (blocked.length) throw new PlayerError(`That version has its own ${blocked.slice(0, 5).join(", ")}, where you have a file.`, { fix: "Move or rename yours, then run Setup again." });
  await move(root, sha, { git, dependencies: true });
  finishMove(root);
}

/** After a power cut or a closed window: puts the old version back. True when there was something to finish. */
async function finishInterrupted(root, { say = console.log, parts = defaultParts, git = gitIn(root) } = {}) {
  const record = readJson(layout(root).updateFile);
  if (!record) return false;
  build.refuseIfRunning(root, "putting the last version back");
  say("The last update was cut off. Putting your version back first...");
  await goBack(root, record, { git, parts, say });
  return true;
}

function refuseDevelopment(root, { git }) {
  const reasons = source.developmentReasons(root, { git });
  if (reasons.length) throw new PlayerError(`This copy looks like it is used to change the game: ${reasons.join("; ")}.`, { fix: "Update would undo that, so it changed nothing. Use git pull instead." });
}

/** `stopFirst` offers to stop a running game. It is only called once something has to change. */
async function update(root, { fetch, url, parts: given = {}, say = console.log, stopFirst = async () => {} } = {}) {
  const parts = { ...defaultParts, ...given };
  if (!source.isClone(root)) throw new PlayerError("This folder can't be updated yet.", { fix: "Run Setup first. It connects a downloaded ZIP to its updates." });
  const git = gitIn(root);
  if (fs.existsSync(layout(root).updateFile)) {
    await stopFirst();
    await finishInterrupted(root, { say, parts, git });
  }
  refuseDevelopment(root, { git });

  const later = { fix: "Check your internet connection, or try again later. Nothing was changed." };
  const newest = await source.newestDeployed({ fetch });
  if (!newest) throw new PlayerError("GitHub didn't say which version is the newest.", later);
  const from = git.text("rev-parse", "HEAD");
  const relationship = await source.relation(from, newest.sha, { fetch });
  if (relationship === "unknown") throw new PlayerError("GitHub didn't say whether there is a newer version.", later);
  if (relationship === "diverged") throw new PlayerError("This copy has changes of your own that aren't in the project.", { fix: "Update would undo them, so it changed nothing. Use git pull instead." });
  if (relationship !== "ahead") {
    say("You already have the newest version.");
    return { from, to: from, notes: [] };
  }

  say("Getting the new version...");
  await source.fetchCommit(root, newest.sha, { git, url });
  await stopFirst();
  build.refuseIfRunning(root, "Update");
  const waiting = waitingCharacters(root);
  if (waiting.length) throw new PlayerError(`${waiting.map(({ key }) => key).join(", ")} must be restored before updating.`, { fix: "Use Stop, which offers to do that." });
  // The download and the question can take long. Files changed since the first check must not be undone.
  refuseDevelopment(root, { git });
  if (git.text("rev-parse", "HEAD") !== from) throw new PlayerError("This folder changed while Update was waiting, so it changed nothing.", { fix: "Run Update again." });
  const blocked = source.inTheWay(root, newest.sha, { git });
  if (blocked.length) throw new PlayerError(`The new version has its own ${blocked.slice(0, 5).join(", ")}, where you have a file.`, { fix: "Move or rename yours, then update again. Nothing was changed." });
  backup(root, { reason: "before an update" });
  const dependencies = git.names("diff", "--name-only", "-z", "HEAD", newest.sha, "--", ...LOCKS).length > 0;
  const total = 4 + dependencies;
  let n = 0;
  const next = (label, fn) => step(++n, total, label, () => fn(root));
  let moved;
  try {
    moved = await move(root, newest.sha, { git, dependencies });
    await next("Getting tools", parts.tools);
    if (dependencies) await next("Downloading the game's parts", parts.dependencies);
    await next("Building the server", parts.server);
    await next("Downloading the map and models", parts.cache);
    await next("Building the browser game", parts.client);
  } catch (error) {
    say("The update didn't work. Putting your version back...");
    try {
      // The dependencies failing again must not hide that everything else is back.
      await goBack(root, readJson(layout(root).updateFile), { git, parts, say });
    } catch (undo) {
      throw new PlayerError("The update failed, and your version isn't fully back yet. Your characters are safe.", { fix: "Run Setup to finish.", step: error.step, logFile: undo.logFile ?? error.logFile });
    }
    throw new PlayerError(`The update didn't work, so your old version is back. (${error.message})`, { fix: "You can keep playing. Try the update again tomorrow.", step: error.step, logFile: error.logFile });
  }
  finishMove(root);
  writeInstall(root, { revision: newest.sha });
  const notes = moved.replaced.map(({ file, savedAs }) => `${path.basename(file)} was changed by both you and the update. The update's is used; yours is ${savedAs}`);
  notes.push(...await parts.extras(root));
  say(`\nUpdated from ${from.slice(0, 9)} to ${newest.sha.slice(0, 9)}.`);
  for (const note of notes) say(note);
  return { from, to: newest.sha, notes };
}

module.exports = { update, moveTo, finishInterrupted };
