// Run after `yarn build`: node --test tests/porcine-of-interest-scroll.test.cjs
//
// The completion scroll of A Porcine of Interest and Spria's offer after it, as public rsprox.com recordings
// on normal worlds show them (docs/quests/a-porcine-of-interest/README.md). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const [BOUNTY_COLLECTED, COMPLETE] = [8, 9];
const SCROLL = 153, uid = (child) => (SCROLL << 16) | child;
const [TITLE, ITEM, CLOSE] = [uid(4), uid(5), uid(16)];
const REWARDS = Array.from({ length: 7 }, (_, i) => uid(9 + i));
const [FOOT, JINGLE] = [24944, 152];
const SPRIA = 10434, HOUSE = [3091, 3265, 0], BY_SPRIA = [3091, 3266, 0];
const LAST_LINE = "We may have to monitor that lair from time to time to keep their population in check.";
const OFFER = "By the way, you seem to have a natural talent for killing monsters. Would you like a new slayer task now?";

before(async () => {
  h.key = "a_porcine_of_interest";
  await h.setup([[3086, 3251]], { definitions: true });
});
after(h.teardown);

function meet(t) {
  const f = h.actor(t, { stage: BOUNTY_COLLECTED, at: BY_SPRIA, done: [] });
  const sender = f.player.getPacketSender();
  f.positions = [];
  f.jingles = [];
  f.energies = [];
  for (const [name, list] of [["sendInterfacePosition", f.positions], ["sendJingle", f.jingles]]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { list.push(args); return send(...args); };
  }
  const sendEnergy = sender.sendRunEnergy.bind(sender);
  sender.sendRunEnergy = () => { f.energies.push(f.player.getRunEnergy()); return sendEnergy(); };
  return { f, spria: h.spawn(f, SPRIA, HOUSE) };
}

/** Talks to Spria up to her last line before the reward. */
async function toLastLine(f, spria) {
  await h.talk(f, spria);
  for (let i = 0; i < 20 && h.shown(f)?.text !== LAST_LINE; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, LAST_LINE);
}

async function finish(t) {
  const { f, spria } = meet(t);
  await toLastLine(f, spria);
  f.player.setRunEnergy(40);
  f.energies.length = 0;
  f.calls.length = 0;
  await h.continueLine(f);
  return { f, spria };
}

const close = (f) => f.connection.dispatch([{ type: "interface_close" }]);
const offers = (f) => f.said.filter(({ text }) => text === OFFER).length;

// f63dde9689ae49f994b8686b3d13c38a t7423, 657b862185944d3ca694360fa98f96e1 t1172, 554f05c8cb2a47e583ba6ae4fca47675 t1414,
// c5626bac1a624b5ba2c357712bce254c t6407, 1c2f1fe142bd49ffa18ac4313701507b t5900
test("the scroll opens as her last line is continued, with the recorded lines, item and jingle", async (t) => {
  const { f } = await finish(t);
  assert.equal(h.stage(f), COMPLETE);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  assert.equal(h.shown(f), null, "her chatbox is gone");
  const text = (target) => f.calls.findLast(({ name, args }) => name === "sendString" && args[1] === target)?.args[0];
  assert.equal(text(TITLE), "You have completed A Porcine of Interest!");
  assert.deepEqual(REWARDS.map(text), ["1 Quest Point", "1,000 Slayer XP", "30 Slayer Reward Points", "Some Reinforced Goggles", "", "", ""]);
  const [, item, zoom] = f.calls.find(({ name, args }) => /^sendItemOnInterface/.test(name) && args[0] === ITEM).args;
  assert.deepEqual([item, zoom], [FOOT, 400]);
  assert.deepEqual(f.positions, [[ITEM, 78, 128]]);
  assert.deepEqual(f.jingles.map(([id]) => id), [JINGLE]);
  assert.equal(f.player.getRunEnergy(), 100, "the run energy is refilled");
  assert.ok(f.energies.includes(100), "and the client is told");
});

// 554f05c8cb2a47e583ba6ae4fca47675 t1414-1427
test("her task offer comes as the scroll closes, once, and stays up", async (t) => {
  const { f } = await finish(t);
  h.ticks(f, 6);
  assert.equal(h.shown(f), null, "nothing while the scroll is up");
  await close(f);
  h.tick(f);
  assert.equal(h.shown(f)?.text, OFFER);
  h.ticks(f, 5);
  assert.equal(h.shown(f)?.text, OFFER, "a level-up does not take it away");
  await close(f);
  h.ticks(f, 8);
  assert.equal(offers(f), 1);
});

test("the scroll's own button gives the offer too, and a late one leaves it up", async (t) => {
  const { f } = await finish(t);
  const button = () => f.connection.dispatch([{ type: "widget_action", widgetId: CLOSE, slot: -1, itemId: -1, option: "Close", buttonNum: 1, action: 1 }]);
  assert.deepEqual([f.player.getInterfaceId(), h.shown(f)], [SCROLL, null], "the scroll is up, and no offer yet");
  await button();
  h.tick(f);
  assert.equal(h.shown(f)?.text, OFFER);
  await button();
  h.tick(f);
  assert.equal(h.shown(f)?.text, OFFER);
  assert.equal(offers(f), 1);
});

test("a player with a Slayer task is offered none", async (t) => {
  const { f, spria } = meet(t);
  await toLastLine(f, spria);
  const request = { player: f.player, master: "Spria", npcId: SPRIA, definitionId: SPRIA, npcName: "Spria", line: null };
  h.PM.emitCustomEvent("slayer:assignment", request);
  assert.ok(request.line);
  await h.continueLine(f);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  await close(f);
  h.ticks(f, 3);
  assert.equal(offers(f), 0);
});

test("logging out under the scroll leaves nothing behind", async (t) => {
  const { f } = await finish(t);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.core.World.getPlayers().remove(f.player);
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.equal(offers(f), 0);
  assert.equal(h.shown(f), null);
  h.core.World.getPlayers().add(f.player);
});
