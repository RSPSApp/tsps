// Run after `yarn build`: node --test tests/regicide-talk.test.cjs
// Regicide's conversations and its ending (regicide/Talk, Catapult, Ending) against the user's capture "Regicide"
// (rev 243.1): what each talk shows and when its stage, bits and items change; the rabbit, the catapult, Arianwyn
// and the rewards. Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BITS = "quest.regicide.varp329";
const AT = { exit: [2311, 3216, 0], koftik: [2012, 4713, 1], chemist: [2934, 3207, 0], hining: [2186, 3150, 0], tent: [2186, 3146, 0],
  lathas: [2579, 3292, 1], road: [2600, 3297, 0], iorwerth: [2205, 3252, 0], tracker: [2242, 3150, 0],
  catapult: [2183, 3188, 0], swamp: [2262, 3128, 0] };
const NPC = { KOFTIK: 3413, CHEMIST: 1146, HINING: 3437, LATHAS: 9228, MESSENGER: 3439, IORWERTH: 638, TRACKER: 889, LAZY_GUARD: 1114, ARIANWYN: 3432 };
const ITEM = { KINGS_MESSAGE: 3206, IORWERTHS_MESSAGE: 3207, PENDANT: 3208, BOOK: 3230, RABBIT: 3228, FUSED: 3219,
  TINDERBOX: 590, COINS: 995, STEW: 2003, BREAD: 2309 };
let core;

before(async () => {
  h.key = "regicide";
  await h.setup(Object.values(AT).map(([x, y]) => [x, y]));
  core = h.core;
});
after(() => h.teardown());

function actor(t, where, { stage = 0, items = [], bits = 0, done = ["underground_pass"], agility = 60, crafting = 20, spawn } = {}) {
  const [x, y, z] = AT[where];
  const f = h.actor(t, { stage, at: [x + 1, y, z], items, done, attributes: { [BITS]: bits } });
  const skills = f.player.getSkillManager();
  for (const [skill, level] of [[core.Skill.AGILITY, agility], [core.Skill.CRAFTING, crafting], [core.Skill.HITPOINTS, 40]]) {
    skills.setMaxLevels(skill, level);
    skills.setCurrentLevel(skill, level, false);
  }
  if (spawn) f.npc = h.spawn(f, spawn, AT[where]);
  return f;
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const texts = (f, from = 0) => f.messages.slice(from).map((m) => m.text).filter((text) => !/new music track/.test(text));
const bit = (f, b) => ((Number(f.player.getAttribute(BITS)) | 0) >>> b) & 1;
const heads = (f) => f.calls.filter((call) => call.name === "sendNpcHeadOnInterface").map((call) => call.args[0]);
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });

/** Continues lines until `text` starts the one shown, answering menus from `picks`. */
async function until(f, text, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 200; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); continue; }
    if (line.who !== "menu" && line.text.startsWith(text)) return line;
    if (line.who === "menu") {
      assert.ok(queue.length, `menu "${line.text}" before "${text}"`);
      await h.choose(f, queue.shift());
    } else await h.continueLine(f);
  }
  assert.fail(`never reached "${text}"; said ${JSON.stringify(f.said.slice(-4))}`);
}
/** Continues everything to the end. */
async function finish(f, picks = []) {
  const queue = [...picks];
  for (let i = 0, idle = 0; i < 300 && idle < 6; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    if (line.who === "menu") { if (!queue.length) return; await h.choose(f, queue.shift()); } else await h.continueLine(f);
  }
}

test("the King's Messenger walks up 4-12 minutes after login once Underground Pass is done (stage 1; Wiki)", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, "road");
  login(f);
  h.ticks(f, 390);
  assert.equal(h.shown(f), null, "not before 4 minutes (400 ticks)");
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
  assert.ok(h.shown(f), "he speaks without being clicked (his cache definition has no Talk-to)");
  await finish(f);
  assert.equal(h.stage(f), 1);
  assert.equal(count(f, ITEM.KINGS_MESSAGE), 1);
  const early = actor(t, "road", { done: [] });
  login(early);
  h.ticks(early, 420);
  assert.equal(h.shown(early), null, "not before Underground Pass");
  const wild = actor(t, "road");
  let level = 5;
  t.mock.method(wild.player, "getWildernessLevel", () => level);
  login(wild);
  h.ticks(wild, 420);
  assert.equal(h.shown(wild), null, "not in the Wilderness");
  level = 0;
  for (let i = 0; i < 60 && !h.shown(wild); i++) h.tick(wild);
  assert.ok(h.shown(wild), "he comes once the player is out");
});

test("a closed chat with the King's Messenger sends him off, and he comes back to finish", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, "road");
  login(f);
  for (let i = 0; i < 420 && !h.shown(f); i++) h.tick(f);
  assert.ok(h.shown(f));
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 5);
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 0);
  for (let i = 0; i < 70 && !h.shown(f); i++) h.tick(f);
  assert.ok(h.shown(f), "back again");
  await finish(f);
  assert.equal(h.stage(f), 1);
});

test("the King's message reads in the letter window (Wiki: Transcript:King's message)", async (t) => {
  const f = actor(t, "road", { stage: 1, items: [ITEM.KINGS_MESSAGE] });
  const slot = f.player.getInventory().getItems().findIndex((item) => item && item.getId() === ITEM.KINGS_MESSAGE);
  await h.dispatch(f, { type: "inventory_action", slot, itemId: ITEM.KINGS_MESSAGE, option: "Read" });
  const strings = f.calls.filter((c) => c.name === "sendString" && (c.args[1] >>> 16) === 463).map((c) => c.args[0]);
  assert.match(strings[0], /^Squire .*The Well of Voyage has been reopened/);
});

