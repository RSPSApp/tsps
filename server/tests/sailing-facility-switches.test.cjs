// Run after `yarn build`: node --test tests/sailing-facility-switches.test.cjs
// One facility at a time: a net, a cannon, a salvaging hook, cutting at a chum station, sorting at a salvaging station and
// a rod end each other, whichever comes first (docs/deep-sea-trawling.md). The clicks reach the facilities without a step, so
// that the switch alone ends what came before.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const {
  start, sailor, atShoal, boardGuest, clickLoc, useOnLoc, withRandom, BoatManager, PluginManager, assign, crewmates,
} = require("./helpers/trawling.cjs");
const { Item } = require("../dist/game/model/Item");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { isWorking } = require("../plugins/skills/sailing/trawling/Operate.Trawling");
const facilities = require("../plugins/skills/sailing/BoatFacilities.Sailing");
const { mannedBy, _test: { gunners } } = require("../plugins/skills/sailing/seacombat/Cannon.SeaCombat");
const hazards = require("../plugins/skills/sailing/Hazards.Sailing");
const helm = require("../plugins/skills/sailing/Helm.Sailing");
const salvaging = require("../plugins/skills/sailing/Salvaging.Sailing");
const shipwrecks = require("../plugins/skills/sailing/Shipwrecks.Salvaging");
const { content } = require("../plugins/skills/sailing/SailingContent.Sailing");

const RAW_KRILL = 32309;
const FISHING_ROD = 307;
const FISH_OFFCUTS = 11334;
const SMALL_SALVAGE = 32847;
const STINGRAY = 15218;
const GOBLIN = 3029;
const FACILITIES = [["Cotton trawling net", 1], ["Bronze salvaging hook", 3], ["Bronze cannon", 1], ["Chum station", 1], ["Salvaging station", 3]];
/** What a worked facility or a line plays again and again. */
const PLAYED = new Map([[13577, "hook"], [13584, "hook"], [13137, "cut"], [13599, "sort"], [623, "rod"]]);

before(() => {
  start();
  // Every hook has a wreck beside it that never sinks.
  const wreck = { type: Object.keys(content().salvage.wrecks)[0], generation: 1, x: 0, y: 0, z: 0, raised: true };
  Object.assign(shipwrecks, { raisedWreckNear: () => wreck, distanceTo: () => 1, startDespawn() {} });
  hazards.unsafeToSalvage = () => false;
  const api = { ...PluginManager.createApi("Sailing"), onServerStartup() {}, setDeckReach() {} };
  salvaging.register(api);
  helm.register(api);
  new NpcDefinitionLoader().load();
});

const atSea = () => atShoal("Sunset Bay", { facilities: FACILITIES, crew: [1, 2], phase: 1100 });
const guestOn = (at) => boardGuest(at, sailor({ name: "guest" }));

