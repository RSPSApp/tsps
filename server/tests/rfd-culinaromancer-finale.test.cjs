// From server/: node --test tests/rfd-culinaromancer-finale.test.cjs (after yarn build).
// Recipe for Disaster, Defeating the Culinaromancer, played in a real, headless world against the recording RFD-Finish
// (rev 243.1): the dining room's portal (12354), Aris's warning (1856), the dimension copied from 1880,5336, the book
// and his five minions (1855), his death, Aris's last line, the way back and the quest's end.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require(path.resolve(__dirname, "../dist/plugins/PluginManager"));

const PORTAL = [3209, 3218, 12354];
const ORIGIN = [3210, 3218, 0];
const WAVE = "recipe-for-disaster:culinaromancer-wave";
const DEFEATED = "recipe-for-disaster:culinaromancer-defeated";
const SCROLL = 153;
const SIDE_PRAYER = (161 << 16) | 81;
const STONE_PRAYER = (161 << 16) | 64;

/** Records what the server sends the prayer tab: its closes ("close") and its stone button's IF_SETEVENTS flags. */
function watchStone(s) {
  const sent = [];
  const sender = s.player.getPacketSender();
  const flags = sender.sendInterfaceFlagsRange.bind(sender);
  sender.sendInterfaceFlagsRange = (uid, from, to, value, ops) => {
    if (uid === STONE_PRAYER) sent.push(value);
    return flags(uid, from, to, value, ops);
  };
  const close = sender.closeSubInterface.bind(sender);
  sender.closeSubInterface = (uid, ...rest) => {
    if (uid === SIDE_PRAYER) sent.push("close");
    return close(uid, ...rest);
  };
  return sent;
}

function tileOf(player) {
  const tile = player.getLocation();
  return [tile.getX(), tile.getY(), tile.getZ()];
}

async function ready(t, attributes = {}, extra = {}) {
  const s = await scenario(t, {
    ...extra,
    at: ORIGIN,
    seed: 7,
    quests: { "Recipe for Disaster": 4, "Desert Treasure I": "complete", "Horror from the Deep": "complete" },
    skills: { hitpoints: 99, attack: 99, strength: 99, defence: 99 },
  });
  for (const [key, value] of Object.entries({ "recipe-for-disaster:rescues": 255, "recipe-for-disaster:feast-seen": true,
    "quest.points": 175, ...attributes })) s.player.setAttribute(key, value);
  PluginManager.emitPlayerLogin({ player: s.player, username: s.username, isNewAccount: false });
  await s.ticks(1);
  return s;
}

/** The NPCs the scene shows its owner. */
function owned(s) {
  return [...s.core.World.getNpcs()].filter((npc) => npc && npc.isRegistered?.() && npc.getOwner?.() === s.player
    && npc.getRealId() >= 4872 && npc.getRealId() <= 4889);
}

/** The scene's source tile of a real location (the copy's base is the scene's own). */
function source(s, npc) {
  const area = s.player.getArea();
  const at = area.toSource(npc.getLocation());
  return [at.getX(), at.getY(), at.getZ()];
}

async function clickPortal(s) {
  const run = await s.run(async (sdk) => {
    sdk.client.write.interactLoc(PORTAL[0], PORTAL[1], PORTAL[2], 1);
    await sdk.client.actions.waitForTicks(2);
  }, { maxTicks: 20 });
  assert.equal(run.reached, true, run.why);
}

async function continueLine(s) {
  const run = await s.run(async (sdk) => {
    sdk.client.write.continueDialog();
    await sdk.client.actions.waitForTicks(1);
  }, { maxTicks: 10 });
  assert.equal(run.reached, true, run.why);
}

/** Kills an NPC as the death task reports it (the hook the scene listens to), and takes it out of the world. */
async function kill(s, npc) {
  const at = npc.getLocation();
  PluginManager.emitNpcDeath({ killer: s.player, damagers: [s.player], npc, npcId: npc.getId(),
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, remains: null });
  PluginManager.removeNpc(npc);
  await s.ticks(1);
}

