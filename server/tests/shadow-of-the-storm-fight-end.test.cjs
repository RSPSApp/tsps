// Run after `yarn build`: node --test tests/shadow-of-the-storm-fight-end.test.cjs
//
// Agrith-Naar's last hitpoint. Rev 243, normal world 664, e188f12e1a404689a9a9a723708f8d32: t267 another weapon takes it, t268
// "You can't kill Agrith-Naar except with Silverlight." and he fights on; t294 Silverlight takes it, t295 he falls with stage 124,
// Darklight and the first box, t300 he is gone. Whose blow it was, and a player falling with him, are ours.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { h, S, BIT, ALL_ARRIVED, ROOM, LUMBRIDGE, setup, tick, send, own, each, actor, logout, WINDOWS, KINDS, replaceTalk } = require("./helpers/shadow-of-the-storm.cjs");

const UNARMED = "You can't kill Agrith-Naar except with Silverlight.";
const FAR = "Silverlight's power can't affect Agrith-Naar from this far away.";
const COMPLETE = 130, LEVEL_UP_GROUP = 233;
const quest = () => QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "shadow_of_the_storm");
const FINAL = /^As you strike the final blow/, FUSED = /^You try to wipe Silverlight clean/;
let core, I, N;
before(async () => { ({ core, I, N } = await setup()); });
after(() => h.PM.emitServerShutdown({}));

/** In the room at stage 120 with him there, beside him unless `far`. */
function fight(t, { weapon = I.SILVERLIGHT_2, far = false } = {}) {
  const f = actor(t, { stage: S.SUMMONED, at: ROOM, helpers: ALL_ARRIVED | BIT.MATTHEW, worn: () => (weapon ? [["WEAPON_SLOT", weapon]] : []) });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  tick(f, 2);
  const demon = own(f, N.AGRITH_NAAR);
  assert.ok(demon, "control: he is there");
  const at = demon.getLocation();
  f.player.moveTo(new core.Location(at.getX(), far ? at.getY() + 9 : at.getY() + demon.getSize(), at.getZ()));
  tick(f);
  f.messages.length = 0;
  return { f, demon };
}
const said = (f) => f.messages.map((m) => m.text).filter((text) => /Silverlight/.test(text));
const weapon = (f) => f.player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId();
const hit = (attacker, target, type) => target.getCombat().getHitQueue().addPendingHit(new core.PendingHit(attacker, target, core.CombatFactory[type],
  { delay: 0, damage: 4, rollAccuracy: false, experience: false, handleAfterHitEffects: false }), 0);
/** What can take his last hitpoint: the player's own blows, damage nobody is written down for, and another player's. */
const BLOWS = {
  "a blow": (f, demon) => hit(f.player, demon, "MELEE_COMBAT"),
  "a spell": (f, demon) => hit(f.player, demon, "MAGIC_COMBAT"),
  "recoil or poison": (f, demon) => demon.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(4, core.HitMask.RED)]),
  "damage with no hit": (f, demon) => demon.setHitpoints(0),
};
/** Ticks until `ready`, or -1. */
function until(f, ready, limit = 12) {
  for (let i = 0; i <= limit; i++) { if (ready()) return i; tick(f); }
  return -1;
}

test("whatever takes his last hitpoint beside a player with Silverlight: he falls, and Darklight, stage 124 and the box come as he does", async () => {
  for (const [name, land] of Object.entries(BLOWS)) await each(async (t) => {
    const { f, demon } = fight(t);
    demon.setHitpoints(4);
    land(f, demon);
    const fell = until(f, () => h.stage(f) === S.KILLED);
    assert.ok(fell >= 0 && fell <= 2, `${name}: stage 124 after ${fell} ticks`);
    assert.equal(weapon(f), I.DARKLIGHT, name);
    assert.match(h.shown(f)?.text ?? "", FINAL, name);
    tick(f);
    assert.match(h.shown(f)?.text ?? "", FUSED, `${name}: a tick later, with no continue`);
    assert.equal(demon.isRegistered(), true, `${name}: still falling with the box up`);
    const gone = until(f, () => core.World.getRemoveNPCQueue().includes(demon) || !demon.isRegistered());
    assert.equal(gone, 4, `${name}: gone 5 ticks after the first box`);
    assert.match(h.shown(f)?.text ?? "", FUSED, `${name}: the box outlasts him`);
    assert.deepEqual(said(f).filter((text) => text === UNARMED || text === FAR), [], name);
  });
});

