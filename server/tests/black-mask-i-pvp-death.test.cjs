// Run after `yarn build`: node --test tests/black-mask-i-pvp-death.test.cjs
//
// Wiki, Black mask (i): "If lost on death in PvP situations, the mask will lose its imbued status,
// but the player will be reimbursed". A real PvP death (PlayerDeathTask.dropItems with a player
// killer in the Wilderness, then the kept items returned and "player:died"), every plugin loaded,
// real Players and Inventories; only the ground-item registration is recorded.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

let core, I, Slayer, NmzCommon;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  Slayer = require("../plugins/items/SlayerHelmet.plugin")._test;
  NmzCommon = require("../plugins/minigames/nightmarezone/Common.NightmareZone");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const WILDERNESS_10 = [3090, 3600, 0];
const EDGEVILLE = [3090, 3490, 0];

let next = 9400;
function player(t, at = WILDERNESS_10) {
  const ch = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(ch));
  p.setIndex(next++); p.setUsername("bmd" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...at));
  t.after(() => p.setRegistered(false));
  return p;
}

/** A skulled death (nothing kept), as PlayerDeathTask runs it; returns the ground drops [owner, id, amount]. */
function die(t, victim, killer) {
  const drops = [];
  const original = ItemOnGroundManager.registerLocation;
  ItemOnGroundManager.registerLocation = (owner, item) => { drops.push([owner, item.getId(), item.getAmount()]); };
  t.after(() => { ItemOnGroundManager.registerLocation = original; });
  victim.setSkullTimer(500);
  const kept = PlayerDeathTask.dropItems(victim, killer, victim.getLocation());
  PlayerDeathTask.returnKeptItems(victim, kept);
  PM.emitCustomEvent("player:died", { player: victim, killer, itemsLost: true });
  ItemOnGroundManager.registerLocation = original;
  return drops;
}

test("a scroll-imbued mask lost to a PKer drops as the plain mask and gives the victim the scroll", (t) => {
  const victim = player(t);
  const killer = player(t);
  victim.getInventory().setItem(0, new core.Item(I.BLACK_MASK_10_I_, 1));
  const drops = die(t, victim, killer);
  assert.deepEqual(drops.filter(([, id]) => id !== I.BONES), [[killer, I.BLACK_MASK_10_, 1]], "the killer gets Black mask (10)");
  assert.equal(victim.getInventory().getAmount(I.BLACK_MASK_10_I_), 0);
  assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 1, "the scroll comes back");
  assert.equal(NmzCommon.points(victim), 0);
});

// Our cache marks Black mask (1)-(9) untradeable, which core would give back to the victim; the Wiki (Black mask
// infobox, Tradeable: Yes) and osrsreboxed-db list every charge level as tradeable, so the killer gets them too.
test("a partly charged mask (5) (i) lost to a PKer drops for the killer as Black mask (5), not back to the victim", (t) => {
  const victim = player(t);
  const killer = player(t);
  victim.getInventory().setItem(0, new core.Item(I.BLACK_MASK_5_I_, 1));
  const drops = die(t, victim, killer);
  assert.deepEqual(drops.filter(([, id]) => id !== I.BONES), [[killer, I.BLACK_MASK_5_, 1]], "the killer gets Black mask (5)");
  assert.equal(victim.getInventory().getAmount(I.BLACK_MASK_5_), 0, "the victim does not keep the plain mask");
  assert.equal(victim.getInventory().getAmount(I.BLACK_MASK_5_I_), 0);
  assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 1, "the scroll comes back");
});

test("a Nightmare Zone imbue is refunded in points, and the dropped mask carries no mark", (t) => {
  const victim = player(t);
  const killer = player(t);
  const mask = new core.Item(I.BLACK_MASK_I_, 1, { [Slayer.IMBUED_BY_NMZ_META]: true });
  victim.getEquipment().setItem(core.Equipment.HEAD_SLOT, mask);
  const drops = die(t, victim, killer);
  assert.deepEqual(drops, [[killer, I.BLACK_MASK, 1]]);
  assert.equal(mask.getMetaValue(Slayer.IMBUED_BY_NMZ_META), undefined, "no forged mark for the killer");
  assert.equal(NmzCommon.points(victim), 1_250_000, "the whole price back");
  assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 0, "no scroll as well");
});

