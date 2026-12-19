import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {newQuest,newStage,newObjective,newDialogue,newCutscene,newCue,validateQuest,checkQuest} from '../shared/quest.mjs';
import {initializeQuestWorkflow,setQuestGiver,addQuestStep,addQuestObjective,connectQuestSteps} from '../shared/quest-builder.mjs';
import {newEntity,newAction,newEvent} from '../shared/quest-authoring.mjs';
import {createQuestApi} from '../quest-api';
import {QuestStore} from '../quest-store.mjs';
import {compileQuest} from '../quest-export.mjs';
import {pluginZip} from '../export.mjs';
import {createBuilderServer} from '../server';
const root=path.resolve(import.meta.dirname,'../../..'),require=createRequire(path.join(root,'server/package.json'));

test('quest validation rejects malformed data, broken branches and cues outside the timeline',()=>{
    const p=newQuest('validation');assert.deepEqual(checkQuest(p).errors,[]);
    assert.throws(()=>validateQuest({...p,id:'../outside'}),/ID/);
    p.stages[0].next='missing';assert.match(checkQuest(p).errors.join(),/existing next stage/);
    p.stages[0].next='start';assert.match(checkQuest(p).errors.join(),/completion/);
    p.stages[0].next='complete';p.dialogues.push(newDialogue('conversation'));p.dialogues[0].nodes[0].choices.push({text:'Go',next:'absent',stage:'lost',requirements:[]});assert.match(checkQuest(p).errors.join(),/line absent/);assert.match(checkQuest(p).errors.join(),/stage lost/);
    p.dialogues=[];p.cutscenes.push(newCutscene('scene'));p.cutscenes[0].cues.push({...newCue(),tick:12});assert.match(checkQuest(p).errors.join(),/outside/);
    p.cutscenes[0].cues[0].tick=0;p.cutscenes[0].cues[0].actor='missing';assert.match(checkQuest(p).errors.join(),/actor missing/);
    p.stages.push(newStage('unreachable'));assert.match(checkQuest(p).warnings.join(),/cannot be reached/);
    const bad=structuredClone(p);bad.rewards.items.push({itemId:1,amount:-1});assert.throws(()=>validateQuest(bad),/Reward amount/);
});

test('quest storage preserves drafts and refuses stale saves and path traversal',()=>{
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-quest-store-'));
    try{const store=new QuestStore(temp),p=newQuest('saved');const first=store.save(p,null);p.stages[0].next='unfinished';const second=store.save(p,first.revision);assert.notEqual(first.revision,second.revision);assert.equal(store.read(p.id).project.stages[0].next,'unfinished');assert.throws(()=>store.save(p,first.revision),/newer/);assert.throws(()=>store.read('../outside'),/ID/);assert.equal(store.list().length,1);assert.deepEqual(fs.readdirSync(temp),['history','saved.json']);assert.equal(store.history(p.id).length,1);assert.equal(store.historical(p.id,first.revision).project.stages[0].next,'complete');}finally{fs.rmSync(temp,{recursive:true,force:true});}
});

