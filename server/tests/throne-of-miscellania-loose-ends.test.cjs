// Run after `yarn build`: node --test tests/throne-of-miscellania-loose-ends.test.cjs
// What Throne of Miscellania's courtship and treaty must not lose or give away: a change of heir comes with "Yes, Your
// Majesty." alone, an answer counts after a ring talk left open, an heir who says yes is engaged, and a lost treaty is
// replaced (Wiki transcript, revision 15263296). Real packets, the real map, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const {
  h, setup, actor, start, begin, step, play, varbit, slots, items, progress, BIT, UP_TO, AFFECTION, AFFECTION_VARBIT, TRUSTED,
  VARGAS, ASTRID, SIGRID, BRAND, GOLD_RING, TREATY, AWFUL_ANTHEM, FLOWERS, CAKE, BITS: BITS_KEY,
} = require("./helpers/throne-of-miscellania.cjs");

before(setup);
after(() => h.teardown());

const PARTNER = "throne-of-miscellania:partner", TRUST = "throne-of-miscellania:trust", MARRIED = "throne-of-miscellania:married";
const YES = "Yes, Your Majesty.", NO = "No, I changed my mind.", KNIFE = 946;
const HEIRS = [
  { name: "Princess Astrid", partner: 0, place: ASTRID, other: "Prince Brand" },
  { name: "Prince Brand", partner: 1, place: BRAND, other: "Princess Astrid" },
];
const of = (f, key) => Number(f.player.getAttribute(key)) || 0;
const court = (f) => ({ ...progress(f), partner: of(f, PARTNER), trust: of(f, TRUST), married: of(f, MARRIED), affection: of(f, AFFECTION) });

/** On to another talk: out of the last one, and over to the NPC. */
async function goTo(f, talk) {
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.moveTo(new h.core.Location(...talk.at));
  h.ticks(f, 3);
  await start(f, talk);
}

/** An heir won with a ring, `proposal` the answer to "will you marry me?". */
async function won(t, { partner, place }, proposal) {
  const f = await begin(t, {
    ...place, stage: 10, bits: UP_TO.kiss, items: [GOLD_RING, GOLD_RING], use: 0, attributes: { [PARTNER]: partner, [AFFECTION]: 34 }, picks: ["Yes", proposal],
  });
  await play(f);
  assert.deepEqual([of(f, TRUST), of(f, MARRIED), of(f, AFFECTION)], [1, proposal === "Yes" ? 1 : 0, 40]);
  return f;
}

for (const heir of HEIRS) {
  const { name, partner, other } = heir;
  for (const [when, option, reply, courting] of [
    ["while courting", `I want to earn ${other}'s approval instead.`, "As you wish. Good luck!", (t) =>
      actor(t, { at: VARGAS.at, stage: 10, bits: UP_TO.second, attributes: { [PARTNER]: partner, [AFFECTION]: 20 } })],
    ["once won", `I think ${other} would make the best heir.`, "As you wish. I will pay heed to your recommendation.", (t) => won(t, heir, "Yes")],
  ]) {
    /** The king's talk with `picks`, and what the courtship was before it. */
    const king = async (t, picks) => {
      const f = await courting(t), was = court(f);
      await goTo(f, { ...VARGAS, picks });
      return { f, was };
    };

    test(`from ${name} to the other heir ${when}: "${YES}" changes it, not the choice before`, async (t) => {
      const { f, was } = await king(t, [option, YES]), shown = await play(f, court);
      const menu = shown.findIndex(({ text }) => text.includes(YES));
      assert.ok(menu > 0);
      for (const { text, saw } of shown.slice(0, menu + 1)) assert.deepEqual(saw, was, text);
      assert.equal(shown.at(-1).text, reply);
      const now = court(f);
      assert.deepEqual([now.stage, now.partner, now.trust, now.married, now.affection, now.bits], [10, 1 - partner, 0, 0, 0, 0]);
      assert.deepEqual([varbit(f, TRUSTED), varbit(f, AFFECTION_VARBIT)], [0, 0]);
    });

    test(`from ${name} to the other heir ${when}: "${NO}" keeps everything`, async (t) => {
      const { f, was } = await king(t, [option, NO]), shown = await play(f);
      assert.equal(shown.at(-1).text, "As you wish. I will keep this conversation between us.");
      assert.deepEqual(court(f), was);
    });

    test(`from ${name} to the other heir ${when}: the talk left at any box keeps everything, and so does the next one`, async (t) => {
      for (const boxes of [1, 2, 3, 4]) {
        const { f, was } = await king(t, [option]);
        while (h.shown(f).who !== "menu") await step(f);
        for (let i = 0; i < boxes; i++) await step(f);
        await goTo(f, { ...VARGAS, picks: ["Never mind."] });
        await play(f);
        assert.deepEqual(court(f), was, `${boxes} boxes after the first menu`);
      }
    });
  }
}

