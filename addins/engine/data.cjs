"use strict";

// Combining data: `Name.extend.json` (add, change, remove), `Name.extend.txt` (+ and - lines) and `Name.extend.css` (rules after
// main's). Nothing is written to main: the combined text goes to addins/installed/.build.

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const OPERATIONS = ["key", "add", "change", "remove"];
/** `{ add, change, remove }` inside a row: a change to the list or object in that field. */
const isOperation = (value) => isObject(value) && Object.keys(value).length > 0 && Object.keys(value).every((key) => OPERATIONS.includes(key));
const text = (value) => JSON.stringify(value);

/** The field that names a row: `key` from the extend file, else id, name or key when every row has its own. */
function keyOf(rows, asked) {
  const unique = (field) => rows.every((row) => isObject(row) && row[field] !== undefined) && new Set(rows.map((row) => String(row[field]))).size === rows.length;
  if (asked !== undefined) {
    if (!unique(asked)) throw new Error(`"key": ${text(asked)} isn't unique in every row of main`);
    return asked;
  }
  return ["id", "name", "key"].find(unique) ?? null;
}

const matches = (row, where) => isObject(row) && Object.entries(where).every(([field, value]) => isObject(value) && isObject(row[field])
  ? matches(row[field], value) : text(row[field]) === text(value));

function find(rows, where, what) {
  if (!isObject(where) || !Object.keys(where).length) throw new Error(`${what}: "where" needs at least one field`);
  const found = rows.flatMap((row, index) => matches(row, where) ? [index] : []);
  if (found.length !== 1) throw new Error(`${what}: ${text(where)} matches ${found.length} rows of main, it must match one`);
  return found[0];
}

/**
 * Every part that an extend file touches, as `[claim, main's value]`. Two addins with the same claim clash. `base` is main's data.
 * Throws when a row or field that it changes isn't in main.
 */
function claims(base, operation, at = "") {
  if (!isObject(operation)) throw new Error("must be { \"add\": …, \"change\": …, \"remove\": … }");
  const unknown = Object.keys(operation).filter((key) => !OPERATIONS.includes(key));
  if (unknown.length) throw new Error(`unknown ${unknown.map(text).join(", ")}; use add, change and remove`);
  const found = [];
  const place = (key) => at ? `${at}.${key}` : String(key);
  const fields = (value, changes, here) => {
    for (const [field, next] of Object.entries(changes)) {
      const mine = `${here}.${field}`;
      if (isOperation(next) && value?.[field] !== undefined) found.push(...claims(value[field], next, mine));
      else if (isObject(next) && isObject(value?.[field])) fields(value[field], next, mine);
      else found.push([mine, value?.[field]]);
    }
  };
  if (Array.isArray(base)) {
    const key = keyOf(base, operation.key);
    const byKey = new Map(key ? base.map((row) => [String(row[key]), row]) : []);
    const row = (id) => {
      if (!key) throw new Error(`${at || "this list"} has no unique ID per row; use [{ "where": …, "set": … }]`);
      if (!byKey.has(String(id))) throw new Error(`row ${text(id)} doesn't exist in main`);
      return byKey.get(String(id));
    };
    if (operation.add !== undefined && !Array.isArray(operation.add)) throw new Error(`"add" must be a list, as in main`);
    for (const added of operation.add ?? []) {
      if (!key || added?.[key] === undefined) continue;
      if (byKey.has(String(added[key]))) throw new Error(`row ${text(added[key])} already exists in main; use "change"`);
      found.push([place(added[key]), undefined]);
    }
    if (Array.isArray(operation.change)) {
      for (const change of operation.change) fields(base[find(base, change.where, "change")], change.set ?? {}, place(text(change.where)));
    } else for (const [id, change] of Object.entries(operation.change ?? {})) {
      if (isObject(change)) fields(row(id), change, place(id));
      else throw new Error(`change ${text(id)} must be an object with fields`);
    }
    for (const removed of operation.remove ?? []) {
      if (isObject(removed)) found.push([place(text(removed.where)), base[find(base, removed.where, "remove")]]);
      else if (!key && base.some((value) => text(value) === text(removed))) found.push([place(text(removed)), removed]);
      else found.push([place(removed), row(removed)]);
    }
    return found;
  }
  if (!isObject(base)) throw new Error(`${at || "this file"} is ${text(base)} in main, so it has no rows; set it with "change"`);
  if (operation.add !== undefined && !isObject(operation.add)) throw new Error(`"add" must be an object, as in main`);
  const exists = (id) => { if (!Object.hasOwn(base, id)) throw new Error(`${text(id)} doesn't exist in main`); };
  for (const id of Object.keys(operation.add ?? {})) {
    if (Object.hasOwn(base, id)) throw new Error(`${text(id)} already exists in main; use "change"`);
    found.push([place(id), undefined]);
  }
  for (const [id, change] of Object.entries(operation.change ?? {})) {
    exists(id);
    if (isOperation(change)) found.push(...claims(base[id], change, place(id)));
    else if (isObject(change) && isObject(base[id])) fields(base[id], change, place(id));
    else found.push([place(id), base[id]]);
  }
  for (const id of operation.remove ?? []) {
    exists(id);
    found.push([place(id), base[id]]);
  }
  return found;
}

