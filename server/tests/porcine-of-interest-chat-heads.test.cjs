// Run after `yarn build`: node --test tests/porcine-of-interest-chat-heads.test.cjs
//
// The chat heads of A Porcine of Interest, as five public rsprox.com recordings and rsprox.net 465 on normal worlds show
// them (docs/quests/a-porcine-of-interest/README.md). Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
const NOTE_GROUP = 222, SCROLL_GROUP = 153;
const DEFAULT_HEAD = 589;
// The plugin's stages.
const [NOT_STARTED, STARTED, TALKED_SARAH, FOUND_CAVE, ATTACKED, HAS_GOGGLES, SOURHOG_DEAD, HAS_FOOT, BOUNTY_COLLECTED] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const [SARAH, SPRIA] = [501, 10434];
const FARM = [3038, 3292, 0], HOUSE = [3091, 3265, 0];
const REINFORCED_GOGGLES = 24942, SOURHOG_FOOT = 24944;
const NOTICE_BOARD = 40307, POTATOES = 40343, CARROT = 40344, TREE = 40345, SKELETON = 40350, BLOCKAGE = 40331, DEAD_SOURHOG = 40349;
const BOUNTY = "Talk about the bounty.", ALL_FOR_NOW = "I think that'll be all for now.";
const ROSIE = "You mentioned Rosie. Who's that?";
const MASQUERADE = "Malevolent Masquerade";

/** [talk, what the player has done, NPC and tile or object and tile, picks, the heads of its spoken lines in order]. */
const TALKS = [
  // f63dde9689ae49f994b8686b3d13c38a t6605-6622
  ["the notice board", { stage: NOT_STARTED }, { object: NOTICE_BOARD, at: [3086, 3251, 0] }, ["Yes."], [590, 554, 554, 588]],
  // 657b862185944d3ca694360fa98f96e1 t388-435
  ["Sarah", { stage: STARTED }, { npc: SARAH, at: FARM }, [BOUNTY, ALL_FOR_NOW], [588, 588, 568, 588, 590, 598, 588, 611, 588, 568]],
  // Her last line: rsprox.net 465 t10439. The question and the answer before it are in no public recording.
  ["Sarah on Rosie", { stage: TALKED_SARAH }, { npc: SARAH, at: FARM }, [BOUNTY, ROSIE], [588, 589, 589, 588, 589]],
  // 554f05c8cb2a47e583ba6ae4fca47675 t1050-1051, t1069-1070, t1096
  ["the carrots", { stage: TALKED_SARAH }, { object: CARROT, at: [3125, 3304, 0] }, [], [589]],
  ["the potatoes", { stage: TALKED_SARAH }, { object: POTATOES, at: [3128, 3310, 0] }, [], [589]],
  ["the broken tree", { stage: TALKED_SARAH }, { object: TREE, at: [3148, 3344, 0] }, [], [589]],
  // f63dde9689ae49f994b8686b3d13c38a t7004-7070
  ["Spria", { stage: ATTACKED }, { npc: SPRIA, at: HOUSE }, [],
    [567, 588, 589, 554, 589, 588, 592, 589, 612, 590, 610, 590, 588, 589, 590, 589, 590, 589]],
  // f63dde9689ae49f994b8686b3d13c38a t7183
  ["the blockage", { stage: HAS_GOGGLES, goggles: true }, { object: BLOCKAGE, at: [3156, 9704, 0], from: [3157, 9705, 0] }, [], [589]],
  // 554f05c8cb2a47e583ba6ae4fca47675 t1187
  ["the dead Sourhog with a foot taken", { stage: HAS_FOOT, items: [SOURHOG_FOOT], corpse: [3162, 9699, 0] },
    { object: DEAD_SOURHOG, at: [3162, 9699, 0], from: [3161, 9699, 0] }, [], [589]],
  // 554f05c8cb2a47e583ba6ae4fca47675 t1279-1283
  ["Spria before the bounty", { stage: SOURHOG_DEAD, goggles: true }, { npc: SPRIA, at: HOUSE }, [], [554, 567, 588, 610, 589]],
  // f63dde9689ae49f994b8686b3d13c38a t7315-7358
  ["the bounty", { stage: HAS_FOOT, items: [SOURHOG_FOOT] }, { npc: SARAH, at: FARM }, [BOUNTY], [588, 589, 567, 555, 588, 588, 588, 588, 590, 567, 555]],
  // f63dde9689ae49f994b8686b3d13c38a t7399-7417; the task offer is 554f05c8cb2a47e583ba6ae4fca47675 t1427
  ["the end", { stage: BOUNTY_COLLECTED }, { npc: SPRIA, at: HOUSE }, [], [554, 568, 589, 612, 589, 589]],
  // c5626bac1a624b5ba2c357712bce254c t6367-6403
  ["the end with slayer helmets unlocked", { stage: BOUNTY_COLLECTED, unlock: MASQUERADE }, { npc: SPRIA, at: HOUSE }, [],
    [554, 568, 589, 612, 589, 591, 589, 567, 589]],
];

