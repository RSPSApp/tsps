// Run after `yarn build`: node --test tests/tourist-trap-dart.test.cjs
//
// Feathers on the prototype dart tip, through a real inventory_use_on. The item-on-item event carries usedItemId and
// usedWithItemId; a stub of the event can pass with other names. Bots off. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const STAGE_DART_TIP = 14;
const STAGE_PROTOTYPE_DART = 15;

let core;
let next = 7500;

before(async () => {
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // keeps the shared save file out of it
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3170, 3046);
  PM.emitServerStartup({ timestamp: Date.now() });
});
after(() => PM.emitServerShutdown({}));

const quest = () => QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "the_tourist_trap");

/** A player at the dart stage holding `first` in slot 0 and `second` in slot 1, using slot 0 on slot 1. */
async function use(t, first, second) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("touristqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(3222, 3218, 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  quest().setStage(p, STAGE_DART_TIP);
  t.mock.method(Math, "random", () => 0); // the Fletching roll succeeds
  p.getSkillManager().setMaxLevels(core.Skill.FLETCHING, 99, false);
  p.getSkillManager().setCurrentLevels(core.Skill.FLETCHING, 99, false);
  p.getInventory().setItem(0, new core.Item(first[0], first[1]));
  p.getInventory().setItem(1, new core.Item(second[0], second[1]));
  const seen = [];
  const real = PM.emitItemOnItem;
  t.mock.method(PM, "emitItemOnItem", (event, ...rest) => {
    seen.push(event);
    return real.call(PM, event, ...rest);
  });
  await c.dispatch([{ type: "inventory_use_on", slot: 0, itemId: first[0], target: { kind: "inventory", slot: 1 } }]);
  c.processTurnPackets();
  assert.equal(seen.length, 1, "the use reached the plugins");
  assert.equal(seen[0].usedItemId, first[0]);
  assert.equal(seen[0].usedWithItemId, second[0]);
  return { p, event: seen[0] };
}

function assertDart(p, event, I) {
  assert.equal(p.getInventory().getAmount(I.PROTOTYPE_DART), 1, "the real use makes the dart");
  assert.equal(p.getInventory().getAmount(I.FEATHER), 0, "the feathers are spent");
  assert.equal(p.getInventory().getAmount(I.PROTOTYPE_DART_TIP), 0, "the tip is spent");
  assert.equal(event.handled, true);
  assert.equal(quest().getStage(p), STAGE_PROTOTYPE_DART);
}

test("The Tourist Trap: feathers on the prototype dart tip make the dart", async (t) => {
  const I = core.ItemIdentifiers;
  const { p, event } = await use(t, [I.FEATHER, 10], [I.PROTOTYPE_DART_TIP, 1]);
  assertDart(p, event, I);
});

test("The Tourist Trap: the tip on the feathers makes the dart too", async (t) => {
  const I = core.ItemIdentifiers;
  const { p, event } = await use(t, [I.PROTOTYPE_DART_TIP, 1], [I.FEATHER, 10]);
  assertDart(p, event, I);
});

test("control: feathers on something else make no dart and move no stage", async (t) => {
  const I = core.ItemIdentifiers;
  const { p } = await use(t, [I.FEATHER, 10], [I.BRONZE_BAR, 1]);
  assert.equal(p.getInventory().getAmount(I.PROTOTYPE_DART), 0);
  assert.equal(p.getInventory().getAmount(I.FEATHER), 10);
  assert.equal(quest().getStage(p), STAGE_DART_TIP);
});


const PERMISSION = "the-tourist-trap:tent-permission";
const SHABIM = 4637, GUARD = 4639;
const PERMISSION_LINE = "You have the plans and all the items needed. You should be able to complete the item on your own. Please bring me the item when it is finished.";
const MISSING = [
  ["If the player is missing the bronze bar, feathers, and hammer:", 7],
  ["If the player is missing the bronze bar and feathers:", 3],
  ["If the player is missing the feathers and hammer:", 6],
  ["If the player is missing the bronze bar and hammer:", 5],
  ["If the player is missing the feathers:", 2],
  ["If the player is missing the bronze bar:", 1],
  ["If the player is missing the hammer:", 4],
];

