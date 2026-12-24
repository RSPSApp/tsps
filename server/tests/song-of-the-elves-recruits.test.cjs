// Run after `yarn build`: node --test tests/song-of-the-elves-recruits.test.cjs
// Song of the Elves' uprising: each citizen's recruits are counted in chat, and the 80th moves sote (9016) from 40 to 42, then
// player chat sends the player back to Elena (rsprox 236/911323 ticks 2500 and 2517).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "song_of_the_elves";
const SHOP = [2614, 3293, 0];
const SOTE = 9016;
before(() => h.setup([SHOP], { definitions: true }));
after(() => h.teardown());

/** Taxes Aemad, worth 4 recruits, with `members` already in. */
async function tax(t, members) {
  const f = h.actor(t, { stage: 50, at: SHOP });
  const { Item, ItemIdentifiers: I, Equipment } = h.core;
  for (const [slot, id] of [["HEAD_SLOT", I.ARDOUGNE_KNIGHT_HELM], ["BODY_SLOT", I.ARDOUGNE_KNIGHT_PLATEBODY], ["LEG_SLOT", I.STEEL_PLATELEGS]]) {
    f.player.getEquipment().setItem(Equipment[slot], new Item(id, 1));
  }
  f.player.setAttribute("quest.song_of_the_elves.resistance-members", members);
  f.calls.length = 0;
  await h.converse(f, () => h.talk(f, h.spawn(f, h.core.NpcIdentifiers.AEMAD, [SHOP[0] + 1, SHOP[1], 0])), ["I'm here to tell you about some new taxes."]);
  return {
    reminders: f.calls.filter(call => call.name === "sendString" && call.args[1] === ((217 << 16) | 6))
      .map(call => call.args[0].replaceAll("<br>", " ")).filter(text => text.includes("let Elena know")),
    sote: f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === SOTE).at(-1)?.args[1],
    counts: f.messages.map(({ text }) => text).filter((text) => text.includes("Ardougne Resistance now has")),
  };
}

test("a recruit is counted, with how many are still needed", async (t) => {
  const { sote, counts, reminders } = await tax(t, 73);
  assert.deepEqual(counts, ["<col=dc143c>4 new people have been recruited into the Ardougne Resistance.<br><col=dc143c>The Ardougne Resistance now has 77 members. 3 more members are needed."]);
  assert.notEqual(sote, 42);
  assert.equal(reminders.length, 0);
});

test("the 80th recruit sends the player back to Elena", async (t) => {
  const { sote, counts, reminders } = await tax(t, 77);
  assert.deepEqual(counts, ["<col=dc143c>4 new people have been recruited into the Ardougne Resistance.<br><col=dc143c>The Ardougne Resistance now has the required 80 members."]);
  assert.equal(sote, 42);
  assert.deepEqual(reminders, ["That should be enough people recruited, I'd better go and let Elena know."]);
});
