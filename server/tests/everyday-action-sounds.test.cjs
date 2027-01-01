// Run after `yarn build`: node --test tests/everyday-action-sounds.test.cjs
// The sound that comes with a line or a message box: a full inventory at a rock, full coin pouches, a STASH unit filled and
// emptied, and the Karamja diary (docs: mining, thieving, treasure-trails, achievement-diaries). Every plugin loaded; each is
// clicked with the client's own packets and the sounds are read from the packets sent back.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const boss = require("./helpers/boss-world.cjs");
const { encodeSound } = require("../dist/net/protocol/ClientProtocol");
const Stash = require("../plugins/treasuretrails/trails/Stash.TreasureTrails");
const { BY_KEY } = require("../plugins/achievements/diaries/Data.AchievementDiaries");

const SYNTH = encodeSound(1)[0]; // a private sound's opcode; its id follows the length byte
const IRON_ROCK = { id: 11365, x: 3175, y: 3368 }; // rsprox.com a1491cbe1397486ebd1a83c75afc5fb2, tick 8933
const FIELD = [3222, 3218, 0];
const KARAMJA = BY_KEY.get("karamja");
let core;
let api;
let I;

before(async () => {
  ({ core, api } = await boss.start([[IRON_ROCK.x, IRON_ROCK.y], FIELD]));
  I = core.ItemIdentifiers;
});
after(boss.stop);

/** A player who writes down each private sound as [id, delay]. */
function listener(t, tile) {
  const it = boss.player(t, tile), session = it.getSession(), sendFrame = session.sendClientPacket.bind(session);
  it.heard = [];
  session.sendClientPacket = (frame) => { if (frame[0] === SYNTH) it.heard.push([frame.readUInt16BE(2), frame.readUInt16BE(6)]); return sendFrame(frame); };
  return it;
}
const fill = (it, id, slots = 28) => { for (let slot = 0; slot < slots; slot++) it.getInventory().setItem(slot, new core.Item(id, 1)); };
const heard = (it, ...ids) => it.heard.filter(([id]) => ids.includes(id));
const boxText = (it) => it.getDialogueManager().getCurrentDialogue?.()?.getText?.() ?? it.messages.at(-1);

test("mining with a full inventory: the box names the metal, with its sound", async (t) => {
  const it = listener(t, [IRON_ROCK.x, IRON_ROCK.y - 1, 0]);
  boss.wear(it, "RUNE_PICKAXE");
  fill(it, I.COAL);
  await boss.send(it, { type: "object_option", id: IRON_ROCK.id, x: IRON_ROCK.x, y: IRON_ROCK.y, clickType: 1 });
  boss.until(() => heard(it, 2277).length > 0, 8);
  assert.deepEqual(heard(it, 2277), [[2277, 0]]);
  assert.equal(boxText(it), "Your inventory is too full to hold any more iron.");
});