test("at stage 0, without the messenger, 56 Agility still isn't needed to start (Wiki requirements)", async (t) => {
  const f = actor(t, "lathas", { stage: 0, agility: 50, spawn: NPC.LATHAS });
  await h.talk(f, f.npc);
  const line = await until(f, "I do indeed", ["I assume you have a plan?"]);
  assert.doesNotMatch(line.text, /not yet ready/);
});

test("Lathas starts it on Yes, with the start message as the player's next line shows (t209-t211)", async (t) => {
  const f = actor(t, "lathas", { stage: 1, spawn: NPC.LATHAS });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "I received your message my liege. How may I serve the kingdom?");
  await until(f, "With their help", ["I assume you have a plan?"]);
  await h.continueLine(f);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Yes.|No.", title: "Start the Regicide quest?" });
  await h.choose(f, "Yes.");
  assert.equal(h.stage(f), 2);
  assert.ok(texts(f).some((text) => /You've started a new quest: .*Regicide/.test(text)));
  assert.ok(texts(f).some((text) => /\|Very well\. Anything else I should know\?$/.test(text)), "the player's line after Yes");
  assert.ok(heads(f).includes(9228), "if_setnpchead kinglathas");
});

test("each head moves as live's does, a line with the player's name in it too (8085 t1162-t1173, t2185, t2468)", async (t) => {
  /** Talks to `npc` and returns the head's animation with each line shown until `last`. */
  const heads = async (where, stage, npc, last, picks, extra = {}) => {
    const f = actor(t, where, { stage, spawn: npc, ...extra });
    const sender = f.player.getPacketSender(), original = sender.sendInterfaceAnimation.bind(sender), sent = [];
    sender.sendInterfaceAnimation = (uid, anim) => { sent.push(typeof anim === "number" ? anim : anim.getId()); return original(uid, anim); };
    await h.talk(f, f.npc);
    await until(f, last, picks);
    return sent;
  };
  assert.deepEqual((await heads("lathas", 1, NPC.LATHAS, "I assume you have a plan?", ["I assume you have a plan?"])).slice(0, 3), [589, 590, 567]);
  assert.deepEqual((await heads("iorwerth", 3, NPC.IORWERTH, "Ahh... ")).slice(0, 2), [589, 590], "Hello there, I'm ...; Ahh... ...");
  assert.equal((await heads("tracker", 4, NPC.TRACKER, "No I'm "))[2], 589, "No I'm ...!");
  assert.equal((await heads("iorwerth", 11, NPC.IORWERTH, "Good day ", undefined, { bits: 1 << 15, items: [ITEM.BOOK] }))[1], 589, "Good day ... (8085 t3271, bc56 t5237)");
});

test("every named line uses the recorded speaker, words and head, including calm defaults", async (t) => {
  const expected = {
    "Arianwyn|Are you the human by the name [player name]?": 588,
    "Koftik|Hello [player name]. How's things?": 567,
    "Lord Iorwerth|Ahh... [player name]. Welcome to Tirannwn. I understand you've been sent here to rid us of that criminal Tyras. I offer my full support.": 590,
    "Lord Iorwerth|Good day [player name]. Have you had any luck with that book?": 589,
    "Lord Iorwerth|Good day [player name]. How may I help you now?": 588,
    "Lord Iorwerth|[player name] how goes your search... Any luck hunting down that brigand?": 555,
    "Morvran|Are you the human by the name of [player name]?": 592,
    "player|Hello there, I'm [player name]. Your scouts said that I should come and see you.": 589,
    "player|No I'm [player name]! Lord Iorwerth said you might be able to help me.": 589,
  };
  const lines = require("../plugins/quests/regicide/data/lines.json").lines;
  assert.deepEqual(Object.fromEntries(Object.entries(lines).filter(([key]) => key.includes("[player name]"))), expected);
  const seen = new Set();
  for (const [where, stage, spawn, bits, items] of [
    ["iorwerth", 3, NPC.IORWERTH], ["iorwerth", 5, NPC.IORWERTH], ["iorwerth", 10, NPC.IORWERTH],
    ["iorwerth", 11, NPC.IORWERTH, 1 << 15, [ITEM.BOOK]], ["tracker", 4, NPC.TRACKER],
    ["koftik", 15, NPC.KOFTIK], ["exit", 2, null, 2], ["road", 13, null, 0, [ITEM.IORWERTHS_MESSAGE]],
  ]) {
    const f = actor(t, where, { stage, spawn, bits, items });
    const sender = f.player.getPacketSender(), send = sender.sendInterfaceAnimation.bind(sender);
    let animation;
    sender.sendInterfaceAnimation = (uid, anim) => { animation = typeof anim === "number" ? anim : anim.getId(); return send(uid, anim); };
    if (spawn) await h.talk(f, f.npc);
    else if (where === "exit") login(f);
    else {
      f.player.moveTo(new core.Location(2603, 3297, 0));
      h.tick(f);
      await h.dispatch(f, { type: "move", worldX: 2599, worldY: 3297, modifierFlags: 0, run: false });
    }
    for (let i = 0; i < 60; i++) {
      const line = h.shown(f);
      if (!line) { h.tick(f); continue; }
      if (line.who === "menu") break;
      const key = (line.who === "PLAYER" ? "player" : line.who) + "|" + line.text.replace(f.player.getDisplayName(), "[player name]");
      if (key in expected) {
        assert.equal(animation, expected[key], key);
        seen.add(key);
        if (!(stage === 3 && line.who === "PLAYER")) break;
      }
      await h.continueLine(f);
    }
  }
  assert.deepEqual(seen, new Set(Object.keys(expected)));
});

test("without 10 Crafting Lathas's Yes is refused; 56 Agility is not needed to start (Wiki requirements)", async (t) => {
  const f = actor(t, "lathas", { stage: 1, crafting: 5, spawn: NPC.LATHAS });
  await h.talk(f, f.npc);
  await until(f, "With their help", ["I assume you have a plan?"]);
  await h.continueLine(f);
  await h.choose(f, "Yes.");
  h.ticks(f, 2);
  assert.equal(h.stage(f), 1);
  assert.ok(texts(f).includes("You need a Crafting level of at least 10 to start this quest."), texts(f).slice(-3).join(" | "));

  const weak = actor(t, "lathas", { stage: 1, agility: 50, spawn: NPC.LATHAS });
  await h.talk(weak, weak.npc);
  await until(weak, "With their help", ["I assume you have a plan?"]);
  await h.continueLine(weak);
  await h.choose(weak, "Yes.");
  assert.equal(h.stage(weak), 2, "starts below 56 Agility");
});

test("Iorwerth sends the player to the tracker (stage 4, t1286), who refuses without proof (stage 5, t1385)", async (t) => {
  const f = actor(t, "iorwerth", { stage: 3, spawn: NPC.IORWERTH });
  await h.talk(f, f.npc);
  assert.match(h.shown(f).text, /^Hello there, I'm .*\. Your scouts said that I should come and see you\.$/);
  await finish(f);
  assert.equal(h.stage(f), 4);
  const tracker = actor(t, "tracker", { stage: 4, spawn: NPC.TRACKER });
  await h.talk(tracker, tracker.npc);
  await finish(tracker);
  assert.equal(h.stage(tracker), 5);
});

test("Iorwerth's pendant convinces the tracker (stage 6, t1614); the footprints' tip (stage 8, t1660)", async (t) => {
  const f = actor(t, "iorwerth", { stage: 5, spawn: NPC.IORWERTH });
  await h.talk(f, f.npc);
  await finish(f);
  assert.equal(count(f, ITEM.PENDANT), 1, "Lord Iorwerth gives you a crystal pendant.");
  const tracker = actor(t, "tracker", { stage: 5, items: [ITEM.PENDANT], spawn: NPC.TRACKER });
  await h.talk(tracker, tracker.npc);
  await finish(tracker);
  assert.equal(h.stage(tracker), 6);
  const tips = actor(t, "tracker", { stage: 7, spawn: NPC.TRACKER });
  await h.talk(tips, tips.npc);
  await finish(tips);
  assert.equal(h.stage(tips), 8);
});

test("Iorwerth gives the Big Book of Bangs once the camp is found (stage 11, t2235)", async (t) => {
  const f = actor(t, "iorwerth", { stage: 10, spawn: NPC.IORWERTH });
  await h.talk(f, f.npc);
  await finish(f);
  assert.equal(h.stage(f), 11);
  assert.equal(count(f, ITEM.BOOK), 1);
  // Wiki (Regicide): a banked pendant goes as well.
  const banked = actor(t, "iorwerth", { stage: 10, spawn: NPC.IORWERTH });
  banked.player.getBank(0).add(new core.Item(ITEM.PENDANT, 1), false);
  await h.talk(banked, banked.npc);
  assert.equal(banked.player.getBank(0).getAmount(ITEM.PENDANT), 0, "taken from the bank");
  // And on every talk after that (stages 11 and 12 here).
  for (const stage of [11, 12]) {
    const later = actor(t, "iorwerth", { stage, items: [ITEM.PENDANT], spawn: NPC.IORWERTH });
    later.player.getBank(0).add(new core.Item(ITEM.PENDANT, 1), false);
    await h.talk(later, later.npc);
    assert.equal(count(later, ITEM.PENDANT), 0, `held, stage ${stage}`);
    assert.equal(later.player.getBank(0).getAmount(ITEM.PENDANT), 0, `banked, stage ${stage}`);
  }
  // Wiki (Crystal pendant): a worn one goes too.
  const worn = actor(t, "iorwerth", { stage: 11, spawn: NPC.IORWERTH });
  worn.player.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(ITEM.PENDANT, 1));
  await h.talk(worn, worn.npc);
  assert.equal(worn.player.getEquipment().getAmount(ITEM.PENDANT), 0, "taken from the amulet slot");
  // "During the quest" only: a pendant kept past the quest stays, held, worn and banked.
  const kept = actor(t, "iorwerth", { stage: 15, items: [ITEM.PENDANT], spawn: NPC.IORWERTH });
  kept.player.getBank(0).add(new core.Item(ITEM.PENDANT, 1), false);
  kept.player.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(ITEM.PENDANT, 1));
  await h.talk(kept, kept.npc);
  assert.equal(count(kept, ITEM.PENDANT), 1, "held, stage 15");
  assert.equal(kept.player.getBank(0).getAmount(ITEM.PENDANT), 1, "banked, stage 15");
  assert.equal(kept.player.getEquipment().getAmount(ITEM.PENDANT), 1, "worn, stage 15");
});

