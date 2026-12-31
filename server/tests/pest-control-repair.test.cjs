// Run after `yarn build`: node --test tests/pest-control-repair.test.cjs
// Repairing a Pest Control barricade or gate as live does (rsprox captures 4014/4020/4023/4025,
// docs/pest-control.md): the refusal lines, pest_repair with synth 1728, one log and one stage
// per click, 5 Crafting XP and 8 activity; a destroyed gate's Open/Close says it is destroyed,
// and at damage 2 (rsprox-4025) it cannot be moved: "It's too damaged to be moved!".
// Opened and destroyed gates and destroyed barricades let the player walk through, whatever their damage.
"use strict";
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const { World } = require("../dist/game/World");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Location } = require("../dist/game/model/Location");
const { Skill } = require("../dist/game/model/Skill");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const plugin = require("../plugins/minigames/PestControl.plugin");

let objectHandler = null;
const npcHandlers = {};
const customHandlers = {};
const emitted = [];
const api = {
  core: PluginManager.getCoreApi(),
  registerShopCurrency() {},
  emitCustomEvent(name, payload) { emitted.push([name, payload]); },
  registerDefinitionSource() {},
  registerNpcCombatMethodProvider() {},
  onServerStartup() {},
  getAreaManager: () => ({ areas: [] }),
  getObjectManager: () => ObjectManager,
  getRegionManager: () => RegionManager,
  getWorld: () => World,
  onPlayerLogin() {},
  onItemAction() {},
  persistAttribute() {},
  onObjectInteraction(handler) { if (typeof handler === "function") objectHandler = handler; },
  onNpcInteraction(name, options) { npcHandlers[name] = options; },
  onItemOnNpc() {},
  onInterfaceActionButton() {},
  onCustomEvent(name, handler) { (customHandlers[name] ??= []).push(handler); },
  onCanAttack() {},
  onPlayerDealtDamage() {},
  onNpcDeath() {},
  onPlayerBeforeDeath() {},
  onPlayerDeath() {},
  onShouldDropItemsOnDeath() {},
  onCanTeleport() {},
  onSpellDisabled() {},
  emitObjectInteraction(event) {
    objectHandler?.(event);
    return event.handled === true;
  },
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  RegionManager.loadMapFiles(2656, 2592);
  plugin.register(api);
});

function realPlayer(location) {
  const player = new Player(null);
  const sent = [];
  const sender = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]); return sender; } });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => sent.push(["sendMessage", text]);
  const anims = [];
  player.performAnimation = (animation) => anims.push(animation.getId());
  player.setLocation(location.clone());
  return { player, sent, anims };
}

function startMatch() {
  const boat = plugin._test.BOATS.find((entry) => entry.key === "novice");
  const { player, sent, anims } = realPlayer(boat.waitingLocation);
  const match = new plugin._test.PestControlMatch(boat, [player], () => {});
  sent.length = 0;
  return { player, sent, anims, match };
}

function structure(match, kind) {
  return [...match.structures.values()].find((state) => state.kind === kind);
}

const messages = (sent) => sent.filter(([name]) => name === "sendMessage").map(([, text]) => text);
const sounds = (sent) => sent.filter(([name]) => name === "sendSoundEffect").map(([, id]) => id);

