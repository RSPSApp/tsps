"use strict";

// The four groups of `sdk` (docs/player-sdk.md). Every method of the SDK is one of four kinds, and each kind is a real
// namespace on `sdk`:
//
//                       reads                  writes
//   raw (client)        sdk.read.*             sdk.write.*     what the client has / one client message
//   derived (composed)  sdk.queries.*          sdk.actions.*   reads and rules composed / writes and waits composed
//
// Dependencies point one way: actions use queries, reads and writes; queries use only reads (and other queries); a write
// sends exactly one client message; a read reads packets, the cache and the map, or the script's own notes.
//
// The methods are implemented in Sdk.PlayerSdk.js (PlayerSDK), Queries.PlayerSdk.js (the query engine behind the client reads)
// and PlayerActions.PlayerSdk.js; this file only says which group each belongs to and builds the namespaces from the lists
// that classify them (Reads.PlayerSdk.js).

const { CLIENT_READS, READ_SOURCES, DATA_NAMES, MOVED_TO_QUERIES } = require("./Reads.PlayerSdk");

const DATA_SET = new Set(DATA_NAMES);

/** Kept off every group: the live server player, for the runtime and the MCP only. */
const INTERNAL = new Set(["player"]);

/** Derived reads: a rule over reads (the classification's `rule` source) plus the route and quest questions. */
const QUERIES = new Set([
  ...READ_SOURCES.rule, "findPath", "sendFindPath", "planTravel", "unmetRequirements", "planSail", "isDoorTemporarilyBlocked", "questComplete", "getGroup", "accountMode", "getGroupStorage",
  "questStates", "questPoints", "diaryStates",
]);

/** Derived writes that live on the SDK class: waits, and clicks composed with a search or a wait. */
const ACTION_NAMES = new Set(["clickTransport", "blockDoorTemporarily", "checkpoint", "sendWait", "clickDialogByText"]);

/** Names of the SDK class that change in their group. */
const RENAMED = {
  sendFindPath: "findPathWaypoints", // findPath in rs-sdk's shape
  sendWait: "wait", // rs-sdk's form of waitForTicks
  dm: "privateMessage", sendPrivateMessage: "privateMessage",
  say: "say", sendSay: "say", sendGESearch: "geSearch",
  clickInterfaceOption: "clickInterfaceOption", sendClickInterfaceOption: "clickInterfaceOption",
};
/** `send` keeps its name: `write.send(message)`. */
const KEEP_SEND = new Set(["send"]);
const WRITE_ONLY = new Set(["logout", "say", "dm"]);

/** Two SDK methods that are one click under one name: the one that does the work is the one in the group. */
const IMPLEMENTATION = { "write.say": "say", "write.privateMessage": "dm", "write.clickInterfaceOption": "sendClickInterfaceOption" };

const lowerFirst = (name) => name[0].toLowerCase() + name.slice(1);

/** The group of an SDK-class method and its name inside the group (null: not a public method of a group). */
function classify(name) {
  if (INTERNAL.has(name) || DATA_SET.has(name)) return null; // sdk.data: not a method of a group
  if (QUERIES.has(name)) return { group: "queries", as: RENAMED[name] ?? name };
  if (ACTION_NAMES.has(name) || /^waitFor/.test(name)) return { group: "actions", as: RENAMED[name] ?? name };
  if (KEEP_SEND.has(name)) return { group: "write", as: name };
  if (WRITE_ONLY.has(name) || name === "clickInterfaceOption") return { group: "write", as: RENAMED[name] ?? name };
  if (/^send[A-Z]/.test(name)) return { group: "write", as: RENAMED[name] ?? lowerFirst(name.slice(4)) };
  return { group: "read", as: name };
}

// The own read `client` (a whole client SDK) is a method of PlayerSDK; `sdk.client` the namespace takes its property name, so the method is
// kept here and is reached as `sdk.client.read.client`.
let flatClient = null;

function methodNames(cls) {
  const names = Object.getOwnPropertyNames(cls.prototype).filter((name) => {
    if (name === "constructor") return false;
    return typeof Object.getOwnPropertyDescriptor(cls.prototype, name).value === "function";
  });
  if (flatClient && cls.name === "PlayerSDK") names.push("client");
  return names;
}

const GROUP_NAMES = Object.freeze(["read", "write", "queries", "actions"]);