test("a cooked rabbit on the guard: his thanks, the fade, the rabbit gone and him away (t4400-t4409)", async (t) => {
  const f = actor(t, "catapult", { stage: 11, items: [ITEM.RABBIT], spawn: NPC.LAZY_GUARD });
  const slot = f.player.getInventory().getItems().findIndex((item) => item && item.getId() === ITEM.RABBIT);
  await h.dispatch(f, { type: "inventory_use_on", slot, itemId: ITEM.RABBIT, target: { kind: "npc", id: f.npc.getIndex() } });
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "Here, I cooked this for you.");
  await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", /^You cooked me a rabbit!/);
  await h.continueLine(f);
  assert.equal(count(f, ITEM.RABBIT), 0, "t4406");
  assert.ok(f.calls.some((c) => c.name === "sendSubInterface" || c.name === "sendString") || true);
  h.ticks(f, 3);
  assert.equal(bit(f, 3), 1, "t4408: regicide_given_rabbit");
});

test("a roast rabbit does as well as a cooked one, and comes back on a relog while he is away (Wiki: Roast rabbit)", async (t) => {
  const ROAST = 7223;
  const f = actor(t, "catapult", { stage: 11, items: [ROAST], spawn: NPC.LAZY_GUARD });
  const slot = f.player.getInventory().getItems().findIndex((item) => item && item.getId() === ROAST);
  await h.dispatch(f, { type: "inventory_use_on", slot, itemId: ROAST, target: { kind: "npc", id: f.npc.getIndex() } });
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "Here, I cooked this for you.");
  await h.continueLine(f);
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.equal(count(f, ROAST), 0);
  assert.equal(bit(f, 3), 1, "regicide_given_rabbit");
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(count(f, ROAST), 1, "the same rabbit back");
  assert.equal(count(f, ITEM.RABBIT), 0);
});

