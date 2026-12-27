// The Final Dawn: the emissary scroll and the skeleton's stone tablet open as live sends them (rsprox 1162
// ticks 8375 and 10600-10603), the sun statue shows its engraving and the puzzle solves from it (1162 ticks
// 9968-10011, 3128 ticks 3265-3310), the moon statue's accepts sound as recorded (1162 t10212/t10300, 3128 t3732),
// and the descent walks the lower crypt to stage 55 (3128 ticks 3105-3252).
// From server/: node --test tests/final-dawn-letters-statue.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SCROLL = 30949, TABLET = 30952, ESSENCE = 30962;
const SKELETON = 56595, SUN_STATUE = 56679, SUN_ALTAR = 56687, MOON_STATUE = 56690, KINDLING = 30964;

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1717, 9706], [1310, 9531], [1325, 9445], [1310, 9438], [1330, 9368], [1470, 9564]], { definitions: true });
});
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const sentStrings = (f) => f.calls.filter((c) => c.name === "sendString").map((c) => c.args);
const messages = (f) => f.messages.map((m) => m.text);
const varbit = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).at(-1)?.args[1];

/** Notes the player's sounds as [tick, ...args], area sounds with their tile and range. */
function watchSounds(f) {
  const sounds = [], area = [];
  const sender = f.player.getPacketSender();
  const sound = sender.sendSound.bind(sender), areaSound = sender.sendAreaSound.bind(sender);
  sender.sendSound = (...args) => { sounds.push([f.tick, ...args]); return sound(...args); };
  sender.sendAreaSound = (...args) => { area.push([f.tick, ...args]); return areaSound(...args); };
  return { sounds, area };
}

/** Notes which main-modal interfaces and background models the player was sent. */
function watchInterfaces(f) {
  const opened = [];
  const sender = f.player.getPacketSender();
  const sendInterface = sender.sendInterface.bind(sender);
  sender.sendInterface = (id) => { opened.push(["interface", id]); return sendInterface(id); };
  if (sender.sendInterfaceRawModel) {
    const sendModel = sender.sendInterfaceRawModel.bind(sender);
    sender.sendInterfaceRawModel = (uid, model) => { opened.push(["model", uid, model]); return sendModel(uid, model); };
  }
  return opened;
}

async function readItem(f, itemId) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "inventory_action", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16, option: "Read", optionIndex: 1 }]);
  h.tick(f);
}

test("the emissary scroll opens Janus's letter and reports at stage 9 (1162 tick 8375)", async (t) => {
  const f = h.actor(t, { stage: 9, items: [SCROLL], at: [1717, 9706, 0], done: ["the_heart_of_darkness"] });
  const opened = watchInterfaces(f);
  await readItem(f, SCROLL);
  h.ticks(f, 3);
  const lines = sentStrings(f);
  assert.ok(lines.some(([text, uid]) => text === "Augur Metzli," && uid === ((291 << 16) | 5)), JSON.stringify(lines.slice(-14)));
  assert.ok(lines.some(([text, uid]) => text === "Forebearer Janus" && uid === ((291 << 16) | 15)));
  assert.ok(opened.some(([kind, id]) => kind === "interface" && id === 291), JSON.stringify(opened));
  assert.ok(opened.some(([kind, uid, model]) => kind === "model" && uid === ((291 << 16) | 0) && model === 56546), JSON.stringify(opened));
  assert.equal(h.stage(f), 10);
  assert.ok(!messages(f).includes("You read the emissary scroll."), "no placeholder read line");
});

