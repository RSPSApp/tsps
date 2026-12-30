// Run after `yarn build`: node --test tests/legends-quest-heroes.test.cjs
//
// Legends' Quest: the totem on the dark path, where Nezikchened calls the three dead heroes one at a time, against
// rsprox.com e3c9417b978a45c0ba8c3d662e8fe1f9 (t2186-2553, called e3c9 below) and fa746e61c0834004a78ca44d04ed3a17
// (t7889-8160, fa74), whose scripted lines agree; and every way out of it, which no recording shows and is ours. Real Player,
// PlayerSession and ClientConnection, the real plugins, cache and map; clicks are packets and every tick is World.process.
// No client ran. The fixtures set the stage, the totem, the levels and the tile, and take the heroes' last hitpoints.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { STAGE, NPC, ITEM, ATTR, LOC } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const Demon = require("../plugins/quests/legendsquest/Demon.LegendsQuest");
const { Server } = require("../dist/Server");
const { GameConstants } = require("../dist/game/GameConstants");

const BESIDE = [2851, 2917, 0], POLE = [2852, 2917, 0], AWAY = [3222, 3218, 0];
const BUSY = 12393, TABLET = 8007, SKELETON_ATTACK = 776, RECOIL = 2550;
const HEROES = [NPC.SAN_TOJALON, NPC.IRVIG_SENAY, NPC.RANALPH_DEVERE];
let core, common;

before(async () => {
  h.key = "legends_quest";
  await h.setup([[2852, 2917], [3222, 3218]], { definitions: true });
  core = h.core;
  common = Demon.common();
});
after(() => h.teardown());

function go(f, count = 1) { for (let i = 0; i < count; i++) { f.tick++; core.World.process(); } }
function until(f, done, what, limit = 60) { for (let i = 0; i < limit; i++) { if (done()) return; go(f); } assert.fail(`${what} within ${limit} ticks`); }
const send = (f, packet) => f.connection.dispatch([packet]);
const own = (f, id) => core.NPC.ownedBy(f.player).find((npc) => npc.isRegistered() && npc.isVisible() && (id === undefined || npc.getId() === id)) ?? null;
const standing = (f) => core.NPC.ownedBy(f.player).filter((npc) => npc.isRegistered()).length;
const demon = (f) => own(f, NPC.NEZIKCHENED);
const beaten = (f) => Number(f.player.getAttribute(Demon.HEROES_ATTRIBUTE) ?? 0);
const xy = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const distance = (a, b) => Math.max(...xy(a).map((value, i) => Math.abs(value - xy(b)[i])));
const calls = (f, name, id) => f.calls.filter((call) => call.name === name && call.args[0] === id);
const lines = (f, from) => f.messages.filter((m) => m.tick >= from && !/music track/.test(m.text)).map((m) => [m.tick - from, m.text]);
const overheads = (f, from) => f.over.filter((o) => o.tick >= from).map((o) => [o.tick - from, o.id, o.text]);
const held = (f) => f.player.getCombat().isHeldStall() || common.isBusy(f.player);
const lastBusy = (f) => calls(f, "sendVarbit", BUSY).at(-1)?.args[1] ?? 0;

/** Beside the pole with the totem, at stage 30 (or as given), after Viyeldi was slain. */
function actor(t, { stage = STAGE.TOTEM, slain = 1, heroes = 0, at = BESIDE } = {}) {
  const f = h.actor(t, { at, stage: 0, done: [], attributes: { "account:onboarded": true, [ATTR.VIYELDI]: slain, [Demon.HEROES_ATTRIBUTE]: heroes } });
  const { player } = f, skills = player.getSkillManager();
  for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER, core.Skill.DEFENCE, core.Skill.ATTACK, core.Skill.STRENGTH]) skills.setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setAttribute("quest.legends_quest.schema", 1);
  h.quest().setStage(player, stage);
  player.getInventory().add(new core.Item(ITEM.YOMMI_TOTEM, 1), false);
  player.getSession().setTurnPacketProcessor(() => {
    const { first } = f;
    f.first = null;
    first?.();
    f.connection.processTurnPackets();
  });
  f.over = [];
  const { spawn } = common;
  common.spawn = (who, id, ...rest) => {
    const npc = spawn(who, id, ...rest);
    if (npc && who === player) {
      const say = npc.forceChat.bind(npc);
      npc.forceChat = (text, ...more) => { f.over.push({ tick: f.tick, id, text }); return say(text, ...more); };
    }
    return npc;
  };
  t.after(() => { common.spawn = spawn; common.units.demon.reset(player); for (const id of Object.values(NPC)) common.despawn(player, id); });
  go(f, 2);
  return f;
}
const useTotem = (f, slot = f.player.getInventory().getSlotForItemId(ITEM.YOMMI_TOTEM)) =>
  send(f, { type: "item_on_object", objectId: LOC.TOTEM_POLE, x: POLE[0], y: POLE[1], itemId: ITEM.YOMMI_TOTEM, slot, widgetId: 149 << 16 });
