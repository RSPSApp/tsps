// Run after `yarn build`: node --test tests/birds-and-the-wasps-capture.test.cjs
// The Birds and the Wasps against the user's capture TheBirdsAndTheWasps (local 1002658, rev 243): what each talk,
// click and cutscene shows the player, and when the stage, varbits and items change. Real packets, plugins, cache, map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const AT = { bea: [3313, 3376, 0], dealer: [3188, 3494, 0], crate: [3315, 3376, 0], gate: [3304, 3369, 0], killers: [3303, 3388, 0] };
const SPAWN = { bea: 3216, dealer: 3219 };
const ITEM = {
  BOX: 34775, HAT: 34777, STING: 34779, KILLER_STING: 34781, BROWN: 34783, BLACK: 34785, DART: 34787, KILLER_DART: 34789,
  SUPPLIES: 34791, CIDER: 5763, NET: 10010, REPELLENT: 28, SNARE: 10006, FEATHER: 314,
};
const VARBIT = { STAGE: 10992, WASP: [16841, 16842, 16843], KILLER: [16844, 16845, 16846], BIRDS: 16847, CIDER: 16848,
  SPOKEN_WASPS: 16849, WASPS_CAUGHT: 16850, SPOKEN_BIRDS: 16851, BIRDS_NOTICE: 16852, SPOKEN_DARTS: 16853 };
const CUTSCENE_STATUS = 542;
let core, Skill;

before(async () => {
  h.key = "the_birds_and_the_wasps";
  await h.setup([AT.bea, AT.dealer].map(([x, y]) => [x, y]));
  core = h.core;
  new (require("../dist/game/definition/loader/impl/ShopDefinitionLoader").ShopDefinitionLoader)().load();
  require("../dist/game/model/container/shop/ShopManager").ShopManager.initialize();
  Skill = core.Skill;
});
after(() => h.teardown());

/** A player at `who`, with that NPC spawned for them; `vars` are the quest's own varbits. */
function actor(t, who, stage, { items = [], vars = {}, levels = 60, at } = {}) {
  const [x, y, z] = AT[who];
  const f = h.actor(t, { stage, at: at ?? [x + 1, y, z], done: [], items: [], attributes: { "baw:vars": vars } });
  for (const skill of [Skill.HUNTER, Skill.FLETCHING]) {
    f.player.getSkillManager().setMaxLevels(skill, levels);
    f.player.getSkillManager().setCurrentLevel(skill, levels, false);
  }
  for (const entry of items) {
    const [id, amount] = Array.isArray(entry) ? entry : [entry, 1];
    f.player.getInventory().adds(id, amount);
  }
  // The quest's own varbits reach the client (and the NPC forms) as a login sends them.
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.npc = who in SPAWN ? h.spawn(f, SPAWN[who], AT[who]) : null;
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "sendClientScript", "sendInterfaceScript", "mountSubInterface", "closeSubInterface", "sendTabInterface"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push({ tick: f.tick, name, args }); return original(...args); };
  }
  return f;
}
const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const xp = (f, skill) => f.player.getSkillManager().getExperience(skill);
const sounds = (f, from = 0) => f.calls.filter((call) => call.name === "sendSoundEffect" && call.tick >= from).map((call) => call.args[0]);
const heads = (f) => f.calls.filter((call) => call.name === "sendNpcHeadOnInterface").map((call) => call.args[0]);
const varbit = (f, id) => {
  const sent = f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === id);
  return sent.length ? sent.at(-1).args[1] : undefined;
};
const texts = (f, from = 0) => f.messages.slice(from).map((message) => message.text).filter((text) => !/^You have unlocked a new music track/.test(text));
const expression = (f) => {
  const current = f.player.getDialogueManager().getCurrent();
  return current?.expression ?? current?.getExpression?.();
};
const boxItems = (f, from = 0) => f.calls.filter((call) => call.tick >= from && (call.name === "sendItemOnInterface" || call.name === "sendItemOnInterfaces")).map((call) => call.args);

