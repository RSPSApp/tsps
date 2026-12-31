// Run after `yarn build`: node --test tests/darkness.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

/** A packet sender that keeps varbits and the atmosphere slot (161:1) as the real one tracks them. */
function screen(varbits = new Map()) {
  const mounts = new Map();
  const sender = {
    varbits,
    sent: [],
    sounds: [],
    sendSoundEffect(id, ...rest) { sender.sounds.push([id, ...rest]); return sender; },
    getVarbit: (id) => varbits.get(id) ?? 0,
    sendVarbit(id, value) { varbits.set(id, value); sender.sent.push(["varbit", id, value]); return sender; },
    getSubInterfaceAt: (uid) => mounts.get(uid),
    mountSubInterface(uid, groupId) {
      const mount = { targetUid: uid, groupId };
      mounts.set(uid, mount);
      sender.sent.push(["open", groupId]);
      return mount;
    },
    closeSubInterfaceMount(mount) {
      if (mounts.get(mount.targetUid) === mount) sender.closeSubInterface(mount.targetUid);
    },
    closeSubInterface(uid) { mounts.delete(uid); sender.sent.push(["close"]); return sender; },
    overlay: () => mounts.get((161 << 16) | 1)?.groupId ?? null,
  };
  return sender;
}

test("light sources and the darkness timer follow the OSRS Wiki", () => {
  const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
  const Darkness = require("../plugins/world/Darkness.plugin");
  const {
    hasLightSource,
    darknessTickMessage,
    takesDarknessDamage,
    DARKNESS_WARNING_TICKS,
    DARKNESS_SWARM_TICKS,
  } = Darkness;

  // The Skillcapes plugin answers this; a carried or worn Firemaking cape is all this test needs.
  const firemakingCapes = [I.FIREMAKING_CAPE, I.FIREMAKING_CAPE_T_];
  Darkness.register({
    registerArea: () => {},
    onItemDropPolicy: () => {},
    onCustomEvent() {}, onCanAttack: () => {},
    log: () => {},
    core: require("../dist/plugins/PluginManager").PluginManager.getCoreApi(),
    emitCustomEvent(name, request) {
      if (name !== "skillcape:has-perk" || request.skill !== "FIREMAKING") return;
      const held = [...request.player.getInventory().getItems(), ...request.player.getEquipment().getItems()];
      request.result = held.some((item) => firemakingCapes.includes(item.getId()));
    },
  });

  const fakePlayer = ({ inventory = [], equipment = [] } = {}) => ({
    getInventory: () => ({ getItems: () => inventory.map((id) => ({ getId: () => id })) }),
    getEquipment: () => ({ getItems: () => equipment.map((id) => ({ getId: () => id })) }),
  });

  // Carried lights work from the inventory; unlit variants never count.
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.LIT_CANDLE] })), true);
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.CANDLE] })), false);
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.LIT_TORCH] })), true);
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.UNLIT_TORCH] })), false);
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.LIT_BLACK_CANDLE] })), true);
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.OIL_LAMP] })), false);
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.OIL_LAMP_3] })), true);

  // The firemaking cape is an inextinguishable light source equipped or carried.
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.FIREMAKING_CAPE] })), true);
  assert.equal(hasLightSource(fakePlayer({ equipment: [I.FIREMAKING_CAPE_T_] })), true);
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.FIREMAKING_HOOD] })), false);

  // Both Bruma torch forms are inextinguishable lights, carried or equipped.
  for (const id of [I.BRUMA_TORCH, I.BRUMA_TORCH_2, I.BRUMA_TORCH_OFF_HAND_]) {
    assert.ok(Number.isInteger(id));
    assert.equal(hasLightSource(fakePlayer({ inventory: [id] })), true);
    assert.equal(hasLightSource(fakePlayer({ equipment: [id] })), true);
  }

  // The lit mining helmet lights a dark area carried or worn (Wiki); an abyssal lantern only while held.
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.MINING_HELMET] })), true);
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.MINING_HELMET_2] })), false);
  assert.equal(hasLightSource(fakePlayer({ inventory: [I.ABYSSAL_LANTERN_NORMAL_LOGS_] })), false);
  assert.equal(hasLightSource(fakePlayer({ equipment: [I.MINING_HELMET] })), true);

  // Every Kandarin headgear tier lights a dark area worn or carried (issue 8214).
  for (const id of [I.KANDARIN_HEADGEAR_1, I.KANDARIN_HEADGEAR_2, I.KANDARIN_HEADGEAR_3, I.KANDARIN_HEADGEAR_4]) {
    assert.equal(hasLightSource(fakePlayer({ inventory: [id] })), true);
    assert.equal(hasLightSource(fakePlayer({ equipment: [id] })), true);
  }
  assert.equal(hasLightSource(fakePlayer()), false);

  // 9s warning, 18s swarm, two ticks later 1 damage per tick.
  assert.equal(darknessTickMessage(DARKNESS_WARNING_TICKS - 1), null);
  assert.equal(
    darknessTickMessage(DARKNESS_WARNING_TICKS),
    "You hear tiny insects skittering over the ground..."
  );
  assert.equal(darknessTickMessage(DARKNESS_SWARM_TICKS), "Tiny biting insects swarm all over you!");
  assert.equal(takesDarknessDamage(DARKNESS_WARNING_TICKS), false);
  assert.equal(takesDarknessDamage(DARKNESS_SWARM_TICKS + 1), false);
  assert.equal(takesDarknessDamage(DARKNESS_SWARM_TICKS + 2), true);
});