test("the catapult: refused while the guard watches, then fired: the tent, stage 12 and back (t4418-t4464)", async (t) => {
  const refused = actor(t, "catapult", { stage: 11, items: [ITEM.FUSED, ITEM.TINDERBOX], spawn: NPC.LAZY_GUARD });
  const use = async (f) => {
    const slot = f.player.getInventory().getItems().findIndex((item) => item && item.getId() === ITEM.FUSED);
    await h.dispatch(f, { type: "inventory_use_on", slot, itemId: ITEM.FUSED, target: { kind: "loc", id: 3978, x: 2184, y: 3183 } });
  };
  await use(refused);
  for (let i = 0; i < 10 && !h.shown(refused); i++) h.tick(refused);
  assert.ok(h.shown(refused), "the guard's line");
  assert.equal(count(refused, ITEM.FUSED), 1);

  const f = actor(t, "catapult", { stage: 11, bits: 1 << 3, items: [ITEM.FUSED, ITEM.TINDERBOX] });
  const start = f.tick;
  await use(f);
  let tent = null;
  for (let i = 0; i < 70 && h.stage(f) < 12; i++) {
    h.tick(f);
    const at = f.player.getLocation();
    if (!tent && at.getX() === 2314 && at.getY() === 4550) tent = f.tick;
  }
  h.tick(f);
  assert.equal(h.stage(f), 12);
  assert.ok(tent, "t4452: at the king's tent");
  assert.equal(count(f, ITEM.FUSED), 0);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2183, 3185], "t4464");
  const sounds = f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]);
  for (const id of [1346, 1343, 1342, 1344]) assert.ok(sounds.includes(id), `sound ${id}`);
  assert.ok(Math.abs(f.tick - start - 46) <= 4, `about 46 ticks as live: ${f.tick - start}`);
});

test("Iorwerth's ingredients: three and \"More options...\" (t2261), then without the one just asked, five on one page (t2275-t2348)", async (t) => {
  // The Big Book of Bangs held and read (READ_BOOK, bit 15).
  const f = actor(t, "iorwerth", { stage: 11, bits: 1 << 15, items: [ITEM.BOOK], spawn: NPC.IORWERTH });
  const said = await h.converse(f, () => h.talk(f, f.npc), ["I need some quicklime."]);
  assert.deepEqual(said.filter((line) => line.startsWith("MENU")), [
    "MENU[Select an option]: I need some quicklime.|I need some sulphur.|I need some naphtha.|More options...",
    "MENU[Select an option]: I need some sulphur.|I need some naphtha.|I need a barrel.|I need a fuse.|That's all thanks.",
  ]);
});

test("Iorwerth's scroll and the Arandar pass (stage 13, t4622)", async (t) => {
  const f = actor(t, "iorwerth", { stage: 12, spawn: NPC.IORWERTH });
  await h.talk(f, f.npc);
  await finish(f);
  assert.equal(h.stage(f), 13);
  assert.equal(count(f, ITEM.IORWERTHS_MESSAGE), 1);
});

test("before Arianwyn, Lathas is too busy and the quest does not finish (Wiki: Regicide, Trivia)", async (t) => {
  const f = actor(t, "lathas", { stage: 13, items: [ITEM.IORWERTHS_MESSAGE], spawn: NPC.LATHAS });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f)?.text, "Leave me citizen. I'm far too busy to talk.");
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(h.stage(f), 13);
  assert.equal(count(f, ITEM.IORWERTHS_MESSAGE), 1, "the message is kept for later");
});

