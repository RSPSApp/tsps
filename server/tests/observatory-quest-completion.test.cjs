// Run after `yarn build`: node --test tests/observatory-quest-completion.test.cjs
// Observatory Quest's ending against five rsprox.com recordings on normal worlds (docs/quests/observatory-quest/README.md):
// the rewards come with "By Saradomin's earlobes!", the message, jingle and scroll once the line after it is continued.
// Ticks are 6fda120df59944eb819955286a075c63's. Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodePlayJingle, encodeWidgetSetItem, encodeWidgetSetPosition } = require("../dist/net/protocol/ClientProtocol");

const PROFESSOR = [6404, 2437, 3163, 1];
const TOPIC = "Talk about the Observatory quest.";
const REWARD_LINE = "By Saradomin's earlobes!";
const LAST_LINE = "Look in your backpack for your reward";
const SCROLL = 153;
const SCROLL_MODEL = (SCROLL << 16) | 5;
const TELESCOPE_DUMMY = 4557;
const JINGLE = 152;
const LEVEL_FOR_CRAFTING_REWARD = "Crafting";
const SIGN_ATTRIBUTE = "quest.observatory_quest.constellation";
const VIEWED_ATTRIBUTE = "quest.observatory_quest.viewed";
const WAITING_ATTRIBUTES = { [VIEWED_ATTRIBUTE]: true, "observatory-quest:cutscene-seen": true };
/** The professor's menu pages. */
const PAGES = [["Aquarius", "Capricorn", "Sagittarius", "Scorpio"], ["Libra", "Virgo", "Leo"], ["Cancer", "Gemini", "Taurus"], ["Aries", "Pisces"]];
let core, I, Skill, rewards;

h.tick = function turn(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.tick++;
  f.player.process();
  h.PM.emitPlayerProcess({ player: f.player });
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
};

before(async () => {
  h.key = "observatory_quest";
  await h.setup([[2437, 3162]], { definitions: true });
  core = h.core;
  ({ ItemIdentifiers: I, Skill } = core);
  rewards = {
    Aquarius: [I.WATER_RUNE, 25], Capricorn: Skill.STRENGTH, Sagittarius: [I.MAPLE_LONGBOW, 1], Scorpio: [I.WEAPON_POISON, 1],
    Libra: [I.LAW_RUNE, 3], Virgo: Skill.DEFENCE, Leo: Skill.HITPOINTS, Cancer: [I.AMULET_OF_DEFENCE, 1],
    Gemini: [I.BLACK_2H_SWORD, 1], Taurus: [I.SUPER_STRENGTH_1_, 1], Aries: Skill.ATTACK, Pisces: [I.TUNA, 3],
  };
});
after(() => h.teardown());

function actor(t, sign = "Capricorn", items = []) {
  const [id, x, y, z] = PROFESSOR;
  const f = h.actor(t, { stage: 6, at: [x, y - 1, z], done: [], items, attributes: { ...WAITING_ATTRIBUTES, [SIGN_ATTRIBUTE]: sign } });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.npc = h.spawn(f, id, [x, y, z]);
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  f.wire = [];
  session.sendClientPacket = (packet) => { f.wire.push(Buffer.from(packet)); return send(packet); };
  h.ticks(f, 3);
  f.calls.length = 0;
  f.messages.length = 0;
  f.before = [Skill.CRAFTING, Skill.STRENGTH].map((skill) => f.player.getSkillManager().getExperience(skill));
  return f;
}

async function until(f, text, answer) {
  await h.talk(f, f.npc);
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    if (line?.text.startsWith(text)) return;
    if (line?.who === "menu") await h.choose(f, pick(line, answer));
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`never reached "${text}": ${JSON.stringify(f.said.slice(-4))}`);
}
const pick = (line, answer) => {
  const options = line.text.split("|");
  return options.includes(TOPIC) ? TOPIC : options.includes(answer) ? answer : "~ next ~";
};

