const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),vm=require('node:vm'),{randomBytes,randomUUID}=require('node:crypto');
module.exports=function createQuestWorkbench(api){
    const directory=fs.mkdtempSync(path.join(os.tmpdir(),'tsps-quest-bridge-')),socket=path.join(directory,'bridge.sock'),token=randomBytes(32).toString('hex'),sessions=new Map(),byPlayer=new WeakMap();
    let cleanupTimer;
    function clearAnimations(session){api.core.CacheDefinitions.registerAuthoredAnimations([],`quest-test:${session.id}`);}
    function destroy(session){if(!sessions.has(session.id))return;sessions.delete(session.id);session.runtime.editor.shutdown();clearAnimations(session);if(session.player)byPlayer.delete(session.player);session.area?.destroy();session.ticket.close();}
    function trace(session,entry){session.traces.push({...entry,tick:api.core.World.getProcessCycle(),time:Date.now()});if(session.traces.length>120)session.traces.shift();}
    function instantiate(code,session,animations=[]){session.code=code;session.originalAnimations=animations;const module={exports:{}};vm.runInNewContext(code,{module,console},{timeout:1000});const runtime=module.exports;if(!runtime?.editor?.configure)throw new Error('Export this quest with the current Quest Editor.');
        const prior=session.runtime?.editor.project,used=new Set(api.core.CacheDefinitions.getCustomDefinitions(true).map(row=>row.id));
        const assets=[
            ...runtime.editor.project.entities.filter(e=>e.source==='private').map(row=>({row,key:'definitionId',previous:prior?.entities.find(old=>old.id===row.id&&old.kind===row.kind)})),
            ...runtime.editor.project.items.filter(i=>i.variant).map(row=>({row,key:'customId',previous:prior?.items.find(old=>old.id===row.id)})),
        ];
        const retained=assets.map(({key,previous})=>{
            const id=previous?.[key];
            if(!Number.isInteger(id)||used.has(id))return undefined;
            used.add(id);
            return id;
        });
        let next=65022;
        for(const [index,{row,key}] of assets.entries()){
            while(used.has(next)&&next>=63000)next--;
            if(retained[index]===undefined&&next<63000)throw new Error('No temporary asset IDs remain.');
            row[key]=retained[index]??next--;
        }
        const animationUsed=new Set(api.core.CacheDefinitions.getAuthoredAnimations(true).filter(row=>!session.animations?.some(old=>old.id===row.id)).map(row=>row.id));let sequence=65022;const mapped=new Map();session.animations=animations.map(row=>{while(animationUsed.has(sequence))sequence--;if(sequence<63000)throw new Error('No temporary quest animation IDs remain.');const id=sequence--;animationUsed.add(id);mapped.set(row.id,id);return {...row,id};});
        const remap=value=>{if(!value||typeof value!=='object')return;for(const [key,child] of Object.entries(value)){if(key==='animationId'&&mapped.has(child))value[key]=mapped.get(child);else if(child&&typeof child==='object')remap(child);}};remap(runtime.editor.project);api.core.CacheDefinitions.registerAuthoredAnimations(session.animations,`quest-test:${session.id}`,'private');
        runtime.editor.configure({transient:true,assetSource:`quest-test:${session.id}`,trace:(_player,entry)=>trace(session,entry)});const hooks=new Map();const facade=new Proxy(api,{get(target,key){if(key==='persistAttribute')return ()=>{};if(typeof key==='string'&&key.startsWith('on'))return (...args)=>{const handler=args.at(-1);if(typeof handler==='function'){const hook=key==='onCustomEvent'?`custom:${args[0]}`:key;const list=hooks.get(hook)??[];list.push(handler);hooks.set(hook,list);}};return target[key];}});runtime.register(facade);for(const fn of hooks.get('onServerStartup')??[])fn();session.hooks=hooks;session.runtime=runtime;}
    function resetSkills(player,level=99){for(const skill of api.core.Skill.values()){player.getSkillManager().setExperiences(skill,api.core.SkillManager.getExperienceForLevel(level),false);player.getSkillManager().setMaxLevels(skill,level,false);player.getSkillManager().setCurrentLevel(skill,level,false);}player.getPacketSender().sendSkillsSnapshot();}
    function initialize(session,player){session.player=player;byPlayer.set(player,session);player.setAttribute('bot-skip-persistence',true);const {PrivateArea,Boundary,Location,Skill}=api.core;
        class TestArea extends PrivateArea{canTrade(){return false;}canTeleport(){return true;}isMulti(){return true;}getName(){return 'Quest playtest';}allowSummonPet(){return false;}}
        session.area=new TestArea([0,1,2,3].map(z=>new Boundary(0,16383,0,16383,z)));session.area.enter(player);queueMicrotask(()=>{if(sessions.has(session.id))player.getPacketSender().sendContentData('quest-test',[{key:'customDefinitionsAppend',rows:session.runtime.editor.authoring.assetRows},{key:'customAnimations',rows:session.animations}]);});const at=session.runtime.editor.project.start;player.moveTo(new Location(at.x,at.y,at.z));
        const send=player.sendMessage.bind(player);player.sendMessage=(message,...args)=>{trace(session,{type:'message',message});return send(message,...args);};
        resetSkills(player);
        if(session.startStage&&session.startStage!=='not-started')session.runtime.editor.changeStage(player,session.startStage);session.runtime.editor.authoring.sync(player);
        queueMicrotask(()=>{player.setRights(api.core.PlayerRights.NONE);api.emitCustomEvent('account:skip-onboarding',{player});api.emitCustomEvent('account:refresh-chat-icons',{player});});
    }
    function snapshot(s){const p=s.player,e=s.runtime.editor,at=p?.getLocation();return {id:s.id,projectId:e.project.id,revision:s.revision,connected:!!p,stage:p?(e.quest.isComplete(p)?'complete':e.quest.isStarted(p)?e.authoring.stageId(p):'not-started'):'not-started',flags:p?e.authoring.state(p).flags:{},position:at?{x:at.getX(),y:at.getY(),z:at.getZ()}:null,inventory:p?p.getInventory().getItems().filter(i=>i?.getId()>=0&&i.getAmount()>0).map(i=>({id:i.getId(),name:i.getDefinition().getName(),amount:i.getAmount()})):[],journal:p?e.journal(p):[],entities:p?[...(e.authoring.instances.get(p)??new Map())].map(([id,r])=>({id,npcIndex:r.mobile?.getIndex(),objectId:r.object?.getId(),x:(r.mobile??r.object)?.getLocation().getX(),y:(r.mobile??r.object)?.getLocation().getY(),z:(r.mobile??r.object)?.getLocation().getZ()})):[],traces:s.traces,isolated:true};}
    async function operation(input){
        if(input.operation==='catalog'){const event={quests:[]};api.emitCustomEvent('quest:catalog',event);return event;}
        if(input.operation==='music'){return {rows:api.core.Music.tracks().map(track=>({id:track.id,name:track.name}))};}
        if(input.operation==='start'){if(sessions.size>=4)throw new Error('Close one of the four active quest tests first.');const session={id:randomUUID(),revision:input.revision,traces:[],startStage:input.stage??'not-started',lastSeen:Date.now()};instantiate(input.code,session,input.animations);session.ticket=api.core.TransientClients.issue(player=>initialize(session,player),()=>{if(sessions.has(session.id)){session.runtime.editor.shutdown();clearAnimations(session);byPlayer.delete(session.player);session.area?.destroy();sessions.delete(session.id);}});sessions.set(session.id,session);return {...snapshot(session),credentials:{username:session.ticket.username,password:session.ticket.password}};}
        const s=sessions.get(input.id);if(!s)throw new Error('This playtest has ended. Start a new test.');
        const project=s.runtime.editor.project;
        if((input.projectId&&input.projectId!==project.id)||
            (input.operation!=='reload'&&input.revision&&input.revision!==s.revision)){
            throw Object.assign(new Error('The session is running a different quest revision. Inspect the session or reload the intended revision.'),{
                status:409,code:'PLAYTEST_REVISION_CONFLICT',details:{projectId:project.id,currentRevision:s.revision},
            });
        }
        s.lastSeen=Date.now();
        if(input.operation==='stop'){destroy(s);return {ended:true};}
        if(input.operation==='snapshot')return snapshot(s);
        if(!s.player)throw new Error('Open the game session first.');const p=s.player,editor=s.runtime.editor;
        if(input.operation==='stage'){if(input.stage==='not-started'){editor.quest.setStage(p,0);editor.authoring.sync(p);}else {if(input.stage!=='complete'&&!project.stages.some(row=>row.id===input.stage))throw new Error('Choose a stage ID in this session.');editor.changeStage(p,input.stage);}}
        if(input.operation==='reset'){editor.shutdown();p.getPacketSender().sendInterfaceRemoval();resetSkills(p);p.getInventory().resetItems().refreshItems();p.getEquipment().resetItems().refreshItems();for(const bank of p.getBanks())bank?.resetItems();p.setAttribute('quest.points',0);p.getPacketSender().sendConfig(101,0);instantiate(input.code??s.code,s,s.originalAnimations);const current=s.runtime.editor;current.authoring.sync(p);p.setAttribute(`quest-editor:${editor.project.id}-state`,null);p.setAttribute(`quest-editor:${editor.project.id}-objectives`,null);current.quest.setStage(p,0);current.authoring.sync(p);const at=current.project.start;p.moveTo(new api.core.Location(at.x,at.y,at.z));}
        if(input.operation==='flag'){const flag=editor.project.flags.find(f=>f.id===input.flagId);if(!flag)throw new Error('Unknown flag.');if(flag.type==='boolean'&&typeof input.value!=='boolean'||flag.type==='number'&&!Number.isInteger(input.value)||flag.type==='choice'&&!flag.choices.includes(input.value))throw new Error('Invalid flag value.');editor.authoring.state(p).flags[flag.id]=input.value;editor.authoring.sync(p);}
        if(input.operation==='skills')resetSkills(p,Math.max(1,Math.min(99,Number(input.level)||1)));
        if(input.operation==='item'){if(input.itemRef&&!project.items.some(row=>row.id===input.itemRef))throw new Error('Choose a quest item ID in this session.');const id=editor.authoring.itemId(input.itemRef||input.itemId);if(!Number.isInteger(id)||id<0||!api.core.CacheDefinitions.getItem(id))throw new Error('Choose a valid item ID.');p.getInventory().adds(id,Math.max(1,Math.min(10000,Number(input.amount)||1))).refreshItems();}
        if(input.operation==='teleport'){const entity=project.entities.find(e=>e.id===input.entityId);if(input.entityId&&!entity)throw new Error('Choose a character ID in this session.');const at=input.location??entity??project.start,x=input.location?at.x:at.x===16383?at.x-1:at.x+1;p.moveTo(new api.core.Location(x,at.y,at.z));editor.authoring.sync(p);}
        if(input.operation==='dialogue'){if(!project.dialogues.some(row=>row.id===input.dialogueId))throw new Error('Choose a conversation ID in this session.');void editor.playDialogue(p,input.dialogueId).catch(error=>trace(s,{type:'error',message:error.message}));}
        if(input.operation==='cutscene'){if(!project.cutscenes.some(row=>row.id===input.cutsceneId))throw new Error('Choose a cutscene ID in this session.');void editor.playScene(p,input.cutsceneId).catch(error=>trace(s,{type:'error',message:error.message}));}
        if(input.operation==='journal'){const req={definition:null};api.emitCustomEvent('quest:open-editor-journal',{player:p,quest:editor.quest});}
        if(input.operation==='reload'){editor.shutdown();instantiate(input.code,s,input.animations);s.revision=input.revision;s.runtime.editor.authoring.sync(p);p.getPacketSender().sendContentData('quest-test',[{key:'customDefinitionsAppend',rows:s.runtime.editor.authoring.assetRows},{key:'customAnimations',rows:s.animations}]);}
        return snapshot(s);
    }
    const server=http.createServer(async(req,res)=>{try{if(req.headers.authorization!==`Bearer ${token}`||req.method!=='POST')throw new Error('Unauthorized local editor request.');let size=0,text='';for await(const chunk of req){size+=chunk.length;if(size>2*1024*1024)throw new Error('Quest test request is too large.');text+=chunk;}const result=await operation(JSON.parse(text));res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result));}catch(error){res.writeHead(error.status??400,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message,code:error.code,details:error.details}));}});
    server.listen(socket,()=>fs.chmodSync(socket,0o600));cleanupTimer=setInterval(()=>{for(const s of sessions.values())if(Date.now()-s.lastSeen>30*60000)destroy(s);},60000);cleanupTimer.unref();
    function dispatch(hook,event){const s=byPlayer.get(event.player??event.killer);if(!s)return;for(const handler of s.hooks.get(hook)??[])handler(event);}
    function stop(){clearInterval(cleanupTimer);for(const s of [...sessions.values()])destroy(s);server.close(()=>fs.rmSync(directory,{recursive:true,force:true}));}
    return {socket,token,dispatch,stop,operation};
};
