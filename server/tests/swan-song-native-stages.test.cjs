// Run after `yarn build`: node --test tests/swan-song-native-stages.test.cjs
//
// swansong (varbit 2098) is what the player does next: Quest Helper's steps (SwanSong.java), and where the cache puts the
// Wise Old Man on the same values. Recording 976020 (rev 243) confirms 60, 65 and 190, as quoted in review; the rest are unchecked.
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
    [5, 5], [10, 10], [30, 30], [40, 50], [55, 55], [65, 70], [80, 80], [90, 90], [110, 110], [120, 130], [130, 140],
    [140, 170], [150, 180], [190, 200],
  ]);
  f.player.setAttribute("quest.swan_song.bones-given", 7);
  assert.equal(sent(110), 120, "with his bones, Malignius sends the player to the crafter");
  const { transforms } = h.core.CacheDefinitions.getNpc(COLONY_WISE_OLD_MAN);
  assert.equal(transforms[sent(140)] ?? -1, -1, "the Wise Old Man is not at his place while the queen is fought");
  assert.notEqual(transforms[sent(150)] ?? -1, -1, "and is back once she is dead");
});

const varbit = (f) => f.player.getPacketSender().getVarbit(SWANSONG);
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

// Quest Helper has "Kill the sea trolls" at 50 for as long as the player stands outside the gate, and Herman at 55.
test("the battle's step lasts until the seventh troll is dead, and the next is sent there and then", async (t) => {
  const f = h.actor(t, { at: [2344, 3651, 0], stage: 30, done: [] });
  const said = await h.converse(f, () => h.talk(f, h.spawn(f, 4300, [2345, 3651, 0])), ["I'm ready to fight."]);
  assert.equal(h.stage(f), 40, JSON.stringify(said));
  assert.equal(varbit(f), 50, "the battle has begun");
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
  assert.equal(varbit(f), 50);
  untilTheyRise(f);
  for (let i = 0; i < 2; i++) kill(f);
  assert.equal(varbit(f), 55);
});

test("a player who logged out with the trolls dead is sent on at login", (t) => {
  const f = h.actor(t, { at: [2344, 3654, 0], stage: 40, done: [], attributes: { [TROLLS_LEFT]: 0 } });
  f.player.getPacketSender().sendVarbit(SWANSONG, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varbit(f), 55);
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
