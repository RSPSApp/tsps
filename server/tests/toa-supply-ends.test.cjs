// Run after `yarn build`: node --test tests/toa-supply-ends.test.cjs
// The Tombs' supplies that last: what they say as they are used and as they wear off, and on which tick after the click. rsprox.net 101:
// scarab at t20907 (over at t20947) and t21329 (over at t21369), silk dressing at t21323 (over at t21423). Liquid adrenaline ends as the
// player leaves: 3280 t6868 and 3431 t1313. Smelling salts, nearly over after 775 ticks and over after 800: 1844 t3376, t4151 and t4176.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const h = require("./helpers/tombs-raid.cjs")("toa-supply-ends");
const { fight, ticks } = h;

/** Uses `id` by the client's click and runs `count` ticks, the first being the click's own; what `look` gives after each. */
async function use(client, id, count, look) {
  const { player, connection } = client;
  player.getInventory().setItem(0, new h.core.Item(id, 1));
  const lines = [];
  const send = player.getPacketSender().sendMessage;
  player.getPacketSender().sendMessage = function (text, ...rest) { lines.push(text.replace(/<[^>]*>/g, "")); return send.call(this, text, ...rest); };
  connection.inject([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, slot: 0, buttonNum: 2, itemId: id }]);
  await connection.idle();
  const told = [];
  const seen = [];
  for (let tick = 0; tick < count; tick++) {
    ticks(1);
    for (const line of lines.splice(0)) if (/crystal|dressing|salts|special/.test(line)) told.push([tick, line]);
    seen.push(look?.(player, tick));
  }
  player.getPacketSender().sendMessage = send;
  return { told, seen };
}

test("the scarab: nine times 8 prayer, 4 to 36 ticks after the click, and worn off at 40", async (t) => {
  const { party: [client] } = await fight(t, 1, "HET_PUZZLE");
  const { ItemIdentifiers: I, Skill } = h.core;
  const skills = client.player.getSkillManager();
  const { told, seen } = await use(client, I.BLESSED_CRYSTAL_SCARAB_2_, 46, (player) => {
    const up = skills.getCurrentLevel(Skill.PRAYER) - 10;
    skills.setCurrentLevel(Skill.PRAYER, 10, false);
    return up;
  });
  assert.deepEqual(told, [[0, "You crack the crystal in your hand."], [40, "The restoring effect of the crystal has worn off!"]]);
  assert.deepEqual(seen.flatMap((up, tick) => (tick > 0 && up !== 0 ? [[tick, up]] : [])), [4, 8, 12, 16, 20, 24, 28, 32, 36].map((tick) => [tick, 8]));
});

test("smelling salts: nearly over 775 ticks after the click and over at 800", async (t) => {
  const { party: [client] } = await fight(t, 1, "HET_PUZZLE");
  const { told } = await use(client, h.core.ItemIdentifiers.SMELLING_SALTS_2_, 805);
  assert.deepEqual(told, [[0, "You crush the salts. Your heart rate increases."], [775, "Your smelling salts effect has almost run out!"], [800, "The boost from the smelling salts has worn off!"]]);
});

test("the silk dressing: 5 hitpoints every 5 ticks for 100, up to 5 over the maximum", async (t) => {
  const { party: [client] } = await fight(t, 1, "HET_PUZZLE");
  const { ItemIdentifiers: I } = h.core;
  const { player } = client;
  let before = 0;
  const { told, seen } = await use(client, I.SILK_DRESSING_2_, 106, (_, tick) => {
    const up = player.getHitpoints() - before;
    if (tick < 90) player.setHitpoints(50);
    else if (tick === 90) player.setHitpoints(h.FULL);
    before = player.getHitpoints();
    return up;
  });
  assert.deepEqual(told, [[0, "You quickly apply the dressing to your wounds."], [100, "The healing effect of your dressing has worn off!"]]);
  assert.deepEqual(seen.flatMap((up, tick) => (tick > 0 && tick <= 90 && up === 5 ? [tick] : [])), Array.from({ length: 18 }, (_, i) => 5 * (i + 1)));
  assert.deepEqual([seen[95], player.getHitpoints() <= h.FULL + 5, seen[100] <= 5], [5, true, true]);
});

test("liquid adrenaline ends as the player leaves the tombs, and they are told; the scarab's and the dressing's say nothing then", async (t) => {
  const { party: [client] } = await fight(t, 1, "HET_PUZZLE");
  const { ItemIdentifiers: I } = h.core;
  const { LOBBY_RETURN } = h.Shared;
  assert.deepEqual((await use(client, I.BLESSED_CRYSTAL_SCARAB_2_, 1)).told, [[0, "You crack the crystal in your hand."]]);
  assert.deepEqual((await use(client, I.SILK_DRESSING_2_, 4)).told, [[0, "You quickly apply the dressing to your wounds."]]);
  const { told } = await use(client, I.LIQUID_ADRENALINE_2_, 12, (player, tick) => { if (tick === 5) h.stand({ player }, LOBBY_RETURN); });
  assert.deepEqual(told.map(([, line]) => line), ["You drink some of the potion, reducing the energy cost of your special attacks.", "The energy cost of your special attacks has returned to normal."]);
  assert.equal(told[1][0] >= 5 && told[1][0] <= 7, true, `told at ${told[1][0]}`);
});