async function until(f, text, picks = []) {
  const queue = [...picks];
  for (let i = 0; i < 300; i++) {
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
/** Continues whatever is up until the chat closes. */
async function finish(f) {
  for (let i = 0; i < 100 && h.shown(f); i++) {
    if (h.shown(f).who === "menu") assert.fail(`menu "${h.shown(f).text}" while finishing`);
    await h.continueLine(f);
  }
  h.ticks(f, 2);
}
function ready(f) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
}
async function useItems(f, a, b) {
  ready(f);
  await f.connection.dispatch([{ type: "inventory_use_on", slot: slotOf(f, a), itemId: a, target: { kind: "inventory", slot: slotOf(f, b), id: b } }]);
  h.tick(f);
}
async function itemOption(f, id, option) {
  ready(f);
  await f.connection.dispatch([{ type: "inventory_action", slot: slotOf(f, id), itemId: id, widgetId: 3214, option }]);
  h.tick(f);
}

// -----------------------------------------------------------------------------------------------
// The start
// -----------------------------------------------------------------------------------------------

test("Bea starts the quest as Yes. opens, baw 10 on 'I'm sure I can help with that!' (135-141)", async (t) => {
  const f = actor(t, "bea", 0);
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Alright, me luvver! Welcome to me farm!");
  assert.equal(heads(f).at(-1), 3216, "the spawn's head (if_setnpchead baw_bea_multi)");
  await until(f, "Well, this place is new");
  await h.continueLine(f);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Yes.|No.", title: "Start The Birds and the Wasps quest?" });
  await h.choose(f, "Yes.");
  assert.equal(h.shown(f).text, "Of course! What do you need?");
  assert.equal(h.stage(f), 5);
  assert.ok(texts(f).some((text) => /started a new quest/.test(text)), JSON.stringify(texts(f)));
  await until(f, "I'm sure I can help with that!");
  assert.equal(h.stage(f), 5);
  await h.continueLine(f);
  assert.equal(h.stage(f), 10);
  assert.match(h.shown(f).text, /^Want a glass o' cider first\?/);
});

test("I'd love one.: the cider's message box (cider over Bea's head), its sound, full run energy, and Bea's later lines (141-160)", async (t) => {
  const f = actor(t, "bea", 5);
  f.player.setRunEnergy?.(10);
  await h.talk(f, f.npc);
  assert.match(h.shown(f).text, /^Of course! What do you need\?/);
  await until(f, "Want a glass o' cider first?");
  await h.continueLine(f);
  assert.equal(h.shown(f).who, "menu");
  await h.choose(f, "I'd love one.");
  assert.equal(h.shown(f).text, "I'd love one.");
  const from = f.tick;
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Bea hands you a glass of cider. You drink it right away and find yourself feeling refreshed.");
  assert.ok(sounds(f, from).includes(2401), JSON.stringify(sounds(f, from)));
  assert.ok(boxItems(f, from).some((args) => args.includes(5763)), "the cider's model on the box");
  assert.equal(varbit(f, VARBIT.CIDER), 1);
  assert.equal(Math.round(f.player.getRunEnergy()), 100);
  await until(f, "When yer've got me bees");
  await finish(f);
  const again = await h.converse(f, () => h.talk(f, f.npc));
  assert.deepEqual(again.slice(0, 2), ["Farmer Bea: Alright, me luvver! When yer've got me bees from the bloke in the Grand Exchange, just pop back.", "PLAYER: Will do!"]);
});

test("No thank you. then Bea offers the cider again on the next talk", async (t) => {
  const f = actor(t, "bea", 10);
  const said = await h.converse(f, () => h.talk(f, f.npc), ["No thank you."]);
  assert.equal(said[0], "Farmer Bea: Alright, me luvver! Want a glass o' cider before headin' off? Just the thing to give ya a bit o' energy before yer go.");
  assert.ok(said.includes("PLAYER: No thank you."), JSON.stringify(said));
  assert.ok(said.some((line) => line.startsWith("Farmer Bea: Fair enough.")), JSON.stringify(said));
  assert.equal(varbit(f, VARBIT.CIDER) ?? 0, 0);
});

test("The bee dealer hands over the box (baw 15) and, once it's gone, another; a full inventory gets his space line (189-215)", async (t) => {
  const f = actor(t, "dealer", 10);
  assert.equal(f.npc.getContentId(f.player), 3220);
  const said = await h.converse(f, () => h.talk(f, f.npc));
  assert.equal(said[0], "Bee dealer: Need any... bees?");
  assert.ok(said.includes("Statement: Out of nowhere, the dealer produces a rather insecure looking box.") || said.some((line) => /Out of nowhere/.test(line)), JSON.stringify(said));
  assert.ok(said.some((line) => /The dealer shoves the box into your hands\./.test(line)), JSON.stringify(said));
  assert.equal(count(f, ITEM.BOX), 1);
  assert.equal(h.stage(f), 15);
  assert.equal(heads(f).at(-1) ?? 3219, 3219);
  const again = await h.converse(f, () => h.talk(f, f.npc));
  assert.equal(again[1], "PLAYER: Thanks, but I'm already at my stinging insect quota right now.");
  f.player.getInventory().delete(ITEM.BOX, 1);
  const lost = await h.converse(f, () => h.talk(f, f.npc));
  assert.equal(lost[1], "PLAYER: I've lost Bea's bees.");
  assert.ok(lost.some((line) => /The dealer shoves a box into your hands\./.test(line)), JSON.stringify(lost));
  assert.equal(count(f, ITEM.BOX), 1);
  const full = actor(t, "dealer", 10, { items: [[995, 1], ...Array.from({ length: 27 }, () => 1511)] });
  const refused = await h.converse(full, () => h.talk(full, full.npc));
  assert.ok(refused.includes("Bee dealer: But you'll need to make some more space to carry them."), JSON.stringify(refused));
  assert.equal(count(full, ITEM.BOX), 0);
  assert.equal(h.stage(full), 10);
});

test("The bee box: agitated insects (red line, sound 12855), a shake calms them (green line, 12858); shaking calm ones stings (1 damage)", async (t) => {
  const f = actor(t, "bea", 15, { items: [ITEM.BOX], at: [3200, 3480, 0] });
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0;
  h.ticks(f, 40);
  const agitated = f.messages.find((message) => /getting agitated/.test(message.text));
  assert.ok(agitated, JSON.stringify(texts(f)));
  assert.match(agitated.text, /^<col=ef1020>You can sense the insects in the box getting agitated\. Best give them a shake\./);
  assert.ok(sounds(f).includes(12855));
  const from = f.tick;
  await itemOption(f, ITEM.BOX, "Shake");
  assert.match(h.shown(f)?.text ?? texts(f, 0).join("|"), /You give the box a firm shake and the insects seem to calm down\./);
  assert.ok(sounds(f, from).includes(12858), JSON.stringify(sounds(f, from)));
  f.player.getDialogueManager().clear?.();
  const hits = f.player.getCombat().getHitQueue();
  const queued = hits.getQueuedDamage();
  const before = f.calls.length;
  await itemOption(f, ITEM.BOX, "Shake");
  assert.match(h.shown(f)?.text ?? "", /don't seem to appreciate being shook/);
  const played = f.calls.slice(before).filter((call) => call.name === "sendSoundEffect").map((call) => call.args[0]);
  assert.deepEqual(played.slice(0, 2), [12856, 519]);
  assert.equal(hits.getQueuedDamage(), queued + 1, "one hitpoint, as the capture's sting");
});

test("A bee box banked and taken back at stage 15 still gets agitated", async (t) => {
  const f = actor(t, "bea", 15, { items: [ITEM.BOX], at: [3200, 3480, 0] });
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0;
  const inventory = f.player.getInventory();
  inventory.deleteNumber(ITEM.BOX, 1);
  h.ticks(f, 80);
  assert.ok(!f.messages.some((message) => /getting agitated/.test(message.text)), "no box, no insects");
  inventory.adds(ITEM.BOX, 1);
  h.ticks(f, 40);
  assert.ok(f.messages.some((message) => /getting agitated/.test(message.text)), JSON.stringify(texts(f)));
});

/** Plays a conversation with a cutscene in it at a player's pace: each line is continued a tick after it shows. */
async function play(f, picks = [], limit = 600) {
  const queue = [...picks];
  const said = [];
  // The killer wasps' scene holds a line 32 ticks (1557-1589).
  for (let i = 0, idle = 0; i < limit && idle < 45; i++) {
    const line = h.shown(f);
    if (!line) { idle++; h.tick(f); continue; }
    idle = 0;
    const last = said.at(-1);
    if (last !== `${line.who}: ${line.text}`) said.push(`${line.who}: ${line.text}`);
    if (line.who === "menu") {
      if (!queue.length) break;
      await h.choose(f, queue.shift());
      continue;
    }
    h.tick(f);
    await h.continueLine(f);
  }
  return said;
}
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };

test("Here are your bees!: the box is handed over (baw 20), and I'd be delighted! plays the wasps cutscene, ending at baw 25 outside (687-811)", async (t) => {
  const f = actor(t, "bea", 15, { items: [ITEM.BOX] });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Here are your bees!");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "You hand over the box of disgruntled insects.");
  assert.equal(count(f, ITEM.BOX), 0);
  assert.equal(h.stage(f), 20);
  await until(f, "I'd be delighted!");
  const from = f.calls.length;
  const said = await play(f);
  assert.ok(said.includes("Farmer Bea: Right, lets get these lil' fuzzy bumblers moved in."), JSON.stringify(said));
  assert.ok(said.includes("PLAYER: Are they...?"), JSON.stringify(said));
  assert.ok(said.includes("Farmer Bea: Every farmer fer 'emself!"), JSON.stringify(said));
  assert.ok(said.includes("PLAYER: Alright, I'll gear up and catch some wasps."), JSON.stringify(said));
  assert.equal(h.stage(f), 25);
  for (const id of VARBIT.WASP) assert.equal(varbit(f, id), 1, `swarm varbit ${id}`);
  assert.equal(varbit(f, VARBIT.SPOKEN_WASPS), 1);
  assert.deepEqual(at(f), [3314, 3376, 0], "back on the farm, where the capture leaves the player");
  assert.ok(f.sent.some((call) => call.name === "sendCameraReset"), "the camera is given back");
  assert.ok(f.sent.some((call) => call.name === "sendClientScript" && call.args[0] === 143 && call.args[1] === 240 && call.args[2] === 0), "cam_forceangle(240, 0) (774)");
  assert.ok(f.sent.some((call) => call.name === "sendCameraMoveTo" || call.name === "sendCameraLookAt"), "the scene moved the camera");
  assert.equal(f.player.getPrivateArea?.() ?? null, null, "out of the scene's instance");
  assert.equal(f.player.isBlockMovement?.() ?? false, false, "movement is given back");
  // The cutscene state live set at 710 and cleared at 774: on during the scene, off after it.
  const sent = (name) => f.calls.slice(from).filter((call) => call.name === name).map((call) => call.args.slice(0, 2));
  for (const [id, on] of [[4606, 3], [542, 1], [6719, 2], [12139, 1], [18141, 1], [17775, 1]]) {
    const values = sent("sendVarbit").filter(([varbit]) => varbit === id).map(([, value]) => value);
    assert.deepEqual([values.includes(on), values.at(-1)], [true, 0], `varbit ${id}: ${JSON.stringify(values)}`);
  }
  for (const [id, on] of [[5589, 56], [5588, 1]]) {
    const values = sent("sendConfig").filter(([varp]) => varp === id).map(([, value]) => value);
    assert.deepEqual([values.includes(on), values.at(-1)], [true, 0], `varp ${id}: ${JSON.stringify(values)}`);
  }
});

test("Before watching the bees move in (baw 20), Bea asks again and the scene plays", async (t) => {
  const f = actor(t, "bea", 20);
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "You wanna watch me rehome these bees?");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "I'd be delighted!");
  const said = await play(f);
  assert.ok(said.includes("Farmer Bea: Wasps?!"), JSON.stringify(said));
  assert.equal(h.stage(f), 25);
});

