// Run after `yarn build`: node --test tests/brimhaven-agility-arena-windows.test.cjs
// The arena's ladders, the parrot's fee and Jackie's shop with another window open: the client's own bytes, every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Arena = require("../plugins/minigames/BrimhavenAgilityArena.plugin")._test;

const PARROT_LINE = "3eff7f00e70005"; // RESUME_PAUSEBUTTON on 231:5, no slot
const HUT = [2808, 3194, 0];
const FAR_FROM_HUT_LADDER = [2808, 3190, 0];
const INSIDE = [Arena.ENTRY.x, Arena.ENTRY.y, Arena.ENTRY.z];
const ALL_SETTINGS = 134;
const WINDOWS = {
  "All Settings": [ALL_SETTINGS, () => "1700740020ffffffff"],
  "equipment stats": [84, () => "1701830001ffffffff"],
  "items kept on death": [4, () => "1701830005ffffffff"],
  "the XP drops setup": [137, () => `19${h.core.CacheDefinitions.getComponentId("orbs:xp_drops").toString(16).padStart(8, "0")}ffffffff`],
};
let exit;

before(async () => {
  await h.setup([[HUT[0], HUT[1]], [INSIDE[0], INSIDE[1]]], { definitions: true });
  h.tick = h.worldTick;
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  exit = [...MapObjects.mapObjects.values()].flat().find(o => o.getId() === 3618).getLocation();
});
after(h.teardown);

/** OPLOC1. */
function clickLoc(id, x, y) {
  return Buffer.from([96, (x + 128) & 255, x >> 8, y & 255, y >> 8, 0, id >> 8, (id + 128) & 255]).toString("hex");
}
const down = () => clickLoc(3617, 2809, 3194);
const up = () => clickLoc(3618, exit.getX(), exit.getY());

/** One turn with the packets the client sent in it. */
async function turn(f, ...frames) {
  for (const frame of frames) await f.connection.dispatch(decodeClientPackets(Buffer.from(frame, "hex")));
  h.tick(f);
}

function visitor(t, at, { paid = true, coins = 0 } = {}) {
  const f = h.actor(t, { at });
  if (coins) f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.COINS, coins), false);
  if (paid) f.player.setAttribute(Arena.PAID_ATTRIBUTE, true);
  t.after(() => Arena.clearState(f.player));
  h.tick(f);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  return f;
}

/** Ticks until the player is in the arena (or out of it), 12 at most. */
function climb(f, inside) {
  for (let i = 0; i < 12 && Arena.isInArena(f.player) !== inside; i++) h.tick(f);
  assert.equal(Arena.isInArena(f.player), inside);
  assert.equal(Arena.hasPaid(f.player), inside);
}

test("All Settings opened on the way to the ladder does not stop the climb", async t => {
  const f = visitor(t, FAR_FROM_HUT_LADDER);
  await turn(f, down());
  await turn(f, WINDOWS["All Settings"][1]());
  assert.equal(f.player.getInterfaceId(), ALL_SETTINGS);
  climb(f, true);
  assert.equal(f.player.getInterfaceId(), ALL_SETTINGS);
});

test("a level-up box on the way to the ladder does not stop the climb", async t => {
  const f = visitor(t, FAR_FROM_HUT_LADDER);
  await turn(f, down());
  f.player.getSkillManager().addExperience(h.core.Skill.COOKING, 400, false);
  h.tick(f);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 233);
  climb(f, true);
});

for (const [name, [group, frame]] of Object.entries(WINDOWS)) {
  test(`both ladders work with ${name} open before the click`, async t => {
    for (const [click, at, inside] of [[down, HUT, true], [up, INSIDE, false]]) {
      const f = visitor(t, at);
      if (!inside) Arena.stateOf(f.player);
      await turn(f, frame());
      h.tick(f);
      assert.equal(f.player.getInterfaceId(), group);
      await turn(f, click());
      climb(f, inside);
    }
  });

  test(`Jackie's talk still opens the shop with ${name} open`, async t => {
    const f = visitor(t, [2810, 3192, 0], { paid: false });
    const jackie = h.spawn(f, h.core.NpcIdentifiers.PIRATE_JACKIE_THE_FRUIT, [2811, 3192, 0]);
    h.tick(f);
    await h.talk(f, jackie);
    await h.continueLine(f);
    await h.choose(f, "I'd like to trade in my tickets, please.");
    await turn(f, frame());
    for (let i = 0; i < 6 && f.player.getPacketSender().getChatboxGroupId() >= 0; i++) await h.continueLine(f);
    h.ticks(f, 2);
    assert.ok(f.player.getAttribute("omnishop:shop") != null);
  });
}

test("the parrot takes one fee with All Settings open, and two clicks on the ladder make one visit", async t => {
  const first = visitor(t, HUT, { paid: false, coins: 500 }), second = visitor(t, HUT);
  await turn(first, WINDOWS["All Settings"][1]());
  await turn(first, down());
  h.ticks(first, 2);
  await turn(first, PARROT_LINE, PARROT_LINE);
  assert.equal(first.player.getInventory().getAmount(h.core.ItemIdentifiers.COINS), 300);
  await turn(first, down(), down());
  h.ticks(first, 3);
  assert.ok(Arena.isInArena(first.player));
  assert.equal(Arena.isInArena(second.player), false);
  await turn(first, up());
  for (let i = 0; i < 8; i++) h.tick(first);
  assert.equal(Arena.isInArena(first.player), false);
  assert.equal(Arena.hasPaid(second.player), true);
});
