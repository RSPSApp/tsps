const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter } = require("./sleeping-giants-harness.cjs");
const Shared = require("../plugins/minigames/giantsfoundry/Shared.GiantsFoundry");
const Kovac = require("../plugins/minigames/giantsfoundry/Kovac.GiantsFoundry");

const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

before(setup);
after(h.teardown);

function smith(t, quality = 62, x = 3368) {
  const f = enter(t, { stage: h.quest().completionValue, at: [x, 11486, 0] });
  f.npc = h.spawn(f, Shared.NPC.KOVAC_MULTI, [3369, 11486, 0]);
  const p = f.player;
  p.getInventory().adds(995, 1);
  if (quality !== null) {
    Kovac.giveCommission(p, [Kovac.WORD.NARROW, Kovac.WORD.LIGHT]);
    p.getEquipment().setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(Shared.ITEM.PREFORM, 1));
    Shared.set(p, Shared.VARBIT.PREFORM_QUALITY, quality);
    Shared.set(p, Shared.VARBIT.COMPLETION, 1000);
  }
  return f;
}

function assets(p) {
  return [p.getBanks().reduce((sum, tab) => sum + (tab?.getAmount(995) ?? 0), p.getInventory().getAmount(995)),
    p.getSkillManager().getExperience(h.core.Skill.SMITHING), Shared.reputation(p), Shared.field(p, "swordsMade"), Kovac.words(p)];
}

function savedSword(t, pair, quality) {
  const f = smith(t, quality), p = f.player;
  p.getBank(0);
  Shared.set(p, Shared.VARBIT.PREFORM_DIFFICULTY, 1);
  Kovac.giveCommission(p, pair);
  // The normal varbit setter truncates fractions. Exercise malformed saved data directly.
  Shared.stateOf(p).vars[Shared.VARBIT.PREFORM_QUALITY] = quality;
  PlayerSave.fromPlayer(p).applyToPlayer(p);
  assert.deepEqual(Kovac.words(p), pair);
  assert.equal(Shared.get(p, Shared.VARBIT.PREFORM_QUALITY), quality);
  return f;
}

for (const [pair, quality] of [
  [[1, 0], 62], [[1, 0], 0], [[1, 1], 62], [[1, 1], 0],
  [[1, 2], 250], [[1, 2], -1], [[1, 2], 1.5],
]) {
  test("reject saved commission " + pair + " at quality " + quality, async t => {
    const f = savedSword(t, pair, quality), p = f.player;
    const before = assets(p), weapon = p.getEquipment().get(h.core.Equipment.WEAPON_SLOT);
    const started = Shared.field(p, Kovac.COMMISSION_STARTED);
    await h.talk(f, f.npc, 3);
    const line = h.shown(f)?.text ?? "";
    await h.continueLine(f);
    assert.deepEqual(assets(p), before);
    assert.equal(p.getEquipment().get(h.core.Equipment.WEAPON_SLOT), weapon);
    assert.equal(Shared.field(p, Kovac.COMMISSION_STARTED), started);
    assert.equal(Shared.get(p, Shared.VARBIT.PREFORM_QUALITY), quality);
    assert.doesNotMatch(line, /Hand over|Give it here/);
  });
}

for (const [quality, xp] of [[0, 30], [62, 4380], [199, 25230]]) {
  test("pay saved commission 1,2 at quality " + quality, async t => {
    const f = savedSword(t, [1, 2], quality), p = f.player;
    const [coins, smithing, reputation] = assets(p);
    await h.talk(f, f.npc, 3);
    assert.match(h.shown(f).text, quality ? /Hand over/ : /Give it here/);
    await h.continueLine(f);
    assert.deepEqual(assets(p), [coins + 2 * xp, smithing + xp, reputation + quality, 1, [0, 0]]);
    assert.equal(Shared.wornPreform(p), false);
  });
}

for (const quality of [62, 0]) for (const change of ["removed", "swapped", "stored", "changed"]) {
  test("quality " + quality + " cannot be paid after the sword is " + change, async t => {
    const f = smith(t, quality), p = f.player;
    await h.talk(f, f.npc, 3);
    assert.match(h.shown(f).text, /Hand over|Give it here/);
    const slot = h.core.Equipment.WEAPON_SLOT;
    if (change === "stored") require("../plugins/minigames/giantsfoundry/Preform.GiantsFoundry").store(p);
    else if (change === "changed") Shared.set(p, Shared.VARBIT.PREFORM_QUALITY, quality + 1);
    else p.getEquipment().setItem(slot, change === "swapped" ? new h.core.Item(Shared.ITEM.PREFORM, 1) : new h.core.Item(-1, 0));
    const before = assets(p), weapon = p.getEquipment().get(slot);
    await h.continueLine(f);
    assert.deepEqual(assets(p), before);
    assert.equal(p.getEquipment().get(slot), weapon);
  });
}
