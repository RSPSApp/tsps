// Run after `yarn build`: node --test tests/gertrudes-cat-boys.test.cjs
//
// The first talk with Shilop or Wilough, as seven public rsprox.com recordings on normal worlds show it: alone the
// clicked boy says every line and takes the coins with the box; with his brother in sight the brother chips in and the
// coins go with the last line. Each boy stands where that recording has him as the talk opens. Real packets, map,
// dialogue and plugins; the heads and their animations are read from the bytes the client is sent.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetSetAnimation, encodeWidgetSetNpcHead } = require("../dist/net/protocol/ClientProtocol");

const [SHILOP, WILOUGH] = [3501, 3503];
const NAME = { [SHILOP]: "Shilop", [WILOUGH]: "Wilough" };
const COINS = 995;
const [STARTED, PAID] = [1, 2];
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const [ME, HIM, BROTHER] = ["me", "him", "brother"];
const TELL = "What will make you tell me?", PAY = "Okay then, I'll pay.", REFUSE = "I'm not paying you a penny.";
const HURT = "Tell me sonny, or I will hurt you.";

/** [who, head animation, words] of each line, up to the menu and after each pick. */
const ALONE = {
  opening: [
    [ME, 588, "Hello there, I've been looking for you."],
    [HIM, 575, "I didn't mean to take it! I just forgot to pay."],
    [ME, 575, "What? I'm trying to help your mum find Fluffs."],
    [HIM, 590, "Ohh...well, in that case I might be able to help. Fluffs followed me to my secret play area, I haven't seen her since."],
    [ME, 588, "Where is this play area?"],
    [HIM, 588, "If I told you that, it wouldn't be a secret."],
  ],
  never: "Well never mind, it's Fluffs' loss.",
  price: [
    [ME, 588, TELL],
    [HIM, 588, "Well...now you ask, I am a bit short on cash."],
    [ME, 562, "How much?"],
    [HIM, 567, "100 coins should cover it."],
    [ME, 614, "100 coins! Why should I pay you?"],
    [HIM, 589, "You shouldn't, but I won't help otherwise. I never liked that cat anyway, so what do you say?"],
  ],
  paid: [
    [ME, 588, "There you go, now where did you see Fluffs ?"],
    [HIM, 590, "I play at an abandoned lumber mill to the north east. Just beyond the Jolly Boar Inn. I saw Fluffs running around in there."],
    [ME, 588, "Anything else?"],
    [HIM, 589, "Well, you'll have to find the broken fence to get in. I'm sure you can manage that."],
  ],
};
const TOGETHER = {
  opening: [
    ...ALONE.opening.slice(0, 3),
    [BROTHER, 589, "I might be able to help. Fluffs followed me to our secret play area and I haven't seen her since."],
    [ME, 588, "Where is this play area?"],
    [BROTHER, 588, "If I told you that, it wouldn't be a secret."],
  ],
  never: "Well never mind, it's Fluffs loss.",
  price: [
    [ME, 588, TELL],
    [BROTHER, 588, "Well...now you ask, I am a bit short on cash."],
    [ME, 562, "How much?"],
    [BROTHER, 588, "10 coins."],
    [HIM, 614, "10 coins?!"],
    [HIM, 592, "I'll handle this."],
    [HIM, 567, "100 coins should cover it."],
    [ME, 614, "100 coins! Why should I pay you?"],
    [HIM, 589, "You shouldn't, but we won't help otherwise. We never liked that cat anyway, so what do you say?"],
  ],
  paid: [
    [ME, 588, "There you go, now where did you see Fluffs?"],
    [BROTHER, 590, "We play at an abandoned lumber mill to the north east. Just beyond the Jolly Boar Inn. I saw Fluffs running around in there."],
    [ME, 588, "Anything else?"],
    [HIM, 589, "Well, you'll have to find the broken fence to get in. I'm sure you can manage that."],
  ],
};