const box = (f) => h.shown(f)?.text ?? "";
/** The totem on the pole and its box continued; `f.start` is the tick he comes on. */
async function summon(f) {
  await useTotem(f);
  until(f, () => box(f).startsWith("You attempt to replace"), "the pole's box", 20);
  await send(f, { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 });
  until(f, () => demon(f), "the demon", 3);
  f.start = f.tick;
}
const heal = (f) => { f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false); };
/** The hero's last hitpoint goes in this tick. The next one opens his end. */
function beat(f, npc = own(f)) { npc.setHitpoints(0); }

/** The scene's moments, each with how many ticks in it stands and the heroes beaten by then. */
const MOMENTS = {
  "his first speech": { ticks: 7, heroes: 0, held: true },
  "a hero not yet speaking": { ticks: 19, heroes: 0 },
  "a hero's fight": { ticks: 24, heroes: 0 },
  "a hero's last hit": { ticks: 24, beat: 0, heroes: 1 },
  "a hero's end": { ticks: 24, beat: 2, heroes: 1, held: true },
  "nobody there": { ticks: 24, beat: 6, heroes: 1, held: true },
  "his second speech": { ticks: 24, beat: 14, heroes: 1, held: true },
};
async function reach(f, { ticks, beat: after }) {
  await summon(f);
  go(f, ticks);
  heal(f);
  if (after === undefined) return;
  beat(f);
  go(f, after);
}
/** Nothing of a fight left on the player, and it can be begun again with no relog, at the hero still to come. */
async function startsAgain(f, what, heroes) {
  const { player } = f;
  assert.equal(standing(f), 0, `${what}: nobody of the fight is left`);
  assert.equal(common.units.demon.active(player), false, what);
  assert.deepEqual([held(f), lastBusy(f)], [false, 0], `${what}: nothing holds the player`);
  assert.equal(player.getMovementQueue().getMobility().canMove(), true, what);
  assert.deepEqual([h.stage(f), beaten(f)], [STAGE.DEMON_TOTEM, heroes], what);
  player.moveTo(new core.Location(...BESIDE));
  if (!player.getInventory().contains(ITEM.YOMMI_TOTEM)) player.getInventory().add(new core.Item(ITEM.YOMMI_TOTEM, 1), false);
  heal(f);
  go(f, 2);
  await summon(f);
  go(f, heroes === 7 ? 16 : 18);
  assert.equal(own(f)?.getId(), HEROES[[0, 1, 3].indexOf(heroes)] ?? NPC.NEZIKCHENED, `${what}: and again`);
}

test("the whole scene, line by line and tick by tick (e3c9 t2186-2553, fa74 t7889-8160)", async (t) => {
  const f = actor(t), { player } = f;
  const N = "Nezikchened: ";
  const chant = [[0, N + "And now thou seekst to defile my sanctuary..."], [3, N + "I will teach thee a final lesson!"], [6, "The demon begins to chant..."],
    [9, N + "Protectors of the sacred water, ye alive in death, "], [12, N + "do not rest while this Vacu draws breath!"], [15, "The demon is summoning the dead heroes from the Viyeldi caves!"]];
  const comes = (name) => [[18, `${name}: Corrupted are we now Viyeldi is slain..`], [20, `${name}:Slaves to this demon and forced to bring pain...`]];
  const falls = [
    [[0, "A nerve tingling scream echoes around you as you slay San Tojalon."], [2, "San Tojalon: Argh!"], [4, "San Tojalon: I beg you... slay the beast! Free me from this torment!"]],
    [[0, "A nerve tingling scream echoes around you"], [0, "as you slay Irvig Senay."], [3, "Irvig Senay: Argh!"], [6, "Irvig Senay: Doomed! Doomed to eternal torment..."], [9, "Irvig Senay: until the beast is slain..."]],
    [[0, "A nerve tingling scream echoes around you "], [0, "as you slay Ranalph Devere."], [3, "Ranalph Devere: Argh!"], [6, "Ranalph Devere: Forever will I languish in torment..."], [9, "Ranalph Devere:... until the beast is slain!"]],
  ];
  const said = [["Argh!"], ["Argh!", "Doomed! Doomed to eternal torment..."], ["Argh!", "Forever will I languish in torment..."]];
  await summon(f);
  assert.equal(h.stage(f), STAGE.DEMON_TOTEM);
  let from = f.start;
  for (const [index, id] of HEROES.entries()) {
    const name = ["San Tojalon", "Irvig Senay", "Ranalph Devere"][index];
    assert.ok(demon(f), `${name}: he speaks first`);
    assert.ok(distance(demon(f), player) <= 3);
    go(f, 17);
    assert.deepEqual([own(f).getId(), held(f), lastBusy(f)], [NPC.NEZIKCHENED, true, 1]);
    go(f);
    const hero = own(f);
    assert.deepEqual([hero.getId(), demon(f), held(f), lastBusy(f)], [id, null, false, 0], `${name} is there and the demon is not (e3c9 t2204, t2295, t2444)`);
    assert.ok(distance(hero, player) >= 1 && distance(hero, player) <= 3);
    go(f, 2);
    assert.deepEqual(lines(f, from), [...chant, ...comes(name)]);
    assert.deepEqual(overheads(f, from), [
      ...[0, 1, 3, 4].map((i) => [chant[i][0], NPC.NEZIKCHENED, chant[i][1].slice(N.length)]),
      [18, id, "Corrupted are we now Viyeldi is slain.."], [20, id, "Slaves to this demon, forced to bring pain..."],
    ]);
    assert.equal(standing(f), 1, "only the hero is in the world");
    until(f, () => calls(f, "sendSoundEffect", SKELETON_ATTACK).some((call) => call.tick > from + 18), `${name}'s swing`, 12);
    heal(f);
    beat(f, hero);
    assert.deepEqual([beaten(f), hero.isRegistered(), held(f)], [(2 << index) - 1, true, false], "he stays up");
    go(f);
    from = f.tick;
    const gone = falls[index].at(-1)[0];
    assert.deepEqual([held(f), lastBusy(f)], [true, 1]);
    go(f, gone - 1);
    assert.equal(hero.isRegistered(), true);
    go(f);
    assert.equal(standing(f), 0, `${name} goes with his last line (e3c9 t2274, t2423, t2534)`);
    go(f, 2);
    assert.equal(standing(f), 0);
    assert.deepEqual(lines(f, from), falls[index]);
    assert.deepEqual(overheads(f, from), said[index].map((text, i) => [falls[index].find(([, line]) => line.endsWith(text))[0], id, text]));
    assert.equal(calls(f, "sendVarbit", BUSY).filter((call) => call.tick >= from).length, 1, "one hold, from his fall on");
    go(f);
    from = f.tick;
  }
  const prayer = player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);
  assert.equal(prayer, 99, "no Prayer taken for a hero");
  go(f, 15);
  assert.equal(held(f), true);
  go(f);
  assert.deepEqual(lines(f, from), [chant[0], chant[1], [6, "The demon screams in rage..."], [8, N + "Graaaaargh!"], [10, N + "I'll kill thee myself!"],
    [12, "You feel a great sense of loss..."], [14, N + "Thy faith will help you little here."]]);
  assert.deepEqual([held(f), lastBusy(f), standing(f)], [false, 0, 1]);
  assert.equal(player.getSkillManager().getCurrentLevel(core.Skill.PRAYER), 25, "three quarters gone, as 48 -> 12 (fa74 t8156)");
  heal(f);
  beat(f);
  go(f);
  assert.equal(h.stage(f), STAGE.DEMON_FINAL);
  until(f, () => standing(f) === 0, "his going", 20);
});

