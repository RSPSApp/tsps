#!/usr/bin/env node
/**
 * Phantom Muspah capture analyser: do the Muspah and the recording player cross its spikes?
 *
 * Usage: node scripts/rsprox-muspah.mjs <transcript.txt> [--verbose]
 *
 * Reads an rsprox transcript (old `Name (id=N)` or rev 243+ `name (N)` NPC format), tracks every
 * spike loc (muspah_spike_pre 46693, muspah_spike 46695, muspah_spike_follow 46697; sunk by
 * muspah_spike_post 46694, invisible 29733 or loc_del) and the Muspah's 5x5 footprint, and reports
 * for each form how many of its steps took its footprint onto a tile holding a spike, and where
 * muspah_spike_invisible (46698) is placed: under the Muspah or elsewhere. It also counts the
 * recording player's walks and runs in a fight that end on a spike or pass one in a run's middle.
 * coverTicks: ticks from the Muspah walking or jumping onto a standing spike to 46698, from it
 * leaving to 46695 again, and from a spike standing up under it to 46698.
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
/** The recording player's moves during a fight that pass over or land on a standing spike. */
const playerMoves = { walk: 0, run: 0, walkOnto: 0, runOver: 0, runOnto: 0 };
const playerExamples = [];
let localPlayer = null;
let lastMove = null; // the Muspah's last movement line kind, for the cover timing's breakdown
/**
 * Cover timing, from each tick's last loc on a spike tile and the Muspah's footprint at the tick's
 * end: ticks from it covering a standing spike to 46698, from it leaving to 46695, and from a spike
 * first standing under it to 46698.
 */
const timing = { cover: {}, uncover: {}, standUnder: {} };
const tileState = new Map(); // "x,y" -> { under, underSince, leftAt, stoodAt, hidden }
const tally = (kind, delta) => (timing[kind][delta] = (timing[kind][delta] ?? 0) + 1);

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
    const covered = new Set([...muspahs.values()].flatMap((m) => footprint(m.x, m.y)));
    for (const [t, id] of spikes) {
      const st = tileState.get(t) ?? { under: false, hidden: false };
      tileState.set(t, st);
      const under = covered.has(t);
      const hiddenNow = id === SPIKE_HIDDEN;
      if (id === 46695 && st.lastId !== 46695 && st.lastId !== SPIKE_HIDDEN && under) st.stoodAt = tick;
      if (under && !st.under) { st.underSince = tick; st.leftAt = null; }
      if (!under && st.under) { st.leftAt = tick; st.leftBy = lastMove; }
      if (under && !st.under) st.cameBy = lastMove;
      if (hiddenNow && !st.hidden) {
        if (st.stoodAt != null && st.stoodAt >= (st.underSince ?? Infinity)) tally("standUnder", tick - st.stoodAt);
        else if (st.underSince != null && under) tally("cover", `${st.cameBy}+${tick - st.underSince}`);
        st.stoodAt = null;
      }
      if (!hiddenNow && st.hidden && st.leftAt != null) {
        tally("uncover", `${st.leftBy}+${tick - st.leftAt}`);
        if (verbose && timing.uncover[`${st.leftBy}+${tick - st.leftAt}`] <= 2) console.log("uncover", t, st.leftBy, st.leftAt, tick);
      }
      st.under = under;
      st.hidden = hiddenNow;
      st.lastId = id;
    }
    for (const t of tileState.keys()) if (!spikes.has(t)) tileState.delete(t);
    tick = Number(tickMatch[1]);
    current = null;
    continue;
  }
  const local = line.match(/^local player index: (\d+)/);
  if (local) localPlayer = Number(local[1]);
  const player = line.match(/^\s+\[(walk|run)\] player=\(index=(\d+)[^)]*coord=\((\d+), (\d+), \d+\)\), newcoord=\((\d+), (\d+), \d+\)/);
  if (player && Number(player[2]) === localPlayer && muspahs.size > 0) {
    const [, kind, , x0, y0, x1, y1] = player.map((v, i) => (i > 1 ? Number(v) : v));
    const dx = x1 - x0;
    const dy = y1 - y0;
    // The tile a run passes over: the midpoint, or either corner of an L (2,1) run.
    const middles = kind === "run"
      ? Math.abs(dx) === 2 && Math.abs(dy) === 2 || Math.abs(dx) + Math.abs(dy) === 2
        ? [key(x0 + Math.sign(dx), y0 + Math.sign(dy))]
        : [key(x0 + Math.sign(dx), y0 + (Math.abs(dy) === 2 ? Math.sign(dy) : 0)), key(x0 + (Math.abs(dx) === 2 ? Math.sign(dx) : 0), y0 + Math.sign(dy))]
      : [];
    const over = middles.filter((t) => spikes.has(t));
    const onto = spikes.has(key(x1, y1));
    playerMoves[kind]++;
    if (kind === "walk" && onto) playerMoves.walkOnto++;
    if (kind === "run" && onto) playerMoves.runOnto++;
    // An L run counts only when both possible middles hold a spike.
    const runOver = kind === "run" && over.length > 0 && over.length === middles.length;
    if (runOver) playerMoves.runOver++;
    if ((runOver || onto) && playerExamples.length < 40)
      playerExamples.push({ tick, kind, from: [x0, y0], to: [x1, y1], over: over.map((t) => `${t}:${spikes.get(t)}`), onto: onto ? spikes.get(key(x1, y1)) : null });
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
    lastMove = kind;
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

console.log(JSON.stringify({ stats, hiddenSpikePlacements: hidden, playerMoves, coverTicks: timing }, null, 2));
if (verbose) for (const e of playerExamples) console.log("player", JSON.stringify(e));
if (verbose || examples.length) for (const e of examples) console.log(JSON.stringify(e));
