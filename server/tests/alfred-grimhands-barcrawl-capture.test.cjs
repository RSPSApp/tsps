// Run after `yarn build`: node --test tests/alfred-grimhands-barcrawl-capture.test.cjs
//
// Alfred Grimhand's Barcrawl against Bandit-HaxUnit's rsprox capture AlfredGrimhandsBarcrawl (rev 243; the ticks in the
// names are its ticks): the guard's start, the card's Read, all ten bars in the recorded order with varp 77's bit on
// each signing tick, the "too drunk" Read and the hand-in. Real Player, PlayerSession and ClientConnection, the real
// plugins, cache and map (the between-a-rock harness): talks and clicks are packets and each tick runs as
// World.process does. What the chatbox showed is read off the packet sender: each line's head, expression and text.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const CARD = 455;
const COINS = 995;
const VARP = 77;
const PROGRESS = 13714;
const AUTO_SMASH = 5668;
const BUSY = 12393;
const GUARD = 5227;
const GUARD_HEAD = 7724;
const GUARD_TILE = [2543, 3567, 0];
const GUARD_STAND = [2543, 3568, 0];
const PLAYER = "player";

/** The bars in the capture's order: NPC, its tile and the player's as the talk opened, varp 77 after its signature, its lines. */
const BARS = [
  {
    npc: 1312, at: [3226, 3399, 0], stand: [3226, 3398, 0], varp: 9, say: 567, signTick: 9,
    lines: [[1312, 611, "Oh no not another of you guys. These barbarian barcrawls cause too much damage to my bar."],
      [1312, 589, "You're going to have to pay 50 gold for the Uncle Humphrey's Gutrot."]],
  },
  {
    npc: 1310, at: [3275, 3488, 0], stand: [3278, 3488, 0], varp: 521, say: 588, signTick: 9,
    lines: [[1310, 590, "Ah, there seems to be a fair few doing that one these days. My supply of Olde Suspiciouse is starting to run low, it'll cost you 10 coins."]],
  },
  {
    npc: 1315, at: [2954, 3374, 0], stand: [2956, 3372, 0], varp: 2569, say: 567, signTick: 10,
    lines: [[1315, 605, "Heehee, this'll be fun!"],
      [1315, 594, "You'll be after our Hand of Death cocktail, then. Lots of expensive parts to the cocktail, though, so it will cost you 70 coins."]],
  },
  {
    npc: 1313, at: [3045, 3257, 0], stand: [3045, 3256, 0], varp: 6665, say: 567, signTick: 0,
    lines: [[1313, 575, "Are you sure? You look a bit skinny for that."], [PLAYER, 588, "Just give me whatever I need to drink here."],
      [1313, 567, "Ok one Black Skull Ale coming up, 8 coins please."]],
  },
  {
    npc: 13655, at: [2925, 3143, 0], stand: [2926, 3143, 0], varp: 7689, say: 588, signTick: 6,
    lines: [[13655, 590, "Ah, you'll be wanting some Ape Bite Liqueur then. It's got a lovely banana taste, and it'll only cost you 7 coins."]],
  },
  {
    npc: 1314, at: [2797, 3155, 0], stand: [2794, 3155, 0], varp: 7721, say: 567, signTick: 10,
    lines: [[1314, 568, "Haha time to be breaking out the old Supergrog. That'll be 15 coins please."]],
  },
  {
    npc: 1319, at: [2575, 3321, 0], stand: [2574, 3320, 0], varp: 7849, say: 567, signTick: 10,
    lines: [[1319, 568, "Fancy a bit of Heart Stopper then do you? It'll only be 8 coins."]],
  },
  {
    npc: 1318, at: [2690, 3493, 0], stand: [2690, 3492, 0], varp: 8105, say: 567, signTick: 10,
    lines: [[1318, 589, "Oh you're a barbarian then. Now which of these barrels contained the Liverbane Ale? That'll be 18 coins please."]],
  },
  {
    npc: 6531, at: [2480, 3490, 1], stand: [2480, 3489, 1], varp: 8121, say: 588, signTick: 6,
    lines: [[6531, 590, "Ah, you've come to the best stop on your list! I'll give you my famous Fire Toad Blast! It'll cost you 10 coins."]],
  },
  {
    npc: 1320, at: [2557, 3080, 0], stand: [2556, 3080, 0], varp: 8185, say: 567, signTick: 10,
    lines: [[1320, 568, "I suppose you'll be wanting some Fire Brandy. That'll cost you 12 coins."]],
  },
];

