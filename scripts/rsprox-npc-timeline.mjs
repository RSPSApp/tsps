#!/usr/bin/env node
// A one-line-per-tick timeline of an NPC fight in an rsprox transcript, for reading attack
// patterns: what the NPC animated, which projectiles and ground graphics followed, what the
// recording player was hit for and where they stood, and which NPCs spawned.
//
//   node scripts/rsprox-npc-timeline.mjs <transcript.txt> --npcs 8030,8031 [--json]
//
// A tick is printed when anything in it involves the given NPCs, a projectile or ground graphic,
// a hit on the recording player, or an NPC spawn. The player's name is never printed.
// Fields: `seq <npcIndex>:<anim>@<npc tile>`, `proj <id> <from>-><to>[@npc|@me] <start>/<end>`,
// `gfx <id>@<tile>`, `hit <splat>:<value>`, `me <tile>`, `add <id>#<index>@<tile>`,
// `walk <id>#<index>-><tile>`, `del #<index>`, `npchit <index>:<splat>:<value>`,
// `spot <npcIndex|me>:<id>`, `sound <id>@<tile>`, `synth <id>/<delay>` (a sound sent to the recording
// player, printed only on ticks that are printed anyway).
import fs from "node:fs";

const args = process.argv.slice(2);
const file = args[0];
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
if (!file || !opt("--npcs")) {
  console.error("usage: rsprox-npc-timeline.mjs <transcript.txt> --npcs ID[,ID] [--json]");
  process.exit(2);
}
const npcIds = new Set(opt("--npcs").split(",").map(Number));
const asJson = args.includes("--json");

const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
let localIndex = null;
for (const line of lines.slice(0, 12)) {
  const m = line.match(/^local player index: (\d+)/);
  if (m) localIndex = Number(m[1]);
}

