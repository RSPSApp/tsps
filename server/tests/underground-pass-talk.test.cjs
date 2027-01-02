// Run after `yarn build`: node --test tests/underground-pass-talk.test.cjs
// Underground Pass's conversations (undergroundpass/Talk.UndergroundPass.js) against the user's capture
// "Underground Pass" (rev 243): what each talk shows the player (lines, heads, boxes) and when its stage,
// bits and items change. Real packets, real plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BITS = "quest.underground_pass.ibanmulti";
const BIT = { FOUND_BRIDGE: 0, PALADIN_FOOD: 13, KOFTIK_CHAT: 22, DWARF_FOOD: 24, KOFTIK_OUTSIDE: 25, KOFTIK_BRIDGE: 27,
  KOFTIK_GRID: 28, KOFTIK_MAZE: 29, KOFTIK_TEMPLE: 30, KOFTIK_END: 31 };
const AT = {
  lathas: [2579, 3292, 1], outside: [2435, 3314, 0], bridge: [2448, 9716, 0], paladin: [2423, 9719, 0],
  niloof: [2315, 9801, 0], klank: [2319, 9807, 0], kamen: [2329, 9799, 0], lair: [2170, 4725, 1], end: [2442, 9608, 0],
  slaves: [2392, 9658, 0],
};
const SPAWN = { lathas: 9228, outside: 4528, bridge: 4529, paladin: 9210, harry: 9212, niloof: 4551, klank: 4552,
  kamen: 4553, lair: 4531, end: 4532, slave2: 9203 };
const ITEM = { CLOTH: 1485, GAUNTLETS: 1495, OLD_JOURNAL: 1494, MEAT_PIE: 2327, MEAT_PIZZA: 2293, STEW: 2003, BREAD: 2309,
  ATTACK_2: 123, PRAYER_2: 141, FILLER: 1511 };
const BOOK = 392;
let core, Skill, Talk;

before(async () => {
  h.key = "underground_pass";
  await h.setup(Object.values(AT).map(([x, y]) => [x, y]));
  core = h.core;
  Skill = core.Skill;
  Talk = require("../plugins/quests/undergroundpass/Talk.UndergroundPass");
});
after(() => h.teardown());

function actor(t, who, stage, { bits = 0, free = 28, done = ["biohazard"], ranged = 60, thieving = 50, agility = 73, combat = 75, spawn = SPAWN[who] } = {}) {
  const [x, y, z] = AT[who];
  const f = h.actor(t, { stage, at: [x + 1, y, z], done, attributes: { [BITS]: bits, "quest.underground_pass.schema": 1 } });
  const skills = f.player.getSkillManager();
  for (const [skill, value] of [[Skill.RANGED, ranged], [Skill.STRENGTH, 60], [Skill.AGILITY, agility], [Skill.CRAFTING, 40],
    [Skill.THIEVING, thieving], [Skill.ATTACK, combat], [Skill.DEFENCE, combat], [Skill.HITPOINTS, combat]]) {
    skills.setMaxLevels(skill, value);
    skills.setCurrentLevel(skill, value, false);
  }
  for (let i = 0; i < 28 - free; i++) f.player.getInventory().add(new core.Item(ITEM.FILLER, 1), false);
  f.npc = spawn ? h.spawn(f, spawn, AT[who]) : null;
  return f;
}
const bits = (f) => Number(f.player.getAttribute(BITS)) | 0;
const bit = (f, b) => ((bits(f) >>> b) & 1) === 1;
const count = (f, id) => f.player.getInventory().getAmount(id);
const heads = (f) => f.calls.filter((call) => call.name === "sendNpcHeadOnInterface").map((call) => call.args[0]);
const expression = (f) => {
  const current = f.player.getDialogueManager().getCurrent();
  return current?.expression ?? current?.getExpression?.();
};
const boxItems = (f) => {
  const current = f.player.getDialogueManager().getCurrent();
  return [current?.firstItemId ?? current?.itemId ?? current?.getItemId?.(), current?.secondItemId].filter((id) => id !== undefined && id !== null);
};
const messages = (f) => f.messages.map((message) => message.text);

/** Continues lines until `text` is the one shown (answering menus from `picks`). */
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

// ---- King Lathas ------------------------------------------------------------------------------------