/** A full backpack after the death: untradeables a death in the Wilderness gives back. */
function fillKept(victim) {
  for (let slot = 0; slot < 28; slot++) victim.getInventory().setItem(slot, new core.Item(I.FIRE_CAPE, 1));
}

test("with a full backpack after the death the scroll goes to the bank, never the death tile", (t) => {
  const victim = player(t);
  victim.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(I.BLACK_MASK_I_, 1));
  fillKept(victim);
  const drops = die(t, victim, player(t));
  assert.equal(victim.getInventory().getFreeSlots(), 0, "28 (broken) fire capes came back and fill it");
  assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 0);
  assert.equal(drops.some(([, id]) => id === I.SCROLL_OF_IMBUING), false, "nothing on the floor");
  const banked = core.Bank.getTabForItem(victim, I.SCROLL_OF_IMBUING);
  assert.equal(victim.getBank(banked).getAmount(I.SCROLL_OF_IMBUING), 1, "the scroll is banked");
});

test("with the bank full too the scroll lands where the victim respawned, a tick later", (t) => {
  const victim = player(t);
  victim.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(I.BLACK_MASK_I_, 1));
  fillKept(victim);
  const bank = victim.getBank(0);
  for (let slot = 0; bank.getFreeSlots() > 0; slot++) bank.setItem(slot, new core.Item(1000 + slot, 1));
  const drops = [];
  const original = ItemOnGroundManager.registerLocation;
  t.after(() => { ItemOnGroundManager.registerLocation = original; });
  die(t, victim, player(t));
  victim.moveTo(new core.Location(3222, 3218, 0)); // the respawn, as PlayerDeathTask moves after "player:died"
  ItemOnGroundManager.registerLocation = (owner, item, at) => { drops.push([owner, item.getId(), at.getX(), at.getY()]); };
  core.TaskManager.process();
  assert.deepEqual(drops, [[victim, I.SCROLL_OF_IMBUING, 3222, 3218]], "the victim's own, at the respawn point");
});

test("a protected mask, a monster's kill or a death outside the Wilderness keeps the imbue", (t) => {
  const protectedVictim = player(t);
  protectedVictim.getInventory().setItem(0, new core.Item(I.BLACK_MASK_I_, 1));
  const kept = PlayerDeathTask.dropItems(protectedVictim, player(t), protectedVictim.getLocation());
  assert.deepEqual(kept.map((item) => item.getId()), [I.BLACK_MASK_I_], "kept as one of the three");

  for (const [where, killer] of [[WILDERNESS_10, null], [EDGEVILLE, "player"]]) {
    const victim = player(t, where);
    const mask = new core.Item(I.BLACK_MASK_I_, 1);
    victim.getInventory().setItem(0, mask);
    const drops = die(t, victim, killer ? player(t) : null);
    assert.equal(drops.some(([, id]) => id === I.BLACK_MASK), false);
    assert.equal(mask.getId(), I.BLACK_MASK_I_, "still imbued (kept, or in the grave)");
    assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 0);
  }
});

test("Items Kept on Death shows the mask lost on a PvP death and kept otherwise", (t) => {
  const p = player(t);
  p.getInventory().setItem(0, new core.Item(I.BLACK_MASK_I_, 1));
  let lost = { item: p.getInventory().get(0), wildernessLevel: 10, lost: false };
  PM.emitCustomEvent("items:lost-to-pvp-killer", lost);
  assert.equal(lost.lost, true);
  lost = { item: new core.Item(I.BLACK_MASK, 1), wildernessLevel: 10, lost: false };
  PM.emitCustomEvent("items:lost-to-pvp-killer", lost);
  assert.equal(lost.lost, false, "a plain mask is tradeable already");
});

test("the shared preview query preserves the mask's Wilderness and metadata guards", () => {
  for (const wildernessLevel of [0, 21]) {
    for (const restricted of [false, true]) {
      const item = new core.Item(I.BLACK_MASK_I_, 1, restricted ? { [core.Item.UNTRADEABLE_META]: true } : null);
      const query = { item, wildernessLevel, lost: false };
      PM.emitCustomEvent("items:lost-to-pvp-killer", query);
      assert.equal(query.lost, wildernessLevel > 0 && !restricted);
      assert.equal(item.getId(), I.BLACK_MASK_I_, "the preview does not change the mask");
    }
  }
});