const sent = (f, packet) => f.wire.filter((entry) => entry.equals(Buffer.from(packet))).length;
const varp = (f, id) => f.calls.filter((call) => call.name === "sendConfig" && call.args[0] === id).at(-1)?.args[1];
const held = (f, id) => f.player.getInventory().getAmount(id);
const gained = (f) => [Skill.CRAFTING, Skill.STRENGTH].map((skill, i) => f.player.getSkillManager().getExperience(skill) - f.before[i]);
const congratulated = (f) => f.messages.filter(({ text }) => /you've completed a quest/.test(text)).length;
const levelUps = (f) => f.messages.filter(({ text }) => text.includes(`advanced your ${LEVEL_FOR_CRAFTING_REWARD} level`)).length;
const ending = (f) => [congratulated(f), sent(f, encodePlayJingle(JINGLE, 6325)), sent(f, encodeWidgetSetItem(SCROLL_MODEL, TELESCOPE_DUMMY, 400))];
const rewarded = (f) => assert.deepEqual([h.stage(f), held(f, I.UNCUT_SAPPHIRE), gained(f)], [7, 1, [2250, 875]], "the rewards, once");

test("the rewards come with \"By Saradomin's earlobes!\", the message, jingle and scroll after the last line (t1767, t1773)", async (t) => {
  const f = actor(t);
  await until(f, "Capricorn will surely reward", "Capricorn");
  assert.deepEqual([h.stage(f), held(f, I.UNCUT_SAPPHIRE), gained(f)], [6, 0, [0, 0]], "nothing on the line before");
  await h.continueLine(f); // t1767
  assert.ok(h.shown(f).text.startsWith(REWARD_LINE));
  rewarded(f);
  assert.deepEqual([varp(f, 112), varp(f, 101)], [7, 2]);
  assert.deepEqual([...ending(f), levelUps(f)], [0, 0, 0, 0]);
  await h.continueLine(f); // t1770
  assert.ok(h.shown(f).text.startsWith(LAST_LINE));
  h.ticks(f, 5);
  assert.deepEqual([...ending(f), levelUps(f)], [0, 0, 0, 0], "nor while the last line is up");
  await h.continueLine(f); // t1773
  assert.deepEqual([...ending(f), levelUps(f)], [1, 1, 1, 0]);
  assert.equal(f.player.getInterfaceId(), SCROLL);
  assert.equal(sent(f, encodeWidgetSetPosition(SCROLL_MODEL, 78, 128)), 1);
  const text = new Map(f.calls.filter((call) => call.tick === f.tick && call.name === "sendString").map(({ args }) => [args[1], args[0]]));
  assert.equal(text.get((SCROLL << 16) | 4), "You have completed the Observatory Quest!");
  assert.deepEqual([9, 10, 11, 12, 13, 14, 15].map((child) => text.get((SCROLL << 16) | child)),
    ["2 Quest Points", "2,250 Crafting XP", "A payment depending on", "which constellation you", "observed", "", ""]);
  h.ticks(f, 4);
  assert.equal(levelUps(f), 0, "the level-up waits for the scroll to close");
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 3);
  assert.equal(levelUps(f), 1);
  rewarded(f);
  assert.deepEqual(ending(f), [1, 1, 1], "once");
});

test("each sign's reward comes on that line", async (t) => {
  for (const sign of PAGES.flat()) {
    const f = actor(t, sign);
    const reward = rewards[sign], skills = f.player.getSkillManager();
    const amount = () => Array.isArray(reward) ? held(f, reward[0]) : skills.getExperience(reward);
    const start = amount();
    await until(f, REWARD_LINE, sign);
    assert.equal(amount() - start, Array.isArray(reward) ? reward[1] : 875, sign);
    assert.deepEqual([h.stage(f), held(f, I.UNCUT_SAPPHIRE)], [7, 1], sign);
    // The constellation's item goes in first (76224f498a3f477ba7cd59ff7be580f8 t13485: the amulet, then the sapphire).
    if (Array.isArray(reward)) assert.ok(f.player.getInventory().getSlotForItemId(reward[0]) < f.player.getInventory().getSlotForItemId(I.UNCUT_SAPPHIRE), sign);
  }
});

