#!/usr/bin/env node
/**
 * Import osrsreboxed-db's docs/monsters-complete.json into server/data/definitions/monsters-complete.json.
 *
 * The export is copied record for record; only the layout changes. osrsreboxed-db writes it indented, tsps
 * keeps one record per line (`  "<id>": {...}`) so a diff shows which monsters changed. Each record's text is
 * compacted from the source as written, never re-serialised, so numbers keep their spelling (`90.0` stays
 * `90.0`, which JSON.parse and JSON.stringify would turn into `90`).
 *
 * Usage:
 *   node scripts/import-osrs-monsters.mjs [--source <osrsreboxed-db/docs/monsters-complete.json>] [--out <file>] [--check]
 *
 * --check writes nothing: it exits 1 and lists the ids that differ when the output is not what the import
 * would write.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Remove the whitespace outside strings. */
export function compactJson(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === "\\") out += text[++i];
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c !== " " && c !== "\n" && c !== "\r" && c !== "\t") {
      out += c;
    }
  }
  return out;
}

/** The top-level members of a JSON object, as [key, compact value text], in source order. */
export function topLevelMembers(text) {
  const compact = compactJson(text);
  if (compact[0] !== "{" || compact[compact.length - 1] !== "}") throw new Error("monsters-complete: expected an object");
  const members = [];
  let i = 1;
  while (i < compact.length - 1) {
    if (compact[i] !== '"') throw new Error(`monsters-complete: expected a key at ${i}`);
    let end = i + 1;
    while (compact[end] !== '"') end += compact[end] === "\\" ? 2 : 1;
    const key = JSON.parse(compact.slice(i, end + 1));
    if (compact[end + 1] !== ":") throw new Error(`monsters-complete: expected ':' after ${key}`);
    const start = end + 2;
    let depth = 0, j = start, inString = false;
    for (; j < compact.length; j++) {
      const c = compact[j];
      if (inString) {
        if (c === "\\") j++;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        if (depth === 0) break;
        depth--;
      } else if (c === "," && depth === 0) break;
    }
    members.push([key, compact.slice(start, j)]);
    i = compact[j] === "," ? j + 1 : j;
  }
  return members;
}

/** tsps's layout: one `  "<id>": {...}` line per record. */
export function formatMonsters(sourceText) {
  const members = topLevelMembers(sourceText);
  const seen = new Set();
  for (const [key, value] of members) {
    if (seen.has(key)) throw new Error(`monsters-complete: duplicate id ${key}`);
    seen.add(key);
    const record = JSON.parse(value);
    if (!record || typeof record !== "object" || String(record.id) !== key) {
      throw new Error(`monsters-complete: record ${key} does not carry its own id`);
    }
  }
  return "{\n" + members.map(([key, value]) => `  ${JSON.stringify(key)}: ${value}`).join(",\n") + "\n}\n";
}

function differingIds(a, b) {
  const left = new Map(topLevelMembers(a)), right = new Map(topLevelMembers(b));
  return [...new Set([...left.keys(), ...right.keys()])].filter((key) => left.get(key) !== right.get(key));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--check") options.check = true;
    else if (args[i] === "--source" || args[i] === "--out") options[args[i].slice(2)] = args[++i];
    else throw new Error(`Unknown option ${args[i]}`);
  }
  const server = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const sourceFile = options.source ?? path.resolve(server, "../../osrsreboxed-db/docs/monsters-complete.json");
  const outFile = options.out ?? path.join(server, "data/definitions/monsters-complete.json");
  const output = formatMonsters(fs.readFileSync(sourceFile, "utf8"));
  if (options.check) {
    const current = fs.readFileSync(outFile, "utf8");
    if (current !== output) {
      const ids = differingIds(current, output);
      console.error(`monsters-complete.json differs from the import in ${ids.length} record(s): ${ids.join(", ")}`);
      process.exitCode = 1;
    } else console.log("monsters-complete.json is up to date");
  } else {
    fs.writeFileSync(outFile, output);
    console.log(`monsters-complete.json: ${topLevelMembers(output).length} records`);
  }
}