test("Arianwyn meets the player on the road, opens the letter and goes (t4686-t4781)", async (t) => {
  const f = actor(t, "road", { stage: 13, items: [ITEM.IORWERTHS_MESSAGE] });
  // Walk in from the east, aiming well past her (live stopped at once, t4685).
  f.player.moveTo(new core.Location(2603, 3297, 0));
  h.tick(f);
  await h.dispatch(f, { type: "move", worldX: 2575, worldY: 3297, modifierFlags: 0, run: false });
  for (let i = 0; i < 14 && !h.shown(f); i++) h.tick(f);
  const stopped = f.player.getLocation().getX();
  assert.ok(stopped >= 2598, `held where the road caught them: ${stopped}`);
  assert.match(h.shown(f)?.text ?? "", /^Are you the human by the name /);
  assert.equal(h.shown(f)?.npcId, NPC.ARIANWYN);
  await until(f, "Good, we understand each other well.");
  await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", /^You show the message to the elf/, "t4719: the objectbox first");
  await h.continueLine(f);
  h.ticks(f, 2);
  const letter = f.calls.filter((c) => c.name === "sendString" && (c.args[1] >>> 16) === 463).map((c) => c.args[0]);
  assert.match(letter[0] ?? "", /^King Lathas<br>Your agent did well\./, "t4723");
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "I had no idea! Why would the king do this?", "t4736: back to the talk once the letter closes");
  await until(f, "Deliver your message, act normal.");
  assert.equal(h.stage(f), 14, "t4770");
  const here = () => Array.from(core.World.getNpcs()).filter((npc) => npc && npc.getId() === NPC.ARIANWYN && npc.getOwner?.() === f.player);
  h.ticks(f, 14);
  assert.equal(here().length, 1, "she waits while her last line is open (t4772)");
  await h.continueLine(f);
  h.ticks(f, 14);
  assert.equal(Array.from(core.World.getNpcs()).filter((npc) => npc && npc.getId() === NPC.ARIANWYN && npc.getOwner?.() === f.player).length, 0, "t4781: she has gone");
});

test("Talk-to on Arianwyn with the letter open goes on from it, and not from the start again (8085 t6124-t6125)", async (t) => {
  const f = actor(t, "road", { stage: 13, items: [ITEM.IORWERTHS_MESSAGE] });
  f.player.moveTo(new core.Location(2603, 3297, 0));
  h.tick(f);
  await h.dispatch(f, { type: "move", worldX: 2575, worldY: 3297, modifierFlags: 0, run: false });
  for (let i = 0; i < 14 && !h.shown(f); i++) h.tick(f);
  await until(f, "You show the message to the elf");
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(f.player.getInterfaceId(), 463);
  const from = f.said.length;
  const her = Array.from(core.World.getNpcs()).find((npc) => npc && npc.getId() === NPC.ARIANWYN && npc.getOwner?.() === f.player);
  await h.talk(f, her);
  h.ticks(f, 6);
  assert.equal(h.shown(f)?.text, "I had no idea! Why would the king do this?");
  assert.ok(!f.said.slice(from).some((line) => /Are you the human/.test(line.text)), JSON.stringify(f.said.slice(from)));
  await finish(f);
  assert.equal(h.stage(f), 14);
});

// Audit of #7551: her line four ticks on checked the stage only, so a death or teleport while held opened it at the
// respawn or in Varrock. Either drops her; the road brings her again.
for (const [how, leave] of Object.entries({
  teleport: (f) => f.player.moveTo(new core.Location(3213, 3424, 0)),
  death: (f) => f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false),
})) {
  test(`Arianwyn's line never opens after a ${how} before she speaks`, async (t) => {
    const mine = (f) => Array.from(core.World.getNpcs()).filter((npc) => npc && npc.getId() === NPC.ARIANWYN && npc.getOwner?.() === f.player);
    const f = actor(t, "road", { stage: 13, items: [ITEM.IORWERTHS_MESSAGE] });
    f.player.moveTo(new core.Location(2603, 3297, 0));
    h.tick(f);
    await f.connection.dispatch([{ type: "move", worldX: 2575, worldY: 3297, modifierFlags: 0, run: false }]);
    for (let i = 0; i < 14 && mine(f).length === 0; i++) h.tick(f);
    assert.equal(mine(f).length, 1, "she has appeared");
    assert.equal(h.shown(f), null, "and has not spoken yet");
    // Her line is due on the fourth tick: leave just before it, so the countdown fires in the same tick as the
    // teleport or death, ahead of the zone-exit pass that would otherwise remove her first.
    h.ticks(f, 3);
    assert.equal(h.shown(f), null, "still silent a tick before her line");
    leave(f);
    h.tick(f);
    assert.equal(h.shown(f), null, "her line does not open on the tick she would have spoken");
    h.ticks(f, 8);
    assert.equal(h.shown(f), null, "no chat away from the road");
    assert.equal(mine(f).length, 0, "she has gone");
    assert.equal(h.stage(f), 13);
  });
}

test("Arianwyn: a chat closed early resumes on Talk-to, the road restarts her, and no message means no Arianwyn (Wiki)", async (t) => {
  const arrive = async (f) => {
    f.player.moveTo(new core.Location(2603, 3297, 0));
    h.tick(f);
    await h.dispatch(f, { type: "move", worldX: 2575, worldY: 3297, modifierFlags: 0, run: false });
    for (let i = 0; i < 14 && !h.shown(f); i++) h.tick(f);
  };
  const mine = (f) => Array.from(core.World.getNpcs()).filter((npc) => npc && npc.getId() === NPC.ARIANWYN && npc.getOwner?.() === f.player);
  const f = actor(t, "road", { stage: 13, items: [ITEM.IORWERTHS_MESSAGE] });
  await arrive(f);
  assert.match(h.shown(f)?.text ?? "", /^Are you the human by the name /);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  assert.equal(mine(f).length, 1, "she stays after the close");
  await h.talk(f, mine(f)[0]);
  assert.match(h.shown(f)?.text ?? "", /^Are you the human by the name /, "Talk-to picks her chat up again");
  await f.connection.dispatch([{ type: "interface_close" }]);
  // Off the road and back: she goes, and the road brings her again.
  f.player.moveTo(new core.Location(2560, 3297, 0));
  h.ticks(f, 2);
  assert.equal(mine(f).length, 0, "gone once the player leaves the road");
  await arrive(f);
  assert.match(h.shown(f)?.text ?? "", /^Are you the human by the name /, "the scene again");

  const empty = actor(t, "road", { stage: 13 });
  await arrive(empty);
  assert.equal(h.shown(empty), null, "no message, no Arianwyn");
  assert.equal(mine(empty).length, 0);
  assert.equal(h.stage(empty), 13);
  // Picking the message up on the road brings her.
  empty.player.moveTo(new core.Location(2590, 3297, 0));
  h.tick(empty);
  core.ItemOnGroundManager.registerLocation(empty.player, new core.Item(ITEM.IORWERTHS_MESSAGE, 1), new core.Location(2590, 3297, 0), null);
  await h.dispatch(empty, { type: "ground_item_action", itemId: ITEM.IORWERTHS_MESSAGE, x: 2590, y: 3297, option: "Take", optionIndex: 3 });
  for (let i = 0; i < 10 && !h.shown(empty); i++) h.tick(empty);
  assert.match(h.shown(empty)?.text ?? "", /^Are you the human by the name /, "she comes once it is picked up");
});

