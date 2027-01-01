const {test}=require('node:test');
const assert=require('node:assert/strict');
const {QuestHelperRuntime}=require('../plugins/quests/questhelper/Runtime.QuestHelper');
const {tutorialResult}=require('../plugins/quests/questhelper/Tutorial.QuestHelper');
test('bridge accepts bounded real-sized results and rejects oversized expansion',async()=>{
 const {QuestHelperHttp}=require('../plugins/quests/questhelper/Http.QuestHelper');
 const make=size=>new QuestHelperHttp({token:'x'.repeat(24),fetchImpl:async()=>new Response(JSON.stringify({value:'x'.repeat(size)}))});
 assert.equal((await make(800000).catalog()).value.length,800000);
 await assert.rejects(make(4*1024*1024).catalog(),/limit/);
});
test('Quest Helper bridge accepts a configured service URL and rejects unsafe URLs',async()=>{
  const {QuestHelperHttp}=require('../plugins/quests/questhelper/Http.QuestHelper');
  let requested;
  const bridge=new QuestHelperHttp({url:'http://quest-helper:16471/',token:'x'.repeat(24),fetchImpl:async(url)=>{requested=url;return new Response('{}');}});
  await bridge.catalog();assert.equal(requested,'http://quest-helper:16471/catalog');
  const prefixed=new QuestHelperHttp({url:'https://quest-helper.internal/api/',port:0,token:'x'.repeat(24),fetchImpl:async(url)=>{requested=url;return new Response('{}');}});
  await prefixed.catalog();assert.equal(requested,'https://quest-helper.internal/api/catalog');
  for(const url of ['file:///tmp/helper','http://user:pass@quest-helper','http://quest-helper/?secret=x','http://quest-helper/#fragment','not a URL'])
    assert.throws(()=>new QuestHelperHttp({url,token:'x'.repeat(24)}),/Invalid Quest Helper URL/);
  assert.throws(()=>new QuestHelperHttp({port:0,token:'x'.repeat(24)}),/Invalid helper port/);
});
test('Quest Helper tells the player it is off and the admin why, once, when no token is configured',async()=>{
  const {QuestHelperHttp,NOT_ENABLED,PLAYER_NOT_ENABLED}=require('../plugins/quests/questhelper/Http.QuestHelper');
  const logged=[];
  const bridge=new QuestHelperHttp({token:undefined,log:line=>logged.push(line),fetchImpl:async()=>assert.fail('no request without a token')});
  for(let i=0;i<2;i++)await assert.rejects(bridge.catalog(),error=>error.message===PLAYER_NOT_ENABLED&&error.questHelperCode===NOT_ENABLED&&!/QUEST_HELPER_TOKEN/.test(error.message));
  assert.equal(logged.length,1);assert.match(logged[0],/QUEST_HELPER_TOKEN is not set/);assert.match(logged[0],/yarn bridge:setup/);
});
test('helper plugin exposes the loader register contract',()=>{
 const plugin=require('../plugins/quests/QuestHelper.plugin');
 assert.equal(typeof plugin.register,'function');assert.equal(plugin.name,'OfflineQuestHelper');
});

