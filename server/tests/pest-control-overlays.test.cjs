// Run after `yarn build`: node --test tests/pest-control-overlays.test.cjs
// Live rev 241 World 344 RSProx captures (4f31d74a, 09750be9, 4cd67af4, da2b210f) and rev 243 cache:
// lander overlay (407), match HUD (408), shield drop timing/text/shout, and start/end dialogues & jingles.
"use strict";
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const { World } = require("../dist/game/World");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Skill } = require("../dist/game/model/Skill");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { NpcIdentifiers } = require("../dist/util/NpcIdentifiers");
const plugin = require("../plugins/minigames/PestControl.plugin");
const Rewards = require("../plugins/minigames/pestcontrol/Rewards.PestControl");

let objectHandler = null;
const areaManager = { areas: [] };
const api = {
  core: PluginManager.getCoreApi(),
  registerShopCurrency() {},
  persistAttribute() {},
  emitCustomEvent() {},
  registerDefinitionSource() {},
  registerNpcCombatMethodProvider() {},
  onServerStartup() {},
  getAreaManager: () => areaManager,
  getObjectManager: () => ObjectManager,
  getRegionManager: () => RegionManager,
  getWorld: () => World,
  onPlayerLogin() {},
  onObjectInteraction(handler) { if (typeof handler === "function") objectHandler = handler; },
  onNpcInteraction() {},
  onItemOnNpc() {},
  onInterfaceActionButton() {},
  onCustomEvent() {},
  onCanAttack() {},
  onPlayerDealtDamage() {},
  onNpcDeath() {},
  onPlayerBeforeDeath() {},
  onPlayerDeath() {},
  onShouldDropItemsOnDeath() {},
  onCanTeleport() {},
  onSpellDisabled() {},
  onItemAction() {},
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  RegionManager.loadMapFiles(2656, 2592);
  plugin.register(api);
});

function makePlayer(level = 99) {
  const player = new Player(null);
  const sent = [];
  const sender = new Proxy({}, { get: (_, name) => (...args) => { sent.push([name, ...args]); return sender; } });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => sent.push(["sendMessage", text]);
  player.getForcedLogoutTimer = () => ({ start() {} });
  player.requestLogout = () => {};
  for (const skill of Skill.values()) {
    player.getSkillManager().setMaxLevels(skill, level, false);
    player.getSkillManager().setCurrentLevel(skill, level, false);
  }
  return { player, sent };
}

function tick(match) {
  match.lastCycle = Symbol("advance match tick");
  match.processOnce();
}

test("cache check: banner seq 6874 and Squire chathead expressions resolve in the active cache", () => {
  const {
    LANDER_BANNER_ANIMATION,
    START_DIALOGUE_EXPRESSION,
    WIN_DIALOGUE_EXPRESSION,
    LOSS_DIALOGUE_EXPRESSION,
  } = plugin._test.constants;
  assert.equal(CacheDefinitions.getSeqName(LANDER_BANNER_ANIMATION), "pest_skill_banner_billowing");
  assert.equal(CacheDefinitions.getSeqName(START_DIALOGUE_EXPRESSION), "chatang4");
  assert.equal(CacheDefinitions.getSeqName(WIN_DIALOGUE_EXPRESSION), "chathap3");
  assert.equal(CacheDefinitions.getSeqName(LOSS_DIALOGUE_EXPRESSION), "chatsad2");
});

test("combat-level lander refusal opens a StatementDialogue with live's 'use this lander' wording", () => {
  const { player, sent } = makePlayer(50);
  const veteran = plugin._test.BOATS.find((entry) => entry.key === "veteran");
  const event = { player, objectId: veteran.gangplankId, handled: false };
  objectHandler(event);
  assert.equal(event.handled, true);
  assert.equal(sent.some(([name]) => name === "sendMessage"), false, "no plain chat line");
  const dialogue = player.getDialogueManager().getCurrent();
  assert.equal(dialogue?.constructor?.name, "StatementDialogue");
  assert.equal(dialogue.getText(), "You need a combat level of 100 to use this lander.");
});

