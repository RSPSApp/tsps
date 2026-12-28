// Run after `yarn build`: node --test tests/dt2-vault-talks.test.cjs
// Desert Treasure II between its chapters and after: Asgarnia Smith by the medallions placed, a medallion on the wrong
// statue, the vault's plaque, the Mysterious Figure's shouts, and feeding the sleeping Duke. Clicks are packets through the
// harness's client and every tick is the whole World.process, on the real map and with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DIG = 3, MACHINE = 6, CHAPTERS = 7, COMPLETE = 12;
const PLAQUE_INTERFACE = 749;
const OUTSIDE = [3510, 2971, 0], VAULT_DOOR = [46743, 3511, 2970], OPENED_VAULT = [3161, 6431, 1];
const dt2 = (name) => `desert-treasure-ii:${name}`;
const attributes = (values) => Object.fromEntries(Object.entries(values).map(([key, value]) => [dt2(key), value]));

let I;
before(async () => {
  h.key = "desert_treasure_ii";
  await h.setup([[3510, 2971], [3168, 6431], [3936, 9630], [2912, 6341], [3039, 6433], [2927, 10353], [3104, 9266]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

/** Whole server ticks, the client's queued packets first. */
function world(f, count = 1) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    f.connection.processTurnPackets();
    h.core.World.process();
  }
}
async function send(f, packet) {
  await f.connection.dispatch([packet]);
  world(f);
}
const said = (f, text) => f.messages.filter((message) => message.text === text).length;
function login(t, tile, values, { stage = CHAPTERS, items = [] } = {}) {
  const f = h.actor(t, { stage, at: tile, done: [], items, attributes: attributes(values) });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  world(f, 2);
  return f;
}
const slotOf = (f, id) => f.player.getInventory().getSlotForItemId(id);

// ---------------------------------------------------------------- 32, 33: the vault

/** Through the vault's door, into the player's own copy of it. */
async function vault(t, values = {}, options = {}) {
  const f = login(t, OUTSIDE, { "smith-intro": true, "pursuer-events": 3, ...values }, options);
  await send(f, { type: "object_option", id: VAULT_DOOR[0], x: VAULT_DOOR[1], y: VAULT_DOOR[2], clickType: 1 });
  world(f, 8);
  const area = f.player.getAttribute(dt2("ancient-vault"));
  assert.ok(area && f.player.getPrivateArea() === area, "in the vault");
  return { f, area, tile: ([x, y]) => [area.getBaseX() + x - 3904, area.getBaseY() + y - 9600] };
}
async function talkToSmith(f) {
  const smith = f.player.getAttribute(dt2("vault-smith"));
  await f.connection.dispatch([{ type: "npc_option", index: smith.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 20 && !h.shown(f); i++) world(f);
  return h.shown(f);
}
const VARDORVIS = 1, WHISPERER = 2, SUCELLUS = 4;
for (const [name, stage, placed, items, line] of [
  ["on the way to Terry Balando", DIG, 0, [], "Good to see you, kid. Did you speak to Terry Balando?"],
  ["while the machine is looked into", MACHINE, 0, [], "Good to see you, kid. Did you speak to Terry Balando?"],
  ["with no medallion found yet", CHAPTERS, 0, [], "Good to see you, kid. Did you speak to Terry Balando?"],
  ["with the first medallion in the pack", CHAPTERS, 0, ["VARDORVIS_MEDALLION"], "Good to see you, kid. Have you had any luck with these statues yet?"],
  ["with one placed", CHAPTERS, VARDORVIS, [], "Good to see you, kid. Nice work on that first statue. That treasure will be ours in no time."],
  ["with two placed", CHAPTERS, VARDORVIS | WHISPERER, [], "Good to see you, kid. Nice work on those two statues. That treasure will be ours in no time."],
  ["with three placed", CHAPTERS, VARDORVIS | WHISPERER | SUCELLUS, [], "We're getting close now, kid. Just one more statue to go! I can smell that treasure already!"],
]) {
  test(`Asgarnia Smith answers in the vault ${name}`, async (t) => {
    const { f } = await vault(t, { "medallions-placed": placed }, { stage, items: items.map((key) => I[key]) });
    assert.deepEqual((({ who, text }) => [who, text])(await talkToSmith(f) ?? {}), ["Asgarnia Smith", line]);
  });
}

const STATUE = { vardorvis: [49499, 3941, 9635], whisperer: [49501, 3931, 9635], sucellus: [49503, 3931, 9625] };
async function giveTo(f, tile, [id, ...source], item) {
  const [x, y] = tile(source);
  await send(f, { type: "item_on_object", itemId: item, slot: slotOf(f, item), widgetId: 149 << 16, objectId: id, x, y });
  for (let i = 0; i < 20 && !h.shown(f); i++) world(f);
  return h.shown(f)?.text;
}
test("a medallion on another statue is the wrong one, and stays; on its own it is given", async (t) => {
  const { f, tile } = await vault(t, {}, { items: [I.VARDORVIS_MEDALLION] });
  assert.equal(await giveTo(f, tile, STATUE.whisperer, I.VARDORVIS_MEDALLION), "That's the wrong medallion for this statue.");
  assert.equal(f.player.getInventory().getAmount(I.VARDORVIS_MEDALLION), 1);
  await h.continueLine(f);
  assert.equal(await giveTo(f, tile, STATUE.vardorvis, I.VARDORVIS_MEDALLION), "You give the medallion to the statue.");
  assert.equal(f.player.getInventory().getAmount(I.VARDORVIS_MEDALLION), 0);
});

async function readPlaque(f, [x, y]) {
  await send(f, { type: "object_option", id: 48798, x, y, clickType: 1 });
  for (let i = 0; i < 40 && f.player.getInterfaceId() !== PLAQUE_INTERFACE; i++) world(f);
  assert.equal(f.player.getInterfaceId(), PLAQUE_INTERFACE);
  assert.equal(said(f, "Nothing interesting happens."), 0);
}
test("the vault's plaque can be read during the chapters", async (t) => {
  const { f, tile } = await vault(t);
  await readPlaque(f, tile([3944, 9631]));
});
test("the opened vault's plaque can be read after the quest", async (t) => {
  const f = login(t, OUTSIDE, {}, { stage: COMPLETE });
  await send(f, { type: "object_option", id: VAULT_DOOR[0], x: VAULT_DOOR[1], y: VAULT_DOOR[2], clickType: 1 });
  world(f, 10);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], OPENED_VAULT);
  await readPlaque(f, [3176, 6431]);
});

// ---------------------------------------------------------------- 25: feeding the Duke

const ASYLUM_GATE = [49138, 3039, 6433];
const METER = 200, POISON = 125, POWDER = 5;
/** Out of the cell, into the asylum through its gate, and beside the sleeping Duke. */
async function asylum(t, items) {
  const f = login(t, [2927, 10353, 0], { "sucellus-prison-entered": true, "sucellus-cell-entered": true, "sucellus-cell-escaped": true,
    "sucellus-prison-complete": true, "sucellus-prison-gear-returned": true }, { items });
  const area = f.player.getAttribute(dt2("sucellus-area"));
  assert.ok(area && f.player.getPrivateArea() === area, "back in the prison");
  const tile = (x, y) => [area.getBaseX() + x - 2872, area.getBaseY() + y - 6336];
  f.player.moveTo(new h.core.Location(...tile(3039, 6431), 0));
  world(f, 2);
  const [x, y] = tile(ASYLUM_GATE[1], ASYLUM_GATE[2]);
  await send(f, { type: "object_option", id: ASYLUM_GATE[0], x, y, clickType: 1 });
  for (let i = 0; i < 60 && !area.arena?.boss; i++) world(f);
  const { arena } = area;
  assert.ok(arena?.boss, "the Duke sleeps");
  world(f, 4);
  f.player.moveTo(new h.core.Location(...tile(3039, 6451), 0));
  world(f, 2);
  return { f, arena, boss: arena.boss };
}
const feedOption = (boss) => 1 + h.core.CacheDefinitions.getNpc(boss.getNpcTransformationId?.() > 0 ? boss.getNpcTransformationId() : boss.getId()).actions.indexOf("Feed");
const count = (f, id) => f.player.getInventory().getAmount(id);
async function clickFeed({ f, boss }) {
  await send(f, { type: "npc_option", index: boss.getIndex(), clickType: feedOption(boss) });
  world(f, 4);
}
async function useOn({ f, boss }, item) {
  await send(f, { type: "item_on_npc", itemId: item, slot: slotOf(f, item), widgetId: 149 << 16, targetIndex: boss.getIndex() });
  world(f, 4);
}

test("Feed gives the sleeping Duke a poison before a powder, and he wakes with a full bar", async (t) => {
  const duke = await asylum(t, [I.ARDER_POWDER, I.ARDER_MUSCA_POISON, I.ARDER_MUSCA_POISON]);
  const { f, arena, boss } = duke;
  assert.ok(feedOption(boss) > 0, "he has the option");
  await clickFeed(duke);
  assert.deepEqual([arena.meter, count(f, I.ARDER_MUSCA_POISON), count(f, I.ARDER_POWDER)], [POISON, 1, 1]);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 99, false); // the asylum's gas
  await clickFeed(duke);
  assert.deepEqual([arena.meter, count(f, I.ARDER_MUSCA_POISON), count(f, I.ARDER_POWDER)], [METER, 0, 1]);
  assert.equal(boss.__dt2SucellusAwake, true);
  assert.equal(said(f, "Nothing interesting happens."), 0);
  await useOn(duke, I.ARDER_POWDER);
  assert.deepEqual([said(f, "Nothing interesting happens."), count(f, I.ARDER_POWDER)], [1, 1], "awake, he has no use for it");
});

test("the two powders feed him too, 5 of his 200 each, by Feed or used on him; with neither he gets nothing", async (t) => {
  const duke = await asylum(t, [I.MUSCA_POWDER, I.ARDER_POWDER, I.ARDER_POWDER]);
  const { f, arena, boss } = duke;
  await clickFeed(duke);
  assert.deepEqual([arena.meter, count(f, I.MUSCA_POWDER), count(f, I.ARDER_POWDER)], [POWDER, 0, 2], "the first in the pack");
  await useOn(duke, I.ARDER_POWDER);
  assert.deepEqual([arena.meter, count(f, I.ARDER_POWDER)], [2 * POWDER, 1]);
  await clickFeed(duke);
  assert.deepEqual([arena.meter, count(f, I.ARDER_POWDER)], [3 * POWDER, 0]);
  assert.equal(said(f, "You don't have anything to feed him."), 0);
  await clickFeed(duke);
  assert.deepEqual([arena.meter, said(f, "You don't have anything to feed him.")], [3 * POWDER, 1]);
  assert.ok(!boss.__dt2SucellusAwake);
});

test("forty powders wake him", async (t) => {
  const duke = await asylum(t, []);
  const { f, arena, boss } = duke;
  for (let i = 0; i < 40; i++) {
    f.player.getInventory().add(new h.core.Item(I.MUSCA_POWDER, 1), false);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 99, false); // the asylum's gas
    await clickFeed(duke);
  }
  assert.deepEqual([arena.meter, boss.__dt2SucellusAwake], [METER, true]);
});

