#!/usr/bin/env node
/**
 * Generate the object/NPC examine gap files from Joshua-F/osrs-examines.
 *
 * The Wiki dumps (object-examines.json, npc-examines.json) only describe ids whose
 * pages carry an examine. This import fills the remaining named cache ids with the
 * text from the osrs-examines capture:
 *
 *   ../osrs-examines/locs.csv -> data/definitions/object-examine-gaps.json
 *   ../osrs-examines/npcs.csv -> data/definitions/npc-examine-gaps.json
 *
 * Only gaps are written. An id that already has text (Wiki dump, captured override,
 * monsters-complete.json or a cache desc) is never replaced, so the two datasets can
 * disagree without changing an existing examine. The files are loaded below the
 * existing sources; see docs/object-examines.md.
 *
 * Usage:
 *   node scripts/import-osrs-examines.mjs --source ../osrs-examines
 *   node scripts/import-osrs-examines.mjs --source ../osrs-examines --check
 *
 * Requires the built server (yarn build) and the cache (yarn ensure-cache), like the
 * other import scripts.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

export const SOURCE_PIN = Object.freeze({
    repository: "Joshua-F/osrs-examines",
    revision: "771afcf0e0661d6f3ea72a5b5090e58099e73afd",
    date: "2026-11-25",
    files: {
        "locs.csv": "094ac2ca4540607dfbda39a8595433acc6ddacf4bd2e35c8f42f587e31910ddd",
        "npcs.csv": "dd6792c1f3a6f296ac9b8d3cfe35a4a146ac8f987b360c8ecad1bd0fc9ec3946",
    },
});

const here = path.dirname(fileURLToPath(import.meta.url));
const server = path.resolve(here, "..");
const definitions = path.join(server, "data", "definitions");

/** Minimal RFC-4180 reader for the two-column CSVs (no embedded newlines in this export). */
export function parseCsv(text) {
    const rows = [];
    let row = [], field = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (quoted) {
            if (char !== '"') field += char;
            else if (text[i + 1] === '"') { field += '"'; i++; }
            else quoted = false;
        } else if (char === '"') quoted = true;
        else if (char === ",") { row.push(field); field = ""; }
        else if (char === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
        else if (char !== "\r") field += char;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows;
}

/** `id,text` rows; empty/invalid rows and ids are dropped, keep the last duplicate. */
export function readExamines(text) {
    const rows = new Map();
    for (const [rawId, rawText] of parseCsv(text)) {
        const id = Number(rawId);
        if (!Number.isInteger(id) || id < 0 || typeof rawText !== "string") continue;
        const examine = rawText.replace(/<br\s*\/?>/gi, " ").replace(/\s+/g, " ").trim();
        if (examine) rows.set(id, examine);
    }
    return rows;
}

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(definitions, file), "utf8"));
const named = (definition) => Boolean(definition?.name) && definition.name !== "null";
const normalizeName = (value) => (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** The text a monster-dump row contributes, matching NpcDefinitionLoader's name guard. */
export function monsterExamine(monsters, id, cacheName) {
    const row = monsters[String(id)];
    if (!row || normalizeName(row.name) !== normalizeName(cacheName)) return "";
    return typeof row.examine === "string" ? row.examine.trim() : "";
}

function gapRows(rows, count, definitionOf, hasText) {
    const gaps = new Map();
    for (const [id, examine] of rows) {
        if (id >= count) continue;
        const definition = definitionOf(id);
        if (!named(definition) || hasText(id, definition)) continue;
        gaps.set(id, examine);
    }
    return gaps;
}

export function buildGaps({ locs, npcs, objectExamines, objectOverrides, npcExamines, monsters, counts, cache }) {
    const objectGaps = gapRows(locs, counts.objects, (id) => cache.getObject(id), (id, definition) =>
        Boolean(objectExamines[String(id)] || objectOverrides[String(id)])
        || Boolean(definition.desc && definition.desc.trim()));
    const npcGaps = gapRows(npcs, counts.npcs, (id) => cache.getNpc(id), (id, definition) =>
        Boolean(monsterExamine(monsters, id, definition.name))
        || Boolean(npcExamines[String(id)])
        || Boolean(definition.desc && definition.desc.trim()));
    return { objectGaps, npcGaps };
}

const minified = (gaps) => JSON.stringify(Object.fromEntries([...gaps].sort(([a], [b]) => a - b)));

function verifySource(source) {
    for (const [file, expected] of Object.entries(SOURCE_PIN.files)) {
        const bytes = fs.readFileSync(path.join(source, file));
        const actual = crypto.createHash("sha256").update(bytes).digest("hex");
        if (actual !== expected) {
            throw new Error(`${file} is ${actual}, expected ${expected} from ${SOURCE_PIN.repository}@${SOURCE_PIN.revision}; update SOURCE_PIN after auditing the new export`);
        }
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const option = (name) => { const index = args.indexOf(name); return index < 0 ? null : args[index + 1]; };
    const source = option("--source");
    if (!source) throw new Error("Usage: --source <osrs-examines checkout> [--check]");
    const sourcePath = path.resolve(process.cwd(), source);
    verifySource(sourcePath);

    process.chdir(server);
    const require = createRequire(import.meta.url);
    require("../dist/Server").Server.installProductionPathResolver();
    const { CachePipeline } = require("../dist/game/cache/CachePipeline");
    const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
    await CachePipeline.initialize(server);

    const counts = CacheDefinitions.getCounts();
    const cache = { getObject: (id) => CacheDefinitions.getObject(id), getNpc: (id) => CacheDefinitions.getNpc(id) };
    const { objectGaps, npcGaps } = buildGaps({
        locs: readExamines(fs.readFileSync(path.join(sourcePath, "locs.csv"), "utf8")),
        npcs: readExamines(fs.readFileSync(path.join(sourcePath, "npcs.csv"), "utf8")),
        objectExamines: readJson("object-examines.json"),
        objectOverrides: readJson("object-examine-overrides.json"),
        npcExamines: readJson("npc-examines.json"),
        monsters: readJson("monsters-complete.json"),
        counts,
        cache,
    });

    for (const [file, gaps] of [
        ["object-examine-gaps.json", objectGaps],
        ["npc-examine-gaps.json", npcGaps],
    ]) {
        const output = minified(gaps);
        const target = path.join(definitions, file);
        if (args.includes("--check")) {
            if (fs.readFileSync(target, "utf8") !== output) throw new Error(`${file} is stale; regenerate it`);
        } else {
            fs.writeFileSync(target, output);
        }
        console.log(`${file}: ${gaps.size} gap examines`);
    }
}
