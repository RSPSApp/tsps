// Run after `yarn build`: node --test tests/queen-of-thieves-farewell.test.cjs
//
// What Lady Shauna says once The Queen of Thieves' scroll is closed, as public rsprox.com recordings on normal worlds
// show it (217b60fcdf4c450c8b336b8448cf4714 ticks 1304-1306, d174517363d44f45a4cc72e23763a6b9 ticks 1237-1240).
// Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const QUEEN_SPAWN = 7929; // the map's Queen, a varbit parent
const QUEEN = [1764, 10158, 0];
const SCROLL_CLOSE = (153 << 16) | 16;
const FAREWELL = "Why are you still here?";
const MENU = "Tell me about yourself.|Tell me about the Saviours of Kourend.|Tell me about Port Piscarilius.|Tell me about your plans.|Nothing.";

before(async () => {
  h.key = "the_queen_of_thieves";
  await h.setup([[1765, 10149]], { definitions: true });
});
after(h.teardown);

/** Finishes the quest with her and closes the scroll with its own button. */
async function finish(t) {
  const f = h.actor(t, { stage: 10, at: [QUEEN[0], QUEEN[1] - 1, 0], done: ["client_of_kourend"] });
  const npc = h.spawn(f, QUEEN_SPAWN, QUEEN);
  await h.converse(f, () => h.talk(f, npc));
  assert.equal(h.quest().isComplete(f.player), true);
  await h.dispatch(f, { type: "widget_action", groupId: SCROLL_CLOSE >> 16, widgetId: SCROLL_CLOSE, slot: -1, itemId: -1, opId: 1, childIndex: -1 });
  return { f, npc };
}

test("her last line's continue opens her usual menu on that tick", async (t) => {
  const { f } = await finish(t);
  assert.equal(h.shown(f)?.text, FAREWELL);
  const tick = f.tick;
  await h.continueLine(f);
  assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text, h.shown(f)?.title, f.tick], ["menu", MENU, "Select an option", tick + 1]);
});

test("each of the menu's answers is the one her own talk gives", async (t) => {
  const answer = (f, option) => h.converse(f, async () => {}, [option]);
  for (const option of MENU.split("|")) {
    const { f } = await finish(t);
    await h.continueLine(f);
    const after = await answer(f, option);
    const usual = await finish(t);
    await h.dispatch(usual.f, { type: "move", worldX: QUEEN[0], worldY: QUEEN[1] - 3, modifierFlags: 0 });
    h.ticks(usual.f, 3);
    await h.talk(usual.f, usual.npc);
    assert.equal(h.shown(usual.f)?.text, "What do you want?");
    await h.continueLine(usual.f);
    assert.deepEqual(after, await answer(usual.f, option), option);
    // The transcript has no words for the first; her own talk closes there too.
    assert.equal(after.length > 1, option !== "Tell me about yourself.", option);
  }
});

test("walking off, a teleport or a death at the line brings no menu", async (t) => {
  for (const [name, leave] of [
    ["walking off", (f) => h.dispatch(f, { type: "move", worldX: QUEEN[0], worldY: QUEEN[1] - 4, modifierFlags: 0 })],
    ["a teleport", (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false)],
    ["a death", (f) => f.player.appendDeath()],
  ]) {
    const { f } = await finish(t);
    await leave(f);
    await h.continueLine(f);
    h.ticks(f, 8);
    assert.equal(h.shown(f), null, name);
  }
});

test("two continues at once open one menu, which still answers", async (t) => {
  const { f } = await finish(t);
  const packet = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([packet, packet]);
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, MENU);
  await h.choose(f, "Nothing.");
  assert.equal(h.shown(f)?.text, "Nothing.");
});