// Wiki, Items Kept on Death, Slayer helmet (imbued or non-imbued) in PvP: "Dropped to the PKer as a black mask. The
// imbue cost is refunded to the victim. The other parts are lost."
test("a scroll-imbued Slayer helmet (i) lost to a PKer drops as a black mask and gives the victim the scroll", (t) => {
  const victim = player(t);
  const killer = player(t);
  victim.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(I.SLAYER_HELMET_I_, 1));
  const drops = die(t, victim, killer);
  assert.deepEqual(drops.filter(([, id]) => id !== I.BONES), [[killer, I.BLACK_MASK, 1]], "the killer gets a black mask");
  assert.equal(victim.getEquipment().getAmount(I.SLAYER_HELMET_I_) + victim.getInventory().getAmount(I.SLAYER_HELMET_I_), 0,
    "the helmet is not given back");
  for (const part of [I.EARMUFFS, I.FACEMASK, I.NOSE_PEG, I.SPINY_HELMET, I.ENCHANTED_GEM]) {
    assert.equal(victim.getInventory().getAmount(part), 0, "the other parts are lost");
  }
  assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 1, "the scroll comes back");
});

/** How many of an item the player's gravestone holds. */
const graved = (player, id) => (player.getAttribute("gravestones:grave")?.items ?? []).filter((item) => item.id === id).length;

test("a Nightmare Zone imbued recoloured helmet refunds the points, and its head goes to the victim's grave", (t) => {
  const victim = player(t);
  const killer = player(t);
  const hydra = core.CacheDefinitions.getObjId("slayer_helm_i_hydra");
  victim.getInventory().setItem(0, new core.Item(hydra, 1, { [Slayer.IMBUED_BY_NMZ_META]: true }));
  const drops = die(t, victim, killer);
  assert.deepEqual(drops.filter(([, id]) => id !== I.BONES), [[killer, I.BLACK_MASK, 1]]);
  assert.equal(victim.getInventory().getAmount(hydra), 0);
  const head = core.CacheDefinitions.getObjId("poh_alchemical_hydra_head");
  assert.deepEqual([graved(victim, head), victim.getInventory().getAmount(head)], [1, 0], "the recolour item goes to the victim's grave");
  assert.equal(NmzCommon.points(victim), 1_250_000, "the helmet's imbue price back");
  assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 0, "no scroll as well");
});

test("a plain Slayer helmet lost to a PKer drops as a black mask with nothing refunded", (t) => {
  const victim = player(t);
  const killer = player(t);
  victim.getInventory().setItem(0, new core.Item(I.SLAYER_HELMET, 1));
  const drops = die(t, victim, killer);
  assert.deepEqual(drops.filter(([, id]) => id !== I.BONES), [[killer, I.BLACK_MASK, 1]]);
  assert.equal(victim.getInventory().getAmount(I.SLAYER_HELMET), 0);
  assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 0);
  assert.equal(NmzCommon.points(victim), 0);
});

test("a protected helmet, a monster's kill or a death outside the Wilderness keeps the Slayer helmet (i)", (t) => {
  const protectedVictim = player(t);
  protectedVictim.getInventory().setItem(0, new core.Item(I.SLAYER_HELMET_I_, 1));
  const kept = PlayerDeathTask.dropItems(protectedVictim, player(t), protectedVictim.getLocation());
  assert.deepEqual(kept.map((item) => item.getId()), [I.SLAYER_HELMET_I_], "kept as one of the three");

  for (const [where, killer] of [[WILDERNESS_10, null], [EDGEVILLE, "player"]]) {
    const victim = player(t, where);
    victim.getInventory().setItem(0, new core.Item(I.SLAYER_HELMET_I_, 1));
    const drops = die(t, victim, killer ? player(t) : null);
    assert.equal(drops.some(([, id]) => id === I.BLACK_MASK), false);
    assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 0);
  }
});

test("Items Kept on Death shows a Slayer helmet (i), plain or Soul Wars helmet lost on a PvP death, not the Emir's Arena one", () => {
  for (const [id, expected] of [[I.SLAYER_HELMET_I_, true], [I.SLAYER_HELMET, true],
    [core.CacheDefinitions.getObjId("sw_slayer_helm_i"), true], [core.CacheDefinitions.getObjId("sw_black_mask_5"), true],
    [core.CacheDefinitions.getObjId("pvpa_slayer_helm_i"), false]]) {
    const query = { item: new core.Item(id, 1), wildernessLevel: 10, lost: false };
    PM.emitCustomEvent("items:lost-to-pvp-killer", query);
    assert.equal(query.lost, expected, String(id));
  }
});