/** [recording and tick the talk opens, clicked boy, his tile, his brother's tile, the player's tile, the talk]. */
const RECORDED = [
  ["bc9ac9144ffa421585e144ea3511429f 944", SHILOP, [3222, 3436], [3219, 3437], [3221, 3436], ALONE],
  ["4dfe341f46a8418e9538f71cb8ec6564 9089", SHILOP, [3221, 3436], [3219, 3437], [3221, 3435], ALONE],
  ["d1e95306cf6a48ca9716ec84bde90087 408", SHILOP, [3220, 3432], [3223, 3437], [3220, 3433], ALONE],
  ["f580d17cd2a646819c3e4574a06fbf7f 2958", SHILOP, [3221, 3436], [3222, 3436], [3221, 3435], TOGETHER],
  ["b3ad9e0e3b004712aa75126a9c0300e8 1336", SHILOP, [3220, 3433], [3222, 3435], [3220, 3434], TOGETHER],
  ["734ba552922f49e581c0b293a7f2b3f1 481", WILOUGH, [3222, 3437], [3222, 3434], [3222, 3436], TOGETHER],
  ["7f956b11db934176b73f133eb84d4960 9129", WILOUGH, [3222, 3434], [3221, 3434], [3222, 3435], TOGETHER],
];

before(async () => {
  h.key = "gertrudes_cat";
  await h.setup([[3221, 3435]], { definitions: true });
});
after(h.teardown);

function meet(t, clicked, his, brothers, mine, coins = 150) {
  const f = h.actor(t, { stage: STARTED, at: [...mine, 0], done: [] });
  if (coins) f.player.getInventory().adds(COINS, coins);
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  f.sent = [];
  session.sendClientPacket = (packet) => { f.sent.push(Buffer.from(packet)); return send(packet); };
  f.clicked = clicked;
  f.boy = h.spawn(f, clicked, [...his, 0]);
  f.brother = brothers && h.spawn(f, clicked === SHILOP ? WILOUGH : SHILOP, [...brothers, 0]);
  return f;
}

/** The lines up to the next menu, box or the end, each checked for its speaker, name and the head's animation. */
async function lines(f, expected) {
  for (const [who, animation, words] of expected) {
    const line = h.shown(f);
    assert.equal(line?.text, words);
    const id = who === HIM ? f.clicked : f.clicked === SHILOP ? WILOUGH : SHILOP;
    assert.equal(line.who, who === ME ? "PLAYER" : NAME[id], words);
    const got = (packet) => f.sent.some((sent) => sent.equals(packet));
    if (who !== ME) assert.ok(got(encodeWidgetSetNpcHead(NPC_HEAD, id)), `${NAME[id]}'s head: ${words}`);
    assert.ok(got(encodeWidgetSetAnimation(who === ME ? PLAYER_HEAD : NPC_HEAD, animation)), `animation ${animation}: ${words}`);
    f.sent.length = 0;
    await h.continueLine(f);
  }
}
const coins = (f) => f.player.getInventory().getAmount(COINS);

async function open(f, talk) {
  await h.talk(f, f.boy);
  await lines(f, talk.opening);
  assert.equal(h.shown(f).text, [HURT, TELL, talk.never].join("|"));
}

async function toCoins(f, talk) {
  await open(f, talk);
  await h.choose(f, TELL);
  await lines(f, talk.price);
  assert.equal(h.shown(f).text, `${REFUSE}|${PAY}`);
  await h.choose(f, PAY);
  await lines(f, [[ME, 588, PAY]]);
  assert.equal(h.shown(f).text, "You give the lad 100 coins.");
}

async function payment(f, talk) {
  await toCoins(f, talk);
  const before = [h.stage(f), coins(f)];
  await h.continueLine(f);
  await lines(f, talk.paid.slice(0, -1));
  const last = [h.stage(f), coins(f)];
  await lines(f, talk.paid.slice(-1));
  assert.equal(h.shown(f), null, "the talk is over");
  return { before, last, after: [h.stage(f), coins(f)] };
}

