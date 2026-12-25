// Run after `yarn build`: node --test tests/twilights-promise-mezan.test.cjs
//
// Mezan's sparring match as the public recordings in docs/quests/twilights-promise/README.md show it (for example
// rsprox.com 7c529e18 ticks 1327-1415). Real packets, every plugin, the real combat, cache and map; the fighters are
// ticked as World.process ticks them.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const MEZAN_ROOT = 13396, FIGHTER = 12916, LOBBY = [1803, 9521, 0];
const HUD_NPC = 1683, HUD_HP = 6099, HUD_MAX = 6100, HUD_BOSS = 12401;
const MEZAN_HP = 100, FADE = 174;
let core;

before(async () => {
  h.key = "twilights_promise";
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // a star lands during a run this long
  await h.setup([LOBBY, [1824, 3102]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

function tick(f) {
  h.tick(f);
  if (f.mezan?.isRegistered()) f.mezan.process();
  f.player.getCombat().getHitQueue().process(core.World.getProcessCycle());
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };

/** A player who has just told Mezan they are ready: the screen goes dark. */
async function atHisWord(t) {
  const f = h.actor(t, { stage: 20, at: LOBBY, done: ["children_of_the_sun"], attributes: { "quest.twilights_promise.recruits": 1 << 6 } });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  for (const skill of [core.Skill.HITPOINTS, core.Skill.DEFENCE, core.Skill.ATTACK]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  await h.talk(f, h.spawn(f, MEZAN_ROOT, [1804, 9521, 0]));
  for (let i = 0; i < 10 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
  await h.choose(f, "I'm ready. Let's do this.");
  for (let i = 0; i < 6 && !f.player.getMovementQueue().isMovementBlocked(); i++) await h.continueLine(f);
  assert.ok(f.player.getPrivateArea() === null);
  return f;
}

/** A player on the tick the arena loads. */
async function arena(t) {
  const f = await atHisWord(t);
  for (let i = 0; i < 6 && !f.player.getPrivateArea(); i++) h.tick(f);
  f.mezan = [...core.World.getNpcs(), ...core.World.getAddNPCQueue()].find((npc) => npc?.getId() === FIGHTER && npc.__questSceneOwner === f.player);
  const queue = core.World.getAddNPCQueue(); // what World.process does with a queued spawn
  if (queue.includes(f.mezan)) { queue.splice(queue.indexOf(f.mezan), 1); core.World.getNpcs().add(f.mezan); }
  f.npcs.push(f.mezan);
  const say = f.mezan.forceChat.bind(f.mezan);
  f.lines = [];
  f.mezan.forceChat = (text) => { f.lines.push([f.tick, text]); return say(text); };
  f.from = f.tick;
  return f;
}

/** A blow of the player's that lands on the next tick, for `damage`; 0 is a miss, or a spell's splash. */
const blow = (f, style, damage = 1) => core.CombatFactory.addPendingHit(
  new core.PendingHit(f.player, f.mezan, core.CombatFactory[`${style}_COMBAT`], { delay: 0, damage, rollAccuracy: false, handleAfterHitEffects: damage > 0 }));

const varbits = (f, id) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === id).map(({ tick: at, args }) => [at - f.from, args[1]]);
const hudNpc = (f) => f.calls.filter(({ name, args }) => name === "sendConfig" && args[0] === HUD_NPC).map(({ tick: at, args }) => [at - f.from, args[1]]);
const prayerSounds = (f) => f.calls.filter(({ name, args }) => name === "sendSoundEffect" && [2675, 2676, 2677].includes(args[0])).map(({ tick: at, args }) => [at, args[0]]);

test("he comes for the player as the arena loads, and his health bar shows after four ticks", async (t) => {
  const f = await arena(t);
  const start = f.mezan.getLocation().getY();
  tick(f);
  assert.ok(f.mezan.getCombat().getTarget() === f.player);
  ticks(f, 2);
  assert.ok(f.mezan.getLocation().getY() < start, "on his way");
  assert.deepEqual(hudNpc(f), []);
  tick(f);
  assert.deepEqual(hudNpc(f), [[4, FIGHTER]]);
  assert.deepEqual(varbits(f, HUD_BOSS), [[4, 1]]);
  assert.deepEqual(varbits(f, HUD_MAX), [[4, MEZAN_HP]]);
  f.mezan.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(7, core.HitMask.RED)]);
  tick(f);
  assert.equal(varbits(f, HUD_HP).at(-1)[1], MEZAN_HP - 7);
});

for (const [style, sound] of [["MELEE", 2676], ["RANGED", 2677], ["MAGIC", 2675]]) {
  test(`his call on protection from ${style.toLowerCase()} is heard`, async (t) => {
    const f = await arena(t);
    ticks(f, 5);
    for (let i = 0; i < 3; i++) { blow(f, style); ticks(f, 2); }
    assert.deepEqual(prayerSounds(f), []);
    blow(f, style);
    tick(f);
    const landed = f.tick;
    assert.equal(f.mezan.getHitpoints(), MEZAN_HP - 4, "the fourth lands unblocked");
    assert.deepEqual(prayerSounds(f), []);
    tick(f);
    assert.deepEqual(prayerSounds(f), [[landed + 1, sound]]);
    assert.equal(f.lines.at(-1)[0], landed + 1);
  });
}

test("beaten by the fourth blow in a style, he still calls on his god; by an earlier one he does not", async (t) => {
  for (const [blows, calls] of [[4, 1], [3, 0]]) {
    const f = await arena(t);
    ticks(f, 5);
    for (let i = 1; i < blows; i++) { blow(f, "MELEE"); ticks(f, 2); }
    blow(f, "MELEE", MEZAN_HP);
    ticks(f, 3);
    assert.equal(f.lines.length, calls);
    assert.deepEqual(prayerSounds(f).map(([, id]) => id), calls ? [2676] : []);
    assert.ok(!f.mezan.__tpProtecting, "no protection for a beaten man");
  }
});

test("a splash does not count toward the four; a miss with a weapon does", async (t) => {
  const f = await arena(t);
  ticks(f, 5);
  const strike = (style, damage) => { blow(f, style, damage); ticks(f, 2); };
  for (const damage of [1, 1, 1, 0]) strike("MAGIC", damage);
  assert.deepEqual(prayerSounds(f), [], "three spells and a splash");
  strike("MAGIC", 1);
  assert.deepEqual(prayerSounds(f).map(([, id]) => id), [2675]);
  for (const damage of [1, 0, 1, 0]) strike("MELEE", damage);
  assert.deepEqual(prayerSounds(f).map(([, id]) => id), [2675, 2676]);
});

const MINIMAP = 6719, RECRUITS = "quest.twilights_promise.recruits", ELSEWHERE = [3222, 3218, 0];
/** A blow that kills, through the real hit queue and death. */
const die = (f) => f.player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
const at = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
const teleport = (f) => core.TeleportHandler.teleport(f.player, new core.Location(...ELSEWHERE), core.TeleportType.NORMAL, false);
/** Neither held nor in the dark: the controls, the minimap and the screen are the player's again. */
function assertFree(f, when) {
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${when}: may walk`);
  assert.equal(f.player.isUntargetable(), false, `${when}: may be attacked`);
  assert.equal(varbits(f, MINIMAP).at(-1)?.[1] ?? 0, 0, `${when}: has the minimap`);
  assert.equal(f.player.getPacketSender().subInterfaceTargets.has(FADE), false, `${when}: sees`);
}
const colosseum = (f) => (f.player.getAttribute(RECRUITS) >> 6) & 3;
const praised = (f) => f.said.some(({ text }) => text.startsWith("You fought well"));

test("a player who dies before he gives the win gets none, one who dies after it keeps it, and neither hears him where they wake", async (t) => {
  for (const offset of [-2, -1, 0, 1, 2, 3, 4, 5, 6]) { // the player's last blow against his own, in ticks
    const f = await arena(t);
    ticks(f, 5);
    const start = Math.min(offset, 0);
    let from = null, blockedWhileDying = true;
    for (let i = start; i < 25; i++) {
      if (i === offset) die(f);
      if (i === 0) f.mezan.setHitpoints(0);
      const before = at(f);
      const dying = f.player.isDyingReturn();
      tick(f);
      if (dying && f.player.isDyingReturn()) {
        assert.deepEqual(at(f), before, `${offset}: the dying are not carried off`);
        from ??= i;
        if (i > from + 1) blockedWhileDying &&= f.player.getMovementQueue().isMovementBlocked();
      }
    }
    assert.ok(from !== null && blockedWhileDying, `${offset}: held by the death until the respawn`);
    assert.deepEqual(at(f), ELSEWHERE, `${offset}: the respawn`);
    // The win comes in the second tick after his fall, before that tick's blows.
    const win = offset < 1 ? 1 : 2;
    assert.equal(colosseum(f), win, `${offset}: the win`);
    const told = varbits(f, 9832).map(([, value]) => value);
    assert.deepEqual([...new Set(told)], win === 2 ? [1, 2] : [1], `${offset}: the client is told once, and nothing is taken back`);
    assert.ok(!praised(f), `${offset}: ${JSON.stringify(f.said.slice(-2))}`);
    assert.equal(f.mezan.isRegistered(), false, `${offset}: the arena is gone`);
    assertFree(f, offset);
    if (win === 1) continue;
    f.player.moveTo(new core.Location(...LOBBY));
    ticks(f, 2);
    await h.talk(f, h.spawn(f, MEZAN_ROOT, [1804, 9521, 0]));
    assert.ok(praised(f), `${offset}: his words wait at the lobby`);
    for (let i = 0; i < 20 && colosseum(f) < 3; i++) await h.continueLine(f);
    assert.equal(colosseum(f), 3, `${offset}: and the quest goes on`);
  }
});

test("his last word goes with the fade, and no box is left up in the arena", async (t) => {
  const f = await atHisWord(t);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  ticks(f, 6);
  assert.ok(f.player.getPrivateArea());
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
});

test("a player teleported off as he is beaten is not brought back, and hears nothing from him there", async (t) => {
  for (const offset of [0, 1, 2, 3, 4, 5, 6, 7]) {
    const f = await arena(t);
    ticks(f, 5);
    f.mezan.setHitpoints(0);
    ticks(f, offset);
    teleport(f);
    ticks(f, 14);
    assert.deepEqual(at(f), ELSEWHERE, `${offset}`);
    assert.ok(!praised(f), `${offset}`);
    assert.equal(colosseum(f), offset < 2 ? 1 : 2, `${offset}: the win stands once he has given it`);
    assert.equal(f.mezan.isRegistered(), false);
    assertFree(f, offset);
  }
});

test("the win and his words come to a player who stays", async (t) => {
  const f = await arena(t);
  ticks(f, 5);
  f.mezan.setHitpoints(0);
  ticks(f, 10);
  assert.deepEqual(at(f), LOBBY);
  assert.equal(colosseum(f), 2);
  assert.ok(praised(f));
  assertFree(f, "won");
});

test("the player goes up to him as he speaks, wherever he has walked in the lobby", async (t) => {
  // His tile and the player's: the four recordings' (f767aa45 t8743, c01f812a t1809; 7c529e18 t1415; 5cf2495e t12533).
  const RECORDED = [[[1805, 9521], [1804, 9521]], [[1803, 9520], [1803, 9521]], [[1803, 9522], [1803, 9521]]];
  const beside = ([x, y], [px, py]) => Math.abs(x - px) + Math.abs(y - py) === 1;
  // Ours: his other tiles, where the player ends beside him too, off his own tile (#5738) and off his corner.
  const OTHERS = [[1804, 9521], [1804, 9520], [1804, 9522], [1805, 9520], [1805, 9522], [1803, 9521]].map((tile) => [tile, null]);
  for (const [tile, expected] of [...RECORDED, ...OTHERS]) {
    const f = await arena(t);
    ticks(f, 5);
    f.mezan.setHitpoints(0);
    for (let i = 0; i < 10 && at(f)[0] !== LOBBY[0]; i++) tick(f);
    assert.deepEqual(at(f), LOBBY);
    const [root, ...rest] = [...core.World.getNpcs()].filter((npc) => npc?.getId() === MEZAN_ROOT);
    for (const npc of rest) core.World.getNpcs().remove(npc);
    root.moveTo(new core.Location(...tile, 0));
    const path = [];
    for (let i = 0; i < 8 && !praised(f); i++) { tick(f); path.push(at(f).slice(0, 2)); }
    assert.ok(praised(f), `${tile}`);
    assert.ok(path.slice(0, -1).every(([x, y]) => x === LOBBY[0] && y === LOBBY[1]), `${tile}: not before he speaks`);
    if (expected) assert.deepEqual(path.at(-1), expected, `${tile}: on the tick of his words`);
    ticks(f, 3);
    const end = at(f).slice(0, 2);
    assert.ok(beside(tile, end), `${tile}: beside him (${end})`);
    if (expected) assert.deepEqual(end, expected);
    assert.ok(h.shown(f)?.text.startsWith("You fought well"), "and he goes on speaking");
  }
});

test("a player who dies, teleports or is moved as the match fades in does not start it", async (t) => {
  for (const [name, leave] of [["death", die], ["teleport", teleport], ["move", (f) => f.player.moveTo(new core.Location(...ELSEWHERE))]]) {
    const f = await atHisWord(t);
    leave(f);
    f.player.getCombat().getHitQueue().process(core.World.getProcessCycle());
    for (let i = 0; i < 14; i++) {
      h.tick(f);
      f.player.getCombat().getHitQueue().process(core.World.getProcessCycle());
      assert.ok(f.player.getPrivateArea() === null, name);
    }
    assert.deepEqual(at(f), ELSEWHERE, name);
    assert.equal(h.shown(f), null, `${name}: no chatbox left up`);
    assertFree(f, name);
  }
});

test("the bar goes with the fade as he falls", async (t) => {
  const f = await arena(t);
  ticks(f, 5);
  const at = f.tick;
  f.mezan.setHitpoints(0);
  ticks(f, 3);
  assert.deepEqual(hudNpc(f).at(-1), [at + 2 - f.from, -1]);
  assert.deepEqual(varbits(f, HUD_BOSS).at(-1), [at + 2 - f.from, 0]);
});

test("leaving by the arena's exit takes the bar away, and one who leaves before it shows never sees it", async (t) => {
  for (const before of [6, 2]) {
    const f = await arena(t);
    ticks(f, before);
    f.player.moveTo(new core.Location(...LOBBY));
    ticks(f, 6);
    assert.equal(hudNpc(f).at(-1)?.[1] ?? -1, -1);
    assert.equal(f.mezan.isRegistered(), false);
  }
});
