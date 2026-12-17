// Completion through real Sanfew NPC/dialogue packets and the imported transcript.
const assert=require('node:assert/strict');
const {before,after,test,mock}=require('node:test');
const h=require('./quest-capture-harness.cjs');
before(async()=>{
 h.key='eadgars_ruse';
 const wc=require('../dist/game/definition/WorldDefinition'),read=wc.readWorldConfig;
 const patch=mock.method(wc,'readWorldConfig',(...args)=>{const c=read(...args);return {...c,plugins:{...c.plugins,WorldAdmin:false,RevenantSkillRates:false}};});
 try{await h.setup([[2899,3429]]);}finally{patch.mock.restore();}
});
after(()=>h.teardown());
function actor(t,stage,{goutweed=2}={}){
 const f=h.actor(t,{at:[2898,3428,1],stage,done:[],items:Array(goutweed).fill(3261),attributes:{'quest.eadgars_ruse.supplies':343}});
 f.npc=h.spawn(f,h.core.NpcIdentifiers.SANFEW,[2899,3428,1]);return f;
}
const xp=f=>f.player.getSkillManager().getExperience(h.core.Skill.HERBLORE);
const points=f=>Number(f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE))||0;
const amount=f=>f.player.getInventory().getAmount(h.core.ItemIdentifiers.GOUTWEED);
for(const stage of [100])test(`stage ${stage}: returning goutweed completes Eadgar's Ruse with full rewards once`,async t=>{
 const f=actor(t,stage),oldXp=xp(f),oldPoints=points(f);
 const lines=await h.converse(f,()=>h.talk(f,f.npc),['Ask general questions.']);
 assert.equal(h.stage(f),110,JSON.stringify(lines));
 assert.equal(amount(f),1,'exactly one goutweed is handed in');
 assert.equal(xp(f)-oldXp,11000,'base quest Herblore award');
 assert.equal(points(f)-oldPoints,1,'one quest point');
 h.PM.emitCustomEvent('npc-dialogue:action',{player:f.player,npcId:h.core.NpcIdentifiers.SANFEW,stepId:'ppjJ7y',kind:'action'});
 assert.equal(amount(f),1,'replayed completion cannot consume more goutweed');
 assert.equal(xp(f)-oldXp,11000,'replayed completion does not award XP twice');
 assert.equal(points(f)-oldPoints,1);
});
test('the completion callback does not skip the fake-human part for an earlier-stage player',t=>{
 const f=actor(t,60),oldXp=xp(f),oldPoints=points(f);
 h.PM.emitCustomEvent('npc-dialogue:action',{player:f.player,npcId:h.core.NpcIdentifiers.SANFEW,stepId:'ppjJ7y',kind:'action'});
 assert.equal(h.stage(f),60);assert.equal(amount(f),2);assert.equal(xp(f),oldXp);assert.equal(points(f),oldPoints);
});
test('Sanfew cannot complete the quest without goutweed',t=>{
 const f=actor(t,90,{goutweed:0}),oldXp=xp(f),oldPoints=points(f);
 h.PM.emitCustomEvent('npc-dialogue:action',{player:f.player,npcId:h.core.NpcIdentifiers.SANFEW,stepId:'ppjJ7y',kind:'action'});
 assert.equal(h.stage(f),90);assert.equal(xp(f),oldXp);assert.equal(points(f),oldPoints);
});

test('stage 90: goutweed cannot bypass unlocking the storeroom', async t=>{
 const f=actor(t,90),oldXp=xp(f),oldPoints=points(f);
 await h.converse(f,()=>h.talk(f,f.npc),['Ask general questions.']);
 assert.equal(h.stage(f),90);assert.equal(amount(f),2);assert.equal(xp(f),oldXp);assert.equal(points(f),oldPoints);
 h.PM.emitCustomEvent('npc-dialogue:action',{player:f.player,npcId:h.core.NpcIdentifiers.SANFEW,stepId:'ppjJ7y',kind:'action'});
 assert.equal(h.stage(f),90);assert.equal(amount(f),2);assert.equal(xp(f),oldXp);assert.equal(points(f),oldPoints);
});