for (const [recording, clicked, his, brothers, mine, talk] of RECORDED) {
  test(`${NAME[clicked]} ${talk === ALONE ? "alone" : "with his brother in sight"}: ${recording}`, async (t) => {
    const seen = await payment(meet(t, clicked, his, brothers, mine), talk);
    const unpaid = [STARTED, 150], paid = [PAID, 50];
    assert.deepEqual(seen, talk === ALONE ? { before: paid, last: paid, after: paid } : { before: unpaid, last: unpaid, after: paid });
  });
}

test("Wilough alone (inferred): Shilop's lines alone, from Wilough", async (t) => {
  assert.deepEqual(await payment(meet(t, WILOUGH, [3222, 3434], null, [3222, 3435]), ALONE), { before: [PAID, 50], last: [PAID, 50], after: [PAID, 50] });
});

test("the choice is made as the talk opens: a brother who walks up or off later changes nothing", async (t) => {
  const alone = meet(t, SHILOP, [3222, 3436], [3219, 3437], [3221, 3436]);
  await h.talk(alone, alone.boy);
  alone.brother.moveTo(new h.core.Location(3222, 3435, 0));
  await lines(alone, ALONE.opening);
  const together = meet(t, SHILOP, [3221, 3436], [3222, 3436], [3221, 3435]);
  // The first pair is still in the square: the brother in sight of this Shilop is its own.
  await h.talk(together, together.boy);
  together.brother.moveTo(new h.core.Location(3219, 3432, 0));
  await lines(together, TOGETHER.opening);
});

test("threats, the refusal and the shrug keep each talk's words, with Shilop clicked beside Wilough", async (t) => {
  const start = async () => { const f = meet(t, SHILOP, [3221, 3436], [3222, 3436], [3221, 3435]); await open(f, TOGETHER); return f; };
  let f = await start();
  await h.choose(f, HURT);
  await lines(f, [[ME, 614, HURT], [BROTHER, 596, "W..wh..what?! Y..you wouldn't! A young lad like me!"],
    [HIM, 615, "If you want to hurt my brother you'll first have to get by me!"]]);
  assert.equal(h.shown(f).text, "You decide it's best not to hurt the boy.");
  f = await start();
  await h.choose(f, TELL);
  await lines(f, TOGETHER.price);
  await h.choose(f, REFUSE);
  await lines(f, [[ME, 614, REFUSE], [HIM, 562, "Okay then, I'll find another way to make money."]]);
  f = await start();
  await h.choose(f, TOGETHER.never);
  await lines(f, [[ME, 562, "Well, never mind, it's Fluffs loss."], [BROTHER, 562, "I'm sure my mum will get over it."]]);
  assert.deepEqual([h.stage(f), coins(f)], [STARTED, 150]);
});

test("Shilop beside Wilough: walking off, or losing the coins, before the last line pays nothing; paying is once", async (t) => {
  const start = async () => { const f = meet(t, SHILOP, [3221, 3436], [3222, 3436], [3221, 3435]); await toCoins(f, TOGETHER); await h.continueLine(f); return f; };
  let f = await start();
  await f.connection.dispatch([{ type: "move", worldX: 3220, worldY: 3434, modifierFlags: 0, run: false }]);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null, "the walk closed the talk");
  assert.deepEqual([h.stage(f), coins(f)], [STARTED, 150]);
  f = await start();
  f.player.getInventory().deleteNumber(COINS, 100);
  await lines(f, TOGETHER.paid);
  assert.deepEqual([h.stage(f), coins(f)], [STARTED, 50]);
  f = await start();
  await lines(f, TOGETHER.paid);
  assert.deepEqual([h.stage(f), coins(f)], [PAID, 50]);
  await h.converse(f, () => h.talk(f, f.boy));
  assert.deepEqual([h.stage(f), coins(f)], [PAID, 50]);
});
