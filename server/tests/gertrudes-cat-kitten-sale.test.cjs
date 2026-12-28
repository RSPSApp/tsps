// Run after `yarn build`: node --test tests/gertrudes-cat-kitten-sale.test.cjs
//
// Another kitten from Gertrude after the quest, as rsprox.com 80cba5f127af4c4386b941ff3c5959b6 ticks 190-221,
// e0026b105b1d48278e5baae56c8e26da ticks 3933-3969 and 6cbc34148cb44d7a987e99ce44e5965a ticks 3009-3044 show it
// (revision 243, normal worlds), and, with Ratcatchers complete, rsprox.net 3219 (revision 232, normal world). Real packets and every plugin; the heads are read from the bytes the client is sent.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");

const GERTRUDE = 3500, COINS = 995, COMPLETE = 6;
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const RATCATCHERS_COMPLETE = 22;
const ASKS_RATCATCHERS = [["PLAYER", 567, "Hello again."], ["Gertrude", 555, "Did you ever get to talk to those ratcatchers I told you about?"],
  ["PLAYER", 588, "Yes, they were... interesting..."], ["Gertrude", 567, "Well, my dear. Is there anything I can do for you?"]];
const RAISING = ["Gertrude", 590, "Aren't you still raising that other kitten? Only once it's fully grown and it no longer needs your attention will I let you have another kitten."];
const BOX = "Gertrude gives you another kitten.";
const MORE = "Do you have any more kittens?", BYE = "I'll be off. See you another time.";
const FIRST = [["PLAYER", 567, "Hello again."], ["Gertrude", 567, "Is there anything I can do for you?"]];
const PRICE = [["PLAYER", 567, MORE], ["Gertrude", 568, "Indeed I have. They are 100 coins each, do you want one?"]];
const SOLD = [["PLAYER", 567, "Yes please."], ["Gertrude", 567, "Okay then, here you go."], ["PLAYER", 567, "Thanks."]];

before(async () => {
  h.key = "gertrudes_cat";
  await h.setup([[3150, 3410]], { definitions: true });
});
after(h.teardown);

function buyer(t, coins = 100, stage = COMPLETE) {
  const f = h.actor(t, { stage, at: [3149, 3412, 0], done: [] });
  if (coins) f.player.getInventory().adds(COINS, coins);
  const session = f.player.getSession();
  const send = session.sendClientPacket.bind(session);
  f.sent = [];
  session.sendClientPacket = (packet) => { f.sent.push(Buffer.from(packet)); return send(packet); };
  f.kittenSaid = [];
  const say = h.core.NPC.prototype.forceChat;
  t.mock.method(h.core.NPC.prototype, "forceChat", function (text) {
    if (this.getOwner?.() === f.player) f.kittenSaid.push([f.tick, text]);
    return say.call(this, text);
  });
  f.gertrude = h.spawn(f, GERTRUDE, [3149, 3413, 0]);
  return f;
}

async function lines(f, expected) {
  for (const [who, animation, words] of expected) {
    const line = h.shown(f);
    assert.deepEqual([line?.who, line?.text], [who, words]);
    const packet = encodeWidgetSetAnimation(who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD, animation);
    assert.ok(f.sent.some((sent) => sent.equals(packet)), `animation ${animation}: ${words}`);
    f.sent.length = 0;
    await h.continueLine(f);
  }
}
const follower = (f) => { const request = { player: f.player, pet: null }; h.PM.emitCustomEvent("pets:current", request); return request.pet; };
const kittenOption = (f) => {
  const op = f.gertrude.getCurrentDefinition(f.player).getActions().indexOf("Kitten") + 1;
  assert.ok(op > 0);
  return h.talk(f, f.gertrude, op);
};
const coins = (f) => f.player.getInventory().getAmount(COINS);

test("the sale: her words, every head, and one \"Miaow!\" as the kitten comes with the box", async (t) => {
  const f = buyer(t);
  await h.talk(f, f.gertrude);
  await lines(f, FIRST);
  assert.equal(h.shown(f).text, `${MORE}|${BYE}`);
  await h.choose(f, MORE);
  await lines(f, PRICE);
  assert.equal(h.shown(f).text, "Yes please.|No thanks.");
  await h.choose(f, "Yes please.");
  await lines(f, SOLD.slice(0, -1));
  assert.deepEqual([coins(f), follower(f)], [100, null], "nothing changes hands before the last line is continued");
  await lines(f, SOLD.slice(-1));
  const box = f.tick;
  assert.equal(h.shown(f).text, BOX);
  assert.equal(coins(f), 0);
  assert.equal(follower(f)?.getDefinition().getName(), "Kitten");
  h.ticks(f, 6);
  assert.deepEqual(f.kittenSaid.map(([, text]) => text), ["Miaow!"]);
  assert.equal(f.kittenSaid[0][0], box, "on the box's own tick");
});