const LEAVES = {
  "walking off": () => ({ type: "move", worldX: 2437, worldY: 3160, modifierFlags: 0, run: false }),
  Escape: () => ({ type: "interface_close" }),
  "a teleport tablet": (f) => ({ type: "inventory_action", widgetId: 149 << 16, itemId: I.VARROCK_TELEPORT,
    slot: f.player.getInventory().getSlotForItemId(I.VARROCK_TELEPORT), option: "Break", optionIndex: 1 }),
};
for (const [how, packet] of Object.entries(LEAVES)) {
  for (const line of [REWARD_LINE, LAST_LINE]) {
    test(`${how} on "${line}" keeps the rewards and shows the scroll once`, async (t) => {
      const f = actor(t, "Capricorn", [I.VARROCK_TELEPORT]);
      await until(f, line, "Capricorn");
      await f.connection.dispatch([packet(f)]);
      for (let i = 0; i < 15 && f.player.getInterfaceId() !== SCROLL; i++) h.tick(f);
      assert.equal(f.player.getInterfaceId(), SCROLL);
      if (how === "a teleport tablet") assert.ok(f.player.getLocation().getX() > 3000, "after the landing");
      h.ticks(f, 10);
      assert.equal(f.player.getInterfaceId(), SCROLL, "and it stays up");
      assert.deepEqual([...ending(f), levelUps(f)], [1, 1, 1, 0]);
      rewarded(f);
    });
  }
}

test("a teleport and a Continue in one tick on the last line: the scroll waits for the landing", async (t) => {
  const f = actor(t, "Capricorn", [I.VARROCK_TELEPORT]);
  await until(f, LAST_LINE, "Capricorn");
  await f.connection.dispatch([LEAVES["a teleport tablet"](f), { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 }]);
  for (let i = 0; i < 15 && f.player.getInterfaceId() !== SCROLL; i++) h.tick(f);
  assert.ok(f.player.getLocation().getX() > 3000);
  h.ticks(f, 5);
  assert.deepEqual([f.player.getInterfaceId(), ...ending(f)], [SCROLL, 1, 1, 1]);
});

test("talking to him again before the scroll: it opens once that talk ends", async (t) => {
  const f = actor(t);
  await until(f, REWARD_LINE, "Capricorn");
  await h.talk(f, f.npc);
  for (let i = 0; i < 5 && h.shown(f)?.text.startsWith(REWARD_LINE); i++) h.tick(f);
  h.ticks(f, 3);
  assert.ok(h.shown(f), "another talk is up");
  assert.deepEqual(ending(f), [0, 0, 0]);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 3);
  assert.deepEqual([f.player.getInterfaceId(), ...ending(f)], [SCROLL, 1, 1, 1]);
  rewarded(f);
});

test("a death or a logout before the scroll drops it and keeps the rewards", async (t) => {
  const dead = actor(t);
  await until(dead, REWARD_LINE, "Capricorn");
  dead.player.appendDeath();
  h.ticks(dead, 15);
  assert.deepEqual(ending(dead), [0, 0, 0]);
  assert.equal(h.stage(dead), 7);
  const gone = actor(t);
  await until(gone, REWARD_LINE, "Capricorn");
  h.PM.emitPlayerLogout({ player: gone.player, username: gone.player.getUsername() });
  gone.player.setRegistered(false);
  core.TaskManager.process();
  core.TaskManager.process();
  assert.deepEqual(ending(gone), [0, 0, 0]);
  rewarded(gone);
  gone.player.setRegistered(true);
});