// ---------------------------------------------------------------- 34: the Mysterious Figure

const SHOUTS = [
  ["Come on! Show me a challenge!", "That's more like it!"],
  ["You can do better than that!", "Now we're getting somewhere!"],
  ["Is that all you have to give?!", "Better! Much better!"],
  ["I don't know how you lasted this long!", "Yes! Show me what you've got!"],
  ["Some fighter you are!", "Finally, a proper challenger!"],
  ["Really? Is that it?", "Good! Now keep it up!"],
];
const figureOf = (f) => [...h.core.World.getNpcs()].find((npc) => npc?.__dt2FinalFigure && npc.getOwner() === f.player);
/** The player in the temple, with her there to fight. */
function lastFight(t) {
  const f = login(t, [3200, 3200, 0], {});
  f.player.setAttribute(dt2("medallions-placed"), 7);
  f.player.setAttribute(dt2("medallions-found"), 15);
  for (const key of ["final-cell-active", "final-cell-chest", "final-figure-started"]) f.player.setAttribute(dt2(key), true);
  f.player.moveTo(new h.core.Location(3104, 9262, 0));
  world(f, 4);
  const figure = figureOf(f);
  assert.ok(figure, "she is there");
  figure.pauseRegeneration(); // a hitpoint back between the setting and the shout would make 120 into 121
  return { f, figure };
}test("the Mysterious Figure's six shouts come in turn, worded by her hitpoints as she says them", async (t) => {
  const { f, figure } = lastFight(t);
  const known = new Set(SHOUTS.flat());
  const shouts = [];
  const forceChat = figure.forceChat.bind(figure);
  figure.forceChat = (line) => { if (known.has(line)) shouts.push(line); return forceChat(line); };
  // rsprox 1703, t16891-17161: above 120 hitpoints for nine shouts, then at 120 or fewer. Here 121 for eight, then 120.
  for (let i = 0; i < 600 && shouts.length < 14; i++) {
    figure.setHitpoints(shouts.length < 8 ? 121 : 120);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 99, false);
    world(f);
  }
  assert.deepEqual(shouts, Array.from({ length: 14 }, (_, i) => SHOUTS[i % 6][i < 8 ? 0 : 1]));
});