test("A ground click on the scene's first line ends it as live did: fade, back at the farm two ticks later, stage kept (714-723)", async (t) => {
  const f = actor(t, "bea", 20);
  await h.talk(f, f.npc);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "I'd be delighted!");
  await h.continueLine(f);
  for (let i = 0; i < 20 && h.shown(f)?.text !== "Right, lets get these lil' fuzzy bumblers moved in."; i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "Right, lets get these lil' fuzzy bumblers moved in.");
  assert.notEqual(f.player.getPrivateArea?.() ?? null, null, "inside the copy");
  // The camera live set at 711, on the copy's tiles: from 3316,3354 at 620 to 3316,3363 at 619, rates 232/100,
  // relative to the player at 3317,3361.
  const [px, py] = at(f);
  const shot = (name) => f.sent.filter((call) => call.name === name).at(-1)?.args;
  const [mx, my, mh, mr] = shot("sendCameraMoveTo");
  const [lx, ly, lh, lr] = shot("sendCameraLookAt");
  assert.deepEqual([mx - px, my - py, mh, mr, lx - px, ly - py, lh, lr],
    [-1, -7, 620, { rate: 232, rate2: 100 }, -1, 2, 619, { rate: 232, rate2: 100 }]);
  const from = f.sent.length;
  await f.connection.dispatch([{ type: "move", worldX: 3316, worldY: 3365, modifierFlags: 0, run: false }]);
  h.tick(f);
  const fades = () => f.sent.slice(from).filter((call) => call.name === "mountSubInterface" && JSON.stringify(call.args).includes("948"));
  assert.equal(fades().length, 1, "faded out on the click");
  assert.notEqual(h.shown(f)?.text, "Right, lets get these lil' fuzzy bumblers moved in.", "the line is gone");
  h.tick(f); h.tick(f);
  assert.deepEqual(at(f), [3314, 3376, 0], "back where the capture puts the player (717)");
  assert.equal(f.player.getPrivateArea?.() ?? null, null, "out of the copy");
  assert.ok(f.sent.slice(from).some((call) => call.name === "sendCameraReset"));
  assert.ok(f.sent.slice(from).some((call) => call.name === "sendClientScript" && call.args[0] === 143 && call.args[1] === 240 && call.args[2] === 0), "cam_forceangle(240, 0) (717)");
  assert.equal(h.stage(f), 20, "the stage stays");
  for (let i = 0; i < 8; i++) h.tick(f);
  assert.equal(fades().length, 2, "faded back in (721)");
  assert.equal(f.player.isBlockMovement?.() ?? false, false, "movement is given back");
  assert.equal(h.shown(f) ?? null, null, "no chatbox left");
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "You wanna watch me rehome these bees?", "Bea offers it again (730)");
});

test("A widget click that takes a scene line away (an inventory Drop) ends the scene too; the side tabs close for it and come back (710, 715, 717)", async (t) => {
  const f = actor(t, "bea", 20, { items: [[ITEM.STING, 5]] });
  await h.talk(f, f.npc);
  await h.continueLine(f);
  const opened = f.sent.length;
  await h.continueLine(f);
  for (let i = 0; i < 20 && h.shown(f)?.text !== "Right, lets get these lil' fuzzy bumblers moved in."; i++) h.tick(f);
  assert.notEqual(f.player.getPrivateArea?.() ?? null, null, "inside the copy");
  assert.ok(f.sent.slice(opened).filter((call) => call.name === "closeSubInterface").length >= 9, "the nine side tabs close");
  const slot = f.player.getInventory().getSlotForItemId(ITEM.STING);
  const from = f.sent.length;
  await f.connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 7, slot, itemId: ITEM.STING }]);
  for (let i = 0; i < 4; i++) h.tick(f);
  assert.equal(f.player.getPrivateArea?.() ?? null, null, "out of the copy");
  assert.deepEqual(at(f), [3314, 3376, 0]);
  for (let i = 0; i < 8; i++) h.tick(f);
  assert.equal(f.player.isBlockMovement?.() ?? false, false, "movement is given back");
  assert.ok(f.sent.slice(from).filter((call) => call.name === "sendTabInterface").length >= 9, "the nine side tabs come back");
  assert.equal(h.stage(f), 20);
});

test("A scene left from the farm's east side still ends at the crate (774)", async (t) => {
  const f = actor(t, "bea", 20);
  await h.talk(f, f.npc);
  await h.continueLine(f);
  await h.continueLine(f);
  for (let i = 0; i < 200 && h.shown(f)?.text !== "Every farmer fer 'emself!"; i++) {
    if (h.shown(f)) await h.continueLine(f); else h.tick(f);
  }
  assert.equal(h.shown(f)?.text, "Every farmer fer 'emself!");
  await h.continueLine(f);
  await f.connection.dispatch([{ type: "varp_transmit", varpId: 173, value: 1 }]);
  // As far as Bea's next line: with the scene over, a click on that is a walk like any other.
  for (let i = 0; i < 9; i++) {
    const [x, y] = at(f);
    await f.connection.dispatch([{ type: "move", worldX: x + 12, worldY: y, modifierFlags: 0, run: false }]);
    h.tick(f);
  }
  for (let i = 0; i < 10; i++) h.tick(f);
  assert.equal(f.player.getPrivateArea?.() ?? null, null, "out of the copy");
  assert.deepEqual(at(f), [3314, 3376, 0]);
});

for (const [when, between] of [["on a scene line", false], ["between its lines", true]]) {
  test(`A death inside a scene (${when}) respawns the player where any death does, not at the farm`, async (t) => {
    const f = actor(t, "bea", 20);
    t.mock.method(h.PM, "emitShouldDropItemsOnDeath", () => false);
    await h.talk(f, f.npc);
    await h.continueLine(f);
    await h.continueLine(f);
    for (let i = 0; i < 20 && h.shown(f)?.text !== "Right, lets get these lil' fuzzy bumblers moved in."; i++) h.tick(f);
    assert.notEqual(f.player.getPrivateArea?.() ?? null, null, "inside the copy");
    if (between) {
      await h.continueLine(f);
      assert.equal(h.shown(f) ?? null, null, "no line up");
    }
    const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
    core.TaskManager.submit(new PlayerDeathTask(f.player));
    for (let i = 0; i < 12; i++) h.tick(f);
    assert.equal(f.player.getPrivateArea?.() ?? null, null, "out of the copy");
    assert.deepEqual(at(f), [3222, 3218, 0], "the respawn point");
    assert.equal(f.player.isBlockMovement?.() ?? false, false, "movement is given back");
    assert.equal(h.stage(f), 20);
  });
}