test("the caves warn, swarm and damage an unlit player until a light is lit", async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
  const Darkness = require("../plugins/world/Darkness.plugin");

  const core = PluginManager.getCoreApi();
  const areas = [];
  Darkness.register({
    core,
    registerArea: (registered) => { areas.push(registered); },
    onItemDropPolicy: () => {},
    onCustomEvent() {}, onCanAttack: () => {},
    log: () => {},
    emitCustomEvent: () => {},
  });
  const area = areas.find((registered) => registered.getName() === "Lumbridge Swamp Caves");
  assert.ok(area, "dark area registered");

  const attributes = new Map();
  const messages = [];
  const damage = [];
  const inventory = [];
  const display = screen();
  const player = {
    isPlayer: () => true,
    getAsPlayer: () => player,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({ getItems: () => inventory.map((id) => ({ getId: () => id })) }),
    getEquipment: () => ({ getItems: () => [] }),
    getPacketSender: () => display,
    sendMessage: (message) => messages.push(message),
    getCombat: () => ({
      getHitQueue: () => ({ addPendingDamage: (hits) => damage.push(...hits) }),
    }),
  };

  for (let tick = 0; tick < 14; tick++) area.process(player);
  assert.equal(messages.length, 0, "silent for the first 9 seconds");
  assert.equal(damage.length, 0);

  assert.deepEqual(display.sounds, []);

  area.process(player); // tick 15
  assert.deepEqual(messages, ["You hear tiny insects skittering over the ground..."]);
  // insect_swarm (1582) with each line, insect_bites (1581) each tick after the second (rsprox 3199 t10404-10422).
  const swarm = [1582, 1, 0, 0], bites = [1581, 1, 0, 0];
  assert.deepEqual(display.sounds, [swarm]);

  for (let tick = 15; tick < 29; tick++) area.process(player);
  assert.equal(damage.length, 0, "no damage before 18 seconds");

  area.process(player); // tick 30
  assert.equal(messages[1], "Tiny biting insects swarm all over you!");
  assert.deepEqual(display.sounds, [swarm, swarm]);
  area.process(player);
  assert.equal(damage.length, 0, "no bite with the line nor a tick after it");
  assert.deepEqual(display.sounds, [swarm, swarm, bites], "heard a tick before the first bite");
  area.process(player);
  assert.equal(damage.length, 1, "the first two ticks after it (rsprox 3199 t10419-10421)");
  area.process(player);
  assert.equal(damage.length, 2, "one damage per tick after");
  assert.deepEqual(display.sounds, [swarm, swarm, bites, bites, bites]);

  inventory.push(I.LIT_CANDLE);
  area.process(player);
  assert.equal(damage.length, 2, "lighting a source stops the damage");
  assert.equal(display.sounds.length, 5, "and the sounds");
  assert.equal(attributes.get("darkness:no-light-ticks"), undefined);

  inventory.length = 0;
  for (let tick = 0; tick < 32; tick++) area.process(player);
  assert.ok(damage.length > 2, "timer restarts when the light goes away");

  area.postLeave(player);
  assert.equal(attributes.get("darkness:no-light-ticks"), undefined);
});

