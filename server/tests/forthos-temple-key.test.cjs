// node --test tests/forthos-temple-key.test.cjs
// Forthos Dungeon's temple key, through the real transcript, item-on-object, bone altar loop and ground pickup
// (Wiki: Temple key, Olbertus, Stone Relief, Sacred Bone Burner). The Wiki is the only source: no recording exists.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let next = 3100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1810, 9955);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, at = [1799, 9951, 0]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`forthos${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.setAttribute("league:type", 6);
  player.setAttribute("league:areas", [20]);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  const messages = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (messages.push(String(text)), sendMessage(text, ...rest));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection, messages, t };
}

async function send(f, packet) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
  for (let i = 0; i < 10; i++) {
    core.World.processCycle++;
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().process();
    core.TaskManager.process();
    f.player.setNeedsPlacement(false);
  }
}

/** Talks to Olbertus and plays the transcript, picking each menu's option by its text, in order. */
async function talkOlbertus(f, picks) {
  const npc = core.NPC.create(core.CacheDefinitions.getNpcId("hosdun_olbertus_corrupted"), f.player.getLocation().clone());
  core.World.getNpcs().add(npc);f.t.after(()=>core.World.getNpcs().remove(npc));
  PM.emitNpcInteraction({ player: f.player, npc, npcId: npc.getContentId(f.player), action: "Talk-to", clickType: 1, handled: false });
  const options = () => core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  const lines = [];
  for (let i = 0; i < 60 && (f.player.getDialogueManager().getCurrent() || options().length); i++) {
    if (options().length) {
      const wanted = picks.shift();
      const index = options().indexOf(wanted);
      assert.ok(index >= 0, `option "${wanted}" in ${JSON.stringify(options())}`);
      await send(f, { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: index + 1 });
      continue;
    }
    const text = f.player.getDialogueManager().getCurrent().getText?.();
    if (text) lines.push(text);
    const group = f.player.getPacketSender().getChatboxGroupId();
    await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 });
  }
  return lines;
}

const itemId = (name) => core.CacheDefinitions.getObjId(name);
const COIN = () => itemId("hosdun_temple_coin");

test("Olbertus trades the coin for five dragonstones, once, and gives it again when it is lost", async (t) => {
  const f = character(t);
  const inventory = f.player.getInventory();
  inventory.add(new core.Item(core.ItemIdentifiers.DRAGONSTONE, 4), false);
  let refusal=await talkOlbertus(f, ["I don't want it, I have something better."]);
  if (!refusal.some(line=>line.includes("five dragonstones"))) refusal=await talkOlbertus(f,["I don't want it, I have something better."]);
  assert.ok(refusal.some(line=>line.includes("five dragonstones")),JSON.stringify(refusal));
  assert.equal(inventory.getAmount(COIN()), 0, "four stones buy nothing");
  assert.equal(inventory.getAmount(core.ItemIdentifiers.DRAGONSTONE), 4);
  inventory.add(new core.Item(core.ItemIdentifiers.DRAGONSTONE, 1), false);
  await talkOlbertus(f, ["I don't want it, I have something better.", "No, don't give him your dragonstones."]);
  assert.equal(inventory.getAmount(COIN()), 0, "declined");
  const played = await talkOlbertus(f, ["I don't want it, I have something better.", "Yes, give him your dragonstones."]);
  assert.ok(played.some(line=>line.includes("dragonstone")), JSON.stringify(played));
  assert.equal(inventory.getAmount(core.ItemIdentifiers.DRAGONSTONE), 0);
  assert.equal(inventory.getAmount(COIN()), 1);
  inventory.delete(COIN(), 1);
  await talkOlbertus(f, []);
  assert.equal(inventory.getAmount(COIN()), 1, "the lost coin comes back");
  await talkOlbertus(f, []);
  assert.equal(inventory.getAmount(COIN()), 1, "not a second one while one is held");
});

