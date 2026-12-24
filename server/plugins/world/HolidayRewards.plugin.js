"use strict";

// rareitems_diango: enum_708 indices, all that script450's eight 32-bit unlock masks can hold.
const REWARDS_ENUM = 708, RETRIEVAL_SCRIPT = 450, SLOT_LIMIT = 8 * 32;
const UNLOCKED_ATTRIBUTE = "holiday-rewards:unlocked";
const TITLE = "Diango's Holiday Item Retrieval";
const NO_SPACE = "You don't have enough inventory space to take that.";
const UNLOCK_MESSAGE = "You've unlocked a holiday item: ", RECEIVED_MESSAGE = "You've received a holiday item: ";
/** How live ends the unlock line for an item that waits at Diango (rsprox.net 2375 and 3915; Gilbert.HolidayRewards.js). */
const COLLECT = " - collect it from Diango.";
/** His answer to Holiday-items with nothing to give back (recording 911348, see BananaHat.HolidayRewards.js). */
const HAS_EVERYTHING = "It looks as if you already have everything!";
const sessions = new WeakMap();
const HouseRetrieval = require("../skills/construction/Retrieval.Construction");
const HouseState = require("../skills/construction/StorageState.Construction");
const registerThessalia = require("./holidayrewards/Thessalia.HolidayRewards");
const registerGilbert = require("./holidayrewards/Gilbert.HolidayRewards");
const registerBananaHat = require("./holidayrewards/BananaHat.HolidayRewards");
/**
 * What Holiday-items gives every account (OSRS Wiki). Runefest shield: "Players no longer need to redeem the code
 * runefest17 to unlock the item from Diango". Oculus orb: "claimed for free from Diango's Holiday Item Retrieval".
 */
const UNLOCKED_BY_DEFAULT = ["runefest17_shield", "oculus"];
let catalogue;

function data(api) {
  if (catalogue) return catalogue;
  const c = api.core.CacheDefinitions, names = c.getObjNames();
  const rows = new Map([...c.getEnumValues(REWARDS_ENUM)].filter(([slot,id]) => Number.isInteger(slot) && slot >= 0 && slot < SLOT_LIMIT && Number.isInteger(id) && id > 0));
  if (!rows.size) throw new Error("Missing Diango reward catalogue in active cache");
  const graph = new Map();
  function link(ids) {
    for (const id of ids) {
      if (!graph.has(id)) graph.set(id,new Set());
      for (const other of ids) graph.get(id).add(other);
    }
  }
  // Shared cache families, not item-name guesses: transformed styles remain owned.
  const table = c.getDbTableId("item_transmog");
  if (table != null) {
    const groupCol = c.getDbColumn(table,"group"), itemCol = c.getDbColumn(table,"namedobj");
    if (groupCol == null || itemCol == null) throw new Error("Missing item transmog columns");
    const groups = new Map();
    for (const row of c.getDbTableRows(table)) {
      const group=row.int(groupCol),id=row.int(itemCol);
      if (!groups.has(group)) groups.set(group,[]);
      if (id > 0) groups.get(group).push(id);
    }
    for (const ids of groups.values()) link(ids);
  }
  // Costume room cache alternate/alternate-set tables also cover older variants.
  for (const [base,alternate] of c.getEnumValues(3303)) if (alternate > 0) link([base,alternate]);
  for (const [base,enumId] of c.getEnumValues(3304)) link([base,...c.getEnumValues(enumId).values()].filter(id=>Number.isInteger(id)&&id>0));
  const families = new Map();
  for (const id of rows.values()) {
    const family = new Set([id]), pending=[id];
    for (let n=0;n<pending.length;n++) for (const other of graph.get(pending[n])??[]) if (!family.has(other)) {family.add(other);pending.push(other);}
    families.set(id,[...family]);
  }
  catalogue = {rows,families,names,byName:new Map([...rows.values()].map(id=>[names.get(id),id])),
    group:c.getInterfaceId("rareitems_diango"),items:c.getComponentId("rareitems_diango:items")};
  return catalogue;
}