test("a plain recoloured helmet gives its head back; a Hooded one loses its hood with the other parts", (t) => {
  const victim = player(t);
  const killer = player(t);
  const black = core.CacheDefinitions.getObjId("slayer_helm_black");
  const kbd = core.CacheDefinitions.getObjId("poh_trophydrop_kbd");
  const hooded = core.CacheDefinitions.getObjId("slayer_helm_hooded");
  const hood = core.CacheDefinitions.getObjId("skillcape_slayer_hood");
  victim.getInventory().setItem(0, new core.Item(black, 1));
  victim.getInventory().setItem(1, new core.Item(hooded, 1));
  const drops = die(t, victim, killer);
  assert.deepEqual(drops.filter(([, id]) => id !== I.BONES), [[killer, I.BLACK_MASK, 1], [killer, I.BLACK_MASK, 1]]);
  assert.equal(victim.getInventory().getAmount(black) + victim.getInventory().getAmount(hooded), 0);
  assert.deepEqual([graved(victim, kbd), victim.getInventory().getAmount(kbd)], [1, 0], "the KBD heads go to the grave");
  assert.equal(victim.getInventory().getAmount(hood), 0, "the hood is lost");
  assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 0, "nothing was imbued");
});

// Wiki, Black mask (i): lost on a PvP death, "the player will be reimbursed" the NMZ points, Zeal Tokens or scroll.
// The Nomad's imbue costs 500 tokens (enum 3543).
const zealTokens = (p) => require("../plugins/minigames/soulwars/Common.SoulWars").getVarp(p, "zeal_tokens");

test("a Soul Wars imbued mask (5) lost to a PKer drops as Black mask (5) and refunds the Zeal Tokens", (t) => {
  const victim = player(t);
  const killer = player(t);
  const mask = core.CacheDefinitions.getObjId("sw_black_mask_5");
  victim.getInventory().setItem(0, new core.Item(mask, 1));
  const drops = die(t, victim, killer);
  assert.deepEqual(drops.filter(([, id]) => id !== I.BONES), [[killer, I.BLACK_MASK_5_, 1]]);
  assert.equal(victim.getInventory().getAmount(mask), 0);
  assert.equal(zealTokens(victim), 500, "the imbue's tokens back");
  assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 0, "no scroll as well");
});

test("a Soul Wars imbued Hydra helmet drops as a black mask, sends the head to the grave and refunds the Zeal Tokens", (t) => {
  const victim = player(t);
  const killer = player(t);
  const helm = core.CacheDefinitions.getObjId("sw_slayer_helm_i_hydra");
  victim.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(helm, 1));
  const drops = die(t, victim, killer);
  assert.deepEqual(drops.filter(([, id]) => id !== I.BONES), [[killer, I.BLACK_MASK, 1]]);
  assert.equal(victim.getEquipment().getAmount(helm) + victim.getInventory().getAmount(helm), 0);
  assert.equal(graved(victim, core.CacheDefinitions.getObjId("poh_alchemical_hydra_head")), 1);
  assert.equal(zealTokens(victim), 500);
  assert.equal(NmzCommon.points(victim), 0);
  assert.equal(victim.getInventory().getAmount(I.SCROLL_OF_IMBUING), 0);
});


// #6002: current-cache recolours through real paint and World/PlayerDeath producers.
const RECOLOURS = [[12771,4151,12773],[12769,4151,12774],[12757,11235,12766],
  [12759,11235,12765],[12761,11235,12767],[12763,11235,12768]];
