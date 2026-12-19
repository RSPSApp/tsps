import {createSceneDialoguePreview} from '/quest-scene-dialogue.mjs';
import {newCutscene,newCue,newDialogue,CUE_TYPES} from '/shared/quest.mjs';
import {newAction,referencesTo} from '/shared/quest-authoring.mjs';
import {addQuestStep,objectiveSceneLocation} from '/shared/quest-builder.mjs';
import {createSceneTimeline} from '/quest-cutscene-timeline.mjs';
import {CUE_NAMES as cueNames,cueTrack,cueDuration,canTrimCue,editCueTiming,seconds,SCENE_TICK_SECONDS} from '/shared/quest-timeline.mjs';
export function createCutsceneEditor(ctx){
 const {el,button,field,check,section,change,state,api,workbench,navigate,openDialog,uid,selectRef,pickAsset,editObjective,assetField,pickSavedAnimation,rowHeader,manageEntity}=ctx;
 const close=()=>document.getElementById('quest-dialog').close();
 let clock,playerControl,clearPreview;const ui={sceneId:null,clip:null,castOpen:false,actor:'player',action:'camera',timeline:{zoom:1,left:0}};
 let dialogueReturn,returnTick;let director,timeline;const current=()=>state.project.cutscenes.find(s=>s.id===state.selected);
 function select(c){stop();ui.clip=c;if(c.type==='camera')workbench.ui.sceneControl='scene-camera';state.tick=c.tick;director?.update(state.tick);timeline?.update(state.tick);ctx.renderReference();}
 function syncScene(s){
  if(ui.sceneId!==s.id){Object.assign(ui,{sceneId:s.id,clip:s.cues[0]??null,castOpen:false,actor:'player',action:'camera',timeline:{zoom:1,left:0}});}
  if(!s.cues.includes(ui.clip))ui.clip=null;
  if(!s.actors.some(a=>a.id===ui.actor))ui.actor='player';
 }
 function enterConversation(scene,cue,id){
  dialogueReturn={sceneId:scene.id,dialogueId:id,clip:cue,tick:state.tick};
  navigate('dialogues',id);
 }
 function offerSceneReturn(parent,id){
  if(dialogueReturn?.dialogueId!==id)return;
  parent.append(button('Back to cutscene',()=>{
   const {sceneId,clip,tick}=dialogueReturn;
   ui.clip=clip;returnTick=tick;navigate('cutscenes',sceneId);
  },{class:'quest-back-flow'}));
 }
 function addTrackClip(track,actor,tick){
  stop();
  const s=current(),name=actor==='player'?'Player':s.actors.find(a=>a.id===actor)?.name;
  const body=openDialog(`Add ${track.name.toLowerCase()} clip`);
  body.append(el('p',{class:'quest-caption',text:`${name??'Player'} · ${seconds(tick)}`}));
  const actions=el('div',{class:'scene-track-actions'});
  for(const type of CUE_TYPES.filter(type=>cueTrack({type})===track.id)){
   actions.append(button(type==='dialogue'?'Conversation':cueNames[type],()=>{addCue(type,actor,tick);close();}));
  }
  body.append(actions);
 }
 function addCue(type,actor='player',tick=state.tick){if(type==='death'&&actor==='player'){actor=current().actors[0]?.id;if(!actor)throw new Error('Add a temporary actor for the death scene.');}if(type==='attack'&&!current().actors.length)throw new Error('Add another actor to stage an attack.');stop();let c;change(()=>{const s=current(),a=s.actors.find(a=>a.id===actor)??s.location;c={...newCue(type),actor,x:a.x,y:a.y,z:a.z,lookX:s.location.x,lookY:s.location.y,tick:Math.min(5999,Math.round(tick))};if(['camera','animation','say','caption'].includes(type))c.duration=['say','caption'].includes(type)?5:4;if(['wait','fade'].includes(type))c.ticks=2;if(type==='camera')workbench.presetCamera(c,s,actor,'wide');if(type==='animation')c.animationChosen=false;if(type==='equip')Object.assign(c,{itemId:0,equipmentSlot:3});if(type==='attack')Object.assign(c,{targetActor:s.actors.find(a=>a.id!==actor)?.id??'player',damage:1,hitDelay:1,kill:false});s.timing='tracks';s.duration=Math.max(s.duration,Math.min(6000,c.tick+cueDuration(s,c)));s.cues.push(c);ui.clip=c;ui.actor=actor;ui.action=type;});}

 function stop(){clearInterval(clock);state.playing=false;clearPreview?.();clearPreview=null;if(playerControl)playerControl.textContent='Play timing';}
 function createAttached(target,label,location=state.project.start){let scene;change(()=>{scene=newCutscene(uid('scene',state.project.cutscenes));scene.name=label.slice(0,100);scene.location={...location};state.project.cutscenes.push(scene);target(scene.id);});navigate('cutscenes',scene.id);}
 function objectiveControl(parent,o){const row=el('div',{class:'actions'});selectRef(row,'Then play cutscene',o,'cutsceneId',state.project.cutscenes);row.append(button(o.cutsceneId?'Edit cutscene':'Add cutscene',()=>o.cutsceneId?navigate('cutscenes',o.cutsceneId):createAttached(id=>o.cutsceneId=id,`After ${o.label}`,objectiveSceneLocation(state.project,o))));parent.append(row);}
 function dialogueControl(parent,owner,label){const actions=owner.actions??=[],scene=actions.find(a=>a.type==='cutscene');parent.append(button(scene?'Edit attached cutscene':'Add cutscene',()=>scene?navigate('cutscenes',scene.cutsceneId):createAttached(id=>{owner.actions??=[];owner.actions.push({...newAction('cutscene'),cutsceneId:id});},label)));}
 function sceneTriggers(project,scene){
  const hasScene=actions=>actions?.some(a=>a.cutsceneId===scene.id||hasScene(a.actions));
  return referencesTo(project,scene.id).filter(use=>use.section!=='events'||!project.stages.some(st=>st.story?.eventId===use.id)).flatMap(use=>{
   const step=project.stages.find(st=>st.id===use.id);
   if(step?.story?.cutsceneId===scene.id){
    const next=step.next==='complete'?'Complete quest':project.stages.find(st=>st.id===step.next)?.name;
    return [{label:`Quest step: ${step.name}`,open:()=>navigate(use.section,use.id),next}];
   }
   if(step){
    const objectives=step.objectives.filter(o=>o.cutsceneId===scene.id||hasScene(o.actions));
    return objectives.map(o=>({label:`Objective: ${o.label}`,summary:`After ${o.label}`,open:()=>step.story?.kind==='objectives'?editObjective(step,o):navigate('stages',step.id,{kind:'objective',id:o.id})}));
   }
   const dialogue=project.dialogues.find(d=>d.id===use.id);
   if(dialogue)return dialogue.nodes.flatMap(n=>[
    ...(hasScene(n.actions)?[{label:`Line: ${n.text.slice(0,65)||dialogue.name}`,open:()=>navigate('dialogues',dialogue.id,{kind:'node',id:n.id})}]:[]),
    ...n.choices.filter(c=>hasScene(c.actions)).map(c=>({label:`Response: ${c.text}`,open:()=>navigate('dialogues',dialogue.id,{kind:'choice',id:c.id})}))
   ]);
   return [{label:`Event: ${use.name}`,open:()=>navigate(use.section,use.id)}];
  });
 }
 function attachmentPanel(parent,s,uses){
  const p=state.project,panel=section(parent,'Plays after');
  for(const use of uses){
   panel.append(el('div',{class:'scene-trigger-row'},el('span',{text:use.label}),button('Edit trigger',use.open,{'aria-label':`Edit trigger: ${use.label}`})));
   if(use.next)panel.append(el('p',{class:'quest-caption',text:`Next step: ${use.next}`}));
  }
  panel.append(button(uses.length?'Add another trigger':'Choose trigger',()=>{const body=openDialog('When should this scene play?'),options=el('select',{'aria-label':'Scene trigger'});options.append(el('option',{value:'',text:'Choose…'}));
   for(const st of p.stages){if(st.story?.cutsceneId!==s.id&&st.story?.kind!=='branch')options.append(el('option',{value:`step:${st.id}`,text:`After step: ${st.name}`}));for(const o of st.objectives)options.append(el('option',{value:`objective:${o.id}`,text:`After objective: ${o.label}`}));}
   for(const d of p.dialogues)for(const n of d.nodes){options.append(el('option',{value:`line:${d.id}:${n.id}`,text:`After line: ${n.text.slice(0,65)||d.name}`}));for(const c of n.choices)options.append(el('option',{value:`response:${d.id}:${c.id}`,text:`After response: ${c.text}`}));}
   body.append(el('label',{},'Scene trigger',options),button('Attach scene',()=>{if(!options.value)throw new Error('Choose what starts this scene.');const [type,id,part]=options.value.split(':');change(()=>{if(type==='objective')p.stages.flatMap(st=>st.objectives).find(o=>o.id===id).cutsceneId=s.id;else if(type==='step'){const st=addQuestStep(p,{type:'cutscene',name:s.name,source:{stageId:id}}),generated=st.story.cutsceneId;p.cutscenes=p.cutscenes.filter(c=>c.id!==generated);st.story.cutsceneId=s.id;p.events.find(e=>e.id===st.story.eventId).actions[0].cutsceneId=s.id;}else{const d=p.dialogues.find(d=>d.id===id),owner=type==='line'?d.nodes.find(n=>n.id===part):d.nodes.flatMap(n=>n.choices).find(c=>c.id===part);owner.actions.push({...newAction('cutscene'),cutsceneId:s.id});}});close();},{class:'primary'}));}));
 }

 function render(parent){stop();const p=state.project,s=current();if(!s){parent.append(el('h1',{text:'Cutscenes'}),el('p',{text:'Add a cutscene from the quest flow or an objective.'}));return;}document.body.classList.add('quest-cutscene-mode');syncScene(s);if(returnTick!==undefined){state.tick=returnTick;returnTick=undefined;}
  parent.append(el('div',{class:'quest-scene-heading'},el('h1',{text:s.name}),button('Test this cutscene',()=>workbench.testScene(s),{class:'primary'})));
  const triggers=sceneTriggers(p,s),triggerLabel=triggers.length===1?triggers[0].summary??triggers[0].label:triggers.length?`Quest triggers (${triggers.length})`:'Choose when the scene plays';
  const attachment=el('details',{class:'scene-attachment'},el('summary',{text:triggerLabel}));attachmentPanel(attachment,s,triggers);parent.append(attachment);
  const studio=el('div',{class:'quest-scene-studio'}),drawing=el('div',{class:'scene-director'});parent.append(studio);studio.append(drawing);director=workbench.director(drawing,s,{onSelectActor:id=>{ui.actor=id;const input=document.querySelector('[aria-label="New cue actor"]');if(input)input.value=id;director?.update(state.tick);},onSelectCue:c=>{if(c)select(c);},onAddCue:c=>{ui.clip=c;ctx.renderReference();}});
  const scrub=el('input',{id:'quest-scene-scrub',type:'range',min:0,max:s.duration,step:1,value:state.tick,'aria-label':'Cutscene playhead'}),time=el('output');
  const update=()=>{state.tick=Math.max(0,Math.min(s.duration,state.tick));director.update(state.tick);timeline?.update(state.tick);scrub.value=state.tick;scrub.setAttribute('aria-valuetext',seconds(state.tick));time.value=`${seconds(state.tick)} / ${seconds(s.duration)}`;};const seek=t=>{stop();state.tick=Math.max(0,Math.min(s.duration,t));update();};
  const preview=createSceneDialoguePreview({el,button,scene:s,project:p,host:drawing.querySelector('.quest-world-stage'),portrait:workbench.portrait,status:ctx.status});
  playerControl=button('Play timing',()=>{
   if(state.playing){stop();return;}if(state.tick>=s.duration)state.tick=0;
   preview.reset(state.tick);clearPreview=()=>preview.reset();state.playing=true;playerControl.textContent='Pause';let last=performance.now();
   const frame=()=>{if(!drawing.isConnected){stop();return;}const now=performance.now(),delta=Math.min(.25,(now-last)/600);last=now;if(!preview.paused)state.tick=preview.advance(Math.min(s.duration,state.tick+delta));update();if(state.tick===s.duration&&!preview.waiting)stop();};
   frame();clock=setInterval(frame,40);
  });scrub.oninput=()=>seek(Number(scrub.value));
  studio.append(el('div',{class:'quest-scrubber'},button('↤',()=>seek(0),{'aria-label':'Go to scene start'}),button('‹',()=>seek(Math.floor(state.tick)-1),{'aria-label':'Back 0.6 seconds'}),playerControl,button('›',()=>seek(Math.floor(state.tick)+1),{'aria-label':'Forward 0.6 seconds'}),scrub,time));
  const actor=el('select',{'aria-label':'New cue actor'},...[{id:'player',name:'Player'},...s.actors].map(a=>el('option',{value:a.id,text:a.name}))),kind=el('select',{'aria-label':'New cue type'},...CUE_TYPES.map(v=>el('option',{value:v,text:cueNames[v]})));
  actor.value=ui.actor;kind.value=ui.action;kind.onchange=()=>ui.action=kind.value;
  actor.onchange=()=>{ui.actor=actor.value;workbench.ui.sceneActor=actor.value;workbench.ui.sceneControl=`entity-${actor.value}`;director.update(state.tick);};
  studio.append(el('div',{class:'scene-add-clips'},el('label',{},'Actor',actor),el('label',{},'Action',kind),button('Add cue',()=>addCue(kind.value,actor.value),{class:'primary'}),button('Duplicate clip',()=>{if(!ui.clip)return;change(()=>{const c=structuredClone(ui.clip);c.tick=Math.min(5999,c.tick+cueDuration(s,ui.clip));s.duration=Math.max(s.duration,c.tick+cueDuration(s,c));s.cues.push(c);ui.clip=c;});},{disabled:!ui.clip,'data-duplicate-clip':''}),button('Add actor',addActor),button('Edit cast',()=>{cast.open=true;cast.scrollIntoView({block:'nearest'});cast.querySelector('summary').focus({preventScroll:true});}),button('Scene settings',()=>{ui.clip=null;timeline.refresh();ctx.renderReference();})));
  timeline=createSceneTimeline({el,button,change,state,status:ctx.status,select,selected:()=>ui.clip,seek,ui:ui.timeline,addTrack:track=>addTrackClip(track,actor.value,state.tick)});timeline.render(studio,s,p);update();
  parent.append(el('p',{class:'quest-caption scene-timing-note',text:'Play timing to click through conversations. The timeline holds until the final response. Scrub freely, then test in game for final timing and quest effects.'}));
  const cast=el('details',{class:'scene-cast',open:ui.castOpen},el('summary',{text:`Cast (${s.actors.length+1})`}));cast.ontoggle=()=>ui.castOpen=cast.open;parent.append(cast);cast.append(el('p',{class:'quest-caption',text:'Drag an actor in Freecam to set its starting position. Move the playhead first to record a walk.'}));
  for(const a of s.actors){const card=el('article',{class:'quest-block'});rowHeader(card,a.name,s.actors,a);field(card,'Actor name',a,'name');const gender={value:a.gender??'male'};field(card,'Worn equipment models',gender,'value',{values:[['male','Male'],['female','Female']],after:()=>a.gender=gender.value});card.append(button('Place actor',()=>workbench.pickLocation(a,{scene:s,actor:true})));field(card,'Initial facing',a,'rotation',{values:[[0,'South'],[1,'West'],[2,'North'],[3,'East']]});card.append(button('Change equipment',()=>{const input=document.querySelector('[aria-label="New cue actor"]');input.value=a.id;addCue('equip',a.id);}));const more=el('details',{},el('summary',{text:'Appearance and coordinates'}));assetField(more,'Actor NPC ID',a,'npcId','npc');for(const k of ['x','y','z'])field(more,`Actor ${k.toUpperCase()}`,a,k,{min:0,max:k==='z'?3:16383});card.append(more);cast.append(card);}
  ctx.renderReference();
 }
 function addActor(){const s=current(),p=state.project,body=openDialog('Add a scene actor'),add=(name,npcId,entityId)=>{close();ui.castOpen=true;change(()=>s.actors.push({id:uid('actor',s.actors),name,npcId,entityId,rotation:0,...s.location}));};body.append(el('p',{text:'Choose a quest character or another native appearance. You can name and equip this temporary actor.'}));for(const e of p.entities.filter(e=>e.kind==='npc'))body.append(button(e.name,()=>add(e.name,e.assetId,e.id)));body.append(button('Choose another NPC',()=>pickAsset('npc',a=>add(a.name,a.id,''),{commit:false})));}
 function timeInput(parent,label,{ticks,min=0,max=6000,apply}){
  const toSeconds=value=>Number((value*SCENE_TICK_SECONDS).toFixed(1));
  const input=el('input',{type:'number',step:SCENE_TICK_SECONDS,min:toSeconds(min),max:toSeconds(max),value:toSeconds(ticks),'aria-label':label});
  input.onchange=()=>{
   const value=input.valueAsNumber;
   if(!Number.isFinite(value)){input.value=toSeconds(ticks);return;}
   const next=Math.min(max,Math.max(min,Math.round(value/SCENE_TICK_SECONDS)));
   input.value=toSeconds(next);
   if(next!==ticks)change(()=>apply(next));
  };
  parent.append(el('label',{},label,input));
 }
 function renderInspector(parent){const p=state.project,s=current();parent.replaceChildren();if(!s)return;syncScene(s);const c=ui.clip;const duplicate=document.querySelector('[data-duplicate-clip]');if(duplicate)duplicate.disabled=!c;
  if(!c){parent.append(el('h2',{text:'Scene settings'}));field(parent,'Cutscene name',s,'name',{maxLength:100,after:()=>{for(const st of p.stages)if(st.story?.cutsceneId===s.id)st.name=s.name;}});const occupied=Math.max(1,...s.cues.map(c=>c.tick+(c.duration??1)));timeInput(parent,'Scene length (seconds)',{ticks:s.duration,min:Math.min(6000,occupied),apply:duration=>s.duration=duration});check(parent,'Return the player to their starting tile when the scene ends',s,'restorePosition');manageEntity(parent,p.cutscenes,s,'cutscene');return;}
  const card=el('article',{class:'scene-clip-inspector'});parent.append(el('h2',{text:cueNames[c.type]}),card);const name={value:c.name??''};field(card,'Clip name',name,'value',{maxLength:100,after:()=>c.name=name.value});timeInput(card,'Starts at (seconds)',{ticks:c.tick,max:6000-(c.duration??1),apply:tick=>editCueTiming(s,c,{tick})});if(canTrimCue(c))timeInput(card,'Clip length (seconds)',{ticks:cueDuration(s,c),min:1,max:6000-c.tick,apply:duration=>editCueTiming(s,c,{duration})});
   field(card,'Cue type',c,'type',{values:CUE_TYPES.map(v=>[v,cueNames[v]])});if(['say','caption','animation','graphic','move','face','teleport','equip','attack','death'].includes(c.type))field(card,'Actor',c,'actor',{values:[['player','Player'],...s.actors.map(a=>[a.id,a.name])]});
   if(c.type==='caption'){field(card,'Timed chatbox text',c,'text',{multiline:true,maxLength:1000});const speaker={value:c.speaker??'actor'};field(card,'Timed chatbox speaker',speaker,'value',{values:[['actor','Selected actor'],['narrator','Narrator']],after:()=>c.speaker=speaker.value});field(card,'Expression',c,'expression',{values:['neutral','happy','sad','angry','thinking']});card.append(el('p',{class:'quest-caption',text:'Runs for the clip length with Continue hidden. Use Conversation when the player should click through each line.'}));}if(c.type==='say')field(card,'Overhead speech',c,'text',{multiline:true,maxLength:1000});if(c.type==='dialogue'){selectRef(card,'Conversation',c,'dialogueId',p.dialogues);if(c.dialogueId)card.append(button('Edit conversation',()=>enterConversation(s,c,c.dialogueId)));card.append(button('New conversation',()=>{let d;change(()=>{d=newDialogue(uid('dialogue',p.dialogues));d.name=`${s.name}: conversation`;const actor=s.actors.find(a=>a.id===c.actor);Object.assign(d.nodes[0],{speaker:c.actor==='player'?'player':'npc',npcId:actor?.npcId??0,entityId:actor?.entityId??'',speakerName:actor?.name??''});p.dialogues.push(d);c.dialogueId=d.id;});enterConversation(s,c,d.id);}));const input=el('input',{type:'checkbox',checked:c.pauseScene!==false});input.onchange=()=>change(()=>c.pauseScene=input.checked);card.append(el('label',{class:'check'},input,'Pause timeline until the player continues'));card.append(el('p',{class:'quest-caption',text:'Each line and response waits for input. Pausing holds future scene actions at this point; native idles and the current camera glide can settle.'}));}
   if(c.type==='fade')field(card,'Fade direction',c,'text',{values:[['out','Fade out to black'],['in','Fade in from black']]});
   if(c.type==='animation'){const a=s.actors.find(a=>a.id===c.actor);card.append(button('Choose native animation',()=>pickAsset('seq',async asset=>{const clip=await api('quest-native-animation',{actor:{actorKind:c.actor==='player'?'player':'npc',npcId:a?.npcId},sequenceId:asset.id});if(!state.project.cutscenes.includes(s))return;change(()=>{c.animationId=asset.id;c.animationChosen=true;c.animationProjectId='';c.animationIdName=asset.name;const nativeTicks=Math.max(1,Math.ceil(clip.frames.reduce((n,f)=>n+f.duration,0)/600));c.duration=Math.min(nativeTicks,s.duration-c.tick);});},{commit:false,actor:{actorKind:c.actor==='player'?'player':'npc',npcId:a?.npcId}})),button('Choose saved animation',()=>pickSavedAnimation(c,s)));if(c.animationProjectId)card.append(el('p',{text:`Saved animation: ${c.animationProjectId}`}),button('Use numeric animation only',()=>change(()=>c.animationProjectId='')));const more=el('details',{},el('summary',{text:'Animation ID'}));field(more,'Animation ID',c,'animationId',{min:0,max:65534});card.append(more);}
   if(c.type==='graphic')assetField(card,'Graphic ID',c,'graphicId','effect');if(c.type==='sound')assetField(card,'Sound ID',c,'soundId','sound');if(c.type==='music')workbench.catalogField(card,'Music track',c,'musicId','quest-music');
   if(['move','face','teleport','camera'].includes(c.type))card.append(button(c.type==='camera'?'Place camera on map':'Choose destination on map',()=>workbench.pickLocation(c,{scene:s})));
   if(c.type==='camera'){const presets=el('div',{class:'actions'});for(const [id,label]of [['wide','Wide shot'],['close','Close-up'],['shoulder','Over shoulder']])presets.append(button(label,()=>change(()=>workbench.presetCamera(c,s,c.lookActor||'player',id))));card.append(presets);field(card,'Look at actor',c,'lookActor',{values:[['','Fixed look target'],['player','Player'],...s.actors.map(a=>[a.id,a.name])]});field(card,'Camera motion',c,'motion',{values:[['cut','Hold shot'],['linear','Straight move'],['ease','Smooth move'],['arc','Arcing move']]});card.append(button('Use freecam as end position',()=>{if(workbench.ui.shotView)throw new Error('Switch to Freecam, frame the ending, then capture it.');const end={...newCue('camera')};workbench.captureCamera(end,{commit:false});change(()=>{c.cameraEnd={x:end.x,y:end.y,height:end.height,lookX:end.lookX,lookY:end.lookY,lookHeight:end.lookHeight};c.motion=c.motion&&c.motion!=='cut'?c.motion:'ease';c.duration??=4;s.duration=Math.max(s.duration,c.tick+c.duration);});}),el('p',{class:'quest-caption',text:c.cameraEnd?'Drag the start, end or curve handles in freecam. The coloured arrows constrain movement to X, Y or height.':'Frame a start and end in freecam. Capture each position, then scrub to preview the move.'}));if(c.motion==='arc'){const arc={height:c.arcHeight??200};field(card,'Camera arc height',arc,'height',{min:0,max:3000,after:()=>{c.arcHeight=arc.height;delete c.cameraControl;}});}}
   if(c.type==='camera'){card.append(button('Use freecam as start position',()=>workbench.captureCamera(c)),el('p',{class:'quest-caption',text:'Blue markers show the camera position and its look target. Check the final shot in game.'}));for(const [key,label,max]of [['height','Camera height',10000],['lookX','Look at X',16383],['lookY','Look at Y',16383],['lookHeight','Look at height',10000],['speed','Camera movement speed',255]])field(card,label,c,key,{min:key==='speed'?1:0,max});}
   if(['animation','fade'].includes(c.type)||c.type==='move'&&c.actor!=='player')check(card,'Wait for this cue before continuing',c,'wait');if(c.type==='move'&&c.actor==='player')card.append(el('p',{class:'quest-caption',text:'Playback waits until the player reaches the destination.'}));

   if(c.type==='equip'){card.append(button(c.itemName?`${c.itemName} · Change equipment`:'Choose equipment',()=>pickAsset('item',async a=>{const data=await workbench.source('item',a.id);if(!(data.fields.wearPos>=0))throw new Error('Choose a wearable item.');change(()=>{c.itemId=a.id;c.itemName=a.name;c.equipmentSlot=data.fields.wearPos;});},{commit:false})));field(card,'Equipment slot',c,'equipmentSlot',{values:[[0,'Head'],[1,'Cape'],[2,'Neck'],[3,'Weapon'],[4,'Body'],[5,'Shield'],[7,'Legs'],[9,'Hands'],[10,'Feet']]});check(card,'Remove this slot instead',c,'unequip');card.append(el('p',{class:'quest-caption',text:'Changes the scene appearance. Player equipment is restored afterward. Native NPC outfits may need an existing prop hidden below.'}));const hidden={value:(c.hideModels??[]).join(', ')};const details=el('details',{},el('summary',{text:'Replace an existing NPC prop'}));field(details,'Original model IDs to hide',hidden,'value',{after:()=>c.hideModels=hidden.value.split(',').map(v=>Number(v.trim())).filter((v,i)=>hidden.value.trim()&&Number.isInteger(v)&&v>=0)});card.append(details);}
   if(c.type==='attack'){field(card,'Target actor',c,'targetActor',{values:[['player','Player'],...s.actors.filter(a=>a.id!==c.actor).map(a=>[a.id,a.name])]});field(card,'Hitsplat damage',c,'damage',{min:0,max:10000});timeInput(card,'Hit delay (seconds)',{ticks:c.hitDelay??1,max:100,apply:hitDelay=>{c.hitDelay=hitDelay;s.duration=Math.max(s.duration,Math.min(6000,c.tick+cueDuration(s,c)));}});check(card,'Target dies after this hit',c,'kill');card.append(button('Choose attack animation',()=>pickAsset('seq',a=>{c.animationId=a.id;c.animationIdName=a.name;},{actor:{actorKind:c.actor==='player'?'player':'npc',npcId:s.actors.find(a=>a.id===c.actor)?.npcId}})));card.append(el('p',{class:'quest-caption',text:'A staged attack with native hitsplats. It grants no combat XP or loot. The player stays protected.'}));}
   if(c.type==='death')card.append(el('p',{class:'quest-caption',text:'Plays the native death animation and removes the temporary actor. The player cannot be killed by a scene action.'}));
   card.append(button('Remove action',()=>change(()=>{s.cues.splice(s.cues.indexOf(c),1);ui.clip=null;}),{class:'danger'}),button('Scene settings',()=>{ui.clip=null;renderInspector(parent);}));
 }
 return {render,renderInspector,offerSceneReturn,onNavigate:(section,id)=>{if(section!=='dialogues'||dialogueReturn?.dialogueId!==id)dialogueReturn=null;},onProject:()=>{ui.sceneId=null;dialogueReturn=null;returnTick=undefined;},refresh:()=>{timeline?.refresh();director?.update(state.tick);},stop,objectiveControl,dialogueControl,selectIndex:index=>{const c=current()?.cues[index];if(c)select(c);}};
}
