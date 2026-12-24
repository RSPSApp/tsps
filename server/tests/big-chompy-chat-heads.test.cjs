// Run after `yarn build`: node --test tests/big-chompy-chat-heads.test.cjs
//
// The chat heads of Big Chompy Bird Hunting, as its public recordings (docs/quests/big-chompy-bird-hunting/README.md)
// show them. Each talk is driven with real packets, every plugin and the real transcripts; every line the client is sent is
// checked against the recorded head, and a recorded line that no talk sends any more fails too.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const CHATHEADS = require("../plugins/quests/data/big-chompy-bird-hunting-chatheads.json");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const RANTZ = 1470, RANTZ_AT = [2630, 2980, 0], BY_RANTZ = [2630, 2981, 0];
const KID_AT = [2643, 9389, 0], BY_KID = [2644, 9389, 0];
const QUESTIONS = ["How do we make the chompys come?", "What are 'fatsy toadies'?", "Where do we put the fatsy toadies?",
  "What do you mean 'sneaky..sneaky, stick da chompy?'", "Ok, thanks."];
let core, I, N;

before(async () => {
  h.key = "big_chompy_bird_hunting";
  await h.setup([[2630, 2980], [2645, 9390]], { definitions: true });
  ({ core } = h);
  I = core.ItemIdentifiers;
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

function actor(t, { stage, items = [], at = BY_RANTZ, seasonings = {} }) {
  const attributes = Object.fromEntries(Object.entries(seasonings).map(([who, id]) => [`big-chompy-bird-hunting:${who}-ingredient`, id]));
  const f = h.actor(t, { stage, at, attributes, done: [] });
  for (const [id, count] of items) f.player.getInventory().add(new core.Item(id, count), false);
  f.heads = {};
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return f;
}

/** Reads the open talk to its end, or to a menu without a pick; every spoken line as [head, speaker, words]. */
async function read(f, picks = []) {
  const lines = [];
  for (let idle = 0, i = 0; i < 160 && idle < 4; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    if (["PLAYER", "Rantz", "Fycie", "Bugs"].includes(line.who)) {
      const who = line.who === "PLAYER" ? "player" : line.who;
      lines.push([f.heads[who === "player" ? PLAYER_HEAD : NPC_HEAD], who, line.text.replace(/<[^>]+>/g, "").replace(/\s+/g, " ")]);
    }
    await h.continueLine(f);
  }
  return lines;
}

function check(lines, name) {
  assert.ok(lines.length, name);
  for (const [head, who, text] of lines) {
    const recorded = CHATHEADS[who]?.[text];
    assert.notEqual(recorded, undefined, `${name}: no recording shows ${who}: ${text}`);
    assert.equal(head, recorded, `${name}, ${who}: ${text}`);
  }
  return lines.map(([, who, text]) => `${who}|${text}`);
}

async function talk(t, options, id = RANTZ, picks = []) {
  const f = actor(t, id === RANTZ ? options : { ...options, at: BY_KID });
  await h.talk(f, h.spawn(f, id, id === RANTZ ? RANTZ_AT : KID_AT));
  return read(f, [...picks]);
}

async function rantzTalks(t) {
  const heard = [];
  const rantz = async (name, options, picks) => heard.push(...check(await talk(t, options, RANTZ, picks), name));
  await rantz("the start", { stage: 0 }, ["Yes."]);
  const f = actor(t, { stage: 5, items: [[I.OGRE_ARROW, 6]] });
  const npc = h.spawn(f, RANTZ, RANTZ_AT);
  await h.dispatch(f, { type: "item_on_npc", targetIndex: npc.getIndex(), itemId: I.OGRE_ARROW, slot: 0, widgetId: 149 << 16 });
  heard.push(...check(await read(f, [...QUESTIONS]), "the arrows"));
  await rantz("the toad", { stage: 20, items: [[I.BLOATED_TOAD, 1]] });
  await rantz("where the toad goes", { stage: 25 });
  await rantz("the bait is down", { stage: 30 });
  await rantz("he missed", { stage: 40 }, ["Come on, let me have a go...", "I'm actually quite strong... please let me try."]);
  for (const id of [I.ONION, I.POTATO]) {
    await rantz("the raw chompy", { stage: 50, items: [[I.RAW_CHOMPY, 1]], seasonings: { rantz: id } });
    await rantz("the spit again", { stage: 55, seasonings: { rantz: id } });
  }
  await rantz("the hand-in", { stage: 60, items: [[I.SEASONED_CHOMPY, 1]] });
  return heard;
}

async function kidTalks(t) {
  const heard = [];
  for (const [id, who, seasonings] of [[N.BUGS, "bugs", [I.EQUA_LEAVES, I.CABBAGE]], [N.FYCIE, "fycie", [I.TOMATO, I.DOOGLE_LEAVES]]]) {
    heard.push(...check(await talk(t, { stage: 15 }, id), `${who} on the toads`));
    for (const item of seasonings) heard.push(...check(await talk(t, { stage: 55, seasonings: { [who]: item } }, id), `${who}'s seasoning`));
  }
  return heard;
}

/** The first line after the quest, the only one of that page a recording shows. */
async function afterQuest(t) {
  return check((await talk(t, { stage: 65 })).slice(0, 1), "after the quest");
}

test("Rantz's talks at each step of the quest", async (t) => { await rantzTalks(t); });
test("Bugs and Fycie on the toads and on what they want with their chompy", async (t) => { await kidTalks(t); });
test("Rantz after the quest", async (t) => { await afterQuest(t); });

test("every recorded line is one these talks send", async (t) => {
  const heard = new Set([...await rantzTalks(t), ...await kidTalks(t), ...await afterQuest(t)]);
  const recorded = Object.entries(CHATHEADS).filter(([who]) => who !== "$comment").flatMap(([who, lines]) => Object.keys(lines).map((text) => `${who}|${text}`));
  assert.deepEqual(recorded.filter((line) => !heard.has(line)), []);
});

test("a line no public recording shows keeps the default head", async (t) => {
  const lines = (await talk(t, { stage: 45, items: [[I.OGRE_BOW, 1]] })).filter(([, who, text]) => CHATHEADS[who]?.[text] === undefined);
  assert.deepEqual(lines, [[DEFAULT_HEAD, "player", "Not yet!"], [DEFAULT_HEAD, "Rantz", "Well hurry up and get some, we is hungry!"]]);
});

test("\"Ok, thanks.\" keeps its head on other pages", (t) => {
  const { player } = actor(t, { stage: 15 });
  const head = (page) => {
    const request = { player, npcId: RANTZ, step: { player: "Ok, thanks." }, text: "Ok, thanks.", playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", request);
    return request.expression;
  };
  assert.equal(head("Big Chompy Bird Hunting"), 588);
  assert.equal(head("One Small Favour"), undefined);
});