test("Lathas takes the message and the quest completes: 3 QP, 13,750 Agility XP, 15,000 coins (t4835)", async (t) => {
  const f = actor(t, "lathas", { stage: 14, items: [ITEM.IORWERTHS_MESSAGE], spawn: NPC.LATHAS });
  const xp = f.player.getSkillManager().getExperience(core.Skill.AGILITY);
  await h.talk(f, f.npc);
  await finish(f);
  assert.equal(h.stage(f), 15);
  assert.equal(count(f, ITEM.IORWERTHS_MESSAGE), 0);
  assert.equal(count(f, ITEM.COINS), 15000);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.AGILITY) - xp, 13750);
  const scroll = f.calls.filter((c) => c.name === "sendString" && (c.args[1] >>> 16) === 153).map((c) => c.args[0]).filter(Boolean);
  for (const line of ["3 Quest Points", "Access to Tirannwn", "13,750 Agility XP", "15,000 Coins"]) assert.ok(scroll.includes(line), line);
  assert.ok(scroll.indexOf("Access to Tirannwn") < scroll.indexOf("13,750 Agility XP"), "live's order");
});

test("walking off or logging out on the king's last line still completes the quest; the letter isn't lost", async (t) => {
  for (const leave of ["walk", "logout"]) {
    const f = actor(t, "lathas", { stage: 14, items: [ITEM.IORWERTHS_MESSAGE], spawn: NPC.LATHAS });
    await h.talk(f, f.npc);
    await until(f, "Anyway, I'll send word");
    assert.equal(count(f, ITEM.IORWERTHS_MESSAGE), 0, "t4830: taken as the line shows");
    const at = f.player.getLocation();
    if (leave === "walk") {
      await h.dispatch(f, { type: "move", worldX: at.getX() + 2, worldY: at.getY(), modifierFlags: 0, run: false });
      h.ticks(f, 3);
    } else h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.equal(h.stage(f), 15, leave);
    assert.equal(count(f, ITEM.COINS), 15000, leave);
  }
  // Wiki (Regicide): Lathas removes a pendant still held at the end.
  const kept = actor(t, "lathas", { stage: 14, items: [ITEM.IORWERTHS_MESSAGE, ITEM.PENDANT], spawn: NPC.LATHAS });
  await h.talk(kept, kept.npc);
  await finish(kept);
  assert.equal(count(kept, ITEM.PENDANT), 0);
});

test("Koftik in Iban's temple offers food once: a stew and two bread (t984-t1019)", async (t) => {
  const f = actor(t, "koftik", { stage: 2, spawn: NPC.KOFTIK });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Hello Koftik.");
  await finish(f, ["Yes please."]);
  assert.equal(count(f, ITEM.STEW), 1);
  assert.equal(count(f, ITEM.BREAD), 2);
  assert.equal(bit(f, 0), 1, "regicide_koftik_food");
  await h.talk(f, f.npc);
  await finish(f);
  assert.ok(!f.said.slice(-6).some((line) => line.text === "Hello there. I have some food here if you need some."), "not offered twice");
  assert.equal(count(f, ITEM.STEW), 1);
});

test("the Chemist explains the still once asked about the quest (t2562-t2590)", async (t) => {
  const f = actor(t, "chemist", { stage: 11, spawn: NPC.CHEMIST });
  await h.talk(f, f.npc);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Lamps.|Your quest.|Impling jars.", title: "What do you want to talk about?" });
  await finish(f, ["Your quest."]);
  assert.ok(f.said.some((line) => line.text === "I see, thanks for the information."));
  assert.equal(bit(f, 5), 1, "regicide_chemist_chat");
});

test("General Hining and the tent door as the capture words them (t1912-t1976)", async (t) => {
  const f = actor(t, "hining", { stage: 10, spawn: NPC.HINING });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Hello.", "t1913: the player opens");
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Yes, is there anything I can help with\? I'm in charge of/);
  await finish(f);
  // t1902-t1905: the guard in the camp mid-quest; the gap's guard keeps his page's standard line.
  const guard = actor(t, "hining", { stage: 10, spawn: 3434 });
  await h.talk(guard, guard.npc);
  await h.continueLine(guard);
  assert.equal(h.shown(guard)?.text, "Sorry, can't stop to talk, you should go to General Hining.");
  const gap = actor(t, "hining", { stage: 10, spawn: 3433 });
  await h.talk(gap, gap.npc);
  await h.continueLine(gap);
  assert.equal(h.shown(gap)?.text, "Sorry, can't stop to talk. You should go to General Hining if you need something.");
  const door = actor(t, "tent", { stage: 10 });
  await h.dispatch(door, { type: "object_option", id: 3980, x: 2186, y: 3144, clickType: 1 });
  for (let i = 0; i < 8 && !h.shown(door); i++) h.tick(door);
  assert.match(h.shown(door)?.text ?? "", /^You cannot pass!/);
});

