import {cameraRigVisual,relocateScene} from '../shared/quest-camera.mjs';
import {cueDuration,timelineRows,editCueTiming,cameraPose} from '../shared/quest-timeline.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newQuest,newStage,newDialogue,newCutscene,newCue,validateQuest,checkQuest} from '../shared/quest.mjs';
import {newEntity,newFlag,newEvent,newAction,newCondition,referencesTo,appendDialogueLine,reorderDialogueLine,removeDialogueLine} from '../shared/quest-authoring.mjs';
import {initializeQuestWorkflow,setQuestGiver,addQuestStep,addQuestObjective,connectQuestSteps,stepOutputs,duplicateQuestStep,removeQuestStep,connectQuestObjectives} from '../shared/quest-builder.mjs';
import {buildQuestFlow} from '../shared/quest-flow.mjs';
import {compileQuest} from '../quest-export.mjs';
import {createQuestLogic} from '../shared/quest-logic.mjs';
const settle=()=>new Promise(r=>setTimeout(r,0));
function setup(project){let stage='not-started';const flags=new Map(project.flags.map(f=>[f.id,f.default])),done=new Set(),inventory=new Map(),trace=[];let dialogueResolve,dialogueReject,pending=false,awards=0;
    const logic=createQuestLogic(project,{stage:()=>stage,flag:key=>flags.get(key),item:id=>inventory.get(id)??0,skill:()=>50,questComplete:()=>false,inside:()=>false,done:key=>done.has(key),markDone:key=>done.add(key),trace:entry=>trace.push(entry),random:()=>.25,error:()=>{},action:async(a,context)=>{if(a.type==='start')stage=project.entryStage;if(a.type==='stage')stage=a.stageId;if(a.type==='complete'){stage='complete';awards++;}if(a.type==='give')inventory.set(a.itemId,(inventory.get(a.itemId)??0)+a.amount);if(a.type==='flag')flags.set(a.flagId,a.value);if(a.type==='dialogue'){pending=true;await new Promise((resolve,reject)=>{dialogueResolve=()=>{pending=false;resolve();};dialogueReject=()=>{pending=false;reject(new Error('Conversation closed.'));};});}if(a.type==='remove'){if((inventory.get(a.itemId)??0)<a.amount)throw new Error('Missing item.');inventory.set(a.itemId,inventory.get(a.itemId)-a.amount);}}});
    return {logic,flags,done,inventory,trace,get stage(){return stage;},get pending(){return pending;},get awards(){return awards;},continue:()=>dialogueResolve(),cancel:()=>dialogueReject()};
}
test('stage identities survive reordering, insertion and legacy completion migration',()=>{
    const p=newQuest('stable');p.stages.push(newStage('delivery'));const saved=validateQuest(p),values={...saved.stageValues};saved.stages.reverse();saved.stages.splice(1,0,newStage('investigate'));const updated=validateQuest(saved);assert.equal(updated.entryStage,'start');assert.equal(updated.stageValues.start,values.start);assert.equal(updated.stageValues.delivery,values.delivery);assert.notEqual(updated.stageValues.investigate,values.delivery);
    const legacy=structuredClone(saved);delete legacy.version;delete legacy.stageValues;delete legacy.completionValue;delete legacy.entryStage;const migrated=validateQuest(legacy);const completed=migrated.completionValue;migrated.stages.push(newStage('added-later'));const added=validateQuest(migrated);assert.equal(added.legacyCompletionValue,completed);assert.ok(added.completionValue>added.stageValues['added-later']);assert.ok(!Object.values(added.stageValues).includes(completed),'the old completion marker must never become a stage');
});
test('event conditions are checked against the triggering state and do not cascade through the whole quest',async()=>{
    const p=newQuest('no-cascade'),npc=newEntity('npc',{id:0,name:'Courier'},p.start);p.entities.push(npc);const first=newEvent(npc.id),finish=newEvent(npc.id);first.name='Accept the job';first.conditions.conditions=[{...newCondition('stage'),stageId:'not-started'}];first.actions=[newAction('start')];finish.name='Return to the courier';finish.conditions.conditions=[{...newCondition('stage'),stageId:'start'}];finish.actions=[newAction('complete')];p.events.push(first,finish);const f=setup(p);
    await f.logic.fire('talk',{entityId:npc.id,option:'Talk-to'});assert.equal(f.stage,'start');assert.equal(f.awards,0);await f.logic.fire('talk',{entityId:npc.id,option:'Talk-to'});assert.equal(f.stage,'complete');assert.equal(f.awards,1);await f.logic.fire('talk',{entityId:npc.id,option:'Talk-to'});assert.equal(f.awards,1);
});
test('closing a conversation leaves its event retryable while completed grants remain protected',async()=>{
    const p=newQuest('retry'),npc=newEntity('npc',{id:0,name:'Courier'},p.start),event=newEvent(npc.id);event.actions=[{...newAction('dialogue'),dialogueId:'intro'},{...newAction('give'),itemId:995,amount:10}];p.events.push(event);const f=setup(p),run=f.logic.fire('talk',{entityId:npc.id,option:'Talk-to'});await settle();assert.equal(f.pending,true);await f.logic.fire('talk',{entityId:npc.id,option:'Talk-to'});assert.equal(f.inventory.get(995),undefined,'repeated clicks cannot duplicate a running event');f.cancel();await run;assert.equal(f.done.has(event.id),false);const retry=f.logic.fire('talk',{entityId:npc.id,option:'Talk-to'});await settle();f.continue();await retry;assert.equal(f.inventory.get(995),10);assert.equal(f.done.has(event.id),true);await f.logic.fire('talk',{entityId:npc.id,option:'Talk-to'});assert.equal(f.inventory.get(995),10);
});
test('AND, OR, flags, inventory conditions and parallel actions share the same execution rules',async()=>{
    const p=newQuest('conditions'),flag=newFlag();flag.name='Parcel found';p.flags.push(flag);const event=newEvent('','item');event.trigger.itemId=995;event.conditions={op:'all',conditions:[{...newCondition('flag'),flagId:flag.id,value:false},{op:'any',conditions:[{...newCondition('item'),itemId:995,amount:1},{...newCondition('skill'),skill:'ATTACK',level:80}]}]};event.actions=[{...newAction('parallel'),actions:[{...newAction('flag'),flagId:flag.id,value:true},{...newAction('give'),itemId:1,amount:2}]}];p.events.push(event);const f=setup(p);await f.logic.fire('item',{itemId:995});assert.equal(f.flags.get(flag.id),false);f.inventory.set(995,1);await f.logic.fire('item',{itemId:995});assert.equal(f.flags.get(flag.id),true);assert.equal(f.inventory.get(1),2);assert.ok(f.trace.some(entry=>entry.type==='event'&&entry.passed===false));
});
test('reference tracking catches deleted entities and incomplete actions before export',()=>{
    const p=newQuest('references'),npc=newEntity('npc',{id:0,name:'Courier'},p.start),event=newEvent(npc.id);event.name='Courier dialogue';event.actions=[newAction('dialogue')];p.entities.push(npc);p.events.push(event);assert.ok(referencesTo(p,npc.id).some(r=>r.id===event.id));assert.match(checkQuest(p).errors.join(),/choose a conversation/);p.entities=[];assert.match(checkQuest(p).errors.join(),/deleted entity/);
});

