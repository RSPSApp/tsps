import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {createBuilderServer} from '../server';
import {BuilderCache} from '../cache';
const root=path.resolve(import.meta.dirname,'../../..'),require=createRequire(path.join(root,'server/package.json'));
const {Client}=require('@modelcontextprotocol/sdk/client/index.js'),{StreamableHTTPClientTransport}=require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const {readPluginZip}=require(path.join(root,'server/plugins/tools/worldadmin/PluginZip.WorldAdmin.js'));
const data=(r:any)=>r.structuredContent??JSON.parse(r.content.find(c=>c.type==='text').text);
test('Quest MCP authors parallel branches, conversations and cutscenes, protects revisions and publishes reviewed builds',{timeout:60000},async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-quest-agent-'));
 const motion={id:'motion-provider',name:'Provider bow',sequenceId:50000,actorKind:'player',duration:600,pluginId:'animation-motion-provider',pluginName:'Animationmotionprovider'};
 const providerRow={kind:'rig',id:motion.sequenceId,priority:5,loop:false,channels:[{type:0,labels:[]}],frames:[[[0,0,0]]],frameLengths:[30]};
 const calls:string[]=[];
 const app=createBuilderServer({root:temp,cache:new BuilderCache(root),directory:path.join(temp,'projects'),editors:['quest'],questAnimationProvider:{
  list:()=>[motion],
  resolve:id=>{assert.equal(id,motion.id);return motion;},
  preview:(id,mesh)=>{assert.equal(id,motion.id);calls.push(id);return {mesh,frames:[{vertices:mesh.vertices,duration:600}]};},
  compile:id=>{assert.equal(id,motion.id);return providerRow;},
 }}),client=new Client({name:'quest-regression',version:'1'});
 const socket=path.join(temp,'bridge.sock'),previous={socket:process.env.CONTENT_BUILDERS_QUEST_SOCKET,token:process.env.CONTENT_BUILDERS_QUEST_TOKEN},requests:any[]=[];
 const bridge=http.createServer((req,res)=>{let body='';req.on('data',d=>body+=d);req.on('end',()=>{const input=JSON.parse(body);requests.push(input);assert.match(req.headers.authorization!,/^Bearer /);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(input.operation==='music'?{rows:[{id:12,name:'Autumn Voyage'}]}:input.operation==='start'?{id:'temporary-quest-test',projectId:input.projectId,revision:input.revision,credentials:{username:'Temporary',password:'one-use'}}:{id:input.id,connected:true,stage:'not-started',flags:{},traces:[]}));});});
 try{
 const locations='server/plugins/interface/data/teleports.json';
 fs.mkdirSync(path.dirname(path.join(temp,locations)),{recursive:true});
 fs.copyFileSync(path.join(root,locations),path.join(temp,locations));
 process.env.CONTENT_BUILDERS_QUEST_SOCKET=socket;process.env.CONTENT_BUILDERS_QUEST_TOKEN='quest-test';await new Promise<void>(r=>bridge.listen(socket,r));await new Promise<void>(r=>app.server.listen(0,'127.0.0.1',r));const origin=`http://127.0.0.1:${(app.server.address() as any).port}`,call=(name:string,args:any={})=>client.callTool({name,arguments:args}),ok=async(name:string,args:any={})=>{const result=await call(name,args);assert.ok(!result.isError,JSON.stringify(data(result)));return data(result);};await client.connect(new StreamableHTTPClientTransport(new URL(origin+'/quest-mcp')));
 const tools=(await client.listTools()).tools;for(const name of ['quest_create','quest_edit','quest_playtest','quest_export','quest_preview','quest_publish'])assert.ok(tools.some(t=>t.name===name));assert.ok(!tools.some(t=>t.name==='animation_edit'),'Quest independently exposes its complete workflow');assert.match((await client.readResource({uri:'quest://guide'})).contents[0].text,/boostable/);
 assert.equal(tools.find(t=>t.name==='quest_publish').annotations.destructiveHint,true);
 for(const topic of ['workflow','operations','requirements','dialogue','cutscenes','advanced','examples'])assert.equal((await ok('quest_guide',{topic})).topic,topic);
 const found=await ok('quest_search',{kind:'npc',query:'0'});assert.ok(found.rows.some(r=>r.id===0));const loc=(await ok('quest_search',{kind:'location',query:'Lumbridge'})).rows[0];assert.equal(loc.x,3222);assert.ok((await ok('quest_reference',{kind:'npc',asset:'0'})).mesh.vertices.length);
 const world=await ok('quest_reference',{kind:'world',location:{x:loc.x,y:loc.y,z:loc.z}});assert.ok(world.tiles.length);
 const water=await ok('quest_reference',{kind:'world',location:{x:3107,y:3179,z:0}});assert.equal(water.tiles.find(t=>t.x===3107&&t.y===3179&&t.z===0).water,true);
 assert.deepEqual((await ok('quest_search',{kind:'music',query:'autumn'})).rows,[{id:12,name:'Autumn Voyage'}]);
 const page=await ok('quest_search',{kind:'npc',query:'Goblin',limit:1});
 assert.equal(page.rows.length,1);assert.equal(page.nextOffset,1);
 const nextPage=await ok('quest_search',{kind:'npc',query:'Goblin',limit:1,offset:page.nextOffset});
 assert.notEqual(nextPage.rows[0].id,page.rows[0].id);

 assert.ok((await ok('quest_reference',{kind:'portrait',asset:'0',expression:'happy'})).frames.length);
 assert.ok((await ok('quest_reference',{kind:'player',gender:'female'})).mesh.vertices.length);
 assert.deepEqual((await ok('quest_search',{kind:'animation',query:'provider'})).rows,[motion]);
 const providerApi=async(route,args)=>await(await fetch(origin+'/api/'+route,args?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)}:{})).json();
 assert.deepEqual(await providerApi('quest-animations',null),{projects:[motion],available:true});
 assert.deepEqual(await providerApi('quest-animation-resolve',{id:motion.id}),motion);
 const providerPreview=await providerApi('quest-actor-preview',{actor:{actorKind:'player',gender:'female'},animationProjectId:motion.id});
 assert.deepEqual(calls,[motion.id]);
 assert.deepEqual(providerPreview.clip.frames[0].vertices,providerPreview.mesh.vertices);
 let saved=await ok('quest_create',{name:"The smith's favour",operations:[
  {type:'character',name:'Mara',appearance:'0',location:{x:3222,y:3218,z:0},alias:'giver',facing:2},
  {type:'start',character:'giver',lines:[{id:'invite',speaker:'giver',text:'Will you help at the forge?',expression:'thinking',responses:[{text:"I'll help.",accept:true,actions:[{type:'message',text:'You have accepted.'}]},{text:'Later.'}]}]},
  {type:'requirements',requirements:[{type:'skill',skill:'smithing',level:15,boostable:true},{type:'quest-points',amount:32},{type:'combat',level:10},{type:'skill',skill:'MINING',level:10,when:'progress'}],denial:{text:'Please train at the forge first.',expression:'sad',showMissing:true}},
  {type:'step',kind:'objectives',name:'Help the village',after:'start',alias:'tasks'},
  {type:'objective',step:'tasks',kind:'kill',target:'655',quantity:5,alias:'goblins'},
  {type:'objective',step:'tasks',kind:'produce',target:'1279',quantity:5,skill:'SMITHING',alias:'swords'},
  {type:'objective',step:'tasks',kind:'location',name:'Return to the forge',location:{x:3222,y:3218,z:0},after:['goblins','swords']},
  {type:'step',kind:'cutscene',name:'The forge awakens',after:'tasks',alias:'vision'},
  {type:'scene',scene:'vision',duration:10,timing:'tracks',actors:[{character:'giver',facing:2,location:{x:3223,y:3218,z:0}},{npc:'655',name:'Opponent',location:{x:3224,y:3218,z:0}}],cues:[{type:'fade',text:'out',tick:0,ticks:1,wait:true},{type:'say',tick:1,actor:'Mara',text:'The forge lives again.'},{type:'camera',tick:2,x:3220,y:3216,z:0,lookX:3223,lookY:3218,height:400,lookActor:'Mara',duration:4,motion:'ease',cameraEnd:{x:3224,y:3218,height:500}},{type:'fade',tick:3,text:'in',ticks:1},{type:'equip',tick:4,actor:'Mara',item:'1279'},{type:'attack',tick:5,actor:'Mara',targetActor:'Opponent',damage:3,hitDelay:1,kill:true},{type:'caption',tick:0,actor:'Mara',text:'Listen to the forge.',duration:1,speaker:'actor',expression:'thinking'},{type:'dialogue',tick:6,dialogue:'opening',pauseScene:false}]},
  {type:'step',kind:'branch',name:'Choose your reward',character:'giver',after:'vision',alias:'reward'},
  {type:'dialogue',conversation:'reward',lines:[{speaker:'giver',text:'How should we thank you?',responses:[{text:'Keep it for the village.',to:'complete'},{text:'A small gift.',to:'complete'}]}]},
 ]});const id=saved.projectId,initial=saved.revision;assert.equal(saved.steps.find(s=>s.kind==='objectives').objectives.length,3);assert.ok(saved.cutscenes[0].attachments.length);
 const inspect=await ok('quest_inspect',{projectId:id,view:'project'}),project=inspect.project;assert.ok(project.entities[0].definitionId);assert.equal(project.cutscenes[0].cues[2].x,3220);assert.equal(project.cutscenes[0].cues[2].lookActor,project.cutscenes[0].actors[0].id);assert.equal(project.cutscenes[0].actors[0].rotation,2);assert.equal(project.cutscenes[0].cues.at(-2).type,'caption');assert.equal(project.cutscenes[0].cues.at(-1).pauseScene,false);assert.equal(project.cutscenes[0].cues.at(-1).dialogueId,project.workflow.startDialogueId);assert.equal(project.cutscenes[0].cues[4].itemId,1279);assert.equal(project.cutscenes[0].cues[5].targetActor,project.cutscenes[0].actors[1].id);assert.equal(project.requirements[0].skill,'SMITHING');assert.equal(project.startRules.text,'Please train at the forge first.');
 for(const view of ['flow','dialogues','cutscenes','requirements'])assert.ok(await ok('quest_inspect',{projectId:id,view}));
 assert.deepEqual(project.dialogues[0].nodes[0].choices[0].actions.map(a=>a.type),['start','message']);
 assert.equal((await ok('quest_inspect',{projectId:id,view:'entities',target:'Mara'})).rows[0].rotation,2);
 assert.equal((await ok('quest_inspect',{projectId:id,view:'flow'})).edges[0].target,project.entryStage);
 const previews=[];for(const view of ['flow','scene']){const preview=await call('quest_preview',{projectId:id,revision:initial,view,...(view==='scene'?{scene:project.cutscenes[0].id,ticks:[0,3,9]}:{})});assert.ok(!preview.isError,JSON.stringify(data(preview)));const png=Buffer.from(preview.content.find(c=>c.type==='image').data,'base64');assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);previews.push({uri:data(preview).resourceUri,png});assert.ok((await client.readResource({uri:data(preview).resourceUri})).contents[0].blob);}
 assert.equal((await ok('quest_preview',{projectId:id,revision:initial})).edges[0].target,project.entryStage);
 assert.ok((await ok('quest_preview',{projectId:id,revision:initial,view:'scene',scene:project.cutscenes[0].id})).attachments.length);
 assert.notEqual(previews[0].uri,previews[1].uri);assert.deepEqual(Buffer.from((await client.readResource({uri:previews[0].uri})).contents[0].blob,'base64'),previews[0].png,'scene previews never overwrite earlier flow resources');
 assert.equal((await ok('quest_validate',{projectId:id,revision:initial})).exportReady,true);
 const exported=await ok('quest_export',{projectId:id,revision:initial}),bytes=Buffer.from(await(await fetch(origin+exported.downloadUrl)).arrayBuffer());assert.equal(createHash('sha256').update(bytes).digest('hex'),exported.sha256);assert.match(readPluginZip(bytes).source,/The forge lives again/);assert.deepEqual(Buffer.from((await client.readResource({uri:exported.resourceUri})).contents[0].blob,'base64'),bytes);
 const dry=await ok('quest_edit',{projectId:id,revision:initial,dryRun:true,operations:[{type:'settings',values:{name:'Unsaved'}}]});assert.equal(dry.name,'Unsaved');assert.equal((await ok('quest_inspect',{projectId:id})).name,"The smith's favour");
 for(const operations of [[{type:'settings',values:{name:'Do not save'}},{type:'connect',from:'missing',to:'complete'}],[{type:'entry',collection:'flags',mode:'add',values:{id:'forged'}}],[{type:'patch',path:'/__proto__/polluted',value:true}]]){assert.equal((await call('quest_edit',{projectId:id,revision:initial,operations})).isError,true);assert.equal((await ok('quest_inspect',{projectId:id})).revision,initial);}
 saved=await ok('quest_edit',{projectId:id,revision:initial,operations:[
  {type:'settings',values:{name:'Human review ready'}},
  {type:'character',target:'Mara',values:{description:'Smith at the forge.'}},
  {type:'entry',collection:'items',mode:'add',alias:'letter',values:{name:'Sealed letter',examine:'A letter for the smith.',baseId:795,variant:true,inventoryOption:'',stackable:false,tradeable:false,essential:false,canEquip:false,death:'keep',recovery:'none',recoveryEntityId:''}},
  {type:'objective',step:'Help the village',kind:'item-npc',character:'Mara',itemRef:'letter',onTalk:false},
  {type:'attach_scene',scene:'The forge awakens',conversation:'opening',line:'invite'},
  {type:'entry',collection:'flags',mode:'add',values:{name:'Unused flag'}},
 ]});
 const edited=(await ok('quest_inspect',{projectId:id,view:'project'})).project;
 assert.equal(edited.entities[0].rotation,2,'a partial edit preserves facing');
 assert.equal(edited.stages.find(s=>s.story?.kind==='objectives').objectives.at(-1).itemRef,saved.aliases.letter);
 assert.equal(edited.dialogues[0].nodes[0].actions.at(-1).type,'cutscene');
 assert.equal(data(await call('quest_export',{projectId:id,revision:initial})).code,'REVISION_CONFLICT');
 assert.ok((await ok('quest_inspect',{projectId:id,view:'history'})).history.some(h=>h.revision===initial));
 assert.equal((await ok('quest_inspect',{projectId:id,view:'project',version:initial})).project.name,"The smith's favour");
 const publishArgs={projectId:id,revision:saved.revision,confirm:true};
 assert.equal((await call('quest_publish',{...publishArgs,confirm:false})).isError,true);
 assert.equal((await call('quest_publish',{...publishArgs,extra:true})).isError,true,'the SDK honors the strict request schema');
 assert.equal(data(await call('quest_publish',{...publishArgs,revision:initial})).code,'REVISION_CONFLICT');
 assert.equal(data(await call('quest_publish',publishArgs)).code,'WARNINGS_REQUIRE_REVIEW');
 assert.equal((await ok('quest_inspect',{projectId:id,view:'publication'})).publication,null);
 assert.equal(fs.existsSync(path.join(temp,'server/plugins/imported')),false);
 const published=await ok('quest_publish',{...publishArgs,reviewedWarnings:true});
 assert.equal(published.restartNeeded,true);
 assert.equal((await ok('quest_inspect',{projectId:id,view:'publication'})).publication.revision,saved.revision);
 const installed=fs.readFileSync(path.join(temp,'server/plugins/imported',published.pluginId,published.pluginName+'.plugin.js'),'utf8');
 assert.match(installed,/Human review ready/);
 const restored=await ok('quest_restore',{projectId:id,revision:saved.revision,version:initial}),copy=await ok('quest_restore',{projectId:id,revision:restored.revision,copyName:'Copied favour'});assert.notEqual(copy.projectId,id);const json=await ok('quest_export',{projectId:id,revision:restored.revision,format:'project'}),imported=await ok('quest_import',{project:JSON.parse(fs.readFileSync(json.path,'utf8')),name:'Imported favour'});assert.notEqual(imported.projectId,id);const importedProject=(await ok('quest_inspect',{projectId:imported.projectId,view:'project'})).project;assert.notEqual(importedProject.entities[0].definitionId,project.entities[0].definitionId);
 const session=await ok('quest_playtest',{projectId:id,revision:restored.revision,operation:'start'});
 const playtest = new URLSearchParams(new URL(session.gameUrl).hash.slice(1));
 assert.equal(playtest.get('playtest'),'temporary-quest-test');
 assert.equal(session.revision,restored.revision);
 const start=requests.find(input=>input.operation==='start');
 assert.match(start.code,/module.exports/);assert.deepEqual(start.animations,[]);
 await ok('quest_playtest',{sessionId:session.id,operation:'snapshot'});
 const beforeInvalid=requests.length;
 assert.equal((await call('quest_playtest',{sessionId:session.id,operation:'item'})).isError,true);
 assert.equal((await call('quest_playtest',{operation:'snapshot'})).isError,true);
 assert.equal(requests.length,beforeInvalid,'malformed actions never reach the world');
 await ok('quest_playtest',{projectId:id,revision:restored.revision,sessionId:session.id,operation:'cutscene',cutsceneId:'The forge awakens'});
 assert.equal(requests.at(-1).cutsceneId,project.cutscenes[0].id);
 await ok('quest_playtest',{sessionId:session.id,operation:'stop'});assert.equal(requests.at(-1).operation,'stop');
 const dependent=await ok('quest_edit',{projectId:id,revision:restored.revision,operations:[
  {type:'patch',path:`/cutscenes/${project.cutscenes[0].id}/cues/-`,value:{...project.cutscenes[0].cues[0],type:'animation',tick:0,animationProjectId:motion.id,animationChosen:true}},
 ]});
 assert.ok((await ok('quest_validate',{projectId:id,revision:dependent.revision})).dependencies.some(d=>d.id===motion.id));
 const withMotion=await ok('quest_playtest',{projectId:id,revision:dependent.revision,operation:'start'});
 assert.deepEqual(requests.at(-1).animations,[providerRow],'Quest-only playtests stage the injected provider clip');
 await ok('quest_playtest',{sessionId:withMotion.id,operation:'stop'});
 assert.equal((await fetch(origin+'/api/quest-agent',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://elsewhere.test'},body:'{}'})).status,403);
 }finally{await client.close();app.server.closeAllConnections();await new Promise<void>(r=>app.server.close(()=>r()));await new Promise<void>(r=>bridge.close(()=>r()));app.cache.close();for(const [key,val]of [['CONTENT_BUILDERS_QUEST_SOCKET',previous.socket],['CONTENT_BUILDERS_QUEST_TOKEN',previous.token]]){if(val===undefined)delete process.env[key];else process.env[key]=val;}fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});}
});
