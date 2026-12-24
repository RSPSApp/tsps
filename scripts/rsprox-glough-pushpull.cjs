#!/usr/bin/env node
// For each of Glough's phase-3 spells: push/pull/none, the player's distance, and the style of
//   node scripts/rsprox-glough-pushpull.cjs <transcript.txt>   (TranscribeCommandKt output of a Glough fight; local only, it prints the player's name)
// the recent hits on him (by the player's last attack animation before each hit).
const fs = require("fs");
const lines = fs.readFileSync(process.argv[2], "utf8").split(/\r?\n/);
let tick = 0, ent = null, p = null, b = null, lastAtk = null;
const hits = [], spells = [];
const STYLE = { 426: "R", 9471: "M", 11222: "M", 1167: "Mg", 10899: "Mg", 10900: "Mg" };
for (const line of lines) {
  const t = line.match(/^\[(\d+)\]/);
  if (t) { tick = +t[1]; ent = null; continue; }
  const indent = line.search(/\S/);
  const m = indent === 8 && line.match(/\[(\w+)\] (npc|player)=\(index=\d+, (?:id=(\w+) \((\d+)\)|name=[\w ]+), coord=\(([^)]*)\)\)(?:, newcoord=\(([^)]*)\))?/);
  if (m) {
    const c = (m[6] || m[5]).split(",").map(Number);
    if (m[2] === "player") { p = c; ent = "p"; } else if (/glough/.test(m[3])) { b = c; ent = "g"; } else ent = null;
    continue;
  }
  if (!ent || indent <= 8) { ent = null; continue; }
  const s = line.trim();
  const seq = s.match(/^\[sequence\] id=\w+ \((\d+)\)/);
  if (ent === "p" && seq && !["829", "7208", "368", "785", "7212", "7210", "-1"].includes(seq[1])) lastAtk = { tick, anim: seq[1] };
  if (ent === "g" && /^\[hit\]/.test(s) && lastAtk && tick - lastAtk.tick <= 4) hits.push({ tick, v: +s.match(/value=(\d+)/)[1], style: STYLE[lastAtk.anim] ?? lastAtk.anim });
  if (ent === "g" && seq && seq[1] === "7176" && /delay=15/.test(s)) spells.push({ tick, p: p.slice(), b: b.slice(), move: null });
  if (ent === "p" && /^\[exactmove\]/.test(s)) {
    const sp = spells[spells.length - 1];
    if (sp && tick - sp.tick <= 3) { const mv = s.match(/to2=\(([^)]*)\)/)[1].split(",").map(Number); sp.move = mv; }
  }
}
const d = (pp, bb) => Math.max(0, bb[0] - pp[0], pp[0] - (bb[0] + 1), bb[1] - pp[1], pp[1] - (bb[1] + 1));
let prev = 0;
for (const sp of spells) {
  const kind = !sp.move ? "none" : d(sp.move, sp.b) > d(sp.p, sp.b) ? "PUSH" : "pull";
  const since = hits.filter((h) => h.tick > prev && h.tick <= sp.tick);
  const lastDmg = [...hits].reverse().find((h) => h.tick <= sp.tick && h.v > 0);
  console.log(`${sp.tick} ${kind.padEnd(4)} d=${d(sp.p, sp.b)} since-last-spell=[${since.map((h) => h.style + h.v).join(" ")}] lastDamaging=${lastDmg ? lastDmg.style + "@" + lastDmg.tick : "-"}`);
  prev = sp.tick;
}