test('saved animations resolve inside nested event, dialogue and objective actions without mutating drafts',()=>{
    const p=newQuest('action-animation'),event=newEvent('','item'),action={...newAction('animation'),animationProjectId:'motion-wave'};event.actions=[{...newAction('parallel'),actions:[action]}];p.events.push(event);p.stages[0].objectives[0].actions=[{...action,id:'objective-animation'}];
    const animation={id:'motion-wave',name:'Wave',sequenceId:50000,actorKind:'player',duration:1200,pluginName:'Animationmotionwave',pluginId:'animation-motion-wave'};
    const compiled=compileQuest(p,{resolveAnimation:()=>animation});assert.equal(compiled.summary.dependencies.length,1);assert.equal(compiled.project.events[0].actions[0].actions[0].animationId,50000);assert.equal(compiled.project.events[0].actions[0].actions[0].ticks,2);assert.equal(action.animationId,0);assert.throws(()=>compileQuest(p,{resolveAnimation:()=>({...animation,actorKind:'npc',npcId:0})}),/different actor/);
});
test('draft playtests allow an unwritten ending but still reject broken references, and None excludes every matching condition',()=>{
    const p=newQuest('draft-testing');p.stages[0].objectives=[];p.stages[0].autoAdvance=false;assert.throws(()=>compileQuest(p),/progression|completion/);assert.doesNotThrow(()=>compileQuest(p,{allowIncomplete:true}));
    const e=newEvent('missing');e.actions=[newAction('complete')];p.events.push(e);assert.throws(()=>compileQuest(p,{allowIncomplete:true}),/deleted entity/);
    const f=setup(p);assert.equal(f.logic.evaluate({op:'not',conditions:[{...newCondition('stage'),stageId:'not-started'},{...newCondition('stage'),stageId:'complete'}]}),false);
});

