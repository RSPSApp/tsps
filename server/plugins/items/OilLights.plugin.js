/** Wiki oil lamps and sapphire lanterns: assemble, distil fuel, light and extinguish; the emerald lens and lantern's oil. */
const OIL_ATTRIBUTE='oil-lights:distilled-oil';
const RIMMINGTON_STILL_LOCATION='2937,3210,0',STILL_OIL_VARBIT=281;
// Both stills share one load of oil, as live keeps it in one varbit (281, lamp_oil_still_state) that each still sets
// and clears: rsprox 3189 at Dorgesh-Kaan, 468 and 3308 at Rimmington. Carrying oil from one to the other is inferred
// from that varbit, not captured. Saves from before hold the still's location instead of OIL; any of them is oil.
const OIL='oil';
// Synth sound 3226, played when a lantern is lit (rsprox captures, all lantern lightings).
const LIGHT_SOUND=3226;
const REPELLENT_STATE=RIMMINGTON_STILL_LOCATION+':repellent';
let api;
let core;
let families,filled,lit,empty;
function refresh(p){p.getInventory().refreshItems();}
function light(e){
 const I=core.ItemIdentifiers,p=e.player,ids=[e.usedItemId,e.usedWithItemId];if(!ids.includes(I.TINDERBOX))return;
 const id=ids.find(id=>id!==I.TINDERBOX),f=filled.get(id);if(!f&&!empty.has(id))return;e.handled=true;
 if(!f){p.sendMessage(empty.get(id).unfueled??'You need to fill the lantern with lamp oil first.');return;}
 if(p.getSkillManager().getCurrentLevel(core.Skill.FIREMAKING)<f.level){p.sendMessage('You need '+f.level+' Firemaking to light this.');return;}
 const item=[e.usedItem,e.usedWithItem].find(i=>i?.getId()===id);if(!item||!p.getInventory().contains(I.TINDERBOX))return;
 item.setId(f.lit);refresh(p);
 // Lanterns (rsprox captures: local 1000195 t17050/t17056 bullseye and oil, 1698/3015/3016 sapphire): the spam
 // line and synth 3226 in the click tick, no player sequence. The oil lamp's lighting was not captured, so it keeps
 // the firemaking sequence and gets no message or sound (Ours).
 if(f.lantern){p.getPacketSender().sendTypedMessage(core.ChatType.SPAM,'You light the lantern.');p.getPacketSender().sendSound(LIGHT_SOUND,100,0);}
 else p.performAnimation(new core.Animation(733));
 api.emitCustomEvent('oil-lights:lit',{player:p,itemId:f.lit});
}
function extinguish({player,item}){
 const f=lit.get(item.getId());if(!f)return false;
 // The last light in the dark stays lit. The candle lantern's captured refusal (rsprox local 1000134 t341) is used for
 // every lantern, whose Extinguish line it shares; the oil lamp's was not captured, so it refuses silently (Ours).
 const request={player,item,message:f.lantern?'Extinguishing the lantern would leave you without a light source.':undefined,refused:false};
 api.emitCustomEvent('darkness:extinguish',request);
 if(request.refused)return true;
 item.setId(f.filled);refresh(player);
 // rsprox captures: bullseye as a game message (95, 1754, local 1000448 t17210), oil and sapphire as spam (local
 // 1000195 t17060, local 1000448 t17214). The oil lamp's line was not captured.
 if(f.lantern)player.getPacketSender().sendTypedMessage(f.extinguishType,'You extinguish the lantern.');
 return true;
}
function hasOil(p){const held=p.getAttribute(OIL_ATTRIBUTE);return Boolean(held)&&held!==REPELLENT_STATE;}
function syncOil({player}){player.getPacketSender().sendVarbit(STILL_OIL_VARBIT,hasOil(player)?1:0);}
// Each still's own lines: Dorgesh-Kaan rsprox 3189 t1392-t1901, Rimmington 468 t5536-t5545 and 3308 t400-t402. They
// differ in the refining line's type and the already-full line. The imp repellent lines are ours.
function fuel(e){
 const p=e.player,I=core.ItemIdentifiers,name=core.ObjectDefinition.forPlayer(e.objectId??e.object.getId(),p)?.getName();if(!['Lamp oil still','Lamp still'].includes(name))return;
 const f=empty.get(e.itemId),isRepellent=e.itemId===I.IMP_REPELLENT,isJar=e.itemId===I.BUTTERFLY_JAR;
 if(e.itemId!==I.SWAMP_TAR&&!f&&!isRepellent&&!isJar)return;
 const l=e.object.getLocation(),rimmington=l.getX()+','+l.getY()+','+l.getZ()===RIMMINGTON_STILL_LOCATION;
 if((isRepellent||isJar)&&(e.handled||!rimmington))return;
 e.handled=true;
 if(isRepellent||isJar){
  if(p.isLeavingWorld?.())return;
  const inv=p.getInventory(),item=e.item,slot=e.itemSlot;
  if(inv.getItems()[slot]!==item||item?.getId()!==e.itemId)return;
  if(item.isPresetItem?.()===true||item.getMetaValue?.(core.Item.PRESET_META)===true||item.getMetaValue?.(core.Item.UNTRADEABLE_META)===true||item.getMetaValue?.(core.Item.UNBANKABLE_META)===true){p.sendMessage('Preset items cannot be used for this.');return;}
  if(isRepellent){
   if(p.getAttribute(OIL_ATTRIBUTE)){p.sendMessage('The still already contains something.');return;}
   inv.deleteAtSlot(slot,1);p.setAttribute(OIL_ATTRIBUTE,REPELLENT_STATE);refresh(p);return;
  }
  if(p.getAttribute(OIL_ATTRIBUTE)!==REPELLENT_STATE){p.sendMessage('Use imp repellent on the still first.');return;}
  item.setId(I.IMPLING_JAR);p.setAttribute(OIL_ATTRIBUTE,0);refresh(p);return;
 }
 if(e.itemId===I.SWAMP_TAR&&p.getAttribute(OIL_ATTRIBUTE)===REPELLENT_STATE){p.sendMessage('The still already contains something.');return;}
 if(e.itemId===I.SWAMP_TAR){if(hasOil(p)){p.sendMessage(rimmington?'There is already lamp oil in the still.':'There is already oil in the still.');return;}if(!p.getInventory().contains(I.SWAMP_TAR))return;p.getInventory().deleteNumber(I.SWAMP_TAR,1);p.setAttribute(OIL_ATTRIBUTE,OIL);syncOil({player:p});p.getPacketSender().sendTypedMessage(rimmington?core.ChatType.SPAM:core.ChatType.GAME,'You refine some swamp tar into lamp oil.');return;}
 if(!hasOil(p)){p.sendMessage('You will have to make some oil in the still first.');return;}
 const item=p.getInventory().getItems().find(i=>i?.getId()===e.itemId);if(!item)return;
 item.setId(f.filled);p.setAttribute(OIL_ATTRIBUTE,0);syncOil({player:p});refresh(p);
 p.getPacketSender().sendTypedMessage(core.ChatType.SPAM,e.itemId===I.EMPTY_OIL_LAMP?'You put some oil in the lamp.':'You put some oil in the lantern.');
}
// Lunar Diplomacy's emerald lens (rsprox capture of a full run, rev 243): into the cabin boy's unfinished frame it
// makes the unfuelled emerald lantern; into a filled bullseye lantern it swaps out the glass lens. Both lines are spam.
// The lens into an empty bullseye lantern is the same swap without the oil (Ours: not captured).
function emeraldLens(e){
 const p=e.player,I=core.ItemIdentifiers,ids=[e.usedItemId,e.usedWithItemId];if(!ids.includes(I.EMERALD_LENS))return false;
 const id=ids.find(id=>id!==I.EMERALD_LENS),recipe=[[I.BULLSEYE_LANTERN_UNF_,I.EMERALD_LANTERN_3,0],[I.BULLSEYE_LANTERN_EMPTY_,I.EMERALD_LANTERN_3,I.LANTERN_LENS],[I.BULLSEYE_LANTERN,I.EMERALD_LANTERN,I.LANTERN_LENS],[I.SAPPHIRE_LANTERN,I.EMERALD_LANTERN_3,I.SAPPHIRE],[I.SAPPHIRE_LANTERN_2,I.EMERALD_LANTERN,I.SAPPHIRE]].find(r=>r[0]===id);
 if(!recipe)return false;e.handled=true;
 const item=[e.usedItem,e.usedWithItem].find(i=>i?.getId()===id);if(!item||!p.getInventory().contains(I.EMERALD_LENS))return true;
 p.getInventory().deleteNumber(I.EMERALD_LENS,1);item.setId(recipe[1]);if(recipe[2])p.getInventory().adds(recipe[2],1);refresh(p);
 p.getPacketSender().sendTypedMessage(core.ChatType.SPAM,recipe[2]?(recipe[2]===I.SAPPHIRE?'You replace the sapphire with the emerald lens.':'You replace the lantern lens with the emerald lens.'):'You put the emerald lens into the lantern.');
 return true;
}
// Wiki (Bullseye lantern): the glass lens, the sapphire and the emerald lens "can be swapped with each other when
// the lantern is finished and unlit", so a lit lantern must be put out first.
function lens(e){
 if(emeraldLens(e))return;
 const p=e.player,I=core.ItemIdentifiers,ids=[e.usedItemId,e.usedWithItemId],sapphire=ids.includes(I.SAPPHIRE),glass=ids.includes(I.LANTERN_LENS);
 if(!sapphire&&!glass)return;const insert=sapphire?I.SAPPHIRE:I.LANTERN_LENS,id=ids.find(id=>id!==insert);
 const choices=sapphire?[[I.BULLSEYE_LANTERN_UNF_,I.SAPPHIRE_LANTERN,0],[I.BULLSEYE_LANTERN_EMPTY_,I.SAPPHIRE_LANTERN,I.LANTERN_LENS],[I.BULLSEYE_LANTERN,I.SAPPHIRE_LANTERN_2,I.LANTERN_LENS],[I.EMERALD_LANTERN_3,I.SAPPHIRE_LANTERN,I.EMERALD_LENS],[I.EMERALD_LANTERN,I.SAPPHIRE_LANTERN_2,I.EMERALD_LENS]]:[[I.BULLSEYE_LANTERN_UNF_,I.BULLSEYE_LANTERN_EMPTY_,0],[I.SAPPHIRE_LANTERN,I.BULLSEYE_LANTERN_EMPTY_,I.SAPPHIRE],[I.SAPPHIRE_LANTERN_2,I.BULLSEYE_LANTERN,I.SAPPHIRE],[I.EMERALD_LANTERN_3,I.BULLSEYE_LANTERN_EMPTY_,I.EMERALD_LENS],[I.EMERALD_LANTERN,I.BULLSEYE_LANTERN,I.EMERALD_LENS]];
 const recipe=choices.find(r=>r[0]===id);if(!recipe)return;e.handled=true;
 const level=sapphire?20:49,manager=p.getSkillManager(),actual=id===I.BULLSEYE_LANTERN_UNF_?manager.getCurrentLevel(core.Skill.CRAFTING):manager.getMaxLevel(core.Skill.CRAFTING);
 if(actual<level){p.sendMessage('You need '+level+' Crafting to fit this lens.');return;}
 const item=[e.usedItem,e.usedWithItem].find(i=>i?.getId()===id);if(!item||!p.getInventory().contains(insert))return;
 p.getInventory().deleteNumber(insert,1);item.setId(recipe[1]);if(recipe[2])p.getInventory().adds(recipe[2],1);refresh(p);
}
function attach(pluginApi){
 api=pluginApi;core=api.core;const I=core.ItemIdentifiers;
 const C=core.ChatType;
 families=[{empty:I.EMPTY_OIL_LAMP,filled:I.OIL_LAMP,lit:I.OIL_LAMP_3,level:12},{empty:I.EMPTY_OIL_LANTERN,filled:I.OIL_LANTERN,lit:I.OIL_LANTERN_3,level:26,lantern:true,extinguishType:C.SPAM},{empty:I.BULLSEYE_LANTERN_EMPTY_,filled:I.BULLSEYE_LANTERN,lit:I.BULLSEYE_LANTERN_3,level:49,lantern:true,extinguishType:C.GAME},{empty:I.SAPPHIRE_LANTERN,filled:I.SAPPHIRE_LANTERN_2,lit:I.SAPPHIRE_LANTERN_3,level:49,lantern:true,extinguishType:C.SPAM}];
 empty=new Map(families.map(f=>[f.empty,f]));filled=new Map(families.map(f=>[f.filled,f]));lit=new Map(families.map(f=>[f.lit,f]));
 // The unfuelled emerald lantern (20722) fills at the still like the bullseye frame it is built on (Ours: not
 // captured); lighting and putting out the filled one (9064/9065) belong to LightSources.
 empty.set(I.EMERALD_LANTERN_3,{empty:I.EMERALD_LANTERN_3,filled:I.EMERALD_LANTERN,unfueled:"You'll need to add some oil before you can light it."});
 api.persistAttribute(OIL_ATTRIBUTE);api.onPlayerLogin(syncOil);
 api.onItemOnItem(light,{noted:false});api.onItemOnItem(lens,{noted:false});api.onItemOnObject(fuel,{noted:false});
 api.onItemAction('Oil lamp',{Extinguish:extinguish});api.onItemAction('Oil lantern',{Extinguish:extinguish});api.onItemAction('Bullseye lantern',{Extinguish:extinguish});api.onItemAction('Sapphire lantern',{Extinguish:extinguish});
}
module.exports={name:'OilLights',description:'Handles oil lamps and lanterns: assembling them, distilling lamp oil at the Rimmington still, lighting with a tinderbox and extinguishing them.',members:true,register(api){attach(api);}};
