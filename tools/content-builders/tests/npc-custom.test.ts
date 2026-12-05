import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createBuilderServer} from '../server';
import {newProject,makePart} from '../shared/project.mjs';
import {SHAPE_PRESETS,shapeMesh} from '../shared/shapes.mjs';
import {compactMotionFrames,simplifyMotionFrames} from '../export.mjs';
import {validateMesh,reparentPart,extract} from '../shared/mesh.mjs';
import {bindPartToSource,refreshPartBinding,placeShapeMesh,npcDesignReview,equipNativePart} from '../shared/npc-design.mjs';
import {createMaterialPalettePlan,applyPaintPlan} from '../shared/paint.mjs';
import {compileMotion,motionSequence,sampleMotionPath} from '../shared/motion.mjs';

const root=path.resolve(import.meta.dirname,'../../..');
test('native equipment restores its worn alignment, inherits new actions and stays on the complete airborne actor',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-npc-flight-')),app=createBuilderServer({root,directory,editors:[]});
 const call=async(name,args={})=>{const r=await app.npcAgent.call(name,args);assert.ok(!r.isError,JSON.stringify(r.structuredContent));return r.structuredContent;};
 try{
  const created=await call('npc_create',{name:'Native grip and flight',template:'6797',appearance:'template',intent:'variant'}),body=created.parts[0].id;
  const equipped=await call('npc_edit',{projectId:created.projectId,revision:created.revision,operations:[{type:'bind',part:body,source:'6797',preserveLabels:true},{type:'motion',part:body,role:'idle',sequence:813,movementSource:'player'},{type:'add_part',sourceKind:'item',source:'25731',variant:'male',as:'staff',position:[200,100,0],rotation:[90,40,0]},{type:'paint',part:'staff',colour:'#b39b66',keepShading:false},{type:'equip',part:'staff',actor:body,size:.85}]}),staff=equipped.aliases.staff;
  const named=await call('npc_edit',{projectId:created.projectId,revision:equipped.revision,operations:[{type:'attack',values:{name:'Airborne staff skill',style:'MAGIC'}}]}),role='attack:'+named.attacks[0].id;
  const flown=await call('npc_edit',{projectId:created.projectId,revision:named.revision,operations:[{type:'motion',part:body,role,sequence:8532,movementSource:'player',timing:{speed:.5}},{type:'ground_motion',role,parts:[body],mode:'plant'},{type:'trajectory',role,reference:{source:'2205',sequence:6970,channel:2,endMs:2160,durationMs:3000,scale:[1,1.3,1],airborne:true}},{type:'transition',role,blendInMs:100,blendOutMs:200}]});
  const {project}=await call('npc_inspect',{projectId:created.projectId,view:'project'}),item=project.parts.find(p=>p.id===staff),native=app.cache.describe('item',25731,'male'),grip=item.equipment.gripPoint;
  assert.deepEqual(item.mesh.vertices[0],native.mesh.vertices[0].map((n,a)=>grip[a]+(n-grip[a])*.85),'display rotations must not survive native equipping');assert.equal(item.equipment.actorPartId,body);assert.equal(item.parentId,null);assert.equal(new Set(item.mesh.faces.map(f=>f[3])).size,1,'equipping keeps the custom paint');assert.equal(motionSequence(project,item,role),8532,'equipment automatically inherits actions added after equipping');
  const draftFit=app.npcAgent.fitEquipment({project,part:staff,actor:body,size:.9});
  assert.equal(draftFit.part.equipment.size,.9);
  assert.equal(item.equipment.size,.85,'fitting leaves the input document unchanged');
  assert.equal(app.store.read(created.projectId).revision,flown.revision,'fitting does not save a new revision');
  const selectedFaces=[17,28,39,50],actor=project.parts.find(p=>p.id===body),rigSource=app.cache.describe('npc',6797);
  for(const legacy of [false,true]){
   const selected=makePart(native,'body','selected');selected.mesh=extract(native.mesh,selectedFaces);selected.mesh.faces.forEach((f,i)=>f[3]=2000+i);
   if(legacy)delete selected.mesh.sourceFaces;
   for(let repeat=0;repeat<2;repeat++){
    equipNativePart(selected,[actor,selected],actor,native,rigSource,{size:.85});
    assert.deepEqual(selected.mesh.sourceFaces,selectedFaces,'equipping and re-equipping must retain only the chosen native item faces');
    assert.deepEqual(selected.mesh.faces.map(f=>f[3]),[2000,2001,2002,2003],'selected-face paint survives legacy provenance recovery and re-equipping');
    if(!repeat){selected.motion.keys.death=[{time:0,position:[0,0,0],rotation:[35,0,0],scale:[1,1,1]}];selected.motion.roleSettings={death:{interpolation:'smooth'}};selected.motion.sequences.block=415;}
    else{assert.equal(selected.motion.keys.death[0].rotation[0],35,'re-equipping the same body preserves the authored defeat pose');assert.equal(selected.motion.roleSettings.death.interpolation,'smooth');assert.equal(selected.motion.sequences.block,415);}
   }
  }
  const path=project.motionPaths[role],apex=Math.min(...Array.from({length:151},(_,i)=>sampleMotionPath(path,i*20).position[1]));assert.ok(apex < -140);assert.equal(path.reference.npcId,2205);assert.deepEqual(path.keys[0].position,[0,0,0]);assert.deepEqual(path.keys.at(-1).position,[0,0,0]);
  const clip=compileMotion(project,app.cache,role),without=structuredClone(project);delete without.motionPaths;const grounded=compileMotion(without,app.cache,role);assert.equal(clip.duration,3200);for(const index of [0,60,100]){const delta=clip.frames[index].vertices[0][1]-grounded.frames[index].vertices[0][1];assert.equal(clip.frames[index].vertices.at(-1)[1]-grounded.frames[index].vertices.at(-1)[1],delta,'root movement must carry the weapon with the body');}
  const rig=await call('npc_source',{source:'2205',view:'rig',sequence:6970,limit:100});assert.equal(rig.channels[2].type,1);assert.notEqual(rig.signature,(await call('npc_source',{source:'6797',view:'rig'})).signature,'whole-character paths do not require identical joint layouts');
  const preview=await call('npc_source',{source:'2205',view:'preview',sequence:6970,samples:2,size:160});assert.equal(preview.durationMs,5400);assert.equal(preview.times.length,2);
  const destination=await call('npc_create',{name:'Equipment reuse',template:'6797',appearance:'template',intent:'variant'});
  const paste={type:'paste_parts',sourceProjectId:created.projectId,sourceRevision:flown.revision,part:staff,as:'copied_staff'};
  const stalePaste=await app.npcAgent.call('npc_edit',{projectId:destination.projectId,revision:destination.revision,operations:[{...paste,sourceRevision:equipped.revision}]});
  assert.equal(stalePaste.structuredContent.code,'REVISION_CONFLICT');
  const copied=await call('npc_edit',{projectId:destination.projectId,revision:destination.revision,operations:[
   paste,{type:'part',part:'copied_staff',name:'Pasted staff'},
  ]});
  const copiedProject=(await call('npc_inspect',{projectId:copied.projectId,view:'project'})).project;
  const pasted=copiedProject.parts.find(p=>p.id===copied.aliases.copied_staff),driver=copiedProject.parts.find(p=>p.id===pasted.equipment.actorPartId);
  assert.equal(pasted.name,'Pasted staff');assert.notEqual(driver.id,body);assert.equal(driver.visible,false);
  assert.deepEqual(pasted.mesh,item.mesh);assert.deepEqual(pasted.geometrySource,item.geometrySource);
  assert.ok(!Object.hasOwn(driver.motion.roleSettings??{},role),'source-only attack timing stays with the source project');
  assert.ok(compileMotion(copiedProject,app.cache,'idle')?.frames.length,'the hidden copied driver animates the equipment');
  const removed=await app.npcAgent.call('npc_edit',{projectId:created.projectId,revision:flown.revision,operations:[{type:'remove',part:body}]});assert.equal(removed.structuredContent.code,'PART_DEPENDENCIES','the native equipment driver participates in deletion dependencies');
 }finally{app.cache.close();fs.rmSync(directory,{recursive:true,force:true});}
});
test('compatible staff movements override named attacks and blend back to idle without changing the rig',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-npc-motion-')),app=createBuilderServer({root,directory,editors:[]});
 const call=async(name,args={})=>{const r=await app.npcAgent.call(name,args);assert.ok(!r.isError,JSON.stringify(r.structuredContent));return r.structuredContent;};
 try{
  const created=await call('npc_create',{name:'Staff motion regression',template:'1610',appearance:'template',intent:'variant'}),part=created.parts[0].id;
  const attack=await call('npc_edit',{projectId:created.projectId,revision:created.revision,operations:[{type:'attack',as:'strike',values:{name:'Staff strike'},parts:{[part]:{sequence:811}}}]}),role=`attack:${attack.attacks[0].id}`;
  const moved=await call('npc_edit',{projectId:created.projectId,revision:attack.revision,operations:[{type:'motion',part,role:'idle',sequence:813,movementSource:'player'},{type:'motion',part,role,sequence:413,movementSource:'player'},{type:'transition',role,blendInMs:100,blendOutMs:200}]});
  const {project}=await call('npc_inspect',{projectId:created.projectId,view:'project'});
  assert.equal(project.parts[0].source.id,1610);assert.equal(project.parts[0].motion.movementSources[role],'player');assert.equal(motionSequence(project,project.parts[0],role),413);
  const idle=compileMotion(project,app.cache,'idle'),clip=compileMotion(project,app.cache,role);assert.equal(clip.duration,1280,'the requested staff strike replaces the old cast and adds its recovery');assert.deepEqual(clip.frames[0].vertices,idle.frames[0].vertices);assert.deepEqual(clip.frames.at(-1).vertices,idle.frames[0].vertices);
  const cow=(await call('npc_source',{source:'2790',view:'motions'})).rows[0];
  const incompatible=await app.npcAgent.call('npc_edit',{projectId:created.projectId,revision:moved.revision,dryRun:true,operations:[{type:'motion',part,role:'walk',sequence:cow.id,movementSource:'2790'}]});assert.equal(incompatible.structuredContent.code,'INCOMPATIBLE_RIG');
  const animation=await call('npc_preview',{projectId:created.projectId,revision:moved.revision,role,format:'animation',views:['back'],size:160});assert.ok(animation.artifact.bytes>0);assert.equal(app.npcAgent.readArtifact({projectId:created.projectId,filename:path.basename(animation.artifact.path)}).mimeType,'image/png');
  await call('npc_edit',{projectId:created.projectId,revision:moved.revision,operations:[{type:'attack',attack:attack.attacks[0].id,remove:true}]});
 }finally{app.cache.close();fs.rmSync(directory,{recursive:true,force:true});}
});
test('a recoloured whole donor with a small accessory is not a completed custom NPC',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-npc-custom-')),app=createBuilderServer({root,directory,editors:[]});
 try{
  const source=app.cache.describe('npc',2205),p:any=newProject('recolour-regression','npc',source,app.store.allocate('npc'),app.cache.info.name);
  p.design={intent:'custom',brief:'A distinct angel sovereign with a new silhouette and equipment.'};
  p.parts[0].scale=[1.16,1.18,1.08];for(const face of p.parts[0].mesh.faces)face[3]=8788;
  const accessory=makePart({kind:'npc',id:source.id,variant:'body',name:'Small halo',mesh:{vertices:[[-2,-280,0],[2,-280,0],[0,-284,0]],faces:[[0,1,2,8788]]}},'body','generated');
  p.parts.push(accessory);const saved=app.store.save(p,null);
  return app.npcAgent.call('npc_validate',{projectId:p.id,revision:saved.revision}).then(result=>{
   assert.equal(result.structuredContent.exportReady,false,'recolouring a complete donor and adding a tiny accessory must trigger the unfinished-custom-design check');
   assert.equal(result.structuredContent.designReview.requiresGeometryChanges,true);
  }).finally(()=>{app.cache.close();fs.rmSync(directory,{recursive:true,force:true});});
 }catch(error){app.cache.close();fs.rmSync(directory,{recursive:true,force:true});throw error;}
});