test("the first visit: Aris's warning, the copy, the book's line and the first summon", async (t) => {
  const s = await ready(t);
  assert.equal(s.sdk.client.read.getVarbit(1850), 4);
  assert.equal(s.sdk.client.read.getVarbit(1855), 0);
  assert.equal(s.sdk.client.read.getVarbit(1856), 0);
  const spawns = require("../data/definitions/npc-spawns.json");
  assert.ok(spawns.some((spawn) => spawn.id === 4848 && spawn.x === 3211 && spawn.y === 3225 && spawn.level === 0),
    "hundred_aris2 stands in the real dining room (RFD-Finish tick 76)");
  const aris = s.core.CacheDefinitions.getNpc(4848);
  assert.equal(aris.transforms?.[4], 11890, "she is Aris while 1850 is 4, hidden otherwise");
  const stone = watchStone(s);
  await clickPortal(s);
  assert.match(s.sdk.client.read.getDialog()?.text ?? "", /I must warn you, inside that dimension/);
  await continueLine(s);
  assert.match(s.sdk.client.read.getDialog()?.text ?? "", /^Also be aware/);
  assert.equal(s.sdk.client.read.getVarbit(1856), 0, "1856 waits for the third line");
  await continueLine(s);
  assert.match(s.sdk.client.read.getDialog()?.text ?? "", /culinaromancer will not give up/);
  assert.equal(s.sdk.client.read.getVarbit(1856), 1, "hundred_finale_warning_spam is set as the third line shows (tick 136)");
  await continueLine(s);
  assert.deepEqual(tileOf(s.player), ORIGIN, "the fade comes first (tick 137)");
  await s.ticks(3);
  const area = s.player.getArea();
  assert.ok(area?.toSource, "the player is in the copy (tick 140)");
  const here = area.toSource(s.player.getLocation());
  assert.deepEqual([here.getX(), here.getY(), here.getZ()], [1900, 5366, 2]);
  assert.deepEqual(stone, ["close", 0], "the prayer tab closes on arrival and its button loses its ops (tick 140)");
  assert.equal(s.player.getPacketSender().getSubInterfaceAt(SIDE_PRAYER), undefined);
  const [book] = owned(s);
  assert.equal(book.getId(), 4872, "the book in his first form");
  assert.deepEqual(source(s, book), [1900, 5358, 2]);
  await s.ticks(2);
  assert.equal(s.sdk.client.read.getDialog()?.text, "You DARE come HERE?!?!");
  await continueLine(s);
  await s.ticks(1);
  const minion = owned(s).find((npc) => npc !== book);
  assert.equal(minion?.getId(), 4880, "Agrith-Na-Na is summoned");
  assert.equal(book.getCurrentDefinition().getId?.() ?? book.getId(), 4873, "the book turns to his next form");
  const [mx, my] = source(s, minion);
  assert.ok(mx >= 1896 && mx <= 1904 && my >= 5353 && my <= 5361, "the minion stands about the book");

  // A minion's death: "NOOOooo...", 1855 up one, and the next summoned once the line goes.
  await kill(s, minion);
  assert.equal(s.sdk.client.read.getVarbit(1855), 1);
  assert.equal(s.player.getAttribute(WAVE), 2);
  await s.ticks(1);
  assert.equal(s.sdk.client.read.getDialog()?.text, "NOOOooo...");
  await continueLine(s);
  await s.ticks(2);
  assert.ok(owned(s).some((npc) => npc.getId() === 4881), "Flambeed comes next");

  // Out by an exit portal: back on the way-in tile, the tally kept.
  const exit = s.player.getArea().sourceTile(1899, 5366, 2);
  const run = await s.run(async (sdk) => {
    sdk.client.write.interactLoc(exit.getX(), exit.getY(), 12356, 1);
    await sdk.client.actions.waitForTicks(3);
  }, { maxTicks: 20 });
  assert.equal(run.reached, true, run.why);
  assert.deepEqual(tileOf(s.player), ORIGIN);
  assert.equal(owned(s).length, 0, "the book and minion go with the copy");
  assert.equal(s.sdk.client.read.getVarbit(1855), 1);
  assert.equal(s.player.getPacketSender().getSubInterfaceAt(SIDE_PRAYER)?.groupId, 541, "the prayer tab opens again on the way out");
  assert.deepEqual(stone, ["close", 0, (1 << 1) | (1 << 2)], "with OP1 and OP2 on its button (tick 326)");
});

