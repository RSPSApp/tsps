// Run after `yarn build`: node --test tests/blood-moon-rises-chapel-altar.test.cjs
// The Blood Moon Rises: searching the Castle Drakan chapel altar (61701 at 2382,7393)
// before the basin puzzle is solved answers with a mesbox, "You search the altar, but find
// nothing of interest." (rsprox 4288 rev 239: click t11884, mesbox same tick, lines
// 133842-133846; again line 135036), not a plain game message. Once the four basins are
// poured it gives the ancient symbol in an object box (Blood_moon_rises_p1 t5750) — that
// behaviour is pinned here too. Before the castle stage the altar handler does not fire
// (control). Real dispatch, cache and map; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_blood_moon_rises";

const ALTAR = 61701, ALTAR_TILE = [2382, 7393, 0], PLAYER_TILE = [2382, 7392, 0];
const CASTLE_STAGE = 40, SYMBOL = 33737;
const BASIN_ATTRIBUTE = "quest.the_blood_moon_rises.castle-basin-puzzle";
before(() => h.setup([[2382, 7392]], { definitions: true }));
after(() => h.teardown());

async function search(t, { stage, attributes = {} }) {
  const f = h.actor(t, { at: PLAYER_TILE, stage, attributes });
  await h.clickObject(f, ALTAR, ALTAR_TILE);
  const lines = await h.converse(f, async () => {});
  return { f, lines };
}

test("unsolved altar search answers with a mesbox, not a plain game message", async (t) => {
  const f = h.actor(t, { at: PLAYER_TILE, stage: CASTLE_STAGE });
  await h.clickObject(f, ALTAR, ALTAR_TILE);
  const groupAfterClick = f.player.getPacketSender().getChatboxGroupId();
  await h.converse(f, async () => {});
  assert.equal(groupAfterClick, 229, "messagebox 229 is open right after the search click");
  // The recorded answer is a mesbox (4288: message_game type=mesbox, messagebox 229);
  // on the wire that is a typed message (type 115), not the plain game message it was.
  assert.ok(f.messages.some((m) => m.text === "You search the altar, but find nothing of interest." && m.type === 115), JSON.stringify(f.messages));
  assert.ok(!f.messages.some((m) => m.text === "You search the altar, but find nothing of interest." && m.type === undefined), JSON.stringify(f.messages));
  // The statement box itself was shown: its text went to the messagebox (229:3), and the
  // branch ending closed the chatbox again.
  assert.ok(f.calls.some((c) => c.name === "sendString" && c.args[1] === ((229 << 16) | 3)
    && String(c.args[0]).includes("You search the altar, but find nothing of interest.")), JSON.stringify(f.calls.filter((c) => c.name === "sendString")));
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
});

test("solved altar search gives the ancient symbol", async (t) => {
  const attrs = { [BASIN_ATTRIBUTE]: { basins: { "2380,7389": 1, "2387,7389": 1, "2380,7384": 1, "2387,7384": 1 }, symbol: false } };
  const { f } = await search(t, { stage: CASTLE_STAGE, attributes: attrs });
  assert.ok(f.said.some((line) => line.text === "You search the altar and find an ancient symbol. You take it."), JSON.stringify(f.said));
  assert.ok(f.player.getInventory().contains(SYMBOL));
});

test("control: before the castle stage the altar search does not fire", async (t) => {
  const { f } = await search(t, { stage: 0 });
  assert.ok(!f.said.some((line) => line.text.includes("search the altar")), JSON.stringify(f.said));
  assert.ok(!f.messages.some((m) => m.text.includes("search the altar")), JSON.stringify(f.messages));
});
