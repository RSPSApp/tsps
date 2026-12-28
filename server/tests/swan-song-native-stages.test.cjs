// Run after `yarn build`: node --test tests/swan-song-native-stages.test.cjs
//
// swansong (varbit 2098) and swansong_colony (2112), step by step as RSProx 20261226T164607-dc3eca5 (revision 243) has them:
// the ticks below are its own.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");

const SWANSONG = 2098;
const COLONY_WISE_OLD_MAN = 3365;
const SEA_TROLL = 4308;
const TROLLS_LEFT = "quest.swan_song.trolls-left";

before(async () => {
  h.key = "swan_song";
  await h.setup([[2354, 3683], [2937, 3288]], { definitions: true });
});
after(h.teardown);

test("each saved stage sends the step that follows it", (t) => {
  const f = h.actor(t, { at: [2354, 3681, 0], done: [] });
  const sent = (stage) => {
    if (stage === 40) f.player.setAttribute(TROLLS_LEFT, 7);
    h.quest().setStage(f.player, stage);
    return f.calls.findLast((c) => c.name === "sendVarbit" && c.args[0] === SWANSONG)?.args[1];
  };
  assert.deepEqual([5, 10, 30, 40, 55, 65, 80, 90, 110, 120, 130, 140, 150, 190].map((stage) => [stage, sent(stage)]), [
    [5, 10], [10, 20], [30, 30], [40, 40], [55, 60], [65, 70], [80, 80], [90, 90], [110, 100], [120, 130], [130, 140],
    [140, 170], [150, 180], [190, 200],
  ]);
  f.player.setAttribute("quest.swan_song.tales-owed", 1);
  assert.equal(sent(5), 5, "with Herman's tales still to be heard");
  f.player.setAttribute("quest.swan_song.frumscone-declined", 1);
  assert.equal(sent(90), 95, "with the necromancer known, but not agreed to");
  f.player.setAttribute("quest.swan_song.malignius-met", 1);
  assert.equal(sent(110), 110, "with his bones asked for");
  f.player.setAttribute("quest.swan_song.bones-given", 7);
  assert.equal(sent(110), 120, "with his bones, Malignius sends the player to the crafter");
  const { transforms } = h.core.CacheDefinitions.getNpc(COLONY_WISE_OLD_MAN);
  assert.equal(transforms[sent(140)] ?? -1, -1, "the Wise Old Man is not at his place while the queen is fought");
  assert.notEqual(transforms[sent(150)] ?? -1, -1, "and is back once she is dead");
  // Wiki, Herman before Malignius is met: "By the way, where's the Wise Old Man gone?"
  assert.deepEqual([90, 95, 100, 110].map((value) => transforms[value] ?? -1), [2112, -1, -1, 2112]);
});