test('quest export validates saved animation actors, declares dependencies and passes the ZIP importer',()=>{
    const p=newQuest('exported'),scene=newCutscene('scene');scene.cues.push({...newCue('animation'),animationProjectId:'motion-wave',animationId:3});p.cutscenes.push(scene);
    assert.throws(()=>compileQuest(p),/Enable Animation Editor/);
    const animation={id:'motion-wave',name:'A wave',sequenceId:50000,actorKind:'player',pluginId:'animation-motion-wave',pluginName:'Animationmotionwave'};
    const compiled=compileQuest(p,{resolveAnimation:()=>animation});assert.deepEqual(compiled.summary.dependencies,[{id:animation.id,name:animation.name,sequenceId:50000,pluginId:animation.pluginId,pluginName:animation.pluginName}]);assert.match(compiled.code,/animationId":50000/);assert.match(compiled.summary.warnings.join(),/Install animation plugin/);
    const {readPluginZip}=require(path.join(root,'server/plugins/tools/worldadmin/PluginZip.WorldAdmin.js'));assert.equal(readPluginZip(pluginZip(compiled)).manifest.category,'@ Ghost Plugins @');
    assert.throws(()=>compileQuest(p,{resolveAnimation:()=>({...animation,actorKind:'npc',npcId:655})}),/different actor/);
    assert.equal(scene.cues[0].animationId,3,'export resolution must not mutate the editable project');
});

function runtime(project:any,{observeGrants=false}={}){
    const dialogueControl={auto:true,pending:[] as Function[]};const dialogues:any[]=[],skills={base:50,current:50,combat:50};let elapsed=0;const speech:any[]=[];const hooks:any={},events:any[]=[],tasks:any[]=[],actors:any[]=[],removed:any[]=[],attrs=new Map(),messages:string[]=[],counts=new Map<number,number>(),payments:any[]=[],xp:any[]=[],packets:any[]=[];
    class Location{constructor(public x:number,public y:number,public z=0){}getX(){return this.x;}getY(){return this.y;}getZ(){return this.z;}getDistance(other){return Math.max(Math.abs(this.x-other.x),Math.abs(this.y-other.y));}clone(){return new Location(this.x,this.y,this.z);}}
    class CountdownTask{stopped=false;constructor(public key:any,public ticks:number,public complete:Function){}stop(){this.stopped=true;}}
    let blocked=false,generation=0,untargetable=false,location=new Location(3200,3200),saved:any,completeCalls=0,started=false;
    const queue={reset:()=>queue,isMovementBlocked:()=>blocked,setBlockMovement:v=>{blocked=v;generation++;return queue;},getBlockMovementGeneration:()=>generation,addSteps:(v:any)=>{location=v;}};
    const sender:any=new Proxy({}, {get:(_t,key)=> (...args:any[])=>{packets.push([key,...args]);return sender;}});
    const player:any={getAttribute:key=>attrs.get(key),setAttribute:(key,value)=>attrs.set(key,value),getPacketSender:()=>sender,getLocation:()=>location,moveTo:tile=>{location=tile;hooks.onPlayerLocationChange?.({player});},getInventory:()=>({getAmount:id=>counts.get(id)??0,deletes:item=>counts.set(item.id,(counts.get(item.id)??0)-item.amount)}),getSkillManager:()=>({getMaxLevel:()=>skills.base,getCurrentLevel:()=>skills.current,getCombatLevel:()=>skills.combat,addExperiences:(...args)=>xp.push(args)}),sendMessage:text=>messages.push(text),getMovementQueue:()=>queue,isUntargetable:()=>untargetable,setUntargetable:v=>untargetable=v,getDisplayedEquipment:()=>player.displayed??null,setDisplayedEquipment:v=>{player.displayed=v?new Map(Object.entries(v).map(([k,v])=>[Number(k),v])):null;},performAnimation:a=>packets.push(['animation',a.id]),setPositionToFace:()=>{},addTickHit:hit=>packets.push(['player-hit',hit.amount]),performGraphic:()=>{},forceChat:text=>{messages.push(text);speech.push({text,tick:elapsed});},getDialogueManager:()=>({reset:()=>{}}),getSession:()=>({getCurrentMusicTrack:()=>7})};
    const quest={getStage:()=>attrs.get('stage')??0,setStage:(_p,v)=>attrs.set('stage',v),isComplete:()=>attrs.get('stage')===project.stages.length+1,isStarted:()=>started||attrs.get('stage')>0,complete:(_p,options={})=>{if(quest.isComplete())return false;completeCalls++;quest.setStage(player,project.stages.length+1);saved.onReward(player,quest,options);return true;}};
    const core:any={Location,CountdownTask,TaskManager:{submit:task=>tasks.push(task)},Animation:class {static DEFAULT_RESET_ANIMATION={};constructor(public id:number){}},HitDamage:class{constructor(public amount:number,public mask:any){}},HitMask:{RED:'red',BLUE:'blue'},CacheDefinitions:{getNpc:()=>({modelIds:[100],recolorFrom:[],recolorTo:[]}),getItem:()=>({wearPos:3,maleModel:200,maleModel1:-1,maleModel2:-1})},Graphic:class {},Item:class {constructor(public id:number,public amount:number){}},ItemDefinition:{forId:()=>({getName:()=>'Test item'})},Skill:{ATTACK:{getIndex:()=>0}}};
    const api:any=new Proxy({core,persistAttribute:()=>{},onCustomEvent:(name,handler)=>hooks['custom:'+name]=handler,emitCustomEvent:(name,event)=>{events.push([name,event]);if(name==='quest:register'){saved=event.definition;event.quest=quest;event.giveReward=(_p,id,amount)=>{payments.push([id,amount]);if(observeGrants){counts.set(id,(counts.get(id)??0)+amount);hooks['custom:inventory:acquired']({player,itemId:id,amount});}};event.startDialogue=(_api,_player,_ctx,steps)=>{dialogues.push(steps);const run=()=>steps.find(s=>s.exec)?.exec();if(dialogueControl.auto)run();else dialogueControl.pending.push(run);};}if(name==='quest:is-complete')event.complete=false;},spawnNpc:definition=>{let health=10;let at=new Location(definition.x,definition.y,definition.z);const actor={...definition,getId:()=>definition.id,getLocation:()=>at,getHitpoints:()=>health,setHitpoints:v=>health=v,getAttackAnim:()=>1,getDefinition:()=>({getDeathAnim:()=>2,getDeathTicks:()=>2}),setTypeCustomisation:v=>actor.custom=v,addTickHit:hit=>packets.push(['npc-hit',definition.id,hit.amount]),getMovementQueue:()=>({addSteps:v=>{at=v;}}),performAnimation:()=>{},forceChat:()=>{},setPositionToFace:()=>{},performGraphic:()=>{},moveTo:()=>{}};actors.push(actor);return actor;},removeNpc:npc=>removed.push(npc),sendMultiChatboxPrompt:(_player,_title,...pairs)=>hooks.prompt=pairs,log:()=>{}},{get:(target:any,key)=>target[key]??(handler=>hooks[key]=handler)});
    const module={exports:{} as any};vm.runInNewContext(compileQuest(project).code,{module,console});module.exports.register(api);assert.equal(saved,undefined,'register attaches hooks only');hooks.onServerStartup();
    const tick=()=>{for(const t of tasks.splice(0).sort((a,b)=>a.ticks-b.ticks))if(!t.stopped)t.complete();};
    const advance=async(n=1)=>{for(let j=0;j<20;j++)await Promise.resolve();for(let i=0;i<n;i++){elapsed++;const due=tasks.splice(0);for(const t of due)if(!t.stopped){if(--t.ticks<=0)t.complete();else tasks.push(t);}for(let j=0;j<20;j++)await Promise.resolve();}};
    return {advance,speech,skills,dialogues,dialogueControl,get time(){return elapsed;},editor:module.exports.editor,hooks,player,quest,attrs,counts,messages,payments,xp,actors,removed,packets,tasks,tick,queue,get definition(){return saved;},get completeCalls(){return completeCalls;},get blocked(){return blocked;},get untargetable(){return untargetable;}};
}
const talk=(env:any,id=0)=>env.hooks.onNpcInteraction({player:env.player,npcId:id,clickType:1,definition:{getInteractions:()=>['Talk-to']},handled:false});

test('exported quests enforce requirements, count objectives and award rewards once across relog',()=>{
    const p=newQuest('runtime');p.requirements=[{type:'item',itemId:10,amount:1}];p.rewards.items=[{itemId:995,amount:50}];p.rewards.xp=[{skill:'ATTACK',amount:100}];p.stages[0].next='fight';const fight=newStage('fight');fight.objectives=[{...newObjective('defeat'),type:'kill',targetId:655,quantity:2,label:'Defeat two goblins'}];p.stages.push(fight);const env=runtime(p);talk(env);assert.equal(env.quest.getStage(),0);env.counts.set(10,1);talk(env);assert.equal(env.quest.getStage(),2);env.hooks.onNpcDeath({killer:env.player,npcId:655});assert.equal(env.quest.isComplete(),false);env.hooks.onPlayerLogout({player:env.player});assert.match(env.definition.buildJournal(env.player).join(),/1\/2/);env.hooks.onNpcDeath({killer:env.player,npcId:655});assert.equal(env.completeCalls,1);assert.deepEqual(env.payments,[[995,50]]);assert.equal(env.xp[0][1],100);env.hooks.onNpcDeath({killer:env.player,npcId:655});talk(env);assert.equal(env.completeCalls,1);
});

test('item objectives consume once and completed objectives do not mask another interaction with the same target',()=>{
    const p=newQuest('items');p.stages[0].objectives=[{...newObjective('first'),label:'First talk'},{...newObjective('second'),label:'Second talk'},{...newObjective('parcel'),type:'item',targetId:995,quantity:3,option:'',consume:true}];const env=runtime(p);talk(env);talk(env);assert.equal(env.quest.isComplete(),false);env.counts.set(995,2);env.hooks.onItemAction({player:env.player,itemId:995,handled:false});assert.equal(env.counts.get(995),2);env.counts.set(995,3);env.hooks.onItemAction({player:env.player,itemId:995,handled:false});assert.equal(env.counts.get(995),0);assert.equal(env.completeCalls,1);
});

test('cutscenes release actors, tasks, camera and movement on completion, logout, death and interruption',async()=>{
    for(const end of ['complete','onPlayerLogout','onPlayerDisconnect','onPlayerDeath','onServerShutdown']){
        const p=newQuest(`scene-${end.toLowerCase()}`),scene=newCutscene('scene');scene.actors=[{id:'actor-1',name:'Actor',npcId:655,x:3222,y:3218,z:0}];scene.cues=[{...newCue('teleport'),x:3223,y:3219},{...newCue('camera'),tick:1}];p.cutscenes.push(scene);p.stages[0].objectives[0].cutsceneId='scene';const env=runtime(p);talk(env);assert.equal(env.blocked,true);assert.equal(env.untargetable,true);assert.equal(env.actors.length,1);assert.equal(env.player.getLocation().x,3223);
        if(end==='complete')await env.advance(scene.duration+1);else env.hooks[end]({player:env.player});assert.equal(env.blocked,false);assert.equal(env.untargetable,false);assert.equal(env.removed.length,1);assert.ok(env.packets.some(row=>row[0]==='sendCameraReset'));if(end!=='onPlayerDeath')assert.equal(env.player.getLocation().x,3200);await env.advance(scene.duration+1);assert.equal(env.completeCalls,end==='complete'?1:0,'canceled scene callbacks cannot advance the quest');
    }
    const p=newQuest('foreign-lock'),scene=newCutscene('scene');p.cutscenes.push(scene);p.stages[0].objectives[0].cutsceneId='scene';const env=runtime(p);talk(env);env.queue.setBlockMovement(true);env.hooks.onPlayerLogout({player:env.player});assert.equal(env.blocked,true,'cleanup preserves a newer movement lock owned by another system');
});

test('item hand-ins match the chosen NPC or object and preserve unrelated interactions',()=>{
    for(const type of ['item-npc','item-object']){
        const p=newQuest(`handin-${type}`),o=p.stages[0].objectives[0];Object.assign(o,{type,targetId:655,itemId:995,quantity:2,consume:true});const env=runtime(p);env.counts.set(995,2);
        const handler=type==='item-npc'?env.hooks.onItemOnNpc:env.hooks.onItemOnObject,wrong={player:env.player,itemId:995,npcId:654,objectId:654,handled:false};handler(wrong);assert.equal(wrong.handled,false);assert.equal(env.counts.get(995),2);
        const right={...wrong,npcId:655,objectId:655};handler(right);assert.equal(right.handled,true);assert.equal(env.counts.get(995),0);assert.equal(env.completeCalls,1);
    }
});

test('quest HTTP workflow saves, imports, checks and exports with isolated storage',async()=>{
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-quest-api-')),app=createBuilderServer({root,directory:temp});
    try{await new Promise<void>(r=>app.server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${(app.server.address() as any).port}`;const post=async(route,input)=>fetch(`${origin}/api/${route}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});const created=await(await post('quest-create',{})).json();created.project.name='HTTP quest';const saved=await(await post('quest-save',created)).json();assert.equal(saved.project.name,'HTTP quest');assert.equal((await post('quest-save',created)).status,409);const imported=await(await post('quest-import',saved)).json();assert.notEqual(imported.project.id,saved.project.id);assert.equal((await(await fetch(origin+'/api/quest-projects')).json()).projects.length,2);assert.equal((await post('quest-verify',saved)).status,200);const exported=await post('quest-export',saved);assert.equal(exported.status,200);assert.match(exported.headers.get('content-type')!,/zip/);const {readPluginZip}=require(path.join(root,'server/plugins/tools/worldadmin/PluginZip.WorldAdmin.js'));assert.match(readPluginZip(Buffer.from(await exported.arrayBuffer())).source,/quest:register/);for(const route of ['/quest-editor','/embedded/quest','/quest.mjs','/quest.css','/shared/quest.mjs'])assert.equal((await fetch(origin+route)).status,200,route);assert.equal((await fetch(origin+'/quest-store.mjs')).status,404);const outfitted=await post('quest-actor-preview',{actor:{actorKind:'npc',npcId:0,action:'attack'},equipment:[{itemId:1279,equipmentSlot:3}],animationId:-1});const outfit=await outfitted.json();assert.equal(outfitted.status,200,JSON.stringify(outfit));assert.ok(outfit.mesh.vertices.length>app.cache.questAsset('npc',0).mesh.vertices.length);assert.ok(outfit.mesh.skins.length===outfit.mesh.vertices.length);assert.equal((await post('quest-actor-preview',{actor:{actorKind:'npc',npcId:0},equipment:[{itemId:-1,equipmentSlot:3}]})).status,400);assert.deepEqual(fs.readdirSync(temp),['quests']);}
    finally{app.server.closeAllConnections();await new Promise<void>(r=>app.server.close(()=>r()));app.cache.close();fs.rmSync(temp,{recursive:true,force:true});}
});