function tentActor(t, stage=12, x=3173, y=3026) {
  const channel = {kind:'test',remoteAddress:'127.0.0.1',isOpen:()=>true,send:()=>true,close(){},onData(){},onError(){},onClose(){}};
  const p = new Player(new PlayerSession(channel));p.setIndex(next++);p.setUsername('tentqa'+next);p.setRegistered(true);
  p.setLocation(new core.Location(x,y,0));p.needsPlacement=false;
  p.setAttribute('the-tourist-trap:stage-version',1);quest().setStage(p,stage);
  const c=new ClientConnection(channel);c.player=p;const messages=[],npcs=[];
  t.mock.method(p,'sendMessage',m=>messages.push(m));
  t.after(()=>{npcs.forEach(n=>core.World.getNpcs().remove(n));PM.emitPlayerLogout({player:p});p.setRegistered(false);core.TaskManager.cancelTasks(p);core.TaskManager.cancelTasks(p.getIndex());});
  return {p,c,messages,npcs};
}
function supplies(f, missing=0) {
  const I=core.ItemIdentifiers,inv=f.p.getInventory();inv.resetItems();
  inv.adds(I.TECHNICAL_PLANS,1);
  if(!(missing&1))inv.adds(I.BRONZE_BAR,1);
  if(!(missing&2))inv.adds(I.FEATHER,10);
  if(!(missing&4))inv.adds(I.HAMMER,1);
}
function tickTent(f,n=1) {
  while(n--){core.World.processCycle=(core.World.processCycle+1)&0x7fffffff;f.c.processTurnPackets();core.TaskManager.processWalkTo(f.p.getIndex());const q=f.p.getMovementQueue();q.beginCycle();q.processEntityPursuit();if(q.hasPendingWork())q.process();core.TaskManager.process();f.p.needsPlacement=false;}
}
async function packet(f,p,n=1) {await f.c.dispatch([p]);tickTent(f,n);}
function tentNpc(f,id,x,y){const n=core.NPC.create(id,new core.Location(x,y,0));assert.equal(core.World.getNpcs().add(n),true);f.npcs.push(n);return n;}
async function permissionConversation(f) {
  const n=tentNpc(f,SHABIM,3173,3025);
  await packet(f,{type:'npc_option',index:n.getIndex(),clickType:1},2);
  for(let i=0;i<50;i++){
    const pending=core.MultiChatboxPrompt.getPending(f.p),current=f.p.getDialogueManager().getCurrent();
    if(pending){
      const options=pending.options.map(o=>o.text??o),choice=options.findIndex(s=>/^Yes, I.m (very interested|kind of curious)/.test(s));
      assert.ok(choice>=0,JSON.stringify(options));
      await packet(f,{type:'dialogue_continue',widgetId:core.OptionDialogue.OPTIONS_WIDGET_ID,childIndex:choice+1});
    }else if(current){const group=f.p.getPacketSender().getChatboxGroupId();await packet(f,{type:'dialogue_continue',widgetId:(group<<16)|([217,231].includes(group)?5:group===229?4:0),childIndex:-1});}
    else break;
  }
}
async function finishTentDialogue(f) {
  for (let i=0;i<6 && f.p.getDialogueManager().getCurrent();i++) {
    const group=f.p.getPacketSender().getChatboxGroupId();
    await packet(f,{type:'dialogue_continue',widgetId:(group<<16)|([217,231].includes(group)?5:group===229?4:0),childIndex:-1});
  }
  tickTent(f,5);
}
async function chooseForge(f, yes) {
  for (let i=0;i<8;i++) {
    if(core.MultiChatboxPrompt.getPending(f.p)){
      await packet(f,{type:'dialogue_continue',widgetId:core.OptionDialogue.OPTIONS_WIDGET_ID,childIndex:yes?1:2});
      await finishTentDialogue(f);
      return;
    }
    const group=f.p.getPacketSender().getChatboxGroupId();
    await packet(f,{type:'dialogue_continue',widgetId:(group<<16)|(group===229?4:[217,231].includes(group)?5:0),childIndex:-1});
  }
  assert.fail('anvil did not offer the crafting choice');
}
function watchVariants(t) {
  const seen=[];
  const emit=PM.emitCustomEvent;
  t.mock.method(PM,'emitCustomEvent',function(name,event) {
    if ((name==='npc-dialogue:line' || name==='npc-dialogue:action') && event.playing) seen.push(event.playing.variant);
    return emit.call(PM,name,event);
  });
  return seen;
}
const doorPacket=()=>({type:'object_option',id:2700,x:3169,y:3046,clickType:1});
const pos=f=>[f.p.getLocation().getX(),f.p.getLocation().getY()];