/** What a player on the boat can take in hand, and what comes of it. */
function hands(at, player) {
  const [net, hook, cannon, chum, station] = at.hotspots;
  player.levels.Ranged = 99;
  const loc = (hotspot) => BoatManager.getSpec(at.boat).locs.find((one) => one.hotspot === hotspot);
  const shoalLoc = { ...BoatManager.getSpec(at.shoal.boat).locs[0], id: at.shoal.kind.loc };
  const takes = {
    net: () => at.click(player, net, "Operate"),
    hook: () => clickLoc(player, at.boat, loc(hook), 1),
    cannon: () => clickLoc(player, at.boat, loc(cannon), 1),
    cut: () => useOnLoc(player, at.boat, loc(chum), RAW_KRILL),
    sort: () => clickLoc(player, at.boat, loc(station), 1),
    rod: () => clickLoc(player, at.shoal.boat, shoalLoc, 5),
    helm: () => clickLoc(player, at.boat, BoatManager.getSpec(at.boat).locs.find((one) => one.helm), 1),
  };
  /** Takes it with everything any of them needs carried, and runs on until it is under way. */
  const take = (what) => {
    player.getInventory().resetItems();
    for (const [id, amount] of [[FISHING_ROD, 1], [FISH_OFFCUTS, 20], [RAW_KRILL, 20], [SMALL_SALVAGE, 4]]) {
      player.getInventory().addItem(new Item(id, amount));
    }
    takes[what]();
    withRandom([0.999], () => at.tick(3));
  };
  /** All that goes on for the player over the next ticks. */
  const under = () => {
    player.animations.length = 0;
    withRandom([0.999], () => at.tick(5));
    return [isWorking(player) && "net", mannedBy(player) && "cannon", ...new Set(player.animations.map((id) => PLAYED.get(id)))].filter(Boolean);
  };
  /** The side panel: the hotspots it has the player at, the facility's number and what they are locked into. */
  const panel = () => [[...Array(11).keys()].filter((n) => player.varbits.get(19193 + n)), player.varbits.get(19103) ?? 0, player.varbits.get(19105) ?? 0];
  const none = [[], 0, 0];
  const shown = { net: [[net], net + 1, 0], hook: [[hook], 0, 0], cannon: [[cannon], cannon + 1, 4], cut: none, sort: none, rod: none };
  /** A step away, which ends them all, and back. */
  const off = () => {
    const stance = player.getLocation();
    player.setLocation(stance.transform(1, 0));
    withRandom([0.999], () => at.tick(1));
    player.setLocation(stance);
  };
  const chumSpread = () => clickLoc(player, at.boat, loc(chum), 1);
  return { ...at, at, player, take, off, under, panel, shown, chumSpread, hook, chum };
}

function aboard(guest) {
  const at = atSea();
  return hands(at, guest ? guestOn(at) : at.captain);
}

const WORK = ["net", "hook", "cannon", "cut", "sort", "rod"];
/** Only a boat's captain mans its cannons. */
const GUESTS_WORK = WORK.filter((what) => what !== "cannon");

for (const guest of [false, true]) {
  const who = guest ? "a guest" : "the captain";
  const all = guest ? GUESTS_WORK : WORK;
  for (const first of all) {
    test(`${who} at one thing (${first}) and then another`, () => {
      const f = aboard(guest);
      try {
        for (const second of all.filter((what) => what !== first)) {
          f.off();
          f.take(first);
          assert.deepEqual([f.under(), f.panel()], [[first], f.shown[first]], first);
          f.take(second);
          // No line is cast from a facility; sorting and cutting only take the hands.
          const kept = second === "rod" && ["net", "hook", "cannon"].includes(first) ? first : second;
          assert.deepEqual([f.under(), f.panel()], [[kept], f.shown[kept]], `${first}, then ${second}`);
        }
        f.off();
        f.take(first);
        f.chumSpread();
        withRandom([0.999], () => f.at.tick(2));
        assert.deepEqual([f.under(), f.panel()], first === "cut" ? [["cut"], f.shown.cut] : [[], f.shown.cut], `${first}, then baiting`);
        // The shoal is baited now, so another bait is refused.
        f.take(first);
        f.chumSpread();
        assert.equal(f.player.chat.at(-1), "You have already baited that shoal.");
        withRandom([0.999], () => f.at.tick(2));
        assert.deepEqual([f.under(), f.panel()], [[first], f.shown[first]], `${first}, then a refused bait`);
      } finally {
        f.leave();
      }
    });
  }

  test(`${who} is at a hook from the cast on, for a rod too`, () => {
    const f = aboard(guest);
    try {
      f.take("rod");
      f.take("hook");
      const { chat } = f.player;
      withRandom([0.999], () => f.at.tick(4));
      clickLoc(f.player, f.boat, BoatManager.getSpec(f.boat).locs.find((one) => one.hotspot === f.hook), 1);
      clickLoc(f.player, f.shoal.boat, { ...BoatManager.getSpec(f.shoal.boat).locs[0], id: f.shoal.kind.loc }, 5);
      assert.equal(chat.at(-1), "You can't rod fish from a shoal while locked into a facility.");
    } finally {
      f.leave();
    }
  });

  test(`${who} sends the crewmate off a hook, and cuts beside the one at the chum station`, () => {
    const f = aboard(guest);
    try {
      f.at.assign(0, f.hook);
      f.at.assign(1, f.chum);
      const positions = () => crewmates.crewAboard(f.boat).map(({ position }) => position);
      const at = (hotspot) => crewmates.POSITION.HOTSPOT0 + hotspot;
      f.take("cut");
      assert.deepEqual(positions(), [at(f.hook), at(f.chum)]);
      f.take("hook");
      assert.deepEqual(positions(), [crewmates.POSITION.IDLE, at(f.chum)]);
    } finally {
      f.leave();
    }
  });
}