const varbit = (f, id = SWANSONG) => f.player.getPacketSender().getVarbit(id);
const attribute = (name) => `quest.swan_song.${name}`;
/** The varbit after a login, whatever the client was last sent. */
function atLogin(f, id = SWANSONG) {
  f.player.getPacketSender().sendVarbit(id, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return varbit(f, id);
}

const OFFICE = [2354, 3681, 0], BESIDE = [2354, 3680, 0];
const HERMAN = 4291, ARNOLD = 4293, WISE_OLD_MAN = 2112, FRUMSCONE = 3246, MALIGNIUS = 1783, CRAFTER = 5812;
const [BONES, APRON, POT, POT_LID, BONE_SEEDS, COOKED_MONKFISH, COINS] = [526, 1757, 1931, 4440, 7950, 7943, 995];

/** Has the talk to the end of `picks`, and returns each value of 2098 that came up in it with the line it came with. */
async function steps(f, npcId, picks) {
  const changes = [];
  let value = varbit(f);
  const look = () => {
    const line = h.shown(f);
    if (varbit(f) !== value) changes.push([line?.who === "menu" ? "menu" : line?.text ?? null, value = varbit(f)]);
    return line;
  };
  await h.talk(f, h.spawn(f, npcId, BESIDE));
  for (let i = 0; i < 80; i++) {
    const line = look();
    if (!line || (line.who === "menu" && !picks.length)) break;
    if (line.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  return changes;
}

const TALKS = [
  { name: "the Wise Old Man agrees and asks for runes (t2886, t2894)", npc: WISE_OLD_MAN, stage: 5, from: 10,
    picks: ["You used to be a famous adventurer, didn't you?"],
    sends: [["Yes, I'll do it! This can be my final adventure", 15], ["I'm rather short of runes.", 20]], saved: 10, login: 20 },
  { name: "the Wise Old Man asks if the player is ready (t2920)", npc: WISE_OLD_MAN, stage: 30, from: 30, picks: [],
    sends: [["menu", 40]], saved: 30, login: 30 }, // ours: asked again
  { name: "he joins Herman, who sends the player to the jobs (t3294, t3297)", npc: HERMAN, stage: 55, from: 60, picks: [],
    sends: [["Indeed, I am here!", 65], ["Reward? Well...", 70]], saved: 65, login: 70 },
  { name: "Arnold has his fish, the walls mended (t4113)", npc: ARNOLD, stage: 65, from: 70, picks: [], items: Array(5).fill(COOKED_MONKFISH),
    attributes: { "arnold-met": 1, "wall-bits": 31 }, sends: [["This is superb,", 80]], saved: 80, login: 80 },
  { name: "the Wise Old Man names Frumscone (t4149)", npc: HERMAN, stage: 80, from: 80, picks: [],
    sends: [["In the Wizards' Guild in Yanille,", 90]], saved: 90, login: 90 },
  { name: "Frumscone tells of the necromancer, and the player agrees (t4315, t4327)", npc: FRUMSCONE, stage: 90, from: 90,
    picks: ["I'll see what the necromancer needs me to do."],
    sends: [["Now, you mustn't breathe a word", 95], ["Excellent. His name's Malignius Mortifer.", 100]], saved: 110, login: 100 },
  { name: "Frumscone's necromancer is declined (the recording's player agrees)", npc: FRUMSCONE, stage: 90, from: 90, picks: ["Enough of this - I'm off."],
    sends: [["Now, you mustn't breathe a word", 95]], saved: 90, login: 95 },
  { name: "Malignius asks for bones, has them, and sends the player on (t4421, t4427)", npc: MALIGNIUS, stage: 110, from: 100,
    picks: ["I need help with saving a fishing colony."], items: [...Array(7).fill(BONES), APRON],
    sends: [["Firstly, I need 7 bones", 110], ["You must go to the Crafting Guild", 120]], saved: 110, login: 120 },
  { name: "the crafter names the pot (t4462)", npc: CRAFTER, stage: 110, from: 120, picks: [], attributes: { "malignius-met": 1, "bones-given": 7 },
    sends: [["Yeah, you just need a pot with a lid.", 130]], saved: 120, login: 130 },
  { name: "Malignius seals the seeds in the pot (t4541)", npc: MALIGNIUS, stage: 120, from: 130, picks: ["I've spoken to the master crafter..."],
    items: [POT, POT_LID], attributes: { "malignius-met": 1, "bones-given": 7, "crafter-told": 1 },
    sends: [["Thank you. So what do I do with them?", 140]], saved: 130, login: 140 },
  { name: "Herman hears of the army (t4595)", npc: HERMAN, stage: 130, from: 140, picks: ["I'd like to get some stuff together first."], items: [BONE_SEEDS],
    sends: [["You can talk about that later!", 150]], saved: 130, login: 140 }, // ours: told again
];
for (const { name, npc, stage, from, picks, items = [], attributes = {}, sends, saved, login } of TALKS) {
  test(`each value goes out with its own line: ${name}`, async (t) => {
    const f = h.actor(t, { at: OFFICE, stage, done: [], items,
      attributes: Object.fromEntries(Object.entries(attributes).map(([key, value]) => [attribute(key), value])) });
    assert.equal(varbit(f), from);
    const changes = await steps(f, npc, [...picks]);
    assert.deepEqual(changes.map(([line, value], i) => [line?.startsWith(sends[i]?.[0]) ? sends[i][0] : line, value]), sends, JSON.stringify(f.said));
    assert.equal(h.stage(f), saved);
    assert.equal(atLogin(f), login);
  });
}

test("a chat closed before the line that moves the quest on leaves it where it was", async (t) => {
  const f = h.actor(t, { at: OFFICE, stage: 80, done: [] });
  await h.talk(f, h.spawn(f, HERMAN, BESIDE));
  assert.equal(h.shown(f)?.text, "I've finished helping Franklin and Arnold now.");
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.deepEqual([h.stage(f), varbit(f)], [80, 80]);
});

test("Herman takes the player on at 5 (t2695), and starts over for one who leaves before his tales (ours)", async (t) => {
  const f = h.actor(t, { at: OFFICE, done: ["one_small_favour", "garden_of_tranquillity"] });
  f.player.setAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE, 100);
  for (const skill of h.core.Skill.values()) f.player.getSkillManager().setMaxLevel(skill, 70);
  const until = async (words) => {
    const picks = ["What's the rush?", "Do you need any help?", "I'm a brave adventurer! Can I try?"], heard = [];
    await h.talk(f, h.spawn(f, HERMAN, BESIDE));
    for (let i = 0; i < 40 && !h.shown(f)?.text.startsWith(words); i++) {
      heard.push(varbit(f));
      if (h.shown(f)?.who === "menu") await h.choose(f, picks.shift());
      else await h.continueLine(f);
    }
    assert.ok(h.shown(f)?.text.startsWith(words), JSON.stringify(f.said));
    return new Set(heard);
  };
  const accepts = "Ok, the Piscatoris Fishing Colony gratefully accepts";
  assert.deepEqual(await until(accepts), new Set([0]));
  assert.deepEqual([h.stage(f), varbit(f)], [5, 5]);
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.equal(atLogin(f), 5);
  assert.deepEqual(await until(accepts), new Set([5]), "the same talk again");
  assert.equal(h.stage(f), 5);
});

test("the farewell sends 190 (t4986), and Herman's thanks 200 with the reward (t5001), the scroll two lines later (t5003)", async (t) => {
  const f = h.actor(t, { at: OFFICE, stage: 150, done: [] });
  const points = Number(f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE)) || 0;
  let thanked = null;
  const congratulated = () => f.messages.some((m) => /completed a quest/.test(m.text));
  await h.talk(f, h.spawn(f, HERMAN, BESIDE));
  const values = [];
  for (let i = 0; i < 60 && h.shown(f); i++) {
    const { text } = h.shown(f);
    if (values.at(-1)?.[1] !== varbit(f)) values.push([text, varbit(f)]);
    if (text === "Thank you very much!") {
      thanked = [f.player.getInventory().getAmount(COINS), Number(f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE)) - points, congratulated()];
    }
    await h.continueLine(f);
  }
  assert.deepEqual(values.slice(1), [["Oh, he's gone. I hope he enjoys his retirement.", 190], ["Thank you very much!", 200]]);
  assert.deepEqual(thanked, [25000, 2, false]);
  assert.equal(congratulated(), true);
  assert.equal(f.player.getInterfaceId(), 153, "the scroll");
  assert.equal(f.player.getInventory().getAmount(COINS), 25000, "paid once");
  assert.equal(atLogin(f), 200);
  // Ours: a farewell left before the reward is had again.
  const left = h.actor(t, { at: OFFICE, stage: 150, done: [] });
  await h.talk(left, h.spawn(left, HERMAN, BESIDE));
  for (let i = 0; i < 40 && varbit(left) !== 190; i++) await h.continueLine(left);
  assert.deepEqual([varbit(left), h.stage(left), atLogin(left)], [190, 150, 180]);
});

