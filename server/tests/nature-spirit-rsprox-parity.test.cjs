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

const WARNING_GROUP = 580;
const widget = (f, group, child) => h.dispatch(f, { type: "widget_action", groupId: group, widgetId: (group << 16) | child, slot: -1, itemId: -1, opId: 1, childIndex: -1 });
const ENTERED = "You walk into the gloomy atmosphere of Mort Myre.";
const sent = (f, text) => f.messages.filter((m) => m.text === text).map((m) => m.tick);
const openGate = (f, x = 3444) => h.dispatch(f, { type: "object_option", id: x === 3444 ? O.GATE_72 : O.GATE_73, x, y: 3458, clickType: 1 });

test("the swamp gate: its warning first; Enter is stage 10, and the line and gate come at once from the east tile, a tick later from the west (bf485a95 t1489-1491, t1920-1923, b63de824 t3035-3036)", async (t) => {
  const east = actor(t, { stage: 5, at: [3444, 3458, 0] });
  await openGate(east);
  h.ticks(east, 2);
  assert.equal(east.player.getInterfaceId(), WARNING_GROUP);
  assert.deepEqual([h.stage(east), sent(east, ENTERED), tileOf(east.player)], [5, [], [3444, 3458, 0]]);
  assert.ok(east.calls.some((c) => c.name === "sendVarbit" && c.args[0] === 3870 && c.args[1] === 1), "the showing is counted");
  await widget(east, WARNING_GROUP, 17);
  assert.deepEqual([h.stage(east), sent(east, ENTERED)], [10, [east.tick]]);
  h.ticks(east, 5);
  assert.deepEqual([tileOf(east.player), sent(east, ENTERED).length], [[3444, 3457, 0], 1]);

  const west = actor(t, { stage: 35, at: [3443, 3458, 0] });
  await openGate(west, 3443);
  h.ticks(west, 2);
  await widget(west, WARNING_GROUP, 17);
  assert.deepEqual([tileOf(west.player), sent(west, ENTERED)], [[3444, 3458, 0], []]);
  h.tick(west);
  assert.deepEqual(sent(west, ENTERED), [west.tick]);
  h.ticks(west, 4);
  assert.deepEqual([tileOf(west.player), h.stage(west)], [[3444, 3457, 0], 35]);
});

test("the swamp gate's warning: No and a teleport keep the player out, turned off it doesn't come, and leaving never asks (rsprox.net 1638 t1005)", async (t) => {
  const no = actor(t, { stage: 5, at: [3444, 3458, 0] });
  await openGate(no);
  h.tick(no);
  await widget(no, WARNING_GROUP, 18);
  h.ticks(no, 4);
  assert.deepEqual([h.stage(no), tileOf(no.player), no.player.getInterfaceId()], [5, [3444, 3458, 0], -1]);

  const gone = actor(t, { stage: 10, at: [3443, 3458, 0] });
  await openGate(gone, 3443);
  h.tick(gone);
  await widget(gone, WARNING_GROUP, 17);
  gone.player.moveTo(new h.core.Location(3087, 3496, 0));
  h.ticks(gone, 4);
  assert.deepEqual([tileOf(gone.player), sent(gone, ENTERED)], [[3087, 3496, 0], []]);

  const off = actor(t, { stage: 5, at: [3444, 3458, 0], attributes: { "warning-screens:warning-20": 7 } });
  await openGate(off);
  assert.deepEqual([h.stage(off), sent(off, ENTERED).length, off.player.getInterfaceId()], [10, 1, -1]);
  h.ticks(off, 5);
  assert.deepEqual(tileOf(off.player), [3444, 3457, 0]);
  await openGate(off);
  h.ticks(off, 5);
  assert.deepEqual([off.player.getInterfaceId(), tileOf(off.player)], [-1, [3444, 3458, 0]]);
  assert.equal(sent(off, "You skip gladly out of murky Mort Myre.").length, 1);
});

