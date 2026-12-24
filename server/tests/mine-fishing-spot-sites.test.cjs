// Run: node --test tests/mine-fishing-spot-sites.test.cjs
// The script that adds recorded fishing spot sites (scripts/mine-fishing-spot-sites.mjs), on made-up transcripts.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const script = import("../scripts/mine-fishing-spot-sites.mjs");
const npc = (index, id, [x, y]) => `npc=(index=${index}, id=0_1_1_spot (${id}), coord=(${x}, ${y}, 0))`;
const add = (index, id, tile) => `        [add] ${npc(index, id, tile)}, spawnangle=south`;
const del = (index, id, tile) => `        [del] ${npc(index, id, tile)}`;
const jump = (index, id, tile, [x, y], event = "telejump") => `        [${event}] ${npc(index, id, tile)}, newcoord=(${x}, ${y}, 0)`;

/** ticks: [[recording, tick, ...lines]] */
async function read(ticks, ids = [7]) {
  const { createReader } = await script;
  const reader = createReader(new Set(ids));
  for (const [recording, tick, ...lines] of ticks) {
    reader.line(`transcripts/235/${recording}.txt:[${tick}]`);
    for (const line of lines) reader.line(`transcripts/235/${recording}.txt:${line}`);
  }
  return reader.end();
}

const A = [100, 100], B = [101, 100], C = [102, 100], FAR = [300, 100];

test("a jump on film, and the same spot on another tile later, make a site", async () => {
  const { mergeSites } = await script;
  const looks = await read([
    ["01000", 5, add(1, 7, A), add(2, 7, B), add(3, 9, C)],
    ["01000", 105, jump(1, 7, A, C)],
    ["01000", 405, jump(1, 7, C, A)],
    ["01000", 500, del(1, 7, A), del(2, 7, B)],
    ["01000", 900, add(2, 7, C)],
  ]);
  const { sites, added, undecided } = mergeSites([], looks);
  assert.equal(undecided.length, 0);
  assert.deepEqual(sites, added);
  assert.deepEqual(sites, [{
    id: 7, name: "0_1_1_spot", plane: 0, spots: 2, tiles: [A, B, C], jumps: 2, moved: 1,
    gap: { min: 300, max: 300, median: 300, n: 1 }, recordings: [1000],
  }]);
});

// RSProx writes one or the other by the packet's jump flag: rsprox 1437 (revision 224) has Jatizso's as [teleport], first at tick 8131.
test("a [teleport] is a jump as much as a [telejump]: its spot doesn't seem to stand still", async () => {
  const { mergeSites } = await script;
  for (const event of ["telejump", "teleport"]) {
    const looks = await read([
      ["01437", 7000, add(1, 7, A), add(2, 7, B)],
      ["01437", 8131, jump(1, 7, A, C, event)],
      ["01437", 8400, del(1, 7, C), del(2, 7, B)],
    ]);
    const [site] = mergeSites([], looks).sites;
    assert.deepEqual([site.tiles, site.jumps, site.still], [[A, B, C], 1, undefined], event);
  }
});

test("absolute Windows paths: the drive's colon isn't the end of the file's name", async () => {
  const { createReader, describePlace } = await script;
  for (const root of ["C:\\rsprox_transcripts\\224\\", "C:/rsprox_transcripts/224/", "/srv/rsprox_transcripts/224/", ""]) {
    const reader = createReader(new Set([7]));
    // Two recordings whose spots have the same indexes.
    for (const [file, tick, tile] of [["01437", 8131, A], ["01438", 12, B]]) {
      for (const line of [`[${tick}]`, add(1, 7, tile), add(2, 7, C), `[${tick + 50}]`, del(1, 7, tile)]) reader.line(`${root}${file}.txt:${line}`);
    }
    const looks = reader.end();
    assert.deepEqual(looks.map(({ recording, index, tile, from, to }) => [recording, index, tile, from, to]), [
      ["01437", 1, A, 8131, 8181], ["01437", 2, C, 8131, 8181], ["01438", 1, B, 12, 62], ["01438", 2, C, 12, 62],
    ], root);
    const { spots, jumps, moved, recordings } = describePlace(looks);
    assert.deepEqual({ spots, jumps, moved, recordings }, { spots: 2, jumps: 0, moved: 0, recordings: [1437, 1438] }, root);
  }
});

test("the rg command at the top of the script keeps every line the reader needs, with either line ending", async () => {
  const { createReader, describePlace } = await script;
  const source = fs.readFileSync(path.join(__dirname, "../scripts/mine-fishing-spot-sites.mjs"), "utf8");
  const filter = new RegExp(/^\/\/ +rg .*"(\^.*)" <transcripts>\r?$/m.exec(source)[1]);
  const transcript = [
    "[8101]", "    [rebuild_normal_v2] zonex=300, zonez=440", "    [message_game] type=game_message, message='Welcome'",
    add(1, 7, A), add(2, 7, B),
    "[8131]", jump(1, 7, A, C, "teleport"), "    [server_tick_end]",
    "[8468]", jump(1, 7, C, A),
    "[8500]", del(1, 7, A), del(2, 7, B),
  ];
  for (const end of ["", "\r"]) {
    const kept = transcript.map((line) => line + end).filter((line) => filter.test(line));
    assert.equal(kept.length, transcript.length - 2, "all but the message and the tick's end");
    const reader = createReader(new Set([7]));
    for (const line of kept) reader.line(`01437.txt:${line}`);
    const { spots, jumps, watched, gap } = describePlace(reader.end());
    assert.deepEqual({ spots, jumps, watched, gap }, { spots: 2, jumps: 2, watched: 399, gap: { min: 337, max: 337, median: 337, n: 1 } }, JSON.stringify(end));
  }
});

