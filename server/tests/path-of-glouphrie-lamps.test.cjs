"use strict";

/** The Path of Glouphrie: the four lamps ask before they are used, as rsprox.net 1694 has it (ticks 4405 to 4414). */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");

const SLAYER_LAMP = 28588, SLAYER_VARBIT = 15306, LAMP_VARBITS = [15305, 15306, 15307, 15308];
const REDEEMED = "quest.the_path_of_glouphrie.redeemed_lamps";
const QUESTION = "Use the lamp to receive 20,000 Slayer experience?";

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2678, 3086]], { definitions: true }));
after(() => h.teardown());

const holding = (t) => {
  const f = h.actor(t, { stage: 50, at: [2677, 3086, 1], items: [SLAYER_LAMP], attributes: {
    "the-path-of-glouphrie:migration": 2, "quest.the_path_of_glouphrie.lamps": 4, [REDEEMED]: 1,
  } });
  h.ticks(f, 2);
  return f;
};
const experience = (f) => f.player.getSkillManager().getExperience(h.core.Skill.SLAYER);
const lamps = (f) => f.player.getInventory().getAmount(SLAYER_LAMP);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
async function rub(f) {
  await h.dispatch(f, { type: "inventory_action", slot: 0, itemId: SLAYER_LAMP, widgetId: 149 << 16, option: "Rub" });
  assert.deepEqual([h.shown(f)?.title, h.shown(f)?.text], [QUESTION, "Yes.|No."]);
}

test("yes gives the experience, the box, the sound and the lamp's varbit", async (t) => {
  const f = holding(t), before = experience(f), sounds = [], sender = f.player.getPacketSender(), sound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push(id); return sound(id, ...rest); };
  await rub(f);
  assert.equal(varbit(f, SLAYER_VARBIT), 0);
  await h.choose(f, "Yes.");
  assert.deepEqual([experience(f) - before, lamps(f), varbit(f, SLAYER_VARBIT), sounds.includes(2655)], [20000, 0, 1, true]);
  assert.equal(h.shown(f).text, "<col=0000ff>Your wish has been granted!</col> You have been awarded 20,000 Slayer experience!");
});

test("no keeps the lamp", async (t) => {
  const f = holding(t), before = experience(f);
  await rub(f);
  await h.choose(f, "No.");
  assert.deepEqual([experience(f) - before, lamps(f), varbit(f, SLAYER_VARBIT)], [0, 1, 0]);
});

for (const [name, change] of [
  ["moved to another slot", (f) => { f.player.getInventory().deleteNumber(SLAYER_LAMP, 1); f.player.getInventory().setItem(5, new h.core.Item(SLAYER_LAMP, 1)); }],
  ["of a player who died", (f) => f.player.setHitpoints(0)],
]) test(`a lamp ${name} while the question is up is not used`, async (t) => {
  const f = holding(t), before = experience(f);
  await rub(f);
  change(f);
  if (h.shown(f)?.who === "menu") await h.choose(f, "Yes.");
  assert.deepEqual([experience(f) - before, lamps(f)], [0, 1]);
  f.player.setHitpoints(10);
});

test("at login the varbits show the lamps used, not the ones given", (t) => {
  const f = holding(t);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(LAMP_VARBITS.map((id) => varbit(f, id)), [1, 0, 0, 0]);
});

for (const swap of [false, true]) test(`a lamp ${swap ? "swapped with its twin" : "replaced in place"} needs a fresh offer`, async (t) => {
  const f = holding(t), inventory = f.player.getInventory(), before = experience(f);
  const sounds = [], sender = f.player.getPacketSender(), sound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push(id); return sound(id, ...rest); };
  if (swap) inventory.setItem(1, new h.core.Item(SLAYER_LAMP, 1));
  await rub(f);
  if (swap) inventory.swap(0, 1);
  else inventory.setItem(0, new h.core.Item(SLAYER_LAMP, 1));
  const replacement = inventory.getItems()[0];
  await h.choose(f, "Yes.");
  assert.equal(inventory.getItems()[0], replacement);
  const result = () => [experience(f) - before, lamps(f), varbit(f, SLAYER_VARBIT), f.player.getAttribute(REDEEMED), sounds];
  assert.deepEqual(result(), [0, swap ? 2 : 1, 0, 1, []]);
  await rub(f);
  await h.choose(f, "Yes.");
  assert.deepEqual(result(), [20000, swap ? 1 : 0, 1, 3, [2655]]);
});