// Her prayer (rsprox 226/01703, t16447-17203): the icons of headicons_prayer are 0 melee, 1 ranged, 2 magic.
const MELEE = "melee", RANGED = "ranged", CAST = "a cast", AUTOCAST = "an autocast";
const ICON = { [MELEE]: 0, [RANGED]: 1, [CAST]: 2, [AUTOCAST]: 2 };
const COMBAT = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "HITPOINTS"];
const NO_XP = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "HITPOINTS"]; // a spell pays Magic for the cast itself

/** A duel with her in which every hit of the player's is seen: `accurate` decides their accuracy rolls. */
function duel(t) {
  const { core } = h, { f, figure } = lastFight(t);
  const d = { f, figure, accurate: true, icons: [], queued: [] };
  const { player } = f, { Equipment: E, Item } = core;
  const roll = t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", (attacker) => attacker !== player || d.accurate);
  t.after(() => roll.mock.restore());
  const sender = player.getPacketSender(), send = sender.sendNpcHeadIconSpecific;
  sender.sendNpcHeadIconSpecific = function (npc, slot, sheet, icon) {
    if (npc === figureOf(f)) d.icons.push(icon);
    return send.apply(this, arguments);
  };
  const add = core.CombatFactory.addPendingHit;
  const queue = t.mock.method(core.CombatFactory, "addPendingHit", function (hit) {
    const before = NO_XP.map((name) => player.getSkillManager().getExperience(core.Skill[name]));
    add.call(core.CombatFactory, hit);
    if (hit.getAttacker() !== player) return;
    const paid = NO_XP.some((name, i) => player.getSkillManager().getExperience(core.Skill[name]) > before[i]);
    d.queued.push({ hit, paid, made: hit.getTotalDamage() });
  });
  t.after(() => queue.mock.restore());
  player.setAutoRetaliate(false); // only the clicked attacks
  for (const rune of ["AIR_RUNE", "FIRE_RUNE", "WRATH_RUNE"]) player.getInventory().adds(I[rune], 5000);
  d.tick = () => {
    for (const name of COMBAT) player.getSkillManager().setMaxLevel(core.Skill[name], 99).setCurrentLevel(core.Skill[name], 99, false);
    world(f);
  };
  d.wield = (style) => {
    player.getEquipment().setItem(E.WEAPON_SLOT, { [MELEE]: new Item(I.ABYSSAL_WHIP), [RANGED]: new Item(I.RUNE_KNIFE, 1000) }[style] ?? new Item(I.STAFF_OF_FIRE));
    core.WeaponInterfaceManager.assign(player);
    core.BonusManager.update(player);
    player.getCombat().setAutocastSpell(style === AUTOCAST ? core.CombatSpells.getCombatSpellByName("Fire Surge") : null);
  };
  return d;
}
/** Clicks her once and waits for the attack; the hit is on its way. */
async function attack(d, style) {
  const { f } = d, target = figureOf(f), from = d.queued.length;
  f.player.getCombat().reset();
  d.wield(style);
  const widget = h.core.CacheDefinitions.getSpellByName("Fire Surge");
  await f.connection.dispatch([style === CAST
    ? { type: "spell_on_npc", targetIndex: target.getIndex(), spellWidget: widget.widgetId, spellChild: -1, spellItemId: widget.itemId }
    : { type: "npc_option", index: target.getIndex(), clickType: 2 }]);
  for (let i = 0; i < 40 && d.queued.length === from; i++) d.tick();
  assert.equal(d.queued.length, from + 1, `${style}: one hit was made`);
  f.player.getCombat().reset();
  return d.queued.at(-1);
}
/** Until it has landed: what it took of her. */
function landed(d, { hit }) {
  const target = figureOf(d.f), before = target.getHitpoints();
  for (let i = 0; i < 12 && target.getCombat().getHitQueue().hasPendingWork(); i++) d.tick();
  assert.ok(!target.getCombat().getHitQueue().hasPendingWork());
  return before - target.getHitpoints();
}
async function hit(d, style) {
  const made = await attack(d, style);
  return { lost: landed(d, made), made: made.made, paid: made.paid };
}
async function hurts(d, style) {
  const { lost, made, paid } = await hit(d, style);
  assert.ok(lost > 0 && lost === made && paid, `${style} lands in full and pays (${made} made, ${lost} lost)`);
}
const PRAYED = { lost: 0, made: 0, paid: false };
/** Brings her prayer up against `style`. */
async function pray(d, style) {
  for (let i = 0; i < 3; i++) await hit(d, style);
  assert.equal(d.icons.at(-1), ICON[style]);
}