for(let mask=0;mask<8;mask++)test('Al Shabim material branches match exact missing mask '+mask,t=>{
  const f=tentActor(t);supplies(f,mask);
  for(const [text,expected]of MISSING)assert.equal(PM.emitNpcDialogueCondition({player:f.p,npcId:SHABIM,text}),mask===expected,text);
  assert.equal(PM.emitNpcDialogueCondition({player:f.p,npcId:SHABIM,text:'Unrelated condition'}),null);
});
test('nine feathers are insufficient and another NPC does not acquire Shabim material checks',t=>{
  const f=tentActor(t);supplies(f);f.p.getInventory().deleteNumber(core.ItemIdentifiers.FEATHER,1);
  assert.equal(PM.emitNpcDialogueCondition({player:f.p,npcId:SHABIM,text:MISSING[4][0]}),true);
  assert.equal(PM.emitNpcDialogueCondition({player:f.p,npcId:GUARD,text:MISSING[4][0]}),null);
});
test('actual Al Shabim dialogue with supplies grants tent permission without consuming them or changing stage',async t=>{
  const f=tentActor(t);supplies(f);const before=f.p.getInventory().getItems().map(i=>i?[i.getId(),i.getAmount()]:null);
  await permissionConversation(f);
  assert.equal(f.p.getAttribute(PERMISSION),true);assert.equal(quest().getStage(f.p),12);
  assert.deepEqual(f.p.getInventory().getItems().map(i=>i?[i.getId(),i.getAmount()]:null),before);
});
test('missing supplies keep the actual conversation from granting permission',async t=>{
  const f=tentActor(t);supplies(f,2);await permissionConversation(f);assert.notEqual(f.p.getAttribute(PERMISSION),true);
});
test('permission rechecks supplies on continue and ignores other NPCs and quest stages',t=>{
  const f=tentActor(t);supplies(f);let e={player:f.p,npcId:SHABIM,text:PERMISSION_LINE,step:{npc:PERMISSION_LINE}};PM.emitCustomEvent('npc-dialogue:line',e);assert.equal(typeof e.after,'function');
  f.p.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_BAR,1);e.after();assert.notEqual(f.p.getAttribute(PERMISSION),true);
  supplies(f);quest().setStage(f.p,30);e.after();assert.notEqual(f.p.getAttribute(PERMISSION),true);
  const unrelated={player:f.p,npcId:GUARD,text:PERMISSION_LINE,step:{npc:PERMISSION_LINE}};PM.emitCustomEvent('npc-dialogue:line',unrelated);assert.equal(unrelated.after,undefined);
});
test('the cache tent door walks both ways, the guard responds without taking the plans, and the real anvil makes a tip',async t=>{
  const seen=watchVariants(t), f=tentActor(t);supplies(f);await permissionConversation(f);assert.equal(f.p.getAttribute(PERMISSION),true);
  f.p.setLocation(new core.Location(3169,3045,0));const guard=tentNpc(f,GUARD,3170,3045);
  await packet(f,{type:'item_on_npc',targetIndex:guard.getIndex(),itemId:core.ItemIdentifiers.TECHNICAL_PLANS,slot:f.p.getInventory().getSlotForItemId(core.ItemIdentifiers.TECHNICAL_PLANS),widgetId:149<<16},2);
  assert.ok(seen.includes('standard-dialogue-if-the-player-has-not-completed-the-tourist-trap'));await finishTentDialogue(f);assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.TECHNICAL_PLANS),1);
  await packet(f,doorPacket(),5);assert.deepEqual(pos(f),[3169,3045]);await finishTentDialogue(f);assert.deepEqual(pos(f),[3169,3046]);assert.equal(f.p.getMovementQueue().isMovementBlocked(),false);
  t.mock.method(Math,'random',()=>0);f.p.getSkillManager().setMaxLevels(core.Skill.SMITHING,99,false);f.p.getSkillManager().setCurrentLevels(core.Skill.SMITHING,99,false);
  await packet(f,{type:'item_on_object',objectId:2672,x:3171,y:3048,itemId:core.ItemIdentifiers.BRONZE_BAR,slot:f.p.getInventory().getSlotForItemId(core.ItemIdentifiers.BRONZE_BAR),widgetId:149<<16},20);
  await chooseForge(f,true);assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.PROTOTYPE_DART_TIP),1);assert.equal(quest().getStage(f.p),14);
  f.p.setLocation(new core.Location(3169,3046,0));f.p.setAttribute(PERMISSION,false);quest().setStage(f.p,30);
  await packet(f,doorPacket(),5);assert.deepEqual(pos(f),[3169,3045],'exit always remains available');
});
test('tent and anvil reject a player holding plans without permission',async t=>{
  const seen=watchVariants(t), f=tentActor(t,12,3169,3045);supplies(f);await packet(f,doorPacket(),5);assert.deepEqual(pos(f),[3169,3045]);assert.ok(seen.includes('the-quest-for-tenti-s-walk-through-tent-door-without-permission'));await finishTentDialogue(f);
  f.p.setLocation(new core.Location(3171,3047,0));await packet(f,{type:'object_option',id:2672,x:3171,y:3048,clickType:1},3);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.PROTOTYPE_DART_TIP),0);assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.BRONZE_BAR),1);
});
test('permission does not permit entry without plans or after completion; legacy tip-stage saves can re-enter',async t=>{
  const f=tentActor(t,12,3169,3045);supplies(f);f.p.setAttribute(PERMISSION,true);f.p.getInventory().deleteNumber(core.ItemIdentifiers.TECHNICAL_PLANS,1);
  await packet(f,doorPacket(),4);assert.deepEqual(pos(f),[3169,3045]);
  await finishTentDialogue(f);supplies(f);quest().setStage(f.p,30);await packet(f,doorPacket(),4);assert.deepEqual(pos(f),[3169,3045]);
  await finishTentDialogue(f);quest().setStage(f.p,14);f.p.setAttribute(PERMISSION,false);await packet(f,doorPacket(),5);assert.deepEqual(pos(f),[3169,3045]);await finishTentDialogue(f);assert.deepEqual(pos(f),[3169,3046]);
});
test('the curtain opens while crossing, closes again and allows a direct diagonal exit',async t=>{
  const f=tentActor(t,12,3170,3046), changes=[], sounds=[];
  const swap=core.ObjectManager.replaceInPlace;
  t.mock.method(core.ObjectManager,'replaceInPlace',function(old,next){
    if(old.getLocation().getX()===3169 && old.getLocation().getY()===3046) changes.push([old.getId(),next.getId()]);
    return swap.call(this,old,next);
  });
  t.mock.method(f.p.getPacketSender(),'sendSoundEffect',id=>sounds.push(id));
  const openId=core.CacheDefinitions.getLocId('bedabin_tentdoor_open');
  await f.c.dispatch([doorPacket()]);
  const visited=[];
  for(let i=0;i<5;i++){tickTent(f);visited.push(pos(f));}
  assert.deepEqual(changes,[[2700,openId],[openId,2700]], JSON.stringify({sounds,visited}));
  assert.deepEqual(sounds,[59]);
  assert.equal(visited.some(([x,y])=>x===3169&&y===3046),false);
  assert.deepEqual(pos(f),[3169,3045]);
});
test('guard Talk-to uses shipped dialogue for active and completed quests',async t=>{
  const seen=watchVariants(t), f=tentActor(t,12,3170,3044),guard=tentNpc(f,GUARD,3170,3045);
  const talk=()=>packet(f,{type:'npc_option',index:guard.getIndex(),clickType:1},2);
  await talk();
  assert.ok(seen.includes('the-quest-for-tenti-s-talking-to-bedabin-nomad-guard-without-permission-to-enter-tent'));
  await finishTentDialogue(f);
  quest().setStage(f.p,30);
  await talk();
  assert.ok(seen.includes('standard-dialogue-if-the-player-has-completed-the-tourist-trap'));
});
test('permission is checked again before the final tent-door movement',async t=>{
  const f=tentActor(t,12,3169,3045);supplies(f);f.p.setAttribute(PERMISSION,true);
  await packet(f,doorPacket(),3);
  f.p.getInventory().deleteNumber(core.ItemIdentifiers.TECHNICAL_PLANS,1);
  await finishTentDialogue(f);
  assert.deepEqual(pos(f),[3169,3045]);
});
test('remote, wrong-plane and movement-blocked tent uses never force a crossing',t=>{
  const f=tentActor(t);supplies(f);f.p.setAttribute(PERMISSION,true);
  const event=()=>({player:f.p,objectId:2700,definition:core.ObjectDefinition.forId(2700),clickType:1,location:{x:3169,y:3046,z:0},handled:false});
  const start=pos(f);PM.emitObjectInteraction(event());tickTent(f,5);assert.deepEqual(pos(f),start);
  f.p.setLocation(new core.Location(3169,3045,1));PM.emitObjectInteraction(event());tickTent(f,5);assert.equal(f.p.getLocation().getZ(),1);
  f.p.setLocation(new core.Location(3169,3045,0));f.p.getMovementQueue().setBlockMovement(true);PM.emitObjectInteraction(event());tickTent(f,5);assert.deepEqual(pos(f),[3169,3045]);assert.equal(f.p.getMovementQueue().isMovementBlocked(),true);
});

