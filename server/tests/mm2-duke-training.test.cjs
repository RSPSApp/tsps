// From server/: node --test tests/mm2-duke-training.test.cjs (after yarn build).
// Duke's two training sessions and the heavy ballista, with the real plugins, player and dialogue
// manager. Quest stages are supplied; this is not a playthrough or a client check.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { NPC } = require('../dist/game/entity/impl/npc/NPC');
const Runtime = require('../plugins/quests/QuestRuntime');

const DUKE = 7177;
const TILE = [2727, 2766, 0];
const MENU_ROWS = (187 << 16) | 3;
const ATTACK_ROW = 0, RANGING_ROW = 5, CANCEL_ROW = 6;
let core, serial = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
  new NpcDefinitionLoader().load();
});

const questOf = key => Runtime.getRegisteredQuests().find(quest => quest.key === key);

function actor(t, { mm1 = 10, mm2 = 195 } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), p = new Player(session);
  session.setPlayer(p);
  p.setUsername(`duke${++serial}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  p.moveTo(new core.Location(...TILE));
  p.setNeedsPlacement(false);
  questOf('monkey_madness_i').setStage(p, mm1);
  questOf('monkey_madness_ii').setStage(p, mm2);
  const scripts = [];
  const sender = p.getPacketSender(), send = sender.sendClientScript;
  sender.sendClientScript = function (...args) { scripts.push(args); return send.apply(this, args); };
  const messages = [];
  const message = p.sendMessage;
  p.sendMessage = function (text, ...rest) { messages.push(text); return message.call(this, text, ...rest); };
  t.after(() => core.World.getPlayers().remove(p));
  const duke = new NPC(DUKE, new core.Location(2726, 2766, 0));
  const current = () => p.getDialogueManager().getCurrent();
  return {
    p, scripts, messages,
    talk: () => PM.emitNpcInteraction({ player: p, npc: duke, npcId: core.NpcIdentifiers.DUKE_2, clickType: 1 }),
    text: () => current()?.getText?.() ?? current()?.text,
    next: () => p.getDialogueManager().advance(),
    pick: row => PM.emitInterfaceActionClick({ player: p, buttonId: MENU_ROWS, groupId: 187, childId: 3, action: row, slot: row }),
    answer: option => p.getDialogueManager().handleResume((219 << 16) | 1, option),
    xp: skill => p.getSkillManager().getExperience(skill),
    /** The box, then the black screen. */
    train() {
      this.next();
      for (let i = 0; i < 8; i++) core.TaskManager.process();
    },
  };
}

test('two sessions of 50,000 experience, then Duke is busy', t => {
  const a = actor(t);
  const attack = a.xp(core.Skill.ATTACK), ranged = a.xp(core.Skill.RANGED);
  assert.equal(a.talk(), true);
  assert.match(a.text(), /^King Awowogei has ordered me to offer you/);
  a.next();
  const menu = a.scripts.findLast(([id]) => id === 217);
  assert.deepEqual(menu, [217, "Duke's combat training", 'Attack|Strength|Defence|Hitpoints|Magic|Ranging|(Cancel)', 1]);

  a.pick(ATTACK_ROW);
  assert.equal(a.answer(1), true);
  assert.equal(a.text(), 'Duke teaches you some advanced techniques...');
  assert.equal(a.xp(core.Skill.ATTACK), attack);
  a.train();
  assert.equal(a.xp(core.Skill.ATTACK), attack + 50000);
  assert.equal(a.text(), '... wow, that was tiring!');
  a.next(); a.next();
  assert.match(a.text(), /^I can offer you one more combat training session/);
  a.next();

  a.pick(RANGING_ROW);
  a.answer(1);
  a.train();
  assert.equal(a.xp(core.Skill.RANGED), ranged + 50000);
  assert.match(a.text(), /^This concludes the advanced combat training/);
  a.next();

  a.talk();
  assert.match(a.text(), /^Please excuse me; I have much to oversee/);
  a.next();
  assert.equal(a.pick(ATTACK_ROW), false, 'no menu is open');
  assert.equal(a.xp(core.Skill.ATTACK), attack + 50000);
});

test('Cancel and No train nothing and keep the session', t => {
  const a = actor(t);
  const attack = a.xp(core.Skill.ATTACK);
  a.talk(); a.next();
  a.pick(CANCEL_ROW);
  assert.equal(a.text(), 'No thanks.');
  a.next();
  assert.equal(a.text(), 'As you wish. Speak to me again if you change your mind.');
  a.next();

  a.talk();
  assert.match(a.text(), /^King Awowogei/);
  a.next();
  a.pick(ATTACK_ROW);
  a.answer(2);
  assert.equal(a.text(), 'Speak to me again if you change your mind.');
  assert.equal(a.xp(core.Skill.ATTACK), attack);
});

test('Duke trains nobody Daero has not trained', t => {
  const a = actor(t, { mm1: 9 });
  a.talk();
  assert.equal(a.p.getDialogueManager().isActive(), false);
  assert.ok(a.messages.includes("Duke can't train you until Daero has trained you in the Grand Tree."));
});

test('the heavy ballista needs both sessions, the light ballista neither', t => {
  const a = actor(t);
  const { HEAVY_BALLISTA, HEAVY_BALLISTA_OR_, LIGHT_BALLISTA } = core.ItemIdentifiers;
  const request = id => {
    const event = { player: a.p, item: new core.Item(id), allow: true, messages: [] };
    PM.emitCustomEvent('quest:can-equip', event);
    return event;
  };
  for (const sessions of [0, 1]) {
    a.p.setAttribute('quest.monkey_madness_ii.duke-sessions', sessions);
    for (const id of [HEAVY_BALLISTA, HEAVY_BALLISTA_OR_]) {
      assert.deepEqual(request(id).messages, [
        'You must have completed Monkey Madness II and the advanced combat training from Duke to be able to wield this weapon.',
      ]);
    }
    assert.equal(request(LIGHT_BALLISTA).allow, true);
  }
  a.p.setAttribute('quest.monkey_madness_ii.duke-sessions', 2);
  assert.equal(request(HEAVY_BALLISTA).allow, true);
});

test('account setup grants post-quest training only for supplied gear after quest completion', t => {
  const { applySetup } = require('../plugins/accounts/setup/Setup.AccountSetup');
  const { HEAVY_BALLISTA, LIGHT_BALLISTA } = core.ItemIdentifiers;
  for (const section of ['inventory', 'equipment']) {
    const { p, xp } = actor(t, { mm2: 0 });
    const ranged = xp(core.Skill.RANGED);
    const canWield = () => {
      const event = { player: p, item: new core.Item(HEAVY_BALLISTA), allow: true };
      PM.emitCustomEvent('quest:can-equip', event);
      return event.allow;
    };
    const gear = { [section]: [HEAVY_BALLISTA] };
    applySetup(p, { ...gear, postQuestEquipment: true }, core);
    applySetup(p, { ...gear, quests: { 'Monkey Madness II': 'complete' } }, core);
    assert.equal(canWield(), false, 'no training before the quest or without opt-in');
    applySetup(p, { inventory: [LIGHT_BALLISTA], postQuestEquipment: true }, core);
    assert.equal(canWield(), false, 'unrelated gear does not grant training');
    applySetup(p, { ...gear, postQuestEquipment: true }, core);
    assert.equal(canWield(), true, section);
    assert.equal(xp(core.Skill.RANGED), ranged);
  }
});