test("boarding a lander sends no chat messages and writes live 407 banner anim, tier name, and Pest Points", () => {
  const { player, sent } = makePlayer(99);
  Rewards.setPoints(player, 30);
  const intermediate = plugin._test.BOATS.find((entry) => entry.key === "intermediate");
  const event = { player, objectId: intermediate.gangplankId, handled: false };
  objectHandler(event);
  try {
    assert.equal(event.handled, true);
    assert.equal(sent.some(([name]) => name === "sendMessage"), false, "live sends no boarding chat lines");
    assert.ok(sent.some(([name, uid, anim]) => name === "sendInterfaceAnimation" && uid === ((407 << 16) | 7) && anim === 6874));
    assert.ok(sent.some(([name, text, uid]) => name === "sendString" && uid === ((407 << 16) | 20) && text === "Intermediate"));
    assert.ok(sent.some(([name, text, uid]) => name === "sendString" && uid === ((407 << 16) | 5) && text === "Pest Points: 30"));
  } finally {
    player.getArea()?.leave(player, false);
  }
});

test("match start opens Squire dialogue (2949/617) and 408 shows whole minutes, bare numbers, HP colours, and 408:13-16 on portal death", () => {
  const boat = plugin._test.BOATS.find((entry) => entry.key === "intermediate");
  const { player, sent } = makePlayer(99);
  player.setLocation(boat.waitingLocation.clone());
  const match = new plugin._test.PestControlMatch(boat, [player], () => {});
  try {
    assert.equal(sent.some(([name]) => name === "sendMessage"), false, "no fabricated match-start chat message");
    const opener = player.getDialogueManager().getCurrent();
    assert.equal(opener?.constructor?.name, "NpcDialogue");
    assert.equal(opener.getNpcId(), NpcIdentifiers.SQUIRE_12);
    assert.equal(opener.expression, 617);
    assert.equal(
      opener.getText(),
      "You must defend the Void Knight while the portals are unsummoned. The ritual takes twenty minutes though, so you can help out by destroying them yourselves! Now GO GO GO!"
    );

    assert.ok(sent.some(([name, text, uid]) => name === "sendString" && uid === ((408 << 16) | 5) && text === "20 min"));
    assert.ok(sent.some(([name, text, uid]) => name === "sendString" && uid === ((408 << 16) | 6) && text === "200"));
    assert.ok(sent.some(([name, uid, col]) => name === "sendInterfaceColour" && uid === ((408 << 16) | 6) && col === 992));
    assert.ok(sent.some(([name, text, uid]) => name === "sendString" && uid === ((408 << 16) | 7) && text === "0"));
    assert.equal(
      sent.some(([name, uid]) => name === "sendInterfaceDisplayState" && uid >= ((408 << 16) | 17) && uid <= ((408 << 16) | 20)),
      false,
      "empty 408:17-20 widgets are never toggled"
    );

    // Tick 99 stays 20 min; tick 100 rolls to 19 min (4f31d74a t186->189, 09750be9 t247->250).
    sent.length = 0;
    match.elapsedTicks = 99;
    match.updatePlayerOverlay(player);
    assert.equal(sent.some(([name, , uid]) => name === "sendString" && uid === ((408 << 16) | 5)), false, "tick 99 still 20 min");
    match.elapsedTicks = 100;
    match.updatePlayerOverlay(player);
    assert.ok(sent.some(([name, text, uid]) => name === "sendString" && uid === ((408 << 16) | 5) && text === "19 min"));

    // Low Knight HP and portal HP turn red (31744) below 65 and return to green (992) at 65+.
    sent.length = 0;
    match.knight.setHitpoints(65);
    const blue = match.portals.get("blue");
    blue.npc.setHitpoints(65);
    match.updatePlayerOverlay(player);
    assert.equal(sent.some(([name, uid, col]) => name === "sendInterfaceColour" && uid === ((408 << 16) | 6) && col === 31744), false, "Knight HP 65 stays green");
    assert.equal(sent.some(([name, uid, col]) => name === "sendInterfaceColour" && uid === ((408 << 16) | 22) && col === 31744), false, "portal HP 65 stays green");

    sent.length = 0;
    match.knight.setHitpoints(64);
    blue.npc.setHitpoints(64);
    match.updatePlayerOverlay(player);
    assert.ok(sent.some(([name, uid, col]) => name === "sendInterfaceColour" && uid === ((408 << 16) | 6) && col === 31744));
    assert.ok(sent.some(([name, uid, col]) => name === "sendInterfaceColour" && uid === ((408 << 16) | 22) && col === 31744));

    sent.length = 0;
    match.knight.setHitpoints(65);
    blue.npc.setHitpoints(65);
    match.updatePlayerOverlay(player);
    assert.ok(sent.some(([name, uid, col]) => name === "sendInterfaceColour" && uid === ((408 << 16) | 6) && col === 992), "Knight heals back to green at 65");
    assert.ok(sent.some(([name, uid, col]) => name === "sendInterfaceColour" && uid === ((408 << 16) | 22) && col === 992), "portal heals back to green at 65");

    // Destroying the blue portal writes "0" to 408:22 and unhides 408:14 (pest_status_port2), never 408:18.
    sent.length = 0;
    blue.npc.setHitpoints(0);
    match.handleNpcDeath(blue.npc);
    match.updatePlayerOverlay(player);
    assert.ok(sent.some(([name, text, uid]) => name === "sendString" && uid === ((408 << 16) | 22) && text === "0"));
    assert.ok(sent.some(([name, uid, hide]) => name === "sendInterfaceDisplayState" && uid === ((408 << 16) | 14) && hide === false));
    assert.equal(
      sent.some(([name, uid]) => name === "sendInterfaceDisplayState" && uid === ((408 << 16) | 18)),
      false
    );
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});

test("first shield drops at tick 27 with plain colour-before-direction chat and a +2 tick Void Knight shout", () => {
  const boat = plugin._test.BOATS.find((entry) => entry.key === "intermediate");
  const { player, sent } = makePlayer(99);
  player.setLocation(boat.waitingLocation.clone());
  const match = new plugin._test.PestControlMatch(boat, [player], () => {});
  const shouts = [];
  const origForceChat = match.knight.forceChat.bind(match.knight);
  match.knight.forceChat = (text) => { shouts.push([match.elapsedTicks, text]); return origForceChat(text); };
  try {
    match.shieldOrder = ["blue", "red", "yellow", "purple"];
    match.elapsedTicks = 25;
    tick(match); // tick 26: still shielded
    assert.equal(match.shieldsDropped, 0, "no shield drop before tick 27");
    sent.length = 0;
    tick(match); // tick 27: blue shield drops
    assert.equal(match.shieldsDropped, 1);
    assert.deepEqual(
      sent.filter(([name]) => name === "sendMessage"),
      [["sendMessage", "The blue, eastern portal shield has dropped!"]]
    );
    assert.deepEqual(shouts, [], "shout has not fired on the drop tick");
    tick(match); // tick 28
    assert.deepEqual(shouts, [], "shout has not fired 1 tick later");
    tick(match); // tick 29 (+2 ticks)
    assert.deepEqual(shouts, [[29, "The blue, eastern portal shield is down!"]]);
  } finally {
    if (!match.ended) match.finish(false, "test over");
  }
});

test("multi-player lander launch drops the first shield at arrival + 27 ticks, shouts at +2, and drops the second at +50", () => {
  const boat = plugin._test.BOATS.find((entry) => entry.key === "novice");
  const waitingArea = areaManager.areas.find((entry) => entry.state?.boat === boat);
  const state = waitingArea.state;
  const origGetProcessCycle = World.getProcessCycle;
  const origQueue = state.queue;
  const origCountdown = state.countdown;
  const origLastCycle = state.lastCycle;
  const players = Array.from({ length: 5 }, () => makePlayer(99));
  let cycle = 45;
  let arrivalTick = null;
  const dropTicks = [];
  const shoutTicks = [];
  let match = null;
  let hookedKnight = false;
  let staleLanderOverlayAfterLaunch = false;

  World.getProcessCycle = () => cycle;
  state.queue = [];
  state.lastCycle = -1;
  try {
    for (const { player } of players) {
      player.setLocation(boat.returnLocation.clone());
      const event = { player, objectId: boat.gangplankId, handled: false };
      objectHandler(event);
      assert.equal(event.handled, true);
    }
    assert.equal(state.queue.length, 5, "all five players boarded the novice lander");
    state.countdown = 2;

    for (let tickCount = 0; tickCount < 90; tickCount++) {
      cycle++;
      for (const { sent } of players) sent.length = 0;
      for (const { player } of players) {
        player.getArea()?.process(player);
      }
      if (!match) {
        const started = players[0].player.getAttribute("pest-control:match");
        if (started) {
          match = started;
          const opened = players[0].sent.findIndex(([name, , id]) => name === "sendSubInterface" && id === 408);
          assert.ok(opened !== -1, "408 opens on the launch tick");
          arrivalTick = cycle;
          // No stale lander 407 string updates should follow 408 on the launch tick.
          const afterOpen = players[0].sent.slice(opened + 1);
          if (afterOpen.some(([name, , child]) => name === "sendString" && (child >>> 16) === 407)) {
            staleLanderOverlayAfterLaunch = true;
          }
          if (!hookedKnight) {
            hookedKnight = true;
            const origForceChat = match.knight.forceChat.bind(match.knight);
            match.knight.forceChat = (text) => { shoutTicks.push([cycle, text]); return origForceChat(text); };
          }
        }
      }
      if (players[0].sent.some(([name, text]) => name === "sendMessage" && /portal shield has dropped!$/.test(text))) {
        dropTicks.push(cycle);
      }
    }

    assert.ok(match, "the five-player lander launched a match");
    assert.equal(staleLanderOverlayAfterLaunch, false, "no stale 407 strings after 408 opens on launch tick");
    assert.ok(dropTicks.length >= 2, `expected at least 2 shield drops, got ${dropTicks.length}`);
    assert.equal(dropTicks[0] - arrivalTick, 27, "first shield drops exactly 27 ticks after arrival");
    assert.equal(shoutTicks[0][0] - dropTicks[0], 2, "Void Knight shout fires 2 ticks after first shield drop");
    assert.equal(dropTicks[1] - dropTicks[0], 50, "second shield drops 50 ticks after first shield drop");
  } finally {
    World.getProcessCycle = origGetProcessCycle;
    if (match && !match.ended) match.finish(false, "test over");
    for (const { player } of players) {
      if (player.getArea() === waitingArea) waitingArea.leave(player, false);
    }
    state.queue = origQueue;
    state.countdown = origCountdown;
    state.lastCycle = origLastCycle;
  }
});

test("rewarded win plays jingle 145 and chains the boat Squire (569) into the coloured points mesbox", () => {
  const boat = plugin._test.BOATS.find((entry) => entry.key === "intermediate");
  const { player, sent } = makePlayer(99);
  player.setLocation(boat.waitingLocation.clone());
  const match = new plugin._test.PestControlMatch(boat, [player], () => {});
  sent.length = 0;
  match.finish(true, "All four portals have been destroyed!");

  assert.ok(sent.some(([name, id]) => name === "sendJingle" && id === 145), "win jingle 145");
  assert.equal(sent.some(([name]) => name === "sendMessage"), false, "no plain chat win line");
  const first = player.getDialogueManager().getCurrent();
  assert.equal(first?.constructor?.name, "NpcDialogue");
  assert.equal(first.getNpcId(), boat.squireId);
  assert.equal(first.speakerName, "Squire");
  assert.equal(first.expression, 569);
  assert.equal(
    first.getText(),
    "Congratulations! You managed to destroy all the portals! We've awarded you 4 Void Knight Commendation points. Please also accept these coins as a reward."
  );

  player.getDialogueManager().advance();
  const second = player.getDialogueManager().getCurrent();
  assert.equal(second?.constructor?.name, "StatementDialogue");
  assert.equal(
    second.getText(),
    "<col=000080>You now have <col=800000>4<col=000080> Void Knight Commendation points! You can speak to a Void Knight to exchange your points for rewards."
  );
});

test("rewarded win mesbox displays the clamped 4,000-point cap rather than an uncapped sum", () => {
  const boat = plugin._test.BOATS.find((entry) => entry.key === "intermediate");
  const { player } = makePlayer(99);
  Rewards.setPoints(player, 3998);
  player.setLocation(boat.waitingLocation.clone());
  const match = new plugin._test.PestControlMatch(boat, [player], () => {});
  match.finish(true, "All four portals have been destroyed!");

  assert.equal(Rewards.getPoints(player), 4000, "stored points clamp at MAX_COMMENDATIONS");
  player.getDialogueManager().advance();
  const second = player.getDialogueManager().getCurrent();
  assert.equal(second?.constructor?.name, "StatementDialogue");
  assert.equal(
    second.getText(),
    "<col=000080>You now have <col=800000>4000<col=000080> Void Knight Commendation points! You can speak to a Void Knight to exchange your points for rewards."
  );
});

test("the last portal's fall plays jingle 145 that tick and again a tick later with the move", () => {
  const boat = plugin._test.BOATS.find((entry) => entry.key === "intermediate");
  const { player, sent } = makePlayer(99);
  player.setLocation(boat.waitingLocation.clone());
  const match = new plugin._test.PestControlMatch(boat, [player], () => {});
  sent.length = 0;
  for (const portal of match.portals.values()) portal.dead = true;
  const jingles = () => sent.filter(([name]) => name === "sendJingle").map(([, id]) => id);
  tick(match);
  assert.deepEqual([jingles(), match.ended], [[145], false]);
  match.knight.setHitpoints(0); // too late to turn the win round
  tick(match);
  assert.deepEqual([jingles(), match.ended], [[145, 145], true]);
  assert.ok(match.knightLowest > 0, "and does not count against the Knight's lowest hitpoints");
  assert.match(player.getDialogueManager().getCurrent().getText(), /^Congratulations!/);
});

test("inactivity win plays jingle 145 and opens the lack-of-zeal mesbox", () => {
  const boat = plugin._test.BOATS.find((entry) => entry.key === "intermediate");
  const { player, sent } = makePlayer(99);
  player.setLocation(boat.waitingLocation.clone());
  const match = new plugin._test.PestControlMatch(boat, [player], () => {});
  match.players.get(player).rewardEligible = false;
  sent.length = 0;
  match.finish(true, "All four portals have been destroyed!");

  assert.ok(sent.some(([name, id]) => name === "sendJingle" && id === 145), "win jingle 145 still plays");
  const dialogue = player.getDialogueManager().getCurrent();
  assert.equal(dialogue?.constructor?.name, "StatementDialogue");
  assert.equal(dialogue.getText(), "The knights noticed your lack of zeal in that battle and have not presented you with any points.");
});

test("defeat plays jingle 144 and opens Squire (2949/611) loss dialogue", () => {
  const boat = plugin._test.BOATS.find((entry) => entry.key === "intermediate");
  const { player, sent } = makePlayer(99);
  player.setLocation(boat.waitingLocation.clone());
  const match = new plugin._test.PestControlMatch(boat, [player], () => {});
  sent.length = 0;
  match.knight.setHitpoints(0);
  const jingles = () => sent.filter(([name]) => name === "sendJingle").map(([, id]) => id);
  tick(match);
  assert.deepEqual([jingles(), match.ended], [[144], false], "the jingle a tick before the jetty (rsprox 237/4040 t491)");
  tick(match);

  assert.deepEqual([jingles(), match.ended], [[144, 144], true], "and again on it (t492)");
  const dialogue = player.getDialogueManager().getCurrent();
  assert.equal(dialogue?.constructor?.name, "NpcDialogue");
  assert.equal(dialogue.getNpcId(), NpcIdentifiers.SQUIRE_12);
  assert.equal(dialogue.speakerName, "Squire");
  assert.equal(dialogue.expression, 611);
  assert.equal(dialogue.getText(), "The Void Knight was killed, another of our Order has fallen and that Island is lost.");
});