test('custom review rejects generated bodies and split single donors but accepts substantial native kitbashes',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-npc-custom-')),app=createBuilderServer({root,directory,editors:[]});
 try{
  const mage=app.cache.describe('npc',1610),nieve=app.cache.describe('npc',6797),p:any=newProject('kitbash-policy','npc',mage,app.store.allocate('npc'),app.cache.info.name),review=()=>npcDesignReview(p,s=>app.cache.describe(s.kind,s.id,s.variant));p.design={intent:'custom',brief:'Kitbash substantial native pieces with a small custom detail.'};
  const head=makePart(nieve,'body','joint-1');head.mesh=extract(nieve.mesh,nieve.parts.find(r=>r.key==='joint-1').faces);
  const generated=makePart({kind:'npc',id:1610,variant:'body',name:'Generated body',mesh:shapeMesh({...SHAPE_PRESETS.ellipsoid.spec,segments:32,rings:20})},'body','generated');p.parts=[head,generated];assert.ok(review().issues.some(i=>i.code==='GENERATED_GEOMETRY_DOMINATES'));
  const one=makePart(mage,'body'),two=makePart(mage,'body'),mid=Math.floor(mage.mesh.faces.length/2);one.mesh=extract(mage.mesh,mage.mesh.faces.map((_,i)=>i).slice(0,mid));two.mesh=extract(mage.mesh,mage.mesh.faces.map((_,i)=>i).slice(mid));one.source.region=two.source.region='selected';bindPartToSource(two,[one,two],nieve,{labels:[],sequences:{idle:-1}});p.parts=[one,two];assert.ok(review().issues.some(i=>i.code==='SINGLE_DONOR_DOMINATES'),'splitting or rebinding a whole donor cannot erase its geometry provenance');
  const body=makePart(mage,'body','selected');body.mesh=extract(mage.mesh,mage.mesh.faces.map((_,i)=>i).slice(0,200));p.parts=[body,head];assert.equal(review().requiresGeometryChanges,false);assert.equal(review().contributors.length,2);assert.equal(review().composition.donorShare,1,'native kitbashes do not need generated geometry to pass');
  generated.visible=false;p.parts.push(generated);assert.equal(review().composition.customShare,0,'hidden references do not affect composition');
 }finally{app.cache.close();fs.rmSync(directory,{recursive:true,force:true});}
});

