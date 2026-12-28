// Run after `yarn build`: node --test tests/twilights-promise-chat-heads.test.cjs
//
// The chat heads of Twilight's Promise, as the public recordings in docs/quests/twilights-promise/README.md show them.
// Every talk on the way through the quest is driven with real packets, every plugin and the real transcripts, and each line
// the client is sent is checked against the head written out here; a recorded line that no talk sends any more fails too.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");
const { encodeWidgetSetAnimation } = require("../dist/net/protocol/ClientProtocol");
const CHATHEADS = require("../plugins/quests/data/twilights-promise-chatheads.json");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const CREST = 28973, LETTER = 28974, FEED = 28975, AMULET = 28976;
const AZALI_FOLLOWER = 13393;
const SPEAKERS = Object.keys(CHATHEADS).filter((key) => !["$comment", "talks"].includes(key));
const recruits = (value) => ({ "quest.twilights_promise.recruits": value });
let core;

/** [talk, stage, npc root, its tile, the player's tile, what else the talk needs]. */
const TALKS = [
  ["the start", 0, 13374, [1687, 3141, 0], [1687, 3140, 0], { picks: ["Yes."] }],
  ["Metzli at the temple", 4, 13376, [1698, 3088, 0], [1698, 3087, 0], { picks: ["I'm meant to be meeting Prince Itzla here.", "I'd better head down there."] }],
  ["Metzli on the Sect of Ranul", 4, 13376, [1698, 3088, 0], [1698, 3087, 0], { picks: ["I'm meant to be meeting Prince Itzla here.", "Could you tell me more about the Sect of Ranul?"] }],
  ["Metzli again", 8, 13376, [1698, 3088, 0], [1698, 3087, 0], {}],
  ["Azali, back at the pub", 14, 13392, [1721, 3075, 0], [1721, 3074, 0], { items: [CREST], attributes: recruits(1 << 4) }],
  ["the crypt", 8, 13378, [1683, 9515, 0], [1683, 9514, 0], {}],
  ["the crest", 12, 13375, [1684, 3156, 0], [1684, 3157, 0], {}],
  ["Arrun and Claudia", 14, 13384, [1682, 3104, 0], [1682, 3105, 0], { items: [CREST] }],
  ["the amulet", 14, 13384, [1682, 3104, 0], [1682, 3105, 0], { items: [CREST, AMULET], attributes: recruits(2) }],
  ["Nel", 14, 13388, [1746, 3119, 0], [1747, 3119, 0], { items: [CREST] }],
  ["Nel's crate", 14, 13388, [1746, 3119, 0], [1747, 3119, 0], { items: [CREST], attributes: recruits(2 << 2) }],
  ["Azali sober", 14, 13394, [1756, 3069, 0], [1756, 3070, 0], { items: [CREST], attributes: recruits(2 << 4) }],
  ["Mezan", 14, 13396, [1804, 9521, 0], [1803, 9521, 0], { items: [CREST], picks: ["I'm ready. Let's do this."] }],
  ["Mezan beaten", 14, 13396, [1804, 9521, 0], [1803, 9521, 0], { items: [CREST], attributes: recruits(2 << 6) }],
  ["the knights are coming", 22, 13375, [1684, 3156, 0], [1684, 3157, 0], { items: [CREST] }],
  ["the judgement", 28, 13375, [1684, 3156, 0], [1684, 3157, 0], { items: [LETTER] }],
  ["Regulus", 34, 12885, [1700, 3143, 0], [1700, 3142, 0], { picks: ["I was told to ask you about getting to the Teomat."] }],
  ["Regulus, back to Varrock", 34, 12885, [1700, 3143, 0], [1700, 3142, 0], { picks: ["Yes please."] }],
  ["Renu", 36, 13355, [1696, 3141, 0], [1697, 3140, 0], { items: [FEED] }],
  ["Itzla at the Teomat", 38, 13379, [1454, 3173, 0], [1453, 3173, 0], {}],
  ["Metzli at the Teomat", 42, 13377, [1449, 3194, 0], [1449, 3193, 0], {}],
  ["Metzli at the Teomat, after The Garden of Death", 42, 13377, [1449, 3194, 0], [1449, 3193, 0], { done: ["the_garden_of_death"] }],
  ["the aftermath", 46, 13379, [1454, 3173, 0], [1453, 3173, 0], {}],
];

/**
 * The head of every spoken line of each talk, in order, as the client should be sent them: the recorded animations, and
 * 589, the default, where a line is in no recording read. Written out here, not taken from the plugin's own data.
 */
