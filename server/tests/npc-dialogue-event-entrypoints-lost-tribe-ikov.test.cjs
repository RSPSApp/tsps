const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
const {
  startServer, stopServer, fixture, choose, nextLine, kingFight, registeredQuest, completePrerequisites, startSkillLevels,
} = require('./helpers/npc-dialogue-event-entrypoints.cjs');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
let core;
before(async () => { ({ core } = await startServer()); });
after(stopServer);

function lostTribeSilverwareFixture(t, { ham = 2, stage = 9, contact = 2, silverware = true } = {}) {
  const f = fixture(t);
  f.quest = registeredQuest('the_lost_tribe');
  f.quest.setStage(f.player, stage);
  f.player.setAttribute('quest.the_lost_tribe.ham', ham);
  f.player.setAttribute('quest.the_lost_tribe.contact', contact);
  f.npc = core.NPC.create(core.NpcIdentifiers.DUKE_HORACIO, new core.Location(3211, 3220, 1));
  if (silverware) f.player.getInventory().add(new core.Item(core.ItemIdentifiers.SILVERWARE, 1), false);
  f.talk = () => PM.emitNpcInteraction({ player: f.player, npc: f.npc, npcId: f.npc.getId(), action: 'Talk-to', clickType: 1, handled: false });
  f.search = () => {
    const id = core.ObjectIdentifiers.CRATE_65, location = new core.Location(3152, 9645, 0);
    const object = new core.GameObject(id, location, 10, 0, null);
    return PM.emitObjectInteraction({ player: f.player, object, location,
      objectId: id, x: 3152, y: 9645, z: 0, option: 'Search', clickType: 1, handled: false });
  };
  return f;
}
async function lostTribeContinue(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (group << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets();
}
async function lostTribeHandIn(f) {
  f.talk();
  for (let n = 0; n < 10 && !MultiChatboxPrompt.getPending(f.player); n++) await lostTribeContinue(f);
  const options = MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  const index = options.indexOf('I found the missing silverware in the HAM cave!');
  assert.ok(index >= 0, 'actual Duke transcript offers the hand-in');
  await choose(f, index + 1);
  for (let n = 0; n < 20 && f.player.getDialogueManager().getCurrent(); n++) await lostTribeContinue(f);
}
test('Lost Tribe silverware stays owned across Duke opener cancellation and signs only at real hand-in (#2893)', async t => {
  const f = lostTribeSilverwareFixture(t), I = core.ItemIdentifiers;
  assert.equal(f.talk(), true);
  assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 1, 'opening Duke dialogue does not consume the item');
  f.player.closeInterruptibleInterfaces();
  assert.equal(f.quest.getStage(f.player), 9);
  for (let n = f.player.getInventory().getFreeSlots(); n > 0; n--) f.player.getInventory().add(new core.Item(I.BRONZE_DAGGER, 1), false);
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  await lostTribeHandIn(f);
  assert.equal(f.quest.getStage(f.player), 10);
  assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 0);
  assert.equal(f.player.getInventory().getAmount(I.PEACE_TREATY), 1, 'silverware slot becomes treaty even with full inventory');
  f.player.closeInterruptibleInterfaces(); f.talk();
  assert.equal(f.player.getInventory().getAmount(I.PEACE_TREATY), 1, 'retalk does not duplicate treaty');
});
test('Lost Tribe silverware lost during the hand-in ends the talk before the signing line, with no treaty', async t => {
  const f = lostTribeSilverwareFixture(t), I = core.ItemIdentifiers;
  f.talk();
  for (let n = 0; n < 10 && !MultiChatboxPrompt.getPending(f.player); n++) await lostTribeContinue(f);
  const options = MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  await choose(f, options.indexOf('I found the missing silverware in the HAM cave!') + 1);
  f.player.getInventory().deleteNumber(I.SILVERWARE, 1); // dropped while the Duke speaks
  const shown = [];
  for (let n = 0; n < 20 && f.player.getDialogueManager().getCurrent(); n++) {
    shown.push(String(f.player.getDialogueManager().getCurrent()?.getText?.() ?? ''));
    await lostTribeContinue(f);
  }
  assert.ok(shown.some(text => text.includes('Get out of my castle')), 'the hand-in played up to the signing');
  assert.equal(shown.some(text => text.includes('signs it')), false, 'no signing line without the silverware');
  assert.equal(shown.some(text => text.includes('This peace treaty')), false);
  assert.equal(f.quest.getStage(f.player), 9);
  assert.equal(f.player.getInventory().getAmount(I.PEACE_TREATY), 0);
  assert.equal(f.player.getDialogueManager().isActive(), false, 'the conversation ended');
  // The crate gives it back and the hand-in then signs.
  f.search();
  for (let n = 0; n < 5 && f.player.getDialogueManager().getCurrent(); n++) await lostTribeContinue(f);
  assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 1);
  await lostTribeHandIn(f);
  assert.equal(f.quest.getStage(f.player), 10);
});
test('Lost Tribe historical consumed silverware can be recovered from the real crate and handed in after save reload (#2893)', async t => {
  const f = lostTribeSilverwareFixture(t, { silverware: false }), I = core.ItemIdentifiers;
  const save = require('../dist/game/entity/impl/player/persistence/PlayerSave').PlayerSave.fromPlayer(f.player);
  const restored = lostTribeSilverwareFixture(t, { silverware: false });
  save.applyToPlayer(restored.player);
  restored.search();
  for (let n = 0; n < 12 && restored.player.getDialogueManager().getCurrent(); n++) await lostTribeContinue(restored);
  assert.equal(restored.player.getInventory().getAmount(I.SILVERWARE), 1, 'ham2 without item remains recoverable');
  restored.search();
  assert.equal(restored.player.getInventory().getAmount(I.SILVERWARE), 1, 'no duplicate silverware');
  await lostTribeHandIn(restored);
  assert.equal(restored.quest.getStage(restored.player), 10);
  assert.equal(restored.player.getInventory().getAmount(I.PEACE_TREATY), 1);
});

test('Lost Tribe silverware search preserves capacity, duplicate and stage/contact gates (#2893)', async t => {
  const I = core.ItemIdentifiers;
  for (const ham of [0, 2]) {
    const f = lostTribeSilverwareFixture(t, { ham, silverware: false });
    for (let n = 0; n < 28; n++) f.player.getInventory().add(new core.Item(I.BRONZE_DAGGER, 1), false);
    f.search();
    assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 0, 'full inventory cannot acquire silverware');
    assert.equal(f.player.getAttribute('quest.the_lost_tribe.ham'), ham, 'failed acquisition preserves progress');
    f.player.closeInterruptibleInterfaces();
    f.player.getInventory().deleteNumber(I.BRONZE_DAGGER, 1);
    f.search();
    for (let n = 0; n < 12 && f.player.getDialogueManager().getCurrent(); n++) await lostTribeContinue(f);
    assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 1);
    f.search();
    assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 1, 'repeat does not duplicate');
  }
  const banked = lostTribeSilverwareFixture(t, { silverware: false });
  banked.player.getBank(0).add(new core.Item(I.SILVERWARE, 1), false);
  banked.search();
  assert.equal(banked.player.getInventory().getAmount(I.SILVERWARE), 0, 'banked silverware is not lost');
  assert.equal(banked.player.getBanks()[0].getAmount(I.SILVERWARE), 1);
  for (const setup of [{ stage: 8 }, { stage: 10 }, { stage: 12 }, { contact: 1 }]) {
    const f = lostTribeSilverwareFixture(t, { ...setup, silverware: false });
    f.search();
    assert.equal(f.player.getInventory().getAmount(I.SILVERWARE), 0, 'only the current objective can recover it');
    assert.equal(f.quest.getStage(f.player), setup.stage ?? 9);
  }
});

// The Lost Tribe against rsprox 20261112T152024-5ab63b4 (revision 242, the whole quest; docs/quests/the-lost-tribe.md).
const LT_WITNESS = 'lost-tribe:witness';
const LT_HANS = 2; // Witness.LostTribe.js: 1 Cook, 2 Hans, 3 Bob, 4 Father Aereck
function lostTribeFixture(t, stage, at = [3208, 3220, 0]) {
  const f = fixture(t);
  f.quest = registeredQuest('the_lost_tribe');
  f.quest.setStage(f.player, stage);
  f.player.setLocation(new core.Location(...at));
  f.varbits = [];
  const sender = f.player.getPacketSender();
  const varbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, 'sendVarbit', (id, value) => { f.varbits.push([id, value]); return varbit(id, value); });
  f.animations = [];
  const animate = f.player.performAnimation.bind(f.player);
  t.mock.method(f.player, 'performAnimation', (animation) => { f.animations.push([f.tick, animation.getId(), animation.getDelay?.() ?? 0]); return animate(animation); });
  f.tick = 0;
  f.process = (ticks = 1) => { for (let n = 0; n < ticks; n++) { f.tick++; core.TaskManager.process(); } };
  f.talk = (npc) => PM.emitNpcInteraction({ player: f.player, npc, npcId: npc.getContentId?.(f.player) ?? npc.getId(), action: 'Talk-to', clickType: 1, handled: false });
  f.current = () => f.player.getDialogueManager().getCurrent();
  f.text = () => String(f.current()?.getText?.() ?? '').replace(/\s+/g, ' ');
  return f;
}
async function lostTribeChoose(f, option) {
  const options = MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  const index = options.indexOf(option);
  assert.ok(index >= 0, `the menu offers "${option}" (${options.join(' | ')})`);
  await choose(f, index + 1);
}
async function lostTribeLines(f, max = 12) {
  const lines = [];
  for (let n = 0; n < max && f.current(); n++) {
    lines.push({ text: f.text(), npcId: f.current().getNpcId?.(), name: f.current().speakerName, stage: f.quest.getStage(f.player) });
    await nextLine(f);
  }
  return lines;
}

test('Lost Tribe: every transcript step id the quest keys on is in the imported dialogue data', () => {
  // A transcript refresh renumbers ids (revision 15398483 moved the Dragon Slayer and Rune
  // Mysteries conditions); a stale id silently stops matching, so pin them to the data.
  const fs = require('node:fs');
  const data = require('../data/definitions/npc-dialogues.json');
  const ids = new Set();
  (function walk(node) {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') { if (typeof node.id === 'string') ids.add(node.id); Object.values(node).forEach(walk); }
  })(['The Lost Tribe', 'Kazgar', 'Mistag'].map((page) => data[page]));
  const sources = ['../plugins/quests/quests/LostTribe.Quest.js', '../plugins/quests/losttribe/Treaty.LostTribe.js']
    .map((file) => fs.readFileSync(path.join(__dirname, file), 'utf8')).join('\n');
  const used = [...sources.matchAll(/_(?:CONDITION|ACTION|MESSAGE)_ID = "([^"]+)"|const (?:TITLE|COMPLETE) = "([^"]+)"/g)].map((m) => m[1] ?? m[2]);
  assert.ok(used.length >= 20, `found the quest's step ids (${used.length})`);
  assert.deepEqual(used.filter((id) => !ids.has(id)), [], 'no step id is missing from the data');
});

// lost_tribe_contact (varbit 537) names the witness; the client's Quest Helper reads it. rsprox.com d205f0c7
// tick 236 (the Cook), d00b6958 tick 174 (Hans), 26131eda tick 5100 (Bob), 30e858e7 tick 2645 (Father Aereck).
const LT_CONTACT = { 1: 2, 2: 0, 3: 1, 4: 3 };
const lostTribeContact = (f) => f.varbits.filter(([id]) => id === 537).at(-1)?.[1];
function lostTribeReady(player) {
  startSkillLevels(player, 20);
  completePrerequisites(player, ['goblin_diplomacy', 'rune_mysteries']);
}
async function lostTribeAccept(f) {
  f.talk(core.NPC.create(core.NpcIdentifiers.SIGMUND_13, new core.Location(3211, 3219, 1)));
  for (const option of ['Do you have any quests for me?', 'Yes.']) {
    for (let n = 0; n < 6 && !MultiChatboxPrompt.getPending(f.player); n++) await nextLine(f);
    await lostTribeChoose(f, option);
  }
}

test('Lost Tribe starts on Sigmund\'s reply, picks one of the four cellar witnesses and names them in lost_tribe_contact', async t => {
  const f = lostTribeFixture(t, 0, [3210, 3219, 1]);
  lostTribeReady(f.player);
  await lostTribeAccept(f);
  assert.equal(f.text(), 'So what do you need me to do?');
  assert.equal(f.quest.getStage(f.player), 0, 'not started while the player still asks');
  await nextLine(f);
  assert.match(f.text(), /^You should ask people around the town about it/);
  assert.equal(f.quest.getStage(f.player), 1);
  assert.equal(lostTribeContact(f), LT_CONTACT[f.player.getAttribute(LT_WITNESS)], 'the picked witness is published');
  for (const [witness, contact] of Object.entries(LT_CONTACT)) {
    f.player.setAttribute(LT_WITNESS, Number(witness));
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    assert.equal(lostTribeContact(f), contact, `witness ${witness} after a login`);
  }
  const legacy = lostTribeFixture(t, 3);
  const duke = core.NPC.create(core.NpcIdentifiers.DUKE_HORACIO, new core.Location(3211, 3220, 1));
  legacy.player.setLocation(new core.Location(3211, 3221, 1));
  legacy.talk(duke);
  assert.equal(legacy.player.getAttribute(LT_WITNESS), 3, 'an old save already told the Duke about Bob');
  assert.equal(lostTribeContact(legacy), 1);
});

test('Lost Tribe: a save from before the witness was stored gets one at login, and the client is told that one', t => {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const { JsonPlayerPersistence } = require('../plugins/persistence/JsonPlayerPersistence.plugin');
  const codec = new JsonPlayerPersistence();
  // The save file of a player at `stage`, without the witness's key unless one is given; read back and logged in.
  const relogin = (stage, { witness, restlessGhost = false } = {}) => {
    const before = lostTribeFixture(t, stage), after = lostTribeFixture(t, 0);
    if (restlessGhost) registeredQuest('the_restless_ghost').setStage(before.player, 1);
    if (witness) before.player.setAttribute(LT_WITNESS, witness);
    const file = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(before.player), codec.replacer.bind(codec)));
    const saved = JSON.stringify(file).includes(LT_WITNESS);
    if (!witness) {
      (function strip(node) {
        if (!node || typeof node !== 'object') return;
        delete node[LT_WITNESS];
        Object.values(node).forEach(strip);
      })(file);
      assert.ok(!JSON.stringify(file).includes(LT_WITNESS), 'the save lacks the key');
    } else assert.ok(saved, 'the witness is saved');
    codec.hydratePlayerSave(JSON.parse(JSON.stringify(file), codec.reviver.bind(codec))).applyToPlayer(after.player);
    assert.equal(after.quest.getStage(after.player), stage);
    after.varbits.length = 0;
    PM.emitPlayerLogin({ player: after.player, username: after.player.getUsername(), isNewAccount: false });
    return { stored: Number(after.player.getAttribute(LT_WITNESS)) || 0, contact: lostTribeContact(after) };
  };
  assert.deepEqual(relogin(0), { stored: 0, contact: 0 }, 'nobody before the quest starts');
  const picked = new Set();
  for (let n = 0; n < 60; n++) {
    const { stored, contact } = relogin(1);
    assert.equal(contact, LT_CONTACT[stored], `witness ${stored} is the one published`);
    picked.add(stored);
  }
  assert.deepEqual([...picked].sort(), [1, 2, 3, 4], 'any of the four while still asking around');
  for (let n = 0; n < 30; n++) {
    const { stored, contact } = relogin(1, { restlessGhost: true });
    assert.ok([1, 2, 3].includes(stored), 'not Father Aereck while The Restless Ghost is under way');
    assert.equal(contact, LT_CONTACT[stored]);
  }
  for (let stage = 2; stage <= 12; stage++) assert.deepEqual(relogin(stage), { stored: 3, contact: 1 }, `Bob at stage ${stage}`);
  for (const witness of [1, 2, 3, 4]) {
    for (const stage of [1, 2, 12]) assert.deepEqual(relogin(stage, { witness }), { stored: witness, contact: LT_CONTACT[witness] }, 'a stored witness is kept');
  }
});

test('Lost Tribe: the journal names the player\'s own witness, and Bob on a save from before one was stored', t => {
  const { openJournal } = require('../plugins/quests/QuestRuntime');
  const journal = (witness) => {
    const f = lostTribeFixture(t, 2); // told by the witness, the Duke not yet
    if (witness) f.player.setAttribute(LT_WITNESS, witness);
    else {
      assert.equal(Number(f.player.getAttribute(LT_WITNESS)) || 0, 0, 'none stored');
      PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    }
    const sent = [];
    const sender = f.player.getPacketSender(), send = sender.sendString.bind(sender);
    t.mock.method(sender, 'sendString', (text, id) => { sent.push(String(text)); return send(text, id); });
    openJournal(f.player, f.quest);
    return sent.map((text) => text.replace(/<[^>]*>/g, '')).filter((text) => / saw /.test(text) || / saw\.$/.test(text));
  };
  // How the Duke's and Sigmund's recorded lines call each of them.
  for (const [witness, subject, mid] of [[1, 'The cook', 'the cook'], [2, 'Hans', 'Hans'], [3, 'Bob', 'Bob'], [4, 'Father Aereck', 'Father Aereck'], [undefined, 'Bob', 'Bob']]) {
    assert.deepEqual(journal(witness), [
      `${subject} saw a goblin-like creature in the cellar`,
      `I should tell Duke Horacio what ${mid} saw.`,
    ], `witness ${witness}`);
  }
});

