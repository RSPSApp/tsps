#!/usr/bin/env node
/**
 * Phantom Muspah capture analyser: does the Muspah walk onto its own spikes?
 *
 * Usage: node scripts/rsprox-muspah.mjs <transcript.txt> [--verbose]
 *
 * Reads an rsprox transcript (old `Name (id=N)` or rev 243+ `name (N)` NPC format), tracks every
 * spike loc (muspah_spike_pre 46693, muspah_spike 46695, muspah_spike_follow 46697; sunk by
 * muspah_spike_post 46694, invisible 29733 or loc_del) and the Muspah's 5x5 footprint, and reports
 * for each form how many of its steps took its footprint onto a tile holding a spike, and where
 * muspah_spike_invisible (46698) is placed: under the Muspah or elsewhere.
 */
import fs from "node:fs";
import readline from "node:readline";

const [file, ...flags] = process.argv.slice(2);
if (!file) {
  console.error("usage: node scripts/rsprox-muspah.mjs <transcript.txt> [--verbose]");
  process.exit(1);
}
const verbose = flags.includes("--verbose");

const SPIKE_UP = new Set([46693, 46695, 46696, 46697]);
/** muspah_spike_invisible: a standing spike hidden while the Muspah stands over it. */
const SPIKE_HIDDEN = 46698;
const hidden = { underMuspah: 0, elsewhere: 0 };
const SPIKE_GONE = new Set([46694, 29733]);
const FORMS = { 12077: "ranged", 12078: "melee", 12079: "shielded", 12080: "final", 12082: "teleport" };
const SIZE = 5;

const spikes = new Map(); // "x,y" -> loc id
const muspahs = new Map(); // npc index -> { form, x, y }
const stats = {};
const examples = [];
let tick = 0;
let current = null; // the npc entry whose sub-lines we're reading

const key = (x, y) => `${x},${y}`;
const npcId = (line) => {
  const m = line.match(/\(id=(\d+)\)/) ?? line.match(/id=[a-z_0-9]+ \((\d+)\)/);
  return m ? Number(m[1]) : null;
};
const coords = (line) => [...line.matchAll(/coord=\((\d+), (\d+), (\d+)\)/g)].map((m) => m.slice(1).map(Number));
const footprint = (x, y) => {
  const out = [];
  for (let dx = 0; dx < SIZE; dx++) for (let dy = 0; dy < SIZE; dy++) out.push(key(x + dx, y + dy));
  return out;
};
const bump = (form, field) => {
  stats[form] ??= { steps: 0, ontoSpike: 0, standingOnSpikeTicks: 0, risesUnder: 0 };
  stats[form][field]++;
};

const rl = readline.createInterface({ input: fs.createReadStream(file) });
for await (const line of rl) {
  const tickMatch = line.match(/^\[(\d+)\]/);
  if (tickMatch) {
    // End of the previous tick: does any Muspah stand on a spike?
    for (const m of muspahs.values()) {
      if (footprint(m.x, m.y).some((t) => spikes.has(t))) bump(m.form, "standingOnSpikeTicks");
    }
    tick = Number(tickMatch[1]);
    current = null;
    continue;
  }
  const loc = line.match(/\[loc_add_change[_a-z0-9]*\] id=(?:[a-z_0-9]+ \()?(\d+)\)?, coord=\((\d+), (\d+), (\d+)\)/);
  if (loc) {
    const [id, x, y] = loc.slice(1).map(Number);
    if (id === SPIKE_HIDDEN) {
      const under = [...muspahs.values()].some((m) => footprint(m.x, m.y).includes(key(x, y)));
      hidden[under ? "underMuspah" : "elsewhere"]++;
      if (!under && verbose) console.log("hidden elsewhere", tick, key(x, y), JSON.stringify([...muspahs.values()]));
      spikes.set(key(x, y), id);
    } else if (SPIKE_UP.has(id)) {
      // A spike rising (muspah_spike_pre) on a tile under the Muspah, by its form.
      const over = id === 46693 && !spikes.has(key(x, y)) && [...muspahs.values()].find((m) => footprint(m.x, m.y).includes(key(x, y)));
      if (over) bump(over.form, "risesUnder");
      spikes.set(key(x, y), id);
    }
    else if (SPIKE_GONE.has(id) || spikes.has(key(x, y))) spikes.delete(key(x, y));
    continue;
  }
  const del = line.match(/\[loc_del\] coord=\((\d+), (\d+), (\d+)\), shape=10/);
  if (del) {
    spikes.delete(key(Number(del[1]), Number(del[2])));
    continue;
  }
  const npc = line.match(/^\s+\[(add|idle|walk|run|crawl|teleport|telejump|del)\] npc=\(index=(\d+)/);
  if (npc) {
    const [, kind, indexText] = npc;
    const index = Number(indexText);
    const id = npcId(line);
    const known = muspahs.get(index);
    if (!known && !(id in FORMS)) {
      current = null;
      continue;
    }
    // A new Muspah: the last fight's spikes went with it (their removal isn't sent loc by loc).
    if (kind === "add") spikes.clear();
    const [[x, y], next] = coords(line);
    const m = known ?? { form: FORMS[id] ?? "?", x, y };
    if (!known) muspahs.set(index, m);
    if (kind === "del") {
      muspahs.delete(index);
      current = null;
      continue;
    }
    if (id in FORMS && !known) m.form = FORMS[id];
    if ((kind === "walk" || kind === "run" || kind === "crawl") && next) {
      const before = new Set(footprint(m.x, m.y));
      const entered = footprint(next[0], next[1]).filter((t) => !before.has(t) && spikes.has(t));
      bump(m.form, "steps");
      if (entered.length) {
        bump(m.form, "ontoSpike");
        if (examples.length < 20) examples.push({ tick, form: m.form, from: [m.x, m.y], to: next.slice(0, 2), spikes: entered.map((t) => `${t}:${spikes.get(t)}`) });
      }
      m.x = next[0];
      m.y = next[1];
    } else if ((kind === "teleport" || kind === "telejump") && next) {
      m.x = next[0];
      m.y = next[1];
    } else {
      m.x = x;
      m.y = y;
    }
    current = m;
    continue;
  }
  if (current) {
    const t = line.match(/^\s+\[transformation\] id=(?:[a-z_0-9]+ \()?(\d+)/);
    if (t && Number(t[1]) in FORMS) current.form = FORMS[Number(t[1])];
  }
}

console.log(JSON.stringify({ stats, hiddenSpikePlacements: hidden }, null, 2));
if (verbose || examples.length) for (const e of examples) console.log(JSON.stringify(e));
