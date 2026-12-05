import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import contract from './npc-mcp.cjs';
import {newProject,makePart,validateProject,NPC_STATS,NPC_NUMBERS,NPC_FLAGS} from './shared/project.mjs';
import {assemble,bounds,validateMesh,extract,worldPoint} from './shared/mesh.mjs';
import {describeParts} from './shared/parts.mjs';
import {collectPaintPalette,colourHex,PAINT_PRESETS} from './shared/paint.mjs';
import {analyseDrops,gameplayWarnings} from './shared/data.mjs';
import {compileMotion,hasOwnMotion,sampleVertexFrame,npcMotionRoles,motionSequence} from './shared/motion.mjs';
import {connectionOpenings} from './shared/sculpt.mjs';
import {pluginZip,simplifyMotionFrames} from './export.mjs';
import {applyNpcPlan,partFor,selectFaces,choose,fail,resolveNpcRole} from './npc-plan.mjs';
import {SHAPE_PRESETS} from './shared/shapes.mjs';
import {npcGuide} from './npc-guide.mjs';
import {rigFingerprint} from './shared/animation-rig.mjs';
import {npcDesignReview} from './shared/npc-design.mjs';

const result=data=>({structuredContent:data,content:[{type:'text',text:JSON.stringify(data)}]});
const norm=value=>String(value).toLowerCase().trim();
export function createNpcAgent({cache,store,allocate,prepare,compile,cacheForProject=()=>cache,animations=()=>[],resolveAnimation}){
 const directory=path.join(store.directory,'npc-agent'),reviewDirectory=path.join(directory,'reviews'),artifactDirectory=path.join(directory,'artifacts');
 const editor={tabId:`creator-${randomUUID()}`,label:'NPC agent workspace',mode:'agent',variant:'body'};
 const save=(project,revision)=>store.save(project,revision,editor);
 const designReview=p=>npcDesignReview(p,s=>cache.describe(s.kind,s.id,s.variant));
 const reviewFile=id=>path.join(reviewDirectory,id+'.json');
 const readReview=id=>{try{return JSON.parse(fs.readFileSync(reviewFile(id),'utf8'));}catch{return null;}};
 function writeReview(id,data){
  // Old previews can finish after an awaited renderer import. A review must
  // never replace evidence already recorded for a newer saved revision.
  read({projectId:id,revision:data.revision});
  fs.mkdirSync(reviewDirectory,{recursive:true});
  const file=reviewFile(id),temp=`${file}.${randomUUID()}.tmp`;
  try{fs.writeFileSync(temp,JSON.stringify(data),{mode:0o600});fs.renameSync(temp,file);}
  finally{fs.rmSync(temp,{force:true});}
 }
 const donorKey=s=>`${s.kind}/${s.id}/${s.variant}`;
 const comparedDonor=(evidence,diagnostic)=>{const main=diagnostic.contributors[0];return main?!!evidence?.comparisons?.[donorKey(main)]:!!evidence?.comparison;};
 const motionReview=(p,revision,evidence=readReview(p.id))=>{
  const required=npcMotionRoles(p),missing=required.filter(role=>evidence?.revision!==revision||!evidence.reviews?.[role]?.fullTimeline||evidence.reviews[role].samplingVersion!==4);
  return {required,missing,complete:missing.length===0,samplingVersion:4};
 };
 function exportReview(p,revision,diagnostic,evidence){
  const current=evidence?.revision===revision?evidence:null,blockers=[];
  const motions=motionReview(p,revision,current);
  if(p.design.intent==='custom'){
   if(!comparedDonor(current,diagnostic)||!current?.approval)blockers.push({code:'DESIGN_REVIEW_REQUIRED',message:'Compare the saved NPC with its donor, then record design-review notes for this revision.'});
   if(!motions.complete)blockers.push({code:'MOTION_REVIEW_REQUIRED',message:'Review the complete animation for each configured action with npc_preview format=animation.',motionReview:motions});
  }
  if(!Object.keys(current?.reviews??{}).length)blockers.push({code:'VISUAL_REVIEW_REQUIRED',message:'Call npc_preview for this saved revision and inspect its image before exporting.'});
  return {blockers,motions};
 }
 function requireReview(input){
  const saved=store.read(input.id),p=validateProject(input);
  if(JSON.stringify(saved.project)!==JSON.stringify(p))fail('SAVE_BEFORE_REVIEW','Save the current custom NPC, then compare and review that revision.');
  const diagnostic=designReview(p),evidence=readReview(p.id);
  if(diagnostic.requiresGeometryChanges)fail('CUSTOM_DESIGN_UNFINISHED',diagnostic.next,{designReview:diagnostic});
  const blocker=exportReview(p,saved.revision,diagnostic,evidence).blockers[0];
  if(blocker)fail(blocker.code,blocker.message,blocker.motionReview?{motionReview:blocker.motionReview}:undefined);
  return evidence;
 }
 function asset(kind,query){const numeric=/^(?:(?:npc|item):)?(\d+)$/.exec(query),q=numeric?numeric[1]:query,rows=cache.search(kind,q,0,{unique:false,creaturesOnly:false,references:kind==='item'}).rows;return choose(rows,q,kind);}
 const source=(kind,query,variant)=>{const row=asset(kind,query);return cache.describe(kind,row.id,variant??(kind==='npc'?'body':'inventory'));};
 function sequence(project,part,query,movementSource){
  if(query===-1||query==='-1')return -1;
  const original={actorKind:part?.source.kind==='item'?'player':'npc',gender:'female',npcId:part?.source.kind==='npc'?part.source.id:project.baseId},donor=movementSource?(movementSource==='player'?{actorKind:'player',gender:'female',npcId:-1}:{actorKind:'npc',gender:'female',npcId:asset('npc',movementSource).id}):original;
  const rows=cacheForProject(project).movementChoices(String(query).replace(/^seq:/,''),0,{actor:donor.actorKind,npcId:donor.npcId}).rows,id=choose(rows,String(query).replace(/^seq:/,''),'compatible movement').id;
  if(movementSource){const base=cache.animationEditorSource(original),candidate=cache.animationEditorSource(donor,id);if(base.rig?.weighted||candidate.rig?.weighted||rigFingerprint(base.channels)!==rigFingerprint(candidate.channels))fail('INCOMPATIBLE_RIG','The movement donor does not use the same complete classic transform base. Use this part’s source movements or bind it to a matching rig first.');}
  return id;
 }
 const context={asset,source,sequence,readProject:(projectId,revision)=>read({projectId,revision}).project,sourceAnimations:s=>newProject('template','npc',s,{definition:58000,modelBase:1100000},cache.info.name).animations,
  assertEquipmentRig(part){const body=cache.animationEditorSource({actorKind:'npc',npcId:part.source.id}),player=cache.animationEditorSource({actorKind:'player',gender:'female'});if(rigFingerprint(body.channels)!==rigFingerprint(player.channels))fail('INCOMPATIBLE_RIG','Native worn-item alignment requires a matching complete classic player rig.');},
  trajectory(ref){
   const npcId=asset('npc',ref.source).id,s=cache.animationEditorSource({actorKind:'npc',npcId},ref.sequence),channel=s.channels[ref.channel];
   if(channel?.type!==1||s.nativeSource)fail('INVALID_PATH_CHANNEL','Choose a classic translation channel from npc_source view=rig.');
   const times=[];let duration=0;for(const f of s.frames){times.push(duration);duration+=f.duration;}
   const start=ref.startMs,end=ref.endMs??duration;if(end<=start||end>duration)fail('INVALID_PATH_RANGE','Keep the reference range inside its native timeline.');
   const at=time=>{let i=times.findLastIndex(t=>t<=time);i=Math.max(0,i);const a=s.frames[i].values[ref.channel],b=s.frames[i+1]?.values[ref.channel]??a,t=Math.min(1,(time-times[i])/s.frames[i].duration);return a.map((n,k)=>n+(b[k]-n)*t);};
   const first=at(start),last=at(end),rows=new Map();
   for(const t of [start,...times.filter(t=>t>start&&t<end),end]){const ratio=(t-start)/(end-start),value=at(t),time=Math.round(ref.durationMs*ratio/20)*20,position=value.map((n,a)=>ref.axes.includes('xyz'[a])?(n-first[a]-(ref.close?(last[a]-first[a])*ratio:0))*ref.scale[a]:0);if(ref.airborne)position[1]=Math.min(0,position[1]);rows.set(time,{time,position,rotation:[0,0,0],scale:[1,1,1]});}
   return {keys:[...rows.values()],reference:{npcId,sequence:ref.sequence,channel:ref.channel,startMs:start,endMs:end}};
  },
  savedAnimation(project,id,clip){
   if(!resolveAnimation)fail('ANIMATION_PROVIDER_UNAVAILABLE','Enable the optional Animation Editor to use a saved clip. Native NPC movements work independently.');
   const resolved=resolveAnimation(id);if(resolved.actorKind!=='npc'||resolved.npcId!==project.baseId)fail('INCOMPATIBLE_RIG','The saved animation must use this NPC template rig.',{npcId:project.baseId});
   if(String(clip)!=='self'&&String(clip)!==String(resolved.sequenceId)&&String(clip)!==id)fail('INVALID_ANIMATION','Use clip=self with savedProjectId, or pass its returned sequenceId.');
   project.animationDependencies=project.animationDependencies.filter(d=>d.projectId!==id);project.animationDependencies.push({projectId:id,sequenceId:resolved.sequenceId,pluginName:resolved.pluginName});return resolved.sequenceId;
  }};
 function read(args){const saved=store.read(args.projectId);if(saved.project.kind!=='npc')fail('WRONG_PROJECT_KIND','Choose an NPC Creator project.');if(args.revision&&saved.revision!==args.revision)fail('REVISION_CONFLICT','The NPC changed. No edits were applied.',{projectId:args.projectId,revision:saved.revision,unchanged:true});return saved;}
 const partSummary=part=>({id:part.id,name:part.name,source:part.source,geometrySource:part.geometrySource,equipment:part.equipment,shape:part.shape,binding:part.binding,role:part.role,visible:part.visible,parentId:part.parentId,rigMode:part.rigMode,position:part.position,rotation:part.rotation,scale:part.scale,pivot:part.pivot,mirror:part.mirror,pair:part.pair,bindLabel:part.bindLabel,bindBone:part.bindBone,vertices:part.mesh.vertices.length,faces:part.mesh.faces.length,bounds:bounds(part.mesh),connection:!!part.mesh.vertexLinks,motion:{mode:part.motion.mode,speed:part.motion.speed,phase:part.motion.phase,strength:part.motion.strength,sequences:part.motion.sequences,roleSettings:part.motion.roleSettings,keyCounts:Object.fromEntries(Object.entries(part.motion.keys).map(([role,keys])=>[role,keys.length]))}});
 function summary(saved,{draft=false}={}){const p=saved.project;return {projectId:p.id,revision:saved.revision,name:p.name,designReview:designReview(p),motionReview:motionReview(p,draft?null:saved.revision),motionPaths:Object.entries(p.motionPaths??{}).map(([role,path])=>({role,keys:path.keys.length,durationMs:path.keys.at(-1).time,reference:path.reference})),jointOverlays:Object.entries(p.motionJoints??{}).map(([role,layers])=>({role,layers:layers.length})),templateId:p.baseId,cache:p.cache,ids:p.ids,partCount:p.parts.length,parts:p.parts.slice(0,30).map(partSummary),animations:p.animations,attacks:p.attacks,attackMode:p.attackMode,dependencies:p.animationDependencies,reviewUrl:`/?view=npc&project-id=${p.id}`,workspaceUrl:`/npc-agent?project-id=${p.id}`,next:'Inspect parts/gameplay, apply npc_edit plans, preview the saved revision, validate, then export.'};}
 function regions(mesh){return describeParts(mesh).map(({faces,...region})=>({...region,faceCount:faces.length,bounds:bounds(extractRegion(mesh,faces))}));}
 function construction(p){
  const edgeKey=(a,b)=>a<b?`${a}/${b}`:`${b}/${a}`,donors=new Map(),parts=[];
  for(const part of p.parts.filter(p=>p.visible&&!p.mesh.vertexLinks)){
   const origin=part.geometrySource??part.source,mapping=part.mesh.geometryVertices??part.mesh.sourceVertices;let nativeEdges;
   if(origin.region!=='generated'&&!part.shape){const key=donorKey(origin);if(!donors.has(key)){const edges=new Map();for(const f of cache.describe(origin.kind,origin.id,origin.variant).mesh.faces)for(let i=0;i<3;i++){const k=edgeKey(f[i],f[(i+1)%3]);edges.set(k,(edges.get(k)??0)+1);}donors.set(key,edges);}nativeEdges=donors.get(key);}
   const openings=connectionOpenings(p.parts,part.id).map((o,index)=>{const points=o.vertices.map(i=>worldPoint(part.mesh.vertices[i],part,p.parts)),cutEdges=o.edges.filter(([a,b])=>nativeEdges?.get(edgeKey(mapping?.[a]??a,mapping?.[b]??b))>1).length;return {index,vertices:o.vertices.length,cutEdges,kind:cutEdges?'donor-cut':'native-or-authored-boundary',bounds:bounds({vertices:points}),center:[0,1,2].map(a=>points.reduce((n,v)=>n+v[a],0)/points.length)};});
   if(openings.length)parts.push({partId:part.id,name:part.name,openings});
  }
  return {connections:p.parts.filter(p=>p.visible&&p.mesh.vertexLinks).length,unconnectedDonorCuts:parts.reduce((n,p)=>n+p.openings.filter(o=>o.cutEdges).length,0),parts,notes:['Donor cuts can expose missing body surfaces. Inspect these parts at rest from the front, side and back, then during every action.','An open boundary may be hidden under armour or intentionally open. This report does not certify visible continuity.']};
 }
 function extractRegion(mesh,faces){const ids=new Set(faces.flatMap(i=>mesh.faces[i].slice(0,3)));return {vertices:[...ids].map(i=>mesh.vertices[i])};}
 function geometry(part,args,sourceRegions){const selected=[...selectFaces(part,args.selection,sourceRegions)],ids=selected.slice(args.offset,args.offset+args.limit),vertices=[...new Set(ids.flatMap(i=>part.mesh.faces[i].slice(0,3)))];return {partId:part.id,coordinates:'Part-local native model units; positive Y points down.',offset:args.offset,totalFaces:selected.length,nextOffset:args.offset+ids.length<selected.length?args.offset+ids.length:null,totalVertices:part.mesh.vertices.length,faces:ids.map(i=>({index:i,vertices:part.mesh.faces[i].slice(0,3),colour:part.mesh.faces[i][3],hex:colourHex(part.mesh.faces[i][3]),alpha:part.mesh.alpha?.[i]??0,textureId:part.mesh.textures?.[i]??-1,textureCoord:part.mesh.textureCoords?.[i]??-1,faceLabel:part.mesh.faceLabels?.[i]??-1})),vertices:vertices.map(i=>({index:i,position:part.mesh.vertices[i],label:part.mesh.skins?.[i]??-1,bones:part.mesh.bones?.[i]??[],weights:part.mesh.weights?.[i]??[],link:part.mesh.vertexLinks?.[i]}))};}
 function guide(){return npcGuide({contract,numbers:NPC_NUMBERS,flags:NPC_FLAGS,stats:NPC_STATS,palettes:PAINT_PRESETS});}
 function artifactFile(projectId,filename){store.file(projectId);if(!/^(?:[a-f0-9]{20}-(?:plugin|project)\.(?:zip|json)|[a-f0-9]{20}-preview-v[234]-(?:idle|walk|run|attack|block|death|attack-[a-zA-Z0-9-]{1,80})-(?:front|side|back|perspective)(?:-focus-[a-f0-9]{8})?(?:-[a-f0-9]{16})?\.png)$/.test(filename))fail('INVALID_ARTIFACT','Use an artifact URI returned by npc_export or npc_preview.');const file=path.join(artifactDirectory,projectId,filename);if(!fs.existsSync(file))fail('ARTIFACT_NOT_FOUND','Artifact expired or is missing. Export the revision again.');return file;}
 function artifact(p,revision,format,bytes){const dir=path.join(artifactDirectory,p.id);fs.mkdirSync(dir,{recursive:true});const filename=`${revision}-${format}.${format==='plugin'?'zip':'json'}`,file=path.join(dir,filename);fs.writeFileSync(file,bytes,{mode:0o600});let total=0;for(const [i,row]of fs.readdirSync(dir).filter(n=>/^[a-f0-9]{20}-(?:plugin|project)\.(zip|json)$/.test(n)).map(name=>({name,stat:fs.statSync(path.join(dir,name))})).sort((a,b)=>b.stat.mtimeMs-a.stat.mtimeMs).entries()){total+=row.stat.size;if(i>=8||total>64*1024*1024)fs.rmSync(path.join(dir,row.name));}return {path:file,url:`/api/npc-artifacts/${p.id}/${filename}`,mcpUri:`npc://artifact/${p.id}/${filename}`,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};}
 function previewArtifact(p,revision,role,view,bytes,focus){const sha256=createHash('sha256').update(bytes).digest('hex');const dir=path.join(artifactDirectory,p.id),filename=`${revision}-preview-v4-${role.replace(':','-')}-${view}${focus?'-focus-'+createHash('sha256').update(focus).digest('hex').slice(0,8):''}-${sha256.slice(0,16)}.png`;fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,filename),bytes,{mode:0o600});let total=0;for(const [i,row]of fs.readdirSync(dir).filter(n=>/^[a-f0-9]{20}-preview-v[234]-.*\.png$/.test(n)).map(name=>({name,stat:fs.statSync(path.join(dir,name))})).sort((a,b)=>b.stat.mtimeMs-a.stat.mtimeMs).entries()){total+=row.stat.size;if(i>=48||total>64*1024*1024)fs.rmSync(path.join(dir,row.name));}return {path:path.join(dir,filename),url:`/api/npc-artifacts/${p.id}/${filename}`,mcpUri:`npc://artifact/${p.id}/${filename}`,bytes:bytes.length,sha256};}
 async function call(name,input){try{
  const args=contract.parseCall(name,input);
  if(name==='npc_guide')return result(guide());
  if(name==='npc_shapes')return result({shapes:SHAPE_PRESETS,units:'Native model units; +Y down. Shape sizes are full extents. Loft station radii are half-width/depth in a section perpendicular to its path.',workflow:'Kitbash the main character from selected native donor parts. Use shapes for minor details such as jewellery, trims or simple fittings. Regeneration replaces sculpted edits and can be undone through project history.'});
  if(name==='npc_search'){
   let found;if(args.kind==='project'||args.kind==='animation'){const rows=(args.kind==='project'?store.list().filter(p=>p.kind==='npc'):animations()).filter(p=>!p.error&&norm(p.name+' '+p.id).includes(norm(args.query)));found={rows:rows.slice(args.offset,args.offset+args.limit),total:rows.length};}
   else if(args.kind==='motion'){
    if(args.part&&!args.projectId)fail('PROJECT_REQUIRED','Supply projectId to find movements for a part.');
    if(!args.projectId&&!args.movementSource)fail('MOVEMENT_DONOR_REQUIRED','Supply projectId or movementSource. Use npc_source view=motions for a native NPC.');
    const p=args.projectId?read(args).project:null,part=args.part?partFor(p,args.part):null;
    const donor=args.movementSource?(args.movementSource==='player'?{actor:'player',npcId:-1}:{actor:'npc',npcId:asset('npc',args.movementSource).id}):
     {actor:part?.source.kind==='item'?'player':'npc',npcId:part?.source.kind==='npc'?part.source.id:p.baseId};
    found=(p?cacheForProject(p):cache).movementChoices(args.query,args.offset,{...donor,category:args.movementCategory});
   }
   else if(args.kind==='texture')found=cache.textureCatalog(args.query,args.offset);
   else found=cache.search(args.kind==='graphic'?'effect':args.kind,args.query,args.offset,{unique:false,creaturesOnly:false,references:args.kind==='item'});
   const rows=found.rows.slice(0,args.limit);return result({...found,rows,offset:args.offset,nextOffset:args.offset+rows.length<found.total?args.offset+rows.length:null,next:'Use an exact returned id. Inspect npc_source before selecting anatomy or rig-dependent movements.'});
  }
  if(name==='npc_source'){
   const s=source(args.kind,args.source,args.variant),part={id:'source',name:s.name,mesh:s.mesh,pivot:[0,0,0]};
   if(args.view==='rig'){if(s.kind!=='npc')fail('COMPLETE_ACTOR_REQUIRED','Inspect the complete NPC actor rig.');const data=cache.animationEditorSource({actorKind:'npc',npcId:s.id},args.sequence??-1);return result({sourceId:s.id,sequence:data.sourceSequenceId,signature:rigFingerprint(data.channels),durationMs:data.frames.reduce((n,f)=>n+f.duration,0),total:data.channels.length,vertexGroups:[...new Set(s.mesh.skins??[])].filter(n=>n>=0).sort((a,b)=>a-b).slice(args.offset,args.offset+args.limit).map(label=>{const vertices=s.mesh.vertices.filter((_,i)=>s.mesh.skins[i]===label);return {label,vertices:vertices.length,bounds:bounds({vertices}),center:[0,1,2].map(a=>vertices.reduce((n,v)=>n+v[a],0)/vertices.length)};}),channels:data.channels.slice(args.offset,args.offset+args.limit).map((c,i)=>({index:args.offset+i,...c})),note:'Translation channels can supply whole-character paths across different rigs. Joint movement still requires a compatible complete rig.'});}
   if(args.view==='preview'){
    const {animationContactSheet,animationPlayback}=await import('./animation-observation.mjs'),mesh=args.selection?extract(s.mesh,[...selectFaces(part,args.selection,s.parts)]):structuredClone(s.mesh),texture=id=>{const t=cache.texture(id);return {...t,rgba:Buffer.from(t.frames[0],'base64'),rgbaFrames:t.frames.map(f=>Buffer.from(f,'base64'))};};let clip;
    if(args.sequence!==undefined){if(s.kind!=='npc'||s.variant!=='body')fail('COMPLETE_ACTOR_REQUIRED','Preview equipment movement on a complete NPC actor rig. Standalone item meshes omit the body pivots.');const id=sequence({baseId:s.id},{source:s},args.sequence,args.movementSource),native=cache.sample(s.mesh,id);clip={...native,mesh,frames:native.frames.map(f=>({...f,vertices:mesh.sourceVertices?mesh.sourceVertices.map(i=>f.vertices[i]):f.vertices,alpha:mesh.sourceFaces&&f.alpha?mesh.sourceFaces.map(i=>f.alpha[i]):f.alpha}))};}
    if(args.format==='animation'&&!clip)fail('NO_MOTION','Choose a discovered sequence for source animation playback.');
    const times=clip?Array.from({length:args.samples},(_,i)=>args.samples===1?0:Math.round((clip.duration-20)*i/(args.samples-1)/20)*20):[0],frames=clip?times.map(t=>sampleVertexFrame(clip,t,args.loop)):[{vertices:mesh.vertices,alpha:mesh.alpha,colours:mesh.faces.map(f=>f[3])}],sheet=args.format==='animation'?animationPlayback({mesh,clip,loop:args.loop,view:args.views[0],size:args.size,texture}):animationContactSheet({mesh,frames,times,views:args.views,size:args.size,rig:{joints:[]},texture}),metadata={kind:s.kind,id:s.id,name:s.name,variant:s.variant,selection:args.selection??null,sequence:args.sequence,durationMs:clip?.duration,times:sheet.times??times,format:args.format,vertices:mesh.vertices.length,faces:mesh.faces.length,width:sheet.width,height:sheet.height};
    return {structuredContent:metadata,content:[{type:'text',text:JSON.stringify(metadata)},{type:'image',mimeType:'image/png',data:sheet.png.toString('base64')}]};
   }
   if(args.view==='geometry')return result(geometry(part,args,s.parts));
   if(args.view==='drops'){if(args.kind!=='npc')fail('WRONG_ASSET_KIND','Drop tables belong to NPCs.');return result(cache.dropTable(s.id));}
   if(args.view==='motions'){const found=cache.movementChoices('',args.offset,{actor:args.kind==='npc'?'npc':'player',npcId:s.id}),rows=found.rows.slice(0,args.limit);return result({sourceId:s.id,attacks:args.kind==='npc'?cache.attackChoices(s.id):undefined,...found,rows,offset:args.offset,nextOffset:args.offset+rows.length<found.total?args.offset+rows.length:null});}
   return result({kind:s.kind,id:s.id,name:s.name,variant:s.variant,bounds:bounds(s.mesh),vertices:s.mesh.vertices.length,faces:s.mesh.faces.length,regionNotice:'Region names are inferred from the native rig and can mislabel wings, clothing or equipment. Inspect their bounds and geometry before use.',regions:s.parts.map(({faces,...r})=>({...r,inferred:true,faceCount:faces.length,bounds:bounds(extractRegion(s.mesh,faces))})),rig:{labels:[...new Set(s.mesh.skins??[])].filter(n=>n>=0),bones:[...new Set((s.mesh.bones??[]).flat())]},palette:collectPaintPalette([part]),fields:s.fields,gameplay:s.gameplay,combat:s.combat,warnings:s.warnings});
  }
  if(name==='npc_create'){const s=source('npc',args.template,'body'),p=newProject(`creation-${randomUUID().slice(0,8)}`,'npc',s,allocate(),cache.info.name);p.name=args.name;p.design={intent:args.intent,brief:args.brief};if(args.appearance==='blank'){p.parts[0].visible=false;p.parts[0].name=`Rig reference: ${s.name}`;const placeholder=makePart({kind:'npc',id:s.id,variant:'body',name:'Assemble donor pieces here',mesh:{vertices:[[-4,0,0],[4,0,0],[0,-8,0]],faces:[[0,1,2,43098]]}},'body','generated');placeholder.placeholder=true;placeholder.motion.mode='still';p.parts.push(placeholder);}const plan=applyNpcPlan(validateProject(p),args.operations,context);return result({...summary(save(prepare(plan.project),null)),applied:plan.events,aliases:plan.aliases});}
  if(name==='npc_import'){
   let p=validateProject(args.project);if(p.kind!=='npc')fail('WRONG_PROJECT_KIND','Import an NPC Creator project.');let expected=null;
   if(args.replace){if(!args.projectId||!args.revision)fail('INVALID_ARGUMENTS','Replacement requires projectId and the current revision.');const current=read(args);p.id=current.project.id;p.ids=current.project.ids;expected=current.revision;}
   else {p.id=`creation-${randomUUID().slice(0,8)}`;p.ids=allocate();}
   if(p.cache!==cache.info.name)p.warnings.push(`Imported from ${p.cache}. Verify donor rigs against ${cache.info.name}.`);
   return result(summary(save(prepare(p),expected)));
  }
  const saved=read(args),p=saved.project;
  if(name==='npc_inspect'){
   if(args.view==='construction')return result({projectId:p.id,revision:saved.revision,...construction(p)});
   if(args.view==='project')return result(saved);
   if(args.view==='history')return result({projectId:p.id,revision:saved.revision,versions:store.history(p.id)});
   if(args.view==='drops'){
    const mode=p.drops.mode,table=mode==='borrow'?cache.dropTable(p.drops.sourceId):mode==='custom'?analyseDrops(p.drops):null;
    return result({projectId:p.id,revision:saved.revision,mode,table});
   }
   if(args.view==='motion'){
    const required=npcMotionRoles(p),role=args.role;
    if(!role)return result({projectId:p.id,revision:saved.revision,...motionReview(p,saved.revision),animations:p.animations,attacks:p.attacks.map(({id,name})=>({id,name,role:`attack:${id}`}))});
    if(!Object.hasOwn(p.animations,role)&&!p.attacks.some(a=>`attack:${a.id}`===role))fail('INVALID_ROLE','Choose a standard action or a returned attack id.');
    const parts=args.part?[partFor(p,args.part)]:p.parts.slice(args.offset,args.offset+args.limit);
    const attack=p.attacks.find(a=>`attack:${a.id}`===role);
    return result({projectId:p.id,revision:saved.revision,role,configured:required.includes(role),defaultSequence:p.animations[role]??null,
     transition:p.motionTransitions?.[role]??null,grounding:p.motionGrounding?.[role]??null,path:p.motionPaths?.[role]??null,joints:p.motionJoints?.[role]??[],
     total:p.parts.length,nextOffset:!args.part&&args.offset+parts.length<p.parts.length?args.offset+parts.length:null,
     parts:parts.map(part=>({partId:part.id,name:part.name,mode:part.motion.mode,visible:part.visible,parentId:part.parentId,
      motionDriver:part.equipment?.actorPartId??null,sequence:part.mesh.vertexLinks?-1:motionSequence(p,part,role),sequenceOverride:part.motion.sequences?.[role]??-1,
      movementSource:part.motion.movementSources?.[role]??null,timing:part.motion.roleSettings?.[role]??null,keys:part.motion.keys?.[role]??[],attackOverride:attack?.parts[part.id]??null}))});
   }
   if(args.view==='gameplay')return result({projectId:p.id,revision:saved.revision,name:p.name,examine:p.examine,members:p.members,settings:p.settings,namedStats:Object.fromEntries(NPC_STATS.flatMap((name,i)=>name==='Unused'?[]:[[name,p.settings.stats[i]]])),animations:p.animations,attacks:p.attacks,attackMode:p.attackMode,drops:p.drops,dropAnalysis:analyseDrops(p.drops),warnings:gameplayWarnings(p)});
   if(['geometry','openings'].includes(args.view)){if(!args.part)fail('INVALID_ARGUMENTS','Choose a part from npc_inspect summary.');const part=partFor(p,args.part);return result({projectId:p.id,revision:saved.revision,...(args.view==='geometry'?geometry(part,args):{partId:part.id,openings:connectionOpenings(p.parts,part.id).map((opening,index)=>{const points=opening.vertices.map(i=>worldPoint(part.mesh.vertices[i],part,p.parts));return {index,...opening,points,center:[0,1,2].map(a=>points.reduce((sum,v)=>sum+v[a],0)/points.length),bounds:bounds({vertices:points}),perimeter:points.reduce((sum,v,i)=>sum+Math.hypot(...v.map((n,a)=>n-points[(i+1)%points.length][a])),0)};})})});}
   if(args.view==='parts'){const selected=args.part?[partFor(p,args.part)]:p.parts.slice(args.offset,args.offset+args.limit);return result({projectId:p.id,revision:saved.revision,total:p.parts.length,parts:selected.map(part=>({...partSummary(part),motion:part.motion,regions:regions(part.mesh),palette:collectPaintPalette([part])}))});}
   return result(summary(saved));
  }
  if(name==='npc_edit'){const plan=applyNpcPlan(p,args.operations,context),project=prepare(plan.project);return result({...summary(args.dryRun?{project,revision:saved.revision}:save(project,saved.revision),{draft:args.dryRun}),applied:plan.events,aliases:plan.aliases,dryRun:args.dryRun,unchanged:args.dryRun});}
  if(name==='npc_validate'){
   const diagnostic=designReview(p),base={projectId:p.id,revision:saved.revision,designReview:diagnostic};
   if(diagnostic.requiresGeometryChanges)return result({...base,exportReady:false,pluginExportReady:false,errors:[{code:'CUSTOM_DESIGN_UNFINISHED',message:diagnostic.next}]});
   try{
    const compiled=compile(p),review=exportReview(p,saved.revision,diagnostic,readReview(p.id));
    return result({...base,...compiled.summary,exportReady:true,pluginExportReady:!review.blockers.length,exportBlockers:review.blockers,motionReview:review.motions,gameplayWarnings:gameplayWarnings(p),dropAnalysis:analyseDrops(p.drops),dependencies:p.animationDependencies});
   }catch(error){return result({...base,exportReady:false,pluginExportReady:false,errors:[{code:error.code??'VALIDATION_ERROR',message:error.message,...error.details}]});}
  }
  if(name==='npc_compare'){
   const diagnostic=designReview(p),largest=diagnostic.contributors[0],donor=args.source?source(args.sourceKind,args.source,args.variant):largest?cache.describe(largest.kind,largest.id,largest.variant):cache.describe('npc',p.baseId);
   const {animationContactSheet}=await import('./animation-observation.mjs'),edited=assemble(p.parts,'body'),mesh=assemble([{id:'source',mesh:donor.mesh},{id:'edited',mesh:edited}]),faceCount=donor.mesh.faces.length;
   const makeFrame=subject=>({vertices:mesh.vertices,alpha:mesh.faces.map((_,i)=>i<faceCount?(subject==='source'?(donor.mesh.alpha?.[i]??0)>128?255:0:255):(subject==='edited'?(edited.alpha?.[i-faceCount]??0)>128?255:0:255)),colours:mesh.faces.map(()=>args.mode==='silhouette'?125:65)});
   delete mesh.textures;delete mesh.textureCoords;delete mesh.textureMappings;
   const sheet=animationContactSheet({mesh,frames:[makeFrame('source'),makeFrame('edited')],times:[0,1],views:args.views,size:args.size,flat:args.mode==='silhouette',rig:{joints:[]}}),metadata={projectId:p.id,revision:saved.revision,mode:args.mode,columns:[{index:0,label:`Donor: ${donor.name}`,kind:donor.kind,id:donor.id},{index:1,label:`Edited: ${p.name}`}],sharedScale:true,designReview:diagnostic,width:sheet.width,height:sheet.height,panels:sheet.panels,sha256:createHash('sha256').update(sheet.png).digest('hex')};
   const previous=readReview(p.id),comparison={mode:args.mode,kind:donor.kind,id:donor.id,variant:donor.variant,sha256:metadata.sha256};writeReview(p.id,{...(previous?.revision===saved.revision?previous:{}),revision:saved.revision,comparison,comparisons:{...(previous?.revision===saved.revision?previous.comparisons:{}),[donorKey(donor)]:comparison}});
   return {structuredContent:metadata,content:[{type:'text',text:JSON.stringify(metadata)},{type:'image',mimeType:'image/png',data:sheet.png.toString('base64')}]};
  }
  if(name==='npc_review'){const diagnostic=designReview(p),evidence=readReview(p.id);if(diagnostic.requiresGeometryChanges)fail('CUSTOM_DESIGN_UNFINISHED',diagnostic.next,{designReview:diagnostic});if(evidence?.revision!==saved.revision||!comparedDonor(evidence,diagnostic))fail('SOURCE_COMPARISON_REQUIRED','Call npc_compare with its default largest visible geometry donor and inspect that comparison for this saved revision first.');writeReview(p.id,{...evidence,approval:{notes:args.notes}});return result({projectId:p.id,revision:saved.revision,reviewed:true,notes:args.notes,designReview:diagnostic});}
  if(name==='npc_preview'){
   const proposed=args.operations?applyNpcPlan(p,args.operations,context):null;
   const project=proposed?.project??p,role=proposed?resolveNpcRole(args.role,proposed.aliases):args.role,focus=proposed&&args.focusPart?partFor(project,args.focusPart,proposed.aliases).id:args.focusPart;
   if((args.rest||args.format==='animation')&&args.timeMs!==undefined)fail('INVALID_PREVIEW_TIME','timeMs applies to snapshots of a configured action. Choose a contact sheet and rest=false.');
   const {animationContactSheet,animationPlayback,motionDiagnostics}=await import('./animation-observation.mjs');
   const previewCache=cacheForProject(project),loop=['idle','walk','run'].includes(role),texture=id=>{const t=cache.texture(id);return {...t,rgba:Buffer.from(t.frames[0],'base64'),rgbaFrames:t.frames.map(f=>Buffer.from(f,'base64'))};};let mesh=assemble(project.parts,'body'),frames,times,clip;
   if(!args.rest){
    if(!['idle','walk','run','attack','block','death',...project.attacks.map(a=>`attack:${a.id}`)].includes(role))fail('INVALID_ROLE','Choose an existing movement or named attack.');
    clip=hasOwnMotion(project)?compileMotion(project,previewCache,role):project.animations[role]>=0?previewCache.sample(mesh,project.animations[role]):null;
    if(clip?.frames?.length){mesh=clip.mesh??mesh;clip={...clip,frames:simplifyMotionFrames(clip.frames),duration:clip.duration??clip.frames.reduce((n,f)=>n+f.duration,0)};const count=args.samples;times=Array.from({length:count},(_,i)=>count===1?0:Math.round((clip.duration-20)*i/(count-1)/20)*20);frames=times.map(time=>sampleVertexFrame(clip,time,loop));if(args.timeMs!==undefined){frames=[sampleVertexFrame(clip,args.timeMs,loop)];times=[args.timeMs];}}
   }
   if((args.format==='animation'||args.timeMs!==undefined)&&(!clip||args.rest))fail('NO_MOTION','Choose a configured action for a motion snapshot or continuous playback.');
   if(!frames){frames=[{vertices:mesh.vertices,alpha:mesh.alpha,colours:mesh.faces.map(f=>f[3])}];times=[0];}
   let focusVertices;if(focus){const target=partFor(project,focus);focusVertices=[];let offset=0;for(const part of project.parts.filter(part=>part.visible&&['body','all'].includes(part.variant))){let paired=false,ancestor=part;while(ancestor){paired ||=ancestor.pair;ancestor=project.parts.find(row=>row.id===ancestor.parentId);}const count=part.mesh.vertices.length*(paired?2:1);if(part.id===target.id)focusVertices.push(...Array.from({length:count},(_,i)=>offset+i));offset+=count;}if(!focusVertices.length)fail('HIDDEN_FOCUS','Show the focused part first.');}
   const framing=focusVertices?(clip?.frames??frames).map(frame=>({vertices:focusVertices.map(i=>frame.vertices[i])})):undefined;
   validateMesh(mesh);const animated=args.format==='animation',sheet=animated?animationPlayback({mesh,clip,loop,view:args.views[0],size:args.size,texture,focusVertices}):animationContactSheet({mesh,frames,times,views:args.views,size:args.size,rig:{joints:[]},texture,framing,floorY:0});
   const metadata={projectId:p.id,revision:saved.revision,role:args.rest?'rest':role,focusPart:focus??null,...proposed?{draft:true,applied:proposed.events,aliases:proposed.aliases}:{},format:animated?'animation':'contact-sheet',samplingVersion:4,width:sheet.width,height:sheet.height,panels:sheet.panels,times:sheet.times??times,durationMs:clip?.duration,loop:animated?loop:undefined,frames:sheet.frames,renderer:'Native model evaluation with exported interpolation and a diagnostic CPU rasterizer. Use the game for final rendering.',sha256:createHash('sha256').update(sheet.png).digest('hex')};
   if(animated){if(!proposed)metadata.artifact=previewArtifact(p,saved.revision,role,args.views[0],sheet.png,focus);let at=0;const allTimes=clip.frames.map(f=>{const t=at;at+=f.duration;return t;});metadata.diagnostics=motionDiagnostics(mesh,clip.frames,allTimes,{joints:[]});}
   if(!proposed){
    const previous=readReview(p.id),current=previous?.revision===saved.revision?previous:{},prior=current.reviews?.[metadata.role]??{};
    writeReview(p.id,{...current,revision:saved.revision,reviews:{...current.reviews,[metadata.role]:{...prior,sha256:metadata.sha256,times:metadata.times,views:[...new Set([...(prior.views??[]),...(animated?[args.views[0]]:args.views)])],fullTimeline:animated&&!focus||prior.fullTimeline===true&&prior.samplingVersion===4,samplingVersion:4,...animated&&!focus?{animationSha256:metadata.sha256,durationMs:clip.duration,loop}:{}}}});
   }
   metadata.motionReview=motionReview(project,proposed?null:saved.revision);
   return {structuredContent:metadata,content:[{type:'text',text:JSON.stringify(metadata)},{type:'image',mimeType:'image/png',data:sheet.png.toString('base64')}]};
  }
  if(name==='npc_export'){
   const review=args.format==='plugin'?requireReview(p):readReview(p.id);
   const compiled=args.format==='plugin'?compile(p):null,bytes=args.format==='project'?Buffer.from(JSON.stringify(p,null,2)):pluginZip(compiled);
   return result({projectId:p.id,revision:saved.revision,format:args.format,artifact:artifact(p,saved.revision,args.format,bytes),review:review?.revision===saved.revision?review:null,dependencies:p.animationDependencies,summary:compiled?.summary,reviewUrl:`/?view=npc&project-id=${p.id}`,installed:false,requirements:'Install the plugin ZIP through the game admin panel, restart the world and reconnect. Install each listed animation dependency too.'});
  }
  if(name==='npc_restore'){
   if(!args.version&&!args.copyName)fail('INVALID_ARGUMENTS','Choose a history version or copyName.');const restored=args.version?store.version(p.id,args.version):structuredClone(p);
   if(restored.kind!=='npc')fail('WRONG_PROJECT_KIND','Choose an NPC version.');if(args.copyName){restored.id=`creation-${randomUUID().slice(0,8)}`;restored.name=args.copyName;restored.ids=allocate();}else {restored.id=p.id;restored.ids=p.ids;}
   return result(summary(save(prepare(restored),args.copyName?null:saved.revision)));
  }
  fail('UNKNOWN_TOOL','Unsupported NPC tool.');
 }catch(error){return contract.errorResult(error);}}
 function fitEquipment(input){
  const project=validateProject(input.project);
  if(project.kind!=='npc')fail('WRONG_PROJECT_KIND','Open an NPC project to fit equipment.');
  const plan=applyNpcPlan(project,[{type:'equip',part:input.part,actor:input.actor,size:input.size}],context);
  const partId=partFor(project,input.part).id;
  return {part:plan.project.parts.find(part=>part.id===partId)};
 }
 return {call,guide,requireReview,fitEquipment,artifactFile,readArtifact({projectId,filename}){const file=artifactFile(projectId,filename);return {mimeType:file.endsWith('.zip')?'application/zip':file.endsWith('.png')?'image/png':'application/json',blob:fs.readFileSync(file).toString('base64')};}};
}