test("Lathas starts the quest as the player's answer is continued, with his own head", async (t) => {
  const f = actor(t, "lathas", 0);
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Good day King Lathas.");
  assert.equal(expression(f), 567);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "And to you adventurer. I assume you're here about King Tyras?");
  assert.equal(heads(f).at(-1), 9228, "if_setnpchead kinglathas (9228)");
  assert.equal(expression(f), 568);
  await until(f, "If my brother is to be stopped", ["I am. What's our plan?"]);
  await h.continueLine(f);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Yes.|No.", title: "Start the Underground Pass quest?" });
  await h.choose(f, "Yes.");
  assert.equal(h.shown(f).text, "There's only one way to find out. Where do I start?");
  // rsprox.com 8034ff95 t432-433 and c8df92f4 t2525-2526: varp 161, the bits and the message come with his reply.
  assert.equal(h.stage(f), 0, "not yet, while the player's answer is up");
  assert.ok(!messages(f).some((text) => /started a new quest/.test(text)));
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^You'll find the entrance/);
  assert.equal(h.stage(f), 1);
  for (const b of [BIT.KOFTIK_BRIDGE, BIT.KOFTIK_GRID, BIT.KOFTIK_MAZE, BIT.KOFTIK_TEMPLE, BIT.KOFTIK_END]) assert.ok(bit(f, b));
  assert.ok(!bit(f, BIT.KOFTIK_OUTSIDE));
  assert.ok(messages(f).some((text) => /You've started a new quest: .*Underground Pass/.test(text)));
  await until(f, "Remember, the Underground Pass is lethal.");
});

test("a level below the recommended ones gets the warning box before the offer (rsprox.com 8034ff95 t419-420)", async (t) => {
  const SKILLS = "Before starting this quest, be aware that one or more of your skill levels are lower than recommended.";
  const COMBAT = "Before starting this quest, be aware that your combat level is lower than the recommended level of 60.";
  const both = `${COMBAT} One or more of your skill levels are also lower than recommended.`;
  for (const [levels, box] of [[{ thieving: 42 }, SKILLS], [{ agility: 49 }, SKILLS], [{ combat: 20 }, COMBAT],
    [{ combat: 20, thieving: 42 }, both], [{ thieving: 50, agility: 50 }, null]]) {
    const f = actor(t, "lathas", 0, levels);
    await h.talk(f, f.npc);
    await until(f, "If my brother is to be stopped", ["I am. What's our plan?"]);
    await h.continueLine(f);
    if (box) {
      assert.equal(h.shown(f).text, box);
      assert.equal(h.stage(f), 0);
      await h.continueLine(f);
    }
    assert.deepEqual(h.shown(f), { who: "menu", text: "Yes.|No.", title: "Start the Underground Pass quest?" }, JSON.stringify(levels));
  }
});

test("No. leaves it unstarted; without 25 Ranged or Biohazard he is not asked", async (t) => {
  const f = actor(t, "lathas", 0);
  const said = await h.converse(f, () => h.talk(f, f.npc), ["I am. What's our plan?", "No."]);
  assert.ok(said.includes("PLAYER: It sounds too dangerous for me. I'd better prepare more first."));
  assert.equal(h.stage(f), 0);
  // Before Biohazard he is too busy (Wiki: Transcript:King Lathas, "Standard dialogue").
  const early = actor(t, "lathas", 0, { done: [] });
  await h.talk(early, early.npc);
  assert.equal(h.shown(early)?.text, "Leave me citizen. I'm far too busy to talk.");
  assert.ok(!messages(early).some((text) => /start this quest/.test(text)));
  const weak = actor(t, "lathas", 0, { ranged: 20 });
  await h.talk(weak, weak.npc);
  assert.equal(h.shown(weak), null);
  assert.deepEqual(messages(weak).filter((text) => /start this quest/.test(text)), [
    "You need a Ranged level of at least 25 to start this quest."]);
  // Wiki: the 25 Ranged is boostable, so a boosted 20 starts the quest's talk.
  const boosted = actor(t, "lathas", 0, { ranged: 20 });
  boosted.player.getSkillManager().setCurrentLevel(Skill.RANGED, 25, false);
  await h.talk(boosted, boosted.npc);
  assert.ok(!messages(boosted).some((text) => /Ranged level/.test(text)), "a boost meets the requirement");
});

test("Lathas completes the quest once 'For now, I thank you' is continued, then carries on (t5954-5985)", async (t) => {
  const f = actor(t, "lathas", 10, { bits: 0 });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "The adventurer returns, any news?");
  await until(f, "For now, I thank you for your help adventurer.");
  assert.equal(h.stage(f), 10);
  await h.continueLine(f);
  assert.equal(h.stage(f), 11);
  assert.ok(bit(f, BIT.KOFTIK_BRIDGE), "t5958: upass_koftik_bridge 0 -> 1");
  assert.ok(messages(f).some((text) => /completed a quest: .*Underground Pass/.test(text)));
  await until(f, "So how long do you think the repairs will take?");
  const said = await h.converse(f, () => h.continueLine(f), ["Sounds good. See you later."]);
  assert.ok(said.includes("King Lathas: Farewell adventurer. Return to me once you are ready to begin."));
});

// ---- Koftik -----------------------------------------------------------------------------------------