let core;
const quest = () => QuestRuntime.questNamed("Alfred Grimhand's Barcrawl");

before(async () => {
  core = await H.boot();
  for (const [x, y] of [GUARD_TILE, ...BARS.map((bar) => bar.at)]) core.RegionManager.loadMapFiles(x, y);
});
after(H.shutdown);

/** A player on `tile` with `items`, whose chatbox lines are logged as [head, expression, text]. */
function actor(t, tile, items = []) {
  const f = H.actor(t, { at: tile, items });
  const sender = f.player.getPacketSender();
  f.lines = [];
  f.typed = [];
  let head = null;
  let anim = null;
  const wrap = (name, fn) => {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { fn(...args); return original(...args); };
  };
  wrap("sendNpcHeadOnInterface", (npcId) => { head = npcId; });
  wrap("sendPlayerHeadOnInterface", () => { head = PLAYER; });
  wrap("sendInterfaceAnimation", (uid, id) => { if ((uid & 0xffff) === 2) anim = id; });
  wrap("sendString", (text, uid) => {
    if ((uid & 0xffff) !== 6 || ![231, 217].includes(uid >>> 16)) return;
    // Live keeps the Rusty Anchor's double space ("Are you sure?  You"); the chat layout here collapses it.
    f.lines.push({ tick: f.tick, head, anim, text: String(text).replace(/<br>/g, " ").replace(/ {2,}/g, " ") });
  });
  wrap("sendTypedMessage", (type, text) => { f.typed.push({ tick: f.tick, type, text }); });
  return f;
}

const varp = (f) => f.player.getPacketSender().getVarp(VARP);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const said = (f, from = 0) => f.lines.slice(from).map((line) => [line.head, line.anim, line.text]);
const typed = (f, text) => f.typed.find((entry) => entry.text === text);

/** Continues every line until the chatbox is clear. */
async function finish(f) {
  await H.finishChat(f);
}

