// Run after `yarn build`: node --test --test-concurrency=1 tests/sled-racing-native.test.cjs
//
// Sled Racing in Scrubfoot's cave (plugins/minigames/SledRacing.plugin.js, docs/sled-racing.md), played by a
// real Player through the client's own messages (loc, item, dialogue and HUD clicks). Recorded: rsprox 911355
// (rev 240, normal world): Take, Ride in and out of the cave, the exit taking the sled off. The race's lines are
// the Wiki's (Transcript:2020 Christmas event, post-event versions).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Sled = require("../plugins/minigames/SledRacing.plugin.js")._test;

const SLED = 25282;
const STAFF_OF_AIR = 1381;
const WOODEN_SHIELD = 1171;
const Loc = { sled: [40892, 1972, 6227], slope: [40893, 1962, 6227], slopeEnd: [40894, 1943, 6239], crevice: [40889, 1926, 6223], exit: [40888, 1976, 6218] };
const LOBBY_TILE = [1970, 6223, 3];

async function cave(t, setup = {}) {
  const s = await scenario(t, { at: LOBBY_TILE, ...setup });
  const seen = { messages: [], spam: [], chat: [] };
  const send = s.player.sendMessage;
  s.player.sendMessage = function (message, ...rest) {
    if (!/^You have unlocked a new music track/.test(message)) seen.messages.push(message);
    return send.call(this, message, ...rest);
  };
  const sender = s.player.getPacketSender();
  const typed = sender.sendTypedMessage;
  sender.sendTypedMessage = function (type, message, ...rest) {
    if (type === s.core.ChatType.SPAM) seen.spam.push(message);
    return typed.call(this, type, message, ...rest);
  };
  const force = s.player.forceChat;
  s.player.forceChat = function (text, ...rest) {
    seen.chat.push(text);
    return force.call(this, text, ...rest);
  };
  t.after(() => Sled.racing.delete(s.player));
  await s.ticks(1);
  return { s, seen };
}