test("an answer to the new heir counts after a ring talk with the first one was left open", async (t) => {
  for (const [first, next, answers] of [
    [HEIRS[0], HEIRS[1], ["Be still, my heart."]],
    [HEIRS[1], HEIRS[0], ["Archery is a noble art!"]],
  ]) for (const picks of [[], ["Yes"]]) {
    const f = await begin(t, { ...first.place, stage: 10, bits: UP_TO.kiss, items: [GOLD_RING], use: 0, attributes: { [PARTNER]: first.partner }, picks });
    await play(f);
    assert.equal(h.shown(f).who, "menu", "left open");
    await goTo(f, { ...VARGAS, picks: [`I want to earn ${first.other}'s approval instead.`, YES] });
    await play(f);
    assert.equal(of(f, PARTNER), next.partner);
    // The introduction done, and one topic of the first set left.
    f.player.setAttribute("throne-of-miscellania:bits", BIT.MET | 0b110);
    await goTo(f, { ...next.place, picks: answers });
    const before = of(f, AFFECTION);
    await play(f);
    assert.equal(of(f, AFFECTION) - before, 1, `${next.name}, a ring talk left after ${picks.length} answers`);
    assert.equal(slots(f)[0], GOLD_RING);
  }
});

/** A ring talk left at its first menu ("Yes"/"Goodbye.") or at the proposal ("Yes"/"No") ends as another talk begins. */
const LEFT_AT = [["the gift menu", []], ["the proposal menu", ["Yes"]]];
const ANSWERS = { 0: "Archery is a noble art!", 1: "Be still, my heart." };

for (const heir of HEIRS) for (const [menu, picks] of LEFT_AT) {
  const { name, partner, place } = heir;
  test(`${name}'s ring talk left at ${menu}: the first right answer of the next talk counts`, async (t) => {
    const f = await begin(t, { ...place, stage: 10, bits: UP_TO.kiss, items: [GOLD_RING], use: 0, attributes: { [PARTNER]: partner }, picks });
    await play(f);
    assert.equal(h.shown(f).who, "menu", "left open");
    f.player.setAttribute(BITS_KEY, BIT.MET | 0b110);
    await goTo(f, { ...place, picks: [ANSWERS[partner]] });
    const before = of(f, AFFECTION);
    await play(f);
    assert.equal(of(f, AFFECTION) - before, 1);
    assert.deepEqual([of(f, TRUST), of(f, MARRIED), slots(f).filter((id) => id === GOLD_RING).length], [0, 0, 1], "the ring is still held");
  });

  for (const [between, then] of [
    ["nothing", null],
    ["the king's talk", { ...VARGAS, picks: ["Never mind."] }],
    ["the other heir's talk", { ...HEIRS[1 - partner].place, picks: [] }],
  ]) test(`${name}'s ring talk left at ${menu}, then ${between}: a "Yes" of the flowers talk is not the proposal`, async (t) => {
    const f = await begin(t, { ...place, stage: 10, bits: UP_TO.kiss, items: [GOLD_RING], use: 0, attributes: { [PARTNER]: partner }, picks });
    await play(f);
    if (then) { await goTo(f, then); await play(f); }
    // The flowers are due again, as in the Wiki's first set of talks.
    f.player.setAttribute(BITS_KEY, UP_TO.first);
    f.player.getInventory().adds(FLOWERS, 1);
    const slot = slots(f).indexOf(FLOWERS);
    await goTo(f, { ...place, items: Array(slot).fill(0).concat([FLOWERS]), use: slot, picks: ["Yes"] });
    await play(f);
    assert.deepEqual([of(f, TRUST), of(f, MARRIED), slots(f).filter((id) => id === GOLD_RING).length, slots(f).includes(FLOWERS)], [0, 0, 1, false], "gift taken, ring kept, not engaged");
  });
}