test("the guard's start: heads, expressions and the card's box, varp 77 and the progress varbit on its tick [38-90]", async (t) => {
  const f = actor(t, GUARD_STAND);
  const guard = H.spawn(f, GUARD, GUARD_TILE);
  await H.talk(f, guard);
  await H.until(f, "I want some money.");
  await H.choose(f, "I want some money.");
  await finish(f);
  assert.deepEqual(said(f), [
    [GUARD_HEAD, 588, "Oi, whaddya want?"],
    [PLAYER, 588, "I want some money."],
    [GUARD_HEAD, 614, "Do I look like a bank to you?"],
  ]);

  let from = f.lines.length;
  await H.talk(f, guard);
  await H.until(f, "I want to come through this gate.");
  await H.choose(f, "I want to come through this gate.");
  await H.until(f, "Hmm, yep");
  await H.choose(f, "Hmm, yep you've got me there.");
  await finish(f);
  assert.deepEqual(said(f, from), [
    [GUARD_HEAD, 588, "Oi, whaddya want?"],
    [PLAYER, 588, "I want to come through this gate."],
    [GUARD_HEAD, 589, "Barbarians only. Are you a barbarian? You don't look like one."],
    [PLAYER, 610, "Hmm, yep you've got me there."],
  ]);
  assert.equal(quest().getStage(f.player), 0);

  from = f.lines.length;
  await H.talk(f, guard);
  await H.until(f, "I want to come through this gate.");
  await H.choose(f, "I want to come through this gate.");
  await H.until(f, "Hmm, yep");
  await H.choose(f, "Looks can be deceiving, I am in fact a barbarian.");
  await H.until(f, "I have the perfect challenge for you");
  assert.equal(varp(f), 0);
  await H.continueLine(f);
  const box = f.player.getDialogueManager().getCurrent();
  assert.equal(H.shown(f).text, "The guard hands you a Barcrawl card.");
  assert.equal(box.getItemId?.(), CARD, "the box shows the card");
  assert.equal(varp(f), 1, "varp 77 started with the box");
  assert.equal(varbit(f, PROGRESS), 1);
  assert.equal(f.player.getInventory().getAmount(CARD), 1);
  await finish(f);
  assert.deepEqual(said(f, from), [
    [GUARD_HEAD, 588, "Oi, whaddya want?"],
    [PLAYER, 588, "I want to come through this gate."],
    [GUARD_HEAD, 589, "Barbarians only. Are you a barbarian? You don't look like one."],
    [PLAYER, 592, "Looks can be deceiving, I am in fact a barbarian."],
    [GUARD_HEAD, 593, "If you're a barbarian you need to be able to drink like one. We barbarians like a good drink."],
    [GUARD_HEAD, 569, "I have the perfect challenge for you... The Alfred Grimhand Barcrawl! First completed by Alfred Grimhand."],
    [GUARD_HEAD, 590, "Take that card to each of the bars named on it. The bartenders will know what it means. We're kinda well known."],
    [GUARD_HEAD, 590, "They'll give you their strongest drink and sign your card. When you've done all that, we'll be happy to let you in."],
  ]);

  from = f.lines.length;
  await H.talk(f, guard);
  await finish(f);
  assert.deepEqual(said(f, from), [
    [GUARD_HEAD, 554, "So, how's the Barcrawl coming along?"],
    [PLAYER, 610, "I haven't finished it yet."],
    [GUARD_HEAD, 588, "Well come back when you have, you lightweight."],
  ]);
});

test("the card's Read opens the message scroll with the recorded lines, busy while it is open [98-101, 461]", async (t) => {
  const f = actor(t, GUARD_STAND, [CARD]);
  quest().setStage(f.player, 1);
  f.player.setAttribute("alfred-grimhands-barcrawl:bars", (1 << 0) | (1 << 6));
  const strings = [];
  const sender = f.player.getPacketSender();
  const original = sender.sendString.bind(sender);
  sender.sendString = (text, uid) => { strings.push([uid & 0xffff, text]); return original(text, uid); };
  const scroll = core.CacheDefinitions.getInterfaceId("messagescroll");
  await H.itemOption(f, CARD, "Read");
  assert.deepEqual(strings.filter(([, text]) => text !== undefined).map(([, text]) => text), [
    "", "<col=ffffff>The Official Alfred Grimhand Barcrawl!", " ",
    "<col=00ff00>Blue Moon Inn - Completed!",
    "<col=7f0000>Blurberry's Bar (Gnome Stronghold)",
    "<col=7f0000>Dead Man's Chest (Brimhaven)",
    "<col=7f0000>Dragon Inn (Yanille)",
    "<col=7f0000>Flying Horse Inn (Ardougne)",
    "<col=7f0000>Forester's Arms (Seers' Village)",
    "<col=00ff00>Jolly Boar Inn - Completed!",
    "<col=7f0000>Karamja Spirits Bar (Musa Point)",
    "<col=7f0000>Rising Sun Inn (Falador)",
    "<col=7f0000>Rusty Anchor Inn (Port Sarim)",
    " ", "",
  ]);
  assert.ok(H.callsNamed(f, "sendClientScript").some((call) => call.args[0] === 2524), "toplevel_mainmodal_open");
  assert.ok(H.callsNamed(f, "sendInterface").some((call) => call.args[0] === scroll), "the scroll opens");
  assert.equal(varbit(f, BUSY), 1);
  await f.connection.dispatch([{ type: "interface_close" }]);
  H.tick(f);
  assert.equal(varbit(f, BUSY), 0, "busy clears when it closes");
});