test('the overview indexes every interaction, branch and cue with precise editor and world destinations',()=>{
    const p=newQuest('flow-index'),npc=newEntity('npc',{id:0,name:'Courier'},{x:3189,y:3425,z:0});p.entities.push(npc);p.stages.push(newStage('delivery'));p.stages[0].next='delivery';
    const d=newDialogue('intro');d.nodes[0].text='Can you deliver this parcel?';d.nodes[0].choices=[{id:'accept',text:'I can help.',next:'',stage:'delivery',requirements:[],actions:[newAction('start')]}];p.dialogues.push(d);npc.interactions[0].dialogueId=d.id;
    const event=newEvent(npc.id);event.name='Return with parcel';event.conditions.conditions=[{...newCondition('stage'),stageId:'delivery'}];event.actions=[{...newAction('cutscene'),cutsceneId:'ending'},newAction('complete')];p.events.push(event);
    const scene=newCutscene('ending');scene.cues=[{...newCue('say'),text:'Thank you.'},{...newCue('move'),tick:2,x:3190,y:3425}];p.cutscenes.push(scene);
    const flow=buildQuestFlow(validateQuest(p));assert.equal(flow.nodes.get(`interaction:${npc.id}:0`).map.x,3189);assert.ok(flow.before.includes(`interaction:${npc.id}:0`));assert.ok(flow.nodes.get('stage:delivery').events.includes(`event:${event.id}`));
    const response=flow.nodes.get('choice:intro:line-1:accept');assert.deepEqual(response.target,{section:'dialogues',id:'intro',focus:{kind:'choice',id:'accept'}});assert.ok(response.routes.some(r=>r.to==='stage:delivery'));assert.equal(flow.nodes.get('cue:ending:1').map.x,3190);assert.deepEqual(flow.nodes.get('cue:ending:1').target.focus,{kind:'cue',id:'1'});assert.ok(flow.edges.some(e=>e.to==='complete'));assert.ok(flow.nodes.has('scene:ending'));
    d.nodes[0].choices[0].next='line-1';assert.doesNotThrow(()=>buildQuestFlow(validateQuest(p)),'reusable or looping dialogue produces links, without recursive expansion');
});

