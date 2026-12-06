import {createAgentWorkspace} from '/animation-agent-workspace.mjs';
import {thumbnail} from '/viewport.mjs';
import {validateAnimationProject,animationDuration,sampleAnimation,defaultTransform,TRANSFORM_NAMES} from '/shared/animation-project.mjs';
import {rigFingerprint,evaluateClassicPose,mirrorPose} from '/shared/animation-rig.mjs';
import {insertKey,applyPose,retimeAnimation,applyMotionPreset,animationIssues} from '/shared/animation-authoring.mjs';
import {createAnimationStage} from '/animation-stage.mjs';
import {createAnimationTimeline} from '/animation-timeline.mjs';
import {createNativeTextureEditor} from '/animation-textures.mjs';
const $=id=>document.getElementById(id),draftKey='ghostscape-animation-editor-v1',settingsKey='ghostscape-animation-studio-settings';
const state={project:null,revision:null,dirty:false,key:0,keys:new Set([0]),channel:0,cursor:0,joints:new Set(),rig:null,tool:'ik',working:null,history:[],future:[],playing:false,npcId:-1,offset:0,clipboard:null,info:null};
let settings={},busy=false,projectGeneration=0,saveRequest,rigRequest,loadedRigKey,sourceToken=0,startTime=0,startCursor=0,clipCache=new Map(),thumbnailViews=[],lastNative=null,markerLast=-1,sound=null;
try{settings=JSON.parse(localStorage.getItem(settingsKey)??'{}');}catch{}
settings.favourites??=[];settings.recent??=[];settings.labels??={};
function element(tag,attrs={},...children){const e=document.createElement(tag);for(const [key,value]of Object.entries(attrs)){if(key.startsWith('on'))e.addEventListener(key.slice(2).toLowerCase(),value);else if(key in e)e[key]=value;else e.setAttribute(key,value);}e.append(...children.filter(c=>c!==null&&c!==undefined));return e;}
function status(message,error=false){$('status').textContent=message;$('status').dataset.error=error;}
const safe=fn=>async(...args)=>{try{return await fn(...args);}catch(error){status(error.message,true);}};
const button=(text,fn,attrs={})=>element('button',{type:'button',textContent:text,onClick:safe(fn),...attrs});
async function api(route,data){const response=await fetch('/api/'+route,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw new Error(result.error??'Request failed.');return result;}
function download(data,name,type='application/json'){const url=URL.createObjectURL(new Blob([data],{type})),a=element('a',{href:url,download:name});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
const snapshot=()=>JSON.stringify(state.project),selected=()=>state.rig?.joints.find(j=>state.joints.has(j.id)),keyTime=i=>state.project?.frames.slice(0,i).reduce((n,f)=>n+f.duration,0)??0;
function remember(){try{settings.views={};for(const id of ['skeleton','wire','rig','onion','trails','dummy','auto-key','mirror','lock-feet','both-hands'])settings.views[id]=$(id).checked;localStorage.setItem(settingsKey,JSON.stringify(settings));}catch{}}
function draft(){if(!state.project)return;try{const data={project:state.project,revision:state.revision,dirty:state.dirty,key:state.key,cursor:state.cursor,history:state.history.slice(-8),working:state.working};let text=JSON.stringify(data);while(text.length>4*1024*1024&&data.history.length){data.history.shift();text=JSON.stringify(data);}localStorage.setItem(draftKey,text);}catch{status('Browser storage is full. Save or download your project to keep the latest edits.',true);}}
function stop(){state.playing=false;stage.view.animation=null;$('play').textContent='Play';sound?.pause();}
function selectedChannels(){return state.rig?.joints.filter(j=>state.joints.has(j.id)).map(j=>j.channel)??[];}
function pushHistory(before){if(before===snapshot())return;state.history.push(before);if(state.history.length>50)state.history.shift();state.future=[];state.dirty=true;draft();}
function mutate(fn,{keepCursor=false}={}){if(!state.project)return false;stop();const before=snapshot(),key=state.key,cursor=state.cursor;try{fn();state.project=validateAnimationProject(state.project);state.key=Math.max(0,Math.min(state.key,state.project.frames.length-1));if(!keepCursor)state.cursor=keyTime(state.key);state.working=null;pushHistory(before);render();return true;}catch(error){state.project=JSON.parse(before);state.key=Math.min(key,state.project.frames.length-1);state.cursor=cursor;state.working=null;render();status(error.message,true);return false;}}
function beginPose(){stop();const before=snapshot();if($('auto-key').checked)state.key=insertKey(state.project,state.cursor,[]);state.keys=new Set([state.key]);state.working=sampleAnimation({...state.project,layers:[]},state.cursor);return before;}
function updatePose(values,{mirror=false,channels=null}={}){const changed=channels??values.flatMap((v,c)=>v.some((n,a)=>n!==state.working[c][a])?[c]:[]);if(mirror)values=mirrorPose(values,state.rig,state.project.channels,changed);if($('auto-key').checked){const frame=state.project.frames[state.key];if(frame.mask)frame.mask=[...new Set([...frame.mask,...values.flatMap((v,c)=>changed.includes(c)||v.some((n,a)=>n!==state.working[c][a])?[c]:[])])];frame.values=structuredClone(values);}state.working=values;stage.render();}
function endPose(before,cancel=false){if(cancel){state.project=JSON.parse(before);state.working=null;render();return;}try{if($('auto-key').checked){state.project=validateAnimationProject(state.project);pushHistory(before);state.working=null;}else status('Pose ready. Click Keep pose at playhead to record it.');render();draft();}catch(error){state.project=JSON.parse(before);state.working=null;render();status(error.message,true);}}
function editChannel(joint,mode){if(mode==='rotate'||mode==='ik')return joint.channel;const type=mode==='move'?1:3,labels=state.project.channels[joint.channel].labels;let closest=-1;state.project.channels.forEach((c,i)=>{if(c.type===type&&c.labels.length===labels.length&&c.labels.every(n=>labels.includes(n))&&(closest<0||Math.abs(i-joint.channel)<Math.abs(closest-joint.channel)))closest=i;});if(closest<0){status(`This joint has no native ${mode} operation. Add one in Native groups and pivots.`,true);return null;}return closest;}
state.editChannel=editChannel;
const stage=createAnimationStage({state,$,selected,selectJoint,beginPose,updatePose,endPose,status});
const textures=createNativeTextureEditor({state,$,api,element,button,mutate,status});
const timeline=createAnimationTimeline({state,$,element,button,mutate,seek,selectKey,status});
function selectJoint(id,add=false){if(!add)state.joints.clear();if(add&&state.joints.has(id))state.joints.delete(id);else state.joints.add(id);state.channel=selected()?.channel??0;render();}
function selectKey(index,add=false){stop();if(!add)state.keys.clear();state.keys.add(index);state.key=index;state.cursor=keyTime(index);state.working=null;render();showNative();}
function seek(time){if(!state.project)return;stop();state.cursor=Math.max(0,Math.min(animationDuration(state.project)-20,Math.round(time/20)*20));state.working=null;state.key=0;while(state.key<state.project.frames.length-1&&keyTime(state.key+1)<=state.cursor)state.key++;state.keys=new Set([state.key]);render();showNative();}
const rigKey=p=>JSON.stringify([p.actorKind,p.npcId,p.gender,p.equipment,rigFingerprint(p.channels),p.sourceSequenceId,p.nativeSource?.sequenceId]);
function refreshRig(fit=false){
    const project=state.project;
    if(!project)return;
    const key=rigKey(project);
    if(rigRequest?.key===key){rigRequest.fit||=fit;return rigRequest.promise;}
    if(loadedRigKey===key){if(fit)stage.view.fit();return;}
    const request={key,fit};
    rigRequest=request;
    loadedRigKey=null;
    lastNative=null;
    stage.setSource(null);
    request.promise=(async()=>{
        const data=await api('animation-rig',{project});
        const current=()=>rigRequest===request&&rigKey(state.project)===key;
        if(!current())return;
        state.rig=data.rig;
        loadedRigKey=key;
        const available=new Set(data.rig.joints.map(j=>j.id));
        state.joints=new Set([...state.joints].filter(id=>available.has(id)));
        if(!state.joints.size){
            const arm=data.rig.joints.find(j=>j.side==='Right'&&j.part==='Arm')??data.rig.joints[0];
            if(arm)state.joints.add(arm.id);
        }
        state.channel=selected()?.channel??state.channel;
        stage.load(data,request.fit);
        $('empty').hidden=true;
        render();
        if(project.nativeSource){
            const clip=await nativeClip(project.nativeSource.sequenceId,project);
            if(current()){lastNative=clip;showNative();}
        }else if(project.sourceSequenceId>=0){
            const clip=await nativeClip(project.sourceSequenceId,project).catch(()=>null);
            if(current()&&clip)stage.setSource(clip);
        }
    })().finally(()=>{if(rigRequest===request)rigRequest=null;});
    return request.promise;
}
function actor(){return {actorKind:$('actor-kind').value,gender:$('gender').value,npcId:state.npcId,equipment:state.project?.equipment??Array(14).fill(-1)};}
function renderActor(){$('gender').hidden=$('actor-kind').value!=='player';$('creature-controls').hidden=$('actor-kind').value!=='npc';$('npc-current').textContent=state.npcId<0?'Search for a creature.':`Creature selected`;}
function canReplace(){return !state.dirty||window.confirm('Save your current animation first? Cancel keeps this draft open. Continue replaces its browser draft.');}
async function adopt(saved){const generation=++projectGeneration;stop();state.project=validateAnimationProject(saved.project);state.revision=saved.revision;state.dirty=!!saved.dirty;state.key=Math.min(saved.key??0,state.project.frames.length-1);state.keys=new Set([state.key]);state.cursor=saved.cursor??keyTime(state.key);state.working=saved.working??null;state.history=saved.history??[];state.future=[];state.npcId=state.project.npcId;$('actor-kind').value=state.project.actorKind;$('gender').value=state.project.gender;state.rig=null;rigRequest=null;loadedRigKey=null;lastNative=null;renderActor();await refreshRig(true);if(generation!==projectGeneration)return;draft();if(!$('production-panel').hidden)void renderAssignments();await searchSources();if(generation!==projectGeneration)return;for(const marker of state.project.markers)if(marker.type==='graphic'&&marker.assetId>=0)api(`visual-effect?id=${marker.assetId}`).then(clip=>stage.setEffect(marker.assetId,clip)).catch(()=>{});loadTarget();}
async function newClip(selection=actor(),sequenceId=-1){if(busy||!canReplace())return;busy=true;status('Preparing the native rig…');try{await adopt(await api('animation-create',{...selection,sequenceId}));status('Grab a hand or foot to pose it. Auto-key keeps your edits at the playhead.');}finally{busy=false;}}
async function save(){
    if(!state.project)return;
    if(state.working&&!$('auto-key').checked)throw new Error('Keep the current unrecorded pose before saving, or scrub to discard it.');
    if(saveRequest)throw new Error('Wait for the current save to finish.');
    const generation=projectGeneration,sent=snapshot(),request=api('animation-save',{project:state.project,revision:state.revision});
    saveRequest=request;
    try {
        const result=await request;
        if(generation!==projectGeneration)throw new Error(`Saved ${result.project.name}. Reopen it to continue working on that animation.`);
        state.revision=result.revision;
        state.dirty=sent!==snapshot();
        draft();
        render();
        status(`Saved ${result.project.name}.`);
        return result;
    } finally{saveRequest=null;}
}
function tab(group,value){for(const b of document.querySelectorAll(`[data-${group}]`))b.setAttribute('aria-pressed',String(b.dataset[group]===value));const names=group==='left'?['scene','assets','poses']:['pose','layers','production'];for(const name of names)$(name==='scene'?'scene-panel':name==='assets'?'assets-panel':name==='poses'?'poses-panel':name+'-panel').hidden=name!==value;}
for(const b of document.querySelectorAll('[data-left]'))b.onclick=()=>tab('left',b.dataset.left);for(const b of document.querySelectorAll('[data-right]'))b.onclick=()=>{tab('right',b.dataset.right);if(b.dataset.right==='production'){renderAssignments();if(stage.mesh&&state.project&&!state.project.nativeSource)displayIssues(animationIssues(state.project,stage.mesh,state.rig));}};
for(const b of document.querySelectorAll('[data-tool]'))b.onclick=()=>{state.tool=b.dataset.tool;for(const node of document.querySelectorAll('[data-tool]'))node.setAttribute('aria-pressed',String(node===b));renderControls();stage.render();};
function render(){const p=state.project,key=p&&rigKey(p),editing=!!p&&!p.nativeSource,ready=!!p&&loadedRigKey===key;
    if(!ready)state.rig=null;
    for(const id of ['name','save','save-copy','download','export','play','previous-frame','next-frame','cursor','scrub','equipment-open','retarget','validate','priority','loop','history','test-game','create-actor','native-textures'])$(id).disabled=!p;
    for(const id of ['key-duration','easing','add-frame','duplicate-frame','delete-frame','reverse','retime','move-earlier','move-later','copy-pose','paste-pose','mirror-pose','reset-pose','reset-joint','save-pose','add-layer','apply-preset','add-channel','copy-keys','paste-keys','add-marker','focus-joint'])$(id).disabled=!editing;
    $('undo').disabled=!state.history.length;$('redo').disabled=!state.future.length;$('saved-state').textContent=p?(state.dirty?'Unsaved':'Saved'):'';if(!p)return;
    $('loop-start').value=p.loopRange?.start??0;$('loop-end').value=p.loopRange?.end??animationDuration(p);$('loop-start').disabled=!!p.nativeSource;$('loop-end').disabled=!!p.nativeSource;
    $('name').value=p.name;$('priority').value=p.priority;$('loop').checked=p.loop;$('key-duration').value=p.frames[state.key].duration;$('easing').value=p.frames[state.key].easings?.[selected()?.channel]??p.frames[state.key].easing;
    $('key-title').textContent=`Key ${state.key+1} · ${(keyTime(state.key)/1000).toFixed(2)}s`;$('identity').textContent=`Sequence ${p.sequenceId} · ${p.cache} · ${p.id}`;
    $('native-badge').textContent=p.nativeSource?'Preserved native skeletal curves':'Native rig evaluation';$('preview-label').textContent=p.nativeSource?'Weighted source preserved. Pose edits require skeletal encoding support.':state.working?'Unrecorded pose':`${state.playing?'Playing':'Pose'} · ${(state.cursor/1000).toFixed(2)}s`;
    $('create-actor').disabled=p.actorKind==='player'&&p.equipment[3]<0;$('create-actor').textContent=p.actorKind==='npc'?'Use set in a new NPC':'Use set on a new weapon';
    if(p.nativeSource){$('priority').disabled=true;$('loop').disabled=true;}
    renderHierarchy();renderControls();renderAdvanced();renderPoses();renderLayers();renderMarkers();textures.render();timeline.render();if(ready)stage.render();
    $('gear-workflow').href=`/?view=gear&template-item=${p.equipment[3]>=0?p.equipment[3]:p.equipment.find(id=>id>=0)??''}&job=visuals`;
    $('equipped-summary').textContent=p.equipment.filter(id=>id>=0).length?`${p.equipment.filter(id=>id>=0).length} equipped items. Poses keep native equipment bindings.`:'Default body. Add a weapon or armour to check the fit.';
    for(const select of $('assignments').querySelectorAll('select')){
        const value=p.assignments[select.dataset.slot];
        select.querySelector('[data-native-assignment]')?.remove();
        if(typeof value==='number')select.append(element('option',{value:String(value),textContent:`Native sequence ${value}`,'data-native-assignment':''}));
        select.value=value??'';
    }
    $('rig-note').textContent=p.nativeSource?'The original weighted curves play without conversion. Unsupported posing controls are disabled.':'Names and hierarchy are inferred. Ordered native pivots remain unchanged.';
    $('delete-frame').disabled=!editing||state.keys.size>=p.frames.length;$('paste-pose').disabled=!editing||!state.clipboard;
    if(!ready&&rigRequest?.key!==key)void refreshRig().catch(e=>status(e.message,true));
}
function renderHierarchy(){const joints=[...(state.rig?.joints??[])].sort((a,b)=>['Root','Torso','Head','Arm','Leg','Body'].indexOf(a.part)-['Root','Torso','Head','Arm','Leg','Body'].indexOf(b.part)||a.name.localeCompare(b.name)),filter=$('joint-filter').value.toLowerCase();$('joint-tree').replaceChildren(...joints.filter(j=>j.name.toLowerCase().includes(filter)).map(j=>button(j.name,e=>selectJoint(j.id,e.shiftKey),{role:'treeitem','aria-selected':state.joints.has(j.id),style:`padding-left:${j.parent?20:8}px`,title:'Drag the joint in the scene to pose it.'})));}
function renderControls(){const joint=selected();$('joint-name').textContent=joint?.name??(state.project?.nativeSource?'Native weighted motion':'Choose a joint');$('joint-help').textContent=joint?state.tool==='ik'?'Drag this joint’s endpoint in the scene. The native chain follows.':'Drag the coloured handles, or use the controls below.':'Select a joint on the character.';if(!joint){$('joint-controls').replaceChildren();return;}
    const c=editChannel(joint,state.tool);if(c===null){$('joint-controls').replaceChildren(element('p',{textContent:'This joint has no compatible native operation for that tool. Choose Rotate joint, or add an operation under Native groups and pivots.'}));return;}const values=(state.working??sampleAnimation({...state.project,layers:[]},state.cursor))[c],type=state.project.channels[c].type,multiplier=type===2?360/256:1,unit=type===2?'°':type===3?'%':'',factor=type===3?100/128:multiplier;
    $('joint-controls').replaceChildren(...['X','Y','Z'].map((axis,a)=>{const change=value=>{const before=beginPose(),pose=structuredClone(state.working);pose[c][a]=Math.round(Number(value)/factor);updatePose(pose,{mirror:$('mirror').checked,channels:[c]});endPose(before);};const number=element('input',{type:'number',step:1,value:Math.round(values[a]*factor),'aria-label':`${joint.name} ${axis}${unit}`,onChange:e=>change(e.target.value)}),range=element('input',{type:'range',min:type===3?1:type===2?-180:-150,max:type===3?250:type===2?180:150,step:1,value:type===2?((values[a]*factor+180)%360+360)%360-180:values[a]*factor,'aria-label':`Pose ${axis}`});let before;range.onpointerdown=()=>{before=beginPose();};range.oninput=()=>{before??=beginPose();const pose=structuredClone(state.working);pose[c][a]=Math.round(Number(range.value)/factor);updatePose(pose,{mirror:$('mirror').checked,channels:[c]});number.value=range.value;};range.onchange=()=>{if(before){endPose(before);before=null;}};return element('label',{className:`axis-control axis-${axis.toLowerCase()}`},`${axis}${unit}`,range,number);}));
}
function renderAdvanced(){const p=state.project,c=p.channels[Math.min(state.channel,p.channels.length-1)],query=$('channel-filter').value.toLowerCase();state.channel=Math.min(state.channel,p.channels.length-1);
    $('channels').replaceChildren(...p.channels.map((c,i)=>({c,i})).filter(({c})=>`${c.name} ${c.labels.join(',')}`.toLowerCase().includes(query)).map(({c,i})=>button(`${i+1}. ${c.name}`,()=>{state.channel=i;renderAdvanced();},{'aria-pressed':i===state.channel})));
    $('transform').replaceChildren(element('p',{textContent:`${TRANSFORM_NAMES[c.type]} · ${c.labels.length} native groups`}),...['X','Y','Z'].map((axis,a)=>element('label',{},axis,element('input',{type:'number',step:1,min:-16384,max:16383,value:p.frames[state.key].values[state.channel][a],'aria-label':`${TRANSFORM_NAMES[c.type]} ${axis}`,onChange:e=>mutate(()=>applyPose(p,{values:p.frames[state.key].values.map((v,c)=>c===state.channel?v.map((n,axis)=>axis===a?Number(e.target.value):n):v),channels:[state.channel]},state.key))}))),button('Reset operation',()=>mutate(()=>p.frames[state.key].values[state.channel]=defaultTransform(c.type))),button('Remove operation',()=>mutate(()=>{if(p.channels.length===1)throw new Error('Keep at least one operation.');p.channels.splice(state.channel,1);for(const f of p.frames){f.values.splice(state.channel,1);if(f.mask)f.mask=f.mask.filter(c=>c!==state.channel).map(c=>c>state.channel?c-1:c);if(f.easings)f.easings=Object.fromEntries(Object.entries(f.easings).filter(([c])=>Number(c)!==state.channel).map(([c,e])=>[Number(c)>state.channel?Number(c)-1:Number(c),e]));}p.poses=[];p.layers=[];state.channel=Math.max(0,state.channel-1);})));const labels=[...new Set((c.type>=5?stage.mesh?.faceLabels:stage.mesh?.skins)??[])].filter(n=>n>=0).sort((a,b)=>a-b);$('skin-options').replaceChildren(...labels.map(id=>element('label',{},element('input',{type:'checkbox',value:String(id)}),String(id))));
}
function renderPoses(){const p=state.project;$('pose-shelf').replaceChildren(...p.poses.map((pose,i)=>{const canvas=element('canvas',{width:110,height:100});if(stage.mesh)thumbnail(canvas,evaluateClassicPose(stage.mesh,p.channels,pose.values));return element('article',{className:'pose-card',draggable:true,onDragstart:e=>e.dataTransfer.setData('text/animation-pose',String(i))},canvas,element('strong',{textContent:pose.name}),button('Apply pose',()=>mutate(()=>{const mask=$('partial-pose').checked?selectedChannels():pose.channels;state.key=insertKey(p,state.cursor,mask);applyPose(p,pose,state.key,mask);})),button('Remove',()=>mutate(()=>p.poses.splice(i,1))));}));}
function renderLayers(){const p=state.project;$('layers').replaceChildren(...p.layers.map((layer,i)=>element('div',{className:'layer-card'},element('label',{},element('input',{type:'checkbox',checked:layer.enabled,onChange:e=>mutate(()=>layer.enabled=e.target.checked)}),layer.name),element('label',{className:'check'},element('input',{type:'checkbox',checked:!!layer.solo,onChange:e=>mutate(()=>layer.solo=e.target.checked)}),'Solo'),element('label',{},'Weight',element('input',{type:'range',min:0,max:1,step:.05,value:layer.weight,onChange:e=>mutate(()=>layer.weight=Number(e.target.value))})),element('small',{textContent:`${layer.channels.length} masked operations`}),element('div',{className:'row'},button('Mask to selection',()=>mutate(()=>{const channels=selectedChannels();if(!channels.length)throw new Error('Choose a joint first.');layer.channels=channels;})),button('All joints',()=>mutate(()=>layer.channels=p.channels.map((_,i)=>i)))),element('div',{className:'row'},button('Earlier',()=>mutate(()=>{if(i)[p.layers[i-1],p.layers[i]]=[p.layers[i],p.layers[i-1]];})),button('Later',()=>mutate(()=>{if(i<p.layers.length-1)[p.layers[i],p.layers[i+1]]=[p.layers[i+1],p.layers[i]];})),button('Remove',()=>mutate(()=>p.layers.splice(i,1)))))));}
async function loadTarget(){try{const found=await api('search?kind=npc&q=dummy&unique=1');if(found.rows[0]){const source=await api(`source?kind=npc&id=${found.rows[0].id}`);stage.setTarget(source.mesh);}}catch{}}
function renderMarkers(){const p=state.project;$('markers').replaceChildren(...p.markers.map((m,i)=>element('div',{className:'marker-card'},element('input',{type:'text',value:m.name,'aria-label':'Marker name',onChange:e=>mutate(()=>m.name=e.target.value,{keepCursor:true})}),element('div',{className:'row'},element('input',{type:'number',value:m.time,step:20,min:0,max:animationDuration(p),'aria-label':'Marker time',onChange:e=>mutate(()=>m.time=Number(e.target.value),{keepCursor:true})}),button('Go',()=>seek(m.time)),button('Remove',()=>mutate(()=>p.markers.splice(i,1),{keepCursor:true}))),...(['sound','graphic','footstep'].includes(m.type)?[button(m.assetId>=0?`Change ${m.type} #${m.assetId}`:`Choose ${m.type}`,()=>pickCueAsset(m)),...(m.assetId>=0&&m.type!=='graphic'?[button('Audition',()=>audition(m.assetId))]:[])]:[]))));}
async function nativeClip(id,a=state.project??actor()){const key=JSON.stringify([id,a.actorKind,a.npcId,a.gender,a.equipment]);if(clipCache.has(key))return clipCache.get(key);const clip=await api('animation-native-preview',{actor:a,sequenceId:id});clipCache.set(key,clip);while(clipCache.size>5)clipCache.delete(clipCache.keys().next().value);return clip;}
function showNative(){if(state.project?.nativeSource&&lastNative)stage.showNative(lastNative,state.cursor,state.playing,Number($('speed').value));}
async function searchSources(){const token=++sourceToken,a=actor(),category=$('source-category').value;if(a.actorKind==='npc'&&a.npcId<0){$('source-results').replaceChildren(element('p',{textContent:'Choose a creature in Scene first.'}));return;}
    const query=new URLSearchParams({q:$('source-query').value,actor:a.actorKind,npcId:String(a.npcId),category:['favourites','recent'].includes(category)?'all':category,offset:String(state.offset)}),result=await api(`character-animations?${query}`);if(token!==sourceToken)return;
    let rows=result.rows;if(['favourites','recent'].includes(category)){rows=[];for(const id of settings[category]){const r=await api(`character-animations?${new URLSearchParams({q:String(id),actor:a.actorKind,npcId:String(a.npcId)})}`);rows.push(...r.rows);}}
    if(token!==sourceToken)return;
    $('source-count').textContent=`${rows.length} shown / ${result.total}`;$('source-prev').disabled=state.offset===0;$('source-next').disabled=state.offset+50>=result.total;
    for(const v of thumbnailViews)v.active=false;thumbnailViews=[];
    $('source-results').replaceChildren(...rows.map(row=>{const canvas=element('canvas',{width:92,height:92,'aria-label':`Preview ${row.name}`}),label=settings.labels[row.id]??row.name,card=element('article',{className:'source-card'},canvas,element('div',{},element('strong',{textContent:label}),element('small',{textContent:`${row.category} · ${(row.duration/1000).toFixed(1)}s${row.skeletal?' · native curves':''}`}),element('div',{className:'row'},button('Preview',async()=>{const clip=await nativeClip(row.id,a);if(token!==sourceToken)return;stop();stage.setSource(clip);stage.showNative(clip,0,true);$('empty').hidden=true;$('preview-label').textContent=`Source preview · ${label}`;}),button('Use motion',()=>useSource(row.id)),button(settings.favourites.includes(row.id)?'★':'☆',()=>{const i=settings.favourites.indexOf(row.id);if(i<0)settings.favourites.push(row.id);else settings.favourites.splice(i,1);remember();searchSources();},{'aria-label':`Favourite ${label}`})),button('Name',()=>{const name=window.prompt('Your label for this movement',label);if(name?.trim()){settings.labels[row.id]=name.trim().slice(0,100);remember();searchSources();}},{className:'label-button'})));
        if(stage.mesh)thumbnail(canvas,stage.mesh);let active=false;
        canvas.onpointerenter=()=>{active=true;nativeClip(row.id,a).then(clip=>{if(!active)return;const view=thumbnail(canvas,clip.mesh),started=performance.now(),entry={active:true};thumbnailViews.push(entry);const tick=now=>{if(!active||!entry.active)return;view.animation={...clip,start:started};view.draw(now);requestAnimationFrame(tick);};requestAnimationFrame(tick);}).catch(()=>{});};canvas.onpointerleave=()=>{active=false;if(stage.mesh)thumbnail(canvas,stage.mesh);};return card;}));
}
async function useSource(id){if(!state.project){await newClip(actor(),id);return;}const source=await api(`animation-source?${new URLSearchParams({actorKind:state.project.actorKind,gender:state.project.gender,npcId:state.project.npcId,sequenceId:id})}`);mutate(()=>{state.project.channels=source.channels;state.project.frames=source.frames;state.project.sourceSequenceId=id;state.project.loopRange=source.loopRange;state.project.priority=source.priority??state.project.priority;state.project.referenceRig=source.rig?.signature;state.project.poses=[];state.project.layers=[];state.project.markers=[];state.project.nativeSource=source.nativeSource;state.project.loop=source.loop??state.project.loop;state.key=0;state.cursor=0;state.joints.clear();});await refreshRig(true);settings.recent=[id,...settings.recent.filter(n=>n!==id)].slice(0,20);remember();status(source.nativeSource?'Native weighted motion imported without conversion. Unsupported pose controls are disabled.':'Movement copied. Its original cache assets remain untouched.');}
const slotNames={0:'Head',1:'Cape',2:'Neck',3:'Weapon',4:'Body',5:'Shield',7:'Legs',9:'Hands',10:'Feet'};
function equipmentSlot(row){const value=row.equipment?.slot;if(Number.isInteger(value))return value;const wear=row.fields?.wearPos??row.fields?.wearPos1;return Number.isInteger(wear)?wear:3;}
async function findEquipment(){const result=await api(`search?kind=item&references=1&q=${encodeURIComponent($('equipment-query').value)}`);$('equipment-results').replaceChildren(...result.rows.filter(row=>row.wearable).map(row=>{const canvas=element('canvas',{width:75,height:75}),b=button('',async()=>{const data=await api(`game-data?kind=item&id=${row.id}`),slot=equipmentSlot(data);if(!Object.hasOwn(slotNames,slot))throw new Error('This item does not occupy a visible equipment slot.');mutate(()=>{state.project.equipment[slot]=row.id;if(data.equipment?.twoHanded||data.gameplay?.doubleHanded)state.project.equipment[5]=-1;});await refreshRig(true);renderEquipment();status(`Equipped ${row.name}. Poses retained.`);},{className:'asset-result'});b.append(canvas,element('span',{textContent:row.name}));api(`source?kind=item&id=${row.id}&variant=inventory`).then(source=>thumbnail(canvas,source.mesh)).catch(()=>{});return b;}));}
function renderEquipment(){$('equipment-slots').replaceChildren(...Object.entries(slotNames).map(([slot,name])=>button(`${name}: ${state.project.equipment[slot]>=0?'equipped · remove':'empty'}`,async()=>{if(state.project.equipment[slot]<0)return;mutate(()=>state.project.equipment[slot]=-1);await refreshRig();renderEquipment();})));}
$('equipment-open').onclick=()=>{renderEquipment();$('equipment-dialog').showModal();};$('equipment-search-form').onsubmit=safe(e=>{e.preventDefault();return findEquipment();});
const cueDialog=element('dialog'),cueTitle=element('h2'),cueQuery=element('input',{type:'search',placeholder:'Search existing assets','aria-label':'Find effect or sound'}),cueResults=element('div'),cueForm=element('form',{className:'row'},cueQuery,element('button',{textContent:'Find'}));cueDialog.append(element('div',{className:'row spread'},cueTitle,button('Close',()=>cueDialog.close())),cueForm,cueResults);document.body.append(cueDialog);
function pickCueAsset(marker){cueTitle.textContent=`Choose ${marker.type}`;const kind=marker.type==='graphic'?'effect':'sound';cueForm.onsubmit=safe(async e=>{e.preventDefault();const found=await api(`search?kind=${kind}&q=${encodeURIComponent(cueQuery.value)}`);cueResults.replaceChildren(...found.rows.map(row=>button(row.name,()=>{mutate(()=>{marker.assetId=row.id;marker.name=row.name;},{keepCursor:true});if(kind==='effect')void api(`visual-effect?id=${row.id}`).then(clip=>stage.setEffect(row.id,clip)).catch(e=>status(e.message,true));cueDialog.close();})));});cueDialog.showModal();}
function audition(id){sound?.pause();sound=new Audio(`/api/sound?id=${id}&loops=1`);return sound.play();}
async function renderAssignments(){
    const project=state.project,generation=projectGeneration;
    if(!project)return;
    try {
        const {projects}=await api('animation-projects');
        if(generation!==projectGeneration||state.project.actorKind!==project.actorKind||state.project.npcId!==project.npcId)return;
        const matching=projects.filter(row=>!row.error&&row.id!==project.id&&row.actorKind===project.actorKind&&(row.actorKind==='player'||row.npcId===project.npcId));
        $('assignments').replaceChildren(...['idle','walk','run','attack','slash','stab','block','death','special'].map(slot=>{
            const value=state.project.assignments[slot];
            const select=element('select',{'aria-label':`${slot} animation`,'data-slot':slot,onChange:e=>mutate(()=>{
                const {value}=e.target;
                if(!value)delete state.project.assignments[slot];
                else state.project.assignments[slot]=/^-?\d+$/.test(value)?Number(value):value;
            },{keepCursor:true})},element('option',{value:'',textContent:'Unassigned'}),element('option',{value:'self',textContent:'This clip'}),...matching.map(row=>element('option',{value:row.id,textContent:row.name})));
            if(typeof value==='number')select.append(element('option',{value:String(value),textContent:`Native sequence ${value}`,'data-native-assignment':''}));
            select.value=value??'';
            return element('label',{},slot,select);
        }));
    }catch(error){if(generation===projectGeneration)status(error.message,true);}
}
function displayIssues(issues,node=$('issues')){node.replaceChildren(...(issues.length?issues:[{severity:'success',message:'No blocking issues found. Inspect motion and equipment fit in the scene.'}]).map(issue=>button(issue.message,()=>{if(issue.key!==undefined)selectKey(issue.key);if(issue.time!==undefined)seek(issue.time);if(issue.channel!==undefined){state.channel=issue.channel;const j=state.rig?.joints.find(j=>j.channel===issue.channel);if(j)selectJoint(j.id);else{tab('right','pose');document.querySelector('.advanced').open=true;renderAdvanced();}}},{className:`issue ${issue.severity}`})));}
async function validate(project=state.project){const result=await api('animation-verify',{project});displayIssues(result.issues??[]);status(`Native round trip verified: vertex error ${result.native.maxVertexError}, alpha error ${result.native.maxAlphaError}, timing preserved.`);return result;}
$('validate').onclick=safe(()=>validate());
let reviewedExport;
$('export').onclick=safe(async()=>{const saved=await save(),result=await validate(saved.project);reviewedExport=saved;$('export-summary').replaceChildren(element('div',{className:'native-report'},element('strong',{textContent:'Native round trip passed'}),element('div',{textContent:`${result.name} · ${result.duration/1000}s · ${result.frames} native frames`}),element('small',{textContent:`Revision ${result.native.revision}. Vertex, alpha and colour error: ${result.native.maxVertexError}, ${result.native.maxAlphaError}, ${result.native.maxColourError}. Sequence ${result.sequenceId}.`}),element('small',{textContent:saved.project.nativeSource?'Native weighted curves preserved; curve editing is not yet supported.':'Editable legacy source preserved. Native group order and pivot operations verified.'})));displayIssues(result.issues??[],$('export-issues'));$('export-download').textContent=saved.project.textureEdits.length?'Download motion-only plugin':'Download game plugin';$('export-dialog').showModal();});
async function exportFile(route,suffix){const {project,revision}=reviewedExport;const r=await fetch('/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project,revision,motionOnly:route==='animation-export'&&project.textureEdits.length>0})});if(!r.ok)throw new Error((await r.json()).error);download(await r.blob(),`${project.id}${suffix}.zip`,'application/zip');status('Export downloaded. Your source cache is unchanged.');}
$('export-download').onclick=safe(()=>exportFile('animation-export','-plugin'));$('stage-download').onclick=safe(()=>exportFile('animation-stage','-native-stage'));
$('source-search-form').onsubmit=safe(e=>{e.preventDefault();state.offset=0;return searchSources();});$('source-category').onchange=safe(()=>{state.offset=0;return searchSources();});$('source-prev').onclick=safe(()=>{state.offset=Math.max(0,state.offset-50);return searchSources();});$('source-next').onclick=safe(()=>{state.offset+=50;return searchSources();});
let modelSearchToken = 0;
async function findModels() {
    const token = ++modelSearchToken;
    const query = $('npc-query').value.trim();
    const results = $('npc-results');
    results.replaceChildren(element('p', {textContent: 'Finding models…'}));
    const {rows} = await api(`search?kind=npc&unique=1&q=${encodeURIComponent(query)}`);
    if (token !== modelSearchToken) return;
    const choices = rows.map(row => button(row.name, async () => {
        if (!state.project) return newClip({actorKind: 'npc', gender: 'male', npcId: row.id});
        state.npcId = row.id;
        $('npc-current').textContent = row.name;
        status(`Selected ${row.name}. Click Apply or New to use its rig.`);
    }, {className: 'asset-result'}));
    results.replaceChildren(...(choices.length ? choices : [element('p', {textContent: 'No models found. Try a different name.'})]));
}
$('npc-search-form').onsubmit = safe(event => {
    event.preventDefault();
    return findModels();
});
$('actor-kind').onchange=renderActor;$('gender').onchange=renderActor;$('retarget').onclick=safe(async()=>{const next=actor();if(state.project.actorKind!==next.actorKind||state.project.npcId!==next.npcId){const candidate=await api(`animation-source?${new URLSearchParams({actorKind:next.actorKind,gender:next.gender,npcId:next.npcId})}`);if(rigFingerprint(candidate.channels)!==rigFingerprint(state.project.channels))throw new Error('This actor uses a different native rig. Start a new clip or explicitly map its groups; existing poses are kept.');}mutate(()=>Object.assign(state.project,next));await refreshRig(true);});
$('start-player').onclick = safe(() => newClip({actorKind: 'player', gender: 'male', npcId: -1}));
$('start-model').onclick = safe(() => {
    tab('left', 'scene');
    $('actor-kind').value = 'npc';
    renderActor();
    $('npc-query').focus();
    return findModels();
});
$('new').onclick=safe(()=>newClip());$('save').onclick=safe(save);$('save-copy').onclick=safe(async()=>{const result=await api('animation-import',{project:state.project});await adopt(result);status('Saved a copy with a new identity.');});$('download').onclick=()=>download(JSON.stringify(state.project,null,2),state.project.id+'.json');
$('name').onchange=()=>mutate(()=>state.project.name=$('name').value,{keepCursor:true});$('priority').onchange=()=>mutate(()=>state.project.priority=Number($('priority').value),{keepCursor:true});$('loop').onchange=()=>mutate(()=>state.project.loop=$('loop').checked,{keepCursor:true});
$('key-duration').onchange=()=>mutate(()=>state.project.frames[state.key].duration=Number($('key-duration').value));$('easing').onchange=()=>mutate(()=>{const f=state.project.frames[state.key],channels=selectedChannels();if(channels.length){f.easings??={};for(const c of channels)f.easings[c]=$('easing').value;}else{f.easing=$('easing').value;delete f.easings;}});
$('add-frame').onclick=()=>{if(state.project.nativeSource)return;const working=state.working??sampleAnimation({...state.project,layers:[]},state.cursor);mutate(()=>{const mask=$('partial-pose').checked?selectedChannels():null;state.key=insertKey(state.project,state.cursor,mask);applyPose(state.project,{values:working},state.key,mask);state.keys=new Set([state.key]);});status('Pose recorded at the playhead.');};
$('reset-joint').onclick=()=>mutate(()=>{const key=insertKey(state.project,state.cursor,selectedChannels());for(const c of selectedChannels())state.project.frames[key].values[c]=defaultTransform(state.project.channels[c].type);state.key=key;});$('reset-pose').onclick=()=>mutate(()=>{delete state.project.frames[state.key].mask;state.project.frames[state.key].values=state.project.channels.map(c=>defaultTransform(c.type));});$('mirror-pose').onclick=()=>mutate(()=>{const frame=state.project.frames[state.key];frame.values=mirrorPose(sampleAnimation({...state.project,layers:[]},keyTime(state.key)),state.rig,state.project.channels);delete frame.mask;});
$('copy-pose').onclick=()=>{state.clipboard={signature:rigFingerprint(state.project.channels),values:structuredClone(state.working??sampleAnimation({...state.project,layers:[]},state.cursor)),channels:$('partial-pose').checked?selectedChannels():state.project.channels.map((_,i)=>i)};status('Pose copied with its native rig mapping.');render();};$('paste-pose').onclick=()=>mutate(()=>{state.key=insertKey(state.project,state.cursor,state.clipboard.channels);applyPose(state.project,state.clipboard,state.key);});
$('save-pose').onclick=()=>mutate(()=>state.project.poses.push({name:$('pose-name').value.trim()||`Pose ${state.project.poses.length+1}`,signature:rigFingerprint(state.project.channels),values:structuredClone(state.working??sampleAnimation({...state.project,layers:[]},state.cursor)),channels:$('partial-pose').checked?selectedChannels():state.project.channels.map((_,i)=>i)}),{keepCursor:true});
$('apply-preset').onclick=()=>mutate(()=>{const kind=$('preset').value,mode=['float','bounce'].includes(kind)?'move':kind==='breathe'?'scale':'rotate',channels=(state.rig?.joints??[]).filter(j=>state.joints.has(j.id)).map(j=>editChannel(j,mode));if(channels.some(c=>c===null))throw new Error('The selected joint cannot represent this motion with its existing native operations. Add a compatible operation or choose another joint.');if(!channels.length)throw new Error('Choose a joint first.');applyMotionPreset(state.project,channels,{type:$('preset').value,intensity:Number($('preset-intensity').value),cycles:Number($('preset-cycles').value),phase:Number($('preset-phase').value),axis:Number($('preset-axis').value),delay:$('preset').value==='follow-through'?.08:0});state.key=0;state.keys=new Set([0]);});
$('add-layer').onclick=()=>mutate(()=>state.project.layers.push({id:crypto.randomUUID(),name:`Pose layer ${state.project.layers.length+1}`,enabled:true,weight:.5,channels:$('layer-selected').checked?selectedChannels():state.project.channels.map((_,i)=>i),values:sampleAnimation(state.project,state.cursor)}),{keepCursor:true});
$('add-marker').onclick=()=>mutate(()=>state.project.markers.push({id:crypto.randomUUID(),type:$('marker-type').value,name:$('marker-type').selectedOptions[0].textContent,time:state.cursor,assetId:-1,attachment:'feet'}),{keepCursor:true});
$('add-channel').onclick=()=>mutate(()=>{const type=Number($('channel-type').value),labels=[...$('skin-options').querySelectorAll('input:checked')].map(e=>Number(e.value));if(!labels.length&&type!==0)throw new Error('Select native groups first.');state.project.channels.push({type,labels,name:`${TRANSFORM_NAMES[type]} ${labels.slice(0,8).join(', ')}${labels.length>8?'…':''}`});for(const frame of state.project.frames)frame.values.push(defaultTransform(type));state.project.poses=[];state.project.layers=[];state.channel=state.project.channels.length-1;});
$('channel-filter').oninput=renderAdvanced;$('joint-filter').oninput=renderHierarchy;
for(const [id,direction]of [['undo',-1],['redo',1]])$(id).onclick=()=>{stop();const from=direction<0?state.history:state.future,to=direction<0?state.future:state.history;if(!from.length)return;to.push(snapshot());state.project=validateAnimationProject(JSON.parse(from.pop()));state.key=Math.min(state.key,state.project.frames.length-1);state.cursor=keyTime(state.key);state.keys=new Set([state.key]);state.working=null;state.dirty=true;draft();render();};
$('retime').onclick=()=>{$('new-duration').value=animationDuration(state.project);$('retime-dialog').showModal();};$('apply-retime').onclick=()=>{if(mutate(()=>retimeAnimation(state.project,Number($('new-duration').value))))$('retime-dialog').close();};
$('previous-frame').onclick=()=>seek(state.cursor-20);$('next-frame').onclick=()=>seek(state.cursor+20);for(const id of ['cursor','scrub'])$(id).oninput=()=>seek(Number($(id).value));$('focus-joint').onclick=stage.focus;
$('tracks').ondragover=e=>e.preventDefault();$('tracks').ondrop=e=>{const index=Number(e.dataTransfer.getData('text/animation-pose'));if(e.dataTransfer.types.includes('text/animation-pose')){e.preventDefault();mutate(()=>{const pose=state.project.poses[index];state.key=insertKey(state.project,state.cursor,pose.channels);applyPose(state.project,pose,state.key);});}};
async function play(){if(!state.project)return;if(state.playing){stop();stage.render();return;}if(state.working)throw new Error('Keep the unrecorded pose before playing.');state.playing=true;startTime=performance.now();startCursor=state.cursor;markerLast=state.cursor-1;$('play').textContent='Pause';showNative();}
$('play').onclick=safe(play);$('speed').onchange=safe(()=>{if(state.playing){stop();return play();}});
function tick(now){if(state.playing&&state.project){const duration=animationDuration(state.project),range=state.project.loopRange??{start:0,end:duration},raw=startCursor+(now-startTime)*Number($('speed').value),time=state.project.loop&&raw>=range.end?range.start+(raw-range.start)%(range.end-range.start):Math.min(duration-20,raw);state.cursor=Math.floor(time/20)*20;timeline.updateCursor();if(!state.project.nativeSource)stage.render();for(const marker of state.project.markers)if(marker.time>markerLast&&marker.time<=time){if((marker.type==='sound'||marker.type==='footstep')&&marker.assetId>=0)void audition(marker.assetId).catch(()=>{});if(marker.type==='impact'||marker.type==='release')status(`${marker.name} · ${(marker.time/1000).toFixed(2)}s · preview only`);}markerLast=time;if(!state.project.loop&&raw>=duration)stop();}requestAnimationFrame(tick);}requestAnimationFrame(tick);
$('open').onclick=safe(async()=>{const result=await api('animation-projects');$('projects').replaceChildren(...result.projects.filter(p=>!p.error).map(p=>button(`${p.name} · ${p.actorKind} · ${(p.duration/1000).toFixed(1)}s`,async()=>{if(!canReplace())return;await adopt(await api(`animation-projects/${p.id}`));$('projects-dialog').close();})));if(!result.projects.length)$('projects').textContent='Your saved animations will appear here.';$('projects-dialog').showModal();});
$('history').onclick=safe(async()=>{const result=await api(`animation-history?id=${state.project.id}`);$('versions').replaceChildren(...result.versions.map(v=>button(`Restore ${new Date(v.saved).toLocaleString()} as draft`,async()=>{const old=await api(`animation-version?id=${state.project.id}&revision=${v.revision}`),revision=state.revision;await adopt({project:old.project,revision,dirty:true});$('history-dialog').close();})));if(!result.versions.length)$('versions').textContent='Earlier saves appear here. The latest eight versions are retained, up to 16 MB per project.';$('history-dialog').showModal();});
$('import').onclick=()=>$('import-file').click();$('import-file').onchange=safe(async()=>{const file=$('import-file').files[0];$('import-file').value='';if(!file||!canReplace())return;if(file.size>8*1024*1024)throw new Error('Choose a project smaller than 8 MB.');await adopt(await api('animation-import',{project:validateAnimationProject(JSON.parse(await file.text()))}));});
window.addEventListener('beforeunload',event=>{draft();remember();if(state.dirty){event.preventDefault();event.returnValue='';}});
window.addEventListener('keydown',safe(async e=>{const typing=e.target instanceof HTMLElement&&e.target.matches('input,textarea,select,[contenteditable=true]');if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();await save();return;}if(typing)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();$(e.shiftKey?'redo':'undo').click();}else if(e.code==='Space'&&state.project){e.preventDefault();await play();}else if(e.key.toLowerCase()==='f')stage.focus();else if(e.key==='ArrowLeft'&&state.project){e.preventDefault();seek(state.cursor-20);}else if(e.key==='ArrowRight'&&state.project){e.preventDefault();seek(state.cursor+20);}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='c'&&state.project){e.preventDefault();$('copy-pose').click();}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='v'&&state.project){e.preventDefault();$('paste-pose').click();}}));
window.addEventListener('message',safe(async event=>{if(event.source!==parent||!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(event.origin))return;if(event.data?.type==='cache-editor-tool:ping')parent.postMessage({type:'cache-editor-tool:ready'},event.origin);if(event.data?.type==='cache-editor-tool:source'){const s=event.data.source;if(s?.kind==='npc'&&Number.isInteger(s.id)&&s.id>=0&&s.id<50000){state.npcId=s.id;$('actor-kind').value='npc';renderActor();}if(s?.kind==='seq'&&Number.isInteger(s.id)&&s.id>=0&&s.id<50000){$('source-query').value=String(s.id);state.offset=0;tab('left','assets');await searchSources();}}}));
if(location.pathname.startsWith('/embedded'))document.body.classList.add('embedded');
for(const [id,value]of Object.entries(settings.views??{}))if($(id)&&typeof value==='boolean')$(id).checked=value;
render();
await safe(async()=>{state.info=await api('info');let saved;try{saved=JSON.parse(localStorage.getItem(draftKey)??'null');}catch{}if(saved?.project){await adopt(saved);status(`Restored ${state.dirty?'unsaved':'saved'} animation draft.`);}else {await searchSources();status('Start with a player or select another model.');}if(parent!==window)parent.postMessage({type:'cache-editor-tool:ready'},new URL(state.info.navigation.cacheEditor).origin);})();

