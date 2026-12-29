// Run after `yarn build`: node --test tests/haunted-mine-capture.test.cjs
//
// Haunted Mine against the public normal-world recordings of revision 243 on rsprox.com, cited by their first eight
// characters; docs/quests/haunted-mine/README.md has the table of them. Real Player, PlayerSession and ClientConnection,
// plugins, cache and map: clicks are packets and every tick is World.process's own.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const ZEALOT = 3611, TREUS = 3616, KEY_NPC = 3619, GHOST = 3627;
const BITS = "quest.haunted_mine.bits", LEVERS = "haunted-mine:levers", SCHEMA = "haunted-mine:schema";
const BIT = { startCart: 1, endCart: 2, valveUnlocked: 4, valveOpen: 8, poweredOnce: 16, depths: 32, ghostSeen: 64, puzzle: 128, returned: 512, heard: 1024, tried: 2048 };
const HEARD = 2397, POWERED_NOW = 2394, BUSY = 12393;
const FAR = [3222, 3218, 0];
const ZEALOT_AT = [3445, 3258];
let I, ticks;

before(async () => {
  h.key = "haunted_mine";
  await h.setup([[3445, 3258], [3428, 3225], [3409, 9623], [2783, 4569], [2734, 4504], [2789, 4487], [2778, 4506], [2807, 4496], [2725, 4456], [2788, 4454],
    [2787, 4429], [2772, 4577], [3222, 3218]], { definitions: true });
  I = h.core.ItemIdentifiers;
  // The capture harness loads definitions but does not populate the mine's static spawns.
  for (const row of require("../data/definitions/npc-spawns.json").filter(({ id }) => id === 3621 || id === 3620)) {
    h.PM.spawnNpc({ id: row.id, x: row.x, y: row.y, z: row.level, wanderRadius: 0 });
  }
  // The harness's tick with everything World.process does in one, NPCs included.
  h.tick = (f) => {
    f.tick++;
    h.core.World.process();
    const line = h.shown(f), last = f.said.at(-1);
    if (line && (last?.text !== line.text || last?.who !== line.who)) f.said.push({ tick: f.tick, ...line });
  };
  ticks = (f, count) => { for (let i = 0; i < count; i++) h.tick(f); };
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const moveTo = (f, [x, y, z = 0]) => f.player.moveTo(new h.core.Location(x, y, z));
const texts = (f) => f.messages.filter((m) => m.type === undefined).map((m) => String(m.text))
  .filter((text) => !/You have unlocked a new music track|Achievement Diary/.test(text));
const chatbox = (f) => f.player.getPacketSender().getChatboxGroupId();
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const sounds = (f) => f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]);
const clear = (f) => { f.calls.length = 0; f.messages.length = 0; f.animations.length = 0; f.camera.length = 0; f.heads.length = 0; f.layers.length = 0; };

function actor(t, { tile, stage = 0, bits = 0, items = [], done = ["priest_in_peril"], schema = 2, level = 70, attributes = {} } = {}) {
  const f = h.actor(t, { at: [tile[0], tile[1], tile[2] ?? 0], stage, done, attributes: { [BITS]: bits, [SCHEMA]: schema, ...attributes } });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  const skills = f.player.getSkillManager(), { Skill } = h.core;
  for (const skill of [Skill.CRAFTING, Skill.HITPOINTS, Skill.MAGIC, Skill.AGILITY]) { skills.setMaxLevels(skill, level); skills.setCurrentLevel(skill, level, false); }
  for (const id of items) f.player.getInventory().add(new h.core.Item(id, 1), false);
  // What this quest is recorded by, besides the harness's own.
  const sender = f.player.getPacketSender();
  Object.assign(f, { camera: [], heads: [], layers: [] });
  for (const [name, list] of [["sendCameraMoveTo", "camera"], ["sendCameraLookAt", "camera"], ["sendCameraReset", "camera"], ["sendInterfaceAnimation", "heads"], ["sendInterfaceDisplayState", "layers"]]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { f[list].push({ tick: f.tick, name, args }); return send(...args); };
  }
  ticks(f, 3);
  clear(f);
  return f;
}
async function npcOption(f, npc, option) {
  const clickType = h.core.NpcDefinition.forId(npc.getId()).getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, option);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
}
async function clickLoc(f, id, [x, y], option = null) {
  const actions = h.core.ObjectDefinition.forId(id).getInteractions();
  const clickType = option ? actions.indexOf(option) + 1 : actions.findIndex(Boolean) + 1;
  assert.ok(clickType > 0, `${id} ${option}`);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
}
const slotOf = (f, id) => f.player.getInventory().getSlotForItemId(id);
async function useOnLoc(f, itemId, id, [x, y]) {
  await f.connection.dispatch([{ type: "inventory_use_on", slot: slotOf(f, itemId), itemId, target: { kind: "loc", id, x, y } }]);
}
/** Ticks until `done`, at most `most`; the number it took. */
function until(f, done, what, most = 30) {
  for (let i = 0; i <= most; i++) {
    if (done()) return i;
    h.tick(f);
  }
  return assert.fail(`${what} never came`);
}
async function readTo(f, words, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 80; i++) {
    const line = h.shown(f);
    if (!line) { h.tick(f); assert.ok(i < 60, `the talk ended before "${words}"`); continue; }
    if (line.text.includes(words) && !(line.who === "menu" && queue.length)) return line;
    if (line.who === "menu") await h.choose(f, queue.shift());
    else await h.continueLine(f);
  }
  return assert.fail(`"${words}" never came`);
}

// --- The Zealot --------------------------------------------------------------------------------------

/** The first talk as it was recorded: the box, its head, and the stage and heardaboutkey as it shows. */
const FIRST_TALK = [
  ["player", 588, "Hello there.", 0, 0],
  ["Zealot", 614, "State thy allegiance stranger.", 0, 0],
  ["player", 568, "I follow the path of Saradomin. Strength through<br>wisdom.", 0, 0],
  ["Zealot", 568, "Ah, a wise choice my friend. But if you truly follow<br>Saradomin, what brings you to these evil lands?", 0, 0],
  ["player", 588, "I come seeking challenges and quests.", 0, 0],
  ["Zealot", 569, "A noble cause indeed. One that I can sympathise with,<br>for I myself am upon a quest.  One that will allow<br>Saradomin to be glorified even in these dark lands.", 0, 0],
  ["player", 554, "What quest is that then?", 0, 0],
  ["Zealot", 595, "Well, below the very ground you stand upon lies an<br>intricate network of tunnels that make up the<br>abandoned Mort Ridge mines. These mines used to be<br>a valuable resource to the inhabitants of Morytania.", 0, 0],
  ["Zealot", 590, "As with many things, this changed when Misthalin was<br>finally able to push the minions of Morytania back, and<br>Saradomin himself blessed the River Salve.", 0, 0],
  ["Zealot", 570, "The mines are also the site where the legendary<br>artefact, the salve amulet, was thought to have been<br>carved from the crystals that grow in the lower levels of<br>the mine.", 0, 0],
  ["Zealot", 569, "These crystals are thought to be formed by the blessed<br>water of the River Salve as it percolates through the<br>rocks to the lower levels of the mine.", 0, 0],
  ["Zealot", 591, "It is not known what happened to the salve amulet, but<br>it is generally believed that by encapsulating within it<br>some of the goodness of Saradomin himself, it afforded<br>the bearer power over evil.", 0, 0],
  ["Zealot", 615, "Saradomin has entrusted me alone with the task of<br>regaining access to the mines, whatever the dangers.", 0, 0],
  ["player", 554, "How can an abandoned mine be dangerous?", 0, 0],
  ["Zealot", 590, "Because the mines are said to be haunted. The crystals<br>and the ridge used to be protected by Zamorak's mage,<br>Treus Dayth.", 0, 0],
  ["Zealot", 590, "Dayth failed and fell during an incursion by<br>Saradominists, who then made it into the mines and<br>were able to remove a shard of crystal.", 0, 0],
  ["Zealot", 591, "Zamorak, furious at his mage, condemned Dayth's soul<br>indefinitely to an existence of turmoil in the mines.<br>Dayth's soul is bound to prevent the crystals from ever<br>being reached again.", 0, 0],
  ["Zealot", 612, "Further, Zamorak's then ruler upon the land ordered<br>the slaughter of anyone within the mines and that the<br>mines be sealed.", 0, 0],
  ["player", 554, "Is there any other way into the mines?", 1, 0],
  ["Zealot", 569, "Indeed I have found hope that this may be so. By<br>making discreet inquiries I have been led to believe that<br>a second entrance may exist into the mines.", 1, 0],
  ["Zealot", 590, "Further, I have come into possession of a key that will<br>apparently afford entrance to the lower levels of the<br>mines once inside.", 1, 0],
];
const FIRST_PICKS = ["I follow the path of Saradomin.", "I come seeking challenges and quests.", "Yes.", "Is there any other way into the mines?"];
/** The line or message box the client has: who speaks, the head's animation and the words as sent. */
function box(f) {
  const group = chatbox(f), said = f.calls.filter((c) => c.name === "sendString" && c.args[1] === ((group << 16) | 6)).at(-1)?.args[0];
  return [group === 217 ? "player" : "Zealot", f.heads.filter((c) => c.args[0] === ((group << 16) | 2)).at(-1)?.args[1],
    h.core.ChatTextLayout.wrap(said).join("<br>")];
}
async function talkTo(f, tile = ZEALOT_AT) {
  const npc = h.spawn(f, ZEALOT, tile);
  await npcOption(f, npc, "Talk-to");
  until(f, () => h.shown(f), "the talk");
  return npc;
}

test("73c0ea1a t632-726, ade3a5a1 t495-604: the first talk, every box, head and menu, the quest from the end of the history on and the key from its line on", async (t) => {
  const f = actor(t, { tile: [3444, 3258] }), picks = [...FIRST_PICKS], said = [], menus = [];
  await talkTo(f);
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    if (line.who === "menu") {
      menus.push(line.text);
      if (!picks.length) break;
      await h.choose(f, picks.shift());
      continue;
    }
    said.push([...box(f), h.stage(f), varbit(f, HEARD)]);
    await h.continueLine(f);
  }
  assert.deepEqual(said, FIRST_TALK.map((line) => line.map((part) => (typeof part === "string" ? part.replace("  ", " ") : part))));
  assert.equal(varbit(f, HEARD), 1);
  assert.deepEqual(menus.slice(2), ["Yes.|No.",
    "Is there any other way into the mines?|How does a lost artefact that was only legendary help?|Why was everyone in the mines slaughtered?|I must be going now.",
    "Where is the second entrance to the mines?|How can you be discreet with THAT star emblazoned on your robes?|Can I borrow your key?|How does a lost artefact that was only legendary help?|Why was everyone in the mines slaughtered?"]);
  const started = f.messages.filter((m) => String(m.text).startsWith("You've started a new quest"));
  assert.equal(started.length, 1);
});