for (const [prayed, styles] of [[MELEE, [MELEE]], [RANGED, [RANGED]], [CAST, [CAST, AUTOCAST]]]) {
  test(`the Mysterious Figure's prayer after three hits by ${prayed} stops that style alone`, async (t) => {
    const d = duel(t);
    for (let i = 0; i < 3; i++) {
      assert.deepEqual(d.icons, []);
      await hurts(d, prayed);
    }
    assert.deepEqual(d.icons, [ICON[prayed]]);
    for (const style of styles) assert.deepEqual(await hit(d, style), PRAYED, style);
    const others = [MELEE, RANGED, CAST, AUTOCAST].filter((each) => !styles.includes(each));
    for (const style of others) {
      assert.deepEqual(d.icons, [ICON[prayed]], "two hits do not turn it");
      await hurts(d, style);
    }
    assert.deepEqual(d.icons, others.length === 3 ? [ICON[prayed], ICON[others[2]]] : [ICON[prayed]]);
  });
}

test("three autocast spells bring up the Mysterious Figure's Magic prayer", async (t) => {
  const d = duel(t);
  for (let i = 0; i < 3; i++) await hurts(d, AUTOCAST);
  assert.deepEqual(d.icons, [2]);
  assert.deepEqual(await hit(d, CAST), PRAYED);
});