test("the colony is entered at 60, the tick before the Wise Old Man's line (t3271), and a login there keeps it", (t) => {
  const f = h.actor(t, { at: [2343, 3661, 0], stage: 40, done: [], attributes: { [TROLLS_LEFT]: 0 } });
  assert.equal(varbit(f), 55);
  f.player.moveTo(new h.core.Location(2343, 3663, 0));
  h.tick(f);
  assert.deepEqual([h.stage(f), varbit(f)], [55, 60]);
  assert.ok(!f.calls.some((c) => c.name === "sendVarbit" && c.args[0] === SWANSONG && c.args[1] === 55 && c.tick === f.tick), "with no 55 again");
  assert.equal(atLogin(f), 60);
});

const COLONY = 2112;
/** Where the player is, by the turn of the world that takes them there. */
function goTo(f, x, y) {
  f.player.moveTo(new h.core.Location(x, y, 0));
  h.PM.emitPlayerProcess({ player: f.player });
  return varbit(f, COLONY);
}
test("swansong_colony is 1 from the tunnel in (t2928) to a teleport out (t4179), at every step up to the queen", (t) => {
  for (const stage of [40, 55, 65, 80, 90, 110, 120, 130, 140]) {
    const f = h.actor(t, { at: [2344, 3651, 0], stage, done: [], attributes: { [TROLLS_LEFT]: 0 } });
    assert.equal(goTo(f, 2344, 3651), 0, `${stage}: in the tunnel's mouth`);
    assert.equal(goTo(f, 2344, 3654), 1, `${stage}: past it`);
    assert.equal(goTo(f, 2343, 3663), 1, `${stage}: through the gate`);
    assert.equal(atLogin(f, COLONY), 1, `${stage}: a login inside (ours)`);
    assert.equal(goTo(f, 2935, 3296), 0, `${stage}: a teleport away`);
    assert.equal(atLogin(f, COLONY), 0);
  }
  // Recorded at 180 and 200 (t4948 on). Ours before the battle, which no recording has.
  for (const stage of [0, 5, 10, 30, 150, 190]) {
    const f = h.actor(t, { at: OFFICE, stage, done: [] });
    assert.equal(goTo(f, ...OFFICE), 0, `${stage}`);
  }
});