test("the Wiki: the start asks for Priest in Peril and no Crafting level", async (t) => {
  const f = actor(t, { tile: [3444, 3258], done: [] });
  await talkTo(f);
  await readTo(f, "Yes.|No.", FIRST_PICKS.slice(0, 2));
  await h.choose(f, "Yes.");
  ticks(f, 3);
  assert.deepEqual([h.stage(f), h.shown(f), texts(f)], [0, null, ["You must complete Priest in Peril to start this quest."]]);
  const low = actor(t, { tile: [3444, 3258], level: 1 });
  await talkTo(low);
  await readTo(low, "I must be going now.", FIRST_PICKS.slice(0, 3));
  assert.equal(h.stage(low), 1);
});

test("73c0ea1a t728, ade3a5a1 t606: the key is there to steal once he has told of it (Wiki: not before), and not twice", async (t) => {
  const steal = async (options, bank = false) => {
    const f = actor(t, { tile: [3444, 3258], ...options });
    if (bank) f.player.getBank(0).add(new h.core.Item(I.ZEALOTS_KEY, 1), false);
    await npcOption(f, h.spawn(f, ZEALOT, ZEALOT_AT), "Pickpocket");
    ticks(f, 3);
    return [texts(f), count(f, I.ZEALOTS_KEY), f.animations.map((a) => a.id), sounds(f)];
  };
  const nothing = ["I doubt he's got much of value on him."];
  assert.deepEqual(await steal({}), [nothing, 0, [], []]);
  assert.deepEqual(await steal({ stage: 1 }), [nothing, 0, [], []], "started, but not told of the key");
  assert.deepEqual(await steal({ stage: 1, bits: BIT.heard }), [["You pick the zealot's pocket and retrieve a small silvery key."], 1, [881], [2581]]);
  const picked = [["I've already picked his pockets."], 1, [], []];
  assert.deepEqual(await steal({ stage: 1, bits: BIT.heard, items: [I.ZEALOTS_KEY] }), picked);
  assert.deepEqual(await steal({ stage: 1, bits: BIT.heard }, true), [picked[0], 0, [], []]);
  assert.deepEqual(await steal({ stage: 11, bits: BIT.heard | BIT.returned }), [["I don't want to annoy him any further."], 0, [], []]);
});

test("the Wiki (Haunted Mine): the key drops to the floor for a full pack, and is not stolen again while it lies there", async (t) => {
  const f = actor(t, { tile: [3444, 3258], stage: 1, bits: BIT.heard, items: Array(28).fill(I.BRONZE_DAGGER) }), npc = h.spawn(f, ZEALOT, ZEALOT_AT);
  for (let i = 0; i < 2; i++) { await npcOption(f, npc, "Pickpocket"); ticks(f, 3); }
  const lying = h.core.World.getItems().filter((item) => item.getOwner() === f.player.getUsername() && item.getItem().getId() === I.ZEALOTS_KEY);
  assert.deepEqual([lying.length, count(f, I.ZEALOTS_KEY), texts(f).at(-1)], [1, 0, "I've already picked his pockets."]);
});

test("one steal for two clicks in a tick", async (t) => {
  const f = actor(t, { tile: [3444, 3258], stage: 1, bits: BIT.heard }), npc = h.spawn(f, ZEALOT, ZEALOT_AT);
  await npcOption(f, npc, "Pickpocket");
  await npcOption(f, npc, "Pickpocket");
  ticks(f, 3);
  assert.equal(count(f, I.ZEALOTS_KEY), 1);
});

test("a save from before the key had its own mark keeps the key it could steal", (t) => {
  for (const [stage, expected] of [[0, 0], [1, 1], [9, 1], [11, 1]]) {
    const f = actor(t, { tile: [3444, 3258], stage, schema: 1 });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual([varbit(f, HEARD), h.stage(f), f.player.getAttribute(SCHEMA)], [expected, stage, 2], `stage ${stage}`);
  }
  const back = actor(t, { tile: [3444, 3258], stage: 11, schema: 1, bits: BIT.returned });
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
  assert.equal(varbit(back, HEARD), 0);
});

test("the Zealot's page: his key comes up once the valve has been found locked, and in the first menu only until he has told of it", async (t) => {
  const menu = async (bits, stage = 1) => {
    const f = actor(t, { tile: [3444, 3258], stage, bits });
    await talkTo(f);
    return { f, text: (await readTo(f, "|")).text };
  };
  assert.ok((await menu(0)).text.includes("Is there any other way into the mines?"));
  const told = (await menu(BIT.heard)).text;
  assert.ok(!told.includes("Is there any other way") && told.includes("Where is the second entrance to the mines?"), told);
  for (const [bits, asks] of [[0, false], [BIT.tried, true], [BIT.tried | BIT.valveUnlocked | BIT.heard, false]]) {
    const { f } = await menu(bits, 3);
    await h.choose(f, "I've found the second entrance to the mine.");
    const lines = [];
    for (let i = 0; i < 8 && h.shown(f) && h.shown(f).who !== "menu"; i++) { lines.push(h.shown(f).text); await h.continueLine(f); }
    assert.equal(lines.some((line) => line.startsWith("Unfortunately I need a key to use the lift")), asks);
    assert.equal(varbit(f, HEARD), asks || (bits & BIT.heard) ? 1 : 0, "his answer tells of it too");
  }
});

async function finishBox(t, f) {
  const remove = t.mock.method(f.player.getPacketSender(), "sendInterfaceRemoval");
  await h.continueLine(f);
  assert.equal(remove.mock.callCount(), 0);
  assert.equal(chatbox(f), -1);
}

test("3063 t5798-6480: each post-quest Zealot line in the transcript has its recorded heads", async (t) => {
  const expected = [
    ["player", 567, "What powers does the salve amulet have?"],
    ["Zealot", 590, "From what I have heard they would be put to best use in the slaying of the evil undead, the zombies and skeletons that walk this land."],
    ["player", 567, "Thanks for the tip."],
    ["player", 568, "I've done it, I've managed to recreate the salve amulet that you spoke of."],
    ["Zealot", 577, "That hardly seems likely. There is no way you could have made it to the bottom of the mines without the key which is in my possession."],
    ["player", 588, "I, er... found another way down."],
    ["Zealot", 616, "Mock me not, this is a serious task I am undertaking. I don't have the time for your halfwitted attempt at humour."],
    ["player", 614, "Fine, don't believe me."],
    ["player", 567, "Correction, the key that was in your possession."],
    ["Zealot", 571, "My key, where is it? You stole it?"],
    ["Zealot", 614, "Return that key to me now!"],
    ["player", 567, "Actually, maybe I'll just keep hold of it for now."],
    ["Zealot", 616, "Meddling fool, there are bigger things at stake here than you and your petty thieving intellect can understand."],
    ["player", 588, "Ok, I've finished with it now anyway."],
    ["Zealot", 615, "Good, maybe all is not lost, despite your apparent lack of common sense."],
    ["player", 575, "Er... you're welcome?"],
  ];
  const done = "I've done it, I've managed to recreate the salve amulet!";
  const correct = "Correction, the key that was in your possession.";
  for (const [picks, indexes] of [
    [["What powers does the salve amulet have?"], [0, 1, 2]],
    [[done, "I found another way down."], [3, 4, 5, 6]],
    [[done, "Fine, don't believe me."], [3, 4, 7]],
    [[done, correct, "Actually maybe I'll just keep hold of it for now."], [3, 4, 8, 9, 10, 11, 12]],
    [[done, correct, "Ok, I've finished with it now anyway."], [3, 4, 8, 9, 10, 13, 14, 15]],
  ]) {
    const f = actor(t, { tile: [3444, 3258], stage: 11, bits: BIT.heard, items: picks.length === 3 ? [I.ZEALOTS_KEY] : [] });
    await talkTo(f);
    const said = [];
    for (let i = 0; i < 14 && h.shown(f); i++) {
      if (h.shown(f).who === "menu") await h.choose(f, picks.shift());
      else {
        const [who, head, text] = box(f);
        said.push([who, head, text.replaceAll("<br>", " ")]);
        if (said.length === indexes.length) await finishBox(t, f);
        else await h.continueLine(f);
      }
    }
    assert.deepEqual(said, indexes.map((index) => expected[index]));
  }
});

// --- A talk its player has left ------------------------------------------------------------------------