/** The Filliman or Nature Spirit this player sees, moved to where a recording has him. */
function standAt(f, tile) {
  const [spirit] = npcs(f, [N.FILLIMAN_TARLOCK, N.NATURE_SPIRIT]);
  spirit.setLocation(new h.core.Location(...tile));
  return spirit;
}

test("the stars land ten cycles later for each tile they fly: the transformation, the sickle and the altar (b63de824 t3578, t3591, t3844, d3035462 t493)", async (t) => {
  const f = actor(t, { stage: 65, items: [I.SILVER_SICKLE] });
  await h.clickObject(f, O.GROTTO_2, WATER);
  standAt(f, [3441, 9736, 0]);
  await until(f, "I must complete the transformation now.");
  const stars = recordStars(t);
  await h.continueLine(f);
  h.ticks(f, 1);
  assert.deepEqual(stars.splice(0), [[3444, 9742, 136], [3444, 9738, 106], [3444, 9736, 106], [3438, 9742, 136], [3439, 9736, 96], [3439, 9738, 96], [3442, 9735, 86]]);
  await until(f, "Ok, thanks.");
  await h.choose(f, "Ok, thanks.");
  while (h.shown(f)) await h.continueLine(f);
  await h.talk(f, npcs(f, [N.FILLIMAN_TARLOCK, N.NATURE_SPIRIT])[0]);
  await until(f, "My friend, I will bless it for you");
  f.player.setLocation(new h.core.Location(3441, 9737, 0));
  const blooms = [];
  const graphic = f.player.performGraphic.bind(f.player);
  f.player.performGraphic = (g) => { blooms.push([g.getId(), g.getDelay()]); return graphic(g); };
  await h.continueLine(f);
  h.ticks(f, 1);
  assert.deepEqual(stars.splice(0), [[3441, 9741, 150], [3442, 9741, 150], [3441, 9740, 150], [3442, 9740, 140]]);
  assert.deepEqual(blooms, [[264, 110]]);

  for (const [tile, ends] of [[[3439, 9736, 0], [136, 106, 136]], [[3441, 9734, 0], [156, 106, 156]]]) {
    const done = actor(t, { stage: 105 });
    await h.clickObject(done, O.GROTTO_2, WATER);
    standAt(done, tile);
    await until(done, "Many thanks my friend, you have completed your quest!");
    await h.continueLine(done);
    h.ticks(done, 2);
    assert.deepEqual(stars.splice(0), [[3444, 9742], [3442, 9737], [3438, 9742]].map((from, i) => [...from, ends[i]]));
  }
});

const AT_CAMP = [3439, 3337, 0];
const held = (f, id) => f.player.getInventory().getAmount(id);
/** The Filliman this player has at the camp, called up by the grotto entrance; the talk that opens is closed. */
async function callFilliman(f) {
  await h.clickObject(f, O.GROTTO, [3440, 3337]);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.tick(f);
  return npcs(f, [N.FILLIMAN_TARLOCK])[0];
}
const useOn = (f, npc, itemId) => h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId), widgetId: 149 << 16 });

test("the journal goes, with stage 30, as his line about it is continued (b63de824 t3211-3212, bf485a95 t1747-1752)", async (t) => {
  const f = actor(t, { stage: 25, at: AT_CAMP, items: [I.JOURNAL] });
  await useOn(f, await callFilliman(f), I.JOURNAL);
  await until(f, "It's all coming back to me now.");
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), held(f, I.JOURNAL)], [25, 1]);
  await h.continueLine(f);
  assert.deepEqual([h.stage(f), held(f, I.JOURNAL)], [30, 0]);

  const dropped = actor(t, { stage: 25, at: AT_CAMP, items: [I.JOURNAL] });
  await useOn(dropped, await callFilliman(dropped), I.JOURNAL);
  await until(dropped, "It's all coming back to me now.");
  dropped.player.getInventory().deleteNumber(I.JOURNAL, 1);
  await h.continueLine(dropped);
  assert.equal(h.stage(dropped), 25, "without it there is nothing to hand over");
});

