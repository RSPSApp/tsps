// Run after `yarn build`: node --test tests/pandemonium-talk-exits.test.cjs
//
// Every talk, menu and box of Pandemonium left at its lines by a real death, a spell, a teleport tab, a move by the server, a
// logout, a walk, Escape, the run orb, an emote and a side tab, with the client's answer to the line it still shows sent after
// it: nothing more comes. Ours: no public recording leaves a talk of this quest. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/pandemonium-exits.cjs");
const { h, LUMBRIDGE, PUB, DOCK, LEDGER, at, near, own, tick, send, each, actor, state, kept, AWAY, CLICKS, logout, free,
  talkTo, npcAt, will, dockJim, aboard, steve, grog, inYard, yardJim, KINDS, replaceTalk, stillUp } = X;
let I;

before(async () => { ({ I } = await X.setup()); });
after(h.teardown);

const RIBS = 14970;
const ribs = talkTo((f) => own(f, RIBS));
const TOOLS = () => [I.SAW, I.HAMMER], CUP = () => [I.OLD_CUP], LOG = () => [I.CAPTAINS_LOG];
const NOW_RIBS = [3051, 2973, 0];
const crate = (id, tile) => async (f) => { f.player.moveTo(new h.core.Location(2083, tile[1], 0)); tick(f, 2); await h.clickObject(f, h.core.ObjectIdentifiers[id], tile); };
const YARD = { stage: 28, at: DOCK };

/** Talk -> [the player, how it opens, the menus' picks, whether what follows its last line is another row's]. */
const TALKS = {
  "the interview": [{ stage: 0 }, will, ["Yes.", "I guess I'm ready..."]],
  "the interview, turned down": [{ stage: 0 }, will, ["Yes.", "I'd rather not..."]],
  "back at Port Sarim": [{ stage: 8, attributes: { "pandemonium:tutorial-ashore": true } }, will, ["Okay."]],
  "the welcome aboard": [{ stage: 6 }, aboard, []],
  "before sailing off": [{ stage: 8 }, aboard, ["Actually, I want to go back to Port Sarim."]],
  "the explanation at the wreck": [{ stage: 12 }, aboard, []],
  "at the wreck again": [{ stage: 14 }, aboard, []],
  "Steve's greeting": [{ stage: 16, at: PUB, items: CUP }, steve, []],
  "Steve, cut off after his welcome": [{ stage: 18, at: PUB, items: CUP }, steve, []],
  "Steve's lost cup, before Ribs": [{ stage: 20, at: PUB }, steve, ["I think I might have lost a cup here."]],
  "Steve's lost cup, after Ribs": [{ stage: 22, at: PUB }, steve, ["I think I might have lost a cup here."]],
  "Steve's lost cup, sent to Jim": [{ stage: 24, at: PUB }, steve, ["I think I might have lost a cup here."]],
  "Steve's shop, before Ribs": [{ stage: 20, at: PUB }, steve, ["Let's see what you have."]],
  "Steve's shop, after Ribs": [{ stage: 22, at: PUB }, steve, ["Let's see what you have."]],
  "Steve's shop, sent to Jim": [{ stage: 24, at: PUB }, steve, ["Let's see what you have."]],
  "Ribs, in short": [{ stage: 20, at: NOW_RIBS }, ribs, ["Now's not really the time for tales."]],
  "Ribs' tale": [{ stage: 20, at: NOW_RIBS }, ribs, ["No, tell me about him."]],
  "Ribs again": [{ stage: 22, at: NOW_RIBS }, ribs, []],
  "the bounty": [{ stage: 22, at: PUB }, steve, ["About Will and Anne...", "Do you have any idea where Will and Anne might have gone?"]],
  "the bounty and the one rule": [{ stage: 22, at: PUB }, steve, ["About Will and Anne...", "What exactly is this one rule you keep mentioning?"]],
  "Steve, sent to Jim": [{ stage: 24, at: PUB }, steve, ["About Will and Anne..."]],
  "Jim's trade": [{ stage: 24, at: DOCK, items: CUP }, dockJim, []],
  "Jim's trade with no cup": [{ stage: 24, at: DOCK }, dockJim, []],
  "Jim's trade, taken up again": [{ stage: 26, at: DOCK, items: CUP }, dockJim, []],
  "Jim, off to the shipyard again": [{ stage: 28, at: DOCK }, dockJim, []],
  "Jim at the shipyard": [YARD, inYard(28, yardJim), []],
  "the crate of hammers": [YARD, inYard(28, crate("CRATE_OF_HAMMERS", [2082, 2721])), []],
  "the crate of saws": [YARD, inYard(28, crate("CRATE_OF_SAWS", [2082, 2720])), []],
  "Jim's way back": [{ ...YARD, items: TOOLS }, inYard(30, yardJim), []],
  "Jim on the docks, the hold built": [{ stage: 30, at: DOCK }, dockJim, []],
  "Jim's log again": [{ stage: 32, at: DOCK }, dockJim, []],
  "Jim's log again, still carried": [{ stage: 32, at: DOCK, items: LOG }, dockJim, []],
  "Jim, his cargo asked for": [{ stage: 34, at: DOCK, items: LOG }, dockJim, []],
  "Port Sarim's port master": [{ stage: 36, at: [3030, 3199, 0], items: LOG }, npcAt("PORT_MASTER", [3031, 3199, 0]), []],
  "the Pandemonium's port master": [{ stage: 42, at: LEDGER, items: LOG }, npcAt("PORT_MASTER_3", [3059, 2985, 0]), []],
  "the port master, the cargo delivered": [{ stage: 44, at: LEDGER, items: LOG }, npcAt("PORT_MASTER_3", [3059, 2985, 0]), []],
  "Jim's thanks": [{ stage: 44, at: DOCK, items: LOG }, dockJim, []],
  "Old Grog": [{ stage: 46, at: PUB }, grog, []],
  "Steve and Old Grog": [{ stage: 46, at: PUB }, steve, []],
  "Steve's last lines": [{ stage: 48, at: PUB }, steve, []],
  "Ribs, after the quest": [{ stage: 50, at: NOW_RIBS }, ribs, []],
  "Steve, after both his quests": [{ stage: 50, at: PUB, done: ["prying_times"] }, steve, []],
};

