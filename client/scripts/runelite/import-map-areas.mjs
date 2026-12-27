// Regenerates render/mapAreas.json from the area list of RuneLite's GPU plugin.
//   node scripts/runelite/import-map-areas.mjs           download and write
//   node scripts/runelite/import-map-areas.mjs --check   download and compare
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const COMMIT = "d19e76bc74cc296e33730395661c8d5125a6a971";
const SOURCE = `https://raw.githubusercontent.com/runelite/runelite/${COMMIT}/runelite-client/src/main/resources/net/runelite/client/plugins/gpu/regions/regions.txt`;
const target = fileURLToPath(new URL("../../render/mapAreas.json", import.meta.url));

/**
 * The commands of RuneLite's Regions.java: `n` starts an area, `m` moves the cursor to a map
 * square, `r`/`R` add one or a rectangle of squares, `c`/`C` add chunks relative to the cursor.
 * Returns each area's chunk rectangles, both ends included, in file order.
 */
export function parseMapAreas(text) {
    const areas = [];
    let cursor = [0, 0, 0, 0];
    text.split(/\r?\n/).forEach((line, index) => {
        const tokens = line.replace(/\/\/.*$/, "").match(/[nmrRcC]|-?\d+|\S/g) ?? [];
        while (tokens.length) {
            const command = tokens.shift();
            const args = [];
            while (tokens.length && /^-?\d+$/.test(tokens[0])) args.push(Number(tokens.shift()));
            const count = { n: 0, m: 2, r: 2, c: 2, R: 4, C: 4 }[command];
            if (args.length !== count) throw new Error(`regions.txt:${index + 1}: unexpected "${line}"`);
            if (command === "n") {
                areas.push([]);
                continue;
            }
            if (command === "m" || command === "r") cursor = [...args, ...args];
            if (command === "R") cursor = args;
            if (command === "m") continue;
            const [x, y] = [cursor[0] * 8, cursor[1] * 8];
            const [x1, y1, x2, y2] = args.length === 2 ? [...args, ...args] : args;
            const rect = command === "c" || command === "C"
                ? [x + x1, y + y1, x + x2, y + y2]
                : [x, y, cursor[2] * 8 + 7, cursor[3] * 8 + 7];
            if (!areas.length || rect[0] > rect[2] || rect[1] > rect[3]) throw new Error(`regions.txt:${index + 1}: bad area "${line}"`);
            areas.at(-1).push(rect);
        }
    });
    return areas;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const response = await fetch(SOURCE);
    if (!response.ok) throw new Error(`${response.status} ${SOURCE}`);
    const areas = parseMapAreas(await response.text());
    const json = `[\n${areas.map((area) => JSON.stringify(area)).join(",\n")}\n]\n`;
    if (!process.argv.includes("--check")) writeFileSync(target, json);
    else if (readFileSync(target, "utf8") !== json) throw new Error("render/mapAreas.json differs from its source: run this script without --check");
    console.log(`${areas.length} areas, ${areas.flat().length} rectangles`);
}
