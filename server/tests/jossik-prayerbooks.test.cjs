const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
const { Server } = require('../dist/Server'); Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
let core, nextIndex = 2700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi(); PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
function fixture(t, complete = true) {
  const packets = [];
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: packet => { packets.push(packet); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++); player.setUsername('jossikqa' + nextIndex); player.setRegistered(true);
  player.setLocation(new core.Location(2509,3640,1));
  if (complete) player.setAttribute('quest.horror_from_the_deep.stage', 10);
  player.setAttribute('quest.horror_from_the_deep.flags', 1 << 13);
  const connection = new ClientConnection(channel); connection.player = player;
  const npc = core.NPC.create(core.NpcIdentifiers.JOSSIK, new core.Location(2509,3641,1));
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return { player, connection, npc, packets };
}
function rewards(f) { return PM.emitNpcInteraction({ player:f.player,npc:f.npc,npcId:f.npc.getId(),action:'Rewards',clickType:4,handled:false }); }
async function click(f,index,op=1) {
  await f.connection.dispatch([{type:'widget_action',widgetId:(302<<16)|(3+index),groupId:302,childId:3+index,buttonNum:op,slot:-1,itemId:-1}]);
  f.connection.processTurnPackets();
}
function ticks() { core.TaskManager.process(); core.TaskManager.process(); }
async function ask(f) {
  const e={player:f.player,npc:f.npc,npcId:f.npc.getId(),variant:{page:'Jossik',variant:'subsequent-dialogue'},exact:true};
  PM.emitCustomEvent('npc-dialogue:start',e); assert.equal(e.handled,true);
  f.player.getDialogueManager().advance();
  assert.ok(MultiChatboxPrompt.getPending(f.player)?.options.includes('Have you found any more prayerbooks?'));
  await f.connection.dispatch([{type:'dialogue_continue',widgetId:MultiChatboxPrompt.OPTIONS_WIDGET_ID,childIndex:2}]);
  f.connection.processTurnPackets(); f.player.getDialogueManager().advance(); f.player.getDialogueManager().advance();
}
test('real transcript + native choice opens cache302 with six book states',async t=>{
  const f=fixture(t); f.player.getInventory().adds(3839,1); await ask(f); ticks();
  assert.equal(f.player.getInterfaceId(),302);
  assert.deepEqual([261,262,263,264,265,266].map(id=>f.player.getPacketSender().getVarp(id)),[2,0,0,0,0,0]);
  assert.ok(f.packets.length>0);
});
test('native unlock spends5000 once; banked incomplete cannot duplicate; missing is free',async t=>{
  const f=fixture(t), inv=f.player.getInventory(); inv.adds(995,10000); rewards(f); await click(f,3);
  assert.equal(inv.getAmount(995),5000); assert.equal(inv.getAmount(12607),1);
  await click(f,3); assert.equal(inv.getAmount(995),5000);
  inv.deleteNumber(12607,1); f.player.getBank(4).adds(12607,1); rewards(f); await click(f,3); assert.equal(inv.getAmount(12607),0);
  f.player.getBanks().find(bank=>bank?.getAmount(12607)>0).deleteNumber(12607,1); rewards(f); await click(f,3);
  assert.equal(inv.getAmount(12607),1); assert.equal(inv.getAmount(995),5000);
});
test('actual free first-book grant stays unlocked after loss and saved attribute roundtrip',async t=>{
  const f=fixture(t); f.player.setAttribute('quest.horror_from_the_deep.flags',0);
  PM.emitCustomEvent('npc-dialogue:action',{player:f.player,npcId:f.npc.getId(),stepId:'frpSFr'});
  assert.equal(f.player.getInventory().getAmount(3843),1); f.player.getInventory().deleteNumber(3843,1);
  const saved=PlayerSave.fromPlayer(f.player); saved.attributes=JSON.parse(JSON.stringify(saved.attributes));
  const g=fixture(t); saved.applyToPlayer(g.player);
  rewards(g); await click(g,1); assert.equal(g.player.getInventory().getAmount(3843),1); assert.equal(g.player.getInventory().getAmount(995),0);
});
test('completed owned book is remembered and allows multiple free copies',async t=>{
  const f=fixture(t); f.player.getEquipment().setItem(core.Equipment.SHIELD_SLOT,new core.Item(3840)); rewards(f);
  assert.equal(f.player.getPacketSender().getVarp(261),3); await click(f,0); await click(f,0);
  assert.equal(f.player.getInventory().getAmount(3840),2); assert.equal(f.player.getInventory().getAmount(995),0);
});
test('insufficient coins/full pack preserve money and unlock; exact fee frees its slot',async t=>{
  const f=fixture(t),inv=f.player.getInventory(); inv.adds(995,4999); rewards(f); await click(f,3);
  assert.equal(f.player.getAttribute('jossik:unlocked-books')??0,0);
  inv.deleteNumber(995,4999); inv.adds(995,5001); for(let i=0;i<27;i++)inv.adds(1511,1);
  await click(f,3); assert.equal(inv.getAmount(995),5001); assert.equal(f.player.getAttribute('jossik:unlocked-books')??0,0);
  inv.deleteNumber(995,1); await click(f,3); assert.equal(inv.getAmount(995),0); assert.equal(inv.getAmount(12607),1);
});
test('unfinished/unclaimed quests, wrong op, closed menu and moved context cannot purchase',async t=>{
  const f=fixture(t,false),inv=f.player.getInventory(); inv.adds(995,20000); rewards(f); await click(f,3); assert.notEqual(f.player.getInterfaceId(),302);
  f.player.setAttribute('quest.horror_from_the_deep.stage',10); f.player.setAttribute('quest.horror_from_the_deep.flags',0);
  rewards(f); await click(f,3); assert.equal(inv.getAmount(995),20000);
  f.player.closeInterruptibleInterfaces(); f.player.setAttribute('quest.horror_from_the_deep.flags',1<<13); rewards(f);
  await click(f,3,10); assert.equal(inv.getAmount(995),20000);
  f.player.closeInterruptibleInterfaces(); await click(f,3); assert.equal(inv.getAmount(995),20000);
  rewards(f); f.player.setLocation(new core.Location(2508,3640,1)); await click(f,3); assert.equal(inv.getAmount(995),20000);
});
test('replacement interaction and logout cancel delayed dialogue handoff',async t=>{
  for(const mode of ['interaction','logout']) {
    const f=fixture(t); await ask(f);
    if(mode==='interaction')f.player.clearPendingAction(); else {PM.emitPlayerLogout({player:f.player});f.player.setRegistered(false);}
    ticks(); assert.notEqual(f.player.getInterfaceId(),302,mode);
  }
});

