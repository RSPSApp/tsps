"use strict";
// Local git questions about one checkout, answered at once. Anything that uses the network goes through exec().
const { spawnSync } = require("node:child_process");
const { PlayerError } = require("./report.cjs");
const { toolEnv } = require("./tools.cjs");

function gitIn(root) {
  const env = { ...toolEnv(root), GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" };
  // Another repository's settings must not redirect these commands.
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"]) delete env[key];
  function bytes(...args) {
    const result = spawnSync("git", args, { cwd: root, env, windowsHide: true, maxBuffer: 1024 ** 3, timeout: 5 * 60 * 1000 });
    if (result.error || result.status !== 0) {
      throw new PlayerError(`Git could not finish "${args[0]}": ${(result.stderr?.toString() || result.error?.message || "").trim().split("\n").pop()}`);
    }
    return result.stdout;
  }
  const text = (...args) => bytes(...args).toString("utf8").trim();
  /** File names from a -z listing, so odd names arrive as they are. */
  const names = (...args) => bytes(...args).toString("utf8").split("\0").filter(Boolean);
  /** A file as `commit` has it, or null when that commit doesn't have it. */
  const show = (commit, file) => names("ls-tree", "-z", "--name-only", commit, "--", file).length ? bytes("show", `${commit}:${file}`) : null;
  return { bytes, text, names, show, env };
}

module.exports = { gitIn };