/** Continues the line on screen or picks from the menu; false once the talk is over. */
async function goOn(f, picks) {
  const line = h.shown(f);
  if (!line?.text) return false;
  if (line.who !== "menu") await h.continueLine(f);
  else {
    const pick = picks.findIndex((option) => line.text.split("|").includes(option));
    if (pick < 0) return false;
    await h.choose(f, picks.splice(pick, 1)[0]);
  }
  return true;
}
/** The client's answer to what it had on screen. */
function answer(line, group, picks) {
  if (line.who !== "menu") return { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 };
  const options = line.text.split("|");
  return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.findIndex((option) => picks.includes(option)) + 1 };
}

for (const [talk, [who, open, picks]] of Object.entries(TALKS)) {
  test(`${talk}: left at any line, nothing more of it comes`, async () => {
    const lines = await each(async (t) => {
      const f = actor(t, who), left = [...picks];
      await open(f);
      assert.ok(h.shown(f)?.text, `${talk} opens`);
      let count = 1;
      while (await goOn(f, left) && h.shown(f)?.text) count++;
      assert.deepEqual(left, [], "every pick made");
      return count;
    });
    assert.ok(lines < 60, `${lines} lines`);
    const exits = Object.entries({ ...AWAY, ...CLICKS, "a logout": logout });
    for (let depth = 0; depth < lines; depth++) {
      for (const [index, [name, leave]] of exits.entries()) {
        // The move by the server at every line, each other exit at every fourth (all of a short talk's), its last among them.
        if (name !== "a move by the server" && lines > 4 && (lines - 1 - depth) % 4 !== index % 4 && depth !== lines - 1) continue;
        await each(async (t) => {
          const f = actor(t, who), left = [...picks];
          await open(f);
          for (let i = 0; i < depth; i++) await goOn(f, left);
          const line = h.shown(f);
          const what = `${name} at "${line.text}"`, group = f.player.getPacketSender().getChatboxGroupId();
          const was = state(f), said = f.said.length, opened = f.opened.length, current = f.player.getDialogueManager().getCurrent();
          await leave(f);
          // The run orb may leave the chat as it is: then its continue is no stale one.
          if (CLICKS[name] && h.shown(f)?.text === line.text && f.player.getDialogueManager().getCurrent() === current) tick(f);
          if (CLICKS[name] && h.shown(f)?.text === line.text) return;
          await send(f, answer(line, group, left));
          tick(f, AWAY[name] ? 14 : 5);
          assert.deepEqual(kept(name, state(f)), kept(name, was), what);
          assert.deepEqual(f.said.slice(said).filter(({ text }) => text && text !== line.text), [], what);
          assert.deepEqual(f.opened.slice(opened), [], `${what}: an interface`);
          if (!AWAY[name]) return;
          assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
          free(f, what);
        });
      }
    }
  });
  test(`${talk}: another chat over any line ends it, and stays up`, async () => {
    for (let depth = 0, over = false; !over; depth++) await each(async (t) => {
      const f = actor(t, who), left = [...picks];
      await open(f);
      // Will may be talking already as he is clicked: the click is still to be handled, and closes any chat.
      tick(f, 2);
      for (let i = 0; i < depth && !over; i++) over = !await goOn(f, left) || !h.shown(f)?.text;
      if (over) return;
      const kind = KINDS[depth % KINDS.length], what = `${kind} at "${h.shown(f).text}"`;
      const was = state(f), opened = f.opened.length, other = replaceTalk(f, kind);
      tick(f, 5);
      stillUp(f, other, what);
      await X.answer(f, other);
      tick(f, 5);
      assert.deepEqual(state(f), was, what);
      assert.deepEqual([f.boxes.slice(other.boxes), f.opened.slice(opened)], [[], []], what);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, what);
      assert.deepEqual(f.view, { hidden: false, moved: false }, what);
    });
  });
}