const useOnStone = (f, id, [x, y], itemId) => h.dispatch(f, { type: "item_on_object", widgetId: 149 << 16, objectId: id, itemId, slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId), x, y });
const NATURE_STONE = [3439, 3336], SPIRIT_STONE = [3441, 3336];
const onStone = (f, id, [x, y]) => h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), id, new h.core.Location(x, y, 0), null) !== null
  && h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), id, new h.core.Location(x, y, 0), null) !== undefined;

test("an offering: bent down for a tick after the click, taken with its line the tick after, on the stone for two more, without a word from an absent Filliman (b63de824 t3488-3500, bf485a95 t2030-2040)", async (t) => {
  for (const [stone, id, item, line] of [
    [NATURE_STONE, O.STONE, I.MORT_MYRE_FUNGUS, "The stone seems to absorb the fungus."],
    [SPIRIT_STONE, O.STONE_3, I.A_USED_SPELL, "The stone seems to absorb the used spell scroll."],
  ]) {
    const f = actor(t, { stage: 50, at: [3440, 3336, 0], items: [item] });
    await useOnStone(f, id, stone, item);
    assert.deepEqual([held(f, item), sent(f, line), onStone(f, item, stone)], [1, [], false]);
    const steps = [];
    for (let i = 0; i < 6; i++) {
      h.tick(f);
      h.core.ItemOnGroundManager.process(); // the world's own turn, which the harness leaves out
      steps.push([f.animations.filter((a) => a.id === 827).length, held(f, item), sent(f, line).length, onStone(f, item, stone)]);
    }
    const start = steps.findIndex(([bent]) => bent === 1);
    assert.deepEqual(steps.slice(start, start + 4), [[1, 1, 0, false], [1, 0, 1, true], [1, 0, 1, true], [1, 0, 1, false]]);
    assert.equal(h.shown(f), null);
  }
});

test("an offering isn't made by a player who drops it, teleports or dies first", async (t) => {
  for (const leave of [
    (f) => f.player.getInventory().deleteNumber(I.MORT_MYRE_FUNGUS, 1),
    (f) => f.player.moveTo(new h.core.Location(3087, 3496, 0)),
    (f) => { f.player.isDyingReturn = () => true; },
  ]) {
    const f = actor(t, { stage: 50, at: [3440, 3336, 0], items: [I.MORT_MYRE_FUNGUS] });
    await useOnStone(f, O.STONE, NATURE_STONE, I.MORT_MYRE_FUNGUS);
    leave(f);
    h.ticks(f, 5);
    assert.deepEqual([sent(f, "The stone seems to absorb the fungus."), Boolean(f.player.getAttribute("nature-spirit:fungus-offering"))], [[], false]);
  }
});

test("the fungus talk without the fungus in the pack: no box, and the player tells him of it (b63de824 t3506-3509, bf485a95 t2043-2051)", async (t) => {
  const talk = async (items) => {
    const f = actor(t, { stage: 50, at: AT_CAMP, items });
    await h.clickObject(f, O.GROTTO, [3440, 3337]);
    await until(f, "Wonderful, the mushroom represents 'something from nature'.");
    await h.continueLine(f);
    assert.equal(h.stage(f), 55);
    return f.said.slice(0, 3).map((line) => line.text);
  };
  const ASKED = "Did you manage to get something from nature?";
  assert.deepEqual(await talk([]), [ASKED, "I picked a fungus that grew when I cast the bloom spell.", "Wonderful, the mushroom represents 'something from nature'. Now we need to work out what the other components of the spell are!"]);
  assert.deepEqual(await talk([I.MORT_MYRE_FUNGUS]), [ASKED, "You show the fungus to Filliman.", "Yes, I have a fungus here that I picked."]);
});

