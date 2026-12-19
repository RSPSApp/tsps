import {newStage,newObjective,newDialogue,newCutscene} from './quest.mjs';
import {authoringId,newAction,newEvent,migrateAuthoring,emptyConditions,referencesTo} from './quest-authoring.mjs';

export const STEP_TYPES=[['conversation','Conversation'],['objectives','Objectives'],['cutscene','Cutscene'],['branch','Player choice / branch'],['message','Narration']];
export const TASK_TYPES=[['kill','Defeat NPCs'],['obtain','Collect items'],['produce','Make items with a skill'],['talk','Talk to someone'],['object','Interact with an object'],['location','Reach a place'],['item-npc','Deliver an item'],['item','Use an inventory item'],['item-object','Use an item on an object'],['event','Receive a plugin event']];
export function initializeQuestWorkflow(p,{fresh=false}={}){
    p.workflow??={version:1,startEntityId:'',startDialogueId:'',layout:{}};
    p.workflow.layout??={};
    if(fresh){p.workflow.guided=true;const s=p.stages[0];s.objectives=[];s.autoAdvance=false;s.next='';s.name='Your first step';s.journal='';s.story={kind:'empty'};}
    return p.workflow;
}
export function questStart(p){
    const explicit=p.workflow;
    if(explicit?.startEntityId)return {entity:p.entities.find(e=>e.id===explicit.startEntityId),dialogue:p.dialogues.find(d=>d.id===explicit.startDialogueId)};
    for(const entity of p.entities)for(const i of entity.interactions){const dialogue=p.dialogues.find(d=>d.id===i.dialogueId);if(dialogue?.nodes.some(n=>[...(n.actions??[]),...n.choices.flatMap(c=>c.actions??[])].some(a=>a.type==='start')))return {entity,dialogue};}
    return {};
}
export function setQuestGiver(p,entityId){
    const entity=p.entities.find(e=>e.id===entityId&&e.kind==='npc');if(!entity)throw new Error('Choose a quest character.');
    const talk=entity.interactions.find(i=>i.option.toLowerCase()==='talk-to');if(!talk&&entity.interactions.length>=5)throw new Error('This NPC already has five interactions. Remove one before adding the quest conversation.');
    if(!p.dialogues.some(d=>d.id===p.workflow?.startDialogueId)&&p.dialogues.length>=200)throw new Error('This quest already has 200 conversations.');
    const previous=questStart(p),workflow=initializeQuestWorkflow(p);
    let dialogue=p.dialogues.find(d=>d.id===workflow.startDialogueId);
    if(!dialogue){dialogue=newDialogue(authoringId('dialogue'));dialogue.name=`${entity.name.slice(0,82)}: the quest begins`;dialogue.nodes[0].text='';dialogue.nodes[0].choices=[{id:authoringId('choice'),text:"I'll help.",next:'',stage:'',requirements:[],conditions:emptyConditions(),actions:[newAction('start')]},{id:authoringId('choice'),text:'Maybe later.',next:'',stage:'',requirements:[],conditions:emptyConditions(),actions:[]}];p.dialogues.push(dialogue);}
    const line=dialogue.nodes.find(n=>n.id===dialogue.entry);line.entityId=entity.id;line.npcId=entity.assetId;line.speaker='npc';
    if(previous.entity&&previous.entity.id!==entity.id)for(const i of previous.entity.interactions)if(i.dialogueId===workflow.startDialogueId)i.dialogueId='';
    const interaction=talk??{option:'Talk-to',dialogueId:'',eventId:''};interaction.dialogueId=dialogue.id;if(!talk)entity.interactions.push(interaction);
    workflow.startEntityId=entity.id;workflow.startDialogueId=dialogue.id;p.start={x:entity.x,y:entity.y,z:entity.z};p.startInstructions=`Speak to ${entity.name} to begin.`;
    migrateAuthoring(p);return dialogue;
}
function choiceFor(p,source){const s=p.stages.find(s=>s.id===source.stageId),d=p.dialogues.find(d=>d.id===s?.story?.dialogueId);return d?.nodes.flatMap(n=>n.choices).find(c=>c.id===source.choiceId);}
export function stepOutputs(p,s){
    if(s.story?.kind==='branch'){const d=p.dialogues.find(d=>d.id===s.story.dialogueId);return (d?.nodes.flatMap(n=>n.choices)??[]).map(c=>({stageId:s.id,choiceId:c.id,label:c.text||'Unnamed response',target:c.stage||''}));}
    return [{stageId:s.id,label:s.objectives.length>1?'All done':'Then',target:s.next??''}];
}
export function connectQuestSteps(p,source,target){
    if(target&&target!=='complete'&&!p.stages.some(s=>s.id===target))throw new Error('Choose a step that is still in this quest.');
    if(source.stageId===target)throw new Error('Connect to another step. A step cannot immediately repeat itself.');
    const s=source.stageId==='@start'?null:p.stages.find(s=>s.id===source.stageId);if(source.stageId!=='@start'&&!s)throw new Error('The source step no longer exists.');
    if(s?.story?.kind==='branch'&&!source.choiceId)throw new Error('Choose which player response leads to the next step.');
    const c=source.choiceId?choiceFor(p,source):null;if(source.choiceId&&!c)throw new Error('That response no longer exists.');
    // Automatic-only cycles have no player input to stop them.
    if(s&&['cutscene','message'].includes(s.story?.kind)){const seen=new Set();let next=target;while(next&&next!=='complete'&&!seen.has(next)){if(next===s.id)throw new Error('Add a player objective or choice before looping automatic steps.');seen.add(next);const step=p.stages.find(row=>row.id===next);if(!['cutscene','message'].includes(step?.story?.kind))break;next=step.next;}}
    initializeQuestWorkflow(p);
    if(source.stageId==='@start'){if(!target||target==='complete')throw new Error('The quest needs a first step.');p.entryStage=target;}
    else if(c)c.stage=target;
    else s.next=target;
}
export function addQuestStep(p,{type,source={stageId:'@start'},name,entityId}={}){
    if(!STEP_TYPES.some(([id])=>id===type))throw new Error('Choose a supported quest step.');
    const entity=p.entities.find(e=>e.id===(entityId??questStart(p).entity?.id));
    if(['conversation','branch'].includes(type)&&(!entity||entity.kind!=='npc'))throw new Error('Choose who the player will talk to.');
    if(!['@start','@detached'].includes(source.stageId)&&!p.stages.some(s=>s.id===source.stageId))throw new Error('Choose where this step belongs.');
    if(p.stages.find(s=>s.id===source.stageId)?.story?.kind==='branch'&&!source.choiceId)throw new Error('Choose which player response leads to the new step.');
    if(source.choiceId&&!choiceFor(p,source))throw new Error('Choose a response that is still in the quest.');
    const placeholder=p.stages.find(s=>s.id===p.entryStage&&s.story?.kind==='empty'),reuse=['@start','@detached'].includes(source.stageId)&&placeholder;
    if(!reuse&&p.stages.length>=200)throw new Error('This quest already has 200 steps.');
    const oldTarget=source.stageId==='@detached'?'':source.stageId==='@start'?(reuse?'':p.entryStage):source.choiceId?choiceFor(p,source)?.stage:p.stages.find(s=>s.id===source.stageId).next;
    if(['conversation','branch','message'].includes(type)&&p.dialogues.length>=200)throw new Error('This quest already has 200 conversations.');
    if(type==='cutscene'&&p.cutscenes.length>=100)throw new Error('This quest already has 100 cutscenes.');
    if(['cutscene','message'].includes(type)&&p.events.length>=200)throw new Error('This quest already has 200 events.');
    initializeQuestWorkflow(p);
    const step=reuse||newStage(authoringId('step'));step.objectives=[];step.next=oldTarget??'';step.autoAdvance=false;step.story={kind:type};step.name=name?.trim()||({conversation:`Speak to ${entity?.name}`,objectives:'Objectives',cutscene:'New cutscene',branch:'Make a choice',message:'Narration'})[type];step.journal='';
    if(type==='conversation'||type==='branch'){
        const d=newDialogue(authoringId('dialogue'));d.name=step.name;Object.assign(d.nodes[0],{entityId:entity.id,npcId:entity.assetId,text:''});
        if(type==='branch')d.nodes[0].choices=['First choice','Second choice'].map(text=>({id:authoringId('choice'),text,next:'',stage:'',requirements:[],conditions:emptyConditions(),actions:[]}));
        p.dialogues.push(d);step.story.dialogueId=d.id;const o=newObjective(authoringId('objective'));Object.assign(o,{authored:true,type:'talk',label:`Talk to ${entity.name}`,targetId:entity.assetId,targetName:entity.name,entityId:entity.id,dialogueId:d.id,option:'Talk-to'});step.objectives.push(o);step.autoAdvance=type==='conversation';if(type==='branch')step.next='';
    }
    if(type==='objectives')step.autoAdvance=true;
    if(type==='cutscene'||type==='message'){
        const event=newEvent('','stage');event.name=step.name;event.repeat='always';event.trigger.stageId=step.id;
        if(type==='cutscene'){const scene=newCutscene(authoringId('scene'));scene.name=step.name;scene.location={...p.start};if(entity)scene.actors.push({id:authoringId('actor'),entityId:entity.id,name:entity.name,npcId:entity.assetId,x:entity.x,y:entity.y,z:entity.z});p.cutscenes.push(scene);step.story.cutsceneId=scene.id;event.actions=[{...newAction('cutscene'),cutsceneId:scene.id},newAction('advance')];}
        else {const d=newDialogue(authoringId('dialogue'));d.name=step.name;d.nodes[0].speaker='narrator';d.nodes[0].text='';p.dialogues.push(d);step.story.dialogueId=d.id;event.actions=[{...newAction('dialogue'),dialogueId:d.id},newAction('advance')];}
        p.events.push(event);step.story.eventId=event.id;
    }
    if(!reuse)p.stages.push(step);if(reuse)p.entryStage=step.id;else if(source.stageId!=='@detached')connectQuestSteps(p,source,step.id);
    migrateAuthoring(p);return step;
}
export function objectiveSceneLocation(project, objective) {
    const target=objective.type==='location'?objective:project.entities.find(e=>e.id===objective.entityId);
    const {x,y,z}=target??project.start;
    return {x,y,z};
}
export function addQuestObjective(p,stageId,{type,asset,quantity=1,skill='SMITHING',entityId='',location,item,itemRef='',consume=type==='item-npc',onTalk=type==='item-npc',option=type==='talk'?'Talk-to':'',event='',afterObjectiveIds=[]}={}){
    const s=p.stages.find(s=>s.id===stageId);if(!s||s.story?.kind!=='objectives')throw new Error('Add objectives to an objective group.');
    if(!TASK_TYPES.some(([id])=>id===type))throw new Error('Choose an objective type.');
    if(!Number.isInteger(quantity)||quantity<1||quantity>1000000)throw new Error('Choose a whole quantity of at least one.');
    if(!['location','event'].includes(type)&&(!asset||!Number.isInteger(asset.id)))throw new Error('Choose the target by name.');
    if(afterObjectiveIds.some(id=>!s.objectives.some(o=>o.id===id)))throw new Error('Choose previous objectives from this group.');
    if(['item-npc','item-object'].includes(type)&&(!item||!Number.isInteger(item.id)))throw new Error('Choose the item to use.');
    if(type==='event'&&!/^[a-z][a-z0-9-]*:[a-z][a-z0-9:-]*$/.test(event))throw new Error('Enter a namespaced event, such as my-quest:lever.');
    if(s.objectives.length>=100)throw new Error('Keep at most 100 objectives together.');
    if(!['kill','obtain','produce','item-npc','item-object','item'].includes(type))quantity=1;
    const o=newObjective(authoringId('objective')),verb=({kill:'Defeat',obtain:'Collect',produce:skill==='SMITHING'?'Smith':skill==='COOKING'?'Cook':'Make',talk:'Talk to',object:'Interact with','item-npc':'Deliver to','item-object':'Use',item:'Use',event:'Wait for',location:'Reach'})[type];
    Object.assign(o,{type,authored:true,afterObjectiveIds:[...afterObjectiveIds],itemId:item?.id??0,itemName:item?.name??'',itemRef,onTalk:type==='item-npc'&&onTalk,consume:['item-npc','item-object','item'].includes(type)&&consume,quantity,targetId:asset?.id??0,targetName:asset?.name??'',entityId,skill,productionKind:skill==='SMITHING'?'smith':'',option,event,label:`${verb} ${['kill','obtain','produce'].includes(type)?quantity+' ':''}${asset?.name??(event||'the marked place')}`});if(type==='item-npc')o.label=onTalk?`Deliver ${quantity} ${item.name} to ${asset.name}`:`Use ${item.name} on ${asset.name}`;if(type==='item-object')o.label=`Use ${item.name} on ${asset.name}`;if(location)Object.assign(o,location);
    s.objectives.push(o);s.autoAdvance=true;migrateAuthoring(p);return o;
}