/**
 * `base` with extend files applied: `changes` is [{ operation, skip }], where `skip(claim)` leaves out what another addin has. Rows are
 * looked up in main's data, so one addin can't hide a row from the next. `base` itself doesn't change.
 */
function combine(base, changes, at = "") {
  const place = (key) => at ? `${at}.${key}` : String(key);
  const fields = (value, set, here, skip) => {
    const next = { ...value };
    for (const [field, change] of Object.entries(set)) {
      const mine = `${here}.${field}`;
      if (isOperation(change) && value?.[field] !== undefined) next[field] = combine(value[field], [{ operation: change, skip }], mine);
      else if (isObject(change) && isObject(value?.[field])) next[field] = fields(value[field], change, mine, skip);
      else if (!skip(mine)) next[field] = change;
    }
    return next;
  };
  if (Array.isArray(base)) {
    const rows = [...base], gone = new Set(), added = [];
    for (const { operation, skip } of changes) {
      const key = keyOf(base, operation.key);
      const indexOf = (id) => base.findIndex((row) => String(row?.[key]) === String(id));
      if (Array.isArray(operation.change)) for (const change of operation.change) {
        const index = find(base, change.where, "change");
        rows[index] = fields(rows[index], change.set ?? {}, place(text(change.where)), skip);
      } else for (const [id, change] of Object.entries(operation.change ?? {})) rows[indexOf(id)] = fields(rows[indexOf(id)], change, place(id), skip);
      for (const removed of operation.remove ?? []) {
        if (isObject(removed)) { if (!skip(place(text(removed.where)))) gone.add(find(base, removed.where, "remove")); }
        else if (!skip(place(key ? removed : text(removed)))) gone.add(key ? indexOf(removed) : base.findIndex((value) => text(value) === text(removed)));
      }
      added.push(...(operation.add ?? []).filter((row) => !key || row?.[key] === undefined || !skip(place(row[key]))));
    }
    return [...rows.filter((_, index) => !gone.has(index)), ...added];
  }
  const next = { ...base };
  for (const { operation, skip } of changes) {
    for (const [id, change] of Object.entries(operation.change ?? {})) {
      if (isOperation(change)) next[id] = combine(next[id], [{ operation: change, skip }], place(id));
      else if (isObject(change) && isObject(base[id])) next[id] = fields(next[id], change, place(id), skip);
      else if (!skip(place(id))) next[id] = change;
    }
    for (const id of operation.remove ?? []) if (!skip(place(id))) delete next[id];
    for (const [id, value] of Object.entries(operation.add ?? {})) if (!skip(place(id))) next[id] = value;
  }
  return next;
}

/** The lines of a `.extend.txt`: { add, remove }. */
function lines(source) {
  const add = [], remove = [];
  for (const [index, line] of source.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const mark = line.slice(0, 2);
    if (mark !== "+ " && mark !== "- ") throw new Error(`line ${index + 1} must start with "+ " or "- "`);
    (mark === "+ " ? add : remove).push(line.slice(2));
  }
  return { add, remove };
}

function lineClaims(base, operation) {
  const known = new Set(base.split(/\r?\n/));
  for (const line of operation.remove) if (!known.has(line)) throw new Error(`the line ${text(line)} doesn't exist in main`);
  return operation.remove.map((line) => [line, line]);
}

function combineLines(base, changes) {
  const gone = new Set(changes.flatMap(({ operation, skip }) => operation.remove.filter((line) => !skip(line))));
  const kept = base.split(/\r?\n/).filter((line) => !gone.has(line));
  while (kept.length && kept.at(-1) === "") kept.pop();
  return `${[...kept, ...changes.flatMap(({ operation }) => operation.add)].join("\n")}\n`;
}

/** Every whole string (and object key) that is an addin name, such as "summoning:wolf_pouch", as its number. */
function resolveNames(value, idOf) {
  if (typeof value === "string") return idOf(value) ?? value;
  if (Array.isArray(value)) return value.map((entry) => resolveNames(entry, idOf));
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [idOf(key) ?? key, resolveNames(entry, idOf)]));
}

module.exports = { claims, combine, lines, lineClaims, combineLines, resolveNames, isObject };