test('node authoring connects simultaneous objectives, detached scenes and separate choice routes using stable stages',()=>{
    const p=newQuest('node-builder');initializeQuestWorkflow(p,{fresh:true});const npc=newEntity('npc',{id:0,name:'Courier'},p.start);p.entities.push(npc);setQuestGiver(p,npc.id);
    const tasks=addQuestStep(p,{type:'objectives',source:{stageId:'@start'},name:'Help the smith'});addQuestObjective(p,tasks.id,{type:'kill',asset:{id:655,name:'Goblin'},quantity:5});addQuestObjective(p,tasks.id,{type:'produce',asset:{id:1279,name:'Iron sword'},quantity:5,skill:'SMITHING'});assert.equal(tasks.id,'start');assert.equal(tasks.objectives.length,2);assert.equal(tasks.objectives[1].productionKind,'smith');
    const scene=addQuestStep(p,{type:'cutscene',source:{stageId:'@detached'},name:'The forge awakens'});assert.equal(p.entryStage,tasks.id,'dropping an unconnected node never steals the quest entry');assert.equal(tasks.next,'');connectQuestSteps(p,{stageId:tasks.id},scene.id);assert.equal(tasks.next,scene.id,'a stage named start is not confused with the canvas start node');
    const branch=addQuestStep(p,{type:'branch',source:{stageId:scene.id},entityId:npc.id,name:'Choose your reward'});const outputs=stepOutputs(p,branch);assert.equal(outputs.length,2);outputs.forEach(output=>connectQuestSteps(p,output,'complete'));assert.deepEqual(checkQuest(p).errors,[]);assert.equal(p.events.find(e=>e.id===scene.story.eventId).actions.at(-1).type,'advance');assert.doesNotThrow(()=>compileQuest(p));
    const before=JSON.stringify(p);assert.throws(()=>connectQuestSteps(p,{stageId:branch.id},'complete'),/player response/);assert.throws(()=>addQuestStep(p,{type:'objectives',source:{stageId:branch.id}}),/player response/);assert.throws(()=>connectQuestSteps(p,{stageId:tasks.id},tasks.id),/cannot immediately repeat/);assert.equal(JSON.stringify(p),before,'a rejected connection leaves the quest untouched');
});

test('parallel objective branches can have independent chains and reject cycles or deleted prerequisites',()=>{
    const p=newQuest('branch-tasks');initializeQuestWorkflow(p,{fresh:true});const giver=newEntity('npc',{id:0,name:'Quest giver'},p.start);p.entities.push(giver);setQuestGiver(p,giver.id);const group=addQuestStep(p,{type:'objectives'});
    const a=addQuestObjective(p,group.id,{type:'kill',asset:{id:655,name:'Goblin'},quantity:5}),b=addQuestObjective(p,group.id,{type:'produce',asset:{id:1279,name:'Iron shortsword'},quantity:5});
    const c=addQuestObjective(p,group.id,{type:'item-npc',asset:{id:0,name:'Cook'},item:{id:1944,name:'Egg'},afterObjectiveIds:[a.id]}),d=addQuestObjective(p,group.id,{type:'talk',asset:{id:0,name:'Smith'},afterObjectiveIds:[b.id]});connectQuestSteps(p,{stageId:group.id},'complete');
    assert.equal(c.consume,true);assert.equal(c.itemId,1944);assert.deepEqual(d.afterObjectiveIds,[b.id]);connectQuestObjectives(p,group.id,c.id,d.id);assert.equal(d.afterObjectiveIds.length,2);const before=JSON.stringify(p);assert.throws(()=>connectQuestObjectives(p,group.id,d.id,a.id),/loop/);assert.equal(JSON.stringify(p),before);assert.doesNotThrow(()=>compileQuest(p));
    c.afterObjectiveIds=['gone'];assert.throws(()=>validateQuest(p),/missing objective/);c.afterObjectiveIds=[d.id];assert.throws(()=>validateQuest(p),/loop/);
});
test('copying and removing components preserves shared content, reconnects routes and protects advanced references',()=>{
    const p=newQuest('safe-components');initializeQuestWorkflow(p,{fresh:true});const npc=newEntity('npc',{id:0,name:'Courier'},p.start);p.entities.push(npc);setQuestGiver(p,npc.id);const first=addQuestStep(p,{type:'conversation',source:{stageId:'@start'}}),scene=addQuestStep(p,{type:'cutscene',source:{stageId:first.id}});connectQuestSteps(p,{stageId:scene.id},'complete');
    const copy=duplicateQuestStep(p,scene.id);assert.notEqual(copy.story.cutsceneId,scene.story.cutsceneId);assert.equal(copy.next,'');assert.equal(p.events.find(e=>e.id===copy.story.eventId).trigger.stageId,copy.id);removeQuestStep(p,copy.id);assert.ok(!p.cutscenes.some(c=>c.id===copy.story.cutsceneId));assert.equal(p.stages[0].next,scene.id);
    const event=newEvent(npc.id);event.actions=[{...newAction('stage'),stageId:scene.id}];p.events.push(event);const before=JSON.stringify(p);assert.throws(()=>removeQuestStep(p,scene.id),/references/);assert.equal(JSON.stringify(p),before);p.events.pop();removeQuestStep(p,scene.id);assert.equal(p.stages[0].next,'complete');assert.doesNotThrow(()=>compileQuest(p));
    p.entities.find(e=>e.id===npc.id).interactions[0].dialogueId=first.story.dialogueId;removeQuestStep(p,first.id);assert.ok(p.dialogues.some(d=>d.id===first.story.dialogueId),'an explicitly shared conversation survives deleting its component');assert.equal(p.stages[0].story.kind,'empty');
});