test("the totem on the pole does nothing while he speaks his end (e3c9 t2742, t2745), and replaces it once he falls (t2753, fa74 t8246)", async (t) => {
  const f = actor(t, { heroes: 7 });
  await summon(f);
  go(f, 16);
  heal(f);
  beat(f);
  go(f, 5);
  for (let i = 0; i < 2; i++) {
    await useTotem(f);
    go(f, 3);
    assert.deepEqual([box(f), held(f), h.stage(f)], ["", true, STAGE.DEMON_FINAL]);
  }
  go(f, 3);
  await useTotem(f);
  go(f, 2);
  assert.ok(box(f).startsWith("You remove the corrupted totem pole"), box(f));
  assert.equal(standing(f), 1, "he is still falling");
  until(f, () => standing(f) === 0, "his going", 8);
});

test("he and the heroes come within three tiles, on every recorded tile and only where he gets at the player", (t) => {
  // By the player's tile: his (the south-west one of three by three) and the heroes' (e3c9, fa74).
  const recorded = [
    [BESIDE, [[2848, 2919], [2850, 2920], [2850, 2917], [2851, 2919]], [[2848, 2919], [2851, 2918], [2849, 2918]]],
    [[2852, 2918, 0], [[2850, 2918], [2853, 2920], [2853, 2917], [2851, 2919]], [[2853, 2919], [2853, 2921], [2854, 2920]]],
  ];
  const { random } = Math;
  t.after(() => { Math.random = random; });
  for (const [at, his, theirs] of recorded) for (const [size, seen] of [[Demon.SIZE.DEMON, his], [Demon.SIZE.HERO, theirs]]) {
    const f = actor(t, { at }), tiles = new Set();
    for (let i = 0; i < 100; i++) {
      Math.random = () => i / 100;
      f.player.setAttribute(Demon.HEROES_ATTRIBUTE, [0, 1, 3, 7][i % 4]);
      tiles.add(Demon.near(f.player, size, POLE).slice(0, 2).join());
    }
    Math.random = random;
    for (const tile of seen) assert.ok(tiles.has(tile.join()), `${tile} from ${at}`);
    for (const tile of tiles) {
      const [x, y] = tile.split(",").map(Number);
      assert.ok(Math.max(Math.abs(x - at[0]), Math.abs(y - at[1])) <= 3 && tile !== at.slice(0, 2).join());
      assert.notEqual(core.RegionManager.blocked(new core.Location(x, y, 0), null), true);
      // Put there, a hero has swung within eight ticks of his second line, and the player has not moved.
      if (size !== Demon.SIZE.HERO) continue;
      const hero = common.spawn(f.player, NPC.IRVIG_SENAY, [x, y, 0]), swings = calls(f, "sendSoundEffect", SKELETON_ATTACK).length;
      hero.getCombat().attack(f.player);
      go(f, 8);
      assert.ok(calls(f, "sendSoundEffect", SKELETON_ATTACK).length > swings, `${tile} from ${at}: he gets at the player`);
      heal(f);
      h.PM.removeNpc(hero);
    }
  }
});