test('publishing installs only the validated saved revision after warning review',async()=>{
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-quest-publish-'));
    try{const quests=new QuestStore(path.join(temp,'projects')),p=newQuest('publish');p.name='A publishable quest';p.flags.push({id:'unused-flag',name:'Optional discovery',type:'boolean',default:false,choices:[]});const saved=quests.save(p,null);let input={...saved,reviewedWarnings:false},reply;
        const handler=createQuestApi({root:temp,cache:{counts:()=>({npc:20000,item:40000,seq:40000,loc:64000,effect:10000})},quests,animationApi:{},json:(_res,_status,value)=>reply=value,body:async()=>input});const run=()=>handler.handle({method:'POST'},{},'/api/quest-publish',new URL('http://localhost/api/quest-publish'));
        await assert.rejects(run,/Review the validation warnings/);input.reviewedWarnings=true;input.revision='stale';await assert.rejects(run,/Save the current quest/);input.revision=saved.revision;await run();assert.equal(reply.published,true);const destination=path.join(temp,'server/plugins/imported/quest-publish');assert.match(fs.readFileSync(path.join(destination,'Questpublish.plugin.js'),'utf8'),/quest:register/);assert.equal(JSON.parse(fs.readFileSync(path.join(destination,'plugin.json'),'utf8')).id,'quest-publish');assert.ok(fs.existsSync(path.join(quests.directory,'published/publish.json')));
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
});

test('parallel kill and smithing nodes count real actions independently and only continue after both finish',()=>{
    const p=newQuest('parallel-nodes');initializeQuestWorkflow(p,{fresh:true});const npc=newEntity('npc',{id:0,name:'Smith'},p.start);npc.source='existing';p.entities.push(npc);setQuestGiver(p,npc.id);const tasks=addQuestStep(p,{type:'objectives',source:{stageId:'@start'}});addQuestObjective(p,tasks.id,{type:'kill',asset:{id:655,name:'Goblin'},quantity:5});addQuestObjective(p,tasks.id,{type:'produce',asset:{id:1279,name:'Iron sword'},quantity:5});connectQuestSteps(p,{stageId:tasks.id},'complete');const env=runtime(p);
    env.hooks.onNpcDeath({killer:env.player,npcId:655});assert.equal(env.quest.getStage(),0,'objectives never start a guided quest before it is accepted');env.editor.changeStage(env.player,tasks.id);
    for(let i=0;i<5;i++)env.hooks.onNpcDeath({killer:env.player,npcId:655});assert.equal(env.completeCalls,0);env.hooks['custom:inventory:acquired']({player:env.player,itemId:1279,amount:5});assert.equal(env.completeCalls,0,'buying or receiving swords does not count as smithing');env.hooks['custom:skills:produced']({player:env.player,itemId:1279,amount:5,kind:'smith'});assert.equal(env.completeCalls,0,'a missing skill never counts');env.hooks['custom:skills:produced']({player:env.player,skill:'COOKING',itemId:1279,amount:5,kind:'smith'});assert.equal(env.completeCalls,0);env.hooks['custom:skills:produced']({player:env.player,skill:'SMITHING',itemId:1279,amount:3,kind:'smith'});assert.match(env.editor.journal(env.player).join(),/3\/5/);assert.equal(env.completeCalls,0);env.hooks['custom:skills:produced']({player:env.player,skill:'SMITHING',itemId:1279,amount:2,kind:'smith'});assert.equal(env.completeCalls,1);env.hooks['custom:skills:produced']({player:env.player,skill:'SMITHING',itemId:1279,amount:5,kind:'smith'});assert.equal(env.completeCalls,1);
});

test('parallel chains unlock separately, never count a future task early and rejoin after every branch',()=>{
    const p=newQuest('parallel-chains');initializeQuestWorkflow(p,{fresh:true});const giver=newEntity('npc',{id:0,name:'Quest giver'},p.start);p.entities.push(giver);setQuestGiver(p,giver.id);const group=addQuestStep(p,{type:'objectives'}),a=addQuestObjective(p,group.id,{type:'obtain',asset:{id:1944,name:'Egg'}}),b=addQuestObjective(p,group.id,{type:'kill',asset:{id:655,name:'Goblin'}});addQuestObjective(p,group.id,{type:'obtain',asset:{id:1933,name:'Pot of flour'},afterObjectiveIds:[a.id]});addQuestObjective(p,group.id,{type:'produce',asset:{id:1279,name:'Iron shortsword'},afterObjectiveIds:[b.id]});connectQuestSteps(p,{stageId:group.id},'complete');const env=runtime(p);env.editor.changeStage(env.player,group.id);
    env.hooks['custom:inventory:acquired']({player:env.player,itemId:1933,amount:1});env.hooks['custom:skills:produced']({player:env.player,skill:'SMITHING',itemId:1279,amount:1,kind:'smith'});env.hooks['custom:inventory:acquired']({player:env.player,itemId:1944,amount:1});env.hooks['custom:inventory:acquired']({player:env.player,itemId:1933,amount:1});assert.equal(env.completeCalls,0);env.hooks.onNpcDeath({killer:env.player,npcId:655});assert.equal(env.completeCalls,0,'early smithing did not count towards a locked branch');env.hooks['custom:skills:produced']({player:env.player,skill:'SMITHING',itemId:1279,amount:1,kind:'smith'});assert.equal(env.completeCalls,1);
});

test('ingredient deliveries accept previously obtained items through normal NPC conversation and consume each once',()=>{
    const p=newQuest('ingredient-delivery');initializeQuestWorkflow(p,{fresh:true});const npc=newEntity('npc',{id:0,name:'Cook'},p.start);npc.source='existing';p.entities.push(npc);setQuestGiver(p,npc.id);const group=addQuestStep(p,{type:'objectives'});for(const item of [{id:1944,name:'Egg'},{id:1933,name:'Pot of flour'},{id:1927,name:'Bucket of milk'}])addQuestObjective(p,group.id,{type:'item-npc',asset:{id:0,name:'Cook'},item,quantity:1});connectQuestSteps(p,{stageId:group.id},'complete');const env=runtime(p);env.counts.set(1944,1);env.counts.set(1933,1);env.counts.set(1927,1);env.editor.changeStage(env.player,group.id);talk(env);assert.equal(env.completeCalls,1);assert.equal(env.counts.get(1944),0);assert.equal(env.counts.get(1933),0);assert.equal(env.counts.get(1927),0);talk(env);assert.equal(env.completeCalls,1);
});


test('objective action scenes finish before progression and interrupted hand-ins retry without duplicate effects',async()=>{
    const p=newQuest('action-recovery'),o=p.stages[0].objectives[0],scene=newCutscene('scene');scene.duration=3;p.cutscenes.push(scene);Object.assign(o,{type:'item-npc',targetId:0,itemId:995,quantity:2,consume:true,onTalk:true,actions:[{...newAction('give'),itemId:10,amount:1},{...newAction('cutscene'),cutsceneId:scene.id}]});
    const env=runtime(p);env.counts.set(995,2);talk(env);await env.advance(1);assert.equal(env.counts.get(995),0);assert.equal(env.blocked,true);assert.equal(env.completeCalls,0);assert.deepEqual(env.payments,[[10,1]]);
    env.hooks.onPlayerLogout({player:env.player});await env.advance(1);assert.equal(env.completeCalls,0);env.hooks.onPlayerLogin({player:env.player});talk(env);await env.advance(1);assert.equal(env.blocked,true,'the hand-in retries without needing consumed items');assert.deepEqual(env.payments,[[10,1]],'the reward before the scene is not repeated');await env.advance(4);assert.equal(env.completeCalls,1);assert.equal(env.blocked,false);
});

test('owned automatic cutscene steps recover after logout without replaying unrelated stage events',async()=>{
    const p=newQuest('story-recovery');initializeQuestWorkflow(p,{fresh:true});const giver=newEntity('npc',{id:0,name:'Guide'},p.start);giver.source='existing';p.entities.push(giver);setQuestGiver(p,giver.id);const st=addQuestStep(p,{type:'cutscene',name:'A vision'});connectQuestSteps(p,{stageId:st.id},'complete');const scene=p.cutscenes[0];scene.duration=4;const unrelated=newEvent('','stage');unrelated.repeat='always';unrelated.trigger.stageId=st.id;unrelated.actions=[{...newAction('give'),itemId:10,amount:1}];p.events.unshift(unrelated);const env=runtime(p);env.editor.changeStage(env.player,st.id);await env.advance(2);assert.equal(env.blocked,true);env.hooks.onPlayerLogout({player:env.player});await env.advance(1);assert.equal(env.completeCalls,0);env.hooks.onPlayerLogin({player:env.player});await env.advance(2);assert.equal(env.blocked,true,'the owned automatic story event resumes');assert.deepEqual(env.payments,[[10,1]],'login replays only the owned story event');await env.advance(5);assert.equal(env.completeCalls,1);
});

test('cutscene absolute tick positions do not double-count a blocking wait',async()=>{
    const p=newQuest('absolute-timing'),s=newCutscene('scene');s.duration=10;s.cues=[{...newCue('wait'),tick:2,ticks:5},{...newCue('say'),tick:3,text:'Overdue'},{...newCue('say'),tick:9,text:'On time'}];p.cutscenes.push(s);p.stages[0].objectives[0].cutsceneId=s.id;const env=runtime(p);talk(env);await env.advance(7);assert.deepEqual(env.speech,[{text:'Overdue',tick:7}]);assert.equal(env.completeCalls,0);await env.advance(3);assert.deepEqual(env.speech[1],{text:'On time',tick:9});assert.equal(env.completeCalls,1);
});

test('start requirements show configured denial and distinguish boosted and later requirements',async()=>{
    for(const check of ['accept','talk']){
        const p=newQuest('denial-'+check);initializeQuestWorkflow(p,{fresh:true});const npc=newEntity('npc',{id:0,name:'Guild master'},p.start);npc.source='existing';p.entities.push(npc);setQuestGiver(p,npc.id);const step=addQuestStep(p,{type:'objectives'});addQuestObjective(p,step.id,{type:'kill',asset:{id:655,name:'Goblin'}});connectQuestSteps(p,{stageId:step.id},'complete');p.startRules={check,speaker:'npc',expression:'angry',text:'Train before you return.',showMissing:true};p.requirements=[{type:'skill',skill:'ATTACK',level:60,boostable:true},{type:'quest-points',amount:32},{type:'combat',level:50},{type:'skill',skill:'ATTACK',level:99,when:'progress'}];const env=runtime(p);env.hooks.onPlayerLogin({player:env.player});env.attrs.set('quest.points',31);talk(env);await env.advance();if(check==='accept'){assert.ok(env.hooks.prompt);await env.hooks.prompt[1]();await env.advance();}assert.equal(env.quest.getStage(),0);assert.match(JSON.stringify(env.dialogues),/Train before you return/);assert.match(JSON.stringify(env.dialogues),/32 quest points/);
        env.skills.current=60;env.attrs.set('quest.points',32);talk(env);await env.advance();await env.hooks.prompt[1]();await env.advance();assert.equal(env.quest.getStage(),1,'a boost meets a boostable requirement; progress-only level does not block acceptance');
    }
});


test('cancelled objective scenes preserve dialogue grants and resume consumed item actions on login',async()=>{
    const p=newQuest('scene-dialogue-recovery'),o=p.stages[0].objectives[0],scene=newCutscene('scene'),d=newDialogue('scene-talk');d.nodes[0].text='Take this before we continue.';d.nodes[0].actions=[{...newAction('give'),itemId:10,amount:1}];p.dialogues.push(d);scene.duration=8;scene.cues=[{...newCue('dialogue'),dialogueId:d.id},{...newCue('wait'),tick:1,ticks:5}];p.cutscenes.push(scene);Object.assign(o,{type:'item',targetId:995,option:'',quantity:2,consume:true,actions:[{...newAction('cutscene'),cutsceneId:scene.id}]});const env=runtime(p);env.counts.set(995,2);env.hooks.onItemAction({player:env.player,itemId:995,handled:false});await env.advance(2);assert.deepEqual(env.payments,[[10,1]]);assert.equal(env.counts.get(995),0);env.hooks.onPlayerLogout({player:env.player});await env.advance();env.hooks.onPlayerLogin({player:env.player});await env.advance(10);assert.equal(env.completeCalls,1,'an already consumed inventory task resumes without requiring the vanished item');assert.deepEqual(env.payments,[[10,1]],'dialogue effects inside the scene remain committed across replay');
});


test('video tracks overlap walking and camera, trim native actions and stage equipment, hits and death without rewards',async()=>{
 const p=newQuest('staged-scene'),s=newCutscene('scene');s.timing='tracks';s.duration=10;s.actors=[{id:'smith',name:'Smith',npcId:0,...p.start},{id:'goblin',name:'Goblin',npcId:655,...p.start,x:p.start.x+1}];s.cues=[{...newCue('equip'),actor:'smith',itemId:1279,equipmentSlot:3,tick:0},{...newCue('equip'),actor:'player',itemId:1279,equipmentSlot:3,tick:0},{...newCue('move'),actor:'smith',x:p.start.x+2,y:p.start.y,tick:1},{...newCue('camera'),tick:1,duration:4,motion:'ease',cameraEnd:{x:3224,y:3220,height:400},lookActor:'smith'},{...newCue('animation'),actor:'smith',animationId:3,tick:2,duration:2},{...newCue('say'),tick:2,text:'Meanwhile'},{...newCue('attack'),actor:'smith',targetActor:'goblin',tick:4,damage:5,hitDelay:1,kill:true}];p.cutscenes.push(s);p.stages[0].objectives[0].cutsceneId=s.id;const env=runtime(p);talk(env);await env.advance(2);assert.deepEqual(Array.from(env.actors[0].custom.models),[100,200]);assert.equal(env.player.getDisplayedEquipment().get(3),1279);assert.ok(env.speech.some(v=>v.text==='Meanwhile'&&v.tick===2),'walking does not delay other tracks');await env.advance(5);assert.ok(env.packets.some(v=>v[0]==='sendCameraMoveTo'&&v[1]===3224),'native camera reaches the authored endpoint');assert.ok(env.packets.some(v=>v[0]==='sendCameraLookAt'&&v[1]===p.start.x+2),'the camera tracks the walking actor');assert.ok(env.packets.some(v=>v[0]==='npc-hit'&&v[2]===5));assert.equal(env.removed.length,1);assert.equal(env.actors[1].getHitpoints(),5,'staged death never enters real zero-HP combat death');assert.deepEqual(env.payments,[]);await env.advance(4);assert.equal(env.completeCalls,1);assert.equal(env.player.getDisplayedEquipment(),null,'cosmetic player gear is restored');assert.equal(env.removed.length,2,'each temporary actor is removed once');
});


test('cutscene dialogue holds the scene clock through every page and choice, then resumes the remaining gaps',async()=>{
 const p=newQuest('dialogue-clock'),d=newDialogue('conversation'),s=newCutscene('scene');d.nodes[0].text='Read this at your own pace.';d.nodes[0].speakerName='The storyteller';d.nodes[0].next='line-2';d.nodes.push({...d.nodes[0],id:'line-2',text:'Ready to continue?',next:'',choices:[{id:'continue',text:'Continue.',next:'',stage:'',requirements:[]}]});p.dialogues.push(d);s.timing='tracks';s.duration=8;s.cues=[{...newCue('camera'),tick:0,duration:6},{...newCue('dialogue'),tick:2,dialogueId:d.id},{...newCue('say'),tick:5,text:'After dialogue'}];p.cutscenes.push(s);p.stages[0].objectives[0].cutsceneId=s.id;const env=runtime(p);env.dialogueControl.auto=false;talk(env);await env.advance(2);assert.equal(env.dialogueControl.pending.length,1);assert.equal(env.dialogues.at(-1)[0].speakerName,'The storyteller');await env.advance(100);assert.equal(env.speech.length,0);assert.equal(env.packets.some(p=>p[0]==='sendCameraReset'),false,'the held shot never expires while reading');env.dialogueControl.pending.shift()();await env.advance(20);assert.equal(env.dialogueControl.pending.length,1);env.dialogueControl.pending.shift()();await env.advance(20);assert.ok(env.hooks.prompt,'the choice holds the same dialogue checkpoint');assert.equal(env.completeCalls,0);const resumedAt=env.time;await env.hooks.prompt[1]();await env.advance(2);assert.equal(env.speech.length,0,'time spent on the choice never consumes the next gap');await env.advance();assert.deepEqual(env.speech,[{text:'After dialogue',tick:resumedAt+3}]);await env.advance(4);assert.equal(env.completeCalls,1);
});

test('an explicitly unpaused conversation lets background tracks run but still waits for its final Continue',async()=>{
 const p=newQuest('background-dialogue'),d=newDialogue('conversation'),s=newCutscene('scene');d.nodes[0].text='Watch this while we talk.';p.dialogues.push(d);s.timing='tracks';s.duration=6;s.cues=[{...newCue('dialogue'),tick:1,dialogueId:d.id,pauseScene:false},{...newCue('say'),tick:3,text:'Background action'}];p.cutscenes.push(s);p.stages[0].objectives[0].cutsceneId=s.id;const env=runtime(p);env.dialogueControl.auto=false;talk(env);await env.advance(20);assert.ok(env.speech.some(s=>s.tick===3));assert.equal(env.completeCalls,0);env.dialogueControl.pending.shift()();await env.advance();assert.equal(env.completeCalls,1);
});

test('an item grant can satisfy a newly unlocked collection objective in the same step',async()=>{
    const p=newQuest('grant-then-collect');
    initializeQuestWorkflow(p,{fresh:true});
    const giver=newEntity('npc',{id:0,name:'Guide'},p.start);giver.source='existing';p.entities.push(giver);setQuestGiver(p,giver.id);
    const group=addQuestStep(p,{type:'objectives'});
    const chest=addQuestObjective(p,group.id,{type:'object',asset:{id:75,name:'Locker'},option:'Search'});
    chest.actions=[{...newAction('give'),itemId:995,amount:1}];
    addQuestObjective(p,group.id,{type:'obtain',asset:{id:995,name:'Coin'},afterObjectiveIds:[chest.id]});
    connectQuestSteps(p,{stageId:group.id},'complete');
    const env=runtime(p,{observeGrants:true});
    env.editor.changeStage(env.player,group.id);
    env.hooks.onObjectInteraction({player:env.player,objectId:75,option:'Search',handled:false});
    await env.advance();
    assert.equal(env.completeCalls,1);
    assert.deepEqual(env.payments,[[995,1]]);
});

test('inventory-action objectives match a quest item reference and the configured option',()=>{
    const p=newQuest('read-the-survey');
    initializeQuestWorkflow(p,{fresh:true});
    const giver=newEntity('npc',{id:0,name:'Guide'},p.start);giver.source='existing';p.entities.push(giver);setQuestGiver(p,giver.id);
    const group=addQuestStep(p,{type:'objectives'});
    p.items.push({id:'survey',name:'Tide survey',baseId:292,variant:false,examine:'Read me.',stackable:false,tradeable:false,canEquip:false,essential:false,death:'keep',recovery:'none',recoveryEntityId:''});
    addQuestObjective(p,group.id,{type:'item',asset:{id:1,name:'Tide survey'},itemRef:'survey',option:'Read'});
    connectQuestSteps(p,{stageId:group.id},'complete');
    const env=runtime(p);
    env.editor.changeStage(env.player,group.id);
    env.counts.set(292,1);
    env.hooks.onItemAction({player:env.player,itemId:292,option:'Drop',handled:false});
    assert.equal(env.completeCalls,0);
    env.hooks.onItemAction({player:env.player,itemId:292,option:'Read',handled:false});
    assert.equal(env.completeCalls,1);
    assert.equal(env.counts.get(292),1);
});

test('recovery waits for its quest condition and checks every bank tab',()=>{
    const p=newQuest('recover-when-lost'),npc=newEntity('npc',{id:0,name:'Guide'},p.start);
    npc.source='existing';p.entities.push(npc);
    p.items.push({id:'parcel',name:'Quest parcel',baseId:292,variant:false,examine:'The guide’s parcel.',stackable:false,tradeable:false,canEquip:false,essential:true,death:'keep',recovery:'npc',recoveryEntityId:npc.id,recoveryConditions:{op:'flag',flagId:'eligible',value:true}});
    p.flags.push({id:'eligible',name:'Earned the parcel',type:'boolean',default:false,choices:[]});
    const env=runtime(p);
    env.editor.changeStage(env.player,'start');
    let tabContainsParcel=true;
    env.player.getBanks=()=>[{getAmount:()=>0},{getAmount:()=>tabContainsParcel?1:0}];
    const recover=()=>env.hooks.onNpcInteraction({player:env.player,npcId:0,option:'Recover',handled:false});
    recover();
    env.editor.authoring.state(env.player).flags.eligible=true;
    recover();
    assert.deepEqual(env.payments,[]);
    tabContainsParcel=false;
    recover();
    assert.deepEqual(env.payments,[[292,1]]);
});

test('a named plugin event completes only its matching quest objective',()=>{
    const p=newQuest('host-signal'),giver=newEntity('npc',{id:0,name:'Guide'},p.start);
    initializeQuestWorkflow(p,{fresh:true});
    giver.source='existing';p.entities.push(giver);setQuestGiver(p,giver.id);
    const group=addQuestStep(p,{type:'objectives'});
    addQuestObjective(p,group.id,{type:'event',event:'crossing:signal'});
    connectQuestSteps(p,{stageId:group.id},'complete');
    const env=runtime(p);
    env.editor.changeStage(env.player,group.id);
    env.hooks['custom:quest-editor:objective']({player:env.player,event:'another-plugin:signal'});
    assert.equal(env.completeCalls,0);
    env.hooks['custom:quest-editor:objective']({player:env.player,event:'crossing:signal'});
    assert.equal(env.completeCalls,1);
});
