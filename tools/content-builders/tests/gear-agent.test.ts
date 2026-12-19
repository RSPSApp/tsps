import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {unpackPreview} from '../shared/preview-transport.mjs';
import {createBuilderServer} from '../server';
const root=path.resolve(import.meta.dirname,'../../..'),require=createRequire(path.join(root,'server/package.json'));
const {Client}=require('@modelcontextprotocol/sdk/client/index.js'),{StreamableHTTPClientTransport}=require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const {readPluginZip}=require(path.join(root,'server/plugins/tools/worldadmin/PluginZip.WorldAdmin.js'));
const data=(r:any)=>r.structuredContent??JSON.parse(r.content.find(c=>c.type==='text').text);
async function fixture(run:any,editors:string[]=[]){const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-gear-agent-')),app=createBuilderServer({root,directory:path.join(temp,'projects'),editors}),client=new Client({name:'gear-regression',version:'1'});
    await new Promise<void>(r=>app.server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${(app.server.address() as any).port}`;
    const call=(name:string,args:any={})=>client.callTool({name,arguments:args}),ok=async(name:string,args:any={})=>{const r=await call(name,args);assert.ok(!r.isError,JSON.stringify(data(r)));return data(r);};
    try{await client.connect(new StreamableHTTPClientTransport(new URL(origin+'/mcp')));await run({app,client,origin,call,ok,temp});}finally{await client.close();await new Promise<void>(r=>app.server.close(()=>r()));app.cache.close();fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});}
}
test('HTTP fitting previews reuse compressed responses and invalidate for geometry, motion and body changes',{timeout:60000},async()=>fixture(async({app,origin,ok})=>{
    const saved=await ok('gear_create',{name:'Preview reuse',items:[{template:'4587'}]}),project=(await ok('gear_inspect',{projectId:saved.projectId,view:'project'})).project;
    let calls=0;const animate=app.cache.animateGear;
    app.cache.animateGear=(...args)=>{calls++;return {mesh:{vertices:[[calls,0,0]],faces:[]},frames:[{duration:20,vertices:[[calls,0,0]]}]};};
    const input={projects:[project],variant:'male',sequence:project.animations.idle,visible:true,style:'character'};
    const request=async(value,encoding='gzip',packed=false)=>{const response=await fetch(origin+'/api/animate-gear',{method:'POST',headers:{'Content-Type':'application/json','Accept-Encoding':encoding,...(packed?{'X-Creator-Preview-Encoding':'native-arrays/1'}:{})},body:JSON.stringify(value)});assert.equal(response.status,200);return {response,data:await response.json()};};
    try{
        const first=await request(input),second=await request(input);assert.equal(calls,1);assert.deepEqual(second.data,first.data);
        assert.equal(first.response.headers.get('content-encoding'),'gzip');assert.equal(second.response.headers.get('x-creator-preview-cache'),'hit');
        assert.deepEqual((await request(input,'identity')).data,first.data);assert.equal(calls,1);
        const changed=structuredClone(input);changed.projects[0].parts[0].mesh.vertices[0][0]++;
        await request(changed);await request({...input,visible:false});await request({...input,sequence:project.animations.walk});
        assert.equal(calls,4,'each changed preview must be regenerated');
        const compact=await request(input,'gzip',true);assert.equal(compact.data.frameEncoding,'native-arrays/1');
        assert.deepEqual(unpackPreview(compact.data),{mesh:{vertices:[[5,0,0]],faces:[]},frames:[{duration:20,vertices:[[5,0,0]]}]});
        const again=await request({...input,editor:{tabId:'another-tab'}},'gzip',true);assert.equal(calls,5);assert.deepEqual(again.data,compact.data,'editor presence does not invalidate a motion');
        const unaligned=await request({...input,unaligned:true}),alignedInput=structuredClone(input);alignedInput.projects[0].animationAlignments=[{sequenceId:input.sequence,variant:'male',position:[8,0,0],rotation:[0,0,20],pivot:[-30,-95,0]}];
        assert.deepEqual((await request({...alignedInput,unaligned:true})).data,unaligned.data);assert.equal(calls,6,'local fitting metadata must not invalidate unaligned native poses');
        await request(alignedInput);assert.equal(calls,7,'regular previews still apply and invalidate for saved fitting');
    }finally{app.cache.animateGear=animate;}
}));
test('MCP authors complete gear sets with concurrent UI protection, native images, effects and portable exports',{timeout:90000},async()=>fixture(async({app,client,origin,call,ok})=>{
    assert.match(client.getInstructions(), /game MCP at http:\/\/127\.0\.0\.1:\d+\/mcp and start with map_guide/);
    const tools=(await client.listTools()).tools;assert.ok(tools.some(t=>t.name==='gear_edit'&&JSON.stringify(t.inputSchema).includes('face_add')));assert.ok(tools.some(t=>t.name==='npc_guide'),'the shared endpoint retains other creators');assert.ok(!tools.some(t=>t.name==='animation_edit'),'gear does not require the animation service');
    const guide=await ok('gear_guide');assert.ok(guide.workflow.length>=8);assert.match((await client.readResource({uri:'gear://guide'})).contents[0].text,/qualityChecklist/);
    for(const topic of ['data','geometry','paint','effects','visuals','animation','examples'])assert.equal((await ok('gear_guide',{topic})).topic,topic);
    const found=await ok('gear_search',{kind:'item',query:'Dragon scimitar',limit:3});assert.ok(found.rows.length);const ref=await ok('gear_reference',{kind:'item',asset:'4587',variant:'male',geometry:true,limit:5});assert.equal(ref.geometry.vertices.length,5);assert.ok(ref.parts.length);
    const donorImage=await call('gear_reference',{kind:'item',asset:'4587',variant:'male',preview:true});assert.ok(donorImage.content.some(block=>block.type==='image'));
    const textures=await ok('gear_search',{kind:'texture',limit:1});assert.ok(textures.rows.length);const textureImage=await call('gear_reference',{kind:'texture',asset:String(textures.rows[0].id),preview:true});assert.ok(textureImage.content.some(block=>block.type==='image'),JSON.stringify(data(textureImage)));
    const movementImage=await call('gear_reference',{kind:'motion',asset:'808',preview:true});assert.ok(movementImage.content.some(block=>block.type==='image'),JSON.stringify(data(movementImage)));
    const graphics=await ok('gear_search',{kind:'graphic',limit:1});const graphicImage=await call('gear_reference',{kind:'graphic',asset:String(graphics.rows[0].id),preview:true});assert.ok(graphicImage.content.some(block=>block.type==='image'),JSON.stringify(data(graphicImage)));
    const sounds=await ok('gear_search',{kind:'sound',limit:1});const audio=await call('gear_reference',{kind:'sound',asset:String(sounds.rows[0].id),preview:true});assert.ok(audio.content.some(block=>block.type==='audio'),JSON.stringify(data(audio)));
    let saved=await ok('gear_create',{name:'Agent emberguard',items:[{template:'4587',name:'Ember blade'},{template:'1163',name:'Ember helm'}]});assert.equal(saved.items.length,2);assert.notEqual(saved.items[0].ids.definition,saved.items[1].ids.definition);
    const id=saved.projectId,initial=saved.revision,blade=saved.items[0].id,helm=saved.items[1].id,parts=await ok('gear_inspect',{projectId:id,item:blade,view:'parts'}),male=parts.parts.find(p=>p.variant==='male');assert.ok(male);
    const plan=[{type:'settings',item:blade,examine:'A banked ember within steel.',bonuses:{'Slash attack':85,'Magic damage %':2.5},requirements:{Attack:70,Sailing:10}},{type:'palette',item:blade,colours:['#783d22','#ffab44'],keepShading:true},{type:'special',item:blade,template:'4587',values:{name:'Ember cleave',energy:35}},{type:'passive',item:helm,fullSet:true,values:{name:'Ember recovery',trigger:'interval',intervalTicks:10,actions:[{type:'heal',percent:2,minimum:1,basis:'max'}]}},{type:'visual',item:blade,kind:'textures',part:male.id,values:{name:'Runes',pattern:'runes',colours:['#181020','#7b32c9','#ffba44']}},{type:'visual',item:blade,kind:'particles',part:male.id,values:{name:'Sparks',capacity:8,origin:[0,-25,0]}},{type:'visual',item:blade,kind:'models',part:male.id,values:{name:'Warmth',type:'wave',amplitude:1}}];
    const dry=await ok('gear_edit',{projectId:id,revision:initial,operations:plan,dryRun:true});assert.equal(dry.unchanged,true);assert.equal((await ok('gear_inspect',{projectId:id})).revision,initial);
    const bad=await call('gear_edit',{projectId:id,revision:initial,operations:[plan[0],{type:'part_update',item:blade,part:'missing',values:{position:[0,0,0]}}]});assert.equal(bad.isError,true);assert.equal(data(bad).operationIndex,1);assert.equal(data(bad).unchanged,true);assert.equal((await ok('gear_inspect',{projectId:id})).revision,initial);
    saved=await ok('gear_edit',{projectId:id,revision:initial,operations:plan});assert.notEqual(saved.revision,initial);const fields=await ok('gear_inspect',{projectId:id,item:blade,view:'data'});assert.equal(fields.settings.bonuses[1],85);assert.equal(fields.settings.bonuses[12],2.5);assert.equal(fields.settings.requirements[23],10);
    const stale=await call('gear_edit',{projectId:id,revision:initial,operations:[plan[0]]});assert.equal(data(stale).code,'REVISION_CONFLICT');assert.equal(data(stale).revision,saved.revision);
    const effects=await ok('gear_inspect',{projectId:id,item:helm,view:'effects'});assert.equal(effects.effects.passives[0].set.required,2);assert.ok(effects.effects.passives[0].set.pieces.some(p=>p.itemIds.includes(`item:${blade}`)));
    const behavior=await ok('gear_simulate',{projectId:id,revision:saved.revision,item:blade});assert.ok(behavior.special);
    for(const variant of ['inventory','male','female']){const preview=await call('gear_preview',{projectId:id,revision:saved.revision,item:blade,variant,timesMs:[0,500],size:160});assert.ok(!preview.isError,JSON.stringify(data(preview)));const image=Buffer.from(preview.content.find(c=>c.type==='image').data,'base64');assert.deepEqual([...image.subarray(0,8)],[137,80,78,71,13,10,26,10]);assert.equal(data(preview).panels.length,4);}
    const movement=await ok('gear_search',{kind:'motion',query:'808'});assert.ok(movement.rows.length);assert.ok(!(await call('gear_preview',{projectId:id,revision:saved.revision,item:blade,motion:String(movement.rows[0].id),timesMs:[0,500],size:160})).isError);
    const verified=await ok('gear_validate',{projectId:id,revision:saved.revision});assert.equal(verified.exportReady,true,JSON.stringify(verified));
    const exported=await ok('gear_export',{projectId:id,revision:saved.revision}),download=await fetch(origin+exported.artifact.url),bytes=Buffer.from(await download.arrayBuffer());assert.equal(download.status,200);assert.equal(createHash('sha256').update(bytes).digest('hex'),exported.artifact.sha256);assert.match(readPluginZip(bytes).source,/gear-set/);const resource=await client.readResource({uri:exported.artifact.mcpUri});assert.deepEqual(Buffer.from(resource.contents[0].blob,'base64'),bytes);
    const backup=await ok('gear_export',{projectId:id,revision:saved.revision,format:'project'}),project=JSON.parse(fs.readFileSync(backup.artifact.path,'utf8'));const imported=await ok('gear_import',{project,name:'Independent emberguard'});assert.notEqual(imported.projectId,id);assert.notEqual(imported.items[0].ids.definition,saved.items[0].ids.definition);assert.equal((await ok('gear_validate',{projectId:imported.projectId,revision:imported.revision})).exportReady,true);
    // The visual editor writes through the same store. The old agent revision must fail.
    const ui=app.store.read(id);ui.project.name='Human adjustment';const human=app.store.save(ui.project,ui.revision);assert.equal(data(await call('gear_export',{projectId:id,revision:saved.revision})).code,'REVISION_CONFLICT');
    const history=await ok('gear_inspect',{projectId:id,view:'history'});assert.ok(history.versions.some(row=>row.revision===initial));const restored=await ok('gear_restore',{projectId:id,revision:human.revision,version:initial});assert.equal(restored.name,'Agent emberguard');
    const copy=await ok('gear_restore',{projectId:id,revision:restored.revision,copyName:'Copied emberguard'});assert.notEqual(copy.items[0].ids.modelBase,restored.items[0].ids.modelBase);
    for(const asset of ['/gear-agent','/gear-agent-workspace.mjs','/gear-agent.css'])assert.equal((await fetch(origin+asset)).status,200);
    const main=await(await fetch(origin+'/?view=gear')).text();assert.match(main,/id="gear-agent-link"/);assert.match(main,/data-mode="build"/);const runtime=await(await fetch(origin+'/app.mjs')).text();assert.match(runtime,/gear-agent-link'\)\.hidden=!gear/);
    assert.equal((await fetch(origin+'/api/gear-agent',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://elsewhere.test'},body:'{}'})).status,403);
    assert.equal(data(await call('gear_edit',{projectId:id,revision:restored.revision,operations:[{type:'patch',item:blade,path:'/__proto__/polluted',value:true}]})).code,'INVALID_PATH');
}));

test('gear kitbashes selected donors and custom components, retains material provenance, and reviews complete interpolated motion',{timeout:90000},async()=>fixture(async({app,client,origin,call,ok})=>{
    const guide=await ok('gear_guide',{topic:'construction'});assert.ok(guide.shapes.loft);assert.match(JSON.stringify(guide),/palette/);
    const native=app.cache.describe('item',4587,'male'),selected=[17,28,39];
    const ref=await call('gear_reference',{kind:'item',asset:'4587',variant:'male',selection:{indices:selected},geometry:true,preview:true});
    assert.ok(!ref.isError,JSON.stringify(data(ref)));assert.equal(data(ref).faces,selected.length);assert.deepEqual(data(ref).geometry.selectedFaceIndices,selected);assert.ok(data(ref).rig.some(row=>row.label===50));
    let saved=await ok('gear_create',{name:'Kitbash construction regression',items:[{template:'4587'}],appearance:'blank',intent:'custom'}),id=saved.projectId;
    assert.ok((await ok('gear_inspect',{projectId:id,view:'project'})).project.parts.every(p=>!p.visible));assert.equal((await ok('gear_validate',{projectId:id,revision:saved.revision})).exportReady,false,'a blank draft cannot export an empty inventory model');
    const spec={kind:'loft',segments:6,stations:[{center:[0,-60,0],radius:[1,1]},{center:[0,-30,0],radius:[5,2]},{center:[0,0,0],radius:[3,2]}],colour:'#c4d3d6'};
    saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'design',intent:'custom',brief:'A bespoke blade with native scimitar and sword fittings.'},{type:'part_add',source:'4587',variant:'male',name:'Scimitar fitting',selection:{indices:selected}},{type:'part_add',source:'1289',variant:'male',name:'Sword fitting',selection:{indices:[0,1,2,3,4,5,6,7,8,9]}},{type:'shape',variant:'male',name:'Bespoke blade',spec},{type:'part_update',part:'Bespoke blade',values:{position:[5,-4,2],rotation:[0,12,0],mirror:true}},{type:'fit_rig',part:'Bespoke blade',labels:[50]}]});
    const before=await ok('gear_inspect',{projectId:id,view:'project'}),blade=before.project.parts.find(p=>p.name==='Bespoke blade');assert.ok(blade.mesh.skins.every(label=>label===50),'a custom blade must stay on the weapon joint instead of nearby body joints');assert.deepEqual(blade.position,[0,0,0]);
    saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'shape',part:'Bespoke blade',spec}]});
    const regenerated=(await ok('gear_inspect',{projectId:id,view:'project'})).project.parts.find(p=>p.id===blade.id);assert.deepEqual(regenerated.mesh.faces,blade.mesh.faces,'mirrored component regeneration keeps outward face winding');assert.deepEqual(regenerated.mesh.vertices.map(v=>v.map(Math.round)),blade.mesh.vertices.map(v=>v.map(Math.round)));
    const construction=await ok('gear_inspect',{projectId:id,view:'construction'});assert.equal(construction.contributors.length,2);assert.ok(construction.composition.customFaces>0);assert.equal(construction.design.intent,'custom');
    saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'paint',part:'Scimitar fitting',colour:'#000000'},{type:'palette',parts:['Scimitar fitting'],swaps:[{from:[native.mesh.faces[17][3]],to:'#c58d42'}],fromSource:true},{type:'generate_views',targets:['female','inventory']}]});
    const painted=(await ok('gear_inspect',{projectId:id,view:'project'})).project,donor=painted.parts.find(p=>p.name==='Scimitar fitting'&&p.variant==='male'),female=painted.parts.find(p=>p.name==='Scimitar fitting'&&p.variant==='female');
    assert.deepEqual(donor.mesh.sourceFaces,selected);assert.notEqual(donor.mesh.faces[0][3],0);assert.deepEqual(female.mesh.sourceFaces,selected);assert.equal(female.geometrySource.id,4587);assert.equal((await ok('gear_inspect',{projectId:id,view:'construction',variant:'female'})).contributors.length,2,'fitted model views retain native kitbash provenance');
    const comparison=await call('gear_compare',{projectId:id,revision:saved.revision,variant:'male',views:['top','side'],size:160});assert.ok(!comparison.isError,JSON.stringify(data(comparison)));assert.equal(data(comparison).sharedScale,true);
    for(const variant of ['male','female']){
        const preview=await call('gear_preview',{projectId:id,revision:saved.revision,variant,role:'walk',format:'animation',views:['back'],size:160,body:false,loop:false});assert.ok(!preview.isError,JSON.stringify(data(preview)));const d=data(preview);assert.ok(d.frames>10);assert.ok(d.sampleStepMs<=40);assert.ok(d.nativeDurationMs>0);assert.ok(Buffer.from(preview.content.find(c=>c.type==='image').data,'base64').includes(Buffer.from('acTL')));
        const response=await fetch(origin+d.artifact.url);assert.match(response.headers.get('content-type'),/image\/png/);assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'),d.artifact.sha256);assert.equal((await client.readResource({uri:d.artifact.mcpUri})).contents[0].mimeType,'image/png');
    }
    const focus=await call('gear_preview',{projectId:id,revision:saved.revision,variant:'male',role:'attack',focusPart:blade.id,format:'animation',views:['top'],size:160});assert.ok(!focus.isError,JSON.stringify(data(focus)));
    assert.equal((await ok('gear_validate',{projectId:id,revision:saved.revision})).exportReady,true);const exported=await ok('gear_export',{projectId:id,revision:saved.revision});assert.ok(readPluginZip(fs.readFileSync(exported.artifact.path)).manifest);
    const stale=await call('gear_preview',{projectId:id,revision:before.revision,format:'animation'});assert.equal(data(stale).code,'REVISION_CONFLICT');
}));

test('gear mesh authoring preserves rigs, supports face edits, view generation and copied visual layers',{timeout:60000},async()=>fixture(async({ok,call})=>{
    let saved=await ok('gear_create',{name:'Mesh authoring',items:[{template:'1163'}]});const id=saved.projectId;
    const mesh={vertices:[[0,0,0],[20,0,0],[0,-20,0],[0,0,20]],faces:[[0,1,2,5000],[0,3,1,5000],[0,2,3,5000],[1,3,2,5000]],skins:[0,0,0,0]};
    saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'mesh',name:'Crest',variant:'male',mesh,fitRig:true},{type:'part_update',part:'Crest',values:{position:[0,-20,0],scale:[.5,.5,.5]}},{type:'paint',part:'Crest',selection:{indices:[0]},colour:'#4466bb'},{type:'visual',kind:'textures',part:'Crest',values:{name:'Crest surface',source:'frames',frames:[{size:8,pixels:Buffer.alloc(8*8*4,255).toString('base64')}]}}]});
    const parts=await ok('gear_inspect',{projectId:id,view:'parts'}),crest=parts.parts.find(p=>p.name==='Crest'),base=parts.parts.find(p=>p.variant==='male'&&p.name!=='Crest');assert.ok(crest);
    let geo=await ok('gear_inspect',{projectId:id,view:'geometry',part:crest.id,selection:{indices:[0]},limit:10});assert.equal(geo.selectedFaceCount,1);assert.ok(geo.vertices.every(v=>v.skin>=0));
    saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'part_parent',part:crest.id,parent:base.id},{type:'part_copy',part:crest.id,variant:'female',name:'Female crest'},{type:'sculpt',part:crest.id,tool:'offset',selection:{indices:[0]},amount:.1}]});
    let visuals=await ok('gear_inspect',{projectId:id,view:'visuals'});assert.equal(visuals.visuals.textures.length,2);assert.notEqual(visuals.visuals.textures[0].partId,visuals.visuals.textures[1].partId);
    const femaleId=visuals.visuals.textures[1].partId,layerIds=visuals.visuals.textures.map(row=>row.id);
    saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'generate_views',targets:['female','inventory']},{type:'part_parent',part:crest.id,parent:null}]});
    visuals=await ok('gear_inspect',{projectId:id,view:'visuals'});assert.equal(visuals.visuals.textures.length,3);assert.ok(layerIds.every(id=>visuals.visuals.textures.some(row=>row.id===id)));assert.ok(visuals.visuals.textures.some(row=>row.partId===femaleId),'regeneration keeps the existing female target');
    saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'generate_views',targets:['female','inventory']}]});assert.equal((await ok('gear_inspect',{projectId:id,view:'visuals'})).visuals.textures.length,3);
    assert.equal((await ok('gear_validate',{projectId:id,revision:saved.revision})).exportReady,true);
    const full=await ok('gear_inspect',{projectId:id,view:'project'});assert.ok(full.project.parts.some(p=>p.variant==='female'&&p.source.region==='generated'));
    saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'mesh',name:'Patch',variant:'male',mesh},{type:'faces_delete',part:'Patch',selection:{indices:[3]}},{type:'fill_opening',part:'Patch',vertices:[1,2,3]}]});assert.equal((await ok('gear_inspect',{projectId:id,view:'geometry',part:'Patch'})).faceCount,4);
    assert.equal((await ok('gear_validate',{projectId:id,revision:saved.revision})).exportReady,true);
}));

test('gear plans join custom parts, preserve donor regions, copy set items and remove dependent layers atomically',{timeout:60000},async()=>fixture(async({ok,call})=>{
    let saved=await ok('gear_create',{name:'Joined armor',items:[{template:'1163'}]});const id=saved.projectId;
    const front={vertices:[[0,0,0],[10,0,0],[0,10,0]],faces:[[0,1,2,100]]},back={vertices:[[0,0,10],[10,0,10],[10,10,10],[0,10,10]],faces:[[2,1,0,200],[3,2,0,200]]};
    saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'mesh',name:'First boundary',variant:'male',mesh:front},{type:'mesh',name:'Second boundary',variant:'male',mesh:back},{type:'connect',source:'First boundary',destination:'Second boundary',mode:'openings',name:'Armor bridge'},{type:'visual',kind:'particles',part:'First boundary',values:{name:'Dust',capacity:2}},{type:'part_add',source:'4587',sourceVariant:'male',variant:'male',name:'Donor blade',selection:{indices:[0,1,2]},fitRig:true}]});
    let full=await ok('gear_inspect',{projectId:id,view:'project'});const bridge=full.project.parts.find(p=>p.name==='Armor bridge');assert.equal(bridge.mesh.faces.length,7);assert.ok(bridge.mesh.vertexLinks.length);const donor=full.project.parts.find(p=>p.name==='Donor blade');assert.equal(donor.mesh.faces.length,3);assert.ok(donor.mesh.sourceVertices.length);
    const original=saved.items[0].id;
    saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'item_copy',item:original,name:'Spare helm'}]});assert.equal(saved.items.length,2);assert.notEqual(saved.items[0].ids.definition,saved.items[1].ids.definition);const copied=saved.items[1].id;
    const previousIdentity=saved.items[0].ids.definition;saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'reassign_ids'}]});assert.notEqual(saved.items[0].ids.definition,previousIdentity);
    saved=await ok('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'part_remove',item:original,part:'First boundary'},{type:'patch',item:original,path:'/settings/value',value:1000},{type:'item_remove',item:copied}]});
    full=await ok('gear_inspect',{projectId:id,view:'project'});assert.equal(full.project.items.length,1);assert.ok(!full.project.items[0].parts.some(p=>p.name==='Armor bridge'));assert.equal(full.project.items[0].visuals.particles.length,0);assert.equal(full.project.items[0].settings.value,1000);
    assert.equal((await ok('gear_validate',{projectId:id,revision:saved.revision})).exportReady,true);
    const failed=await call('gear_edit',{projectId:id,revision:saved.revision,operations:[{type:'visual',item:original,kind:'textures',part:'Donor blade',copy:true}]});assert.equal(data(failed).code,'INVALID_LAYER');assert.equal((await ok('gear_inspect',{projectId:id})).revision,saved.revision);
}));


test('gear assigns and previews saved player animations through the optional shared animation provider',{timeout:60000},async()=>fixture(async({ok,call})=>{
    const clip=await ok('animation_create',{name:'Custom blade swing',actor:'player',equipment:{weapon:'4587'},durationMs:1200,recipe:'attack'});
    let gear=await ok('gear_create',{name:'Animated blade',items:[{template:'4587'}]});
    gear=await ok('gear_edit',{projectId:gear.projectId,revision:gear.revision,operations:[{type:'animation',role:'attack',motion:clip.projectId,saved:true}]});
    const fields=await ok('gear_inspect',{projectId:gear.projectId,view:'data'});assert.equal(fields.animations.attack,clip.sequenceId);assert.equal(fields.animationDependencies[0].projectId,clip.projectId);
    const sheet=await call('gear_preview',{projectId:gear.projectId,revision:gear.revision,motion:clip.projectId,variant:'male',timesMs:[0,400,800],size:160});assert.ok(!sheet.isError,JSON.stringify(data(sheet)));assert.ok(sheet.content.some(block=>block.type==='image'));
    const verified=await ok('gear_validate',{projectId:gear.projectId,revision:gear.revision});assert.equal(verified.exportReady,true,JSON.stringify(verified));assert.ok(verified.requirements.some(value=>value.startsWith('plugin:Animation')));
},['animation']));


test('MCP fits complete held items per discovered motion and worn variant without assigning the trial',{timeout:60000},async()=>fixture(async({ok,call})=>{
    let saved=await ok('gear_create',{name:'Alignment fixture',items:[{template:'4587'}]});
    const original=(await ok('gear_inspect',{projectId:saved.projectId,view:'project'})).project;
    const motions=await ok('gear_search',{kind:'motion',query:'elder maul'}),walk=motions.rows.find(row=>/Walk$/.test(row.name));assert.ok(walk);
    saved=await ok('gear_edit',{projectId:saved.projectId,revision:saved.revision,operations:[{type:'animation_align',motion:String(walk.id),variant:'both',position:[8,-4,12],rotation:[0,0,20]}]});
    const inspect=await ok('gear_inspect',{projectId:saved.projectId,view:'animation',variant:'male'});assert.equal(inspect.fitting.editable,true);assert.equal(inspect.alignments.length,2);
    assert.notDeepEqual(inspect.alignments[0].pivot,inspect.alignments[1].pivot,'each fit gets its own native hand pivot');assert.deepEqual(inspect.animations,original.animations,'fitting a trial must not assign it');
    const preview=await ok('gear_preview',{projectId:saved.projectId,revision:saved.revision,variant:'male',motion:String(walk.id),timesMs:[0,100],views:['front'],size:160});assert.ok(preview);
    const invalid=await call('gear_edit',{projectId:saved.projectId,revision:saved.revision,operations:[{type:'animation_align',motion:String(walk.id),position:[NaN,0,0]}]});assert.ok(invalid.isError);
    saved=await ok('gear_edit',{projectId:saved.projectId,revision:saved.revision,operations:[{type:'animation_align',motion:String(walk.id),variant:'male',reset:true}]});
    const remaining=await ok('gear_inspect',{projectId:saved.projectId,view:'animation',variant:'female'});assert.equal(remaining.alignments.length,1);assert.equal(remaining.alignments[0].variant,'female');
}));


test('MCP component palettes also paint linked model views',{timeout:60000},async()=>fixture(async({ok})=>{
    let saved=await ok('gear_create',{name:'Shared palette',items:[{template:'4587'}]}),p=(await ok('gear_inspect',{projectId:saved.projectId,view:'project'})).project;
    saved=await ok('gear_edit',{projectId:saved.projectId,revision:saved.revision,operations:[{type:'generate_views',targets:['female','inventory']}]});p=(await ok('gear_inspect',{projectId:saved.projectId,view:'project'})).project;
    const inventory=p.parts.find(part=>part.variant==='inventory');saved=await ok('gear_edit',{projectId:saved.projectId,revision:saved.revision,operations:[{type:'palette',parts:[inventory.id],colours:['#224477'],keepShading:false}]});
    p=(await ok('gear_inspect',{projectId:saved.projectId,view:'project'})).project;
    for(const part of p.parts)assert.ok(part.mesh.faces.every(face=>face[3]===p.parts[0].mesh.faces[0][3]),'every linked gear view receives the palette');
    for(const variation of [0,1]){const before=structuredClone(p);saved=await ok('gear_edit',{projectId:saved.projectId,revision:saved.revision,operations:[{type:'palette',colours:['#228844','#33bb55','#7744bb'],variation,keepShading:false}]});p=(await ok('gear_inspect',{projectId:saved.projectId,view:'project'})).project;assert.notDeepEqual(p.parts[0].mesh.faces,before.parts[0].mesh.faces);for(const part of p.parts)assert.deepEqual(part.mesh.faces.map(face=>face[3]),p.parts[0].mesh.faces.map(face=>face[3]));}

}));


test('gear MCP copies saved items, reuses donor face IDs and honors equipped alternatives',{timeout:60000},async()=>fixture(async({client,ok,call,origin})=>{
    const gearOnly=new Client({name:'gear-only-regression',version:'1'});
    try{
        await gearOnly.connect(new StreamableHTTPClientTransport(new URL(origin+'/gear-mcp')));
        assert.ok((await gearOnly.listTools()).tools.every(tool=>tool.name.startsWith('gear_')));
        assert.match(gearOnly.getInstructions(),/gear_guide/);
        assert.doesNotMatch(gearOnly.getInstructions(),/npc_guide|quest_guide/);
    }finally{await gearOnly.close();}
    const typo=await call('gear_search',{kind:'item',qurey:'4587'});
    assert.equal(typo.isError,true);
    assert.equal((await fetch(origin+'/quest-mcp')).status,404);

    let source=await ok('gear_create',{name:'Saved blade',items:[{template:'4587'}]});
    const sourceId=source.projectId,initialRevision=source.revision;
    source=await ok('gear_edit',{projectId:sourceId,revision:source.revision,operations:[
        {type:'settings',bonuses:{'Slash attack':123}},
        {type:'palette',colours:['#2255aa']},
    ]});
    const stale=await call('gear_create',{name:'Stale set',items:[{projectId:sourceId,revision:initialRevision}]});
    assert.equal(data(stale).code,'REVISION_CONFLICT');
    let set=await ok('gear_create',{name:'Blade alternatives',set:true,items:[{projectId:sourceId,revision:source.revision,name:'First blade'}]});
    const {projectId}=set,first=set.items[0];
    assert.notEqual(first.ids.definition,source.items[0].ids.definition);
    assert.equal((await ok('gear_inspect',{projectId,view:'data'})).settings.bonuses[1],123);

    const failed=await call('gear_edit',{projectId,revision:set.revision,operations:[
        {type:'item_copy',source:{projectId:sourceId,revision:initialRevision},name:'Stale blade'},
    ]});
    assert.equal(data(failed).code,'REVISION_CONFLICT');
    assert.equal((await ok('gear_inspect',{projectId})).revision,set.revision);
    set=await ok('gear_edit',{projectId,revision:set.revision,operations:[
        {type:'item_copy',source:{projectId:sourceId,revision:source.revision},name:'Second blade'},
    ]});
    const alternate=set.items[1];
    assert.notEqual(alternate.ids.definition,first.ids.definition);
    assert.equal((await ok('gear_inspect',{projectId:sourceId})).revision,source.revision);
    const preview=await ok('gear_preview',{projectId,revision:set.revision,item:first.id,equipment:{3:alternate.id},bodyStyle:'character',timesMs:[0],views:['front'],size:160});
    assert.deepEqual(preview.itemIds,[alternate.id]);
    assert.equal(preview.bodyStyle,'character');

    const native=await ok('gear_reference',{kind:'npc',asset:'655'});
    const head=await ok('gear_reference',{kind:'npc',asset:'655',region:native.parts.find(part=>part.name==='Head').key,geometry:true});
    assert.equal(head.geometry.selectedFaceCount,head.faces);
    const selected=head.geometry.selectedFaceIndices.slice(0,3);
    set=await ok('gear_edit',{projectId,revision:set.revision,operations:[
        {type:'part_add',item:first.id,source:'655',sourceKind:'npc',variant:'male',region:head.region,selection:{indices:selected},name:'Selected donor detail'},
    ]});
    const view=await ok('gear_inspect',{projectId,view:'project'});
    const part=view.project.items[0].parts.find(part=>part.name==='Selected donor detail');
    assert.deepEqual(part.mesh.sourceFaces,selected);

    const tetra={vertices:[[0,0,0],[16,0,0],[0,16,0],[0,0,16]],faces:[[0,2,1,5000],[0,1,3,5000],[0,3,2,5000],[1,2,3,5000]]};
    const other={...tetra,vertices:tetra.vertices.map(([x,y,z])=>[x,y,-z-24]),faces:tetra.faces.map(([a,b,c,colour])=>[a,c,b,colour])};
    const operations=[
        {type:'mesh',item:first.id,variant:'male',name:'First panel',mesh:tetra},
        {type:'mesh',item:first.id,variant:'male',name:'Second panel',mesh:other},
        {type:'connect',item:first.id,source:'First panel',destination:'Second panel',name:'Panel join',mode:'surface',sourceHit:{faceId:0},targetHit:{faceId:0},removeLoose:true},
    ];
    const proposal=await call('gear_preview',{projectId,revision:set.revision,item:first.id,set:false,role:'attack',views:['front'],size:160,operations});
    assert.equal(proposal.isError,undefined,JSON.stringify(data(proposal)));
    assert.ok(proposal.content.some(block=>block.type==='image'));
    assert.equal(data(proposal).draft,true);
    assert.ok(data(proposal).sampledTimesMs.every(time=>time<data(proposal).durationMs));
    assert.equal((await ok('gear_inspect',{projectId})).revision,set.revision);
    set=await ok('gear_edit',{projectId,revision:set.revision,operations});
    const joined=(await ok('gear_inspect',{projectId,item:first.id,view:'parts'})).parts.find(part=>part.name==='Panel join');
    assert.ok(joined.faces>0);
}));