test('Lost Tribe witness: Hans tells what he saw as live did, the others answer as themselves (ticks 62-121)', async t => {
  const f = lostTribeFixture(t, 1, [3207, 3232, 0]);
  f.player.setAttribute(LT_WITNESS, LT_HANS);
  const hans = core.NPC.create(core.NpcIdentifiers.HANS, new core.Location(3207, 3233, 0));
  assert.equal(f.talk(hans), true);
  await lostTribeLines(f, 2);
  await lostTribeChoose(f, 'Do you know what happened in the cellar?');
  const lines = await lostTribeLines(f);
  assert.equal(lines[0].text, 'Do you know what happened in the castle cellar?');
  assert.match(lines[1].text, /^Last night I was in the kitchen/);
  assert.ok(lines.slice(1).filter((line) => line.npcId !== undefined && !/^I believe you/.test(line.text))
    .every((line) => line.npcId === core.NpcIdentifiers.HANS && line.name === 'Hans'), 'the witness lines are Hans\'s');
  const thanks = lines.find((line) => line.text.startsWith('Thank you, '));
  assert.ok(thanks, 'Hans thanks the player');
  assert.equal(f.quest.getStage(f.player), 2, 'his last line moves the quest on');
  assert.equal(f.varbits.filter(([id]) => id === 532).at(-1)[1], 2, 'lost_tribe_quest 1 -> 2');

  // The Cook is not this player's witness: his own cellar answer, no progress.
  const other = lostTribeFixture(t, 1, [3209, 3214, 0]);
  other.player.setAttribute(LT_WITNESS, LT_HANS);
  const cook = core.NPC.create(core.NpcIdentifiers.COOK_7, new core.Location(3209, 3215, 0));
  other.talk(cook);
  await lostTribeLines(other, 2);
  await lostTribeChoose(other, 'Do you know what happened in the castle cellar?');
  const cookLines = await lostTribeLines(other);
  assert.match(cookLines.map((line) => line.text).join(' '), /rock dust everywhere/);
  assert.equal(other.quest.getStage(other.player), 1);

  // Father Aereck answers too (issue #4071's missing option). The re-fetched Wiki gives his prayers and Saradomin
  // options their lines, so all four show.
  const church = lostTribeFixture(t, 1, [3244, 3207, 0]);
  church.player.setAttribute(LT_WITNESS, LT_HANS);
  const aereck = core.NPC.create(core.NpcIdentifiers.FATHER_AERECK, new core.Location(3244, 3206, 0));
  assert.equal(church.talk(aereck), true);
  await lostTribeLines(church, 2);
  assert.deepEqual(MultiChatboxPrompt.getPending(church.player)?.options,
    ['Could you tell me more about prayers?', 'Could you tell me more about Saradomin?',
      'Do you know what happened in the castle cellar?', "I'd better be going."]);
  await lostTribeChoose(church, 'Do you know what happened in the castle cellar?');
  assert.match((await lostTribeLines(church)).map((line) => line.text).join(' '), /It's a shame, isn't it\?/);
  // Mid-Restless Ghost he keeps that quest's dialogue, and he is never picked as the witness.
  const ghost = registeredQuest('the_restless_ghost');
  ghost.setStage(church.player, 1);
  church.player.closeInterruptibleInterfaces();
  church.talk(aereck);
  assert.doesNotMatch(String(MultiChatboxPrompt.getPending(church.player)?.options ?? ''), /castle cellar/);
  church.player.closeInterruptibleInterfaces();
  church.player.setAttribute(LT_WITNESS, 4);
  church.talk(hans);
  assert.notEqual(church.player.getAttribute(LT_WITNESS), 4, 'a saved Aereck witness is swapped while still asking around');
  church.player.closeInterruptibleInterfaces();
  lostTribeReady(church.player);
  for (let n = 0; n < 40; n++) {
    church.player.setAttribute(LT_WITNESS, 0);
    church.quest.setStage(church.player, 0);
    await lostTribeAccept(church);
    await nextLine(church);
    church.player.closeInterruptibleInterfaces();
    assert.equal(church.quest.getStage(church.player), 1);
    assert.ok([1, 2, 3].includes(church.player.getAttribute(LT_WITNESS)));
    assert.notEqual(church.player.getAttribute(LT_WITNESS), 4, 'not Father Aereck while The Restless Ghost is under way');
  }

  // The Duke hears the witness's name, and gives permission once his last line is continued
  // (rsprox.com 30e858e7 ticks 2916-2920, d00b6958 ticks 381-386).
  const duke = core.NPC.create(core.NpcIdentifiers.DUKE_HORACIO, new core.Location(3211, 3220, 1));
  f.player.setLocation(new core.Location(3211, 3221, 1));
  f.talk(duke);
  await lostTribeLines(f, 2);
  await lostTribeChoose(f, 'Hans says he saw something in the cellar');
  const duke2 = await lostTribeLines(f, 10);
  assert.equal(duke2[0].text, 'Hans says he saw something in the cellar. Like a goblin with big eyes.');
  assert.match(duke2.at(-1).text, /^Hmm, very well/);
  assert.ok(duke2.every((line) => line.stage === 2), 'no permission until that line is continued');
  assert.equal(f.quest.getStage(f.player), 3);
});

test('Lost Tribe: Sigmund vouches for the player once, by Elvarg or else by the talisman', async t => {
  for (const [done, said] of [[['rune_mysteries'], /took that talisman/], [['rune_mysteries', 'dragon_slayer_i'], /defeated the dragon Elvarg/]]) {
    const f = lostTribeFixture(t, 2, [3211, 3221, 1]);
    completePrerequisites(f.player, done);
    f.player.setAttribute(LT_WITNESS, LT_HANS);
    f.talk(core.NPC.create(core.NpcIdentifiers.DUKE_HORACIO, new core.Location(3211, 3220, 1)));
    await lostTribeLines(f, 2);
    await lostTribeChoose(f, 'Hans says he saw something in the cellar');
    const vouched = (await lostTribeLines(f)).map((line) => line.text).filter((text) => text.startsWith('Your grace, th'));
    assert.equal(vouched.length, 1, JSON.stringify(vouched));
    assert.match(vouched[0], said);
  }
});

test('Lost Tribe cellar hole squeezes across both ways with the captured animations; no light warns first (ticks 191-245)', async t => {
  const f = lostTribeFixture(t, 4, [3219, 9618, 0]);
  core.RegionManager.init();
  const wall = (x, id) => {
    const location = new core.Location(x, 9618, 0);
    const object = new core.GameObject(id, location, 4, 0, null);
    return PM.emitObjectInteraction({ player: f.player, object, location, objectId: id, x, y: 9618, z: 0,
      option: 'Squeeze-through', clickType: 1, handled: false, definition: core.ObjectDefinition.forId(core.ObjectIdentifiers.HOLE_8) });
  };
  const messages = [];
  const say = f.player.sendMessage.bind(f.player);
  t.mock.method(f.player, 'sendMessage', (text) => { messages.push([f.tick, text]); return say(text); });
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.LIT_TORCH, 1), false);
  wall(3219, core.ObjectIdentifiers.LOST_TRIBE_CELLAR_WALL ?? 6898);
  assert.deepEqual(messages, [[0, 'You squeeze through the hole.']]);
  f.process();
  assert.deepEqual(f.animations.at(-1).slice(0, 2), [1, 746], 'human_pipesqueeze the next tick');
  assert.equal(f.player.getLocation().getX(), 3219);
  f.process();
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3221, 9618], 'two tiles across');
  assert.deepEqual(f.animations.at(-1).slice(0, 2), [2, 748], 'human_pipeunsqueeze on landing');
  // Back out from the tunnel side lands in the cellar, not further in.
  wall(3221, 6899);
  f.process(2);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3219, 9618]);
  // Without a light source the dark warning (cws_warning_16) comes first.
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.LIT_TORCH, 1);
  const opened = [];
  const sender = f.player.getPacketSender();
  const open = sender.sendInterface.bind(sender);
  t.mock.method(sender, 'sendInterface', (id) => { opened.push(id); return open(id); });
  wall(3219, 6898);
  assert.deepEqual(opened, [569]);
  assert.deepEqual(f.varbits.filter(([id]) => id === 3866).at(-1), [3866, 1]);
  f.process(2);
  assert.equal(f.player.getLocation().getX(), 3219, 'nothing happens until the warning is answered');
  await f.connection.dispatch([{ type: 'widget_action', widgetId: (569 << 16) | 17, groupId: 569, childId: 17, slot: -1, buttonNum: 1 }]);
  f.connection.processTurnPackets();
  f.process(2);
  assert.equal(f.player.getLocation().getX(), 3221, '"Yes I am sure." squeezes through');
});

test('Lost Tribe bookcase: the first search takes the book; later ones find nothing four ticks on (ticks 363-374)', async t => {
  const f = lostTribeFixture(t, 6, [3208, 3496, 0]);
  const location = new core.Location(3207, 3496, 0);
  const bookcase = new core.GameObject(core.ObjectIdentifiers.BOOKCASE_25, location, 10, 0, null);
  const search = () => PM.emitObjectInteraction({ player: f.player, object: bookcase, location, objectId: bookcase.getId(),
    x: 3207, y: 3496, z: 0, option: 'Search', clickType: 1, handled: false });
  search();
  const lines = await lostTribeLines(f);
  assert.deepEqual(lines.map((line) => line.text), ["'A History of the Goblin Race'. This must be it.", 'You take the book from the bookcase.'],
    'no Reldo first, and the reading is the book\'s own');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.GOBLIN_SYMBOL_BOOK), 1);
  const messages = [];
  t.mock.method(f.player, 'sendMessage', (text) => messages.push([f.tick, text]));
  search();
  f.process(4);
  assert.deepEqual(messages, [[0, 'You search the bookcase...'], [4, 'You find nothing of interest.']]);

  // A full inventory leaves the book on the shelf, with no take box.
  const full = lostTribeFixture(t, 6, [3208, 3496, 0]);
  for (let n = full.player.getInventory().getFreeSlots(); n > 0; n--) full.player.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_DAGGER, 1), false);
  PM.emitObjectInteraction({ player: full.player, object: bookcase, location, objectId: bookcase.getId(),
    x: 3207, y: 3496, z: 0, option: 'Search', clickType: 1, handled: false });
  const fullLines = await lostTribeLines(full);
  assert.ok(!fullLines.some((line) => line.text.startsWith('You take the book')), JSON.stringify(fullLines));
  assert.equal(full.player.getInventory().getAmount(core.ItemIdentifiers.GOBLIN_SYMBOL_BOOK), 0);
});

test('Lost Tribe generals show both greetings after "Watch." on the captured ticks (518-529)', async t => {
  const f = lostTribeFixture(t, 8, [2957, 3510, 0]);
  const wartface = core.NPC.create(core.NpcIdentifiers.GENERAL_WARTFACE, new core.Location(2957, 3511, 0));
  const bentnoze = core.NPC.create(core.NpcIdentifiers.GENERAL_BENTNOZE, new core.Location(2958, 3510, 0));
  const npcAnimations = [];
  for (const npc of [wartface, bentnoze]) {
    const animate = npc.performAnimation.bind(npc);
    t.mock.method(npc, 'performAnimation', (animation) => { npcAnimations.push([f.tick, npc.getId(), animation.getId()]); return animate(animation); });
  }
  t.mock.method(f.player, 'getLocalNpcs', () => [wartface, bentnoze]);
  f.talk(wartface);
  const route = ['Have you ever heard of the Dorgeshuun?', 'It doesn\'t really matter', 'Well either way they refused to fight',
    'Well I found a brooch underground...', 'Well why not show me both greetings?'];
  for (const option of route) {
    for (let n = 0; n < 12 && !MultiChatboxPrompt.getPending(f.player); n++) await nextLine(f);
    await lostTribeChoose(f, option);
  }
  for (let n = 0; n < 4 && f.text() !== 'That good idea. Watch.'; n++) await nextLine(f);
  assert.equal(f.text(), 'That good idea. Watch.');
  await nextLine(f);
  assert.equal(f.current(), undefined, 'the chat closes for the demonstration');
  assert.equal(f.varbits.filter(([id]) => id === 532).at(-1)[1], 7, 'lost_tribe_quest 6 -> 7 on the continue');
  f.process(9);
  assert.deepEqual(f.animations.map(([tick, id, delay]) => [tick, id, delay]), [[1, 2128, 45], [5, 2127, 45]]);
  assert.deepEqual(npcAnimations, [[1, bentnoze.getId(), 6137], [5, wartface.getId(), 6136]]);
  assert.equal(f.text(), 'The goblins show you the Goblin Victory Salute and Goblin Bow.');
});

test('Lost Tribe Mistag panics at every Talk-to and greets the Goblin Bow emote by himself (ticks 845-869)', async t => {
  const f = lostTribeFixture(t, 8, [3317, 9611, 0]);
  f.player.setAttribute('lost-tribe:emotes-taught', true);
  const mistag = core.NPC.create(5324, new core.Location(3318, 9611, 0));
  t.mock.method(f.player, 'getLocalNpcs', () => [mistag]);
  for (let talk = 0; talk < 2; talk++) {
    f.talk(mistag);
    const lines = await lostTribeLines(f);
    assert.deepEqual(lines.map((line) => line.text), ['Who...who are you? How did you get in here?',
      'Help! A surface-dweller this deep in our mines? We will all be destroyed!']);
  }
  assert.equal(f.quest.getStage(f.player), 8);
  assert.ok(!f.varbits.some(([id, value]) => id === 535 && value !== 0), 'mistag_denial stays 0, as live');
  PM.emitCustomEvent('player:emote', { player: f.player, slot: 23, sequence: 2128 });
  assert.equal(f.text(), 'Eeek! The war-dance!');
  await lostTribeLines(f);
  PM.emitCustomEvent('player:emote', { player: f.player, slot: 22, sequence: 2127 });
  const bows = [];
  const animate = mistag.performAnimation.bind(mistag);
  t.mock.method(mistag, 'performAnimation', (animation) => { bows.push(animation.getId()); return animate(animation); });
  const lines = await lostTribeLines(f, 14);
  assert.equal(lines[0].text, 'A human knows ancient greeting?');
  assert.deepEqual(bows, [6000], 'dttd_zanik_bow on "Greetings, friend" (tick 865)');
  assert.ok(lines.find((line) => line.text.startsWith('We blocked up our tunnel')).stage === 9, 'contact on "We blocked up our tunnel"');
  assert.equal(f.varbits.filter(([id]) => id === 532).at(-1)[1], 8);
});

test('Lost Tribe pickpocket, chest and crate give what live gives (ticks 972-1004, 1185-1191)', async t => {
  const I = core.ItemIdentifiers;
  const f = lostTribeFixture(t, 9, [3211, 3220, 1]);
  f.player.setAttribute('quest.the_lost_tribe.contact', 2);
  f.player.getSkillManager().setMaxLevel(core.Skill.THIEVING, 20).setCurrentLevel(core.Skill.THIEVING, 20);
  const sigmund = core.NPC.create(core.NpcIdentifiers.SIGMUND_13, new core.Location(3212, 3220, 1));
  const pick = () => PM.emitNpcInteraction({ player: f.player, npc: sigmund, npcId: sigmund.getId(), action: 'Pickpocket', clickType: 3, handled: false });
  pick();
  assert.equal(f.player.getInventory().getAmount(I.KEY_10), 1);
  assert.deepEqual(f.animations.at(-1).slice(1, 2), [881], 'human_pickpocket');
  assert.equal(f.text(), 'You steal a little key.');
  await lostTribeLines(f);
  const messages = [];
  t.mock.method(f.player, 'sendMessage', (text) => messages.push(text));
  pick();
  assert.deepEqual(messages, ["You have already stolen Sigmund's key."]);

  const objects = [];
  const sender = f.player.getPacketSender();
  t.mock.method(sender, 'sendObject', (object) => objects.push(object.getId()));
  const location = new core.Location(3211, 3212, 1);
  const chest = new core.GameObject(core.ObjectIdentifiers.CHEST_38, location, 10, 0, null);
  PM.emitObjectInteraction({ player: f.player, object: chest, location, objectId: chest.getId(), x: 3211, y: 3212, z: 1, option: 'Open', clickType: 1, handled: false });
  assert.equal(f.text(), 'In the chest you find a set of H.A.M. robes!');
  assert.deepEqual([I.HAM_SHIRT, I.HAM_ROBE, I.HAM_HOOD, I.HAM_CLOAK, I.KEY_10].map((id) => f.player.getInventory().getAmount(id)), [1, 1, 1, 0, 0],
    'shirt, robe and hood; the key is used up (tick 999: the shirt takes its slot)');
  assert.deepEqual(objects, [core.ObjectIdentifiers.CHEST_7], 'the chest opens');
  await lostTribeLines(f);
  assert.deepEqual(objects, [core.ObjectIdentifiers.CHEST_7, core.ObjectIdentifiers.CHEST_38], 'and closes after the player\'s line');
  assert.equal(f.varbits.filter(([id]) => id === 534).at(-1)[1], 1);

  const crate = lostTribeSilverwareFixture(t, { ham: 1, silverware: false });
  const crateVarbits = [];
  const crateSender = crate.player.getPacketSender();
  const crateVarbit = crateSender.sendVarbit.bind(crateSender);
  t.mock.method(crateSender, 'sendVarbit', (id, value) => { crateVarbits.push([id, value]); return crateVarbit(id, value); });
  crate.search();
  assert.equal(String(crate.player.getDialogueManager().getCurrent()?.getText?.()), 'You find the Lumbridge Silverware!');
  assert.deepEqual(crateVarbits.filter(([id]) => id === 534).at(-1), [534, 3], 'lost_tribe_ham 1 -> 3');
  crate.player.closeInterruptibleInterfaces();
  const crateMessages = [];
  t.mock.method(crate.player, 'sendMessage', (text) => crateMessages.push(text));
  crate.search();
  assert.deepEqual(crateMessages, ['You search the crate but find nothing.']);
});

test('Lost Tribe hand-in: the silverware goes as the Duke backs down and the treaty comes after the signing box', async t => {
  // rsprox.com 30e858e7 ticks 4002-4012, d00b6958 ticks 1486-1498.
  const f = lostTribeSilverwareFixture(t), I = core.ItemIdentifiers;
  f.talk();
  for (let n = 0; n < 10 && !MultiChatboxPrompt.getPending(f.player); n++) await lostTribeContinue(f);
  const options = MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  await choose(f, options.indexOf('I found the missing silverware in the HAM cave!') + 1);
  const seen = [];
  for (let n = 0; n < 20 && f.player.getDialogueManager().getCurrent(); n++) {
    const text = String(f.player.getDialogueManager().getCurrent().getText?.() ?? '').replace(/\s+/g, ' ');
    seen.push([text.slice(0, 22), f.quest.getStage(f.player), f.player.getInventory().getAmount(I.SILVERWARE), f.player.getInventory().getAmount(I.PEACE_TREATY)]);
    await lostTribeContinue(f);
  }
  assert.deepEqual(seen.slice(-4), [
    ["That's enough! Get out", 9, 1, 0],
    ['I see I was ill-advise', 10, 0, 0],
    ['The Duke writes a docu', 10, 0, 0],
    ['This peace treaty spec', 10, 0, 1],
  ]);
});

test('Lost Tribe treaty: the camera turns to the Duke at rate 2 while it moves at rate 1 (rsprox.com 30e858e7 tick 4163)', async t => {
  core.RegionManager.init();
  const f = lostTribeFixture(t, 10, [3318, 9611, 0]);
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.PEACE_TREATY, 1), false);
  const sender = f.player.getPacketSender(), rates = [];
  for (const name of ['sendCameraMoveTo', 'sendCameraLookAt']) {
    const send = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { rates.push([name, args[3].rate, args[3].rate2]); return send(...args); });
  }
  f.talk(core.NPC.create(5324, new core.Location(3318, 9610, 0)));
  for (let n = 0; n < 120 && !f.text().includes('Lumbridge is in your debt'); n++) {
    if (f.text() && !f.text().startsWith('<col=800000>')) await nextLine(f);
    f.process();
  }
  assert.match(f.text(), /Lumbridge is in your debt/);
  assert.deepEqual(rates.slice(-2), [['sendCameraMoveTo', 1, 1], ['sendCameraLookAt', 2, 2]]);
  f.player.closeInterruptibleInterfaces();
  f.process(3);
});

test('Lost Tribe completion scroll shows the brooch and live\'s four lines (rsprox.com 30e858e7 tick 4197)', t => {
  const f = lostTribeFixture(t, 11, [3207, 3224, 0]);
  const sender = f.player.getPacketSender(), strings = new Map(), items = [], positions = [];
  const string = sender.sendString.bind(sender);
  t.mock.method(sender, 'sendString', (text, id) => { strings.set(id, text); return string(text, id); });
  t.mock.method(sender, 'sendItemOnInterfaces', (...args) => { items.push(args); return sender; });
  t.mock.method(sender, 'sendInterfacePosition', (...args) => { positions.push(args); return sender; });
  f.quest.complete(f.player, { experience: false });
  assert.deepEqual([9, 10, 11, 12, 13].map((child) => strings.get((153 << 16) | child)),
    ['1 Quest Point', '3,000 Mining XP', 'A Ring of Life', 'Dorgeshuun Mine Access', '']);
  assert.deepEqual(items.at(-1), [(153 << 16) | 5, core.ItemIdentifiers.BROOCH, 400]);
  assert.deepEqual(positions.at(-1), [(153 << 16) | 5, 78, 128]);
});

test('Lost Tribe dismissal: Sigmund walks out for 15 ticks while lost_tribe_sigmund_leaving is 1 for 30 (ticks 1238-1268)', async t => {
  const f = lostTribeSilverwareFixture(t);
  const varbits = [];
  const sender = f.player.getPacketSender();
  const varbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, 'sendVarbit', (id, value) => { varbits.push([id, value]); return varbit(id, value); });
  const castle = core.NPC.create(6288, new core.Location(3211, 3219, 1));
  t.mock.method(f.player, 'getLocalNpcs', () => [castle]);
  const queue = core.World.getAddNPCQueue();
  const before = queue.length;
  await lostTribeHandIn(f);
  const added = queue.slice(before);
  assert.equal(f.quest.getStage(f.player), 10);
  assert.deepEqual(varbits.filter(([id]) => id === 540), [[540, 1]]);
  const leaving = added.find((npc) => npc.getId() === 6289);
  assert.ok(leaving && leaving.isOwnerOnly() && leaving.getOwner() === f.player, 'his own leaving NPC, for this player only');
  for (let n = 0; n < 30; n++) core.TaskManager.process();
  assert.deepEqual(varbits.filter(([id]) => id === 540), [[540, 1], [540, 0]]);
  if (queue.includes(leaving)) queue.splice(queue.indexOf(leaving), 1);
});