test('editable shape generators build valid outward surfaces and compact frames preserve exact timing',()=>{
 for(const spec of [...Object.values(SHAPE_PRESETS).map(row=>row.spec),...['x','y','z'].map(axis=>({...SHAPE_PRESETS.torus.spec,size:[80,80,80].map((n,i)=>i==='xyz'.indexOf(axis)?6:n),axis,arcDegrees:265,startAngle:48}))]){
  const mesh=shapeMesh(spec);validateMesh(mesh);assert.ok(mesh.vertices.length>4);
  const volume=mesh.faces.reduce((sum,f)=>{const [a,b,c]=f.slice(0,3).map(i=>mesh.vertices[i]);return sum+(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;},0);
  assert.ok(volume>0,`${spec.kind} has outward winding`);
  const edges=new Map<string,number>();for(const face of mesh.faces)for(let j=0;j<3;j++){const a=face[j],b=face[(j+1)%3],key=[a,b].sort((x,y)=>x-y).join(',');edges.set(key,(edges.get(key)??0)+(a<b?1:-1));}assert.ok([...edges.values()].every(n=>n===0),`${spec.kind} has closed, consistently wound edges`);
 }
 const a={vertices:[[1,2,3]],duration:20},b={vertices:[[1,2,4]],duration:40},frames=compactMotionFrames([a,a,a,b,b,b]);assert.equal(frames.length,4);assert.deepEqual(frames.map(f=>f.duration),[40,20,80,40]);assert.equal(a.duration,20);
 const sample=(frames,time)=>{let offset=0;for(let i=0;i<frames.length;i++){const frame=frames[i];if(time<offset+frame.duration||i===frames.length-1){const next=frames[Math.min(i+1,frames.length-1)],t=Math.min(1,(time-offset)/frame.duration);return frame.vertices.map((v,j)=>v.map((n,k)=>n+(next.vertices[j][k]-n)*t));}offset+=frame.duration;}throw new Error('Missing frame');};
 for(let t=0;t<180;t+=10)assert.deepEqual(sample(frames,t),sample([a,a,a,b,b,b],t),'hold compaction preserves interpolation, including the start of each transition');
 const authored=Array.from({length:100},(_,i)=>({duration:20,vertices:[[Math.round(60*Math.cos(i/15)),i*2,Math.round(30*Math.sin(i/15))]]})),reduced=simplifyMotionFrames(authored);assert.ok(reduced.length<authored.length/2);assert.equal(reduced.reduce((n,f)=>n+f.duration,0),2000);
 for(let t=0;t<2000;t+=10){const expected=sample(authored,t),actual=sample(reduced,t);assert.ok(actual.every((v,i)=>v.every((n,j)=>Math.abs(n-expected[i][j])<=1.000001)),'reduced movement stays within one model unit at every sampled and interpolated time');}
 assert.throws(()=>shapeMesh({...SHAPE_PRESETS.loft.spec,stations:[{center:[0,0,0],radius:[1,1]},{center:[0,0,0],radius:[1,1]}]}),/different/);
});

test('shape regeneration preserves reparented placement, donor provenance and authored motion',()=>{
 const source={kind:'npc',id:655,variant:'body',mesh:{vertices:[[-10,-20,0],[10,-20,0],[0,0,0]],faces:[[0,1,2,100]],skins:[1,2,3]}},shape={...SHAPE_PRESETS.ellipsoid.spec,center:[0,-10,0],size:[18,30,12]};
 const body=makePart({...source,name:'Body',mesh:shapeMesh(shape)},'body','generated');body.shape=shape;
 bindPartToSource(body,[body],source,{labels:[1,2,3],sequences:{idle:808}});
 const parent=makePart({...source,name:'Parent'},'body');parent.position=[30,10,-8];parent.rotation=[0,30,12];parent.scale=[1.2,1.2,1.2];
 const parts=[parent,body],before=structuredClone(body.mesh.sourceVertices);body.motion.keys.attack=[{time:0,position:[1,2,3],rotation:[4,5,6],scale:[1,1,1]}];
 reparentPart(parts,body.id,parent.id);const motion=structuredClone(body.motion),placement=structuredClone(body.shapePlacement),transforms={parentId:body.parentId,position:body.position,rotation:body.rotation,scale:body.scale};
 body.mesh=placeShapeMesh(shapeMesh(shape),body.shapePlacement);refreshPartBinding(body,source);
 assert.deepEqual(body.mesh.sourceVertices,before);assert.deepEqual(body.motion,motion);assert.deepEqual(body.shapePlacement,placement);for(const [key,value]of Object.entries(transforms))assert.deepEqual(body[key],value);
 const donor=makePart({...source,name:'Donor'},'body');donor.mesh.geometryVertices=[0,1,2];reparentPart([parent,donor],donor.id,parent.id);const cut=extract(donor.mesh,[0]);assert.deepEqual(cut.geometryVertices,[0,1,2]);assert.ok(donor.geometryPlacement);
});

test('blank NPCs kitbash previewed donor selections, bind details and require an exact-revision review',{timeout:30000},async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-npc-custom-')),app=createBuilderServer({root,directory,editors:[]});
 const call=async(name,args={})=>{const r=await app.npcAgent.call(name,args);assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent;};
 try{
  const created=await call('npc_create',{name:'MCP kitbash fixture',template:'655',brief:'Native body and head pieces from different donors, with one small fitted detail.'});
  const initial=await call('npc_inspect',{projectId:created.projectId,view:'project'});assert.equal(initial.project.design.intent,'custom');assert.equal(initial.project.parts.find(p=>p.source.region==='whole').visible,false);assert.ok(initial.project.parts.some(p=>p.placeholder));
  assert.equal((await call('npc_validate',{projectId:created.projectId,revision:created.revision})).exportReady,false);
  const headPreview=await app.npcAgent.call('npc_source',{source:'6797',view:'preview',selection:{region:'joint-1'},size:160});assert.ok(!headPreview.isError);assert.ok(headPreview.content.some(c=>c.type==='image'));
  const built=await call('npc_edit',{projectId:created.projectId,revision:created.revision,operations:[{type:'add_part',source:'1610',selection:{faces:Array.from({length:200},(_,i)=>i)},as:'donor-body'},{type:'bind',part:'donor-body',source:'655'},{type:'add_part',source:'6797',selection:{region:'joint-1'},as:'donor-head'},{type:'bind',part:'donor-head',source:'655'},{type:'shape',name:'Small fitted gem',as:'body',position:[10,0,0],scale:[1.2,1.2,1.2],shape:{kind:'ellipsoid',size:[8,12,6],center:[0,-80,0],colour:'#d4ad55'}},{type:'bind',part:'body',source:'655',fit:{scale:[1.2,1.2,1.2],position:[0,0,0]}}]});
  const full=await call('npc_inspect',{projectId:created.projectId,view:'project'}),part=full.project.parts.find(p=>p.shape);assert.ok(!full.project.parts.some(p=>p.placeholder));assert.equal(part.binding.id,655);assert.ok(part.shapePlacement);assert.equal(part.binding.fit.scale[0],1.2);assert.equal(part.mesh.sourceVertices.length,part.mesh.vertices.length);assert.equal(part.motion.mode,'own');
  const seams=await call('npc_inspect',{projectId:created.projectId,view:'construction'});assert.ok(seams.unconnectedDonorCuts>0,'incomplete donor cuts must be visible to the agent before review');assert.ok(seams.parts.some(p=>p.openings.some(o=>o.cutEdges>0)));
  assert.equal((await call('npc_validate',{projectId:created.projectId,revision:built.revision})).exportReady,true);
  const before=await app.npcAgent.call('npc_export',{projectId:created.projectId,revision:built.revision});assert.equal(before.structuredContent.code,'DESIGN_REVIEW_REQUIRED');
  await call('npc_compare',{projectId:created.projectId,revision:built.revision,source:'655',size:160});const wrongDonorReview=await app.npcAgent.call('npc_review',{projectId:created.projectId,revision:built.revision,notes:Object.fromEntries(['silhouette','anatomy','outfit','equipment','motion'].map(key=>[key,'A test assessment of native donor pieces and their fitted joins.']))});assert.equal(wrongDonorReview.structuredContent.code,'SOURCE_COMPARISON_REQUIRED','comparing only the hidden animation rig cannot satisfy geometry-donor review');
  const comparison=await call('npc_compare',{projectId:created.projectId,revision:built.revision,mode:'silhouette',size:160});assert.equal(comparison.sharedScale,true);assert.equal(comparison.columns[0].id,1610,'comparison uses the largest visible geometry donor rather than the hidden animation rig');const other=await call('npc_compare',{projectId:created.projectId,revision:built.revision,source:'6797',mode:'clay',size:160});assert.equal(other.columns[0].id,6797);assert.equal(comparison.designReview.requiresGeometryChanges,false);
  await call('npc_review',{projectId:created.projectId,revision:built.revision,notes:{silhouette:'The fixture combines a native body region and a head from different donors.',anatomy:'Native body and head geometry retain their detailed source surfaces.',outfit:'Borrowed clothing and armour remain native pieces in this kitbash fixture.',equipment:'A small generated gem is a minor addition to the borrowed geometry.',motion:'The new body was bound to the source rig and its native idle was inspected.'}});
  const unpreviewed=await app.npcAgent.call('npc_export',{projectId:created.projectId,revision:built.revision});assert.equal(unpreviewed.structuredContent.code,'MOTION_REVIEW_REQUIRED','a donor comparison alone is not a complete motion review');
  await call('npc_preview',{projectId:created.projectId,revision:built.revision,role:'idle',size:160,samples:2});
  const needsMotion=await app.npcAgent.call('npc_export',{projectId:created.projectId,revision:built.revision});assert.equal(needsMotion.structuredContent.code,'MOTION_REVIEW_REQUIRED');
  for(const role of needsMotion.structuredContent.motionReview.required){const movie=await call('npc_preview',{projectId:created.projectId,revision:built.revision,role,format:'animation',views:['front'],size:160});assert.equal(movie.format,'animation');assert.ok(movie.frames>1);const file=fs.readFileSync(movie.artifact.path);assert.ok(file.includes(Buffer.from('acTL')),'preview is an animated PNG');}
  const exported=await call('npc_export',{projectId:created.projectId,revision:built.revision});assert.ok(exported.artifact.bytes>0);
  const changed=await call('npc_edit',{projectId:created.projectId,revision:built.revision,operations:[{type:'shape',part:part.id,shape:{...part.shape,size:[10,16,7]}}]});
  const invalidated=await app.npcAgent.call('npc_export',{projectId:created.projectId,revision:changed.revision});assert.equal(invalidated.structuredContent.code,'DESIGN_REVIEW_REQUIRED');
  const regenerated=await call('npc_inspect',{projectId:created.projectId,view:'project'});const after=regenerated.project.parts.find(p=>p.id===part.id);assert.equal(after.mesh.sourceVertices.length,part.mesh.vertices.length);assert.ok(Math.abs((Math.min(...after.mesh.vertices.map(v=>v[0]))+Math.max(...after.mesh.vertices.map(v=>v[0])))/2-10)<.001,'regenerating a bound shape preserves its baked placement');
 }finally{app.cache.close();fs.rmSync(directory,{recursive:true,force:true});}
});

