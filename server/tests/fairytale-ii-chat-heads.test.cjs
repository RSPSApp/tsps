// Run after `yarn build`: node --test tests/fairytale-ii-chat-heads.test.cjs
//
// Fairytale II's chat heads as the public recordings named in fairytale-ii-harness.cjs show them; where two or more have a
// line they agree. Real packets, every plugin, the real transcripts; what is checked is the head the client is sent with
// each line, in the order the recording has them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");
const { h, ATTR, CERTIFICATE, setup, enter, npc, until, id } = require("./fairytale-ii-harness.cjs");

const DEFAULT_HEAD = 589, PLAYER_HEAD = (217 << 16) | 2, NPC_HEAD = (231 << 16) | 2;
before(setup);
after(() => h.teardown());

/** Every line said until the chat is over: [speaker, words, the head sent with it]. */
async function play(f, picks = []) {
  const said = [], queue = [...picks];
  for (let i = 0, idle = 0; i < 400 && idle < 14; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    if (["PLAYER"].includes(line.who) || line.npcId !== undefined) {
      const uid = line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD, head = f.heads[uid];
      assert.ok(f.packets.some(({ packet }) => packet.equals(Buffer.from(encodeWidgetSetAnimation(uid, head)))), "in a packet");
      said.push([line.who, line.text, head]);
    }
    await h.continueLine(f);
  }
  return said;
}

/** [talk, recording and ticks, NPC, place, options, menu picks, the heads of its spoken lines in order]. */
const TALKS = [
  ["Martin's crops", "31ae 8787-8820", "MARTIN_THE_MASTER_GARDENER", "martin", {}, ["Ask about the quest."], [568, 554, 570, 567, 569, 590, 567]],
  ["Martin's offer taken", "31ae 9508-9543", "MARTIN_THE_MASTER_GARDENER", "martin", { stage: 10 }, ["Ask about the quest.", "Yes."], [563, 614, 554, 617, 576, 617, 615, 589]],
  ["the Godfather's leave", "31ae 10031-10095", "FAIRY_GODFATHER_2", "godfather", { stage: 30 },
    ["Where is the Fairy Queen?", "Where could she have been taken to?", "Yes, okay."], [571, 554, 573, 574, 588, 554, 615, 614, 593, 588, 595, 595, 588, 593]],
  ["the co-ordinator on the rings", "31ae 10124-10178, e409 4040-4095, 4db2 13299-13355", "CO_ORDINATOR", "coordinator", { stage: 40 }, ["The fairy rings."], [589, 617, 617, 617, 617, 617, 617, 614]],
  ["Fairy Fixit's toolbox", "31ae 10227-10254, e409 4134-4155, 4db2 13401-13422", "FAIRY_FIXIT", "fixit", { stage: 40 }, ["Why are you carrying that toolbox?"], [614, 554, 614, 588, 570, 570]],
  ["Fairy Nuff's welcome", "e409 4354-4464", "FAIRY_NUFF", "nuff", { stage: 40 }, [],
    [568, 554, 613, 613, 610, 599, 596, 567, 554, 599, 554, 599, 554, 590, 593, 567, 593, 572, 591, 610, 599, 568, 589]],
  ["the secateurs and the recipe", "e409 5348-5431, bd5a 8468-8550", "FAIRY_NUFF", "nuff", { stage: 60, items: ["QUEENS_SECATEURS_2"] }, [],
    [568, 568, 567, 571, 598, 598, 589, 591, 591, 589, 589, 591, 591, 589]],
  ["the recipe again, a Gorak seen", "bd5a 8998-9022, babf 28019-28042", "FAIRY_NUFF", "nuff", { stage: 70, attributes: { [ATTR.planes]: 2 } }, [], [591, 591, 589, 589, 591]],
  ["the Queen awake", "bd5a 9080-9176, babf 28091-28206", "FAIRY_QUEEN_2", "queen", { stage: 80, attributes: { [ATTR.woke]: 1 } }, [],
    [555, 567, 556, 554, 591, 573, 606, 616, 578, 617, 617, 617, 571, 615, 596, 554, 599, 598, 591, 589]],
];
for (const [name, ticks, who, place, options, picks, heads] of TALKS) {
  test(`${name} (${ticks})`, async (t) => {
    const f = enter(t, { place, ...options });
    await h.talk(f, npc(f, who, place));
    const said = await play(f, picks);
    assert.deepEqual(said.map(([, , head]) => head), heads, JSON.stringify(said.map(([speaker, words, head]) => [head, speaker, words.slice(0, 40)]), null, 1));
  });
}