// The Tourist Trap: use the registered NPC/dialogue/cart paths with a seeded quest stage.
// The NPC and cart come from the active cache/map; no client or full quest was run.
let touristDriverMapReady = false;
function touristDriverFixture(t, { stage = 25, coins = 0 } = {}) {
  const f = fixture(t), { player } = f, I = core.ItemIdentifiers;
  const errors = [];
  const originalError = console.error;
  t.mock.method(console, 'error', (...args) => { errors.push(args.map(String).join(' ')); originalError.apply(console, args); });
  let npc;
  t.after(() => {
    try {
      try { player.closeInterruptibleInterfaces(); }
      finally {
        core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex());
        if (npc && core.World.getNpcs().get(npc.getIndex()) === npc) core.World.getNpcs().remove(npc);
      }
      assert.ok(!npc || core.World.getNpcs().get(npc.getIndex()) !== npc);
      assert.ok(!npc || !npc.isRegistered());
      assert.equal(player.isRegistered(), false);
      assert.equal(core.TaskManager.hasActiveTask(player), false);
      assert.equal(core.TaskManager.hasActiveTask(player.getIndex()), false);
      assert.equal(MultiChatboxPrompt.getPending(player), null);
      assert.equal(player.getDialogueManager().getCurrent(), undefined);
    } finally { assert.deepEqual(errors, [], 'no caught dialogue, hook or cleanup errors'); }
  });
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'the_tourist_trap');
  assert.ok(quest, 'Tourist Trap is registered');
  player.setAttribute('the-tourist-trap:stage-version', 1);
  quest.setStage(player, stage);
  player.getPacketSender().sendVarbit(2809, stage >= 25 ? 1 : 0);
  if (coins) player.getInventory().add(new core.Item(I.COINS, coins), false);
  if (!touristDriverMapReady) {
    core.RegionManager.init();
    core.RegionManager.loadMapFiles(3287, 3022);
    touristDriverMapReady = true;
  }
  player.setLocation(new core.Location(3288, 3022, 0));
  player.setNeedsPlacement(false);
  npc = core.NPC.create(core.NpcIdentifiers.MINE_CART_DRIVER, new core.Location(3287, 3022, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  assert.equal(core.World.getNpcs().get(npc.getIndex()), npc);
  const carts = [...core.MapObjects.mapObjects.values()].flat().filter(object => {
    const loc = object.getLocation();
    return object.getId() === 2682 && loc.getZ() === 0
      && Math.abs(loc.getX() - 3287) < 64 && Math.abs(loc.getY() - 3022) < 64;
  });
  assert.equal(carts.length, 1, 'loaded map contains the camp flatback-cart parent');
  const cart = carts[0], loc = cart.getLocation();
  f.npc = npc; f.quest = quest;
  f.stage = () => quest.getStage(player);
  f.coins = () => player.getInventory().getAmount(I.COINS);
  f.talk = () => {
    const definition = npc.getCurrentDefinition(player);
    assert.equal(definition.getName(), 'Mine cart driver');
    assert.ok(definition.getActions().includes('Talk-to'));
    return PM.emitNpcInteraction({ player, npc, npcId: npc.getId(), action: 'Talk-to', clickType: 1, handled: false });
  };
  f.search = () => {
    player.closeInterruptibleInterfaces();
    // This fixture enters the registered object hook directly after placing the player
    // next to the actual cache object; it does not claim object packet/pathing coverage.
    player.setLocation(new core.Location(loc.getX() + 1, loc.getY(), loc.getZ()));
    player.setNeedsPlacement(false);
    const current = core.ObjectDefinition.forPlayer(cart.getId(), player);
    const clickType = current.getInteractions().indexOf('Search') + 1;
    assert.ok(clickType > 0, 'the active cart has a Search action');
    const beforeSearch = player.getLocation().clone();
    const handled = PM.emitObjectInteraction({ player, object: cart, definition: current, location: loc, objectId: current.id,
      x: loc.getX(), y: loc.getY(), z: loc.getZ(), option: 'Search', clickType, handled: false });
    return { handled, beforeSearch };
  };
  return f;
}

const TOURIST_JOKES = [
  'Nice cart.',
  "One wagon wheel says to the other, 'I'll see you around'.",
  "'One good turn deserves another'",
  'Fired... no, shot perhaps!',
  'In for a penny in for a pound.',
  "Well, you see, it's like this...",
];
async function touristUntil(f, stop) {
  const player = f.player, manager = player.getDialogueManager();
  for (let n = 0; n < 80; n++) {
    if (stop()) return;
    const pending = MultiChatboxPrompt.getPending(player);
    assert.equal(pending, null, `unexpected prompt ${pending?.title}: ${pending?.options?.join(' | ')}`);
    const current = manager.getCurrent();
    assert.ok(current, 'the real dialogue remains active until the requested step');
    if (typeof current.getText === 'function') await nextLine(f);
    else core.TaskManager.process();
  }
  assert.fail('the dialogue did not reach the requested step');
}
async function touristChoose(f, option) {
  await touristUntil(f, () => MultiChatboxPrompt.getPending(f.player) !== null);
  const prompt = MultiChatboxPrompt.getPending(f.player);
  const index = prompt.options.indexOf(option);
  assert.ok(index >= 0, `native prompt offers ${option}; got ${prompt.options.join(' | ')}`);
  await choose(f, index + 1);
}
async function touristJokes(f) {
  assert.equal(f.talk(), true, 'the registered Talk-to starts dialogue');
  for (const option of TOURIST_JOKES) await touristChoose(f, option);
}
async function touristTerminal(f, text) {
  await touristUntil(f, () => {
    const current = f.player.getDialogueManager().getCurrent();
    return current instanceof core.NpcDialogue && current.getText().replace(/\s+/g, ' ').trim() === text;
  });
  const current = f.player.getDialogueManager().getCurrent();
  assert.ok(current instanceof core.NpcDialogue);
  assert.equal(current.getNpcId(), core.NpcIdentifiers.MINE_CART_DRIVER);
  assert.equal(f.player.getPacketSender().isChatboxInterface(231), true);
}
const RIOT_LINE = "Oh, right... Okay, you'd better jump in the cart then! Quickly!";
const BRIBE_LINE = 'Okay, get in the back of the cart then!';

test('Tourist Trap driver: talking alone does not unlock the camp cart', t => {
  const f = touristDriverFixture(t, { coins: 100 });
  assert.equal(f.talk(), true);
  assert.ok(f.player.getDialogueManager().getCurrent() || MultiChatboxPrompt.getPending(f.player));
  const { beforeSearch } = f.search();
  assert.equal(f.stage(), 25, 'without agreement Search cannot move the quest to escape');
  assert.equal(f.coins(), 100);
  assert.ok(f.player.getLocation().equals(beforeSearch), 'refused Search leaves position unchanged');
});

test('Tourist Trap driver: the full riot dialogue permits the actual cart search', async t => {
  const f = touristDriverFixture(t, { coins: 127 });
  await touristJokes(f);
  await touristChoose(f, 'Prison riot in ten minutes, get your cart out of here!');
  await touristChoose(f, "You can't leave me here, I'll get killed!");
  await touristTerminal(f, RIOT_LINE);
  assert.equal(f.stage(), 25, 'the accepting line has not yet been continued');
  await nextLine(f);
  assert.equal(f.stage(), 26);
  assert.equal(f.coins(), 127);
  f.search();
  assert.equal(f.stage(), 27);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], [3304, 3112, 0]);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ANA_IN_A_BARREL), 1);
});

test('Tourist Trap driver: a 100-coin agreement is charged once and permits escape', async t => {
  const f = touristDriverFixture(t, { coins: 200 });
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  assert.equal(f.coins(), 200, 'payment is held until the accepting line is continued');
  await nextLine(f);
  assert.equal(f.stage(), 26);
  assert.equal(f.coins(), 100, 'the driver takes exactly 100');
  f.player.closeInterruptibleInterfaces();
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  await nextLine(f);
  assert.equal(f.coins(), 100, 'a second accepting conversation cannot debit again');
  f.search();
  assert.equal(f.stage(), 27);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], [3304, 3112, 0]);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ANA_IN_A_BARREL), 1);
});

test('Tourist Trap driver: insufficient coins cannot unlock or debit the cart', async t => {
  const f = touristDriverFixture(t, { coins: 99 });
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, "You little cheat, trying to trick me! I'll show you! Guards! Guards!");
  assert.equal(f.coins(), 99);
  f.search();
  assert.equal(f.stage(), 25);
  assert.equal(f.coins(), 99);
});

test('Tourist Trap driver: lost coins at the final line cannot buy an agreement', async t => {
  const f = touristDriverFixture(t, { coins: 100 });
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.COINS, 1);
  await nextLine(f);
  assert.equal(f.stage(), 25);
  assert.equal(f.coins(), 99);
  f.search();
  assert.equal(f.stage(), 25);
});

test('Tourist Trap driver: cancelling the accepting line or changing stage consumes nothing', async t => {
  const f = touristDriverFixture(t, { coins: 100 });
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  f.player.closeInterruptibleInterfaces();
  await nextLine(f);
  assert.equal(f.stage(), 25);
  assert.equal(f.coins(), 100);
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  f.quest.setStage(f.player, 26);
  await nextLine(f);
  assert.equal(f.coins(), 100, 'a stale continuation cannot take coins after stage changes');
});

test('Tourist Trap driver: a wrong riot outcome and below-stage talk do not allow escape', async t => {
  const f = touristDriverFixture(t);
  await touristJokes(f);
  await touristChoose(f, 'Prison riot in ten minutes, get your cart out of here!');
  await touristChoose(f, 'Good luck!');
  await touristTerminal(f, 'Yeah, you too!');
  await nextLine(f);
  f.search();
  assert.equal(f.stage(), 25, 'the driver did not agree to carry the player');
});

test('Tourist Trap driver: ordinary conversation remains available before stage 25', t => {
  const f = touristDriverFixture(t, { stage: 24 });
  assert.equal(f.talk(), true);
  assert.equal(f.stage(), 24);
});

test('Tourist Trap driver: exactly 100 coins reaches the bribe acceptance branch', async t => {
  const f = touristDriverFixture(t, { coins: 100 });
  await touristJokes(f);
  await touristChoose(f, "There's ten gold in it for you if you leave now - no questions asked.");
  await touristChoose(f, 'A hundred it is!');
  await touristTerminal(f, BRIBE_LINE);
  assert.equal(f.coins(), 100);
  await nextLine(f);
  assert.equal(f.stage(), 26);
  assert.equal(f.coins(), 0);
  f.search();
  assert.equal(f.stage(), 27);
});

// Temple of Ikov issue4834 original10: retained Wiki transcript distinguishes
// the introduction from "again"; guide permits the first-talk 20-root shortcut.
// Supplied stage/resources/local registered NPC, not a natural quest/account run.
// Live stages (the user's rev 243 capture TempleOfIkov): 40 once the Fire Warrior is dead (tick 1444), 50 as
// Winelda's introduction ends (tick 1493), 60 when she takes the roots (tick 1896; rsprox 1002171 goes 40 -> 60
// when the roots come at the first talk).
const IKOV_STAGE = 'quest.temple_of_ikov.stage';
const wineldaMet = player => (player.getAttribute(IKOV_STAGE) ?? 0) >= 50 ? 1 : 0;
const WINELDA_INTRO = "Hehe! We see you're in a pickle!";
const WINELDA_AGAIN = 'Have you got roots for poor Winelda?';
function wineldaFixture(t, { stage = 40, roots = 0, npc: spec } = {}) {
  const who = spec ?? { id: core.NpcIdentifiers.WINELDA, at: [2655, 9876], stand: [2654, 9876], name: 'Winelda', ownerOnly: true };
  const f = fixture(t), { player } = f;
  let npcIndex;
  t.after(() => {
    const errors = [], clean = fn => { try { fn(); } catch (error) { errors.push(error); } };
    clean(() => PM.emitPlayerLogout({ player, username: player.getUsername() }));
    clean(() => {
      const local = player.getLocalNpcs();
      while (f.npc && local.includes(f.npc)) local.splice(local.indexOf(f.npc), 1);
    });
    clean(() => core.TaskManager.cancelTasks(player));
    clean(() => core.TaskManager.cancelTasks(player.getIndex()));
    clean(() => core.World.unregisterPlayerPosition(player));
    if (f.npc) {
      clean(() => core.TaskManager.cancelTasks(f.npc));
      clean(() => {
        if (f.npc.isRegistered()) assert.equal(core.World.getNpcs().get(npcIndex), f.npc,
          'only the exact owned NPC may be removed from its original slot');
        PM.removeNpc(f.npc);
      });
      clean(() => assert.notEqual(core.World.getNpcs().get(npcIndex), f.npc));
      clean(() => assert.ok(!core.World.getAddNPCQueue().includes(f.npc)));
    }
    if (errors.length) throw new AggregateError(errors, 'Winelda fixture cleanup failed');
  });
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests()
    .filter(entry => entry.key === 'temple_of_ikov');
  assert.equal(quests.length, 1, 'one production quest registration');
  f.quest = quests[0]; f.quest.setStage(player, stage);
  player.setAttribute('bot-skip-persistence', true);
  player.setIndex(player.getIndex() % 2000);
  assert.ok(player.getIndex() > 0 && player.getIndex() < core.World.MAX_PLAYERS);
  player.getSession().setPlayer(player);
  if (core.RegionManager.regions.size === 0) core.RegionManager.init();
  core.RegionManager.loadMapFiles(who.at[0], who.at[1]);
  player.setLocation(new core.Location(who.stand[0], who.stand[1], 0)); player.setNeedsPlacement(false);
  assert.equal(core.RegionManager.canMovestart(player.getLocation(), new core.Location(who.at[0], who.at[1], 0),
    1, 1, null), true, 'supplied adjacent stand really reaches the NPC tile');
  f.npc = PM.spawnNpc({ id: who.id, x: who.at[0], y: who.at[1], z: 0,
    wanderRadius: 0, ...(who.ownerOnly ? { owner: player, ownerOnly: true } : {}) }, 'WineldaMeetingFixture');
  npcIndex = f.npc?.getIndex();
  assert.ok(f.npc?.isRegistered()); assert.equal(core.World.getNpcs().get(f.npc.getIndex()), f.npc);
  f.npc.setNeedsPlacement(false); player.getLocalNpcs().push(f.npc);
  assert.equal(f.npc.getCurrentDefinition(player)?.getName(), who.name);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 123));
  if (roots) player.getInventory().add(new core.Item(core.ItemIdentifiers.LIMPWURT_ROOT, roots));
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.LIMPWURT_ROOT), roots);
  f.operated = [];
  const emitInteraction = PM.emitNpcInteraction;
  t.mock.method(PM, 'emitNpcInteraction', function(event) {
    const result = Reflect.apply(emitInteraction, this, [event]);
    if (event.player === player) f.operated.push({ npc: event.npc, npcId: event.npcId, result });
    return result;
  });
  f.text = () => player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
  f.tick = () => {
    core.TaskManager.processWalkTo(player.getIndex());
    player.getMovementQueue().beginCycle(); player.getMovementQueue().process();
    core.TaskManager.process(); f.connection.processTurnPackets();
  };
  f.talk = async () => {
    player.closeInterruptibleInterfaces();
    const actions = f.npc.getCurrentDefinition(player).getActions(), clickType = actions.indexOf('Talk-to') + 1;
    assert.ok(clickType > 0); assert.equal(core.World.getNpcs().get(f.npc.getIndex()), f.npc);
    const before = f.operated.length;
    await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType }]);
    f.connection.processTurnPackets();
    for (let turn = 0; turn < 4 && !player.getDialogueManager().getCurrent(); turn++) f.tick();
    assert.equal(f.operated.length, before + 1, 'one actual ordinary operation reaches the registered NPC producer');
    assert.equal(f.operated.at(-1).npc, f.npc); assert.equal(f.operated.at(-1).npcId, who.talkId ?? who.id);
    assert.equal(f.operated.at(-1).result, true);
    assert.ok(player.getDialogueManager().getCurrent(), 'ordinary NPC packet opens a real dialogue');
    return f.text();
  };
  return f;
}
async function wineldaFinish(f) {
  const lines = [];
  for (let turn = 0; turn < 24 && f.player.getDialogueManager().getCurrent(); turn++) {
    assert.equal(MultiChatboxPrompt.getPending(f.player), null, 'this root/payment branch needs no authored menu choice');
    lines.push(f.text()); await nextLine(f);
  }
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
  return lines;
}
const wineldaItems = player => [player.getInventory(), player.getEquipment()].map(container =>
  container.getItems().map(item => item && item.getId() >= 0 ? { id: item.getId(), amount: item.getAmount(), meta: structuredClone(item.getMeta()) } : null));

test('Winelda keeps the first-talk twenty-root shortcut and debits only the actual payment', async t => {
  const f = wineldaFixture(t, { roots: 20 }), points = f.player.getAttribute('quest.points') ?? 0;
  const before = wineldaItems(f.player);
  const casts = [], graphic = f.npc.performGraphic;
  t.mock.method(f.npc, 'performGraphic', function(cast) {
    casts.push([cast.getId(), cast.getHeight()]);
    return Reflect.apply(graphic, this, [cast]);
  });
  assert.equal(await f.talk(), "I've got you the limpwurt roots!");
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.LIMPWURT_ROOT), 20);
  assert.equal(f.quest.getStage(f.player), 40, 'opening the conversation does not grant the teleport');
  await wineldaFinish(f);
  assert.deepEqual(casts, [[111, 92]], 'capture 106174: she casts on the last continue');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.LIMPWURT_ROOT), 0);
  const expected = structuredClone(before);
  for (let slot = 0; slot < expected[0].length; slot++)
    if (expected[0][slot]?.id === core.ItemIdentifiers.LIMPWURT_ROOT) expected[0][slot] = null;
  assert.deepEqual(wineldaItems(f.player), expected);
  assert.equal(f.quest.getStage(f.player), 60); assert.equal(f.quest.isComplete(f.player), false);
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  // rsprox capture 106174: she keeps them for the scene, 8 ticks after the last continue they land
  // across the lava, and the camera and controls come back 3 ticks later.
  const where = () => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
  const stood = where();
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  for (let tick = 0; tick < 7; tick++) { core.TaskManager.process(); assert.deepEqual(where(), stood, `tick ${tick + 1}`); }
  core.TaskManager.process();
  assert.deepEqual(where(), [2664, 9876, 0]);
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(core.RegionManager.canMovestart(f.player.getLocation(), new core.Location(2664, 9877, 0),
    1, 1, null), true, 'the landing is walkable ground they can leave northwards, as recorded');
});

test('Winelda teleports a player who has paid again without charging another twenty roots', async t => {
  const f = wineldaFixture(t, { stage: 60 }), before = wineldaItems(f.player);
  assert.equal(await f.talk(), 'Hi again. Could you do the honours again please?');
  await wineldaFinish(f);
  assert.deepEqual(wineldaItems(f.player), before); assert.equal(f.quest.getStage(f.player), 60);
  for (let tick = 0; tick < 11; tick++) core.TaskManager.process();
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2664, 9876]);
});