test("the last visit: the Mother's grief line, the Culinaromancer's death, Aris and the quest's end", async (t) => {
  const s = await ready(t, { [WAVE]: 5 });
  assert.equal(s.sdk.client.read.getVarbit(1855), 4);
  assert.equal(s.sdk.client.read.getVarbit(1856), 1);
  await clickPortal(s);
  assert.equal(s.sdk.client.read.getDialog(), null, "no warning once 1856 is set");
  await s.ticks(5);
  assert.equal(s.sdk.client.read.getDialog()?.text, "I still have a few tricks left!");
  await continueLine(s);
  await s.ticks(1);
  const mother = owned(s).find((npc) => npc.getRealId?.() === 4884 || npc.getId() === 4884);
  assert.ok(mother, "the Gelatinnoth Mother is summoned");
  await kill(s, mother);
  assert.equal(s.sdk.client.read.getVarbit(1855), 5);
  await s.ticks(1);
  assert.match(s.sdk.client.read.getDialog()?.text ?? "", /You have caused me enough grief!/);
  await continueLine(s);
  await s.ticks(1);
  const boss = owned(s).find((npc) => npc.getId() === 4878);
  assert.ok(boss, "the book becomes the Culinaromancer to fight (4878)");
  await kill(s, boss);
  assert.equal(s.player.getAttribute(DEFEATED), true);
  assert.ok(owned(s).some((npc) => npc.getId() === 4879), "his dead form");
  await s.ticks(18);
  assert.match(s.sdk.client.read.getDialog()?.text ?? "", /^Good work .*! I think that will be the last we'll see of him!/);
  assert.equal(s.player.getAttribute("quest.points"), 175, "nothing is awarded before the way back");
  await continueLine(s);
  await s.ticks(1);
  assert.deepEqual(tileOf(s.player), ORIGIN, "back on the way-in tile");
  await s.ticks(4);
  assert.equal(s.sdk.client.read.getVarbit(1850), 5, "the quest completes four ticks after the way back");
  assert.equal(s.player.getAttribute("quest.points"), 176);
  await s.ticks(1);
  assert.equal(s.sdk.client.read.isInterfaceOpen(SCROLL), true, "the scroll (QuestRuntime opened it on the completion tick)");
  assert.ok(s.sdk.client.read.getInventory().some((item) => item?.id === 7498), "the antique lamp");
  assert.equal(s.sdk.client.read.getVarbit(1855), 5, "the tally stays");
  assert.equal(s.sdk.client.read.getVarbit(1856), 1);
});

test("a save from the old private room comes back beside the portal, and a defeated save completes", async (t) => {
  const s = await scenario(t, {
    at: [1900, 5355, 2],
    quests: { "Recipe for Disaster": 4, "Desert Treasure I": "complete", "Horror from the Deep": "complete" },
  });
  for (const [key, value] of Object.entries({ "recipe-for-disaster:rescues": 255, "recipe-for-disaster:feast-seen": true,
    "quest.points": 175, [DEFEATED]: true, [WAVE]: 0 })) s.player.setAttribute(key, value);
  PluginManager.emitPlayerLogin({ player: s.player, username: s.username, isNewAccount: false });
  await s.ticks(1);
  assert.deepEqual(tileOf(s.player), [3208, 3218, 0]);
  assert.equal(s.sdk.client.read.getVarbit(1850), 5);
});

test("inside the dimension: no Prayer, Karamel's casts sap every stat, and beside her she shoots", async (t) => {
  const s = await ready(t, { [WAVE]: 3 });
  assert.equal(PluginManager.emitPrayerDisabled(s.player, null), null, "outside, no one refuses Prayer");
  await clickPortal(s);
  await s.ticks(5);
  assert.match(PluginManager.emitPrayerDisabled(s.player, null)?.message ?? "", /cannot use Prayer/,
    "Aris: your prayers will not work at all");
  assert.equal(s.sdk.client.read.getDialog()?.text, "You should not meddle in affairs that do not concern you!");
  await continueLine(s);
  await s.ticks(1);
  const karamel = owned(s).find((npc) => npc.getId() === 4882);
  assert.ok(karamel, "Karamel is summoned");
  const { Skill, CombatType } = s.core;
  const manager = s.player.getSkillManager();
  const before = { attack: manager.getCurrentLevel(Skill.ATTACK), hitpoints: manager.getCurrentLevel(Skill.HITPOINTS),
    cooking: manager.getCurrentLevel(Skill.COOKING) };
  s.player.setSpecialPercentage(100);
  s.player.setRunEnergy(80);
  PluginManager.emitCombatHitPrepare({ attacker: karamel, target: s.player, combatType: CombatType.MAGIC });
  assert.equal(Math.floor(s.player.getRunEnergy()), 0, "RFD-Finish ticks 797, 927: run energy goes to 0 as well");
  assert.ok(s.player.getTimers().has(s.core.TimerKey.STUN), "and the player stands still for two ticks (797-798)");
  assert.equal(manager.getCurrentLevel(Skill.ATTACK), before.attack - 3, "RFD-Finish tick 927: every stat drops by 3");
  assert.equal(manager.getCurrentLevel(Skill.COOKING), Math.max(0, before.cooking - 3));
  assert.equal(manager.getCurrentLevel(Skill.HITPOINTS), before.hitpoints, "but Hitpoints");
  assert.equal(s.player.getSpecialPercentage(), 0, "special attack energy goes to 0");
  assert.ok(s.sdk.client.read.getChat().some((line) => /The freezing magic saps your abilities!/.test(line.text ?? line)));

  // Her own casts through the engine: she stands and casts (1979) from across the room, and each cast drains.
  const shown = [];
  const perform = karamel.performAnimation.bind(karamel);
  karamel.performAnimation = (animation) => { shown.push(animation.getId()); return perform(animation); };
  await s.ticks(3); // the stun from the emitted cast wears off
  s.player.setRunEnergy(60);
  shown.length = 0;
  karamel.getCombat().attack(s.player);
  for (let i = 0; i < 8 && !shown.includes(1979); i++) await s.ticks(1);
  assert.ok(shown.includes(1979), "zaros_vertical_casting (RFD-Finish tick 797)");
  assert.equal(Math.floor(s.player.getRunEnergy()), 0, "her real cast drains run energy too");

  // Beside her she uses her ranged attack instead (the Wiki: Karil's crossbow animation, max 20), with no drain.
  await s.ticks(3);
  const at = karamel.getLocation();
  s.player.setAutoRetaliate(false);
  s.player.moveTo(new s.core.Location(at.getX(), at.getY() - 1, at.getZ()));
  await s.ticks(2);
  s.player.setRunEnergy(60);
  const sapped = () => s.sdk.client.read.getChat().filter((line) => /freezing magic saps/.test(line.text ?? line)).length;
  const sappedBefore = sapped();
  shown.length = 0;
  if (!karamel.getCombat().getTarget?.()) karamel.getCombat().attack(s.player);
  for (let i = 0; i < 8 && !shown.includes(2075); i++) await s.ticks(1);
  assert.ok(shown.includes(2075), "barrows_repeating_crossbow_fire beside the player");
  assert.ok(!shown.includes(1979), "no freezing cast beside the player");
  assert.equal(Math.floor(s.player.getRunEnergy()), 60, "her ranged attack does not drain");
  assert.equal(sapped(), sappedBefore, "and sends no freezing message");
});

/** Into the scene with Agrith-Na-Na summoned, the player five tiles south of his south edge (tick 152). */
async function facingAgrith(t, extra = {}) {
  const s = await ready(t, { [WAVE]: 1 }, extra);
  await clickPortal(s);
  for (let i = 0; i < 3; i++) await continueLine(s).catch(() => {});
  await s.ticks(5);
  if (s.sdk.client.read.getDialog()) await continueLine(s);
  await s.ticks(1);
  const agrith = owned(s).find((npc) => npc.getId() === 4880);
  assert.ok(agrith, "Agrith-Na-Na is summoned and comes for the player");
  const shown = [];
  const perform = agrith.performAnimation.bind(agrith);
  agrith.performAnimation = (animation) => { shown.push(animation.getId()); return perform(animation); };
  const sent = [];
  const { Projectile } = s.core;
  const create = Projectile.createProjectile;
  Projectile.createProjectile = function (source, victim, id, ...rest) {
    if (source === agrith) sent.push({ id, end: rest[1] });
    return create.call(this, source, victim, id, ...rest);
  };
  const random = Math.random;
  t.after(() => { Projectile.createProjectile = create; Math.random = random; });
  Math.random = () => 0.99; // no telegrab is in flight while the test sets up
  const at0 = agrith.getLocation();
  s.player.moveTo(new s.core.Location(at0.getX() + 1, at0.getY() - 5, at0.getZ()));
  await s.ticks(2);
  shown.length = 0;
  sent.length = 0;
  agrith.getCombat().attack(s.player);
  if (extra.equipment) s.player.getCombat().attack(agrith); // the recording's player shoots him (opnpc2, tick 152)
  const gap = () => {
    const at = agrith.getLocation(), p = s.player.getLocation(), size = agrith.size();
    const dx = p.getX() < at.getX() ? at.getX() - p.getX() : Math.max(0, p.getX() - (at.getX() + size - 1));
    const dy = p.getY() < at.getY() ? at.getY() - p.getY() : Math.max(0, p.getY() - (at.getY() + size - 1));
    return Math.max(dx, dy);
  };
  return { s, agrith, shown, sent, gap, random };
}

test("Agrith-Na-Na casts fire blast at a player across the room, and a blast never moves them", async (t) => {
  const { s, agrith, shown, sent, gap, random } = await facingAgrith(t);
  Math.random = () => 0.99; // no telegrab
  s.player.setAutoRetaliate(false); // the player stays put, so only a pull could move them
  const start = tileOf(s.player);
  for (let i = 0; i < 12 && !shown.includes(3502); i++) await s.ticks(1);
  assert.ok(shown.includes(3502), "agrith_nana_ranged_attack from where he stands (RFD-Finish tick 148)");
  assert.equal(sent[0]?.id, 130, "fireblast_travel");
  assert.equal(sent[0]?.end, 46 + 10 * gap(), "flight 46 + 10 a tile (96 from five tiles, tick 152)");
  await s.ticks(6);
  Math.random = random;
  assert.deepEqual(tileOf(s.player), start, "a fire blast pulls nobody (ticks 148-156, 164, 168)");
});

test("Agrith-Na-Na's telegrab queues no hit, pulls the player beside him when it lands, and both fight on", async (t) => {
  const { s, agrith, shown, sent, gap, random } = await facingAgrith(t, { equipment: ["Rune crossbow", ["Runite bolts", 500]] });
  s.player.setAutoRetaliate(false);
  const hitpoints = s.player.getHitpoints();
  const start = tileOf(s.player);
  Math.random = () => 0.05; // the 1 in 5 comes up
  for (let i = 0; i < 12 && !shown.includes(3502); i++) await s.ticks(1);
  Math.random = () => 0.99; // the next casts are fire blasts
  assert.ok(shown.includes(3502), "the telegrab is cast with 3502 (tick 160)");
  assert.equal(sent[0]?.id, 143, "telegrab_travel, not fire blast");
  assert.equal(sent[0]?.end, 96, "from five tiles it ends at cycle 96, as at tick 160");
  await s.ticks(3);
  assert.deepEqual(tileOf(s.player), start, "not moved before the telegrab lands");
  assert.ok(s.player.getHitpoints() >= hitpoints, "the telegrab queues no hit");
  for (let i = 0; i < 2 && gap() !== 1; i++) await s.ticks(1);
  Math.random = random;
  assert.equal(gap(), 1, "teleported beside him when it lands, 4 ticks after the cast (160 → 164)");

  // Both fights carry on across the pull (RFD-Finish 164-176: no click, the crossbow fires again and he attacks again).
  shown.length = 0;
  const fired = [];
  const playerPerform = s.player.performAnimation.bind(s.player);
  s.player.performAnimation = (animation) => { fired.push(animation.getId()); return playerPerform(animation); };
  await s.ticks(6);
  assert.ok(agrith.getCombat().getTarget() === s.player, "Agrith still fights the player");
  assert.ok(shown.some((id) => id === 3501 || id === 3502), "and attacks again");
  assert.ok(s.player.getCombat().getTarget() === agrith, "the player still fights him");
  assert.ok(fired.length > 0, "and the player's crossbow fires again with no click (tick 164)");
});