test("the Mysterious Figure's prayer turns at the third hit it does not stop: a miss counts, a splash and a stopped hit do not", async (t) => {
  const d = duel(t);
  // t16447-16467: 13, 23, two splashes and 28, then the Magic prayer.
  await hurts(d, CAST);
  await hurts(d, CAST);
  d.accurate = false;
  for (let i = 0; i < 2; i++) assert.equal((await hit(d, CAST)).lost, 0);
  d.accurate = true;
  assert.deepEqual(d.icons, []);
  await hurts(d, CAST);
  assert.deepEqual(d.icons, [2]);
  // t16939-16954: a stopped hit, then three that are not.
  assert.deepEqual(await hit(d, CAST), PRAYED);
  await hurts(d, RANGED);
  await hurts(d, RANGED);
  assert.deepEqual(d.icons, [2]);
  await hurts(d, RANGED);
  assert.deepEqual(d.icons, [2, 1]);
  // t17028-17038: three punches that all miss turn it to Melee.
  d.accurate = false;
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(d.icons, [2, 1]);
    assert.equal((await hit(d, MELEE)).lost, 0);
  }
  assert.deepEqual(d.icons, [2, 1, 0]);
});

test("a spell on its way as the Mysterious Figure's Magic prayer comes up is stopped as it lands", async (t) => {
  const d = duel(t);
  await hurts(d, CAST);
  await hurts(d, CAST);
  const third = await attack(d, CAST);
  const { CombatFactory, PendingHit } = h.core;
  const later = new PendingHit(d.f.player, d.figure, third.hit.getCombatMethod(), { damage: 20, delay: 6, rollAccuracy: false });
  CombatFactory.addPendingHit(later);
  assert.equal(later.getTotalDamage(), 20, "no prayer yet as it is made");
  assert.equal(landed(d, third), third.made, "only the third takes hitpoints");
  assert.deepEqual(d.icons, [2]);
});

