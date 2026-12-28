// Run after `yarn build`: node --test tests/sleeping-giants-scroll.test.cjs
// The completion scroll at the end of the hand-in, played with real packets; as recorded on rsprox.com
// 5fbe0e5802594c26bc370ccee2875537 tick 3344.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const Shared = require("../plugins/minigames/giantsfoundry/Shared.GiantsFoundry");
const { h, FOUNDRY, setup, enter, play } = require("./sleeping-giants-harness.cjs");

const POLISHED = 12, QUEST_VARBIT = 13902, COMPLETE = 30, SCROLL_ITEM = (153 << 16) | 5, PREFORM = 27010, ZOOM = 400, JINGLE = 154;
before(setup);
after(h.teardown);

test("handing in the sword shows the preform at its recorded size and place, with the recorded jingle", async (t) => {
  const f = enter(t, { stage: POLISHED, at: FOUNDRY });
  f.player.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(Shared.ITEM.PREFORM, 1));
  Shared.set(f.player, Shared.VARBIT.PREFORM_QUALITY, 50);
  const sender = f.player.getPacketSender(), sent = [];
  for (const method of ["sendItemOnInterfaces", "sendInterfacePosition", "sendJingle"]) {
    const original = sender[method].bind(sender);
    sender[method] = (...args) => { sent.push([method, ...args.slice(0, 3)]); return original(...args); };
  }
  await h.talk(f, h.spawn(f, Shared.NPC.KOVAC_MULTI, [3368, 11487, 0]));
  await play(f);
  h.ticks(f, 5);
  assert.equal(sender.getVarbit(QUEST_VARBIT), COMPLETE);
  assert.deepEqual(sent.filter(([, uid]) => uid === SCROLL_ITEM),
    [["sendItemOnInterfaces", SCROLL_ITEM, PREFORM, ZOOM], ["sendInterfacePosition", SCROLL_ITEM, 78, 128]]);
  assert.deepEqual(sent.filter(([method]) => method === "sendJingle"), [["sendJingle", JINGLE, 5869]]);
});