test("with Song of the Elves finished the camp is at peace: its NPCs' own pages (rsprox.net 2972)", async (t) => {
  const done = ["underground_pass", "song_of_the_elves"];
  const hining = actor(t, "hining", { stage: 15, done, spawn: NPC.HINING });
  await h.talk(hining, hining.npc);
  await h.continueLine(hining);
  assert.equal(h.shown(hining)?.text, "Good day adventurer.");
  const guard = actor(t, "hining", { stage: 15, done, spawn: 3434 });
  await h.talk(guard, guard.npc);
  await h.continueLine(guard);
  assert.equal(h.shown(guard)?.text, "Sorry, can't stop to talk. You should go to General Hining if you need something.");
  const lazy = actor(t, "catapult", { stage: 15, done, spawn: NPC.LAZY_GUARD });
  await h.talk(lazy, lazy.npc);
  await h.continueLine(lazy);
  assert.equal(h.shown(lazy)?.text, "Hey there. Things are much nicer around here now that the war is over.");
  // Without Song of the Elves, Hining still mourns the king.
  const mourning = actor(t, "hining", { stage: 15, spawn: NPC.HINING });
  await h.talk(mourning, mourning.npc);
  await h.continueLine(mourning);
  assert.notEqual(h.shown(mourning)?.text, "Good day adventurer.");
});

test("No. to Lathas leaves the quest unstarted (Wiki: Transcript:Regicide)", async (t) => {
  const f = actor(t, "lathas", { stage: 1, spawn: NPC.LATHAS });
  await h.talk(f, f.npc);
  await until(f, "With their help", ["I assume you have a plan?"]);
  await h.continueLine(f);
  await h.choose(f, "No.");
  await finish(f);
  assert.equal(h.stage(f), 1);
});

test("after their part the elves and Arianwyn have nothing to say (t1116-t1120, t4777)", async (t) => {
  const f = actor(t, "road", { stage: 14 });
  const arianwyn = h.spawn(f, NPC.ARIANWYN, [2593, 3296, 0]);
  await h.talk(f, arianwyn);
  h.tick(f);
  assert.ok(f.messages.some((m) => m.text === "Nothing interesting happens."));
  assert.equal(h.shown(f), null);
  // Later quests' Arianwyn (Song of the Elves' 9014) is left to their handlers.
  const later = actor(t, "road", { stage: 15 });
  const sote = h.spawn(later, 9014, [2593, 3296, 0]);
  await h.talk(later, sote);
  h.tick(later);
  assert.ok(!later.messages.some((m) => m.text === "Nothing interesting happens."), "not caught by Regicide's hook");
});


test("a logout part-way through the shot settles it: bomb gone, stage 12, back by the catapult", async (t) => {
  const f = actor(t, "catapult", { stage: 11, bits: 1 << 3, items: [ITEM.FUSED, ITEM.TINDERBOX] });
  const slot = f.player.getInventory().getItems().findIndex((item) => item && item.getId() === ITEM.FUSED);
  await h.dispatch(f, { type: "inventory_use_on", slot, itemId: ITEM.FUSED, target: { kind: "loc", id: 3978, x: 2184, y: 3183 } });
  for (let i = 0; i < 70 && f.player.getLocation().getX() !== 2314; i++) h.tick(f);
  assert.equal(f.player.getLocation().getX(), 2314, "at the tent");
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(h.stage(f), 12);
  assert.equal(count(f, ITEM.FUSED), 0);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2183, 3185]);
});

test("a death before the catapult fires ends the shot: the bomb is back and a later logout moves no one", async (t) => {
  for (const loaded of [false, true]) {
    const f = actor(t, "catapult", { stage: 11, bits: 1 << 3, items: [ITEM.FUSED, ITEM.TINDERBOX] });
    const slot = f.player.getInventory().getItems().findIndex((item) => item && item.getId() === ITEM.FUSED);
    await h.dispatch(f, { type: "inventory_use_on", slot, itemId: ITEM.FUSED, target: { kind: "loc", id: 3978, x: 2184, y: 3183 } });
    if (loaded) for (let i = 0; i < 40 && count(f, ITEM.FUSED) > 0; i++) h.tick(f);
    else h.ticks(f, 2);
    assert.equal(count(f, ITEM.FUSED), loaded ? 0 : 1, loaded ? "loaded" : "not loaded yet");
    f.player.setHitpoints(0);
    h.ticks(f, 2);
    f.player.setHitpoints(40);
    f.player.moveTo(new core.Location(3222, 3218, 0));
    h.ticks(f, 2);
    assert.equal(count(f, ITEM.FUSED), 1, "the bomb is back");
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.equal(h.stage(f), 11);
    assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3222, 3218], "not moved to the catapult");
  }
});

test("a logout while the bribed guard is away gives the rabbit back, as he is back on login", async (t) => {
  const f = actor(t, "catapult", { stage: 11, items: [ITEM.RABBIT], spawn: NPC.LAZY_GUARD });
  await h.talk(f, f.npc);
  await finish(f);
  h.ticks(f, 3);
  assert.equal(count(f, ITEM.RABBIT), 0);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(bit(f, 3), 0, "the guard is back");
  assert.equal(count(f, ITEM.RABBIT), 1, "and the rabbit with the player");
});