function executions(t, f) {
  const landed = [], { executeHit } = core.CombatFactory;
  core.CombatFactory.executeHit = function (hit) {
    if (hit.getTarget() === f.player) landed.push([f.tick, hit.getAttacker()]);
    return executeHit.call(this, hit);
  };
  t.after(() => { core.CombatFactory.executeHit = executeHit; });
  return landed;
}

const attack = (f, npc) => send(f, { type: "npc_option", index: npc.getIndex(), clickType: 2 });

function release(f, npc, landed, start) {
  const swings = calls(f, "sendSoundEffect", Demon.SOUND.ATTACK).filter((c) => c.tick >= start).map((c) => c.tick - start);
  assert.deepEqual(swings, [1, 6, 12, 17]);
  assert.deepEqual(landed.filter(([, who]) => who === npc).map(([tick]) => tick - start), [16, 16, 16, 17]);
}

const placements = [
  [BESIDE, [[2848, 2919], [2850, 2920], [2850, 2917], [2851, 2919]]],
  [[2852, 2918, 0], [[2850, 2918], [2853, 2920], [2853, 2917], [2851, 2919]]],
];
for (const [at, tiles] of placements) for (const [index, tile] of tiles.entries()) {
  test(`Nezikchened from ${tile} against ${at}: ${index === 3 ? "three then one at release" : "four hits together at the handoff"}`, async (t) => {
    const f = actor(t, { at, heroes: (1 << index) - 1 }), landed = executions(t, f);
    // Select the recorded approach only. Movement, attack rolls and hit delivery stay live.
    const { random } = Math;
    try {
      Math.random = () => at === BESIDE ? 0.1 : 0.9;
      await summon(f);
    } finally { Math.random = random; }
    const npc = demon(f);
    assert.deepEqual(xy(npc), tile);
    if (index === 3) {
      go(f, 16);
      assert.deepEqual([held(f), lastBusy(f), landed.length], [false, 0, 3]);
      go(f);
      release(f, npc, landed, f.start);
      return;
    }
    if (at !== BESIDE && index === 0) {
      go(f);
      assert.deepEqual(xy(npc), tile);
      go(f);
      assert.deepEqual(xy(npc), [2849, 2918]);
    }
    if (at === BESIDE && index === 2) {
      go(f);
      assert.deepEqual(xy(npc), [2850, 2918]);
    }
    go(f, f.start + 17 - f.tick);
    assert.deepEqual(landed, []);
    go(f);
    const swings = calls(f, "sendSoundEffect", Demon.SOUND.ATTACK).map((c) => c.tick - f.start);
    const first = at === BESIDE ? [1, 2, 2] : [3, 1, 1];
    assert.equal(swings[0], first[index]);
    const blocks = f.animations.filter((a) => a.tick > f.start && a.id === f.player.getBlockAnim()).map((a) => a.tick - f.start);
    for (const tick of swings) assert.ok(blocks.includes(tick), `block at +${tick}`);
    assert.deepEqual(swings, [0, 5, 10, 15].map((delay) => delay + swings[0]));
    assert.deepEqual(landed.map(([tick, who]) => [tick - f.start, who === npc]), Array(4).fill([18, true]));
    assert.equal(own(f).getId(), HEROES[index]);
    go(f);
    assert.equal(npc.isRegistered(), false);
  });
}