function fixture() {
 const sent=[],calls=[],closed=[]; let pending;
 const quest={key:'cooks_assistant',name:"Cook's Assistant",varpId:29,getStage:()=>1,isStarted:()=>true,isComplete:()=>false,varpValue:s=>s};
 const player={getAttribute:k=>k==='cooks-assistant:delivered-ingredients'?5:undefined,getInventory:()=>({getItems:()=>[{getId:()=>1933,getAmount:()=>1}]}),getEquipment:()=>({getItems:()=>[]}),getLocation:()=>({getX:()=>3206,getY:()=>3213,getZ:()=>0}),getUsername:()=> 'Fixture'};
 const bridge={catalog:async()=>({sourceCommit:'pinned',quests:[{questKey:quest.key,supported:true}],diagnostics:[]}),evaluate:async request=>{calls.push(request);if(pending)return pending;return {protocol:1,session:request.session,sequence:request.sequence,questKey:request.questKey,sourceCommit:'pinned',status:'active',activeStep:null,panels:[],diagnostics:[]};},close:async session=>closed.push(session)};
 const runtime=new QuestHelperRuntime({getQuests:()=>[quest],bridge,send:(_p,d)=>sent.push(d)});
 const send=data=>runtime.receive(player,{protocol:1,session:'browser-session',...data});
 const evaluate=(sequence=1)=>send({type:'evaluate',questKey:quest.key,sequence,snapshot:{varps:{29:999},varbits:{},inventory:[],equipment:[],localPlayer:{name:'spoof',x:1,y:1,plane:0}},events:[]});
 return {runtime,player,quest,sent,calls,closed,send,evaluate,setPending:p=>pending=p};
}
test('catalog and results echo browser session but engine sessions are private',async()=>{
 const f=fixture();await f.send({type:'catalog'});assert.equal(f.sent[0].quests[0].name,"Cook's Assistant");await f.send({type:'select',questKey:f.quest.key});await f.evaluate();
 assert.notEqual(f.calls[0].session,'browser-session');assert.equal(f.sent.at(-1).session,'browser-session');
 assert.equal(f.calls[0].snapshot.varps[29],1);assert.deepEqual(f.calls[0].snapshot.inventory,[{id:1933,quantity:1,slot:0}]);assert.equal(f.calls[0].snapshot.localPlayer.x,3206);
 assert.deepEqual(f.calls[0].snapshot.dialogueHistory,["Here's a bucket of milk.","Here's a pot of flour."]);
 assert.equal(f.calls[0].snapshot.questStates.cooks_assistant,'IN_PROGRESS');
 assert.deepEqual(f.runtime.authoritative(f.player,{},'another_quest').dialogueHistory,[]);
});
test('the helper sees an item whose id is 0 (Dwarf remains, Dwarf Cannon), and no empty slot',async()=>{
 const f=fixture();
 f.player.getInventory=()=>({getItems:()=>[{getId:()=>-1,getAmount:()=>0},{getId:()=>0,getAmount:()=>1},null,{getId:()=>1933,getAmount:()=>0}]});
 await f.send({type:'catalog'});await f.send({type:'select',questKey:f.quest.key});await f.evaluate();
 assert.deepEqual(f.calls[0].snapshot.inventory,[{id:0,quantity:1,slot:1}]);
});
test('unselected, duplicate and stale asynchronous evaluations cannot cross lifecycle',async()=>{
 const f=fixture();await f.evaluate();assert.equal(f.calls.length,0);await f.send({type:'select',questKey:f.quest.key});
 let release;f.setPending(new Promise(r=>release=r));const task=f.evaluate();await f.evaluate();assert.equal(f.calls.length,1);await f.send({type:'close'});
 release({protocol:1,status:'active'});await task;assert.equal(f.sent.filter(d=>d.type==='result').length,0);assert.equal(f.closed.length,2);
});
test('different player gets an isolated engine session; malformed/oversize inputs rejected',async()=>{
 const f=fixture();await f.send({type:'select',questKey:f.quest.key});await f.evaluate();await f.evaluate();assert.equal(f.calls.length,1);
 await f.runtime.receive({...f.player},{protocol:1,session:'browser-session',type:'select',questKey:f.quest.key});
 await f.send({type:'evaluate',questKey:f.quest.key,sequence:2,snapshot:{},events:Array(1025).fill({type:'x'})});assert.equal(f.calls.length,1);
 assert.ok(f.sent.some(d=>d.type==='error'));
});
test('reusable snapshot sections are held per browser session and restored by digest',async()=>{
 const f=fixture();await f.send({type:'select',questKey:f.quest.key});
 const objects=[{id:1,x:3200,y:3200,plane:0}],widgets=[{id:7}],terrain={loadedTilesPacked:{data:'AA=='},tileHeightsPacked:{data:'AQ=='},tileSettingsPacked:{data:'Ag=='}};
 const snapshot=extra=>({varps:{},varbits:{},inventory:[],equipment:[],localPlayer:{name:'x',x:1,y:1,plane:0},...extra});
 await f.send({type:'evaluate',questKey:f.quest.key,sequence:1,events:[],snapshot:snapshot({objects,widgets,geometry:{x:0,y:0,width:1,height:1,...terrain},digests:{objects:'aa',widgets:'bb',terrain:'cc'}})});
 assert.deepEqual(f.calls[0].snapshot.objects,objects);assert.equal(f.calls[0].snapshot.digests,undefined,'the bridge never sees the digests');assert.equal(f.calls[0].snapshot.reuse,undefined);
 assert.deepEqual(f.sent.at(-1).cached,{objects:'aa',widgets:'bb',terrain:'cc'});
 await f.send({type:'evaluate',questKey:f.quest.key,sequence:2,events:[],snapshot:snapshot({geometry:{x:0,y:0,width:2,height:2},reuse:{objects:'aa',widgets:'bb',terrain:'cc'}})});
 assert.deepEqual(f.calls[1].snapshot.objects,objects,'the bridge gets the held objects');assert.deepEqual(f.calls[1].snapshot.widgets,widgets);
 assert.deepEqual(f.calls[1].snapshot.geometry,{x:0,y:0,width:2,height:2,...terrain},'held terrain joins the fresh camera geometry');
 await f.send({type:'evaluate',questKey:f.quest.key,sequence:3,events:[],snapshot:snapshot({objects:[{id:2,x:1,y:1,plane:0}],digests:{objects:'dd'},reuse:{widgets:'bb'}})});
 assert.equal(f.calls[2].snapshot.objects[0].id,2);assert.deepEqual(f.sent.at(-1).cached,{objects:'dd',widgets:'bb',terrain:'cc'});
 await f.send({type:'evaluate',questKey:f.quest.key,sequence:4,events:[],snapshot:snapshot({reuse:{objects:'aa'}})});
 assert.equal(f.calls.length,3,'a digest the server does not hold is refused, not guessed');assert.match(f.sent.at(-1).message,/does not hold/);assert.equal(f.sent.at(-1).code,'QUEST_HELPER_REUSE_STALE','a stale reuse has its own code, so the client keeps its panel and resends');
 await f.send({type:'evaluate',questKey:f.quest.key,sequence:5,events:[],snapshot:snapshot({digests:{objects:'not a digest'},objects})});
 assert.equal(f.sent.at(-1).cached.objects,'dd','a malformed digest is ignored');
 await f.runtime.receive({...f.player},{protocol:1,session:'browser-session',type:'select',questKey:f.quest.key});
 await f.runtime.receive({...f.player},{protocol:1,session:'browser-session',type:'evaluate',questKey:f.quest.key,sequence:1,events:[],snapshot:snapshot({reuse:{objects:'dd'}})});
 assert.equal(f.calls.length,4,'another player holds nothing');
});
test('Tutorial Island uses native recorded steps and exact completion boundary',()=>{
 const make=stage=>tutorialResult({session:'s',sequence:1,questKey:'learning_the_ropes'},stage);
 assert.match(make(10).activeStep.text.join(' '),/door/i);assert.ok(make(20).activeStep.targets.some(t=>t.kind==='npc'&&t.id===8503));
 assert.equal(make(670).status,'active');assert.equal(make(671).status,'complete');
});
test('native helpers finish like QuestHelper: opened finished shows Quest completed!, finishing while helped closes',async()=>{
 const f=fixture();let status='active';
 f.runtime.nativeResult=request=>({protocol:1,session:request.session,sequence:request.sequence,questKey:request.questKey,sourceCommit:'native-fixture',status,activeStep:status==='active'?{id:'a',text:['Go'],targets:[],requirements:[],dialogueChoices:[],widgets:[],overlays:[]}:null,panels:[],diagnostics:[]});
 await f.send({type:'select',questKey:f.quest.key});await f.evaluate(1);assert.equal(f.sent.at(-1).status,'active');
 status='unavailable';await f.evaluate(2);status='complete';await f.evaluate(3);assert.equal(f.sent.at(-1).status,'closed','an error reply between does not hide the finish');assert.equal(f.sent.at(-1).activeStep,null);
 await f.send({type:'select',questKey:f.quest.key});await f.evaluate(1);assert.equal(f.sent.at(-1).status,'complete');assert.deepEqual(f.sent.at(-1).activeStep.text,['Quest completed!']);assert.deepEqual(f.sent.at(-1).panels,[{title:"Cook's Assistant",text:['Quest completed!']}],'the sidebar shows it');
 await f.evaluate(2);assert.equal(f.sent.at(-1).status,'complete','an already finished quest stays open');
});
test('native compatibility routes and projections remain read-only and keep packed vars consistent',async()=>{
 const f=fixture();f.runtime.nativeResult=request=>({...request,snapshot:undefined,events:undefined,sourceCommit:'native-fixture',status:'active',activeStep:null,panels:[],diagnostics:[]});
 f.runtime.projectState=()=>({varbits:{1850:3}});
 f.runtime.varbitDefinition=id=>id===1850?{baseVar:678,startBit:0,endBit:2}:null;
 const projected=f.runtime.authoritative(f.player,{varps:{678:20}},'cooks_assistant');
 assert.equal(projected.varbits[1850],3);assert.equal(projected.varps[678],19);
 assert.deepEqual(projected.varbitDefinitions[1850],{varp:678,lsb:0,msb:2});
 await f.send({type:'select',questKey:f.quest.key});await f.evaluate();assert.equal(f.calls.length,0);assert.equal(f.sent.at(-1).sourceCommit,'native-fixture');
});
test('helper settings and section locks are forwarded only in their bounded shapes',async()=>{
 const {helperConfig,lockSection}=require('../plugins/quests/questhelper/Runtime.QuestHelper');
 assert.deepEqual(helperConfig({solvePuzzles:false,passColour:0xff00ff00,nested:{x:1},'bad key':true,text:'x',half:1.5}),{solvePuzzles:false,passColour:0xff00ff00});
 assert.equal(helperConfig('x'),undefined);
 assert.deepEqual(lockSection({section:2,locked:true,extra:1}),{section:2,locked:true});
 assert.equal(lockSection({section:-1,locked:true}),undefined);
 const f=fixture();await f.send({type:'select',questKey:f.quest.key});
 await f.send({type:'evaluate',questKey:f.quest.key,sequence:1,snapshot:{},events:[],config:{showWorldLines:false},lockSection:{section:0,locked:false}});
 assert.deepEqual(f.calls[0].config,{showWorldLines:false});assert.deepEqual(f.calls[0].lockSection,{section:0,locked:false});
 assert.equal(f.calls[0].bankTab,undefined,'no bank tab unless asked');
 await f.send({type:'evaluate',questKey:f.quest.key,sequence:2,snapshot:{},events:[],bankTab:true});
 assert.equal(f.calls[1].bankTab,true,'the bank tab while the bank is open');
 await f.send({type:'evaluate',questKey:f.quest.key,sequence:3,snapshot:{},events:[],bankTab:'yes'});
 assert.equal(f.calls[2].bankTab,undefined,'only a boolean true');
});