test("with Ratcatchers complete she asks after the ratcatchers first, and the sale goes on the same", async (t) => {
  const f = buyer(t);
  h.quest("ratcatchers").setStage(f.player, RATCATCHERS_COMPLETE);
  await h.talk(f, f.gertrude);
  await lines(f, ASKS_RATCATCHERS); // 3219 ticks 12559-12562
  await h.choose(f, MORE);
  await lines(f, PRICE);
  await h.choose(f, "Yes please.");
  await lines(f, SOLD);
  assert.deepEqual([h.shown(f).text, coins(f), f.kittenSaid.map(([, text]) => text)], [BOX, 0, ["Miaow!"]]);
  await h.continueLine(f);
  await h.talk(f, f.gertrude); // ticks 11687-11697: a kitten is being raised
  await lines(f, ASKS_RATCATCHERS);
  await h.choose(f, MORE);
  await lines(f, [["PLAYER", 567, MORE], RAISING]);
  assert.equal(h.shown(f), null);
});

test("short of coins in the talk, as 3219 ticks 12437-12439", async (t) => {
  const f = buyer(t, 99);
  await h.talk(f, f.gertrude);
  await lines(f, FIRST);
  await h.choose(f, MORE);
  await lines(f, [...PRICE, ["PLAYER", 589, "Oops, looks like I'm a bit short. I'll have to come back later."]]);
  assert.deepEqual([h.shown(f), coins(f), follower(f)], [null, 99, null]);
});

test("the right-click Kitten option refuses without coins, and while a kitten is raised, with her heads", async (t) => {
  const f = buyer(t, 99);
  await kittenOption(f);
  await lines(f, [["Gertrude", 610, "I'll want 100 coins for a kitten."]]); // 3219 tick 12513
  assert.deepEqual([coins(f), follower(f)], [99, null]);
  f.player.getInventory().adds(COINS, 1);
  await kittenOption(f);
  await h.continueLine(f);
  f.sent.length = 0;
  await kittenOption(f);
  await lines(f, [RAISING]);
});

test("the right-click Kitten option hands one over the same way", async (t) => {
  const f = buyer(t);
  await kittenOption(f);
  assert.equal(h.shown(f).text, BOX);
  h.ticks(f, 6);
  assert.deepEqual([coins(f), f.kittenSaid.map(([, text]) => text)], [0, ["Miaow!"]]);
});

test("a kitten sent off, or a logout, right after the sale says nothing more and throws nothing", async (t) => {
  for (const leave of [(f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }), (f) => h.core.World.getNpcs().remove(follower(f))]) {
    const f = buyer(t);
    const errors = t.mock.method(console, "error");
    await kittenOption(f);
    leave(f);
    h.ticks(f, 4);
    assert.ok(f.kittenSaid.length <= 1);
    assert.equal(errors.mock.callCount(), 0, String(errors.mock.calls[0]?.arguments));
    errors.mock.restore();
  }
});

test("the heads stay on her page: the same words elsewhere are untouched", (t) => {
  const f = buyer(t);
  const head = (page, player) => {
    const line = { player: f.player, npc: f.gertrude, npcId: GERTRUDE, step: { player }, text: player, playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", line);
    return line.expression;
  };
  // Elsewhere these words have whatever head the shared table of recorded lines gives them, or none.
  const shared = require("../plugins/quests/data/chathead-animations.json").player;
  assert.deepEqual([head("Gertrude", "Thanks."), head("Bob", "Thanks."), head("Gertrude", "Yes please."), head("Bob", "Yes please.")], [567, shared["Thanks."], 567, shared["Yes please."]]);
  assert.notEqual(shared["Thanks."], 567, "her own head differs from the shared one, so this tells them apart");
  assert.equal(head("Gertrude's Cat", "Hello again."), 588, "the quest's own page keeps the head it had: not recorded");
});