test("the tablet comes from the skeleton, and its Read opens Maria's letter to finish the ruins (1162 ticks 10600-10605)", async (t) => {
  const f = h.actor(t, { stage: 65, at: [1311, 9531, 1], done: ["the_heart_of_darkness"] });
  const opened = watchInterfaces(f);
  await h.clickObject(f, 56600, [1304, 9527]);
  await h.clickObject(f, 56603, [1317, 9527]);
  await h.clickObject(f, 56613, [1310, 9533]);
  await h.clickObject(f, SKELETON, [1307, 9532]);
  assert.equal(f.said.at(-1)?.who, "ItemStatementDialogue", "1162 t10600: the find is an object box, not a chat line");
  assert.equal(f.said.at(-1)?.text, "You search the skeleton and find a tablet.");
  assert.ok(f.calls.some((c) => c.name === "sendItemOnInterfaces" && c.args[0] === ((193 << 16) | 1) && c.args[1] === TABLET && c.args[2] === 400),
    "the box shows the tablet at zoom 400");
  assert.ok(!f.messages.some((m) => m.text === "You search the skeleton and find a tablet." && m.type === undefined), "no plain chat line");
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(f.player.getInventory().getAmount(TABLET), 1, "the search hands over the tablet");
  assert.equal(h.stage(f), 65, "finding it is not reading it");
  assert.ok(!f.calls.some((c) => c.name === "sendVarbit" && c.args[0] === 16697 && c.args[1] === 1), "tablet flag waits for the Read");
  await readItem(f, TABLET);
  h.ticks(f, 6);
  const lines = sentStrings(f);
  assert.ok(lines.some(([text, uid]) => text === "Barat," && uid === ((748 << 16) | 3)), JSON.stringify(lines.slice(-12)));
  assert.ok(lines.some(([text, uid]) => text === "Maria" && uid === ((748 << 16) | 13)));
  assert.ok(opened.some(([kind, id]) => kind === "interface" && id === 748), JSON.stringify(opened));
  assert.ok(opened.some(([kind, uid, model]) => kind === "model" && uid === ((748 << 16) | 1) && model === 44172), JSON.stringify(opened));
  assert.ok(f.calls.some((c) => c.name === "sendVarbit" && c.args[0] === 16697 && c.args[1] === 1), "tablet flag set by the Read");
  assert.equal(h.stage(f), 66);
});

test("the sun statue engraving solves the first imbue (1162 ticks 9968-10011, 3128 ticks 3265-3310)", async (t) => {
  const f = h.actor(t, { stage: 55, items: [ESSENCE], at: [1325, 9445, 1], done: ["the_heart_of_darkness"] });
  const { area } = watchSounds(f);
  await h.clickObject(f, SUN_STATUE, [1329, 9445]);
  h.ticks(f, 3);
  const seen = messages(f);
  assert.ok(seen.includes("Statue engraving: <col=3366ff>Oma : Chaki-makti"), JSON.stringify(seen));
  assert.ok(seen.includes("Light reflects off the statue, revealing some words engraved upon it: <col=0000b2>Oma : Chaki-makti"));
  assert.ok(sentStrings(f).some(([text, uid]) => uid === ((229 << 16) | 3)
    && text === "Light reflects off the statue, revealing some words engraved upon it:<br><col=0000b2>Oma : Chaki-makti"),
    "3128 t3265: the engraving's message box, the words on their own line");
  assert.equal(f.said.at(-1)?.who, "StatementDialogue", "the box is open");
  assert.ok(!seen.some((m) => m.includes("[Old Ones text]") || m.includes("points to the") || m.includes("needs to stand at")), JSON.stringify(seen));
  assert.equal(varbit(f, 16712), 1, "the reading sets vmq4_sun_puzzle_itzla_state");
  await h.continueLine(f);
  // Oma is the east altar (2) for Itzla, Chaki the west (6) for the player: tell Itzla east, imbue west.
  f.player.setAttribute("the-final-dawn:sun-itzla", 1);
  f.player.moveTo(new h.core.Location(1320, 9445, 1));
  await h.clickObject(f, SUN_ALTAR, [1319, 9445]);
  h.ticks(f, 3);
  assert.ok(f.calls.some((c) => c.name === "sendVarbit" && c.args[0] === 16675 && c.args[1] === 1), "first imbue landed");
  const imbued = f.messages.find((m) => m.text === "<col=229628>You imbue the altar and hear a grinding sound coming from the central statue.");
  assert.ok(imbued, JSON.stringify(messages(f)));
  assert.deepEqual(area.filter(([, id]) => id === 10475),
    [[imbued.tick + 1, 10475, 1320, 9446, 1, 1, 0, 10], [imbued.tick + 1, 10475, 1340, 9446, 1, 1, 0, 10]],
    "the grind sounds at the centre of both altars of the pair a tick later, the clicked one first (3128 t3310)");
  assert.equal(varbit(f, 16712), 1, "it stays set between imbues (3128 t3265 to t3380)");
  assert.equal(f.player.getInventory().getAmount(ESSENCE), 0, "essence spent");
});

