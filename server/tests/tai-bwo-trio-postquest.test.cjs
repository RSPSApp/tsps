// Run after `yarn build`: node --test tests/tai-bwo-trio-postquest.test.cjs
// Tai Bwo Wannai Trio: with the quest complete, Tinsay (4701 at (2764, 2976, 0)) and Tamayu
// (4703 at (2523, 4567, 0)) play their post-quest subsequent talks, Lubufu (4707 at
// (2770, 3169, 0)) greets his apprentice, and a Lubufu who refused the apprenticeship gets
// his own page's angry after-quest line instead of the mid-quest re-offer. Mid-quest
// controls pin the re-offer and Tinsay's first talk. Real dispatch, cache and map; no
// client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "tai_bwo_wannai_trio";

const TINSAY = 4701, TAMAYU = 4703, LUBUFU = 4707;
before(() => h.setup([[2763, 2976], [2522, 4567], [2769, 3169]], { definitions: true }));
after(() => h.teardown());

async function talk(t, id, tile, { stage, attributes = {}, picks = [] }) {
  const f = h.actor(t, { at: [tile[0] - 1, tile[1], tile[2]], stage, attributes });
  const npc = h.spawn(f, id, tile);
  assert.equal(npc.getContentId?.(f.player) ?? npc.getId?.(), id);
  return h.converse(f, () => h.talk(f, npc), picks);
}

test("after the quest Tinsay (claimed) is just passing through", async (t) => {
  const lines = await talk(t, TINSAY, [2764, 2976, 0], {
    stage: h.quest().completionValue,
    attributes: { "quest.tai_bwo_wannai_trio.tinsay": 8 },
  });
  assert.ok(lines.some((line) => line.includes("Hello, Tinsay.")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("Just passing through.")), JSON.stringify(lines));
});

test("after the quest Tamayu (claimed) offers his spears", async (t) => {
  const lines = await talk(t, TAMAYU, [2523, 4567, 0], {
    stage: h.quest().completionValue,
    attributes: { "quest.tai_bwo_wannai_trio.tamayu": 5 },
  });
  assert.ok(lines.some((line) => line.includes("Hello, Tamayu, first son of Timfraku.")), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.includes("creating spears. Would you like to buy some?")), JSON.stringify(lines));
});

test("after the quest Lubufu greets his apprentice", async (t) => {
  const lines = await talk(t, LUBUFU, [2770, 3169, 0], {
    stage: h.quest().completionValue,
    attributes: { "quest.tai_bwo_wannai_trio.lubufu": 31 },
  });
  assert.ok(lines.some((line) => line.includes("How fares my apprentice?")), JSON.stringify(lines));
});

test("after the quest Lubufu who was refused apprenticeship is angry, no re-offer", async (t) => {
  const lines = await talk(t, LUBUFU, [2770, 3169, 0], {
    stage: h.quest().completionValue,
    attributes: { "quest.tai_bwo_wannai_trio.lubufu": 28 },
  });
  assert.ok(lines.some((line) => line.includes("You deceived me you confoundering dolt!")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Have you changed your mind yet?")), JSON.stringify(lines));
});

for (const progress of [0, 25, 27]) {
  test(`after the quest Lubufu at progress ${progress} (never apprenticed) is angry too`, async (t) => {
    const lines = await talk(t, LUBUFU, [2770, 3169, 0], {
      stage: h.quest().completionValue,
      attributes: { "quest.tai_bwo_wannai_trio.lubufu": progress },
    });
    assert.ok(lines.some((line) => line.includes("You deceived me you confoundering dolt!")), JSON.stringify(lines));
    assert.ok(!lines.some((line) => line.includes("Have you changed your mind yet?")), JSON.stringify(lines));
    assert.ok(!lines.some((line) => line.includes("Watch where you're going")), JSON.stringify(lines));
  });
}

test("after the quest Lubufu at progress 0 writes no progress on repeated talks", async (t) => {
  const f = h.actor(t, { at: [2769, 3169, 0], stage: h.quest().completionValue, attributes: { "quest.tai_bwo_wannai_trio.lubufu": 0 } });
  const npc = h.spawn(f, LUBUFU, [2770, 3169, 0]);
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 10 && f.player.busy(); j++) h.tick(f);
    const before = f.messages.length;
    const lines = await h.converse(f, () => h.talk(f, npc));
    const heard = [...lines, ...f.messages.slice(before).map((m) => m.text)];
    assert.ok(heard.some((line) => line.includes("You deceived me you confoundering dolt!")), JSON.stringify(heard));
    for (let j = 0; j < 5; j++) h.tick(f);
  }
  assert.equal(Number(f.player.getAttribute("quest.tai_bwo_wannai_trio.lubufu")) || 0, 0);
});

test("control: mid-quest Lubufu who refused still gets the re-offer", async (t) => {
  const lines = await talk(t, LUBUFU, [2770, 3169, 0], {
    stage: 5,
    attributes: { "quest.tai_bwo_wannai_trio.lubufu": 28 },
  });
  assert.ok(lines.some((line) => line.includes("Have you changed your mind yet?")), JSON.stringify(lines));
});

test("control: mid-quest Tinsay opens with Braaar", async (t) => {
  const lines = await talk(t, TINSAY, [2764, 2976, 0], { stage: 3 });
  assert.ok(lines.some((line) => line.includes("Braaar! Tinsay's the name!")), JSON.stringify(lines));
});