const KEY_TILE = [2788, 4454], CART_AT = [2774, 4537];
/** Every step of a talk that changes something: how to come to it, and the menu answer it takes. */
const STEPS = {
  "the start": async (t) => {
    const f = actor(t, { tile: [3444, 3258] });
    await talkTo(f);
    await readTo(f, "Further, Zamorak's then ruler", FIRST_PICKS.slice(0, 3));
    return f;
  },
  "the key's line": async (t) => {
    const f = actor(t, { tile: [3444, 3258], stage: 1 });
    await talkTo(f);
    await readTo(f, "Further, I have come into possession", ["Is there any other way into the mines?"]);
    return f;
  },
  "the key given back": async (t) => {
    const f = actor(t, { tile: [3444, 3258], stage: 11, bits: BIT.heard, items: [I.ZEALOTS_KEY] });
    await talkTo(f);
    await readTo(f, "Ok, I've finished with it now anyway.", ["I've done it, I've managed to recreate the salve amulet!", "Correction, the key that was in your possession.", "Ok, I've finished with it now anyway."]);
    return f;
  },
  "the fungus in the cart": async (t) => {
    const f = actor(t, { tile: [2775, 4537], stage: 1, bits: BIT.endCart });
    await clickLoc(f, 4974, CART_AT);
    until(f, () => h.shown(f), "the question");
    return Object.assign(f, { pick: "Take it." });
  },
  "the voice": async (t) => {
    const f = actor(t, { tile: KEY_TILE, stage: 7, bits: BIT.heard | BIT.depths });
    await npcOption(f, crateKey(f), "Take");
    await readTo(f, "You hear a disembodied voice");
    return f;
  },
};
const crateKey = (f) => [...h.core.World.getNpcs()].find((npc) => npc?.getId() === KEY_NPC) ?? h.spawn(f, KEY_NPC, [2788, 4455]);
const kept = (f) => ({
  stage: h.stage(f), bits: f.player.getAttribute(BITS), key: count(f, I.ZEALOTS_KEY), fungus: count(f, I.GLOWING_FUNGUS),
  treus: [...h.core.World.getNpcs()].filter((npc) => npc?.getId() === TREUS && npc.getOwner() === f.player).length,
});
const goOn = (f) => (f.pick ? h.choose(f, f.pick) : h.continueLine(f));
/** What takes a player out of a talk; the spell by its click. */
const WAYS_OUT = {
  "moved away": (f) => moveTo(f, FAR),
  "moved on the spot": (f) => f.player.moveTo(f.player.getLocation().clone()),
  dead: (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "in a forced move": (f) => {
    const { ForceMovement, Location } = h.core;
    f.player.setForceMovement(new ForceMovement(f.player.getLocation().clone(), new Location(1, 0), 0, 60, 1, 819));
  },
  "casting a teleport": async (f) => {
    for (const [id, amount] of [[I.LAW_RUNE, 1], [I.AIR_RUNE, 3], [I.FIRE_RUNE, 1]]) f.player.getInventory().add(new h.core.Item(id, amount), false);
    await f.connection.dispatch([{ type: "widget_action", widgetId: (218 << 16) | 26, groupId: 218, childId: 26, buttonNum: 1 }]);
    f.connection.processTurnPackets();
    assert.equal(f.player.isTeleportingReturn(), true);
  },
  "the bank opened": (f) => f.player.getBank(0).open(),
  "logged out": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
  },
};
/** The client's answer to the box that is up now, for whatever is up by then. */
function answerNow(f) {
  const group = chatbox(f);
  const packet = f.pick
    ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: h.MultiChatboxPrompt.getPending(f.player).options.indexOf(f.pick) + 1 }
    : { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 };
  return async () => { await f.connection.dispatch([packet], true); h.tick(f); };
}
for (const [step, reach] of Object.entries(STEPS)) {
  test(`a talk left behind: ${step}`, async (t) => {
    const f = await reach(t), was = kept(f);
    await goOn(f);
    assert.notDeepEqual(kept(f), was, "the step changes something for a player who is there");
    for (const [way, leave] of Object.entries(WAYS_OUT)) {
      if (step === "the voice" && way === "casting a teleport") continue; // held: no spell can be cast there
      const g = await reach(t), before = kept(g), answer = answerNow(g);
      await leave(g);
      await answer();
      if (way !== "logged out") ticks(g, 2);
      assert.deepEqual({ ...kept(g), fungus: before.fungus }, before, way);
      assert.equal(h.shown(g), null, `${way}: no line, box or menu comes after it`);
    }
  });
}

const MAIN_MODAL = (161 << 16) | 16, CHAT_MODAL = (162 << 16) | 568;
const mounted = (f, target) => f.player.getPacketSender().getSubInterfaceAt(target)?.groupId;
/** Boxes and windows, opened over a talk by the calls features open them with: how, and whether it is still there. */
const OVER = {
  "a message box": [(f) => h.core.StatementDialogue.send(f.player, "Something else entirely."), (f) => chatbox(f) === 229],
  "an item box": [(f) => h.core.ItemStatementDialogue.send(f.player, I.BRONZE_DAGGER, "Something else entirely."), (f) => chatbox(f) === 193],
  "another's line": [(f) => new h.core.NpcDialogue(0, 385, "Something else entirely.").send(f.player), (f) => chatbox(f) === 231],
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12 && mounted(f, MAIN_MODAL) === 12],
  "a main modal": [(f) => f.player.getPacketSender().sendSubInterface(MAIN_MODAL, 259, 0), (f) => mounted(f, MAIN_MODAL) === 259],
  "a creation menu": [(f) => f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("How many?", [I.BRONZE_DAGGER], { execute() {} })),
    (f) => mounted(f, CHAT_MODAL) === 270 && f.player.getCreationMenu() !== null],
  "an amount prompt": [(f) => { f.player.setEnteredAmountAction({ execute() {} }); f.player.getPacketSender().sendEnterAmountPrompt("How many?"); },
    (f) => f.player.getEnteredAmountAction() !== null],
  "a name prompt": [(f) => { f.player.setEnteredSyntaxAction({ execute() {} }); f.player.getPacketSender().sendEnterInputPrompt("What name?"); },
    (f) => f.player.getEnteredSyntaxAction() !== null],
};
for (const [step, reach] of Object.entries(STEPS)) {
  test(`something opened over a talk ends it and stays: ${step}`, async (t) => {
    for (const [what, [open, isUp]] of Object.entries(OVER)) {
      const f = await reach(t), before = kept(f), answer = answerNow(f);
      open(f);
      ticks(f, 1);
      assert.ok(isUp(f), `${what}: it is up`);
      assert.equal(f.player.getDialogueManager().isActive(), false, `${what}: the talk is over by itself`);
      const g = await reach(t), was = kept(g), late = answerNow(g);
      open(g);
      await late();
      assert.deepEqual(kept(g), was, `${what}: an answer in its tick comes to nothing`);
      assert.equal(h.shown(g), null, what);
      if (["the bank", "a main modal"].includes(what)) { await answer(); assert.ok(isUp(f), `${what}: it stays`); }
      assert.deepEqual(kept(f), before);
    }
  });
}

test("a creation menu over a talk opens once and survives a stale reply", async (t) => {
  const opened = [];
  h.PM.createApi("MineMenuProbe").onCustomEvent("interface:opened", ({ groupId }) => {
    if (groupId === 270) opened.push(groupId);
  });
  for (const reach of Object.values(STEPS)) {
    const f = await reach(t), answer = answerNow(f), was = kept(f);
    opened.length = 0;
    OVER["a creation menu"][0](f);
    assert.deepEqual(opened, [270]);
    await answer();
    assert.ok(OVER["a creation menu"][1](f));
    assert.deepEqual(kept(f), was);
    assert.ok(!h.MultiChatboxPrompt.getPending(f.player));
  }
});

for (const delay of [0, 1]) {
  test(`a modal on another target ends a line, menu or box before Continue +${delay}`, async (t) => {
    for (const target of [(164 << 16) | 16, (548 << 16) | 16, (161 << 16) | 74]) for (const type of [0, 3]) {
      for (const step of Object.keys(STEPS)) {
        const f = await STEPS[step](t), answer = answerNow(f), was = kept(f);
        f.player.getPacketSender().sendSubInterface(target, 259, type);
        ticks(f, delay);
        assert.ok(!f.player.getDialogueManager().isActive() && !h.MultiChatboxPrompt.getPending(f.player));
        await answer();
        assert.equal(mounted(f, target), 259);
        assert.deepEqual(kept(f), was);
      }
    }
  });

  test(`a prompt answered immediately ends a line, menu or box before Continue +${delay}`, async (t) => {
    for (const step of Object.keys(STEPS)) for (const amount of [true, false]) {
      const f = await STEPS[step](t), answer = answerNow(f), was = kept(f), sender = f.player.getPacketSender();
      const replies = [], action = { execute(value) { replies.push(value); } };
      if (amount) {
        f.player.setEnteredAmountAction(action);
        sender.sendEnterAmountPrompt("How many?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        sender.sendEnterInputPrompt("What name?");
      }
      await f.connection.dispatch([amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "hello" }], true);
      f.connection.processTurnPackets();
      assert.deepEqual(replies, [amount ? 5 : "hello"]);
      ticks(f, delay);
      await answer();
      assert.deepEqual(kept(f), was);
      assert.ok(!f.player.getDialogueManager().isActive() && !h.MultiChatboxPrompt.getPending(f.player));
    }
  });
}

// --- The mine ------------------------------------------------------------------------------------------

test("73c0ea1a t793-1301, ade3a5a1 t679-906: a ladder leads to the same tile of the next level", async (t) => {
  // The tile climbed on, the ladder, and where it led.
  for (const [from, id, ladder, to] of [
    [[3421, 9625], 4965, [3422, 9625], [2781, 4569]], [[3422, 9626], 4965, [3422, 9625], [2782, 4570]], [[3412, 9633], 4965, [3413, 9633], [2772, 4577]],
    [[2782, 4570], 4966, [2782, 4569], [3422, 9626]],
    [[2799, 4567], 4969, [2798, 4567], [2735, 4503]], [[2797, 4567], 4969, [2798, 4567], [2733, 4503]], [[2798, 4599], 4969, [2797, 4599], [2734, 4535]],
    [[2735, 4503], 4970, [2734, 4503], [2799, 4567]],
    [[2725, 4487], 4967, [2725, 4486], [2789, 4487]], [[2710, 4539], 4967, [2710, 4540], [2774, 4539]], [[2732, 4528], 4967, [2732, 4529], [2796, 4528]],
    [[2789, 4485], 4968, [2789, 4486], [2725, 4485]], [[2790, 4486], 4968, [2789, 4486], [2726, 4486]], [[2775, 4540], 4968, [2774, 4540], [2711, 4540]],
  ]) {
    const f = actor(t, { tile: from, stage: 1 });
    await clickLoc(f, id, ladder);
    until(f, () => at(f).join() !== from.join(), `${id} ${ladder}`);
    assert.ok(f.animations.some(({ id }) => id === 828), "ladder " + id);
    assert.deepEqual(at(f), to, `${id} from ${from}`);
  }
});

test("every ladder of the mine leads from each open tile beside it to an open tile", () => {
  const { MapObjects, RegionManager, Location } = h.core, shifts = { 4965: [-640, -5056], 4966: [640, 5056], 4969: [-64, -64], 4970: [64, 64], 4967: [64, 0], 4968: [-64, 0] };
  const open = (x, y) => !RegionManager.blocked(new Location(x, y, 0), null);
  let ladders = 0;
  for (const list of [...MapObjects.mapObjects.values()]) for (const object of [...list]) {
    const shift = shifts[object.getId()];
    if (!shift) continue;
    const x = object.getLocation().getX(), y = object.getLocation().getY();
    RegionManager.loadMapFiles(x + shift[0], y + shift[1]);
    const beside = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].filter(([bx, by]) => open(bx, by));
    if (!beside.length) continue; // behind the debris: nobody gets to it
    ladders++;
    for (const [bx, by] of beside) assert.ok(open(bx + shift[0], by + shift[1]), `${object.getId()} at ${x},${y} from ${bx},${by}`);
  }
  assert.ok(ladders >= 12, `${ladders} ladders`);
});

