// Measures how much of RuneLite's API our client has, counted by what plugins use.
//
//   client/node_modules/.bin/tsx scripts/runelite-api-coverage.ts            writes docs/runelite-api-coverage.md
//   client/node_modules/.bin/tsx scripts/runelite-api-coverage.ts --check    fails when that file is out of date
//   client/node_modules/.bin/tsx scripts/runelite-api-coverage.ts collect    re-reads RuneLite and the plugins (network)
//
// `collect` reads the RuneLite tag and Plugin Hub commit named in scripts/data/runelite-targets.json
// and writes scripts/data/runelite-usage.json. The other two only read files in this repository.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import type * as TypeScript from "../client/node_modules/typescript";
import { analysePlugin, declaringType, parseJavaTypes, type JavaTypes, type Usage } from "./lib/javaUsage";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dataFile = (name: string): string => join(root, "scripts", "data", name);
const output = join(root, "docs", "runelite-api-coverage.md");

type Verdict = "port" | "merge" | "have" | "skip";
type Target = { id: string; name: string; installs: number; verdict: Verdict; reason?: string };
type Targets = { installsFrom: string; runeliteTag: string; pluginHubCommit: string; plugins: Target[] };
type PluginUsage = Usage & { source?: string; files: number };
export type UsageData = {
    runeliteTag: string;
    pluginHubCommit: string;
    events: string[];
    /** Side panel classes: a port writes its panel in React, so these are not API gaps. */
    swing: string[];
    types: Record<string, { extends: string[]; methods: string[] }>;
    plugins: Record<string, PluginUsage>;
    builtIn: Record<string, PluginUsage>;
};
type Verified = Record<string, string>;

/**
 * RuneLite classes with a counterpart under another name here, so a port doesn't miss them:
 * Java annotations and config interfaces (docs/RuneLite_API_shape_implementation.md, section 3).
 */
const EQUIVALENTS = new Set([
    "Subscribe", "Provides", "PluginDependency", "PluginInstantiationException", "Config", "ConfigGroup", "ConfigItem",
    "ConfigSection", "Range", "Units", "Alpha", "Skill", "RuneLite", "Varbits", "VarPlayer", "VarClientInt",
    "VarClientStr", "InventoryID", "WidgetInfo", "WidgetID", "ComponentID", "InterfaceID", "ItemID", "NpcID", "ObjectID",
    "NullItemID", "NullNpcID", "NullObjectID", "AnimationID", "SpriteID", "GraphicID", "SimplePolygon",
    "RuneLiteAPI", "Varbit", "Varp", "VisibleForDevtools", "VisibleForExternalPlugins", "ConfigProfile", "ChatboxItemSearch",
]);

/** RuneLite's own plugins are published ones here (RSPSApp/tsps-plugins): a port depends on the plugin that has the class. */
const PUBLISHED: Record<string, string[]> = {
    "bank-tags": ["AutoLayout", "BankSearch", "BankTagsPlugin", "BankTagsService", "LayoutManager", "TabInterface", "TabManager", "TagManager", "TagTab"],
    "clue-scroll": ["AllRequirementsCollection", "AnyRequirementCollection", "ClueScrollPlugin", "Emote", "Enemy", "ItemRequirement",
        "LocationClueScroll", "STASHUnit", "SingleItemRequirement"],
    "menu-swapper": ["MenuEntrySwapperConfig"],
    "npc-indicators": ["NpcIndicatorsConfig"],
    "slayer-tracker": ["SlayerPlugin"],
    "xp-tracker": ["XpTrackerPlugin"],
};
/** RuneLite's services that are methods of the published plugin itself. */
const PUBLISHED_SERVICES: Record<string, string> = { SlayerPluginService: "SlayerTrackerPlugin", XpTrackerService: "XpTrackerPlugin" };
const PUBLISHED_CLASSES = new Set([...Object.values(PUBLISHED).flat(), ...Object.keys(PUBLISHED_SERVICES)]);