test('bundled guides use real player state and isolate browser and headless progress without HTTP',async()=>{
 const f=fixture();
 f.runtime.bridge=require('../plugins/quests/questhelper/Bundled.QuestHelper');
 f.runtime.fillRequests=(_player,requests,snapshot)=>{
  assert.ok(requests.some(r=>r.id===4920));
  return {snapshot:{...snapshot,varbits:{...snapshot.varbits,4920:0}}};
 };
 await f.send({type:'catalog'});
 const row=f.sent[0].quests[0];
 assert.equal(row.supported,true);
 assert.equal(row.helperVariant,'COOKS_ASSISTANT');
 await f.send({type:'select',questKey:f.quest.key});
 await f.evaluate();
 const browser=f.runtime.lastResult(f.player).result;
 assert.equal(browser.status,'active');
 assert.match(browser.activeStep.text.join(' '),/egg|chicken/i);
 const options={questKey:f.quest.key,snapshot:{},helperVariant:row.helperVariant};
 const headless=await f.runtime.evaluateHeadless(f.player,options);
 assert.deepEqual(headless.activeStep,browser.activeStep);
 const before=f.runtime.players.get(f.player).guide;
 assert.notEqual(f.runtime.agents.get(f.player).guide,before);
 await f.send({type:'select',questKey:f.quest.key});
 await f.evaluate();
 assert.notEqual(f.runtime.players.get(f.player).guide,before);
 f.quest.isComplete=()=>true;
 await f.evaluate(2);
 assert.equal(f.runtime.lastResult(f.player).result.status,'closed');
 assert.equal((await f.runtime.evaluateHeadless(f.player,options)).status,'complete');
 await f.runtime.shutdown();
 assert.equal(f.runtime.players.size+f.runtime.agents.size,0);
});
test('bundled guides decline unknown routes and never invent a stage',async()=>{
 const f=fixture();
 f.runtime.bridge=require('../plugins/quests/questhelper/Bundled.QuestHelper');
 const run=helperVariant=>f.runtime.evaluateHeadless(f.player,{questKey:f.quest.key,snapshot:{},helperVariant});
 await assert.rejects(run('BAD'),/Unknown helper variant/);
 f.quest.getStage=()=>999;
 assert.equal((await run()).status,'unavailable');
 f.quest.key='unported';
 assert.equal((await run()).status,'unsupported');
});