test("all ten bars in the recorded order: lines, expressions, varp 77's bit on each signing tick, then the too-drunk Read and the hand-in [159-1403]", async (t) => {
  const f = actor(t, GUARD_STAND, [CARD, [COINS, 208]]);
  quest().setStage(f.player, 1);
  f.player.setAttribute("alfred-grimhands-barcrawl:bars", 0);
  H.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varp(f), 1);
  for (const bar of BARS) {
    f.player.moveTo(new core.Location(...bar.stand));
    H.ticks(f, 2);
    const npc = H.spawn(f, bar.npc, bar.at);
    await H.talk(f, npc);
    // Each bar's own greeting and menu, until its Barcrawl line (Blurberry has none).
    for (let i = 0; i < 6 && !/^I'm doing Alfred/.test(f.lines.at(-1)?.text ?? ""); i++) {
      const menu = H.shown(f);
      if (menu?.who === "menu") {
        const option = menu.text.split(" | ").find((text) => /Grimhands? Barcrawl|Grimhand's barcrawl/i.test(text));
        await H.choose(f, option ?? menu.text.split(" | ").find((text) => /What do you serve|What's on the menu/.test(text)));
      } else await H.continueLine(f);
    }
    const from = f.lines.length - 1;
    assert.deepEqual(said(f, from)[0], [PLAYER, bar.say, "I'm doing Alfred Grimhand's Barcrawl."], `${bar.npc}: the player's line`);
    for (let i = 0; i < bar.lines.length; i++) await H.continueLine(f);
    assert.deepEqual(said(f, from + 1), bar.lines, `${bar.npc}: the bartender's lines`);
    const before = varp(f);
    await H.continueLine(f); // the price line: the drink starts on this tick
    const start = f.tick;
    let signedAt = varp(f) !== before ? 0 : -1;
    for (let i = 1; i <= 14; i++) {
      H.tick(f);
      if (signedAt < 0 && varp(f) !== before) signedAt = f.tick - start;
    }
    assert.equal(signedAt, bar.signTick, `${bar.npc}: varp 77 moves on the signing tick`);
    assert.equal(varp(f), bar.varp, `${bar.npc}: varp 77`);
    await finish(f);
  }
  assert.equal(f.player.getInventory().getAmount(COINS), 0, "208 coins in all");

  // The Read with all ten signed: a game message, and varp 77's bit 2 (tick 1327).
  await H.itemOption(f, CARD, "Read");
  assert.ok(f.messages.some((message) => message.text === "You are too drunk to be able to read the barcrawl card."));
  assert.equal(varp(f), 8189);

  // The hand-in [1387-1403].
  f.player.moveTo(new core.Location(...GUARD_STAND));
  H.ticks(f, 2);
  const guard = H.spawn(f, GUARD, GUARD_TILE);
  const from = f.lines.length;
  await H.talk(f, guard);
  await H.continueLine(f);
  assert.equal(varp(f), 8189, "not before the player's line is continued");
  await H.continueLine(f);
  assert.equal(H.shown(f).text, "You give the card to the barbarian.");
  assert.equal(f.player.getDialogueManager().getCurrent().getItemId?.(), CARD);
  assert.equal(varp(f), 2, "varp 77 is 2 with the box");
  assert.equal(varbit(f, PROGRESS), 2);
  assert.equal(f.player.getInventory().getAmount(CARD), 0);
  await H.until(f, "Yes please, I want to smash my vials.");
  await H.choose(f, "Yes please, I want to smash my vials.");
  assert.equal(varbit(f, AUTO_SMASH), 0);
  await H.continueLine(f);
  assert.equal(varbit(f, AUTO_SMASH), 1, "on as the player's line is continued");
  await finish(f);
  assert.deepEqual(said(f, from), [
    [GUARD_HEAD, 554, "So, how's the Barcrawl coming along?"],
    [PLAYER, 575, "I tink I jusht 'bout done dem all... but I losht count..."],
    [GUARD_HEAD, 569, "Yep that seems fine, you can come in now. I never learned to read, but you look like you've drunk plenty. Also, one more thing..."],
    [GUARD_HEAD, 569, "Since you drink like a barbarian, I can show you how to smash your vials when you finish them. Do you want to do that?"],
    [PLAYER, 567, "Yes please, I want to smash my vials."],
    [GUARD_HEAD, 568, "It's all part of drinking like a barbarian! Okay, you will now smash your vials as you drink your potions."],
  ]);
  assert.ok(!f.messages.some((message) => /Vial smashing/.test(message.text)), "no game message for it (tick 1402)");
  assert.equal(quest().isComplete(f.player), true);
});

test("the drink's lines: the drunk chatbox lines use chatcon1, Blurberry's closes with its hit [440, 756, 1223]", async (t) => {
  const f = actor(t, BARS[8].stand, [CARD, [COINS, 10]]);
  quest().setStage(f.player, 1);
  f.player.setAttribute("alfred-grimhands-barcrawl:bars", 0);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.HITPOINTS, 69);
  skills.setCurrentLevel(core.Skill.HITPOINTS, 69);
  const npc = H.spawn(f, 6531, BARS[8].at);
  await H.talk(f, npc);
  await H.continueLine(f);
  await H.continueLine(f);
  const start = f.tick;
  for (let i = 0; i < 9; i++) H.tick(f);
  const line = f.lines.at(-1);
  assert.deepEqual([line.head, line.anim, line.text, line.tick - start], [PLAYER, 575, "Danks bery mush...", 9]);
  assert.equal(typed(f, "You buy a Fire Toad Blast.")?.type, 105, "filtered, as live's type=spam");
  for (let i = 0; i < 2 && H.shown(f); i++) H.tick(f);
  assert.equal(H.shown(f), null, "the hit closes the line");
  assert.equal(skills.getCurrentLevel(core.Skill.HITPOINTS), 66, "5% of 69 (tick 1223: 69 to 66)");
});

test("varp 77's bits and the too-drunk bit are sent again on login, and a lost card starts them over", async (t) => {
  const f = actor(t, GUARD_STAND);
  quest().setStage(f.player, 1);
  f.player.setAttribute("alfred-grimhands-barcrawl:bars", (1 << 10) - 1);
  f.player.setAttribute("alfred-grimhands-barcrawl:too-drunk", true);
  H.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varp(f), 8189);
  // No card: the guard hands a new one and the crawl starts over.
  const guard = H.spawn(f, GUARD, GUARD_TILE);
  await H.talk(f, guard);
  await H.until(f, "The guard hands you a Barcrawl card.");
  assert.equal(varp(f), 1);
  assert.equal(f.player.getAttribute("alfred-grimhands-barcrawl:too-drunk"), false);
  assert.equal(f.player.getInventory().getAmount(CARD), 1);
});

