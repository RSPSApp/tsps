import {randomUUID} from 'node:crypto';
import {makePart,newMotion,validateProject,NPC_STATS} from './shared/project.mjs';
import {extract,reparentPart,connectionDependents,validateMesh} from './shared/mesh.mjs';
import {describeParts} from './shared/parts.mjs';
import {parsePaintColour,createBrushPlan,createPalettePlan,applyPaintPlan,createMaterialPalettePlan} from './shared/paint.mjs';
import {applyCreaturePreset,copyGameplayGroup,templateGameplay,setDropChance} from './shared/data.mjs';
import {copyParts,pasteParts} from './shared/part-clipboard.mjs';
import {motionPreset} from './shared/motion.mjs';
import {newAttack,attackRole,removeAttack,removePartMotionReferences} from './shared/creature-attacks.mjs';
import * as sculpt from './shared/sculpt.mjs';
import {shapeMesh,validateShape} from './shared/shapes.mjs';
import {bindPartToSource,refreshPartBinding,placeShapeMesh,equipNativePart} from './shared/npc-design.mjs';

export const fail=(code,message,details={})=>{throw Object.assign(new Error(message),{code,details});};
const norm=value=>String(value).trim().toLowerCase();
export function choose(rows,query,label='asset'){
 const exact=rows.filter(row=>String(row.id)===String(query)||norm(row.name)===norm(query));
 if(exact.length===1)return exact[0];
 if(!exact.length&&rows.length===1)return rows[0];
 fail(rows.length?'AMBIGUOUS_ASSET':'ASSET_NOT_FOUND',`Choose an exact ${label} name or id.`,{query,candidates:(exact.length?exact:rows).slice(0,20).map(({id,name})=>({id,name}))});
}
export function partFor(project,selector,aliases={}){
 const id=Object.hasOwn(aliases,selector)?aliases[selector]:selector,byId=project.parts.find(part=>part.id===id);
 return byId??choose(project.parts.filter(p=>norm(p.name)===norm(id)),id,'part');
}
export function selectFaces(part,selection={},sourceRegions){
 const mesh=part.mesh;let selected=new Set(mesh.faces.map((_,i)=>i));
 const intersect=ids=>{const allow=new Set(ids);selected=new Set([...selected].filter(i=>allow.has(i)));};
 if(selection.faces){if(selection.faces.some(i=>!mesh.faces[i]))fail('INVALID_FACE','A selected face is missing. Inspect geometry again.');intersect(selection.faces);}
 if(selection.region){const regions=sourceRegions??describeParts(mesh),region=regions.find(r=>r.key===selection.region)??choose(regions.map(r=>({...r,id:r.key})),selection.region,'region');intersect(region.faces);}
 const colour=selection.colour===undefined?undefined:parsePaintColour(selection.colour);
 selected=new Set([...selected].filter(i=>{
  const face=mesh.faces[i],center=[0,1,2].map(a=>face.slice(0,3).reduce((n,v)=>n+mesh.vertices[v][a]/3,0));
  return (colour===undefined||face[3]===colour)&&(selection.textureId===undefined||(mesh.textures?.[i]??-1)===selection.textureId)&&(selection.label===undefined||face.slice(0,3).some(v=>mesh.skins?.[v]===selection.label))&&(!selection.min||center.every((n,a)=>n>=selection.min[a]))&&(!selection.max||center.every((n,a)=>n<=selection.max[a]));
 }));
 if(selection.connectedFrom!==undefined){if(!mesh.faces[selection.connectedFrom])fail('INVALID_FACE','The connected-face seed is missing.');intersect(sculpt.connectedFaces(mesh,new Set([selection.connectedFrom])));}
 if(selection.mirror)selected=sculpt.mirroredFaces(mesh,selected,part.pivot?.[0]??0);
 if(!selected.size)fail('EMPTY_SELECTION','The face filters matched nothing.',{partId:part.id});
 return selected;
}
export function resolveNpcRole(role,aliases){
 if(!role?.startsWith('attack:'))return role;
 const selector=role.slice('attack:'.length);
 return Object.hasOwn(aliases,selector)?attackRole(aliases[selector]):role;
}
const assignTransform=(part,op)=>{for(const key of ['position','rotation','scale','pivot','mirror','pair'])if(op[key]!==undefined)part[key]=structuredClone(op[key]);};
export function applyNpcPlan(input,operations,context){
 let p=structuredClone(input);const aliases=Object.create(null),events=[];
 const find=selector=>partFor(p,selector,aliases);
 const alias=(name,id)=>{if(name){if(Object.hasOwn(aliases,name))fail('DUPLICATE_ALIAS','Use a different alias for each new part or attack.');aliases[name]=id;}};
 const add=(part,op)=>{assignTransform(part,op);if(op.name)part.name=op.name;p.parts.push(part);alias(op.as,part.id);return part;};
 const sourceFor=op=>context.source(op.sourceKind??'npc',op.source,op.variant);
 for(const [operationIndex,operation]of operations.entries())try{
  const op=operation.role&&['joint_motion','trajectory','ground_motion','transition','animation','motion'].includes(operation.type)?{...operation,role:resolveNpcRole(operation.role,aliases)}:operation;
  let detail={};
  if(op.type==='design'){
   p.design={...p.design,intent:op.intent,...(op.brief!==undefined?{brief:op.brief}:{}),...(op.notes?{notes:op.notes}:{})};
  }else if(op.type==='shape'){
   const spec=validateShape(op.shape),mesh=shapeMesh(spec);let part;
   if(op.part){part=find(op.part);if(part.mesh.vertexLinks)fail('CONNECTION_DEPENDENCY','Regenerate the original shape, then rebuild its connections.');part.mesh=placeShapeMesh(mesh,part.shapePlacement);part.shape=spec;assignTransform(part,op);if(op.name)part.name=op.name;if(part.binding){const source=context.source(part.binding.kind,String(part.binding.id),part.binding.variant);detail=refreshPartBinding(part,source);}}
   else {part=makePart({name:op.name??spec.kind,kind:'npc',id:p.baseId,variant:'body',mesh},'body','generated');part.shape=spec;part.motion.mode='still';add(part,op);}
   detail={...detail,partId:part.id,vertices:part.mesh.vertices.length,faces:part.mesh.faces.length};
  }else if(op.type==='equip'){
   const part=find(op.part),actor=find(op.actor),origin=part.geometrySource??part.source;
   if(origin.kind!=='item')fail('NATIVE_EQUIPMENT_REQUIRED','Choose a part borrowed from a male or female worn item.');
   if(actor.source.kind!=='npc')fail('COMPLETE_ACTOR_REQUIRED','Choose a fitted NPC body with a complete actor rig.');
   const item=context.source('item',String(origin.id),origin.variant),rig=context.source(actor.source.kind,String(actor.source.id),actor.source.variant);context.assertEquipmentRig(actor);
   detail=equipNativePart(part,p.parts,actor,item,rig,op);
  }else if(op.type==='joint_motion'){
   if(!['idle','walk','run','attack','block','death',...p.attacks.map(a=>`attack:${a.id}`)].includes(op.role))fail('INVALID_ROLE','Choose a configured action.');
   p.motionJoints??={};if(op.clear)delete p.motionJoints[op.role];else {const actor=find(op.actor),source=context.source(actor.source.kind,String(actor.source.id),actor.source.variant),labels=new Set(source.mesh.skins??[]);if(actor.source.kind!=='npc'||!op.labels?.length||!op.pivotLabels?.length||!op.keys?.length||[...op.labels,...op.pivotLabels].some(n=>!labels.has(n)))fail('INVALID_JOINT_GROUP','Inspect the complete NPC rig and choose existing native groups and pivots.');p.motionJoints[op.role]??=[];p.motionJoints[op.role].push({source:structuredClone(actor.source),labels:op.labels,pivotLabels:op.pivotLabels,keys:op.keys,interpolation:op.interpolation});}
  }else if(op.type==='trajectory'){
   if(!['idle','walk','run','attack','block','death',...p.attacks.map(a=>`attack:${a.id}`)].includes(op.role))fail('INVALID_ROLE','Choose a configured action.');
   p.motionPaths??={};if(op.clear)delete p.motionPaths[op.role];else {if(!!op.reference===!!op.keys)fail('INVALID_PATH','Supply either native reference motion or path keys.');p.motionPaths[op.role]={...(op.reference?context.trajectory(op.reference):{keys:op.keys}),interpolation:op.interpolation,pivot:op.pivot};}
  }else if(op.type==='bind'){
   const part=find(op.part);if(part.mesh.vertexLinks||part.pair)fail('BIND_ORIGINAL_PART','Bind an original unpaired part before mirroring it.');const source=context.source(op.sourceKind??'npc',op.source??String(p.baseId),op.variant);
   detail=bindPartToSource(part,p.parts,source,{labels:op.labels??[],fit:op.fit,preserveLabels:op.preserveLabels,sequences:context.sourceAnimations(source)});
  }else if(op.type==='palette'){
   if(!!op.colours===!!op.swaps||op.variation!==undefined&&!op.colours)fail('INVALID_PALETTE','Supply palette colours with optional variation, or material-family swaps.');
   const targets=op.part?[find(op.part)]:p.parts,plans=op.colours?[createPalettePlan(targets,op.colours,{keepShading:op.keepShading,variation:op.variation,weights:op.weights})]:targets.map(part=>{const origin=part.geometrySource??part.source,source=op.fromSource&&origin.region!=='generated'?context.source(origin.kind,String(origin.id),origin.variant).mesh:null;return createMaterialPalettePlan(part,op.swaps,{source,keepShading:op.keepShading});});
   const plan={changes:plans.flatMap(plan=>plan.changes)};applyPaintPlan(p.parts,plan);detail={...(op.part?{partId:targets[0].id}:{}),changed:plan.changes.length};
  }else if(op.type==='ground_motion'){
   if(!['idle','walk','run','attack','block','death',...p.attacks.map(a=>`attack:${a.id}`)].includes(op.role))fail('INVALID_ROLE','Choose a configured action.');
   if(op.clear){if(p.motionGrounding)delete p.motionGrounding[op.role];}
   else {
    if(!op.parts?.length)fail('MISSING_CONTACT_PARTS','Choose one or more contact parts, or use clear=true.');
    const parts=op.parts.map(find);if(parts.some(part=>!part.visible))fail('HIDDEN_CONTACT_PART','Show the contact parts before enabling grounding.');
    p.motionGrounding??={};p.motionGrounding[op.role]={parts:parts.map(part=>part.id),mode:op.mode,floorY:op.floorY};
   }
  }else if(op.type==='transition'){
   if(!['attack','block','death',...p.attacks.map(a=>`attack:${a.id}`)].includes(op.role))fail('INVALID_ROLE','Blend a configured one-shot action.');
   if(op.clear){if(p.motionTransitions)delete p.motionTransitions[op.role];}
   else {
    const current=p.motionTransitions?.[op.role],blendInMs=op.blendInMs??current?.blendInMs??100,blendOutMs=op.blendOutMs??current?.blendOutMs??(op.role==='death'?0:180);
    if(op.role==='death'&&blendOutMs)fail('INVALID_TRANSITION','Defeat must hold its terminal pose. Set blendOutMs to zero.');
    p.motionTransitions??={};p.motionTransitions[op.role]={blendInMs,blendOutMs};
   }
  }else if(op.type==='configure'){
   if(op.preset)applyCreaturePreset(p,op.preset);
   for(const key of ['name','examine','members','attackMode'])if(op[key]!==undefined)p[key]=op[key];
   Object.assign(p.settings,op.settings);
   for(const [name,value]of Object.entries(op.stats??{})){const i=NPC_STATS.findIndex(label=>norm(label)===norm(name)&&label!=='Unused');if(i<0)fail('INVALID_STAT','Choose a named NPC stat.',{stats:NPC_STATS.filter(n=>n!=='Unused')});p.settings.stats[i]=value;}
  }else if(op.type==='add_part'){
   const source=sourceFor(op),part=makePart(source,'body');
   if(op.region!=='whole'){const region=source.parts.find(r=>r.key===op.region)??choose(source.parts.map(r=>({...r,id:r.key})),op.region,'source region');part.mesh=extract(source.mesh,region.faces);part.name=`${region.name} (${source.name})`;part.role=region.role;part.source.region=region.key;}
   if(op.selection){const allowed=selectFaces({mesh:source.mesh},op.selection,source.parts),regionFaces=new Set(part.mesh.sourceFaces??source.mesh.faces.map((_,i)=>i)),faces=[...allowed].filter(i=>regionFaces.has(i));if(!faces.length)fail('EMPTY_SELECTION','The source-region and face filters matched nothing.');part.mesh=extract(source.mesh,faces);if(op.region==='whole')part.source.region='selected';}
   detail={partId:add(part,op).id};
  }else if(op.type==='add_mesh'){
   validateMesh(op.mesh);const part=makePart({name:op.name,kind:'npc',id:p.baseId,variant:'body',mesh:op.mesh},'body','generated');part.motion.mode='still';detail={partId:add(part,op).id};
  }else if(op.type==='part'){
   const part=find(op.part);assignTransform(part,op);for(const key of ['name','visible','role','bindLabel','bindBone','twinBindLabel','twinBindBone','rigMode','donorPivot'])if(op[key]!==undefined)part[key]=structuredClone(op[key]);detail={partId:part.id};
  }else if(op.type==='attach'){
   const part=find(op.part),parent=op.parent===null?null:find(op.parent);reparentPart(p.parts,part.id,parent?.id??null);part.rigMode=parent&&op.followParent?'parent':'source';detail={partId:part.id,parentId:parent?.id??null};
  }else if(op.type==='paste_parts'){
   const source=context.readProject(op.sourceProjectId,op.sourceRevision),part=partFor(source,op.part);
   const pasted=pasteParts(p,copyParts(source,part.id),'body');
   p.parts=pasted.parts;p.attacks=pasted.attacks;
   if(source.cache!==p.cache&&p.warnings.length<30)p.warnings.push(`Component copied from ${source.cache}. Verify the donor rigs against ${p.cache}.`);
   alias(op.as,pasted.selected);detail={partId:pasted.selected,count:pasted.count};
  }else if(op.type==='duplicate'){
   const original=find(op.part);if(original.mesh.vertexLinks)fail('CONNECTION_DEPENDENCY','Duplicate original pieces and connect them separately.');
   const part=structuredClone(original);part.id=randomUUID();detail={partId:add(part,op).id};
  }else if(op.type==='remove'){
   const part=find(op.part),ids=new Set([part.id]);
   for(let old=-1;old!==ids.size;){old=ids.size;for(const child of p.parts)if(ids.has(child.parentId))ids.add(child.id);for(const id of connectionDependents(p.parts,ids))ids.add(id);}
   if(!op.cascade&&ids.size>1)fail('PART_DEPENDENCIES','This part has children or connections. Set cascade=true to remove them too.',{partIds:[...ids]});
   p.parts=p.parts.filter(part=>!ids.has(part.id));
   removePartMotionReferences(p,ids);
   detail={removed:[...ids]};
  }else if(op.type==='extract'){
   const original=find(op.part);if(original.mesh.vertexLinks)fail('CONNECTION_DEPENDENCY','Extract from an original part.');
   const faces=selectFaces(original,op.selection),part=structuredClone(original);part.id=randomUUID();part.mesh=extract(original.mesh,[...faces]);
   if(op.cut)original.mesh=sculpt.deleteFaces(original.mesh,faces);detail={partId:add(part,op).id,faces:faces.size};
  }else if(['paint','material','sculpt','vertices','delete_faces','build_face','fill_opening','replace_mesh','seam'].includes(op.type)){
   const part=find(op.part),mesh=part.mesh,faces=()=>selectFaces(part,op.selection);
   if(op.type==='paint'){const plan=createBrushPlan(part,faces(),op.colour,op);applyPaintPlan(p.parts,plan);detail={changed:plan.changes.length,skippedTextures:plan.skippedTextures};}
   if(op.type==='material'){const selected=faces();for(const [key,value]of Object.entries({textures:op.textureId,alpha:op.alpha,priorities:op.priority,faceLabels:op.faceLabel,renderTypes:op.renderType}))if(value!==undefined){mesh[key]??=mesh.faces.map(()=>key==='textures'||key==='faceLabels'?-1:0);for(const i of selected)mesh[key][i]=value;}detail={faces:selected.size};}
   if(op.type==='sculpt'){
    if(mesh.vertexLinks)fail('CONNECTION_DEPENDENCY','Sculpt the original endpoints of a connection.');
    let selected=faces();if(op.mirror)selected=sculpt.mirroredFaces(mesh,selected,part.pivot[0]);const plan=op.tool==='offset'?sculpt.planRegionOffset(mesh,selected,op):op.tool==='flatten'?sculpt.planFlatten(mesh,selected,op):sculpt.planSculpt(mesh,{...op,faces:selected,pivot:part.pivot[0]});
    sculpt.applyVertexUpdates(mesh,plan.updates);detail={vertices:plan.updates.size,skipped:plan.skipped};
   }
   if(op.type==='vertices'){
    if(mesh.vertexLinks)fail('CONNECTION_DEPENDENCY','Move the original endpoints of a connection.');
    if(op.updates.some(u=>!mesh.vertices[u.index]))fail('INVALID_VERTEX','A vertex index is missing.');
    let updates=new Map(op.updates.map(u=>[u.index,u.position]));if(op.mirror)updates=sculpt.mirroredVertexUpdates(mesh,updates,part.pivot[0]);
    const plan=sculpt.safeVertexUpdates(mesh,updates);if(plan.skipped)fail('UNSAFE_GEOMETRY','Vertex edits would fold or collapse faces. No edits were applied.',{skipped:plan.skipped});sculpt.applyVertexUpdates(mesh,plan.updates);detail={vertices:plan.updates.size};
   }
   if(op.type==='delete_faces'){const selected=faces();part.mesh=sculpt.deleteFaces(mesh,selected);detail={faces:selected.size};}
   if(op.type==='build_face')part.mesh=sculpt.buildFace(mesh,op.corners.map(c=>Number.isInteger(c)?{vertex:c}:{point:c}),{...op,pivot:part.pivot[0]});
   if(op.type==='fill_opening'){const opening=sculpt.connectionOpenings(p.parts,part.id)[op.opening];if(!opening)fail('INVALID_OPENING','Inspect the part openings again.');part.mesh=sculpt.fillOpening(mesh,opening.vertices,op.materialFace,{mirror:op.mirror,pivot:part.pivot[0]});}
   if(op.type==='replace_mesh'){validateMesh(op.mesh);part.mesh=structuredClone(op.mesh);}
   if(op.type==='seam'){const target=op.target==='self'?'self':find(op.target).id,parts=target==='self'?p.parts:p.parts.map(row=>row.id===part.id||row.id===target?row:{...row,visible:false}),plan=sculpt.planSeamConnection(parts,part.id,{...op,faces:op.selection?faces():null,target,variant:'body'});sculpt.applyVertexUpdates(mesh,plan.updates);detail={vertices:plan.updates.size,skipped:plan.skipped};}
  }else if(op.type==='connect'){
   const source=find(op.source),target=find(op.target),options={...op,variant:'body'};let plan;
   if(op.mode==='openings')plan=sculpt.planBridge(p.parts,sculpt.connectionOpenings(p.parts,source.id)[op.sourceOpening],sculpt.connectionOpenings(p.parts,target.id)[op.targetOpening],options);
   else if(op.mode==='guided'){
    const guides=op.guides?.map(g=>({source:{...g.source,partId:find(g.source.partId).id},target:{...g.target,partId:find(g.target.partId).id}}));
    plan=sculpt.planGuidedConnection(p.parts,source.id,target.id,{...options,guides});
   }else {
    const sourceHit=sculpt.connectionHit(p.parts,source,op.sourceHit),targetHit=sculpt.connectionHit(p.parts,target,op.targetHit);
    if(op.mode==='placed')plan=sculpt.planPlacedConnection(p.parts,source.id,target.id,{...options,sourceHit,targetHit});
    else {
     if(!sourceHit||!targetHit)fail('MISSING_CONNECTION_FACES','Supply sourceHit and targetHit for this connection mode.');
     const first=sculpt.pickConnectionSurface(p.parts,sourceHit,options),second=sculpt.pickConnectionSurface(p.parts,targetHit,options);
     plan=op.mode==='surface'?sculpt.planSurfaceConnection(p.parts,first,second,options):sculpt.planBridge(p.parts,first,second,options);
    }
   }
   if(op.mirror)plan=sculpt.mirrorConnectionPlan(p.parts,plan);
   plan=sculpt.planConnectionCleanup(p.parts,plan,op);for(const [id,replacement]of plan.replacements??[])p.parts[p.parts.findIndex(part=>part.id===id)]=replacement;
   detail={partId:add(plan.part,op).id,removedFaces:plan.removed??0,cleanup:plan.cleanup};
  }else if(op.type==='animation'){
   if(!Object.hasOwn(p.animations,op.role))fail('INVALID_ROLE','Global animation slots are idle, walk, run, attack, block and death. Use motion or attack for a named attack.');
   p.animations[op.role]=op.savedProjectId?context.savedAnimation(p,op.savedProjectId,op.clip):context.sequence(p,null,op.clip);
  }else if(op.type==='motion'){
   const part=find(op.part),motion=part.motion??=newMotion(),role=op.role??'attack';
   if(role.startsWith('attack:')&&!p.attacks.some(a=>`attack:${a.id}`===role))fail('INVALID_ROLE','Choose a returned attack id.');
   for(const key of ['mode','speed','phase','strength'])if(op[key]!==undefined)motion[key]=op[key];
   if(op.timing===null){if(motion.roleSettings)delete motion.roleSettings[role];}
   else if(op.timing){motion.roleSettings??={};motion.roleSettings[role]={...motion.roleSettings[role],...op.timing};}
   if(op.movementSource&&op.sequence===undefined)fail('MISSING_MOVEMENT','Supply the donor sequence together with movementSource.');
   if(op.sequence!==undefined){
    motion.sequences[role]=context.sequence(p,part,op.sequence,op.movementSource);
    if(op.movementSource&&motion.sequences[role]>=0){motion.movementSources??={};motion.movementSources[role]=op.movementSource;}
    else if(motion.movementSources)delete motion.movementSources[role];
   }
   if(op.keys)motion.keys[role]=structuredClone(op.keys);if(op.preset)motion.keys[role]=motionPreset(op.preset,op.durationMs);
  }else if(op.type==='attack'){
   let attack=op.attack?choose(p.attacks.filter(a=>a.id===(aliases[op.attack]??op.attack)||norm(a.name)===norm(op.attack)),aliases[op.attack]??op.attack,'attack'):null;
   if(op.remove){
    if(!attack)fail('INVALID_ATTACK','Choose an existing attack to remove.');
    removeAttack(p,attack.id);
   }else {
    if(!attack){attack=newAttack(p,op.values?.name??'New attack');p.attacks.push(attack);}
    if(op.values?.style&&op.values.style!==attack.style)attack.range=op.values.style==='MELEE'?1:10;
    Object.assign(attack,op.values);
    for(const [selector,move]of Object.entries(op.parts??{})){
     const part=find(selector),previous=attack.parts[part.id];
     if(move===null){delete attack.parts[part.id];continue;}
     attack.parts[part.id]={
      sequence:move.sequence===undefined?previous?.sequence??-1:context.sequence(p,part,move.sequence),
      speed:move.speed??previous?.speed??1,strength:move.strength??previous?.strength??1
     };
    }
    alias(op.as,attack.id);detail={attackId:attack.id,role:attackRole(attack.id)};
   }
  }else if(op.type==='drops')p.drops={mode:op.mode,sourceId:op.source?context.asset('npc',op.source).id:p.drops.sourceId,emptyWeight:op.emptyWeight,rows:op.rows.map(row=>({itemId:context.asset('item',String(row.item)).id,min:row.min,max:row.max,weight:row.weight}))};
  else if(op.type==='drop_chance'){
   if(p.drops.mode!=='custom')fail('CUSTOM_DROPS_REQUIRED','Choose a custom drop table before setting a row chance.');
   p.drops=setDropChance(p.drops,op.index,op.percent);
  }
  else if(op.type==='copy_gameplay'){
   const source=context.source('npc',op.source,'body'),template=templateGameplay(source,'npc');
   for(const group of op.group==='all'?['about','combat','behaviour']:op.group==='animations'?[]:[op.group])copyGameplayGroup(p,template,group);
   if(['all','animations'].includes(op.group))p.animations=context.sourceAnimations(source);
  }else fail('UNKNOWN_OPERATION','Unsupported NPC edit operation.');
  events.push({operationIndex,type:op.type,...detail});
 }catch(error){error.details={...error.details,operationIndex,operation:operation.type,unchanged:true};throw error;}
 const usedSequences=new Set([...Object.values(p.animations),...p.parts.flatMap(part=>Object.values(part.motion?.sequences??{})),...(p.attacks??[]).flatMap(attack=>Object.values(attack.parts).map(move=>move.sequence))]);
 if(p.parts.some(part=>part.visible&&!part.placeholder))p.parts=p.parts.filter(part=>!part.placeholder);
 p.animationDependencies=(p.animationDependencies??[]).filter(dependency=>usedSequences.has(dependency.sequenceId));
 try{p=validateProject(p);}catch(error){error.details={...error.details,unchanged:true,phase:'project validation'};throw error;}
 return {project:p,events,aliases};
}