test("leaving before that line, a wrong sign or a full inventory gives nothing", async (t) => {
  const early = actor(t);
  await until(early, "Capricorn will surely reward", "Capricorn");
  await early.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(early, 4);
  const wrong = actor(t);
  await until(wrong, "I'm afraid not.", "Aquarius");
  await h.continueLine(wrong);
  h.ticks(wrong, 4);
  const full = actor(t, "Capricorn", Array(28).fill(I.LOGS));
  await until(full, "Come see me again when you have a few free spaces", "Capricorn");
  await h.continueLine(full);
  h.ticks(full, 4);
  for (const f of [early, wrong, full]) {
    assert.deepEqual([h.stage(f), held(f, I.UNCUT_SAPPHIRE), gained(f), ...ending(f)], [6, 0, [0, 0], 0, 0, 0]);
  }
  await until(early, REWARD_LINE, "Capricorn");
  rewarded(early);
});

// Ours: no public recording has the rewards fill the inventory. Main had him say "Come see me again when you have a few free
// spaces in your inventory." over the scroll.
for (const [sign, free] of [["Aquarius", 1], ["Aquarius", 2], ["Pisces", 2], ["Pisces", 3], ["Pisces", 4], ["Leo", 1], ["Capricorn", 1]]) {
  test(`rewards that fill the inventory (${sign}, ${free} free): the scroll ends the talk`, async (t) => {
    const f = actor(t, sign, Array(28 - free).fill(I.LOGS));
    await until(f, LAST_LINE, sign);
    assert.equal(f.player.getInventory().isFull(), true);
    const from = f.said.length;
    await h.continueLine(f);
    assert.deepEqual([f.player.getInterfaceId(), ...ending(f)], [SCROLL, 1, 1, 1]);
    for (let i = 0; i < 8; i++) {
      h.tick(f);
      assert.equal(h.shown(f), null, `nothing is said over it: ${h.shown(f)?.text}`);
    }
    assert.deepEqual(f.said.slice(from), []);
    // The constellation's item goes in first; a sapphire with no slot left is at the player's feet.
    const dropped = core.ItemOnGroundManager.ownedBy(f.player.getUsername()).filter((item) => item.getItem().getId() === I.UNCUT_SAPPHIRE).length;
    assert.deepEqual([h.stage(f), held(f, I.UNCUT_SAPPHIRE) + dropped, f.player.getInterfaceId()], [7, 1, SCROLL]);
  });
}

const holding = (f) => { const request = { player: f.player, hold: false }; h.PM.emitCustomEvent("skill-level-up:hold", request); return request.hold; };
for (const line of [REWARD_LINE, LAST_LINE]) {
  for (const escapeAt of ["before", "after"]) {
    for (const ticks of [0, 1, 2]) {
      test(`the player's tasks cancelled on "${line}", ${ticks} ticks ${escapeAt} Escape: the scroll comes once, and level-ups are not held after it`, async (t) => {
        const f = actor(t);
        await until(f, line, "Capricorn");
        const escape = () => f.connection.dispatch([{ type: "interface_close" }]);
        if (escapeAt === "after") await escape();
        h.ticks(f, ticks);
        core.TaskManager.cancelTasks(f.player);
        h.ticks(f, 1);
        if (escapeAt === "before") await escape();
        for (let i = 0; i < 6 && f.player.getInterfaceId() !== SCROLL; i++) h.tick(f);
        assert.deepEqual([f.player.getInterfaceId(), ...ending(f)], [SCROLL, 1, 1, 1]);
        await escape();
        h.ticks(f, 3);
        assert.deepEqual([holding(f), ...ending(f)], [false, 1, 1, 1]);
        rewarded(f);
        // SkillLevelUp keys the reward's own waiting level-up to the player, so the cancel takes that with it; the next one comes.
        f.messages.length = 0;
        f.player.getSkillManager().addExperiences(Skill.CRAFTING, 20000);
        h.ticks(f, 2);
        assert.equal(levelUps(f), 1);
      });
    }
  }
}