/** The Wiki's talks after the ring is taken without a proposal, before and after the quest: the heir agrees to marry. */
for (const heir of HEIRS) for (const stage of [null, 80, 100]) {
  const { name, place } = heir;
  test(`${name}, who took the ring without a proposal, is engaged by "will you marry me?" ${stage ? `at stage ${stage}` : "at once"}`, async (t) => {
    const f = await won(t, heir, "No");
    if (stage) h.quest().setStage(f.player, stage);
    const was = h.stage(f);
    await goTo(f, { ...place, picks: ["All is well..."] });
    await play(f);
    assert.equal(of(f, MARRIED), 0);
    await goTo(f, { ...place, picks: [`${name}, will you marry me?`] });
    const shown = await play(f);
    assert.match(shown.at(-1).text, /you can tell my father I have agreed to marry you\.$/);
    assert.deepEqual([of(f, MARRIED), h.stage(f), slots(f).filter((id) => id === GOLD_RING).length], [1, was, 1], "engaged, and no second ring is taken");
    await goTo(f, { ...place, picks: [] });
    assert.ok(!(await play(f)).some(({ text }) => text.includes("will you marry me")), "the question is gone");
  });
}
const onFloor = (f, id = TREATY) => h.core.World.getItems().filter((item) => item.getItem().getId() === id && !item.isPendingRemoval()
  && item.getPosition().equals(f.player.getLocation())).length;

/** The lost treaty's talk as the transcript has it; another comes as her last line is continued. */
for (const [pack, filled] of [["room for it", 0], ["a full pack", 28]]) {
  test(`Queen Sigrid makes another treaty for a player with ${pack}`, async (t) => {
    const f = await begin(t, { ...SIGRID, stage: 70, items: Array(filled).fill(KNIFE), picks: [] });
    t.after(() => { for (const item of h.core.World.getItems()) if (item.getItem().getId() === TREATY) item.setPendingRemoval?.(true); });
    const has = () => [f.player.getInventory().getAmount(TREATY), onFloor(f)], shown = await play(f, has);
    assert.deepEqual(shown.map(({ text }) => text).slice(-2), ["I'm afraid I lost it, Your Majesty.", "How silly of you. I'll make you another."]);
    for (const { text, saw } of shown) assert.deepEqual(saw, [0, 0], text);
    assert.deepEqual(has(), filled ? [0, 1] : [1, 0]);
    assert.ok(!f.messages.some(({ text }) => /another copy/.test(text)), "nothing more is said");
    assert.equal(h.stage(f), 70);
  });
}