test("A logout inside the birds scene saves the player at the farm with the stage unchanged, and Bea plays it again", async (t) => {
  const f = actor(t, "bea", 30, { vars: { 16849: 1 }, items: [[ITEM.STING, 50]] });
  await h.talk(f, f.npc);
  for (let i = 0; i < 40 && !(f.player.getPrivateArea?.()); i++) {
    if (h.shown(f) && h.shown(f).who !== "menu") await h.continueLine(f);
    h.tick(f);
  }
  assert.notEqual(f.player.getPrivateArea?.() ?? null, null, "inside the copy");
  const actors = core.World.getNpcs().toArray?.().filter((npc) => npc && [3221, 3222, 3224].includes(npc.getId())).length ?? 0;
  assert.deepEqual(f.player.getAttribute("birds-and-the-wasps:scene-exit"), [3314, 3376, 0], "the exit is kept for a server stop");
  f.player.onLogout(); // the real logout: the scene's area leaves with logout = true
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.tick(f);
  assert.deepEqual(at(f), [3314, 3376, 0], "saved at the scene's exit, not in the copy");
  assert.equal(f.player.getAttribute("birds-and-the-wasps:scene-exit") ?? null, null);
  assert.equal(h.stage(f), 30, "the stage before the scene");
  const left = core.World.getNpcs().toArray?.().filter((npc) => npc && npc.isRegistered?.() !== false && [3221, 3222, 3224].includes(npc.getId())).length ?? 0;
  assert.ok(left < actors || actors === 0, `the scene's actors are gone (${actors} -> ${left})`);
  // The player who left is out of the world and answers nothing more: the next login is a new player given the save.
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const back = actor(t, "bea", 0);
  PlayerSave.fromPlayer(f.player).applyToPlayer(back.player);
  h.PM.emitPlayerLogin({ player: back.player, username: back.player.getUsername(), isNewAccount: false });
  assert.equal(back.player.getMovementQueue().isMovementBlocked(), false, "movement is not left blocked");
  assert.equal(h.stage(back), 30, "the saved stage");
  assert.equal(count(back, ITEM.STING), 50, "the stings are kept");
  await h.talk(back, back.npc);
  await play(back);
  assert.equal(h.stage(back), 35, "the scene plays again from the hand-in talk");
});

test("Examine: the dealer's line live sent (261), and the Wiki's for Bea, the swarms and the buzzards", (t) => {
  const examine = (f, npc) => npc.getCurrentDefinition(f.player).getExamine();
  const dealer = actor(t, "dealer", 10);
  assert.equal(examine(dealer, dealer.npc), "A bee in the hand is worth two in the hive.");
  const bea = actor(t, "bea", 55);
  assert.equal(examine(bea, bea.npc), "Bea believes bees be bringing big bucks.");
  const wasps = actor(t, "bea", 25, { vars: { 16841: 1 } });
  assert.equal(examine(wasps, swarm(wasps, 16475, [3314, 3366, 0])), "Also known as cloud of ouch.");
  const birds = actor(t, "bea", 35);
  assert.equal(examine(birds, swarm(birds, 16878, [3313, 3354, 0])), "The buzzing is wasps in its belly.");
});

// -----------------------------------------------------------------------------------------------
// The crate and the wasps
// -----------------------------------------------------------------------------------------------

test("The crate (Equipment crate from baw 21): each pick hands its item with sound 2582, Take everything the full set (848-865)", async (t) => {
  const f = actor(t, "crate", 25);
  const from = f.calls.length;
  await h.clickObject(f, 26249, AT.crate);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Insect net.|Bee hunter's hat.|Insect repellent.|Take everything.|Take nothing.", title: "What would you like to take?" });
  await h.choose(f, "Insect net.");
  assert.equal(h.shown(f).text, "You take an insect net from the crate.");
  assert.equal(count(f, ITEM.NET), 1);
  assert.ok(f.calls.slice(from).some((call) => call.name === "sendSoundEffect" && call.args[0] === 2582));
  await h.continueLine(f);
  assert.equal(h.shown(f).who, "menu", "the crate's menu again");
  await h.choose(f, "Take everything.");
  assert.equal(h.shown(f).text, "You take a full set of equipment from the crate.", JSON.stringify(f.said.slice(-6)));
  assert.equal(count(f, ITEM.NET), 2);
  assert.equal(count(f, ITEM.HAT), 1);
  assert.equal(count(f, ITEM.REPELLENT), 1);
  const all = actor(t, "crate", 25);
  await h.clickObject(all, 26249, AT.crate, 2);
  assert.equal(h.shown(all).text, "You take a full set of equipment from the crate.");
  assert.deepEqual([count(all, ITEM.NET), count(all, ITEM.HAT), count(all, ITEM.REPELLENT)], [1, 1, 1]);
  const full = actor(t, "crate", 25, { items: Array.from({ length: 28 }, () => 1511) });
  await h.clickObject(full, 26249, AT.crate);
  assert.equal(h.shown(full).text, "You don't have space to take anything from the crate.");
});

function equipped(f) {
  const { Equipment, Item } = core;
  f.player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ITEM.NET, 1));
  f.player.getEquipment().setItem(Equipment.HEAD_SLOT, new Item(ITEM.HAT, 1));
}
function swarm(f, spawnId, tile) {
  const npc = h.spawn(f, spawnId, tile);
  npc.setBlockMovement?.(true);
  return npc;
}

test("Catch: refusals without a net, without a hat, with a full inventory; with both, a sting a tick next to the swarm (909-989)", async (t) => {
  const f = actor(t, "bea", 25, { vars: { 16841: 1 }, at: [3312, 3366, 0] });
  const wasps = swarm(f, 16475, [3314, 3366, 0]);
  assert.equal(wasps.getContentId(f.player), 3226);
  await h.talk(f, wasps);
  assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["StatementDialogue", "You need to be holding an insect net to catch these wasps."], "a message box ({{tbox}})");
  await finish(f);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(ITEM.NET, 1));
  await h.talk(f, wasps);
  assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["StatementDialogue", "The wasps sting you in the face. Some sort of protective hat is probably in order."], "a message box ({{tbox}})");
  await finish(f);
  equipped(f);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.5;
  const xp0 = xp(f, Skill.HUNTER);
  await h.talk(f, wasps);
  h.ticks(f, 6);
  assert.ok(count(f, ITEM.STING) >= 4, `stings ${count(f, ITEM.STING)}`);
  assert.ok(f.animations.some((a) => a.id === 6606), "the net throw");
  assert.ok(sounds(f).includes(818) || sounds(f).includes(819), "the swarm on the first catch");
  assert.ok(xp(f, Skill.HUNTER) > xp0);
  const full = actor(t, "bea", 25, { vars: { 16841: 1 }, at: [3312, 3366, 0], items: Array.from({ length: 28 }, () => 1511) });
  equipped(full);
  const other = swarm(full, 16475, [3314, 3366, 0]);
  await h.talk(full, other);
  assert.deepEqual([h.shown(full)?.who, h.shown(full)?.text], ["StatementDialogue", "You need more inventory space to catch these wasps."], "a message box ({{tbox}})");
});

test("After the quest wasps stay catchable; killer wasps need 12 Hunter (Wiki, Killer wasp swarm)", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.5;
  const f = actor(t, "bea", 55, { vars: { 16841: 1 }, at: [3312, 3366, 0] });
  equipped(f);
  await h.talk(f, swarm(f, 16475, [3314, 3366, 0]));
  h.ticks(f, 4);
  assert.ok(count(f, ITEM.STING) >= 1, "a wasp sting after completion");
  const low = actor(t, "bea", 55, { vars: { 16844: 1 }, levels: 11, at: [3301, 3387, 0] });
  equipped(low);
  await h.talk(low, swarm(low, 16478, [3303, 3387, 0]));
  h.ticks(low, 3);
  assert.ok(texts(low).includes("You need a Hunter level of at least 12 to catch these wasps."), JSON.stringify(texts(low)));
  assert.equal(count(low, ITEM.KILLER_STING), 0);
  const ok = actor(t, "bea", 55, { vars: { 16844: 1 }, levels: 12, at: [3301, 3387, 0] });
  equipped(ok);
  await h.talk(ok, swarm(ok, 16478, [3303, 3387, 0]));
  h.ticks(ok, 4);
  assert.ok(count(ok, ITEM.KILLER_STING) >= 1, "a killer wasp sting at 12 Hunter");
});

