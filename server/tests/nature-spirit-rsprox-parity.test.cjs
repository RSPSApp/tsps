// Run after `yarn build`: node --test tests/nature-spirit-rsprox-parity.test.cjs
//
// Nature Spirit against the public rsprox.com recordings that play the quest (docs/quests/nature-spirit/README.md lists
// them). Real Player, PlayerSession and ClientConnection, the real plugins, cache and map; talks and clicks are packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "nature_spirit";
const IN_GROTTO = [3442, 9739, 0]; // where the water is searched from
const WATER = [3441, 9740];
const SCROLL_GROUP = 153;
const SCROLL_CLOSE = (SCROLL_GROUP << 16) | 16;
const FAREWELL = "Welcome to my Altar to Nature! Farewell my friend, and keep those Ghasts at bay!";

let I, N, O;
before(async () => {
  await h.setup([[3440, 3337], [3442, 9739], [3439, 9894], [3406, 3390], [3444, 3458]], { definitions: true });
  ({ ItemIdentifiers: I, NpcIdentifiers: N, ObjectIdentifiers: O } = h.core);
});
after(h.teardown);

const actor = (t, options) => h.actor(t, { amulet: true, done: [], at: IN_GROTTO, ...options });
const npcs = (f, ids) => [...h.core.World.getNpcs()].filter((npc) => npc && ids.includes(npc.getId()) && npc.getOwner?.() === f.player);
const tileOf = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY(), mobile.getLocation().getZ()];

/** Continues (or waits) until a line starting `text` is up; menus must be answered by the test. */
async function until(f, text, limit = 80) {
  for (let i = 0; i < limit; i++) {
    const line = h.shown(f);
    if (line?.text.startsWith(text) || (line?.who === "menu" && line.text.includes(text))) return f.tick;
    if (line && line.who !== "menu") await h.continueLine(f);
    else h.tick(f);
  }
  return assert.fail(`"${text}" never showed; said: ${JSON.stringify(f.said.slice(-6))}`);
}

/** Every star sent from now on: where from, where to and its last client cycle. */
function recordStars(t) {
  const stars = [];
  const send = h.core.Projectile.prototype.sendProjectile;
  h.core.Projectile.prototype.sendProjectile = function recordStar() {
    stars.push([this.start.getX(), this.start.getY(), this.getTiming().endCycleOffset]);
    return send.call(this);
  };
  t.after(() => { h.core.Projectile.prototype.sendProjectile = send; });
  return stars;
}

/** The quest is one talk from its end: plays that talk up to the altar scene and returns the tick it starts on. */
async function finishQuest(t, options = {}) {
  const f = actor(t, { stage: 105, ...options });
  await h.clickObject(f, O.GROTTO_2, WATER);
  await until(f, "Many thanks my friend, you have completed your quest!");
  await h.continueLine(f);
  return f;
}

const closeScroll = (f) => h.dispatch(f, { type: "widget_action", groupId: SCROLL_GROUP, widgetId: SCROLL_CLOSE, slot: -1, itemId: -1, opId: 1, childIndex: -1 });

test("the farewell comes a tick after the scroll is closed, with the level-ups held until it is continued (b63de824 t3851-3861)", async (t) => {
  const f = await finishQuest(t);
  h.ticks(f, 9);
  assert.equal(h.stage(f), 110);
  assert.equal(f.player.getInterfaceId(), SCROLL_GROUP, "the scroll is up on the completion tick");
  h.ticks(f, 20);
  assert.equal(f.said.some((line) => line.text === FAREWELL), false, "not while the scroll is up");
  const levelUps = () => f.messages.filter((m) => /just advanced your (Crafting|Defence) level/.test(m.text));
  await closeScroll(f);
  const closed = f.tick;
  assert.equal(h.shown(f), null);
  h.tick(f);
  assert.deepEqual([h.shown(f)?.text, h.shown(f)?.npcId, f.tick - closed], [FAREWELL, N.NATURE_SPIRIT, 1]);
  assert.deepEqual(npcs(f, [N.NATURE_SPIRIT]).map(tileOf), [[3441, 9738, 1]]);
  h.ticks(f, 3);
  assert.deepEqual(levelUps(), []);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(levelUps().length, 2);
  assert.deepEqual(npcs(f, [N.NATURE_SPIRIT]), [], "gone two ticks after it");
});

test("the farewell follows a player who teleports with the scroll up, without the spirit (d3035462 t529-532); a dead one doesn't hear it", async (t) => {
  const away = await finishQuest(t);
  h.ticks(away, 9);
  away.player.getPacketSender().sendInterfaceRemoval();
  away.player.moveTo(new h.core.Location(3087, 3496, 0));
  h.ticks(away, 2);
  assert.equal(h.shown(away)?.text, FAREWELL);
  assert.deepEqual(npcs(away, [N.NATURE_SPIRIT]), []);
  const dead = await finishQuest(t);
  h.ticks(dead, 9);
  dead.player.isDyingReturn = () => true;
  dead.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(dead, 5);
  assert.equal(dead.said.some((line) => line.text === FAREWELL), false);
});

test("a completion without its scene (a quest pack) has no farewell", (t) => {
  const f = actor(t, { stage: 105 });
  h.quest().complete(f.player, { scroll: false, announce: false });
  h.ticks(f, 5);
  assert.equal(h.shown(f), null);
});

test("the completion scroll: the points and experience alone, the sickle at zoom 400 and 78,128, jingle 154 (b63de824 t3851, d3035462 t500)", async (t) => {
  const f = await finishQuest(t);
  const jingles = [], positions = [];
  const sender = f.player.getPacketSender();
  for (const [name, list] of [["sendJingle", jingles], ["sendInterfacePosition", positions]]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { list.push(args); return send(...args); };
  }
  h.ticks(f, 12);
  assert.equal(h.stage(f), 110);
  assert.equal(f.player.getInterfaceId(), SCROLL_GROUP);
  assert.deepEqual(jingles.map(([id]) => id), [154]);
  assert.deepEqual(positions, [[(SCROLL_GROUP << 16) | 5, 78, 128]]);
  const item = f.calls.filter((c) => c.name === "sendItemOnInterfaces" && c.args[0] === ((SCROLL_GROUP << 16) | 5));
  assert.deepEqual(item.map((c) => c.args.slice(1, 3)), [[I.SILVER_SICKLE_B_, 400]]);
  const rows = Array.from({ length: 7 }, (_, i) => f.calls.findLast((c) => c.name === "sendString" && c.args[1] === ((SCROLL_GROUP << 16) | (9 + i)))?.args[0]);
  assert.deepEqual(rows, ["2 Quest Points", "3,000 Crafting XP", "2,000 Hitpoints XP", "2,000 Defence XP", "", "", ""]);
});
