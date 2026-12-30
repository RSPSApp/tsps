// Run after `yarn build`: node --test tests/fresh-census-g.test.cjs
// Fresh-census group G: ghostspeak talks (Larran, Raulyn), the cabin boy with
// an emerald lens, Sister Senga's first-time talk, and Juna after the Fractured
// Archive. Controls: worn/held/quest state absent.
// Wiki/dump evidence per case; no recordings checked. Real dispatch, cache and
// map via quest-capture-harness; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "one_small_favour";

const REGIONS = [[3280, 3657], [3424, 9953], [2082, 3926], [3811, 9777], [3252, 9516], [2138, 3891]];
before(() => h.setup(REGIONS, { definitions: true }));
after(() => h.teardown());

async function talk(t, npcId, tile, opts = {}) {
  const f = h.actor(t, { at: [tile[0], tile[1] - 1, tile[2]], stage: 0, ...opts });
  const npc = h.spawn(f, npcId, tile);
  let lines = [];
  for (let attempt = 0; attempt < 4 && !lines.length; attempt++) {
    lines = await h.converse(f, () => h.talk(f, npc));
    if (!lines.length) h.ticks(f, 3);
  }
  return { f, lines };
}

test("Larran speaks plainly through a worn ghostspeak amulet only", async (t) => {
  const plain = await talk(t, 8699, [3280, 3657, 0]);
  assert.ok(!plain.lines.some((line) => line.includes("Do you want something, mortal?")), JSON.stringify(plain.lines));
  const worn = await talk(t, 8699, [3280, 3657, 0], { amulet: true });
  assert.ok(worn.lines.some((line) => line.includes("Do you want something, mortal?")), JSON.stringify(worn.lines));
});

test("Raulyn speaks plainly through a worn ghostspeak amulet only", async (t) => {
  const worn = await talk(t, 5790, [3424, 9953, 3], { amulet: true });
  assert.ok(!worn.lines.some((line) => line.includes("Wooooo")), JSON.stringify(worn.lines));
  assert.ok(worn.lines.length > 0, JSON.stringify(worn.lines));
});

test("cabin boy plays the lens variant only while the player carries or banks an emerald lens", async (t) => {
  const withLens = await talk(t, 3856, [2082, 3926, 0], { items: [9066] });
  assert.ok(withLens.lines.some((line) => line.includes("She---has---no---spell---on---me.")), JSON.stringify(withLens.lines));
  const without = await talk(t, 3856, [2082, 3926, 0]);
  assert.ok(!without.lines.some((line) => line.includes("She---has---no---spell---on---me.")), JSON.stringify(without.lines));

  // A banked lens counts as owned too (the transcript's condition).
  const banked = h.actor(t, { at: [2082, 3925, 0], stage: 0 });
  banked.player.getBanks()[0] = new h.core.Bank(banked.player).resetItems();
  banked.player.getBanks()[0].adds(9066, 1);
  const bankNpc = h.spawn(banked, 3856, [2082, 3926, 0]);
  const bankLines = await h.converse(banked, () => h.talk(banked, bankNpc));
  assert.ok(bankLines.some((line) => line.includes("She---has---no---spell---on---me.")), JSON.stringify(bankLines));

  // Mid-Lunar-Diplomacy (symbols stage) the crew route keeps the cabin boy: no lens variant.
  const lunar = await talk(t, 3856, [2082, 3926, 0], {
    items: [9066], attributes: { "quest.lunar_diplomacy.stage": 110 },
  });
  assert.ok(!lunar.lines.some((line) => line.includes("She---has---no---spell---on---me.")), JSON.stringify(lunar.lines));

  // On the island after landing (Lunar Isle, stage 125) and after the quest, his lens talk applies again, banked lens included.
  for (const stage of [125, 220]) {
    const islandActor = h.actor(t, { at: [2082, 3925, 0], stage: 0, attributes: { "quest.lunar_diplomacy.stage": stage } });
    islandActor.player.getBanks()[0] = new h.core.Bank(islandActor.player).resetItems();
    islandActor.player.getBanks()[0].adds(9066, 1);
    const islandNpc = h.spawn(islandActor, 3856, [2082, 3926, 0]);
    const islandLines = await h.converse(islandActor, () => h.talk(islandActor, islandNpc));
    assert.ok(islandLines.some((line) => line.includes("She---has---no---spell---on---me.")), `stage ${stage}: ${JSON.stringify(islandLines)}`);
  }

  // Aboard ship (his 6162 form) the crew route still answers at the same stages.
  const ship = await talk(t, 6162, [2138, 3891, 3], {
    items: [9066], attributes: { "quest.lunar_diplomacy.stage": 110 },
  });
  assert.ok(ship.lines.length > 0, "the shipboard talk plays");
  assert.ok(!ship.lines.some((line) => line.includes("She---has---no---spell---on---me.")), JSON.stringify(ship.lines));
});

test("Sister Senga's first talk branches on normal Nightmare kills, then goes standard", async (t) => {
  const f = h.actor(t, { at: [3811, 9776, 1], stage: 0 });
  const npc = h.spawn(f, 9473, [3811, 9777, 1]);
  const { varbits } = require("../plugins/bosses/nightmare/Common.Nightmare").data;
  const sent = [];
  const sender = f.player.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => { sent.push([id, value]); return sendVarbit(id, value); };
  let noKills = [];
  for (let attempt = 0; attempt < 4 && !noKills.length; attempt++) {
    noKills = await h.converse(f, () => h.talk(f, npc), ["No."]);
    if (!noKills.length) h.ticks(f, 3);
  }
  sender.sendVarbit = sendVarbit;
  assert.ok(noKills.some((line) => line.includes("do not have the abilities")), JSON.stringify(noKills));
  // Completing the introduction sets both client intro varbits this session, as login sync would.
  assert.ok(sent.some(([id, value]) => id === varbits.phosaniSkipIntro && value === 1), JSON.stringify(sent));
  assert.ok(sent.some(([id, value]) => id === varbits.phosaniIntro && value === 1), JSON.stringify(sent));
  assert.equal(f.player.getAttribute("nightmare:phosani-intro"), true, "the introduction is saved too");
  const kills = await talk(t, 9473, [3811, 9777, 1], { attributes: { "nightmare:kills": 1 } });
  assert.ok(kills.lines.some((line) => line.includes("Be warned though. If you enter, you enter alone.")), JSON.stringify(kills.lines));
});

test("Juna after the Fractured Archive turns to Ocellus on her first talk", async (t) => {
  // Juna is a loc (3193, plane 2 by the chasm), not the NPC standing in for her chat head.
  const f = h.actor(t, { at: [3251, 9516, 2], stage: 0, done: ["the_fractured_archive", "tears_of_guthix"] });
  h.ticks(f, 2);
  const lines = await h.converse(f, () => h.clickObject(f, 3193, [3252, 9516]));
  assert.ok(lines.some((line) => line.includes("Does the name Ocellus mean anything")), JSON.stringify(lines));
});