test('material families recolour atomically from donor shades and matching joints stay matched',()=>{
 const mesh={vertices:[[9,0,0],[9,1,0],[8,0,0]],faces:[[0,1,2,20],[2,1,0,80]],skins:[1,1,1]},part=makePart({kind:'npc',id:655,variant:'body',name:'Material fixture',mesh},'body');
 const plan=createMaterialPalettePlan(part,[{from:[20],to:80},{from:[80],to:100}],{keepShading:false});applyPaintPlan([part],plan);assert.deepEqual(part.mesh.faces.map(f=>f[3]),[80,100],'swaps must not cascade into later families');
 const target=(10<<10)|(3<<7)|60,shades=createMaterialPalettePlan(part,[{from:[20,80],to:target}],{source:mesh});applyPaintPlan([part],shades);assert.deepEqual(part.mesh.faces.map(f=>f[3]&127),[30,90],'one material family keeps its native shade contrast even after an earlier paint job');
 const rig={kind:'npc',id:1610,variant:'body',mesh:{vertices:[[0,0,0],[10,0,0],[0,10,0]],faces:[[0,1,2,100]],skins:[1,2,3]}};
 bindPartToSource(part,[part],rig,{preserveLabels:true});assert.deepEqual(part.mesh.skins,[1,1,1],'verified matching labels prevent a near vertex on the wrong joint from stealing the binding');assert.equal(part.binding.preserveLabels,true);
});