test('a forced move cancels the deferred prayerbook handoff',async t=>{
  const f=fixture(t); await ask(f);
  core.TaskManager.submit(new core.ForceMovementTask(f.player,5,new core.ForceMovement(f.player.getLocation().clone(),new core.Location(1,0,0),0,150,0,-1)));
  for(let i=0;i<4;i++)ticks(); assert.notEqual(f.player.getInterfaceId(),302);
});

test('a logout with the prayerbooks open lets go of Jossik',t=>{
  const f=fixture(t); rewards(f); assert.equal(f.npc.getInteractingMobile(),f.player);
  PM.emitPlayerLogout({player:f.player,username:f.player.getUsername()}); assert.ok(f.npc.getInteractingMobile()===null);
});

test('a real same-tile move packet supersedes the deferred prayerbook handoff',async t=>{
  const f=fixture(t); await ask(f);
  const before=f.player.getLocation().clone();
  await f.connection.dispatch([{type:'move',worldX:before.getX(),worldY:before.getY(),modifierFlags:0,run:false}]);
  f.connection.processTurnPackets();
  assert.ok(f.player.getLocation().equals(before),'replacement input need not move the player');
  ticks(); assert.notEqual(f.player.getInterfaceId(),302);
});

// Import contract from osrsreboxed-db PR #197: use the whole canonical record,
// then drive native client replies through both casket menus and the quest grant.
// The optional immutable old-export snapshot is only a negative control; it never
// replaces generated data on disk.
for (const [god, itemId, grantId, unlockBit] of [
  ['Saradomin', 3839, 'wZLOyL', 1], ['Zamorak', 3841, 'UDtF8K', 4], ['Guthix', 3843, 'frpSFr', 2],
]) {
  test(`canonical initial casket menu has three choices and grants ${god}`, async t => {
    const f = fixture(t);
    f.player.setAttribute('quest.horror_from_the_deep.flags', 0);
    f.player.getInventory().adds(core.ItemIdentifiers.RUSTY_CASKET, 1);
    const record = require(process.env.JOSSIK_CANONICAL_CONTROL || '../data/definitions/npc-dialogues.json').Jossik;
    const steps = record.variants['initial-dialogue-after-horror-from-the-deep'];
    const grantSteps = [];
    function visit(value) {
      if (!value || typeof value !== 'object') return;
      if (value.id === grantId) grantSteps.push(value);
      for (const child of Object.values(value)) visit(child);
    }
    visit(record);
    assert.equal(grantSteps.length, 2, 'variant and shared branch retain the stable grant ID');
    const request = { player: f.player, npc: f.npc, npcId: f.npc.getId(),
      variant: {page: 'Jossik', variant: 'initial-dialogue-after-horror-from-the-deep'}, exact: true,
      ...(process.env.JOSSIK_CANONICAL_CONTROL ? {select: () => steps} : {}) };
    PM.emitCustomEvent('npc-dialogue:start', request);
    assert.equal(request.handled, true);
    function reachMenu() {
      for (let i = 0; i < 16 && !MultiChatboxPrompt.getPending(f.player); i++) {
        f.connection.processTurnPackets();
        f.player.getDialogueManager().advance();
      }
      return MultiChatboxPrompt.getPending(f.player);
    }
    assert.deepEqual(reachMenu()?.options, ['Saradomin', 'Zamorak', 'Guthix']);
    async function choose(index) {
      await f.connection.dispatch([{type: 'dialogue_continue',
        widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1}]);
      f.connection.processTurnPackets();
    }
    const index = ['Saradomin', 'Zamorak', 'Guthix'].indexOf(god);
    await choose(index);
    assert.deepEqual(reachMenu()?.options, ['Saradomin', 'Zamorak', 'Guthix', 'I wish it were one of the other gods.']);
    await choose(index);
    for (let i = 0; i < 8; i++) f.player.getDialogueManager().advance();
    assert.equal(f.player.getInventory().getAmount(itemId), 1);
    assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.RUSTY_CASKET), 0);
    assert.equal(f.player.getAttribute('jossik:unlocked-books'), unlockBit);
  });
}