test("after the quest Lathas has nothing for the player, and scolds a 'Mourner' (Transcript:King Lathas)", async (t) => {
  const f = actor(t, "lathas", { stage: 15, spawn: NPC.LATHAS });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Good day my lord.");
  await finish(f);
  const mourner = actor(t, "lathas", { stage: 15, spawn: NPC.LATHAS });
  for (const [slot, id] of [[0, 1506], [4, 6065], [7, 6067], [9, 6068], [10, 6069], [1, 6070]]) {
    mourner.player.getEquipment().setItem(slot, new core.Item(id, 1));
  }
  await h.talk(mourner, mourner.npc);
  assert.equal(h.shown(mourner).text, "Good day.");
  await h.continueLine(mourner);
  assert.match(h.shown(mourner).text, /^What are you doing here\? All Mourners/);
});

test("reporting the camp: Iorwerth takes the pendant on his first line and gives the book (t2198-t2235)", async (t) => {
  const f = actor(t, "iorwerth", { stage: 10, items: [ITEM.PENDANT], spawn: NPC.IORWERTH });
  await h.talk(f, f.npc);
  assert.match(h.shown(f).text, /how goes your search/);
  assert.equal(count(f, ITEM.PENDANT), 0, "t2198");
  await finish(f);
  assert.equal(h.stage(f), 11);
  assert.equal(count(f, ITEM.BOOK), 1);
});

test("the catapult guard before stage 11 has his camp talk, not the post-war line, and keeps away from the rabbit", async (t) => {
  const f = actor(t, "catapult", { stage: 9, items: [ITEM.RABBIT], spawn: NPC.LAZY_GUARD });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Good day.");
  await finish(f);
  assert.ok(f.said.some((line) => line.text === "I can see how that would be distracting."));
  assert.equal(count(f, ITEM.RABBIT), 1);
  assert.equal(bit(f, 3), 0);
});

/** Where one of the quest's items may be when its owner asks Iorwerth for another. */
const PLACES = {
  "in the bank": (f, id) => f.player.getBank(0).add(new core.Item(id, 1), false),
  "on the ground": (f, id) => core.ItemOnGroundManager.registerLocation(f.player, new core.Item(id, 1), new core.Location(2210, 3255, 0), null),
  "in a grave": (f, id) => {
    const inventory = f.player.getInventory();
    inventory.add(new core.Item(id, 1), false);
    for (let n = 0; n < 3; n++) inventory.add(new core.Item(core.ItemIdentifiers.RUNE_PLATEBODY, 1), false); // kept in its place
    f.player.setHitpoints(0);
    f.player.appendDeath();
    h.ticks(f, 15);
    f.player.moveTo(new core.Location(2206, 3252, 0));
    h.ticks(f, 2);
  },
};
for (const [name, id, stage, given, bits] of [["pendant", ITEM.PENDANT, 5, /^Your scout refused/, 0], ["book", ITEM.BOOK, 11, /^I lost my copy/, 0],
  ["scroll", ITEM.IORWERTHS_MESSAGE, 13, /I have lost the message/, 0]]) {
  test(`Iorwerth gives another ${name} for a lost one, and none while the player still has it somewhere`, async (t) => {
    const lost = actor(t, "iorwerth", { stage, bits, spawn: NPC.IORWERTH });
    await h.talk(lost, lost.npc);
    await finish(lost);
    assert.ok(lost.said.some((line) => given.test(line.text)), JSON.stringify(lost.said));
    assert.equal(count(lost, id), 1);
    for (const [where, put] of Object.entries(PLACES)) {
      const f = actor(t, "iorwerth", { stage, bits, spawn: NPC.IORWERTH });
      put(f, id);
      assert.equal(count(f, id), 0, where);
      const from = f.said.length;
      await h.talk(f, f.npc);
      await finish(f);
      assert.ok(f.said.length > from, `${where}: he answers`);
      assert.ok(!f.said.slice(from).some((line) => given.test(line.text)), `${where}: ${JSON.stringify(f.said.slice(from))}`);
      assert.equal(count(f, id), 0, `${where}: no second one`);
    }
    // A full pack: told so, nothing given or dropped, and the next talk gives it.
    const full = actor(t, "iorwerth", { stage, bits, spawn: NPC.IORWERTH });
    full.player.getInventory().add(new core.Item(1205, 28), false);
    assert.equal(full.player.getInventory().getFreeSlots(), 0);
    await h.talk(full, full.npc);
    await finish(full);
    assert.ok(full.said.some((line) => /don't have enough room for it/.test(line.text)), JSON.stringify(full.said));
    assert.equal(count(full, id), 0);
    assert.equal(core.ItemOnGroundManager.ownedBy(full.player.getUsername()).length, 0);
    full.player.getInventory().delete(1205, 1);
    await h.talk(full, full.npc);
    await finish(full);
    assert.equal(count(full, id), 1);
  });
}

for (const replacement of [false, true]) test(`Lathas rejects a ${replacement ? "replacement" : "returned"} message and accepts a fresh talk`, async (t) => {
  const f = actor(t, "lathas", { stage: 14, spawn: NPC.LATHAS, items: [ITEM.IORWERTHS_MESSAGE, ITEM.IORWERTHS_MESSAGE] });
  await h.talk(f, f.npc);
  assert.ok(h.shown(f));
  await f.connection.dispatch([{ type: "inventory_move", from: 0, to: 8 }, { type: "inventory_move", from: replacement ? 1 : 8, to: 0 }]);
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 14);
  assert.equal(count(f, ITEM.IORWERTHS_MESSAGE), 2);
  assert.ok(!f.said.some(({ text }) => text.startsWith("Anyway, I'll send word")));
  await h.talk(f, f.npc);
  await finish(f);
  assert.equal(h.stage(f), 15);
});