before(async () => {
  h.key = "a_porcine_of_interest";
  await h.setup([[3086, 3251], [3038, 3292], [3125, 3304], [3148, 3344], [3158, 9713], [3163, 9676]], { definitions: true });
});
after(h.teardown);

/** The Rewards unlock with this name, bought. */
function buy(player, name) {
  const State = require("../plugins/skills/slayer/State.Slayer");
  const unlock = [...require("../plugins/skills/slayer/Data.Slayer").get().unlocks.values()].find((entry) => entry.name === name);
  const varp = ["slayer_rewards_unlocks", "slayer_rewards_unlocks1", "slayer_rewards_unlocks2"][unlock.bit >> 5];
  State.setVarp(player, varp, (State.varp(player, varp) | (1 << (unlock.bit & 31))) >>> 0);
}

function meet(t, { stage, items = [], goggles = false, unlock, corpse }, from) {
  const f = h.actor(t, { stage, at: from, items, done: [], attributes: corpse ? { "a-porcine-of-interest:corpse": corpse } : {} });
  if (goggles) f.player.getEquipment().setItem(h.core.Equipment.HEAD_SLOT, new h.core.Item(REINFORCED_GOGGLES, 1));
  if (unlock) buy(f.player, unlock);
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  return f;
}

/** Plays what is on screen to its end: the head sent with each spoken line, and its words. */
async function heads(f, picks = []) {
  const seen = [];
  for (let i = 0, idle = 0; i < 400 && idle < 60; i++) {
    const line = h.shown(f);
    if (!line) {
      // The skeleton's note, and the completion scroll when it comes before the last lines.
      if ([NOTE_GROUP, SCROLL_GROUP].includes(f.player.getInterfaceId())) await f.connection.dispatch([{ type: "interface_close" }]);
      idle++;
      h.tick(f);
      continue;
    }
    idle = 0;
    if (line.who === "menu") {
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    if (line.who === "PLAYER" || line.npcId !== undefined) seen.push([f.heads[line.who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], line.text]);
    await h.continueLine(f);
  }
  return seen;
}

for (const [name, done, where, picks, expected] of TALKS) {
  test(`${name}: every line has its recorded head`, async (t) => {
    const [x, y, z] = where.at;
    const f = meet(t, done, where.from ?? [x, y - 1, z]);
    if (where.npc) await h.talk(f, h.spawn(f, where.npc, where.at));
    else await h.clickObject(f, where.object, [x, y]);
    const seen = await heads(f, [...picks]);
    assert.deepEqual(seen.map(([head]) => head), expected, JSON.stringify(seen));
  });
}

// f63dde9689ae49f994b8686b3d13c38a t6873-7009: the note, the Pig Thing and the rescue, up to Spria's house.
test("the skeleton scene: every line has its recorded head", async (t) => {
  const f = meet(t, { stage: FOUND_CAVE }, [3163, 9675, 0]);
  await h.clickObject(f, SKELETON, [3163, 9676]);
  const seen = await heads(f);
  assert.deepEqual(seen.map(([head]) => head), [554, 554, 596, 13977, 554, 554, 554, 589, 600], JSON.stringify(seen));
});

test("a line no public recording shows keeps the default head", async (t) => {
  const f = meet(t, { stage: BOUNTY_COLLECTED }, [3038, 3291, 0]);
  await h.talk(f, h.spawn(f, SARAH, FARM));
  const seen = await heads(f, [BOUNTY]);
  assert.equal(seen[0][0], 588, "her greeting is recorded");
  assert.ok(seen.length > 5 && seen.slice(1).every(([head]) => head === DEFAULT_HEAD), JSON.stringify(seen));
});

test("the heads stay on the quest's page", (t) => {
  const f = meet(t, { stage: BOUNTY_COLLECTED }, FARM);
  const head = (page) => {
    const text = "Hello. How can I help you?";
    const line = { player: f.player, npcId: SARAH, step: { type: "line", speaker: "Sarah", text }, text, playing: { page } };
    h.PM.emitCustomEvent("npc-dialogue:line", line);
    return line.expression;
  };
  assert.deepEqual([head("A Porcine of Interest"), head("Sarah")], [588, undefined]);
});
