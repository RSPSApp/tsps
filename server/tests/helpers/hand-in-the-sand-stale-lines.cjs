// Every talk of The Hand in the Sand and Betty's dye sale after it, left at every line, box and menu: moved far away,
// teleporting or dying, and then the line continued or the option picked. Nothing may follow. A walk, Escape, the run orb and
// an emote close the chat, and a continue after them does nothing either. Real packets, every plugin, the real transcripts.
// Two test files take every other talk each, so that they run side by side.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./clean-hook-log.cjs");
const { LUMBRIDGE, INTERRUPTIONS, at, near, each, logout, send, clicks } = require("./enlightened-journey-interrupts.cjs");
const { h, TALKS, REGIONS, SERUM, COUNTER, TELEPORTED, QUESTIONS, open } = require("./hand-in-the-sand-talks.cjs");

const SALE = { stage: 160, npc: "BETTY", coins: 100, picks: ["Could I buy some more pink dye?"] };
const packet = (name) => (f) => send(f, clicks(f)[name]);
/** Exit -> whether the player ends in Lumbridge. The clicks close the chat instead. */
const EXITS = {
  ...Object.fromEntries(Object.entries(INTERRUPTIONS).map(([name, run]) => [name, { run, away: true }])),
  "a walk": { run: packet("a walk") },
  Escape: { run: packet("Escape") },
  "the run orb": { run: packet("the run orb") },
  "an emote": { run: packet("an emote") },
  "the quick prayers": { run: packet("the quick prayers") },
};
const LOGOUTS = { "a logout": () => {}, "a logout while dying": INTERRUPTIONS.death, "a logout while teleporting": INTERRUPTIONS.teleport };

/** Continues the line on screen, or picks the menu's next option; false when nothing is up any more. */
async function goOn(f, picks) {
  const line = up(f);
  if (!line) return false;
  if (line.who !== "menu") await h.continueLine(f);
  else if (picks.length) await h.choose(f, picks.shift());
  else return false;
  return true;
}
function up(f) {
  for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f);
  return h.shown(f);
}

const saved = (f) => ({
  stage: h.stage(f), points: f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE),
  ...Object.fromEntries([SERUM, COUNTER, TELEPORTED, ...QUESTIONS].map((key) => [key, f.player.getAttribute(key)])),
});
const carried = (f) => f.player.getInventory().getItems().map((item) => [item?.getId(), item?.getAmount()].join("x"));

async function reach(t, setup, depth) {
  const f = await open(t, { ...setup, items: () => [...(setup.items?.() ?? []), ...(setup.coins ? [h.core.ItemIdentifiers.COINS] : [])] });
  if (setup.coins) f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.COINS, setup.coins), false);
  const left = [...(setup.picks ?? [])];
  for (let i = 0; i < depth; i++) if (!await goOn(f, left)) return null;
  const line = up(f);
  return line && (line.who !== "menu" || left.length) ? { f, left, line } : null;
}

/** Registers the sweep for every other talk: `half` 0 or 1. */
module.exports = function sweep(half) {
  before(async () => {
    h.key = "hand_in_the_sand";
    await h.setup([...REGIONS, LUMBRIDGE], { definitions: true });
  });
  after(h.teardown);

  for (const [talk, setup] of Object.entries({ ...TALKS, "Betty's dye sale": SALE }).filter((_, i) => i % 2 === half)) {
    test(`${talk}: left at any line, it gives, moves on and opens nothing`, async () => {
      let depth = 0;
      for (let more = true; more; depth++) {
        for (const [name, { run, away }] of Object.entries(EXITS)) await each(async (t) => {
          const reached = await reach(t, setup, depth);
          if (!reached) { more = false; return; }
          const { f, left, line } = reached;
          const what = `${name} at "${line.text}"`, group = f.player.getPacketSender().getChatboxGroupId();
          const was = saved(f), said = f.said.length, pack = carried(f);
          await run(f);
          // The client's answer to the box it had on screen.
          await send(f, line.who === "menu"
            ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: line.text.split("|").indexOf(left[0]) + 1 }
            : { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : group === 193 ? 0 : 5), childIndex: -1 });
          for (let i = 0; i < (away ? 14 : 4); i++) h.tick(f);
          assert.deepEqual(saved(f), was, what);
          if (name !== "death") assert.deepEqual(carried(f), pack, what);
          assert.equal(h.shown(f), null, `${what}: ${h.shown(f)?.text}`);
          assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
          if (away) assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
        });
      }
      assert.ok(depth > 1, `${depth} lines`);
    });

    test(`${talk}: a logout at any line leaves everything as it was`, async () => {
      for (let depth = 0, more = true; more; depth++) {
        for (const [name, first] of Object.entries(LOGOUTS)) await each(async (t) => {
          const reached = await reach(t, setup, depth);
          if (!reached) { more = false; return; }
          const { f, line } = reached, what = `${name} at "${line.text}"`, was = saved(f), pack = carried(f), said = f.said.length;
          first(f);
          logout(f);
          h.ticks(f, 14);
          assert.deepEqual(saved(f), was, what);
          if (first !== INTERRUPTIONS.death) assert.deepEqual(carried(f), pack, what);
          assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
        });
      }
    });
  }
};