test('Winelda introduces herself on the first unpaid talk and remembers it through PlayerSave', async t => {
  const f = wineldaFixture(t), before = wineldaItems(f.player);
  assert.equal(wineldaMet(f.player), 0);
  PM.emitNpcDialogueVariant({ player: f.player, npc: f.npc, npcId: core.NpcIdentifiers.WINELDA,
    definition: f.npc.getCurrentDefinition(f.player), pages: [] });
  assert.equal(wineldaMet(f.player), 0, 'a variant query alone is not a meeting');
  assert.equal(await f.talk(), WINELDA_INTRO, 'quest-start stage alone must not select the repeat root request');
  assert.equal(wineldaMet(f.player), 0, 'opening is not a completed introduction');
  assert.equal(PM.emitNpcInteraction({ player: f.player, npc: f.npc,
    npcId: core.NpcIdentifiers.WINELDA, definition: f.npc.getCurrentDefinition(f.player),
    clickType: f.npc.getCurrentDefinition(f.player).getActions().indexOf('Talk-to') + 1, handled: false }), true);
  assert.equal(f.text(), WINELDA_INTRO, 'an immediate second producer call cannot replace the introduction with again');
  assert.equal(await f.talk(), WINELDA_INTRO, 'a repeated ordinary NPC packet still opens the introduction');
  assert.equal(wineldaMet(f.player), 0);
  await nextLine(f); await nextLine(f);
  const options = MultiChatboxPrompt.getPending(f.player)?.options;
  assert.ok(options?.includes('Yes I do!'));
  await choose(f, options.indexOf('Yes I do!') + 1);
  assert.equal(f.text(), 'Yes I do!', 'the selected branch is still on its first preterminal line');
  assert.equal(wineldaMet(f.player), 0, 'compiling the accepting branch cannot mark its unreached final line');
  const introduced = await wineldaFinish(f);
  assert.ok(introduced.includes('Get Winelda 20 limpwurt roots for my pot.'), 'ordinary introduction reaches the first root request');
  assert.ok(introduced.includes('Then we shows them some magic!'));
  assert.equal(wineldaMet(f.player), 1, 'the actual final introduction line records the meeting');
  assert.deepEqual(wineldaItems(f.player), before); assert.equal(f.quest.getStage(f.player), 50);
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const { JsonPlayerPersistence } = require('../plugins/persistence/JsonPlayerPersistence.plugin');
  const codec = new JsonPlayerPersistence(), saved = PlayerSave.fromPlayer(f.player);
  const restoredSave = codec.hydratePlayerSave(JSON.parse(
    JSON.stringify(saved, codec.replacer.bind(codec)), codec.reviver.bind(codec)));
  assert.equal(restoredSave.attributes[IKOV_STAGE], 50);
  const restored = wineldaFixture(t); restoredSave.applyToPlayer(restored.player);
  restored.player.setAttribute('bot-skip-persistence', true);
  assert.equal(await restored.talk(), WINELDA_AGAIN);
  await wineldaFinish(restored);
  assert.deepEqual(wineldaItems(restored.player), before); assert.equal(restored.quest.getStage(restored.player), 50);
  const other = wineldaFixture(t);
  assert.equal(await other.talk(), WINELDA_INTRO, 'another actor has not inherited the first meeting');
  await nextLine(other); await nextLine(other);
  const declined = MultiChatboxPrompt.getPending(other.player)?.options;
  assert.ok(declined?.includes('Nah, not bothered!'));
  await choose(other, declined.indexOf('Nah, not bothered!') + 1);
  assert.equal(other.text(), 'Nah, not bothered!', 'the decline branch is still on its first preterminal line');
  assert.equal(wineldaMet(other.player), 0, 'compiling the decline branch cannot mark its unreached final line');
  const farewell = await wineldaFinish(other);
  assert.ok(farewell.includes("Hehe! Ye'll come back! They always come back!"));
  assert.equal(wineldaMet(other.player), 1, 'the completed decline branch also records its own meeting');
});

test('Winelda introduces an unpaid partial-root visitor before the later shortage dialogue', async t => {
  const f = wineldaFixture(t, { roots: 19 }), before = wineldaItems(f.player);
  assert.equal(await f.talk(), WINELDA_INTRO);
  f.player.closeInterruptibleInterfaces();
  assert.equal(wineldaMet(f.player), 0, 'cancellation before the final line leaves the introduction available');
  assert.equal(await f.talk(), WINELDA_INTRO);
  await nextLine(f); await nextLine(f);
  const options = MultiChatboxPrompt.getPending(f.player)?.options;
  assert.ok(options?.includes('Yes I do!'));
  await choose(f, options.indexOf('Yes I do!') + 1);
  await wineldaFinish(f);
  assert.equal(wineldaMet(f.player), 1);
  assert.equal(await f.talk(), WINELDA_AGAIN);
  await wineldaFinish(f);
  assert.deepEqual(wineldaItems(f.player), before);
  assert.equal(f.quest.getStage(f.player), 50, 'a shortage cannot charge or advance the quest');
});

// The user's rev 243 capture TempleOfIkov ticks 212-276: the inn Lucien is ikov_lucien1 (13645) showing as 13609
// at ikov_lucien_vis 0; his lines carry his base head 13645; Yes starts the quest (varp 26 = 10), gives the
// Pendant of Lucien and sends the quest-start message; from 20 he has gone home.
test('Ikov the inn Lucien starts the quest with his own chathead and hands over his pendant', async t => {
  const f = wineldaFixture(t, { stage: 0, npc: { id: 13645, talkId: 13609, at: [2574, 3322], stand: [2574, 3321], name: 'Lucien' } });
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false, profile: core.GameConstants.WORLD_PROFILE });
  assert.equal(f.player.getPacketSender().getVarbit(10753), 0);
  const heads = [], said = [], sender = f.player.getPacketSender(), head = sender.sendNpcHeadOnInterface, send = f.player.sendMessage.bind(f.player);
  t.mock.method(sender, 'sendNpcHeadOnInterface', function(...args) { heads.push(args[0]); return Reflect.apply(head, this, args); });
  t.mock.method(f.player, 'sendMessage', text => { said.push(String(text)); return send(text); });
  assert.equal(await f.talk(), 'I seek a hero to go on an important mission!');
  assert.deepEqual([...new Set(heads)], [13645], 'his base id, as live sends it');
  for (let turn = 0; turn < 8 && !MultiChatboxPrompt.getPending(f.player); turn++) await nextLine(f);
  const first = MultiChatboxPrompt.getPending(f.player)?.options;
  assert.deepEqual(first, ["Why can't you get it yourself?", "What's the reward?!", 'Oh no! Sounds far too dangerous!']);
  await choose(f, 1);
  const seen = [];
  for (let turn = 0; turn < 8 && !MultiChatboxPrompt.getPending(f.player); turn++) { seen.push(f.text()); await nextLine(f); }
  // Wiki transcript: a player below 42 Thieving or 40 Ranged is warned, and can still start.
  assert.ok(seen.some(text => /^Before starting this quest, be aware/.test(text ?? '')), JSON.stringify(seen));
  assert.deepEqual(MultiChatboxPrompt.getPending(f.player)?.options, ['Yes.', 'No.']);
  await choose(f, 1);
  assert.equal(f.quest.getStage(f.player), 0, 'choosing Yes is not yet the start');
  for (let turn = 0; turn < 8 && !/^I shall give you a pendant/.test(f.text() ?? ''); turn++) await nextLine(f);
  assert.equal(f.quest.getStage(f.player), 0, 'nor the line before the pendant');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.PENDANT_OF_LUCIEN), 0);
  await nextLine(f);
  assert.match(f.text(), /^Here is my pendant\./);
  assert.equal(f.quest.getStage(f.player), 10, 'started as his pendant line opens (tick 276)');
  await wineldaFinish(f);
  assert.equal(f.quest.getStage(f.player), 10);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.PENDANT_OF_LUCIEN), 1);
  assert.ok(said.some(text => /started a new quest/.test(text) && /Temple of Ikov/.test(text)));
  assert.equal(f.player.getPacketSender().getVarbit(10753), 0, 'still at the inn at 10');
  f.quest.setStage(f.player, 20);
  assert.equal(f.player.getPacketSender().getVarbit(10753), 1);
  assert.equal(f.npc.getCurrentDefinition(f.player), undefined, 'gone from the inn once the trap is found');
});

// Temple of Ikov #4834 original12: actual Guardian Talk-to and imported choices.
// Supplied stage/position/NPC; no staff-pickup, earned combat, washing FX or account claim.
function ikovGuardianFixture(t, { side = 0, worn = false, shared = false, world = false } = {}) {
  let worldPlayer, worldIndex;
  // Before the base fixture's registered-flag teardown, remove only our real World slot.
  if (world) t.after(() => {
    if (!worldPlayer) return;
    const errors = [], clean = fn => { try { fn(); } catch (error) { errors.push(error); } };
    const players = core.World.getPlayers(), matches = [];
    // MobileList.add rolls back either throwing hook, including count/free slot.
    // Recover only a committed owned registration if later setup failed.
    for (let index = 1; index < players.capacityReturn(); index++)
      if (players.get(index) === worldPlayer) matches.push(index);
    clean(() => assert.ok(matches.length <= 1, 'one exact owned World player slot'));
    if (matches.length === 1) {
      worldIndex = matches[0];
      clean(() => {
        assert.equal(players.get(worldIndex), worldPlayer);
        assert.equal(worldPlayer.getIndex(), worldIndex);
        assert.equal(worldPlayer.isRegistered(), true, 'only a committed registration uses normal removal');
      });
      clean(() => core.TaskManager.cancelTasks(worldPlayer));
      clean(() => core.TaskManager.cancelTasks(worldIndex));
      clean(() => {
        assert.equal(players.get(worldIndex), worldPlayer, 'recheck exact pointer immediately before removal');
        players.remove(worldPlayer);
      });
      clean(() => assert.notEqual(players.get(worldIndex), worldPlayer));
    } else {
      clean(() => assert.equal(worldPlayer.isRegistered(), false, 'never remove a foreign player slot'));
    }
    clean(() => core.World.unregisterPlayerPosition(worldPlayer));
    if (errors.length) throw new AggregateError(errors, 'Guardian World-player registration cleanup failed');
  });
  const f = fixture(t), { player } = f;
  let ownedNpc, npcIndex;
  // Register before every fallible quest/map/spawn setup step. A partial fixture
  // still owns only its player and the exact NPC object it actually created.
  t.after(() => {
    const errors = [], clean = fn => { try { fn(); } catch (error) { errors.push(error); } };
    clean(() => player.closeInterruptibleInterfaces());
    clean(() => player.getCombat().reset());
    clean(() => core.TaskManager.cancelTasks(player));
    clean(() => core.TaskManager.cancelTasks(player.getIndex()));
    clean(() => core.World.unregisterPlayerPosition(player));
    if (ownedNpc) {
      clean(() => {
        const local = player.getLocalNpcs();
        while (local.includes(ownedNpc)) local.splice(local.indexOf(ownedNpc), 1);
      });
      const slot = core.World.getNpcs().get(npcIndex);
      if (slot === ownedNpc) {
        clean(() => ownedNpc.getCombat().reset());
        clean(() => core.TaskManager.cancelTasks(ownedNpc));
        clean(() => PM.removeNpc(ownedNpc));
      } else {
        // Never call the removal API with an index now occupied by a foreign NPC.
        clean(() => assert.equal(ownedNpc.isRegistered(), false, 'owned NPC lost its original slot'));
        clean(() => {
          const queue = core.World.getAddNPCQueue();
          while (queue.includes(ownedNpc)) queue.splice(queue.indexOf(ownedNpc), 1);
        });
      }
      clean(() => assert.notEqual(core.World.getNpcs().get(npcIndex), ownedNpc));
      clean(() => assert.ok(!core.World.getAddNPCQueue().includes(ownedNpc)));
    }
    if (errors.length) throw new AggregateError(errors, 'Guardian fixture cleanup failed');
  });
  player.setAttribute('bot-skip-persistence', true);
  player.setIndex(player.getIndex() % 2000); player.getSession().setPlayer(player);
  const matches = require('../plugins/quests/QuestRuntime').getRegisteredQuests()
    .filter(quest => quest.key === 'temple_of_ikov');
  assert.equal(matches.length, 1); f.quest = matches[0]; f.quest.setStage(player, 60);
  player.setAttribute('quest.temple_of_ikov.side', side);
  if (world) {
    player.setUsername(`ikovguardian${player.getIndex()}`);
    player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
    assert.notEqual(core.World.getPlayers().get(player.getIndex()), player);
    worldPlayer = player; // Own a World transaction only once it is actually attempted.
    player.setRegistered(false);
    const added = core.World.getPlayers().add(player);
    worldIndex = player.getIndex();
    assert.equal(added, true, 'own real World registration');
    player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  }
  if (core.RegionManager.regions.size === 0) core.RegionManager.init();
  core.RegionManager.loadMapFiles(2636, 9910);
  player.setLocation(new core.Location(2637, 9910, 0)); player.setNeedsPlacement(false);
  assert.equal(core.RegionManager.canMovestart(player.getLocation(), new core.Location(2636, 9910, 0), 1, 1, null), true,
    'supplied adjacent stand must actually reach the documented female Guardian tile');
  ownedNpc = f.npc = PM.spawnNpc({ id: core.NpcIdentifiers.GUARDIAN_OF_ARMADYL_2, x: 2636, y: 9910, z: 0,
    wanderRadius: 0, ...(shared ? {} : { owner: player, ownerOnly: true }) }, 'IkovGuardianFixture');
  npcIndex = ownedNpc?.getIndex();
  assert.ok(f.npc?.isRegistered()); assert.equal(core.World.getNpcs().get(npcIndex), f.npc);
  f.npc.setNeedsPlacement(false); player.getLocalNpcs().push(f.npc);
  assert.equal(f.npc.getCurrentDefinition(player).getName(), 'Guardian of Armadyl');
  assert.equal(f.npc.getCurrentDefinition(player).getCombatLevel(), 43, 'real cache female Guardian, no authored combat stats');
  const pendant = new core.Item(core.ItemIdentifiers.PENDANT_OF_LUCIEN, 1);
  if (worn) player.getEquipment().set(core.Equipment.AMULET_SLOT, pendant);
  else player.getInventory().add(pendant);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, 123));
  f.text = () => player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
  f.tick = () => {
    core.TaskManager.processWalkTo(player.getIndex());
    player.getMovementQueue().beginCycle(); player.getMovementQueue().process();
    core.TaskManager.process(); f.connection.processTurnPackets();
  };
  f.operations = [];
  const original = PM.emitNpcInteraction;
  t.mock.method(PM, 'emitNpcInteraction', function(event) {
    const result = Reflect.apply(original, this, [event]);
    if (event.player === player) f.operations.push({ npc: event.npc, result });
    return result;
  });
  f.talk = async () => {
    player.closeInterruptibleInterfaces();
    const actions = f.npc.getCurrentDefinition(player).getActions(), clickType = actions.indexOf('Talk-to') + 1;
    assert.ok(clickType > 0); const before = f.operations.length;
    await f.connection.dispatch([{ type: 'npc_option', index: npcIndex, clickType }]);
    f.connection.processTurnPackets();
    for (let n = 0; n < 4 && f.operations.length === before; n++) f.tick();
    assert.equal(f.operations.length, before + 1, 'one real decoded NPC operation');
    assert.equal(f.operations.at(-1).npc, f.npc); assert.equal(f.operations.at(-1).result, true);
    return f.text();
  };
  return f;
}
async function ikovGuardianChoose(f, label) {
  for (let n = 0; n < 32; n++) {
    const pending = MultiChatboxPrompt.getPending(f.player);
    if (pending) {
      assert.ok(pending.options.includes(label), `canonical choice ${label}, got ${JSON.stringify(pending.options)}`);
      await choose(f, pending.options.indexOf(label) + 1); return;
    }
    assert.ok(f.player.getDialogueManager().getCurrent(), `conversation must reach ${label}`);
    await nextLine(f); f.tick();
  }
  assert.fail(`bounded native continuation did not reach ${label}`);
}
async function ikovGuardianFinish(f) {
  const seen = [];
  for (let n = 0; n < 32 && f.player.getDialogueManager().getCurrent(); n++) {
    assert.equal(MultiChatboxPrompt.getPending(f.player), null, 'no invented choice while finishing the selected branch');
    const current = f.player.getDialogueManager().getCurrent();
    seen.push({ text: f.text(), kind: current?.constructor?.name });
    await nextLine(f); f.tick();
  }
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
  return seen;
}
const ikovGuardianItems = player => [player.getInventory(), player.getEquipment()].map(container =>
  container.getItems().map(item => item && item.getId() >= 0 ? { id: item.getId(), amount: item.getAmount(), meta: structuredClone(item.getMeta()) } : null));

test('Ikov Guardian worn Lucien pendant selects the hostile transcript and starts real NPC combat without staff', async t => {
  const f = ikovGuardianFixture(t, { worn: true }), before = ikovGuardianItems(f.player);
  assert.equal(f.npc.getCombat().getTarget(), null);
  assert.equal(await f.talk(), 'Thou is a foul agent of Lucien! Such an agent must die!');
  await ikovGuardianFinish(f);
  assert.equal(f.npc.getCombat().getTarget() === f.player, true, 'actual attack action reaches the actual NPC combat producer');
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 0, 'hostility alone does not choose a permanent quest branch');
});

test('Ikov Guardian carried pendant leaves the ordinary help branch and physical Armadyl pendant available', async t => {
  const f = ikovGuardianFixture(t), points = f.player.getAttribute('quest.points') ?? 0;
  const chat = [], packets = f.player.getPacketSender(), box = packets.sendChatboxInterface, str = packets.sendString;
  t.mock.method(packets, 'sendChatboxInterface', function(...args) { chat.push(['box', args[0]]); return Reflect.apply(box, this, args); });
  t.mock.method(packets, 'sendString', function(...args) { chat.push(['text', args[0]]); return Reflect.apply(str, this, args); });
  assert.match(await f.talk(), /^Thou hast ventured deep into the tunnels/);
  for (const choice of ['I seek the Staff of Armadyl.', 'Lucien will give me a grand reward for it!',
    "You're right, it's time for my yearly bath.", "Ok! I'll help!"]) await ikovGuardianChoose(f, choice);
  assert.equal(f.text(), "Ok! I'll help!", 'accepting choice is still before the actual handover line');
  // The user's rev 243 capture TempleOfIkov tick 2506: stage 70 and Lucien's attackable form on the option.
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(f.quest.getStage(f.player), 70);
  assert.equal(f.player.getPacketSender().getVarbit(10753), 2, 'ikov_lucien_vis 2');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 0,
    'the pendant comes with its objectbox, not with the option');
  const shownItems = [], sendItem = f.player.getPacketSender().sendItemOnInterfaces;
  t.mock.method(f.player.getPacketSender(), 'sendItemOnInterfaces', function(...args) {
    shownItems.push(args); return Reflect.apply(sendItem, this, args);
  });
  await ikovGuardianFinish(f);
  // Tick 2496: "The guardian splashes holy water over you." is a mesbox (229).
  const holy = chat.findIndex(row => row[0] === 'text' && String(row[1]).replace(/<br>/g, ' ') === 'The guardian splashes holy water over you.');
  assert.ok(holy >= 0, 'holy water shown');
  assert.equal(chat.slice(0, holy).reverse().find(row => row[0] === 'box')?.[1], 229, 'as a mesbox');
  // Tick 2519: "The guardian has given you a pendant." as an objectbox showing the pendant.
  assert.ok(shownItems.some(args => args[0] === ((193 << 16) | 1) && args[1] === core.ItemIdentifiers.ARMADYL_PENDANT),
    'the objectbox shows the Armadyl pendant');
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.PENDANT_OF_LUCIEN), 1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), 123);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  assert.equal(f.npc.getCombat().getTarget(), null); assert.equal(f.quest.getStage(f.player), 70);
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  assert.equal(await f.talk(), 'Have you killed Lucien?', 'saved help choice retains its existing branch');
});

test('Ikov Guardian legacy Lucien-side hostile dialogue attacks instead of manufacturing the physical staff', async t => {
  const f = ikovGuardianFixture(t, { side: 2 }), before = ikovGuardianItems(f.player);
  await f.talk(); await ikovGuardianFinish(f);
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  assert.equal(f.quest.getStage(f.player), 60, 'dialogue action is not the world staff pickup producer');
});

