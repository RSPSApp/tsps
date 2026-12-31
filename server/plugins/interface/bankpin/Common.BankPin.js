/**
 * The Bank PIN: what the units share - the plugin api, plugins/interface/data/bank-pin.json with
 * its interfaces and components resolved from the cache, the player's saved PIN state and the
 * session's unlock, and the clock pending PINs and lockouts are measured on.
 *
 * The PIN itself is never stored: only a salted SHA-256 of it.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const ATTRIBUTES = {
  hash: "bank-pin:hash",
  pendingHash: "bank-pin:pending-hash",
  pendingAt: "bank-pin:pending-at",
  deleteAt: "bank-pin:delete-at",
  delay: "bank-pin:delay-days",
  stayUnlocked: "bank-pin:stay-unlocked",
  failures: "bank-pin:failures",
  lockedUntil: "bank-pin:locked-until",
  logoutAt: "bank-pin:logout-at",
  logoutHost: "bank-pin:logout-host",
  settings: "bank-pin:settings",
};
const MS_PER_DAY = 24 * 60 * 60 * 1000;

let api = null;
let core = null;
let data = null;
let ids = null;
/** The clock, in epoch milliseconds (tests replace it). */
let clock = () => Date.now();
/** Players who have entered their PIN this session. */
const unlocked = new WeakSet();
/** Players whose first PIN was set, or confirmed at the bank, this session: it isn't asked about again until the next login. */
const wanted = new WeakSet();

function componentUid(cache, iface, group, ref) {
  if (typeof ref === "number") return (group << 16) | ref;
  const uid = cache.getComponentId(`${iface}:${ref}`);
  if (uid === null || uid === undefined) throw new Error(`[BankPin] unknown component ${iface}:${ref}`);
  return uid;
}

/** Set once by the plugin before any unit attaches. */
function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  data = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "bank-pin.json"), "utf8"));
  const cache = core.CacheDefinitions;
  const groups = {};
  for (const [key, name] of Object.entries(data.interfaces)) {
    groups[key] = cache.getInterfaceId(name);
    if (groups[key] === null || groups[key] === undefined) throw new Error(`[BankPin] unknown interface ${name}`);
  }
  const uids = {};
  for (const [key, refs] of Object.entries(data.components)) {
    uids[key] = {};
    for (const [name, ref] of Object.entries(refs)) uids[key][name] = componentUid(cache, data.interfaces[key], groups[key], ref);
  }
  ids = { groups, uids };
}

function setClock(fn) {
  clock = fn;
}

const now = () => clock();
const get = (player, key) => player.getAttribute?.(ATTRIBUTES[key]);
const set = (player, key, value) => player.setAttribute?.(ATTRIBUTES[key], value);

/** A salted SHA-256 of the PIN (the player's name is the salt). */
function hash(player, pin) {
  const salt = String(player.getUsername?.() ?? "").toLowerCase();
  return crypto.createHash("sha256").update(`bank-pin:${salt}:${pin}`).digest("hex");
}

/**
 * The server's secret for host keys: 32 random bytes made once and kept in data/saves/bank-pin-host.key
 * (gitignored, never in a player save), so a save file alone can't be tried against every address.
 * If the file can't be read or written, a secret for this run only (keys then stop matching after a
 * restart, which only asks for the PIN once more).
 */
const HOST_SECRET_PATTERN = /^[0-9a-f]{64}$/;
let hostSecretFile = path.join(process.cwd(), "data", "saves", "bank-pin-host.key");
let hostSecret = null;

