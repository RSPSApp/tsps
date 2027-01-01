// Real production plugins/cache, Player/Inventory/PlayerSave and native packets; only the wire is stubbed.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const {before, after, test} = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const {CachePipeline} = require('../dist/game/cache/CachePipeline');
const {PluginManager: PM} = require('../dist/plugins/PluginManager');
const {Player} = require('../dist/game/entity/impl/player/Player');
const {PlayerSession} = require('../dist/net/PlayerSession');
const {ClientConnection} = require('../dist/net/NetworkBuilder');
const {PlayerSave} = require('../dist/game/entity/impl/player/persistence/PlayerSave');
const Common = require('../plugins/minigames/troublebrewing/Common.TroubleBrewing');
const {Game} = require('../plugins/minigames/troublebrewing/Game.TroubleBrewing');
let core, jimmy, next = 5800;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3812, 3027);
  PM.emitServerStartup({});
  const {ShopDefinitionLoader}=require('../dist/game/definition/loader/impl/ShopDefinitionLoader');
  assert.equal(new ShopDefinitionLoader().load(),true); core.ShopManager.initialize();
  jimmy = core.NPC.create(core.NpcIdentifiers.HONEST_JIMMY, new core.Location(3812,3028,0));
  core.World.getNpcs().add(jimmy);
});
after(() => { core.World.getNpcs().remove(jimmy); PM.emitServerShutdown({}); });
function actor(t) {
  const wire = {kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
  const p = new Player(new PlayerSession(wire));
  p.setUsername('brewtest'+next); p.setIndex(next++); p.setRegistered(true);
  p.setLocation(new core.Location(3812,3027,0)); p.needsPlacement=false;
  const c = new ClientConnection(wire); c.player=p;
  const messages=[];
  t.mock.method(p.getPacketSender(),'sendMessage',m=>{messages.push(m);return p.getPacketSender();});
  t.after(()=>{ PM.emitPlayerLogout({player:p,username:p.getUsername()}); p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  return {p,c,messages,inv:p.getInventory()};
}
async function send(f, packet) { await f.c.dispatch([packet]); f.c.processTurnPackets(); }
async function trade(f) {
  await send(f,{type:'npc_option',index:jimmy.getIndex(),clickType:3});
  for(let i=0;i<3;i++){core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process(); core.TaskManager.process();}
  assert.equal(f.p.getInterfaceId(),819,'Trade opens the sourced native omnishop');
  assert.equal(f.p.getAttribute('omnishop:shop'),core.CacheDefinitions.getDbRowId('brew_shop_data'));
}
/** Trade with more than 5,000 pieces: "Are you here for the stuff?" first, then "Yes, I am here for the stuff." */
async function tradeAsked(f) {
  await send(f,{type:'npc_option',index:jimmy.getIndex(),clickType:3});
  for(let i=0;i<3;i++){core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process(); core.TaskManager.process();}
  await choose(f,'Yes, I am here for the stuff.');
  assert.equal(f.p.getInterfaceId(),819,'the stuff is the omnishop');
}
async function buy(f, entry, op=2) {
  const uid=core.CacheDefinitions.getComponentId('omnishop_main:list');
  await send(f,{type:'widget_action',widgetId:uid,groupId:uid>>>16,childId:uid&65535,slot:entry*12,buttonNum:op});
}
function balance(f) { return f.p.getAttribute(Common.PIECES_ATTRIBUTE) ?? 0; }
const tileOf = (p) => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];
/** Every tile a player can walk to from `from` with the doors shut, up to `limit` of them. */
function walkable(from, limit = 400) {
  const seen = new Map([[from.join(), from]]);
  for (const [x, y, z] of seen.values()) {
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      const to = [x + dx, y + dy, z];
      if (!seen.has(to.join()) && core.RegionManager.canMove(x, y, ...to, 1, 1, null)) seen.set(to.join(), to);
    }
    if (seen.size > limit) break;
  }
  return [...seen.values()];
}
async function openDoor(f, team) {
  const [x, y] = Common.WAITING[team].door.split(',').map(Number);
  await send(f, {type:'object_option',id:15984,x,y,clickType:1});
  for (let i = 0; i < 12; i++) { core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process(); core.TaskManager.process(); }
}

test('players wait inside the walled room: they cannot walk out of it, and its door leads back to the lobby', async t => {
  const Lobby = require('../plugins/minigames/troublebrewing/Lobby.TroubleBrewing');
  for (const team of Common.TEAMS) {
    const {spawn, bounds} = Common.WAITING[team];
    const room = walkable(spawn);
    assert.ok(room.length > 50, `${team}: the room has floor (${room.length} tiles)`);
    for (const [x, y] of room) {
      assert.ok(x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY, `${team}: ${x},${y} is in the room`);
      assert.ok(y > Common.ARENA.maxY, 'and none of it is the arena');
    }
    const f = actor(t);
    f.p.moveTo(new core.Location(...spawn)); f.p.needsPlacement = false;
    Lobby.queues[team].add(f.p);
    await openDoor(f, team);
    assert.equal(Lobby.inQueue(f.p), false, `${team}: the door gives up the place`);
    assert.deepEqual(tileOf(f.p), Common.LOBBY_RETURN);
  }
  assert.deepEqual(Common.WAITING.blue.spawn, [3820, 3016, 0], 'where rsprox 1849 tick 399 puts a player');
});

test('a player who teleports out of the waiting room gives up their place: the game leaves them and their items alone', async t => {
  const Lobby = require('../plugins/minigames/troublebrewing/Lobby.TroubleBrewing');
  const Games = require('../plugins/minigames/troublebrewing/Game.TroubleBrewing');
  const red = actor(t), blue = actor(t), second = actor(t);
  t.after(() => Games.current?.finish());
  for (const [f, team] of [[red, 'red'], [blue, 'blue']]) {
    f.p.moveTo(new core.Location(...Common.WAITING[team].spawn)); f.p.needsPlacement = false;
    Lobby.queues[team].add(f.p);
  }
  for (let i = 0; i < Common.START_COUNTDOWN - 5; i++) Lobby.tick();
  assert.equal(Lobby.inQueue(red.p) && Lobby.inQueue(blue.p), true, 'both wait while they stay in their rooms');
  red.p.moveTo(new core.Location(3222, 3218, 0)); red.p.needsPlacement = false;
  red.inv.adds(core.ItemIdentifiers.SHARK, 5);
  for (let i = 0; i < 10; i++) Lobby.tick();
  assert.equal(Lobby.inQueue(red.p), false);
  assert.equal(Games.current, null, 'the countdown stops without a red team');
  assert.deepEqual(tileOf(red.p), [3222, 3218, 0]);
  assert.equal(Lobby.inQueue(blue.p), true, 'the player still in the room keeps their place');
  // Someone else fills the red side: a whole countdown again, and only the two in the rooms play.
  second.p.moveTo(new core.Location(...Common.WAITING.red.spawn)); second.p.needsPlacement = false;
  Lobby.queues.red.add(second.p);
  for (let i = 0; i < Common.START_COUNTDOWN - 1; i++) Lobby.tick();
  assert.equal(Games.current, null);
  Lobby.tick();
  assert.deepEqual([red, blue, second].map((f) => Games.gameOf(f.p) !== null), [false, true, true]);
  assert.deepEqual(tileOf(red.p), [3222, 3218, 0]);
  // While that round runs, a place for the next one is given up the same way.
  const wait = () => { red.p.moveTo(new core.Location(...Common.WAITING.red.spawn)); red.p.needsPlacement = false; Lobby.queues.red.add(red.p); };
  wait(); Lobby.tick();
  assert.equal(Lobby.inQueue(red.p), true);
  red.p.moveTo(new core.Location(3222, 3218, 0)); red.p.needsPlacement = false;
  Lobby.tick();
  assert.equal(Lobby.inQueue(red.p), false);
  // One who logs out before the next tick stays where the teleport put them; one still in the room goes to the lobby.
  wait(); red.p.moveTo(new core.Location(3222, 3218, 0));
  PM.emitPlayerLogout({player: red.p, username: red.p.getUsername()});
  assert.deepEqual([tileOf(red.p), Lobby.inQueue(red.p)], [[3222, 3218, 0], false]);
  wait();
  PM.emitPlayerLogout({player: red.p, username: red.p.getUsername()});
  assert.deepEqual([tileOf(red.p), Lobby.inQueue(red.p)], [Common.LOBBY_RETURN, false]);
});

test('a player saved in a waiting room by a server stop is back in the lobby at login, with their items', async t => {
  const Lobby = require('../plugins/minigames/troublebrewing/Lobby.TroubleBrewing');
  for (const team of Common.TEAMS) {
    const f = actor(t);
    f.inv.adds(core.ItemIdentifiers.LOGS, 1);
    f.p.moveTo(new core.Location(...Common.WAITING[team].spawn)); f.p.needsPlacement = false;
    PM.emitPlayerLogin({player: f.p, username: f.p.getUsername()});
    assert.deepEqual(tileOf(f.p), Common.LOBBY_RETURN, team);
    assert.equal(f.inv.getAmount(core.ItemIdentifiers.LOGS), 1);
    // Anyone who gets in without a place in the queue can use the door too.
    f.p.moveTo(new core.Location(...Common.WAITING[team].spawn)); f.p.needsPlacement = false;
    assert.equal(Lobby.inQueue(f.p), false);
    await openDoor(f, team);
    assert.deepEqual(tileOf(f.p), Common.LOBBY_RETURN, `${team}: by the door`);
  }
  const outside = actor(t);
  outside.p.moveTo(new core.Location(3802, 3013, 0)); outside.p.needsPlacement = false;
  PM.emitPlayerLogin({player: outside.p, username: outside.p.getUsername()});
  assert.deepEqual(tileOf(outside.p), [3802, 3013, 0], 'the ground beside the building is the open island');
});

test('round award and old saved balance buy a cache-priced reward through native Trade', async t => {
  const f=actor(t); f.p.setAttribute(Common.PIECES_ATTRIBUTE,455);
  f.p.setLocation(new core.Location(...Common.BASE.red.spawn)); // a member stands in the arena
  const game=new Game({red:[f.p],blue:[]}); game.stateOf('red').score=1; game.addContribution(f.p,55);
  // Controlled checkpoint: run the real final round tick, not a second reward implementation.
  game.elapsed=Common.GAME_TICKS-1; game.tick(); game.finish();
  assert.equal(balance(f),520,'10 per bottle +55 contribution, awarded only once');
  assert.equal(f.inv.getAmount(core.ItemIdentifiers.PIECES_OF_EIGHT),0,'currency remains account based');
  f.p.needsPlacement=false;
  await trade(f); await buy(f,1);
  assert.equal(f.inv.getAmount(core.ItemIdentifiers.BLUE_TRICORN_HAT),1);
  assert.equal(balance(f),20,'exact cache price500');
  assert.equal(f.p.getPacketSender().getVarp(core.CacheDefinitions.getVarpId('brew_pieces')),20);
  await buy(f,1); assert.equal(balance(f),20); assert.equal(f.inv.getAmount(core.ItemIdentifiers.BLUE_TRICORN_HAT),1);
});

async function count(f, slot=f.inv.getSlotForItemId(core.ItemIdentifiers.PIECES_OF_EIGHT)) {
  await send(f,{type:'inventory_action',widgetId:149<<16,slot,itemId:core.ItemIdentifiers.PIECES_OF_EIGHT,option:'Count',optionIndex:1});
}
function close(f) { f.p.getPacketSender().sendInterfaceRemoval(); }
function reload(t,f) {
  let codec;
  require('../plugins/persistence/JsonPlayerPersistence.plugin').register({
    getSkillManager:()=>require('../dist/game/content/skill/SkillManager').SkillManager,
    setPlayerPersistence:p=>{codec=p;},log() {},
  });
  const data=JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.p),codec.replacer.bind(codec)),codec.reviver.bind(codec));
  const g=actor(t); codec.hydratePlayerSave(data).applyToPlayer(g.p);
  g.p.setRegistered(true); g.p.needsPlacement=false;
  PM.emitPlayerLogin({player:g.p,username:g.p.getUsername(),isNewAccount:false});
  return g;
}
test('earned balance and reward survive JSON save/relogin without another award or item credit', async t => {
  const f=actor(t); f.p.setAttribute(Common.PIECES_ATTRIBUTE,65);
  await trade(f); await buy(f,27); assert.equal(balance(f),15); assert.equal(f.inv.getAmount(core.ItemIdentifiers.THE_STUFF),1);
  close(f); const g=reload(t,f); await trade(g); await buy(g,27);
  assert.equal(balance(g),15); assert.equal(g.inv.getAmount(core.ItemIdentifiers.THE_STUFF),1);
  assert.equal(g.inv.getAmount(core.ItemIdentifiers.PIECES_OF_EIGHT),0);
  assert.equal(g.p.getPacketSender().getVarp(core.CacheDefinitions.getVarpId('brew_pieces')),15);
  const h=reload(t,g); assert.equal(balance(h),15); assert.equal(h.inv.getAmount(core.ItemIdentifiers.THE_STUFF),1);
});
test('full inventory refuses reward delivery without spending; freeing one slot permits one bulk unit', async t => {
  const f=actor(t); f.p.setAttribute(Common.PIECES_ATTRIBUTE,1000);
  for(let i=0;i<28;i++)f.inv.add(new core.Item(core.ItemIdentifiers.RAKE),false);
  await trade(f); await buy(f,1); await buy(f,1);
  assert.equal(balance(f),1000); assert.equal(f.inv.getAmount(core.ItemIdentifiers.BLUE_TRICORN_HAT),0);
  assert.ok(f.messages.includes("You don't have enough inventory space."));
  f.inv.deleteAtSlot(0,1); await buy(f,1,3);
  assert.equal(balance(f),500); assert.equal(f.inv.getAmount(core.ItemIdentifiers.BLUE_TRICORN_HAT),1);
});
test('round reward and Count cannot lose currency to a full inventory or an existing capped coin stack', async t => {
  const f=actor(t),id=core.ItemIdentifiers.PIECES_OF_EIGHT,CAP=0x7fffffff;
  f.p.setAttribute(Common.PIECES_ATTRIBUTE,CAP-1); f.inv.add(new core.Item(id,CAP),false);
  for(let i=0;i<27;i++)f.inv.add(new core.Item(core.ItemIdentifiers.RAKE),false);
  assert.equal(f.inv.getAddableAmount(new core.Item(id,1)),0);
  const game=new Game({red:[f.p],blue:[]}); game.stateOf('red').score=1; game.addContribution(f.p,55); game.finish();
  assert.equal(balance(f),CAP+64); assert.equal(f.inv.getAmount(id),CAP);
  f.p.needsPlacement=false; await count(f); assert.equal(balance(f),2*CAP+64); assert.equal(f.inv.getAmount(id),0);
  const g=reload(t,f); assert.equal(balance(g),2*CAP+64); assert.equal(g.inv.getAmount(id),0);
});
test('Count converts a bank-returned genuine stack once, adds to legacy balance, and survives two relogs', async t => {
  const f=actor(t),id=core.ItemIdentifiers.PIECES_OF_EIGHT;
  f.p.setAttribute(Common.PIECES_ATTRIBUTE,40); f.inv.add(new core.Item(id,35),false);
  f.p.getBank(0).open(); core.Bank.deposit(f.p,id,f.inv.getSlotForItemId(id),35,false);
  assert.equal(f.inv.getAmount(id),0);
  core.Bank.withdraw(f.p,id,f.p.getBank(0).getSlotForItemId(id),35,0); close(f);
  await count(f); await count(f,0);
  assert.equal(balance(f),75); assert.equal(f.inv.getAmount(id),0);
  const g=reload(t,f); assert.equal(balance(g),75); assert.equal(g.inv.getAmount(id),0);
  await trade(g); await buy(g,27); assert.equal(balance(g),25);
  const h=reload(t,g); assert.equal(balance(h),25); assert.equal(h.inv.getAmount(id),0);
});
test('Count refuses preset and restricted stacks while a genuine stack of the same id still converts', async t => {
  for(const meta of [{preset:true},{untradeable:true},{unbankable:true}]) {
    const f=actor(t),id=core.ItemIdentifiers.PIECES_OF_EIGHT;
    f.inv.add(new core.Item(id,200,meta),false); f.inv.add(new core.Item(id,30),false);
    await count(f,0); assert.equal(balance(f),0); assert.equal(f.inv.getItems()[0].getAmount(),200);
    await count(f,1); assert.equal(balance(f),30); assert.equal(f.inv.getAmount(id),200);
    const g=reload(t,f); await count(g,0); assert.equal(balance(g),30); assert.deepEqual(g.inv.getItems()[0].getMeta(),meta);
  }
});
test('legacy balances above the wire limit stay spendable and physical currency cannot also pay', async t => {
  const f=actor(t),CAP=0x7fffffff,id=core.ItemIdentifiers.PIECES_OF_EIGHT;
  f.p.setAttribute(Common.PIECES_ATTRIBUTE,CAP+100); f.inv.add(new core.Item(id,500),false);
  await tradeAsked(f); await buy(f,1); assert.equal(balance(f),CAP-400); assert.equal(f.inv.getAmount(id),500);
  close(f); await count(f); assert.equal(balance(f),CAP+100); assert.equal(f.inv.getAmount(id),0);
  const g=reload(t,f); assert.equal(balance(g),CAP+100);
  assert.equal(g.p.getPacketSender().getVarp(core.CacheDefinitions.getVarpId('brew_pieces')),CAP);
});
test('cache stock prices cover all rewards; legacy shop callers redirect and closing invalidates native buys', async t => {
  const f=actor(t); f.p.setAttribute(Common.PIECES_ATTRIBUTE,1000);
  core.ShopManager.open(f.p,1448); assert.equal(f.p.getInterfaceId(),819);
  await buy(f,1); assert.equal(balance(f),500); close(f); await buy(f,1); assert.equal(balance(f),500);
  const shop=core.CacheDefinitions.getDbRow(core.CacheDefinitions.getDbRowId('brew_shop_data'));
  const column=(table,name)=>core.CacheDefinitions.getDbColumn(core.CacheDefinitions.getDbTableId(table),name);
  const rows=shop.column(column('omnishop_shop_data','omnishop_shop_stock'));
  assert.equal(rows.length,30);
  const prices=rows.map(id=>core.CacheDefinitions.getDbRow(Number(id)).column(column('omnishop_stock_data','omnishop_stock_cost'))[1]);
  assert.deepEqual(prices,[...Array(7).fill([1000,500,1000]).flat(),2000,2000,3000,4000,5000,6000,50,20,20]);
});