test("A Hunter 1 player wields the crate's insect net: the quest has no requirements (Wiki, Insect net)", async (t) => {
  const f = actor(t, "crate", 25, { levels: 1, items: [ITEM.NET] });
  await itemOption(f, ITEM.NET, "Wield");
  h.tick(f);
  assert.equal(f.player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId(), ITEM.NET, JSON.stringify(texts(f)));
});

test("A swarm that stops gives one doubled catch, on the second throw after it stops; a swarm still from the start none (934-2065, 2086)", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.5;
  const perTick = async (moveAfter) => {
    const f = actor(t, "bea", 55, { vars: { 16841: 1 }, at: [3312, 3366, 0] });
    equipped(f);
    const wasps = swarm(f, 16475, [3313, 3366, 0]);
    await h.talk(f, wasps);
    const got = [];
    let last = count(f, ITEM.STING);
    for (let i = 0; i < 6; i++) {
      if (i === moveAfter) wasps.setLocation(new core.Location(3313, 3367, 0));
      h.tick(f);
      got.push(count(f, ITEM.STING) - last);
      last = count(f, ITEM.STING);
    }
    return got;
  };
  // Moved on the first tick: that throw is single, the first still one single, the second doubled, then single.
  assert.deepEqual(await perTick(0), [1, 1, 2, 1, 1, 1]);
  assert.deepEqual(await perTick(-1), [1, 1, 1, 1, 1, 1], "never moved: no double");
});

test("Repellent used on a calm swarm mid-catch says nothing and the catch goes on (984-988)", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.5;
  const f = actor(t, "bea", 55, { vars: { 16841: 1 }, at: [3312, 3366, 0], items: [[ITEM.REPELLENT, 1]] });
  equipped(f);
  const wasps = swarm(f, 16475, [3313, 3366, 0]);
  await h.talk(f, wasps);
  h.tick(f);
  const from = f.messages.length;
  const before = count(f, ITEM.STING);
  const slot = f.player.getInventory().getSlotForItemId(ITEM.REPELLENT);
  await f.connection.dispatch([{ type: "inventory_use_on", itemId: ITEM.REPELLENT, slot, target: { kind: "npc", id: wasps.getIndex() } }]);
  h.ticks(f, 3);
  assert.deepEqual(texts(f, from), [], "no line");
  assert.equal(count(f, ITEM.REPELLENT), 1);
  assert.equal(varbit(f, VARBIT.WASP[0]), 1, "still calm");
  assert.ok(count(f, ITEM.STING) > before, "the catch goes on");
});

test("Catch clicked five times a tick still throws once a tick (live: one throw a tick, 909-2084)", async (t) => {
  const f = actor(t, "bea", 55, { vars: { 16841: 1 }, at: [3313, 3366, 0] });
  equipped(f);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.5;
  const wasps = swarm(f, 16475, [3314, 3366, 0]);
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 5; k++) await f.connection.dispatch([{ type: "npc_option", index: wasps.getIndex(), clickType: 1 }]);
    h.tick(f);
  }
  // At most two stings a throw (a standing swarm), so at most eight in four ticks.
  assert.ok(count(f, ITEM.STING) <= 8, `${count(f, ITEM.STING)} stings`);
  assert.ok(count(f, ITEM.STING) >= 1);
});

test("The 50th sting while Bea waits: the notification varbit and the player's line (989)", async (t) => {
  const f = actor(t, "bea", 25, { vars: { 16841: 1 }, at: [3312, 3366, 0], items: [[ITEM.STING, 48]] });
  equipped(f);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.5;
  const wasps = swarm(f, 16475, [3314, 3366, 0]);
  await h.talk(f, wasps);
  h.ticks(f, 4);
  assert.equal(varbit(f, VARBIT.WASPS_CAUGHT), 1);
  assert.equal(h.shown(f)?.text, "Looks like I've caught enough. I'd best let Bea know.");
  assert.equal(expression(f), 588);
});

test("An enraged swarm (varbit 2, sound 12856, message box) is calmed by Spray or the repellent, kept (1021, 2082)", async (t) => {
  const f = actor(t, "bea", 25, { vars: { 16841: 1 }, at: [3312, 3366, 0] });
  equipped(f);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0;
  const wasps = swarm(f, 16475, [3314, 3366, 0]);
  await h.talk(f, wasps);
  h.ticks(f, 4);
  assert.equal(varbit(f, VARBIT.WASP[0]), 2);
  assert.equal(wasps.getContentId(f.player), 3227);
  assert.equal(h.shown(f)?.text, "The wasps become enraged with you!");
  assert.ok(sounds(f).includes(12856));
  assert.equal(count(f, ITEM.STING), 1, "the enraging first throw still catches its sting (1035)");
  assert.ok(!sounds(f).includes(818), "swarm_buzz_2 only on the enrage tick");
  await finish(f);
  await h.talk(f, wasps);
  assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["StatementDialogue", "You need to have some insect repellent to spray these wasps."], "a message box ({{tbox}})");
  await finish(f);
  f.player.getInventory().adds(ITEM.REPELLENT, 1);
  await h.talk(f, wasps);
  h.ticks(f, 2);
  assert.equal(h.shown(f)?.text, "You calm the wasps down a bit by spraying them with insect repellent.");
  assert.equal(varbit(f, VARBIT.WASP[0]), 1);
  assert.equal(count(f, ITEM.REPELLENT), 1, "the repellent is kept");
  assert.ok(sounds(f).includes(1277));
});

// -----------------------------------------------------------------------------------------------
// The birds
// -----------------------------------------------------------------------------------------------

test("Bea at baw 25 before 50 stings reminds the player how to get rid of them", async (t) => {
  const f = actor(t, "bea", 25, { vars: { 16849: 1 }, items: [[ITEM.STING, 12]] });
  const said = await h.converse(f, () => h.talk(f, f.npc));
  assert.equal(said[0], "Farmer Bea: Ain't got two bees t'rub togetha' and now we got wasps squattin' in me 'ives!");
  assert.equal(said[1], "PLAYER: Could you remind me how to get rid of them?");
  assert.equal(said.at(-1), "PLAYER: Alright, I'll gear up and catch some wasps.");
  assert.equal(h.stage(f), 25);
});

test("50 stings shown to Bea (kept): the sounds she hears, the birds cutscene to baw 35, then two bird snares (1093-1204)", async (t) => {
  const f = actor(t, "bea", 25, { vars: { 16849: 1, 16850: 1, 16841: 1, 16842: 1, 16843: 1 }, items: [[ITEM.STING, 50]] });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "I've caught 50 wasps. Here, I have some of their stings as proof.");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "You show the wasp stings to Bea.");
  assert.equal(count(f, ITEM.STING), 50, "shown, not taken");
  await until(f, "... Did ye hear tha'?");
  assert.ok(sounds(f).includes(306), JSON.stringify(sounds(f)));
  const said = await play(f);
  assert.ok(said.includes("Farmer Bea: See anythin'?"), JSON.stringify(said));
  assert.ok(said.includes("PLAYER: Yeah, I spotted something."), JSON.stringify(said));
  assert.ok(said.some((line) => /Bea hands you some bird snares\./.test(line)), JSON.stringify(said));
  assert.equal(said.at(-1), "PLAYER: Alright, back in a bit!");
  assert.equal(h.stage(f), 35);
  assert.equal(count(f, ITEM.SNARE), 2);
  assert.equal(varbit(f, VARBIT.SPOKEN_BIRDS), 1);
  assert.deepEqual(at(f), [3314, 3376, 0]);
  assert.ok(f.sent.some((call) => call.name === "sendCameraReset"));
});

