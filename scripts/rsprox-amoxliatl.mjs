#!/usr/bin/env node
// Amoxliatl analyser for rsprox transcripts (R1140, R1147: rev 237; R1695: rev 226).
// Usage: node scripts/rsprox-amoxliatl.mjs <transcript> [--player <name regex>] [--spikes] [--ice]
//   --spikes  every standard attack's spikes (map animation 2942) against the player's tile at the
//             start of the attack tick, the pools and the standing ice blocks: how often each ring
//             (Chebyshev distance) is spiked on free tiles, and how many spikes landed on a pool or block.
//   --ice     every Unstable Ice throw (impact map animation 2935 at delay 90): its blocks as offsets
//             from the player, its shape on the 2-tile grid, and the summary docs/amoxliatl.md cites.
// Pools (loc 54279) are tracked from loc_add until their puff (map animation 2938) or a loc_del.
// The player defaults to the name seen most in player_info; rev 226 names carry a no-break space,
// so --player takes a regex ("Blurite.Rock").
import fs from "node:fs";

const args = process.argv.slice(2);
const file = args.find((arg, i) => !arg.startsWith("--") && args[i - 1] !== "--player");
const want = (flag) => args.includes(flag);
if (!file) {
  console.error("usage: rsprox-amoxliatl.mjs <transcript> [--player <name regex>] [--spikes] [--ice]");
  process.exit(1);
}

const FLOOR_ROWS = [[4517, 1363, 1367], [4516, 1362, 1368], [4515, 1361, 1369], [4514, 1360, 1370], [4513, 1359, 1371],
  [4512, 1359, 1376], [4511, 1359, 1376], [4510, 1359, 1376], [4509, 1359, 1371], [4508, 1360, 1370], [4507, 1361, 1369],
  [4506, 1362, 1368], [4505, 1363, 1367]];
const FLOOR = FLOOR_ROWS.flatMap(([y, min, max]) => Array.from({ length: max - min + 1 }, (_, i) => [min + i, y]));
const k = ([x, y]) => `${x},${y}`;
const cheb = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