test("Koftik outside: stage 2 and the bridge Koftik shown as 'Anyway, head on in' shows (t182)", async (t) => {
  const f = actor(t, "outside", 1, { bits: (1 << BIT.KOFTIK_BRIDGE) | (1 << BIT.KOFTIK_GRID) });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Hello there, you must be Koftik.");
  await until(f, "No one knows...", ["Tell me more..."]);
  assert.equal(heads(f).at(-1), 4528, "caveguide1's head");
  assert.equal(h.stage(f), 1);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Anyway, head on in when you're ready/);
  assert.equal(h.stage(f), 2);
  assert.ok(!bit(f, BIT.KOFTIK_BRIDGE));
  assert.ok(bit(f, BIT.KOFTIK_GRID));
  const again = await h.converse(f, () => h.talk(f, f.npc));
  assert.deepEqual(again, ["PLAYER: Hello. What are you up to?", "Koftik: Nothing exciting, just keeping an eye out."]);
});

test("Koftik outside: 'I'll take my chances.' gets 'Very well adventurer' with chatneu3 and stage 2 (243/923505 t619)", async (t) => {
  const f = actor(t, "outside", 1, { bits: (1 << BIT.KOFTIK_BRIDGE) | (1 << BIT.KOFTIK_GRID) });
  await h.talk(f, f.npc);
  await until(f, "I'll take my chances.", ["I'll take my chances."]);
  assert.equal(expression(f), 562, "chatbored1 (rsprox.com 8034ff95 t616, c8df92f4 t2698)");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Very well adventurer. Head on in when you're ready. You'll soon come to a bridge, I will catch up with you there.");
  assert.equal(expression(f), 590, "chatneu3 (if_setanim)");
  assert.equal(h.stage(f), 2);
  assert.ok(!bit(f, BIT.KOFTIK_BRIDGE));
});

test("'I'll take my chances.' has its recorded face to Koftik outside alone", (t) => {
  const f = actor(t, "outside", 1), text = "I'll take my chances.";
  const face = (id, words = text) => {
    const line = { player: f.player, npc: { getId: () => id }, playing: { page: "Underground Pass" }, step: { player: words }, text: words };
    h.PM.emitCustomEvent("npc-dialogue:line", line);
    return line.expression;
  };
  assert.equal(face(4528), 562);
  assert.equal(face(4528, "I'll take my chances"), undefined, "the full words");
  for (const id of [4529, 4531, 9228, 4551]) assert.equal(face(id), undefined, `not to ${id}`);
});

test("Koftik at the bridge: the cloth with its box (t501), the bits on its continue (t503), the diary (t518)", async (t) => {
  const f = actor(t, "bridge", 2);
  await h.talk(f, f.npc);
  await until(f, "Charred arrows?");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Koftik gives you some cloth. It's coated in an oily substance.");
  assert.deepEqual(boxItems(f), [ITEM.CLOTH]);
  assert.equal(count(f, ITEM.CLOTH), 1);
  assert.ok(!bit(f, BIT.FOUND_BRIDGE));
  await h.continueLine(f);
  assert.ok(bit(f, BIT.FOUND_BRIDGE));
  assert.ok(bit(f, BIT.KOFTIK_OUTSIDE));
  assert.match(h.shown(f).text, /^There's plenty more cloth by the fire/);
  await until(f, "It seems to be written by the adventurer Randas.", ["What does it say?"]);
  await h.continueLine(f);
  h.ticks(f, 2);
  const strings = new Map(f.calls.filter((call) => call.name === "sendString").map((call) => [call.args[1], call.args[0]]));
  assert.equal(strings.get((BOOK << 16) | 6), "The Diary of Randas");
  assert.equal(strings.get((BOOK << 16) | 44), "It began as a whisper in my");
  assert.equal(strings.get((BOOK << 16) | 60), "Join us!");
  // t542-553: the captured "again" lines.
  f.player.getPacketSender().sendInterfaceRemoval();
  const again = await h.converse(f, () => h.talk(f, f.npc));
  assert.deepEqual(again, [
    "PLAYER: Hi Koftik.",
    "Koftik: Hello adventurer. Have you found the way across yet?",
    "PLAYER: Not yet. Got any suggestions?",
    "Koftik: I'm afraid not. It's possible that whoever was here before left something of use behind though. I had a look through their things and found some cloth along with the charred remains of some arrows.",
    "Koftik: Their stuff is by the fire if you want to have a look.",
  ]);
  assert.equal(count(f, ITEM.CLOTH), 1);
});

test("Koftik at the bridge with no room: his refusal box, and nothing found yet", async (t) => {
  const f = actor(t, "bridge", 2, { free: 0 });
  const said = await h.converse(f, () => h.talk(f, f.npc));
  assert.equal(said.at(-1), "ItemStatementDialogue: Koftik tries to give you some cloth but you don't have room for it.");
  assert.equal(count(f, ITEM.CLOTH), 0);
  assert.ok(!bit(f, BIT.FOUND_BRIDGE));
});

test("Koftik speaks as the player arrives in the lair (t3862); koftik_chat as 'Head south' shows (t3911)", async (t) => {
  const f = actor(t, "lair", 6);
  h.PM.emitCustomEvent("underground-pass:entered-lair", { player: f.player, first: true });
  h.tick(f);
  assert.equal(h.shown(f).text, "Ah, you've arrived. We've been waiting for you.");
  assert.equal(heads(f).at(-1), 4531, "caveguide5's head");
  await until(f, "You could help!");
  assert.ok(!bit(f, BIT.KOFTIK_CHAT));
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^Head south and through the tunnel/);
  assert.ok(bit(f, BIT.KOFTIK_CHAT));
  await h.continueLine(f);
  const again = await h.converse(f, () => h.talk(f, f.npc));
  assert.match(again[0], /^Koftik: Nice job killing those Paladins/);
});