const npcId = (line) => Number(line.match(/npc=\(index=\d+, (?:id=[a-z0-9_]+ \((\d+)\)|.*?\(id=(\d+)\)|id=(\d+))/)?.slice(1).find(Boolean));
const npcIndex = (line) => Number(line.match(/npc=\(index=(\d+)/)?.[1]);
const playerIndex = (line) => Number(line.match(/player=\(index=(\d+)/)?.[1]);
const coord = (text) => text?.match(/coord=\((\d+), (\d+), (\d+)\)/)?.slice(1, 3).join(",");
const newCoord = (text) => text?.match(/newcoord=\((\d+), (\d+), (\d+)\)/)?.slice(1, 3).join(",");

const ticks = [];
let tick = null;
let actor = null; // { kind: "npc"|"player", index, id, mine }
let proj = null;
const tracked = new Set(); // npc indexes of the given ids
const spawned = new Set(); // npc indexes added during the recording that aren't the given ids

for (const line of lines) {
  const header = line.match(/^\[(\d+)\]\s*$/);
  if (header) {
    tick = { tick: Number(header[1]), events: [], relevant: false };
    ticks.push(tick);
    actor = null;
    continue;
  }
  if (!tick) continue;
  const text = line.trim();

  if (/^\[(add|idle|walk|run|teleport|del|crawl)\] (npc|player)=/.test(text)) {
    proj = null;
    const kind = text.includes("] npc=") ? "npc" : "player";
    const verb = text.match(/^\[(\w+)\]/)[1];
    if (kind === "npc") {
      const index = npcIndex(text);
      const id = npcId(text);
      if (npcIds.has(id)) tracked.add(index);
      actor = { kind, index, id, mine: tracked.has(index), at: newCoord(text) ?? coord(text) };
      if (verb === "add" && !npcIds.has(id)) {
        tick.events.push(`add ${id}#${index}@${coord(text)}`);
        tick.relevant = true;
      } else if (verb === "del" && (actor.mine || spawned.has(index))) {
        tick.events.push(`del #${index}`);
        if (spawned.has(index)) tick.relevant = true;
      }
      if ((verb === "walk" || verb === "run" || verb === "crawl") && spawned.has(index)) {
        tick.events.push(`walk ${id}#${index}->${newCoord(text)}`);
        tick.relevant = true;
      }
      if (verb === "add" && !npcIds.has(id)) spawned.add(index);
    } else {
      const index = playerIndex(text);
      actor = { kind, index, mine: index === localIndex };
      if (actor.mine) {
        const at = newCoord(text) ?? coord(text);
        tick.events.push(`me ${at}`);
      }
    }
    continue;
  }

  if (actor && /^\[sequence\] id=\d+/.test(text)) {
    const anim = text.match(/id=(\d+)/)[1];
    if (actor.kind === "npc" && actor.mine) {
      tick.events.push(`seq ${actor.index}:${anim}@${actor.at}`);
      tick.relevant = true;
    }
    continue;
  }
  if (actor && /^\[spotanim\]/.test(text)) {
    const id = text.match(/id=(\d+)/)?.[1];
    if (actor.kind === "npc" && (actor.mine || spawned.has(actor.index))) tick.events.push(`spot ${actor.index}:${id}`);
    if (actor.kind === "player" && actor.mine) tick.events.push(`spot me:${id}`);
    continue;
  }
  if (actor && /^\[hit\]/.test(text)) {
    const [, splat, value] = text.match(/id=(\d+), value=(\d+)/) ?? [];
    if (actor.kind === "player" && actor.mine) {
      tick.events.push(`hit ${splat}:${value}`);
      tick.relevant = true;
    } else if (actor.kind === "npc" && actor.mine) {
      tick.events.push(`npchit ${actor.index}:${splat}:${value}`);
      tick.relevant = true;
    }
    continue;
  }

  const projHead = text.match(/^\[map_projanim[^\]]*\] id=(\d+), starttime=(\d+), endtime=(\d+)/);
  if (projHead) {
    actor = null;
    proj = { id: projHead[1], start: projHead[2], end: projHead[3] };
    continue;
  }
  if (proj && /^\[source\]/.test(text)) { proj.from = coord(text); continue; }
  if (proj && /^\[target\]/.test(text)) {
    let to = coord(text);
    if (/npc=/.test(text)) to += tracked.has(npcIndex(text)) ? "@dragon" : "@npc";
    else if (/player=/.test(text)) to += playerIndex(text) === localIndex ? "@me" : "@player";
    tick.events.push(`proj ${proj.id} ${proj.from}->${to} ${proj.start}/${proj.end}`);
    tick.relevant = true;
    proj = null;
    continue;
  }
  const anim = text.match(/^\[map_anim\] id=(\d+).*coord=\((\d+), (\d+), \d+\)/);
  if (anim) {
    actor = null;
    tick.events.push(`gfx ${anim[1]}@${anim[2]},${anim[3]}`);
    tick.relevant = true;
    continue;
  }
  const sound = text.match(/^\[sound_area[^\]]*\] id=(\d+).*coord=\((\d+), (\d+), \d+\)/);
  if (sound) {
    actor = null;
    tick.events.push(`sound ${sound[1]}@${sound[2]},${sound[3]}`);
    tick.relevant = true;
    continue;
  }
  const synth = text.match(/^\[synth_sound\] id=(\d+)(?:, delay=(\d+))?/);
  if (synth) {
    actor = null;
    tick.events.push(`synth ${synth[1]}/${synth[2] ?? 0}`);
    continue;
  }
  if (/^\[[a-z_0-9]+\]/.test(text) && !/^\[(face_|headbar|enabled_ops|details|appearance|say|tint)/.test(text)) {
    // A new top-level packet ends the current actor's extended info.
    if (!line.startsWith("            ")) actor = line.startsWith("        ") ? actor : null;
  }
}

const out = ticks.filter((t) => t.relevant && t.events.length);
if (asJson) console.log(JSON.stringify(out.map(({ tick: n, events }) => ({ tick: n, events }))));
else for (const t of out) console.log(`${t.tick}\t${t.events.join(" | ")}`);