test("Bea's snares at baw 35: two with none, one with one, none with two; no room gets her space line (Wiki)", async (t) => {
  const cases = [[[], 2, /Bea hands you some bird snares\./], [[ITEM.SNARE], 2, /Bea hands you a bird snare\./], [[[ITEM.SNARE, 2]], 2, null]];
  for (const [items, total, line] of cases) {
    const f = actor(t, "bea", 35, { vars: { 16851: 1 }, items });
    const said = await h.converse(f, () => h.talk(f, f.npc));
    assert.equal(said[0], "PLAYER: Could you remind me how to deal with those birds?");
    if (line) assert.ok(said.some((s) => line.test(s)), JSON.stringify(said));
    else assert.ok(!said.some((s) => /hands you/.test(s)), JSON.stringify(said));
    assert.equal(count(f, ITEM.SNARE), total);
  }
  const full = actor(t, "bea", 35, { vars: { 16851: 1 }, items: Array.from({ length: 28 }, () => 1511) });
  const said = await h.converse(full, () => h.talk(full, full.npc));
  assert.ok(said.includes("Farmer Bea: You'll need a bit more space to 'elp. Got some bird snares for ya here."), JSON.stringify(said));
  assert.equal(count(full, ITEM.SNARE), 0);
});

test("A honey buzzard caught at baw 35 counts (16847), and the fifth with 50 brown feathers gives the notice and line (1281-1463)", async (t) => {
  const f = actor(t, "bea", 35, { vars: { 16851: 1, 16847: 4 }, items: [[ITEM.BROWN, 50]] });
  h.PM.emitCustomEvent("hunter:success", { player: f.player, npcId: 16879, xp: 34 });
  assert.equal(varbit(f, VARBIT.BIRDS), 5);
  assert.equal(varbit(f, VARBIT.BIRDS_NOTICE), 1);
  assert.equal(h.shown(f)?.text, "Looks like I've caught enough. I'd best let Bea know.");
  const black = actor(t, "bea", 35, { vars: { 16847: 2 } });
  h.PM.emitCustomEvent("hunter:success", { player: black.player, npcId: 16881, xp: 87 });
  assert.equal(varbit(black, VARBIT.BIRDS) ?? 2, 2, "black honey buzzards are not Bea's five");
});

// -----------------------------------------------------------------------------------------------
// The killer wasps and the darts
// -----------------------------------------------------------------------------------------------

test("Five birds and 50 feathers: baw 40, the killer wasps cutscene (two message boxes first) to baw 45, Bea's ask (1484-1610)", async (t) => {
  const f = actor(t, "bea", 35, { vars: { 16851: 1, 16847: 5, 16852: 1 }, items: [[ITEM.BROWN, 50], [ITEM.STING, 50]] });
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "I've culled some birds and collected 50 of their feathers.");
  await h.continueLine(f);
  assert.equal(h.stage(f), 40);
  await until(f, "Let's go get them set up then.");
  const said = await play(f);
  const boxes = said.filter((line) => /new hives|some time later/.test(line));
  assert.equal(boxes.length, 2, JSON.stringify(said));
  assert.ok(said.includes("PLAYER: So you say these killer wasps are much worse than the normal ones?"), JSON.stringify(said));
  assert.ok(said.includes("PLAYER: Doesn't look like it..."), JSON.stringify(said));
  assert.equal(said.at(-1), "PLAYER: Can't hurt to try.");
  assert.equal(h.stage(f), 45);
  for (const id of VARBIT.KILLER) assert.equal(varbit(f, id), 1, `killer swarm ${id}`);
  assert.equal(varbit(f, VARBIT.SPOKEN_DARTS), 1);
  assert.equal(count(f, ITEM.BROWN), 50, "the feathers are kept for the darts");
  assert.deepEqual(at(f), [3314, 3376, 0]);
});

test("Darts: a sting on a feather before Bea asks is refused; at baw 45 ten a go, 0.5 XP each, killer darts at 15 Fletching (1644-1647)", async (t) => {
  const early = actor(t, "bea", 35, { items: [[ITEM.STING, 5], [ITEM.BROWN, 5]] });
  await useItems(early, ITEM.STING, ITEM.BROWN);
  assert.deepEqual([h.shown(early)?.who, h.shown(early)?.text], ["DoubleItemStatementDialogue", "You are not sure how or why you would combine these two items."], "a message box ({{tbox}})");
  assert.equal(count(early, ITEM.DART), 0);
  const f = actor(t, "bea", 45, { vars: { 16853: 1 }, items: [[ITEM.STING, 50], [ITEM.BROWN, 50], [ITEM.FEATHER, 20]] });
  const before = xp(f, Skill.FLETCHING);
  await useItems(f, ITEM.STING, ITEM.BROWN);
  h.ticks(f, 2);
  assert.equal(count(f, ITEM.DART), 10);
  assert.equal(count(f, ITEM.STING), 40);
  assert.equal(count(f, ITEM.BROWN), 40);
  assert.ok(texts(f).includes("You finish making 10 darts."), JSON.stringify(texts(f)));
  assert.ok(f.animations.some((a) => a.id === 15176));
  assert.equal(xp(f, Skill.FLETCHING) - before, 5);
  await useItems(f, ITEM.FEATHER, ITEM.STING);
  h.ticks(f, 2);
  assert.equal(count(f, ITEM.DART), 20, "any feather the Wiki lists");
  const low = actor(t, "bea", 45, { levels: 10, vars: { 16853: 1 }, items: [[ITEM.KILLER_STING, 5], [ITEM.BLACK, 5]] });
  await useItems(low, ITEM.KILLER_STING, ITEM.BLACK);
  assert.equal(count(low, ITEM.KILLER_DART), 0);
  const high = actor(t, "bea", 45, { vars: { 16853: 1 }, items: [[ITEM.KILLER_STING, 6], [ITEM.BLACK, 20]] });
  const hx = xp(high, Skill.FLETCHING);
  await useItems(high, ITEM.KILLER_STING, ITEM.BLACK);
  h.ticks(high, 2);
  assert.equal(count(high, ITEM.KILLER_DART), 6);
  assert.ok(texts(high).includes("You finish making 6 darts."), JSON.stringify(texts(high)));
  assert.equal(xp(high, Skill.FLETCHING) - hx, 15);
});

test("A feather on a made dart: 'Nothing interesting happens.' (2106)", async (t) => {
  for (const [feather, dart] of [[ITEM.BROWN, ITEM.DART], [ITEM.BLACK, ITEM.DART], [ITEM.BLACK, ITEM.KILLER_DART]]) {
    const f = actor(t, "bea", 55, { items: [[feather, 5], [dart, 5]] });
    await useItems(f, feather, dart);
    assert.ok(f.messages.some((m) => m.text === "Nothing interesting happens."), `${feather} on ${dart}`);
    assert.deepEqual([count(f, feather), count(f, dart)], [5, 5]);
  }
});

test("Inspect on a wasp dart: the transcript's item box", async (t) => {
  const f = actor(t, "bea", 45, { items: [[ITEM.DART, 3]] });
  await itemOption(f, ITEM.DART, "Inspect");
  assert.equal(h.shown(f)?.who, "ItemStatementDialogue", "an item box with the dart ({{tbox}})");
  assert.match(h.shown(f)?.text ?? "", /^Some darts made using wasp stings\./);
});