/** What these give is the value itself here: plain numbers. */
const PLAIN_VALUES = new Set(["MenuAction.getId", "GameState.getState", "EquipmentInventorySlot.getSlotIdx", "Prayer.getVarbit", "InputType.getType", "KitType.getIndex"]);

/** Settings of RuneLite's own window, which a page doesn't have. */
const WINDOW_SETTINGS = new Set(["RuneLiteConfig.gameAlwaysOnTop"]);

// --- collect -------------------------------------------------------------------------------------

/** The Java files of a .tar.gz, read in memory: nothing from the archive is written to disk. */
export function javaFiles(archive: Buffer): Map<string, string> {
    const tar = gunzipSync(archive);
    const files = new Map<string, string>();
    let longName = "";
    for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
        const text = (from: number, size: number): string => tar.toString("utf8", at + from, at + from + size).split("\0")[0];
        const size = parseInt(text(124, 12).trim() || "0", 8);
        const type = text(156, 1);
        const body = tar.subarray(at + 512, at + 512 + size);
        if (type === "x") longName = /\d+ path=([^\n]*)\n/.exec(body.toString("utf8"))?.[1] ?? "";
        else if (type === "L") longName = body.toString("utf8").split("\0")[0];
        else if (type !== "g") {
            const name = longName || [text(345, 155), text(0, 100)].filter(Boolean).join("/");
            longName = "";
            if (name.endsWith(".java")) files.set(name.slice(name.indexOf("/") + 1), body.toString("utf8"));
        }
        at += 512 + Math.ceil(size / 512) * 512;
    }
    return files;
}

export async function archive(repository: string, commit: string): Promise<Buffer> {
    const cache = process.env.RUNELITE_COVERAGE_CACHE ?? join(homedir(), ".cache", "tsps-runelite-coverage");
    const url = `https://codeload.github.com/${repository}/tar.gz/${commit}`;
    const file = join(cache, createHash("sha256").update(url).digest("hex") + ".tar.gz");
    if (existsSync(file)) return readFileSync(file);
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const bytes = Buffer.from(await response.arrayBuffer());
            mkdirSync(cache, { recursive: true });
            writeFileSync(file + ".part", bytes);
            renameSync(file + ".part", file);
            return bytes;
        } catch (error) {
            if (attempt === 3) throw new Error(`${url}: ${(error as Error).message}`);
        }
    }
}

const isTest = (path: string): boolean => /(^|\/)src\/test\//.test(path);

