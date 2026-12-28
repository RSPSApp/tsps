// Run after `yarn build`: node --test tests/one-small-favour-chat-heads.test.cjs
// One Small Favour's chat heads as its public recordings show them. Every talk of the quest's page is walked through with real
// packets, every option of every menu, and the head sent with each line is checked against fixtures/one-small-favour-heads.json:
// one row a line, with the recording and the tick it was read at, kept apart from the plugin's own table. Every recorded line
// must be heard.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { h, PAGE, onPage, NOT_OURS, HERE, N, TALKS, setup, begin, answer } = require("./one-small-favour-harness.cjs");
const ROWS = require("./fixtures/one-small-favour-heads.json");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
before(setup);
after(() => h.teardown());

/** `[speaker, words]` -> head: the words as the page has them, its blanks unfilled. */
const RECORDED = new Map(ROWS.map(([speaker, head, words]) => [`${speaker}|${words}`, head]));
const heard = new Set();
/** The lines sent: who speaks, and the words with the player's own name as the page has it. */
const plain = (f, text) => text.replace(/<\/?col[^>]*>/g, "").split(f.player.getUsername()).join("[player name]");

/** Each player's line events: the words a line is sent with, its blanks unfilled, for what is shown. */
const events = new WeakMap();
function wordsOf(f, shown) {
  const { formatPlayerText } = require("../plugins/npcs/NpcDialogues.plugin.js");
  const sent = (events.get(f.player) ?? []).map((event) => String(event.text));
  return sent.find((text) => plain(f, formatPlayerText(text, f.player).replace(/\s+/g, " ").trim()) === shown && /\[/.test(text)
    && !text.includes("[player name]")) ?? shown;
}
function listen() {
  h.PM.createApi("OneSmallFavourHeads").onCustomEvent("npc-dialogue:line", (event) => {
    if (event.playing?.page === PAGE) events.set(event.player, [...(events.get(event.player) ?? []), event]);
  });
}
before(listen);

/** Walks through every option of `talk`; the faults found: a line of the page with another head than the recorded one. */
async function hearAll(talk) {
  const paths = [[]], seen = new Set(), faults = [];
  let lines = 0;
  while (paths.length) {
    const picks = paths.shift(), queue = [...picks], heads = {};
    const g = await begin({ ...talk, watch: (f) => watch(f, heads) });
    for (let i = 0, idle = 0; i < 90 && idle < 14; i++) {
      const line = h.shown(g);
      if (!line) {
        idle++;
        if (g.player.getInterfaceId() > 0) break;
        h.tick(g);
        continue;
      }
      idle = 0;
      if (!onPage(g)) break; // the NPC's own conversation
      if (line.who === "menu") {
        if (!queue.length) {
          if (!seen.has(line.text) && picks.length < 7) {
            seen.add(line.text);
            for (const option of line.text.split("|")) if (!NOT_OURS.has(option)) paths.push([...picks, option]);
          }
          break;
        }
        await answer(g, queue.shift());
        continue;
      }
      if (!/Statement/.test(line.who)) {
        const player = line.who === "PLAYER", words = wordsOf(g, plain(g, line.text));
        const key = `${player ? "player" : line.who}|${words}`, head = heads[player ? PLAYER_HEAD : NPC_HEAD];
        lines++;
        if (RECORDED.has(key)) {
          heard.add(key);
          if (RECORDED.get(key) !== head) faults.push(`${key}: ${head}, recorded ${RECORDED.get(key)}`);
        }
      }
      await answer(g);
    }
    g.leave();
  }
  return { faults: [...new Set(faults)], lines };
}
/** Notes every head the player is sent. */
function watch(f, heads) {
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { heads[uid] = animation; return animate(uid, animation); };
}

for (const [name, talk] of Object.entries(TALKS)) test(`heads: ${name}`, async (t) => {
  t.mock.method(Math, "random", () => 0.6);
  const { faults, lines } = await hearAll(talk);
  assert.deepEqual(faults, []);
  assert.ok(lines > 0);
});

test("Petra's heads, after the second cast", async (t) => {
  h.core.RegionManager.loadMapFiles(2616, 9835);
  const f = h.actor(t, { stage: 152, at: [2616, 9835, 0], items: [4428], attributes: { "one-small-favour:save-version": 3 } });
  const heads = {};
  watch(f, heads);
  await f.connection.dispatch([{ type: "inventory_action", itemId: 4428, slot: 0, widgetId: 149 << 16, option: "Read" }]);
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
  let lines = 0;
  for (; h.shown(f) && lines < 12; lines++) {
    const { who, text } = h.shown(f), player = who === "PLAYER", key = `${player ? "player" : who}|${text}`;
    assert.equal(heads[player ? PLAYER_HEAD : NPC_HEAD], RECORDED.get(key), key);
    heard.add(key);
    await h.continueLine(f);
  }
  assert.equal(lines, 7);
});

test("the first cast's two lines, which have no continue", async (t) => {
  h.core.RegionManager.loadMapFiles(2616, 9835);
  const f = h.actor(t, { stage: 145, at: [2616, 9835, 0], items: [4428], attributes: { "one-small-favour:save-version": 3 } });
  const heads = {}, sender = f.player.getPacketSender(), write = sender.sendString.bind(sender), lines = [];
  watch(f, heads);
  sender.sendString = (text, uid) => { if (uid === ((217 << 16) | 6)) lines.push([String(text), heads[PLAYER_HEAD]]); return write(text, uid); };
  await f.connection.dispatch([{ type: "inventory_action", itemId: 4428, slot: 0, widgetId: 149 << 16, option: "Read" }]);
  h.ticks(f, 9);
  assert.deepEqual(lines, ["Whoooah! That was a bit of a misfire.", "And this doesn't look good!"].map((text) => [text, RECORDED.get(`player|${text}`)]));
  for (const [text] of lines) heard.add(`player|${text}`);
});

test("every recorded line is one these talks send", () => {
  assert.deepEqual([...RECORDED.keys()].filter((key) => !heard.has(key)), []);
});

test("the plugin's table is the recorded one, line for line", () => {
  const table = require("../plugins/quests/data/one-small-favour-chatheads.json");
  const flat = Object.entries(table).flatMap(([speaker, lines]) => Object.entries(lines).map(([words, head]) => `${speaker}|${words} = ${head}`));
  assert.deepEqual(flat.sort(), ROWS.map(([speaker, head, words]) => `${speaker}|${words} = ${head}`).sort());
});

test("only the quest's own page: the same words on another page keep their head", (t) => {
  const f = h.actor(t, { stage: 5, at: HERE });
  const api = h.PM.createApi("OneSmallFavourHeadsPages");
  const [, head, words] = ROWS.find(([speaker, , text]) => speaker === "Yanni Salika" && !text.includes("["));
  const said = (page) => {
    const event = { player: f.player, npcId: N.YANNI, text: words, step: { type: "line", speaker: "Yanni Salika", text: words },
      playing: { page, variant: "any" }, startedOn: { x: HERE[0], y: HERE[1], z: 0 }, pages: [{ page, variants: [] }], expression: 4242 };
    api.emitCustomEvent("npc-dialogue:line", event);
    return event.expression;
  };
  assert.equal(said(PAGE), head);
  assert.equal(said("Yanni Salika"), 4242);
});