// Levers as the attribute has them, bit 0 for varbit 2385 (B) on: A 2, B 1, C 4, D 8, E 16, I 32, J 64, K 128.
const SOLVED = 1 | 2 | 16 | 32;
const PANEL = 144, layerId = (name) => h.core.CacheDefinitions.getComponentId(`hauntedmine_controls:${name}`);
const LAYERS = ["success", "38_42", "38_44", "37_47", "39_50", "35_59_v1", "35_59_v2", "returned"];
const PANEL_TILE = [2769, 4521];
const mainModal = (f) => mounted(f, MAIN_MODAL);
async function runCart(t, { levers = SOLVED, bits = BIT.startCart, ...options } = {}) {
  const f = actor(t, { tile: PANEL_TILE, stage: 1, bits: BIT.puzzle | bits, attributes: { [LEVERS]: levers }, ...options });
  await clickLoc(f, 4949, [2769, 4522]);
  until(f, () => mainModal(f) === PANEL, "the panel");
  assert.deepEqual(f.layers.filter((c) => c.args[0] >>> 16 === PANEL), [], "t1001: nothing drawn on it yet");
  clear(f);
  await f.connection.dispatch([{ type: "widget_action", widgetId: (PANEL << 16) | 155, groupId: PANEL, childId: 155, buttonNum: 1 }]);
  h.tick(f);
  return Object.assign(f, { from: f.tick });
}
/** By tick from the click on Start: the layers hidden or shown, the panel, and what the chat has. */
const drawn = (f) => f.layers.filter((c) => c.args[0] >>> 16 === PANEL).map((c) => [c.tick - f.from, LAYERS.find((name) => layerId(name) === c.args[0]), c.args[1]]);

test("73c0ea1a t1005-1021, ade3a5a1 t853-873: a run that gets across, tick by tick, with its way drawn on the panel until it closes", async (t) => {
  const f = await runCart(t), panel = [], varbits = [];
  for (let k = 0; k <= 11; k++) {
    panel.push(mainModal(f) === PANEL);
    varbits.push([2518, 2519].map((id) => varbit(f, id)).join(""));
    if (k < 11) h.tick(f);
  }
  assert.equal(varbit(f, BUSY), 1);
  assert.deepEqual(panel, [true, false, false, false, true, true, false, false, false, false, false, false], "open to +1, and +4 to +6");
  assert.deepEqual(varbits, ["10", "00", "00", "00", "01", "01", "00", "00", "00", "00", "00", "00"]);
  const all = (tick) => LAYERS.map((name) => [tick, name, true]);
  assert.deepEqual(drawn(f), [...all(0), ...all(1), [4, "success", false], ...all(6)]);
  const look = (tick, ...args) => f.camera.filter((c) => c.tick - f.from === tick).map((c) => [c.name.slice(10), ...c.args.slice(0, 3)]);
  assert.deepEqual([look(0), look(1), look(4), look(6), look(11)], [[["MoveTo", 2777, 4511, 400], ["LookAt", 2778, 4506, 100]], [["MoveTo", 2777, 4514, 400], ["LookAt", 2778, 4509, 100]],
    [["MoveTo", 2776, 4539, 400], ["LookAt", 2779, 4535, 100]], [["MoveTo", 2776, 4539, 400], ["LookAt", 2776, 4535, 100]], [["Reset"]]]);
  assert.deepEqual([h.shown(f)?.text, box(f)[1]], ["I wonder if that cart is anywhere useful now?", 554]);
  assert.deepEqual([varbit(f, 2395), varbit(f, 2396)], [0, 1]);
  f.layers.length = 0;
  const sent = t.mock.method(f.player.getPacketSender(), "sendVarbit");
  await h.continueLine(f);
  assert.equal(mainModal(f), PANEL);
  assert.ok(!sent.mock.calls.some(({ arguments: [id, value] }) => id === BUSY && !value));
  assert.deepEqual(drawn(f).map(([, ...rest]) => rest), [["success", false]]);
  f.layers.length = 0;
  assert.equal(varbit(f, BUSY), 1);
  f.player.getPacketSender().closeInterface(PANEL);
  assert.equal(varbit(f, BUSY), 0);
  assert.deepEqual(drawn(f).map(([, ...rest]) => rest), LAYERS.map((name) => [name, true]));
});

function testWindowRelease(scene, reach) {
  for (const [name, group] of [["a main modal", 259], ["a creation menu", 270], ["a message box", 229]]) {
    test(`${name} over the ${scene} leaves no busy hold`, async (t) => {
      const f = await reach(t), sender = f.player.getPacketSender();
      assert.equal(varbit(f, BUSY), 1);
      const [open, isUp] = OVER[name];
      open(f);
      ticks(f, 7);
      assert.ok(isUp(f));
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      assert.deepEqual([sender.isBusyModal(), varbit(f, BUSY)], [false, 0]);
      sender.closeInterface(group);
      assert.ok(!isUp(f));
      assert.deepEqual([sender.isBusyModal(), varbit(f, BUSY)], [false, 0]);
    });
  }
}

for (const [scene, tick] of [["cart run", 2], ["cart arrival line", 11]]) {
  testWindowRelease(scene, async (t) => {
    const f = await runCart(t);
    ticks(f, tick);
    if (tick === 11) assert.equal(chatbox(f), 217);
    return f;
  });
}

test("leaving the cart arrival line releases the panel's busy flag", async (t) => {
  const f = await runCart(t);
  ticks(f, 11);
  assert.equal(chatbox(f), 217);
  moveTo(f, FAR);
  ticks(f, 2);
  assert.deepEqual([chatbox(f), f.player.getPacketSender().isBusyModal(), varbit(f, BUSY)], [-1, false, 0]);
});

for (const window of ["bank", "modal", "busy modal"]) test(`opening a ${window} stops a cart run at any tick`, async (t) => {
  for (let tick = 0; tick <= 10; tick++) {
    const f = await runCart(t), sender = f.player.getPacketSender();
    ticks(f, tick);
    const sent = t.mock.method(sender, "sendVarbit");
    if (window === "bank") f.player.getBank(0).open();
    else {
      if (window === "busy modal") {
        sender.setBusyModal(true);
        f.player.setInterfaceId(259);
      }
      sender.sendSubInterface(MAIN_MODAL, 259, 0);
    }
    ticks(f, 13);
    assert.deepEqual([mainModal(f), f.player.getAttribute(BITS) & BIT.startCart, chatbox(f), f.player.getMovementQueue().isMovementBlocked()],
      [window === "bank" ? 12 : 259, 1, -1, false], "tick " + tick);
    if (window === "modal") assert.deepEqual([sender.isBusyModal(), varbit(f, BUSY)], [false, 0]);
    else {
      assert.equal(varbit(f, BUSY), 1);
      assert.ok(!sent.mock.calls.some(({ arguments: [id, value] }) => id === BUSY && !value));
    }
    sender.closeInterface(window === "bank" ? 12 : 259);
    assert.deepEqual([sender.isBusyModal(), varbit(f, BUSY)], [false, 0]);
  }
});

test("each way the levers can send the cart has its layer of the panel, its sink and its line", async (t) => {
  const A = 2, B = 1, C = 4, D = 8, E = 16, I_ = 32, J = 64;
  const sunk = "Oh dear, the mine cart seems to have sunk.";
  for (const [levers, layer, sink, said] of [
    [B | E, "returned", 2525, "How useful, it's come right back to where it started."], [E, "38_42", 2520, sunk], [A | B | C | E, "38_44", 2521, sunk],
    [A | I_, "37_47", 2522, sunk], [0, "39_50", 2523, sunk], [A | B | E | I_ | J, "35_59_v1", 2524, sunk], [B | D, "35_59_v2", 2524, sunk],
  ]) {
    const f = await runCart(t, { levers });
    let at = null;
    for (let i = 0; i < 12 && !texts(f).length; i++) { h.tick(f); if (varbit(f, sink) === 1) at ??= f.tick - f.from; }
    assert.equal(at, 4, layer);
    assert.deepEqual(drawn(f).filter(([, , hidden]) => !hidden).map(([, name]) => name), [layer, layer], `${layer}: as it ends, and as the panel comes back`);
    assert.deepEqual([texts(f), f.player.getAttribute(BITS) & BIT.startCart, mainModal(f)], [[said], layer === "returned" ? 1 : 0, PANEL], layer);
  }
});

test("a run left by a teleport, a death or a move ends at once: no camera, panel or fungus follows", async (t) => {
  for (const [way, leave] of Object.entries({ "moved away": WAYS_OUT["moved away"], dead: WAYS_OUT.dead, "moved on the spot": WAYS_OUT["moved on the spot"] })) {
    for (const after of [0, 2, 5, 8]) {
      const f = await runCart(t);
      ticks(f, after);
      leave(f);
      ticks(f, 1);
      const label = `${way} after ${after}`;
      assert.equal(f.camera.at(-1)?.name, "sendCameraReset", label);
      clear(f);
      ticks(f, 14);
      assert.deepEqual([h.shown(f), f.camera.filter((c) => c.name !== "sendCameraReset"), f.player.getAttribute(BITS) & BIT.startCart, mainModal(f) === PANEL], [null, [], 1, false], label);
    }
  }
});

test("73c0ea1a t1252-1258: the fungus comes out of the cart it is in, once, and stays there for a full pack", async (t) => {
  const f = await STEPS["the fungus in the cart"](t);
  assert.deepEqual([h.shown(f).title, h.shown(f).text], ["There's a glowing fungus I placed in here earlier.", "Take it.|Leave it."]);
  await h.choose(f, "Take it.");
  assert.deepEqual([count(f, I.GLOWING_FUNGUS), varbit(f, 2396), texts(f), h.shown(f)], [1, 0, [], null]);
  const full = await STEPS["the fungus in the cart"](t);
  while (full.player.getInventory().getFreeSlots()) full.player.getInventory().add(new h.core.Item(I.BRONZE_DAGGER, 1), false);
  await h.choose(full, "Take it.");
  assert.deepEqual([count(full, I.GLOWING_FUNGUS), full.player.getAttribute(BITS) & BIT.endCart], [0, BIT.endCart]);
});

// --- The fungus in the daylight -----------------------------------------------------------------------

test("73c0ea1a t2019, 8904ca58 t3217, ade3a5a1 t1585: a teleport out turns the fungus to ashes as it lands", async (t) => {
  const f = actor(t, { tile: [2794, 4493], stage: 1 });
  await clickLoc(f, 4933, [2793, 4493]);
  until(f, () => count(f, I.GLOWING_FUNGUS) === 1, "the fungus");
  assert.deepEqual([texts(f), sounds(f)], [["You pull the fungus from the water. It is very cold to the touch."], [2581]]);
  clear(f);
  await WAYS_OUT["casting a teleport"](f);
  let landed = null;
  for (let i = 0; i < 12 && landed === null; i++) {
    h.tick(f);
    if (at(f)[1] < 4000) landed = f.tick;
    else assert.equal(count(f, I.GLOWING_FUNGUS), 1, "not before");
  }
  assert.deepEqual([count(f, I.GLOWING_FUNGUS), count(f, I.ASHES), texts(f)], [0, 1, ["The strange fungus you are carrying crumbles to dust."]]);
});