let recolourMaps = false;
function worldActors(t, at = [3090,3600,0]) {
  if (!recolourMaps) {
    core.RegionManager.init(); core.RegionManager.loadMapFiles(3090,3600); core.RegionManager.loadMapFiles(3222,3218);
    recolourMaps = true;
  }
  const victim = player(t), killer = player(t);
  core.RegionManager.loadMapFiles(at[0],at[1]);
  for (const [p,y] of [[victim,at[1]],[killer,at[1]+1]]) {
    p.setLocation(new core.Location(at[0],y,at[2])); p.setRights(core.PlayerRights.NONE);
    for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill,99,false).setCurrentLevels(skill,99,false);
    p.setRegistered(false); assert.equal(core.World.getPlayers().add(p),true); p.setNeedsPlacement(false);
    t.after(() => { p.getCombat().reset(); core.TaskManager.cancelTasks(p); core.World.getPlayers().removes(p); });
  }
  return {victim,killer};
}
function worldDeath(t,victim,killer,{skulled=true,afterFatal}={}) {
  const floor=[], callbacks=[], messages=[];
  for (const p of [victim,killer].filter(Boolean)) { const send=p.sendMessage.bind(p); t.mock.method(p,'sendMessage',text=>{messages.push(text);return send(text);}); }
  const register=core.ItemOnGroundManager.registerLocation;
  t.mock.method(core.ItemOnGroundManager,'registerLocation',(owner,item,location,...rest)=>{
    floor.push({owner,id:item.getId(),amount:item.getAmount(),meta:item.getMeta()});
    return register.call(core.ItemOnGroundManager,owner,item,location,...rest);
  });
  const emit=PM.emitPlayerDeathItemDrop;
  t.mock.method(PM,'emitPlayerDeathItemDrop',event=>{ callbacks.push({id:event.item.getId(),player:event.player,killer:event.killer}); return emit.call(PM,event); });
  t.mock.method(core.AccuracyFormulasDpsCalc,'rollAccuracy',()=>true);
  t.mock.method(Math,'random',()=>0.99);
  if(skulled) core.CombatFactory.skull(victim,core.SkullType.WHITE_SKULL,core.CombatFactory.PVP_SKULL_SECONDS);
  else victim.setSkullTimer(0);
  if(killer) { victim.setHitpoints(1); killer.getCombat().attack(victim); }
  else victim.setHitpoints(0);
  let fatalObserved=false;
  for(let i=0;i<18;i++){
    core.World.process();
    if(!fatalObserved&&victim.isDyingReturn()){fatalObserved=true;afterFatal?.();}
  }
  assert.ok(callbacks.some(e=>e.player===victim&&e.killer===killer),'actual fatal combat reaches PlayerDeath item callback with real killer: '+JSON.stringify({messages,hp:victim.getHitpoints(),at:[victim.getLocation().getX(),victim.getLocation().getY()],killerHp:killer?.getHitpoints()}));
  assert.equal(victim.isDyingReturn(),false,'actual death and respawn finished');
  return {floor,callbacks};
}

test('recolour canonical paints produce the four current-cache bows',t=>{
  const p=player(t);
  for(const [paint,base,result] of RECOLOURS){
    p.getInventory().resetItems(); const dye=new core.Item(paint,1),weapon=new core.Item(base,1);
    p.getInventory().setItem(0,dye);p.getInventory().setItem(1,weapon);
    const event={player:p,usedItem:dye,usedWithItem:weapon,usedItemId:paint,usedWithItemId:base,usedItemSlot:0,usedWithItemSlot:1,handled:false};
    PM.emitItemOnItem(event);assert.equal(event.handled,true);
    assert.equal(p.getInventory().getAmount(result),1,`paint ${paint} creates canonical ${result}`);
  }
});

test('recolour original real World death loses the coloured whip as base for the killer',t=>{
  const {victim,killer}=worldActors(t);
  victim.getInventory().setItem(0,new core.Item(12773,1,{'recolour-qa':'preserve'}));
  victim.getInventory().setItem(1,new core.Item(I.RUNE_PLATEBODY,1));
  const {floor}=worldDeath(t,victim,killer);
  assert.ok(floor.some(e=>e.id===I.RUNE_PLATEBODY&&e.owner===killer),'ordinary tradeable positive reaches dangerous death');
  assert.equal(victim.getInventory().getAmount(12773),0);
  assert.deepEqual(floor.filter(e=>e.id===I.ABYSSAL_WHIP).map(e=>[e.owner===killer,e.amount,e.meta]),[[true,1,{'recolour-qa':'preserve'}]]);
  assert.equal(floor.some(e=>[12773,12771].includes(e.id)),false,'no coloured weapon or dye refund');
});