test("the Mysterious Figure's prayers judge damage no weapon made by its own style, and a burn by none; neither turns them", async (t) => {
  const d = duel(t);
  const { CombatFactory, CombatMethod, CombatType, PendingHit } = h.core;
  const extra = (style, damage, options) => {
    const method = new (class extends CombatMethod { type() { return CombatType[style]; } })();
    const made = new PendingHit(d.f.player, d.figure, method, { damage, delay: 0, rollAccuracy: false, experience: false, handleAfterHitEffects: false, ...options });
    CombatFactory.addPendingHit(made);
    return landed(d, { hit: made });
  };
  for (let i = 0; i < 4; i++) {
    assert.equal(extra("RANGED", 7, { noWeapon: true }), 7);
    assert.equal(extra("MELEE", 7, { statusDamage: true }), 7);
  }
  assert.deepEqual(d.icons, []);
  await pray(d, RANGED);
  assert.equal(extra("RANGED", 7, { noWeapon: true }), 0);
  assert.equal(extra("MELEE", 7, { noWeapon: true }), 7);
  assert.equal(extra("RANGED", 7, { statusDamage: true }), 7);
});

test("the Mysterious Figure prays against nothing when the player comes back, and can be beaten with two styles", async (t) => {
  const d = duel(t);
  await pray(d, CAST);
  d.f.player.moveTo(new h.core.Location(3200, 3200, 0));
  world(d.f, 3);
  assert.ok(!figureOf(d.f), "she is gone with the player");
  d.f.player.moveTo(new h.core.Location(3104, 9262, 0));
  world(d.f, 4);
  assert.notEqual(figureOf(d.f), d.figure);
  d.figure = figureOf(d.f);
  await hurts(d, CAST);
  d.figure.setHitpoints(60);
  for (let i = 0; i < 60 && figureOf(d.f)?.getHitpoints() > 0; i++) await hit(d, Math.floor(i / 3) % 2 ? MELEE : CAST);
  world(d.f, 10);
  assert.equal(d.f.player.getAttribute(dt2("final-figure-defeated")), true);
});