// San still swings at 2273/7971 and Irvig at 2415/8054. Ranalph's last 776 is at 2524/8130.
for (const [index, id] of HEROES.entries()) {
  for (const way of ["attack", "poison", "recoil", "vengeance", "bystander", "none"]) {
    test(`${id} at one HP, only ${way}: credit, farewell and next opponent`, async (t) => {
      const mask = (1 << index) - 1;
      const f = actor(t, { heroes: mask }), { player } = f, landed = executions(t, f);
      const other = way === "bystander" ? actor(t, { at: [2850, 2918, 0] }) : null;
      player.setAutoRetaliate(false);
      other?.player.setAutoRetaliate(false);
      await summon(f);
      go(f, 20);
      const hero = own(f), queue = hero.getCombat().getHitQueue();
      assert.equal(hero.getId(), id);
      hero.setHitpoints(1);
      heal(f);
      if (way === "attack") await attack(f, hero);
      if (way === "poison") assert.ok(core.CombatFactory.poisonEntity(hero, 30));
      if (way === "recoil") player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(RECOIL, 1));
      if (way === "vengeance") player.setHasVengeance(true);
      if (other) await attack(other, hero);
      if (other || way === "none") {
        for (let i = 0; i < 40; i++) { heal(f); go(f); }
        assert.ok(landed.some(([, who]) => who === hero));
        assert.equal(queue.getLastAppliedHit(), null);
        assert.deepEqual([hero.getHitpoints(), beaten(f), hero.isRegistered()], [1, mask, true]);
        if (other) assert.equal(other.player.getCombat().getTarget(), null);
        return;
      }
      until(f, () => { heal(f); return hero.getHitpoints() <= 0; }, way, 400);
      const hit = queue.getLastAppliedHit();
      assert.equal(hit.getSource() === (way === "poison" ? null : player), true);
      assert.equal(hit.getHealthLost(), 1);
      if (way === "attack") assert.deepEqual([hit.isReflected(), hit.getHitmask()], [false, core.HitMask.RED]);
      else if (way === "poison") assert.equal(hit.getHitmask(), core.HitMask.GREEN);
      else {
        assert.equal(hit.getOrigin(), way);
        assert.ok(hit.isReflected());
      }
      assert.equal(beaten(f), mask | (1 << index));
      const killed = f.tick, anims = [], animate = hero.performAnimation.bind(hero);
      hero.performAnimation = (anim, ...rest) => { anims.push(anim.getId()); return animate(anim, ...rest); };
      go(f, index === 0 ? 5 : 10);
      assert.equal(hero.isRegistered(), false);
      assert.equal(landed.some(([tick, who]) => who === hero && tick > killed), false);
      const sounds = calls(f, "sendSoundEffect", SKELETON_ATTACK).filter((c) => c.tick > killed).map((c) => c.tick);
      const blocks = f.animations.filter((a) => a.tick > killed && a.id === player.getBlockAnim()).map((a) => a.tick);
      assert.deepEqual(blocks, sounds);
      assert.equal(anims.filter((a) => a === hero.getAttackAnim()).length, sounds.length);
      if (index === 2) assert.deepEqual(sounds, []);
      else {
        assert.ok(sounds.length > 0);
        for (let i = 1; i < sounds.length; i++) assert.equal(sounds[i] - sounds[i - 1], 4);
      }
      assert.equal(f.messages.filter((m) => m.text.includes("as you slay")).length, 1);
      assert.equal(core.World.getItems().some((item) => item.getOwner() === player.getUsername()), false);
      go(f, 3);
      const returned = demon(f), start = f.tick;
      assert.ok(returned);
      go(f, index === 2 ? 17 : 18);
      if (index === 2) release(f, returned, landed, start);
      assert.equal(own(f)?.getId(), HEROES[index + 1] ?? NPC.NEZIKCHENED);
    });
  }
}

const OUT = {
  "a real death": async (f) => { f.player.setHitpoints(0); f.player.appendDeath(); go(f, 14); },
  "a TeleportHandler teleport": async (f) => { core.TeleportHandler.teleport(f.player, new core.Location(...AWAY), core.TeleportType.NORMAL, false); go(f, 10); },
  "a move by something else": async (f) => { f.player.moveTo(new core.Location(...AWAY)); go(f, 3); },
};
for (const [how, leave] of Object.entries(OUT)) {
  test(`${how} ends it at any moment, with nothing left over, and it starts again at the hero still to come`, async (t) => {
    for (const [name, moment] of Object.entries(MOMENTS)) {
      const f = actor(t);
      await reach(f, moment);
      const said = f.messages.length;
      await leave(f);
      const late = f.messages.length;
      go(f, 25);
      assert.equal(f.messages.slice(late).filter((m) => /:|demon|slay/.test(m.text)).length, 0, `${name}: no line after (${said})`);
      await startsAgain(f, name, moment.heroes);
    }
  });
}

test("a teleport tablet: dropped while the player is held, as every click is, and otherwise it ends the fight", async (t) => {
  for (const [name, moment] of Object.entries(MOMENTS)) {
    const f = actor(t), inventory = f.player.getInventory();
    await reach(f, moment);
    inventory.add(new core.Item(TABLET, 1), false);
    await send(f, { type: "inventory_action", itemId: TABLET, slot: inventory.getSlotForItemId(TABLET), widgetId: 149 << 16, option: "Break" });
    go(f, 12);
    // The click after a last hit is heard a tick later, when he is falling.
    if (moment.held || moment.beat === 0) assert.deepEqual([inventory.contains(TABLET), distance(f.player, { getLocation: () => new core.Location(...POLE) }) <= 1], [true, true], name);
    else await startsAgain(f, name, moment.heroes);
  }
});

test("his own fight cut short begins again without the heroes; his end cut short leaves the pole to be replaced", async (t) => {
  const leaves = { ...OUT, "a logout": async (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); go(f, 2); } };
  for (const [how, leave] of Object.entries(leaves)) for (const won of [false, true]) {
    const f = actor(t, { heroes: 7 }), what = `${how}, ${won ? "his end" : "his fight"}`;
    await summon(f);
    go(f, 20);
    heal(f);
    if (won) {
      beat(f);
      go(f, 3);
    }
    await leave(f);
    go(f, 20);
    assert.deepEqual([standing(f), held(f), lastBusy(f), h.stage(f)], [0, false, 0, won ? STAGE.DEMON_FINAL : STAGE.DEMON_TOTEM], what);
    if (how === "a logout") continue;
    heal(f);
    f.player.moveTo(new core.Location(...BESIDE));
    if (!f.player.getInventory().contains(ITEM.YOMMI_TOTEM)) f.player.getInventory().add(new core.Item(ITEM.YOMMI_TOTEM, 1), false);
    go(f, 2);
    if (won) {
      await useTotem(f);
      until(f, () => box(f).startsWith("You remove the corrupted totem pole"), `${what}: the pole's box`, 5);
    } else {
      await summon(f);
      go(f, 16);
      assert.deepEqual([own(f)?.getId(), held(f)], [NPC.NEZIKCHENED, false], what);
    }
  }
});

