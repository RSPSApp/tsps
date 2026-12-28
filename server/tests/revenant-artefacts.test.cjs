const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const Revenants = require("../plugins/npcs/revenants/Common.Revenants");
const Artefacts = require("../plugins/npcs/revenants/Artefacts.Revenants");
const Bracelet = require("../plugins/npcs/revenants/Bracelet.Revenants");
let core, yes, api;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  api = { core,
    sendMultiChatboxPrompt(player, question, label, action) { yes = action; },
    onItemOnItem() {}, onItemOnNpc() {}, onNpcInteraction() {}, onItemAction() {},
    persistAttribute() {}, onShouldKeepItemOnDeath() {}, onPlayerDeathItemDrop() {}, onCustomEvent() {}, emitCustomEvent() {},
  };
  Revenants.init(api); Artefacts(api); Bracelet(api);
});
function player() {
  const p = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  p.getPacketSender = () => sender;
  p.sendMessage = () => {};
  p.setLocation(new core.Location(3200,10100,0));
  p.setRegistered(true);
  return p;
}
function trader(id = core.NpcIdentifiers.EMBLEM_TRADER, x=3201,y=10100) {
  return { getId: () => id, getLocation: () => new core.Location(x,y,0) };
}
function chisel(p,id,reverse=false) {
  const inv=p.getInventory();inv.adds(core.ItemIdentifiers.CHISEL,1);inv.adds(id,1);
  const c=inv.getSlotForItemId(core.ItemIdentifiers.CHISEL),a=inv.getSlotForItemId(id);
  const e={player:p,usedItemId:reverse?id:core.ItemIdentifiers.CHISEL,usedWithItemId:reverse?core.ItemIdentifiers.CHISEL:id,usedItemSlot:reverse?a:c,usedWithItemSlot:reverse?c:a,handled:false};
  assert.equal(Artefacts.dismantle(e),true);return e;
}
for(const [key,name,coins] of Artefacts.VALUES) {
 test(`${name}: chisel gives standard ether exactly once`,()=>{
   const p=player(),id=core.ItemIdentifiers[key];chisel(p,id);
   const accept=yes;accept();accept();assert.equal(p.getInventory().getAmount(id),0);
   assert.equal(p.getInventory().getAmount(21820),coins/500);
 });
 test(`${name}: trader pays standard coins for a noted stack`,()=>{
   const p=player(),base=core.ItemIdentifiers[key],note=core.ItemDefinition.forId(base).getNoteId();
   assert.ok(note>0);p.getInventory().adds(note,2);Artefacts.offer(p,trader());yes();
   assert.equal(p.getInventory().getAmount(note),0);assert.equal(p.getInventory().getAmount(995),coins*2);
 });
}
test("chisel works in the reverse item order",()=>{
 const p=player();chisel(p,21810,true);yes();assert.equal(p.getInventory().getAmount(21820),2000);
});
test("totem standard yield is 2000 ether",()=>{
 const p=player();chisel(p,21810);yes();assert.equal(p.getInventory().getAmount(21820),2000);
});
test("uncharged bracelet dismantles to 250, uncharge returns only saved ether",()=>{
 const p=player(),inv=p.getInventory();inv.adds(21817,1);
 Bracelet.dismantle({player:p,slot:inv.getSlotForItemId(21817)});assert.equal(inv.getAmount(21820),250);
 const charged=new core.Item(21816,1);charged.setMetaValue("charges",1234);inv.add(charged);
 Bracelet.uncharge({player:p,item:inv.getItems().find(i=>i.getId()===21816)});
 assert.equal(inv.getAmount(21820),1484);assert.equal(inv.getAmount(21817),1);
});
test("cash stack overflow leaves artefacts untouched",()=>{
 const p=player(),inv=p.getInventory();inv.adds(995,2147400000);inv.adds(21810,1);
 Artefacts.offer(p,trader());yes();assert.equal(inv.getAmount(21810),1);assert.equal(inv.getAmount(995),2147400000);
});
test("ether overflow does not destroy a bracelet",()=>{
 const p=player(),inv=p.getInventory();inv.adds(21820,2147483600);inv.adds(21817,1);
 Bracelet.dismantle({player:p,slot:inv.getSlotForItemId(21817)});assert.equal(inv.getAmount(21817),1);assert.equal(inv.getAmount(21820),2147483600);
});
test("full inventory can reuse a dismantled item's slot",()=>{
 const p=player();chisel(p,21810);while(p.getInventory().getFreeSlots()>0)p.getInventory().adds(526,1);
 yes();assert.equal(p.getInventory().getAmount(21810),0);assert.equal(p.getInventory().getAmount(21820),2000);
});
test("stale sale confirmation does not sell replacement or newly added items",()=>{
 const p=player(),inv=p.getInventory();inv.adds(21810,1);Artefacts.offer(p,trader());inv.adds(21807,1);yes();
 assert.equal(inv.getAmount(21810),1);assert.equal(inv.getAmount(21807),1);assert.equal(inv.getAmount(995),0);
});
test("removing an artefact before chisel confirmation cannot duplicate ether",()=>{
 const p=player();chisel(p,21810);p.getInventory().delete(21810,1);yes();assert.equal(p.getInventory().getAmount(21820),0);
});
test("only the cave trader exchanges, and moving away invalidates confirmation",()=>{
 const p=player();p.getInventory().adds(21810,1);
 assert.equal(Artefacts.offer(p,trader(core.NpcIdentifiers.EMBLEM_TRADER_2)),false);
 assert.equal(Artefacts.offer(p,trader(core.NpcIdentifiers.EMBLEM_TRADER,3080,3500)),false);
 Artefacts.offer(p,trader());p.setLocation(new core.Location(3220,10100,0));yes();assert.equal(p.getInventory().getAmount(21810),1);
});
test("item-on-NPC uses the engine target field and consumes only that artefact",()=>{
 const p=player();p.getInventory().adds(21810,1);p.getInventory().adds(21807,1);
 const e={player:p,target:trader(),itemId:21810,slot:p.getInventory().getSlotForItemId(21810),handled:false};
 assert.equal(Artefacts.useOnTrader(e),true);yes();assert.equal(p.getInventory().getAmount(995),1000000);assert.equal(p.getInventory().getAmount(21807),1);
});

