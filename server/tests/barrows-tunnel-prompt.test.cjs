// Run after `yarn build`: node --test tests/barrows-tunnel-prompt.test.cjs
//
// The hidden tunnel's sarcophagus, as recorded (rsprox_transcripts/226/01694.txt:169415-169442, a normal world): a
// message box "You've found a hidden tunnel, do you want to enter?" (and its mesbox chat line), then on continue the
// menu "Select an option": "Yeah I'm fearless!" / "No way, that looks scary!". Real plugins, a real Player, native
// dialogue_continue packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const AHRIM = 0;
const AHRIM_MOUND = [3565, 3289, 0];
const TEXT = "You've found a hidden tunnel, do you want to enter?";
let core, Barrows, next = 9900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3551, 9694);
  PM.emitServerStartup({});
  Barrows = require("../plugins/minigames/Barrows.plugin");
});
after(() => PM.emitServerShutdown({}));

function inAhrimsCrypt(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("tunnel" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...AHRIM_MOUND)); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  const typed = [];
  const sender = p.getPacketSender(), sendTyped = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => { typed.push([type, text]); return sendTyped(type, text, ...rest); });
  Barrows._test.processPlayer({ player: p });
  Barrows._test.dig({ player: p });
  for (let i = 0; i < 6 && p.getLocation().getZ() === 0; i++) Barrows._test.processPlayer({ player: p });
  assert.equal(p.getLocation().getZ(), 3, "in the crypt");
  p.getAttribute("barrows").tunnel = AHRIM;
  typed.length = 0;
  const send = async (packet) => { await c.dispatch([packet]); c.processTurnPackets(); for (let i = 0; i < 2; i++) core.TaskManager.process(); };
  const group = () => p.getPacketSender().getChatboxGroupId();
  const continueBox = () => send({ type: "dialogue_continue", widgetId: (group() << 16) | 2, childIndex: -1 });
  const answer = (option) => send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option });
  return { p, typed, continueBox, answer };
}

test("the box, then 'Yeah I'm fearless!' enters the tunnels", async (t) => {
  const f = inAhrimsCrypt(t);
  Barrows._test.searchCrypt(f.p, AHRIM);
  assert.deepEqual(f.typed, [[core.ChatType.MESBOX, TEXT]], "the mesbox chat line");
  assert.equal(f.p.getDialogueManager().getCurrent()?.getText?.(), TEXT, "the message box");
  assert.equal(MultiChatboxPrompt.getPending(f.p), null, "no menu before continue");
  await f.continueBox();
  const prompt = MultiChatboxPrompt.getPending(f.p);
  assert.equal(prompt?.title, "Select an option");
  assert.deepEqual(prompt.options, ["Yeah I'm fearless!", "No way, that looks scary!"]);
  await f.answer(1);
  assert.equal(f.p.getLocation().getZ(), 0, "down in the tunnels");
  assert.ok(f.p.getLocation().getY() > 9600);
});

test("'No way, that looks scary!' stays in the crypt", async (t) => {
  const f = inAhrimsCrypt(t);
  Barrows._test.searchCrypt(f.p, AHRIM);
  await f.continueBox();
  await f.answer(2);
  assert.equal(f.p.getLocation().getZ(), 3);
});

