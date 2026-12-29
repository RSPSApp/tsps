#!/usr/bin/env node
// Reads an rsprox transcript of post-quest Vardorvis fights (12223) and prints, per fight:
// - every dash: the tick, his hitpoints, the darts, and each dart's crack tiles relative to the
//   player's tile that tick (dx,dy@delay), with his landing offset;
// - every head gaze: what he does in the ticks after it (slash / dash), the prayer lock's tick,
//   and Protect from Missiles' varbit over the projectile's flight;
// - the hitpoints at his first strangle, head and dash.
// - with --check, how Dash.Vardorvis.crackTrail scores against every dart; with --rows, each dart by row.
// Captures: rsprox.net/download/<id> (1156, 3285, 3344), transcribed with rsprox's TranscribeCommand.
// Usage: node scripts/rsprox-vardorvis.mjs ~/.rsprox/binary/rsprox-1156.txt [--cracks] [--check] [--rows]
import fs from "node:fs";
import readline from "node:readline";
import { createRequire } from "node:module";

const file = process.argv[2];
const showCracks = process.argv.includes("--cracks");
if (!file) {
  console.error("usage: rsprox-vardorvis.mjs <transcript.txt> [--cracks]");
  process.exit(1);
}

const ticks = [];
let cur = null;
let section = null;
let firstPlayerSeen = false;
let lastNpc = null;
let localName = null;
const missilesAt = { value: 0 };

function newTick(n) {
  cur = { n, events: [], cracks: [], player: null, boss: null, hp: null, missiles: missilesAt.value, clicks: [] };
  ticks.push(cur);
}

const rl = readline.createInterface({ input: fs.createReadStream(file) });
for await (const raw of rl) {
  const tickMatch = /^\[(\d+)\]/.exec(raw);
  if (tickMatch) {
    newTick(Number(tickMatch[1]));
    section = null;
    continue;
  }
  if (!cur) continue;
  const line = raw.trim();
  if (line.startsWith("[player_info")) { section = "player"; firstPlayerSeen = false; continue; }
  if (line.startsWith("[npc_info")) { section = "npc"; continue; }
  if (section === "player") {
    const p = /player=\((?:index=\d+, )?name=([^,]+), coord=\((\d+), (\d+), (\d+)\)\)(?:, newcoord=\((\d+), (\d+), (\d+)\))?/.exec(line);
    if (p && !firstPlayerSeen && /^\[(idle|walk|run|teleport|add)\]/.test(line)) {
      firstPlayerSeen = true;
      localName ??= p[1];
      if (p[1] === localName) cur.player = p[5] ? [Number(p[5]), Number(p[6])] : [Number(p[2]), Number(p[3])];
    }
  }
  if (section === "npc") {
    const npc = /^\[(\w+)\] npc=\(index=\d+, id=([a-z_0-9]+) \((\d+)\), coord=\((\d+), (\d+), \d+\)\)(?:, newcoord=\((\d+), (\d+), \d+\))?/.exec(line);
    if (npc) {
      lastNpc = Number(npc[3]);
      if (lastNpc === 12223) cur.boss = npc[6] ? [Number(npc[6]), Number(npc[7])] : [Number(npc[4]), Number(npc[5])];
      if (npc[1] === "add" && lastNpc === 12226) cur.events.push("head-add");
    }
    if (lastNpc === 12223) {
      if (line.includes("(10340)")) cur.events.push("slash");
      if (line.includes("(10341)")) cur.events.push("dart");
      if (line.includes("(10342)")) cur.events.push("strangle");
      if (line.includes("(10346)")) cur.events.push("death");
    }
  }
  const hp = /id=hpbar_hud_hp \(6099\), old=\d+, new=(\d+)/.exec(line);
  if (hp) cur.hp = Number(hp[1]);
  const miss = /id=prayer_protectfrommissiles \(\d+\), old=\d+, new=(\d+)/.exec(line);
  if (miss) { missilesAt.value = Number(miss[1]); cur.missiles = missilesAt.value; cur.events.push(`missiles=${miss[1]}`); }
  if (line.includes("gazes upon you")) cur.events.push("gaze");
  if (line.includes("can't use protection prayers")) cur.events.push("LOCK");
  if (/if_buttonx\] com=(prayerbook:prayer|orbs:prayerbutton)/.test(line)) cur.clicks.push(line.replace(/.*com=/, "").slice(0, 60));
  const crack = /\[map_anim\] id=vfx_vardorvis_spike_warning_01 \(2510\)(?:, delay=(\d+))?, coord=\((\d+), (\d+), \d+\)/.exec(line);
  // A transcript leaves out a delay of 0: the crack of a dart in place.
  if (crack) cur.cracks.push([Number(crack[2]), Number(crack[3]), Number(crack[1] ?? 0)]);
}