// e188f12e t267-t294: the boss bar has him at 0, at 10 by t280 with one hitpoint regained, and an 11 ends him at t294 with two.
test("without Silverlight in hand he is back at 9 hitpoints, with the recorded message the tick after", async () => {
  for (const held of [0, I.RUNE_SCIMITAR]) for (const [name, land] of Object.entries(BLOWS)) await each(async (t) => {
    const { f, demon } = fight(t, { weapon: held });
    f.player.getInventory().adds(I.SILVERLIGHT_2, 1);
    demon.setHitpoints(4);
    land(f, demon);
    const back = until(f, () => demon.getHitpoints() === 9);
    assert.ok(back >= 0, `${name}: ${demon.getHitpoints()}`);
    tick(f, 2);
    assert.deepEqual(said(f), [UNARMED], name);
    tick(f, 6);
    assert.equal(h.stage(f), S.SUMMONED, name);
    assert.ok(demon.isRegistered(), name);
    // Silverlight then ends it (e188f12e t294).
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.SILVERLIGHT_2, 1));
    demon.setHitpoints(4);
    land(f, demon);
    assert.ok(until(f, () => h.stage(f) === S.KILLED) >= 0, `${name}: then Silverlight`);
  });
});

test("from too far away he is back at 9 hitpoints whatever took the last one, with that message only", async () => {
  for (const [name, land] of Object.entries(BLOWS)) await each(async (t) => {
    const { f, demon } = fight(t, { far: true });
    demon.setHitpoints(4);
    land(f, demon);
    assert.ok(until(f, () => demon.getHitpoints() === 9) >= 0, name);
    tick(f, 6);
    assert.deepEqual(said(f), [FAR], name);
    assert.equal(h.stage(f), S.SUMMONED, name);
  });
});

test("one who falls with him has not beaten him; the room has him again", async () => {
  await each(async (t) => {
    const { f, demon } = fight(t);
    f.player.setHitpoints(0);
    f.player.appendDeath();
    demon.setHitpoints(0);
    tick(f, 12);
    assert.equal(h.stage(f), S.SUMMONED);
    assert.notEqual(weapon(f), I.DARKLIGHT);
    assert.equal(f.player.getInventory().getAmount(I.DARKLIGHT), 0);
    f.player.moveTo(new core.Location(...ROOM));
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    tick(f, 2);
    assert.ok(own(f, N.AGRITH_NAAR), "there again");
  });
});

test("another player's blow is judged by the summoner's sword and place, and moves only the summoner's quest", async () => {
  await each(async (t) => {
    const { f, demon } = fight(t);
    const other = actor(t, { stage: S.SUMMONED, at: ROOM, helpers: ALL_ARRIVED, worn: () => [["WEAPON_SLOT", I.SILVERLIGHT_2]] });
    demon.setHitpoints(4);
    hit(other.player, demon, "MELEE_COMBAT");
    assert.ok(until(f, () => h.stage(f) === S.KILLED) >= 0);
    tick(other, 6);
    assert.equal(h.stage(other), S.SUMMONED);
    assert.equal(weapon(other), I.SILVERLIGHT_2);
  });
});

test("logging out as he falls leaves the stage earned, and nothing of him behind", async () => {
  await each(async (t) => {
    const { f, demon } = fight(t);
    demon.setHitpoints(4);
    BLOWS["a blow"](f, demon);
    assert.ok(until(f, () => h.stage(f) === S.KILLED) >= 0);
    logout(f);
    for (let i = 0; i < 8; i++) core.TaskManager.process();
    assert.equal(h.stage(f), S.KILLED);
    assert.ok(core.World.getRemoveNPCQueue().includes(demon) || !demon.isRegistered());
  });
});

test("e188f12e t295-296, db1d t14467-14468: the second Darklight box takes the first's place a tick later, with no continue", async () => {
  await each(async (t) => {
    const { f, demon } = fight(t);
    const songs = f.calls.filter((c) => c.name === "sendSong").length;
    demon.setHitpoints(0);
    const seen = [];
    for (let i = 0; i < 9; i++) { tick(f); const text = h.shown(f)?.text; if (text && seen.at(-1)?.[1] !== text) seen.push([i, text]); }
    assert.match(seen[0][1], /^As you strike the final blow/);
    assert.match(seen[1][1], /^You try to wipe Silverlight clean/);
    assert.equal(seen[1][0] - seen[0][0], 1);
    assert.equal(seen.length, 2, "which waits for its continue");
    assert.deepEqual(f.calls.filter((c) => c.name === "sendSong").slice(songs).map((c) => c.args[0]), [379], "Throne of the Demon plays");
  });
});

/** Takes Darklight off by its click on the worn items tab. */
const unequip = (f) => send(f, { type: "widget_action", widgetId: (387 << 16) | 18, groupId: 387, childId: 18, buttonNum: 1, slot: -1, itemId: I.DARKLIGHT });