test("the coin opens the Stone Relief for good, and bones on the burner raise the faith to a key on the ground that completes the task", async (t) => {
  const f = character(t);
  const inventory = f.player.getInventory();
  const useId = (id, objectName, objectId, x, y) => {
    const existing=core.MapObjects.getObjectsAt(new core.Location(x,y,0),null).find(o=>o.getId()===objectId);
    const object = existing ?? new core.GameObject(objectId, new core.Location(x, y, 0), 10, 0, null);
    if (!existing) { core.ObjectManager.register(object, true); t.after(() => core.ObjectManager.deregister(object, true)); }
    const item = inventory.getItems().find((i) => i?.getId() === id);
    return PM.emitItemOnObject({ player: f.player, object, objectId, item, itemId: item.getId(), slot: inventory.getItems().indexOf(item), location: object.getLocation(), handled: false });
  };
  const relief = core.CacheDefinitions.getLocId("hosdun_stone_relief_closed");
  const burner = core.CacheDefinitions.getLocId("hosdun_bone_burner");
  const use = (name, objectName, objectId, x, y) => useId(itemId(name), objectName, objectId, x, y);
  f.player.setAttribute("forthos:olbertus-traded", 1);
  f.player.setAttribute("forthos:faith", 172); // 28 bones, one a slot, reach 200
  inventory.add(new core.Item(COIN(), 1), false);
  use("hosdun_temple_coin", "Stone Relief", relief, 1809, 9959);
  assert.equal(inventory.getAmount(COIN()), 0, "the coin is spent");
  assert.equal(f.player.getAttribute("forthos:relief-open"), 1);

  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false).setMaxLevels(core.Skill.PRAYER, 99, false);
  inventory.add(new core.Item(core.ItemIdentifiers.DRAGON_BONES, 28), false);
  const before = f.player.getSkillManager().getExperience(core.Skill.PRAYER);
  useId(core.ItemIdentifiers.DRAGON_BONES, "Sacred Bone Burner", burner, 1810, 9951);
  for (let i = 0; i < 3000 && f.player.getAttribute("forthos:faith") < 200; i++) core.TaskManager.process();
  assert.equal(f.player.getAttribute("forthos:faith"), 200, "28 dragon bones, a point each");
  assert.ok(f.player.getSkillManager().getExperience(core.Skill.PRAYER) > before, "300% experience from 100 points");
  const key = itemId("hosdun_temple_key");
  const ground = core.World.getItems().find((i) => i.getItem().getId() === key);
  assert.ok(ground, "the key lies on the ground");
  f.player.moveTo(new core.Location(1810, 9951, 0));
  core.ItemOnGroundManager.pickup(f.player, ground);
  assert.equal(inventory.getAmount(key), 1);
  assert.equal(f.player.getAttribute("forthos:temple-key-received"), 1);
  const query = { player: f.player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  assert.ok(query.ids.includes("obtain-the-temple-key"));
});

test("a walked-up dragon bone on the burner offers on the execution tick, as before (no recording pins a delay)", async (t) => {
  const f = character(t);
  const inventory = f.player.getInventory();
  const burner = core.CacheDefinitions.getLocId("hosdun_bone_burner");
  const existing = core.MapObjects.getObjectsAt(new core.Location(1810, 9951, 0), null).find((o) => o.getId() === burner);
  const object = existing ?? new core.GameObject(burner, new core.Location(1810, 9951, 0), 10, 0, null);
  if (!existing) { core.ObjectManager.register(object, true); t.after(() => core.ObjectManager.deregister(object, true)); }
  f.player.setAttribute("forthos:faith", 172);
  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false).setMaxLevels(core.Skill.PRAYER, 99, false);
  inventory.add(new core.Item(core.ItemIdentifiers.DRAGON_BONES, 4), false);
  const boneId = core.ItemIdentifiers.DRAGON_BONES;
  const item = inventory.getItems().find((i) => i?.getId() === boneId);
  const action = { execute() {} };
  PM.emitObjectRoute({ player: f.player, object, objectId: burner, clickType: 0, itemId: boneId, sourceLocation: { x: 1799, y: 9951, z: 0 }, destination: null, action });
  core.World.processCycle += 2; // a walked-up click's execution tick
  const handled = PM.emitItemOnObject({ player: f.player, object, objectId: burner, item, itemId: item.getId(), slot: inventory.getItems().indexOf(item), location: object.getLocation(), handled: false, action });
  assert.equal(handled, true);
  assert.equal(f.player.getAttribute("forthos:faith"), 173, "the first burner offering lands on the execution tick, not one later");
});


function atObject(f, x, y, name) {
  return core.MapObjects.getObjectsAt(new core.Location(x, y, 0), null).find(object =>
    core.ObjectDefinition.forPlayer(object.getId(), f.player)?.getName?.() === name);
}
async function offerAtBurner(f, itemId) {
  const object = atObject(f, 1810, 9951, "Sacred Bone Burner");
  assert.ok(object, "the real mapped burner exists");
  const inventory = f.player.getInventory();
  await send(f, { type: "item_on_object", objectId: object.getId(), x: 1810, y: 9951,
    itemId, slot: inventory.getSlotForItemId(itemId), widgetId: 149 << 16 });
}
function highPrayer(player) {
  player.getSkillManager().setMaxLevels(core.Skill.PRAYER,99,false).setCurrentLevels(core.Skill.PRAYER,99,false);
}