test('writing, rearranging and removing ordinary dialogue keeps every line reachable before the final responses',()=>{
    const d=newDialogue('writer');d.nodes[0].choices=[{id:'accept',text:'Accept',next:'',stage:'complete',requirements:[],actions:[]}];const second={...structuredClone(d.nodes[0]),id:'second',text:'Second line',choices:[]};appendDialogueLine(d,second);assert.equal(d.nodes[0].next,second.id);assert.equal(d.nodes[0].choices.length,0);assert.equal(second.choices[0].id,'accept');reorderDialogueLine(d,second,-1);assert.equal(d.entry,second.id);assert.equal(d.nodes[0].next,d.nodes[1].id);assert.equal(d.nodes[1].choices[0].id,'accept');removeDialogueLine(d,d.nodes[1]);assert.equal(d.nodes[0].next,'');assert.equal(d.nodes[0].choices[0].id,'accept');assert.throws(()=>removeDialogueLine(d,d.nodes[0]),/at least one/);
});


test('cutscene tracks preserve overlapping actions and trim on whole game ticks without changing unrelated clips',()=>{
 const p=newQuest('timeline'),s=newCutscene('scene');s.location={...p.start};s.duration=20;const wide={...newCue('camera'),tick:0},close={...newCue('camera'),tick:8},speech={...newCue('say'),tick:2,text:'Hello.'},walk={...newCue('move'),tick:1,x:p.start.x+4,y:p.start.y};s.cues=[wide,close,speech,walk];assert.equal(cueDuration(s,wide),8);assert.equal(cueDuration(s,walk),4);assert.equal(timelineRows(s).find(t=>t.id==='dialogue').clips[0].cue,speech);
 editCueTiming(s,wide,{tick:3,duration:5});assert.equal(wide.tick,3);assert.equal(wide.duration,5);assert.equal(close.tick,8);editCueTiming(s,wide,{tick:5,edge:'start'});assert.equal(wide.duration,3,'left trim keeps its original ending');editCueTiming(s,speech,{tick:25.4,duration:4});assert.equal(speech.tick,25);assert.equal(s.duration,29);assert.throws(()=>editCueTiming(s,walk,{duration:2}),/gameplay timing/);const pause={...newCue('wait'),tick:0,ticks:2};s.cues.push(pause);editCueTiming(s,pause,{duration:6});assert.equal(pause.ticks,6);
 s.cues.push({...newCue('camera'),tick:6,duration:2});assert.equal(timelineRows(s).find(t=>t.id==='camera').lanes,2,'overlapping shots remain independently selectable');p.cutscenes.push(s);assert.deepEqual(checkQuest(p).errors,[]);speech.duration=6000;assert.match(checkQuest(p).errors.join(),/outside the scene/);
});