const at = (s) => { const l = s.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const weapon = (s) => s.player.getEquipment().getItems()[3]?.getId?.() ?? -1;
const shield = (s) => s.player.getEquipment().getItems()[5]?.getId?.() ?? -1;
const current = (s) => s.player.getDialogueManager().getCurrent();
const slotOf = (s, id) => s.player.getInventory().getItems().findIndex((item) => item?.getId?.() === id);

async function click(s, [id, x, y], until, max = 30) {
  s.sdk.client.write.interactLoc(x, y, id, 1);
  for (let i = 0; i < max && !until(); i++) await s.ticks(1);
  assert.ok(until(), `loc ${id} answered`);
}

async function startRace(s) {
  await click(s, Loc.slope, () => current(s)?.constructor?.name === "OptionDialogue");
  assert.deepEqual(current(s).getOptions(), ["Yes.", "No."]);
  s.sdk.client.actions.clickDialogByText(/^Yes\.$/);
  await s.ticks(1);
}

test("Take gives one sled, with the recorded line, and refuses a second or a full pack", async (t) => {
  const { s, seen } = await cave(t);
  await click(s, Loc.sled, () => s.player.getInventory().contains(SLED));
  assert.deepEqual(seen.spam, ["You pick up a sled. There seems to be more available, should you ever lose it."]);
  await click(s, Loc.sled, () => current(s)?.constructor?.name === "StatementDialogue");
  assert.equal(current(s).getText(), "You already have a sled. There's really no need to get another.");
  assert.equal(s.player.getInventory().getAmount(SLED), 1);

  const full = await cave(t, { inventory: [["Coins", 1], ...Array.from({ length: 27 }, () => ["Bronze bar", 1])] });
  await click(full.s, Loc.sled, () => current(full.s)?.constructor?.name === "StatementDialogue");
  assert.equal(current(full.s).getText(), "You don't have enough inventory space to do that.");
  assert.equal(full.s.player.getInventory().contains(SLED), false);
});

test("Ride wears the sled in both hands in the cave and is refused outside it", async (t) => {
  const { s } = await cave(t, { inventory: [[SLED, 1]], equipment: [STAFF_OF_AIR, WOODEN_SHIELD] });
  s.sdk.client.write.useItem(slotOf(s, SLED), "Ride");
  await s.ticks(1);
  assert.equal(weapon(s), SLED);
  assert.equal(shield(s), -1, "the shield comes off for the two-handed sled");
  assert.ok(s.player.getInventory().contains(STAFF_OF_AIR) && s.player.getInventory().contains(WOODEN_SHIELD));

  const outside = await cave(t, { at: [2949, 3508, 0], inventory: [[SLED, 1]] });
  await outside.s.ticks(2);
  outside.seen.messages.length = 0;
  outside.s.sdk.client.write.useItem(slotOf(outside.s, SLED), "Ride");
  await outside.s.ticks(1); // the click is read
  assert.deepEqual(outside.seen.messages, []);
  await outside.s.ticks(1);
  assert.deepEqual(outside.seen.messages, ["You cannot use that here!"], "a tick after the click (911355)");
  assert.equal(weapon(outside.s), -1);
});

test("the slope needs a sled worn; the race times every tick, walks, and the slope end records a best", async (t) => {
  const bare = await cave(t);
  await click(bare.s, Loc.slope, () => current(bare.s)?.constructor?.name === "PlayerDialogue");
  assert.equal(current(bare.s).getText(), "It looks too steep to go down by foot. Maybe I could find something to slide down with.");

  const { s, seen } = await cave(t, { equipment: [SLED] });
  await startRace(s);
  assert.deepEqual(at(s), Sled.START);
  assert.ok(s.sdk.client.read.isInterfaceOpen(438), "sledding_hud is up");
  s.player.setRunning(true);
  await s.ticks(5);
  assert.equal(s.player.isRunningReturn(), false, "the sled goes at walking speed");
  assert.equal(s.sdk.client.read.getVarbit(Sled.Varbit.TIME), Sled.racing.get(s.player).ticks);
  assert.ok(Sled.racing.get(s.player).ticks >= 5, `ticks ${Sled.racing.get(s.player).ticks}`);

  // Most of the course walked: the player comes to the slope end from the north.
  s.player.moveTo(new s.core.Location(1943, 6243, 2));
  await s.ticks(1); // the client's scene follows the move
  await click(s, Loc.slopeEnd, () => !Sled.racing.has(s.player));
  const first = s.sdk.client.read.getVarbit(Sled.Varbit.PERSONAL_BEST);
  assert.ok(first > 0);
  assert.equal(s.player.getAttribute(Sled.PERSONAL_BEST_ATTRIBUTE), first);
  assert.deepEqual(seen.messages, [`New personal best: <col=ef1020>${Sled.formatTime(first)}</col>`]);
  assert.deepEqual(seen.chat, ["Woohoo!"]);
  assert.deepEqual(at(s), Sled.LANDING);
  assert.equal(current(s).getText(), "You land softly in a pile of snow at the bottom of the slope.");
  assert.equal(s.sdk.client.read.isInterfaceOpen(438), false);
  s.sdk.client.write.continueDialog();
  await s.ticks(1);

  // Back up through the crevice for a slower run.
  await click(s, Loc.crevice, () => at(s)[2] === 3);
  assert.deepEqual(at(s), Sled.CREVICE_TOP);
  await startRace(s);
  await s.ticks(first + 3);
  s.player.moveTo(new s.core.Location(1943, 6243, 2));
  await s.ticks(1); // the client's scene follows the move
  await click(s, Loc.slopeEnd, () => !Sled.racing.has(s.player));
  const slower = seen.messages.at(-1);
  assert.match(slower, /^You completed the race in: <col=ef1020>\d+:\d\d<\/col>\. Personal best: \d+:\d\d$/);
  assert.ok(slower.endsWith(`Personal best: ${Sled.formatTime(first)}`));
  assert.equal(s.sdk.client.read.getVarbit(Sled.Varbit.PERSONAL_BEST), first, "the best stands");
  const last = s.sdk.client.read.getVarbit(Sled.Varbit.TIME);
  assert.ok(last > first, "the time shown is the last run's, not the best");
  assert.equal(s.player.getAttribute(Sled.LAST_TIME_ATTRIBUTE), last, "kept for the next login");
});

test("the HUD's Exit leaves the race at the top of the slope; logging out does the same", async (t) => {
  const { s } = await cave(t, { equipment: [SLED] });
  await startRace(s);
  s.sdk.client.write.clickComponent(Sled.HUD_EXIT_UID, 1);
  await s.ticks(1);
  assert.equal(Sled.racing.has(s.player), false);
  assert.deepEqual(at(s), Sled.LOBBY);
  assert.equal(current(s).getText(), "You make it back to the top of the slope.");
  s.sdk.client.write.continueDialog();
  await s.ticks(1);

  await startRace(s);
  await s.ticks(2);
  const reached = s.sdk.client.read.getVarbit(Sled.Varbit.TIME);
  s.player.onLogout();
  assert.equal(Sled.racing.has(s.player), false);
  assert.deepEqual(at(s), Sled.LOBBY);
  assert.equal(s.player.getAttribute(Sled.LAST_TIME_ATTRIBUTE), reached, "the time the run reached is the one kept");
});

test("dying on the course ends the run as the death animation starts: timer, HUD and walk-only stop", async (t) => {
  const { s } = await cave(t, { equipment: [SLED] });
  await startRace(s);
  await s.ticks(3);
  s.player.setHitpoints(0);
  for (let i = 0; i < 5 && Sled.racing.has(s.player); i++) await s.ticks(1);
  assert.equal(s.player.isDying, true, "the run ends during the death animation, before the respawn");
  assert.equal(Sled.racing.has(s.player), false);
  assert.equal(s.sdk.client.read.isInterfaceOpen(438), false, "sledding_hud closes");
  const stopped = s.sdk.client.read.getVarbit(Sled.Varbit.TIME);
  assert.ok(stopped >= 3, `time ${stopped}`);
  assert.equal(s.player.getAttribute(Sled.LAST_TIME_ATTRIBUTE), stopped);
  for (let i = 0; i < 10 && s.player.isDying; i++) await s.ticks(1);
  assert.deepEqual(at(s), [3222, 3218, 0], "the usual respawn");
  s.player.setRunning(true);
  await s.ticks(3);
  assert.equal(s.sdk.client.read.getVarbit(Sled.Varbit.TIME), stopped, "the timer stopped");
  assert.equal(s.player.isRunningReturn(), true, "run is no longer switched off");
});

test("login sends the last run's time with the best, as recorded", async (t) => {
  // rsprox 223/01411 tick 0: xmas20_time 123 on an account with no best (the event ran before bests existed).
  const { s } = await cave(t, { at: [3222, 3218, 0] });
  s.player.setAttribute(Sled.LAST_TIME_ATTRIBUTE, 123);
  PluginManager.emitCustomEvent("player:bootstrap-complete", { player: s.player, username: s.player.getUsername() });
  await s.ticks(1);
  assert.equal(s.sdk.client.read.getVarbit(Sled.Varbit.TIME), 123);
  assert.equal(s.sdk.client.read.getVarbit(Sled.Varbit.PERSONAL_BEST), 0);
});

test("the cave exit takes a worn sled off", async (t) => {
  const { s, seen } = await cave(t, { at: [1975, 6221, 3], equipment: [SLED] });
  await click(s, Loc.exit, () => at(s)[2] === 0);
  assert.deepEqual(at(s), [2949, 3508, 0]);
  assert.ok(seen.messages.includes("You remove the sled."));
  assert.equal(weapon(s), -1);
  assert.equal(s.player.getInventory().getAmount(SLED), 1);
});

test("Scrubfoot talks about the race, not the unavailable placeholder", async (t) => {
  const { s } = await cave(t, { at: [1940, 6216, 0] });
  s.sdk.client.read.getNearbyNpcs(); // the client starts reading the NPCs it is sent
  const npc = PluginManager.spawnNpc({ id: 10559, x: 1940, y: 6214, z: 0, wanderRadius: 0 });
  t.after(() => PluginManager.removeNpc(npc));
  await s.ticks(1);
  s.sdk.client.write.talkToNpc(npc.getIndex());
  for (let i = 0; i < 10 && s.sdk.client.read.getDialog()?.kind !== "options"; i++) await s.ticks(1);
  assert.deepEqual(s.sdk.client.read.getDialog().options, ["Scrubfoot, are you okay?", "How do I get out of here?", "What were you doing here?"]);
});

test("the slope refuses a follower that is out, not one in the pack, and none can be dropped on the course", async (t) => {
  const FOLLOWER = "It wouldn't be safe to bring a follower with you.";
  const { s } = await cave(t, { equipment: [SLED], inventory: [["Olmlet", 1]] });
  const pet = () => s.player.getAttribute("pets:current");
  const drop = async () => {
    s.sdk.client.write.useItem(slotOf(s, s.core.ItemIdentifiers.OLMLET), "Drop");
    await s.ticks(3);
  };
  await startRace(s);
  assert.equal(Sled.racing.has(s.player), true, "a pet in the pack may come along");
  await drop();
  assert.equal(current(s)?.getText?.(), FOLLOWER);
  assert.ok(!pet(), "not dropped on the course");
  assert.equal(s.player.getInventory().getAmount(s.core.ItemIdentifiers.OLMLET), 1);
  s.sdk.client.write.clickComponent(Sled.HUD_EXIT_UID, 1);
  await s.ticks(1);
  s.sdk.client.write.continueDialog();
  await s.ticks(1);

  await drop();
  assert.ok(pet()?.isRegistered(), "the lobby takes it");
  await click(s, Loc.slope, () => current(s)?.constructor?.name === "StatementDialogue");
  assert.equal(current(s).getText(), FOLLOWER);
  assert.equal(Sled.racing.has(s.player), false);
});
