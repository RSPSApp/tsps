// Run after `yarn build`: node --test tests/fremennik-isles-mawnis-worn-armour.test.cjs
// The Fremennik Isles, Mawnis checks: yak-hide top and legs (stage 16) and Neitiznot shield (stage 17). Worn items count as well
// as carried ones (issue #6715 item 4); with only one piece held he still asks for the other.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const MAWNIS = 1878;
const STAGE_DECREE_DELIVERED = 16;
const STAGE_ARMOUR_DONE = 17;
const SPOT = { x: 2660, y: 3700 };
let core;
let next = 9500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("isleyak" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(SPOT.x, SPOT.y, 0));
  p.needsPlacement = false;
  t.mock.method(p.getPacketSender(), "sendMessage", () => p.getPacketSender());
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
  });
  QuestRuntime.questNamed("The Fremennik Isles").setStage(p, STAGE_DECREE_DELIVERED);
  return p;
}

function talk(p) {
  const npc = new NPC(MAWNIS, new core.Location(SPOT.x, SPOT.y, 0));
  npc.setRegistered(true);
  PM.emitNpcInteraction({ player: p, npc, npcId: MAWNIS, clickType: 1, handled: false });
  return QuestRuntime.questNamed("The Fremennik Isles").getStage(p);
}

const wear = (p, slot, id) => p.getEquipment().set(slot, new core.Item(id, 1));

test("Mawnis accepts the yak-hide set when both pieces are worn", (t) => {
  const p = actor(t);
  wear(p, core.Equipment.BODY_SLOT, core.ItemIdentifiers.YAK_HIDE_ARMOUR);
  wear(p, core.Equipment.LEG_SLOT, core.ItemIdentifiers.YAK_HIDE_ARMOUR_3);
  assert.equal(talk(p), STAGE_ARMOUR_DONE);
});

test("Mawnis accepts one piece worn and the other carried", (t) => {
  const p = actor(t);
  wear(p, core.Equipment.BODY_SLOT, core.ItemIdentifiers.YAK_HIDE_ARMOUR);
  p.getInventory().adds(core.ItemIdentifiers.YAK_HIDE_ARMOUR_3, 1);
  assert.equal(talk(p), STAGE_ARMOUR_DONE);
});

test("Mawnis still accepts the set when both pieces are carried", (t) => {
  const p = actor(t);
  p.getInventory().adds(core.ItemIdentifiers.YAK_HIDE_ARMOUR, 1);
  p.getInventory().adds(core.ItemIdentifiers.YAK_HIDE_ARMOUR_3, 1);
  assert.equal(talk(p), STAGE_ARMOUR_DONE);
});

test("Mawnis does not accept a single worn piece", (t) => {
  const p = actor(t);
  wear(p, core.Equipment.BODY_SLOT, core.ItemIdentifiers.YAK_HIDE_ARMOUR);
  assert.equal(talk(p), STAGE_DECREE_DELIVERED);
});

const STAGE_CHAMPION = 18;

test("Mawnis accepts a worn Neitiznot shield at stage 17", (t) => {
  const p = actor(t);
  QuestRuntime.questNamed("The Fremennik Isles").setStage(p, STAGE_ARMOUR_DONE);
  wear(p, core.Equipment.SHIELD_SLOT, core.ItemIdentifiers.NEITIZNOT_SHIELD);
  assert.equal(talk(p), STAGE_CHAMPION);
});

test("Mawnis accepts a carried Neitiznot shield at stage 17", (t) => {
  const p = actor(t);
  QuestRuntime.questNamed("The Fremennik Isles").setStage(p, STAGE_ARMOUR_DONE);
  p.getInventory().adds(core.ItemIdentifiers.NEITIZNOT_SHIELD, 1);
  assert.equal(talk(p), STAGE_CHAMPION);
});

test("Mawnis holds stage 17 without a Neitiznot shield", (t) => {
  const p = actor(t);
  QuestRuntime.questNamed("The Fremennik Isles").setStage(p, STAGE_ARMOUR_DONE);
  assert.equal(talk(p), STAGE_ARMOUR_DONE);
});


// Issue #6715 item 2: use Talk-to and the canonical transcript, not fabricated action events.
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const isles = () => QuestRuntime.questNamed("The Fremennik Isles");
function ropeTalk(t, p, beforeAdvance = () => false) {
  const npc = core.NPC.create(MAWNIS, new core.Location(SPOT.x, SPOT.y + 1, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  const sent = [];
  const sender = p.getPacketSender();
  const original = sender.sendString.bind(sender);
  const mocked = t.mock.method(sender, "sendString", (...args) => {
    sent.push(...args.filter(v => typeof v === "string"));
    return original(...args);
  });
  assert.equal(PM.emitNpcInteraction({ player: p, npc, npcId: MAWNIS, action: "Talk-to", clickType: 1, handled: false }), true);
  const manager = p.getDialogueManager();
  for (let i = 0; i < 160 && manager.isActive(); i++) {
    const pending = MultiChatboxPrompt.getPending(p);
    if (pending) {
      MultiChatboxPrompt.handleInterfaceActionClick({ player: p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID,
        groupId: 219, childId: 1, slot: 1, action: 1, handled: false });
    } else {
      if (beforeAdvance({ npc, text: sent.join(" ") })) break;
      manager.advance();
    }
  }
  manager.reset(); p.closeInterruptibleInterfaces();
  core.World.getNpcs().remove(npc);
  mocked.mock.restore();
  return sent.join(" ");
}

test("Mawnis first requests ropes, then uses the returning gathering conversation", t => {
  const p = actor(t); isles().setStage(p, 7);
  assert.match(ropeTalk(t, p), /eight lengths of rope/);
  assert.equal(isles().getStage(p), 7);
  assert.match(ropeTalk(t, p), /Hello again/);
});

test("Mawnis return with eight ropes pays once, keeps the ropes and requests split logs", t => {
  const p = actor(t); isles().setStage(p, 7);
  ropeTalk(t, p);
  p.getInventory().adds(core.ItemIdentifiers.ROPE, 8);
  const text = ropeTalk(t, p);
  assert.match(text, /Hello again/);
  assert.match(text, /Put it somewhere safe/);
  assert.equal(isles().getStage(p), 8);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.ROPE), 8);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  ropeTalk(t, p);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
});