test("the journal as the capture sends it: drunk bars struck through, the rest to visit, then quite drunk [285, 1000, 1336]", (t) => {
  const f = actor(t, GUARD_STAND);
  const NAVY = "<col=000080>";
  const RED = "<col=800000>";
  const sent = () => {
    const strings = [];
    const sender = f.player.getPacketSender();
    const original = sender.sendString.bind(sender);
    sender.sendString = (text, uid) => { if (uid >>> 16 === 119) strings.push([uid & 0xffff, text]); return original(text, uid); };
    QuestRuntime.openJournal(f.player, quest());
    sender.sendString = original;
    return strings;
  };
  quest().setStage(f.player, 1);
  // Tick 1000: Blue Moon, Dead Man's, Flying Horse, Jolly Boar, Karamja, Rising Sun and Rusty Anchor drunk.
  f.player.setAttribute("alfred-grimhands-barcrawl:bars", 0b1111010101);
  let lines = sent();
  assert.deepEqual(lines[0], [5, "<col=7f0000>Alfred Grimhand's Barcrawl</col>"]);
  const qj = Object.fromEntries(lines.slice(1).map(([child, text]) => [child - 10, text]));
  assert.equal(qj[1], "<str>The guard at the Barbarian Outpost said I could enter the");
  assert.equal(qj[5], "<str>He gave me a barcrawl card to track my progress.");
  assert.equal(qj[6], "<str>I drank Uncle Humphrey's Gutrot at the Blue Moon Inn.");
  assert.equal(qj[7], `${NAVY}I must visit ${RED}Blurberry's Bar${NAVY}.`);
  assert.equal(qj[8], "<str>I drank the old Supergrog at the Dead Man's Chest.");
  assert.equal(qj[9], `${NAVY}I must visit the ${RED}Dragon Inn${NAVY}.`);
  assert.equal(qj[15], "<str>I drank the Black Skull Ale at the Rusty Anchor Inn.");
  assert.equal(qj[16], undefined, "15 lines");
  // Tick 1336: all ten, then "I got quite drunk."
  f.player.setAttribute("alfred-grimhands-barcrawl:bars", (1 << 10) - 1);
  lines = sent();
  assert.deepEqual(lines.at(-1), [26, `${NAVY}I got ${RED}quite drunk${NAVY}.`]);
  assert.equal(lines.find(([child]) => child === 17)?.[1], "<str>I drank a Fire Toad Blast at Blurberry's Bar.");
  // After the hand-in (the Wiki's journal transcript): QUEST COMPLETE! under the bars.
  quest().setStage(f.player, 2);
  lines = sent();
  assert.equal(lines.at(-1)[1], "<col=ff0000>QUEST COMPLETE!</col>");
});

