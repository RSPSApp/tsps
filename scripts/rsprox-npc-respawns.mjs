#!/usr/bin/env node
// Writes server/data/definitions/npc-captured-respawns.json: the ticks from a killed NPC's removal
// to its return, measured in rsprox transcripts (docs/npc-respawns.md).
//
//   node scripts/rsprox-npc-respawns.mjs <folder with <revision>/<recording>.txt> [--workers 3] [--league] [--out FILE]
//
// A return counts when the recording shows the NPC's death animation, its removal at most 12 ticks
// later, and the same NPC under the same index added again with `jump=true`, which is a spawn in
// view rather than an NPC walked up to. An NPC gets a row when one wait has 5 returns in 2
// recordings and makes up 80% of all its returns. Only main-game worlds count: leagues, Deadman,
// tournament, beta and other special worlds are left out by their world flags. --league measures
// league worlds instead, to compare; give it an --out of its own.
// Two runs over the same transcripts write the same file.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const DEFINITIONS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "server", "data", "definitions");
// World flags (RuneLite's WorldType); bit 28 has no name there and is left out with the rest.
const BETA = 1 << 16, TOURNAMENT = 1 << 26, FRESH_START = 1 << 27, UNNAMED = 1 << 28, DEADMAN = 1 << 29, SEASONAL = 1 << 30;
const SPECIAL = BETA | TOURNAMENT | FRESH_START | UNNAMED | DEADMAN | SEASONAL;
const MIN_RETURNS = 5, MIN_RECORDINGS = 2, MIN_SHARE = 0.8, MAX_DEATH_TICKS = 12;