test('Ikov Guardian cancelled before the pendant: the choice stands and a guardian gives the pendant later', async t => {
  const f = ikovGuardianFixture(t), before = ikovGuardianItems(f.player);
  await f.talk();
  for (const choice of ['I seek the Staff of Armadyl.', 'Lucien will give me a grand reward for it!',
    "You're right, it's time for my yearly bath.", "Ok! I'll help!"]) await ikovGuardianChoose(f, choice);
  assert.equal(f.text(), "Ok! I'll help!");
  f.player.closeInterruptibleInterfaces(); f.tick();
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1, 'live commits on the option (tick 2506)');
  assert.equal(f.quest.getStage(f.player), 70);
  // Wiki (Armadyl pendant): a guardian gives another to a player helping them.
  const said = [], send = f.player.sendMessage.bind(f.player);
  t.mock.method(f.player, 'sendMessage', text => { said.push(text); return send(text); });
  assert.equal(await f.talk(), 'Have you killed Lucien?');
  await ikovGuardianFinish(f);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 1);
  assert.deepEqual(said, ['The guardian has given you a pendant.']);
  assert.equal(await f.talk(), 'Have you killed Lucien?');
  await ikovGuardianFinish(f);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 1, 'only one');
});

// Wiki transcript, on "The guardian has given you a pendant.": "Drops to floor on full inventory".
test('Ikov Guardian full inventory drops the pendant on the floor and still shows its box', async t => {
  const f = ikovGuardianFixture(t);
  for (let slot = 0; slot < 28 && !f.player.getInventory().isFull(); slot++)
    f.player.getInventory().adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  assert.equal(f.player.getInventory().isFull(), true, 'supplied nonstackable items fill the real inventory');
  const before = ikovGuardianItems(f.player);
  await f.talk();
  for (const choice of ['I seek the Staff of Armadyl.', 'Lucien will give me a grand reward for it!',
    "You're right, it's time for my yearly bath.", "Ok! I'll help!"]) await ikovGuardianChoose(f, choice);
  assert.equal(f.text(), "Ok! I'll help!");
  const dropped = [], register = core.ItemOnGroundManager.registerLocation;
  t.mock.method(core.ItemOnGroundManager, 'registerLocation', function(player, item, at, ...rest) {
    dropped.push([player === f.player, item.getId(), item.getAmount(), at.equals(f.player.getLocation())]);
    const entry = Reflect.apply(register, this, [player, item, at, ...rest]);
    if (entry) t.after(() => core.ItemOnGroundManager.deregister(entry));
    return entry;
  });
  const seen = await ikovGuardianFinish(f), pendant = core.ItemIdentifiers.ARMADYL_PENDANT;
  assert.ok(seen.some(row => row.text === 'The guardian has given you a pendant.'), JSON.stringify(seen));
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.deepEqual(dropped, [[true, pendant, 1, true]], 'one pendant at the player\'s feet');
  assert.equal(f.quest.getStage(f.player), 70);
  assert.equal(await f.talk(), 'Have you killed Lucien?');
  await ikovGuardianFinish(f);
  assert.deepEqual(dropped.at(-1), [true, pendant, 1, true], 'the lost-pendant branch drops it too');
});

// Wiki (Armadyl pendant; Transcript:Guardian of Armadyl): after the quest a Guardian replaces a helper's lost pendant
// and attacks a player who sided with Lucien.
test('Ikov Guardian after the quest thanks a helper and replaces a lost Armadyl pendant once', async t => {
  const f = ikovGuardianFixture(t, { side: 1 }), pendant = core.ItemIdentifiers.ARMADYL_PENDANT;
  f.quest.setStage(f.player, 80);
  assert.equal(await f.talk(), 'I have defeated Lucien!');
  await ikovGuardianChoose(f, 'Can I have another pendant?');
  const seen = (await ikovGuardianFinish(f)).map(row => row.text);
  assert.ok(seen.includes('The guardian gives you another pendant.') && seen.includes('Cheers. Catch you later.'), JSON.stringify(seen));
  assert.equal(f.player.getInventory().getAmount(pendant), 1);
  for (const worn of [false, true]) {
    if (worn) {
      f.player.getInventory().deleteNumber(pendant, 1);
      f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(pendant, 1));
    }
    await f.talk();
    assert.ok((await ikovGuardianFinish(f)).some(row => row.text === 'Great. Thanks for the pendant.'));
  }
  assert.equal(f.player.getInventory().getAmount(pendant), 0, 'no second while one is worn');
  f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(-1, 0));
  f.player.getBank(0).add(new core.Item(pendant, 1), false);
  await f.talk(); await ikovGuardianChoose(f, 'Can I have another pendant?');
  assert.ok((await ikovGuardianFinish(f)).some(row => row.text === "I'm sure you've got one stored somewhere."));
  assert.equal(f.player.getInventory().getAmount(pendant), 0);
  assert.equal(f.npc.getCombat().getTarget(), null);
});

test('Ikov Guardian after the quest attacks a player who sided with Lucien', async t => {
  const f = ikovGuardianFixture(t, { side: 2 });
  f.quest.setStage(f.player, 80);
  assert.equal(await f.talk(), 'Thou is a foul agent of Lucien! Such an agent must die!');
  await ikovGuardianFinish(f);
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
});

// Wiki transcript: warned "without the required skills or recommended combat level" (45).
test('Ikov start warning names the skills, the combat level or both, and is absent when neither is low', async t => {
  const start = 'Before starting this quest, be aware that ';
  const skillText = 'one or more of your skill levels are lower than what is required to fully complete it.';
  for (const [skills, combat, expected] of [
    [1, 3, start + skillText + ' Your combat level is also lower than the recommended level of 45.'],
    [1, 45, start + skillText],
    [50, 44, start + 'your combat level is lower than the recommended level of 45.'],
    [50, 45, undefined],
  ]) {
    const f = wineldaFixture(t, { stage: 0, npc: { id: 13645, talkId: 13609, at: [2574, 3322], stand: [2574, 3321], name: 'Lucien' } });
    const manager = f.player.getSkillManager();
    for (const skill of [core.Skill.THIEVING, core.Skill.RANGED]) manager.setMaxLevel(skill, skills);
    t.mock.method(manager, 'getCombatLevel', () => combat);
    await f.talk();
    for (let turn = 0; turn < 8 && !MultiChatboxPrompt.getPending(f.player); turn++) await nextLine(f);
    await choose(f, 1);
    const seen = [];
    for (let turn = 0; turn < 8 && !MultiChatboxPrompt.getPending(f.player); turn++) { seen.push(f.text()); await nextLine(f); }
    assert.equal(seen.find(text => text?.startsWith(start)), expected);
  }
});

async function ikovGuardianAcceptHelp(f) {
  await f.talk();
  for (const choice of ['I seek the Staff of Armadyl.', 'Lucien will give me a grand reward for it!',
    "You're right, it's time for my yearly bath.", "Ok! I'll help!"]) await ikovGuardianChoose(f, choice);
  assert.equal(f.text(), "Ok! I'll help!", 'real selected branch is still before its handover');
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 0);
}

test('Ikov Guardian removed before native handover cannot grant a pendant or touch another actor', async t => {
  const f = ikovGuardianFixture(t), other = ikovGuardianFixture(t);
  const before = ikovGuardianItems(f.player), otherItems = ikovGuardianItems(other.player);
  await ikovGuardianAcceptHelp(f);
  const otherIndex = other.npc.getIndex(), otherPose = other.npc.getLocation().clone();
  PM.removeNpc(f.npc); // Explicit unavailable-actor lifecycle, not a fabricated dialogue event.
  assert.notEqual(core.World.getNpcs().get(f.npc.getIndex()), f.npc);
  await ikovGuardianFinish(f);
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(core.World.getNpcs().get(otherIndex), other.npc);
  assert.equal(other.npc.getLocation().equals(otherPose), true);
  assert.deepEqual(ikovGuardianItems(other.player), otherItems);
});

test('Ikov Guardian no longer beside the speaker cannot complete a deferred pendant handover', async t => {
  const f = ikovGuardianFixture(t), before = ikovGuardianItems(f.player);
  await ikovGuardianAcceptHelp(f);
  f.npc.setLocation(f.npc.getLocation().transform(0, 3)); // Supplied counterfactual context invalidation.
  await ikovGuardianFinish(f);
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(f.quest.getStage(f.player), 70);
});

test('Ikov Guardian stale Continue after a real bank replacement cannot grant or close the replacement', async t => {
  const f = ikovGuardianFixture(t), before = ikovGuardianItems(f.player);
  await ikovGuardianAcceptHelp(f);
  const previousGroup = f.player.getPacketSender().getChatboxGroupId();
  assert.ok(previousGroup >= 0);
  f.player.getBank(0).open(); // Real replacement UI producer; not a replacement dialogue/handover mock.
  const replacement = f.player.getInterfaceId();
  assert.ok(replacement >= 0, 'the bank actually replaced the conversation');
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (previousGroup << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets(); f.tick();
  assert.equal(f.player.getInterfaceId(), replacement);
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT), 0);
});

function ikovStaffFixture(t, options = {}) {
  const { GroundItemRespawnTask } = require('../dist/game/task/impl/GroundItemRespawnTask');
  let f, stock;
  const prior = new Set(core.World.getItems()), ownedPositions = new Set(), respawns = [], submittedAt = new Map();
  // Registered before any actor/map/loader setup: cleanup only exact created
  // Location identities and their actual respawn tasks, never the global task key.
  t.after(() => {
    const errors = [], clean = fn => { try { fn(); } catch (error) { errors.push(error); } };
    for (const task of respawns) clean(() => { if (task.isRunning()) task.stop(); });
    const owns = item => ownedPositions.has(item.getPosition())
      || (f && !prior.has(item) && item.getOwner() === f.player.getUsername());
    const foreign = core.World.getItems().filter(item => !owns(item));
    for (const item of [...core.World.getItems()]) {
      if (!owns(item)) continue;
      clean(() => core.ItemOnGroundManager.deregister(item));
      clean(() => {
        const at = core.World.getItems().indexOf(item);
        if (at >= 0) core.World.getItems().splice(at, 1);
      });
    }
    clean(() => assert.ok(respawns.every(task => !task.isRunning()), 'exact owned respawn tasks stopped'));
    clean(() => assert.ok(core.World.getItems().every(item => !ownedPositions.has(item.getPosition()))));
    clean(() => assert.ok(foreign.every(item => core.World.getItems().includes(item)), 'cleanup preserves every foreign item identity'));
    if (errors.length) throw new AggregateError(errors, 'staff fixture exact item/task cleanup failed');
  });
  const submit = core.TaskManager.submit;
  t.mock.method(core.TaskManager, 'submit', function(task) {
    if (task instanceof GroundItemRespawnTask && ownedPositions.has(task.item.getPosition()) && !respawns.includes(task)) {
      respawns.push(task); submittedAt.set(task, core.World.getProcessCycle());
    }
    return Reflect.apply(submit, this, [task]);
  });
  f = ikovGuardianFixture(t, { ...options, world: true });
  f.player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false); f.player.setHitpoints(99);
  f.npc.__skipDefaultRespawn = true; // Owned NPC fixture, not the production stock lifecycle.
  f.tick = () => { core.World.process(); f.connection.processTurnPackets(); };
  for (let turn = 0; turn < 4; turn++) f.tick();
  assert.equal(f.player.getArea()?.constructor.name, 'TempleOfIkovIceChests');
  const rows = require('../data/definitions/ground-items.json').filter(row => row.id === core.ItemIdentifiers.STAFF_OF_ARMADYL
    && row.location.x === 2638 && row.location.y === 9906 && row.location.z === 0);
  assert.equal(rows.length, 1, 'one regenerated canonical stock definition, no alias-created second staff');
  const row = rows[0]; assert.equal(row.amt, 1); assert.equal(row.respawn, 100); assert.equal(row.members, true);
  const tile = new core.Location(row.location.x, row.location.y, row.location.z);
  const isTarget = item => item.getItem().getId() === row.id && item.getPosition().equals(tile);
  assert.equal(core.World.getItems().some(isTarget), false, 'no supplied stock may overlap a live target stack');
  if (options.productionStock === true) {
    const { GroundItemSpawnDefinitionLoader } = require('../dist/game/definition/loader/impl/GroundItemSpawnDefinitionLoader');
    const { isMembersWorld } = require('../dist/game/definition/WorldDefinition');
    const { MAX_STACK_AMOUNT } = require('../dist/game/model/container/StackType');
    assert.equal(isMembersWorld(), true, 'actual member-world loader precondition; no converter-only or forced membership proof');
    assert.equal(core.CacheDefinitions.hasItem(row.id), true);
    const baseline = core.World.getItems().map(item => ({ item, fields:{...item}, value:item.getItem(),
      amount:item.getItem().getAmount(), id:item.getItem().getId(), meta:JSON.stringify(item.getItem().getMeta()) }));
    // Same read-only merge precondition as the maintained natural-lever case:
    // refuse setup before a loader registration could mutate a baseline stack.
    const mayMerge = (incoming, existing) => {
      if (!incoming.getItem().getDefinition().isStackable() || existing.isPendingRemoval() || existing === incoming
        || !core.Location.isSameTile(existing.getPosition(), incoming.getPosition())
        || existing.getPrivateArea() !== incoming.getPrivateArea()
        || existing.getDespawnDelay() !== incoming.getDespawnDelay() || !existing.hasSameOperationPolicy(incoming)
        || existing.getOwner() !== incoming.getOwner() || existing.getItem().getId() !== incoming.getItem().getId()
        || JSON.stringify(existing.getItem().getMeta() ?? null) !== JSON.stringify(incoming.getItem().getMeta() ?? null)) return false;
      const recurring = existing.isStaticSpawn() && existing.respawns(), nextRecurring = incoming.isStaticSpawn() && incoming.respawns();
      if ((recurring || nextRecurring) && (!recurring || !nextRecurring
        || existing.getRespawnTimer() !== incoming.getRespawnTimer() || existing.getState() !== incoming.getState()
        || existing.getgoesGlobal() !== incoming.getgoesGlobal() || existing.isAgingPaused() !== incoming.isAgingPaused()
        || existing.getRespawnAmount() + incoming.getRespawnAmount() > MAX_STACK_AMOUNT)) return false;
      return existing.getItem().getAmount() + incoming.getItem().getAmount() <= MAX_STACK_AMOUNT;
    };
    const register = core.ItemOnGroundManager.register; let loading = false;
    t.mock.method(core.ItemOnGroundManager, 'register', function(item) {
      if (loading) {
        assert.equal(baseline.some(saved => core.World.getItems().includes(saved.item) && mayMerge(item, saved.item)), false,
          'full loader cannot merge into any pre-existing stack');
        ownedPositions.add(item.getPosition()); // Capture before a possibly throwing real register.
      }
      return Reflect.apply(register, this, [item]);
    });
    let loaded;
    try { loading = true; loaded = new GroundItemSpawnDefinitionLoader().load(); } finally { loading = false; }
    for (const saved of baseline) {
      assert.ok(core.World.getItems().includes(saved.item)); assert.equal(saved.item.getItem(), saved.value);
      assert.equal(saved.value.getId(), saved.id); assert.equal(saved.value.getAmount(), saved.amount);
      assert.equal(JSON.stringify(saved.value.getMeta()), saved.meta); assert.deepEqual({...saved.item}, saved.fields);
    }
    assert.equal(loaded, true, 'actual full core+contributed loader succeeded');
    const matches = core.World.getItems().filter(isTarget); assert.equal(matches.length, 1);
    stock = matches[0]; assert.ok(ownedPositions.has(stock.getPosition()), 'target came through actual loader registration');
    f.loadedThroughProduction = true;
  } else {
    stock = new core.ItemOnGround(core.GroundItemState.SEEN_BY_EVERYONE, null, tile, new core.Item(row.id, row.amt),
      false, row.respawn, null, true);
    ownedPositions.add(stock.getPosition()); core.ItemOnGroundManager.register(stock);
    f.loadedThroughProduction = false; // Existing bounded handler fixtures still supply their stack.
  }
  f.stock = stock; f.stockRespawns = respawns; f.stockRespawnSubmittedAt = submittedAt;
  assert.ok(core.World.getItems().includes(stock)); assert.equal(stock.isStaticSpawn(), true);
  assert.equal(stock.getRespawnTimer(), 100); assert.equal(stock.getRespawnAmount(), 1);
  assert.equal(stock.getOwner() == null, true); assert.equal(stock.getPrivateArea(), null);
  assert.equal(stock.getState(), core.GroundItemState.SEEN_BY_EVERYONE);
  f.takes = [];
  const pickup = PM.emitGroundItemPickup;
  t.mock.method(PM, 'emitGroundItemPickup', function(event) {
    const result = Reflect.apply(pickup, this, [event]);
    if (event.player === f.player) f.takes.push({ item: event.groundItem, handled: result });
    return result;
  });
  f.take = async (target = stock) => {
    f.player.closeInterruptibleInterfaces(); const before = f.takes.length;
    await f.connection.dispatch([{ type: 'ground_item_action', itemId: row.id, x: tile.getX(), y: tile.getY(),
      option: 'Take', stackId: target.getId() }]);
    f.connection.processTurnPackets();
    for (let turn = 0; turn < 32 && f.takes.length === before; turn++) f.tick();
    assert.equal(f.takes.length, before + 1, 'one decoded ordinary Take reaches the actual stock producer');
    assert.equal(f.takes.at(-1).item, target);
  };
  return f;
}

async function ikovKillChallengedGuardian(t, f) {
  const deaths = [], emit = PM.emitNpcDeath;
  t.mock.method(PM, 'emitNpcDeath', function(event) { deaths.push(event); return Reflect.apply(emit, this, [event]); });
  const hp = f.npc.getHitpoints(); assert.ok(hp > 0);
  const hit = new core.PendingHit(f.player, f.npc, core.CombatFactory.getMethod(f.player),
    { statusDamage: true, damage: hp, handleAfterHitEffects: false }); // Controlled native lethal hit, not a naturally won fight.
  core.CombatFactory.addPendingHit(hit);
  for (let turn = 0; turn < 24 && !deaths.some(event => event.npc === f.npc); turn++) f.tick();
  assert.ok(deaths.some(event => event.npc === f.npc && event.killer === f.player), 'actual queue/death task/killer, no synthetic death event');
  return deaths;
}

test('Ikov staff ordinary Take challenges a real Guardian before any physical staff or stage credit', async t => {
  const f = ikovStaffFixture(t), before = ikovGuardianItems(f.player);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true, 'native actor must genuinely fight back; no stats seeded');
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.stock.getItem().getAmount(), 1); assert.equal(f.stock.isPendingRemoval(), false);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 0);
});

test('Ikov actual challenged Guardian native death permits a later real staff Take, not death or dialogue credit alone', async t => {
  const f = ikovStaffFixture(t);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  await ikovKillChallengedGuardian(t, f);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  assert.equal(f.quest.getStage(f.player), 60, 'real death alone does not move the quest');
  const beforeTake = ikovGuardianItems(f.player), points = f.player.getAttribute('quest.points') ?? 0;
  await f.take();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  // Quest Helper keeps the Lucien side at 60 with the staff (no live recording of this branch).
  assert.equal(f.quest.getStage(f.player), 60); assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 2);
  const expected = structuredClone(beforeTake), slot = expected[0].findIndex(item => item === null);
  assert.ok(slot >= 0);
  const actualStaff = ikovGuardianItems(f.player)[0][slot];
  assert.equal(actualStaff.id, core.ItemIdentifiers.STAFF_OF_ARMADYL); assert.equal(actualStaff.amount, 1);
  expected[0][slot] = actualStaff;
  assert.deepEqual(ikovGuardianItems(f.player), expected, 'only the physically taken staff changed either container');
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  assert.equal(f.stock.isPendingRemoval(), true, 'ordinary stock was physically transferred; respawn0 is not claimed repaired');
});