test("Koftik's last box fades out, hides him and lands the player at the entrance three ticks on (t5827-5838)", async (t) => {
  const f = actor(t, "end", 10, { bits: 1 << BIT.KOFTIK_BRIDGE });
  await h.talk(f, f.npc);
  await until(f, "But what about you, adventurer?");
  await h.continueLine(f);
  assert.equal(h.shown(f).who, "StatementDialogue");
  await until(f, "At last! I've had enough of these caves.");
  const from = f.calls.length;
  const mounts = [];
  const sender = f.player.getPacketSender();
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (...args) => { mounts.push({ tick: f.tick, args }); return mount(...args); };
  await h.continueLine(f);
  const sent = () => f.calls.slice(from);
  // The box shows held (no continue) while the screen fades.
  assert.ok(sent().some((call) => call.name === "sendString" && /^Koftik leads you back through the winding caverns/.test(call.args[0])));
  assert.deepEqual(mounts.map((m) => [m.args[1], m.args[3]?.postScripts?.[0]?.args]), [[174, [0, 255, 0, 0, 50]]], "fade_overlay to black");
  assert.ok(!bit(f, BIT.KOFTIK_END));
  h.ticks(f, 3);
  assert.ok(bit(f, BIT.KOFTIK_END));
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [2481, 9717, 0]);
  h.tick(f);
  assert.deepEqual(mounts.at(-1).args[3]?.postScripts?.[0]?.args, [0, 0, 0, 255, 50], "t5831: fade from black");
});

test("the fade out of Koftik's caves stays up until his box closes (rsprox.com 8034ff95 t3741-3748)", async (t) => {
  const ATMOSPHERE = (161 << 16) | 1;
  const ways = {
    Continue: (f) => h.continueLine(f),
    "a walk": async (f) => { await f.connection.dispatch([{ type: "move", worldX: 2480, worldY: 9717, modifierFlags: 0, run: false }]); h.tick(f); },
    "a teleport": (f) => { f.player.moveTo(new core.Location(3222, 3218, 0)); h.ticks(f, 2); },
    "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); h.ticks(f, 2); },
  };
  for (const [way, leave] of Object.entries(ways)) {
    const f = actor(t, "end", 10, { bits: 1 << BIT.KOFTIK_BRIDGE });
    await h.talk(f, f.npc);
    await until(f, "At last! I've had enough of these caves.");
    await h.continueLine(f);
    h.ticks(f, 14);
    const faded = () => f.player.getPacketSender().getSubInterfaceAt(ATMOSPHERE)?.groupId === 174;
    assert.ok(faded(), `${way}: still up after ten ticks of the box`);
    await leave(f);
    assert.equal(faded(), false, `${way}: gone with the box`);
  }
});

// ---- the paladins -----------------------------------------------------------------------------------

test("A paladin with fewer than 7 free slots: the double box, nothing given (t3396)", async (t) => {
  const f = actor(t, "paladin", 5, { free: 6 });
  const said = await h.converse(f, () => h.talk(f, f.npc));
  assert.equal(said.at(-1), "DoubleItemStatementDialogue: The Paladin tries to give you some supplies but you don't have enough room to take them.");
  assert.ok(!bit(f, BIT.PALADIN_FOOD));
  assert.equal(count(f, ITEM.MEAT_PIE), 0);
});

test("The paladin's supplies and paladin_food go with the box (t3435); then 'Hello again' in each one's name (t3509)", async (t) => {
  const f = actor(t, "paladin", 5);
  await h.talk(f, f.npc);
  await until(f, "Nor were we traveller.");
  assert.equal(heads(f).at(-1), 9210, "upass_paladin1's head");
  await until(f, "Anyway, you've done well");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "The Paladin gives you some supplies.");
  assert.deepEqual(boxItems(f), [ITEM.ATTACK_2, ITEM.MEAT_PIE]);
  assert.ok(bit(f, BIT.PALADIN_FOOD));
  for (const [id, n] of [[ITEM.MEAT_PIE, 2], [ITEM.STEW, 1], [ITEM.BREAD, 2], [ITEM.ATTACK_2, 1], [ITEM.PRAYER_2, 1]]) assert.equal(count(f, id), n);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Great, thanks a lot.");
  await h.continueLine(f);
  const harry = h.spawn(f, SPAWN.harry, [2423, 9718, 0]);
  await h.talk(f, harry);
  assert.deepEqual(h.shown(f), { who: "Sir Harry", text: "Hello again traveller. You should consider leaving this place. Let us handle things here.", npcId: 9212 });
});