test('A sapphire lantern is assembled, fuelled at its still, lit and extinguished with actual ingredients', () => {
 const {PluginManager}=require('../dist/plugins/PluginManager'),core=PluginManager.getCoreApi(),I=core.ItemIdentifiers;
 const hooks={pairs:[],object:null,actions:new Map()},items=[],attrs=new Map(),bits=new Map(),events=[];let currentCraft=99,maxCraft=99,fire=48;
 const item=id=>({id,getId(){return this.id;},setId(id){this.id=id;return this;}});
 const inv={getItems:()=>items,deleteAtSlot:(slot,n)=>items.splice(slot,n),contains:id=>items.some(i=>i.getId()===id),deleteNumber:(id,n)=>{while(n--){const i=items.findIndex(i=>i.getId()===id);assert(i>=0);items.splice(i,1);}},adds:(id,n)=>{while(n--)items.push(item(id));},refreshItems(){}};
 const lines=[],sounds=[];const player={getPacketSender:()=>({sendVarbit:(id,v)=>bits.set(id,v),sendTypedMessage:(type,text)=>lines.push([type,text]),sendSound:id=>sounds.push(id)}),getInventory:()=>inv,getEquipment:()=>({getItems:()=>[]}),getAttribute:k=>attrs.get(k),setAttribute:(k,v)=>attrs.set(k,v),getSkillManager:()=>({getCurrentLevel:s=>s===core.Skill.CRAFTING?currentCraft:fire,getMaxLevel:()=>maxCraft}),performAnimation(){},sendMessage(){}};
 require('../plugins/items/OilLights.plugin').register({core:{...core,ObjectDefinition:{forPlayer:id=>{assert.equal(id,5908);return {getName:()=> 'Lamp oil still'};}}},persistAttribute(){},emitCustomEvent:(name,event)=>events.push({name,...event}),onPlayerLogin:h=>hooks.login=h,onItemOnItem:h=>hooks.pairs.push(h),onItemOnObject:h=>hooks.object=h,onItemAction:(name,actions)=>hooks.actions.set(name,actions)});
 const pair=(a,b)=>{const e={player,usedItemId:a,usedWithItemId:b,usedItem:items.find(i=>i.getId()===a),usedWithItem:items.find(i=>i.getId()===b)};for(const h of hooks.pairs){h(e);if(e.handled)break;}return e;};
 const still=x=>({getId:()=>5908,getDefinition:()=>({getName:()=> 'null'}),getLocation:()=>new core.Location(x,3300,0)});
 const fuel=(id,x=2900)=>hooks.object({player,itemId:id,item:items.find(i=>i.getId()===id),itemSlot:items.findIndex(i=>i.getId()===id),object:still(x)});
 for(const id of[I.BULLSEYE_LANTERN_UNF_,I.LANTERN_LENS,I.SAPPHIRE,I.SWAMP_TAR,I.TINDERBOX])items.push(item(id));
 pair(I.BULLSEYE_LANTERN_UNF_,I.LANTERN_LENS);assert(inv.contains(I.BULLSEYE_LANTERN_EMPTY_));
 currentCraft=30;maxCraft=19;pair(I.SAPPHIRE,I.BULLSEYE_LANTERN_EMPTY_);assert(inv.contains(I.SAPPHIRE),'finished lantern lens swap is unboostable');
 maxCraft=20;pair(I.SAPPHIRE,I.BULLSEYE_LANTERN_EMPTY_);assert(inv.contains(I.SAPPHIRE_LANTERN));assert(inv.contains(I.LANTERN_LENS));assert(!inv.contains(I.SAPPHIRE));
 fuel(I.SAPPHIRE_LANTERN);assert(inv.contains(I.SAPPHIRE_LANTERN),'empty still gives no fuel');
 fuel(I.SWAMP_TAR);assert(!inv.contains(I.SWAMP_TAR));fuel(I.SAPPHIRE_LANTERN,2901);assert(inv.contains(I.SAPPHIRE_LANTERN_2),'the stills share their oil');
 pair(I.TINDERBOX,I.SAPPHIRE_LANTERN_2);assert(inv.contains(I.SAPPHIRE_LANTERN_2),'lighting requires 49 Firemaking');fire=49;pair(I.TINDERBOX,I.SAPPHIRE_LANTERN_2);assert(inv.contains(I.SAPPHIRE_LANTERN_3));assert(inv.contains(I.TINDERBOX));
 assert.deepEqual(events,[{name:'oil-lights:lit',player,itemId:I.SAPPHIRE_LANTERN_3}],'only the successful lighting emits the event');
 assert.deepEqual(lines,[[core.ChatType.GAME,'You refine some swamp tar into lamp oil.'],[core.ChatType.SPAM,'You put some oil in the lantern.'],[core.ChatType.SPAM,'You light the lantern.']]);assert.deepEqual(sounds,[3226]);
 assert(require('../plugins/world/Darkness.plugin').hasLightSource(player));hooks.actions.get('Sapphire lantern').Extinguish({player,item:items.find(i=>i.getId()===I.SAPPHIRE_LANTERN_3)});assert(inv.contains(I.SAPPHIRE_LANTERN_2));assert(!require('../plugins/world/Darkness.plugin').hasLightSource(player));assert.deepEqual(events.map(e=>e.name),['oil-lights:lit','darkness:extinguish']);
 attrs.set('oil-lights:distilled-oil','2937,3210,0');hooks.login({player});assert.equal(bits.get(281),1);attrs.set('oil-lights:distilled-oil',0);hooks.login({player});assert.equal(bits.get(281),0);
 maxCraft=49;pair(I.LANTERN_LENS,I.SAPPHIRE_LANTERN_2);assert(inv.contains(I.BULLSEYE_LANTERN));assert(inv.contains(I.SAPPHIRE));
});

