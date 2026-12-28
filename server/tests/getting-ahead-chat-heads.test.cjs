// Run after `yarn build`: node --test tests/getting-ahead-chat-heads.test.cjs
//
// The chat heads of Getting Ahead, as its public recordings (docs/quests/getting-ahead/README.md) show them. Every talk on
// the way through the quest is driven with real packets, every plugin and the real transcripts, and each line the client is
// sent is checked against the recorded head; a recorded line that no talk sends any more fails too.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const CHATHEADS = require("../plugins/quests/data/getting-ahead-chatheads.json");

const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const DEFAULT_HEAD = 589;
const FARM = [1247, 3686, 0], MARY_TILE = [1238, 3680, 0], CAVE = [1212, 3648, 0];
const GATE = 40427, MOUNT = 20858;
let core, N, I;

before(async () => {
  h.key = "getting_ahead";
  await h.setup([FARM, CAVE, [1190, 10028]], { definitions: true });
  ({ core } = h);
  N = core.NpcIdentifiers;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, options) {
  const f = h.actor(t, { done: [], at: FARM, ...options });
  for (const skill of [core.Skill.CRAFTING, core.Skill.CONSTRUCTION]) {
    f.player.getSkillManager().setMaxLevels(skill, 60);
    f.player.getSkillManager().setCurrentLevel(skill, 60, false);
  }
  f.heads = {};
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return f;
}

/** Reads the open talk to its end, or to a menu without a pick; every spoken line as [head, speaker, transcript text]. */
async function read(f, picks = []) {
  const lines = [];
  for (let idle = 0, i = 0; i < 160 && idle < 8; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    if (["PLAYER", "Gordon", "Mary", "Sergeant"].includes(line.who)) {
      const who = line.who === "PLAYER" ? "player" : line.who;
      lines.push([f.heads[who === "player" ? PLAYER_HEAD : NPC_HEAD], who, line.text.replace(/I'm \S+\. Your husband/, "I'm [player name]. Your husband")]);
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

const talk = async (f, id, tile, picks) => { await h.talk(f, h.spawn(f, id, tile)); return read(f, picks); };
const gordon = (f, picks) => talk(f, N.GORDON, [1248, 3687, 0], picks);
const mary = (f, picks) => talk(f, N.MARY_2, MARY_TILE, picks);

/** Each of the three drives a part of the quest, checks its heads and returns the lines it heard. */
async function talks(t) {
  const heard = [];
  for (const [name, stage, person, items, picks] of [
    ["the start", 0, gordon, [], ["Need a hand with anything?", "Yes."]],
    ["Mary's idea", 2, mary, []],
    ["no head to bring", 14, gordon, []],
    ["a fake one, then", 16, mary, []],
    ["the clay head", 20, gordon, [I.CLAY_HEAD]],
    ["the fur head", 24, gordon, [I.FUR_HEAD]],
    ["the bloody head", 28, gordon, [I.BLOODY_HEAD]],
    ["it is mounted", 32, gordon, []],
  ]) {
    heard.push(...check(await person(actor(t, { stage, items, at: person === mary ? [1239, 3680, 0] : FARM }), picks), name));
  }
  return heard;
}

const slot = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
async function use(f, a, b) {
  await h.dispatch(f, { type: "inventory_use_on", itemId: a, slot: slot(f, a), target: { kind: "inventory", itemId: b, slot: slot(f, b) } });
  h.tick(f);
  return read(f, ["Yes."]);
}

async function crafts(t) {
  const heard = [];
  const night = actor(t, { stage: 4, at: [1256, 3686, 0], items: [I.POT_OF_FLOUR] });
  await h.dispatch(night, { type: "item_on_object", objectId: GATE, x: 1257, y: 3686, itemId: I.POT_OF_FLOUR, slot: slot(night, I.POT_OF_FLOUR), widgetId: core.Inventory.INTERFACE_ID });
  heard.push(...check(await read(night), "the gate"));
  heard.push(...check(await use(actor(t, { stage: 18, items: [I.KNIFE, I.SOFT_CLAY] }), I.KNIFE, I.SOFT_CLAY), "sculpting"));
  heard.push(...check(await use(actor(t, { stage: 22, items: [I.CLAY_HEAD, I.BEAR_FUR, I.NEEDLE, I.THREAD] }), I.BEAR_FUR, I.CLAY_HEAD), "sewing"));
  heard.push(...check(await use(actor(t, { stage: 26, items: [I.FUR_HEAD, I.RED_DYE] }), I.RED_DYE, I.FUR_HEAD), "dyeing"));
  const luck = t.mock.method(Math, "random", () => 0.99); // no nail bends
  const mounting = actor(t, { stage: 30, at: [1240, 3682, 0], items: [I.BLOODY_HEAD, I.PLANK, I.PLANK, I.HAMMER, I.SAW] });
  mounting.player.getInventory().add(new core.Item(I.IRON_NAILS, 6), false);
  await h.clickObject(mounting, MOUNT, [1240, 3683]);
  await h.choose(mounting, "Yes.");
  heard.push(...check(await read(mounting), "mounting"));
  luck.mock.restore();
  return heard;
}

async function death(t) {
  const f = actor(t, { stage: 10, at: CAVE });
  await h.clickObject(f, core.ObjectIdentifiers.CAVE_55, [1211, 3646]);
  await h.choose(f, "Yes.");
  for (let i = 0; i < 10 && !f.player.getPrivateArea(); i++) h.tick(f);
  h.ticks(f, 4);
  const beast = f.player.getPrivateArea().getNpcs().find((npc) => npc.getId() === N.HEADLESS_BEAST_2);
  beast.getCombat().addDamage(f.player, 100);
  beast.setHitpoints(0);
  beast.appendDeath();
  return check(await read(f), "the death");
}

test("Gordon's and Mary's talks at each step of the quest", async (t) => { await talks(t); });
test("the player's own lines: the gate, the three heads and the mounting", async (t) => { await crafts(t); });
test("the beast's death", async (t) => { await death(t); });

test("every recorded line is one these talks send", async (t) => {
  const heard = new Set([...await talks(t), ...await crafts(t), ...await death(t)]);
  const recorded = Object.entries(CHATHEADS).filter(([who]) => who !== "$comment").flatMap(([who, lines]) => Object.keys(lines).map((text) => `${who}|${text}`));
  assert.deepEqual(recorded.filter((line) => !heard.has(line)), []);
});

test("a line no public recording shows keeps the default head", async (t) => {
  const lines = await gordon(actor(t, { stage: 22 }));
  const own = lines.filter(([, who, text]) => CHATHEADS[who]?.[text] === undefined);
  assert.ok(own.length >= 2);
  assert.deepEqual(own.map(([head]) => head), own.map(() => DEFAULT_HEAD));
});

test("the shared line \"Hmm...\" keeps its head on other pages", (t) => {
  const { player } = actor(t, {});
  const head = (page) => {
    const request = { player, npcId: N.GORDON, step: { player: "Hmm..." }, text: "Hmm...", playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", request);
    return request.expression;
  };
  assert.equal(head("Getting Ahead"), 575);
  assert.notEqual(head("Gordon"), 575);
});