function saved(player) {
  const value=player.getAttribute(UNLOCKED_ATTRIBUTE);
  return Array.isArray(value) ? value.filter(name=>typeof name === "string") : [];
}
function unlocked(player) { return [...new Set([...saved(player),...UNLOCKED_BY_DEFAULT])]; }
function unlock(api, request) {
  if (!request?.player || !Array.isArray(request.items)) return;
  const d=data(api);
  if (!request.items.every(name=>typeof name === "string" && d.byName.has(name))) {request.accepted=false;return;}
  request.player.setAttribute(UNLOCKED_ATTRIBUTE,[...new Set([...saved(request.player),...request.items])]);
  request.accepted=true;
}
// Rev 232 recording 3200: wearing or playing with a holiday item you hold but never
// unlocked registers it with Diango ("Check rank" on the same wreath does not).
// An item is its own entry; an alternate style counts only when its family holds exactly
// one entry (the 25th anniversary tabards share a family but are separate entries).
function catalogueEntry(api, itemId) {
  const d=data(api);
  if (!d.entryOf) {
    const owners=new Map();
    for (const id of d.rows.values()) for (const member of d.families.get(id)) {
      if (!owners.has(member)) owners.set(member,new Set());
      owners.get(member).add(id);
    }
    d.entryOf=new Map();
    for (const [member,entries] of owners) {
      if (entries.has(member)) d.entryOf.set(member,member);
      else if (entries.size===1) d.entryOf.set(member,[...entries][0]);
    }
  }
  return d.entryOf.get(itemId) ?? null;
}
function used(api, {player, itemId}) {
  if (!player || !Number.isInteger(itemId)) return;
  const entry=catalogueEntry(api,itemId);
  if (entry==null) return;
  const d=data(api), name=d.names.get(entry);
  register(api,player,name,true);
}
/** `end` is COLLECT for an item Diango now holds. */
function announceItem(api, player, start, id, end="") {
  player.sendMessage(`${start}<col=ef1020>${api.core.CacheDefinitions.getItem(id).name}</col>${end}`);
}
/** Adds one item to what Diango gives back. `announce` sends live's line for it, the first time only. */
function register(api, player, name, announce=false, end="") {
  const id=data(api).byName.get(name);
  if (id==null) throw new Error(`${name} is not in Diango's holiday catalogue`);
  if (unlocked(player).includes(name)) return;
  player.setAttribute(UNLOCKED_ATTRIBUTE,[...saved(player),name]);
  if (announce) announceItem(api,player,UNLOCK_MESSAGE,id,end);
}
function equipped(api, event) {
  if (event?.equipped === true) used(api, event);
}
function owns(api, player, family, includeInventory=true) {
  const banks=player.getBanks().slice(0,api.core.Bank.BANK_SEARCH_TAB_INDEX);
  const containers=[player.getEquipment(),...banks];
  if(includeInventory)containers.unshift(player.getInventory());
  // A planted Wintumber tree or scarecrow still belongs to the player (dug up, it comes back).
  const planted={player,itemIds:[]};api.emitCustomEvent("construction:planted",planted);
  return family.some(id=>planted.itemIds.includes(id)) || containers.some(container=>container && family.some(id=>container.getAmount(id)>0));
}
function masks(api, player) {
  const d=data(api),keys=new Set(unlocked(player)),result=new Array(8).fill(0);
  for (const [slot,id] of d.rows) {
    const family=d.families.get(id);
    // Scripts450/474 own exact inventory visibility, including showing a lost item again.
    // Captured mask bits must retain that entitlement; only external/alternate owners mask it.
    const alternateHeld=family.some(other=>other!==id&&player.getInventory().getAmount(other)>0);
    if(keys.has(d.names.get(id))&&!owns(api,player,family,false)&&!alternateHeld)result[slot>>5]|=1<<(slot&31);
  }
  return result;
}
function refresh(api,player) {
  const d=data(api),sender=player.getPacketSender();
  sender.sendInterfaceFlagsRange(d.items,0,SLOT_LIMIT-1,(1<<1)|(1<<10));
  sender.sendClientScript(RETRIEVAL_SCRIPT,TITLE,...masks(api,player));
}
function open(api,{player}) {
  if (player.busy() || player.getHitpoints() <= 0) return;
  if (!unlocked(player).some(name=>lost(api,player,data(api).byName.get(name)))) {
    const {DialogueChainBuilder,NpcDialogue,NpcIdentifiers}=api.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0,NpcIdentifiers.DIANGO,HAS_EVERYTHING)));
    return;
  }
  player.getPacketSender().sendInterface(data(api).group);
  sessions.set(player,true);
  refresh(api,player);
}
/** The Wiki has him say this before the list opens; recording 911348 goes from the player's line straight to it. */
const NOT_SAID = "Sure thing, let me just see what you're missing.";
function talkSkips(api,event) {
  if (event.npcId===api.core.NpcIdentifiers.DIANGO && event.playing?.page==="Diango" && event.text===NOT_SAID) event.skip=true;
}
/** "I'd like to check holiday items please!": the talk ends and the list opens. */
function talkOpens(api,event) {
  if (event.action!=="open_interface" || event.target!==TITLE) return;
  event.player.getPacketSender().sendInterfaceRemoval();
  open(api,event);
}
function eligible(api,player) {
  return sessions.has(player) && player.getInterfaceId()===data(api).group && player.getStatus()===api.core.PlayerStatus.NONE && player.getHitpoints()>0;
}
/** Unlocked, and not carried, worn, banked or planted: what Diango and Thessalia give back. */
function lost(api,player,id) {
  const d=data(api);
  return unlocked(player).includes(d.names.get(id)) && !owns(api,player,d.families.get(id));
}
/** The costume room's answer for this item or another style of it: `count` is how many it keeps. */
function stored(api,player,id) {
  const query={player,itemIds:data(api).families.get(id),outputId:id,mode:"inspect",count:0};
  api.emitCustomEvent("construction:costume-retrieve",query);
  return query;
}
/** Gives a lost item back, from the costume room if it is kept there. `resume` runs after a bank PIN it needs. */
function reclaim(api,player,id,resume) {
  if (!lost(api,player,id)) return null;
  const item=new api.core.Item(id,1),inventory=player.getInventory();
  if (inventory.getAddableAmount(item)!==1) {player.sendMessage(NO_SPACE);return "full";}
  const kept=stored(api,player,id);
  if (kept.count>0) {
    const guard={player,feature:"poh-costume-room",resume};
    api.emitCustomEvent("bank-pin:guard",guard);
    if (guard.locked) return "locked";
    kept.mode="retrieve";
    api.emitCustomEvent("construction:costume-retrieve",kept);
    if (!kept.taken) return null;
  } else inventory.addItem(item);
  return "given";
}
function take(api,event) {
  const {player}=event,d=data(api);
  if (event.buttonId!==d.items || !sessions.has(player)) return;
  event.handled=true;
  if ((event.opId??event.action)!==1 || !eligible(api,player)) return;
  const id=d.rows.get(event.slot);
  if (id) reclaim(api,player,id,open.bind(null,api,{player}));
}
/**
 * Hands over each of these items the player does not own, registering them all with Diango first, so what does not
 * fit now is his to give later. "given" once nothing is missing, else why it stopped (reclaim's "full" or "locked").
 * `announce` sends live's "You've received a holiday item: " line for each one handed over.
 */