// Wiki (Transcript:Honest Jimmy): Talk-To is his conversation, where a medium clue scroll ("maps") costs 5,000
// pieces of eight; the cache's Join-Team (op4, rsprox 227/01849) joins the game.
const {MultiChatboxPrompt}=require('../dist/game/model/menu/MultiChatboxPrompt');
async function walkTicks(f){for(let i=0;i<3;i++){core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process(); core.TaskManager.process();}}
async function nextLine(f){await send(f,{type:'dialogue_continue',widgetId:(f.p.getPacketSender().getChatboxGroupId()<<16)|5,childIndex:-1});}
async function choose(f,text){
  for(let n=0;!MultiChatboxPrompt.getPending(f.p)&&n<30;n++){assert.ok(f.p.getDialogueManager().getCurrent(),`dialogue ended before ${text}`);await nextLine(f);}
  const prompt=MultiChatboxPrompt.getPending(f.p);
  assert.ok(prompt?.options.includes(text),`${text}: ${JSON.stringify(prompt?.options)}`);
  await send(f,{type:'dialogue_continue',widgetId:MultiChatboxPrompt.OPTIONS_WIDGET_ID,childIndex:prompt.options.indexOf(text)+1});
}
async function finish(f){for(let n=0;f.p.getDialogueManager().getCurrent()&&n<30;n++)await nextLine(f);}
async function buyMap(f){
  await send(f,{type:'npc_option',index:jimmy.getIndex(),clickType:1}); await walkTicks(f);
  assert.ok(f.p.getDialogueManager().getCurrent(),'Talk-To opens his conversation');
  await choose(f,'I hear you are the man to talk to about maps.');
}
const MEDIUM=()=>core.ItemIdentifiers.CLUE_SCROLL_MEDIUM_;
const mediums=f=>f.inv.getAmount(MEDIUM())+f.inv.getAmount(core.ItemIdentifiers.SCROLL_BOX_MEDIUM_);
test('Talk-To sells a medium clue for exactly 5,000 pieces of eight and does not join the game', async t => {
  const f=actor(t); f.p.setAttribute(Common.PIECES_ATTRIBUTE,5000);
  await buyMap(f); await choose(f,'Yes'); await finish(f);
  assert.equal(mediums(f),1,'one medium clue (or its scroll box) is handed over');
  assert.equal(balance(f),0,'exactly 5,000 pieces of eight are spent');
  assert.equal(f.p.getPacketSender().getVarp(core.CacheDefinitions.getVarpId('brew_pieces')),0);
  const Lobby=require('../plugins/minigames/troublebrewing/Lobby.TroubleBrewing');
  assert.equal(Lobby.inQueue(f.p),false,'Talk-To does not join the game');
});
test('below 5,000 pieces his "maps" line leads to the shop offer, and nothing is sold', async t => {
  const f=actor(t); f.p.setAttribute(Common.PIECES_ATTRIBUTE,4999);
  await buyMap(f);
  for(let n=0;!MultiChatboxPrompt.getPending(f.p)&&n<30;n++)await nextLine(f);
  assert.deepEqual(MultiChatboxPrompt.getPending(f.p)?.options,['Yes, what are you selling?','No.']);
  await choose(f,'No.'); await finish(f);
  assert.equal(mediums(f),0); assert.equal(balance(f),4999);
});
test('a full inventory keeps the 5,000 pieces of eight and gives no clue', async t => {
  const f=actor(t); f.p.setAttribute(Common.PIECES_ATTRIBUTE,6000);
  for(let i=0;i<28;i++)f.inv.add(new core.Item(core.ItemIdentifiers.RAKE),false);
  await buyMap(f); await choose(f,'Yes'); await finish(f);
  assert.equal(mediums(f),0); assert.equal(balance(f),6000);
  assert.ok(f.messages.includes("You don't have enough inventory space."));
});
// Wiki (Transcript:Honest Jimmy), "Right-Click Trade option with more than 5,000 Pieces of Eight".
test('Trade with more than 5,000 pieces asks "Are you here for the stuff?"; at 5,000 it opens the shop', async t => {
  const f=actor(t); f.p.setAttribute(Common.PIECES_ATTRIBUTE,5001);
  await send(f,{type:'npc_option',index:jimmy.getIndex(),clickType:3}); await walkTicks(f);
  assert.notEqual(f.p.getInterfaceId(),819,'no shop before the answer');
  for(let n=0;!MultiChatboxPrompt.getPending(f.p)&&n<30;n++)await nextLine(f);
  assert.deepEqual(MultiChatboxPrompt.getPending(f.p)?.options,
    ['Yes, I am here for the stuff.','What stuff is this again?.','I hear you are the man to talk to about maps.']);
  await choose(f,'I hear you are the man to talk to about maps.'); await choose(f,'Yes'); await finish(f);
  assert.equal(mediums(f),1,'his maps line sells the clue as Talk-To does'); assert.equal(balance(f),1);
  close(f);
  const g=actor(t); g.p.setAttribute(Common.PIECES_ATTRIBUTE,5001); await tradeAsked(g);
  const h=actor(t); h.p.setAttribute(Common.PIECES_ATTRIBUTE,5000); await trade(h);
});
test('Join-Team (op4) still takes a ready player into a waiting room', async t => {
  const f=actor(t);
  const Lobby=require('../plugins/minigames/troublebrewing/Lobby.TroubleBrewing');
  t.mock.method(Common.api,'emitCustomEvent',(name,request)=>{ if(name==='quest:is-complete'){request.complete=true;return;} return PM.emitCustomEvent(name,request); });
  f.p.getSkillManager().setMaxLevel(core.Skill.COOKING,40,false).setCurrentLevel(core.Skill.COOKING,40,false);
  await send(f,{type:'npc_option',index:jimmy.getIndex(),clickType:4}); await walkTicks(f);
  assert.equal(Lobby.inQueue(f.p),true,'Join-Team joins');
  for(const team of Common.TEAMS)Lobby.queues[team].delete(f.p);
});
