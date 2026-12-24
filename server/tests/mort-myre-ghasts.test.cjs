// Run after `yarn build`: node --test tests/mort-myre-ghasts.test.cjs
//
// Mort Myre's ghasts and the druid pouch against the public recordings that meet them (docs/quests/nature-spirit/README.md
// lists them). Real Player, PlayerSession and ClientConnection, the real plugins, cache and map; clicks are packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "nature_spirit";

let I, N;
before(async () => {
  await h.setup([[3440, 3337]], { definitions: true });
  ({ ItemIdentifiers: I, NpcIdentifiers: N } = h.core);
});
after(h.teardown);

const actor = (t, options) => h.actor(t, { amulet: true, done: [], ...options });
const npcs = (f, ids) => [...h.core.World.getNpcs()].filter((npc) => npc && ids.includes(npc.getId()) && npc.getOwner?.() === f.player);
const sent = (f, text) => f.messages.filter((m) => m.text === text).map((m) => m.tick);
const held = (f, id) => f.player.getInventory().getAmount(id);
const useOn = (f, npc, itemId) => h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId, slot: f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId), widgetId: 149 << 16 });

test("the pouch's last charge: the ghast's line, then that nothing is left (b63de824 t3683-3768, d3035462 t27-342)", async (t) => {
  const REVEALED = "The druid pouch makes the Ghast visible.", EMPTY = "You have nothing left in your druid pouch!";
  const f = actor(t, { stage: 90, at: [3412, 3357, 0] });
  f.player.getInventory().add(new h.core.Item(I.DRUID_POUCH_2, 2), false);
  const lines = () => f.messages.filter(({ text }) => text === REVEALED || text === EMPTY).map(({ text }) => text);
  const reveal = async (tile) => {
    const ghast = h.spawn(f, N.GHAST, tile);
    f.player.getLocalNpcs().push(ghast);
    await useOn(f, ghast, I.DRUID_POUCH_2);
    h.ticks(f, 2);
  };
  await reveal([3413, 3357, 0]);
  assert.deepEqual(lines(), [REVEALED], "a charge is left");
  h.ticks(f, 3);
  await reveal([3411, 3357, 0]);
  assert.deepEqual(lines(), [REVEALED, REVEALED, EMPTY]);
  assert.deepEqual([held(f, I.DRUID_POUCH_2), held(f, I.DRUID_POUCH)], [0, 1]);
});