function loadHostSecret() {
  try {
    const saved = fs.readFileSync(hostSecretFile, "utf8").trim();
    if (HOST_SECRET_PATTERN.test(saved)) return saved;
  } catch (err) {
    if (err?.code !== "ENOENT") console.warn(`[BankPin] could not read the host key secret (${err.message}); using one for this run`);
  }
  const secret = crypto.randomBytes(32).toString("hex");
  // The secret goes into a new owner-only file that is then renamed over the old one: writing the old
  // file in place would keep its old (maybe looser) mode, as writeFileSync's mode only applies to a new file.
  const temp = `${hostSecretFile}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(hostSecretFile), { recursive: true });
    fs.rmSync(temp, { force: true });
    fs.writeFileSync(temp, `${secret}\n`, { mode: 0o600, flag: "wx" });
    fs.renameSync(temp, hostSecretFile);
  } catch (err) {
    try {
      fs.rmSync(temp, { force: true });
    } catch {}
    console.warn(`[BankPin] could not save the host key secret (${err.message}); using one for this run`);
  }
  return secret;
}

/** Tests point the secret at their own file. */
function setHostSecretFile(file) {
  hostSecretFile = file;
  hostSecret = null;
}

/**
 * Where the player connects from, as an HMAC-SHA256 of the name and host address under the server's
 * secret, so the offline window can tell a login from somewhere else without saving the address or
 * anything it could be recovered from.
 */
function hostKey(player) {
  hostSecret ??= loadHostSecret();
  const name = String(player.getUsername?.() ?? "").toLowerCase();
  return crypto.createHmac("sha256", hostSecret).update(`bank-pin-host:${name}:${player.getHostAddress?.() ?? ""}`).digest("hex");
}

/**
 * Saves written before the defaults were 3 days and "Lock after 5 minutes offline" left out a setting equal to the old
 * default (bank-pin.json `oldDefaults`). `bank-pin:settings` marks a save this has been settled for: without it, a
 * player with a PIN, or one coming, gets the old default for each setting the save doesn't hold. Runs at login.
 */
const SETTINGS_VERSION = 1;
function settleOldSave(player) {
  if (Number(get(player, "settings")) >= SETTINGS_VERSION) return;
  if (get(player, "hash") || get(player, "pendingHash")) {
    for (const [key, value] of Object.entries(data.oldDefaults)) if ((get(player, key) ?? null) === null) set(player, key, value);
  }
  set(player, "settings", SETTINGS_VERSION);
}

/** Whether the PIN stays unlocked for a few minutes offline; the default until the player picks. */
const staysUnlocked = (player) => get(player, "stayUnlocked") ?? data.defaultStayUnlocked;

function delayDays(player) {
  const days = Number(get(player, "delay"));
  return data.delays.includes(days) ? days : data.defaultDelay;
}

/** Four of the same digit, or four in sequence up or down: no PIN can be set to these (Wiki, Bank PIN: Choosing a PIN). */
function isSimple(pin) {
  const steps = [1, 2, 3].map((i) => pin.charCodeAt(i) - pin.charCodeAt(i - 1));
  return Math.abs(steps[0]) <= 1 && steps.every((step) => step === steps[0]);
}

/** The time until `at` as live words it: "6 days, 20 hours, 46 minutes" (rsprox 240/911360 t31). */
function timeUntil(at) {
  const minutes = Math.max(0, Math.floor((at - now()) / 60_000));
  const parts = [[Math.floor(minutes / 1440), "day"], [Math.floor(minutes / 60) % 24, "hour"], [minutes % 60, "minute"]];
  return parts.map(([count, unit]) => `${count} ${unit}${count === 1 ? "" : "s"}`).join(", ");
}

/** A pending PIN or deletion whose time has come takes effect. A deletion takes a change still waiting with it. */
function settle(player) {
  const pendingAt = Number(get(player, "pendingAt")) || 0;
  if (pendingAt && now() >= pendingAt) {
    set(player, "hash", get(player, "pendingHash"));
    set(player, "pendingHash", "");
    set(player, "pendingAt", 0);
    player.sendMessage?.(data.messages.active);
  }
  const deleteAt = Number(get(player, "deleteAt")) || 0;
  if (deleteAt && now() >= deleteAt) {
    set(player, "hash", "");
    set(player, "pendingHash", "");
    set(player, "pendingAt", 0);
    set(player, "deleteAt", 0);
    unlocked.delete(player);
    player.sendMessage?.(data.messages.removed);
  }
}

const hasPin = (player) => Boolean(get(player, "hash"));
const pendingPin = (player) => (Number(get(player, "pendingAt")) || 0) > 0;
/** A first PIN still coming: no PIN is in effect. */
const pendingFirst = (player) => pendingPin(player) && !hasPin(player);
const pendingDelete = (player) => (Number(get(player, "deleteAt")) || 0) > 0;
const isUnlocked = (player) => unlocked.has(player);
const unlock = (player) => unlocked.add(player);
const lock = (player) => unlocked.delete(player);

function fill(text, values) {
  return text.replace(/\[(\w+)\]/g, (whole, key) => (values[key] !== undefined ? String(values[key]) : whole));
}

/** Runs `action` once, `ticks` game ticks from now; keyed to the player, so a logout cancels it. */
function later(player, ticks, action) {
  const { Task, TaskManager } = core;
  const task = new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), player, false);
    }
    execute() {
      this.stop();
      action();
    }
  })();
  TaskManager.submit(task);
  return task;
}

module.exports = {
  init, setClock, setHostSecretFile, now, get, set, hash, hostKey, settleOldSave, staysUnlocked, delayDays, isSimple, timeUntil, settle, hasPin, pendingPin, pendingFirst, pendingDelete, isUnlocked, unlock, lock, fill, later, wanted,
  ATTRIBUTES, MS_PER_DAY,
  get api() { return api; },
  get core() { return core; },
  get data() { return data; },
  get ids() { return ids; },
};