const EXPECTED = {
   "the start": [554, 588, 588, 589, 588, 614, 588, 614, 588, 614, 589, 575, 588, 575, 588],
   "Metzli at the temple": [589, 576, 590, 576, 590, 576, 590, 575, 589, 575, 589, 554, 591, 554, 588],
   "Metzli on the Sect of Ranul": [589, 576, 590, 576, 590, 576, 590, 575, 589, 575, 589, 554, 591, 554, 589, 589, 589, 589],
   "Metzli again": [588],
   "Azali, back at the pub": [588, 600],
   "the crypt": [569, 554, 570, 591, 568, 569, 576, 567, 575, 567, 589, 568, 588, 569, 568, 577, 570, 576, 588, 569, 575, 589, 577, 569, 590, 589, 589, 570, 568, 569, 567, 569, 567, 568, 588],
   "the crest": [588, 588, 555, 575, 567, 588, 615, 590, 616, 589, 589, 614, 591, 591, 554, 590, 589],
   "Arrun and Claudia": [567, 575, 568, 575, 567, 577, 554, 591, 589, 554, 589, 576],
   "the amulet": [554, 568, 588, 554, 589, 588],
   "Nel": [569, 576, 576, 555, 590, 589, 590, 567, 590, 590, 568],
   "Nel's crate": [554, 568, 568, 567],
   "Azali sober": [575, 567, 575, 568, 588],
   "Mezan": [567, 575, 589, 576, 588, 576, 588, 590, 589, 575, 589, 589, 588, 567],
   "Mezan beaten": [568, 567, 567, 567],
   "the knights are coming": [554, 588, 589, 575, 591, 588, 588],
   "the judgement": [554, 589, 554, 590, 589, 614, 615, 571, 616, 571, 615, 571, 614, 588, 614, 578, 615, 588, 614, 590, 614, 589, 590, 590, 589, 588],
   "Regulus": [567, 588, 569, 567, 569, 570, 570, 569],
   "Regulus, back to Varrock": [567, 567, 567],
   "Renu": [567, 567],
   "Itzla at the Teomat": [567, 588, 567, 589, 572, 576, 567, 576, 570, 576, 569, 577, 576, 577, 589, 554, 590, 570, 577, 576, 577, 570, 568, 576, 555, 554, 569, 568, 554, 615, 568, 614, 569, 555, 589, 590, 589, 588],
   "Metzli at the Teomat": [589, 588, 591, 589, 590, 589, 589, 590, 588, 590, 590, 575, 591, 591, 590, 555, 589, 578, 590, 554, 591, 554, 588, 588, 572],
   "Metzli at the Teomat, after The Garden of Death": [589, 588, 591, 589, 590, 589, 589, 590, 588, 590, 588, 590, 575, 591, 591, 590, 555, 589, 578, 590, 554, 591, 554, 588, 588, 572],
   "the aftermath": [571, 611, 571, 611, 588, 610, 588, 554, 591, 588, 589],
   "the pub": [567, 600, 575, 600, 575, 600, 576, 600, 567, 575, 554, 576, 554, 576, 589, 600],
   "the follower": [567, 600],
   "the ending": [588, 554, 591, 588, 589],
   "the offer": [588, 554, 591, 570, 554, 590, 589, 589],
 };