test("a logout notification ends it at each sampled moment: nobody stays and the heroes beaten are kept", async (t) => {
  for (const [name, moment] of Object.entries(MOMENTS)) {
    const f = actor(t);
    await reach(f, moment);
    const npcs = core.NPC.ownedBy(f.player);
    f.first = () => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); core.World.getPlayers().remove(f.player); };
    go(f, 30);
    assert.ok(npcs.every((npc) => !npc.isRegistered()), name);
    assert.equal(core.NPC.ownedBy(f.player).filter((npc) => npc.isRegistered()).length, 0, name);
    assert.deepEqual([h.stage(f), beaten(f)], [STAGE.DEMON_TOTEM, moment.heroes], name);
  }
});

function force(f) {
  const start = f.player.getLocation().clone();
  core.TaskManager.submit(new core.ForceMovementTask(f.player, 6, new core.ForceMovement(start, new core.Location(-1, 0, 0), 0, 170, 2, 0)));
  go(f, 9);
  assert.deepEqual(xy(f.player), [start.getX() - 1, start.getY()]);
  assert.equal(f.player.getForceMovement(), null);
}

for (const mask of [0, 1, 3, 7]) {
  test(`forced movement stops the hold and the free fight, mask ${mask}, with a clean retry`, async (t) => {
    const f = actor(t, { heroes: mask });
    f.player.setAutoRetaliate(false);
    const opening = mask === 7 ? 16 : 18;
    await summon(f);
    // Sweep every opening tick, both sides of the handoff, and each attack phase.
    for (let tick = 0; tick < opening; tick++) {
      go(f, tick);
      force(f);
      await startsAgain(f, `+${tick}`, mask);
      if (tick + 1 < opening) {
        common.units.demon.reset(f.player);
        go(f, 2);
        await summon(f);
      }
    }
    // Each retry is the next attempt. For the exhaustive sweep advance the world clock over
    // whole attack cycles only. Separately run the timeout from start to finish without skips.
    const last = process.env.LEGENDS_FORCE_SWEEP ? 1000 : 10;
    const speed = mask === 7 ? 5 : 4;
    for (let age = 0; age <= last; age++) {
      const skip = Math.max(0, Math.floor((age - 10) / speed) * speed);
      go(f, age - skip);
      core.World.processCycle += skip;
      assert.ok(common.units.demon.active(f.player));
      force(f);
      await startsAgain(f, `combat +${age}`, mask);
    }
  });

  test(`mask ${mask}: distance from the current NPC and elapsed ticks since release`, async (t) => {
    const f = actor(t, { heroes: mask });
    f.player.setAutoRetaliate(false);
    await summon(f);
    go(f, mask === 7 ? 16 : 18);
    const npc = own(f);
    npc.getMovementQueue().setBlockMovement(true);
    for (const distance of [19, 20, 21]) {
      f.player.moveTo(new core.Location(npc.getLocation().getX() - distance, npc.getLocation().getY(), 0));
      go(f);
      assert.equal(npc.isRegistered(), distance <= 20, String(distance));
    }
    await startsAgain(f, "too far", mask);
    const again = own(f);
    for (let age = 1; age <= 1002; age++) {
      heal(f);
      go(f);
      if (age >= 999) assert.equal(again.isRegistered(), age <= 1000, String(age));
    }
    await startsAgain(f, "too long", mask);
  });
}

test("a forced move during each farewell, the empty gap and the return preserves the kill", async (t) => {
  for (const mask of [0, 1, 3, 7]) {
    const f = actor(t, { heroes: mask });
    f.player.setAutoRetaliate(false);
    const next = (mask << 1) | 1;
    const end = mask === 7 ? 18 : (mask === 0 ? 5 : 10) + 3 + (next === 7 ? 16 : 18);
    for (let tick = 0; tick <= end; tick++) {
      f.player.setAttribute(Demon.HEROES_ATTRIBUTE, mask);
      h.quest().setStage(f.player, STAGE.DEMON_TOTEM);
      f.player.moveTo(new core.Location(...BESIDE));
      heal(f);
      go(f, 2);
      await summon(f);
      go(f, 22);
      beat(f);
      go(f, tick);
      force(f);
      assert.deepEqual([standing(f), held(f), lastBusy(f)], [0, false, 0]);
      if (mask === 7 && h.stage(f) === STAGE.DEMON_FINAL) {
        f.player.moveTo(new core.Location(...BESIDE));
        go(f, 2);
        await useTotem(f);
        until(f, () => box(f).startsWith("You remove the corrupted"), "replacement", 5);
        await send(f, { type: "interface_close" });
        go(f, 20); // the good pole stands 19 ticks; the next round clicks the corrupted one
      } else {
        await startsAgain(f, `fall +${tick}`, mask === 7 ? mask : next);
        common.units.demon.reset(f.player);
      }
    }
  }
});