// ---- the dwarves ------------------------------------------------------------------------------------

test("Niloof: stage 7 as 'She lives on the platforms above' shows (t4104); his food and dwarf_food with the box (t4112)", async (t) => {
  const f = actor(t, "niloof", 6);
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Back away! Back away! Wait... you're human!");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "That's right, I'm on a quest for King Lathas. I need to find a way through these caverns.");
  await until(f, "Seek out the witch");
  assert.equal(h.stage(f), 6);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "She lives on the platforms above, we dare not go there. Here, take some food to aid your journey.");
  assert.equal(h.stage(f), 7);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "The dwarf gives you some food.");
  assert.deepEqual(boxItems(f), [ITEM.MEAT_PIZZA, ITEM.MEAT_PIE]);
  assert.ok(bit(f, BIT.DWARF_FOOD));
  assert.equal(count(f, ITEM.MEAT_PIZZA), 1);
  assert.equal(count(f, ITEM.MEAT_PIE), 2);
  const rest = await h.converse(f, () => h.continueLine(f));
  assert.deepEqual(rest.slice(-2), ["PLAYER: Thanks. Take care.", "Niloof: You too."]);
});

test("Klank hands his gauntlets over once, also after the joke (t4147-4170); then his 'again' lines", async (t) => {
  const f = actor(t, "klank", 7);
  await h.talk(f, f.npc);
  await until(f, "Anyway, I have something that might help you.", ["No wonder their breath is so bad!"]);
  await until(f, "Klank gives you some gauntlets.");
  assert.deepEqual(boxItems(f), [ITEM.GAUNTLETS]);
  assert.equal(count(f, ITEM.GAUNTLETS), 1);
  await h.converse(f, () => h.continueLine(f));
  const again = await h.converse(f, () => h.talk(f, f.npc), ["Take care Klank."]);
  assert.equal(again[0], "PLAYER: Hello Klank.");
  assert.equal(count(f, ITEM.GAUNTLETS), 1);
});

test("Kamen's brew: two message boxes, the cry overhead and +1 Strength / -4 Agility with the second (t5199-5201)", async (t) => {
  const f = actor(t, "kamen", 7, { bits: 1 << BIT.DWARF_FOOD });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Hi there, you okay?");
  await until(f, "Here you go... Hic!", ["Okay then."]);
  await h.continueLine(f);
  assert.deepEqual([h.shown(f).who, h.shown(f).text], ["StatementDialogue", "You take a sip of brew from Kamen's glass..."]);
  const chat = [];
  const force = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text) => { chat.push(text); return force(text); };
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "...it tastes horrific and burns your throat.");
  assert.deepEqual(chat, ["Aaarrgghh!"]);
  const skills = f.player.getSkillManager();
  assert.equal(skills.getCurrentLevel(Skill.STRENGTH), 61);
  assert.equal(skills.getCurrentLevel(Skill.AGILITY), 69);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Ha ha! I warned you that it's strong stuff. A good meal may sober you up a bit. I could part with some food for a few coins.");
  assert.equal(heads(f).at(-1), 4553);
});

// ---- the slaves and the Voice -----------------------------------------------------------------------

test("Each slave says his own lines with his own head (t2498)", async (t) => {
  const f = actor(t, "slaves", 4, { spawn: SPAWN.slave2 });
  const said = await h.converse(f, () => h.talk(f, f.npc));
  assert.equal(said[0], "PLAYER: Hi.");
  assert.match(said[1], /^Slave: Blood, blood\.\.\. never enough blood/);
  assert.equal(heads(f).at(-1), 9203);
});

test("The Mysterious Voice is an npc_say line in the pass from the bridge on (t653: 'Mysterious Voice|Hear me...')", async (t) => {
  const f = actor(t, "bridge", 3, { spawn: null });
  const lines = require("../data/definitions/npc-dialogues.json")["Underground Pass"].variants[Talk.V.VOICE]
    .flatMap((step) => step.type === "line" ? [step.text] : []);
  assert.equal(lines.length, 12);
  const random = Math.random;
  Math.random = () => 0; // the roll passes and the first line is picked
  t.after(() => { Math.random = random; });
  const voice = () => {
    f.messages.length = 0;
    require("../dist/game/model/areas/AreaManager").AreaManager.process(f.player); // the pass's Area, as Player.process runs it
    return f.messages.filter((m) => m.type !== undefined).map((m) => [m.type, m.text]);
  };
  assert.deepEqual(voice(), [[h.core.ChatType.NPC_SAY, "Mysterious Voice|Join us..."]]);
  // Before the bridge falls, and outside the pass: nothing.
  h.quest().setStage(f.player, 2);
  assert.deepEqual(voice(), []);
  // Once the doll is in the pit (stage 10) the voices stop: none in the pass after t5752 (last at t5675), and
  // Koftik's "But they've stopped" (t5798).
  h.quest().setStage(f.player, 10);
  assert.deepEqual(voice(), []);
  h.quest().setStage(f.player, 3);
  f.player.setLocation(new core.Location(2435, 3314, 0));
  assert.deepEqual(voice(), []);
});