for(const [colourPrice,basePrice] of [[100,2000],[2000,100]]) {
  test(`recolour price-floor uses final base value ${colourPrice} to ${basePrice}`,t=>{
    const L=require('../plugins/items/LootKeys.plugin');
    const {victim,killer}=worldActors(t);
    victim.getInventory().setItem(0,new core.Item(12773,1));
    victim.getInventory().setItem(1,new core.Item(I.RUNE_PLATEBODY,1));
    killer.setAttribute(L.ENABLED_ATTRIBUTE,true);
    killer.setAttribute(L.SETTINGS_ATTRIBUTE,{includeSupplies:true,floorValue:1000});
    t.mock.method(core.ItemDefinition.forId(12773),'getGrandExchangeValue',()=>colourPrice);
    t.mock.method(core.ItemDefinition.forId(4151),'getGrandExchangeValue',()=>basePrice);
    const {floor}=worldDeath(t,victim,killer);
    const contents=killer.getInventory().getValidItems().filter(L.isLootKey).flatMap(L.keyItems);
    const floorBases=floor.filter(e=>e.id===4151).reduce((n,e)=>n+e.amount,0);
    const keyBases=contents.filter(e=>e.id===4151).reduce((n,e)=>n+e.amount,0);
    assert.equal(floorBases,basePrice>=1000?1:0,'expensive final base goes on floor');
    assert.equal(keyBases,basePrice<1000?1:0,'cheap final base goes in key');
    assert.equal(floorBases+keyBases,1,'one final base, never both key and floor');
  });
}


const LKeys=()=>require('../plugins/items/LootKeys.plugin');
const baseDrops=(floor,id)=>floor.filter(e=>e.id===id).reduce((n,e)=>n+e.amount,0);

test('recolour all six plus duplicate inventory/equipment copies lose exactly their bases and metadata',t=>{
  const {victim,killer}=worldActors(t);
  for(const [i,[,base,result]] of RECOLOURS.entries()) victim.getInventory().setItem(i,new core.Item(result,1,{ 'recolour-qa':i }));
  victim.getEquipment().setItem(core.Equipment.WEAPON_SLOT,new core.Item(12773,1,{'recolour-qa':'equipped'}));
  const {floor}=worldDeath(t,victim,killer);
  assert.equal(baseDrops(floor,4151),3);assert.equal(baseDrops(floor,11235),4);
  assert.equal(victim.getInventory().getValidItems().length,0);
  assert.equal(floor.filter(e=>[4151,11235].includes(e.id)).every(e=>e.owner===killer&&e.meta?.['recolour-qa']!==undefined),true);
  assert.equal(floor.some(e=>RECOLOURS.some(([paint,,result])=>[paint,result].includes(e.id))),false);
  // A second actual death of this same actor cannot pay the old recolours again.
  victim.setLocation(new core.Location(3090,3600,0));killer.setLocation(new core.Location(3090,3601,0));
  victim.getInventory().setItem(0,new core.Item(I.RUNE_PLATEBODY,1));
  const second=worldDeath(t,victim,killer);
  assert.equal(baseDrops(second.floor,4151)+baseDrops(second.floor,11235),0);
});

for(const protection of ['ranked','prayer'])test(`recolour protected by ${protection} stays coloured`,t=>{
  const {victim,killer}=worldActors(t);
  victim.getInventory().setItem(0,new core.Item(12773,1));
  if(protection==='prayer')victim.getPrayerActive()[core.PrayerHandler.PROTECT_ITEM]=true;
  if(protection==='privileged')victim.setRights(core.PlayerRights.DEVELOPER);
  const {floor}=worldDeath(t,victim,killer,{skulled:protection!=='ranked'});
  assert.equal(victim.getInventory().getAmount(12773),1);
  assert.equal(baseDrops(floor,4151),0);
});

test('recolour unskulled beyond three actually higher valued items is lost',t=>{
  const {victim,killer}=worldActors(t);const coloured=new core.Item(12773,1);
  victim.getInventory().setItem(0,coloured);
  for(const [i,id] of [I.TWISTED_BOW,I.ELYSIAN_SPIRIT_SHIELD,I.DRAGON_CLAWS].entries()){
    const valuable=new core.Item(id,1);
    assert.ok(core.PlayerDeathTask.keepValue(valuable)>core.PlayerDeathTask.keepValue(coloured),'hydrated actual keep value exceeds recolour');
    victim.getInventory().setItem(i+1,valuable);
  }
  const {floor}=worldDeath(t,victim,killer,{skulled:false});
  assert.equal(baseDrops(floor,4151),1);assert.equal(victim.getInventory().getAmount(12773),0);
});