test('anvil Use is informational and the plans open a cancellable crafting choice',async t=>{
  const seen=watchVariants(t), f=tentActor(t,12,3171,3047), I=core.ItemIdentifiers;
  supplies(f);f.p.setAttribute(PERMISSION,true);f.p.getSkillManager().setMaxLevels(core.Skill.SMITHING,99,false);f.p.getSkillManager().setCurrentLevels(core.Skill.SMITHING,99,false);
  await packet(f,{type:'object_option',id:2672,x:3171,y:3048,clickType:1},3);
  assert.ok(seen.includes('the-quest-for-tenti-s-using-the-experimental-anvil'));
  assert.equal(f.p.getInventory().getAmount(I.PROTOTYPE_DART_TIP),0);
  await finishTentDialogue(f);
  await packet(f,{type:'item_on_object',objectId:2672,x:3171,y:3048,itemId:I.TECHNICAL_PLANS,slot:f.p.getInventory().getSlotForItemId(I.TECHNICAL_PLANS),widgetId:149<<16},3);
  await chooseForge(f,false);
  assert.equal(f.p.getInventory().getAmount(I.BRONZE_BAR),1);
  assert.equal(f.p.getInventory().getAmount(I.PROTOTYPE_DART_TIP),0);
});

test('the male slave introduces himself even when the new player already has desert clothes',async t=>{
  const f=tentActor(t,4,3300,3021),I=core.ItemIdentifiers;
  f.p.getEquipment().setItem(core.Equipment.BODY_SLOT,new core.Item(I.DESERT_SHIRT,1));
  f.p.getEquipment().setItem(core.Equipment.LEG_SLOT,new core.Item(I.DESERT_ROBE,1));
  f.p.getEquipment().setItem(core.Equipment.FEET_SLOT,new core.Item(I.DESERT_BOOTS,1));
  const npc=tentNpc(f,6232,3300,3020),lines=[];const emit=PM.emitCustomEvent;
  t.mock.method(PM,'emitCustomEvent',function(name,e){if(name==='npc-dialogue:line')lines.push(e.text);return emit.call(PM,name,e);});
  await packet(f,{type:'npc_option',index:npc.getIndex(),clickType:1},3);
  assert.ok(lines.some(x=>x.includes('new \'recruit\'')),JSON.stringify(lines));
  assert.equal(quest().getStage(f.p),4);
});
test('the slave resumes his trade only after actually offering it, and lost-clothes recovery remains',t=>{
  const f=tentActor(t,4),id=core.NpcIdentifiers.MALE_SLAVE;
  const variant=()=>PM.emitNpcDialogueVariant({player:f.p,npcId:id});
  assert.equal(variant(),'inside-the-camp-talking-to-male-slave-by-the-mine-door-entrance');
  const line={player:f.p,npcId:id,text:"You're either incredibly brave or incredibly stupid. But what would I wear if you take my clothes? Get me some nice desert clothes and I'll think about it?"};
  line.step={npc:line.text};
  PM.emitCustomEvent('npc-dialogue:line',line);assert.equal(typeof line.after,'function');line.after();
  assert.equal(variant(),'inside-the-camp-talking-to-the-male-slave-after-he-offers-to-trade');
  quest().setStage(f.p,8);assert.equal(variant(),'inside-the-camp-talking-to-the-male-slave-after-losing-the-slave-clothes');
});
test('Read technical plans shows the live item box mid-quest and after completion',async t=>{
  // Live rev 243 (923641 tick 2052, 923978 tick 5918; varp 197 = 14): objectbox 193 with the plans and "Some technical looking plans...".
  const f=tentActor(t,14),I=core.ItemIdentifiers,strings=[],items=[];
  const sender=f.p.getPacketSender(),send=sender.sendString.bind(sender),item=sender.sendItemOnInterfaces.bind(sender);
  t.mock.method(sender,'sendString',(...args)=>{strings.push(args.filter(x=>typeof x==='string').join(' '));return send(...args);});
  t.mock.method(sender,'sendItemOnInterfaces',(...args)=>{items.push(args);return item(...args);});
  f.p.getInventory().adds(I.TECHNICAL_PLANS,1);
  const read=()=>packet(f,{type:'inventory_action',widgetId:149<<16,itemId:I.TECHNICAL_PLANS,slot:f.p.getInventory().getSlotForItemId(I.TECHNICAL_PLANS),option:'Read'},2);
  for(const stage of [14,21,30]){
    f.p.getPacketSender().sendInterfaceRemoval();quest().setStage(f.p,stage);strings.length=0;items.length=0;
    await read();
    assert.ok(strings.includes('Some technical looking plans...'),stage+': '+strings.join(' | '));
    assert.ok(!strings.join(' ').includes('feathers'),strings.join(' | '));
    assert.deepEqual(items.map(a=>[a[0],a[1]]),[[(193<<16)|1,I.TECHNICAL_PLANS]]);
    assert.equal(f.p.getInventory().getAmount(I.TECHNICAL_PLANS),1);assert.equal(quest().getStage(f.p),stage);
  }
});
test('Look at inventory Ana plays her imported barrel reply without consuming her or advancing',async t=>{
  const f=tentActor(t,21),I=core.ItemIdentifiers,lines=[];
  const emit=PM.emitCustomEvent;t.mock.method(PM,'emitCustomEvent',function(name,e){if(name==='npc-dialogue:line')lines.push(e.text);return emit.call(PM,name,e);});
  f.p.getInventory().adds(I.ANA_IN_A_BARREL,1);
  await packet(f,{type:'inventory_action',widgetId:149<<16,itemId:I.ANA_IN_A_BARREL,slot:f.p.getInventory().getSlotForItemId(I.ANA_IN_A_BARREL),option:'Look'},2);
  assert.ok(lines.some(x=>x.includes('Get me out of here!')),JSON.stringify(lines));assert.equal(f.p.getInventory().getAmount(I.ANA_IN_A_BARREL),1);assert.equal(quest().getStage(f.p),21);
});
