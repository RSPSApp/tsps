#!/usr/bin/env node
/**
 * Report definitions whose examine text is the generic fallback.
 *
 * An examine is missing when the runtime would answer `It's a/an <name>.` (or the
 * item's bare name) instead of recorded text. The JSON dumps only contain ids that
 * have text, so this walks the cache's full id range and checks every source:
 *
 *   items    cache examine (item-gameplay.json is not read for examine)
 *   objects  object-examines + overrides + gaps, then the cache desc
 *   npcs     monsters-complete (name guarded) + npc-examines + gaps, then the cache desc
 *
 * Noted item variants are filtered out by default: every noted item uses the shared
 * "Swap this note at any bank for the equivalent item." text supplied by
 * ItemDefinition.getExamine(), so they are not content gaps. Bank placeholders are
 * filtered too; they examine as the real item they stand in for. Pass
 * --include-placeholders / --include-noted to see them.
 *
 * Usage:
 *   node scripts/audit-examines.mjs
 *   node scripts/audit-examines.mjs --without-gaps --out /tmp/examine-baseline.json
 *   node scripts/audit-examines.mjs --json --out /tmp/examines.json
 *   node scripts/audit-examines.mjs --include-noted --include-placeholders --examples 0
 *
 * Requires the built server (yarn build) and the cache (yarn ensure-cache).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const server = path.resolve(here, "..");
const definitions = path.join(server, "data", "definitions");

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(definitions, file), "utf8"));
const clean = (value) => (typeof value === "string" ? value.trim() : "");
const named = (definition) => Boolean(definition?.name) && definition.name !== "null";
const normalizeName = (value) => (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();

function monsterExamine(monsters, id, cacheName) {
    const row = monsters[String(id)];
    if (!row || normalizeName(row.name) !== normalizeName(cacheName)) return "";
    return clean(row.examine);
}

export function auditExamines({ counts, cache, examines, includeNoted = false, includePlaceholders = false }) {
    const items = { total: counts.items, nameless: 0, excludedNoted: 0, excludedPlaceholders: 0, missing: [] };
    for (let id = 0; id < counts.items; id++) {
        const definition = cache.getItem(id);
        if (!named(definition)) { items.nameless++; continue; }
        if (clean(definition.examine)) continue;
        if (Number.isInteger(definition.noteTemplate) && definition.noteTemplate !== -1) {
            items.excludedNoted++;
            if (!includeNoted) continue;
        }
        if (Number.isInteger(definition.placeholderTemplate) && definition.placeholderTemplate !== -1) {
            items.excludedPlaceholders++;
            if (!includePlaceholders) continue;
        }
        items.missing.push({
            id,
            name: clean(definition.name),
            kind: Number.isInteger(definition.noteTemplate) && definition.noteTemplate !== -1 ? "noted"
                : Number.isInteger(definition.placeholderTemplate) && definition.placeholderTemplate !== -1 ? "placeholder" : "normal",
        });
    }

    const objects = { total: counts.objects, nameless: 0, missing: [] };
    for (let id = 0; id < counts.objects; id++) {
        const definition = cache.getObject(id);
        if (!named(definition)) { objects.nameless++; continue; }
        if (examines.objects[String(id)] || clean(definition.desc)) continue;
        objects.missing.push({
            id,
            name: clean(definition.name),
            interactive: Array.isArray(definition.actions) && definition.actions.some(Boolean),
        });
    }

    const npcs = { total: counts.npcs, nameless: 0, missing: [] };
    for (let id = 0; id < counts.npcs; id++) {
        const definition = cache.getNpc(id);
        if (!named(definition)) { npcs.nameless++; continue; }
        if (examines.npcs[String(id)] || monsterExamine(examines.monsters, id, definition.name) || clean(definition.desc)) continue;
        const actions = Array.isArray(definition.actions) ? definition.actions.filter(Boolean) : [];
        npcs.missing.push({
            id,
            name: clean(definition.name),
            attackable: actions.some((action) => action.toLowerCase() === "attack"),
            actions,
        });
    }

    const summary = {
        items: {
            total: counts.items,
            nameless: items.nameless,
            excludedNoted: items.excludedNoted,
            excludedPlaceholders: items.excludedPlaceholders,
            missing: items.missing.length,
            ordinaryMissing: items.missing.filter((row) => row.kind === "normal").length,
        },
        objects: {
            total: counts.objects,
            nameless: objects.nameless,
            missing: objects.missing.length,
            interactiveMissing: objects.missing.filter((row) => row.interactive).length,
        },
        npcs: {
            total: counts.npcs,
            nameless: npcs.nameless,
            missing: npcs.missing.length,
            attackableMissing: npcs.missing.filter((row) => row.attackable).length,
        },
    };
    return { summary, items, objects, npcs };
}

function loadExamines(withoutGaps) {
    // The gap files are loaded first (lowest precedence) exactly as the definitions do.
    return {
        objects: {
            ...(withoutGaps ? {} : readJson("object-examine-gaps.json")),
            ...readJson("object-examines.json"),
            ...readJson("object-examine-overrides.json"),
        },
        npcs: {
            ...(withoutGaps ? {} : readJson("npc-examine-gaps.json")),
            ...readJson("npc-examines.json"),
        },
        monsters: readJson("monsters-complete.json"),
    };
}

function printSummary(result, examples) {
    const { summary } = result;
    console.log("Examine coverage (generic fallback only):");
    console.log(`  items:   ${summary.items.total} total, ${summary.items.nameless} nameless, `
        + `${summary.items.missing} missing (${summary.items.ordinaryMissing} ordinary; `
        + `${summary.items.excludedNoted} noted and ${summary.items.excludedPlaceholders} placeholders filtered)`);
    console.log(`  objects: ${summary.objects.total} total, ${summary.objects.nameless} nameless, `
        + `${summary.objects.missing} missing (${summary.objects.interactiveMissing} interactive)`);
    console.log(`  npcs:    ${summary.npcs.total} total, ${summary.npcs.nameless} nameless, `
        + `${summary.npcs.missing} missing (${summary.npcs.attackableMissing} attackable)`);
    for (const [kind, rows] of [["items", result.items.missing], ["objects", result.objects.missing], ["npcs", result.npcs.missing]]) {
        if (!rows.length || examples <= 0) continue;
        console.log(`\n${kind} (${rows.length}${rows.length > examples ? `, first ${examples}` : ""}):`);
        for (const row of rows.slice(0, examples)) {
            console.log(`  ${row.id}\t${row.name}${row.kind && row.kind !== "normal" ? ` (${row.kind})` : ""}`);
        }
    }
}

function writeCsv(directory, result) {
    fs.mkdirSync(directory, { recursive: true });
    const escape = (value) => `"${String(value).replace(/"/g, '""')}"`;
    const files = {
        "missing-item-examines.csv": ["id", "name", "kind"],
        "missing-object-examines.csv": ["id", "name", "interactive"],
        "missing-npc-examines.csv": ["id", "name", "attackable", "actions"],
    };
    for (const [file, columns] of Object.entries(files)) {
        const rows = result[file.includes("item") ? "items" : file.includes("object") ? "objects" : "npcs"].missing;
        const body = rows.map((row) => columns.map((column) =>
            escape(column === "actions" ? (row.actions ?? []).join("|") : row[column] ?? "")).join(","));
        fs.writeFileSync(path.join(directory, file), [columns.join(","), ...body].join("\n") + "\n");
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    const option = (name) => { const index = args.indexOf(name); return index < 0 ? null : args[index + 1]; };
    const examples = Number(option("--examples") ?? 20);
    const out = option("--out");
    const csv = option("--csv");

    process.chdir(server);
    const require = createRequire(import.meta.url);
    require("../dist/Server").Server.installProductionPathResolver();
    const { CachePipeline } = require("../dist/game/cache/CachePipeline");
    const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
    await CachePipeline.initialize(server);

    const withoutGaps = args.includes("--without-gaps");
    const result = auditExamines({
        counts: CacheDefinitions.getCounts(),
        cache: {
            getItem: (id) => CacheDefinitions.getItem(id),
            getObject: (id) => CacheDefinitions.getObject(id),
            getNpc: (id) => CacheDefinitions.getNpc(id),
        },
        examines: loadExamines(withoutGaps),
        includeNoted: args.includes("--include-noted"),
        includePlaceholders: args.includes("--include-placeholders"),
    });

    if (withoutGaps) result.withoutGaps = true;
    if (args.includes("--json")) console.log(JSON.stringify(result, null, 2));
    else printSummary(result, examples);
    if (out) fs.writeFileSync(path.resolve(out), JSON.stringify(result, null, 2) + "\n");
    if (csv) writeCsv(path.resolve(csv), result);
}