test("Every slave plays his own variant (cave_slave1-7, t2498-2769); the grid and maze Koftiks theirs (t771, t3127)", async (t) => {
  const firsts = [
    [8677, "Slave: Eating me... they keep eating me!"], [9203, "Slave: Blood, blood..."], [9204, "Slave: Oh yes, you're a fine one."],
    [9205, "Slave: Mwaarrr fnnntchh."], [9206, "Slave: Kill the villagers"], [9207, "Slave: Danger, everywhere danger!"],
    [9208, "Slave: What's that... Is that a dagger"],
  ];
  for (const [id, line] of firsts) {
    const f = actor(t, "slaves", 4, { spawn: id });
    const said = await h.converse(f, () => h.talk(f, f.npc));
    assert.ok(said[1].startsWith(line), `${id}: ${said[1]}`);
    assert.equal(heads(f).at(-1), id);
  }
  const grid = actor(t, "bridge", 3, { spawn: 4530, bits: 1 << BIT.KOFTIK_MAZE });
  const g = await h.converse(grid, () => h.talk(grid, grid.npc));
  assert.deepEqual(g.slice(0, 2), ["PLAYER: Hello Koftik.", "Koftik: Do you hear them? The voices tell me things."]);
  assert.equal(heads(grid).at(-1), 4530);
  const maze = actor(t, "bridge", 4, { spawn: 8977 });
  const m = await h.converse(maze, () => h.talk(maze, maze.npc));
  assert.equal(m[0], "Koftik: The voices, they've been telling me things...");
  assert.equal(heads(maze).at(-1), 8977);
});

test("Kamen's sip at 70/70 Strength boosts it to 71 and sends both stats to the client (t5201)", async (t) => {
  const f = actor(t, "kamen", 7, { bits: 1 << BIT.DWARF_FOOD });
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(Skill.STRENGTH, 70);
  skills.setCurrentLevel(Skill.STRENGTH, 70, false);
  skills.setMaxLevels(Skill.AGILITY, 1);
  skills.setCurrentLevel(Skill.AGILITY, 1, false);
  const sent = [];
  const sender = f.player.getPacketSender();
  const sendSkill = sender.sendSkill.bind(sender);
  sender.sendSkill = (skill, ...rest) => { sent.push([skill.getIndex?.() ?? skill, skills.getCurrentLevel(skill)]); return sendSkill(skill, ...rest); };
  await h.talk(f, f.npc);
  await until(f, "Here you go... Hic!", ["Okay then."]);
  await h.continueLine(f);
  sent.length = 0;
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "...it tastes horrific and burns your throat.");
  assert.equal(skills.getCurrentLevel(Skill.STRENGTH), 71);
  assert.equal(skills.getCurrentLevel(Skill.AGILITY), 0);
  assert.deepEqual(sent, [[Skill.STRENGTH.getIndex(), 71], [Skill.AGILITY.getIndex(), 0]]);
});

test("Refusing Kamen's brew, 'Okay then.' to his meal is the food sale, not the sip; 'No thanks.' ends it", async (t) => {
  const f = actor(t, "kamen", 7, { bits: 1 << BIT.DWARF_FOOD });
  f.player.getInventory().add(new core.Item(995, 100), false);
  const said = await h.converse(f, () => h.talk(f, f.npc), ["No thanks.", "Okay then."]);
  const from = said.indexOf("Kamen: Well maybe a good meal? I could part with some food for a few coins.");
  assert.ok(from > 0, JSON.stringify(said));
  assert.deepEqual(said.slice(from + 1).filter((line) => !line.startsWith("MENU")), [
    "PLAYER: Okay then.",
    "Kamen: 75 coins pleashe.",
    "DoubleItemStatementDialogue: The dwarf gives you some food.",
    "Kamen: Enjoy.",
  ]);
  assert.ok(!said.includes("Kamen: Here you go... Hic!"));
  assert.equal(count(f, 995), 25);
  assert.equal(count(f, ITEM.STEW), 1);
  assert.equal(count(f, ITEM.MEAT_PIE), 1);
  assert.equal(count(f, ITEM.BREAD), 1, "Wiki (Kamen): meat pie, bread and stew");

  const no = actor(t, "kamen", 7, { bits: 1 << BIT.DWARF_FOOD });
  const refused = await h.converse(no, () => h.talk(no, no.npc), ["No thanks.", "No thanks."]);
  assert.deepEqual(refused.slice(-2), ["PLAYER: No thanks.", "Kamen: Well come back any time."]);
  assert.ok(!refused.includes("Kamen: Here you go... Hic!"));
});

