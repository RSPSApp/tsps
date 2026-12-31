"use strict";
// Which version of tsps this folder has, which one it should have, and moving between them.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { exec } = require("./exec.cjs");
const { backup } = require("./backup.cjs");
const { copySafely, layout, readJson, writeJson } = require("./layout.cjs");
const { GAME_DATA, SAVES } = require("./playerdata.cjs");
const { PlayerError } = require("./report.cjs");

const URL_ = "https://github.com/RSPSApp/tsps.git";
const API = "https://api.github.com/repos/RSPSApp/tsps";
const COMMIT = /^[0-9a-f]{40}$/;

/** GitHub's answer, or null when it isn't one: no connection, a rate limit, or a Wi-Fi sign-in page. */
async function ask(url, { fetch = globalThis.fetch, timeoutMs = 10000 } = {}) {
  try {
    const response = await fetch(url, { headers: { Accept: "application/vnd.github+json", "User-Agent": "tsps-setup" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!/json/.test(response.headers.get("content-type") ?? "")) return null;
    return { status: response.status, body: await response.json() };
  } catch { return null; }
}

/** The commit of the last successful Deploy on main: it has been built and runs on World 1. */
async function newestDeployed(options) {
  const answer = await ask(`${API}/actions/workflows/deploy.yml/runs?branch=main&status=success&per_page=1`, options);
  const sha = answer?.status === 200 ? answer.body.workflow_runs?.[0]?.head_sha : null;
  return COMMIT.test(sha ?? "") ? { sha } : null;
}

/** What `sha` is to `head`. GitHub is asked because a shallow clone doesn't have the history to tell. */
async function relation(head, sha, options) {
  if (head === sha) return "identical";
  // The second page leaves out the list of changed files, which can be megabytes.
  const answer = await ask(`${API}/compare/${head}...${sha}?per_page=1&page=2`, options);
  if (answer?.status === 404) return "diverged"; // GitHub has never seen `head`: a commit made here.
  return answer?.status === 200 && ["ahead", "behind", "identical", "diverged"].includes(answer.body.status) ? answer.body.status : "unknown";
}

/** `.git` in this folder itself. Git alone would also find a repository this folder merely sits in. */
const isClone = root => fs.existsSync(path.join(root, ".git")) && !fs.existsSync(zipMark(root));
const zipMark = root => path.join(layout(root).data, "zip-started");

/** Why this clone looks like someone's work rather than a player's copy. Empty when it doesn't. */
function developmentReasons(root, { git }) {
  let branch = null;
  try { branch = git.text("symbolic-ref", "--short", "-q", "HEAD"); } catch {}
  if (branch !== "main") return [branch ? `the branch "${branch}" is checked out` : "a single commit is checked out instead of main"];
  const played = file => file.startsWith(`${SAVES}/`) || GAME_DATA.includes(file);
  const files = new Set([...git.names("diff", "--cached", "--name-only", "-z"), ...git.names("diff", "--name-only", "-z").filter(file => !played(file))]);
  return [...files].slice(0, 5).map(file => `${file} was changed`);
}

async function fetchCommit(root, sha, { git, url = URL_, shallow = git.text("rev-parse", "--is-shallow-repository") === "true" }) {
  const log = path.join(layout(root).logs, "download.log");
  // A shallow fetch into a full clone would cut its history off, so only a shallow one gets --depth.
  const { code } = await exec("git", ["-c", "core.longpaths=true", "fetch", "--no-tags", ...(shallow ? ["--depth", "1"] : []), url, sha], { cwd: root, env: git.env, log, timeoutMs: 30 * 60 * 1000 });
  if (code !== 0) throw new PlayerError("The new version could not be downloaded.", { fix: "Check your internet connection, then try again later.", logFile: log });
  if (!git.show(sha, "play/scripts/cli.cjs")) throw new PlayerError("The version on the server is older than these files.", { fix: "Try again later today." });
}

/** The files `to` has and `from` doesn't, apart from saves. */
const addedFiles = (from, to, { git }) => git.names("diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", from, to).filter(file => !file.startsWith(`${SAVES}/`));
// On Windows and Mac, A.js and a.js are the same file; on Linux they are two.
const fold = file => process.platform === "linux" ? file : file.toLowerCase();
const folded = files => new Set(files.map(fold));

/** Files of the player's that the new version would overwrite: it has a file or folder at that place and the old one doesn't. */
function inTheWay(root, sha, { git }) {
  const ours = folded(git.names("ls-tree", "-r", "-z", "--name-only", "HEAD"));
  const added = addedFiles("HEAD", sha, { git });
  const folders = new Set();
  for (const file of added) for (let up = path.posix.dirname(file); up !== "." && !folders.has(up); up = path.posix.dirname(up)) folders.add(up);
  const isFile = place => { const found = fs.lstatSync(path.join(root, place), { throwIfNoEntry: false }); return found !== undefined && !found.isDirectory(); };
  return [...added.filter(file => fs.existsSync(path.join(root, file))), ...[...folders].filter(isFile)].filter(file => !ours.has(fold(file)));
}

// Folders the game writes for the player. Converting a ZIP leaves what is in them alone.
const PLAYERS = [SAVES, "server/data/assets", "server/data/map-edits", "server/data/map-editor-backups", "server/data/client-artwork"];
const isPlayers = file => PLAYERS.some(folder => file.startsWith(`${folder}/`));
const hash = data => crypto.createHash("sha256").update(String(data).replaceAll("\r\n", "\n")).digest("hex");
const asideFolder = (root, now) => path.join(layout(root).backups, `changed-${now.toISOString().replace(/[:.]/g, "-")}`);
const keptFolder = root => path.join(layout(root).data, "zip-kept");

/** Whether converting a ZIP stopped while its files were being replaced: neither the old version nor the new one. */
const halfConverted = root => readJson(zipMark(root))?.stage === "replacing";

/** Puts back the player's files that the new version's took the place of. Not ones used since, after a cut-off run. */
function settle(root, now) {
  for (const [file, shipped] of Object.entries(readJson(zipMark(root))?.kept ?? {})) {
    const [saved, place] = [path.join(keptFolder(root), file), path.join(root, file)];
    if (!fs.existsSync(saved)) continue;
    if (!fs.existsSync(place) || hash(fs.readFileSync(place)) === shipped) copySafely(saved, place);
    // Changed since, or only half written: which one is right can't be told, so keep both.
    else if (hash(fs.readFileSync(place)) !== hash(fs.readFileSync(saved))) copySafely(saved, path.join(asideFolder(root, now), file));
  }
  fs.rmSync(keptFolder(root), { recursive: true, force: true, maxRetries: 5 });
}

/**
 * Turns an unpacked ZIP into a clone at `sha`, so Update works. Returns notes for the player. A cut-off run is
 * done again from the start: the mark says the .git here is ours and unfinished.
 */
async function zipToClone(root, sha, { git, url = URL_, now = new Date() }) {
  const mark = zipMark(root);
  const again = halfConverted(root);
  if (again) settle(root, now);
  if (fs.existsSync(mark)) fs.rmSync(path.join(root, ".git"), { recursive: true, force: true, maxRetries: 5 });
  if (!again) writeJson(mark, { stage: "preparing" });
  const played = ["players.sqlite", "characters"].some(name => fs.existsSync(path.join(layout(root).saves, name)));
  if (played) backup(root, { reason: "before connecting to updates", now });
  git.text("init", "-q");
  git.text("symbolic-ref", "HEAD", "refs/heads/main"); // init -b needs Git 2.28.
  git.text("config", "core.longpaths", "true");
  git.text("remote", "add", "origin", URL_);
  await fetchCommit(root, sha, { git, url, shallow: true });

  // Everything goes in the index first, so the reset also removes files this version no longer has: an old
  // plugin left behind would be loaded. A ZIP doesn't say which version it is, so nobody can tell those from
  // the player's own files, or a shipped file from one they edited. All of them are copied aside first.
  const shipped = git.names("ls-tree", "-r", "-z", "--name-only", sha);
  const known = folded(shipped);
  git.text("add", "-A", "--", ".", ...PLAYERS.map(folder => `:(exclude)${folder}`));
  const extra = git.names("ls-files", "-z").filter(file => !known.has(fold(file)));
  // Pairs of ":mode mode id id M" and a path. Unpacking can change the run permission alone, which is no edit.
  const raw = git.names("diff", "--cached", "--raw", "--no-abbrev", "--no-renames", "--diff-filter=M", "-z", sha);
  const edited = raw.filter((_, i) => i % 2 && raw[i - 1].split(" ")[2] !== raw[i - 1].split(" ")[3]);
  const aside = asideFolder(root, now);
  for (const file of [...extra, ...edited]) copySafely(path.join(root, file), path.join(aside, file));

  const kept = {};
  for (const file of played ? shipped.filter(isPlayers) : []) {
    if (!fs.existsSync(path.join(root, file))) continue;
    copySafely(path.join(root, file), path.join(keptFolder(root), file));
    kept[file] = hash(git.show(sha, file) ?? "");
  }
  writeJson(mark, { stage: "replacing", kept });
  try { git.text("reset", "-q", "--hard", sha); } finally { settle(root, now); }
  // Git leaves a folder that has a repository of its own. Its copy is in `aside`.
  for (const file of extra) fs.rmSync(path.join(root, file), { recursive: true, force: true, maxRetries: 5 });
  fs.rmSync(mark);

  const notes = [];
  const list = files => `${files.slice(0, 3).join(", ")}${files.length > 3 ? ` and ${files.length - 3} more` : ""}`;
  if (extra.length) notes.push(`Files that aren't part of this version were moved to ${aside}: ${list(extra)}.`);
  const mine = edited.filter(file => GAME_DATA.includes(file)).concat(edited.filter(file => !GAME_DATA.includes(file)));
  if (mine.length && played) notes.push(`These files were replaced by this version's: ${list(mine)}. If you had changed any, your copies are in ${aside}.`);
  return notes;
}

module.exports = { newestDeployed, relation, isClone, developmentReasons, fetchCommit, addedFiles, inTheWay, zipToClone, halfConverted };
