// Run after `yarn build`: node --test tests/akd-deeper-lode.test.cjs
// A Kingdom Divided, stage 10: the receipt, Tomas Lawry sent the wrong way, then Fuggy at The Deeper Lode.
// rsprox.com 832babad1e2b4c2d95c87d16d32050e7: 12298 on inspecting the receipt, 12302 (and 12144 to 0) as Tomas leaves, then Fuggy
// with no word from Commander Fullore between; 12296 is 10 until he has told.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const RECEIPT_SEEN = 12298, TOMAS_LIE = 12302, TOMAS_AT = 12144;
const RECEIPT = 25793, DRAWERS = 41798, TOMAS = 10930, FUGGY = 7090;
const HOUSE = [1676, 3682, 0], AT_DRAWERS = [1679, 3681, 1], LODE = [1569, 3760, 0];

before(() => h.setup([[1679, 3680], [1569, 3760]], { definitions: true }));
after(() => h.teardown());

const sent = (f, id) => f.player.getPacketSender().getVarbit(id);
const flags = (f) => [RECEIPT_SEEN, TOMAS_LIE, TOMAS_AT].map((id) => sent(f, id));
const holds = (f) => f.player.getInventory().getAmount(RECEIPT);
const go = (f, [x, y, z]) => f.player.moveTo(new h.core.Location(x, y, z));

async function search(f) {
  go(f, AT_DRAWERS);
  await h.clickObject(f, DRAWERS, [1679, 3680]);
  const box = h.shown(f);
  if (box) await h.dispatch(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 0 });
  return box?.text;
}

function inspect(f) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === RECEIPT);
  h.PM.emitItemAction({ player: f.player, item: f.player.getInventory().getItems()[slot], itemId: RECEIPT, slot,
    interfaceId: h.core.CacheDefinitions.getComponentId("inventory:items"), option: "Inspect", clickType: 2, handled: false });
}
async function talkOut(f, npc, picks = []) {
  await h.talk(f, npc);
  for (let i = 0; i < 80 && h.shown(f); i++) {
    if (h.shown(f).who !== "menu") { await h.continueLine(f); continue; }
    const pick = picks.shift();
    if (!pick) return;
    await h.choose(f, pick);
  }
}

const LEAD = "I've found something that might be useful.", ASK = "Had any councillors stay here recently?";

test("the receipt counts once it is inspected, Tomas leaves once he is misled, and Fuggy then tells of the ship", async (t) => {
  const f = h.actor(t, { stage: 10, at: HOUSE, done: ["the_queen_of_thieves"] });
  assert.match(await search(f), /You search the drawers and find a receipt\./);
  assert.equal(holds(f), 1);
  assert.deepEqual(flags(f), [0, 0, 2]);

  inspect(f);
  assert.deepEqual(flags(f), [1, 0, 2]);
  await h.dispatch(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 0 });

  go(f, HOUSE);
  await talkOut(f, h.spawn(f, TOMAS, [1676, 3683, 0]), [LEAD]);
  assert.deepEqual(flags(f), [1, 1, 0], JSON.stringify(f.said.slice(-3)));
  assert.equal(h.stage(f), 10);

  // The next session starts from what was saved.
  for (const id of [RECEIPT_SEEN, TOMAS_LIE]) f.player.getPacketSender().sendVarbit(id, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(flags(f), [1, 1, 0]);

  go(f, LODE);
  await talkOut(f, h.spawn(f, FUGGY, [1570, 3760, 0]), [ASK]);
  assert.equal(h.stage(f), 12, JSON.stringify(f.said.slice(-4)));
});

test("the player can offer Tomas a lead only after inspecting the receipt", async (t) => {
  const f = h.actor(t, { stage: 10, at: HOUSE, items: [RECEIPT], done: ["the_queen_of_thieves"] });
  await talkOut(f, h.spawn(f, TOMAS, [1676, 3683, 0]));
  assert.match(h.shown(f).text, /already have some leads/);
  assert.ok(!h.shown(f).text.includes(LEAD));
});

const REPORT = "I think I know where Councillor Hughes has gone.", PUB = "The Deeper Lode.";
test("Fullore's pub directions require sending Tomas away even with an inspected receipt", async (t) => {
  const f = h.actor(t, { stage: 10, at: HOUSE, items: [RECEIPT], done: ["the_queen_of_thieves"] });
  inspect(f);
  await h.dispatch(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 0 });
  await talkOut(f, h.spawn(f, 11118, [1676, 3683, 0]), [REPORT]);
  assert.match(h.shown(f).text, /Farming Guild/);
  assert.ok(!h.shown(f).text.includes(PUB));
});

test("Fullore can give directions once Tomas has left", async (t) => {
  const f = h.actor(t, { stage: 10, at: HOUSE, done: ["the_queen_of_thieves"],
    attributes: { "quest.a_kingdom_divided.receipt-read": 1, "quest.a_kingdom_divided.tomas-misled": 1 } });
  await talkOut(f, h.spawn(f, 11118, [1676, 3683, 0]), [REPORT, PUB]);
  assert.equal(h.stage(f), 11);
});

test("Fuggy is not asked about a councillor before Tomas is sent away", async (t) => {
  const f = h.actor(t, { stage: 10, at: LODE, done: [] });
  await talkOut(f, h.spawn(f, FUGGY, [1570, 3760, 0]));
  assert.ok(f.said.some(({ who }) => who === "menu"), JSON.stringify(f.said));
  assert.ok(!f.said.some(({ text }) => text.includes(ASK)), JSON.stringify(f.said));
});

test("a full pack or a lost receipt leaves it in the drawers", async (t) => {
  const f = h.actor(t, { stage: 10, at: HOUSE, items: Array(28).fill(4151), done: [] });
  await search(f);
  assert.equal(holds(f), 0);
  f.player.getInventory().deleteNumber(4151, 1);
  await search(f);
  assert.equal(holds(f), 1);
  await search(f);
  assert.equal(holds(f), 1);
  f.player.getInventory().deleteNumber(RECEIPT, 1);
  await search(f);
  assert.equal(holds(f), 1);
});

// The start, the house and the wrong way: rsprox.com 832babad1e2b4c2d95c87d16d32050e7. The Judge's death: 9405d6837b8244138374f753124a1f84 tick 4179.
test("Tomas leaves the castle for this quest and is back there once the Judge of Yama is dead", (t) => {
  const f = h.actor(t, { at: HOUSE, done: ["the_queen_of_thieves"] });
  const at = (stage) => {
    h.quest().setStage(f.player, stage);
    const here = sent(f, TOMAS_AT);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.equal(sent(f, TOMAS_AT), here, `login at stage ${stage}`);
    return here;
  };
  assert.deepEqual([0, 1, 10, 12, 18, 24, 60].map(at), [1, 0, 2, 0, 0, 1, 1]);
});