test('Ikov staff stock refuses help-side, completed and already-banked owners without changing the real stock', async t => {
  const f = ikovStaffFixture(t), bank = f.player.getBank(0), before = ikovGuardianItems(f.player);
  f.player.setAttribute('quest.temple_of_ikov.side', 1);
  await f.take();
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.npc.getCombat().getTarget(), null);
  f.player.setAttribute('quest.temple_of_ikov.side', 0);
  bank.adds(core.ItemIdentifiers.STAFF_OF_ARMADYL, 1);
  await f.take();
  assert.equal(bank.getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.npc.getCombat().getTarget(), null);
  bank.deleteNumber(core.ItemIdentifiers.STAFF_OF_ARMADYL, 1); f.quest.setStage(f.player, 80);
  await f.take();
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.npc.getCombat().getTarget(), null);
  assert.equal(f.stock.getItem().getAmount(), 1); assert.equal(f.stock.isPendingRemoval(), false);
});

test('Ikov staff native Telekinetic Grab is refused before runes, stock or quest progress change', async t => {
  const f = ikovStaffFixture(t), spell = core.CacheDefinitions.getSpellByName('Telekinetic Grab');
  assert.ok(spell); assert.equal(core.CacheDefinitions.getSpellName(spell.widgetId, spell.itemId), 'Telekinetic Grab');
  f.player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 33, false);
  f.player.getInventory().adds(core.ItemIdentifiers.LAW_RUNE, 1);
  f.player.getInventory().adds(core.ItemIdentifiers.AIR_RUNE, 1);
  const before = ikovGuardianItems(f.player);
  const permissions = [], emit = PM.emitCustomEvent;
  t.mock.method(PM, 'emitCustomEvent', function(name, event) {
    const result = Reflect.apply(emit, this, [name, event]);
    if (name === 'magic:can-telekinetic-grab' && event.player === f.player)
      permissions.push({ item: event.groundItem, allow: event.allow });
    return result;
  });
  await f.connection.dispatch([{ type: 'spell_on_ground', groundItemId: core.ItemIdentifiers.STAFF_OF_ARMADYL,
    x: 2638, y: 9906, spellWidget: spell.widgetId, spellChild: spell.widgetId & 0xffff, spellItemId: spell.itemId }]);
  f.connection.processTurnPackets();
  for (let turn = 0; turn < 8; turn++) f.tick();
  assert.equal(permissions.length, 1, 'valid native spell reaches the actual pre-cast permission producer');
  assert.equal(permissions[0].item, f.stock); assert.equal(permissions[0].allow, false);
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.stock.getItem().getAmount(), 1); assert.equal(f.stock.isPendingRemoval(), false);
  assert.equal(f.quest.getStage(f.player), 60); assert.equal(f.npc.getCombat().getTarget(), null);
});

test('Ikov full bag before challenge and a legacy stage70 without staff cannot bypass actual Guardian permission', async t => {
  const f = ikovStaffFixture(t);
  for (let slot = 0; slot < 28 && !f.player.getInventory().isFull(); slot++)
    f.player.getInventory().adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  assert.equal(f.player.getInventory().isFull(), true);
  const before = ikovGuardianItems(f.player);
  await f.take();
  assert.deepEqual(ikovGuardianItems(f.player), before);
  assert.equal(f.npc.getCombat().getTarget(), null);
  assert.equal(f.stock.isPendingRemoval(), false);
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  f.quest.setStage(f.player, 70); // Explicit legacy checkpoint, not earned Guardian credit.
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  assert.equal(f.stock.isPendingRemoval(), false);
});

test('Ikov full bag after real Guardian death retains permission for an ordinary item-safe retry', async t => {
  const f = ikovStaffFixture(t);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  await ikovKillChallengedGuardian(t, f);
  for (let slot = 0; slot < 28 && !f.player.getInventory().isFull(); slot++)
    f.player.getInventory().adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  assert.equal(f.player.getInventory().isFull(), true);
  const before = ikovGuardianItems(f.player);
  await f.take();
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.stock.isPendingRemoval(), false);
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  await f.take();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  assert.equal(f.quest.getStage(f.player), 60);
});

test('Ikov another actor cannot inherit Guardian death permission or have their fight retargeted by the owner pickup', async t => {
  const f = ikovStaffFixture(t);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  await ikovKillChallengedGuardian(t, f);
  const other = ikovGuardianFixture(t, { world: true });
  other.player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  other.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false); other.player.setHitpoints(99);
  for (let turn = 0; turn < 4; turn++) f.tick();
  const before = ikovGuardianItems(other.player), observed = [], pickup = PM.emitGroundItemPickup;
  t.mock.method(PM, 'emitGroundItemPickup', function(event) {
    const result = Reflect.apply(pickup, this, [event]);
    if (event.player === other.player) observed.push(event.groundItem);
    return result;
  });
  await other.connection.dispatch([{ type: 'ground_item_action', itemId: core.ItemIdentifiers.STAFF_OF_ARMADYL,
    x: 2638, y: 9906, option: 'Take', stackId: f.stock.getId() }]);
  other.connection.processTurnPackets();
  for (let turn = 0; turn < 32 && observed.length === 0; turn++) f.tick();
  assert.deepEqual(observed, [f.stock], 'the second actor actually reaches that same stack');
  for (let turn = 0; turn < 16 && other.npc.getCombat().getTarget() !== other.player; turn++) f.tick();
  assert.equal(other.npc.getCombat().getTarget() === other.player, true);
  assert.deepEqual(ikovGuardianItems(other.player), before); assert.equal(other.quest.getStage(other.player), 60);
  assert.equal(f.stock.isPendingRemoval(), false);
  await f.take();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  assert.equal(other.npc.getCombat().getTarget() === other.player, true, 'owner pickup does not retarget a bystander fight');
  assert.deepEqual(ikovGuardianItems(other.player), before);
});

test('Ikov real teleport serial invalidates an earned Guardian permission instead of turning legacy stage into credit', async t => {
  const f = ikovStaffFixture(t);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget() === f.player, true);
  await ikovKillChallengedGuardian(t, f);
  const before = ikovGuardianItems(f.player), at = f.player.getLocation().clone(), serial = f.player.getTeleportSerial();
  f.player.moveTo(at); // Explicit lifecycle counterfactual at the SAME tile, never a route rescue/green relocation.
  assert.notEqual(f.player.getTeleportSerial(), serial);
  for (let turn = 0; turn < 4; turn++) f.tick();
  await f.take();
  assert.deepEqual(ikovGuardianItems(f.player), before); assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.stock.isPendingRemoval(), false, 'stale permission cannot redeem a new stock transfer');
});

test('Ikov shared Guardian fighting another World actor refuses an ordinary staff Take without retargeting or credit', async t => {
  const f = ikovStaffFixture(t, { shared: true });
  const other = ikovGuardianFixture(t, { world: true });
  other.player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  other.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  other.player.setHitpoints(99);
  assert.equal(f.npc.getOwner() == null, true, 'this is the shared Guardian, not two owner-only fights');
  assert.equal(core.World.getPlayers().get(other.player.getIndex()), other.player);
  assert.equal(f.npc.getPrivateArea(), other.player.getPrivateArea());
  assert.equal(f.npc.getLocation().getZ(), other.player.getLocation().getZ());
  f.npc.getCombat().attack(other.player); // Supplied foreign fight through the actual native combat producer.
  assert.equal(f.npc.getCombat().getTarget(), other.player, 'native engine must actually accept the foreign target');
  const ownerBefore = ikovGuardianItems(f.player), otherBefore = ikovGuardianItems(other.player);
  const stage = f.quest.getStage(f.player), side = f.player.getAttribute('quest.temple_of_ikov.side');
  await f.take(); // Existing real decoded Take helper asserts the same stack was actually reached.
  assert.equal(f.npc.getCombat().getTarget(), other.player, 'pickup cannot steal the shared Guardian fight');
  assert.deepEqual(ikovGuardianItems(f.player), ownerBefore);
  assert.deepEqual(ikovGuardianItems(other.player), otherBefore);
  assert.equal(f.quest.getStage(f.player), stage);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), side);
  assert.equal(other.quest.getStage(other.player), 60);
  assert.equal(f.stock.getItem().getAmount(), 1);
  assert.equal(f.stock.isPendingRemoval(), false);
  assert.ok(core.World.getItems().includes(f.stock));
  assert.equal(other.npc.getCombat().getTarget(), null, 'the separate owned bystander Guardian stays idle');
});

test('Ikov production member staff loader restores one shared stock at its actual 100-tick deadline without duplicate credit', async t => {
  const f = ikovStaffFixture(t, { productionStock: true });
  assert.equal(f.loadedThroughProduction, true);
  await f.take();
  for (let turn = 0; turn < 16 && f.npc.getCombat().getTarget() !== f.player; turn++) f.tick();
  assert.equal(f.npc.getCombat().getTarget(), f.player);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  await ikovKillChallengedGuardian(t, f); // Controlled actual native queued death, not a naturally won fight.
  await f.take();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'), 2);
  for (let turn = 0; turn < 4 && f.stockRespawns.length === 0; turn++) f.tick();
  assert.equal(f.stockRespawns.length, 1, 'ordinary ground processing scheduled exactly the original stock task');
  const task = f.stockRespawns[0], birth = f.stockRespawnSubmittedAt.get(task);
  assert.equal(task.item, f.stock); assert.equal(task.getDelay(), 100);
  assert.equal(task.getRemainingTicks(), 100); assert.equal(task.isRunning(), true);
  const activeStock = () => core.World.getItems().filter(item => item.getItem().getId() === core.ItemIdentifiers.STAFF_OF_ARMADYL
    && item.getPosition().equals(f.stock.getPosition()) && !item.isPendingRemoval());
  const items = ikovGuardianItems(f.player), points = f.player.getAttribute('quest.points') ?? 0;
  for (let elapsed = 1; elapsed < 100; elapsed++) {
    f.tick();
    assert.equal(core.World.getProcessCycle() - birth, elapsed);
    assert.equal(task.getRemainingTicks(), 100 - elapsed);
    assert.equal(activeStock().length, 0, 'no stock before the real task deadline');
    assert.deepEqual(ikovGuardianItems(f.player), items);
  }
  f.tick();
  assert.equal(core.World.getProcessCycle() - birth, 100); assert.equal(task.isRunning(), false);
  const restored = activeStock(); assert.equal(restored.length, 1);
  assert.notEqual(restored[0], f.stock); assert.equal(restored[0].getPosition(), f.stock.getPosition());
  assert.equal(restored[0].getItem().getAmount(), 1); assert.equal(restored[0].getRespawnTimer(), 100);
  assert.equal(restored[0].getOwner() == null, true); assert.equal(restored[0].getPrivateArea(), null);
  assert.equal(restored[0].getState(), core.GroundItemState.SEEN_BY_EVERYONE);
  await f.take(restored[0]); // A fresh real stack operation still cannot duplicate this actor's staff.
  assert.deepEqual(ikovGuardianItems(f.player), items); assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  assert.equal(activeStock().length, 1); assert.equal(restored[0].isPendingRemoval(), false);
});

async function ikovAcquireStaffForEnding(t) {
  const f = ikovStaffFixture(t);
  await f.take();
  for (let n = 0; n < 16 && f.npc.getCombat().getTarget() !== f.player; n++) f.tick();
  assert.equal(f.npc.getCombat().getTarget(), f.player);
  await ikovKillChallengedGuardian(t, f);
  await f.take();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1);
  assert.equal(f.quest.getStage(f.player), 60);
  return f;
}

// Lucien is the world NPC ikov_lucien2 (13644) at his house; each player sees the form ikov_lucien_vis gives
// (the user's rev 243 capture TempleOfIkov ticks 3141-3173). Supplied house checkpoint, not natural travel.
async function ikovApproachProducedLucien(t, f) {
  f.player.setAttribute('temple-of-ikov:stage-layout', 2);
  PM.emitPlayerLogin({ player:f.player, username:f.player.getUsername(), isNewAccount:false,
    profile:core.GameConstants.WORLD_PROFILE });
  const house = PM.spawnNpc({ id:13644, x:3122, y:3484, z:0 });
  assert.ok(house); t.after(() => { if (house.isRegistered()) PM.removeNpc(house); });
  for (let n = 0; n < 2; n++) f.tick();
  house.getMovementQueue?.().reset?.();
  const at = house.getLocation();
  core.RegionManager.loadMapFiles(at.getX(), at.getY());
  const approach = [[0,-1],[1,0],[0,1],[-1,0]].map(([x,y]) => at.transform(x,y))
    .find(location => core.RegionManager.canMovestart(location, at, 1, 1, null));
  assert.ok(approach, 'actual map has a reachable adjacent stand');
  f.player.moveTo(approach);
  for (let n = 0; n < 2; n++) f.tick();
  assert.ok(f.player.getLocalNpcs().includes(house));
  f.house = house;
  f.houseTalk = async () => {
    f.player.closeInterruptibleInterfaces();
    const clickType = house.getCurrentDefinition(f.player).getActions().findIndex(action => action?.toLowerCase() === 'talk-to') + 1;
    assert.ok(clickType > 0); const before = f.operations.length;
    await f.connection.dispatch([{ type:'npc_option', index:house.getIndex(), clickType }]);
    f.connection.processTurnPackets();
    for (let n = 0; n < 4 && f.operations.length === before; n++) f.tick();
    assert.equal(f.operations.length, before + 1);
    assert.equal(f.operations.at(-1).npc, house); assert.equal(f.operations.at(-1).result, true);
    return f.text();
  };
  return house;
}

async function ikovAcceptStaffHandIn(f) {
  assert.equal(await f.houseTalk(), 'Have you got the Staff of Armadyl yet?');
  await ikovGuardianChoose(f, 'Yes! Here it is.');
  assert.equal(f.text(), 'Yes! Here it is.');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 1,
    'keep the existing atomic terminal hand-in boundary, no early irreversible delivery');
  assert.equal(f.quest.isComplete(f.player), false);
}

test('Ikov actually acquired staff completes the produced Lucien hand-in once through ordinary Talk and Continue', async t => {
  const f = await ikovAcquireStaffForEnding(t);
  await ikovApproachProducedLucien(t, f);
  const points = f.player.getAttribute('quest.points') ?? 0;
  const boots = f.player.getInventory().getAmount(core.ItemIdentifiers.BOOTS_OF_LIGHTNESS);
  const coins = f.player.getInventory().getAmount(core.ItemIdentifiers.COINS);
  const skill = f.player.getSkillManager(), rewards = [], add = skill.addExperiences;
  const ranged = skill.getExperience(core.Skill.RANGED), fletching = skill.getExperience(core.Skill.FLETCHING);
  t.mock.method(skill, 'addExperiences', function(id, amount) {
    rewards.push([id,amount]); return Reflect.apply(add, this, [id,amount]);
  });
  await ikovAcceptStaffHandIn(f);
  const oldGroup = f.player.getPacketSender().getChatboxGroupId();
  const handIn = await ikovGuardianFinish(f);
  assert.equal(handIn.find(row => row.text === 'You give Lucien the Staff of Armadyl.')?.kind, 'ItemStatementDialogue', 'an item box (Wiki transcript)');
  assert.equal(f.quest.isComplete(f.player), true);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL), 0);
  assert.equal(f.player.getAttribute('quest.points'), points + 1);
  assert.deepEqual(rewards, [[core.Skill.RANGED,10500],[core.Skill.FLETCHING,8000]]);
  assert.ok(skill.getExperience(core.Skill.RANGED) > ranged);
  assert.ok(skill.getExperience(core.Skill.FLETCHING) > fletching);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.BOOTS_OF_LIGHTNESS), boots);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), coins);
  const xp = skill.getSkills().getExperiences().slice();
  await f.connection.dispatch([{ type:'dialogue_continue', widgetId:(oldGroup << 16) | 5, childIndex:-1 }]);
  f.connection.processTurnPackets(); f.tick();
  assert.deepEqual(skill.getSkills().getExperiences(), xp); assert.equal(f.player.getAttribute('quest.points'), points + 1);
  assert.equal(rewards.length, 2, 'a stale ordinary Continue cannot award the quest twice');
});

test('Ikov removed originating Lucien cannot consume staff or complete through the still-open ordinary continuation', async t => {
  const f = await ikovAcquireStaffForEnding(t), other = ikovGuardianFixture(t, { world:true });
  await ikovApproachProducedLucien(t, f); await ikovAcceptStaffHandIn(f);
  const items = ikovGuardianItems(f.player), foreign = ikovGuardianItems(other.player);
  const points = f.player.getAttribute('quest.points') ?? 0, xp = f.player.getSkillManager().getSkills().getExperiences().slice();
  const attempts = [], emit = PM.emitCustomEvent;
  t.mock.method(PM, 'emitCustomEvent', function(name, event) {
    const result = Reflect.apply(emit, this, [name,event]);
    if (name === 'npc-dialogue:action' && event.player === f.player && event.stepId === 'f8loKo')
      attempts.push({ npc:event.npc, end:event.end });
    return result;
  });
  PM.removeNpc(f.house); // Supplied disappearing-NPC counterfactual, not an observed item-loss route.
  assert.equal(f.house.isRegistered(), false);
  assert.ok(f.player.getDialogueManager().getCurrent(), 'the original conversation is still present before native Continue');
  await ikovGuardianFinish(f);
  assert.equal(attempts.length, 1, 'real playback reaches the actual guarded terminal action');
  assert.equal(f.quest.isComplete(f.player), false, 'removed originating Lucien cannot complete the quest');
  assert.equal(attempts[0].npc === f.house, true, 'terminal event retains its actual originating NPC');
  assert.equal(attempts[0].end, true);
  assert.deepEqual(ikovGuardianItems(f.player), items); assert.equal(f.quest.getStage(f.player), 60);
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  assert.deepEqual(f.player.getSkillManager().getSkills().getExperiences(), xp);
  assert.deepEqual(ikovGuardianItems(other.player), foreign); assert.equal(other.quest.getStage(other.player), 60);
  assert.equal(core.World.getNpcs().get(other.npc.getIndex()), other.npc);
});

test('Ikov a real bank replacement keeps its UI and staff when the old hand-in Continue arrives', async t => {
  const f = await ikovAcquireStaffForEnding(t);
  await ikovApproachProducedLucien(t, f); await ikovAcceptStaffHandIn(f);
  const oldGroup = f.player.getPacketSender().getChatboxGroupId(), items = ikovGuardianItems(f.player);
  const points = f.player.getAttribute('quest.points') ?? 0, xp = f.player.getSkillManager().getSkills().getExperiences().slice();
  f.player.getBank(0).open();
  const replacement = f.player.getInterfaceId(); assert.ok(replacement >= 0);
  await f.connection.dispatch([{ type:'dialogue_continue', widgetId:(oldGroup << 16) | 5, childIndex:-1 }]);
  f.connection.processTurnPackets(); f.tick();
  assert.equal(f.player.getInterfaceId(), replacement); assert.deepEqual(ikovGuardianItems(f.player), items);
  assert.equal(f.quest.getStage(f.player), 60); assert.equal(f.quest.isComplete(f.player), false);
  assert.equal(f.player.getAttribute('quest.points') ?? 0, points);
  assert.deepEqual(f.player.getSkillManager().getSkills().getExperiences(), xp);
});

// Wiki transcript (not recorded): a player who lost the Pendant of Lucien gets another from the inn Lucien, in an
// item box, on the floor if the bag is full; one wearing it is only reminded of the mission.
test('Ikov the inn Lucien replaces a lost Pendant of Lucien but not a worn one', async t => {
  const spec = { id: 13645, talkId: 13609, at: [2574, 3322], stand: [2574, 3321], name: 'Lucien' };
  const f = wineldaFixture(t, { stage: 10, npc: spec });
  const pendant = core.ItemIdentifiers.PENDANT_OF_LUCIEN;
  assert.match(await f.talk(), /^I told you not to meet me here again!/);
  const lost = await wineldaFinish(f);
  assert.ok(lost.includes("I've lost the pendant you gave me."), JSON.stringify(lost));
  assert.ok(lost.includes('Lucien has given you another pendant!'));
  assert.equal(f.player.getInventory().getAmount(pendant), 1);
  f.player.getInventory().deleteNumber(pendant, 1);
  f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(pendant, 1));
  await f.talk();
  const worn = await wineldaFinish(f);
  assert.ok(worn.includes('Sorry! Can you remind me of my mission?'), JSON.stringify(worn));
  assert.equal(f.player.getInventory().getAmount(pendant), 0, 'no second pendant');
});