let gameSession=null,startingGame=false;
$('test-game').onclick=safe(async()=>{
    if(gameSession||startingGame)return;
    startingGame=true;stop();
    try{const result=await api('animation-test',{operation:'start',project:state.project});gameSession=result.id;$('game-frame').src=result.gameUrl;$('game-dialog').showModal();}
    finally{startingGame=false;}
});
async function closeGame(){if(!gameSession)return;const id=gameSession;gameSession=null;$('game-frame').src='about:blank';$('game-dialog').close();await api('animation-test',{operation:'stop',id});}
$('close-game').onclick=safe(closeGame);$('game-dialog').addEventListener('cancel',()=>void closeGame().catch(()=>{}));
for(const [id,operation]of [['game-replay','replay'],['game-pause','pause'],['game-resume','resume']])$(id).onclick=safe(()=>gameSession?api('animation-test',{operation,id:gameSession}):null);
window.addEventListener('beforeunload',()=>{if(gameSession)fetch('/api/animation-test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'stop',id:gameSession}),keepalive:true}).catch(()=>{});});

$('create-actor').onclick=safe(async()=>{const saved=await save();const result=await api('animation-create-actor',saved);status(`Created a ${result.project.kind==='npc'?'creature':'weapon'} project with this animation set. Export its required animation plugins too.`);window.open(`/?view=${result.project.kind}&project-id=${result.project.id}`,'_blank','noopener');});

const agentWorkspace=createAgentWorkspace({status,review:async id=>{if(state.dirty&&!canReplace())return false;await adopt(await api(`animation-projects/${id}`));const url=new URL(location.href);url.searchParams.set('workspace','visual');url.searchParams.set('project',id);history.replaceState(null,'',url);return true;}});
const requestedProject=new URLSearchParams(location.search).get('project');if(requestedProject&&!state.dirty)await safe(async()=>{await adopt(await api(`animation-projects/${requestedProject}`));agentWorkspace.visual();})();
setInterval(()=>{if(document.hidden||document.body.classList.contains('agent-mode')||!state.project||state.dirty||state.working||state.playing)return;const id=state.project.id,revision=state.revision;api('animation-projects').then(list=>{if(list.projects.find(p=>p.id===id)?.revision===revision)return;return api(`animation-projects/${id}`).then(saved=>{if(state.project?.id===id&&!state.dirty){void adopt(saved);status('Loaded the latest agent revision for review.');}});}).catch(()=>{});},4000);

for(const id of ['loop-start','loop-end'])$(id).onchange=()=>mutate(()=>state.project.loopRange={start:Number($('loop-start').value),end:Number($('loop-end').value)},{keepCursor:true});
