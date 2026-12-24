// Run after `yarn build`: node --test tests/blood-moon-interrupted-endings.test.cjs
//
// The Blood Moon Rises: the talk that ends First Blood and the one that ends the last fight are the only way on, so a hit, a
// step away or a full bag may not lose them. Real quest plugin, player, cache and map, real hits and packets; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");

const Q = "quest.the_blood_moon_rises.";
const ARENA = [2712, 7840, 0];
const CHANCE = "Now's our chance! Let's get out of here!";
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };
const tick = (f, count = 1) => { for (let i = 0; i < count; i++) { h.PM.emitPlayerProcess({ player: f.player }); h.tick(f); } };
const login = (f) => {
  const event = { player: f.player, username: f.player.getUsername() };
  h.PM.emitPlayerLogout(event);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.PM.emitPlayerLogin(event);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  h.tick(f);
};
const hunt = (extra = {}) => ({ [`${Q}blood-hunt`]: { drawbridgeRepaired: true, nativeStage: 92, firstBloodThresholdReached: true, ...extra } });

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([ARENA, [2633, 7827], [2960, 7820], [2505, 7838], [3163, 7717], [3707, 3211]], { definitions: true });
});
after(() => h.teardown());

test("no hit lands on the player once Lowerniel is bound, and the talk goes through to the forest", async (t) => {
  const f = h.actor(t, { at: ARENA, stage: 50, attributes: hunt({ nativeStage: 90, firstBloodThresholdReached: false }) });
  f.player.setHitpoints(99);
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "sw9z49" });
  const area = f.player.getAttribute(`${Q}first-blood-area`);
  const boss = [...h.core.World.getNpcs()].find((n) => n?.getArea?.() === area && n.getMaxHitpoints?.() === 3000);
  assert.ok(boss, "Lowerniel is there");
  assert.equal(CombatFactory.canAttackByPolicy(boss, f.player), CanAttackResponse.CAN_ATTACK);
  const hit = new PendingHit(boss, f.player, CombatFactory.MELEE_COMBAT);
  f.player.getCombat().getHitQueue().addPendingHit(hit);
  boss.setHitpoints(2500);
  area.process(boss);
  h.tick(f);
  assert.equal(h.shown(f)?.text, CHANCE);
  assert.equal(f.player.getAttribute(`${Q}blood-hunt`).nativeStage, 92);
  assert.notEqual(CombatFactory.canAttackByPolicy(boss, f.player), CanAttackResponse.CAN_ATTACK, "he can't strike any more");
  const health = f.player.getHitpoints();
  for (let i = 0; i < 6; i++) { f.player.getCombat().getHitQueue().process(f.player); tick(f); }
  assert.equal(f.player.getHitpoints(), health, "the blow on its way is called off");
  assert.equal(h.shown(f)?.text, CHANCE, "and the talk is still open");
});

test("the escape talk opens again whenever something closes it", async (t) => {
  const f = h.actor(t, { at: ARENA, stage: 50, attributes: hunt() });
  login(f);
  assert.equal(h.shown(f)?.text, CHANCE);
  for (let i = 0; i < 3; i++) {
    f.player.getPacketSender().sendInterfaceRemoval(true); // what a hit does
    assert.equal(h.shown(f), null);
    tick(f);
    assert.equal(h.shown(f)?.text, CHANCE);
  }
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Where do we go?!");
  tick(f, 3);
  assert.equal(h.shown(f)?.text, "Where do we go?!", "an open talk is left alone");
  await h.continueLine(f);
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Ivan?");
  assert.equal(f.player.getAttribute(`${Q}first-blood-area`), null);
});

test("after a login in the open woods the vyres there can't touch the player during the talk", (t) => {
  const f = h.actor(t, { at: ARENA, stage: 50, attributes: hunt() });
  login(f);
  const vyre = h.spawn(f, h.core.NpcIdentifiers.ANCIENT_FERAL_VYRE, [2713, 7840, 0]);
  assert.notEqual(CombatFactory.canAttackByPolicy(vyre, f.player), CanAttackResponse.CAN_ATTACK);
  const free = h.actor(t, { at: ARENA, stage: 50, attributes: hunt({ firstBloodDefeated: true, firstBloodFleeDialogueComplete: true }) });
  assert.equal(CombatFactory.canAttackByPolicy(vyre, free.player), CanAttackResponse.CAN_ATTACK, "as it can anyone else");
});

test("the escape talk doesn't follow a player who left Vampyrium", (t) => {
  const f = h.actor(t, { at: [3222, 3218, 0], stage: 50, attributes: hunt() });
  tick(f, 3);
  assert.equal(h.shown(f), null);
});

// ---------------------------------------------------------------- a full bag at the Sunspear

const EFARITAY = 15943;
const fill = (f) => { const I = h.core.ItemIdentifiers; while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().adds(I.BRONZE_AXE, 1); };
const spears = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.SUNSPEAR);

test("with a full bag the last talk still plays to the end of the quest, and Efaritay has the Sunspear afterwards, once", async (t) => {
  const f = h.actor(t, { at: [2505, 7838, 3], stage: 100, attributes: { [`${Q}drakan-death-confirmed`]: true, [`${Q}final-native-stage`]: 172 } });
  fill(f);
  login(f);
  const lines = [];
  for (let i = 0; i < 400 && !h.quest().isComplete(f.player); i++) {
    const line = h.shown(f);
    if (line && line.text !== lines.at(-1)) lines.push(line.text);
    if (line) await h.continueLine(f); else tick(f);
  }
  assert.ok(h.quest().isComplete(f.player), `the quest completes; last line: ${lines.at(-1)}`);
  assert.ok(lines.includes("It's done. Safalaan?"));
  assert.equal(spears(f), 0);
  assert.equal(f.player.getAttribute(`${Q}sunspear-owed`), true);

  h.ticks(f, 10); // the ending's own scene lets go of the player
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.moveTo(new h.core.Location(3163, 7715, 0));
  const efaritay = () => [...h.core.World.getNpcs()].find((n) => n?.getId?.() === EFARITAY && n.getOwner?.() === f.player);
  h.ticks(f, 3);
  assert.ok(efaritay(), "Efaritay is in the castle");
  await h.talk(f, efaritay());
  assert.equal(spears(f), 0, "not into a full bag");
  assert.ok(f.messages.some((m) => m.text === "You need an empty inventory slot to take the Sunspear from Efaritay."));
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.BRONZE_AXE, 5);
  assert.deepEqual(await h.converse(f, () => h.talk(f, efaritay())), [
    `Efaritay Hallow: I have the Sunspear here for you, ${f.player.getUsername()}. Use it well.`, "PLAYER: Thank you."]);
  assert.equal(spears(f), 1);
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.SUNSPEAR, 1);
  await h.talk(f, efaritay());
  assert.equal(spears(f), 0, "a lost one is bought (the Wiki: 100,000 coins)");
});
