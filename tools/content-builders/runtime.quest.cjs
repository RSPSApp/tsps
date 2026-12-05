/* Bundled by Quest Editor. Runtime state belongs to this exported quest only. */
module.exports = function createQuestPlugin(project, pluginName, dependencies, options={}) {
    const {cameraPose}=/* QUEST_TIMELINE */ null;
    const createLogic = /* QUEST_LOGIC */ null;
    const {unmetRequirements,describeRequirement}=/* QUEST_REQUIREMENTS */ null;
    const createAuthoring = /* QUEST_AUTHOR_RUNTIME */ null;
    const PROGRESS_ATTRIBUTE = `quest-editor:${project.id}-objectives`;
    let api, quest, dialogueRuntime, giveReward, authoring;
    const active = new Map(), pending = new Map(), positioning = new Set(), conversationTokens=new Map(),dialogueWaits=new Map(),sceneWaits=new Map();
    const deferredAcquisitions=new WeakMap();
    const stage = player => project.stages.find(s=>project.stageValues[s.id]===quest.getStage(player))??project.stages.find(s=>s.id===project.entryStage);
    const itemObjective = o => ['item','item-npc','item-object'].includes(o.type);
    const objectiveItem = o => o.itemRef?authoring.itemId(o.itemRef):o.type==='item'?o.targetId:o.itemId;
    const tile = v => new api.core.Location(v.x,v.y,v.z);
    async function scriptMovement(player,run){positioning.add(player);try{return await run();}finally{positioning.delete(player);}}
    function placePlayer(player,location){positioning.add(player);try{player.moveTo(location);}finally{positioning.delete(player);}}
    const progress = player => {
        const saved=player.getAttribute(PROGRESS_ATTRIBUTE),current=stage(player);
        if(saved?.stage===current?.id)return saved;
        return {stage:current?.id,counts:saved?.history?.[current?.id]??{},history:{...saved?.history,...(saved?.stage?{[saved.stage]:saved.counts}:{})}};
    };
    function missing(player,rows,starting=false){return unmetRequirements(rows,{skill:(name,boost)=>{const manager=player.getSkillManager(),skill=api.core.Skill[name];return boost?manager.getCurrentLevel(skill):manager.getMaxLevel(skill);},item:id=>player.getInventory().getAmount(id),quest:key=>{const request={player,key,complete:false};api.emitCustomEvent('quest:is-complete',request);return request.complete===true;},points:()=>Number(player.getAttribute('quest.points'))||0,combat:()=>player.getSkillManager().getCombatLevel?.()??player.getCombatLevel?.()??3},{starting});}
    function requirements(player,rows){return missing(player,rows).length===0;}
    function canStart(player){const failed=missing(player,project.requirements,true);if(!failed.length)return true;const rules=project.startRules,giver=project.entities.find(e=>e.id===project.workflow?.startEntityId),text=failed.find(r=>r.denialText?.trim())?.denialText||rules.text||'You do not meet the requirements for this quest.';const waiting=dialogueWaits.get(player);if(waiting){dialogueWaits.delete(player);waiting.reject(Object.assign(new Error('Start requirements not met.'),{questDenied:true}));}pending.delete(player);player.getDialogueManager().reset();const d={entry:'denied',nodes:[{id:'denied',speaker:rules.speaker,npcId:giver?.definitionId??giver?.assetId??0,entityId:giver?.id??'',expression:rules.expression,animationId:-1,text:text+(rules.showMissing?'\n'+failed.map(describeRequirement).join('\n'):''),next:'',choices:[],actions:[]}]};conversation(player,d,0,()=>{},{});return false;}
    function journal(player) {
        if(quest.isComplete(player))return [project.description,'',project.completionText,...project.rewards.text];
        if(!quest.isStarted(player))return [project.description,'',project.startInstructions||'Speak to the quest giver to begin.',...project.requirements.map(r=>`${r.when==='progress'?'During quest: ':''}${describeRequirement(r)}`)];
        const s=stage(player),p=progress(player);
        return [s.name,...s.journal.split('\n'),'',...s.objectives.map(o=>`${(p.counts[o.id]??0)>=o.quantity?'<str>':''}${o.label} (${Math.min(o.quantity,p.counts[o.id]??0)}/${o.quantity})${(p.counts[o.id]??0)>=o.quantity?'</str>':''}`),...project.journal.filter(j=>authoring?.engine(player).evaluate(j.conditions)).map(j=>j.crossedOut?`<str>${j.text}</str>`:j.text)];
    }
    function rewards(player,_quest,options) {
        for(const f of project.rewards.flags)authoring.state(player).flags[f.flagId]=f.value;
        for(const r of project.rewards.items)giveReward(player,authoring.itemId(r.itemRef||r.itemId),r.amount);
        if(options.experience!==false)for(const r of project.rewards.xp)player.getSkillManager().addExperiences(api.core.Skill[r.skill],r.amount);
    }
    function startup(value) {
        api=value;
        const startNpc=project.stages[0].objectives.find(o=>o.type==='talk')?.targetId;
        const definition={key:`editor-${project.id}`,name:project.name,startedValue:1,completionValue:project.completionValue,questPoints:project.rewards.points,transient:options.transient===true,
            list:{members:[Number(project.members)],difficulty:[project.difficulty-1],length:[project.length],startcoord:[(project.start.z<<28)|(project.start.x<<14)|project.start.y],...(startNpc!==undefined?{startnpc:[startNpc]}:{}),requirement_stats:project.requirements.filter(r=>r.type==='skill').flatMap(r=>[api.core.Skill[r.skill].getIndex(),r.level])},
            xpRewards:project.rewards.xp.map(r=>({amount:r.amount,label:r.skill.toLowerCase()})),otherRewards:[...project.rewards.items.map(r=>`${r.amount} x ${(project.items.find(i=>i.id===r.itemRef)?.name??api.core.ItemDefinition.forId(r.itemId).getName())}`),...project.rewards.text],buildJournal:journal,onReward:rewards};
        const request={definition,quest:null};api.emitCustomEvent('quest:register',request);
        if(!request.quest)throw new Error('Quest Editor requires a TSPS host with quest:register support.');
        quest=request.quest;dialogueRuntime=request.startDialogue;giveReward=request.giveReward;
        api.persistAttribute(PROGRESS_ATTRIBUTE,{stage:project.entryStage,counts:{}});
        authoring=createAuthoring({project,api,quest,createLogic,changeStage,playDialogue,playScene:playNamedScene,giveReward,canStart,trace:options.trace,assetSource:options.assetSource,privateAssets:options.transient===true,scriptMovement});
    }
    function changeStage(player,id) {
        pending.delete(player);
        deferredAcquisitions.delete(player);
        if(id==='complete'){quest.complete(player);authoring?.sync(player);return;}
        const index=project.stages.findIndex(s=>s.id===id);if(index<0)throw new Error(`Missing quest stage ${id}`);
        const old=progress(player);player.setAttribute(PROGRESS_ATTRIBUTE,{stage:id,counts:old.history?.[id]??{},history:{...old.history,[old.stage]:old.counts}});quest.setStage(player,project.stageValues[id]);authoring?.stageChanged(player);
    }
    function finishObjective(player,s,o,token) {
        if(pending.get(player)!==token||stage(player)!==s||quest.isComplete(player))return;
        const p=progress(player);p.effects??={};const effect=p.effects[o.id]??={consumed:false,done:[]};
        if(itemObjective(o)&&!effect.consumed){if(player.getInventory().getAmount(objectiveItem(o))<o.quantity){pending.delete(player);player.sendMessage(`You need ${o.quantity} of item ${objectiveItem(o)}.`);return;}if(o.consume)player.getInventory().deletes(new api.core.Item(objectiveItem(o),o.quantity));effect.consumed=true;}
        player.setAttribute(PROGRESS_ATTRIBUTE,p);
        const complete=()=>{if(pending.get(player)!==token||stage(player)!==s||quest.isComplete(player))return;pending.delete(player);p.counts[o.id]=o.quantity;player.setAttribute(PROGRESS_ATTRIBUTE,p);player.sendMessage(`Quest updated: ${o.label}`);if(s.autoAdvance&&s.next&&s.objectives.every(row=>(p.counts[row.id]??0)>=row.quantity))changeStage(player,s.next);else {quest.setStage(player,quest.getStage(player));drainAcquisitions(player);}};
        if(!o.actions?.length){complete();return;}
        authoring.state(player);void authoring.engine(player).actions(o.actions,{effect}).then(complete).catch(error=>{if(pending.get(player)===token){pending.delete(player);deferredAcquisitions.delete(player);}if(authoring.states?.has?.(player)!==false)player.sendMessage('This step was interrupted. Repeat the interaction to continue.');});
    }
    function trigger(player,o,increment=1) {
        if(o.authored&&!quest.isStarted(player))return false;
        if(!authoring.engine(player).evaluate(o.conditions))return false;
        if(!quest||!player||player.isPlayerBot?.()||quest.isComplete(player)||active.has(player))return false;
        const s=stage(player),p=progress(player);if(!s.objectives.includes(o)||(p.counts[o.id]??0)>=o.quantity||(o.afterObjectiveIds??[]).some(id=>{const previous=s.objectives.find(row=>row.id===id);return !previous||(p.counts[id]??0)<previous.quantity;}))return false;
        if(!quest.isStarted(player)){
            if(!canStart(player))return true;
            quest.setStage(player,project.stageValues[project.entryStage]);
        }
        if(pending.has(player)){
            if(!['talk','object','item','item-npc','item-object'].includes(o.type))return false;
            pending.delete(player);player.getDialogueManager().reset();
        }
        if(itemObjective(o)&&!p.effects?.[o.id]?.consumed&&player.getInventory().getAmount(objectiveItem(o))<o.quantity){player.sendMessage(`You need ${o.quantity} of item ${objectiveItem(o)}.`);return true;}
        const count=itemObjective(o)?o.quantity:Math.min(o.quantity,(p.counts[o.id]??0)+increment);
        if(count<o.quantity){p.counts[o.id]=count;player.setAttribute(PROGRESS_ATTRIBUTE,p);quest.setStage(player,quest.getStage(player));return true;}
        const token={};pending.set(player,token);
        const done=()=>finishObjective(player,s,o,token);
        const scene=()=>o.cutsceneId?playScene(player,project.cutscenes.find(s=>s.id===o.cutsceneId),done):done();
        if(o.dialogueId)conversation(player,project.dialogues.find(d=>d.id===o.dialogueId),o.targetId,scene,token);else scene();
        return true;
    }
    function conversation(player,d,npcId,onDone,token,context={}) {
        conversationTokens.set(player,token);
        let visits=0;
        function next(id) {
            if(conversationTokens.get(player)!==token)return;
            if(!id){conversationTokens.delete(player);player.getDialogueManager().reset();player.getPacketSender().sendInterfaceRemoval();return onDone();}
            if(++visits>300){interruptConversation({player});player.sendMessage('This conversation has exceeded its line limit.');return;}
            const n=d.nodes.find(n=>n.id===id);if(!n)return onDone();
            if(!authoring.engine(player).evaluate(n.conditions))return next(n.next);
            const advance=async()=>{
                if(conversationTokens.get(player)!==token)return;
                await authoring.engine(player).actions(n.actions??[],context);
                if(!n.choices.length)return next(n.next);
                const choices=n.choices.filter(c=>requirements(player,c.requirements)&&authoring.engine(player).evaluate(c.conditions));
                if(!choices.length){interruptConversation({player});player.sendMessage('You do not meet the requirements for these choices.');return;}
                api.sendMultiChatboxPrompt(player,'Choose a response',...choices.flatMap(c=>[c.text,async()=>{
                    try{if(conversationTokens.get(player)!==token||!requirements(player,c.requirements))return;
                    await authoring.engine(player).actions(c.actions??[],context);void authoring.fire(player,'dialogue',{dialogueId:d.id,choiceId:c.id});
                    if(c.stage){changeStage(player,c.stage);next('');return;}
                    next(c.next);
                    }catch(error){if(!error.questDenied){interruptConversation({player});player.sendMessage(error.message);}}
                }]));
            };
            const entity=project.entities.find(e=>e.id===n.entityId),speaker=n.speaker==='narrator'?'statement':n.speaker,expression=n.animationId>=0?n.animationId:api.core.DialogueExpression?.[({neutral:'CALM',happy:'HAPPY',sad:'SAD',angry:'ANGRY_1',thinking:'UNINTERESTED'})[n.expression]];
            const pages=api.core.ChatTextLayout?.pages(n.text)??[n.text];dialogueRuntime(api,player,{npcId:entity?.definitionId??entity?.assetId??n.npcId??npcId},[{[speaker]:pages,speakerName:n.speakerName||entity?.name,expression,itemId:n.itemId},{exec:()=>{void advance().catch(error=>{if(!error.questDenied){interruptConversation({player});player.sendMessage(error.message);}});}}]);
        }
        next(d.entry);
    }
    function playDialogue(player,id,context={}){dialogueWaits.get(player)?.reject(new Error('Another conversation started.'));return new Promise((resolve,reject)=>{const d=project.dialogues.find(d=>d.id===id);if(!d)return reject(new Error('This conversation is missing.'));const token={};dialogueWaits.set(player,{resolve,reject});conversation(player,d,0,()=>{if(conversationTokens.get(player)===token)conversationTokens.delete(player);dialogueWaits.delete(player);resolve();},token,context);});}
    function playNamedScene(player,id,context={}){stopScene(player);return new Promise((resolve,reject)=>{const s=project.cutscenes.find(s=>s.id===id);if(!s)return reject(new Error('This cutscene is missing.'));sceneWaits.set(player,{resolve,reject});playScene(player,s,()=>{sceneWaits.delete(player);resolve();},context);});}
    function stopScene(player,restore=true,successful=false) {
        const s=active.get(player);if(!s)return;
        active.delete(player);
        for(const task of [...s.tasks,...s.logicalTasks]){task.stop();task.questReject?.(new Error('Cutscene interrupted.'));}
        for(const actor of s.actors.values())if(!s.dead.has(actor))api.removeNpc(actor);if(s.displayedEquipment!==undefined)player.setDisplayedEquipment(s.displayedEquipment);
        const q=player.getMovementQueue();
        if(q.getBlockMovementGeneration()===s.movementGeneration)q.setBlockMovement(s.blocked);
        player.setUntargetable(s.untargetable);
        player.performAnimation(api.core.Animation.DEFAULT_RESET_ANIMATION);
        player.getPacketSender().sendCameraReset();
        if(s.captionToken)player.getPacketSender().sendInterfaceRemoval();
        if(restore&&s.config.restorePosition)placePlayer(player,s.origin);
        if(s.music&&Number.isInteger(s.previousMusic))player.getPacketSender().sendSong(s.previousMusic);
        api.emitCustomEvent('quest:fade',{player,close:true});
        if(!successful){sceneWaits.get(player)?.reject(new Error('Cutscene interrupted.'));sceneWaits.delete(player);dialogueWaits.get(player)?.reject(new Error('Cutscene interrupted.'));dialogueWaits.delete(player);conversationTokens.delete(player);}
    }
    function playScene(player,config,onDone,context={}) {
        stopScene(player);
        const q=player.getMovementQueue(),s={pauseCount:0,logicalTasks:[],actorClips:new Map(),equipment:new Map(),dead:new Set(),elapsed:0,config,actors:new Map(),tasks:[],origin:player.getLocation().clone(),blocked:q.isMovementBlocked(),untargetable:player.isUntargetable(),movementGeneration:0,music:false,previousMusic:player.getSession().getCurrentMusicTrack()};
        active.set(player,s);q.reset().setBlockMovement(true);s.movementGeneration=q.getBlockMovementGeneration();player.setUntargetable(true);
        if(config.playerStart||config.location)placePlayer(player,tile(config.playerStart??config.location));
        function die(actor){if(actor===player)throw new Error('Scenes cannot kill the player.');if(s.dead.has(actor))return;const id=actor.getDefinition?.().getDeathAnim?.();if(id>=0)actor.performAnimation(new api.core.Animation(id));return delay(Math.max(1,actor.getDefinition?.().getDeathTicks?.()??3)).then(()=>{if(!s.dead.has(actor)){s.dead.add(actor);api.removeNpc(actor);}});}
        function equip(actor,c){const defs=api.core.CacheDefinitions,slot=c.equipmentSlot??defs.getItem(c.itemId).wearPos;if(actor===player){if(s.displayedEquipment===undefined){const original=player.getDisplayedEquipment();s.displayedEquipment=original?Object.fromEntries(original):null;}const current=player.getDisplayedEquipment(),value=current?Object.fromEntries(current):{};player.setDisplayedEquipment({...value,[slot]:c.unequip?-1:c.itemId});return;}let slots=s.equipment.get(actor);if(!slots)s.equipment.set(actor,slots=new Map());if(c.unequip)slots.delete(slot);else slots.set(slot,c);const definition=defs.getNpc(actor.getId()),hidden=new Set([...slots.values()].flatMap(v=>v.hideModels??[])),recolours=new Map((definition.recolorFrom??[]).map((from,i)=>[from,definition.recolorTo[i]])),models=[...definition.modelIds].filter(id=>!hidden.has(id));for(const itemCue of slots.values()){const item=defs.getItem(itemCue.itemId),gender=config.actors.find(a=>s.actors.get(a.id)===actor)?.gender==='female'?'female':'male';for(const key of [gender+'Model',gender+'Model1',gender+'Model2'])if(item[key]>=0)models.push(item[key]);item.recolorFrom?.forEach((from,i)=>recolours.set(from,item.recolorTo[i]));}actor.setTypeCustomisation({name:config.actors.find(a=>s.actors.get(a.id)===actor)?.name,models,recolours:[...recolours].map(([from,to])=>({from,to}))});}
        function cue(c) {
            const actor=c.actor==='player'?player:s.actors.get(c.actor),sender=player.getPacketSender();
            if(s.dead.has(actor)&&c.type!=='death')return;if(!actor)throw new Error(`Missing cutscene actor ${c.actor}`);
            if(c.type==='caption'){if(conversationTokens.has(player))return;const token={};s.captionToken=token;const pages=api.core.ChatTextLayout?.pages(c.text)??[c.text],duration=c.duration??c.ticks??5,expression=api.core.DialogueExpression?.[({neutral:'CALM',happy:'HAPPY',sad:'SAD',angry:'ANGRY_1',thinking:'UNINTERESTED'})[c.expression??'neutral']];const show=text=>{if(s.captionToken!==token)return;if(c.speaker==='narrator')api.core.StatementDialogue.send(player,text,false);else if(c.actor==='player')new api.core.PlayerDialogue(0,text,expression).sendHeld(player);else {const a=config.actors.find(a=>a.id===c.actor);new api.core.NpcDialogue(0,a.npcId,text,a.name,expression).sendHeld(player);}};show(pages[0]);for(let i=1;i<pages.length;i++)after(Math.max(1,Math.floor(duration*i/pages.length)),()=>show(pages[i]));after(duration,()=>{if(s.captionToken===token){s.captionToken=null;player.getPacketSender().sendInterfaceRemoval();}});}
            if(c.type==='say'){actor.forceChat(c.text);if(c.duration){s.actorClips.set(`speech:${c.actor}`,c);after(c.duration,()=>{if(s.actorClips.get(`speech:${c.actor}`)===c)actor.forceChat('');});}}
            if(c.type==='animation'){s.actorClips.set(c.actor,c);if(c.duration)after(c.duration,()=>{if(s.actorClips.get(c.actor)===c)actor.performAnimation(api.core.Animation.DEFAULT_RESET_ANIMATION);});actor.performAnimation(new api.core.Animation(c.animationId));if(c.wait){const seq=api.core.CacheDefinitions?.getSeq?.(c.animationId),cycles=seq?.isSkeletalSeq?.()?seq.getSkeletalDuration():seq?.frameLengths?.reduce((sum,n)=>sum+n,0)??30;return delay(Math.max(c.ticks??1,Math.ceil(cycles/30)));}}
            if(c.type==='equip')equip(actor,c);if(c.type==='death')return die(actor);if(c.type==='attack'){const target=c.targetActor==='player'?player:s.actors.get(c.targetActor);if(!target||target===actor||s.dead.has(target))throw new Error('Choose a live target for the staged attack.');actor.setPositionToFace(target.getLocation());target.setPositionToFace(actor.getLocation());const animation=c.animationId>0?c.animationId:actor.getAttackAnim?.(target)??actor.getDefinition?.().getAttackAnim?.();if(animation>=0)actor.performAnimation(new api.core.Animation(animation));const hit=()=>{if(s.dead.has(target))return;const amount=c.damage??1;target.addTickHit(new api.core.HitDamage(amount,amount?api.core.HitMask.RED:api.core.HitMask.BLUE));if(target!==player)target.setHitpoints(Math.max(1,target.getHitpoints()-amount));if(c.kill)return die(target);};return c.hitDelay===0?hit():delay(c.hitDelay??1).then(hit);}
            if(c.type==='graphic')actor.performGraphic(new api.core.Graphic(c.graphicId));
            if(c.type==='sound')sender.sendSound(c.soundId,100,0);
            if(c.type==='music'){sender.sendSong(c.musicId);s.music=true;}
            if(c.type==='teleport'){if(actor===player)placePlayer(player,tile(c));else actor.moveTo(tile(c));}
            if(c.type==='move'){
                if(actor===player){s.scriptMoving=true;const q=player.getMovementQueue();if(q.getBlockMovementGeneration()!==s.movementGeneration)throw new Error('Another action took control of player movement.');q.setBlockMovement(false);s.movementGeneration=q.getBlockMovementGeneration();}
                actor.getMovementQueue().addSteps(tile(c));
                if(c.wait||actor===player)return waitForMove(actor,c);
            }
            if(c.type==='face')actor.setPositionToFace(tile(c));
            if(c.type==='camera'){s.camera=c;if(c.cameraEnd&&c.motion!=='cut'||c.lookActor){for(let tick=1;tick<(c.duration??(c.cameraEnd?4:config.duration-c.tick));tick++)after(tick,()=>{if(s.camera!==c)return;const pose={...cameraPose(c,c.tick+tick)},target=c.lookActor==='player'?player:s.actors.get(c.lookActor);if(target){pose.lookX=target.getLocation().getX();pose.lookY=target.getLocation().getY();}sender.sendCameraMoveTo(Math.round(pose.x),Math.round(pose.y),Math.round(pose.height),{rate:1,rate2:Math.min(100,c.speed??8)}).sendCameraLookAt(Math.round(pose.lookX),Math.round(pose.lookY),Math.round(pose.lookHeight),{rate:1,rate2:Math.min(100,c.speed??8)});});}sender.sendCameraMoveTo(c.x,c.y,c.height,{rate:c.speed,rate2:c.speed}).sendCameraLookAt(c.lookX,c.lookY,c.lookHeight,{rate:c.speed,rate2:c.speed});if(c.duration)after(c.duration,()=>{if(s.camera===c){s.camera=null;sender.sendCameraReset();}});}
            if(c.type==='dialogue'){s.captionToken=null;const paused=c.pauseScene!==false;if(paused)s.pauseCount++;const sceneActors=new Map(s.actors);for(const a of config.actors)if(a.entityId&&!sceneActors.has(a.entityId))sceneActors.set(a.entityId,s.actors.get(a.id));return playDialogue(player,c.dialogueId,{...context,sceneActors}).finally(()=>{if(paused)s.pauseCount=Math.max(0,s.pauseCount-1);});}
            if(c.type==='fade'){api.emitCustomEvent('quest:fade',{player,out:c.text!=='in',ticks:c.ticks});if(c.wait)return delay(c.ticks);}
            if(c.type==='wait')return delay(c.ticks);
        }
        function guarded(fn){if(active.get(player)!==s)return;try{fn();}catch(error){stopScene(player);pending.delete(player);api.log?.('Quest cutscene failed',{quest:project.id,error:error.message});player.sendMessage('The cutscene stopped. Try the objective again.');}}
        function after(ticks,fn){if(ticks===0)return guarded(fn);const task={at:s.elapsed+Math.max(1,ticks),complete:()=>guarded(fn),stop(){this.stopped=true;}};s.logicalTasks.push(task);return task;}
        function delay(ticks){return new Promise((resolve,reject)=>{const task=after(Math.max(1,ticks),resolve);task.questReject=reject;});}
        function clock(){if(active.get(player)!==s)return;const task=new api.core.CountdownTask(s,1,()=>{s.tasks.splice(s.tasks.indexOf(task),1);if(active.get(player)!==s)return;if(!s.pauseCount){s.elapsed++;const due=s.logicalTasks.filter(t=>t.at<=s.elapsed);s.logicalTasks=s.logicalTasks.filter(t=>t.at>s.elapsed);for(const timer of due)if(!timer.stopped)timer.complete();}clock();});s.tasks.push(task);api.core.TaskManager.submit(task);}
        async function waitForMove(actor,c){let ticks=0;while(actor.getLocation().getDistance(tile(c))>0&&ticks++<100)await delay(1);if(ticks>=100)throw new Error('The actor could not reach its destination.');if(actor===player){s.scriptMoving=false;const q=player.getMovementQueue();if(q.getBlockMovementGeneration()===s.movementGeneration){q.setBlockMovement(true);s.movementGeneration=q.getBlockMovementGeneration();}}}
        guarded(()=>{for(const a of config.actors){const npc=api.spawnNpc({id:a.npcId,x:a.x,y:a.y,z:a.z,owner:player,ownerOnly:true,wanderRadius:0,face:(a.rotation??0)*512});if(!npc)throw new Error(`Unable to spawn ${a.name}`);player.getPrivateArea?.()?.add(npc);npc.setTypeCustomisation?.({name:a.name});npc.setScriptedMovement?.(true);s.actors.set(a.id,npc);}});
        clock();
        const ordered=[...config.cues].sort((a,b)=>a.tick-b.tick),sequential=config.timing==='tracks'||ordered.some(c=>c.wait||['dialogue','wait'].includes(c.type)||c.type==='move'&&c.actor==='player');
        const finished=()=>{stopScene(player,true,true);void authoring.fire(player,'cutscene',{cutsceneId:config.id});onDone();};
        if(sequential){void(async()=>{for(let index=0;index<ordered.length;){const at=ordered[index].tick;if(at>s.elapsed)await delay(at-s.elapsed);const group=[];while(index<ordered.length&&ordered[index].tick===at)group.push(ordered[index++]);const jobs=group.map(c=>({c,job:Promise.resolve(cue(c))}));if(config.timing==='tracks'){for(const {c,job}of jobs){if(['move','attack','death'].includes(c.type)&&!c.wait||c.type==='dialogue'&&c.pauseScene===false){s.pending??=[];s.pending.push(job);void job.catch(()=>{});}else await job;}}else await Promise.all(jobs.map(v=>v.job));}if(config.duration>s.elapsed)await delay(config.duration-s.elapsed);if(s.pending)await Promise.all(s.pending);if(active.get(player)===s)finished();})().catch(error=>{if(active.get(player)===s){stopScene(player);pending.delete(player);player.sendMessage(`Cutscene stopped: ${error.message}`);}});}
        else{for(const c of ordered)if(active.has(player))after(c.tick,()=>cue(c));if(active.has(player))after(config.duration,finished);}
    }
    function eligible(player){if(!quest||!player||quest.isComplete(player)||active.has(player))return [];const p=progress(player);return (stage(player)?.objectives??[]).filter(o=>(p.counts[o.id]??0)<o.quantity&&(o.afterObjectiveIds??[]).every(id=>{const previous=stage(player).objectives.find(row=>row.id===id);return previous&&(p.counts[id]??0)>=previous.quantity;}));}
    function matchesObjective(o,event,kind){if(!o.entityId)return (kind==='npc'?event.npcId:event.objectId)===o.targetId;return authoring.entityFor(event.player??event.killer,event,kind)?.id===o.entityId;}
    function interruptConversation({player}){if(!conversationTokens.has(player))return;pending.delete(player);conversationTokens.delete(player);dialogueWaits.get(player)?.reject(new Error('Conversation interrupted.'));dialogueWaits.delete(player);if(active.has(player))stopScene(player);}
    function npcInteraction(e){
        if(e.handled)return;const option=(e.definition?.getActions?.()??e.definition?.getInteractions?.())?.[e.clickType-1]??e.option??'Talk-to';
        if(quest.isStarted(e.player)&&!quest.isComplete(e.player)&&!active.has(e.player)&&['cutscene','message'].includes(stage(e.player)?.story?.kind)){resumeStory(e.player);e.handled=true;return;}
        if(project.startRules.check==='talk'&&option.toLowerCase()==='talk-to'&&!quest.isStarted(e.player)&&authoring.entityFor(e.player,e,'npc')?.id===project.workflow?.startEntityId&&!canStart(e.player)){e.handled=true;return;}
        const objectives=eligible(e.player),matches=objectives.filter(o=>(o.type==='talk'||o.type==='item-npc'&&(o.onTalk||progress(e.player).effects?.[o.id]?.consumed))&&matchesObjective(o,e,'npc')&&(!o.option||option.toLowerCase()===o.option.toLowerCase()));
        if(authoring?.handle('talk',e,{deferDialogue:!!matches.length&&quest.isStarted(e.player)})||e.handled)return;
        for(const o of matches){if(o.type==='item-npc'&&!progress(e.player).effects?.[o.id]?.consumed&&e.player.getInventory().getAmount(objectiveItem(o))<o.quantity)continue;if(trigger(e.player,o)){e.handled=true;if(o.type==='talk'||o.dialogueId||o.cutsceneId||o.actions?.length)break;}}
        if(!e.handled&&matches.length&&quest.isStarted(e.player)){e.handled=true;e.player.sendMessage(`Bring the required items: ${matches.map(o=>o.label).join('; ')}.`);}
    }
    function objectInteraction(e){const match=eligible(e.player).find(o=>(o.type==='object'||o.type==='item-object'&&progress(e.player).effects?.[o.id]?.consumed)&&matchesObjective(o,e,'object')&&(!o.option||e.option?.toLowerCase()===o.option.toLowerCase()));if(authoring?.handle('object',e,{deferDialogue:!!match&&quest.isStarted(e.player)})||e.handled)return;if(match&&trigger(e.player,match))e.handled=true;}
    function itemAction(e){authoring?.handle('item',e);if(e.handled)return;for(const o of eligible(e.player))if(o.type==='item'&&e.itemId===objectiveItem(o)&&(!o.option||e.option?.toLowerCase()===o.option.toLowerCase())){if(trigger(e.player,o))e.handled=true;return;}}
    function itemOnNpc(e){if(authoring?.handle('item-npc',e)||e.handled)return;for(const o of eligible(e.player))if(o.type==='item-npc'&&matchesObjective(o,e,'npc')&&e.itemId===objectiveItem(o)){if(trigger(e.player,o))e.handled=true;return;}}
    function itemOnObject(e){if(authoring?.handle('item-object',e)||e.handled)return;for(const o of eligible(e.player))if(o.type==='item-object'&&matchesObjective(o,e,'object')&&e.itemId===objectiveItem(o)){if(trigger(e.player,o))e.handled=true;return;}}
    function killed(e){authoring?.handle('kill',e);if(!e.killer)return;for(const o of eligible(e.killer))if(o.type==='kill'&&matchesObjective(o,e,'npc'))trigger(e.killer,o);}
    function moved({player}){if(positioning.has(player))return;if(active.has(player)){if(active.get(player).scriptMoving)return;pending.delete(player);stopScene(player,false);return;}if(conversationTokens.has(player)){conversationTokens.delete(player);dialogueWaits.get(player)?.reject(new Error('Conversation interrupted by movement.'));dialogueWaits.delete(player);}if(pending.has(player)){pending.delete(player);player.getDialogueManager().reset();}const l=player.getLocation();for(const o of eligible(player))if(o.type==='location'&&l.getZ()===o.z&&Math.max(Math.abs(l.getX()-o.x),Math.abs(l.getY()-o.y))<=o.radius){trigger(player,o);return;}}
    function objectiveEvent(e){for(const o of eligible(e.player))if(o.type==='event'&&o.event===e.event){trigger(e.player,o);return;}}
    function cancel({player}){pending.delete(player);deferredAcquisitions.delete(player);conversationTokens.delete(player);dialogueWaits.get(player)?.reject(new Error('Conversation interrupted.'));dialogueWaits.delete(player);stopScene(player);authoring?.dispose(player);}
    function death({player}){interruptConversation({player});pending.delete(player);deferredAcquisitions.delete(player);stopScene(player,false);authoring?.dispose(player);}
    function shutdown(){for(const player of new Set([...active.keys(),...conversationTokens.keys()]))cancel({player});pending.clear();authoring?.shutdown();}
    function resumeStory(player){const s=stage(player);if(quest.isStarted(player)&&!quest.isComplete(player)&&!active.has(player)&&['cutscene','message'].includes(s?.story?.kind))authoring.resumeStory(player);}
    function login(e){authoring?.handle('login',e);resumeStory(e.player);const o=eligible(e.player).find(o=>progress(e.player).effects?.[o.id]);if(o&&!pending.has(e.player)){const token={};pending.set(e.player,token);finishObjective(e.player,stage(e.player),o,token);}}
    function mapChanged(e){authoring?.handle('map',e);}
    function authorLocation(e){if(!active.has(e.player)&&!positioning.has(e.player))authoring?.handle('location',e);moved(e);}
    function obtainMatches(o,itemId){return o.type==='obtain'&&itemId===(o.itemRef?authoring.itemId(o.itemRef):o.targetId);}
    function countAcquisition(player,itemId,amount){
        for(const o of eligible(player))if(obtainMatches(o,itemId))trigger(player,o,amount);
    }
    function drainAcquisitions(player){
        const queued=deferredAcquisitions.get(player);
        if(!queued)return;
        for(const [id,amount] of queued){
            if(pending.has(player)||deferredAcquisitions.get(player)!==queued)break;
            queued.delete(id);
            countAcquisition(player,id,amount);
        }
        if(!queued.size&&deferredAcquisitions.get(player)===queued)deferredAcquisitions.delete(player);
    }
    function acquired(e){
        authoring?.handle('obtain',e);
        const {player,itemId}=e,amount=Math.max(1,Math.floor(e.amount)||1);
        if(!quest.isStarted(player)||quest.isComplete(player))return;
        if(!pending.has(player)){countAcquisition(player,itemId,amount);return;}
        // An objective grant can reach inventory before the granting objective settles.
        if(!stage(player)?.objectives.some(o=>obtainMatches(o,itemId)))return;
        let queued=deferredAcquisitions.get(player);
        if(!queued)deferredAcquisitions.set(player,queued=new Map());
        queued.set(itemId,(queued.get(itemId)??0)+amount);
    }
    function produced(e){if(!quest.isStarted(e.player)||!Number.isInteger(e.amount)||e.amount<1)return;for(const o of eligible(e.player))if(o.type==='produce'&&e.itemId===o.targetId&&((api.core.Skill?.[o.skill]!==undefined&&e.skill===api.core.Skill[o.skill])||(typeof e.skill==='string'&&e.skill.toUpperCase()===o.skill))&&(!o.productionKind||o.productionKind===e.kind))trigger(e.player,o,e.amount);}
    function equipped(e){authoring?.handle('equip',e);}
    function canEquip(e){authoring?.handle('can-equip',e);}
    function keepItem(e){authoring?.handle('keep-item',e);}
    function register(api) {
        api.onServerStartup(startup.bind(null,api));
        api.onNpcInteraction(npcInteraction);
        api.onBeforeNpcInteraction?.(npcInteraction);
        api.onObjectInteraction(objectInteraction);
        api.onBeforeObjectInteraction?.(objectInteraction);
        api.onItemAction(itemAction);
        api.onItemOnNpc(itemOnNpc);
        api.onItemOnObject(itemOnObject);
        api.onNpcDeath(killed);
        api.onPlayerLocationChange(authorLocation);
        api.onPlayerLogin(login);
        api.onPlayerMapSquareChange(mapChanged);
        api.onCustomEvent('quest-editor:objective',objectiveEvent);
        api.onCustomEvent('interface:close',interruptConversation);
        api.onCustomEvent('inventory:acquired',acquired);
        api.onCustomEvent('skills:produced',produced);
        api.onCustomEvent('equipment:changed',equipped);
        api.onCanEquip?.(canEquip);
        api.onShouldKeepItemOnDeath?.(keepItem);
        api.onPlayerLogout(cancel);
        api.onPlayerDisconnect(cancel);
        api.onPlayerDeath(death);
        api.onServerShutdown(shutdown);
    }
    return {name:pluginName,category:'@ Ghost Plugins @',description:project.description,members:project.members,dependsOn:['Quests',...dependencies],register,editor:{project,configure:value=>Object.assign(options,value),get authoring(){return authoring;},get quest(){return quest;},changeStage,journal,playDialogue,playScene:playNamedScene,shutdown}};
};