// Carry positions and hitpoints forward.
let player = null, boss = null, hpNow = null;
for (const t of ticks) {
  player = t.player ?? player; boss = t.boss ?? boss; hpNow = t.hp ?? hpNow;
  t.p = player; t.b = boss; t.h = hpNow;
}

// Split into fights: a fight starts at the first tick with his barrier HUD hp and ends at his death.
const idx = new Map(ticks.map((t, i) => [t.n, i]));
let fight = 0, firstOf = {};
const out = [];
for (let i = 0; i < ticks.length; i++) {
  const t = ticks[i];
  if (t.events.includes("death")) { fight++; firstOf = {}; continue; }
  for (const kind of ["strangle", "gaze", "dart"]) {
    if (t.events.includes(kind) && firstOf[kind] == null) {
      firstOf[kind] = t.h;
      out.push(`fight ${fight} first ${kind} at [${t.n}] hp ${t.h}`);
    }
  }
  if (t.events.includes("dart") && !ticks[i - 1]?.events.includes("dart")) {
    const darts = [];
    for (let j = i; ticks[j]?.events.includes("dart"); j++) darts.push(ticks[j]);
    const desc = darts.map((d, n) => {
      const prev = ticks[idx.get(d.n) - 1];
      const p = prev?.p ?? d.p;
      // A dart before the transcript has shown the player's tile.
      if (!p) return "player's tile not seen";
      const rel = d.cracks.map(([x, y, delay]) => `${x - p[0]},${y - p[1]}@${delay}`).join(" ");
      const land = d.b && p ? `${d.b[0] - p[0]},${d.b[1] - p[1]}` : "?";
      const from = prev?.b && p ? `${prev.b[0] - p[0]},${prev.b[1] - p[1]}` : "?";
      return `from ${from} land ${land} moved ${d.p[0] - p[0]},${d.p[1] - p[1]} | ${rel}`;
    });
    out.push(`fight ${fight} DASH [${t.n}] hp ${t.h} darts ${darts.length}${showCracks ? "\n    " + desc.join("\n    ") : ""}`);
  }
  if (t.events.includes("gaze")) {
    const after = [];
    for (let k = -1; k <= 8; k++) {
      const u = ticks[i + k];
      if (!u) continue;
      const ev = u.events.filter((e) => e !== "gaze");
      after.push(`${k >= 0 ? "+" : ""}${k}:${ev.join(",") || "-"}[m${u.missiles}]${u.clicks.length ? "{" + u.clicks.length + "clk}" : ""}`);
    }
    out.push(`fight ${fight} GAZE [${t.n}] hp ${t.h} :: ${after.join("  ")}`);
  }
}
// Per fight: the first hitpoints change (his first hit taken) and what he does at the dash's slot,
// 30 ticks in (the slot falls 30 or 31 ticks after the first hit; a strangle can push it 5 on).
const summary = [];
let start = null, startHp = null, lastHp = null;
for (let i = 0; i < ticks.length; i++) {
  const t = ticks[i];
  if (t.hp != null && start == null && lastHp != null && t.hp < lastHp) { start = i; startHp = lastHp; }
  if (t.hp != null) lastHp = t.hp;
  if (t.events.includes("death")) {
    if (start != null) {
      const len = i - start;
      const slot = [];
      for (let k = 29; k <= 37 && start + k < i; k++) {
        const u = ticks[start + k];
        const ev = u.events.filter((e) => ["dart", "slash", "strangle"].includes(e));
        if (ev.length) slot.push(`+${k}:${ev.join(",")}@${u.h}`);
      }
      const darts = [];
      for (let k = start; k < i; k++) if (ticks[k].events.includes("dart")) darts.push(`+${k - start}@${ticks[k].h}`);
      summary.push(`kill from ${startHp}: ${len} ticks; slot 29-37 ${slot.join(" ") || "(over)"}; darts ${darts.join(" ") || "none"}`);
    }
    start = null; lastHp = null;
  }
}
console.log(out.join("\n"));
console.log("\n== per kill");
console.log(summary.join("\n"));