test("the ritual that works is cast twice, on the continue and a tick later (b63de824 t3526-3530)", async (t) => {
  const f = actor(t, { stage: 55, at: AT_CAMP, attributes: { "nature-spirit:fungus-offering": true, "nature-spirit:spell-offering": true } });
  await h.clickObject(f, O.GROTTO, [3440, 3337]);
  await until(f, "I think I've solved the puzzle!");
  await h.choose(f, "I think I've solved the puzzle!");
  await until(f, "Oh really..");
  const [filliman] = npcs(f, [N.FILLIMAN_TARLOCK]);
  const casts = [];
  const animate = filliman.performAnimation.bind(filliman);
  filliman.performAnimation = (animation) => { casts.push([f.tick, animation.getId(), animation.getDelay()]); return animate(animation); };
  await h.continueLine(f);
  const start = f.tick;
  h.ticks(f, 4);
  assert.deepEqual(casts, [[start, 811, 30], [start + 1, 811, 30]]);
  assert.equal(h.stage(f), 60);
});

test("a search of the grotto water brings him to any free tile of the floor, and leaves him where he is while he is up (15 recorded tiles, b63de824 t3548-3575)", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const RECORDED = [[3443, 9738], [3441, 9736], [3439, 9736], [3441, 9734], [3441, 9738], [3440, 9735], [3440, 9739], [3437, 9736], [3446, 9736], [3442, 9736], [3440, 9741]];
  for (const [stage, form] of [[65, N.FILLIMAN_TARLOCK], [70, N.NATURE_SPIRIT], [105, N.NATURE_SPIRIT]]) {
    const f = actor(t, { stage });
    const seen = new Set();
    let first;
    for (let i = 0; i < 63; i++) {
      Math.random = () => (i + 0.5) / 63;
      await h.clickObject(f, O.GROTTO_2, WATER);
      Math.random = random;
      const spirit = npcs(f, [form])[0];
      assert.ok(spirit, `stage ${stage}, search ${i}`);
      if (i === 0) {
        first = spirit;
        const at = tileOf(spirit);
        Math.random = () => 0.99;
        f.player.getPacketSender().sendInterfaceRemoval();
        await h.clickObject(f, O.GROTTO_2, WATER);
        Math.random = random;
        assert.deepEqual([npcs(f, [form]).length, npcs(f, [form])[0], tileOf(first)], [1, first, at], "he stays");
      }
      seen.add(tileOf(spirit).join());
      f.player.getPacketSender().sendInterfaceRemoval();
      spirit.setLocation(new h.core.Location(3440, 3336, 0)); // away: the next search calls him again
    }
    for (const [x, y] of RECORDED) assert.ok(seen.has(`${x},${y},0`), `stage ${stage}: ${x},${y}`);
    assert.equal(seen.size, 63, "every free tile but the player's");
    assert.ok(!seen.has(IN_GROTTO.join()));
  }
});

test("Ulizius cries out as a player leaves the swamp by the gate, not as one goes in (rsprox.net 1638 t1005, 59a6ff70 t1194, 7be30aa0 t7613, e4757109 t1160, f2d78b67 t10743)", async (t) => {
  const f = actor(t, { stage: 35, at: [3444, 3457, 0], attributes: { "warning-screens:warning-20": 7 } });
  const guard = h.spawn(f, N.ULIZIUS, [3449, 3462, 0]);
  f.player.getLocalNpcs().push(guard);
  const said = [];
  const shout = guard.forceChat.bind(guard);
  guard.forceChat = (text) => { said.push([f.tick, text]); return shout(text); };
  await openGate(f);
  assert.deepEqual(said, [[sent(f, "You skip gladly out of murky Mort Myre.")[0], "Oh my! You're still alive!"]]);
  h.ticks(f, 5);
  await openGate(f);
  h.ticks(f, 5);
  assert.equal(sent(f, ENTERED).length, 1);
  assert.equal(said.length, 1);
});