const STAYS = {
  Escape: () => ({ type: "interface_close" }),
  "the run orb": () => ({ type: "varp_transmit", varpId: 173, value: 1 }),
  "an emote": () => ({ type: "emote", index: 0, loop: false }),
  "a side tab": () => ({ type: "varp_transmit", varpId: 168, value: 4 }),
  "a step": (f) => ({ type: "move", worldX: f.player.getLocation().getX() - 1, worldY: f.player.getLocation().getY(), modifierFlags: 0, run: false }),
  "the totem on the pole": (f) => ({ type: "item_on_object", objectId: LOC.TOTEM_POLE, x: POLE[0], y: POLE[1], itemId: ITEM.YOMMI_TOTEM, slot: f.player.getInventory().getSlotForItemId(ITEM.YOMMI_TOTEM), widgetId: 149 << 16 }),
};
test("Escape, the run orb, an emote, a side tab, a step or the totem on the pole again do not disturb it", async (t) => {
  for (const [what, packet] of Object.entries(STAYS)) for (const [name, moment] of Object.entries(MOMENTS)) {
    const f = actor(t);
    await reach(f, moment);
    const at = xy(f.player);
    await send(f, packet(f));
    go(f, 1);
    if (moment.held) assert.deepEqual(xy(f.player), at, `${what}, ${name}: held where they stand`);
    until(f, () => { heal(f); return HEROES.includes(own(f)?.getId()) && !held(f); }, `${what}, ${name}: a hero`, 45);
    go(f, 3);
    assert.deepEqual([own(f).getId(), standing(f), box(f)], [HEROES[moment.heroes], 1, ""], `${what}, ${name}`);
  }
});

