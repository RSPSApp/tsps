// Run after `yarn build`: node --test tests/contact-mage-extinguish.test.cjs
//
// A Sophanem Dungeon Scarab Mage (794) now and then puts a player's lights out instead of its offensive spell (rsprox
// rec 3016 ticks 2626-2627, 3015 5861-5862, Leagues V 101 7992-7993): contact_extinguish_light (5442) and synth 1463 on
// the cast's tick, then "Your lights have been magically extinguished.", the lights unlit in their slots (the bullseye
// lantern too) and synth 2412 a tick later. See Mages.Contact.js. Real map, real Player, the mage's own combat.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Mages = require("../plugins/quests/contact/Mages.Contact")._test;
const Darkness = require("../plugins/world/Darkness.plugin");

const EXTINGUISHED = "Your lights have been magically extinguished.";

let core;
let next = 9950;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2150, 4380);
  PM.emitServerStartup({});
});
after(() => {
  Mages.setRandom(null);
  PM.emitServerShutdown({});
});

/** A player at 2148,4385,2 fought by a Scarab Mage beside them, with what they hear, read and see the mage do. */
function fight(t, items) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("contactmageqa" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(2148, 4385, 2));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99).setCurrentLevel(core.Skill.HITPOINTS, 99);
  for (const id of items) p.getInventory().adds(id, 1);
  core.World.getPlayers().add(p);
  const log = [];
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (text) => { log.push([core.World.getProcessCycle(), "message", String(text)]); return sendMessage(text); });
  const sender = p.getPacketSender();
  const sendSound = sender.sendSound.bind(sender);
  t.mock.method(sender, "sendSound", (id, ...rest) => { log.push([core.World.getProcessCycle(), "sound", id]); return sendSound(id, ...rest); });
  const mage = core.NPC.create(Mages.MAGE_NPC_ID, new core.Location(2149, 4384, 2));
  core.World.getNpcs().add(mage);
  const perform = mage.performAnimation.bind(mage);
  t.mock.method(mage, "performAnimation", (animation, ...rest) => {
    log.push([core.World.getProcessCycle(), "mage", animation.getId()]);
    return perform(animation, ...rest);
  });
  const combat = mage.getCombat();
  const swing = combat.executeAttack.bind(combat);
  t.mock.method(combat, "executeAttack", (...args) => {
    const swung = swing(...args);
    if (swung) log.push([core.World.getProcessCycle(), "swing"]);
    return swung;
  });
  t.after(() => {
    core.World.getNpcs().remove(mage);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.World.getPlayers().remove(p);
    core.TaskManager.cancelTasks(p);
  });
  return { p, mage, log };
}

function tick(f) {
  f.mage.getCombat().attack(f.p);
  core.World.process();
  f.p.process(); // the world's loop leaves out a hand-built player
  f.p.needsPlacement = false;
}

/** Ticks until the mage's first swing, then `after` more; returns the swing's cycle. */
function firstCast(f, after) {
  for (let i = 0; i < 6; i++) {
    tick(f);
    const cast = f.log.find(([, kind]) => kind === "swing");
    if (cast) {
      for (let n = 0; n < after; n++) tick(f);
      return cast[0];
    }
  }
  return assert.fail("the mage never cast");
}

test("the spell (rec 3016 2626-2627): 5442 and synth 1463, a tick later the line once, the lights unlit and synth 2412", (t) => {
  Mages.setRandom(() => 0);
  const I = core.ItemIdentifiers;
  const f = fight(t, [I.BULLSEYE_LANTERN_3, I.LIT_TORCH, I.BRUMA_TORCH]);
  const cast = firstCast(f, 10);
  const at = (kind, value) => f.log.filter((e) => e[1] === kind && e[2] === value).map(([cycle]) => cycle - cast);
  // The spell is chosen again on later swings (the bruma torch can't go out, so it stays a valid target), every 4 ticks.
  assert.equal(at("mage", Mages.SPELL.sequence)[0], 0);
  assert.equal(at("sound", 1463)[0], 0);
  assert.deepEqual(at("message", EXTINGUISHED), [1], "once, the tick after the cast");
  assert.deepEqual(at("sound", 2412), [1]);
  const inventory = f.p.getInventory();
  assert.equal(inventory.getAmount(I.BULLSEYE_LANTERN_3), 0);
  assert.equal(inventory.getAmount(I.BULLSEYE_LANTERN), 1, "the bullseye lantern goes out too (rec 101, Wiki: Scarab Mage)");
  assert.equal(inventory.getAmount(I.UNLIT_TORCH), 1);
  assert.equal(inventory.getAmount(I.BRUMA_TORCH), 1, "a bruma torch stays lit (Wiki: Scarab Mage)");
  assert.equal(f.p.getHitpoints(), 99, "the spell doesn't hit");
  assert.equal(Darkness.darkAreaAt(f.p.getLocation())?.name, "Sophanem Dungeon", "the maze is dark (Darkness)");
  assert.equal(f.p.getPacketSender().getVarbit(278), 1, "the bruma torch (brightness 2) leaves darkness_level 1");
  assert.equal(f.p.getPacketSender().getVarbit(6719), 0, "the minimap stays with a light to see by");
});

test("no light, or the roll for the ordinary cast: the mage's own cast, and no line", (t) => {
  const I = core.ItemIdentifiers;
  for (const [roll, items] of [[() => 0, []], [() => 0.99, [I.BULLSEYE_LANTERN_3]]]) {
    Mages.setRandom(roll);
    const f = fight(t, items);
    firstCast(f, 2);
    assert.deepEqual(f.log.filter(([, kind, value]) => value === Mages.SPELL.sequence || value === 1463 || value === EXTINGUISHED), []);
    assert.equal(f.p.getInventory().getAmount(I.BULLSEYE_LANTERN_3), items.length);
    core.World.getNpcs().remove(f.mage);
  }
});