before(async () => {
  h.key = "twilights_promise";
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // a star lands during a run this long
  await h.setup([...TALKS.map(([, , , , at]) => at), [1722, 3074], [1824, 3102], [1441, 3179]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

function actor(t, { stage, items = [], at, attributes, done = [] }) {
  const f = h.actor(t, { stage, items, at, attributes, done: ["children_of_the_sun", ...done] });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  // The heads as the client is sent them: a WIDGET_SET_ANIMATION packet ends in the component and the animation.
  f.heads = {};
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => {
    const bytes = Buffer.from(packet);
    if (bytes.length > 6) {
      const uid = bytes.readInt32BE(bytes.length - 6), animation = bytes.readInt16BE(bytes.length - 2);
      if (bytes.equals(Buffer.from(encodeWidgetSetAnimation(uid, animation)))) f.heads[uid] = animation;
    }
    return send(packet);
  };
  h.ticks(f, 2);
  return f;
}

/** Reads the open talk to its end, or to a menu without a pick; every spoken line as [head, speaker, transcript text]. */
async function read(f, picks = []) {
  const lines = [];
  for (let idle = 0, i = 0; i < 250 && idle < 14; i++) {
    const line = h.shown(f);
    if (!line?.text) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    const who = line.who === "PLAYER" ? "player" : line.who;
    if (SPEAKERS.includes(who)) {
      lines.push([f.heads[who === "player" ? PLAYER_HEAD : NPC_HEAD], who, line.text.replaceAll(f.player.getUsername(), "[player name]")]);
    }
    f.heads = {}; // the next line must be sent a head of its own
    await h.continueLine(f);
  }
  return lines;
}

/** Checks the heads of a talk's lines against the expected ones and returns the lines. */
function check(name, lines) {
  assert.deepEqual(lines.map(([head, , text]) => `${head} ${text}`), lines.map(([, , text], i) => `${EXPECTED[name][i]} ${text}`), name);
  assert.equal(lines.length, EXPECTED[name].length, `${name}: every line`);
  return lines.map(([, who, text]) => `${who}|${text}`);
}

const heard = new Set();
for (const [name, stage, root, tile, at, { items, attributes, picks = [], done } = {}] of TALKS) {
  test(name, async (t) => {
    const f = actor(t, { stage, items, at, attributes, done });
    if (name === "Renu") h.PM.emitCustomEvent("quetzal:introduce", { player: f.player }); // as Regulus does with her feed
    await h.talk(f, h.spawn(f, root, tile));
    for (const line of check(name, await read(f, [...picks]))) heard.add(line);
  });
}

test("Azali at the pub, and on the way to the fountain", async (t) => {
  const f = actor(t, { stage: 14, items: [CREST], at: [1721, 3074, 0] });
  await h.talk(f, h.spawn(f, 13392, [1721, 3075, 0]));
  for (const line of check("the pub", await read(f))) heard.add(line);
  const queue = core.World.getAddNPCQueue(); // what World.process does with a queued spawn
  const follower = [...core.World.getNpcs(), ...queue].find((npc) => npc?.getId() === AZALI_FOLLOWER && npc.getOwner() === f.player);
  assert.ok(follower, "Azali follows");
  // rsprox 243/922384 t1116 and t1183: both follower varps set as he sets off, both -1 as he stops.
  const varps = () => [447, 448].map((id) => f.calls.filter(({ name, args }) => name === "sendConfig" && args[0] === id).at(-1)?.args[1]);
  assert.equal(varps()[0] >>> 16, AZALI_FOLLOWER);
  assert.equal(varps()[1], 28977);
  if (queue.includes(follower)) { queue.splice(queue.indexOf(follower), 1); core.World.getNpcs().add(follower); }
  f.npcs.push(follower);
  await h.talk(f, follower);
  for (const line of check("the follower", await read(f))) heard.add(line);
});

test("the ending below The Heart of Darkness's requirements", async (t) => {
  const f = actor(t, { stage: 48, at: [1453, 3173, 0] });
  await h.talk(f, h.spawn(f, 13379, [1454, 3173, 0]));
  for (const line of check("the ending", await read(f))) heard.add(line);
});

test("the ending that meets The Heart of Darkness's requirements, and the offer after the scroll", async (t) => {
  const f = actor(t, { stage: 48, at: [1453, 3173, 0] });
  for (const skill of [core.Skill.MINING, core.Skill.THIEVING, core.Skill.SLAYER, core.Skill.AGILITY]) {
    f.player.getSkillManager().setMaxLevels(skill, 70);
    f.player.getSkillManager().setCurrentLevel(skill, 70, false);
  }
  await h.talk(f, h.spawn(f, 13379, [1454, 3173, 0]));
  for (const line of check("the offer", await read(f, ["No."]))) heard.add(line);
});

test("every recorded line is one these talks send", () => {
  const recorded = SPEAKERS.flatMap((who) => Object.keys(CHATHEADS[who]).map((text) => `${who}|${text}`));
  assert.deepEqual(recorded.filter((line) => !heard.has(line)), []);
});

test("a shared line keeps its own head on other pages", (t) => {
  const { player } = actor(t, { stage: 0, at: [1687, 3140, 0] });
  const head = (page) => {
    const request = { player, npc: null, startedOn: player.getLocation().clone(), npcId: 12902, step: { player: "Hello there." }, text: "Hello there.",
      pages: [{ page, variants: ["any"] }], playing: { page, variant: "any" }, skip: false };
    h.PM.emitCustomEvent("npc-dialogue:line", request);
    return request.expression;
  };
  assert.equal(head("Twilight's Promise"), 567);
  assert.notEqual(head("Knight of Varlamore"), 567);
});
