#!/usr/bin/env node
// For each NPC attack in an rsprox-npc-timeline.mjs output, what landed on the recording player:
// groups attacks by (animation, projectile) and lists the hits and player spotanims on the tick the
// projectile lands (start tick + floor(end cycle / 30), as recorded), plus graphics on that tick, with the
// distribution of hit delays and damage.
//
//   node scripts/rsprox-npc-timeline.mjs rec.txt --npcs 8031 > tl.txt
//   node scripts/rsprox-attack-outcomes.mjs tl.txt
import fs from "node:fs";

const rows = fs.readFileSync(process.argv[2], "utf8").trim().split("\n").map((line) => {
  const [tick, events] = line.split("\t");
  return { tick: Number(tick), events: events.split(" | ") };
});
const byTick = new Map(rows.map((row) => [row.tick, row]));
const groups = {};
for (const row of rows) {
  const me = (row.events.find((e) => e.startsWith("me ")) ?? "").slice(3);
  const seqs = row.events.filter((e) => e.startsWith("seq ")).map((e) => e.slice(4).split(":"));
  const projs = row.events.filter((e) => e.startsWith("proj ") && !e.includes("@dragon")).map((e) => {
    const [, id, path, timing] = e.split(" ");
    const [from, to] = path.split("->");
    return { id, from, to, end: Number(timing.split("/")[1]) };
  }).filter((p) => p.from !== me);
  // Only unambiguous ticks: one attacking dragon, one kind of projectile.
  const attacks = seqs.filter(([, anim]) => anim === "81" || anim === "80");
  if (attacks.length !== 1) continue;
  const ids = [...new Set(projs.map((p) => p.id))];
  if (ids.length > 1) continue;
  const key = `${attacks[0][1]}:${ids[0] ?? "-"}`;
  const delay = projs.length ? Math.max(1, Math.floor(Math.max(...projs.map((p) => p.end)) / 30)) : 1;
  const land = byTick.get(row.tick + delay);
  const hits = (land?.events ?? []).filter((e) => e.startsWith("hit ")).map((e) => e.slice(4));
  const spots = (land?.events ?? []).filter((e) => e.startsWith("spot me:")).map((e) => e.slice(8));
  const g = (groups[key] ??= { n: 0, delays: {}, splats: {}, spots: {}, values: {} });
  g.n++;
  g.delays[delay] = (g.delays[delay] ?? 0) + 1;
  for (const s of spots) g.spots[s] = (g.spots[s] ?? 0) + 1;
  for (const h of hits) {
    const [splat, value] = h.split(":").map(Number);
    g.splats[splat] = (g.splats[splat] ?? 0) + 1;
    (g.values[splat] ??= []).push(value);
  }
}
for (const [key, g] of Object.entries(groups).sort((a, b) => b[1].n - a[1].n)) {
  const ranges = Object.fromEntries(Object.entries(g.values).map(([s, v]) => [s, `${Math.min(...v)}-${Math.max(...v)}`]));
  console.log(`${key} x${g.n} delays=${JSON.stringify(g.delays)} splats=${JSON.stringify(g.splats)} ranges=${JSON.stringify(ranges)} spots=${JSON.stringify(g.spots)}`);
}