test("the certificate shown to the Fairy chef (31ae 9796-9800)", async (t) => {
  const f = enter(t, { place: "chef", stage: 30, attributes: CERTIFICATE, items: ["NUFFS_CERTIFICATE"] });
  const chef = npc(f, "FAIRY_CHEF", "chef");
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: chef.getIndex(), itemId: id("NUFFS_CERTIFICATE"), slot: 0, widgetId: h.core.Inventory.INTERFACE_ID << 16 }]);
  h.ticks(f, 3);
  assert.deepEqual((await play(f)).map(([, , head]) => head), [554, 590]);
});

test("every row of the table is a line of the talks above: none is unplayed", async (t) => {
  const table = require("../plugins/quests/data/fairytale-ii-chatheads.json"), played = new Set();
  const plain = (words, f) => words.replaceAll(f.player.getDisplayName(), "[player name]");
  for (const [, , who, place, options, picks] of TALKS) {
    const f = enter(t, { place, ...options });
    await h.talk(f, npc(f, who, place));
    for (const [speaker, words] of await play(f, picks)) played.add(`${speaker === "PLAYER" ? "player" : speaker}|${plain(words, f)}`);
  }
  const unplayed = Object.entries(table).flatMap(([speaker, lines]) => Object.keys(lines).map((words) => `${speaker}|${words}`)).filter((line) => !played.has(line));
  // The Queen's thanks are paged by the name (below), and the chef and the certificate's question are the test before this.
  assert.deepEqual(unplayed.map((line) => line.slice(0, 44)).sort(), [
    "Fairy Queen|There is wisdom in what you say.", "Fairy Queen|us in trying times, but please accept", "Fairy chef|Sorry dearie, no, but I have seen a si", "player|Do you know what these strange marks mean?",
  ].map((line) => line.slice(0, 44)).sort().map((line) => unplayed.find((one) => one.startsWith(line))?.slice(0, 44) ?? line));
});

// Live picks the head by the rows a line fills, and breaks the Queen's thanks where the name leaves the fourth row.
for (const [name, rows, second] of [["ab", 2, /^us in trying times/], ["wwwwwwwwwwww", 2, /^forgotten\. I'm afraid you find us in trying times/]]) {
  test(`a player called ${name}: Fairy Nuff's greeting and the Queen's thanks have the heads of their rows`, async (t) => {
    const f = enter(t, { name, place: "nuff", stage: 60, items: ["QUEENS_SECATEURS_2"] });
    await h.talk(f, npc(f, "FAIRY_NUFF", "nuff"));
    const greeting = h.shown(f).text, lines = h.core.ChatTextLayout.wrap(greeting).length;
    assert.ok(lines >= rows);
    assert.equal(f.heads[NPC_HEAD], 566 + lines);
    const g = enter(t, { name, place: "queen", stage: 80, attributes: { [ATTR.woke]: 1 } });
    await h.talk(g, npc(g, "FAIRY_QUEEN_2", "queen"));
    const first = await until(g, "There is wisdom in what you say.");
    assert.deepEqual([h.core.ChatTextLayout.wrap(first.text).length, g.heads[NPC_HEAD]], [4, 591]);
    await h.continueLine(g);
    const rest = h.shown(g).text;
    assert.match(rest, second);
    assert.equal(g.heads[NPC_HEAD], 587 + h.core.ChatTextLayout.wrap(rest).length);
  });
}

test("a line no public recording shows keeps the default head", async (t) => {
  const f = enter(t, { place: "nuff", stage: 50 });
  await h.talk(f, npc(f, "FAIRY_NUFF", "nuff"));
  assert.deepEqual(await play(f), [["Fairy Nuff", "What are you doing? You need to get those secateurs back very urgently!", DEFAULT_HEAD]]);
});

test("Fairy Nuff's introduction uses the short name in both places", async (t) => {
  const wrap = t.mock.method(h.core.ChatTextLayout, "wrap");
  const f = enter(t, { name: "ab", place: "nuff", stage: 40 });
  await h.talk(f, npc(f, "FAIRY_NUFF", "nuff"));
  const line = await until(f, "Oh, how rude of me!");
  const measured = wrap.mock.calls.map(({ arguments: [text] }) => text).filter((text) => text.startsWith("Oh, how rude of me!"));
  assert.ok(measured.includes(line.text));
  assert.equal(measured.some((text) => text.includes("[player name]")), false);
  assert.equal(line.text.split(f.player.getDisplayName()).length, 3);
  assert.deepEqual([h.core.ChatTextLayout.wrap(line.text).length, f.heads[NPC_HEAD]], [2, 589]);
  assert.ok(f.packets.some(({ tick, packet }) => tick === f.tick && packet.equals(Buffer.from(encodeWidgetSetAnimation(NPC_HEAD, 589)))));
});