// Wiki transcript (not recorded): with a full inventory Lucien asks for room and the quest does not start.
test('Ikov the inn Lucien will not start the quest into a full inventory', async t => {
  const f = wineldaFixture(t, { stage: 0, npc: { id: 13645, talkId: 13609, at: [2574, 3322], stand: [2574, 3321], name: 'Lucien' } });
  while (!f.player.getInventory().isFull()) f.player.getInventory().adds(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  assert.equal(await f.talk(), 'I seek a hero to go on an important mission!');
  const lines = await wineldaFinish(f);
  assert.ok(lines.some(text => /free up some inventory space/.test(text ?? '')), JSON.stringify(lines));
  assert.equal(f.quest.getStage(f.player), 0);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.PENDANT_OF_LUCIEN), 0);
});

// The user's rev 243 capture TempleOfIkov ticks 3139-3146: at ikov 70 the house Lucien shows as 13607 (Talk-to, Attack),
// sends his base head 13644 and answers Talk-to with "Yes?" and the short reminder.
test('Ikov the house Lucien answers a Guardians helper with the captured reminder under his base chathead', async t => {
  const f = ikovGuardianFixture(t, { world:true });
  f.tick = () => { core.World.process(); f.connection.processTurnPackets(); };
  f.quest.setStage(f.player, 70); f.player.setAttribute('quest.temple_of_ikov.side', 1);
  const house = await ikovApproachProducedLucien(t, f);
  assert.equal(f.player.getPacketSender().getVarbit(10753), 2);
  assert.equal(house.getCurrentDefinition(f.player).getId(), 13607);
  assert.ok(house.getCurrentDefinition(f.player).getActions().includes('Attack'));
  const heads = [], sender = f.player.getPacketSender(), head = sender.sendNpcHeadOnInterface;
  t.mock.method(sender, 'sendNpcHeadOnInterface', function(...args) { heads.push(args[0]); return Reflect.apply(head, this, args); });
  assert.equal(await f.houseTalk(), 'Yes?');
  const lines = ['Yes?'];
  for (let n = 0; n < 6 && f.player.getDialogueManager().getCurrent(); n++) { await nextLine(f); const text = f.text(); if (text) lines.push(text); }
  assert.deepEqual(lines, ['Yes?', 'Sorry! Can you remind me of my mission?', 'My patience grows thin hero!',
    "I need the Staff of Armadyl. It's in the Temple of Ikov, near Hemenster."]);
  assert.deepEqual([...new Set(heads)], [13644]);
  assert.equal(f.quest.getStage(f.player), 70);
});

// Wiki (Pendant of Lucien): once Lucien has moved to his house he replaces the pendant for a player still on his
// errand; from stage 20 the inn Lucien is hidden and the door of fear needs it worn. The transcript's lost-pendant
// branch (recorded only at the inn) plays at the house; one who still owns a pendant gets no second.
test('Ikov the house Lucien replaces a lost Pendant of Lucien before the Guardians are met', async t => {
  const f = ikovGuardianFixture(t, { world:true });
  f.tick = () => { core.World.process(); f.connection.processTurnPackets(); };
  f.quest.setStage(f.player, 40);
  const pendant = core.ItemIdentifiers.PENDANT_OF_LUCIEN;
  for (const container of [f.player.getInventory(), f.player.getEquipment()])
    for (let slot = 0; slot < container.capacity(); slot++) if (container.get(slot)?.getId() === pendant) container.setItem(slot, new core.Item(-1, 0));
  f.player.getInventory().refreshItems?.();
  const house = await ikovApproachProducedLucien(t, f);
  assert.equal(house.getCurrentDefinition(f.player).getId(), 13608);
  const lines = [await f.houseTalk()];
  for (let n = 0; n < 6 && f.player.getDialogueManager().getCurrent(); n++) { await nextLine(f); const text = f.text(); if (text) lines.push(text); }
  assert.deepEqual(lines.slice(0, 3), ["I've lost the pendant you gave me.", 'Imbecile!', 'Lucien has given you another pendant!']);
  assert.equal(f.player.getInventory().getAmount(pendant), 1);
  await f.houseTalk();
  for (let n = 0; n < 8 && f.player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  assert.equal(f.player.getInventory().getAmount(pendant), 1, 'no second pendant');
  assert.equal(f.quest.getStage(f.player), 40);
});

test('Ikov earned Armadyl pendant reaches the produced Lucien native attack and death ending with rewards once', async t => {
  const { NPCDeathTask } = require('../dist/game/task/impl/NPCDeathTask');
  const { NPCRespawnTask } = require('../dist/game/task/impl/NPCRespawnTask');
  let f, house;
  const prior = new Set(core.World.getItems()), ownedTasks = [];
  // Before fallible actor/setup/attack work, including native death or drop failures.
  t.after(() => {
    const errors = [], clean = fn => { try { fn(); } catch (error) { errors.push(error); } };
    for (const task of ownedTasks) clean(() => { if (task.isRunning()) core.Task.prototype.stop.call(task); });
    const ownsDrop = item => f && !prior.has(item) && item.getOwner() === f.player.getUsername();
    const foreign = core.World.getItems().filter(item => !ownsDrop(item));
    for (const item of [...core.World.getItems()]) if (ownsDrop(item)) {
      clean(() => core.ItemOnGroundManager.deregister(item));
      clean(() => { const at=core.World.getItems().indexOf(item); if (at>=0) core.World.getItems().splice(at,1); });
    }
    clean(() => assert.ok(ownedTasks.every(task => !task.isRunning())));
    clean(() => assert.ok(foreign.every(item => core.World.getItems().includes(item))));
    if (errors.length) throw new AggregateError(errors, 'Armadyl ending exact owned task/drop cleanup failed');
  });
  const submit = core.TaskManager.submit;
  t.mock.method(core.TaskManager, 'submit', function(task) {
    if (house && (task instanceof NPCDeathTask || task instanceof NPCRespawnTask) && task.npc === house)
      ownedTasks.push(task);
    return Reflect.apply(submit, this, [task]);
  });
  f = ikovGuardianFixture(t, { world:true });
  assert.equal(scopedCombatDefinitionLoader(t).load(), true); // his npc-combat-defs row: no death animation, 6 ticks
  f.player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS,99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS,99,false); f.player.setHitpoints(99);
  f.tick = () => { core.World.process(); f.connection.processTurnPackets(); };
  for (let n=0;n<4;n++) f.tick();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT),0);
  await ikovGuardianAcceptHelp(f); await ikovGuardianFinish(f);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.ARMADYL_PENDANT),1);
  assert.equal(f.player.getAttribute('quest.temple_of_ikov.side'),1);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL),0);
  const pendant = core.ItemIdentifiers.ARMADYL_PENDANT;
  const actions = core.CacheDefinitions.getItem(pendant).inventoryActions;
  const optionIndex = actions.findIndex(action => /^(wear|wield|equip)$/i.test(action ?? '')) + 1;
  assert.ok(optionIndex>0,'the actual cache supplies the equip operation');
  await f.connection.dispatch([{ type:'inventory_action', widgetId:core.CacheDefinitions.getComponentId('inventory:items'),
    itemId:pendant, slot:f.player.getInventory().getSlotForItemId(pendant), option:actions[optionIndex-1], optionIndex }]);
  f.connection.processTurnPackets(); f.tick();
  assert.equal(f.player.getInventory().getAmount(pendant),0);
  assert.equal(f.player.getEquipment().get(core.Equipment.AMULET_SLOT).getId(),pendant,
    'the actually granted pendant reaches the worn slot through the real equip producer');
  house = await ikovApproachProducedLucien(t, f); // Supplied approach, not natural travel from the Guardian room.
  const attack = house.getCurrentDefinition(f.player).getActions().findIndex(action => action?.toLowerCase()==='attack')+1;
  assert.ok(attack>0); assert.ok(house.getHitpoints()>0,'native NPC health is not seeded');
  await f.connection.dispatch([{ type:'npc_option', index:house.getIndex(), clickType:attack }]);
  f.connection.processTurnPackets();
  for(let n=0;n<4 && f.player.getCombat().getTarget()!==house;n++) f.tick();
  assert.equal(f.player.getCombat().getTarget(),house,'ordinary attack is actually admitted with the earned worn pendant');
  const points=f.player.getAttribute('quest.points')??0, boots=f.player.getInventory().getAmount(core.ItemIdentifiers.BOOTS_OF_LIGHTNESS);
  const coins=f.player.getInventory().getAmount(core.ItemIdentifiers.COINS), skill=f.player.getSkillManager();
  const ranged=skill.getExperience(core.Skill.RANGED), fletching=skill.getExperience(core.Skill.FLETCHING), rewards=[], add=skill.addExperiences;
  t.mock.method(skill,'addExperiences',function(id,amount){rewards.push([id,amount]);return Reflect.apply(add,this,[id,amount]);});
  const anims=[], perform=house.performAnimation;
  t.mock.method(house,'performAnimation',function(anim){anims.push([anim.getId(),f.now]);return Reflect.apply(perform,this,[anim]);});
  const puffs=[], areaSounds=[], ps=f.player.getPacketSender(), graphic=ps.sendGraphic, areaSound=ps.sendAreaSound;
  t.mock.method(ps,'sendGraphic',function(g,loc){puffs.push([g.getId(),loc?.getX?.(),loc?.getY?.(),f.now]);return Reflect.apply(graphic,this,[g,loc]);});
  t.mock.method(ps,'sendAreaSound',function(id,...rest){areaSounds.push([id,rest[5],f.now]);return Reflect.apply(areaSound,this,[id,...rest]);});
  const heads=[], strings=[], sender=f.player.getPacketSender(), npcHead=sender.sendNpcHeadOnInterface, sendString=sender.sendString;
  t.mock.method(sender,'sendString',function(...args){strings.push(args[0]);return Reflect.apply(sendString,this,args);});
  t.mock.method(sender,'sendNpcHeadOnInterface',function(...args){heads.push(args[0]);return Reflect.apply(npcHead,this,args);});
  f.now=0;
  core.CombatFactory.addPendingHit(new core.PendingHit(f.player,house,core.CombatFactory.getMethod(f.player),
    {statusDamage:true,damage:house.getHitpoints(),handleAfterHitEffects:false})); // Controlled native lethal hit, not natural combat accuracy.
  let zero=-1;
  for(let n=1;n<24 && zero<0;n++){ f.now=n; f.tick(); if(house.getHitpoints()<=0) zero=n; }
  assert.ok(zero>0,'the hit takes him to 0');
  // The user's rev 243 capture TempleOfIkov ticks 3164-3173, from T = 0 hitpoints: his line at T+1 with no
  // continue, smokepuff (804) at T+3, he is gone and the line can be continued at T+7, the quest completes at
  // T+9 with no continue.
  const line='You have defeated me for now! I shall reappear in the North!';
  const at=n=>{ while(f.now<zero+n){ f.now++; f.tick(); } };
  at(1);
  assert.ok(strings.some(text => String(text).replace(/<br>/g,' ').includes(line)),'his line is shown');
  assert.equal(f.text(),undefined,'with no Click here to continue yet');
  assert.ok(heads.includes(13644),'his chathead is the base ikov_lucien2');
  assert.equal(f.quest.isComplete(f.player),false);
  at(3); assert.deepEqual(anims.filter(([id])=>id===804).map(([,n])=>n-zero),[3],'smokepuff at T+3');
  const tile=house.getLocation();
  // Capture tick 3167: a smokepuff map_anim (86) on his tile and the smokepuff area sound (1930, range 10).
  assert.deepEqual(puffs.filter(([id])=>id===86).map(([,x,y,n])=>[x,y,n-zero]),[[tile.getX(),tile.getY(),3]],'smoke on his tile');
  assert.deepEqual(areaSounds.filter(([id])=>id===1930).map(([,range,n])=>[range,n-zero]),[[10,3]],'smokepuff sound');
  assert.deepEqual(anims.filter(([id])=>id!==804 && id>=0),[],'no death animation');
  at(7); assert.equal(house.isRegistered(),false,'gone at T+7');
  assert.equal(f.text(),line,'the line can be continued at T+7');
  at(8); assert.equal(f.quest.isComplete(f.player),false);
  at(9); assert.equal(f.quest.isComplete(f.player),true,'completes at T+9 without a continue');
  assert.equal(f.player.getDialogueManager().getCurrent(),undefined);
  assert.equal(f.player.getAttribute('quest.points'),points+1);
  assert.deepEqual(rewards,[[core.Skill.RANGED,10500],[core.Skill.FLETCHING,8000]]);
  assert.ok(skill.getExperience(core.Skill.RANGED)>ranged); assert.ok(skill.getExperience(core.Skill.FLETCHING)>fletching);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.STAFF_OF_ARMADYL),0);
  assert.equal(f.player.getEquipment().get(core.Equipment.AMULET_SLOT).getId(),pendant);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.BOOTS_OF_LIGHTNESS),boots);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.COINS),coins);
  assert.equal(f.player.getPacketSender().getVarbit(10753),3,'ikov_lucien_vis 3 hides him');
  const xp=skill.getSkills().getExperiences().slice();
  for(let n=0;n<4;n++) f.tick();
  assert.deepEqual(skill.getSkills().getExperiences(),xp); assert.equal(f.player.getAttribute('quest.points'),points+1);
  assert.equal(rewards.length,2);
});

