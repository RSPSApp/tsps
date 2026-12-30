"use strict";
// Which version of tsps this folder has, which one it should have, and moving between them.
const fs = require("node:fs");
const path = require("node:path");
const { exec } = require("./exec.cjs");
const { layout } = require("./layout.cjs");
const { GAME_DATA, SAVES, setAside } = require("./playerdata.cjs");
const { PlayerError } = require("./report.cjs");

const URL_ = "https://github.com/RSPSApp/tsps.git";
const API = "https://api.github.com/repos/RSPSApp/tsps";
const COMMIT = /^[0-9a-f]{40}$/;

/** GitHub's answer, or null when it isn't one: no connection, a rate limit, or a Wi-Fi sign-in page. */
async function ask(url, { fetch = globalThis.fetch, timeoutMs = 10000 } = {}) {
  try {
    const response = await fetch(url, { headers: { Accept: "application/vnd.github+json", "User-Agent": "tsps-windows-setup" }, signal: AbortSignal.timeout(timeoutMs) });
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
  if (!git.show(sha, "windows/scripts/cli.cjs")) throw new PlayerError("The version on the server is older than these Windows files.", { fix: "Try again later today." });
}

/** Files of the player's that the new version would overwrite: it has a file at that place and the old one doesn't. */
const inTheWay = (root, sha, { git }) => git.names("diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", "HEAD", sha)
  .filter(file => !file.startsWith(`${SAVES}/`) && fs.existsSync(path.join(root, file)));

/**
 * Turns an unpacked ZIP into a clone at `sha`, so Update works. Returns notes for the player. A cut-off run is
 * done again from the start: the mark says the .git here is ours and unfinished.
 */
async function zipToClone(root, sha, { git, url = URL_ }) {
  const mark = zipMark(root);
  if (fs.existsSync(mark)) fs.rmSync(path.join(root, ".git"), { recursive: true, force: true, maxRetries: 5 });
  fs.mkdirSync(path.dirname(mark), { recursive: true });
  fs.writeFileSync(mark, "");
  git.text("init", "-q", "-b", "main");
  git.text("config", "core.longpaths", "true");
  git.text("remote", "add", "origin", URL_);
  await fetchCommit(root, sha, { git, url, shallow: true });

  // A ZIP doesn't say which version it is. If it was played before this worked, keep the player's files.
  const saves = path.join(layout(root).saves);
  const played = fs.existsSync(path.join(saves, "players.sqlite")) || fs.existsSync(path.join(saves, "characters"));
  const kept = path.join(layout(root).data, "zip-saves");
  const notes = [];
  if (played) {
    if (!fs.existsSync(kept)) { fs.cpSync(saves, `${kept}.tmp`, { recursive: true, filter: file => !/\.sqlite/.test(path.basename(file)) }); fs.renameSync(`${kept}.tmp`, kept); }
    for (const file of GAME_DATA) {
      const full = path.join(root, file);
      // The game spreads each row over several lines when it saves this file; the shipped one has a row a line.
      if (fs.existsSync(full) && /^[[{]\s*\n\s*("rows": \[\s*)?\{\s*\n/.test(fs.readFileSync(full, "utf8").slice(0, 200))) {
        notes.push(`${path.basename(file)} had your own changes and was replaced. Your copy is ${setAside(root, full)}`);
      }
    }
  }
  // Everything goes in the index first, so the reset also removes files this version no longer has. An old
  // plugin left behind would be loaded.
  git.text("add", "-A");
  git.text("reset", "-q", "--hard", sha);
  if (played) fs.cpSync(kept, saves, { recursive: true });
  fs.rmSync(mark);
  fs.rmSync(kept, { recursive: true, force: true });
  return notes;
}

module.exports = { newestDeployed, relation, isClone, developmentReasons, fetchCommit, inTheWay, zipToClone };
