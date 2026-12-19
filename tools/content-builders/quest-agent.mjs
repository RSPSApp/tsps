import {relocateScene} from './shared/quest-camera.mjs';
import {frameCamera} from './shared/quest-timeline.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import contract from './quest-mcp.cjs';
import {newQuest,newDialogue,newCutscene,newCue,validateQuest,checkQuest,SKILLS,OBJECTIVE_TYPES,CUE_TYPES} from './shared/quest.mjs';
import {newEntity,newAction,newEvent,newFlag,newCondition,authoringId,migrateAuthoring,emptyConditions,referencesTo,ACTIONS,CONDITIONS,TRIGGERS} from './shared/quest-authoring.mjs';
import {initializeQuestWorkflow,setQuestGiver,questStart,addQuestStep,addQuestObjective,connectQuestSteps,connectQuestObjectives,duplicateQuestStep,removeQuestStep,stepOutputs} from './shared/quest-builder.mjs';
import {pluginZip} from './export.mjs';
import {questPreview} from './quest-observation.mjs';
const result=data=>({structuredContent:data,content:[{type:'text',text:JSON.stringify(data)}]});
const fail=(message,details)=>{throw Object.assign(new Error(message),{details});};
const editable=['name','description','members','difficulty','length','start','startInstructions','startRules','requirements','rewards','notes','completionText','entryStage','stages','entities','dialogues','cutscenes','events','flags','areas','items','journal','workflow'];
const flowEdges=p=>[{stageId:'@start',label:'Accept quest',target:p.entryStage},...p.stages.flatMap(stage=>stepOutputs(p,stage))];
export function createQuestAgent({cache,store,compile,playtest,catalog,music,locations,publish,animations=()=>[]}){
 const artifacts=path.join(store.directory,'agent-artifacts');
 function choose(rows,value,label,aliases={}){const key=aliases[value]??value,exact=rows.filter(r=>r.id===key);if(exact.length===1)return exact[0];const matches=rows.filter(r=>String(r.name??r.label??r.text??'').toLowerCase()===String(key).toLowerCase());if(matches.length!==1)fail(`Choose an exact ${label} ID or unique name.`,{matches:rows.map(r=>({id:r.id,name:r.name??r.label??r.text})).slice(0,100)});return matches[0];}
 function saved(id,revision){const s=store.read(id);if(revision&&revision!==s.revision)throw Object.assign(new Error('This quest has changed. Inspect the current revision before editing.'),{status:409,details:{currentRevision:s.revision}});return s;}
 function native(kind,value,actor){const text=String(value),numeric=/^\d+$/.test(text);const rows=kind==='seq'&&actor?cache.movementChoices(text,0,{actor:actor.actorKind,npcId:actor.npcId}).rows:cache.search(kind,text,0,{unique:true}).rows;const hits=numeric?rows.filter(r=>r.id===Number(text)):rows.filter(r=>r.name.toLowerCase()===text.toLowerCase());if(hits.length!==1)fail(`Choose an exact native ${kind} ID from quest_search.`,{matches:rows.slice(0,30)});return hits[0];}
 const summary=s=>({projectId:s.project.id,revision:s.revision,name:s.project.name,entryStage:s.project.entryStage,start:questStart(s.project).entity,requirements:s.project.requirements,steps:s.project.stages.map(row=>({id:row.id,name:row.name,kind:row.story?.kind,next:row.next,objectives:row.objectives.map(o=>({id:o.id,name:o.label,type:o.type,after:o.afterObjectiveIds??[]})),...row.story})),characters:s.project.entities.map(e=>({id:e.id,name:e.name,kind:e.kind,assetId:e.assetId,source:e.source,x:e.x,y:e.y,z:e.z})),dialogues:s.project.dialogues.map(d=>({id:d.id,name:d.name,lines:d.nodes.length})),cutscenes:s.project.cutscenes.map(c=>({id:c.id,name:c.name,actors:c.actors.length,cues:c.cues.length,attachments:referencesTo(s.project,c.id)})),reviewUrl:`/quest-editor?project-id=${s.project.id}`});
 function conversation(p,ref,aliases){if(ref==='opening')return questStart(p).dialogue??fail('Choose the quest giver before writing opening dialogue.');const step=p.stages.find(s=>s.id===(aliases[ref]??ref)||s.name===ref);return choose(p.dialogues,step?.story?.dialogueId??ref,'conversation',aliases);}
 function scene(p,ref,aliases){const step=p.stages.find(s=>s.id===(aliases[ref]??ref)||s.name===ref);return choose(p.cutscenes,step?.story?.cutsceneId??ref,'cutscene',aliases);}
 function stepId(p,ref,aliases){return ['start','@start'].includes(ref)?'@start':['complete','detached'].includes(ref)?ref:choose(p.stages,ref,'step',aliases).id;}
 const targetStepId=(p,ref,aliases)=>ref==='complete'?ref:choose(p.stages,ref,'step',aliases).id;
 const dialogueActions=(actions=[],depth=0)=>{
  if(!Array.isArray(actions)||depth>6)throw new Error('Use a list with at most six nested action groups.');
  return actions.map(a=>({...a,id:a.id??authoringId('action'),...(a.actions?{actions:dialogueActions(a.actions,depth+1)}:{})}));
 };
 function writeDialogue(p,d,lines,aliases){const nodes=lines.map(line=>{const speaker=line.speaker??questStart(p).entity?.id??'narrator',entityRef=line.entity??(!['player','narrator','item','npc'].includes(speaker)?speaker:undefined),entity=entityRef?choose(p.entities,entityRef,'speaker',aliases):null;return {id:line.id??authoringId('line'),speaker:entity?'npc':speaker,entityId:entity?.id??'',npcId:entity?.assetId??(line.npc?native('npc',line.npc).id:0),text:line.text??'',speakerName:line.speakerName??'',expression:line.expression??'neutral',animationId:line.animationId??-1,itemId:line.item?native('item',line.item).id:0,next:'',choices:[],conditions:line.conditions??emptyConditions(),actions:dialogueActions(line.actions)};});
  for(const [i,line]of lines.entries()){const n=nodes[i];n.next=line.next===undefined?nodes[i+1]?.id??'':line.next?choose(nodes,line.next,'line').id:'';n.choices=(line.responses??line.choices??[]).map(c=>({id:c.id??authoringId('choice'),text:c.text,next:c.next?choose(nodes,c.next,'line').id:'',stage:c.to?targetStepId(p,c.to,aliases):'',requirements:c.requirements??[],conditions:c.conditions??emptyConditions(),actions:[...(c.accept?[newAction('start')]:[]),...dialogueActions(c.actions)]}));if(n.choices.length)n.next='';}
  // Only replace after all references resolve; conditions/actions remain available through the advanced schema.
  d.nodes=nodes;d.entry=nodes[0].id;
 }
 function patch(p,op){if(!op.remove&&!Object.hasOwn(op,'value'))throw new Error('Supply a patch value or remove=true.');const parts=op.path.split('/').slice(1).map(s=>s.replaceAll('~1','/').replaceAll('~0','~'));if(!editable.includes(parts[0])||parts.some(s=>['__proto__','prototype','constructor','definitionId','customId','id','stageValues','completionValue'].includes(s)))throw new Error('Patch only editable content fields. Quest and cache identities are protected.');let target=p;for(const key of parts.slice(0,-1)){if(Array.isArray(target)&&!/^\d+$/.test(key))target=choose(target,key,'path entry');else {if(!Object.hasOwn(target,key))throw new Error('Inspect the project before patching an unknown path.');target=target[key];}if(!target||typeof target!=='object')throw new Error('Patch path must address an object.');}const key=parts.at(-1);if(Array.isArray(target)){const index=key==='-'?target.length:/^\d+$/.test(key)?Number(key):target.indexOf(choose(target,key,'path entry'));if(index<0||index>target.length)throw new Error('Array index is outside the project.');if(op.remove)target.splice(index,1);else target[index]=structuredClone(op.value);}else if(op.remove)delete target[key];else target[key]=structuredClone(op.value);}
 async function apply(p,operations){const aliases=Object.create(null),applied=[];for(const [index,o]of operations.entries()){try{let row;const chooseStep=ref=>choose(p.stages,ref,'step',aliases);
  if(o.type==='settings'){for(const key of Object.keys(o.values))if(!['name','description','members','difficulty','length','start','startInstructions','startRules','rewards','notes','completionText'].includes(key))throw new Error(`Use the matching operation for ${key}.`);Object.assign(p,o.values);}
  else if(o.type==='requirements'){p.requirements=structuredClone(o.requirements);for(const r of p.requirements){if(r.type==='skill')r.skill=String(r.skill).toUpperCase();if(r.type==='item'&&r.item){const a=native('item',r.item);r.itemId=a.id;r.itemName=a.name;delete r.item;}if(r.type==='quest'&&r.quest){const rows=(await catalog()).quests??[];const match=rows.filter(q=>q.key===r.quest||q.name.toLowerCase()===r.quest.toLowerCase());if(match.length!==1)throw new Error('Use a published quest key from quest_search.');r.key=match[0].key;r.questName=match[0].name;delete r.quest;}}if(o.denial)Object.assign(p.startRules,o.denial);}
  else if(o.type==='character'){
   row=o.target?choose(p.entities,o.target,'character',aliases):null;
   if(row&&o.kind&&row.kind!==o.kind)throw new Error('Create a separate character to change its kind.');
   const kind=row?.kind??o.kind??'npc', asset=o.appearance?native(kind==='npc'?'npc':'loc',o.appearance):null;
   if(!row){
    if(!asset||!o.name)throw new Error('New characters need a name and appearance.');
    row=newEntity(kind,asset,o.location??p.start);
    p.entities.push(row);
   }
   Object.assign(row,o.location);
   if(o.name!==undefined)row.name=o.name;
   if(o.source!==undefined)row.source=o.source;
   if(o.facing!==undefined)row.rotation=o.facing;
   if(asset)row.assetId=asset.id;
   if(o.values){for(const key of Object.keys(o.values))if(['id','definitionId','assetId','kind'].includes(key))throw new Error('Character identity is protected.');Object.assign(row,o.values);}
  }
  else if(o.type==='start'){row=setQuestGiver(p,choose(p.entities,o.character,'quest giver',aliases).id);if(o.lines)writeDialogue(p,row,o.lines,aliases);}
  else if(o.type==='step'){const from=stepId(p,o.after,aliases),source={stageId:from==='detached'?'@detached':from};if(o.response)source.choiceId=choose(conversation(p,chooseStep(o.after).story.dialogueId,aliases).nodes.flatMap(n=>n.choices),o.response,'response',aliases).id;row=addQuestStep(p,{type:o.kind,name:o.name,source,entityId:o.character?choose(p.entities,o.character,'character',aliases).id:undefined});if(o.journal!==undefined)row.journal=o.journal;}
  else if(o.type==='objective'){
   const s=chooseStep(o.step),entity=o.character?choose(p.entities,o.character,'character',aliases):null;
   const kind=['talk','kill','item-npc'].includes(o.kind)?'npc':['object','item-object'].includes(o.kind)?'loc':'item';
   const delivery=['item-npc','item-object'].includes(o.kind);
   const questItem=o.itemRef?choose(p.items,o.itemRef,'quest item',aliases):null;
   const itemAsset=questItem?{id:questItem.baseId,name:questItem.name}:null;
   if(questItem&&!delivery&&!['item','obtain'].includes(o.kind))throw new Error('This objective cannot use a quest item.');
   if(o.kind==='location'&&!o.location)throw new Error('Choose a location for this objective.');
   if(entity&&(['location','event'].includes(o.kind)||kind==='item'||entity.kind!==(kind==='loc'?'object':'npc')))throw new Error('Choose a character that matches the objective target.');
   const asset=['location','event'].includes(o.kind)?null:entity?{id:entity.assetId,name:entity.name}:kind==='item'&&itemAsset?itemAsset:native(kind,o.target??o.item);
   row=addQuestObjective(p,s.id,{type:o.kind,asset,quantity:o.quantity,skill:o.skill.toUpperCase(),entityId:entity?.id??'',item:delivery?itemAsset??native('item',o.item):undefined,itemRef:questItem?.id,location:o.location,consume:o.consume,onTalk:o.onTalk,option:o.option,event:o.event,afterObjectiveIds:o.after.map(ref=>choose(s.objectives,ref,'objective',aliases).id)});
   if(o.name)row.label=o.name;
   if(o.values){if('id'in o.values)throw new Error('Objective ID is protected.');Object.assign(row,o.values);}
  }
  else if(o.type==='connect'){const from=stepId(p,o.from,aliases),source={stageId:from};if(o.response){const s=chooseStep(o.from),d=conversation(p,s.story?.dialogueId,aliases);source.choiceId=choose(d.nodes.flatMap(n=>n.choices),o.response,'response',aliases).id;}connectQuestSteps(p,source,targetStepId(p,o.to,aliases));}
  else if(o.type==='objective_link'){const s=chooseStep(o.step);connectQuestObjectives(p,s.id,choose(s.objectives,o.from,'objective',aliases).id,choose(s.objectives,o.to,'objective',aliases).id);}
  else if(o.type==='dialogue'){row=conversation(p,o.conversation,aliases);writeDialogue(p,row,o.lines,aliases);if(o.name)row.name=o.name;}
  else if(o.type==='scene'){row=scene(p,o.scene,aliases);if(o.location){if(o.actors)row.actors=[];if(o.cues)row.cues=[];relocateScene(row,o.location);}if(o.duration!==undefined)row.duration=o.duration;if(o.restorePosition!==undefined)row.restorePosition=o.restorePosition;if(o.timing!==undefined)row.timing=o.timing;if(o.actors)row.actors=o.actors.map(a=>{const e=a.character?choose(p.entities,a.character,'actor character',aliases):null,asset=e?{id:e.assetId,name:e.name}:native('npc',a.npc);return {id:a.id??authoringId('actor'),entityId:e?.id??'',name:a.name??e?.name??asset.name,npcId:asset.id,rotation:a.facing??a.rotation??0,gender:a.gender??'male',...(a.location??row.location)};});if(o.cues)row.cues=o.cues.map(raw=>{const c={...newCue(raw.type),...raw};c.actor=raw.actor&&raw.actor!=='player'?choose(row.actors,raw.actor,'scene actor',aliases).id:'player';if(c.type==='camera'&&raw.lookActor)c.lookActor=raw.lookActor==='player'?'player':choose(row.actors,raw.lookActor,'camera look target',aliases).id;if(c.type==='camera'&&raw.preset){const target=row.actors.find(a=>a.id===c.lookActor)??{id:'player',...row.location};Object.assign(c,frameCamera(target,raw.preset),{lookActor:target.id});delete c.preset;}if(c.type==='attack'&&raw.targetActor)c.targetActor=raw.targetActor==='player'?'player':choose(row.actors,raw.targetActor,'attack target',aliases).id;if(c.type==='equip'&&raw.item){const item=native('item',raw.item);c.itemId=item.id;c.itemName=item.name;c.equipmentSlot=raw.equipmentSlot??cache.gameData('item',item.id).fields.wearPos;delete c.item;}if(raw.dialogue)c.dialogueId=conversation(p,raw.dialogue,aliases).id;if(raw.animation!==undefined){const a=row.actors.find(a=>a.id===c.actor),movement=native('seq',raw.animation,{actorKind:c.actor==='player'?'player':'npc',npcId:a?.npcId});c.animationId=movement.id;c.animationChosen=true;}if(['move','teleport','face','camera'].includes(c.type))Object.assign(c,raw.location??{x:raw.x??row.location.x,y:raw.y??row.location.y,z:raw.z??row.location.z});for(const key of ['location','animation','dialogue'])delete c[key];return c;});}
  else if(o.type==='attach_scene'){
   const c=scene(p,o.scene,aliases);
   if([o.afterStep,o.objective,o.conversation].filter(Boolean).length>1||
      (o.line||o.response)&&!o.conversation||o.line&&o.response)throw new Error('Choose one step, objective, dialogue line or response for the attachment.');
   if(o.objective){const target=choose(p.stages.flatMap(s=>s.objectives),o.objective,'objective',aliases);target.cutsceneId=c.id;}
   else if(o.conversation){
    const d=conversation(p,o.conversation,aliases);
    const target=o.response?choose(d.nodes.flatMap(n=>n.choices),o.response,'response',aliases):
     o.line?choose(d.nodes,o.line,'dialogue line',aliases):d.nodes.at(-1);
    target.actions.push({...newAction('cutscene'),cutsceneId:c.id});
   }else {
    const step=addQuestStep(p,{type:'cutscene',source:{stageId:stepId(p,o.afterStep??'start',aliases)},name:c.name});
    const generated=step.story.cutsceneId;
    p.cutscenes=p.cutscenes.filter(s=>s.id!==generated);
    step.story.cutsceneId=c.id;
    p.events.find(e=>e.id===step.story.eventId).actions[0].cutsceneId=c.id;
    row=step;
   }
  }
  else if(o.type==='copy_step'){row=duplicateQuestStep(p,chooseStep(o.step).id);if(o.name)row.name=o.name;}
  else if(o.type==='remove_step')removeQuestStep(p,chooseStep(o.step).id);
  else if(o.type==='entry'){const rows=p[o.collection];if(['id','definitionId','customId'].some(k=>k in o.values))throw new Error('Entry identity is protected.');if(o.mode==='add'){row={id:authoringId(o.collection.slice(0,-1)),...structuredClone(o.values)};if(o.collection==='events')row={...newEvent(),...row};if(o.collection==='flags')row={...newFlag(o.values.type),...row};rows.push(row);}else {row=choose(rows,o.target,'entry',aliases);if(o.mode==='remove'){const uses=referencesTo(p,row.id);if(uses.length)fail('Remove the references before deleting this entry.',{uses});rows.splice(rows.indexOf(row),1);}else {if(['id','definitionId','customId'].some(k=>k in o.values))throw new Error('Entry identity is protected.');Object.assign(row,structuredClone(o.values));}}}
  else if(o.type==='patch')patch(p,o);
  if(o.alias&&row)aliases[o.alias]=row.id;applied.push({index,type:o.type,...(row?{id:row.id}:{} )});migrateAuthoring(p);
 }catch(error){error.details={...error.details,operation:index,operationType:o.type,unchanged:true};throw error;}}
 const validated=validateQuest(p),report=checkQuest(validated),broken=report.errors.filter(m=>/missing|deleted|outside|loop|refers to/.test(m));if(broken.length)fail(broken.join('\n'));return {project:validated,aliases,applied};}
 function artifactFile(projectId,filename){store.file(projectId);if(!/^[a-f0-9]{20}(?:-[a-f0-9]{12})?\.(zip|json|png)$/.test(filename))throw new Error('Invalid quest artifact filename.');const file=path.join(artifacts,projectId,filename);if(!fs.existsSync(file))throw new Error('Export this revision again.');return file;}
 function artifact(s,bytes,extension){const filename=`${s.revision}${extension==='png'?'-'+createHash('sha256').update(bytes).digest('hex').slice(0,12):''}.${extension}`,dir=path.join(artifacts,s.project.id);fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,filename),bytes,{mode:0o600});const all=fs.readdirSync(dir).filter(n=>/^[a-f0-9]{20}(?:-[a-f0-9]{12})?\.(zip|json|png)$/.test(n)).sort((a,b)=>fs.statSync(path.join(dir,b)).mtimeMs-fs.statSync(path.join(dir,a)).mtimeMs);for(const file of all.slice(9))fs.rmSync(path.join(dir,file));return {projectId:s.project.id,revision:s.revision,filename,path:path.join(dir,filename),downloadUrl:`/api/quest-artifacts/${s.project.id}/${filename}`,resourceUri:`quest://artifact/${s.project.id}/${filename}`,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length};}
 function validate(s) {
  const {project,revision}=s, identity={projectId:project.id,revision}, report=checkQuest(project);
  try {
   const compiled=compile(project);
   return {...identity,exportReady:true,...compiled.summary,attachments:summary(s).cutscenes};
  } catch(error) {
   return {...identity,exportReady:false,...report,errors:[...new Set([...report.errors,error.message])]};
  }
 }
 async function runPlaytest(args) {
  const {operation,sessionId,projectId,revision,...action}=args;
  const loads=operation==='start'||operation==='reload';
  if(operation!=='start'&&!sessionId)throw new Error('Choose the session ID returned by quest_playtest start.');
  if(operation==='start'&&sessionId)throw new Error('Start creates its own session ID.');
  if((loads||projectId||revision)&&(!projectId||!revision))throw new Error('Provide a project ID and exact saved revision.');
  for(const [operationName,key] of [['stage','stage'],['flag','flagId'],['flag','value'],['skills','level'],['dialogue','dialogueId'],['cutscene','cutsceneId']]){
   if(operation===operationName&&action[key]===undefined)throw new Error(`Provide ${key} for ${operation}.`);
  }
  if(operation==='item'&&((action.itemRef===undefined)===(action.itemId===undefined)))throw new Error('Provide one native itemId or quest itemRef.');
  if(action.location&&action.entityId)throw new Error('Choose a location or an entity for teleport.');
  const input={...action,operation,id:sessionId,projectId,revision};
  if(projectId){
   const latest=loads?saved(projectId,revision):saved(projectId);
   const {project}=latest.revision===revision?latest:store.historical(projectId,revision);
   if(loads)input.project=project;
   if(action.stage&&!['not-started','complete'].includes(action.stage))input.stage=choose(project.stages,action.stage,'stage').id;
   for(const [key,list]of [['cutsceneId','cutscenes'],['dialogueId','dialogues'],['entityId','entities'],['flagId','flags'],['itemRef','items']]){
    if(action[key])input[key]=choose(project[list],action[key],key).id;
   }
  }
  return await playtest(input);
 }
 const guide=topic=>({name:'Quest Editor',topic,workflow:['quest_search discovers native assets, locations, native music and published quest keys.','quest_create saves a blank quest or a complete plan.','quest_edit applies ordered operations atomically against a revision. References use returned IDs, unique names or aliases.','quest_inspect view=project exposes every UI field. patch JSON pointers may use array indices or exact entry IDs.','quest_preview returns an inline flow/scene PNG; quest_validate compiles the same runtime as the UI.','quest_playtest start opens a disposable native game session. Inspect traces and test both branches/cancellation. Stop it when finished.','quest_export format=plugin returns a validated installable ZIP plus a readable MCP artifact. Install locally with quest_publish only when the user explicitly authorizes it.'],units:{tile:'OSRS world tile, z floor 0..3',time:'Game ticks, 0.6 seconds each',facing:'0 south, 1 west, 2 north, 3 east'},references:{start:'Canvas Start. Opening dialogue is conversation=opening.',detached:'Create a component without connecting it.',complete:'Native quest completion and rewards.',alias:'Give operations alias names to reference their created IDs later in the same plan.'},operations:['settings','requirements','character','start','step','objective','connect','objective_link','dialogue','scene','attach_scene','entry','patch','copy_step','remove_step'],requirements:{types:['skill','quest','quest-points','combat','item'],when:'start blocks acceptance; progress is listed for later gameplay and does not block starting. Use objective conditions for later skill checks.',boostable:'Skill requirements use base levels unless boostable=true.',denial:'requirements operation denial accepts check:talk|accept, speaker:npc|player|narrator, text, expression and showMissing. Each requirement may supply denialText.'},dialogue:{line:'{speaker:characterName|player|narrator|item,text,expression,speakerName?,responses?,actions?,conditions?}',response:'{text,accept:true} starts the quest. {text,to:stepName} branches. {text,next:lineId} continues. Conditions and requirements may hide responses.',route:'Use conversation=opening or a Conversation/Choice step name. Replacing lines keeps the conversation identity.'},cutscenes:{attachment:'Creating a cutscene step automatically plays its scene when the stage begins and advances after completion. attach_scene also targets objectives, dialogue lines or responses.',actors:'Temporary scene copies; {character:questCharacterName,name?,location,facing}. Native NPCs use {npc:returnedId,name,location}.',cues:'{type,tick,actor:player|actorName,text?,animation?,dialogue?,location?,ticks?,wait?,pauseScene?}. Camera uses x,y,z,height,lookX,lookY,lookHeight,speed. Fade text=in|out. All fields are available through patch.',staging:'Scene timing=tracks allows movement, animation and attacks to overlap. equip cues use item:discoveredItemId and equipmentSlot; attack uses targetActor:name, damage, hitDelay and optional kill:true. death only targets temporary actors. Native hitsplats and cosmetic equipment never grant loot or XP.',timing:'At tick is earliest start in logical scene ticks. Conversation cues pause the scene clock through every native page and response, then resume the remaining gaps. In tracks mode pauseScene:false keeps background action running but scene completion still waits for the final Continue. Native movement/idles and a camera glide already sent to the client can settle while reading. Wait cues consume scene ticks.',speech:'dialogue uses dialogue:conversationName and defaults to click-to-continue with the timeline paused. caption is a timed native chatbox with Continue hidden: actor, text, duration, speaker:actor|narrator, expression. say is overhead speech. Put separate conversation clips between timed sections, or use dialogue-line actions for staging between Continue checkpoints. Interactive dialogue takes priority over a timed caption. Test native wrapping, conditions and effects with quest_playtest.',recovery:'Interrupted automatic scenes retry on login or talking to the quest giver.'},advanced:{editable,defaults:{action:newAction(),event:newEvent(),flag:newFlag(),condition:newCondition(),dialogue:newDialogue('example'),cutscene:newCutscene('example'),cue:newCue()},actions:ACTIONS,conditions:CONDITIONS,triggers:TRIGGERS,skills:SKILLS,objectives:OBJECTIVE_TYPES,cues:CUE_TYPES},example:[{type:'character',name:'Mara',appearance:'0',location:{x:3222,y:3218,z:0},alias:'giver'},{type:'start',character:'giver',lines:[{speaker:'giver',text:'Can you help?',responses:[{text:"I'll help.",accept:true},{text:'Later.'}]}]},{type:'step',kind:'objectives',name:'Help the village',after:'start',alias:'tasks'},{type:'objective',step:'tasks',kind:'kill',target:'655',quantity:5},{type:'step',kind:'cutscene',name:'The forge awakens',after:'tasks',alias:'scene'},{type:'scene',scene:'scene',duration:5,actors:[{character:'Mara'}],cues:[{type:'say',tick:0,actor:'Mara',text:'Thank you.'}]},{type:'connect',from:'scene',to:'complete'}],note:'Example numeric assets are illustrative. Discover actual native IDs in the active cache before authoring.'});
 async function call(name,input){try{const args=contract.parseCall(name,input);
  if(name==='quest_guide')return result(guide(args.topic));
  if(name==='quest_search'){
   let rows;
   if(args.kind==='project')rows=store.list();
   else if(args.kind==='animation')rows=await animations();
   else if(args.kind==='location')rows=await locations();
   else if(args.kind==='quest')rows=(await catalog()).quests??[];
   else if(args.kind==='music')rows=(await music()).rows??[];
   let page;
   if(rows){
    const query=args.query.trim().toLowerCase();
    const hits=rows.filter(row=>`${row.name??''} ${row.id??row.key??''}`.toLowerCase().includes(query));
    page={rows:hits.slice(args.offset,args.offset+args.limit),total:hits.length};
   }else{
    page=args.kind==='seq'
     ?cache.movementChoices(args.query,args.offset,{actor:args.actorKind,npcId:args.npcId})
     :cache.search(args.kind,args.query,args.offset,{unique:true});
   }
   const matches=page.rows.slice(0,args.limit),next=args.offset+matches.length;
   return result({...page,rows:matches,nextOffset:matches.length&&next<page.total?next:null});
  }
  if(name==='quest_reference'){
   if(args.kind==='world'){if(!args.location)throw new Error('Choose a discovered location first.');return result(cache.questWorld(args.location));}
   if(args.kind==='player')return result({mesh:cache.animationEditorMesh({actorKind:'player',gender:args.gender,equipment:[]})});
   if(!args.asset)throw new Error('Choose an asset from quest_search.');
   if(args.kind==='portrait')return result(cache.questPortrait(native('npc',args.asset).id,args.expression));
   const asset=native(args.kind,args.asset);
   return result(cache.questAsset(args.kind,asset.id));
  }
  if(name==='quest_create'){const p=newQuest(`quest-${randomUUID().slice(0,8)}`);p.name=args.name;p.description=args.description;initializeQuestWorkflow(p,{fresh:true});const plan=await apply(p,args.operations),s=store.save(plan.project,null);return result({...summary(s),aliases:plan.aliases,applied:plan.applied});}
  if(name==='quest_import'){const p=validateQuest(args.project);p.id=`quest-${randomUUID().slice(0,8)}`;if(args.name)p.name=args.name;return result(summary(store.save(p,null)));}
  if(name==='quest_playtest')return result(await runPlaytest(args));
  const s=saved(args.projectId,args.revision),p=s.project;
  if(name==='quest_inspect'){
   if(args.view==='history')return result({projectId:p.id,revision:s.revision,history:store.history(p.id)});
   if(args.view==='publication')return result({projectId:p.id,revision:s.revision,publication:store.publication(p.id)});
   const view=args.version&&args.version!==s.revision?store.historical(p.id,args.version):s;
   const project=view.project,identity={projectId:p.id,revision:view.revision};
   if(args.view==='project')return result({...identity,project});
   if(args.view==='requirements')return result({...identity,requirements:project.requirements,denial:project.startRules});
   if(args.view==='flow')return result({...summary(view),edges:flowEdges(project)});
   if(args.view==='validation')return result(validate(view));
   if(['stages','entities','dialogues','cutscenes','events','flags','areas','items','journal'].includes(args.view)){
    const rows=project[args.view];
    if(!args.target)return result({...identity,rows});
    const row=args.view==='dialogues'?conversation(project,args.target,{}):args.view==='cutscenes'?scene(project,args.target,{}):choose(rows,args.target,args.view);
    return result({...identity,rows:[row],references:referencesTo(project,row.id)});
   }
   return result(summary(view));
  }
  if(name==='quest_edit'){const plan=await apply(structuredClone(p),args.operations),updated=args.dryRun?{project:plan.project,revision:s.revision}:store.save(plan.project,s.revision);return result({...summary(updated),aliases:plan.aliases,applied:plan.applied,dryRun:args.dryRun});}
  if(name==='quest_restore'){if(args.copyName){const copy=structuredClone(p);copy.id=`quest-${randomUUID().slice(0,8)}`;copy.name=args.copyName;return result(summary(store.save(copy,null)));}if(!args.version)throw new Error('Choose a returned history version or copyName.');return result(summary(store.save(store.historical(p.id,args.version).project,s.revision)));}
  if(name==='quest_validate')return result(validate(s));
  if(name==='quest_preview'){
   if(args.view==='scene'&&!args.scene)throw new Error('Choose a cutscene by ID or name.');
   const sceneRow=args.view==='scene'?scene(p,args.scene,{}):null;
   const preview=questPreview(p,{scene:sceneRow,ticks:args.ticks,cache,offset:args.offset});
   const meta={...artifact(s,preview.png,'png'),...preview.metadata,...(sceneRow?{attachments:referencesTo(p,sceneRow.id)}:{edges:flowEdges(p)})};
   return {structuredContent:{...meta,flow:summary(s)},content:[{type:'text',text:JSON.stringify(meta)},{type:'image',mimeType:'image/png',data:preview.png.toString('base64')}]};
  }
  if(name==='quest_export'){const compiled=args.format==='plugin'?compile(p):null,bytes=compiled?pluginZip(compiled):Buffer.from(JSON.stringify(p,null,2));return result({...artifact(s,bytes,compiled?'zip':'json'),...(compiled?{manifest:compiled.manifest,summary:compiled.summary}:{})});}
  if(name==='quest_publish')return result(publish(p.id,s.revision,args.reviewedWarnings));
  throw new Error('Unknown quest operation.');
 }catch(error){return contract.errorResult(error);}}
 return {call,artifactFile,readArtifact:({projectId,filename})=>{const file=artifactFile(projectId,filename),mimeType=file.endsWith('.zip')?'application/zip':file.endsWith('.png')?'image/png':'application/json';return {mimeType,blob:fs.readFileSync(file).toString('base64')};}};
}