test('camera motion uses the same eased and arcing positions for preview and native export',()=>{
 const c={...newCue('camera'),tick:2,duration:5,x:100,y:200,height:300,lookX:110,lookY:220,lookHeight:100,motion:'ease',cameraEnd:{x:120,y:240,height:400,lookX:130,lookY:260,lookHeight:150}};assert.equal(cameraPose(c,2).x,100);assert.equal(cameraPose(c,6).x,120);assert.equal(cameraPose(c,4).x,110);const early=cameraPose(c,3);assert.ok(early.x>100&&early.x<105);c.motion='arc';c.cameraControl={x:140,y:180,height:800};const middle=cameraPose(c,4);assert.equal(middle.x,125);assert.equal(middle.height,575);assert.equal(cameraPose(c,20).x,120);const p=newQuest('camera-path'),s=newCutscene('scene');s.cues=[c];p.cutscenes.push(s);assert.match(compileQuest(p).code,/cameraPose\(c,c.tick\+tick\)/);delete c.cameraEnd;assert.match(checkQuest(p).errors.join(),/end position/);
});


test('the physical camera lens and frustum face the authored look target in 3D',()=>{
 const rig=cameraRigVisual({x:10,y:10,height:200,lookX:12,lookY:11,lookHeight:100},{x:10,y:10},16/9);assert.ok(rig.mesh.vertices.length>60);assert.ok(rig.mesh.faces.length>60);const toLens=rig.lens.map((v,i)=>v-rig.eye[i]),toTarget=rig.target.map((v,i)=>v-rig.eye[i]);assert.ok(toLens.reduce((n,v,i)=>n+v*toTarget[i],0)>0,'the lens points forward, never away from the subject');const centre=rig.corners[0].map((_,i)=>rig.corners.reduce((n,p)=>n+p[i],0)/4),cross=centre.map((v,i)=>v-rig.eye[i]);assert.ok(Math.abs(cross[0]/rig.forward[0]-cross[1]/rig.forward[1])<.0001);const vertical=cameraRigVisual({x:10,y:10,height:200,lookX:10,lookY:10,lookHeight:0},{x:10,y:10});assert.ok(vertical.mesh.vertices.every(p=>p.every(Number.isFinite)),'a straight-down shot still has a usable camera rig');
});

test('moving a scene to another region translates the cast, player and complete camera path',()=>{
    const scene=newCutscene('relocate'),origin={x:3222,y:3218,z:0};
    scene.location={...origin};
    scene.playerStart={...origin,x:origin.x+1};
    scene.actors=[{id:'watch',name:'Watch',npcId:0,...origin,x:origin.x+2}];
    const shot={...newCue('camera'),...origin,lookX:origin.x+2,lookY:origin.y+1,
        cameraEnd:{x:origin.x+4,y:origin.y+1,height:720,lookX:origin.x+5},
        cameraControl:{x:origin.x+3,y:origin.y+2,height:860}};
    scene.cues=[shot,{...newCue('move'),...origin,x:origin.x+6}];
    const destination={x:3100,y:3160,z:1};
    relocateScene(scene,destination);
    assert.deepEqual(scene.location,destination);
    assert.deepEqual(scene.playerStart,{x:3101,y:3160,z:1});
    assert.equal(scene.actors[0].x,3102);
    assert.deepEqual([shot.lookX,shot.lookY],[3102,3161]);
    assert.deepEqual(shot.cameraEnd,{x:3104,y:3161,height:720,lookX:3105});
    assert.deepEqual(shot.cameraControl,{x:3103,y:3162,height:860});
    assert.deepEqual([scene.cues[1].x,scene.cues[1].z],[3106,1]);
    const before=structuredClone(scene);
    assert.throws(()=>relocateScene(scene,{x:16381,y:3160,z:1}),/within the world/);
    assert.deepEqual(scene,before,'a failed move keeps the entire earlier shot');
});
