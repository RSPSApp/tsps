// Run after `yarn build`: node --test tests/witchs-house-capture.test.cjs
//
// Witch's House against its public recordings (docs/quests/witchs-house/README.md). Real Player, PlayerSession and
// ClientConnection, the real plugins, cache and map; clicks are packets and every tick is World.process. No client ran.
// Recordings are named by their first letters: bbe, ef3, b02, cc7, 4df, b1b and bf3 on rsprox.com, 3246 on rsprox.net.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Noticeboard = require("../plugins/skills/shootingstars/Noticeboard.ShootingStars");

const FORMS = [3996, 3997, 3998, 3999], BOY = 3994, NORA = 3995, MOUSE = 4000;
const BALL = 2407, DOOR_KEY = 2409, MAGNET = 2410, SHED_KEY = 2411, CHEESE = 1985, LEATHER_GLOVES = 1059;
const POT = [2867, 2900, 3474], CUPBOARD = [2868, 2898, 9873], OPEN_CUPBOARD = 2869, FOUNTAIN = [2864, 2909, 3470], GATE = [2865, 2902, 9874], SHED_DOOR = [2863, 2934, 3463];
const BY_BOY = [2928, 3455, 0], IN_SHED = [2934, 3463, 0], SHED_SOUTH = [2936, 3459, 0], ON_HOLE = [2903, 3466, 0], BY_CUPBOARD = [2899, 9874, 0];
let core;
const areaSounds = [];

before(async () => {
  Noticeboard.resetForTests(); // in memory, so a star landing writes no save
  h.key = "witchs_house";
  await h.setup([[2928, 3456], [2903, 3466], [2898, 9873], [2935, 3462], [3222, 3218]], { definitions: true });
  core = h.core;
  const play = core.Sounds.playAreaSound.bind(core.Sounds);
  core.Sounds.playAreaSound = (options) => { areaSounds.push(options); return play(options); };
});
after(() => h.teardown());

function actor(t, { stage = 0, items = [], at, level = 90 }) {
  const f = h.actor(t, { at, stage, items, done: [], attributes: { "account:onboarded": true } });
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) skills.setMaxLevels(skill, level, false).setCurrentLevels(skill, level, false);
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.seen = [];
  const sender = f.player.getPacketSender();
  const note = (target, name, pick) => {
    const original = target[name].bind(target);
    target[name] = (...args) => { f.seen.push([f.tick, name, ...pick(...args)]); return original(...args); };
  };
  note(f.player, "performAnimation", (a) => [a.getId(), a.getDelay()]);
  note(sender, "sendSoundEffect", (id, _loops, delay) => [id, delay]);
  note(sender, "sendJingle", (id) => [id]);
  note(sender, "sendInterfacePosition", (...args) => args);
  note(sender, "sendInterfaceAnimation", (widget, id) => [widget >>> 16, id]);
  t.after(() => { for (const npc of own(f)) core.World.getNpcs().remove(npc); });
  go(f, 2);
  return f;
}

function go(f, count = 1) { for (let i = 0; i < count; i++) { f.tick++; core.World.process(); } }
/** Sends a click, which the next tick reads. */
const send = (f, packet) => f.connection.dispatch([packet]);
const stage = (f) => h.quest().getStage(f.player);
const tile = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const of = (f, name, from = 0) => f.seen.filter((s) => s[1] === name && s[0] >= from).map(([tick, , ...rest]) => [tick, ...rest]);
const texts = (f, from = 0) => f.messages.filter((m) => m.tick >= from).map((m) => m.text);
const says = (f, text) => f.messages.filter((m) => String(m.text).includes(text)).map((m) => m.tick);
const own = (f, ids = [...FORMS, MOUSE]) => [...core.World.getNpcs()].filter((n) => n && ids.includes(n.getId()) && n.getOwner?.() === f.player && n.isRegistered());
const count = (f, id) => f.player.getInventory().getAmount(id);
const box = (f) => h.shown(f)?.text ?? null;
const clickLoc = (f, [id, x, y], clickType = 1) => send(f, { type: "object_option", id, x, y, clickType });
const useOnLoc = (f, itemId, [objectId, x, y]) => send(f, { type: "item_on_object", objectId, x, y, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16 });
const drop = (f, itemId) => send(f, { type: "inventory_action", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16, option: "Drop" });
const goOn = (f) => { const group = f.player.getPacketSender().getChatboxGroupId(); return send(f, { type: "dialogue_continue", widgetId: (group << 16) | ({ 217: 5, 231: 5, 229: 4 }[group] ?? 0), childIndex: -1 }); };
const pick = (f, option) => send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: h.MultiChatboxPrompt.getPending(f.player).options.indexOf(option) + 1 });
function until(f, done, what, limit = 25) { for (let i = 0; i < limit; i++) { if (done()) return; go(f); } assert.fail(`${what} within ${limit} ticks`); }

async function talkToBoy(f) {
  const boy = h.spawn(f, BOY, [2928, 3456, 0]);
  await send(f, { type: "npc_option", index: boy.getIndex(), clickType: 1 });
  until(f, () => box(f), "the Boy's first line");
}
/** Goes on until this line, box or menu is up. */
async function talkUntil(f, text) {
  for (let i = 0; i < 20; i++) {
    const shown = h.shown(f);
    assert.ok(shown, `the talk ended before "${text}"`);
    if (shown.text.includes(text)) return;
    if (shown.who === "menu") await pick(f, shown.text.split("|")[0]); else await goOn(f);
    go(f);
  }
  assert.fail(`never "${text}"`);
}
const heads = (f) => of(f, "sendInterfaceAnimation").filter(([, group]) => group === 217 || group === 231).map(([, , id]) => id);
/** Another feature's box, opened over whatever is up. */
const otherBox = (f) => core.StatementDialogue.send(f.player, "Somebody else's box.");

test("the start: varp 226, the message and the player's answer on one tick, with the recorded heads (bbe t327)", async (t) => {
  const f = actor(t, { at: BY_BOY });
  await talkToBoy(f);
  await talkUntil(f, "Yes.|No.");
  assert.equal(stage(f), 0);
  const from = f.tick + 1;
  await pick(f, "Yes.");
  go(f);
  assert.equal(stage(f), 1);
  assert.equal(box(f), "Ok, I'll see what I can do.");
  assert.deepEqual(texts(f, from).filter((text) => /new quest/.test(text)).length, 1);
  assert.match(texts(f, from)[0], /^You've started a new quest: .*Witch's House/);
  await goOn(f); go(f);
  assert.equal(box(f), "Thanks, mister!");
  assert.deepEqual(heads(f), [567, 554, 613, 588, 567]);
  await goOn(f); go(f);
  assert.equal(box(f), null);
  await talkToBoy(f);
  await talkUntil(f, "Well, it's in the shed in that garden.");
  assert.deepEqual(heads(f).slice(5), [554, 610, 614], "b02 t6040-6046, 4df t1078-1084");
  assert.equal(says(f, "new quest").length, 1, "said once");
});
