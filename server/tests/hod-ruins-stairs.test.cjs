// Run after `yarn build`: node --test tests/hod-ruins-stairs.test.cjs
// The Heart of Darkness owns the Ruins of Tapoyauik entrance stairs (loc 54525, "Climb-down"):
// pre-quest the entrance is sealed (Wiki: not accessible before quest completion) with a
// message instead of a silent no-op; between the banish (stage 74) and completion (76) the
// captured re-entry line plays instead of a descent; after the quest the click is left to
// the generic climb, where the declared pair in data/climb-links.json carries the player
// into the ruins.
// The quest's journal is here too: after Fides sends the player below it has to send them to these stairs.
// The ruins' Climb-up stairs (54526) open only south, into a walled row: no floor tile routes
// to the open face, so the quest routes the Climb-up from the player's own tile instead.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Location } = require("../dist/game/model/Location");

// Capture transcripts before loading the quest: the quest grabs startTranscript from
// QuestRuntime at module load.
const runtime = require("../plugins/quests/QuestRuntime");
const transcripts = [];
runtime.startTranscript = (api, player, npcId, page, variant) => {
  transcripts.push({ npcId, variant });
  return true;
};

const RUINS_STAIRS_ID = 54525;
const RUINS_STAIRS_UP_ID = 54526;
const STAGE_KEY = "quest.the_heart_of_darkness.stage";
const S = { BELOW: 56, BANISHED: 74, COMPLETE: 76 };
const RUINS_AGAIN = "heart-of-the-ruins-attempting-to-re-enter-the-ruins";
const SEALED_MESSAGE = "You can't enter the Ruins of Tapoyauik until you complete The Heart of Darkness.";

let climbHandler;
let routeHandlers = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const core = PluginManager.getCoreApi();
  const custom = {};
  const api = new Proxy({
    core,
    persistAttribute() {},
    emitCustomEvent: (name, payload) => {
      for (const handler of custom[name] ?? []) handler(payload);
    },
    onCustomEvent: (name, handler) => {
      (custom[name] ??= []).push(handler);
    },
    onObjectRoute: (handler) => {
      routeHandlers.push(handler);
    },
  }, { get: (target, key) => (key in target ? target[key] : () => {}) });
  require("../plugins/quests/quests/TheHeartOfDarkness.Quest")(api);
  climbHandler = custom["ladders:climb"]?.[0];
  assert.equal(typeof climbHandler, "function", "the quest claims the ladders:climb event");
  assert.ok(routeHandlers.length >= 1, "the quest registers object route hooks");
});

/** Run every registered object-route hook in order, as the engine does. */
function route(event) {
  for (const handler of routeHandlers) handler(event);
  return event;
}

/** A player beside the surface stairs, at the given quest stage. */
function climber(stage) {
  const player = new Player(null);
  const messages = [];
  player.setAttribute("username", "stairs-tester");
  player.setLocation(new Location(1693, 3231, 0));
  player.setAttribute(STAGE_KEY, stage);
  player.sendMessage = (message) => {
    messages.push(message);
  };
  player.getPacketSender = () => ({
    sendMessage: () => {}, sendVarbit: () => {}, sendConfig: () => {}, setSkill: () => {}, updateHud: () => {},
  });
  return { player, messages };
}

/** Click "Climb-down" on the surface stairs as a player at `stage`. */
function climb(stage) {
  const { player, messages } = climber(stage);
  const event = { player, object: null, objectId: RUINS_STAIRS_ID, clickType: 0, handled: false };
  climbHandler(event);
  return { handled: event.handled, messages };
}

test("pre-quest the ruins entrance is sealed with a message, not a silent no-op", () => {
  const { handled, messages } = climb(0);
  assert.equal(handled, true);
  assert.deepEqual(messages, [SEALED_MESSAGE]);
});