for (const guest of [false, true]) {
  test(`${guest ? "a guest" : "the captain"}'s teleport takes what is in their hands as it starts`, () => {
    const f = aboard(guest);
    try {
      for (const what of guest ? GUESTS_WORK : WORK) {
        f.off();
        f.take(what);
        assert.deepEqual(f.under(), [what]);
        // Eating and other inventory actions leave a facility's work alone.
        if (what !== "rod") {
          PluginManager.emitCustomEvent("player:interaction-cleared", { player: f.player, reason: "item" });
          assert.deepEqual(f.under(), [what], `${what} beside an inventory action`);
        }
        // As TeleportHandler.endActions sends it.
        PluginManager.emitCustomEvent("player:interaction-cleared", { player: f.player, reason: "teleport" });
        assert.deepEqual([f.under(), f.panel()], [[], f.shown.cut], what);
      }
    } finally {
      f.leave();
    }
  });
}

/** An NPC this many tiles off the side the boat's cannon faces, and what comes of the player attacking it. */
function attacks(f, id, distance) {
  const { player, boat } = f;
  boat.angle = 0;
  assert.equal(facilities.hotspotsOf(f.at.owned.type)[f.at.hotspots[2]].side, 1, "west, as the boat lies");
  const npc = new NPC(id, BoatManager.rootLocation(player));
  npc.setLocation(npc.getLocation().transform(1 - npc.getSize() - distance, 0));
  const retaliating = { is: false };
  player.getCombat = () => ({ isAutoRetaliating: () => retaliating.is });
  const click = () => {
    const event = { player, npc, npcId: id, clickType: 2, handled: false };
    PluginManager.emitNpcAttackOption(event);
    return event.handled;
  };
  const decide = (type, retaliation = false) => {
    retaliating.is = retaliation;
    return PluginManager.emitCanAttackDecision(player, npc, { type: () => type });
  };
  return { npc, click, decide };
}