test('recolour free preset copies are destroyed, not converted into unrestricted loot',t=>{
  const {victim,killer}=worldActors(t);
  victim.getInventory().setItem(0,new core.Item(12773,1,{[core.Item.PRESET_META]:true,[core.Item.UNTRADEABLE_META]:true,[core.Item.UNBANKABLE_META]:true}));
  victim.getInventory().setItem(1,new core.Item(I.RUNE_PLATEBODY,1));
  const {floor}=worldDeath(t,victim,killer);assert.equal(baseDrops(floor,4151),0);
  assert.equal(victim.getInventory().getAmount(12773),0);
});

test('recolour PvM outside Wilderness keeps cosmetic and creates no base loot',t=>{
  const {victim}=worldActors(t,[3090,3490,0]);victim.getInventory().setItem(0,new core.Item(12773,1));
  const {floor}=worldDeath(t,victim,null);assert.equal(victim.getInventory().getAmount(12773),1);assert.equal(baseDrops(floor,4151),0);
});

for(const keyMode of ['disabled','limit','ironman'])test(`recolour ${keyMode} uses ordinary base floor ownership without duplicate key`,t=>{
  const {victim,killer}=worldActors(t);const L=LKeys();
  victim.getInventory().setItem(0,new core.Item(12773,1,{'recolour-qa':keyMode}));
  killer.setAttribute(L.ENABLED_ATTRIBUTE,keyMode!=='disabled');
  if(keyMode==='limit')for(let i=0;i<5;i++)killer.getInventory().setItem(i,L.createKey([],i));
  if(keyMode==='ironman')killer.setAttribute('ironman:mode','ironman');
  const {floor}=worldDeath(t,victim,killer);
  const bases=floor.filter(e=>e.id===4151);
  assert.equal(bases.length,1);assert.equal(bases[0].owner,keyMode==='ironman'?victim:killer);
  const contents=killer.getInventory().getValidItems().filter(L.isLootKey).flatMap(L.keyItems);
  assert.equal(contents.filter(e=>e.id===4151).length,0);
});

test('recolour global PvP at level zero uses configured global boundary',t=>{
  const worldConfig=require('../dist/game/definition/WorldDefinition');
  const {WORLD_ZONE_BOUNDARIES}=worldConfig;
  const {AreaManager}=require('../dist/game/model/areas/AreaManager');
  const areaCount=AreaManager.areas.length;
  const originalTag=worldConfig.hasGlobalWorldTag;
  t.mock.method(worldConfig,'hasGlobalWorldTag',tag=>tag==='pvp'||originalTag(tag));
  const {Boundary}=require('../dist/game/model/Boundary');
  const global=new Boundary(0,0x3fff,0,0x3fff,0);WORLD_ZONE_BOUNDARIES.pvp.push(global);
  const startup=[];
  require('../plugins/areas/Wilderness.plugin').register({...PM.createApi('RecolourGlobalWorld'),onServerStartup:fn=>startup.push(fn)});
  startup.forEach(fn=>fn());
  try{
    const {victim,killer}=worldActors(t,[3392,3595,0]);victim.getInventory().setItem(0,new core.Item(12773,1));
    assert.equal(core.Wilderness.levelAt(3392,3595),0);assert.equal(core.Wilderness.isIn(victim),true);
    assert.equal(baseDrops(worldDeath(t,victim,killer).floor,4151),1);
  }finally{AreaManager.areas.splice(areaCount);WORLD_ZONE_BOUNDARIES.pvp.splice(WORLD_ZONE_BOUNDARIES.pvp.indexOf(global),1);}
});

test('recolour actual BH arena uses existing context with keys off',t=>{
  const {victim,killer}=worldActors(t,[3363,4037,0]);victim.getInventory().setItem(0,new core.Item(12774,1));
  assert.equal(LKeys().hasEnabledLootKeys(killer),false);
  const query={killer,victim,allowed:false};PM.emitCustomEvent('loot-keys:eligible-kill',query);assert.equal(query.allowed,true,'real BH arena-pair owner answers even when keys off');
  assert.equal(core.Wilderness.isIn(victim),false,'BH case cannot accidentally rely on geographic Wilderness');
  for(let i=0;i<12;i++)core.World.process();
  assert.equal(baseDrops(worldDeath(t,victim,killer).floor,4151),1);
});

test('recolour real victim killed by a bot still loses its base, not a bot-victim reward override',t=>{
  const {victim,killer}=worldActors(t);victim.getInventory().setItem(0,new core.Item(12773,1));
  t.mock.method(killer,'isPlayerBot',()=>true);
  assert.equal(victim.isPlayerBot(),false);
  assert.equal(baseDrops(worldDeath(t,victim,killer).floor,4151),1);
});