/** The open part of each stage's journal page ends with these words (the Wiki's Transcript:The Heart of Darkness/Journal). */
const JOURNAL_ENDINGS = [
  [0, "to have completed Twilight's Promise."],
  [2, "a plan for dealing with the Twilight Emissaries. I should discuss this with Itzla."], // The Queen has yet to arrive.
  [6, "failing to stop the attack on the Teomat. I should discuss this with Itzla."],
  [8, "A Contact of his will meet me there."],
  [12, "I should wait in the room for Itzla's Contact to arrive."],
  [14, "I should meet with Itzla's Contact in the room."],
  [18, "As such, I should speak to him about joining."],
  [20, "I should let Itzla know."],
  [22, "I can find the Temple east of Quetzacalli Gorge."],
  [24, "Itzla suggested I speak to the other Recruits."],
  [26, "I should discuss this with Itzla."],
  [28, "We should head inside and speak to him."],
  [30, "we need to overcome various Trials within the Tower."],
  [34, "We successfully completed the first Trial, but three more remain."],
  [38, "We successfully completed the two Trials, but two more remain."],
  [42, "We successfully completed the three Trials, but one more remains."],
  [46, "We should speak to Forebearer Janus about this."],
  [48, "We should wear our Cultist Robes for the Ceremony."],
  [52, "I should discuss this with Itzla."],
  [54, "we should talk to Forebearer Fides in the Temple about our first duties."],
  [56, "We should head down into the Ruins when we're ready."],
  [58, "I'll need to help mine through a Blockage in the Ruins."],
  [62, "meet up with Itzla further ahead."],
  [68, "We should see where it leads."],
  [74, "I should head for the Sunrise Palace in Civitas illa Fortis to let them know what happened."],
  [76, "QUEST COMPLETE!"],
];

test("each stage's journal shows its own page of the transcript, the finished parts struck out above it", () => {
  const quest = runtime.getRegisteredQuests().find(({ key }) => key === "the_heart_of_darkness");
  const plain = (lines) => lines.join(" ").replace(/<[^>]*>/g, "");
  let struckBefore = 0;
  for (let stage = 0; stage <= 76; stage += 2) {
    const lines = quest.buildJournal(climber(stage).player, quest);
    const ending = JOURNAL_ENDINGS.findLast(([from]) => stage >= from)[1];
    const struck = lines.filter((text) => text.startsWith("<str>"));
    const open = lines.slice(struck.length);
    assert.ok(open.every((text) => !text.startsWith("<str>")), `stage ${stage}: nothing struck below the open part`);
    assert.ok(plain(open).endsWith(ending), `stage ${stage}: ${plain(open)}`);
    assert.ok(struck.length >= struckBefore, `stage ${stage}: keeps what is done`);
    struckBefore = struck.length;
  }
});

test("banished from Tapoyauik (stage 74) the stairs play the captured re-entry line and do not descend", () => {
  transcripts.length = 0;
  const { handled } = climb(S.BANISHED);
  assert.equal(handled, true, "the quest claims the click");
  assert.deepEqual(transcripts, [{ npcId: 13694, variant: RUINS_AGAIN }]);
});

test("after the quest the stairs are left to the generic climb (the declared link descends into the ruins)", () => {
  transcripts.length = 0;
  const { handled, messages } = climb(S.COMPLETE);
  assert.equal(handled, false, "the quest must not claim the post-quest click");
  assert.equal(transcripts.length, 0);
  assert.equal(messages.length, 0);
});

/** The walkable approach tiles on the z2 floor (live walk_to/plan_route/describe_tile, 2026-11-27). */
const APPROACH_TILES = [
  [1692, 9629], [1693, 9629], [1694, 9629], [1696, 9629],
  [1692, 9630], [1695, 9630], [1695, 9631],
];
const RUINS_STAIRS_ROOT = new Location(1693, 9630, 2);

test("Climb-up routes from the player's own tile on every walkable floor approach tile", () => {
  for (const [x, y] of APPROACH_TILES) {
    const player = new Player(null);
    player.setLocation(new Location(x, y, 2));
    const event = {
      player,
      object: { getLocation: () => RUINS_STAIRS_ROOT },
      objectId: RUINS_STAIRS_UP_ID,
      clickType: 1,
      sourceLocation: { x, y, z: 2 },
      destination: null,
    };
    route(event);
    assert.deepEqual(event.destination, { x, y, z: 2 }, `approach tile ${x},${y},2`);
  }
});

test("Climb-up from more than three tiles away keeps the engine's face routing", () => {
  const player = new Player(null);
  player.setLocation(new Location(1650, 9600, 2));
  const event = {
    player,
    object: { getLocation: () => RUINS_STAIRS_ROOT },
    objectId: RUINS_STAIRS_UP_ID,
    clickType: 1,
    sourceLocation: { x: 1650, y: 9600, z: 2 },
    destination: null,
  };
  route(event);
  assert.equal(event.destination, null);
});

test("the route override only touches the ruins' Climb-up stairs", () => {
  for (const objectId of [RUINS_STAIRS_ID, 2148]) {
    const player = new Player(null);
    player.setLocation(new Location(1693, 3230, 0));
    const event = {
      player,
      object: { getLocation: () => new Location(1693, 3230, 0) },
      objectId,
      clickType: 1,
      sourceLocation: { x: 1693, y: 3230, z: 0 },
      destination: null,
    };
    route(event);
    assert.equal(event.destination, null, `object ${objectId} is untouched`);
  }
});