test("pickpocketing with 28 coin pouches: the refusal has its sound, an ordinary pickpocket does not", async (t) => {
  const it = listener(t, FIELD);
  it.getSkillManager().setMaxLevels(core.Skill.THIEVING, 99, false).setCurrentLevel(core.Skill.THIEVING, 99, false);
  const man = core.NPC.create(3106, new core.Location(FIELD[0] + 1, FIELD[1], 0));
  core.World.getNpcs().add(man);
  t.after(() => core.World.getNpcs().remove(man));
  boss.tick();
  await boss.send(it, { type: "npc_option", index: man.getIndex(), clickType: 3 });
  boss.tick(5);
  assert.ok(it.messages.some((line) => /You attempt to pick the man's pocket/.test(line)), `control: pickpocketed (${it.messages})`);
  assert.deepEqual(heard(it, 2277), []);
  boss.tick(12);
  it.getInventory().setItem(0, new core.Item(I.COIN_POUCH, 28));
  await boss.send(it, { type: "npc_option", index: man.getIndex(), clickType: 3 });
  boss.until(() => heard(it, 2277).length > 0, 8);
  assert.equal(it.messages.at(-1), "You need to empty your coin pouches before you can continue pickpocketing.");
  assert.deepEqual(heard(it, 2277), [[2277, 0]]);
});

test("a STASH unit filled and emptied: each line with its own sound", async (t) => {
  const [locId, unit] = [...Stash.stashes()].find(([, entry]) => entry.tier.name === "easy" && entry.location.z !== 1);
  const { x, y, z = 0 } = unit.location;
  core.RegionManager.loadMapFiles(x, y, true);
  const it = listener(t, [x, y - 1, z]);
  it.setAttribute(Stash.BUILT_ATTRIBUTE, [locId]);
  const ids = unit.step.equipment.filter((slot) => slot.anyOf?.length).map((slot) => slot.anyOf[0]);
  ids.forEach((id, slot) => it.getInventory().setItem(slot, new core.Item(id, 1)));
  const search = () => boss.send(it, { type: "object_option", id: locId, x, y, clickType: 1 });
  await search();
  boss.until(() => heard(it, 2739).length > 0, 10);
  assert.equal(it.messages.at(-1), "You deposit your items into the STASH unit.");
  assert.deepEqual(heard(it, 2739, 2582), [[2739, 15]]);
  boss.tick(2);
  await search();
  boss.until(() => heard(it, 2582).length > 0, 10);
  assert.equal(it.messages.at(-1), "You withdraw your items from the STASH unit.");
  assert.deepEqual(heard(it, 2739, 2582), [[2739, 15], [2582, 15]]);
});

const DIARY_SOUNDS = [3601, 3602, 3603];
const taskLines = (it) => it.messages.filter((line) => /Achievement Diary has been updated/.test(line)).length;
/** All of a tier's tasks but these, done before. */
const doneBefore = (it, tier, ...left) => it.setAttribute("achievement-diaries:tasks",
  { karamja: KARAMJA.tiers[tier].tasks.map((task) => task.key).filter((key) => !left.includes(key)) });

test("Karamja diary: eating an oomlie wrap, a hard task, has its sound with the line", async (t) => {
  const it = listener(t, FIELD);
  it.getInventory().adds(I.COOKED_OOMLIE_WRAP, 1);
  await boss.clickItem(it, I.COOKED_OOMLIE_WRAP, "Eat");
  boss.tick(3);
  assert.equal(taskLines(it), 1, `${it.messages}`);
  assert.deepEqual(heard(it, ...DIARY_SOUNDS), [[3603, 255]]);
});

test("Karamja diary: each tier's task and its last task, by tier; elite tasks and other diaries are silent", (t) => {
  const last = { easy: [3602, 212], medium: [3601, 530], hard: [3603, 470] }, each = { easy: [3602, 106], medium: [3601, 300], hard: [3603, 255] };
  for (const tier of ["easy", "medium", "hard"]) {
    const it = listener(t, FIELD), [first, second] = KARAMJA.tiers[tier].tasks.map((task) => task.key);
    doneBefore(it, tier, first, second);
    api.emitCustomEvent("diary:task", { player: it, diary: "karamja", task: first });
    assert.deepEqual(heard(it, ...DIARY_SOUNDS), [each[tier]], `${tier}: a task`);
    api.emitCustomEvent("diary:task", { player: it, diary: "karamja", task: second });
    assert.deepEqual(heard(it, ...DIARY_SOUNDS), [each[tier]], `${tier}: the last task is silent on its own tick`);
    boss.tick(2);
    assert.deepEqual(heard(it, ...DIARY_SOUNDS), [each[tier], last[tier]], `${tier}: the tier's line`);
  }
  const it = listener(t, FIELD);
  api.emitCustomEvent("diary:task", { player: it, diary: "karamja", task: KARAMJA.tiers.elite.tasks[0].key });
  api.emitCustomEvent("diary:task", { player: it, diary: "ardougne", task: BY_KEY.get("ardougne").tiers.easy.tasks[0].key });
  boss.tick(4);
  assert.equal(taskLines(it), 2);
  assert.deepEqual(heard(it, ...DIARY_SOUNDS), []);
});