test("a ghast's death: its burst, 30 Prayer experience and the count come as it starts to fall, after the quest too (b63de824 t3721, t3757, t3801, d3035462 t136, t292, t438)", async (t) => {
  const { core } = h;
  const kill = async (stage, away = 0) => {
    const f = actor(t, { stage, at: [3412, 3357, 0] });
    f.player.getInventory().add(new core.Item(I.DRUID_POUCH_2, 9), false);
    const source = h.spawn(f, N.GHAST, [3413, 3357, 0]);
    f.player.getLocalNpcs().push(source);
    await useOn(f, source, I.DRUID_POUCH_2);
    h.ticks(f, 3);
    const [ghast] = npcs(f, [N.GHAST_2]);
    const seen = [];
    const animate = ghast.performAnimation.bind(ghast), graphic = ghast.performGraphic.bind(ghast);
    ghast.performAnimation = (animation) => { if (animation.getId() === 1089) seen.push([f.tick, "falls"]); return animate(animation); };
    ghast.performGraphic = (burst) => { seen.push([f.tick, burst.getId()]); return graphic(burst); };
    const skills = f.player.getSkillManager(), before = skills.getExperience(core.Skill.PRAYER);
    if (away) f.player.setLocation(new core.Location(3413 + away, 3357, 0));
    ghast.getCombat().addDamage(f.player, ghast.getHitpoints());
    ghast.setHitpoints(0);
    for (let i = 0; i < 6 && !seen.length; i++) h.tick(f);
    const fell = seen[0]?.[0];
    assert.deepEqual(seen, [[fell, "falls"], [fell, 265]]);
    const lines = f.messages.filter(({ text }) => /Ghasts?(, \d more to kill\.|!)$/.test(text));
    return { xp: skills.getExperience(core.Skill.PRAYER) - before, stage: h.stage(f), lines: lines.map(({ tick, text }) => [tick - fell, text]) };
  };
  const rate = await kill(90);
  assert.ok(rate.xp > 0);
  assert.deepEqual([rate.stage, rate.lines], [95, [[0, "That's one Ghast, 2 more to kill."]]]);
  assert.deepEqual(await kill(95), { xp: rate.xp, stage: 100, lines: [[0, "That's two Ghasts, 1 more to kill."]] });
  assert.deepEqual(await kill(100), { xp: rate.xp, stage: 105, lines: [[0, "That's all three Ghasts!"]] });
  assert.deepEqual(await kill(110), { xp: rate.xp, stage: 110, lines: [] });
  assert.deepEqual(await kill(110, 3), { xp: rate.xp, stage: 110, lines: [] });
  assert.deepEqual(await kill(110, 4), { xp: 0, stage: 110, lines: [] });

  const recoil = actor(t, { stage: 90, at: [3412, 3357, 0] });
  recoil.player.getInventory().add(new core.Item(I.DRUID_POUCH_2, 3), false);
  const source = h.spawn(recoil, N.GHAST, [3413, 3357, 0]);
  recoil.player.getLocalNpcs().push(source);
  await useOn(recoil, source, I.DRUID_POUCH_2);
  h.ticks(recoil, 3);
  const [vis] = npcs(recoil, [N.GHAST_2]);
  const xpBefore = recoil.player.getSkillManager().getExperience(core.Skill.PRAYER);
  vis.setHitpoints(0); // no addDamage credit (recoil, Vengeance or poison)
  h.ticks(recoil, 8);
  for (const queue = core.World.getRemoveNPCQueue(); queue.length;) core.World.getNpcs().remove(queue.shift()); // as the world's own cycle does
  assert.equal(vis.isRegistered(), false);
  assert.equal(recoil.player.getSkillManager().getExperience(core.Skill.PRAYER) - xpBefore, rate.xp);
  assert.equal(h.stage(recoil), 95);
  await useOn(recoil, source, I.DRUID_POUCH_2);
  h.ticks(recoil, 3);
  assert.equal(npcs(recoil, [N.GHAST_2]).length, 1, "the same invisible source can be revealed again after a killerless death");
});

test("a ghast by the camp attacks a player there, and brings no line about the aura (f2d78b67 t10406, t10462)", async (t) => {
  const f = actor(t, { stage: 20, at: [3438, 3337, 0], items: [I.MEAT_PIE] });
  f.player.getLocalNpcs().push(h.spawn(f, N.GHAST, [3438, 3335, 0]));
  const random = Math.random;
  t.after(() => { Math.random = random; });
  const upTo = (text) => {
    for (let i = 0; i < 60 && !sent(f, text).length; i++) h.tick(f);
    assert.equal(sent(f, text).length, 1, text);
  };
  Math.random = () => 0.1;
  upTo("An attacking Ghast just misses you.");
  Math.random = () => 0.9;
  upTo("You feel something attacking your backpack, and smell a terrible stench.");
  assert.equal(held(f, I.ROTTEN_FOOD), 1);
  assert.deepEqual(sent(f, "The aura of Fillimans camp protects you from the swamp."), []);
});

test("a ghast with no food to rot: the line, the lunge and the shout, then the wound and the player's cry a tick later (rsprox.net 1635 t1731-1732, 1638 t1226-1227)", (t) => {
  const { core } = h;
  const f = actor(t, { stage: 20, at: [3412, 3357, 0] });
  const ghast = h.spawn(f, N.GHAST, [3413, 3357, 0]);
  f.player.getLocalNpcs().push(ghast);
  const shouts = [], hits = [];
  ghast.forceChat = (text) => shouts.push([f.tick, text]);
  const queue = f.player.getCombat().getHitQueue();
  queue.addPendingDamage = (damage) => hits.push([f.tick, damage[0].getDamage()]);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.9;
  h.ticks(f, 20);
  const [at] = sent(f, "A supernatural force draws energy from you.");
  assert.deepEqual([shouts, hits], [[[at, "OOooooohhh"]], [[at + 1, 3]]]);
  const sounds = f.calls.filter(({ name }) => name === "sendSoundEffect").map(({ tick, args }) => [tick, args[0], args[2]]);
  assert.deepEqual(sounds, [[at, 433, 0], [at + 1, 521, 20]]);
});
