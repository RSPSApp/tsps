// Run after `yarn build`: node --test tests/ribbiting-tale-evidence.test.cjs
//
// Marcellus checks the dung in The Ribbiting Tale of a Lily Pad Labour Dispute, against four public rsprox.com
// recordings on normal worlds: 00f9e47ab3884a55b2c1fd82c66653b4 ticks 1292-1307, 5c233a3a07df4e2fa5e7d38ec2bddf4c
// 1215-1231, ebad4536d9a847b387ba6cc5a537950c 5430-5445, 1cd8a386473d4f2b84efdddabdd26aea from 8573. Real packets,
// every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const MARCELLUS = 13401;
const MARCELLUS_TILE = [1684, 2974, 0], BESIDE = [1684, 2973, 0], AWAY = [1684, 2968];
const FADE_UID = (161 << 16) | 1, FADE_SCRIPT = 948;
const MESSAGE_BOX = 229, BOX_CONTINUE = (MESSAGE_BOX << 16) | 4;
const MINIMAP_VARBIT = 6719;
const STAGE_CUTHBERT_DEAD = 28, STAGE_ACCEPTED = 30;
const HELD_TICKS = 4;
/** A packet is handled the tick after the harness sends it, so these many ticks of packets meet a held player. */
const LAST_HELD = HELD_TICKS - 1;
const CHECK = "Marcellus goes to check on the dung...";
const FEARS = "I see my worst fears have come to pass. This is a dark day not just for me, but for all of humanity.";
const DEAL = "Return to the frogs. Tell them we have a deal.";
let core;

before(async () => {
  h.key = "the_ribbiting_tale_of_a_lily_pad_labour_dispute";
  await h.setup([MARCELLUS_TILE], { definitions: true });
  core = h.core;
  // The server's order (Player.process): the player steps, then looks for an arrival. The harness looks first.
  h.tick = (f) => {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    AreaManager.process(f.player);
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  };
});
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const walk = (f) => f.connection.dispatch([{ type: "move", worldX: AWAY[0], worldY: AWAY[1], modifierFlags: 0 }]);
const talk = (f) => f.connection.dispatch([{ type: "npc_option", index: f.marcellus.getIndex(), clickType: 1 }]);

/** A player whose next continue sends Marcellus to look; `f.sent` is what the scene sends from there on, by tick. */
async function atTheCheck(t, items = []) {
  const f = h.actor(t, { stage: STAGE_CUTHBERT_DEAD, at: BESIDE, done: ["children_of_the_sun"], items: items.map((name) => core.ItemIdentifiers[name]) });
  f.marcellus = h.spawn(f, MARCELLUS, MARCELLUS_TILE);
  f.sent = [];
  let from = null, watching = false;
  const note = (what) => {
    if (!watching) return;
    from ??= f.tick; // the fade out, on the continue's own tick
    f.sent.push([f.tick - from, what]);
  };
  const sender = f.player.getPacketSender();
  const wrap = (name, seen) => {
    const original = sender[name];
    sender[name] = function (...args) { seen(...args); return original.apply(this, args); };
  };
  wrap("sendSubInterface", (uid, id, type, options) => {
    if (uid === FADE_UID) for (const { scriptId, args } of options.postScripts) if (scriptId === FADE_SCRIPT) note(args[1] === 255 ? "fade out" : "fade in");
  });
  wrap("closeSubInterface", (uid) => { if (uid === FADE_UID) note("fade closed"); });
  wrap("sendVarbit", (id, value) => { if (id === MINIMAP_VARBIT) note(value ? "minimap off" : "minimap on"); });
  wrap("sendString", (text, uid) => { if (uid === BOX_CONTINUE && text) note("continue"); });
  await h.talk(f, f.marcellus);
  for (let i = 0; i < 2; i++) await h.continueLine(f);
  assert.match(h.shown(f).text, /^It cannot be\?!/);
  watching = true;
  await h.continueLine(f);
  f.after = (ticks) => { while (f.tick < from + ticks) h.tick(f); };
  return f;
}
const OPENING = [[0, "fade out"], [1, "minimap off"], [4, "minimap on"], [4, "fade in"], [4, "continue"]];
const boxUp = (f) => f.player.getPacketSender().getChatboxGroupId() === MESSAGE_BOX;

test("the box and the fade come at once, and the continue with the light, four ticks later", async (t) => {
  const f = await atTheCheck(t);
  assert.equal(boxUp(f), true, "the box is up in the dark");
  assert.equal(f.calls.filter(({ name, args }) => name === "sendString" && args[0] === CHECK).length, 1);
  assert.equal(f.messages.filter(({ text, type }) => text === CHECK && type === undefined).length, 0, "it is no chat line");
  f.after(HELD_TICKS + 6);
  assert.deepEqual(f.sent, OPENING);
  assert.equal(h.shown(f).text, CHECK, "it waits for the player");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, FEARS);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, DEAL);
  assert.equal(h.stage(f), STAGE_ACCEPTED);
  h.ticks(f, 3);
  assert.deepEqual(f.sent.slice(OPENING.length), [], "the clear overlay stays up for the talk");
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  assert.equal(f.sent[OPENING.length][1], "fade closed");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

