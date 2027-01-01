// Generates client/runelite/api/gameval/*.ts from RuneLite's Java gameval constants, at the tag
// scripts/data/runelite-targets.json names.
//
//   client/node_modules/.bin/tsx scripts/gen-gameval.ts            writes the files (network)
//
// Every constant is an export of its own, so a bundle keeps only those it uses. A class inside one
// (`InterfaceID.Bankmain`) is an object, which a bundle may keep whole, or a module when it's large.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { archive, javaFiles } from "./runelite-api-coverage";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = "runelite-api/src/main/java/net/runelite/api/gameval/";
const OWN_MODULE = 1000;

// ObjectID extends ObjectID1, so its constants live across two source files.
const FILES: Record<string, string[]> = Object.fromEntries([
    "ItemID", "VarbitID", "InterfaceID", "NpcID", "ObjectID", "AnimationID", "SpotanimID", "VarPlayerID", "VarClientID",
    "SpriteID", "InventoryID", "DBTableID",
].map((name) => [name, name === "ObjectID" ? ["ObjectID", "ObjectID1"] : [name]]));

/** A constant's value as Java writes it, or the constants of a class. */
export type Constants = Map<string, string | Constants>;

/** The constants of the class a Java file holds. The first of a name wins. */
export function readConstants(source: string, into: Constants = new Map()): Constants {
    const open: Constants[] = [];
    for (const line of source.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "").split("\n").map((line) => line.trim())) {
        const nested = /^(?:public )?(?:static )?(?:final )?class (\w+)(?: extends \w+)?$/.exec(line);
        const constant = /^public static final int (\w+) = (\w+|-\d+);$/.exec(line);
        const constants = open[open.length - 1];
        if (nested) {
            const inner: Constants = constants ? new Map() : into;
            constants?.set(nested[1], inner);
            open.push(inner);
        } else if (constant) {
            // A name for another of the class's constants has its value.
            const value = /^[-\d]/.test(constant[2]) ? constant[2] : constants.get(constant[2]);
            if (typeof value !== "string" || Number(value.replaceAll("_", "")) > 0x7fffffff) throw new Error(`gen-gameval: ${line}`);
            if (!constants.has(constant[1])) constants.set(constant[1], value);
        } else if (line === "}") open.pop();
        else if (line && !/^(\{|(package|import) [\w.]+;|@\w+(\(.*\))?)$/.test(line)) throw new Error(`gen-gameval: can't read "${line}"`);
    }
    if (open.length) throw new Error("gen-gameval: a class doesn't end");
    return into;
}

/** The file's copyright notice, which its licence asks to keep. */
const notice = (source: string): string => /^\/\*(?:(?!\*\/)[\s\S])*Copyright[\s\S]*?\*\/\n/.exec(source)?.[0] ?? "";

const members = (constants: Constants, indent: string): string => [...constants].map(([name, value]) =>
    `${indent}${name}: ${typeof value === "string" ? value : `{\n${members(value, indent + "    ")}${indent}}`},\n`).join("");

const idCount = (constants: Constants): number => [...constants.values()].reduce((sum, value) => sum + (typeof value === "string" ? 1 : idCount(value)), 0);

/** The modules for a class: its own, and one for each large class in it. */
export function modules(name: string, constants: Constants, header: string): Map<string, string> {
    const files = new Map<string, string>();
    const lines = [...constants].map(([key, value]) => {
        if (typeof value === "string") return `export const ${key} = ${value};\n`;
        if (idCount(value) < OWN_MODULE) return `export const ${key} = {\n${members(value, "    ")}} as const;\n`;
        for (const [file, text] of modules(`${name}.${key}`, value, header)) files.set(file, text);
        return `export * as ${key} from "./${name}.${key}";\n`;
    });
    return files.set(name, `${header}\n${lines.join("")}`);
}

async function generate(): Promise<void> {
    const { runeliteTag } = JSON.parse(readFileSync(join(root, "scripts", "data", "runelite-targets.json"), "utf8")) as { runeliteTag: string };
    const runelite = javaFiles(await archive("runelite/runelite", `refs/tags/${runeliteTag}`));
    const outputDir = join(root, "client", "runelite", "api", "gameval");
    mkdirSync(outputDir, { recursive: true });
    for (const [name, sources] of Object.entries(FILES)) {
        const constants: Constants = new Map();
        for (const source of sources) readConstants(runelite.get(`${SOURCE}${source}.java`)!, constants);
        const header = `// Generated from RuneLite gameval ${sources.join(", ")}.java (${runeliteTag}). Do not edit.\n` +
            "// Regenerate with: client/node_modules/.bin/tsx scripts/gen-gameval.ts\n" + notice(runelite.get(`${SOURCE}${name}.java`)!);
        for (const [file, text] of modules(name, constants, header)) {
            writeFileSync(join(outputDir, `${file}.ts`), text);
            console.log(`gen-gameval: ${file}.ts, ${text.split("\n").length} lines`);
        }
    }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void generate();