test("Steve is Prying Times' after the quest until that is done, and Pandemonium's then", async () => {
  for (const [done, page] of [[[], "Prying Times"], [["prying_times"], "Pandemonium"]]) await each(async (t) => {
    const f = actor(t, { stage: 50, at: PUB, done }), played = [];
    h.PM.createApi("PandemoniumPage").onCustomEvent("npc-dialogue:line", ({ player, playing }) => { if (player === f.player) played.push(playing?.page); });
    await steve(f);
    assert.ok(h.shown(f)?.text);
    assert.deepEqual([...new Set(played)], [page]);
  });
});

// Ours: no public recording asks for either with the item elsewhere.
test("Jim's log is given once: a banked or dropped one, or a full pack, brings no second", async () => {
  const places = {
    "in the bank": (f) => f.player.getBank(0).adds(I.CAPTAINS_LOG, 1),
    "on the ground": (f) => h.core.ItemOnGroundManager.registers(f.player, new h.core.Item(I.CAPTAINS_LOG, 1)),
    "the full log in the bank": (f) => f.player.getBank(0).adds(I.CAPTAINS_LOG_2, 1),
    nowhere: () => {},
  };
  for (const [place, put] of Object.entries(places)) await each(async (t) => {
    const f = actor(t, { stage: 32, at: DOCK });
    put(f);
    await dockJim(f);
    while (h.shown(f)?.text) await h.continueLine(f);
    assert.deepEqual([h.stage(f), state(f).log, state(f).task], [34, place === "nowhere" ? 1 : 0, true], place);
  });
  for (const stage of [30, 32]) await each(async (t) => {
    const f = actor(t, { stage, at: DOCK }), pack = f.player.getInventory();
    pack.adds(I.TINDERBOX, pack.getFreeSlots());
    await dockJim(f);
    while (h.shown(f)?.text) await h.continueLine(f);
    assert.deepEqual([h.stage(f), state(f).log, state(f).task], [stage, 0, false], `a full pack at ${stage}`);
  });
});
test("a cup dropped or banked at any line of Jim's trade buys no raft", async () => {
  let gone = 0;
  for (let depth = 0, traded = false; !traded; depth++) await each(async (t) => {
    const f = actor(t, { stage: 26, at: DOCK, items: CUP }), pack = f.player.getInventory();
    await dockJim(f);
    for (let i = 0; i < depth; i++) await h.continueLine(f);
    traded = pack.getAmount(I.OLD_CUP) === 0;
    if (traded) return;
    pack.deleteNumber(I.OLD_CUP, 1);
    gone++;
    for (let i = 0; i < 40 && h.shown(f)?.text; i++) await h.continueLine(f);
    assert.deepEqual([h.stage(f), state(f).boats], [26, 0], `at line ${depth}`);
  });
  assert.ok(gone > 1, `${gone} lines`);
});