// ---- Koftik after the quest ------------------------------------------------------------------------

test("Koftik outside after the quest: his own page's lines; a lost Iban's staff is handed back once (Wiki: Koftik)", async (t) => {
  const STAFF = 1409;
  // Stage 10: the quest page's "Have you informed the king about Iban?".
  const before = actor(t, "outside", 10);
  await h.talk(before, before.npc);
  await until(before, "Always a pleasure. Have you informed the king about Iban?");

  const kept = actor(t, "outside", 11);
  kept.player.getInventory().add(new core.Item(STAFF, 1), false);
  await h.talk(kept, kept.npc);
  assert.equal(h.shown(kept).text, "Hello Koftik.");
  await until(kept, "I'm good... just keeping an eye out.");
  await h.continueLine(kept);
  for (let i = 0; i < 4; i++) h.tick(kept);
  assert.ok(!kept.said.some((line) => /found this by the way/.test(line)), "no second staff while one is held");
  assert.equal(count(kept, STAFF), 1);

  // An upgraded (u) staff counts as the staff: no replacement.
  const upgraded = actor(t, "outside", 11);
  upgraded.player.getInventory().add(new core.Item(12658, 1), false);
  await h.talk(upgraded, upgraded.npc);
  await until(upgraded, "I'm good... just keeping an eye out.");
  await h.continueLine(upgraded);
  for (let i = 0; i < 4; i++) h.tick(upgraded);
  assert.ok(!upgraded.said.some((line) => /found this by the way/.test(line)), "the (u) staff is the staff");

  // A lost staff comes back broken (Wiki: Iban's staff, Reobtaining), to be repaired by the Dark Mage.
  const BROKEN = 1410;
  const lost = actor(t, "outside", 11);
  await h.talk(lost, lost.npc);
  await until(lost, "I found this by the way. I guess you'll be wanting it back.");
  await until(lost, "Koftik gives you a staff.");
  assert.deepEqual(boxItems(lost), [BROKEN]);
  assert.equal(count(lost, BROKEN), 1);
  assert.equal(count(lost, STAFF), 0);
  await until(lost, "Thanks Koftik.");
});

// ---- review fixes (#7490) ------------------------------------------------------------------------------------------
test("A robed player's 'Hi.' gets one of the disciples' four answers (Wiki transcript)", async (t) => {
  const ROBE_TOP = 1035, ROBE_BOTTOM = 1033;
  const answers = ["Iban is our father, our guide. Soon he will rule all life.", "Som Molica Aniul Demonte.",
    "Hail the great one, my lord Iban. I die for you again and again.", "Succumb to the might of Iban, the ruler of this world."];
  const f = actor(t, "lair", 7, { spawn: 9220 });
  for (const id of [ROBE_TOP, ROBE_BOTTOM]) {
    const slot = core.ItemDefinition.forId(id).getEquipmentType?.()?.getSlot?.();
    f.player.getEquipment().setItem(slot ?? (id === ROBE_TOP ? core.Equipment.BODY_SLOT : core.Equipment.LEG_SLOT), new core.Item(id, 1));
  }
  const said = await h.converse(f, () => h.talk(f, f.npc));
  assert.equal(said[0], "PLAYER: Hi.");
  assert.ok(said.slice(1).some((line) => answers.some((text) => line.endsWith(text))), JSON.stringify(said));
});

test("Niloof at stage 8 without the doll hands it and the book back (Wiki transcript, 'Returning to Niloof')", async (t) => {
  const DOLL = 1492, JOURNAL = 1494;
  const f = actor(t, "niloof", 8);
  const said = await h.converse(f, () => h.talk(f, f.npc));
  assert.ok(said.includes("PLAYER: I found a strange doll, but I've lost it."), JSON.stringify(said));
  assert.equal(count(f, DOLL), 1);
  assert.equal(count(f, JOURNAL), 1);

  // With both, he hears about the doll and gives nothing.
  const g = actor(t, "niloof", 8);
  g.player.getInventory().add(new core.Item(DOLL, 1), false);
  g.player.getInventory().add(new core.Item(JOURNAL, 1), false);
  const shown = await h.converse(g, () => h.talk(g, g.npc));
  assert.ok(shown.includes("PLAYER: Niloof, I found the witch's house."), JSON.stringify(shown));
  assert.equal(count(g, DOLL), 1);
  assert.equal(count(g, JOURNAL), 1);
});

test("The Mysterious Voice keeps to the pass: none in the Stronghold Slayer Cave north of it", async (t) => {
  const f = actor(t, "bridge", 3, { spawn: null });
  const random = Math.random;
  Math.random = () => 0;
  t.after(() => { Math.random = random; });
  f.player.setLocation(new core.Location(2431, 9806, 0));
  f.messages.length = 0;
  require("../dist/game/model/areas/AreaManager").AreaManager.process(f.player);
  assert.deepEqual(f.messages.filter((m) => m.type !== undefined), []);
  const { inPass } = require("../plugins/quests/undergroundpass/Common.UndergroundPass");
  assert.equal(inPass(new core.Location(2431, 9806, 0)), false);
  assert.equal(inPass(new core.Location(2448, 9716, 0)), true);
  assert.equal(inPass(new core.Location(2336, 9794, 0)), true, "the lower lair");
});