test("Repair without a hammer, then without logs, refuses with live's lines and changes nothing", () => {
  const { player, sent, anims, match } = startMatch();
  try {
    const barricade = structure(match, "barricade");
    barricade.damage = 1;
    match.replaceStructure(barricade);
    player.getInventory().resetItems();
    player.getInventory().adds(ItemIdentifiers.LOGS, 1);
    assert.equal(match.handleObject(player, barricade.object, 3), true);
    player.getInventory().resetItems();
    player.getInventory().adds(ItemIdentifiers.HAMMER, 1);
    assert.equal(match.handleObject(player, barricade.object, 3), true);
    assert.deepEqual(messages(sent), [
      "You'll need a hammer to make any repairs!",
      "You'll need some logs to make any repairs!",
    ]);
    assert.equal(barricade.damage, 1, "still damaged");
    assert.deepEqual(anims, [], "no repair animation");
    assert.deepEqual(sounds(sent), []);
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});

test("each Repair click takes one log, plays pest_repair and synth 1728, and lifts one stage", () => {
  const { player, sent, anims, match } = startMatch();
  try {
    const gate = structure(match, "gate");
    gate.damage = gate.maxDamage;
    match.replaceStructure(gate);
    player.getInventory().resetItems();
    player.getInventory().adds(ItemIdentifiers.HAMMER, 1);
    player.getInventory().adds(ItemIdentifiers.LOGS, 5);
    const state = match.players.get(player);
    state.activity = 20;
    const xp = player.getSkillManager().getExperience(Skill.CRAFTING);
    const destroyedId = gate.object.getId();
    assert.equal(match.handleObject(player, gate.object, 3), true);
    assert.equal(gate.damage, gate.maxDamage - 1, "one stage up");
    assert.equal(gate.object.getId(), destroyedId - 4, "destroyed -> damaged_2 (4 ids a stage)");
    assert.equal(player.getInventory().getAmount(ItemIdentifiers.LOGS), 4, "one log used");
    assert.deepEqual(anims, [3931], "pest_repair");
    assert.deepEqual(sounds(sent), [1728]);
    assert.equal(state.activity, 28, "8 activity a repair");
    assert.equal(player.getSkillManager().getExperience(Skill.CRAFTING) - xp, 5);
    assert.deepEqual(messages(sent), [], "a repair sends no chat line");
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});

test("Open or Close on a gate at damage 2 says it is too damaged to be moved (rsprox-4025)", () => {
  const { player, sent, match } = startMatch();
  try {
    const gate = structure(match, "gate");
    gate.damage = gate.maxDamage - 1;
    match.replaceStructure(gate);
    for (const open of [false, true]) {
      gate.open = open;
      sent.length = 0;
      assert.equal(match.handleObject(player, gate.object, 1), true, "handled, not left to a default door");
      assert.equal(gate.open, open, "the gate does not move either way");
      assert.deepEqual(messages(sent), ["It's too damaged to be moved!"]);
    }
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});

test("Open or Close on a destroyed gate says it has been totally destroyed", () => {
  const { player, sent, match } = startMatch();
  try {
    const gate = structure(match, "gate");
    gate.damage = gate.maxDamage;
    match.replaceStructure(gate);
    const open = gate.open;
    assert.equal(match.handleObject(player, gate.object, 1), true, "handled, not left to a default door");
    assert.equal(gate.open, open, "the gate does not move");
    assert.deepEqual(messages(sent), ["It's been totally destroyed!"]);
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});

test("opening a gate plays synth 67 and closing it plays 66 (rsprox-4025 t752/t758/t760/t764)", () => {
  const { player, sent, match } = startMatch();
  try {
    const gate = structure(match, "gate");
    gate.damage = 0;
    gate.open = false;
    match.replaceStructure(gate);
    sent.length = 0;
    assert.equal(match.handleObject(player, gate.object, 1), true);
    assert.equal(gate.open, true, "the gate opens");
    assert.deepEqual(sounds(sent), [67]);
    sent.length = 0;
    assert.equal(match.handleObject(player, gate.object, 1), true);
    assert.equal(gate.open, false, "the gate closes");
    assert.deepEqual(sounds(sent), [66]);
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});

test("clicking the healthier leaf moves only it; a damaged_2 or destroyed partner stays (rsprox-4025 ticks 752-754)", () => {
  const { player, sent, match } = startMatch();
  try {
    const first = structure(match, "gate");
    const [healthy, partner] = [...match.structures.values()]
      .filter((state) => state.kind === "gate" && state.group === first.group);
    assert.equal(partner && healthy !== partner, true, "two leaves in the group");
    for (const partnerDamage of [partner.maxDamage - 1, partner.maxDamage]) {
      healthy.damage = 1;
      healthy.open = false;
      partner.damage = partnerDamage;
      partner.open = false;
      match.replaceStructure(healthy);
      match.replaceStructure(partner);
      sent.length = 0;
      assert.equal(match.handleObject(player, healthy.object, 1), true);
      assert.equal(healthy.open, true, `healthy leaf opens (partner damage ${partnerDamage})`);
      assert.equal(partner.open, false, "the immovable partner does not move");
      assert.deepEqual(messages(sent), [], "no refusal line for clicking the healthy leaf");
      assert.equal(match.handleObject(player, healthy.object, 1), true);
      assert.equal(healthy.open, false, "healthy leaf shuts again");
      assert.equal(partner.open, false, "the immovable partner still does not move");
    }
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});

/** Walks the player from one tile to the next with the real movement queue, and back; true when both arrive. */
function walksThrough(player, from, to) {
  const step = (start, end) => {
    player.setLocation(new Location(start[0], start[1], 0));
    player.setNeedsPlacement(false); // the tick after the teleport into the match
    const queue = player.getMovementQueue();
    queue.reset();
    queue.addSteps(new Location(end[0], end[1], 0));
    queue.process();
    return player.getLocation().equals(new Location(end[0], end[1], 0));
  };
  const there = step(from, to);
  assert.equal(step(to, from), there, "the same both ways");
  return there;
}

/** The tile on the other side of the edge the map's wall stands on. */
function across([x, y], face) {
  const [dx, dy] = [[-1, 0], [0, 1], [1, 0], [0, -1]][face];
  return [x + dx, y + dy];
}

function repairOnce(match, player, state) {
  player.getInventory().resetItems();
  player.getInventory().adds(ItemIdentifiers.HAMMER, 1);
  player.getInventory().adds(ItemIdentifiers.LOGS, 1);
  assert.equal(match.handleObject(player, state.object, 3), true);
}

for (const side of ["west", "south", "east"]) {
  test(`the ${side} gate blocks while shut and lets the player through while open, damaged, repaired or destroyed`, () => {
    const { player, match } = startMatch();
    try {
      const gate = [...match.structures.values()].filter((state) => state.kind === "gate" && state.group === side);
      assert.equal(gate.length, 2);
      const click = () => match.handleObject(player, gate[0].object, 1);
      const damage = (amount) => { for (const leaf of gate) { leaf.damage = amount; match.replaceStructure(leaf); } };
      const free = (expected, when) => {
        for (const leaf of gate) {
          const at = [leaf.baseLocation.getX(), leaf.baseLocation.getY()];
          assert.equal(walksThrough(player, at, across(at, leaf.baseFace)), expected, when);
        }
      };
      free(false, "shut");
      click();
      free(true, "open");
      click();
      damage(1);
      free(false, "shut at damage 1");
      click();
      free(true, "open at damage 1");
      click();
      free(false, "shut again at damage 1");
      damage(2);
      free(false, "shut at damage 2");
      click();
      free(false, "still shut at damage 2: too damaged to be moved");
      damage(3);
      free(true, "destroyed");
      for (const leaf of gate) repairOnce(match, player, leaf);
      free(false, "shut at damage 2, repaired from destroyed");
      click();
      free(false, "still shut at damage 2: too damaged to be moved");
      for (const leaf of gate) repairOnce(match, player, leaf);
      click();
      free(true, "open, repaired to damage 1");
      click();
      for (const leaf of gate) repairOnce(match, player, leaf);
      assert.equal(gate[0].object.getId(), gate[0].fullId);
      free(false, "shut, fully repaired");
      click();
      free(true, "open, fully repaired");
    } finally {
      if (!match.ended) match.finish(false, "test over");
    }
  });
}

test("a barricade blocks until it is destroyed, and again once repaired", () => {
  const { player, match } = startMatch();
  try {
    const barricade = [...match.structures.values()].find((state) => state.kind === "barricade" && state.baseType === 0);
    const at = [barricade.baseLocation.getX(), barricade.baseLocation.getY()];
    const free = () => walksThrough(player, at, across(at, barricade.baseFace));
    const damage = (amount) => { barricade.damage = amount; match.replaceStructure(barricade); };
    assert.equal(free(), false, "whole");
    for (let round = 0; round < 2; round++) {
      damage(1);
      assert.equal(free(), false, "damaged");
      damage(2);
      assert.equal(free(), true, "destroyed");
      repairOnce(match, player, barricade);
      assert.equal(free(), false, "repaired once");
      repairOnce(match, player, barricade);
      assert.equal(barricade.object.getId(), barricade.fullId);
      assert.equal(free(), false, "fully repaired");
    }
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});