test("Queen Sigrid keeps the other treaty when the player leaves before her last line is done", async (t) => {
  const f = await begin(t, { ...SIGRID, stage: 70, picks: [] });
  while (!h.shown(f).text.startsWith("How silly")) assert.ok(await step(f));
  const had = items(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  assert.deepEqual(items(f), had);
  await goTo(f, { ...SIGRID, picks: [] });
  await play(f);
  assert.equal(f.player.getInventory().getAmount(TREATY), 1);
});

/** King Vargas offers the change all through the quest and after it; before, he said "As you wish" and kept the first heir. */
for (const heir of HEIRS) for (const [from, stage] of [[20, 30], [30, 30], [70, 80], [80, 80], [90, 90], [100, 100]]) {
  const { name, partner, other, place } = heir;
  test(`from ${name} to the other heir at stage ${from}: the heir changes, the engagement ends and the quest goes on`, async (t) => {
    const f = await won(t, heir, "Yes");
    h.quest().setStage(f.player, from);
    if (from === 70) f.player.getInventory().adds(TREATY, 1); // He takes it, and tells the terms of stage 20, in the same talk.
    const option = `I think ${other} would make the best heir.`;
    await goTo(f, { ...VARGAS, picks: [option, NO] });
    await play(f);
    assert.deepEqual([h.stage(f), of(f, PARTNER), of(f, MARRIED)], [stage, partner, 1], "No keeps everything");
    await goTo(f, { ...VARGAS, picks: [option, YES] });
    assert.match((await play(f)).at(-1).text, /^As you wish\./);
    assert.deepEqual([h.stage(f), of(f, PARTNER), of(f, MARRIED), varbit(f, TRUSTED)], [stage, 1 - partner, 0, 1]);
    if (stage < 100) return;
    await goTo(f, { ...HEIRS[1 - partner].place, picks: [`${other}, will you marry me?`] });
    await play(f);
    assert.equal(of(f, MARRIED), 1, "the new heir can be asked");
    await goTo(f, { ...place, picks: [] });
    assert.ok(!(await play(f)).some(({ text }) => text.includes("marry")), "the first one no longer");
  });
}

/** Both gifts of the prince's courtship (Wiki transcript): "No, I was just showing you." - "Oh, all right." */
for (const [what, gift, due, given] of [["flowers", FLOWERS, UP_TO.first, UP_TO.flowers], ["a cake", CAKE, UP_TO.second, UP_TO.bow]]) {
  test(`Prince Brand takes ${what} as he thanks for the gift, not as the talk opens or for a "No"`, async (t) => {
    const offer = (picks) => ({ ...BRAND, stage: 10, bits: due, items: [KNIFE, gift, gift], use: 1, picks, attributes: { [PARTNER]: 1 } });
    const has = (f) => [f.player.getInventory().getAmount(gift), f.player.getAttribute(BITS_KEY), of(f, AFFECTION)];
    const kept = await begin(t, offer(["No"])), was = has(kept);
    const refused = await play(kept, has);
    assert.equal(refused.at(-1).text, "Oh, all right.");
    for (const { text, saw } of refused) assert.deepEqual(saw, was, text);
    assert.deepEqual(has(kept), was);
    const left = await begin(t, offer([]));
    await play(left);
    left.player.getPacketSender().sendInterfaceRemoval();
    assert.deepEqual(has(left), was, "left at the menu");
    const f = await begin(t, offer(["Yes"])), shown = await play(f, has);
    assert.match(shown.at(-1).text, /^Thank you!/);
    for (const { text, saw } of shown.slice(0, -1)) assert.deepEqual(saw, was, text);
    assert.deepEqual(has(f), [1, given, was[2] + 1]);
    assert.deepEqual(slots(f).slice(0, 3), [KNIFE, -1, gift], "the one that was used");
  });
}

for (const [pack, filled] of [["room for it", 0], ["a full pack", 28]]) {
  test(`Prince Brand gives his anthem to a player with ${pack}`, async (t) => {
    const f = await begin(t, { ...BRAND, stage: 40, items: Array(filled).fill(KNIFE), attributes: { [TRUST]: 1 }, picks: [] });
    t.after(() => { for (const item of h.core.World.getItems()) if (item.getItem().getId() === AWFUL_ANTHEM) item.setPendingRemoval?.(true); });
    await play(f);
    assert.deepEqual([f.player.getInventory().getAmount(AWFUL_ANTHEM), onFloor(f, AWFUL_ANTHEM), h.stage(f)], filled ? [0, 1, 50] : [1, 0, 50]);
  });
}