test("the hand-in: the recorded scroll (the doll, its lines) and the quest's items gone, the rewards kept (Wiki)", async (t) => {
  const f = actor(t, "lathas", 10, { bits: 0, free: 28 });
  const inv = f.player.getInventory();
  const sender = f.player.getPacketSender();
  const positions = [];
  const position = sender.sendInterfacePosition?.bind(sender);
  sender.sendInterfacePosition = (...args) => { positions.push(args.slice(0, 3)); return position?.(...args); };
  const questItems = [1481, 1485, 1486, 1487, 1488, 1491, 1492, 1493, 1496, 1497, 1498, 1499, 1500, 1501, 1502];
  for (const id of [...questItems, ITEM.OLD_JOURNAL, ITEM.GAUNTLETS]) inv.add(new core.Item(id, 1), false);
  await h.talk(f, f.npc);
  await until(f, "For now, I thank you for your help adventurer.");
  await h.continueLine(f);
  assert.equal(h.stage(f), 11);
  for (const id of questItems) assert.equal(count(f, id), 0, `item ${id} removed`);
  assert.equal(count(f, ITEM.GAUNTLETS), 1, "Klank's gauntlets stay");
  assert.equal(count(f, ITEM.OLD_JOURNAL), 1, "the history of Iban stays (rsprox.com 8034ff95 t3852, c8df92f4 t5875)");
  await until(f, "So how long do you think the repairs will take?");
  await h.converse(f, () => h.continueLine(f), ["Sounds good. See you later."]);
  for (let i = 0; i < 4; i++) h.tick(f);
  const model = f.calls.find((call) => call.name === "sendItemOnInterfaces" && call.args[0] === ((153 << 16) | 5));
  assert.equal(model?.args[1], 1492, "the doll on the scroll (t5958)");
  assert.deepEqual(positions.at(-1), [(153 << 16) | 5, 78, 128], "placed at (78, 128)");
  const strings = f.calls.filter((call) => call.name === "sendString").map((call) => String(call.args[0]));
  assert.ok(strings.includes("Use of the Iban Blast spell") && strings.includes("Iban's Staff"));
  assert.ok(!strings.includes("Klank's gauntlets"));
});

for (const group of [217, 231]) {
  test(`queued replies to ${group} leave a native replacement usable immediately and after a tick`, async (t) => {
    for (const wait of [0, 1]) {
      const f = actor(t, "lathas", 0);
      await h.talk(f, f.npc);
      if (group === 231) await h.continueLine(f);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), group);
      const reply = { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 };
      const click = { type: "widget_action", widgetId: reply.widgetId, groupId: group, childId: reply.widgetId & 65535,
        buttonNum: 1, slot: reply.childIndex, itemId: -1 };
      await f.connection.dispatch([click, reply]);
      const line = group === 217 ? new core.PlayerDialogue(0, "Replacement", 567)
        : new core.NpcDialogue(0, SPAWN.lathas, "Replacement", 568);
      const manager = f.player.getDialogueManager();
      manager.startDialogues(new core.DialogueChainBuilder().add(line));
      if (wait) h.tick(f);
      else f.connection.processTurnPackets();
      assert.equal(manager.getCurrent(), line);
      await h.continueLine(f);
      assert.notEqual(manager.getCurrent(), line);
    }
  });
}

test("malformed Klank flag selects the first gift without hook errors", async (t) => {
  const f = actor(t, "klank", 7);
  f.player.setAttribute("quest.underground_pass.klank_gauntlets", { toString: null });
  const errors = t.mock.method(console, "error", () => {});
  await h.talk(f, f.npc);
  assert.equal(errors.mock.callCount(), 0);
  await until(f, "Anyway, I have something that might help you.", ["No wonder their breath is so bad!"]);
  await until(f, "Klank gives you some gauntlets.");
  assert.equal(count(f, ITEM.GAUNTLETS), 1);
  assert.equal(errors.mock.callCount(), 0);
});

test("decimal saves keep Klank's gift claimed without gauntlets", async (t) => {
  for (const flag of ["1", "0001", 1, "0", " 1 ", "+1", "-1", "1.5", "0x1", "1e0", "", [1], 2]) {
    const f = actor(t, "klank", 7);
    f.player.setAttribute("quest.underground_pass.klank_gauntlets", flag);
    await h.talk(f, f.npc);
    assert.equal(h.shown(f).text, ["1", "0001", 1].includes(flag) ? "Hello Klank." : "Hello my good man.");
    assert.equal(count(f, ITEM.GAUNTLETS), 0);
  }
});
