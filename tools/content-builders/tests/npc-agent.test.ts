import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createBuilderServer} from '../server';
import {applyNpcPlan} from '../npc-plan.mjs';
import {newProject,validateProject} from '../shared/project.mjs';
import {assemble} from '../shared/mesh.mjs';
import {hasOwnMotion} from '../shared/motion.mjs';
const root=path.resolve(import.meta.dirname,'../../..'),require=createRequire(path.join(root,'server/package.json'));
const {Client}=require('@modelcontextprotocol/sdk/client/index.js'),{StreamableHTTPClientTransport}=require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const {readPluginZip}=require(path.join(root,'server/plugins/tools/worldadmin/PluginZip.WorldAdmin.js'));
const data=(r:any)=>r.structuredContent??JSON.parse(r.content.find((c:any)=>c.type==='text').text);

test('NPC authoring works through MCP alone, shares UI revisions, reviews native images and exports portable artifacts',{timeout:90000},async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-npc-agent-')),app=createBuilderServer({root,directory:path.join(temp,'projects'),editors:[]}),client=new Client({name:'npc-agent-regression',version:'1'});
 await new Promise<void>(r=>app.server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${(app.server.address() as any).port}`;
 const call=(name:string,args:any={})=>client.callTool({name,arguments:args}),ok=async(name:string,args:any={})=>{const r=await call(name,args);assert.ok(!r.isError,JSON.stringify(data(r)));return data(r);};
 try{
  assert.equal((await fetch(origin+'/api/animation-projects')).status,404);
  await client.connect(new StreamableHTTPClientTransport(new URL(origin+'/mcp')));
  const listing=await client.listTools();assert.ok(listing.tools.some((t:any)=>t.name==='npc_edit'&&JSON.stringify(t.inputSchema).includes('build_face')));assert.ok(!listing.tools.some((t:any)=>t.name.startsWith('animation_')));
  const guide=await ok('npc_guide');assert.ok(guide.operations.includes('connect'));assert.ok(guide.operations.includes('attack'));assert.ok((await client.readResource({uri:'npc://guide'})).contents[0].text.includes('completion'));
  const found=await ok('npc_search',{kind:'npc',query:'goblin'});assert.ok(found.rows.length>1);
  const s=await ok('npc_source',{source:'655'});assert.ok(s.regions.length);assert.ok(s.vertices>20);assert.ok(s.palette.length);
  const created=await ok('npc_create',{template:'655',appearance:'template',intent:'variant',name:'Moss guardian',operations:[{type:'configure',preset:'melee',settings:{hitpoints:250,maxHit:18},stats:{Attack:80,Defence:70}}]});
  const id=created.projectId,part=created.parts[0].id;assert.equal(created.partCount,1);
  const bad=await call('npc_edit',{projectId:id,revision:created.revision,operations:[{type:'configure',name:'Must not save'},{type:'part',part:'missing-part',position:[1,2,3]}]});assert.equal(bad.isError,true);assert.equal(data(bad).operationIndex,1);assert.equal(data(bad).unchanged,true);assert.equal((await ok('npc_inspect',{projectId:id})).name,'Moss guardian');
  const dry=await ok('npc_edit',{projectId:id,revision:created.revision,operations:[{type:'configure',name:'Dry run'}],dryRun:true});assert.equal(dry.unchanged,true);assert.equal((await ok('npc_inspect',{projectId:id})).revision,created.revision);
  const typo=await call('npc_inspect',{projectId:id,veiw:'part'});
  assert.equal(typo.isError,true);assert.match(typo.content[0].text,/veiw/);
  const draft=await call('npc_preview',{projectId:id,revision:created.revision,format:'animation',role:'attack:draft strike',views:['front'],size:160,operations:[
   {type:'attack',as:'draft strike',values:{name:'Proposed strike'}},
   {type:'motion',part,role:'attack:draft strike',preset:'recoil',timing:{speed:1.2}},
  ]});
  assert.ok(!draft.isError,JSON.stringify(data(draft)));assert.ok(draft.content.some((c:any)=>c.type==='image'));
  assert.equal(data(draft).draft,true);assert.equal(data(draft).artifact,undefined);
  assert.equal(data(draft).role,'attack:'+data(draft).aliases['draft strike']);
  assert.equal((await ok('npc_inspect',{projectId:id,view:'motion'})).revision,created.revision);
  const beforePreview=await ok('npc_validate',{projectId:id,revision:created.revision});
  assert.equal(beforePreview.exportReady,true);assert.equal(beforePreview.pluginExportReady,false);
  assert.deepEqual(beforePreview.exportBlockers.map((row:any)=>row.code),['VISUAL_REVIEW_REQUIRED']);

  const region=s.regions.find((r:any)=>r.key!=='whole'&&r.faceCount>2),ops:any[]=[{type:'paint',part,colour:'#557744',textureMode:'replace'},{type:'drops',mode:'custom',emptyWeight:3,rows:[{item:995,min:100,max:300,weight:1}]},{type:'drop_chance',index:0,percent:40}];
  if(region)ops.push({type:'add_part',source:'655',region:region.key,name:'Guardian crest',as:'crest'},{type:'part',part:'crest',position:[0,-15,0],scale:[1.2,1.2,1.2]},{type:'attach',part:'crest',parent:part},{type:'part',part:'crest',pair:true});
  const edited=await ok('npc_edit',{projectId:id,revision:created.revision,operations:ops});assert.notEqual(edited.revision,created.revision);
  const stale=await call('npc_edit',{projectId:id,revision:created.revision,operations:[{type:'configure',name:'Stale'}]});assert.equal(data(stale).code,'REVISION_CONFLICT');assert.equal(data(stale).revision,edited.revision);
  const gameplay=await ok('npc_inspect',{projectId:id,view:'gameplay'});assert.equal(gameplay.settings.hitpoints,250);assert.equal(gameplay.namedStats.Attack,80);assert.equal(gameplay.dropAnalysis.entries[0].chance,.4);assert.equal((await ok('npc_inspect',{projectId:id,view:'drops'})).table.emptyChance,.6);
  const geom=await ok('npc_inspect',{projectId:id,view:'geometry',part,limit:5});assert.equal(geom.faces.length,5);assert.equal(geom.nextOffset,5);assert.ok(geom.vertices.length<=15);
  const unreviewed=await call('npc_export',{projectId:id,revision:edited.revision});assert.equal(data(unreviewed).code,'VISUAL_REVIEW_REQUIRED');
  const preview=await call('npc_preview',{projectId:id,revision:edited.revision,rest:true,size:160});assert.ok(!preview.isError,JSON.stringify(data(preview)));const image=preview.content.find((c:any)=>c.type==='image');assert.deepEqual([...Buffer.from(image.data,'base64').subarray(0,8)],[137,80,78,71,13,10,26,10]);assert.equal(data(preview).panels.length,3);
  const verified=await ok('npc_validate',{projectId:id,revision:edited.revision});assert.equal(verified.exportReady,true,JSON.stringify(verified));assert.equal(verified.pluginExportReady,true);
  for(const format of ['plugin','project']){const output=await ok('npc_export',{projectId:id,revision:edited.revision,format}),response=await fetch(origin+output.artifact.url),bytes=Buffer.from(await response.arrayBuffer()),resource=await client.readResource({uri:output.artifact.mcpUri});assert.equal(response.status,200);assert.deepEqual(Buffer.from(resource.contents[0].blob,'base64'),bytes);if(format==='plugin')readPluginZip(bytes);else assert.equal(JSON.parse(bytes.toString()).name,'Moss guardian');}
  const full=await ok('npc_inspect',{projectId:id,view:'project'}),ui=await fetch(origin+'/api/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({project:{...full.project,name:'Human revision'},revision:full.revision})});assert.equal(ui.status,200);const uiSaved=await ui.json();
  assert.equal(data(await call('npc_export',{projectId:id,revision:full.revision})).code,'REVISION_CONFLICT');assert.equal(data(await call('npc_export',{projectId:id,revision:uiSaved.revision})).code,'VISUAL_REVIEW_REQUIRED');
  const history=await ok('npc_inspect',{projectId:id,view:'history'});assert.ok(history.versions.some((v:any)=>v.revision===edited.revision));
  const restored=await ok('npc_restore',{projectId:id,revision:uiSaved.revision,version:edited.revision});assert.equal(restored.name,'Moss guardian');assert.equal(restored.ids.definition,created.ids.definition);
  const copy=await ok('npc_restore',{projectId:id,revision:restored.revision,copyName:'Independent guardian'});assert.notEqual(copy.projectId,id);assert.notEqual(copy.ids.definition,created.ids.definition);assert.notEqual(copy.ids.modelBase,created.ids.modelBase);
  const imported=await ok('npc_import',{project:full.project});assert.notEqual(imported.ids.definition,copy.ids.definition);assert.notEqual(imported.projectId,id);
  const replacement=await ok('npc_import',{project:{...full.project,name:'Exact round trip'},replace:true,projectId:id,revision:restored.revision});assert.equal(replacement.ids.definition,created.ids.definition);
  const moves=await ok('npc_source',{source:'655',view:'motions'}),nativeAttack=moves.attacks.rows[0];assert.ok(nativeAttack);
  const replacementDoc=(await ok('npc_inspect',{projectId:id,view:'project'})).project;
  assert.equal(hasOwnMotion(replacementDoc),false,'the fixture begins with cache-only movement');
  for(const operation of [
   {type:'transition',role:'attack',blendInMs:40,blendOutMs:80},
   {type:'ground_motion',role:'attack',parts:[part],mode:'plant',floorY:120},
   {type:'motion',part,role:'attack',timing:{speed:.8}},
  ]){
   const contract=require(path.join(root,'tools/content-builders/npc-mcp.cjs'));
   const {operations}=contract.parseCall('npc_edit',{projectId:id,revision:replacement.revision,operations:[operation]});
   assert.equal(hasOwnMotion(applyNpcPlan(replacementDoc,operations,{}).project),true,operation.type);
  }
  const adjusted=await ok('npc_edit',{projectId:id,revision:replacement.revision,operations:[
   {type:'transition',role:'attack',blendInMs:40,blendOutMs:80},
   {type:'ground_motion',role:'attack',parts:[part],mode:'plant',floorY:120},
   {type:'motion',part,role:'attack',timing:{speed:.8}},
  ]});
  const tracks=await ok('npc_inspect',{projectId:id,revision:adjusted.revision,view:'motion',role:'attack',part});
  assert.equal(tracks.transition.blendOutMs,80);assert.equal(tracks.grounding.floorY,120);assert.equal(tracks.parts[0].timing.speed,.8);
  assert.equal(data(await call('npc_inspect',{projectId:id,revision:replacement.revision,view:'motion'})).code,'REVISION_CONFLICT');
  const compiledTracks=await ok('npc_validate',{projectId:id,revision:adjusted.revision});
  assert.ok(compiledTracks.budget.motions.some((row:any)=>row.role==='attack'),'action timing/grounding/blends trigger compiled export motion');
  const cleared=await ok('npc_edit',{projectId:id,revision:adjusted.revision,operations:[
   {type:'transition',role:'attack',clear:true},
   {type:'ground_motion',role:'attack',clear:true},
   {type:'motion',part,role:'attack',timing:null},
  ]});
  const clearedTracks=await ok('npc_inspect',{projectId:id,view:'motion',role:'attack',part});
  assert.equal(clearedTracks.transition,null);assert.equal(clearedTracks.grounding,null);assert.equal(clearedTracks.parts[0].timing,null);
  const attacking=await ok('npc_edit',{projectId:id,revision:cleared.revision,operations:[{type:'attack',as:'strike',values:{name:'Heavy strike',style:nativeAttack.style,range:nativeAttack.style==='MELEE'?1:10,maxHit:16},parts:{[part]:{sequence:nativeAttack.sequence}}},{type:'motion',part,role:'idle',preset:'bob',durationMs:600}]});assert.ok(attacking.ids.attackSequenceBase);assert.equal(attacking.attacks[0].name,'Heavy strike');
  const motion=await ok('npc_preview',{projectId:id,revision:attacking.revision,role:'idle',samples:3,size:160});assert.equal(motion.panels.length,9);
  const validAttacks=await ok('npc_validate',{projectId:id,revision:attacking.revision});assert.equal(validAttacks.exportReady,true,JSON.stringify(validAttacks));assert.ok(validAttacks.animations.length);
  const attackPreview=await ok('npc_preview',{projectId:id,revision:attacking.revision,role:`attack:${attacking.attacks[0].id}`,samples:2,size:160});assert.equal(attackPreview.panels.length,6);
  const movieArgs={projectId:id,revision:attacking.revision,role:`attack:${attacking.attacks[0].id}`,format:'animation',views:['front']};
  const smallMovie=await ok('npc_preview',{...movieArgs,size:160}),largeMovie=await ok('npc_preview',{...movieArgs,size:200});
  assert.notEqual(smallMovie.artifact.mcpUri,largeMovie.artifact.mcpUri);
  const oldMovie=await client.readResource({uri:smallMovie.artifact.mcpUri});
  assert.equal(Buffer.from(oldMovie.contents[0].blob,'base64').length,smallMovie.artifact.bytes);
  await ok('npc_export',{projectId:id,revision:attacking.revision});
  const html=await (await fetch(origin+'/?view=npc')).text(),workspace=await (await fetch(origin+attacking.workspaceUrl)).text();assert.match(html,/id="npc-agent-link"/);assert.match(html,/id="build-library"/);assert.match(workspace,/Back to NPC Creator/);assert.match(workspace,/Copy task for agent/);
  assert.equal((await fetch(origin+'/api/npc-agent',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://example.com'},body:'{}'})).status,403);
  const invalid=await call('npc_edit',{projectId:id,revision:attacking.revision,operations:[{type:'configure',unexpected:true}]});assert.equal(invalid.isError,true);assert.match(invalid.content[0].text,/unexpected|unrecognized/i);
  const absent=await call('npc_edit',{projectId:id,revision:attacking.revision,operations:[{type:'animation',role:'idle',clip:'self',savedProjectId:'absent'}]});assert.equal(data(absent).code,'ANIMATION_PROVIDER_UNAVAILABLE');
 }finally{await client.close();app.server.closeAllConnections();await new Promise<void>(r=>app.server.close(()=>r()));app.cache.close();fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});}
});

test('NPC plans expose custom geometry, topology, materials, mirroring and dependency-safe removal',()=>{
 const mesh={vertices:[[-10,0,0],[10,0,0],[0,-20,0],[0,0,20]],faces:[[0,2,1,32000],[0,1,3,32000],[1,2,3,32000]]};
 const p=validateProject(newProject('geometry','npc',{name:'Shape',kind:'npc',id:655,variant:'body',mesh,fields:{combatLevel:1,size:1}}, {definition:58000,modelBase:1100000,sequenceBase:50000},'test'));
 const part=p.parts[0].id,context:any={};
 const edited=applyNpcPlan(p,[{type:'build_face',part,corners:[{vertex:0},{vertex:3},{vertex:2}].map(x=>x.vertex),materialFace:0},{type:'material',part,selection:{faces:[0]},alpha:50,textureId:-1},{type:'paint',part,selection:{faces:[1]},colour:'#ff0000',textureMode:'replace',keepShading:false},{type:'sculpt',part,tool:'smooth',center:[0,0,0],radius:100,amount:1},{type:'duplicate',part,name:'Twin',as:'twin',position:[30,0,0]},{type:'attach',part:'twin',parent:part,followParent:true}],context);
 assert.equal(edited.project.parts[0].mesh.faces.length,4);assert.equal(edited.project.parts[0].mesh.alpha[0],50);assert.equal(edited.project.parts[1].rigMode,'parent');assert.equal(p.parts[0].mesh.faces.length,3);
 assert.throws(()=>applyNpcPlan(edited.project,[{type:'remove',part,cascade:false}],context),/children/);
 const removed=applyNpcPlan(edited.project,[{type:'remove',part:'Twin',cascade:false}],context);assert.equal(removed.project.parts.length,1);assert.ok(assemble(removed.project.parts,'body').faces.length);
 const extracted=applyNpcPlan(removed.project,[{type:'extract',part,selection:{faces:[0]},name:'Patch',as:'patch'},{type:'part',part:'patch',visible:false}],context);assert.equal(extracted.project.parts.length,2);
 assert.throws(()=>applyNpcPlan(p,[{type:'vertices',part,updates:[{index:100,position:[0,0,0]}]}],context),/vertex/);
 const filled=applyNpcPlan(p,[{type:'fill_opening',part,opening:0,materialFace:0}],context);assert.equal(filled.project.parts[0].mesh.faces.length,4);
 const disk={vertices:[[-10,-10,0],[10,-10,0],[10,10,0],[-10,10,0]],faces:[[0,1,2,32000],[0,2,3,32000]]},cap={...disk,vertices:disk.vertices.map(v=>[v[0],v[1],30]),faces:disk.faces.map(f=>[f[2],f[1],f[0],f[3]])};
 const base=structuredClone(p);base.parts[0].mesh=disk;
 const joined=applyNpcPlan(base,[{type:'add_mesh',name:'Cap',mesh:cap,as:'cap'},{type:'connect',source:part,target:'cap',mode:'openings',sourceOpening:0,targetOpening:0,name:'Bridge',as:'bridge'}],context);
 const contract=require(path.join(root,'tools/content-builders/npc-mcp.cjs'));
 const parsed=contract.parseCall('npc_edit',{projectId:p.id,revision:'a'.repeat(20),operations:[
  {type:'add_mesh',name:'Cap',mesh:cap,as:'cap'},
  {type:'connect',source:part,target:'cap',mode:'surface',sourceHit:{faceId:0},targetHit:{faceId:0},as:'surface'}
 ]});
 const surface=applyNpcPlan(base,parsed.operations,context);
 assert.equal(surface.project.parts[2].id,surface.aliases.surface);
 assert.equal(assemble(surface.project.parts,'body').faces.length,12);
 assert.equal(base.parts.length,1,'a planned surface join leaves the input geometry untouched');
 assert.equal(joined.project.parts.length,3);assert.ok(joined.project.parts[2].mesh.vertexLinks.length);assert.equal(assemble(joined.project.parts,'body').faces.length,12);
 assert.throws(()=>applyNpcPlan(joined.project,[{type:'remove',part:'Cap',cascade:false}],context),/connections/);
 const disconnected=applyNpcPlan(joined.project,[{type:'remove',part:'Cap',cascade:true}],context);assert.equal(disconnected.project.parts.length,1);
});


test('NPC palette rerolls accept whole-creature colour pools through the MCP contract',()=>{
 const mesh={vertices:[[-10,0,0],[10,0,0],[0,-20,0]],faces:[[0,2,1,32000]]},p=validateProject(newProject('palette','npc',{name:'Palette',kind:'npc',id:655,variant:'body',mesh,fields:{combatLevel:1,size:1}},{definition:58000,modelBase:1100000},'test'));
 const contract=require(path.join(root,'tools/content-builders/npc-mcp.cjs')),plan=variation=>contract.parseCall('npc_edit',{projectId:p.id,revision:'a'.repeat(20),operations:[{type:'palette',colours:['#228844','#33bb55','#7744bb'],variation,keepShading:false}]}).operations;
 const first=applyNpcPlan(p,plan(0),{}),next=applyNpcPlan(p,plan(1),{});assert.notDeepEqual(first.project.parts[0].mesh.faces,next.project.parts[0].mesh.faces);assert.equal(p.parts[0].mesh.faces[0][3],32000,'reroll plans do not edit the input project');
});