function give(api,player,names,announce=false) {
  const ids=names.map(name=>data(api).byName.get(name));
  for (const name of names) register(api,player,name);
  for (const id of ids) {
    if (!lost(api,player,id)) continue;
    const result=reclaim(api,player,id,()=>give(api,player,names,announce));
    if (result!=="given") return result;
    if (announce) announceItem(api,player,RECEIVED_MESSAGE,id);
  }
  return "given";
}
/** Thessalia names her two items by cache name; after a PIN she hands the item straight over. */
function reclaimNamed(api,player,name) {
  return reclaim(api,player,data(api).byName.get(name),()=>reclaimNamed(api,player,name));
}
// Redeem-code (rsprox recs 3200 tick 318-328, local 1001332 ticks 143-154): op5 runs
// meslayer_mode9 "Please enter your code." with -1; an unknown code answers "That code was not
// recognised." on the next tick. The Wiki (Diango, Mystic cards) lists one code still in use,
// which plays the Diango transcript's mystic-cards conversation and gives the cards.
const CODE_PROMPT_SCRIPT = 110;
const CODE_PROMPT = "Please enter your code.";
const CODE_UNKNOWN = "That code was not recognised.";
// league_3_cardthrow is the Mystic cards (27645), Diango enum 708 slot 174.
const CODES = new Map([["v1r354cqu1r173und0", {item:"league_3_cardthrow", variant:"standard-dialogue-obtaining-mystic-cards"}]]);
function redeemPrompt(api,{player,npc}) {
  if (player.busy() || player.getHitpoints() <= 0) return true;
  player.setEnteredSyntaxAction({execute:(text)=>redeem(api,player,npc,text)});
  player.getPacketSender().sendClientScript(CODE_PROMPT_SCRIPT,CODE_PROMPT,-1);
  return true;
}
function redeem(api,player,npc,text) {
  // Ours: the code is matched without case or surrounding spaces.
  const code=CODES.get(String(text ?? "").trim().toLowerCase());
  if (!code || player.getHitpoints() <= 0) return player.sendMessage(CODE_UNKNOWN);
  const d=data(api),id=d.byName.get(code.item),name=code.item;
  register(api,player,name);
  // Ours: the cards are handed over as the conversation starts. With a set already owned
  // nothing more is given; with no room the unlock stays for Holiday-items.
  if (!owns(api,player,d.families.get(id))) {
    if (player.getInventory().getAddableAmount(new api.core.Item(id,1))===1) player.getInventory().adds(id,1);
    else announceItem(api,player,UNLOCK_MESSAGE,id);
  }
  api.emitCustomEvent("npc-dialogue:start",{player,npc,npcId:npc?.getId?.() ?? api.core.NpcIdentifiers.DIANGO,variant:code.variant,exact:true});
}
function closed(api,{player,interfaceId}) {if(interfaceId===data(api).group)sessions.delete(player);}
function changed(api,{player,interfaceId}) {if(interfaceId!==data(api).group)sessions.delete(player);}
function logout({player}) {sessions.delete(player);}