const text = fs.readFileSync(file, "utf8");
let who = args.includes("--player") ? args[args.indexOf("--player") + 1] : null;
if (!who) {
  const counts = new Map();
  for (const m of text.matchAll(/\] player=\(index=\d+, name=([^,]+), coord=/g)) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  who = [...counts].sort((a, b) => b[1] - a[1])[0][0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
const playerLine = new RegExp(`\\[(?:idle|walk|run|teleport)\\] player=\\(index=\\d+, name=${who}, coord=\\((\\d+), (\\d+), \\d+\\)\\)(?:, newcoord=\\((\\d+), (\\d+), \\d+\\))?`);
// Rev 237 prints "id=name (id)", rev 226 "Name (id=id)" for NPCs and bare ids for map animations.
const id = (n) => `(?:id=[a-z_0-9]+ \\(${n}\\)|\\(id=${n}\\)|id=${n}[,)])`;
const re = {
  boss: new RegExp(`npc=\\(index=\\d+, [^)]*${id("1368[56]")}[^)]*, coord=\\((\\d+), (\\d+)`),
  blockAdd: new RegExp(`\\[add\\] npc=\\(index=(\\d+), [^)]*${id(13688)}[^)]*, coord=\\((\\d+), (\\d+)`),
  blockDel: new RegExp(`\\[del\\] npc=\\(index=(\\d+), [^)]*${id(13688)}`),
  spike: new RegExp(`\\[map_anim\\] ${id(2942)}.*coord=\\((\\d+), (\\d+)`),
  impact: new RegExp(`\\[map_anim\\] ${id(2935)}.*delay=90, coord=\\((\\d+), (\\d+)`),
  puff: new RegExp(`\\[map_anim\\] ${id(2938)}.*coord=\\((\\d+), (\\d+)`),
  poolAdd: new RegExp(`\\[loc_add_change[a-z_0-9]*\\] ${id(54279)}.*coord=\\((\\d+), (\\d+)`),
  locDel: /\[loc_del[a-z_0-9]*\] .*coord=\((\d+), (\d+)/,
};

// One pass: per tick, the player's tile at its start, the pools and blocks standing then, the
// spikes and the throws sent in it.
const attacks = [];
const throws = [];
const pools = new Set();
const blocks = new Map();
let player = null;
let boss = null;
let tick = -1;
let start = null;
for (const line of text.split(/\r?\n/)) {
  const head = /^\[(\d+)\]/.exec(line);
  if (head) {
    tick = +head[1];
    start = { player, pools: new Set(pools), blocks: new Set(blocks.values()), boss };
    continue;
  }
  let m;
  if ((m = playerLine.exec(line))) player = m[3] ? [+m[3], +m[4]] : [+m[1], +m[2]];
  else if ((m = re.boss.exec(line))) boss = [+m[1], +m[2]];
  else if ((m = re.blockAdd.exec(line))) blocks.set(m[1], k([+m[2], +m[3]]));
  else if ((m = re.blockDel.exec(line))) blocks.delete(m[1]);
  else if ((m = re.poolAdd.exec(line))) pools.add(k([+m[1], +m[2]]));
  else if ((m = re.puff.exec(line)) || (m = re.locDel.exec(line))) pools.delete(k([+m[1], +m[2]]));
  else if ((m = re.spike.exec(line)) && start?.player) {
    if (attacks.at(-1)?.tick !== tick) attacks.push({ tick, ...start, spikes: new Set() });
    attacks.at(-1).spikes.add(k([+m[1], +m[2]]));
  } else if ((m = re.impact.exec(line)) && start?.player) {
    if (throws.at(-1)?.tick !== tick) throws.push({ tick, ...start, tiles: [] });
    throws.at(-1).tiles.push([+m[1], +m[2]]);
  }
}

if (want("--spikes")) {
  const rings = [];
  let onPool = 0, onBlock = 0, blockChances = 0, ownFree = 0, ownSpiked = 0, total = 0;
  for (const a of attacks) {
    total += a.spikes.size;
    for (const s of a.spikes) {
      if (a.pools.has(s)) onPool++;
      if (a.blocks.has(s)) onBlock++;
    }
    for (const b of a.blocks) if (cheb(b.split(",").map(Number), a.player) <= 6) blockChances++;
    for (const tile of FLOOR) {
      if (a.pools.has(k(tile)) || a.blocks.has(k(tile))) continue;
      const ring = cheb(tile, a.player);
      if (ring > 6) continue;
      rings[ring] ??= { free: 0, spiked: 0 };
      rings[ring].free++;
      if (a.spikes.has(k(tile))) rings[ring].spiked++;
    }
    if (!a.pools.has(k(a.player))) {
      ownFree++;
      if (a.spikes.has(k(a.player))) ownSpiked++;
    }
  }
  console.log(`attacks ${attacks.length}, spikes ${total}`);
  console.log(`player's own tile spiked when free: ${ownSpiked} of ${ownFree}`);
  console.log(`spikes on a pool: ${onPool}; on a standing block: ${onBlock} (block tiles within 6 of an attack: ${blockChances})`);
  console.log("free tiles spiked by ring:", rings.map((r, i) => `${i}: ${(r.spiked / r.free).toFixed(2)} (${r.spiked}/${r.free})`).join(", "));
}

if (want("--ice")) {
  const counts = {}, nearest = {};
  let grid = 0, onPool = 0, onPlayer = 0, underBoss = 0;
  for (const t of throws) {
    const offsets = t.tiles.map(([x, y]) => `${x - t.player[0]},${y - t.player[1]}`);
    // Connected on the 2-tile grid: every block reaches the first by steps of 2 straight across.
    const seen = new Set([k(t.tiles[0])]);
    for (let grew = true; grew;) {
      grew = false;
      for (const tile of t.tiles) {
        if (seen.has(k(tile))) continue;
        if ([...seen].some((s) => { const [x, y] = s.split(",").map(Number); return (Math.abs(x - tile[0]) === 2 && y === tile[1]) || (Math.abs(y - tile[1]) === 2 && x === tile[0]); })) {
          seen.add(k(tile));
          grew = true;
        }
      }
    }
    if (seen.size === t.tiles.length) grid++;
    counts[t.tiles.length] = (counts[t.tiles.length] ?? 0) + 1;
    const near = Math.min(...t.tiles.map((tile) => cheb(tile, t.player)));
    nearest[near] = (nearest[near] ?? 0) + 1;
    for (const tile of t.tiles) {
      if (t.pools.has(k(tile))) onPool++;
      if (k(tile) === k(t.player)) onPlayer++;
      if (t.boss && tile[0] >= t.boss[0] && tile[0] < t.boss[0] + 3 && tile[1] >= t.boss[1] && tile[1] < t.boss[1] + 3) underBoss++;
    }
    console.log(`${t.tick} player ${k(t.player)} blocks ${t.tiles.length} offsets [${offsets.join(" ")}]`);
  }
  console.log(`throws ${throws.length}; connected on the 2-tile grid ${grid}; blocks per throw ${JSON.stringify(counts)}; nearest block to the player ${JSON.stringify(nearest)}`);
  console.log(`blocks on a pool ${onPool}, on the player ${onPlayer}, under her ${underBoss}`);
}