test("the moon statue plays 10465 for each accept and adds 10462 on the last (1162 t10212, t10300)", async (t) => {
  const f = h.actor(t, { stage: 55, at: [1285, 9446, 1], done: ["the_heart_of_darkness"] });
  f.player.getInventory().adds(KINDLING, 12);
  f.player.setAttribute("quest.the_final_dawn.moon", 1);
  const { sounds } = watchSounds(f);
  const offer = async (amount) => {
    sounds.length = 0;
    await h.clickObject(f, MOON_STATUE, [1282, 9445]);
    const action = f.player.getEnteredAmountAction();
    assert.ok(action, "the amount prompt is open");
    action.execute(amount);
    return sounds.map(([, id]) => id);
  };
  assert.deepEqual(await offer(6), [10465], "a partial accept is 10465 alone");
  assert.ok(messages(f).includes("<col=a53fff>The statue seems to glow as it accepts your offering of kindling."));
  assert.deepEqual(await offer(6), [10465, 10462], "the final accept adds 10462");
  assert.ok(messages(f).includes("<col=a53fff>The statue lights up with energy as it accepts your offering of kindling."));
});

test("the descent lands on the lower floor, and the corridor opens the cavern (3128 ticks 3105-3252)", async (t) => {
  const saved = h.actor(t, { stage: 53, at: [1334, 9353, 2], done: ["the_heart_of_darkness"] });
  h.PM.emitPlayerLogin({ player: saved.player, username: saved.player.getUsername() });
  h.ticks(saved, 3);
  assert.deepEqual(at(saved), [1330, 9368, 0], "a saved stage 53 comes back at the landing");
  assert.equal(h.stage(saved), 54);

  const walking = h.actor(t, { stage: 54, at: [1310, 9438, 2], done: ["the_heart_of_darkness"] });
  h.PM.emitPlayerLogin({ player: walking.player, username: walking.player.getUsername() });
  h.ticks(walking, 3);
  assert.equal(h.stage(walking), 55, "reaching the corridor south of the lift opens both chambers");
});

test("a stage-54 player who logs out or dies before the corridor comes back with the chambers open", async (t) => {
  const away = h.actor(t, { stage: 54, at: [1330, 9368, 0], done: ["the_heart_of_darkness"] });
  h.PM.emitPlayerLogin({ player: away.player, username: away.player.getUsername() });
  h.ticks(away, 2);
  assert.equal(h.stage(away), 55, "a logout at the landing does not keep stage 54");

  const dead = h.actor(t, { stage: 54, at: [1330, 9368, 0], done: ["the_heart_of_darkness"] });
  h.PM.emitPlayerDeath({ player: dead.player, killer: null, itemsLost: true, handled: false });
  assert.equal(h.stage(dead), 55, "a death on the lower floors does not keep stage 54");

  const later = h.actor(t, { stage: 60, at: [1330, 9368, 0], done: ["the_heart_of_darkness"] });
  h.PM.emitPlayerDeath({ player: later.player, killer: null, itemsLost: true, handled: false });
  assert.equal(h.stage(later), 60, "other stages are left alone");
});