test("native Relief and Passage reach the chamber and return, and a burner offering is reachable", async t => {
  const f = character(t, [1810,9960,0]);
  const inv = f.player.getInventory();
  inv.add(new core.Item(COIN(),1),false);
  const relief = atObject(f,1809,9959,"Stone Relief");
  assert.ok(relief);
  await send(f,{type:"item_on_object",objectId:relief.getId(),x:1809,y:9959,itemId:COIN(),slot:0,widgetId:149<<16});
  await send(f,{type:"object_option",id:relief.getId(),x:1809,y:9959,action:"Travel"});
  assert.deepEqual([f.player.getLocation().getX(),f.player.getLocation().getY()],[1810,9954]);
  highPrayer(f.player);
  f.player.setAttribute("forthos:faith",199);
  inv.add(new core.Item(core.ItemIdentifiers.DRAGON_BONES,1),false);
  await offerAtBurner(f,core.ItemIdentifiers.DRAGON_BONES);
  assert.equal(f.player.getAttribute("forthos:faith"),200,"the real route reaches the burner");
  const passage=atObject(f,1810,9955,"Passage");
  assert.ok(passage);
  await send(f,{type:"object_option",id:passage.getId(),x:1810,y:9955,action:"Travel"});
  assert.deepEqual([f.player.getLocation().getX(),f.player.getLocation().getY()],[1810,9960]);
});

test("burner always consumes the offered bone, reports the new faith tier and stops after relocation", async t => {
  const f=character(t,[1810,9954,0]); highPrayer(f.player);
  f.player.setAttribute("forthos:faith",199);
  const slots=[core.Equipment.HEAD_SLOT,core.Equipment.BODY_SLOT,core.Equipment.LEG_SLOT,core.Equipment.FEET_SLOT];
  const pieces=require("../plugins/skills/data/bone-altars.json").zealot.pieces;
  pieces.forEach((name,i)=>f.player.getEquipment().setItem(slots[i],new core.Item(itemId(name),1)));
  t.mock.method(Math,"random",()=>0);
  const messages=[];
  const sender=f.player.getPacketSender();const original=sender.sendTypedMessage.bind(sender);
  t.mock.method(sender,"sendTypedMessage",(type,text,...rest)=>{messages.push(text);return original(type,text,...rest);});
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.DRAGON_BONES,1),false);
  await offerAtBurner(f,core.ItemIdentifiers.DRAGON_BONES);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.DRAGON_BONES),0,"even a winning robe roll cannot save a bone");
  assert.equal(f.player.getAttribute("forthos:faith"),200);
  assert.ok(messages.includes("The shrine is hot to the touch as it swells with Ralos' power."));
  f.player.setAttribute("forthos:faith",120);messages.length=0;
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.BONES,1),false);
  await offerAtBurner(f,core.ItemIdentifiers.BONES);
  assert.equal(f.player.getAttribute("forthos:faith"),120,"ordinary bones do not gain faith");
  assert.ok(!messages.some(text=>text?.includes("shrine")),"ordinary bones show no faith-tier message");
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.DRAGON_BONES,10),false);
  await offerAtBurner(f,core.ItemIdentifiers.DRAGON_BONES);
  const faith=f.player.getAttribute("forthos:faith"), bones=f.player.getInventory().getAmount(core.ItemIdentifiers.DRAGON_BONES);
  f.player.setAttribute("league:areas",[20]);
  f.player.moveTo(new core.Location(1640,3670,0));
  assert.deepEqual([f.player.getLocation().getX(),f.player.getLocation().getY()],[1640,3670]);
  for(let i=0;i<30;i++){core.World.processCycle++;core.TaskManager.process();}
  assert.equal(f.player.getAttribute("forthos:faith"),faith,`teleport relocation ends the loop at ${f.player.getLocation().getX()},${f.player.getLocation().getY()}`);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.DRAGON_BONES),bones);
});