test("rsprox.com's lines carry their own ticks, and its recordings keep their long ids", async () => {
  const { createReader, mergeSites } = await script;
  const reader = createReader(new Set([7]));
  reader.line(`2accb152.txt:t0${add(1, 7, A)}`);
  reader.line("2accb152.txt:t21    [server_tick_end]");
  reader.line(`2accb152.txt:t21${jump(1, 7, A, B)}`);
  const looks = reader.end();
  assert.deepEqual(looks.map(({ tile, from, to, jumped }) => ({ tile, from, to, jumped })),
    [{ tile: A, from: 0, to: 21, jumped: false }, { tile: B, from: 21, to: 21, jumped: true }]);
  assert.deepEqual(mergeSites([], looks).sites[0].recordings, ["2accb152"]);
});

test("more tiles than spots make a site; one tile a spot does only when it was watched past the longest timer", async () => {
  const { mergeSites } = await script;
  // Two recordings of one spot, each time on another tile.
  const elsewhere = mergeSites([], await read([["1", 5, add(1, 7, A)], ["1", 9, del(1, 7, A)], ["2", 5, add(8, 7, B)], ["2", 9, del(8, 7, B)]]));
  assert.deepEqual(elsewhere.sites.map(({ spots, tiles, jumps, moved }) => ({ spots, tiles, jumps, moved })), [{ spots: 1, tiles: [A, B], jumps: 0, moved: undefined }]);
  const watched = async (ticks) => mergeSites([], await read([["1", 0, add(1, 7, A), add(2, 7, B)], ["1", ticks, del(1, 7, A), del(2, 7, B)]]));
  assert.deepEqual((await watched(530)).sites, []);
  assert.equal((await watched(530)).undecided.length, 1);
  assert.deepEqual((await watched(531)).sites, [{ id: 7, name: "0_1_1_spot", plane: 0, spots: 2, tiles: [A, B], still: true, watched: 531, recordings: [1] }]);
});

test("a row already there keeps its numbers and gains tiles; two rows join when a spot went between them", async () => {
  const { mergeSites } = await script;
  const row = (tiles, extra) => ({ id: 7, name: "0_1_1_spot", plane: 0, spots: 1, tiles, jumps: 4, recordings: [11], ...extra });
  const looks = await read([["1", 0, add(1, 7, A)], ["1", 300, jump(1, 7, A, C)]]);
  const known = row([A, C]);
  assert.equal(mergeSites([known], looks).sites[0], known, "nothing new: the very same row");
  assert.deepEqual(mergeSites([row([A, B])], looks).sites, [row([A, B, C])]);
  const joined = mergeSites([row([A, B], { gap: { min: 1, max: 2, median: 1.5, n: 2 } }), row([C], { jumps: 1, recordings: [12] })], looks);
  assert.deepEqual(joined.sites, [{ ...row([A, B, C]), jumps: 5, gap: { min: 1, max: 2, median: 1.5, n: 2 }, recordings: [11, 12] }]);
  // Without a spot seen going from one to the other, both stay as they are.
  const apart = [row([A, B]), row([C])];
  const still = mergeSites(apart, await read([["1", 0, add(1, 7, A), add(2, 7, C)]]));
  assert.deepEqual([still.sites, still.undecided.length], [apart, 1]);
});

test("instances, other ids and far places are kept apart, and the file's text is one site a line", async () => {
  const { mergeSites, print, spotIds } = await script;
  const looks = await read([
    ["1", 0, "    [rebuild_region_v2] zonex=1", add(1, 7, A)],
    ["1", 9, "    [rebuild_normal_v3] zonex=1", add(1, 7, B), add(2, 7, FAR), add(3, 8, C)],
    ["1", 700, jump(1, 7, B, A)],
  ]);
  assert.deepEqual(looks.map((look) => look.tile), [B, FAR, A], "not the instance's, nor id 8");
  const { sites } = mergeSites([], looks);
  assert.deepEqual(sites.map((site) => [site.tiles, site.still === true]), [[[A, B], false], [[FAR], true]]);
  const text = print("why", sites);
  assert.deepEqual(JSON.parse(text), { $comment: "why", sites });
  assert.equal(text.split("\n").length, sites.length + 6);
  assert.equal(print("why", sites, new Map([[sites[0], '{"as":"it was"}']])).split("\n")[3], '  {"as":"it was"},');
  assert.deepEqual([...spotIds([{ name: "Fishing spot", id: 7 }, { name: "Rod Fishing spot", id: 8 }, { name: "Man", id: 9 }, { name: "Fishing spot", id: 4712 }])],
    [7, 8], "karambwan spots never move by their tool");
});