/** The journal as the player reads it. */
const journal = (f) => QuestRuntime.journalWidgets(quest(), f.player).flatMap((w) => w.staticChildren ?? []).map((line) => line.text.replace(/<[^>]+>/g, "")).join(" ");
const OVER = /I slew him with Silverlight\..*turned Silverlight into Darklight/, TODO = /Now I must slay/;
/** A level-up's box, as the experience of the blow that kills him brings it. */
const LEVEL_UP = [(f) => f.player.getSkillManager().addExperiences(core.Skill.STRENGTH, 5000), (f) => f.player.getPacketSender().getChatboxGroupId() === LEVEL_UP_GROUP];
/** Through the last talk, the first option of each menu, to the end of the quest. */
async function finish(f) {
  for (let i = 0; i < 40 && h.stage(f) === S.KILLED; i++) {
    const line = h.shown(f);
    if (!line) tick(f);
    else if (line.who === "menu") await h.choose(f, line.text.split("|")[0]);
    else await h.continueLine(f);
  }
  return h.stage(f);
}

test("another chat or a window up as he falls stays, with nothing under it, and the journal has him slain; the boxes come once it is gone, and the quest ends", async () => {
  const others = { "a level-up": LEVEL_UP, ...WINDOWS, ...Object.fromEntries(KINDS.map((kind) => [kind, [(f) => { f.other = replaceTalk(f, kind); },
    (f) => f.player.getPacketSender().getChatboxGroupId() === f.other.group]])) };
  for (const [kind, [open, up]] of Object.entries(others)) for (const later of kind === "a level-up" ? [0] : [0, 1]) await each(async (t) => {
    const { f, demon } = fight(t), what = `${kind}, ${later} ticks after`; // a level-up waits for a box that is already up
    assert.match(journal(f), TODO, "control: before");
    const songs = f.calls.filter((c) => c.name === "sendSong").length;
    demon.setHitpoints(0);
    if (later) until(f, () => h.stage(f) === S.KILLED);
    open(f);
    assert.ok(up(f), `control: ${what}`);
    const boxes = f.boxes.length;
    tick(f, 12);
    assert.ok(up(f), `${what}: still up`);
    assert.deepEqual(f.boxes.slice(boxes), [], `${what}: no box`);
    assert.deepEqual([h.stage(f), weapon(f)], [S.KILLED, I.DARKLIGHT], what);
    assert.deepEqual(f.calls.filter((c) => c.name === "sendSong").slice(songs).map((c) => c.args[0]), [379], what);
    assert.match(journal(f), OVER, what);
    assert.doesNotMatch(journal(f), TODO, what);
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.setEnteredAmountAction(null);
    // One opened a tick into the boxes has had the first of them.
    if (!later) {
      assert.ok(until(f, () => FINAL.test(h.shown(f)?.text ?? ""), 3) >= 0, `${what}: the box after`);
      tick(f);
    } else {
      tick(f, 3);
      assert.equal(h.shown(f), null, `${what}: not twice`);
      await unequip(f);
      until(f, () => FUSED.test(h.shown(f)?.text ?? ""), 5);
    }
    assert.match(h.shown(f)?.text ?? "", FUSED, `${what}: the talk after`);
    assert.equal(await finish(f), COMPLETE, `${what}: the quest ends`);
  });
});

test("one who leaves with the boxes still to come hears nothing elsewhere; the journal says to take Darklight off, or to wield it first, and that ends the quest", async () => {
  await each(async (t) => {
    const { f, demon } = fight(t);
    demon.setHitpoints(0);
    WINDOWS["a bank"][0](f);
    tick(f, 6);
    f.player.moveTo(new core.Location(...LUMBRIDGE));
    f.player.getPacketSender().sendInterfaceRemoval();
    const boxes = f.boxes.length;
    tick(f, 6);
    assert.deepEqual(f.boxes.slice(boxes), []);
    assert.match(journal(f), /I should take Darklight off\./);
    // Taken off under another window it opens nothing: wielded and taken off again it does.
    WINDOWS["a bank"][0](f);
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0)).refreshItems();
    tick(f, 2);
    f.player.getPacketSender().sendInterfaceRemoval();
    assert.match(journal(f), /I should wield Darklight and take it off\./);
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.DARKLIGHT, 1)).refreshItems();
    tick(f, 2);
    await unequip(f);
    until(f, () => FUSED.test(h.shown(f)?.text ?? ""), 5);
    assert.match(h.shown(f)?.text ?? "", FUSED);
    assert.equal(await finish(f), COMPLETE);
  });
});

test("Darklight taken off under a window opens nothing there", async () => {
  for (const [kind, [open, up]] of Object.entries(WINDOWS)) await each(async (t) => {
    const f = actor(t, { stage: S.KILLED, worn: () => [["WEAPON_SLOT", I.DARKLIGHT]] });
    open(f);
    const boxes = f.boxes.length;
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0)).refreshItems();
    tick(f, 3);
    assert.ok(up(f), kind);
    assert.deepEqual(f.boxes.slice(boxes), [], kind);
  });
});