test("demonic ashes on the burner use the faith record and never raise it", async t => {
  const f = character(t, [1810, 9954, 0]);
  highPrayer(f.player);
  const ash = core.CacheDefinitions.getObjId("infernal_ashes");
  const prayer = f.player.getSkillManager();
  prayer.setExperience(core.Skill.PRAYER, core.SkillManager.EXPERIENCE_FOR_99);
  f.player.setAttribute("forthos:faith", 100);
  f.player.getInventory().add(new core.Item(ash, 1), false);
  const before = prayer.getExperience(core.Skill.PRAYER);
  await offerAtBurner(f, ash);
  const probe = PM.emitCanGainExperience(f.player, core.Skill.PRAYER, 330);
  const rate = core.GameConstants.EXPERIENCE_MULTIPLIER * (probe.multiplier ?? 1);
  const once = Math.floor(330 * rate * 10 + 1e-6) / 10;
  assert.equal(prayer.getExperience(core.Skill.PRAYER) - before, once, "infernal ashes at 100 faith are 3x their 110 scatter experience");
  assert.equal(f.player.getInventory().getAmount(ash), 0);
  assert.equal(f.player.getAttribute("forthos:faith"), 100, "ashes do not raise faith");

  f.player.getInventory().add(new core.Item(ash, 6), false);
  await offerAtBurner(f, ash);
  assert.ok(f.player.getInventory().getAmount(ash) < 5, "the offering repeats on the altar interval");
  assert.equal(f.player.getAttribute("forthos:faith"), 100);
  f.player.getInventory().delete(ash, 6);
  for (let i = 0; i < 8; i++) { core.World.processCycle++; core.TaskManager.process(); }

  f.player.setAttribute("forthos:faith", 99);
  f.player.getInventory().add(new core.Item(ash, 1), false);
  const held = prayer.getExperience(core.Skill.PRAYER);
  await offerAtBurner(f, ash);
  assert.equal(f.player.getInventory().getAmount(ash), 0, "ashes below 100 faith are still consumed");
  assert.equal(prayer.getExperience(core.Skill.PRAYER), held, "ashes below 100 faith give no experience");
  assert.equal(f.player.getAttribute("forthos:faith"), 99);
});

test("telegrab transfers count only after the key enters the inventory", t => {
  const f=character(t,[1810,9954,0]);const key=itemId("hosdun_temple_key");
  const pile=core.ItemOnGroundManager.registerLocation(f.player,new core.Item(key,1),new core.Location(1810,9951,0));
  t.after(()=>{if(core.World.getItems().includes(pile))core.ItemOnGroundManager.deregister(pile);});
  assert.equal(core.ItemOnGroundManager.transferToInventory(f.player,pile,"telegrab"),1);
  assert.equal(f.player.getInventory().getAmount(key),1);
  assert.equal(f.player.getAttribute("forthos:temple-key-received"),1);
  const query={player:f.player,ids:[]};PM.emitCustomEvent("league:completed-tasks",query);
  assert.ok(query.ids.includes("obtain-the-temple-key"));
});

test("Aimeri's actual lost-key transcript gives one key and hides the option while owned", async t => {
  const f=character(t,[1842,9919,0]);f.player.setAttribute("forthos:temple-key-received",1);
  const npc=core.NPC.create(core.NpcIdentifiers.BROTHER_AIMERI_2,f.player.getLocation().clone());
  core.World.getNpcs().add(npc);t.after(()=>core.World.getNpcs().remove(npc));
  f.player.setAttribute("in-search-of-knowledge:aimeri-fed",5);
  const talk=()=>PM.emitNpcInteraction({player:f.player,npc,npcId:core.NpcIdentifiers.BROTHER_AIMERI_2,definition:npc.getDefinition(),action:"Talk-to",clickType:1,handled:false});
  const menu=()=>{
    const manager=f.player.getDialogueManager();
    for(let i=0;i<20&&!core.MultiChatboxPrompt.getPending(f.player)&&manager.getCurrent();i++) manager.advance();
    return core.MultiChatboxPrompt.getPending(f.player)?.options??[];
  };
  talk();let options=menu();const index=options.indexOf("Ask about the Temple Key");assert.ok(index>=0,JSON.stringify(options));
  core.MultiChatboxPrompt.handleInterfaceActionClick({player:f.player,buttonId:core.MultiChatboxPrompt.OPTIONS_WIDGET_ID,groupId:219,slot:index+1,action:index+1});
  const manager=f.player.getDialogueManager();
  for(let i=0;i<10&&manager.getCurrent();i++) manager.advance();
  const key=itemId("hosdun_temple_key");assert.equal(f.player.getInventory().getAmount(key),1);
  talk();options=menu();assert.ok(!options.includes("Ask about the Temple Key"),"no duplicate while held");
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getInventory().delete(key,1);f.player.getBank(0).add(new core.Item(key,1),false);
  talk();options=menu();assert.ok(!options.includes("Ask about the Temple Key"),"no duplicate while banked");
  f.player.getPacketSender().sendInterfaceRemoval();
  const bank=f.player.getBank(0);bank.setItem(bank.getSlotForItemId(key),new core.Item(key,0));
  assert.equal(bank.contains(key),true,"the real bank keeps the amount-0 placeholder");
  talk();options=menu();assert.ok(options.includes("Ask about the Temple Key"),"a placeholder is no key: "+JSON.stringify(options));

});