// ebad4536 clicks him at ticks 5432 and 5433, 5c233a3a at 1217 and 1218. The walk and the continue are ours.
test("clicks do nothing while he is gone", async (t) => {
  const f = await atTheCheck(t);
  for (let tick = 0; tick < LAST_HELD; tick++) {
    f.after(tick);
    await talk(f);
    await walk(f);
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: BOX_CONTINUE, childIndex: -1 }]);
    h.tick(f);
    assert.deepEqual(at(f), BESIDE.slice(0, 2));
    assert.equal(boxUp(f), true);
  }
  f.after(HELD_TICKS + 3);
  assert.equal(h.shown(f).text, CHECK);
  assert.deepEqual(f.sent, OPENING);
});

test("a walk away from the box ends the talk, closes the overlay and leaves the evidence to tell again", async (t) => {
  const f = await atTheCheck(t);
  f.after(HELD_TICKS + 1);
  await walk(f);
  h.ticks(f, 5);
  assert.notDeepEqual(at(f), BESIDE.slice(0, 2));
  assert.equal(h.shown(f), null);
  assert.deepEqual(f.sent.slice(OPENING.length).map(([, what]) => what), ["fade closed"]);
  assert.equal(h.stage(f), STAGE_CUTHBERT_DEAD);
  await h.talk(f, f.marcellus);
  assert.equal(h.shown(f).text, "You're back. Do you have the proof?");
});

// Ours: no public recording shows a teleport tried in the dark. Each packet is one the client sends.
const MAGIC_LEVEL = 25;
const ESCAPES = {
  "the Varrock Teleport spell": {
    items: ["LAW_RUNE", "AIR_RUNE", "AIR_RUNE", "AIR_RUNE", "FIRE_RUNE"],
    endsTalk: true, // a spellbook click closes the chatbox before the spell is refused, as it does everywhere here
    use: (f) => {
      const { widgetId } = core.CacheDefinitions.getSpellByName("Varrock Teleport");
      return f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
    },
  },
  "a Varrock teleport tablet": { items: ["VARROCK_TELEPORT"], use: (f) => useItem(f, "VARROCK_TELEPORT", "Break") },
  "an Ectophial": { items: ["ECTOPHIAL"], use: (f) => useItem(f, "ECTOPHIAL", "Empty") },
};
function useItem(f, name, option) {
  const itemId = core.ItemIdentifiers[name];
  return f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option }]);
}
for (const [what, { items, use, endsTalk }] of Object.entries(ESCAPES)) {
  test(`${what} is refused and not used up in the dark, and works once he is back`, async (t) => {
    for (let tick = 0; tick < LAST_HELD; tick++) {
      const f = await atTheCheck(t, items);
      f.player.getSkillManager().setMaxLevels(core.Skill.MAGIC, MAGIC_LEVEL);
      f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, MAGIC_LEVEL, false);
      const carried = () => items.map((name) => f.player.getInventory().getAmount(core.ItemIdentifiers[name]));
      const before = carried();
      f.after(tick);
      await use(f);
      f.after(HELD_TICKS);
      assert.deepEqual([carried(), at(f), f.sent], [before, BESIDE.slice(0, 2), OPENING.slice(0, endsTalk ? -1 : undefined)], `${tick}`);
      await use(f);
      h.ticks(f, 9);
      assert.notDeepEqual(at(f), BESIDE.slice(0, 2), "the same packet teleports");
      assert.ok(f.sent.some(([, what]) => what === "fade closed"));
      assert.equal(h.stage(f), STAGE_CUTHBERT_DEAD);
    }
  });
}

const LEAVE = {
  "a teleport the player does not cast": (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false),
  "being moved": (f) => f.player.moveTo(new core.Location(...AWAY, 0)),
  "a death": (f) => f.player.setHitpoints(0),
};
for (const [how, leave] of Object.entries(LEAVE)) {
  test(`${how} in the dark brings the light back and ends the talk`, async (t) => {
    for (const ticks of [0, 1, 2, 3]) {
      const f = await atTheCheck(t);
      f.after(ticks);
      leave(f);
      h.ticks(f, 12);
      const seen = f.sent.map(([, what]) => what);
      assert.equal(seen.filter((what) => what === "fade in").length, 1, `${ticks}`);
      assert.ok(seen.lastIndexOf("fade closed") > seen.indexOf("fade in"), `${ticks}`);
      assert.equal(h.shown(f), null, `${ticks}`);
      assert.equal(f.player.getPacketSender().getVarbit(MINIMAP_VARBIT), 0);
      assert.equal(h.stage(f), STAGE_CUTHBERT_DEAD);
      if (how === "being moved") assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    }
  });
}

test("cancelling the player's tasks in the dark holds nobody", async (t) => {
  const f = await atTheCheck(t);
  core.TaskManager.cancelTasks(f.player);
  core.TaskManager.cancelTasks(f.player.getIndex());
  f.after(HELD_TICKS + 1);
  assert.equal(f.player.getPacketSender().getVarbit(MINIMAP_VARBIT), 0);
  assert.deepEqual(f.sent.filter(([, what]) => what === "fade in"), [[HELD_TICKS, "fade in"]]);
  await walk(f);
  h.ticks(f, 5);
  assert.notDeepEqual(at(f), BESIDE.slice(0, 2));
  assert.equal(f.sent.at(-1)[1], "fade closed");
});

test("a logout in the dark sends nothing more", async (t) => {
  const f = await atTheCheck(t);
  f.after(2);
  const before = f.sent.length;
  f.player.setRegistered(false);
  h.ticks(f, 8);
  assert.deepEqual(f.sent.slice(before).filter(([, what]) => what !== "continue"), []);
  assert.equal(h.stage(f), STAGE_CUTHBERT_DEAD);
});