module.exports={name:"HolidayRewards",description:"Diango's Holiday-items interface to reclaim lost holiday items, tracking which rare holiday items and alternate styles a player has unlocked, his Redeem-code prompt and banana hat, and Gilbert's rainbow items.",register(api){
  api.persistAttribute(UNLOCKED_ATTRIBUTE,[]);
  api.persistAttribute(HouseState.HOUSE_ATTRIBUTE,HouseState.defaultHouse());
  api.persistAttribute(HouseState.DECORATIONS_ATTRIBUTE,{});
  api.onCustomEvent("holiday-rewards:unlock",unlock.bind(null,api));
  api.onCustomEvent("holiday-rewards:used",used.bind(null,api));
  // { itemId, family }: every style of one of Diango's items, itself included.
  api.onCustomEvent("holiday-rewards:family",request=>{request.family=[...data(api).families.get(request.itemId) ?? request.family];});
  api.onCustomEvent("equipment:changed",equipped.bind(null,api));
  api.onCustomEvent("construction:costume-retrieve",HouseRetrieval.retrieve.bind(null,api));
  api.onCustomEvent("construction:planted",HouseRetrieval.planted.bind(null,api));
  api.onNpcInteraction("Diango",{"Holiday-items":open.bind(null,api),"Redeem-code":redeemPrompt.bind(null,api)});
  api.onCustomEvent("holiday-rewards:open",open.bind(null,api));
  api.onCustomEvent("npc-dialogue:line",talkSkips.bind(null,api));
  api.onCustomEvent("npc-dialogue:action",talkOpens.bind(null,api));
  registerThessalia(api,{lost:(player,name)=>lost(api,player,data(api).byName.get(name)),reclaim:reclaimNamed.bind(null,api)});
  const handouts={
    unlocked:(player,name)=>unlocked(player).includes(name),
    unlock:register.bind(null,api),
    unlockAtDiango:(player,name)=>register(api,player,name,true,COLLECT),
    owns:(player,name)=>owns(api,player,data(api).families.get(data(api).byName.get(name))),
    stored:(player,name)=>stored(api,player,data(api).byName.get(name)).count>0,
    give:give.bind(null,api),
    itemId:name=>data(api).byName.get(name),
  };
  registerGilbert(api,handouts);
  registerBananaHat(api,handouts);
  api.onInterfaceActionClick(take.bind(null,api));
  api.onCustomEvent("interface:closed",closed.bind(null,api));
  api.onCustomEvent("interface:changed",changed.bind(null,api));
  api.onPlayerLogout(logout);
  api.onPlayerDisconnect(logout);
}};