// --check: score Dash.Vardorvis.crackTrail (the plugin's own rule) against every dart whose
// player stood still that tick. Tiles off the arena floor aren't sent, so a dart whose cracks are
// all predicted but some are missing is counted as "edge".
if (process.argv.includes("--check")) {
  const { sideOf, crackTrail, inPlaceCracks } = createRequire(import.meta.url)("../server/plugins/bosses/vardorvis/Dash.Vardorvis.js");
  const tally = { exact: 0, edge: 0, other: 0 };
  // The spots the fight puts him on (data dash.sides: beside the player, west/east/north/south);
  // darts from or to any other spot (he started far off or on a corner) can't come up there.
  const sides = new Set(JSON.parse(fs.readFileSync(new URL("../server/plugins/bosses/data/vardorvis.json", import.meta.url))).dash.sides.flat().map(String));
  const reachable = { exact: 0, edge: 0, other: 0 };
  const misses = [];
  for (let i = 1; i < ticks.length; i++) {
    const d = ticks[i];
    if (!d.events.includes("dart")) continue;
    const prev = ticks[i - 1];
    const p = prev.p;
    if (!p || !d.b || !prev.b || d.p[0] !== p[0] || d.p[1] !== p[1]) continue;
    const first = !prev.events.includes("dart");
    const start = [prev.b[0] - p[0], prev.b[1] - p[1]];
    const land = [d.b[0] - p[0], d.b[1] - p[1]];
    // A later dart does not crack a tile an earlier dart of the same dash cracked.
    const cracked = new Set();
    for (let k = i - 1; k >= 0 && ticks[k].events.includes("dart"); k--) for (const [x, y] of ticks[k].cracks) cracked.add(`${x},${y}`);
    const inPlace = sideOf(start) !== "O" && sideOf(start) === sideOf(land);
    const trail = inPlace ? inPlaceCracks(land, first ? 0 : 1) : crackTrail(start, land);
    const want = trail.filter(([x, y]) => !cracked.has(`${x + p[0]},${y + p[1]}`)).map(([x, y, delay]) => `${x},${y}@${delay}`);
    const got = d.cracks.map(([x, y, delay]) => `${x - p[0]},${y - p[1]}@${delay}`);
    const subset = (got.length > 0 || (inPlace && want.length === 0)) && got.every((c) => want.includes(c));
    const kind = subset && got.length === want.length ? "exact" : subset ? "edge" : "other";
    tally[kind]++;
    const ours = sides.has(String(start)) && sides.has(String(land));
    if (ours) reachable[kind]++;
    if (kind !== "exact") misses.push(`[${d.n}] ${kind}${ours ? "" : " (spot not ours)"} ${first ? "first" : "later"} start ${start} land ${land}: want ${want.join(" ")} | got ${got.join(" ") || "none"}`);
  }
  console.log(`\n== crackTrail: ${tally.exact} exact, ${tally.edge} edge, ${tally.other} other; from and to the fight's own spots: ${reachable.exact} exact, ${reachable.edge} edge, ${reachable.other} other`);
  console.log(misses.join("\n"));
}

// --rows: each still-player dart along his travel's major axis: the start and landing footprints
// (south-west tiles, player at 0,0) and each crack as k (rows from the start's back edge) : lateral
// coordinate @ delay.
if (process.argv.includes("--rows")) {
  for (let i = 1; i < ticks.length; i++) {
    const d = ticks[i];
    if (!d.events.includes("dart")) continue;
    const prev = ticks[i - 1];
    const p = prev.p;
    if (!p || !d.b || !prev.b || d.p[0] !== p[0] || d.p[1] !== p[1]) continue;
    const s = [prev.b[0] - p[0], prev.b[1] - p[1]];
    const l = [d.b[0] - p[0], d.b[1] - p[1]];
    const vertical = Math.abs(l[1] - s[1]) >= Math.abs(l[0] - s[0]);
    const a = vertical ? 1 : 0, b = 1 - a;
    const dir = Math.sign(l[a] - s[a]) || 1;
    const back = dir > 0 ? s[a] : s[a] + 1;
    const cracks = d.cracks.map(([x, y, delay]) => {
      const c = [x - p[0], y - p[1]];
      return { k: (c[a] - back) * dir, lat: c[b], delay };
    }).sort((m, n) => m.k - n.k);
    const first = !prev.events.includes("dart");
    console.log(`[${d.n}] ${first ? "F" : "L"} ${vertical ? "V" : "H"}${dir > 0 ? "+" : "-"} start ${s} land ${l} | ${cracks.map((c) => `${c.k}:${c.lat}@${c.delay}`).join(" ")}`);
  }
}
