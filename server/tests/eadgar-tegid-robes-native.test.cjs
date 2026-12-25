// Real NPC/dialogue packets using the imported Eadgar's Ruse transcript.
const assert=require('node:assert/strict');
const {before,after,test,mock}=require('node:test');
require('./helpers/clean-hook-log.cjs');
const h=require('./quest-capture-harness.cjs');
const OPTIONS=["Sanfew won't be happy...","You'll give me those robes right now..."];
before(async()=>{
 h.key='eadgars_ruse';
 const wc=require('../dist/game/definition/WorldDefinition'),read=wc.readWorldConfig;
 const patch=mock.method(wc,'readWorldConfig',(...args)=>{const c=read(...args);return {...c,plugins:{...c.plugins,WorldAdmin:false}};});
 try{await h.setup([[2907,3417]]);}finally{patch.mock.restore();}
});
after(()=>h.teardown());
function actor(t,stage=60,{items=[],clothes=false}={}){
 const f=h.actor(t,{at:[2907,3417,0],stage,done:[],items,attributes:{'quest.eadgars_ruse.supplies':clothes?2:0}});
 f.npc=h.spawn(f,h.core.NpcIdentifiers.TEGID,[2908,3417,0]);
 return f;
}
for(const stage of [60,70])for(const option of OPTIONS)test(`stage ${stage}: Tegid grants exactly one robe through "${option}"`,async t=>{
 const f=actor(t,stage);
 const lines=await h.converse(f,()=>h.talk(f,f.npc),[option]);
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.DIRTY_ROBE),1,JSON.stringify(lines));
 assert.equal(h.stage(f),stage,'obtaining clothes does not invent another quest stage');
 assert.equal(f.player.getAttribute('quest.eadgars_ruse.supplies')??0,0,'not yet delivered to Eadgar');
 await h.converse(f,()=>h.talk(f,f.npc),[]);
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.DIRTY_ROBE),1,'reopening dialogue does not duplicate');
});
test('declining Tegid at stage60 grants no robe',async t=>{
 const f=actor(t);await h.converse(f,()=>h.talk(f,f.npc),['Fine.']);
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.DIRTY_ROBE),0);
});
/** Tegid's "receives dirty robe" step on its own, as NpcDialogues sends it. */
function giveRobe(f){
 const step={type:'action',action:'receive',text:'dirty robe',id:'rn5F_V'};
 h.PM.emitCustomEvent('npc-dialogue:action',{player:f.player,npc:f.npc,npcId:h.core.NpcIdentifiers.TEGID,startedOn:f.player.getLocation().clone(),step,stepId:step.id,action:step.action,text:step.text,
  playing:{page:"Eadgar's Ruse",variant:'obtaining-the-robes-talking-to-tegid-about-the-robes'},handled:false});
}
test('the robe step hands one over at stage60 and cannot bypass earlier quest progress or clothes already delivered',t=>{
 const due=actor(t,60);giveRobe(due);
 assert.equal(due.player.getInventory().getAmount(h.core.ItemIdentifiers.DIRTY_ROBE),1,'the step itself works');
 for(const stage of [0,50,110]){
  const f=actor(t,stage);giveRobe(f);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.DIRTY_ROBE),0);
 }
 const f=actor(t,60,{clothes:true});giveRobe(f);
 assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.DIRTY_ROBE),0);
});

test('Sanfew can give his optional dirty-clothes advice at stage60 without advancing progress',async t=>{
 const f=actor(t);
 f.player.moveTo(new h.core.Location(2898,3428,1));f.player.needsPlacement=false;
 const sanfew=h.spawn(f,h.core.NpcIdentifiers.SANFEW,[2899,3428,1]);
 const lines=await h.converse(f,()=>h.talk(f,sanfew),[]);
 assert.ok(lines.some(line=>line.includes('Tegid')&&line.includes('dirty robes')),JSON.stringify(lines));
 assert.equal(h.stage(f),60);
});