test('Rimmington still turns one butterfly jar into an impling jar for each repellent', () => {
 const {PluginManager}=require('../dist/plugins/PluginManager'),core=PluginManager.getCoreApi(),I=core.ItemIdentifiers;
 const hooks={},slots=Array(28).fill(null),attrs=new Map(),messages=[];
 const inv={getItems:()=>slots,contains:id=>slots.some(i=>i?.getId()===id),deleteAtSlot:(slot,n)=>{assert.equal(n,1);slots[slot]=null;},deleteNumber:(id,n)=>{const slot=slots.findIndex(i=>i?.getId()===id);assert(slot>=0);inv.deleteAtSlot(slot,n);},refreshItems(){}};
 const sender={sendVarbit(){return sender;}};
 let leaving=true;
 const player={isLeavingWorld:()=>leaving,getInventory:()=>inv,getPacketSender:()=>sender,getAttribute:k=>attrs.get(k),setAttribute:(k,v)=>attrs.set(k,v),sendMessage:m=>messages.push(m)};
 const api={core:{...core,ObjectDefinition:{forPlayer:()=>({getName:()=> 'Lamp oil still'})}},persistAttribute(){},onPlayerLogin(){},onItemOnItem(){},onItemOnObject:h=>hooks.fuel=h,onItemAction(){}};
 require('../plugins/items/OilLights.plugin').register(api);
 const use=(slot,x=2937,y=3210)=>{const item=slots[slot],event={player,item,itemId:item.getId(),itemSlot:slot,object:{getId:()=>5908,getLocation:()=>new core.Location(x,y,0)}};hooks.fuel(event);return event;};
 slots[0]=new core.Item(I.IMP_REPELLENT,1);slots[1]=new core.Item(I.BUTTERFLY_JAR,1);slots[2]=new core.Item(I.BUTTERFLY_JAR,1);
 use(0);assert.equal(slots[0].getId(),I.IMP_REPELLENT);
 leaving=false;
 assert.equal(use(0,2800,5000).handled,undefined);assert.equal(slots[0].getId(),I.IMP_REPELLENT);
 assert.equal(use(1).handled,true);assert.equal(slots[1].getId(),I.BUTTERFLY_JAR);
 use(0);assert.equal(slots[0],null);
 use(1);assert.equal(slots[1].getId(),I.IMPLING_JAR);
 use(2);assert.equal(slots[2].getId(),I.BUTTERFLY_JAR,'one dose treats only one jar');
 assert.ok(messages.length>=2);
 // Existing oil and repellent must not silently overwrite each other (server policy).
 attrs.set('oil-lights:distilled-oil','2937,3210,0');slots[3]=new core.Item(I.IMP_REPELLENT,1);
 use(3);assert.equal(slots[3].getId(),I.IMP_REPELLENT);assert.equal(attrs.get('oil-lights:distilled-oil'),'2937,3210,0');
 attrs.set('oil-lights:distilled-oil',0);use(3);slots[4]=new core.Item(I.SWAMP_TAR,1);
 use(4,2800,5000);assert.equal(slots[4].getId(),I.SWAMP_TAR);assert.equal(attrs.get('oil-lights:distilled-oil'),'2937,3210,0:repellent');
});