test("the tunnel itself sends it as the player comes out past the fence (t2926, t2928)", async (t) => {
  const f = h.actor(t, { at: [2344, 3650, 0], stage: 130, done: [] });
  const seen = [];
  await h.dispatch(f, { type: "object_option", id: 12656, x: 2344, y: 3651, clickType: 1 });
  for (let i = 0; i < 12; i++) {
    h.PM.emitPlayerProcess({ player: f.player });
    seen.push([f.player.getLocation().getY(), varbit(f, COLONY)]);
    h.tick(f);
  }
  assert.equal(seen.at(-1)[0], 3655, JSON.stringify(seen));
  for (const [y, value] of seen) assert.equal(value, Number(y >= 3654), JSON.stringify(seen));
});
/** The player's own sea trolls, those still waiting for the world's next turn put in it. */
function trolls(f) {
  const { World } = h.core;
  const queue = World.getAddNPCQueue();
  while (queue.length) World.getNpcs().add(queue.shift());
  const own = [...World.getNpcs()].filter((npc) => npc?.getId() === SEA_TROLL && npc.getOwner() === f.player && npc.getHitpoints() > 0);
  for (const npc of own) if (!f.npcs.includes(npc)) f.npcs.push(npc);
  return own;
}
/** One of them dies to the player, by the server's own death task. */
function kill(f) {
  const [npc] = trolls(f);
  assert.ok(npc, "a troll of the player's own is there");
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  npc.setHitpoints(0);
  const death = new NPCDeathTask(npc);
  death.execute();
  death.execute();
}

/** The battle's opening: until the first of the trolls are up. */
function untilTheyRise(f) {
  const first = Math.min(3, f.player.getAttribute(TROLLS_LEFT));
  for (let i = 0; i < 40 && trolls(f).length < first; i++) h.tick(f);
  assert.equal(trolls(f).length, first);
}

// 50 with the Wise Old Man's warning (t2948), and 55 with the last troll dead (t3253); Quest Helper has the same.
test("the battle's step lasts until the seventh troll is dead, and the next is sent there and then", async (t) => {
  const f = h.actor(t, { at: [2344, 3651, 0], stage: 30, done: [] });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, 4300, [2345, 3651, 0])), ["I'm ready to fight."]);
  assert.equal(h.stage(f), 40, JSON.stringify(said));
  assert.equal(varbit(f), 40, "the Wise Old Man has yet to hear them");
  untilTheyRise(f);
  for (let left = 6; left > 0; left--) {
    kill(f);
    assert.equal(varbit(f), 50, `${left} left`);
    assert.equal(trolls(f).length, Math.min(left, 3));
  }
  kill(f);
  assert.equal(h.stage(f), 40, "the colony is not entered yet");
  assert.equal(varbit(f), 55);
});