test('recolour privileged item-death policy preserves its actual item callback guard',t=>{
  const {victim,killer}=worldActors(t);victim.setRights(core.PlayerRights.DEVELOPER);
  victim.getInventory().setItem(0,new core.Item(12773,1));
  const kept=PlayerDeathTask.dropItems(victim,killer,victim.getLocation());
  PlayerDeathTask.returnKeptItems(victim,kept);
  assert.equal(victim.getInventory().getAmount(12773),1);
  assert.equal(victim.getInventory().getAmount(4151),0);
});


test('recolour collector follows existing ring conversion and handled destruction owners',t=>{
  const {victim,killer}=worldActors(t);const L=LKeys();killer.setAttribute(L.ENABLED_ATTRIBUTE,true);
  victim.getInventory().setItem(0,new core.Item(12773,1));
  victim.getInventory().setItem(1,new core.Item(20788,1)); // Ring of wealth (i) (3)
  victim.getInventory().setItem(2,new core.Item(I.CLUE_BOX,1));
  const {floor}=worldDeath(t,victim,killer);
  const contents=killer.getInventory().getValidItems().filter(L.isLootKey).flatMap(L.keyItems);
  assert.equal(contents.filter(e=>e.id===4151).length,1);
  assert.equal(contents.some(e=>e.id===11984),true,'existing ring owner supplies unimbued ring to key');
  assert.equal(contents.some(e=>e.id===20788||e.id===I.CLUE_BOX),false);
  assert.equal(floor.some(e=>e.id===4151||e.id===20788||e.id===I.CLUE_BOX),false);
  assert.equal(victim.getInventory().getAmount(I.CLUE_BOX),0);
});

test('recolour preview uses the actual PvP toggle at wilderness level zero, excluding legacy placeholders',t=>{
  const handlers=new Map();
  require('../plugins/interface/ItemsKeptOnDeath.plugin').register({core,getPrayerHandler:()=>core.PrayerHandler,
    emitCustomEvent:(name,event)=>PM.emitCustomEvent(name,event),onInterfaceActionButton:(uid,fn)=>handlers.set(uid,fn)});
  const p=player(t);p.setLocation(new core.Location(...EDGEVILLE));p.setSkullTimer(500);
  RECOLOURS.forEach(([,base,result],i)=>p.getInventory().setItem(i,new core.Item(result,1)));
  let packets;
  const sender=p.getPacketSender(),send=sender.sendInterfaceScript.bind(sender);
  t.mock.method(sender,'sendInterfaceScript',(...args)=>{packets=args;return send(...args);});
  handlers.get((387<<16)|5)({player:p});
  assert.equal(packets[1][2],0);
  assert.deepEqual(packets[4][468].slots.map(s=>s.itemId),new Array(6).fill(323),'PvM cosmetics shown kept');
  handlers.get((4<<16)|12)({player:p,action:2});
  assert.equal(packets[1][2],0);
  assert.deepEqual(packets[4][468].slots.map(s=>s.itemId),new Array(6).fill(1991),'PvP level0 cosmetics shown lost');
  for(const id of [15072,15074]){const query={item:new core.Item(id,1),wildernessLevel:0,lost:false};PM.emitCustomEvent('items:lost-to-pvp-killer',query);assert.equal(query.lost,false,'old placeholder IDs gain no recolour loss policy');}
});

// The captured killer can move during the ordinary death-animation window.
test('recolour fatal-hit killer relocation does not restore a lost cosmetic',t=>{
  const {victim,killer}=worldActors(t);let relocated=false;
  victim.getInventory().setItem(0,new core.Item(12773,1));
  victim.getInventory().setItem(1,new core.Item(I.RUNE_PLATEBODY,1));
  const {floor}=worldDeath(t,victim,killer,{afterFatal(){
    assert.equal(victim.getHitpoints(),0);
    killer.getCombat().reset();killer.setLocation(new core.Location(3090,3490,0));relocated=true;
  }});
  assert.equal(relocated,true,'killer leaves after actual fatal hit and before death-item delivery');
  assert.ok(floor.some(e=>e.id===I.RUNE_PLATEBODY&&e.owner===killer),'captured killer still receives ordinary dangerous-death loot');
  assert.equal(victim.getInventory().getAmount(12773),0);
  assert.equal(baseDrops(floor,4151),1);
});