test("after the crawl the guard (7724's head) offers vial smashing both ways; only turning it off sends a game message (Wiki transcript)", async (t) => {
  const f = actor(t, GUARD_STAND);
  quest().setStage(f.player, 2);
  const guard = H.spawn(f, GUARD, GUARD_TILE);
  const messages = [];
  const sender = f.player.getPacketSender();
  const original = sender.sendMessage.bind(sender);
  sender.sendMessage = (text, ...rest) => { messages.push(String(text)); return original(text, ...rest); };
  await H.talk(f, guard);
  await H.until(f, "No thank you, I'd rather keep my vials.");
  await H.choose(f, "No thank you, I'd rather keep my vials.");
  await finish(f);
  assert.equal(f.player.getPacketSender().getVarbit(AUTO_SMASH), 0, "kept");
  let from = f.lines.length;
  await H.talk(f, guard);
  await H.until(f, "Yes please, I want to smash my vials.");
  await H.choose(f, "Yes please, I want to smash my vials.");
  await finish(f);
  assert.equal(f.player.getPacketSender().getVarbit(AUTO_SMASH), 1);
  from = f.lines.length;
  await H.talk(f, guard);
  await H.until(f, "No thank you, I like smashing them.");
  await H.choose(f, "No thank you, I like smashing them.");
  await finish(f);
  assert.deepEqual(said(f, from).map(([head, , text]) => [head, text]), [
    [GUARD_HEAD, "'Ello friend. I see you're drinking like a barbarian - do you want to stop smashing your vials when you finish them?"],
    [PLAYER, "No thank you, I like smashing them."],
    [GUARD_HEAD, "That's a proper barbarian spirit, that is."],
  ]);
  assert.equal(f.player.getPacketSender().getVarbit(AUTO_SMASH), 1);
  assert.deepEqual(messages.filter((text) => /vial/i.test(text)), [], "turning it on, or keeping it, says nothing");
  // Turning it off ends on the Wiki's "Vial smashing is now turned off." (Transcript:Barbarian guard).
  await H.talk(f, guard);
  await H.until(f, "Yes please, I want to stop smashing my vials.");
  await H.choose(f, "Yes please, I want to stop smashing my vials.");
  await finish(f);
  assert.equal(f.player.getPacketSender().getVarbit(AUTO_SMASH), 0);
  assert.deepEqual(messages.filter((text) => /vial/i.test(text)), ["Vial smashing is now turned off."]);
});