test("Mawnis first audience still accepts eight pre-brought ropes", t => {
  const p = actor(t); isles().setStage(p, 7);
  p.getInventory().adds(core.ItemIdentifiers.ROPE, 8);
  const text = ropeTalk(t, p);
  assert.match(text, /coincidence/i);
  assert.equal(isles().getStage(p), 8);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.ROPE), 8);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
});


test("closing before Thakkrad's request does not invent an earlier audience", t => {
  const p = actor(t); isles().setStage(p, 7);
  ropeTalk(t, p, ({ text }) => text.includes("eight lengths of rope"));
  assert.match(ropeTalk(t, p), /Who is this outlander/);
});

test("full-bag returning reward refuses, then retries without taking the ropes", t => {
  const p = actor(t); isles().setStage(p, 7); ropeTalk(t, p);
  p.getInventory().adds(core.ItemIdentifiers.ROPE, 8);
  p.getInventory().adds(core.ItemIdentifiers.LOBSTER, 20);
  assert.match(ropeTalk(t, p), /don't have space/);
  assert.equal(isles().getStage(p), 7);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 0);
  p.getInventory().deleteNumber(core.ItemIdentifiers.LOBSTER, 1);
  ropeTalk(t, p);
  assert.equal(isles().getStage(p), 8);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.ROPE), 8);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
});

for (const change of ["ropes", "distance", "stage", "logout", "dying", "capacity"]) {
  test(`rope reward rechecks ${change} when continuing the canonical reward instruction`, t => {
    const p = actor(t); isles().setStage(p, 7); ropeTalk(t, p);
    p.getInventory().adds(core.ItemIdentifiers.ROPE, 8);
    let changed = false;
    ropeTalk(t, p, ({ npc, text }) => {
      if (!changed && text.includes("Please reward")) {
        changed = true;
        if (change === "capacity") p.getInventory().adds(core.ItemIdentifiers.LOBSTER, 20);
        if (change === "ropes") p.getInventory().deleteNumber(core.ItemIdentifiers.ROPE, 1);
        if (change === "distance") p.setLocation(new core.Location(SPOT.x + 10, SPOT.y, 0));
        if (change === "stage") isles().setStage(p, 8);
        if (change === "logout") p.setRegistered(false);
        if (change === "dying") t.mock.method(npc, "isDyingFunction", () => true);
      }
      return false;
    });
    assert.equal(changed, true, "actual reward instruction was reached");
    assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 0);
    assert.equal(isles().getStage(p), change === "stage" ? 8 : 7);
  });
}

for (const storage of ["bank", "noted"]) {
  test(`first audience uses the canonical ${storage}-rope response without payment`, t => {
    const p = actor(t); isles().setStage(p, 7);
    if (storage === "bank") p.getBank(0).adds(core.ItemIdentifiers.ROPE, 8);
    else p.getInventory().adds(core.ItemDefinition.forId(core.ItemIdentifiers.ROPE).getNoteId(), 8);
    const text = ropeTalk(t, p);
    assert.match(text, storage === "bank" ? /go to the bank/ : /Go bring me some real rope/);
    assert.equal(isles().getStage(p), 7);
    assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 0);
    assert.match(ropeTalk(t, p), /Hello again/);
  });
}


test("rope reward can join an existing coin stack in a full inventory", t => {
  const p = actor(t); isles().setStage(p, 7); ropeTalk(t, p);
  p.getInventory().adds(core.ItemIdentifiers.ROPE, 8);
  p.getInventory().adds(core.ItemIdentifiers.COINS, 1);
  p.getInventory().adds(core.ItemIdentifiers.LOBSTER, 19);
  assert.equal(p.getInventory().isFull(), true);
  ropeTalk(t, p);
  assert.equal(isles().getStage(p), 8);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1001);
});

test("rope reward refuses a partial coin-stack overflow and retries after space is made", t => {
  const p = actor(t); isles().setStage(p, 7); ropeTalk(t, p);
  p.getInventory().adds(core.ItemIdentifiers.ROPE, 8);
  p.getInventory().adds(core.ItemIdentifiers.COINS, 0x7fffffff - 999);
  assert.match(ropeTalk(t, p), /don't have space/);
  assert.equal(isles().getStage(p), 7);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 0x7fffffff - 999);
  p.getInventory().deleteNumber(core.ItemIdentifiers.COINS, 1);
  ropeTalk(t, p);
  assert.equal(isles().getStage(p), 8);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 0x7fffffff);
});

test("request milestone is persisted, and withholding quest XP does not withhold the coin payment", t => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const p = actor(t); isles().setStage(p, 7);
  const key = "quest.the_fremennik_isles.rope-requested";
  assert.equal(PlayerSave.fromPlayer(p).attributes[key], undefined);
  ropeTalk(t, p);
  assert.equal(PlayerSave.fromPlayer(p).attributes[key], 1);
  p.setAttribute("quest.experience-withheld", ["the_fremennik_isles"]);
  p.getInventory().adds(core.ItemIdentifiers.ROPE, 8);
  ropeTalk(t, p);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(isles().getStage(p), 8);
  assert.equal(isles().experienceWithheld(p), true);
});