async function collect(): Promise<void> {
    const targets = readJson<Targets>("runelite-targets.json");
    const runelite = javaFiles(await archive("runelite/runelite", `refs/tags/${targets.runeliteTag}`));
    const api: JavaTypes = new Map();
    const events = new Set<string>();
    const swing = new Set<string>();
    const pluginRoot = "runelite-client/src/main/java/net/runelite/client/plugins/";
    const builtInFiles = new Map<string, string[]>();
    for (const [path, source] of runelite) {
        if (isTest(path)) continue;
        if (path.startsWith(pluginRoot) && path.slice(pluginRoot.length).includes("/")) {
            const name = path.slice(pluginRoot.length).split("/")[0];
            if (!builtInFiles.has(name)) builtInFiles.set(name, []);
            builtInFiles.get(name)!.push(source);
        // The game's ids are no types, and share names with some (`DBTableID.Quest`).
        } else if (/^runelite-(api|client)\/src\/main\/java\/(?!net\/runelite\/api\/gameval\/)/.test(path)) {
            for (const [name, type] of parseJavaTypes(source)) {
                // The game API wins over a client class of the same name.
                if (!api.has(name) || path.startsWith("runelite-api/")) api.set(name, type);
                if (/\/client\/ui\/(?!overlay\/)/.test(path) || path.endsWith("/SwingUtil.java")) swing.add(name);
            }
            if (/\/net\/runelite\/(api|client)\/events\/\w+\.java$/.test(path)) events.add(basename(path, ".java"));
        }
    }
    events.delete("package-info");
    // Used outside side panels too.
    for (const name of ["ClientToolbar", "NavigationButton", "ClientUI", "FontManager", "DrawManager", "ColorScheme", "JagexColors"]) swing.delete(name);

    const hub = await hubEntries(targets);
    const plugins: Record<string, PluginUsage> = {};
    const queue = targets.plugins.map((target) => target.id);
    await Promise.all(Array.from({ length: 8 }, async () => {
        for (let id = queue.shift(); id; id = queue.shift()) {
            const { repository, commit } = hub(id);
            const files = [...javaFiles(await archive(repository, commit))].filter(([path]) => !isTest(path)).map(([, source]) => source);
            plugins[id] = { source: `${repository}@${commit}`, files: files.length, ...analysePlugin(files, api, events) };
        }
    }));
    const builtIn: Record<string, PluginUsage> = {};
    for (const [name, files] of builtInFiles) builtIn[name] = { files: files.length, ...analysePlugin(files, api, events) };

    // Only the types some plugin calls, and what those extend.
    const types: UsageData["types"] = {};
    const keep = (name: string): void => {
        const type = api.get(name);
        if (!type || types[name]) return;
        types[name] = { extends: type.extends.filter((parent) => api.has(parent)), methods: Object.keys(type.methods).sort() };
        types[name].extends.forEach(keep);
    };
    keep("Client");
    for (const usage of [...Object.values(plugins), ...Object.values(builtIn)]) for (const method of usage.methods) keep(method.split(".")[0]);

    const lines = (record: Record<string, unknown>): string =>
        "{\n" + Object.keys(record).sort().map((key) => `    ${JSON.stringify(key)}: ${JSON.stringify(record[key])}`).join(",\n") + "\n  }";
    writeFileSync(dataFile("runelite-usage.json"), `{
  "about": "Generated by scripts/runelite-api-coverage.ts collect. Do not edit.",
  "runeliteTag": ${JSON.stringify(targets.runeliteTag)},
  "pluginHubCommit": ${JSON.stringify(targets.pluginHubCommit)},
  "events": ${JSON.stringify([...events].sort())},
  "swing": ${JSON.stringify([...swing].sort())},
  "types": ${lines(types)},
  "plugins": ${lines(plugins)},
  "builtIn": ${lines(builtIn)}
}
`);
    const empty = Object.keys(plugins).filter((id) => plugins[id].files === 0);
    console.log(`collected ${Object.keys(plugins).length} plugins and ${builtInFiles.size} built-in ones` +
        (empty.length ? `; no Java source: ${empty.join(", ")}` : ""));
}

/** Each hub plugin's repository and commit at the pinned Plugin Hub commit. */
async function hubEntries(targets: Targets): Promise<(id: string) => { repository: string; commit: string }> {
    const tar = gunzipSync(await archive("runelite/plugin-hub", targets.pluginHubCommit)).toString("latin1");
    return (id) => {
        const start = tar.indexOf(`plugin-hub-${targets.pluginHubCommit}/plugins/${id}\0`);
        const entry = tar.slice(start + 512, start + 2048).split("\0")[0];
        const repository = /^repository=https:\/\/github\.com\/([^/\s]+\/[^/\s]+?)(?:\.git)?\s*$/m.exec(entry)?.[1];
        const commit = /^commit=([0-9a-f]{40})\s*$/m.exec(entry)?.[1];
        if (start < 0 || !repository || !commit) throw new Error(`plugin hub entry not found: ${id}`);
        return { repository, commit };
    };
}

// --- report --------------------------------------------------------------------------------------

function readJson<T>(name: string): T {
    return JSON.parse(readFileSync(dataFile(name), "utf8")) as T;
}

