"use strict";

// The tools boundary of sdk.llm: a model reaches its own bot's four client groups (read, queries, write, actions) and nothing else:
// no admin, plan, llm, server, filesystem, environment, network or code. A tool is `<group>_<method>` (the Messages API allows no
// dots); its input is `{ args: [...] }`, the method's positional arguments; its description is the method's signature and doc line
// from llm-tools.json, which scripts/player-sdk-api.cjs generates with API.md.

const GROUPS = Object.freeze(["read", "queries", "write", "actions"]);
const DESCRIBED = require("../llm-tools.json");

/** The actions on by default; every other action, and every write but say, only when the plan's policy lists it. */
const DEFAULT_ACTION_SECTIONS = new Set(["Getting about", "Combat and prayer", "Skilling", "Waits", "Waits and composed clicks (the SDK's own)"]);
const DEFAULT_WRITES = new Set(["write_say"]);

const NAME = /^(read|queries|write|actions)_([A-Za-z][A-Za-z0-9]*)$/;

/**
 * Never a model's tool, whatever the plan's policy lists: the script's own reads (its notebook, its log, overhead text, a whole
 * client SDK; READ_SOURCES.own, all but the bot's own handle), a raw client message (it skips every click's own checks), logging
 * out and abuse reports. A model serves its script; these would let it rewrite or end that script, or act as no click of its own.
 */
const NEVER = Object.freeze(new Set([
  ...require("../runtime/Reads.PlayerSdk").READ_SOURCES.own.filter((name) => name !== "self").map((name) => `read_${name}`),
  "write_send", "write_logout", "write_reportAbuse",
]));

/**
 * Whether text would run as a command when a client sends it: ChatPacketListener.handleText strips < and >, trims, and runs
 * "::..." with the account's rights (tests/player-sdk-llm-tools.test.cjs fails if the server's rule changes). Any leading ":" is refused.
 */
const commandLike = (text) => String(text).replace(/[<>]/g, "").trim().startsWith(":");

/** Whether any string in a value (arrays and objects searched) would run as a command. */
function carriesCommand(value, level = 0) {
  if (typeof value === "string") return commandLike(value);
  if (level > 8 || value === null || typeof value !== "object") return false;
  return Object.values(value).some((child) => carriesCommand(child, level + 1));
}

/** The four groups of an sdk (or a script's view of one), frozen: the only thing a model's tools are looked up in. */
function toolView(sdk) {
  return Object.freeze(Object.fromEntries(GROUPS.map((group) => [group, sdk.client?.[group] ?? sdk[group]])));
}

/** `{ group, method }` when `name` is a method of the view's four groups, else null. */
function resolve(view, name) {
  const match = NAME.exec(String(name));
  if (!match) return null;
  const [, group, method] = match;
  if (NEVER.has(match[0])) return null;
  if (!GROUPS.includes(group) || !Object.hasOwn(view, group)) return null;
  const object = view[group];
  if (!object || !Object.hasOwn(object, method) || typeof object[method] !== "function") return null;
  return { group, method };
}

/** Every method of the view's read and queries, `write_say`, and the default sections' actions. */
function DEFAULT_TOOLS(view) {
  const names = new Set();
  for (const group of GROUPS) {
    for (const method of Object.keys(view[group] ?? {})) {
      const name = `${group}_${method}`;
      if (!resolve(view, name)) continue;
      if (group === "read" || group === "queries" || DEFAULT_WRITES.has(name)) names.add(name);
      else if (group === "actions" && DEFAULT_ACTION_SECTIONS.has(DESCRIBED[name]?.section)) names.add(name);
    }
  }
  return names;
}

/**
 * The tools a run may use: the policy's list (or the default set) narrowed by the script's `tools`. A script can narrow, never widen.
 * `{ names: Set, ignored: [names that are no method of the four groups] }`.
 */
function effectiveTools(view, policyTools, scriptTools) {
  const ignored = [];
  const valid = (list) => {
    const out = new Set();
    for (const name of list) {
      if (resolve(view, name)) out.add(String(name));
      else if (!ignored.includes(String(name))) ignored.push(String(name));
    }
    return out;
  };
  let names = Array.isArray(policyTools) ? valid(policyTools) : DEFAULT_TOOLS(view);
  if (Array.isArray(scriptTools)) {
    const asked = valid(scriptTools);
    names = new Set([...names].filter((name) => asked.has(name)));
  }
  return { names, ignored };
}

const ARGS_SCHEMA = Object.freeze({
  type: "object",
  properties: { args: { type: "array", description: "The method's arguments, in order (an empty array for none).", items: {} } },
  required: ["args"],
});

/** The tool list a provider is given: `[{ name, description, input_schema }]`. */
function manifest(view, names) {
  const out = [];
  for (const name of names) {
    const where = resolve(view, name);
    if (!where) continue;
    const known = DESCRIBED[name];
    const description = known ? `${known.signature}: ${known.description}` : `sdk.${where.group}.${where.method}(...)`;
    out.push({ name, description: description.slice(0, 600), input_schema: ARGS_SCHEMA });
  }
  return out;
}

/**
 * Runs one tool call: `{ status: "ok", result }`, `{ status: "rejected", error }` (not a granted tool, or arguments too many or too
 * large; nothing ran) or `{ status: "error", error }` (the method threw: walking into a wall, an NPC that left). Never throws.
 */
async function dispatch(view, names, name, input, { maxArgs = 8, maxArgChars = 500 } = {}) {
  const where = names.has(String(name)) ? resolve(view, name) : null;
  if (!where) return { status: "rejected", error: `'${String(name).slice(0, 60)}' is not one of your tools` };
  const given = input && typeof input === "object" && Array.isArray(input.args) ? input.args : [];
  if (given.length > maxArgs) return { status: "rejected", error: `at most ${maxArgs} arguments` };
  // Text a model has the bot send is chat, never a command: a chat line that starts with "::" once the server strips its tags runs
  // as one, with the account's rights. Every string in a write or an action, however deep, is checked as the server reads it.
  if ((where.group === "write" || where.group === "actions") && carriesCommand(given)) return { status: "rejected", error: "text cannot start with ':' (that is a command)" };
  const args = [];
  for (const arg of given) {
    if (typeof arg === "string") { args.push(arg.slice(0, maxArgChars)); continue; }
    let text;
    try { text = JSON.stringify(arg); } catch { return { status: "rejected", error: "an argument is not plain data" }; }
    if (text !== undefined && text.length > maxArgChars) return { status: "rejected", error: `an argument is over ${maxArgChars} characters` };
    if (depth(arg) > 6) return { status: "rejected", error: "an argument is nested too deep" };
    args.push(arg);
  }
  try {
    const result = await view[where.group][where.method](...args);
    return { status: "ok", result: result === undefined ? null : result };
  } catch (error) {
    return { status: "error", error: String(error?.message ?? error).slice(0, 200) };
  }
}

function depth(value, level = 0) {
  if (level > 6 || value === null || typeof value !== "object") return level;
  let deepest = level;
  for (const child of Object.values(value)) deepest = Math.max(deepest, depth(child, level + 1));
  return deepest;
}

module.exports = { GROUPS, NEVER, commandLike, toolView, resolve, DEFAULT_TOOLS, effectiveTools, manifest, dispatch };