test('refusals use the live messages: the fee line without coins, the incomplete-copy line when one is held (rsprox 930073)',async t=>{
  const f=fixture(t),inv=f.player.getInventory(),said=[];
  const send=f.player.sendMessage.bind(f.player); f.player.sendMessage=(text,...rest)=>{said.push(text);return send(text,...rest);};
  inv.adds(995,4999); rewards(f); await click(f,3);
  assert.deepEqual(said,['Jossik charges 5,000 coins for the books that he salvages.']);
  said.length=0; inv.adds(995,1); await click(f,3); assert.equal(inv.getAmount(12607),1); assert.deepEqual(said,[]);
  await click(f,3); assert.equal(inv.getAmount(12607),1); assert.equal(inv.getAmount(995),0);
  assert.deepEqual(said,['You already have an incomplete copy of that book.']);
});

const godBooks = require('../plugins/items/data/god-books.json').gods;
const rewardGods = ['Saradomin', 'Guthix', 'Zamorak', 'Bandos', 'Armadyl', 'Zaros'];
for (const [index, name] of rewardGods.entries()) {
  const god = godBooks[name];
  for (const [form, id] of [['plain', god.complete], ...god.ornamented.map(({id}) => ['ornamented', id])]) {
    for (const location of ['inventory', 'equipment', 'bank']) {
      test(`Rewards recognises ${name} ${form} book in ${location}`, async t => {
        const f = fixture(t), inv = f.player.getInventory();
        if (location === 'equipment') f.player.getEquipment().setItem(core.Equipment.SHIELD_SLOT, new core.Item(id));
        else (location === 'bank' ? f.player.getBank(4) : inv).adds(id, 1);
        const held = inv.getAmount(god.complete);
        rewards(f);
        assert.equal(f.player.getPacketSender().getVarp(261 + index), 3);
        assert.equal(f.player.getAttribute('jossik:completed-books'), 1 << index);
        assert.equal(f.player.getAttribute('jossik:unlocked-books'), 1 << index);
        await click(f, index);
        assert.equal(inv.getAmount(god.complete), held + 1);
        assert.equal(inv.getAmount(god.damaged), 0);
        assert.equal(inv.getAmount(core.ItemIdentifiers.COINS), 0);
        for (const [other, otherGod] of rewardGods.entries()) {
          if (other !== index) assert.equal(f.player.getPacketSender().getVarp(261 + other), 0, otherGod);
        }
      });
    }
  }
}

test('Rewards ornamented bank ownership respects a full pack and survives removal', async t => {
  const f = fixture(t), god = godBooks.Armadyl, inv = f.player.getInventory(), bank = f.player.getBank(4);
  bank.adds(god.ornamented[0].id, 1);
  for (let i = 0; i < 28; i++) inv.adds(core.ItemIdentifiers.LOGS, 1);
  rewards(f); await click(f, 4);
  assert.equal(inv.getAmount(god.complete), 0);
  assert.equal(inv.getFreeSlots(), 0);
  bank.deleteNumber(god.ornamented[0].id, 1);
  inv.deleteNumber(core.ItemIdentifiers.LOGS, 1);
  await click(f, 4);
  assert.equal(inv.getAmount(god.complete), 1);
  assert.equal(inv.getAmount(god.damaged), 0);
});

test('Rewards leaves an unowned god book at the normal exact purchase cost', async t => {
  const f = fixture(t), inv = f.player.getInventory();
  inv.adds(core.ItemIdentifiers.COINS, 5000);
  for (let i = 0; i < 27; i++) inv.adds(core.ItemIdentifiers.LOGS, 1);
  rewards(f);
  assert.equal(f.player.getPacketSender().getVarp(265), 0);
  await click(f, 4);
  assert.equal(inv.getAmount(core.ItemIdentifiers.COINS), 0);
  assert.equal(inv.getAmount(godBooks.Armadyl.damaged), 1);
  assert.equal(inv.getAmount(godBooks.Armadyl.complete), 0);
});
