import {ACTIONS,TRIGGERS} from './quest-authoring.mjs';

/** A read-only story index. Every point carries its exact editing destination. */
export function buildQuestFlow(project,{assetName=(_kind,_id,fallback)=>fallback}={}){
    const p=project,nodes=new Map(),edges=[],names=kind=>new Map((p[kind]??[]).map(row=>[row.id,row]));
    const entities=names('entities'),stages=names('stages'),dialogues=names('dialogues'),scenes=names('cutscenes'),items=names('items'),flags=names('flags');
    const entity=id=>id==='player'?'Player':entities.get(id)?.name??'quest entity';
    const stage=id=>id==='complete'?'Quest complete':id==='not-started'?'Not started':stages.get(id)?.name??'Choose a stage';
    const item=row=>items.get(row.itemRef)?.name??row.itemIdName??(row.targetName||assetName('item',row.itemId??row.targetId,'item'));
    const at=row=>row&&Number.isFinite(row.x)&&Number.isFinite(row.y)?{x:row.x,y:row.y,z:row.z??0,entityId:entities.has(row.id)?row.id:undefined}:null;
    const add=(key,kind,label,target,extra={})=>{const n={key,kind,label,target,children:[],routes:[],...extra};nodes.set(key,n);return n;};
    const edge=(from,to,label,kind='flow')=>{if(to){edges.push({from:from.key,to,label,kind});from.routes.push({to,label,kind});}};
    function condition(c){
        if(!c)return 'Always';
        if(c.conditions){if(!c.conditions.length)return 'Always';return `${c.op==='any'?'Any':c.op==='not'?'None':'All'}: ${c.conditions.map(condition).join(c.op==='any'?' or ':'; ')}`;}
        if(c.op==='stage')return `Quest stage ${c.comparison==='ne'?'is not':'is'} ${stage(c.stageId)}`;
        if(c.op==='flag')return `${flags.get(c.flagId)?.name??'Choose a flag'} ${({eq:'is',ne:'is not',gte:'is at least',lte:'is at most',gt:'is more than',lt:'is less than'})[c.comparison??'eq']} ${typeof c.value==='boolean'?(c.value?'Yes':'No'):c.value}`;
        if(c.op==='item'||c.op==='equipped')return `${c.op==='equipped'?'Equip':'Have'} ${c.amount} × ${item(c)}`;
        if(c.op==='skill')return `${c.level} ${c.skill?.toLowerCase()}`;
        if(c.op==='quest')return `Complete ${c.questName??c.questKey??'a prerequisite quest'}`;
        if(c.op==='location')return `Inside ${p.areas.find(a=>a.id===c.areaId)?.name??'an area'}`;
        if(c.op==='kills')return `Defeat ${entity(c.entityId)} ${c.amount} time${c.amount===1?'':'s'}`;
        if(c.op==='chance')return `${c.percent}% chance`;
        return 'Condition';
    }
    // A null scope means an event can also happen outside any named stage.
    function scopes(c){
        if(c?.op==='stage'&&(!c.comparison||c.comparison==='eq'))return new Set([c.stageId]);
        if(!c?.conditions||c.op==='not'||!c.conditions.length)return null;
        const rows=c.conditions.map(scopes);
        if(c.op==='any')return rows.some(r=>r===null)?null:new Set(rows.flatMap(r=>[...r]));
        const limited=rows.filter(Boolean);return limited.length?new Set([...limited[0]].filter(id=>limited.every(r=>r.has(id)))):null;
    }
    function actionLabel(a){
        if(a.type==='stage')return `Continue to ${stage(a.stageId)}`;
        if(a.type==='start')return `Start quest at ${stage(p.entryStage)}`;
        if(a.type==='complete')return 'Complete quest and give rewards';
        if(a.type==='dialogue')return `Talk: ${dialogues.get(a.dialogueId)?.name??'Choose a conversation'}`;
        if(a.type==='cutscene')return `Cinematic: ${scenes.get(a.cutsceneId)?.name??'Choose a cutscene'}`;
        if(a.type==='give'||a.type==='remove')return `${a.type==='give'?'Give':'Take'} ${a.amount} × ${item(a)}`;
        if(a.type==='flag')return `Set ${flags.get(a.flagId)?.name??'flag'} to ${typeof a.value==='boolean'?(a.value?'Yes':'No'):a.value}`;
        if(a.type==='increment')return `Change ${flags.get(a.flagId)?.name??'counter'} by ${a.amount}`;
        if(a.type==='damage'||a.type==='heal')return `${a.type==='damage'?'Damage':'Heal'} the player by ${a.amount} hitpoints`;
        if(a.type==='sound')return `Play sound: ${a.soundIdName??'selected sound'}`;if(a.type==='music')return `Play music: ${a.musicName??'selected track'}`;
        if(a.type==='message')return `Message: ${a.text}`;
        if(['spawn','despawn','move','face','animation','graphic'].includes(a.type))return `${({spawn:'Show',despawn:'Hide',move:'Walk',face:'Turn',animation:'Animate',graphic:'Play graphic on'})[a.type]} ${entity(a.entityId)}`;
        if(a.type==='delay')return `Wait ${a.ticks} tick${a.ticks===1?'':'s'}`;
        return ACTIONS.find(([id])=>id===a.type)?.[1]??a.type;
    }
    function actions(list,owner,prefix,parallel=false){
        const result=[];
        for(const a of list??[]){const n=add(`${prefix}:action:${a.id}`,'action',actionLabel(a),{...owner,focus:{kind:'action',id:a.id}},{actionType:a.type,map:['move','face','teleport','camera'].includes(a.type)?at(a):at(entities.get(a.entityId)),parallel:a.type==='parallel',detail:a.wait&&['animation','move','dialogue','cutscene','fade'].includes(a.type)?'Wait until finished':''});
            n.children=actions(a.actions,owner,n.key,a.type==='parallel');result.push(n.key);
            if(a.type==='stage')edge(n,`stage:${a.stageId}`,'Continue to stage','branch');
            if(a.type==='start')edge(n,`stage:${p.entryStage}`,'Quest begins','branch');
            if(a.type==='complete')edge(n,'complete','Quest complete','branch');
            if(a.type==='dialogue')edge(n,`dialogue:${a.dialogueId}`,'Conversation','reference');
            if(a.type==='cutscene')edge(n,`scene:${a.cutsceneId}`,'Cutscene','reference');
        }
        result.forEach((key,i)=>{if(!parallel&&i+1<result.length)edge(nodes.get(key),result[i+1],'Then');});return result;
    }
    add('start','start',p.name,{section:'overview'},{map:at(p.start),detail:p.description});
    const complete=add('complete','complete','Quest complete',{section:'overview'},{detail:p.completionText});
    complete.rewards=[`${p.rewards.points} quest point${p.rewards.points===1?'':'s'}`,...p.rewards.items.map(r=>`${r.amount} × ${item(r)}`),...p.rewards.xp.map(r=>`${r.amount.toLocaleString()} ${r.skill.toLowerCase()} XP`),...p.rewards.flags.map(r=>`Unlock ${flags.get(r.flagId)?.name??'flag'}`),...p.rewards.text];
    for(const s of p.stages){const n=add(`stage:${s.id}`,'stage',s.name,{section:'stages',id:s.id},{detail:s.journal,events:[],objectives:[],automatic:s.autoAdvance});
        for(const o of s.objectives){const target=entities.get(o.entityId)??p.entities.find(e=>e.assetId===o.targetId&&e.kind===(o.type.includes('object')?'object':'npc'));
            const point=add(`objective:${s.id}:${o.id}`,o.type,o.label,{section:'stages',id:s.id,focus:{kind:'objective',id:o.id}},{detail:[o.targetName||target?.name||(['talk','kill','item-npc'].includes(o.type)?assetName('npc',o.targetId,'NPC'):['object','item-object'].includes(o.type)?assetName('loc',o.targetId,'Object'):o.type==='item'?item({...o,itemId:o.targetId}):''),o.quantity>1?`${o.quantity} required`:'',o.consume?'Hand in the item':'',condition(o.conditions)!=='Always'?condition(o.conditions):''].filter(Boolean).join(' · '),map:o.type==='location'?at(o):at(target)});
            n.objectives.push(point.key);point.children=actions(o.actions,point.target,point.key);edge(n,point.key,'Objective');
            if(o.dialogueId)edge(point,`dialogue:${o.dialogueId}`,'Talk','reference');if(o.cutsceneId)edge(point,`scene:${o.cutsceneId}`,'Then play cutscene','reference');
        }
        if(s.autoAdvance&&s.objectives.length)edge(n,s.next==='complete'?'complete':`stage:${s.next}`,'After all objectives','branch');
    }
    const before=[],global=[],after=[];
    for(const e of p.events){const t=e.trigger,verb=TRIGGERS.find(([id])=>id===t.type)?.[1]??t.type,label=['talk','object','kill','item-npc','item-object'].includes(t.type)?`${verb}: ${entity(t.entityId)}`:['obtain','equip','item'].includes(t.type)?`${verb}: ${item(t)}`:verb;
        const n=add(`event:${e.id}`,'event',e.name,{section:'events',id:e.id},{detail:label,condition:condition(e.conditions),enabled:e.enabled,map:at(entities.get(t.entityId))??(()=>{const area=p.areas.find(a=>a.id===t.areaId);return area?at({...area.tiles[0],z:area.z}):null;})(),repeat:e.repeat});n.children=actions(e.actions,n.target,n.key);
        const bound=t.type==='stage'&&t.stageId?new Set([t.stageId]):scopes(e.conditions);
        if(bound===null)global.push(n.key);else for(const id of bound){if(id==='not-started')before.push(n.key);else if(id==='complete')after.push(n.key);else{const parent=nodes.get(`stage:${id}`);parent?.events.push(n.key);if(parent)edge(parent,n.key,'When event happens','scope');else global.push(n.key);}}
    }
    for(const e of p.events){const key=`event:${e.id}`;if(!before.includes(key)&&!global.includes(key)&&!after.includes(key)&&!p.stages.some(s=>nodes.get(`stage:${s.id}`).events.includes(key)))global.push(key);}
    for(const e of p.entities)for(const [index,i] of e.interactions.entries())if(i.dialogueId||i.eventId){const point=add(`interaction:${e.id}:${index}`,'interaction',`${i.option} ${e.name}`,{section:'world',id:e.id},{map:at(e),condition:condition(e.visible),detail:e.source==='private'?'Private quest entity':'Existing world entity'});if(i.eventId)edge(point,`event:${i.eventId}`,'When the event conditions match','reference');if(i.dialogueId)edge(point,`dialogue:${i.dialogueId}`,i.eventId?'Otherwise, conversation':'Conversation','reference');const d=dialogues.get(i.dialogueId),begins=d?.nodes.some(n=>[...(n.actions??[]),...n.choices.flatMap(c=>c.actions??[])].some(a=>a.type==='start'));(begins?before:global).push(point.key);}
    for(const d of p.dialogues){const n=add(`dialogue:${d.id}`,'dialogue',d.name,{section:'dialogues',id:d.id});n.entry=`line:${d.id}:${d.entry}`;
        for(const line of d.nodes){const point=add(`line:${d.id}:${line.id}`,'line',line.text||'Empty dialogue line',{section:'dialogues',id:d.id,focus:{kind:'node',id:line.id}},{detail:line.speaker==='npc'?entity(line.entityId):line.speaker,condition:condition(line.conditions),choices:[]});n.children.push(point.key);point.children=actions(line.actions,point.target,point.key);
            for(const [index,c] of line.choices.entries()){const choice=add(`choice:${d.id}:${line.id}:${c.id??index}`,'choice',c.text,{...point.target,focus:{kind:'choice',id:c.id}},{condition:condition(c.conditions)});choice.children=actions(c.actions,point.target,choice.key);point.choices.push(choice.key);if(c.stage)edge(choice,c.stage==='complete'?'complete':`stage:${c.stage}`,'Response continues to','branch');else if(c.next)edge(choice,`line:${d.id}:${c.next}`,'Next line','reference');}
            if(!line.choices.length&&line.next)edge(point,`line:${d.id}:${line.next}`,'Next line','reference');
        }
    }
    for(const s of p.cutscenes){const n=add(`scene:${s.id}`,'scene',s.name,{section:'cutscenes',id:s.id},{detail:`${s.duration} ticks · ${(s.duration*.6).toFixed(1)} seconds`,map:at(s.location)});
        for(const {cue,index} of s.cues.map((cue,index)=>({cue,index})).sort((a,b)=>a.cue.tick-b.cue.tick)){const actor=cue.actor==='player'?'Player':s.actors.find(a=>a.id===cue.actor)?.name??'Actor',point=add(`cue:${s.id}:${index}`,'cue',cue.type==='say'?`${actor}: ${cue.text}`:cue.type==='dialogue'?`Conversation: ${dialogues.get(cue.dialogueId)?.name??'Choose conversation'}`:`${actor}: ${cue.type}`,{section:'cutscenes',id:s.id,focus:{kind:'cue',id:String(index)}},{detail:`Tick ${cue.tick}${cue.wait?' · wait for completion':''}`,map:['move','teleport','camera','face'].includes(cue.type)?at(cue):at(s.actors.find(a=>a.id===cue.actor))});n.children.push(point.key);if(cue.dialogueId)edge(point,`dialogue:${cue.dialogueId}`,'Conversation','reference');}
    }
    edge(nodes.get('start'),`stage:${p.entryStage}`,'Entry stage');
    const ordered=[],visited=new Set();function branchStages(key,found=new Set(),seen=new Set()){if(seen.has(key))return found;seen.add(key);const n=nodes.get(key);if(!n)return found;for(const child of [...n.children,...n.objectives??[],...n.events??[],...n.choices??[],...n.routes.map(r=>r.to)]){if(child.startsWith('stage:'))found.add(child.slice(6));else branchStages(child,found,seen);}return found;}function visit(id){if(visited.has(id)||!stages.has(id))return;visited.add(id);ordered.push(`stage:${id}`);const s=stages.get(id);if(s.autoAdvance)visit(s.next);for(const next of branchStages(`stage:${id}`))visit(next);}
    visit(p.entryStage);p.stages.forEach(s=>visit(s.id));
    return {nodes,edges,ordered,before:[...new Set(before)],global,after:[...new Set(after)],condition};
}