test("the Mole Hole is dark until its Fire of Eternal Light is built", async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const Darkness = require("../plugins/world/Darkness.plugin");
  const core = PluginManager.getCoreApi();
  const areas = [];
  let attackHook;
  Darkness.register({ core, registerArea: (registered) => areas.push(registered), onItemDropPolicy: () => {}, onCustomEvent() {}, onCanAttack: (fn) => { attackHook = fn; }, log: () => {}, emitCustomEvent: () => {} });
  const attack = (attacker, target) => { const event = { attacker, target, allow: null }; attackHook(event); return event.allow; };
  const moleHole = areas.find((registered) => registered.getName() === "Mole Hole");
  assert.ok(moleHole, "Mole Hole registered");
  const entrance = new core.Location(1752, 5236, 0);
  assert.equal(Darkness.darkAreaAt(entrance)?.name, "Mole Hole");
  assert.equal(Darkness.darkAreaAt(new core.Location(1752, 5136, 0))?.name, "Mole Hole", "the exit rope corridor");
  assert.equal(Darkness.darkAreaAt(new core.Location(2991, 3378, 0)), null, "Falador Park");
  assert.ok(moleHole.getBoundaries().some((bounds) => bounds.inside(entrance)));

  const fire = core.CacheDefinitions.getVarbitId("my2arm_fire_mole");
  let built = 0;
  const messages = [];
  const player = new Player(null);
  const sender = new Proxy({ getVarbit: (id) => (id === fire ? built : 0) }, { get: (obj, key) => obj[key] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => messages.push(text);
  player.setLocation(entrance);
  const target = { isPlayer: () => false };
  assert.equal(attack(player, target), false, "no attacking in the dark");
  for (let tick = 0; tick < 15; tick++) moleHole.process(player);
  assert.deepEqual(messages, ["You hear tiny insects skittering over the ground..."]);

  built = 1;
  moleHole.process(player);
  assert.equal(player.getAttribute("darkness:no-light-ticks"), undefined, "the fire lights it for good");
  assert.equal(attack(player, target), null);
  for (let tick = 0; tick < 40; tick++) moleHole.process(player);
  assert.equal(messages.length, 1);
});

test("Mos Le'Harmless Cave requires light unless its own eternal fire is built", async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const Darkness = require("../plugins/world/Darkness.plugin");
  const core = PluginManager.getCoreApi(), areas = [], dropHooks = [];
  let attackHook;
  Darkness.register({ core, registerArea: area => areas.push(area), onItemDropPolicy: fn => dropHooks.push(fn), onCustomEvent() {}, onCanAttack: fn => { attackHook = fn; }, log() {}, emitCustomEvent() {} });
  const attack = attacker => { const event = { attacker, target: {}, allow: null }; attackHook(event); return event.allow; };
  const cave = areas.find(area => area.getName() === "Mos Le'Harmless Cave");
  assert.ok(cave, "the Cave Horrors dungeon is registered as dark");
  const tiles = [[3712,9344],[3775,9407],[3712,9408],[3839,9471]];
  for (const [x,y] of tiles) assert.equal(Darkness.darkAreaAt(new core.Location(x,y,0))?.name,cave.getName());
  for (const [x,y,z] of [[3800,9370,0],[3711,9408,0],[3840,9471,0],[3712,9472,0],[3712,9408,1],[3712,9408,2],[3749,2973,0]]) {
    assert.equal(Darkness.darkAreaAt(new core.Location(x,y,z)),null,`${x},${y},${z} is outside this cave`);
  }
  const fire = core.CacheDefinitions.getVarbitId("my2arm_fire_horrors");
  const moleFire = core.CacheDefinitions.getVarbitId("my2arm_fire_mole");
  assert.ok(Number.isInteger(fire));
  const attributes = new Map(), messages = [], damage = [], inventory = [], equipment = [], bits = new Map([[moleFire,1]]);
  const location = new core.Location(3740,9400,0);
  const display = screen(bits);
  const player = { isPlayer:()=>true,getAsPlayer:()=>player,getLocation:()=>location,
    getAttribute:k=>attributes.get(k),setAttribute:(k,v)=>attributes.set(k,v),
    getInventory:()=>({getItems:()=>inventory}),getEquipment:()=>({getItems:()=>equipment}),
    getPacketSender:()=>display,sendMessage:m=>messages.push(m),
    getCombat:()=>({getHitQueue:()=>({addPendingDamage:hits=>damage.push(...hits)})}) };
  assert.equal(attack(player),false,"another cave's fire does not light this cave");
  for(let i=0;i<29;i++) cave.process(player);
  assert.deepEqual(messages,["You hear tiny insects skittering over the ground..."]);
  assert.equal(damage.length,0);
  cave.process(player);
  assert.equal(messages.at(-1),"Tiny biting insects swarm all over you!");
  cave.process(player);
  assert.equal(damage.length,0,"the first bite is two ticks after the line");
  cave.process(player);
  assert.equal(damage.length,1);
  const candle = new core.Item(core.ItemIdentifiers.LIT_CANDLE);
  inventory.push(candle);
  cave.process(player);
  assert.equal(attributes.get("darkness:no-light-ticks"),undefined);
  assert.equal(attack(player),null,"a carried light restores combat");
  const drop = {player,item:candle,itemId:candle.getId()};
  for(const fn of dropHooks) fn(drop);
  assert.equal(drop.handled,true,"cannot drop the last light in this cave");
  inventory.length=0;
  const headgear = new core.Item(core.ItemIdentifiers.KANDARIN_HEADGEAR_1);
  inventory.push(headgear);
  assert.equal(attack(player),null,"carried Kandarin headgear lights the cave");
  const headgearDrop = {player,item:headgear,itemId:headgear.getId()};
  for(const fn of dropHooks) fn(headgearDrop);
  assert.equal(headgearDrop.handled,true,"cannot drop Kandarin headgear as the last light");
  inventory.length=0;
  equipment.push(new core.Item(core.ItemIdentifiers.KANDARIN_HEADGEAR_1));
  assert.equal(attack(player),null,"an equipped light works");
  equipment.length=0;
  bits.set(fire,1);
  for(let i=0;i<40;i++) cave.process(player);
  assert.equal(attack(player),null,"its eternal fire removes the light requirement");
  assert.equal(damage.length,1,"the fire prevents further darkness damage");
  bits.set(fire,0);
  cave.process(player);
  cave.postLeave(player);
  assert.equal(attributes.get("darkness:no-light-ticks"),undefined,"leaving clears the timer");
});