// Original4834 item14. Geometry from the active242 cache:
// closed102 at3122,3488,0/type0/face3. Supplied branch/position checkpoints, not
// an authenticated login, a natural journey or a retail private house. The two-tick
// pass-through expectation follows maintainer review5926064464 and its cited captures.
function ikovHouseDoorScenario(t) {
  const actors = [], ownedPlayers = [], areas = [], timers = [], attempts = [], timerAreas = new Map();
  const anchors = ['3122,3488,0', 'pass-through:3122,3488,0,3'];
  const ownedKey = key => anchors.some(anchor => key === anchor
    || (typeof key === 'string' && key.startsWith(anchor + ':area:')));
  const submit = core.TaskManager.submit, emit = PM.emitObjectInteraction;
  function observeSubmit(task) {
    const result = submit.call(core.TaskManager, task);
    if (ownedKey(task.key)) timers.push(task);
    return result;
  }
  function observeOperation(event) {
    const result = emit.call(PM, event);
    if (actors.some(f => f.player === event.player)) attempts.push({ ...event, result });
    return result;
  }
  const tick = (count = 1) => {
    for (let n = 0; n < count; n++) {
      ++core.World.processCycle;
      for (const f of actors) {
        f.player.getMovementQueue().process();
        core.TaskManager.processWalkTo(f.player.getIndex());
      }
      core.TaskManager.process();
      for (const f of actors) { f.player.resetUpdating(); f.player.setNeedsPlacement(false); }
    }
  };
  // Early cleanup also handles a setup throw. Let only the real engine restore
  // opened leaves; never clear global door state, task queues or map arrays.
  t.after(() => {
    const errors = [], clean = fn => { try { fn(); } catch (e) { errors.push(e); } };
    for (const { player } of ownedPlayers) clean(() => player.getMovementQueue().reset());
    clean(() => { for (let n = 0; n < 501 && (n < 2 || timers.some(task => task.isRunning())); n++) tick(); });
    for (const task of timers) clean(() => {
      assert.equal(task.isRunning(), false, 'owned native door timer completed');
      if (timerAreas.has(task)) restored(task, timerAreas.get(task));
    });
    for (const { player } of ownedPlayers) clean(() => assert.equal(player.hasFlag('movement:ignore-clipping'), false,
      'owned walk-over clipping exemption ended through normal tasks'));
    for (const area of areas) {
      for (const { player } of ownedPlayers) if (player.getPrivateArea() === area) clean(() => player.setArea(null));
      clean(() => area.destroy());
    }
    clean(() => { assert.equal(core.TaskManager.submit, observeSubmit); core.TaskManager.submit = submit; });
    clean(() => { assert.equal(PM.emitObjectInteraction, observeOperation); PM.emitObjectInteraction = emit; });
    // One earliest owning hook attempts EVERY player even if a timer, area or
    // wrapper cleanup above failed. Later t.after hooks are not a cleanup guarantee.
    for (const record of ownedPlayers) {
      const player = record.player, list = core.World.getPlayers(), slots = [];
      clean(() => { for (let i = 1; i < list.capacityReturn(); i++) if (list.get(i) === player) slots.push(i); });
      clean(() => assert.ok(slots.length <= 1, 'one exact owned World slot'));
      clean(() => player.closeInterruptibleInterfaces());
      clean(() => core.TaskManager.cancelTasks(player));
      clean(() => core.TaskManager.cancelTasks(player.getIndex()));
      if (slots.length === 1) {
        clean(() => {
          assert.equal(player.getIndex(), slots[0]); assert.equal(list.get(slots[0]), player);
          assert.equal(player.isRegistered(), true, 'normal committed removal before flag teardown');
          list.remove(player);
        });
        clean(() => assert.notEqual(list.get(slots[0]), player));
      } else if (record.attempted) clean(() => assert.equal(player.isRegistered(), false, 'supported add rollback/no foreign removal'));
      else clean(() => player.setRegistered(false)); // Unattempted, owned model fixture only.
      clean(() => core.World.unregisterPlayerPosition(player));
    }
    if (errors.length) throw new AggregateError(errors, 'Ikov house door cleanup failed');
  });
  core.TaskManager.submit = observeSubmit;
  PM.emitObjectInteraction = observeOperation;
  if (core.RegionManager.regions.size === 0) core.RegionManager.init();
  core.RegionManager.loadMapFiles(3122, 3488, false);
  const closedDef = core.CacheDefinitions.getObject(102), openDef = core.CacheDefinitions.getObject(11403);
  assert.equal(core.CacheDefinitions.getLocNames().get(38848), 'inviswall');
  assert.equal(core.CacheDefinitions.getObject(38848).clipType > 0, true, 'actual blocker has collision');
  assert.equal(core.CacheDefinitions.getLocNames().get(102), 'ikov_luciendoor');
  assert.equal(core.CacheDefinitions.getLocNames().get(11403), 'ikov_luciendoor_open');
  // LocType leaves absent/hidden menu slots sparse; compare their menu meaning.
  assert.deepEqual(Array.from(closedDef.actions, action => action ?? null), ['Open', null, null, null, null]);
  assert.deepEqual(Array.from(openDef.actions, action => action ?? null), [null, null, null, null, null], 'no invented Close menu');
  for (const key of ['models', 'types', 'recolorFrom', 'recolorTo']) assert.deepEqual(openDef[key], closedDef[key], key);
  assert.equal(closedDef.transformVarbit, -1); assert.equal(closedDef.transformVarp, -1);
  assert.equal(closedDef.transforms, undefined); assert.equal(openDef.transforms, undefined);
  assert.equal(core.CacheDefinitions.getObject(103).name, 'Closed chest');
  const at = player => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
  const loc = (id, x, y, area = null) => (area ? area.getObjects()
    : core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, 0)) ?? [])
    .find(object => object.getId() === id && object.getLocation().getX() === x && object.getLocation().getY() === y
      && object.getLocation().getZ() === 0 && object.getPrivateArea() === area) ?? null;
  const geometry = object => [object.getId(), object.getLocation().getX(), object.getLocation().getY(),
    object.getLocation().getZ(), object.getType(), object.getFace()];
  assert.deepEqual(geometry(loc(102, 3122, 3488)), [102, 3122, 3488, 0, 0, 3]);
  const neighbours = [...core.MapObjects.mapObjects.values()].flat().filter(object => {
    const p = object.getLocation();
    return p.getZ() === 0 && Math.abs(p.getX() - 3122) <= 12 && Math.abs(p.getY() - 3483) <= 12
      && object !== loc(102, 3122, 3488);
  });
  const unchangedNeighbours = () => {
    for (const object of neighbours) {
      const p = object.getLocation();
      assert.ok(core.MapObjects.mapObjects.get(core.MapObjects.getHash(p.getX(), p.getY(), p.getZ()))?.includes(object),
        'unrelated actual map object retains its exact pointer');
    }
  };
  const snapshot = f => ({ items: ikovGuardianItems(f.player), banks: Array.from({ length: f.player.getBanks().length }, (_, i) =>
      f.player.getBank(i).getItems().map(item => item && item.getId() >= 0
        ? { id:item.getId(), amount:item.getAmount(), meta:structuredClone(item.getMeta()) } : null)),
    stage:f.quest.getStage(f.player), side:f.player.getAttribute('quest.temple_of_ikov.side'),
    points:f.player.getAttribute('quest.points') ?? 0, xp:f.player.getSkillManager().getSkills().getExperiences().slice() });
  const actor = (side, area = null) => {
    const f = fixture(t), player = f.player;
    const record = { player, attempted:false };
    ownedPlayers.push(record); // Own before any fallible setup/native World.add.
    player.setAttribute('bot-skip-persistence', true);
    player.setUsername(`ikovhousedoor${player.getIndex()}`); player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
    player.getSession().setPlayer(player);
    player.setRegistered(false); record.attempted = true;
    assert.equal(core.World.getPlayers().add(player), true);
    assert.equal(core.World.getPlayers().get(player.getIndex()), player);
    player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
    f.quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'temple_of_ikov');
    f.quest.setStage(player, 70); player.setAttribute('quest.temple_of_ikov.side', side);
    if (area) area.add(player);
    // Supplied outside doorway checkpoint only; every crossing below is native movement.
    player.setLocation(new core.Location(3122, 3488, 0)); player.setNeedsPlacement(false);
    player.setRunning(false);
    actors.push(f); f.before = snapshot(f);
    return f;
  };
  const click = async f => {
    const { ClientPacketId } = require('../dist/net/protocol/NativeClientPackets');
    const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
    const frame = Buffer.alloc(8), x = 3122, y = 3488, id = 102;
    frame[0] = ClientPacketId.OPLOC1; frame[1] = (x + 128) & 255; frame[2] = x >>> 8;
    frame.writeUInt16LE(y, 3); frame[6] = id >>> 8; frame[7] = (id + 128) & 255;
    const decoded = decodeClientPackets(frame);
    assert.deepEqual(decoded, [{ type:'object_option', id, x, y, clickType:1 }]);
    await f.connection.dispatch(decoded); f.connection.processTurnPackets();
  };
  const open = async f => {
    const area = f.player.getPrivateArea(), closed = loc(102, 3122, 3488, area), n = attempts.length;
    assert.ok(closed, 'exact current canonical closed door before real Open');
    assert.deepEqual(geometry(closed), [102, 3122, 3488, 0, 0, 3]);
    assert.equal(core.RegionManager.canMove(3122, 3488, 3122, 3487, 0, 1, 1, area), false, 'actual closed south edge blocks entry');
    await click(f);
    // Resolve the real queued interaction at the supplied adjacent checkpoint without
    // consuming a world tick: both subsequent timer ticks are checked explicitly.
    core.TaskManager.processWalkTo(f.player.getIndex());
    assert.equal(attempts.length, n + 1, 'exactly one reached native object producer');
    const operation = attempts.at(-1);
    assert.equal(operation.player, f.player); assert.equal(operation.object, closed);
    assert.equal(operation.objectId, 102); assert.equal(operation.option, 'open');
    console.log(JSON.stringify({ event:'ikov-house-open-attempt', id:102, x:3122, y:3488, shape:0, face:3,
      currentObjectReached:true, option:operation.option, handled:operation.result, private:area !== null }));
    const leaf = loc(11403, 3122, 3487, area);
    assert.equal(Boolean(leaf && !loc(102, 3122, 3488, area)), true, 'decoded Open replaces the actual house door with its cache open leaf');
    assert.equal(operation.result, true);
    assert.deepEqual(geometry(leaf), [11403, 3122, 3487, 0, 0, 0]);
    const blocker = loc(38848, 3122, 3488, area), timer = timers.at(-1);
    assert.ok(timer && timer.isRunning(), 'an actual native door close task was submitted');
    timerAreas.set(timer, area);
    console.log(JSON.stringify({ event:'ikov-house-pass-through-deadline', id:102, x:3122, y:3488,
      currentObjectReached:true, option:operation.option, handled:operation.result, private:area !== null,
      openLeaf:leaf.getId(), blocker:blocker?.getId() ?? null, closeTicks:timer.getDelay() }));
    assert.equal(timer.getDelay(), 2, 'the entrance closes two ticks after Open');
    assert.ok(blocker, 'the open entrance retains its collision blocker');
    assert.deepEqual(geometry(blocker), [38848, 3122, 3488, 0, 0, 3]);
    assertBlocked(area);
    assert.equal(f.player.hasFlag('movement:ignore-clipping'), true, 'only the opener gets a walk-over step');
    assert.equal(timer.getRemainingTicks(), 2, 'no deadline tick consumed by the observation');
    return { leaf, blocker, timer };
  };
  const assertBlocked = (area = null) => {
    assert.equal(core.RegionManager.canMove(3122, 3488, 3122, 3487, 0, 1, 1, area), false, 'south edge remains blocked');
    assert.equal(core.RegionManager.canMove(3122, 3487, 3122, 3488, 0, 1, 1, area), false, 'north edge remains blocked');
  };
  const restored = (timer, area = null) => {
    assert.equal(timer.isRunning(), false, 'native close task has stopped');
    assert.deepEqual(geometry(loc(102, 3122, 3488, area)), [102, 3122, 3488, 0, 0, 3]);
    assert.equal(loc(11403, 3122, 3487, area), null);
    assert.equal(loc(38848, 3122, 3488, area), null);
    assertBlocked(area);
  };
  const crossed = (f, y) => {
    assert.deepEqual(at(f.player), [3122, y, 0], 'the opener crosses using native movement, without relocation');
    assert.equal(f.player.hasFlag('movement:ignore-clipping'), false, 'clipping exemption ends on arrival');
  };
  const conserve = f => assert.deepEqual(snapshot(f), f.before, 'door use preserves full items/banks/raw XP/QP/stage/side');
  const privateCopy = () => {
    const area = new core.PrivateArea(); areas.push(area);
    // Supplied private copy of the exact observed cache object, never claimed as a retail private house.
    const copy = new core.GameObject(102, new core.Location(3122, 3488, 0), 0, 3, area);
    core.ObjectManager.register(copy, true); assert.equal(loc(102, 3122, 3488, area), copy);
    return area;
  };
  return { actor, open, click, tick, loc, geometry, restored, crossed, assertBlocked, conserve, privateCopy,
    attempts, unchangedNeighbours, timers };
}

test('Ikov house real Open walks each supplied branch over the blocker and restores after two ticks', async t => {
  const s = ikovHouseDoorScenario(t), lucien = s.actor(2), armadyl = s.actor(1);
  const { leaf, timer } = await s.open(lucien);
  // A second actor tries an ordinary clipped step while the opener's exemption is active.
  armadyl.player.getMovementQueue().addSteps(new core.Location(3122, 3487, 0));
  assert.equal(armadyl.player.hasFlag('movement:ignore-clipping'), false);
  s.tick();
  s.crossed(lucien, 3487); s.crossed(armadyl, 3488);
  assert.equal(s.loc(11403, 3122, 3487), leaf);
  assert.equal(timer.isRunning(), true); assert.equal(timer.getRemainingTicks(), 1);
  s.assertBlocked();
  const n = s.attempts.length;
  await s.click(armadyl); core.TaskManager.processWalkTo(armadyl.player.getIndex());
  assert.equal(s.attempts.length, n, 'stale closed-id packet cannot operate the blocker or leaf');
  s.tick(); s.restored(timer);
  // Both quest-side fixtures must Open for each crossing; there is no free shared gap.
  for (const [f, destination] of [[lucien, 3488], [armadyl, 3487], [armadyl, 3488]]) {
    const next = await s.open(f);
    assert.notEqual(next.timer, timer);
    s.tick(); s.crossed(f, destination);
    assert.equal(next.timer.isRunning(), true); assert.equal(next.timer.getRemainingTicks(), 1);
    s.tick(); s.restored(next.timer);
  }
  assert.equal(s.attempts.length, 4);
  s.unchangedNeighbours(); s.conserve(lucien); s.conserve(armadyl);
});

test('Ikov house public and supplied private pass-through anchors have independent two-tick deadlines', async t => {
  const s = ikovHouseDoorScenario(t), publicActor = s.actor(2), area = s.privateCopy(), privateActor = s.actor(1, area);
  const shared = await s.open(publicActor);
  s.tick(); s.crossed(publicActor, 3487);
  assert.equal(shared.timer.getRemainingTicks(), 1);
  const privateDoor = await s.open(privateActor);
  assert.notEqual(shared.timer.key, privateDoor.timer.key);
  assert.equal(s.loc(11403, 3122, 3487), shared.leaf);
  s.tick(); s.restored(shared.timer); s.crossed(privateActor, 3487);
  assert.equal(s.loc(11403, 3122, 3487, area), privateDoor.leaf);
  assert.equal(s.loc(38848, 3122, 3488, area), privateDoor.blocker);
  assert.equal(privateDoor.timer.isRunning(), true); assert.equal(privateDoor.timer.getRemainingTicks(), 1);
  s.assertBlocked(area);
  s.tick(); s.restored(privateDoor.timer, area);
  const reverse = await s.open(privateActor);
  s.tick(); s.crossed(privateActor, 3488);
  s.tick(); s.restored(reverse.timer, area);
  s.unchangedNeighbours(); s.conserve(publicActor); s.conserve(privateActor);
});

function scopedCombatDefinitionLoader(t) {
  const definitions = core.NpcDefinition.definitions, saved = new Map(definitions);
  t.after(() => {
    const sameMap = core.NpcDefinition.definitions === definitions;
    definitions.clear();
    for (const [id, definition] of saved) definitions.set(id, definition);
    core.NpcDefinition.definitions = definitions;
    assert.equal(sameMap, true, 'the loader preserves the shared definition map');
    assert.equal(definitions.size, saved.size);
    for (const [id, definition] of saved) assert.equal(definitions.get(id), definition);
  });
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  return new NpcDefinitionLoader();
}

// The observed sequence list contains his entrance teleport as well as combat.
// This checks the loaded server role, not the rendered size of an animated model.
test('the Fire Warrior does not use his smoke-puff entrance as a defence animation', t => {
  assert.equal(scopedCombatDefinitionLoader(t).load(), true);
  const id = core.CacheDefinitions.getNpcId('ikov_firewarrior');
  assert.equal(id, 3448, 'the active cache resolves the quest actor');
  const entrance = core.CacheDefinitions.getSeqId('human_smokepuff_tele_appear');
  assert.equal(entrance, 803, 'the candidate is an entrance teleport, not a block');
  const warrior = core.NPC.create(id, new core.Location(2646, 9867, 0));
  assert.equal(warrior.getAttackAnim(), core.CacheDefinitions.getSeqId('human_caststrike_walkmerge'),
    'the cast recorded in capture 106174');
  assert.equal(warrior.getCurrentDefinition().getDeathAnim(), 836,
    'positive control: the observed death retains its role');
  assert.notEqual(warrior.getBlockAnim(), entrance, 'taking damage must not replay the entrance teleport');
  assert.equal(warrior.getBlockAnim(), -1, 'capture 106174: he plays nothing when an arrow hits him');
});

test('the animation loader preserves explicitly configured creature combat roles', t => {
  assert.equal(scopedCombatDefinitionLoader(t).load(), true);
  const mole = core.NpcDefinition.forId(5779);
  assert.deepEqual([mole.getAttackAnim(), mole.getDefenceAnim(), mole.getDeathAnim()], [3312, 3311, 3310]);
});

test('captured combat roles retain spawn-named attacks and defensive teleports',t=>{
  assert.equal(scopedCombatDefinitionLoader(t).load(), true);
  const spawn=core.NpcDefinition.forId(10),abyssal=core.NpcDefinition.forId(415);
  assert.equal(core.CacheDefinitions.getSeqName(1540),'demon_spawn_attack');
  assert.deepEqual([spawn.getAttackAnim(),spawn.getDefenceAnim(),spawn.getDeathAnim()],[1540,1542,1541],
    'a spawn word in an actual captured attack/parry/death does not erase its combat role');
  assert.equal(core.CacheDefinitions.getSeqName(2309),'abyssal_demon_teleport');
  assert.equal(abyssal.getDefenceAnim(),2309,'the capture-supported defensive blink remains a block');
});
test('an unnamed observed candidate still fills a missing role in a mixed list',t=>{
  // Inject only the legacy untyped observed-list input. The cache, resolver, configured
  // roles and resulting NpcDefinition are real; this is not a new live-capture claim.
  const unnamed=7145;
  assert.equal(core.CacheDefinitions.getSeqName(unnamed),null,'the active cache leaves this observed legacy candidate unnamed');
  const loader=scopedCombatDefinitionLoader(t),read=loader.read.bind(loader);
  t.mock.method(loader,'read',(directory,name)=>{
    if(name==='npc-animations.json')return {'3448':[unnamed,803,711,836]};
    const data=read(directory,name);
    // Without his hand-set roles, so the loader still has to infer them.
    if(name==='npc-combat-defs.json')delete data.npcs['3448'];
    return data;
  });
  assert.equal(loader.load(),true);
  const warrior=core.NpcDefinition.forId(3448);
  assert.equal(warrior.getAttackAnim(),711);assert.equal(warrior.getDeathAnim(),836);
  assert.equal(warrior.getDefenceAnim(),unnamed,'an unknown name is still eligible; a named entrance does not become a block');
});

// #7492: actual cached item/NPC options, both death consumers, and the real scene input path.
test('What Lies Below reads Rat\'s letter using its existing cache interface', async t => {
  const f = fixture(t), id = core.ItemIdentifiers.LETTER_TO_SUROK;
  f.player.getInventory().add(new core.Item(id));
  assert.ok(core.CacheDefinitions.getItem(id).inventoryActions.includes('Read'));
  await f.connection.dispatch([{ type: 'inventory_action', widgetId: 149 << 16, itemId: id,
    slot: f.player.getInventory().getSlotForItemId(id), option: 'Read' }]);
  f.connection.processTurnPackets();
  assert.equal(f.player.getInterfaceId(), 249, 'cache surok_letter1 retains its own text and script font');
  assert.equal(f.player.getInventory().getAmount(id), 1);
  assert.notEqual(f.player.getAttribute('what-lies-below:read-letter'), 1, 'this is not Surok\'s other letter');
});

async function cachedNpcTalk(f, id, t, at) {
  const npc = core.NPC.create(id, at);
  core.World.getNpcs().add(npc);
  t.after(() => { if (npc.isRegistered()) core.World.getNpcs().remove(npc); });
  f.player.setLocation(at.transform(-1, 0));
  const clickType = npc.getCurrentDefinition(f.player).getActions().indexOf('Talk-To') + 1;
  assert.ok(clickType > 0, 'control: actual cache spelling Talk-To');
  await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType }]);
  f.connection.processTurnPackets();
  core.TaskManager.processWalkTo(f.player.getIndex());
  return npc;
}

test('Tunnel of Chaos mages play existing indexed transcripts through cached Talk-To', async t => {
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3179, 5191);
  for (const id of [4164, 4165, 4166]) {
    const f = fixture(t);
    const npc = await cachedNpcTalk(f, id, t, new core.Location(3178, 5191));
    const dialogue = f.player.getDialogueManager().getCurrent();
    assert.ok(dialogue, `mage ${id} answers the real NPC option`);
    assert.ok(dialogue.getText?.() || dialogue.getOptions?.());
    assert.notEqual(dialogue.getText?.(), "Sorry, i've nothing interesting to talk about yet",
      'the existing transcript is used, not the generic placeholder');
    f.player.closeInterruptibleInterfaces();
    await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 2 }]);
    f.connection.processTurnPackets();
    core.TaskManager.processWalkTo(f.player.getIndex());
    assert.equal(f.player.getDialogueManager().getCurrent(), undefined, 'an absent second option is not Talk-To');
  }
});

test('post-quest Anna gives her promised pickaxe when the statue was bypassed', async t => {
  const f = fixture(t);
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3283, 3468);
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'what_lies_below');
  quest.setStage(f.player, 150);
  await cachedNpcTalk(f, 4162, t, new core.Location(3283, 3468));
  assert.match(f.player.getDialogueManager().getCurrent().getText(), /I have a bronze pickaxe here for you!/);
  await nextLine(f);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.BRONZE_PICKAXE), 1);
  assert.notEqual(f.player.getAttribute('what-lies-below:tunnel'), 1);
});

test('an actual Outlaw death creates one quest page and preserves ordinary loot', t => {
  new (require('../dist/game/definition/loader/impl/NpcDefinitionLoader').NpcDefinitionLoader)().load();
  const f = fixture(t);
  const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'what_lies_below');
  quest.setStage(f.player, 10);
  const oldItems = new Set(core.World.getItems());
  const npc = core.NPC.create(core.NpcIdentifiers.OUTLAW, new core.Location(3118, 3474));
  core.World.getNpcs().add(npc);
  t.after(() => {
    const removals = core.World.getRemoveNPCQueue();
    for (let i = removals.length - 1; i >= 0; i--) if (removals[i] === npc) removals.splice(i, 1);
    if (npc.isRegistered()) core.World.getNpcs().remove(npc);
    const items = core.World.getItems();
    for (let i = items.length - 1; i >= 0; i--) if (!oldItems.has(items[i])) items.splice(i, 1);
  });
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  npc.setHitpoints(0); npc.process();
  for (let i = 0; i < 15; i++) { core.World.processCycle++; core.TaskManager.process(); }
  const drops = core.World.getItems().filter(item => !oldItems.has(item));
  const amount = id => drops.filter(drop => drop.getItem().getId() === id)
    .reduce((sum, drop) => sum + drop.getItem().getAmount(), 0);
  assert.equal(amount(core.ItemIdentifiers.RATS_PAPER), 1, 'quest and table must not both give a page');
  assert.equal(amount(core.ItemIdentifiers.BONES), 1, 'ordinary guaranteed loot still drops');
});

test('What Lies Below protects the scripted cure walk from native click and stop packets', async t => {
  const f = kingFight(t);
  f.player.setRunning(false); // leave a queued step during the legitimate script-owned walk
  f.king.setHitpoints(4);
  await f.operateRing();
  await f.playUntil(() => String(f.player.getDialogueManager().getCurrent()?.getText?.() ?? '').replace(/<br>/g, ' ')
    === 'You will not escape justice this time, Surok!');
  await nextLine(f);
  f.tick();
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, 'control: vulnerable window');
  const target = f.player.getMovementQueue().getDestination();
  assert.ok(target, 'the scene owns a queued path');
  const expected = [target.getX(), target.getY()];
  await f.connection.dispatch([{ type: 'interaction_stop' },
    { type: 'move', worldX: f.start.getX(), worldY: f.start.getY(), modifierFlags: 0 }]);
  f.connection.processTurnPackets();
  const after = f.player.getMovementQueue().getDestination();
  assert.deepEqual(after && [after.getX(), after.getY()], expected, 'click and stop preserve script path');
  const keyboard = { type: 'movement_input', seq: 1, dx: 1, dy: 0, rotation: 0,
    duration: 100, active: true, running: false };
  await f.connection.dispatch([keyboard]);
  f.connection.processTurnPackets();
  assert.equal(keyboard.active, false, 'keyboard control cannot take over the scene walk');
  f.tick(6);
  assert.deepEqual(f.at(), expected, 'arrival uses the mapped scene tile');
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  await f.playUntil(() => f.quest.getStage(f.player) === 140);
});