test("whatever else takes it out does too: a move, a login outside; a move within the mine doesn't, a tunnel and a drop have their own line", async (t) => {
  const gone = "The strange fungus you are carrying crumbles to dust.";
  const f = actor(t, { tile: [2794, 4493], stage: 1 });
  await clickLoc(f, 4933, [2793, 4493]);
  until(f, () => count(f, I.GLOWING_FUNGUS) === 1, "the fungus");
  clear(f);
  moveTo(f, [3422, 9626]);
  ticks(f, 3);
  assert.equal(count(f, I.GLOWING_FUNGUS), 1);
  moveTo(f, FAR);
  ticks(f, 2);
  assert.deepEqual([count(f, I.GLOWING_FUNGUS), count(f, I.ASHES), texts(f)], [0, 1, [gone]]);

  const back = actor(t, { tile: [3445, 3240], stage: 1, items: [I.GLOWING_FUNGUS] });
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername() });
  ticks(back, 2);
  assert.deepEqual([count(back, I.GLOWING_FUNGUS), count(back, I.ASHES)], [0, 1]);

  const out = actor(t, { tile: [3409, 9623], stage: 1, items: [I.GLOWING_FUNGUS] });
  await clickLoc(out, 15830, [3408, 9623]);
  until(out, () => at(out)[1] < 4000, "the way out");
  assert.deepEqual([at(out), count(out, I.GLOWING_FUNGUS), count(out, I.ASHES), texts(out)],
    [[3428, 3225], 0, 1, ["As you crawl out into the sunlight, the strange fungus you are carrying crumbles to dust."]]);

  const dropped = actor(t, { tile: [2794, 4493], stage: 1, items: [I.GLOWING_FUNGUS, I.GLOWING_FUNGUS] });
  await dropped.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: 1, itemId: I.GLOWING_FUNGUS, option: "Drop" }]);
  ticks(dropped, 3);
  assert.deepEqual([count(dropped, I.GLOWING_FUNGUS), count(dropped, I.ASHES), slotOf(dropped, I.GLOWING_FUNGUS), texts(dropped)], [1, 1, 0, ["When you drop the fungus it crumbles mysteriously to dust."]]);
});

test("4923 crumbles the fungus as the player lands, with the exit line", async (t) => {
  const f = actor(t, { tile: [2792, 4592], stage: 1, items: [I.GLOWING_FUNGUS] });
  await clickLoc(f, 4923, [2790, 4589]);
  until(f, () => at(f)[1] < 4000, "stairs");
  assert.deepEqual([at(f), count(f, I.ASHES), texts(f)], [[3454, 3242], 1,
    ["As you crawl out into the sunlight, the strange fungus you are carrying crumbles to dust."]]);
});

test("the fungus survives only in the mine, on plane zero", (t) => {
  for (const tile of [[2794, 4493, 1], [3422, 9626, 1], [3490, 9632], [3317, 9601], [3347, 9533], [3515, 9520, 2], [2933, 4711, 2]]) {
    const f = actor(t, { tile: [2794, 4493], stage: 1, items: [I.GLOWING_FUNGUS] });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    moveTo(f, tile);
    ticks(f, 2);
    assert.equal(count(f, I.ASHES), 1, tile.join());
  }
});

test("a fungus withdrawn outside the mine turns to ashes", (t) => {
  const f = actor(t, { tile: FAR }), bank = f.player.getBank(0);
  bank.add(new h.core.Item(I.GLOWING_FUNGUS, 1), false);
  bank.open();
  h.core.Bank.withdraw(f.player, I.GLOWING_FUNGUS, bank.getSlotForItemId(I.GLOWING_FUNGUS), 1, 0);
  ticks(f, 2);
  assert.deepEqual([bank.getAmount(I.GLOWING_FUNGUS), count(f, I.GLOWING_FUNGUS), count(f, I.ASHES)], [0, 0, 1]);
});

test("sorted Loot from a grave outside the mine restores ashes", async (t) => {
  const f = actor(t, { tile: FAR });
  const { player } = f;
  h.PM.emitCustomEvent("gravestones:met-death", { player });
  for (const name of ["settings_gravestone_autoequip", "gravestone_disable_warning"]) {
    player.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId(name), 1);
  }
  // Seed the pre-death slot without an acquisition event, as a saved inventory does.
  player.getInventory().setItem(4, new h.core.Item(I.GLOWING_FUNGUS, 1));
  player.setSkullTimer(100);
  WAYS_OUT.dead(f);
  h.tick(f);
  until(f, () => !player.isDyingReturn() && !player.busy(), "respawn", 45);
  moveTo(f, FAR);
  ticks(f, 3);
  const grave = require("../plugins/world/gravestones/Grave.Gravestones").npcOf(player);
  assert.ok(grave);
  assert.equal(count(f, I.ASHES), 0);
  await f.connection.dispatch([{ type: "npc_option", index: grave.getIndex(), clickType: 3 }]);
  ticks(f, 4);
  assert.deepEqual([count(f, I.GLOWING_FUNGUS), count(f, I.ASHES)], [0, 1]);
});

test("Death's Office cannot return an intact fungus outside the mine", (t) => {
  const f = actor(t, { tile: [2794, 4493], items: [...Array(4).fill(I.ABYSSAL_WHIP), I.GLOWING_FUNGUS] });
  const player = f.player, state = () => {
    const request = { player };
    h.PM.emitCustomEvent("gravestones:state", request);
    return request;
  };
  WAYS_OUT.dead(f);
  h.tick(f);
  until(f, () => !player.isDyingReturn() && !player.busy(), "respawn", 45);
  assert.ok(state().grave?.items.some(({ id }) => id === I.GLOWING_FUNGUS));
  h.PM.emitCustomEvent("gravestones:expire", { player });
  moveTo(f, [8208, 1606]);
  const slot = state().office.findIndex((item) => item?.id === I.GLOWING_FUNGUS);
  assert.ok(slot >= 0);
  const take = { player, slot, count: 1 };
  h.PM.emitCustomEvent("gravestones:office-take", take);
  ticks(f, 2);
  assert.deepEqual([take.taken, count(f, I.GLOWING_FUNGUS), count(f, I.ASHES)], [1, 0, 1]);
});

test("the cart takes the fungus in the clicked slot", async (t) => {
  const f = actor(t, { tile: [2778, 4505], stage: 1, items: [I.GLOWING_FUNGUS, I.GLOWING_FUNGUS] });
  await f.connection.dispatch([{ type: "inventory_use_on", slot: 1, itemId: I.GLOWING_FUNGUS,
    target: { kind: "loc", id: 4974, x: 2778, y: 4506 } }]);
  ticks(f, 3);
  assert.deepEqual([slotOf(f, I.GLOWING_FUNGUS), count(f, I.GLOWING_FUNGUS), varbit(f, 2395)], [0, 1, 1]);
});

test("3063 t4513: a full pack cannot hold the fungus", async (t) => {
  const f = actor(t, { tile: [2794, 4493], stage: 11, items: Array(28).fill(I.BRONZE_DAGGER) });
  await clickLoc(f, 4933, [2793, 4493]);
  ticks(f, 3);
  assert.deepEqual(texts(f), ["You don't have enough inventory space to hold the fungus."]);
});

// --- The valve, the ghost and the lift ------------------------------------------------------------------

const VALVE = 4924, VALVE_AT = [2808, 4496], VALVE_TILE = [2807, 4496], LIFT = 4938, LIFT_AT = [2807, 4492], LIFT_TILE = [2807, 4493];
const bits = (f) => f.player.getAttribute(BITS);

test("73c0ea1a t1327, 8904ca58 t2804: the key unlocks the valve and stays; a turn after that opens it; before it, it is locked", async (t) => {
  const f = actor(t, { tile: VALVE_TILE, stage: 1, bits: BIT.heard, items: [I.ZEALOTS_KEY] });
  await clickLoc(f, VALVE, VALVE_AT);
  ticks(f, 2);
  assert.deepEqual([texts(f), sounds(f), bits(f)], [["The valve seems to be locked in position. There is a small keyhole in the side."], [], BIT.heard | BIT.tried]);
  clear(f);
  await useOnLoc(f, I.ZEALOTS_KEY, VALVE, VALVE_AT);
  ticks(f, 2);
  assert.deepEqual([texts(f), sounds(f), count(f, I.ZEALOTS_KEY), varbit(f, 2393), varbit(f, POWERED_NOW)],
    [["The key unlocks the valve.", "You open the valve. Water begins to flow through the lift mechanism."], [1541], 1, 1, 1]);
  clear(f);
  await clickLoc(f, VALVE, VALVE_AT);
  ticks(f, 2);
  assert.deepEqual([texts(f), sounds(f)], [["The valve is already open."], []]);
  const g = actor(t, { tile: VALVE_TILE, stage: 5, bits: BIT.heard | BIT.valveUnlocked | BIT.depths | BIT.poweredOnce });
  await clickLoc(g, VALVE, VALVE_AT);
  ticks(g, 2);
  assert.deepEqual([texts(g), sounds(g), varbit(g, POWERED_NOW)], [["You open the valve. Water begins to flow through the lift mechanism."], [1541], 1]);
});