export type OurApi = { events: Set<string>; types: Map<string, { extends: string[]; members: Set<string> }>; services: Set<string> };

/** What client/runelite exports: event classes, types with their members, and what plugins can inject. */
export function readOurApi(clientDir = join(root, "client")): OurApi {
    const ts = createRequire(join(root, "client", "package.json"))("typescript") as typeof TypeScript;
    const types: OurApi["types"] = new Map();
    const services = new Set<string>();
    const runelite = join(clientDir, "runelite");
    const declare = (name: string, parents: string[], members: string[]): void => {
        const known = types.get(name) ?? { extends: [], members: new Set<string>() };
        known.extends.push(...parents);
        for (const member of members) known.members.add(member);
        types.set(name, known);
    };
    const names = (members: Iterable<TypeScript.Node>): string[] => [...members].flatMap((member) => {
        const name = (member as TypeScript.NamedDeclaration).name;
        // Protected ones count: a plugin's own overlay calls `this.showOnInventory()`.
        const hidden = ts.canHaveModifiers(member) && ts.getModifiers(member)?.some((modifier) => modifier.kind === ts.SyntaxKind.PrivateKeyword);
        return name && !hidden && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? [name.text] : [];
    });
    const read = (file: string): void => {
        const module = basename(file).replace(/\.tsx?$/, "");
        const text = readFileSync(file, "utf8");
        // Generated constants: the module is the class, with classes in it.
        if (file.includes("/gameval/")) {
            for (const [, nested] of text.matchAll(/^export (?:const|\* as) (\w+) (?:= \{|from )/gm)) declare(`${module}.${nested}`, [], []);
            return declare(module, [], []);
        }
        const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
        for (const [, token] of text.matchAll(/\.provide(?:Lazy)?\((\w+),/g)) services.add(token === "CLIENT_TOKEN" ? "Client" : token);
        const loose: string[] = [];
        const isExported = (statement: TypeScript.Statement): boolean => ts.canHaveModifiers(statement)
            && ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true;
        // A base class a module keeps to itself is no type of ours, but what it gives the exported ones is.
        const own = new Set(source.statements.flatMap((statement) =>
            (ts.isInterfaceDeclaration(statement) || ts.isClassDeclaration(statement)) && !isExported(statement) && statement.name ? [statement.name.text] : []));
        const inModule = (name: string): string => own.has(name) ? `${file}#${name}` : name;
        for (const statement of source.statements) {
            if (ts.isInterfaceDeclaration(statement) || ts.isClassDeclaration(statement)) {
                const parents = (statement.heritageClauses ?? []).flatMap((clause) => clause.types.map((type) => inModule(type.expression.getText(source))));
                declare(inModule(statement.name!.text), parents, names(statement.members));
            } else if (!isExported(statement)) continue;
            else if (ts.isEnumDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) declare(statement.name.text, [], []);
            else if (ts.isFunctionDeclaration(statement)) loose.push(statement.name!.text);
            else if (ts.isVariableStatement(statement)) {
                for (const { name, initializer } of statement.declarationList.declarations) {
                    if (!ts.isIdentifier(name)) continue;
                    if (initializer && ts.isObjectLiteralExpression(initializer)) declare(name.text, [], names(initializer.properties));
                    else if (initializer && ts.isCallExpression(initializer) && initializer.expression.getText(source) === "ConfigGroup") {
                        // A config interface: it can be injected, and its settings are its methods.
                        const settings = initializer.arguments[1];
                        declare(name.text, [], settings && ts.isObjectLiteralExpression(settings) ? names(settings.properties) : []);
                        services.add(name.text);
                    }
                    else declare(name.text, [], []);
                    loose.push(name.text);
                }
            }
        }
        // Java's static helper classes are modules here (`import * as Text`).
        if (loose.length) declare(module, [], loose);
    };
    for (const dir of ["api", "client", "awt", "http"].filter((name) => existsSync(join(runelite, name)))) {
        for (const entry of readdirSync(join(runelite, dir), { recursive: true, withFileTypes: true })) {
            if (entry.isFile() && /\.tsx?$/.test(entry.name)) read(join(entry.parentPath, entry.name));
        }
    }
    const index = readFileSync(join(runelite, "api", "events", "index.ts"), "utf8");
    // Both lists: EVENT_CLASSES, and the OPT_IN_EVENT_CLASSES it spreads.
    const registries = [...index.matchAll(/const (?:OPT_IN_)?EVENT_CLASSES[^{]*\{([^}]*)\}/g)].map(([, names]) => names.replace(/\.\.\.\w+/g, ""));
    return { events: new Set(registries.join().match(/\w+/g) ?? []), types, services };
}

type Kind = "event" | "class" | "method";
type Need = { kind: Kind; name: string };
const keyOf = (need: Need): string => `${need.kind}:${need.name}`;

/** Decides whether we have each thing a plugin uses. */
export function coverage(usage: UsageData, ours: OurApi) {
    const javaTypes: JavaTypes = new Map(Object.entries(usage.types).map(([name, type]) =>
        [name, { extends: type.extends, methods: Object.fromEntries(type.methods.map((method) => [method, ""])) }]));
    const eventNames = new Set(usage.events);
    const swing = new Set(usage.swing);
    const hasMember = (type: string, member: string, seen = new Set<string>()): boolean => {
        const known = ours.types.get(type);
        if (!known || seen.has(type)) return false;
        seen.add(type);
        return known.members.has(member) || known.extends.some((parent) => hasMember(parent, member, seen));
    };
    const hasType = (name: string): boolean => ours.types.has(name);
    const needs = (plugin: Usage): Map<string, Need & { have: boolean }> => {
        const found = new Map<string, Need & { have: boolean }>();
        const add = (kind: Kind, name: string, have: boolean): void => {
            const key = keyOf({ kind, name });
            const known = found.get(key);
            // Called through two types (NPC and Actor): we need it on both.
            found.set(key, { kind, name, have: have && (known?.have ?? true) });
        };
        for (const event of plugin.events) add("event", event, ours.events.has(event));
        for (const name of plugin.classes) {
            // One need for all the classes of ids in a class.
            if (name.includes(".")) {
                const key = `${name.split(".")[0]}.*`;
                add("class", key, hasType(name));
                continue;
            }
            if (EQUIVALENTS.has(name) || PUBLISHED_CLASSES.has(name) || swing.has(name) || eventNames.has(name)) continue;
            add("class", name, hasType(name) && (!plugin.services.includes(name) || ours.services.has(name)));
        }
        for (const method of plugin.methods) {
            const [type, name] = method.split(".");
            if (swing.has(type) || EQUIVALENTS.has(type) || PUBLISHED_CLASSES.has(type) || PLAIN_VALUES.has(method) || WINDOW_SETTINGS.has(method)) continue;
            // A missing event or class is one gap, not one for every method on it.
            if (eventNames.has(type) ? !ours.events.has(type) : !hasType(type)) {
                if (!eventNames.has(type)) add("class", type, false);
                continue;
            }
            add("method", `${declaringType(javaTypes, type, name) ?? type}.${name}`, hasMember(type, name));
        }
        return found;
    };
    return { needs };
}

const cell = (text: string): string => text.replace(/\|/g, "\\|");
const table = (head: string[], rows: string[][]): string[] =>
    ["", `| ${head.join(" | ")} |`, `|${head.map(() => " --- |").join("")}`, ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`), ""];
const percent = (part: number, whole: number): string => `${whole ? Math.round((100 * part) / whole) : 0}%`;
const installs = (count: number): string => count.toLocaleString("en-US");

export function report(targets: Targets, usage: UsageData, ours: OurApi, verified: Verified): string {
    const { needs } = coverage(usage, ours);
    const wanted = targets.plugins.filter((target) => target.verdict === "port" || target.verdict === "merge");
    const perPlugin = targets.plugins.map((target) => ({ target, needs: [...needs(usage.plugins[target.id]).values()] }));
    const builtIn = Object.values(usage.builtIn).map((plugin) => needs(plugin));

    type Rank = Need & { have: boolean; plugins: number; installs: number; builtIn: number };
    const ranks = new Map<string, Rank>();
    for (const { target, needs: list } of perPlugin) {
        if (!wanted.includes(target)) continue;
        for (const need of list) {
            const key = keyOf(need);
            const rank = ranks.get(key) ?? { ...need, plugins: 0, installs: 0, builtIn: builtIn.filter((plugin) => plugin.has(key)).length };
            rank.have &&= need.have;
            rank.plugins++;
            rank.installs += target.installs;
            ranks.set(key, rank);
        }
    }
    const ranked = [...ranks.values()].sort((a, b) => b.plugins - a.plugins || b.installs - a.installs || (a.name < b.name ? -1 : 1));
    const stale = Object.keys(verified).filter((key) => !ranks.get(key)?.have && !(key.startsWith("event:") && ours.events.has(key.slice(6))));
    if (stale.length) throw new Error(`scripts/data/runelite-verified.json names things we don't have or no plugin uses: ${stale.join(", ")}`);

    const summary = (["event", "class", "method"] as Kind[]).map((kind) => {
        const items = ranked.filter((rank) => rank.kind === kind);
        const uses = items.reduce((sum, item) => sum + item.plugins, 0);
        const had = perPlugin.filter(({ target }) => wanted.includes(target))
            .reduce((sum, { needs: list }) => sum + list.filter((need) => need.kind === kind && need.have).length, 0);
        return [{ event: "Events", class: "Classes and services", method: "Methods on types we have" }[kind],
            String(items.length), String(items.filter((item) => item.have).length),
            String(items.filter((item) => verified[keyOf(item)]).length), percent(had, uses)];
    });
    const gaps = (kind: Kind, limit: number): string[] => {
        const missing = ranked.filter((rank) => rank.kind === kind && !rank.have);
        const shown = missing.slice(0, limit);
        return [...table([kind === "event" ? "Event" : kind === "class" ? "Class" : "Method", "Plugins", "Installs", "Built-in plugins"],
            shown.map((rank) => [`\`${rank.name}\``, String(rank.plugins), installs(rank.installs), String(rank.builtIn)])),
        ...(missing.length > limit ? [`And ${missing.length - limit} more, each used by ${missing[limit].plugins} or fewer plugins.`, ""] : [])];
    };
    const missingOf = (list: Need[]): string[] => (list as (Need & { have: boolean })[]).filter((need) => !need.have).map((need) => `\`${need.name}\``);
    const progress = perPlugin.filter(({ target }) => wanted.includes(target))
        .map(({ target, needs: list }) => ({ target, total: list.length, missing: missingOf(list), files: usage.plugins[target.id].files }))
        .sort((a, b) => a.missing.length - b.missing.length || b.target.installs - a.target.installs);
    const present = ranked.filter((rank) => rank.have && rank.kind === "event");

    return [
        "# RuneLite API coverage",
        "",
        "Generated by `scripts/runelite-api-coverage.ts`. Don't edit it: change the inputs and run the script again.",
        "",
        `How much of the API that popular RuneLite plugins use our client has. RuneLite is read at \`${usage.runeliteTag}\`, the plugins at`,
        `Plugin Hub commit \`${usage.pluginHubCommit.slice(0, 10)}\`. Install counts are from ${targets.installsFrom.replace(/^https:\/\//, "")}.`,
        "",
        "A **missing** item has no counterpart by that name. A **present** one has, but nobody has compared its behaviour with",
        "RuneLite's. A **verified** one has been compared and has a test, named in `scripts/data/runelite-verified.json`.",
        "Usage is read from source without compiling it, so treat the counts as close, not exact.",
        "",
        "## Summary",
        "",
        `${wanted.length} plugins count here: those marked port or merge in \`scripts/data/runelite-targets.json\`.`,
        ...table(["", "Used", "Present", "Verified", "Share of all uses covered"], summary),
        `Plugins with everything they need: **${progress.filter((row) => row.missing.length === 0 && row.files > 0).length} of ${wanted.length}**.`,
        "",
        "## Missing events",
        ...gaps("event", 100),
        "## Missing classes and services",
        "",
        "Includes a class we have but can't inject yet. Side panel classes are left out, as a port writes its panel in React.",
        `So are these, which have another form or name here: ${[...EQUIVALENTS].sort().map((name) => `\`${name}\``).join(", ")}.`,
        `And these, which a published plugin has: ${Object.entries(PUBLISHED).map(([id, classes]) => `${classes.map((name) => `\`${name}\``).join(", ")} (\`${id}\`)`).join("; ")}.`
            + ` ${Object.entries(PUBLISHED_SERVICES).map(([service, plugin]) => `\`${service}\` is \`${plugin}\` itself`).join("; ")}. Their methods aren't compared.`,
        `Not counted either: ${[...PLAIN_VALUES].sort().map((name) => `\`${name}\``).join(", ")} (here the value is the number itself) and ${[...WINDOW_SETTINGS].map((name) => `\`${name}\``).join(", ")} (a setting of RuneLite's own window).`,
        ...gaps("class", 50),
        "## Missing methods",
        "",
        "Only on types we have. A missing class above stands for all of its methods.",
        ...gaps("method", 80),
        "## Events we have",
        ...table(["Event", "Plugins", "Status"], present.map((rank) => [`\`${rank.name}\``, String(rank.plugins),
            verified[keyOf(rank)] ? `Verified: \`${verified[keyOf(rank)]}\`` : "Present"])),
        "## Plugins to port or merge",
        "",
        "Closest to ready first.",
        ...table(["Plugin", "Plan", "Installs", "Missing", "What"], progress.map(({ target, total, missing, files }) => [
            target.name, target.verdict === "merge" ? target.reason! : "Port", installs(target.installs),
            files ? `${missing.length} of ${total}` : "No Java source",
            missing.length > 6 ? `${missing.slice(0, 6).join(", ")} and ${missing.length - 6} more` : missing.join(", ")])),
        "## Plugins that don't count",
        ...table(["Plugin", "Installs", "Why"], targets.plugins.filter((target) => !wanted.includes(target))
            .map((target) => [target.name, installs(target.installs), target.reason ?? ""])),
    ].join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

export function currentReport(): string {
    const verified = readJson<Verified>("runelite-verified.json");
    for (const [name, test] of Object.entries(verified)) {
        if (!existsSync(join(root, test))) throw new Error(`scripts/data/runelite-verified.json: ${name} names a missing test, ${test}`);
    }
    return report(readJson<Targets>("runelite-targets.json"), readJson<UsageData>("runelite-usage.json"), readOurApi(), verified);
}

async function main(argument: string | undefined): Promise<void> {
    if (argument === "collect") await collect();
    if (argument && !["collect", "--check"].includes(argument)) throw new Error(`unknown argument ${argument}`);
    const text = currentReport();
    if (argument === "--check") {
        if (!existsSync(output) || readFileSync(output, "utf8") !== text)
            throw new Error("docs/runelite-api-coverage.md is out of date. Run client/node_modules/.bin/tsx scripts/runelite-api-coverage.ts");
        return console.log("runelite-api-coverage: up to date");
    }
    writeFileSync(output, text);
    console.log(`runelite-api-coverage: wrote ${output}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main(process.argv[2]).catch((error: Error) => {
        console.error(`runelite-api-coverage: ${error.message}`);
        process.exit(1);
    });
}