test("Bea at baw 45: no darts gets the ask again, some darts her 'best o' a bad job', 50 the ending and the quest (1650-1684)", async (t) => {
  const none = actor(t, "bea", 45, { vars: { 16853: 1 } });
  const asked = await h.converse(none, () => h.talk(none, none.npc));
  assert.equal(asked[0], "PLAYER: What did you want me to do again?");
  const some = actor(t, "bea", 45, { vars: { 16853: 1 }, items: [[ITEM.DART, 20]] });
  const made = await h.converse(some, () => h.talk(some, some.npc));
  assert.ok(made[0].startsWith("PLAYER: I've made some darts using the stings and feathers I gathered."), JSON.stringify(made));
  assert.equal(made[1], "Farmer Bea: Well, at least we're makin' the best o' a bad job.");
  assert.equal(h.stage(some), 45);
  const f = actor(t, "bea", 45, { vars: { 16853: 1 }, items: [[ITEM.DART, 50]] });
  const hunter = xp(f, Skill.HUNTER);
  const fletching = xp(f, Skill.FLETCHING);
  await h.talk(f, f.npc);
  assert.ok(h.shown(f).text.startsWith("I've made 50 darts"), h.shown(f).text);
  await until(f, "Sounds good to me.");
  assert.equal(expression(f), 567, "chathap1 on the quest's page (1666); Bea's own page has chatneu1 (1834)");
  await until(f, "You glance around at the mess of insects and birds on the plot of land.");
  await until(f, "It's certainly a unique farm we've created here.");
  assert.equal(h.stage(f), 45);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /^It's a shame I won't get me 'oney/);
  assert.equal(h.stage(f), 50, "on the continue of the player's line (1673)");
  await until(f, "Happy to be a part of it!");
  assert.equal(h.stage(f), 50);
  const jingles = [];
  const sender = f.player.getPacketSender();
  const sendJingle = sender.sendJingle.bind(sender);
  sender.sendJingle = (id, ...rest) => { jingles.push(id); return sendJingle(id, ...rest); };
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.deepEqual(jingles, [154], "quest complete 3 (1684)");
  assert.equal(h.stage(f), 55);
  assert.ok(h.quest().isComplete(f.player));
  assert.equal(xp(f, Skill.HUNTER) - hunter, 1000);
  assert.equal(xp(f, Skill.FLETCHING) - fletching, 250);
  assert.equal(count(f, ITEM.DART), 50, "the darts are not taken (1684)");
  const strings = f.calls.filter((call) => call.name === "sendString").map((call) => call.args[0]);
  assert.ok(strings.includes("You have completed The Birds and the Wasps!"), "the scroll's title");
  for (const line of ["1 Quest Point", "1,000 Hunter XP", "250 Fletching XP", "Ability to hunt wasps and", "honey buzzards", "Ability to fletch wasp darts"]) {
    assert.ok(strings.includes(line), `scroll line ${line}`);
  }
});

// -----------------------------------------------------------------------------------------------
// After the quest
// -----------------------------------------------------------------------------------------------

const MAIN = "How's the farm going, Bea?|Do you have anything for sale?|Can I trade in some darts?|Do you have any hunting tips for me?|I'd best be off.";

test("Post-quest Bea: her main menu, and the menus that come back without the option just used (1699-1821)", async (t) => {
  const f = actor(t, "bea", 55);
  await h.talk(f, f.npc);
  assert.equal(h.shown(f).text, "Alright, me luvver!");
  await h.continueLine(f);
  assert.deepEqual(h.shown(f), { who: "menu", text: MAIN, title: "Select an option" });
  await h.choose(f, "How's the farm going, Bea?");
  await until(f, "Not at all. Take as many as yer like!");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Do you have anything for sale?|Can I trade in my darts?|Do you have any hunting tips for me?|I'd best be off.", "1705");
  await h.choose(f, "Do you have any hunting tips for me?");
  await until(f, "As it 'appens");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Could you tell me about hunting locally?|Could you tell me about hunting further afield?|Actually, let's talk about something else.");
  await h.choose(f, "Could you tell me about hunting locally?");
  await until(f, "Birds I reckon yer know");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Could you tell me about hunting further afield?|Let's talk about something else.", "1792");
  await h.choose(f, "Let's talk about something else.");
  await until(f, "Let's talk about something else.");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "How's the farm going, Bea?|Do you have anything for sale?|Can I trade in my darts?|I'd best be off.", "1810");
  await h.choose(f, "I'd best be off.");
  await finish(f);
  assert.equal(h.shown(f), null);
});

test("Darts for supplies: too few is refused, 35 wasp darts (or 20 killer) buy one bag, No keeps them (1722-1836)", async (t) => {
  const few = actor(t, "bea", 55, { items: [[ITEM.DART, 10]] });
  const refused = await h.converse(few, () => h.talk(few, few.npc), ["Can I trade in some darts?"]);
  assert.ok(refused.some((line) => /yer not got enough darts/.test(line)), JSON.stringify(refused));
  assert.equal(count(few, ITEM.SUPPLIES), 0);
  const f = actor(t, "bea", 55, { items: [[ITEM.DART, 40]] });
  await h.talk(f, f.npc);
  await until(f, "Alright, me luvver!");
  await h.continueLine(f);
  await h.choose(f, "Can I trade in some darts?");
  await until(f, "Yeah I can give yer 1 supply bag. It'll cost yer 35 wasp darts.");
  await h.continueLine(f);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Yes.|No.", title: "Trade in 35 wasp darts for 1 supply bag?" });
  await h.choose(f, "No.");
  await until(f, "Actually, I'll keep them.");
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "How's the farm going, Bea?|Do you have anything for sale?|Do you have any hunting tips for me?|I'd best be off.", "1735");
  assert.equal(count(f, ITEM.DART), 40);
  const yes = actor(t, "bea", 55, { items: [[ITEM.DART, 40]] });
  await h.talk(yes, yes.npc);
  await until(yes, "Alright, me luvver!");
  await h.continueLine(yes);
  await h.choose(yes, "Can I trade in some darts?");
  await until(yes, "Yeah I can give yer 1 supply bag.");
  await h.continueLine(yes);
  await h.choose(yes, "Yes.");
  assert.equal(h.shown(yes).text, "Sounds good to me.");
  assert.equal(expression(yes), 588, "chatneu1 on Bea's own page (1834)");
  const said = await h.converse(yes, async () => {}, []);
  assert.ok(said.some((line) => /Bea gives you 1 supply bag in return for your darts\./.test(line)), JSON.stringify(said));
  assert.equal(count(yes, ITEM.DART), 5);
  assert.equal(count(yes, ITEM.SUPPLIES), 1);
  const killer = actor(t, "bea", 55, { items: [[ITEM.KILLER_DART, 20]] });
  await h.converse(killer, () => h.talk(killer, killer.npc), ["Can I trade in some darts?", "Yes."]);
  assert.equal(count(killer, ITEM.KILLER_DART), 0);
  assert.equal(count(killer, ITEM.SUPPLIES), 1);
});

test("Swap-darts goes straight to the trade; Trade opens Bea's Hunting Gear (1691, 1716)", async (t) => {
  const f = actor(t, "bea", 55, { items: [[ITEM.DART, 57]] });
  await h.talk(f, f.npc, 4);
  assert.equal(h.shown(f).text, "Yeah I can give yer 1 supply bag. It'll cost yer 35 wasp darts. Is tha' okay?");
  await h.continueLine(f);
  await h.choose(f, "Yes.");
  assert.equal(expression(f), 588);
  await until(f, "Bea gives you 1 supply bag");
  assert.equal(count(f, ITEM.SUPPLIES), 1);
  // With no main menu to go back to, the talk ends after the trade: no second Yes/No (playthrough finding).
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(h.shown(f) ?? null, null, JSON.stringify(h.shown(f)));
  assert.deepEqual([count(f, ITEM.DART), count(f, ITEM.SUPPLIES)], [22, 1]);
  const no = actor(t, "bea", 55, { items: [[ITEM.DART, 35]] });
  await h.talk(no, no.npc, 4);
  await h.continueLine(no);
  await h.choose(no, "No.");
  await until(no, "Actually, I'll keep them.");
  await h.continueLine(no);
  h.ticks(no, 2);
  assert.equal(h.shown(no) ?? null, null, "No. ends it too");
  assert.equal(count(no, ITEM.DART), 35);
  const shop = actor(t, "bea", 55);
  await h.talk(shop, shop.npc, 3);
  h.ticks(shop, 2);
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  assert.equal(ShopManager.getOpenShop(shop.player)?.name, "Bea's Hunting Gear");
  const talked = actor(t, "bea", 55);
  await h.converse(talked, () => h.talk(talked, talked.npc), ["Do you have anything for sale?"]);
  h.ticks(talked, 2);
  assert.equal(ShopManager.getOpenShop(talked.player)?.name, "Bea's Hunting Gear", "the menu's open_shop (1709)");
});