const POWERED = BIT.heard | BIT.valveUnlocked | BIT.valveOpen;
/** The descent by tick from the lift's move: the tile, the stance and what is said. */
function descend(f, most = 9) {
  const rows = [];
  for (let k = 0; k <= most; k++) {
    rows.push([at(f).join(), f.player.getRenderAnimations()?.[0] ?? null, texts(f).splice(0).join(" / ")]);
    f.messages.length = 0;
    h.tick(f);
  }
  return rows;
}
const SECOND = "...plunging you straight into the middle of a chamber flooded with water.";
/** The clicks a client can make while a scene holds the player: each leaves the scene, the player and the box as they are. */
const HELD_CLICKS = {
  Escape: { type: "interface_close" },
  "a walk": { type: "walk", worldX: 2700, worldY: 4500 },
  "the run orb": { type: "varp_transmit", varpId: 173, value: 1 },
  "an emote": { type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, slot: 0, buttonNum: 1 },
  "a spell": { type: "widget_action", widgetId: (218 << 16) | 26, groupId: 218, childId: 26, buttonNum: 1 },
  "an item": { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, slot: 0, buttonNum: 2 },
};
const HELD_SCENES = {
  "the reach for the key": async (t) => {
    const f = actor(t, { tile: KEY_TILE, stage: 7, bits: DEEP });
    await npcOption(f, crateKey(f), "Take");
    until(f, () => f.animations.length, "the reach");
    return Object.assign(f, { runs: 2, done: (g) => h.shown(g)?.text === "What the... ?" });
  },
  "the voice": async (t) => Object.assign(await STEPS["the voice"](t), { runs: 0, done: (g) => chatbox(g) === 229 }),
  "the summon": async (t) => {
    const f = await STEPS["the voice"](t);
    await h.continueLine(f);
    return Object.assign(f, { runs: 6, done: (g) => g.camera.at(-1).name === "sendCameraReset" && !g.player.getMovementQueue().isMovementBlocked() });
  },
  "a cart's run": async (t) => Object.assign(await runCart(t), { runs: 9, done: (g) => h.shown(g)?.text.startsWith("I wonder if that cart") }),
  "the swim": async (t) => {
    const f = actor(t, { tile: LIFT_TILE, stage: 1, bits: POWERED, items: [I.GLOWING_FUNGUS] });
    await clickLoc(f, LIFT, LIFT_AT);
    until(f, () => at(f).join() === "2725,4456", "the lift");
    return Object.assign(f, { runs: 3, done: (g) => at(g).join() === "2725,4452" });
  },
};
for (const [scene, reach] of Object.entries(HELD_SCENES)) test(`held: ${scene} goes on through every click`, async (t) => {
  for (const [what, packet] of Object.entries(HELD_CLICKS)) {
    const f = await reach(t);
    h.tick(f);
    assert.deepEqual([varbit(f, BUSY), f.player.getMovementQueue().isMovementBlocked()], [1, true], what);
    const where = at(f);
    await f.connection.dispatch([packet]);
    if (scene !== "the swim") { h.tick(f); assert.deepEqual(at(f), where, what); }
    until(f, () => f.done(f), `${what}: the end of it`, f.runs + 8);
    assert.equal(f.player.isTeleportingReturn(), false, what);
  }
});

const DRY = "It's unlikely any of your light sources will dry off until you leave this dank cave.";
const DESCENT = (first) => [["2725,4456", 777, first], ["2725,4456", 777, ""], ["2725,4455", 777, SECOND], ["2725,4454", 777, ""], ["2725,4453", 777, ""], ["2725,4452", null, ""],
  ["2725,4452", null, ""], ["2725,4452", null, ""], ["2725,4452", null, ""], ["2725,4452", null, ""]];

test("73c0ea1a t1349-1374, ade3a5a1 t1208-1233: the ghost of a player who catches the lift shuts the valve 25 ticks after he came, unheard", async (t) => {
  const f = actor(t, { tile: [2802, 4517], stage: 1, bits: POWERED, items: [I.GLOWING_FUNGUS] });
  moveTo(f, [2802, 4515]);
  const ghost = () => [...h.core.World.getNpcs()].find((npc) => npc?.getId() === GHOST && npc.getOwner() === f.player);
  until(f, ghost, "the ghost");
  const from = f.tick;
  ticks(f, 16);
  moveTo(f, LIFT_TILE);
  h.tick(f);
  await clickLoc(f, LIFT, LIFT_AT);
  clear(f);
  until(f, () => at(f).join() === "2725,4456", "the lift");
  assert.deepEqual([h.stage(f), sounds(f)], [5, [1610]]);
  const rows = [];
  let shut = null;
  f.calls.length = 0;
  for (let k = 0; k < 12; k++) { rows.push(...texts(f)); f.messages.length = 0; if (!(bits(f) & BIT.valveOpen)) shut ??= f.tick - from; h.tick(f); }
  assert.equal(shut, 25);
  assert.deepEqual(rows, ["You get in the lift. Now powered, the lift descends further into the mines...", SECOND]);
  assert.ok(!sounds(f).includes(1541));
});

test("a ghost nobody outruns shuts the valve with a squeak and a line, 24 ticks after he came", async (t) => {
  const f = actor(t, { tile: [2802, 4515], stage: 1, bits: POWERED });
  const from = f.tick;
  clear(f);
  const shut = until(f, () => bits(f) !== undefined && !(bits(f) & BIT.valveOpen), "the valve", 40);
  assert.ok(shut >= 20 && shut <= 24, `${shut}`);
  assert.deepEqual([texts(f), sounds(f).includes(1541)], [["You hear the sound of a valve being turned."], true]);
  assert.ok(f.tick > from);
});

test("73c0ea1a t1369-1374, ade3a5a1 t1225-1230, 8904ca58 t2843-2848, t4291-4296: down the lift and a swim ashore, the first time and later", async (t) => {
  for (const [stage, extra, line] of [[1, 0, "You get in the lift. Now powered, the lift descends further into the mines..."], [8, BIT.depths | BIT.poweredOnce, "The lift descends further into the mines..."]]) {
    for (const [id, tile, loc] of [[LIFT, LIFT_TILE, LIFT_AT], [4937, LIFT_TILE, [2807, 4494]]]) {
      const f = actor(t, { tile, stage, bits: POWERED | extra, items: [I.GLOWING_FUNGUS] });
      await clickLoc(f, id, loc);
      until(f, () => at(f).join() === "2725,4456", "the lift");
      // Recorded clicks into the water meanwhile lead nowhere.
      await f.connection.dispatch([{ type: "walk", worldX: 2725, worldY: 4450 }]).catch(() => {});
      assert.deepEqual(descend(f), DESCENT(line), `${id} at stage ${stage}`);
      assert.deepEqual([h.stage(f), bits(f) & BIT.valveOpen, f.player.getMovementQueue().isMovementBlocked()], [Math.max(stage, 5), BIT.valveOpen, false]);
    }
  }
});

test("with a lit sapphire lantern aboard, the descent ends with the dry-off warning on the landing tick (1768 t5815, 3063)", async (t) => {
  const f = actor(t, { tile: LIFT_TILE, stage: 1, bits: POWERED, items: [I.GLOWING_FUNGUS, I.SAPPHIRE_LANTERN_3] });
  await clickLoc(f, LIFT, LIFT_AT);
  until(f, () => at(f).join() === "2725,4456", "the lift");
  const rows = descend(f);
  assert.equal(rows[5][2], DRY, "the landing tick carries the warning");
  assert.deepEqual(rows.map((row) => row[2]).join(" / ").split(" / ").filter(Boolean), [
    "You get in the lift. Now powered, the lift descends further into the mines...", SECOND, DRY]);
});

test("the descent soaks a tinderbox (Wiki), and a player taken out of the swim is let go at once", async (t) => {
  const f = actor(t, { tile: LIFT_TILE, stage: 1, bits: POWERED, items: [I.GLOWING_FUNGUS, I.TINDERBOX] });
  await clickLoc(f, LIFT, LIFT_AT);
  until(f, () => at(f).join() === "2725,4456", "the lift");
  ticks(f, 4);
  assert.deepEqual([count(f, I.TINDERBOX), count(f, I.DAMP_TINDERBOX), texts(f).at(-1)], [0, 1, "The water soaks your tinderbox!"]);
  for (const [way, leave] of Object.entries({ "moved away": WAYS_OUT["moved away"], dead: WAYS_OUT.dead })) for (const after of [0, 1, 2, 3, 4]) {
    const g = actor(t, { tile: LIFT_TILE, stage: 1, bits: POWERED, items: [I.GLOWING_FUNGUS] });
    await clickLoc(g, LIFT, LIFT_AT);
    until(g, () => at(g).join() === "2725,4456", "the lift");
    ticks(g, after);
    clear(g);
    leave(g);
    const where = at(g);
    ticks(g, 1);
    assert.equal(g.player.getRenderAnimations(), null, `${way} after ${after}`);
    if (way === "moved away") assert.equal(g.player.getMovementQueue().isMovementBlocked(), false, `${way} after ${after}`);
    ticks(g, 2);
    if (way === "moved away") assert.deepEqual(at(g), where, `${way} after ${after}: no stroke follows`);
    assert.ok(!texts(g).includes(SECOND) || after >= 2, `${way} after ${after}`);
  }
});

test("a logout before the water reaches the tinderbox soaks it all the same", async (t) => {
  const f = actor(t, { tile: LIFT_TILE, stage: 1, bits: POWERED, items: [I.GLOWING_FUNGUS, I.TINDERBOX] });
  await clickLoc(f, LIFT, LIFT_AT);
  until(f, () => at(f).join() === "2725,4456", "the lift");
  assert.equal(count(f, I.TINDERBOX), 1);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([count(f, I.TINDERBOX), count(f, I.DAMP_TINDERBOX)], [0, 1]);
});