/** Continues the scene's lines until the player stands in its copy, far from the real map's `near` tile. */
async function intoCopy(f, [x, y]) {
  const away = () => { const l = f.player.getLocation(); return Math.abs(l.getX() - x) + Math.abs(l.getY() - y) > 400; };
  for (let i = 0; i < 40 && !away(); i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(away(), `the scene's copy opened: ${at(f)}`);
}

/** Moves the player out of the copy (a forced move), then tries to carry on the lines. */
async function forcedOut(f, tile) {
  f.player.moveTo(new h.core.Location(...tile));
  h.ticks(f, 3);
  const said = f.said.length;
  for (let i = 0; i < 6; i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  return f.said.slice(said);
}

test("a forced move out of the backroom cutscene ends its lines without stage 6, and the door plays it again", async (t) => {
  const f = h.actor(t, { stage: 5, at: [1705, 9706, 0], done: ["the_heart_of_darkness"] });
  await h.clickObject(f, 56528, [1706, 9706]);
  await intoCopy(f, [1706, 9706]);
  const after = await forcedOut(f, [1700, 9706, 0]);
  assert.equal(h.shown(f), null, "no line follows the player out");
  assert.deepEqual(after, [], "the cutscene's lines stop");
  assert.equal(h.stage(f), 5, "the backroom is not counted as seen");
  await h.clickObject(f, 56528, [1706, 9706]);
  await intoCopy(f, [1706, 9706]);
});

test("a forced move out of the eavesdrop cutscene ends its lines without stage 35, and the hole plays it again", async (t) => {
  // 3128 tick 1525: the entry (56478) at 1470,9565, reached from 1469,9566.
  const f = h.actor(t, { stage: 34, at: [1469, 9566, 0], attributes: { "quest.the_final_dawn.bits": 1 << 3 }, done: ["the_heart_of_darkness"] });
  await h.clickObject(f, 56478, [1470, 9565]);
  await intoCopy(f, [1470, 9565]);
  const after = await forcedOut(f, [1468, 9572, 0]);
  assert.equal(h.shown(f), null, "no line follows the player out");
  assert.deepEqual(after, [], "the cutscene's lines stop");
  assert.equal(h.stage(f), 34, "the eavesdrop is not counted as heard");
  assert.equal((Number(f.player.getAttribute("quest.the_final_dawn.bits")) & (1 << 9)), 0, "the hole is not marked seen");
  await h.clickObject(f, 56478, [1470, 9565]);
  await intoCopy(f, [1470, 9565]);
});

const FADE_UID = (161 << 16) | 1;
const FADE_INTERFACE = 174;
const blackedOut = (f) => f.player.getPacketSender().getSubInterfaceAt(FADE_UID)?.groupId === FADE_INTERFACE;

/** Continues the scene's lines until `stage` is given, then moves the player out of the copy at once. */
async function outAsItGoesBlack(f, stage, tile) {
  for (let i = 0; i < 120 && h.stage(f) !== stage; i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(h.stage(f), stage, "the last line gives the stage");
  assert.ok(blackedOut(f), "the screen is going black");
  f.player.moveTo(new h.core.Location(...tile));
  h.ticks(f, 8);
}

test("moved out of the backroom or eavesdrop copy as the screen goes black, the black fade is taken down", async (t) => {
  const backroom = h.actor(t, { stage: 5, at: [1705, 9706, 0], done: ["the_heart_of_darkness"] });
  await h.clickObject(backroom, 56528, [1706, 9706]);
  await intoCopy(backroom, [1706, 9706]);
  await outAsItGoesBlack(backroom, 6, [1700, 9706, 0]);
  assert.ok(!blackedOut(backroom), "backroom: no black overlay left mounted");

  const eavesdrop = h.actor(t, { stage: 34, at: [1469, 9566, 0], attributes: { "quest.the_final_dawn.bits": 1 << 3 }, done: ["the_heart_of_darkness"] });
  await h.clickObject(eavesdrop, 56478, [1470, 9565]);
  await intoCopy(eavesdrop, [1470, 9565]);
  await outAsItGoesBlack(eavesdrop, 35, [1468, 9572, 0]);
  assert.ok(!blackedOut(eavesdrop), "eavesdrop: no black overlay left mounted");
});