/** Copy a component and its authored content. The copy starts disconnected. */
export function duplicateQuestStep(p,stageId){
    const original=p.stages.find(s=>s.id===stageId);if(!original||original.story?.kind==='empty')throw new Error('Choose a configured component to copy.');
    const bundle={step:structuredClone(original)};
    for(const [key,list] of [['dialogueId','dialogues'],['cutsceneId','cutscenes'],['eventId','events']]){const row=p[list].find(r=>r.id===original.story?.[key]);if(row){if(p[list].length>=(list==='cutscenes'?100:200))throw new Error(`Remove an unused ${list==='cutscenes'?'cutscene':list==='events'?'event':'conversation'} before copying this component.`);bundle[list]=structuredClone(row);}}
    if(p.stages.length>=200)throw new Error('This quest already has 200 steps.');
    const ids=new Map();function collect(value){if(!value||typeof value!=='object')return;if(typeof value.id==='string')ids.set(value.id,authoringId('copy'));for(const child of Object.values(value))if(child&&typeof child==='object')collect(child);}collect(bundle);
    function remap(value){if(!value||typeof value!=='object')return;for(const [key,child] of Object.entries(value)){if(typeof child==='string'&&ids.has(child)&&!['text','name','label','journal'].includes(key))value[key]=ids.get(child);else if(child&&typeof child==='object')remap(child);}}remap(bundle);
    bundle.step.name=`${original.name.slice(0,95)} copy`;bundle.step.next='';
    if(bundle.dialogues){bundle.dialogues.name=bundle.step.name;for(const n of bundle.dialogues.nodes)for(const c of n.choices)c.stage='';}
    if(bundle.cutscenes)bundle.cutscenes.name=bundle.step.name;
    if(bundle.events)bundle.events.name=bundle.step.name;
    p.stages.push(bundle.step);for(const key of ['dialogues','cutscenes','events'])if(bundle[key])p[key].push(bundle[key]);
    const layout=initializeQuestWorkflow(p).layout,at=layout[stageId];if(at)layout[bundle.step.id]={x:at.x+340,y:at.y};migrateAuthoring(p);return bundle.step;
}
/** Reconnect ordinary routes; retain shared content and reject advanced dangling references. */
export function removeQuestStep(p,stageId){
    const next=structuredClone(p),removed=next.stages.find(s=>s.id===stageId);if(!removed)throw new Error('This component no longer exists.');
    const target=removed.next===stageId?'':removed.next;
    next.stages=next.stages.filter(s=>s.id!==stageId);
    for(const s of next.stages)if(s.next===stageId)s.next=target;
    for(const d of next.dialogues)for(const n of d.nodes)for(const c of n.choices)if(c.stage===stageId)c.stage=target;
    if(next.entryStage===stageId){if(target&&target!=='complete'&&next.stages.some(s=>s.id===target))next.entryStage=target;else {const empty=newStage(authoringId('step'));Object.assign(empty,{name:'Your first step',objectives:[],next:'',autoAdvance:false,journal:'',story:{kind:'empty'}});next.stages.unshift(empty);next.entryStage=empty.id;}}
    if(next.workflow?.layout)delete next.workflow.layout[stageId];
    // Delete only content owned by this component that no other component uses.
    for(const [key,list] of [['eventId','events'],['dialogueId','dialogues'],['cutsceneId','cutscenes']]){const id=removed.story?.[key];if(id&&!referencesTo(next,id).length)next[list]=next[list].filter(r=>r.id!==id);}
    const uses=referencesTo(next,stageId);if(uses.length)throw new Error(`Edit these references before removing this step: ${uses.map(u=>u.name).join(', ')}.`);
    Object.assign(p,next);migrateAuthoring(p);return target;
}

export function connectQuestObjectives(p,stageId,fromId,toId){
    const s=p.stages.find(s=>s.id===stageId),target=s?.objectives.find(o=>o.id===toId);if(!target||!s.objectives.some(o=>o.id===fromId))throw new Error('Connect objectives inside the same group.');
    const seen=new Set();function visits(id){if(id===toId)return true;if(seen.has(id))return false;seen.add(id);return (s.objectives.find(o=>o.id===id)?.afterObjectiveIds??[]).some(visits);}
    if(visits(fromId))throw new Error('An objective cannot depend on itself. Choose a route without a loop.');
    target.afterObjectiveIds=[...new Set([...(target.afterObjectiveIds??[]),fromId])];
}