test("a player who logs out with trolls left has only those back, at the battle's step", (t) => {
  const f = h.actor(t, { at: [2344, 3657, 0], stage: 40, done: [], attributes: { [TROLLS_LEFT]: 3 } });
  const who = { player: f.player, username: f.player.getUsername() };
  h.PM.emitPlayerLogin(who);
  untilTheyRise(f);
  kill(f);
  h.PM.emitPlayerLogout(who);
  assert.equal(trolls(f).length, 0, "they leave with the player");
  f.player.getPacketSender().sendVarbit(SWANSONG, 0);
  h.PM.emitPlayerLogin(who);
  assert.equal(varbit(f), 40);
  untilTheyRise(f);
  assert.equal(varbit(f), 50);
  for (let i = 0; i < 2; i++) kill(f);
  assert.equal(varbit(f), 55);
});

test("a player who logged out with the trolls dead is sent on at login", (t) => {
  const f = h.actor(t, { at: [2344, 3654, 0], stage: 40, done: [], attributes: { [TROLLS_LEFT]: 0 } });
  f.player.getPacketSender().sendVarbit(SWANSONG, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varbit(f), 55);
});

test("the bones Malignius has been given are counted (t4424)", async (t) => {
  const f = h.actor(t, { at: [2937, 3289, 0], stage: 110, done: [], attributes: { "quest.swan_song.malignius-met": 1 }, items: Array(7).fill(BONES) });
  const given = () => f.player.getPacketSender().getVarbit(2108);
  assert.equal(given(), 0);
  await h.converse(f, () => h.talk(f, h.spawn(f, MALIGNIUS, [2937, 3288, 0])));
  assert.equal(f.player.getInventory().getAmount(BONES), 0);
  assert.equal(given(), 7);
});

// The Wiki's quick guide: "Talk to the Master Crafter with dreadlocks"; its transcript has him nearest the door.
test("the Master Crafter with dreadlocks is the one who knows about pot lids", async (t) => {
  const f = h.actor(t, { at: [2937, 3289, 0], stage: 110, done: [], attributes: { "quest.swan_song.bones-given": 7 } });
  const hear = async (id, tile) => {
    const said = [];
    await h.talk(f, h.spawn(f, id, tile));
    for (let i = 0; i < 20 && h.shown(f); i++) { said.push(h.shown(f).text); await h.continueLine(f); }
    return said.join(" ");
  };
  assert.match(await hear(5811, [2937, 3288, 0]), /That's horrible - ask someone else!/);
  assert.equal(h.stage(f), 110);
  assert.match(await hear(5812, [2937, 3290, 0]), /you just need a pot with a lid/);
  assert.equal(h.stage(f), 120);
  assert.match(await hear(5812, [2937, 3290, 0]), /A pot with a lid\. Nothing more, nothing less\./);
});

// Wiki, Transcript:Master Crafter: "Young capeless Master Crafter" and "Capeless Master Crafter". The page's default talk is the eldest's, about his cape.
for (const level of [40, 99]) {
  test(`outside the quest the two crafters without a cape give their own greeting at ${level} Crafting`, async (t) => {
    const { Skill } = h.core;
    for (const stage of [0, 120, 200]) {
      const f = h.actor(t, { at: [2937, 3289, 0], stage, done: [] });
      f.player.getSkillManager().setMaxLevel(Skill.CRAFTING, level);
      f.player.getSkillManager().setCurrentLevel(Skill.CRAFTING, level);
      const said = [];
      for (const [id, tile] of [[5811, [2937, 3288, 0]], [5812, [2937, 3290, 0]], [5810, [2938, 3289, 0]]]) {
        const lines = [];
        await h.talk(f, h.spawn(f, id, tile));
        for (let i = 0; i < 20 && h.shown(f)?.text; i++) { lines.push(h.shown(f).text); await h.continueLine(f); }
        said.push(lines.join(" "));
        f.player.getPacketSender().sendInterfaceRemoval();
      }
      assert.match(said[0], /^Hello, and welcome to the Crafting Guild\.[^?]*workshops\.$/, `5811 at ${stage}: ${said[0]}`);
      assert.match(said[1], stage === 120 ? /^A pot with a lid|pot with a lid\. Nothing more/ : /^Yeah\?.*Whassup\?.*Right on!$/, `5812 at ${stage}: ${said[1]}`);
      assert.match(said[2], /workshops\. .*(?:Yes|Skillcape)/, `5810 at ${stage}: ${said[2]}`);
    }
  });
}