for (const guest of [false, true]) {
  // rsprox 948 tick 1800, 1004 tick 5593 and eleven others, all at the helm; a net and a hook are inferred from the line.
  test(`${guest ? "a guest" : "the captain"} at a facility attacks nothing and stays at it; a cannon and the hands' work are none`, () => {
    const f = aboard(guest);
    const { player, boat } = f;
    const BUSY = "You cannot do that while operating a boat facility.";
    const FAR = "I can't reach that!";
    // The real Mobile's facing, which Combat lets go of with whatever a click replaces.
    for (const key of ["setPositionToFace", "setMobileInteraction"]) delete player[key];
    const queue = { ...player.getMovementQueue(), walkToReset: () => player.setPositionToFace(null) };
    Object.assign(player, { interactionGeneration: 0, getUpdateFlag: () => ({ flag() {} }), getMovementQueue: () => queue });
    const faces = () => player.getInteractingMobile() ?? [player.getPositionToFace().getX() - boat.deckBaseX, player.getPositionToFace().getY() - boat.deckBaseY];
    const at = () => [f.under(), f.panel(), boat.helmPlayerId === player.getIndex(), boat.moveMode];
    try {
      for (const what of ["net", "hook", ...(guest ? [] : ["helm"])]) {
        f.off();
        f.take(what);
        const [faced, before] = [faces(), at()];
        assert.deepEqual([before[0], before[2]], [what === "helm" ? [] : [what], what === "helm"], what);
        // Sea creatures and what stands ashore alike, up to ten tiles off.
        for (const [id, distance, line] of [[STINGRAY, 5, BUSY], [GOBLIN, 5, BUSY], [STINGRAY, 10, BUSY], [STINGRAY, 11, FAR], [GOBLIN, 20, FAR]]) {
          const name = `${what}: ${id} at ${distance}`;
          const { npc, click, decide } = attacks(f, id, distance);
          player.chat.length = 0;
          assert.equal(click(), true, name);
          assert.deepEqual([player.chat, faces()], [[line], npc], name);
          withRandom([0.999], () => f.at.tick(1));
          assert.deepEqual(faces(), faced, `${name}, a tick later`);
          assert.deepEqual(at(), before, name);
          // A spell, or a fight still under way: Combat says the line. An auto-retaliation says nothing.
          for (const type of [CombatType.RANGED, CombatType.MAGIC, CombatType.MELEE]) {
            assert.deepEqual([decide(type).allow, decide(type).message], [false, line], name);
            assert.deepEqual([decide(type, true).allow, decide(type, true).message], [false, undefined], name);
          }
          assert.deepEqual(player.chat, [line], name);
        }
        // As Combat takes them up, before canAttack is asked.
        PluginManager.emitCustomEvent("player:interaction-cleared", { player, reason: "attack" });
        player.setPositionToFace(null);
        withRandom([0.999], () => f.at.tick(1));
        assert.deepEqual(faces(), faced, `${what}: a tick after a refused spell`);
        if (what === "helm") f.take("helm");
      }
      for (const what of [...(guest ? [] : ["cannon"]), "cut", "sort", "rod", undefined]) {
        f.off();
        if (what) f.take(what);
        const { npc, click, decide } = attacks(f, STINGRAY, 5);
        const boats = decide(CombatType.RANGED).allow;
        assert.equal(boats, guest ? null : true, `${what}: a creature fights back against its captain's boat alone`);
        player.chat.length = 0;
        const handled = click();
        assert.equal(player.chat.includes(BUSY), false, what);
        if (what !== "cannon") assert.equal(handled, false, `${what}: Combat has it`);
        else assert.ok(handled && mannedBy(player).target === npc);
      }
    } finally {
      f.leave();
    }
  });
}

test("the captain's Attack from the helm is refused and still gives a crewmate's cannon its target (rsprox 3461 tick 11795)", () => {
  const f = aboard(false);
  const cannon = f.at.hotspots[2];
  const said = [];
  f.player.forceChat = (line) => said.push(line);
  try {
    f.at.assign(0, cannon);
    f.take("helm");
    const gunner = [...gunners.values()].find((one) => one.boat === f.boat);
    assert.ok(gunner?.crew);
    const { npc, click } = attacks(f, STINGRAY, 5);
    assert.equal(click(), true);
    assert.equal(f.player.chat.at(-1), "You cannot do that while operating a boat facility.");
    assert.equal(said.at(-1), "Fire!");
    assert.ok(gunner.target === npc);
  } finally {
    f.leave();
  }
});

test("what one player takes leaves the other's hands alone, at the same facility too", () => {
  const at = atSea();
  const captain = hands(at, at.captain);
  const guest = hands(at, guestOn(at));
  try {
    for (const [one, other, all, others] of [[captain, guest, WORK, GUESTS_WORK], [guest, captain, GUESTS_WORK, WORK]]) {
      for (const first of all) {
        for (const second of others) {
          one.off();
          other.off();
          one.take(first);
          other.take(second);
          const names = `${first}, and the other player ${second}`;
          assert.deepEqual([one.under(), one.panel()], [[first], one.shown[first]], names);
          assert.deepEqual([other.under(), other.panel()], [[second], other.shown[second]], names);
        }
      }
    }
  } finally {
    at.leave();
  }
});

test("taking the helm from a crewmate ends all of them", () => {
  const f = aboard(false);
  try {
    for (const what of WORK) {
      f.take(what);
      PluginManager.emitCustomEvent("sailing:helm-taken", { player: f.player, boat: f.boat });
      assert.deepEqual([f.under(), f.panel()], [[], f.shown.cut], what);
    }
  } finally {
    f.leave();
  }
});