const locAt = (id, x, y) => {
  for (const list of H.core.MapObjects.mapObjects.values()) {
    for (const object of list) {
      const where = object.getLocation();
      if (object.getId() === id && where.getX() === x && where.getY() === y && where.getZ() === 0) return object;
    }
  }
  return null;
};

test("the outpost gate lets a finished player across and shuts two ticks later; an outsider is refused [1483-1486, 1611-1613]", async (t) => {
  const GATE_L = 2115, GATE_R = 2116, OPEN_L = 1573, OPEN_R = 1574, INVISWALL = 38848;
  const shut = () => locAt(GATE_L, 2545, 3570) && locAt(GATE_R, 2545, 3569)
    && !locAt(OPEN_L, 2546, 3570) && !locAt(OPEN_R, 2546, 3569) && !locAt(INVISWALL, 2545, 3570);
  const outsider = actor(t, [2544, 3570, 0]);
  const told = [];
  const outSender = outsider.player.getPacketSender();
  const outMessage = outSender.sendMessage.bind(outSender);
  outSender.sendMessage = (text, ...rest) => { told.push(String(text)); return outMessage(text, ...rest); };
  await H.objectOption(outsider, GATE_L, [2545, 3570]);
  H.ticks(outsider, 3);
  assert.ok(told.includes("You need to complete Alfred Grimhand's Barcrawl to enter."), JSON.stringify([told, H.xy(outsider.player.getLocation())]));
  assert.ok(H.xy(outsider.player.getLocation())[0] <= 2545, "kept outside (the gate tile is west of its wall)");
  assert.ok(shut(), "the gate never opened");

  const f = actor(t, [2544, 3570, 0]);
  quest().setStage(f.player, 2);
  const sounds = [];
  const sender = f.player.getPacketSender();
  const sendSound = sender.sendSoundEffect?.bind(sender);
  if (sendSound) sender.sendSoundEffect = (id, ...rest) => { sounds.push(id); return sendSound(id, ...rest); };
  await H.objectOption(f, GATE_L, [2545, 3570]);
  let opened = false;
  for (let i = 0; i < 4 && !opened; i++) {
    opened = Boolean(locAt(OPEN_L, 2546, 3570) && locAt(OPEN_R, 2546, 3569) && locAt(INVISWALL, 2545, 3570)
      && locAt(INVISWALL, 2545, 3569));
    if (!opened) H.tick(f);
  }
  assert.ok(opened, "inviswall on the gate tiles, the open leaves east");
  assert.equal(locAt(OPEN_L, 2546, 3570).getFace(), 1);
  assert.equal(locAt(OPEN_R, 2546, 3569).getFace(), 3);
  H.ticks(f, 3);
  assert.deepEqual(H.xy(f.player.getLocation()), [2546, 3570, 0], "across");
  assert.ok(shut(), "back two ticks later, never left open");
  if (sendSound) assert.ok(sounds.includes(71), "iron_door_open");

  // And out again from the inside, through the right leaf (1607-1613).
  await H.objectOption(f, GATE_R, [2545, 3569]);
  H.ticks(f, 5);
  assert.equal(H.xy(f.player.getLocation())[0], 2545, "back outside");
  assert.ok(shut());
});