const NPC = /^\s*\[(\w+)\] npc=\(index=(\d+), (?:id=)?([^,(]+?) ?\((\d+)\)/;
const SEQUENCE = /\[sequence\].*?id=([^\s,(]+)(?: \((\d+)\))?/;

/** The lines of a file, read in pieces: some transcripts are longer than a string may be. */
function* linesOf(file) {
  const handle = fs.openSync(file, "r");
  const buffer = Buffer.allocUnsafe(1 << 22);
  let rest = "";
  try {
    for (let read; (read = fs.readSync(handle, buffer, 0, buffer.length, null)) > 0;) {
      const lines = (rest + buffer.toString("latin1", 0, read)).split("\n");
      rest = lines.pop();
      yield* lines;
    }
    if (rest) yield rest;
  } finally {
    fs.closeSync(handle);
  }
}

/** Every return in one recording: [npc id, name, wait, tick of the return]. */
function returnsIn(file, league, deathAnimations) {
  const found = [], removed = new Map(), dying = new Map();
  let tick = 0, index = null, header = true;
  for (const line of linesOf(file)) {
    if (header && line.startsWith("world:")) {
      const flags = Number(line.match(/flags: (-?\d+)/)?.[1] ?? 0);
      if (league ? (flags & SPECIAL) !== SEASONAL : (flags & SPECIAL) !== 0) return found;
    }
    if (line[0] === "[") {
      header = false;
      tick = Number(line.slice(1, line.indexOf("]")));
      index = null;
      continue;
    }
    if (line.includes("] npc=(")) {
      const match = line.match(NPC);
      if (!match) continue;
      const id = Number(match[4]);
      index = match[2];
      if (match[1] === "del") {
        const death = dying.get(index);
        dying.delete(index);
        if (death !== undefined && tick - death <= MAX_DEATH_TICKS) removed.set(index, { id, tick });
        else removed.delete(index);
      } else if (match[1] === "add") {
        const last = removed.get(index);
        removed.delete(index);
        dying.delete(index);
        if (last?.id === id && line.includes("jump=true")) found.push([id, match[3], tick - last.tick, tick]);
      }
    } else if (line.includes("] player=(")) {
      index = null;
    } else if (index !== null && line.includes("[sequence]")) {
      const match = line.match(SEQUENCE);
      if (match && (/death|die/i.test(match[1]) || deathAnimations.has(Number(match[2])))) dying.set(index, tick);
    }
  }
  return found;
}

if (!isMainThread) {
  const { league, deaths } = workerData;
  const deathAnimations = new Set(deaths);
  parentPort.on("message", (file) => parentPort.postMessage({ file, found: returnsIn(file, league, deathAnimations) }));
} else {
  const args = process.argv.slice(2);
  const option = (name) => { const at = args.indexOf(name); return at < 0 ? null : args[at + 1]; };
  const root = args[0], league = args.includes("--league");
  if (!root || root.startsWith("--") || (league && !option("--out"))) {
    console.error("usage: rsprox-npc-respawns.mjs <transcripts folder> [--workers N] [--league] [--out FILE] (--league needs --out)");
    process.exit(2);
  }
  const captured = JSON.parse(fs.readFileSync(path.join(DEFINITIONS, "npc-captured-death-ticks.json"), "utf8")).npcs;
  const files = fs.readdirSync(root).filter((name) => /^\d+$/.test(name)).sort((a, b) => a - b)
    .flatMap((revision) => fs.readdirSync(path.join(root, revision)).filter((name) => name.endsWith(".txt"))
      .sort((a, b) => parseInt(a) - parseInt(b)).map((name) => path.join(root, revision, name)));
  const results = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: Number(option("--workers") ?? 3) }, () => new Promise((resolve, reject) => {
    const worker = new Worker(fileURLToPath(import.meta.url), {
      workerData: { league, deaths: Object.values(captured).map((row) => row.seq) },
    });
    const give = () => (next < files.length ? worker.postMessage(files[next++]) : worker.terminate().then(resolve));
    worker.on("error", reject);
    worker.on("message", ({ file, found }) => { results.set(file, found); give(); });
    give();
  })));

  const npcs = new Map();
  for (const file of files) {
    const recording = `${path.basename(path.dirname(file))}/${parseInt(path.basename(file))}`;
    for (const [id, name, wait, tick] of results.get(file)) {
      if (!npcs.has(id)) npcs.set(id, { waits: new Map(), all: 0 });
      const npc = npcs.get(id);
      npc.name = name;
      npc.all++;
      if (!npc.waits.has(wait)) npc.waits.set(wait, { seen: 0, recordings: new Set(), at: `${recording} tick ${tick}` });
      const entry = npc.waits.get(wait);
      entry.seen++;
      entry.recordings.add(recording);
    }
  }
  const rows = [...npcs].sort(([a], [b]) => a - b).flatMap(([id, { name, waits, all }]) => {
    const [ticks, best] = [...waits].sort(([a, x], [b, y]) => y.seen - x.seen || a - b)[0];
    if (best.seen < MIN_RETURNS || best.recordings.size < MIN_RECORDINGS || best.seen < MIN_SHARE * all) return [];
    return [`  "${id}": ${JSON.stringify({ name, ticks, seen: best.seen, of: all, recordings: best.recordings.size, at: best.at })}`];
  });
  const comment = "Generated by scripts/rsprox-npc-respawns.mjs, not hand-edited: ticks from a killed NPC's removal to its return on "
    + `${league ? "league" : "main-game"} worlds in rsprox recordings, current ids. \`seen\`: returns after exactly \`ticks\`, \`of\` all its returns, in \`recordings\` recordings; `
    + "`at`: the first of them (docs/npc-respawns.md). A `respawn` in npc-combat-defs.json wins.";
  fs.writeFileSync(option("--out") ?? path.join(DEFINITIONS, "npc-captured-respawns.json"),
    `{\n "$comment": ${JSON.stringify(comment)},\n "npcs": {\n${rows.join(",\n")}\n }\n}\n`);
  console.log(`${files.length} transcripts, ${npcs.size} NPCs seen returning, ${rows.length} rows`);
}