test("Bea's supplies, Open: the loot in the sack's slot and the capture's line (1916)", async (t) => {
  const f = actor(t, "bea", 55, { items: [1511, ITEM.SUPPLIES] });
  const slot = slotOf(f, ITEM.SUPPLIES);
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.999;
  await itemOption(f, ITEM.SUPPLIES, "Open");
  assert.equal(count(f, ITEM.SUPPLIES), 0);
  const item = f.player.getInventory().getItems()[slot];
  assert.equal(item.getId(), core.ItemIdentifiers.STEEL_DART);
  assert.ok(texts(f).some((text) => new RegExp(`^You open the sack and find: ${item.getAmount()} x Steel darts?\\.$`).test(text)), JSON.stringify(texts(f)));
});

// -----------------------------------------------------------------------------------------------
// The farm, the journal, saves
// -----------------------------------------------------------------------------------------------

test("Bea's farm gate lets the player through and shuts two ticks later, gate_open (67) and gate_close (66) 60 cycles late (674-678)", async (t) => {
  const f = actor(t, "gate", 0, { at: [3303, 3370, 0] });
  const objectAt = (id, x, y) => core.MapObjects.get(id, new core.Location(x, y, 0), null);
  assert.ok(objectAt(33156, 3304, 3370), "the right leaf in the map");
  const from = f.calls.length;
  await h.dispatch(f, { type: "object_option", id: 33156, x: 3304, y: 3370, clickType: 1 });
  assert.deepEqual(at(f), [3304, 3370, 0]);
  assert.ok(objectAt(33157, 3304, 3370) && objectAt(33157, 3304, 3369), "the gap on both gate tiles");
  assert.ok(objectAt(33156, 3303, 3370) && objectAt(33155, 3302, 3370), "the leaves swung west");
  const played = f.calls.slice(from).filter((call) => call.name === "sendSoundEffect").map((call) => [call.args[0], call.args[2]]);
  assert.deepEqual(played.slice(0, 2), [[67, 0], [66, 60]]);
  h.ticks(f, 3);
  assert.ok(objectAt(33156, 3304, 3370) && objectAt(33155, 3304, 3369), "shut again");
  assert.equal(objectAt(33156, 3303, 3370) ?? null, null);
  await h.dispatch(f, { type: "object_option", id: 33155, x: 3304, y: 3369, clickType: 1 });
  h.ticks(f, 2);
  assert.equal(at(f)[0], 3303, "and back out the other way");
});

test("The journal shows the snapshot live sent for the stage, struck through with QUEST COMPLETE! after it", (t) => {
  const { recorded } = require("../plugins/quests/birdsandthewasps/data/journal.json");
  const f = actor(t, "bea", 0);
  const build = () => h.quest().buildJournal(f.player, h.quest());
  assert.match(build()[0], /^I can start this quest by speaking to <col=800000>Farmer Bea<\/col>/);
  const navy = (line) => line.replace(/@qj_normal@/g, "<col=000080>").replace(/@qj_highlight@/g, "<col=800000>");
  for (const [stage, shown] of [[5, 10], [10, 10], [15, 15], [20, 15], [25, 25], [30, 25], [35, 35], [40, 35], [45, 45], [50, 45]]) {
    h.quest().setStage(f.player, stage);
    assert.deepEqual(build(), recorded[shown].lines.map(navy), `stage ${stage}`);
  }
  // Opened, the journal names the quest's cache row as latest_quest_journal (3679), as live did (169: 17316).
  const from = f.calls.length;
  require("../plugins/quests/QuestRuntime").openJournal(f.player, h.quest());
  const configs = f.calls.slice(from).filter((call) => call.name === "sendConfig").map((call) => call.args);
  assert.ok(configs.some(([id, value]) => id === 3679 && value === 17316), JSON.stringify(configs));
  assert.ok(f.calls.slice(from).some((call) => call.name === "sendString" && call.args[0] === "<col=7f0000>The Birds and the Wasps</col>"), "the title live sent (326)");
  h.quest().setStage(f.player, 55);
  const done = build();
  assert.equal(done.at(-1), "<col=ff0000>QUEST COMPLETE!");
  assert.ok(done.slice(0, -2).every((line) => line === "" || line.startsWith("<str>")), JSON.stringify(done));
});

test("The bee box's Destroy asks live's question with its note, and destroying it plays its own sound 12857 (330-332)", async (t) => {
  const f = actor(t, "dealer", 15, { items: [ITEM.BOX] });
  const before = f.sent.length;
  await itemOption(f, ITEM.BOX, "Destroy");
  const script = f.sent.slice(before).find((call) => call.name === "sendClientScript" && call.args[0] === 814)
    ?? f.sent.slice(before).find((call) => /814/.test(JSON.stringify(call.args)));
  assert.ok(script, JSON.stringify(f.sent.slice(before).map((call) => call.args)));
  const args = JSON.stringify(script.args);
  assert.ok(args.includes("Are you sure you want to destroy the Bee box?"), args);
  assert.ok(args.includes("You will have to get another from the bee dealer in the Grand Exchange."), args);
  const from = f.calls.length;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: 584 << 16, childIndex: 1 }]);
  h.tick(f);
  assert.equal(count(f, ITEM.BOX), 0);
  const played = f.calls.slice(from).filter((call) => call.name === "sendSoundEffect").map((call) => call.args[0]);
  assert.deepEqual(played, [12857]);
  const again = await h.converse(f, () => h.talk(f, f.npc));
  assert.equal(again[1], "PLAYER: I've lost Bea's bees.", "and the dealer has another");
});

const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin");

test("The stage and the quest's own varbits survive a disk-format save and reload", (t) => {
  let codec;
  JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
  const f = actor(t, "bea", 35, { vars: { 16841: 2, 16849: 1, 16851: 1, 16847: 3 } });
  const raw = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec)), codec.reviver.bind(codec));
  const g = h.actor(t, { stage: 0, at: [3314, 3376, 0], done: [] });
  codec.hydratePlayerSave(raw).applyToPlayer(g.player);
  h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
  assert.equal(h.stage(g), 35);
  assert.equal(varbit(g, VARBIT.WASP[0]), 2);
  assert.equal(varbit(g, VARBIT.BIRDS), 3);
  assert.equal(varbit(g, VARBIT.SPOKEN_BIRDS), 1);
});

test("The quest's world spawns: Bea at the crate, the dealer at the Grand Exchange, six swarms and twenty buzzards on the farm", () => {
  const spawns = require("../data/definitions/npc-spawns.json");
  const at = (id) => spawns.filter((spawn) => spawn.id === id);
  assert.deepEqual(at(3216).map((s) => [s.x, s.y, s.level]), [[3313, 3376, 0]], "Farmer Bea");
  assert.deepEqual(at(3219).map((s) => [s.x, s.y, s.level]), [[3188, 3494, 0]], "the bee dealer");
  const farm = (s) => s.level === 0 && s.x >= 3264 && s.x <= 3343 && s.y >= 3328 && s.y <= 3407;
  for (const id of [16475, 16476, 16477, 16478, 16876, 16877]) assert.equal(at(id).filter(farm).length, 1, `swarm ${id}`);
  for (const id of [16878, 16880]) assert.equal(at(id).filter(farm).length, 10, `buzzards ${id}`);
});