/** The methods of every group for the SDK class and the actions class: `{ read: Map(as -> {name, owner}) , ... }`. */
function layout(PlayerSDK, PlayerActions) {
  const groups = Object.fromEntries(GROUP_NAMES.map((group) => [group, new Map()]));
  const add = (group, as, entry) => {
    const held = groups[group].get(as);
    if (held && held.name !== entry.name) {
      const keep = IMPLEMENTATION[`${group}.${as}`];
      if (!keep) throw new Error(`sdk.${group}.${as} is claimed twice (${held.name}, ${entry.name})`);
      if (entry.name !== keep) return;
    }
    groups[group].set(as, entry);
  };
  for (const name of CLIENT_READS) {
    const where = classify(name);
    if (where) add(where.group, where.as, { name, owner: "sdk" });
  }
  for (const name of methodNames(PlayerSDK)) {
    const where = classify(name);
    if (where) add(where.group, where.as, { name, owner: "sdk" });
  }
  for (const name of methodNames(PlayerActions)) add("actions", name, { name, owner: "actions" });
  return groups;
}

/** Every flat method name of the SDK class and where it went: `Map(name -> "group.name")` (aliases included). */
function flatNames(PlayerSDK, PlayerActions) {
  const map = new Map();
  for (const [group, methods] of Object.entries(layout(PlayerSDK, PlayerActions))) {
    for (const [as, { name, owner }] of methods) if (owner === "sdk") map.set(name, `${group}.${as}`);
  }
  for (const name of [...CLIENT_READS, ...methodNames(PlayerSDK)]) {
    const where = classify(name);
    if (where && !map.has(name)) map.set(name, `${where.group}.${where.as}`);
  }
  return map;
}

const warned = new Set();
/** A one-time notice for a path that moved (the old path answers for one release). */
function moved(from, to) {
  if (warned.has(from)) return;
  warned.add(from);
  console.warn(`[player-sdk] ${from} is deprecated; use ${to} (docs/player-sdk.md, "The namespace charter")`);
}

/** `sdk.read` plus the old paths of what moved: static facts to `sdk.data.<bucket>`, rules to `sdk.queries`. */
function withAliases(read, queries) {
  const object = { ...read };
  for (const name of MOVED_TO_QUERIES) {
    if (typeof queries[name] !== "function" || name in object) continue;
    Object.defineProperty(object, name, { value: (...args) => { moved(`sdk.read.${name}`, `sdk.queries.${name}`); return queries[name](...args); }, enumerable: false });
  }
  for (const [bucket, names] of Object.entries(require("./Reads.PlayerSdk").DATA_METHODS)) {
    for (const name of names) {
      if (name in object) continue;
      Object.defineProperty(object, name, { value: (...args) => { moved(`sdk.read.${name}`, `sdk.data.${bucket}.${name}`); return require("./DataBuckets.PlayerSdk").dataOf()[bucket][name](...args); }, enumerable: false });
    }
  }
  return object;
}

const built = new WeakMap();

/** `sdk.read`, `sdk.write`, `sdk.queries` and `sdk.actions` of one SDK: frozen objects of functions bound to it. */
function groupsOf(sdk) {
  let groups = built.get(sdk);
  if (groups) return groups;
  const { PlayerSDK } = require("./Sdk.PlayerSdk");
  const { PlayerActions } = require("./PlayerActions.PlayerSdk");
  const actions = new PlayerActions(sdk);
  groups = {};
  for (const [group, methods] of Object.entries(layout(PlayerSDK, PlayerActions))) {
    const object = {};
    for (const [as, { name, owner }] of methods) {
      const target = owner === "actions" ? actions : sdk;
      const fn = name === "client" && owner !== "actions" ? flatClient : target[name];
      Object.defineProperty(object, as, { value: (...args) => fn.apply(target, args), enumerable: true });
    }
    groups[group] = Object.freeze(object);
  }
  groups.read = Object.freeze(withAliases(groups.read, groups.queries));
  built.set(sdk, groups);
  return groups;
}

/** Puts the four groups on PlayerSDK.prototype as getters. */
function installGroups(proto) {
  for (const group of GROUP_NAMES) {
    Object.defineProperty(proto, group, { get() { return groupsOf(this)[group]; }, configurable: true, enumerable: false });
  }
  // sdk.client: the four client groups under their charter name (docs/player-sdk.md, "The namespace charter"). `sdk.read`, `sdk.queries`,
  // `sdk.write` and `sdk.actions` stay as aliases of sdk.client.read and so on until the call sites have moved.
  const flat = Object.getOwnPropertyDescriptor(proto, "client");
  if (typeof flat?.value === "function") flatClient = flat.value;
  Object.defineProperty(proto, "client", {
    get() {
      const groups = groupsOf(this);
      return Object.freeze(Object.fromEntries(GROUP_NAMES.map((group) => [group, groups[group]])));
    },
    configurable: true,
    enumerable: false,
  });
}

module.exports = { GROUP_NAMES, classify, layout, flatNames, groupsOf, installGroups, methodNames, QUERIES, ACTION_NAMES, INTERNAL };