// Normal-world rev 243 capture 617bcca1 (World 622, 2026-12-14): looting the chest at t1357 triggers
// spotanim `rockfall` (60, height 92) + synth 1384 at t1407 (+50) and t1457 (+100), with the 1-5
// damage hitsplat landing one tick later at t1408 (+51) and t1458 (+101) through real World.process().
test("real World.process: looted Barrows chest drops rockfall at +50t/+100t with hit landing 1 tick later (617bcca1)", (t) => {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("rockfall" + (next++));
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true, "registered in World.getPlayers()");
  p.setLocation(new core.Location(3551, 9694, 0));
  p.setNeedsPlacement(false);
  p.getPacketSender().sendInterfaceRemoval();
  p.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false);
  p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  p.setHitpoints(99);

  const rockfallEvents = [];
  const sounds = [];
  const origGfx = p.performGraphic.bind(p);
  p.performGraphic = (g) => {
    if (g && g.getId() === 60) rockfallEvents.push({ cycle: core.World.getProcessCycle(), id: g.getId(), delay: g.getDelay(), height: g.getHeight() });
    return origGfx(g);
  };
  const sender = p.getPacketSender();
  const origSound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (id, loops, delay) => {
    if (id === 1384) sounds.push({ cycle: core.World.getProcessCycle(), id, loops, delay });
    return origSound(id, loops, delay);
  });

  try {
    // Establish tunnels session on an initial engine tick, then open and loot the chest before the loot tick's World.process().
    core.World.process();
    const run = p.getAttribute("barrows");
    assert.ok(run, "Barrows run initialized in tunnels");
    Object.assign(run, { killed: [0, 1, 2, 3, 4, 5], kills: 6, points: 600, chestOpen: true });

    // Simulate chest search packet arriving right before the loot tick's World.process().
    Barrows._test.searchChest(p, 1);
    const lootCycle = core.World.getProcessCycle() + 1;
    core.World.process(); // loot tick (offset 0)

    for (let offset = 1; offset <= 49; offset++) {
      core.World.process();
      assert.equal(rockfallEvents.length, 0, `no rockfall graphic at +${offset}t`);
      assert.equal(sounds.length, 0, `no rockfall sound at +${offset}t`);
      assert.equal(p.getHitpoints(), 99, `HP untouched at +${offset}t`);
    }

    // +50t: rockfall graphic + sound fire; hit lands on +51t (617bcca1 t1407 -> t1408).
    core.World.process();
    assert.equal(rockfallEvents.length, 1, "rockfall graphic at +50t");
    assert.deepEqual(rockfallEvents[0], { cycle: lootCycle + 50, id: 60, delay: 0, height: 92 });
    assert.deepEqual(sounds, [{ cycle: lootCycle + 50, id: 1384, loops: 1, delay: 0 }]);
    assert.equal(p.getHitpoints(), 99, "HP still untouched on +50t before next-tick HitQueue reveal");

    // +51t: 1-5 damage hitsplat lands.
    core.World.process();
    const hpAfterFirst = p.getHitpoints();
    assert.ok(hpAfterFirst >= 94 && hpAfterFirst <= 98, `expected 1-5 damage at +51t, got ${99 - hpAfterFirst}`);

    for (let offset = 52; offset <= 99; offset++) {
      core.World.process();
      assert.equal(rockfallEvents.length, 1, `still 1 rockfall graphic at +${offset}t`);
    }

    // +100t: second rockfall graphic + sound; +101t: second hit lands (617bcca1 t1457 -> t1458).
    // Snapshot HP right before +100t because natural HP regen can restore 1 HP during the 49-tick gap.
    const hpBeforeSecond = p.getHitpoints();
    core.World.process();
    assert.equal(rockfallEvents.length, 2, "second rockfall graphic at +100t");
    assert.equal(rockfallEvents[1].cycle, lootCycle + 100);
    assert.equal(sounds.length, 2, "second synth 1384 at +100t");
    assert.equal(sounds[1].cycle, lootCycle + 100);
    assert.equal(p.getHitpoints(), hpBeforeSecond, "HP unchanged on +100t before +101t reveal");

    core.World.process();
    const hpAfterSecond = p.getHitpoints();
    assert.ok(hpAfterSecond >= hpBeforeSecond - 5 && hpAfterSecond <= hpBeforeSecond - 1,
      `expected 1-5 damage at +101t, got ${hpBeforeSecond - hpAfterSecond}`);
  } finally {
    core.World.getPlayers().remove(p);
    core.TaskManager.cancelTasks(p);
  }
});