// rsprox 3015 and 3199 (rev 231-232), Leagues VI 1156, 4053, 4066: darkness_level (278) is 3 less the
// brightness, with darkness_dark (96), _medium (98) or _light (97) in overlay_atmosphere, and the
// minimap hidden (minimap_state 6719 at 2) at level 3 alone. Wiki, Light sources: brightness 1-3 a
// source, stacking, at most 3 ("three candles is equivalent to... one bullseye lantern").
test("the dark shows on the screen by the light's brightness, and goes as the player leaves", async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const Darkness = require("../plugins/world/Darkness.plugin");
  const core = PluginManager.getCoreApi(), areas = [];
  Darkness.register({ core, registerArea: (area) => areas.push(area), onItemDropPolicy() {}, onCustomEvent() {}, onCanAttack() {}, log() {}, emitCustomEvent() {} });
  const caves = areas.find((area) => area.getName() === "Lumbridge Swamp Caves");
  const I = core.ItemIdentifiers;
  const display = screen(), attributes = new Map(), inventory = [], equipment = [];
  const player = {
    isPlayer: () => true, getAsPlayer: () => player,
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({ getItems: () => inventory }), getEquipment: () => ({ getItems: () => equipment }),
    getPacketSender: () => display, sendMessage() {},
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage() {} }) }),
  };
  const shows = (level, overlay, minimap, why) => {
    caves.process(player);
    assert.equal(display.getVarbit(278), level, `${why}: darkness_level`);
    assert.equal(display.overlay(), overlay, `${why}: overlay`);
    assert.equal(display.getVarbit(6719), minimap, `${why}: minimap_state`);
  };
  shows(3, 96, 2, "no light");
  inventory.push(new core.Item(I.LIT_CANDLE));
  shows(2, 98, 0, "a candle (1)");
  inventory.push(new core.Item(I.LIT_CANDLE));
  shows(1, 97, 0, "two candles (2)");
  inventory.push(new core.Item(I.LIT_CANDLE));
  shows(0, null, 0, "three candles (3)");
  inventory.length = 0;
  inventory.push(new core.Item(I.SAPPHIRE_LANTERN_3));
  shows(1, 97, 0, "a sapphire lantern (2), as 3015 records it");
  equipment.push(new core.Item(I.MINING_HELMET));
  shows(0, null, 0, "a lantern and a mining helmet (4, at most 3)");
  equipment.length = 0;
  inventory.length = 0;
  inventory.push(new core.Item(I.BULLSEYE_LANTERN_3));
  shows(0, null, 0, "a bullseye lantern (3)");
  inventory.length = 0;

  // A transition's fade holds the slot: the darkness waits for it, then comes back.
  display.mountSubInterface((161 << 16) | 1, 174);
  caves.process(player);
  assert.equal(display.overlay(), 174, "a fade is never replaced");
  assert.equal(display.getVarbit(278), 3);
  display.closeSubInterface((161 << 16) | 1);
  shows(3, 96, 2, "after the fade");

  caves.postLeave(player);
  assert.equal(display.getVarbit(278), 0, "leaving: no darkness");
  assert.equal(display.overlay(), null, "leaving closes the overlay");
  assert.equal(display.getVarbit(6719), 0, "leaving: the minimap back");
  const sent = display.sent.length;
  caves.postLeave(player);
  assert.equal(display.sent.length, sent, "nothing more to send once out");
});