test("cave trader Talk-to leaves the normal dialogue available without artefacts", () => {
 const p = player();
 const messages = [];
 p.sendMessage = (message) => messages.push(message);
 const event = { player: p, npc: trader(), handled: false };
 assert.equal(Artefacts.talk(event), false);
 assert.equal(event.handled, false);
 assert.deepEqual(messages, []);
});
test("cave trader Talk-to offers carried artefacts without affecting other traders", () => {
 const p = player();
 p.getInventory().adds(core.ItemIdentifiers.ANCIENT_TOTEM, 1);
 const outside = { player: p, npc: trader(core.NpcIdentifiers.EMBLEM_TRADER, 3095, 3495), handled: false };
 assert.equal(Artefacts.talk(outside), false);
 assert.equal(outside.handled, false);
 const event = { player: p, npc: trader(), handled: false };
 assert.equal(Artefacts.talk(event), true);
 assert.equal(event.handled, true);
 yes();
 assert.equal(p.getInventory().getAmount(995), 1000000);
});


test("real named-NPC dispatch preserves all three Emblem Trader transcripts", async t => {
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core.RegionManager.init();
  PluginManager.emitServerStartup({});
  t.after(() => { Revenants.init(api); Artefacts(api); Bracelet(api); });
  for (const [id,x,y,distance,coins] of [[308,3096,3505,1,false],[12113,3419,4065,1,false],[7943,3196,10224,1,false],[7943,3196,10224,1,true],[7943,3196,10224,5,false]]) {
    const p = new Player(null);
    p.setIndex(27000 + id).setUsername('ArtefactDispatch').setRegistered(true);
    p.setAttribute('bot-skip-persistence', true);
    p.getSession = () => ({sendClientPacket:()=>true,write:()=>true,getChannel:()=>null});
    p.sendMessage = () => {};
    p.setLocation(new core.Location(x+distance,y,0));
    if(coins)p.getInventory().adds(core.ItemIdentifiers.COINS,100);
    if(distance===5)p.getInventory().adds(core.ItemIdentifiers.ANCIENT_TOTEM,1);
    const npc=core.NPC.create(id,new core.Location(x,y,0)),boxes=[],texts=[];
    const sender=p.getPacketSender();
    const box=t.mock.method(sender,'sendChatboxInterface',(group)=>{boxes.push(group);return sender;});
    const text=t.mock.method(sender,'sendString',(line)=>{texts.push(line);return sender;});
    const event={player:p,npc,npcId:id,definition:npc.getDefinition(),option:'Talk-to',clickType:1,handled:false};
    PluginManager.emitNpcInteraction(event);
    assert.ok(boxes.includes(231),`trader ${id}, distance ${distance} must open its NPC dialogue`);
    const greeting=id===12113 ? "Hello, wanderer. How may I help you?" : "Don't suppose you've come across";
    assert.ok(texts.some(line=>String(line).includes(greeting)),`trader ${id} greeting is sent`);
    box.mock.restore();text.mock.restore();p.setRegistered(false);
  }
});