test("3063 t2488: the lift needs power the first time, the dark stairs need fungus", async (t) => {
  const f = actor(t, { tile: LIFT_TILE, stage: 1, bits: BIT.heard, items: [I.GLOWING_FUNGUS] });
  await clickLoc(f, LIFT, LIFT_AT);
  ticks(f, 3);
  assert.deepEqual([at(f), h.stage(f)], [LIFT_TILE, 1]);
  const g = actor(t, { tile: LIFT_TILE, stage: 11, bits: BIT.depths | BIT.valveUnlocked | BIT.poweredOnce });
  await clickLoc(g, LIFT, LIFT_AT);
  until(g, () => at(g).join() === "2725,4456", "descent without fungus");
  ticks(g, 5);
  assert.deepEqual(at(g), [2725, 4452]);
  moveTo(g, [2750, 4436]);
  h.tick(g);
  await clickLoc(g, 4971, [2746, 4436]);
  until(g, () => chatbox(g) === 217, "dark stairs");
  assert.match(h.shown(g).text, /^It's kind of dark down here/);
  await finishBox(t, g);
  ticks(g, 3);
  assert.ok(at(g)[0] < 2800);
});

test("Haunted Mine stairs cannot start or skip an ineligible quest", async (t) => {
  for (const [stage, bits, expected] of [[0, 0, 0], [1, 0, 1], [5, 0, 5], [5, BIT.depths, 7], [11, BIT.depths, 11]]) {
    const f = actor(t, { tile: [2750, 4436], stage, bits, items: [I.GLOWING_FUNGUS] });
    await clickLoc(f, 4971, [2746, 4436]);
    until(f, () => at(f)[0] > 2800, "down the stairs");
    assert.equal(h.stage(f), expected, "from stage " + stage + " with bits " + bits);
  }
});

testWindowRelease("swim", async (t) => {
  const f = await HELD_SCENES["the swim"](t);
  ticks(f, 2);
  return f;
});

test("leaving a swim cancels the queued stroke and any later soaking", async (t) => {
  const f = await HELD_SCENES["the swim"](t);
  h.tick(f);
  moveTo(f, FAR);
  h.tick(f);
  f.player.getInventory().adds(I.TINDERBOX, 1);
  WAYS_OUT["logged out"](f);
  assert.equal(count(f, I.TINDERBOX), 1);
  const g = await HELD_SCENES["the swim"](t);
  ticks(g, 2);
  const queue = g.player.getMovementQueue();
  queue.stepWhileHeld(0, -1);
  WAYS_OUT["in a forced move"](g);
  const where = at(g);
  h.tick(g);
  g.player.setForceMovement(null);
  ticks(g, 2);
  assert.deepEqual(at(g), where);
});

// --- The key and Treus ----------------------------------------------------------------------------------

const DEEP = BIT.heard | BIT.depths | BIT.valveUnlocked | BIT.poweredOnce;
const treusOf = (f) => [...h.core.World.getNpcs()].find((npc) => npc?.getId() === TREUS && npc.getOwner() === f.player) ?? null;
const looks = (f) => f.camera.map((c) => [c.tick - f.from, c.name.slice(10), ...c.args.slice(0, 3)]);

test("73c0ea1a t1430-1451, ade3a5a1 t1289-1310, 8904ca58 t2909-2930: the reach for the key and the summon, tick by tick", async (t) => {
  const f = actor(t, { tile: KEY_TILE, stage: 7, bits: DEEP }), key = crateKey(f), hops = [];
  await npcOption(f, key, "Take");
  until(f, () => f.animations.length, "the reach");
  f.from = f.tick;
  for (let k = 0; k < 4; k++) {
    hops.push(key.getLocation().getY());
    if (k === 2) await npcOption(f, key, "Take"); // recorded: a second click meanwhile does nothing
    assert.equal(h.shown(f), null);
    h.tick(f);
  }
  assert.deepEqual([hops, f.animations.map((a) => a.id), sounds(f)], [[4456, 4455, 4455, 4455], [832], [432]]);
  assert.deepEqual(looks(f), [[0, "MoveTo", 2792, 4456, 400], [0, "LookAt", 2788, 4455, 80], [4, "Reset"]]);
  assert.deepEqual([h.shown(f).text, box(f)[1]], ["What the... ?", 575]);
  await h.continueLine(f);
  assert.equal(chatbox(f), 229);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendString" && c.args[1] === ((229 << 16) | 3)).map((c) => c.args[0]).at(-1),
    "You hear a disembodied voice laughing at you....<col=800000>Poor puny mortal.<br><col=800000>I'm going to have fun with you.");
  assert.equal(h.stage(f), 7);
  clear(f);
  await h.continueLine(f);
  f.from = f.tick;
  const treus = treusOf(f);
  assert.deepEqual([h.stage(f), treus.getLocation().getX(), treus.getLocation().getY(), sounds(f), chatbox(f)], [8, 2788, 4458, [1595], -1]);
  ticks(f, 6);
  assert.deepEqual([varbit(f, BUSY), f.player.getMovementQueue().isMovementBlocked()], [1, true]);
  h.tick(f);
  assert.deepEqual([varbit(f, BUSY), f.player.getMovementQueue().isMovementBlocked()], [0, false], "t1451");
  assert.deepEqual(looks(f), [[0, "MoveTo", 2788, 4454, 400], [0, "LookAt", 2788, 4458, 80], [2, "MoveTo", 2782, 4455, 800], [2, "LookAt", 2788, 4455, 80], [7, "Reset"]]);
});