test("the Dorgesh-Kaan South Dungeon bites a real player without a light, not one with a lit candle", async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const Darkness = require("../plugins/world/Darkness.plugin");
  const core = PluginManager.getCoreApi(), areas = [];
  let attackHook;
  Darkness.register({ core, registerArea: area => areas.push(area), onItemDropPolicy() {}, onCustomEvent() {}, onCanAttack: fn => { attackHook = fn; }, log() {}, emitCustomEvent() {} });
  const attack = attacker => { const event = { attacker, target: {}, allow: null }; attackHook(event); return event.allow; };
  // Wiki, Dorgesh-Kaan South Dungeon: "The dungeon is dark and requires the player to have a light source".
  const dungeon = areas.find(area => area.getName() === "Dorgesh-Kaan South Dungeon");
  assert.ok(dungeon, "the dungeon is registered as dark");
  // The ladder down from the city, fairy ring AJQ (cache fairyrings_ajq dest_coord 0_42_81_47_37) and the Blocked tunnel.
  for (const [x, y] of [[2715, 5241], [2735, 5221], [2710, 5206], [2688, 5184], [2751, 5247]]) {
    assert.equal(Darkness.darkAreaAt(new core.Location(x, y, 0))?.name, dungeon.getName(), `${x},${y} is in the dungeon`);
  }
  for (const [x, y, z] of [[2687, 5221, 0], [2752, 5221, 0], [2735, 5183, 0], [2735, 5248, 0], [2721, 5206, 3], [2735, 5221, 2]]) {
    assert.equal(Darkness.darkAreaAt(new core.Location(x, y, z)), null, `${x},${y},${z} is outside it`);
  }

  const unlit = new Player(null), lit = new Player(null);
  const messages = new Map([[unlit, []], [lit, []]]), damage = new Map([[unlit, []], [lit, []]]);
  for (const player of [unlit, lit]) {
    player.sendMessage = text => messages.get(player).push(text);
    // No client here to draw the darkness or play the insects: no level, overlay or sound is sent.
    Object.assign(player.getPacketSender(), { sendVarbit() {}, sendSoundEffect() {}, getSubInterfaceAt: undefined });
    const queue = player.getCombat().getHitQueue();
    const add = queue.addPendingDamage.bind(queue);
    queue.addPendingDamage = hits => { damage.get(player).push(...hits); return add(hits); };
    player.setLocation(new core.Location(2735, 5221, 0));
  }
  lit.getInventory().add(new core.Item(core.ItemIdentifiers.LIT_CANDLE), false);

  assert.equal(attack(unlit), false, "no attacking without a light");
  assert.equal(attack(lit), null);
  for (let tick = 0; tick < 33; tick++) { dungeon.process(unlit); dungeon.process(lit); }
  assert.deepEqual(messages.get(unlit), ["You hear tiny insects skittering over the ground...", "Tiny biting insects swarm all over you!"]);
  assert.equal(damage.get(unlit).length, 2, "one damage two ticks after the swarm line and each tick after");
  assert.deepEqual(messages.get(lit), []);
  assert.equal(damage.get(lit).length, 0, "a lit candle keeps the insects away");
  assert.equal(lit.getAttribute("darkness:no-light-ticks"), undefined);
});

test("the Sophanem Dungeon is dark (rsprox 3015/3016), and the bank above it is not", async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const Darkness = require("../plugins/world/Darkness.plugin");
  const core = PluginManager.getCoreApi(), areas = [];
  Darkness.register({ core, registerArea: (area) => areas.push(area), onItemDropPolicy() {}, onCustomEvent() {}, onCanAttack() {}, log() {}, emitCustomEvent() {} });
  const dungeon = areas.find((area) => area.getName() === "Sophanem Dungeon");
  assert.ok(dungeon, "the dungeon is registered as dark");
  // The maze the bank's ladder lands in (2166,4409), the giant scarab's cavern it links to, and the level below.
  for (const [x, y, z] of [[2112, 4352, 2], [2175, 4415, 2], [2166, 4409, 2], [2297, 4298, 0], [2240, 4351, 0], [2403, 4233, 0], [2431, 4224, 0]]) {
    assert.equal(Darkness.darkAreaAt(new core.Location(x, y, z))?.name, "Sophanem Dungeon", `${x},${y},${z} is in the dungeon`);
  }
  // The bank (2799,5160) and the cellar landing send darkness_level back to 0 in 3015: neither is dark.
  for (const [x, y, z] of [[2799, 5160, 0], [2765, 5131, 0], [3315, 2796, 0], [2148, 4385, 0], [2176, 4409, 2]]) {
    assert.equal(Darkness.darkAreaAt(new core.Location(x, y, z)), null, `${x},${y},${z} is outside it`);
  }
  const display = screen(), attributes = new Map(), inventory = [], equipment = [];
  const player = {
    isPlayer: () => true, getAsPlayer: () => player,
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({ getItems: () => inventory }), getEquipment: () => ({ getItems: () => equipment }),
    getPacketSender: () => display, sendMessage() {},
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage() {} }) }),
  };
  dungeon.process(player);
  assert.equal(display.getVarbit(278), 3, "no light: darkness_level 3");
  assert.equal(display.getVarbit(6719), 2, "and the minimap hidden");
  assert.equal(display.overlay(), 96, "darkness_dark");
  inventory.push(new core.Item(core.ItemIdentifiers.SAPPHIRE_LANTERN_3));
  dungeon.process(player);
  assert.equal(display.getVarbit(278), 1, "a lit sapphire lantern (2), as 3015 keeps it");
  assert.equal(display.getVarbit(6719), 0, "the minimap back");
});