test("a bank, a prompt or another feature's box opened over it stays open, and the scene goes on", async (t) => {
  const opens = {
    bank: [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12],
    prompt: [(f) => { f.player.setEnteredAmountAction({ execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("How many?"); }, (f) => f.player.getPacketSender().hasInputPrompt()],
    box: [(f) => core.StatementDialogue.send(f.player, "Somebody else's box."), (f) => f.player.getPacketSender().getChatboxGroupId() === 229],
  };
  for (const [what, [open, up]] of Object.entries(opens)) {
    const f = actor(t);
    await summon(f);
    go(f, 4);
    open(f);
    go(f, 12);
    assert.equal(up(f), true, `${what}: still up in his speech`);
    go(f, 3);
    assert.equal(own(f)?.getId(), NPC.SAN_TOJALON, what);
  }
});

test("a second player beside the first sees neither fight nor hero, cannot attack him, and has a scene of their own", async (t) => {
  const one = actor(t), two = actor(t, { at: [2850, 2918, 0] });
  await summon(one);
  go(one, 20);
  const hero = own(one);
  assert.deepEqual([hero.isOwnerOnly(), hero.getOwner()], [true, one.player]);
  await send(two, { type: "npc_option", index: hero.getIndex(), clickType: 2 });
  go(one, 4);
  assert.deepEqual([hero.getCombat().damageMapContains(two.player), two.player.getCombat().getTarget()], [false, null]);
  two.tick = one.tick;
  await summon(two);
  heal(one);
  beat(one, hero);
  two.player.moveTo(new core.Location(...AWAY));
  go(two, 3);
  assert.equal(standing(two), 0);
  go(one, 23);
  heal(one);
  assert.deepEqual([own(one)?.getId(), beaten(one), beaten(two)], [NPC.IRVIG_SENAY, 1, 0]);
});

test("the player who dies on the tick a hero falls has beaten him, and comes back to the next", async (t) => {
  const f = actor(t);
  await summon(f);
  go(f, 22);
  beat(f);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  go(f, 14);
  await startsAgain(f, "both", 1);
});

test("the player who dies on the tick Nezikchened falls has not beaten him: the stage stays and he is fought again", async (t) => {
  const f = actor(t, { heroes: 7 });
  await summon(f);
  go(f, 20);
  beat(f);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  go(f, 14);
  await startsAgain(f, "both", 7);
});

/** The real server stop with its shutdown hooks, called off because its saves fail. */
async function stopCalledOff() {
  const saves = GameConstants.PLAYER_PERSISTENCE, { refusedAtShutdown } = saves, { error } = console;
  let refused = 0;
  saves.refusedAtShutdown = () => { refused++; return Promise.reject(new Error("write failed")); };
  // Only the failure made here is kept from the hook log.
  console.error = (...args) => { if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args); };
  try {
    await Server.gracefulShutdown("test");
  } finally {
    saves.refusedAtShutdown = refusedAtShutdown;
    console.error = error;
  }
  assert.deepEqual([refused, Server.isShuttingDown()], [1, false], "stopped and called off");
}

/** Fights on, with the totem on the pole whenever nobody is there, to stage 35 and his going. Returns who was beaten. */
async function playOn(f) {
  const fought = [];
  for (let i = 0; i < 250 && h.stage(f) !== STAGE.DEMON_FINAL; i++) {
    heal(f);
    assert.ok(standing(f) <= (common.units.demon.active(f.player) ? 2 : 0), `${standing(f)} in the world`);
    const npc = own(f);
    if (!common.units.demon.active(f.player)) {
      assert.deepEqual([held(f), lastBusy(f)], [false, 0], "nothing holds the player");
      await summon(f);
    } else if (npc && !held(f) && npc.getHitpoints() > 0) {
      fought.push(npc.getId());
      beat(f, npc);
    }
    go(f);
  }
  assert.equal(h.stage(f), STAGE.DEMON_FINAL, `played on to the end, after ${fought}`);
  until(f, () => standing(f) === 0, "his going", 20);
  assert.deepEqual([held(f), lastBusy(f), common.units.demon.active(f.player)], [false, 0, false]);
  return fought;
}

/** Runs `check` for every tick and names all that fail, not only the first. */
async function everyTick(from, to, check) {
  const broken = [];
  for (let tick = from; tick <= to; tick++) {
    try { await check(tick); } catch (err) { broken.push(`+${tick}: ${err.message.split("\n")[0]}`); }
  }
  assert.deepEqual(broken, []);
}

for (const [index, name] of ["San Tojalon", "Irvig Senay", "Ranalph Devere"].entries()) {
  const gone = index === 0 ? 5 : 10, back = gone + 3, mask = (2 << index) - 1;
  for (const [part, from, to] of [["farewell", 0, gone - 1], ["gap", gone, back - 1], ["return", back, back + (index === 2 ? 16 : 18)]]) {
    test(`a server stop called off at every tick of ${name}'s ${part}: he stays beaten and it is played on to stage 35`, async (t) => {
      await everyTick(from, to, async (tick) => {
        const f = actor(t, { heroes: mask >> 1 });
        try {
          await summon(f);
          go(f, 22);
          heal(f);
          beat(f);
          go(f, tick);
          assert.equal(own(f)?.getId(), part === "farewell" ? HEROES[index] : part === "gap" ? undefined : tick === back + 18 ? HEROES[index + 1] : NPC.NEZIKCHENED);
          await stopCalledOff();
          assert.equal(beaten(f), mask);
          assert.deepEqual(await playOn(f), [...HEROES.slice(index + 1), NPC.NEZIKCHENED]);
          assert.equal(beaten(f), 7);
        } finally { common.units.demon.reset(f.player); }
      });
    });
  }
}

test("a server stop called off at every tick of his first speech: it is played on to stage 35", async (t) => {
  for (const heroes of [0, 7]) await everyTick(0, heroes ? 16 : 18, async (tick) => {
    const f = actor(t, { heroes });
    try {
      await summon(f);
      go(f, tick);
      await stopCalledOff();
      assert.deepEqual(await playOn(f), [...(heroes ? [] : HEROES), NPC.NEZIKCHENED]);
    } finally { common.units.demon.reset(f.player); }
  });
});

test("a server stop called off at every tick of his end: he goes, and the pole is replaced", async (t) => {
  await everyTick(0, 19, async (tick) => {
    const f = actor(t, { heroes: 7 });
    try {
      await summon(f);
      go(f, 18);
      heal(f);
      beat(f);
      go(f, tick);
      await stopCalledOff();
      go(f, 20);
      assert.deepEqual([standing(f), common.units.demon.active(f.player), held(f), lastBusy(f), h.stage(f)], [0, false, false, 0, STAGE.DEMON_FINAL]);
      await useTotem(f);
      until(f, () => box(f).startsWith("You remove the corrupted totem pole"), "the pole's box", 5);
    } finally { common.units.demon.reset(f.player); }
  });
});

test("with the heroes beaten before, or Viyeldi alive, no hero comes", async (t) => {
  for (const [slain, heroes] of [[1, 7], [0, 0]]) {
    const f = actor(t, { slain, heroes });
    await summon(f);
    go(f, 16);
    assert.deepEqual([own(f).getId(), held(f)], [NPC.NEZIKCHENED, false]);
    assert.ok(f.messages.some((m) => m.text === "The demon screams in rage..."));
    assert.ok(!f.messages.some((m) => m.text === "The demon begins to chant..."));
  }
});

test("the totem on the pole: from three tiles, in the middle of a walk, and over another box", async (t) => {
  const far = actor(t, { at: [2849, 2919, 0] });
  await summon(far);
  const walking = actor(t, { at: [2848, 2920, 0] });
  await send(walking, { type: "move", worldX: 2851, worldY: 2918, modifierFlags: 0, run: false });
  go(walking);
  await summon(walking);
  const boxed = actor(t);
  core.StatementDialogue.send(boxed.player, "Somebody else's box.");
  go(boxed);
  await summon(boxed);
  for (const f of [far, walking, boxed]) assert.equal(h.stage(f), STAGE.DEMON_TOTEM);
});
