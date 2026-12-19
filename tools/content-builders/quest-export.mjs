import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {walkQuestActions} from './shared/quest-authoring.mjs';
import {validateQuest,checkQuest,isQuestDraftIssue} from './shared/quest.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
export function compileQuest(input,{cache,resolveAnimation,allowIncomplete=false}={}) {
    const project=validateQuest(input),summary=checkQuest(project),dependencies=new Map();
    const blocking=summary.errors.filter(message=>!allowIncomplete||!isQuestDraftIssue(message));
    if(blocking.length)throw new Error(blocking.join('\n'));
    function resolve(action,actors,actorKey,label){
        if(action.type!=='animation'||!action.animationProjectId)return;
        if(!resolveAnimation)throw new Error('This quest uses a saved animation. Enable Animation Editor to resolve it.');
        const animation=resolveAnimation(action.animationProjectId),actor=actors.find(a=>a.id===actorKey);
        if(animation.actorKind!==(actorKey==='player'?'player':'npc')||(actor&&animation.npcId!==undefined&&animation.npcId!==(actor.npcId??actor.assetId)))throw new Error(`${label}: ${animation.name} is made for a different actor. Choose a compatible animation.`);
        action.animationId=animation.sequenceId;
        action.ticks=Math.max(action.ticks??1,Math.ceil((animation.duration??600)/600));
        dependencies.set(animation.pluginName,animation);
    }
    for(const scene of project.cutscenes)for(const cue of scene.cues)resolve(cue,scene.actors,cue.actor,scene.name);
    walkQuestActions(project,(action,label)=>resolve(action,project.entities,action.entityId??'player',label));
    if(cache){
        const counts=cache.questAssetCounts?.()??cache.counts(),check=(kind,id,label)=>{if(id>=counts[kind])throw new Error(`${label}: ${kind} ${id} does not exist in this cache.`);};
        for(const s of project.stages)for(const o of s.objectives){if(['talk','kill','item-npc'].includes(o.type))check('npc',o.targetId,o.label);if(['object','item-object'].includes(o.type))check('loc',o.targetId,o.label);if(['item','obtain','produce'].includes(o.type)&&!o.itemRef)check('item',o.targetId,o.label);if(['item-npc','item-object'].includes(o.type)&&!o.itemRef)check('item',o.itemId,o.label);}
        for(const e of project.entities)check(e.kind==='npc'?'npc':'loc',e.assetId,e.name);
        for(const i of project.items)check('item',i.baseId,i.name);
        for(const r of [...project.rewards.items,...project.requirements.filter(r=>r.type==='item')])if(!r.itemRef)check('item',r.itemId,'Quest item');
        walkQuestActions(project,(a,label)=>{if(['give','remove'].includes(a.type)&&!a.itemRef)check('item',a.itemId,label);if(a.type==='animation'&&!a.animationProjectId)check('seq',a.animationId,label);if(a.type==='graphic')check('effect',a.graphicId,label);});
        for(const d of project.dialogues)for(const n of d.nodes)if(n.speaker==='npc')check('npc',n.npcId,d.name);
        for(const s of project.cutscenes){for(const a of s.actors)check('npc',a.npcId,a.name);for(const c of s.cues){if(c.type==='animation'&&!c.animationProjectId)check('seq',c.animationId,s.name);if(c.type==='equip'&&!c.unequip){check('item',c.itemId,s.name);const data=cache.gameData?.('item',c.itemId);if(data&&!(data.fields.wearPos>=0))throw new Error(`${s.name}: choose a wearable equipment item.`);}if(c.type==='graphic')check('effect',c.graphicId,s.name);}}
    }
    const name=`Quest${project.id.replace(/[^a-z0-9]/gi,'')}`,author=fs.readFileSync(path.join(here,'runtime.quest-author.cjs'),'utf8'),runtime=fs.readFileSync(path.join(here,'runtime.quest.cjs'),'utf8').replace('/* QUEST_LOGIC */ null',`(()=>{${fs.readFileSync(path.join(here,'shared/quest-logic.mjs'),'utf8').replace('export function createQuestLogic','function createQuestLogic')}\nreturn createQuestLogic;})()`).replace('/* QUEST_AUTHOR_RUNTIME */ null',`(()=>{const module={exports:{}};${author}\nreturn module.exports;})()`);
    const timelineSource=fs.readFileSync(path.join(here,'shared/quest-timeline.mjs'),'utf8').replaceAll('export const ','const ').replaceAll('export function ','function ');
    const requirementSource=fs.readFileSync(path.join(here,'shared/quest-requirements.mjs'),'utf8').replaceAll('export const ','const ').replaceAll('export function ','function '),resolvedRuntime=runtime.replace('/* QUEST_TIMELINE */ null',`(()=>{${timelineSource}\nreturn {cameraPose};})()`).replace('/* QUEST_REQUIREMENTS */ null',`(()=>{${requirementSource}\nreturn {unmetRequirements,describeRequirement};})()`);
    const code=`const createQuestPlugin=(()=>{const module={exports:{}};\n${resolvedRuntime}\nreturn module.exports;})();\nmodule.exports=createQuestPlugin(${JSON.stringify(project)},${JSON.stringify(name)},${JSON.stringify([...dependencies.keys()])});\n`;
    if(Buffer.byteLength(code)>1024*1024)throw new Error('Quest exceeds the TSPS 1 MB plugin entry limit. Split it into smaller quests.');
    const installs=[...dependencies.values()].map(a=>({id:a.id,name:a.name,pluginId:a.pluginId,pluginName:a.pluginName,sequenceId:a.sequenceId}));
    return {manifest:{format:1,id:`quest-${project.id}`,name,category:'@ Ghost Plugins @',version:'2.0.0',description:`Quest: ${project.name}. Created with Quest Editor.`},code,project,summary:{...summary,dependencies:installs,warnings:[...summary.warnings,...installs.map(a=>`Install animation plugin ${a.name} (${a.pluginName}) before this quest.`)]}};
}