test("combined max capes retain the shared Firemaking perk without providing light", async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
  const Capes = require("../plugins/items/skillcapes/Common.SkillCapes");
  const Darkness = require("../plugins/world/Darkness.plugin");
  const core = PluginManager.getCoreApi(), areas = [];
  const api = { core, registerArea: area => areas.push(area), onItemDropPolicy() {}, onCustomEvent() {}, onCanAttack() {}, log() {},
    emitCustomEvent(name, request) { if (name === "skillcape:has-perk") Capes.answerPerk(request); } };
  Capes.init(api);
  Darkness.register(api);
  const cave = areas.find(area => area.getName() === "Lumbridge Swamp Caves");
  const player = new Player(null);
  const display = screen();
  // Only the disconnected client's output is replaced; containers, levels, wear and movement are native.
  const sender = new Proxy(display, { get: (target, key) => key in target ? target[key] : () => sender });
  player.getPacketSender = () => sender;
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setMaxLevel(skill, 99);
    player.getSkillManager().setCurrentLevel(skill, 99);
  }
  player.setHitpoints(99);
  player.setLocation(new core.Location(3200, 9550, 0));
  const inventory = player.getInventory();
  const combined = require("../plugins/items/data/skillcapes.json").combined;
  const Warmth = require("../plugins/minigames/wintertodt/Warmth.Wintertodt");
  const id = name => core.CacheDefinitions.getObjId(name);
  const check = (light, why) => {
    assert.equal(Darkness.hasLightSource(player), light, why);
    assert.equal(Darkness.brightness(player), light ? 3 : 0, why);
    cave.process(player);
    assert.equal(display.getVarbit(278), light ? 0 : 3, why);
  };
  for (const row of combined) {
    inventory.resetItems(); player.getEquipment().resetItems();
    const cape = id(row.cape);
    inventory.add(new core.Item(cape), false);
    assert.equal(Capes.hasPerk(player, "FIREMAKING", true), true, "the carried cape keeps the shared Firemaking flag");
    check(false, row.cape + " carried");
    EquipPacketListener.equip(player, cape, inventory.getSlotForItemId(cape), core.Inventory.INTERFACE_ID);
    assert.equal(player.getEquipment().getItems()[core.Equipment.CAPE_SLOT].getId(), cape, "native wear");
    player.getMovementQueue().process();
    assert.equal(Capes.hasPerk(player, "FIREMAKING"), true, "the worn cape keeps the shared Firemaking flag");
    check(false, row.cape + " worn");
    if (["skillcape_max_firecape", "skillcape_max_infernalcape"].includes(row.cape)) {
      assert.equal(Warmth.warmItems(player, core), 1, row.cape + " counts separately as Wintertodt warm clothing");
    }
  }
  for (const name of ["skillcape_firemaking", "skillcape_firemaking_trimmed", "skillcape_max", "skillcape_max_worn"]) {
    inventory.resetItems(); player.getEquipment().resetItems();
    const cape = id(name);
    inventory.add(new core.Item(cape), false);
    check(true, name + " carried");
    assert.equal(Darkness.wouldLeaveInDark(player, inventory.getItems()[inventory.getSlotForItemId(cape)]), true);
    EquipPacketListener.equip(player, cape, inventory.getSlotForItemId(cape), core.Inventory.INTERFACE_ID);
    assert.ok(player.getEquipment().getItems()[core.Equipment.CAPE_SLOT].getId() > 0, "native cape equipped");
    check(true, name + " worn");
  }
  inventory.resetItems(); player.getEquipment().resetItems();
  inventory.add(new core.Item(id("skillcape_max_infernalcape")), false);
  const I = core.ItemIdentifiers;
  inventory.add(new core.Item(I.CANDLE), false);
  check(false, "an extinguished candle adds no light");
  for (let n = 1; n <= 3; n++) {
    inventory.add(new core.Item(I.LIT_CANDLE), false);
    assert.equal(Darkness.brightness(player), n, "only the actual candles contribute");
    cave.process(player);
    assert.equal(display.getVarbit(278), 3 - n);
  }
  const candle = inventory.getItems().find(item => item.getId() === I.LIT_CANDLE);
  assert.equal(Darkness.wouldLeaveInDark(player, candle), false, "other candles remain");
  inventory.resetItems();
  inventory.add(new core.Item(id("skillcape_max_infernalcape")), false);
  inventory.add(new core.Item(I.LIT_CANDLE), false);
  const last = inventory.getItems().find(item => item.getId() === I.LIT_CANDLE);
  assert.equal(Darkness.wouldLeaveInDark(player, last), true, "a combined cape cannot replace the last real light");
  inventory.add(new core.Item(id("skillcape_firemaking")), false);
  assert.equal(Darkness.wouldLeaveInDark(player, last), false, "a genuine cape remains a light");
});