test("a player who goes elsewhere before speaking has the camera back at once, no line, and the key to reach for again", async (t) => {
  for (const way of ["moved away", "moved on the spot", "dead", "in a forced move"]) for (const after of [0, 1, 3]) {
    const f = actor(t, { tile: KEY_TILE, stage: 7, bits: DEEP });
    await npcOption(f, crateKey(f), "Take");
    until(f, () => f.animations.length, "the reach");
    ticks(f, after);
    WAYS_OUT[way](f);
    ticks(f, 1);
    assert.equal(f.camera.at(-1).name, "sendCameraReset", `${way} after ${after}`);
    if (way !== "dead") assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${way} after ${after}`);
    ticks(f, 5);
    assert.deepEqual([h.shown(f), h.stage(f)], [null, 7], `${way} after ${after}`);
    if (way !== "moved away") continue;
    moveTo(f, KEY_TILE);
    h.tick(f);
    await npcOption(f, crateKey(f), "Take");
    until(f, () => h.shown(f), "the line", 12);
  }
});

test("a teleport out of the summon gives the camera back and takes Treus away", async (t) => {
  for (const after of [0, 1, 4, 6]) {
    const f = await STEPS["the voice"](t);
    await h.continueLine(f);
    ticks(f, after);
    moveTo(f, FAR);
    ticks(f, 1);
    assert.equal(f.camera.at(-1).name, "sendCameraReset", `after ${after}`);
    clear(f);
    ticks(f, 9);
    assert.deepEqual([treusOf(f) === null, f.camera], [true, []], `after ${after}`);
  }
});

/** Treus before the player at stage 8, visible, with one hitpoint left. */
async function cornered(t) {
  const f = await STEPS["the voice"](t);
  await h.continueLine(f);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 90, false);
  moveTo(f, [2779, 4457]);
  const treus = treusOf(f);
  for (let i = 0; i < 20 && treus.isUntargetable() !== false || i < 14; i++) h.tick(f);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 90, false);
  treus.setHitpoints(1);
  const played = [], animate = treus.performAnimation.bind(treus);
  treus.performAnimation = (animation) => { played.push([f.tick, animation.getId()]); return animate(animation); };
  clear(f);
  return { f, treus, played };
}
const strikeDead = (f, npc) => npc.getCombat().getHitQueue().addPendingHit(new h.core.PendingHit(f.player, npc, h.core.CombatFactory.MELEE_COMBAT,
  { delay: 0, damage: 5, rollAccuracy: false, experience: false, handleAfterHitEffects: false }), 0);

test("73c0ea1a t1882-1897: the killing hit's own tick has his fall, stage 9 and the box; he goes four ticks later, and the key comes along", async (t) => {
  const { f, treus, played } = await cornered(t);
  strikeDead(f, treus);
  h.tick(f);
  assert.deepEqual([played.at(-1), h.stage(f), chatbox(f), h.shown(f).text],
    [[f.tick, 5542], 9, 229, "As you make the killing strike, the machinery within the room falls silent."]);
  assert.ok(sounds(f).includes(1597) && sounds(f).includes(1599));
  await h.continueLine(f);
  assert.equal(chatbox(f), -1);
  ticks(f, 2);
  assert.equal(treus.isRegistered(), true, "+3");
  h.tick(f);
  assert.equal(treusOf(f), null, "+4");
  ticks(f, 8);
  moveTo(f, KEY_TILE);
  h.tick(f);
  clear(f);
  const key = crateKey(f), seen = [];
  await npcOption(f, key, "Take");
  until(f, () => count(f, I.CRYSTAL_MINE_KEY), "the key");
  assert.deepEqual([f.animations.map((a) => a.id), chatbox(f)], [[832], -1], "t1895");
  for (let k = 0; k < 3; k++) { seen.push(key.isVisible()); h.tick(f); if (k === 0) assert.equal(chatbox(f), 193, "t1896"); }
  assert.deepEqual(seen, [true, false, true]);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendItemOnInterfaces" && c.args[0] >>> 16 === 193).map((c) => c.args.slice(1)), [[I.CRYSTAL_MINE_KEY, 400]]);
  assert.deepEqual([h.shown(f).text, h.stage(f)], ["You take the key. It doesn't resist anymore.", 9]);
  await h.continueLine(f);
  await npcOption(f, key, "Take");
  ticks(f, 4);
  assert.deepEqual([texts(f), count(f, I.CRYSTAL_MINE_KEY)], [["You already have a key like that."], 1]);
});

test("73c0ea1a t1882-1885: a pickaxe thrown as he falls still lands, and nothing comes after it", async (t) => {
  const { f, treus } = await cornered(t);
  // Up to the tick before his next attack.
  const state = treus.__hauntedMineEncounter;
  until(f, () => state.attackIn === 1 && state.phase === "visible", "his turn", 20);
  clear(f);
  t.mock.method(Math, "random", () => 0.999);
  t.mock.method(h.core.CombatFactory, "applyStyleDamage", (hit, max) => hit.setTotalDamage(max));
  strikeDead(f, treus);
  h.tick(f);
  assert.equal(h.stage(f), 9);
  assert.equal(sounds(f).filter((id) => id === 1611).length, 1, "thrown on that tick");
  const before = f.player.getHitpoints();
  ticks(f, 3);
  assert.equal(f.player.getHitpoints(), before - 15, "it lands");
  ticks(f, 12);
  assert.equal(f.player.getHitpoints(), before - 15);
  assert.equal(sounds(f).filter((id) => [1611, 1608, 1602].includes(id)).length, 1);
});

test("8904ca58 t18386: another player's Treus is there to see, and not to fight", async (t) => {
  const { f, treus } = await cornered(t), g = actor(t, { tile: [2782, 4461], stage: 8, bits: DEEP });
  ticks(g, 3);
  assert.ok([...g.player.getLocalNpcs()].includes(treus));
  await g.connection.dispatch([{ type: "npc_option", index: treus.getIndex(), clickType: 2 }]);
  ticks(g, 6);
  assert.deepEqual([treus.getHitpoints(), treus.getCombat().getTarget() === g.player, h.stage(f)], [1, false, 8]);
});

for (const chamber of [false, true]) test(`a teleport stops the ${chamber ? "chamber" : "patrol"} cart before contact`, async (t) => {
  const f = chamber ? (await cornered(t)).f : actor(t, { tile: [2728, 4500], stage: 3 });
  const tile = chamber ? [2788, 4462] : [2727, 4500];
  const cart = [...h.core.World.getNpcs()].find((npc) => npc?.getId() === (chamber ? 3620 : 3621)
    && (chamber ? npc.getLocation().getY() === 4462 : npc.getLocation().getX() === 2727));
  assert.ok(cart);
  const pos = () => chamber ? cart.getLocation().getX() : cart.getLocation().getY();
  if (!chamber) {
    until(f, () => pos() === 4503, "patrol nearby", 50);
    until(f, () => pos() === 4502, "patrol southbound", 30);
  }
  moveTo(f, tile);
  until(f, () => Math.abs(pos() - tile[chamber ? 0 : 1]) === 1, "cart approaches", 60);
  const before = pos();
  clear(f);
  await WAYS_OUT["casting a teleport"](f);
  h.tick(f);
  assert.deepEqual([pos(), at(f), sounds(f).includes(1603)], [before, tile, false]);
  until(f, () => at(f)[1] < 4000, "teleport landing", 8);
});

test("only the owner can finish the fight and get stage and kill credit", async (t) => {
  const { f, treus } = await cornered(t), g = actor(t, { tile: [2780, 4457], stage: 8, bits: DEEP });
  const kills = [];
  h.PM.createApi("MineKillProbe").onNpcDeath(({ npc, killer }) => {
    if (npc === treus) kills.push(killer === f.player);
  });
  strikeDead(g, treus);
  h.tick(f);
  assert.deepEqual([treus.getHitpoints(), h.stage(f), h.stage(g), kills], [1, 8, 8, []]);
  treus.getCombat().addDamage(g.player, 80);
  strikeDead(f, treus);
  ticks(f, 8);
  assert.deepEqual([h.stage(f), h.stage(g), kills], [9, 8, [true]]);
});

for (const [scene, tick] of [["key reach", 2], ["key line", 4], ["voice", 5]]) {
  testWindowRelease(scene, async (t) => {
    const f = await HELD_SCENES["the reach for the key"](t);
    ticks(f, Math.min(4, tick));
    if (tick === 5) await h.continueLine(f);
    assert.equal(chatbox(f), tick === 2 ? -1 : tick === 4 ? 217 : 229);
    return f;
  });
}

test("a bank or busy modal over the reach, line or voice keeps busy", async (t) => {
  for (const tick of [0, 2, 4, 5]) for (const bank of [true, false]) {
    const f = await HELD_SCENES["the reach for the key"](t), sender = f.player.getPacketSender();
    ticks(f, Math.min(4, tick));
    if (tick === 5) await h.continueLine(f);
    const sent = t.mock.method(sender, "sendVarbit");
    if (bank) f.player.getBank(0).open();
    else {
      sender.setBusyModal(true);
      f.player.setInterfaceId(259);
      sender.sendSubInterface(MAIN_MODAL, 259, 0);
    }
    ticks(f, 7);
    assert.deepEqual([mainModal(f), varbit(f, BUSY), h.stage(f), chatbox(f)], [bank ? 12 : 259, 1, 7, -1]);
    assert.ok(!sent.mock.calls.some(({ arguments: [id, value] }) => id === BUSY && !value));
  }
});

test("a teleport taking over the key scene keeps busy until landing", async (t) => {
  for (const type of ["NORMAL", "TELE_TAB"]) {
    const f = await HELD_SCENES["the reach for the key"](t), sender = f.player.getPacketSender();
    ticks(f, 2);
    const writes = t.mock.method(sender, "sendVarbit");
    h.core.TeleportHandler.teleport(f.player, new h.core.Location(...FAR), h.core.TeleportType[type], false);
    h.tick(f);
    assert.equal(f.player.isTeleportingReturn(), true);
    assert.equal(varbit(f, BUSY), 1);
    assert.ok(!writes.mock.calls.some(({ arguments: [id, value] }) => id === BUSY && !value));
    ticks(f, 8);
    assert.deepEqual([at(f), varbit(f, BUSY), h.stage(f), chatbox(f)], [FAR.slice(0, 2), 0, 7, -1]);
  }
});

test("the last item box closes just its chatbox", async (t) => {
  const f = actor(t, { tile: KEY_TILE, stage: 9 });
  await npcOption(f, crateKey(f), "Take");
  until(f, () => chatbox(f) === 193, "key box");
  const remove = t.mock.method(f.player.getPacketSender(), "sendInterfaceRemoval");
  await h.continueLine(f);
  assert.equal(remove.mock.callCount(), 0);
  assert.equal(chatbox(f), -1);
});

test("the Wiki (Crystal-mine key): a lost one is taken from the crate again, also after the quest; one in the bank is not lost", async (t) => {
  for (const [stage, banked, expected] of [[9, false, 1], [11, false, 1], [11, true, 0]]) {
    const f = actor(t, { tile: KEY_TILE, stage, bits: DEEP });
    if (banked) f.player.getBank(0).add(new h.core.Item(I.CRYSTAL_MINE_KEY, 1), false);
    await npcOption(f, crateKey(f), "Take");
    ticks(f, 4);
    assert.equal(count(f, I.CRYSTAL_MINE_KEY), expected, `stage ${stage}, banked ${banked}`);
  }
});

// --- The crystal ----------------------------------------------------------------------------------------

test("73c0ea1a t2008: the first cut gives the shard and completes the quest on the same tick", async (t) => {
  const f = actor(t, { tile: [2787, 4429], stage: 10, bits: DEEP, items: [I.CHISEL], level: 35 });
  const { Skill } = h.core, strength = () => f.player.getSkillManager().getExperience(Skill.STRENGTH), xp = strength();
  await clickLoc(f, 4926, [2787, 4428]);
  until(f, () => count(f, I.SALVE_SHARD), "the shard");
  assert.deepEqual([h.stage(f), f.player.getInterfaceId(), f.animations.map((a) => a.id), sounds(f), strength() - xp], [11, 153, [9401], [3220], 22000]);
  assert.equal(texts(f)[0], "You cut a shard from the crystal.");
  clear(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  await clickLoc(f, 4926, [2787, 4428]);
  ticks(f, 3);
  assert.deepEqual([count(f, I.SALVE_SHARD), f.player.getInterfaceId() === 153, texts(f).filter((text) => text.includes("shard"))], [2, false, []]);
});

test("using a chisel on the outcrop cuts the shard and finishes the quest", async (t) => {
  const f = actor(t, { tile: [2787, 4429], stage: 10, bits: DEEP, items: [I.CHISEL], level: 35 });
  await useOnLoc(f, I.CHISEL, 4926, [2787, 4428]);
  ticks(f, 3);
  assert.deepEqual([count(f, I.SALVE_SHARD), count(f, I.CHISEL), h.stage(f)], [1, 1, 11]);
});

test("no shard without the level, a chisel or room for it", async (t) => {
  for (const [options, line] of [[{ level: 34, items: [I.CHISEL] }, "You need a Crafting level of 35 to cut a shard from the crystal."],
    [{ level: 35 }, "You don't have anything suitable for cutting the crystals."],
    [{ level: 35, items: [I.CHISEL, ...Array(27).fill(I.BRONZE_DAGGER)] }, "You don't have enough inventory space to hold the crystal."]]) {
    const f = actor(t, { tile: [2787, 4429], stage: 10, bits: DEEP, ...options });
    await clickLoc(f, 4926, [2787, 4428]);
    ticks(f, 3);
    assert.deepEqual([count(f, I.SALVE_SHARD), h.stage(f), texts(f)], [0, 10, [line]]);
  }
});

test("the whole quest by its clicks, from the Zealot to the scroll", async (t) => {
  const f = actor(t, { tile: [3444, 3258], items: [I.CHISEL] }), I_ = h.core.ItemIdentifiers;
  const zealot = await talkTo(f);
  await readTo(f, "Where is the second entrance", FIRST_PICKS);
  await npcOption(f, zealot, "Pickpocket");
  ticks(f, 3);
  assert.deepEqual([h.stage(f), count(f, I_.ZEALOTS_KEY)], [1, 1]);
  const go = async (tile, id, loc, done) => { moveTo(f, tile); h.tick(f); await clickLoc(f, id, loc); until(f, done, `${id}`); };
  await go([3428, 3225], 4915, [3429, 3225], () => at(f)[1] > 9000);
  assert.equal(h.stage(f), 1, "t776: this tunnel leaves it at 1");
  await go([2794, 4493], 4933, [2793, 4493], () => count(f, I_.GLOWING_FUNGUS));
  moveTo(f, [2778, 4505]);
  h.tick(f);
  await useOnLoc(f, I_.GLOWING_FUNGUS, 4974, [2778, 4506]);
  ticks(f, 2);
  assert.deepEqual([count(f, I_.GLOWING_FUNGUS), bits(f) & BIT.startCart, texts(f).at(-1)], [0, 1, "You place the glowing fungus in the mine cart."]);
  // Pull each lever that stands wrong for the Wiki's solution.
  moveTo(f, [2785, 4516]);
  h.tick(f);
  await clickLoc(f, 4950, [2785, 4517]);
  ticks(f, 2);
  assert.ok(texts(f).at(-1).startsWith("You pull the lever."));
  f.player.setAttribute(LEVERS, SOLVED);
  await go(PANEL_TILE, 4949, [2769, 4522], () => mainModal(f) === PANEL);
  await f.connection.dispatch([{ type: "widget_action", widgetId: (PANEL << 16) | 155, groupId: PANEL, childId: 155, buttonNum: 1 }]);
  until(f, () => h.shown(f), "the cart", 16);
  await h.continueLine(f);
  await go([2775, 4537], 4974, CART_AT, () => h.shown(f));
  await h.choose(f, "Take it.");
  moveTo(f, VALVE_TILE);
  h.tick(f);
  await useOnLoc(f, I_.ZEALOTS_KEY, VALVE, VALVE_AT);
  ticks(f, 2);
  await go(LIFT_TILE, LIFT, LIFT_AT, () => at(f).join() === "2725,4456");
  ticks(f, 6);
  assert.equal(h.stage(f), 5);
  await go([2750, 4436], 4971, [2746, 4436], () => at(f)[0] > 2800);
  assert.deepEqual([h.stage(f), at(f)], [7, [2811, 4454]]);
  moveTo(f, KEY_TILE);
  h.tick(f);
  await npcOption(f, crateKey(f), "Take");
  await readTo(f, "You hear a disembodied voice");
  await h.continueLine(f);
  assert.equal(h.stage(f), 8);
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 99);
  moveTo(f, [2779, 4457]);
  for (let i = 0; i < 14; i++) { f.player.setHitpoints(99); h.tick(f); }
  const treus = treusOf(f);
  treus.setHitpoints(1);
  strikeDead(f, treus);
  h.tick(f);
  assert.equal(h.stage(f), 9);
  ticks(f, 6);
  moveTo(f, KEY_TILE);
  h.tick(f);
  await npcOption(f, crateKey(f), "Take");
  until(f, () => h.shown(f), "the key's box");
  await go([2772, 4452], 4964, [2772, 4450], () => at(f)[1] < 4450);
  assert.equal(h.stage(f), 10);
  await go([2787, 4429], 4926, [2787, 4428], () => count(f, I_.SALVE_SHARD));
  assert.deepEqual([h.stage(f), f.player.getInterfaceId()], [11, 153]);
});
