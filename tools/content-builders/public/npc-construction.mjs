import {SHAPE_PRESETS,shapeMesh,validateShape} from '/shared/shapes.mjs';
import {makePart,newProject,validateProject} from '/shared/project.mjs';
import {bindPartToSource,refreshPartBinding,placeShapeMesh} from '/shared/npc-design.mjs';
import {npcMotionRoles} from '/shared/motion.mjs';
import {fitGearRig} from '/shared/gear-design.mjs';

export function createNpcConstruction(ctx){
 const {state,element:e,button:b}=ctx,bar=e('section',{class:'npc-construction','aria-label':'Custom NPC construction'}),dialog=e('dialog',{class:'npc-shape-dialog'}),review=e('dialog',{class:'npc-review-dialog'});
 document.getElementById('build-library').prepend(bar);document.body.append(dialog,review);
 const safe=fn=>ctx.safe(fn),field=(parent,label,node)=>{parent.append(e('label',{},label,node));return node;};
 const input=(parent,label,value,options={})=>field(parent,label,e('input',{type:'number',value,step:'any','aria-label':label,...options}));
 const text=(parent,label,value,options={})=>field(parent,label,e('input',{type:'text',value,'aria-label':label,...options}));
 const message=(target,error)=>{target.textContent=error.message??String(error);target.setAttribute('role','alert');};
 function header(target,title){target.replaceChildren(e('div',{class:'row spread'},e('h2',{text:title}),b('Close',()=>target.close())));}
 async function tool(name,args){const result=await ctx.api('npc-agent',{tool:name,arguments:args});if(result.isError)throw new Error(result.structuredContent?.message??result.content[0].text);return result;}
 async function startBlank(){
  const source=state.source;if(source?.kind!=='npc')throw new Error('Choose an NPC in the source library as the animation rig first.');
  if(state.project&&state.dirty){await ctx.save();if(state.dirty)return;}
  const result=await tool('npc_create',{name:'New custom NPC',template:String(source.id),appearance:'blank',intent:'custom'});ctx.open(await ctx.api('projects/'+result.structuredContent.projectId));ctx.status('Rig retained as a hidden reference. Assemble selected native pieces from several donors, fit and paint them. Use shapes for small additions.');
 }
 function openShape(existing=null){
  if(!state.project)throw new Error('Start from a rig, or add a source body first.');
  const project=state.project,part=existing,initial=structuredClone(part?.shape??SHAPE_PRESETS.ellipsoid.spec);header(dialog,part?'Edit shape':'Create a shape');
  const top=e('div',{class:'npc-form-grid'}),name=text(top,'Shape name',part?.name??'New form'),kind=field(top,'Shape',e('select',{'aria-label':'Shape type'},...Object.entries(SHAPE_PRESETS).map(([key,row])=>e('option',{value:key,text:row.label,selected:key===initial.kind})))),colour=field(top,'Colour',e('input',{type:'color',value:typeof initial.colour==='string'?initial.colour:'#d4ad55','aria-label':'Shape colour'}));
  dialog.append(top);const controls=e('div',{class:'npc-shape-controls'}),error=e('p',{class:'note'});dialog.append(controls,error);
  let read;
  function parameters(spec){
   controls.replaceChildren();const values={};
   const vectorControls=(label,value)=>{const row=e('div',{class:'npc-form-grid'});controls.append(e('h3',{text:label}),row);const nodes=value.map((n,i)=>input(row,`${label} ${'XYZ'[i]}`,n));return()=>nodes.map(n=>Number(n.value));};
   const center=vectorControls('Centre',spec.center??[0,0,0]);let size;if(spec.size)size=vectorControls('Size',spec.size);
   const counts=e('div',{class:'npc-form-grid'});controls.append(counts);values.segments=input(counts,'Sides',spec.segments??12,{min:3,max:64,step:1});if(['ellipsoid','torus'].includes(spec.kind))values.rings=input(counts,'Rings',spec.rings??8,{min:3,max:32,step:1});
   let axis;if(spec.kind==='torus')axis=field(counts,'Ring axis',e('select',{'aria-label':'Ring axis'},...['x','y','z'].map(value=>e('option',{value,text:value.toUpperCase(),selected:value===(spec.axis??'y')}))));
   if(spec.kind==='torus'){values.arcDegrees=input(counts,'Ring arc degrees',spec.arcDegrees??360,{min:5,max:360});values.startAngle=input(counts,'Ring start angle',spec.startAngle??0);}
   const stations=[];
   if(spec.kind==='loft'){
    controls.append(e('p',{class:'note',text:'Each station defines a cross-section along the path. Width and depth are radii. Move centres to curve the form.'}));
    const rows=e('div',{class:'npc-stations'});controls.append(rows);
    const add=row=>{const section=e('fieldset',{},e('legend',{text:`Station ${stations.length+1}`})),grid=e('div',{class:'npc-form-grid'});section.append(grid);const xyz=row.center.map((v,i)=>input(grid,`Station ${stations.length+1} ${'XYZ'[i]}`,v)),r=row.radius.map((v,i)=>input(grid,`Station ${stations.length+1} ${i?'depth':'width'} radius`,v,{min:.1})),twist=input(grid,`Station ${stations.length+1} twist`,row.twist??0);const entry={read:()=>({center:xyz.map(n=>Number(n.value)),radius:r.map(n=>Number(n.value)),twist:Number(twist.value)})};section.append(b('Remove station',()=>{stations.splice(stations.indexOf(entry),1);section.remove();}));stations.push(entry);rows.append(section);};
    spec.stations.forEach(add);controls.append(b('Add station',()=>add({center:[0,50,0],radius:[20,12]})));
   }
   let tips;
   if(spec.kind==='feather_fan'){
    for(const key of ['span','height','sweep','feathers','width','thickness'])values[key]=input(counts,`Fan ${key}`,spec[key],{step:key==='feathers'?1:'any'});
    const custom=field(controls,'Use individual feather tips',e('input',{type:'checkbox',checked:!!spec.tips,'aria-label':'Use individual feather tips'})),rows=e('div',{class:'npc-stations'}),entries=[];
    const add=point=>{const row=e('div',{class:'npc-form-grid'}),nodes=point.map((v,i)=>input(row,`Feather tip ${entries.length+1} ${'XYZ'[i]}`,v)),entry={read:()=>nodes.map(n=>Number(n.value))};row.append(b('Remove tip',()=>{entries.splice(entries.indexOf(entry),1);row.remove();}));entries.push(entry);rows.append(row);};
    const defaultTips=()=>Array.from({length:Number(values.feathers.value)},(_,i)=>{const t=i/(Number(values.feathers.value)-1);return [Number(values.span.value)*(.4+.6*Math.sin(t*Math.PI/2)),-Number(values.height.value)*(1-t)+Number(values.height.value)*.28*t,Number(values.sweep.value)*Math.sin(t*Math.PI)];});
    (spec.tips??defaultTips()).forEach(add);rows.hidden=!custom.checked;custom.onchange=()=>{rows.hidden=!custom.checked;};
    controls.append(e('p',{class:'note',text:'Individual tips use offsets from the fan centre and override span, height and feather count.'}),rows,b('Add feather tip',()=>{custom.checked=true;rows.hidden=false;add([140,0,0]);}),b('Reset tips from fan controls',()=>{entries.length=0;rows.replaceChildren();defaultTips().forEach(add);}));tips=()=>custom.checked?entries.map(row=>row.read()):undefined;
   }
   read=()=>validateShape({kind:kind.value,center:center(),colour:colour.value,...size?{size:size()}:{},...Object.fromEntries(Object.entries(values).map(([key,node])=>[key,Number(node.value)])),...axis?{axis:axis.value}:{},...spec.kind==='loft'?{stations:stations.map(row=>row.read())}:{},...tips?.()?{tips:tips()}:{}});
  }
  kind.onchange=()=>parameters(structuredClone(SHAPE_PRESETS[kind.value].spec));parameters(initial);
  if(part)dialog.append(e('p',{class:'note',text:'Regeneration replaces sculpted vertices on this part. Undo restores the previous geometry.'}));
  dialog.append(b(part?'Regenerate shape':'Add shape',safe(async()=>{
   try{
    const spec=read(),snapshot=JSON.stringify(project),mesh=shapeMesh(spec),gear=project.kind==='gear',variant=gear?state.variant:'body';let next=part?structuredClone(part):makePart({kind:gear?'item':'npc',id:project.baseId,variant,name:name.value||'New form',mesh},variant,gear?'custom':'generated');
    next.mesh=placeShapeMesh(mesh,next.shapePlacement);next.shape=spec;next.name=name.value||next.name;
    if(!part&&!gear)next.motion.mode='still';
    if(next.binding){const source=await ctx.api(`source?kind=${next.binding.kind}&id=${next.binding.id}&variant=${next.binding.variant}`);refreshPartBinding(next,source);}
    if(state.project!==project||part&&!project.parts.includes(part))throw new Error('The active project changed. Reopen the shape editor.');
    const candidate=structuredClone(project);candidate.parts=candidate.parts.filter(p=>!p.placeholder);if(part)candidate.parts[candidate.parts.findIndex(p=>p.id===part.id)]=next;else candidate.parts.push(next);
    if(gear){if(project.visuals&&['textures','particles','models'].some(k=>project.visuals[k].some(l=>l.partId===next.id)))throw new Error('Remove or retarget visual layers before regenerating this component.');if(['male','female'].includes(next.variant)){const reference=await ctx.api(`source?kind=item&id=${project.baseId}&variant=${next.variant}`);fitGearRig(candidate,next,reference.mesh);}}
    if(state.project!==project||JSON.stringify(project)!==snapshot)throw new Error('The model changed while fitting loaded. Regenerate the component again.');
    validateProject(candidate);
    ctx.change(()=>{project.parts=project.parts.filter(p=>!p.placeholder);if(part)project.parts[project.parts.indexOf(part)]=next;else project.parts.push(next);state.selected=next.id;});dialog.close();ctx.viewport.fit();ctx.status(`Built ${next.name} with ${mesh.vertices.length} vertices.`);
   }catch(problem){message(error,problem);}
  }),{class:'primary'}));dialog.showModal();
 }
 async function bindSelected(){const part=ctx.selected(),source=state.source,project=state.project;if(!part||source?.kind!=='npc')throw new Error('Select a new part and an NPC donor in the library first.');const next=structuredClone(part),sequences=newProject('rig','npc',source,project.ids,project.cache).animations;bindPartToSource(next,project.parts.map(p=>p===part?next:p),source,{sequences,fit:{scale:Array(3).fill(state.npcRigScale??1),position:[0,0,0]}});ctx.change(()=>{project.parts[project.parts.indexOf(part)]=next;});ctx.status(`Bound ${part.name} to ${source.name}'s native rig. Preview movements to check the fit.`);}
 let reviewGeneration=0;
 async function savedReviewProject(){
  const project=state.project;
  if(!project)return null;
  await ctx.save();
  return state.project===project&&!state.dirty?{project,revision:state.revision}:null;
 }
 function showModelPreview(image,result){
  image.src='data:image/png;base64,'+result.content.find(content=>content.type==='image').data;
  image.hidden=false;
 }
 async function compare({onComplete}={}){
  const saved=await savedReviewProject();if(!saved)return;
  const {project,revision}=saved,generation=++reviewGeneration;
  const current=()=>review.open&&reviewGeneration===generation&&state.project===project&&state.revision===revision&&!state.dirty;
  header(review,'Compare the design');
  const error=e('p',{class:'note',role:'status'}),image=e('img',{hidden:true,alt:'Donor on the left and edited NPC on the right, at shared scale without colours'});
  const caption=e('p',{class:'note',text:'The donor appears on the left and the edited NPC on the right.'});
  const mode=e('select',{'aria-label':'Comparison material'},e('option',{value:'clay',text:'Clay'}),e('option',{value:'silhouette',text:'Silhouette'}));
  const donor=e('select',{'aria-label':'Comparison donor'},e('option',{value:'',text:'Largest geometry donor'}));
  review.append(donor,mode,caption,image,error);
  const notes=e('div',{class:'npc-review-notes'}),fields={};
  review.append(notes);
  for(const key of ['silhouette','anatomy','outfit','equipment','motion'])fields[key]=field(notes,`${key[0].toUpperCase()+key.slice(1)} changes`,e('textarea',{rows:2,minLength:20,maxLength:1000,'aria-label':`${key} design review`,placeholder:'Describe what changed and how it meets the design brief.'}));
  let comparisonRequest=0;
  async function draw(){
   const request=++comparisonRequest,selected=donor.value;
   record.disabled=true;
   try{
    const [sourceKind,source,variant]=selected.split('/');
    const result=await tool('npc_compare',{projectId:project.id,revision,mode:mode.value,size:240,...selected?{sourceKind,source,variant}:{}});
    if(!current()||request!==comparisonRequest)return;
    const {columns,designReview}=result.structuredContent;
    if(donor.options.length===1)for(const part of designReview.contributors)donor.append(e('option',{value:`${part.kind}/${part.id}/${part.variant}`,text:part.name}));
    caption.textContent=`${columns[0].label} on the left. Edited NPC on the right, at shared scale without colours.`;
    showModelPreview(image,result);error.textContent=designReview.warnings.join(' ');
    record.disabled=designReview.requiresGeometryChanges;
   }catch(problem){if(current()&&request===comparisonRequest)message(error,problem);}
  }
  const motionImage=e('img',{alt:'Coloured model preview with a ground reference',hidden:true});
  const camera=e('select',{'aria-label':'Motion review camera'},...['perspective','front','side','back'].map(value=>e('option',{value,text:value})));
  const buttons=e('div',{class:'actions'}),motionStatus=e('p',{class:'note',role:'status'});
  const roles=npcMotionRoles(project);
  function previewButton(label,role){
   const play=b(label,safe(async()=>{
    for(const button of buttons.children)button.disabled=true;
    const view=camera.value;
    try{
     const result=await tool('npc_preview',{projectId:project.id,revision,views:[view],size:240,...role?{role,format:'animation'}:{rest:true}});
     if(!current())return;
     showModelPreview(motionImage,result);play.textContent=label+' · reviewed';
     motionStatus.textContent=role?`${label}, ${view} view, ${result.structuredContent.durationMs} ms. Inspect the joints, grip and ground contact.`:`Resting model, ${view} view. Inspect the painted parts and their joins.`;
    }catch(problem){if(current())message(motionStatus,problem);}
    finally{if(current())for(const button of buttons.children)button.disabled=false;}
   }));
   buttons.append(play);
  }
  previewButton('Preview resting model',null);
  for(const role of roles)previewButton(project.attacks.find(a=>`attack:${a.id}`===role)?.name??role,role);
  review.append(e('h3',{text:roles.length?'Review every animation':'Review the resting model'}),camera,buttons,motionStatus,motionImage);
  const record=b('Record design review',safe(async()=>{
   if(!current())throw new Error('Save and compare the current revision again.');
   record.disabled=true;
   try{
    await tool('npc_review',{projectId:project.id,revision,notes:Object.fromEntries(Object.entries(fields).map(([key,node])=>[key,node.value]))});
    if(!current())return;
    review.close();ctx.status('Design review recorded for the saved revision.');
    await onComplete?.();
   }catch(problem){if(current()){message(error,problem);record.disabled=false;}else throw problem;}
  }),{disabled:true});
  mode.onchange=donor.onchange=()=>void draw();
  review.append(record);review.showModal();await draw();
 }
 async function inspectSeams(){
  const saved=await savedReviewProject();if(!saved)return;
  const {project,revision}=saved,generation=++reviewGeneration;
  const report=(await tool('npc_inspect',{projectId:project.id,revision,view:'construction'})).structuredContent;
  if(generation!==reviewGeneration||state.project!==project||state.revision!==revision||state.dirty)return;
  header(review,'Inspect model seams');
  const error=e('p',{class:'note'}),image=e('img',{hidden:true,alt:'Resting model surfaces and fitted joins'});
  review.append(e('p',{class:'note',text:`${report.connections} fitted connections. ${report.unconnectedDonorCuts} unconnected donor cut boundaries to inspect. Cuts may be covered by armour. Check the visible surfaces from every angle.`}),error);
  const buttons=e('div',{class:'actions'});review.append(buttons,image);
  let request=0;
  async function show(part){
   const ticket=++request;
   const current=()=>review.open&&generation===reviewGeneration&&ticket===request&&state.project===project&&state.revision===revision&&!state.dirty;
   try{
    const result=await tool('npc_preview',{projectId:project.id,revision,rest:true,...part?{focusPart:part}:{},views:['front','side','back'],samples:1,size:320});
    if(current()){showModelPreview(image,result);error.textContent='';}
   }catch(problem){if(current())message(error,problem);}
  }
  buttons.append(b('Whole model',safe(()=>show())));
  for(const part of report.parts)buttons.append(b(`${part.name} (${part.openings.length})`,safe(()=>show(part.partId))));
  review.showModal();await show();
 }
 async function equipSelected(){
  const part=ctx.selected(),project=state.project,actor=state.npcEquipmentActor;
  if(!part||!actor)throw new Error('Choose a worn item and a fitted body motion driver.');
  const snapshot=JSON.stringify(project);
  const fit=await ctx.api('npc-fit-equipment',{project:JSON.parse(snapshot),part:part.id,actor,size:state.npcEquipmentSize??.85});
  if(state.project!==project||ctx.selected()!==part||state.npcEquipmentActor!==actor||JSON.stringify(project)!==snapshot){
   ctx.status('The model changed while fitting. Select a part and try again.',true);return;
  }
  ctx.change(()=>{project.parts[project.parts.indexOf(part)]=fit.part;});
  ctx.status('Native worn alignment restored. The item now follows this body’s weapon joint and actions.');
 }
 function render(){
  const npc=(state.project?.kind??document.body.dataset.workspace)==='npc';bar.hidden=!npc;if(!npc)return;bar.replaceChildren(e('h3',{text:'Kitbash a custom NPC'}),e('div',{class:'actions'},b('Start kitbash',safe(startBlank),{id:'npc-start-blank'}),b('Add minor detail',safe(()=>openShape()),{id:'npc-create-shape',disabled:!state.project}),b('Edit detail shape',safe(()=>openShape(ctx.selected())),{id:'npc-edit-shape',disabled:!ctx.selected()?.shape}),b('Bind selected part',safe(bindSelected),{disabled:!state.project}),b('Inspect seams',safe(inspectSeams),{id:'npc-inspect-seams',disabled:!state.project}),b('Compare with donor',safe(compare),{id:'npc-compare-design',disabled:!state.project})));
  if(state.project){const p=state.project,intent=e('select',{'aria-label':'NPC design intent'},e('option',{value:'custom',text:'Custom design',selected:p.design?.intent==='custom'}),e('option',{value:'variant',text:'Source variant',selected:p.design?.intent!=='custom'}));intent.onchange=()=>ctx.change(()=>{p.design={...p.design,intent:intent.value,brief:p.design?.brief??''};});bar.append(e('p',{class:'note',text:'Build the character with native pieces from several donors. Preserve their detail, reshape the joins and paint the assembly. Generated shapes are for minor additions.'}),intent);const fit=input(bar,'Rig fitting scale',state.npcRigScale??1,{min:.1,max:10,step:.05});fit.onchange=()=>{const value=Number(fit.value);if(Number.isFinite(value)&&value>=.1&&value<=10)state.npcRigScale=value;};const brief=e('textarea',{rows:2,value:p.design?.brief??'','aria-label':'NPC design brief',placeholder:'Silhouette, anatomy, outfit, equipment and motion.'});brief.onchange=()=>ctx.change(()=>{p.design={...p.design,intent:p.design?.intent??'custom',brief:brief.value};});bar.append(brief);
   const selected=ctx.selected(),origin=selected?.geometrySource??selected?.source;
   if(origin?.kind==='item'&&['male','female'].includes(origin.variant)){
    if(state.npcEquipmentPart!==selected.id){state.npcEquipmentPart=selected.id;state.npcEquipmentSize=selected.equipment?.size??.85;state.npcEquipmentActor=selected.equipment?.actorPartId;}
    const actors=p.parts.filter(part=>part.binding&&part.source.kind==='npc'&&!part.parentId&&!part.equipment&&part.id!==selected.id&&part.rotation.every(n=>n===0)&&part.scale.every(n=>n===1)),actor=actors.find(a=>a.id===(state.npcEquipmentActor??selected.equipment?.actorPartId))??actors[0];state.npcEquipmentActor=actor?.id;
    const driver=field(bar,'Equipment body',e('select',{'aria-label':'Equipment body'},...actors.map(a=>e('option',{value:a.id,text:a.name,selected:a===actor}))));driver.onchange=()=>state.npcEquipmentActor=driver.value;
    const size=input(bar,'Native equipment size',state.npcEquipmentSize??selected.equipment?.size??.85,{min:.1,max:2,step:.05});size.onchange=()=>{state.npcEquipmentSize=Number(size.value);};
    bar.append(b('Equip on native rig',safe(equipSelected),{id:'npc-equip-native',disabled:!actor}),e('p',{class:'note',text:'Restores native worn alignment and keeps the paint. The item follows the body’s weapon joint, including new actions. Equip before attaching decorations.'}));
   }
  }
 }
 return {render,openShape,compare,inspectSeams,equipSelected};
}
