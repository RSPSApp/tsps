import {describeRequirement} from '/shared/quest-requirements.mjs';
import {STEP_TYPES,TASK_TYPES,initializeQuestWorkflow,questStart,setQuestGiver,addQuestStep,addQuestObjective,connectQuestSteps,stepOutputs,duplicateQuestStep,removeQuestStep,connectQuestObjectives,objectiveSceneLocation} from '/shared/quest-builder.mjs';
import {newCutscene,SKILLS} from '/shared/quest.mjs';
import {authoringId,newAction,newQuestItem} from '/shared/quest-authoring.mjs';

const BANK=[
    ['conversation','Conversation','NPC and player dialogue.'],
    ['kill','Defeat NPCs','Defeat a chosen number.'],
    ['obtain','Collect items','Pick up or receive items.'],
    ['produce','Make items','Smith, cook or craft.'],
    ['item-npc','Deliver items','Give items to a character.'],
    ['object','Use an object','Search, pull or use.'],
    ['item','Use an inventory item','Read, open or activate.'],
    ['item-object','Use an item on an object','Use a key, seal or tool.'],
    ['location','Reach a place','Visit a marked tile.'],
    ['objectives','Objective group','Tasks that run together.'],
    ['cutscene','Cutscene','Stage a scene.'],
    ['branch','Player choice','Choose between routes.'],
    ['message','Narration','Show a story message.'],
    ['complete','Quest complete','Finish the quest and award its rewards.']
];
const svgNS='http://www.w3.org/2000/svg';
export function createQuestFlowEditor(ctx){
    const {el,button,state,change,navigate,workbench,openDialog,status,api}=ctx;
    const ui={selected:'@start',objective:null,settings:false,zoom:1,pan:{x:0,y:0},positions:new Map(),connecting:null,projectId:null,query:'',fit:false};
    let surface,links,viewport,graph,drag,wire,resizeObserver;
    const p=()=>state.project;
    const close=()=>document.getElementById('quest-dialog').close();
    const stage=id=>p().stages.find(s=>s.id===id);
    function input(parent,label,draft,key,{values,type='text',multiline=false,min,max,maxLength=multiline?4000:100,placeholder}={}){
        const node=values?el('select',{'aria-label':label},...values.map(v=>{const [value,text]=Array.isArray(v)?v:[v,v];return el('option',{value,text,selected:String(draft[key]??'')===String(value)});})):el(multiline?'textarea':'input',{'aria-label':label,value:draft[key]??'',...(multiline?{}:{type}),...(min!==undefined?{min}:{}),...(max!==undefined?{max}:{}),maxLength,...(placeholder?{placeholder}:{})});
        node.oninput=()=>{draft[key]=type==='number'?Number(node.value):node.value;};node.onchange=node.oninput;parent.append(el('label',{},label,node));return node;
    }
    function edit(point){
        select(point.id);
        state.flowReturn=`stage:${point.id}`;
        const s=stage(point.id);if(!s)return;
        if(['conversation','branch','message'].includes(s.story?.kind))navigate('dialogues',s.story.dialogueId);
        else if(s.story?.kind==='cutscene')navigate('cutscenes',s.story.cutsceneId);
        else navigate('stages',s.id);
    }
    function markSelection(){
        for(const card of surface?.querySelectorAll('[data-story-node]')??[]){
            const selected=card.dataset.storyNode===ui.selected;
            card.classList.toggle('selected',selected);
            card.querySelector('.story-node-title').setAttribute('aria-pressed',String(selected&&!ui.objective));
            for(const title of card.querySelectorAll('[data-story-objective]')){
                const active=selected&&title.dataset.storyObjective===ui.objective;
                title.closest('[data-task-card]')?.classList.toggle('selected',active);
                title.setAttribute('aria-pressed',String(active));
            }
        }
    }
    function select(id,objective=null,{settings=false}={}){
        Object.assign(ui,{selected:id,objective,settings});
        markSelection();
        ctx.renderReference();
    }
    function showSettings(id){
        document.body.classList.remove('quest-inspector-hidden');
        select(id,null,{settings:true});
        document.getElementById('quest-reference').scrollIntoView({block:'nearest'});
    }
    function openDialogue(id){
        state.flowReturn='@start';
        navigate('dialogues',id);
    }
    function chooseGiver({then}={}){
        const body=openDialog('Choose quest giver');
        const finish=e=>{setQuestGiver(p(),e.id);Object.assign(ui,{selected:'@start',objective:null,settings:false});then?.(e);};
        for(const e of p().entities.filter(e=>e.kind==='npc'))body.append(button(`Use ${e.name}`,()=>{close();change(()=>finish(e));},{class:'quest-giver-choice'}));
        body.append(button('Pick an NPC in the world',()=>{close();workbench.pickExistingNpc(finish);},{class:'primary'}),button('Place a new quest NPC',()=>{close();workbench.placeNpc(finish);}));
        body.append(el('p',{class:'quest-caption',text:'An existing NPC keeps its normal world placement. A new quest NPC is visible only to its player.'}));
    }
    function make(type,source={stageId:'@detached'},position,defaults={}){
        if(stage(source.stageId)?.story?.kind==='branch'&&!source.choiceId){const body=openDialog('Which response leads to this step?');for(const output of stepOutputs(p(),stage(source.stageId)))body.append(button(output.label,()=>{close();make(type,output,position);}));return;}
        if(type==='complete'){if(position)change(()=>{initializeQuestWorkflow(p());p().workflow.layout.complete=position;});else if(!['@start','@detached'].includes(source.stageId))change(()=>connectQuestSteps(p(),source,'complete'));select('complete');return;}
        const task=TASK_TYPES.some(([id])=>id===type),kind=task?'objectives':type;
        const draft={name:BANK.find(([id])=>id===type)?.[1]??'New step',entityId:questStart(p()).entity?.id??'',...defaults};
        const body=openDialog(task?'Add objective':`Add ${BANK.find(([id])=>id===type)?.[1].toLowerCase()}`);
        if(task){objectiveForm(body,null,{type},{create:true,source,position});return;}
        input(body,'Step name',draft,'name');
        if(['conversation','branch'].includes(kind)){
            input(body,'Talk to',draft,'entityId',{values:[['','Choose a quest character'],...p().entities.filter(e=>e.kind==='npc').map(e=>[e.id,e.name])]});
            body.append(button('Pick another character in the world',()=>{close();workbench.pickExistingNpc(e=>queueMicrotask(()=>make(type,source,position,{...draft,entityId:e.id})));}),button('Place a new quest character',()=>{close();workbench.placeNpc(e=>queueMicrotask(()=>make(type,source,position,{...draft,entityId:e.id})));}));
        }
        body.append(button('Add to quest',()=>{let s;change(()=>{s=addQuestStep(p(),{type:kind,source,...draft});if(position)p().workflow.layout[s.id]=position;Object.assign(ui,{selected:s.id,objective:null,settings:false,reveal:true});});close();
            if(kind!=='objectives')edit({id:s.id});
        },{class:'primary'}));body.querySelector('input')?.focus();
    }
    function objectiveForm(body,s,initial={},options={}){
        const existing=initial.id?initial:null,grant=initial.actions?.find(a=>a.type==='give');
        const questItem=id=>p().items.find(i=>i.id===id);
        const target=p().entities.find(e=>e.id===initial.entityId);
        const inventoryItem=initial.type==='item'||initial.type==='obtain'?questItem(initial.itemRef):null;
        const draft={
            type:initial.type??'',quantity:initial.quantity??(['kill','produce'].includes(initial.type)?5:1),skill:initial.skill??'SMITHING',
            asset:inventoryItem?{id:inventoryItem.baseId,name:inventoryItem.name}:target?{id:target.assetId,name:target.name}:initial.targetId!==undefined?{id:initial.targetId,name:initial.targetName||`Asset ${initial.targetId}`}:null,
            entityId:initial.entityId??'',label:initial.label??'',option:initial.option??'',
            location:initial.type==='location'&&Number.isInteger(initial.x)?{x:initial.x,y:initial.y,z:initial.z}:null,
            item:['item-npc','item-object'].includes(initial.type)?{id:initial.itemId,name:questItem(initial.itemRef)?.name||initial.itemName||`Item ${initial.itemId}`}:null,
            itemRef:initial.itemRef??'',consume:initial.consume??initial.type==='item-npc',onTalk:initial.onTalk??initial.type==='item-npc',event:initial.event??'',radius:initial.radius??2,afterObjectiveIds:[...(initial.afterObjectiveIds??[])],
            dialogueId:initial.dialogueId??'',cutsceneId:initial.cutsceneId??'',
            reward:grant?{id:grant.itemId,ref:grant.itemRef,name:questItem(grant.itemRef)?.name||`Item ${grant.itemId}`}:null,
            rewardAmount:grant?.amount??1,journal:s?.journal??''
        };
        const form=el('div',{class:'quest-objective-form'});
        const title=options.title??(existing?'Edit objective':'Add objective');
        const resume=()=>{openDialog(title).append(form);draw();};
        const assetKind=()=>['kill','talk','item-npc'].includes(draft.type)?'npc':['object','item-object'].includes(draft.type)?'loc':'item';
        function selectTarget(asset,entity=null){
            draft.asset=asset;
            if(assetKind()==='item'){draft.entityId='';draft.itemRef=entity?.id??'';draft.targetDefinition=entity&&!questItem(entity.id)?entity:null;}
            else draft.entityId=entity?.id??'';
            draft.option=draft.type==='object'?(entity?.interactions[0]?.option??''):draft.type==='item'?(entity?.inventoryOption??''):draft.type==='talk'?'Talk-to':'';
            resume();
        }
        function pickTarget(){
            const kind=assetKind(),entityKind=kind==='loc'?'object':kind;
            const rows=kind==='item'?(draft.type==='produce'?[]:p().items):p().entities.filter(e=>e.kind===entityKind);
            const shortcuts=rows.map(row=>button(row.name,()=>selectTarget({id:row.assetId??row.baseId,name:row.name},row)));
            if(draft.type==='item')shortcuts.push(button('Create quest item',()=>createItem(item=>selectTarget({id:item.baseId,name:item.name},item))));
            if(kind!=='item')shortcuts.push(button(kind==='npc'?'Place a new NPC':'Place a new object',()=>{
                workbench.placeObjectiveTarget(entityKind,e=>selectTarget({id:e.assetId,name:e.name},e),resume);
            }));
            return ctx.pickAsset(kind,selectTarget,{commit:false,onCancel:resume,shortcuts});
        }
        function pickItem(onItem,shortcuts=[]){
            return ctx.pickAsset('item',asset=>{onItem(asset);resume();},{
                commit:false,onCancel:resume,
                shortcuts:[...p().items.map(item=>button(item.name,()=>{onItem({id:item.baseId,name:item.name,ref:item.id});resume();})),...shortcuts]
            });
        }
        function createItem(onCreate){
            const editItem=item=>{
                const body=openDialog('New quest item',{onCancel:resume});
                input(body,'Item name',item,'name');
                body.append(button(`Appearance: ${item.appearance}`,()=>ctx.pickAsset('item',asset=>{item.baseId=asset.id;item.appearance=asset.name;editItem(item);},{commit:false,onCancel:()=>editItem(item)})));
                input(body,'Examine text',item,'examine',{multiline:true,maxLength:300});
                input(body,'Inventory option',item,'inventoryOption',{maxLength:40,placeholder:'Optional, e.g. Read'});
                body.append(button('Use quest item',()=>{
                    if(!item.name.trim())throw new Error('Enter an item name.');
                    const {appearance,...definition}=item;definition.name=definition.name.trim();
                    onCreate(definition);
                },{class:'primary'}));
            };
            return ctx.pickAsset('item',asset=>editItem({...newQuestItem(asset),variant:true,examine:'',appearance:asset.name}),{commit:false,onCancel:resume});
        }
        function interactionOption(){
            const entity=p().entities.find(e=>e.id===draft.entityId),item=draft.type==='item'?draft.targetDefinition??questItem(draft.itemRef):null;
            const values=names=>[['','Any interaction'],...[...new Set([draft.option,...names].filter(Boolean))].map(name=>[name,name])];
            const names=item?.variant?[item.inventoryOption,item.canEquip?'Wield':'','Drop']:entity?.interactions.map(i=>i.option)??[];
            const select=input(form,'Interaction option',draft,'option',{values:values(names)});
            if(!item?.variant&&entity?.source!=='private'){
                select.disabled=true;
                const kind=assetKind();
                workbench.source(kind,draft.asset.id).then(asset=>{
                    if(!select.isConnected)return;
                    const choices=kind==='item'?asset.fields.inventoryActions:asset.fields.actions;
                    select.replaceChildren(...values(choices??[]).map(([value,text])=>el('option',{value,text})));
                    select.value=draft.option;
                }).catch(()=>{}).finally(()=>select.disabled=false);
            }
        }
        function draw(){
            const expanded=new Set([...form.querySelectorAll('details[open]')].map(details=>details.dataset.section));
            form.replaceChildren();
            const type=input(form,'What should the player do?',draft,'type',{values:[['','Choose an objective type…'],...TASK_TYPES]});
            type.options[0].disabled=true;
            type.onchange=()=>{
                const hadType=Boolean(draft.type);
                draft.type=type.value;draft.asset=null;draft.entityId='';draft.option='';draft.itemRef='';draft.item=null;draft.targetDefinition=null;
                draft.onTalk=draft.type==='item-npc';draft.consume=draft.onTalk;
                if(!hadType&&['kill','produce'].includes(draft.type))draft.quantity=5;
                draw();
                form.querySelector('label:nth-child(2) :is(input,select), .quest-choose-objective, button')?.focus();
            };
            if(!draft.type){type.focus();return;}
            const details=(key,label,className='quest-objective-options')=>el('details',{class:className,'data-section':key,open:expanded.has(key)},el('summary',{text:label}));
            if(draft.type==='produce')input(form,'Skill',draft,'skill',{values:SKILLS.filter(id=>['SMITHING','COOKING','CRAFTING','FLETCHING','HERBLORE','RUNECRAFTING'].includes(id)).map(id=>[id,id.charAt(0)+id.slice(1).toLowerCase()])});
            if(!['location','event'].includes(draft.type)){
                const kind={npc:'an NPC',loc:'an object',item:'an item'}[assetKind()];
                form.append(button(draft.asset?`${draft.asset.name} · Change target`:`Choose ${kind}`,pickTarget,{class:'quest-choose-objective'}));
            }
            if(['object','item','talk'].includes(draft.type)&&draft.asset)interactionOption();
            if(draft.type==='event')input(form,'Plugin event name',draft,'event',{placeholder:'my-quest:lever'});
            if(['item-npc','item-object'].includes(draft.type)){
                form.append(button(draft.item?`${draft.item.name} · Change item`:'Choose the item to use',()=>pickItem(item=>{draft.item=item;draft.itemRef=item.ref??'';})));
                if(draft.type==='item-npc'){
                    const delivery={value:draft.onTalk?'talk':'use'};
                    const mode=input(form,'How to deliver',delivery,'value',{values:[['talk','Talk to the NPC'],['use','Use the item on the NPC']]});
                    mode.onchange=()=>draft.onTalk=mode.value==='talk';
                }
            }
            if(['item','item-npc','item-object'].includes(draft.type)){
                const consume=el('input',{type:'checkbox',checked:draft.consume});consume.onchange=()=>draft.consume=consume.checked;
                form.append(el('label',{class:'quest-objective-consume'},consume,'Take the items from the player'));
            }
            if(['kill','obtain','produce','item-npc','item-object','item'].includes(draft.type))input(form,'Quantity',draft,'quantity',{type:'number',min:1,max:1000000});
            if(draft.type==='location')form.append(button(draft.location?`Tile ${draft.location.x}, ${draft.location.y} · Change`:'Mark the place in the world',()=>{
                const at={...(draft.location??p().start)};close();
                workbench.pickLocation(at,{apply:()=>{draft.location=at;resume();},returnTo:'flow',commit:false,cancel:resume});
            }));
            if(draft.type==='location'&&draft.location)input(form,'Arrival radius (tiles)',draft,'radius',{type:'number',min:0,max:64});
            input(form,'Objective name',draft,'label',{maxLength:300,placeholder:'Use the suggested name'});
            const journal=details('journal','Journal instructions','quest-objective-journal');
            input(journal,'Quest journal for this step',draft,'journal',{multiline:true,maxLength:4000,placeholder:'What should the player know while this step is active?'});
            form.append(journal);
            if(draft.type==='produce')form.append(el('p',{class:'quest-caption',text:'Only items made with the selected skill count.'}));
            if(s?.objectives.some(o=>o.id!==existing?.id)){
                const prerequisites=details('prerequisites',`Available after${draft.afterObjectiveIds.length?` (${draft.afterObjectiveIds.length})`:''}`);
                const after=el('fieldset',{class:'quest-objective-after','aria-label':'Earlier objectives'},el('p',{class:'quest-caption',text:'Choose which objectives must finish first.'}));
                for(const o of s.objectives.filter(o=>o.id!==existing?.id)){
                    const check=el('input',{type:'checkbox',checked:draft.afterObjectiveIds.includes(o.id)});
                    check.onchange=()=>{draft.afterObjectiveIds=check.checked?[...draft.afterObjectiveIds,o.id]:draft.afterObjectiveIds.filter(id=>id!==o.id);};
                    after.append(el('label',{},check,o.label));
                }
                prerequisites.append(after);
                form.append(prerequisites);
            }
            const effects=[draft.dialogueId,draft.reward,draft.cutsceneId].filter(Boolean).length;
            const completion=details('completion',`On completion${effects?` (${effects})`:''}`);
            if(['talk','object','item','item-npc','item-object'].includes(draft.type))input(completion,'Conversation on completion',draft,'dialogueId',{values:[['','No conversation'],...p().dialogues.map(d=>[d.id,d.name])]});
            const reward=el('div',{class:'quest-objective-reward'});
            reward.append(button(draft.reward?`Give ${draft.reward.name} · Change item`:'Give item on completion',()=>pickItem(item=>draft.reward=item,[button('Create quest item',()=>createItem(definition=>{draft.reward={id:definition.baseId,name:definition.name,ref:definition.id,definition};resume();}))])));
            if(draft.reward){
                input(reward,'Amount to give',draft,'rewardAmount',{type:'number',min:1,max:2147483647});
                reward.append(button('Remove item grant',()=>{draft.reward=null;draw();}));
            }
            completion.append(reward);
            const scene=input(completion,'Cutscene on completion',draft,'cutsceneId',{values:[['','No cutscene'],...p().cutscenes.map(c=>[c.id,c.name])]});
            const openScene=button(draft.cutsceneId?'Save and edit cutscene':'Save and add cutscene',()=>saveObjective(true));
            scene.oninput=()=>{draft.cutsceneId=scene.value;openScene.textContent=draft.cutsceneId?'Save and edit cutscene':'Save and add cutscene';};
            scene.onchange=scene.oninput;
            completion.append(openScene);
            form.append(completion);
            if(existing){
                const remove=details('remove','Remove objective');
                remove.append(el('p',{class:'quest-caption',text:'This removes the objective and its connections. You can undo this change.'}),button('Remove objective',()=>{
                    change(()=>{
                        s.objectives.splice(s.objectives.indexOf(existing),1);
                        for(const other of s.objectives)other.afterObjectiveIds=(other.afterObjectiveIds??[]).filter(id=>id!==existing.id);
                        ui.objective=null;
                    });
                    close();
                },{class:'danger'}));
                form.append(remove);
            }
            form.append(el('div',{class:'quest-objective-submit'},button(existing?'Save objective':'Add objective',()=>saveObjective(),{class:'primary'})));
        }
        function saveObjective(openScene=false){
            if(!Number.isInteger(draft.quantity)||draft.quantity<1||draft.quantity>1000000)throw new Error('Choose a whole quantity of at least one.');
            if(draft.type==='location'&&!draft.location)throw new Error('Mark a place on the map first.');
            if(['item-npc','item-object'].includes(draft.type)&&!draft.item)throw new Error('Choose the item to use.');
            if(draft.type==='event'&&!/^[a-z][a-z0-9-]*:[a-z][a-z0-9:-]*$/.test(draft.event))throw new Error('Enter a namespaced event, such as my-quest:lever.');
            if(draft.type==='location'&&(!Number.isInteger(draft.radius)||draft.radius<0||draft.radius>64))throw new Error('Choose a radius of 0 to 64 tiles.');
            if(!['location','event'].includes(draft.type)&&!draft.asset)throw new Error('Choose the target by name first.');
            if(draft.reward&&(!Number.isInteger(draft.rewardAmount)||draft.rewardAmount<1||draft.rewardAmount>2147483647))throw new Error('Enter a valid amount for the item grant.');
            const newItems=[draft.targetDefinition,draft.reward?.definition].filter(Boolean);
            if(p().items.length+newItems.length>100)throw new Error('This quest can have up to 100 quest items.');
            if(openScene&&!draft.cutsceneId&&p().cutscenes.length>=100)throw new Error('This quest already has 100 cutscenes.');
            if(existing){
                const preview=structuredClone(p()),group=preview.stages.find(row=>row.id===s.id);
                group.objectives.find(row=>row.id===existing.id).afterObjectiveIds=[];
                for(const id of draft.afterObjectiveIds)connectQuestObjectives(preview,s.id,id,existing.id);
            }
            let sceneId=draft.cutsceneId;
            change(()=>{
                const step=options.create?addQuestStep(p(),{type:'objectives',source:options.source??{stageId:'@detached'}}):s;
                if(options.position)p().workflow.layout[step.id]=options.position;
                step.journal=draft.journal;
                const advance=step.autoAdvance,index=existing?step.objectives.indexOf(existing):-1;
                if(existing)step.objectives.splice(index,1);
                const row=addQuestObjective(p(),step.id,draft);
                if(existing){
                    step.autoAdvance=advance;
                    row.id=existing.id;
                    row.actions=existing.actions.slice();
                    row.conditions=existing.conditions;
                    row.areaId=existing.areaId;
                    if(existing.type===row.type){
                        if(row.type==='produce'&&row.skill===existing.skill)row.productionKind=existing.productionKind;
                    }
                    step.objectives.splice(index,0,step.objectives.pop());
                }
                if(row.type==='location')row.radius=draft.radius;
                if(row.type==='object'){
                    if(!draft.label.trim()&&draft.option)row.label=`${draft.option} ${row.targetName}`;
                }
                row.label=draft.label.trim()||row.label;
                row.dialogueId=draft.dialogueId;
                row.cutsceneId=draft.cutsceneId;
                if(grant)row.actions.splice(row.actions.indexOf(grant),1);
                p().items.push(...newItems);
                if(draft.reward){
                    row.actions.splice(grant?existing.actions.indexOf(grant):row.actions.length,0,{
                        ...(grant??newAction('give')),itemId:draft.reward.id,itemRef:draft.reward.ref??'',amount:draft.rewardAmount
                    });
                }
                if(options.create){step.name=row.label.slice(0,100);ui.reveal=true;}
                Object.assign(ui,{selected:step.id,objective:row.id,settings:false});
                if(openScene&&!sceneId){
                    const scene=newCutscene(authoringId('scene'));
                    scene.name=`After ${row.label}`.slice(0,100);
                    scene.location=objectiveSceneLocation(p(),row);
                    p().cutscenes.push(scene);
                    row.cutsceneId=sceneId=scene.id;
                }
            });
            close();
            if(openScene){state.flowReturn=`stage:${options.create?ui.selected:s.id}`;navigate('cutscenes',sceneId);}
        }
        body.append(form);draw();
    }
    function objectiveDialog(stageId,initial={}){
        const s=stage(stageId);if(!s)return;
        select(stageId,initial.id??null);
        const title=initial.id?'Edit objective':initial.afterObjectiveIds?.length?'Add a follow-up objective':'Add objective';
        objectiveForm(openDialog(title),s,initial,{title});
    }
    function chooseConnection(source){
        const body=openDialog('What happens next?');
        const menu=el('select',{'aria-label':'New quest component'},el('option',{value:'',text:'Choose a step type…'}),...BANK.filter(([id])=>id!=='complete').map(([id,label])=>el('option',{value:id,text:label})));
        const add=button('Add step',()=>{close();make(menu.value,source);},{disabled:true});
        menu.onchange=()=>add.disabled=!menu.value;
        body.append(el('div',{class:'quest-next-choice'},el('label',{},'New step',menu),add));
        const candidates=p().stages.filter(s=>s.id!==source.stageId);
        if(candidates.length){
            const target=el('select',{'aria-label':'Connect to existing step'},el('option',{value:'',text:'Choose a step…'}),...candidates.map(s=>el('option',{value:s.id,text:s.name})));
            const connectStep=button('Connect step',()=>{change(()=>connectQuestSteps(p(),source,target.value));close();},{disabled:true});
            target.onchange=()=>connectStep.disabled=!target.value;
            body.append(el('div',{class:'quest-next-choice'},el('label',{},'Existing step',target),connectStep));
        }
        body.append(button('Finish quest and give rewards',()=>{change(()=>connectQuestSteps(p(),source,'complete'));close();}));
    }
    function connectTasks(source,groupId,toId){try{change(()=>{if(source.stageId!==groupId)throw new Error('Connect tasks in the same objective group.');connectQuestObjectives(p(),groupId,source.id,toId);});ui.connectingTask=null;status('Objective order connected. Other branches remain active.');}catch(error){status(error.message,true);}}
    function renderTasks(card,s){
        const map=el('div',{class:'story-tasks-map','data-objective-drop':s.id}),svg=document.createElementNS(svgNS,'svg');svg.setAttribute('class','story-task-connections');svg.setAttribute('aria-hidden','true');map.append(svg);
        const depth=new Map(),visiting=new Set();function level(o){if(depth.has(o.id))return depth.get(o.id);if(visiting.has(o.id))return 0;visiting.add(o.id);const value=Math.max(0,...(o.afterObjectiveIds??[]).map(id=>{const previous=s.objectives.find(row=>row.id===id);return previous?level(previous)+1:0;}));visiting.delete(o.id);depth.set(o.id,value);return value;}s.objectives.forEach(level);
        const levels=new Map();for(const o of s.objectives){const d=depth.get(o.id);if(!levels.has(d))levels.set(d,[]);levels.get(d).push(o);}
        const columns=Math.min(3,Math.max(1,...[...levels.values()].map(rows=>rows.length))),offsets=new Map();let row=1;for(const [d,rows] of [...levels].sort((a,b)=>a[0]-b[0])){offsets.set(d,row);row+=Math.ceil(rows.length/columns);}
        if(columns>1)card.style.width=`${columns*220+44}px`;map.style.gridTemplateColumns=`repeat(${columns},minmax(0,1fr))`;
        for(const [d,rows] of levels)rows.forEach((o,index)=>{const task=el('div',{class:'story-task-card','data-task-card':o.id,style:`grid-column:${index%columns+1};grid-row:${offsets.get(d)+Math.floor(index/columns)}`}),entry=button('',()=>{if(ui.connectingTask)connectTasks(ui.connectingTask,s.id,o.id);else select(s.id,o.id);},{class:'story-port story-task-input','data-task-input':o.id,'data-task-group':s.id,'aria-label':`Connect into objective: ${o.label}`}),output=button('',()=>{ui.connectingTask={stageId:s.id,id:o.id};ui.connecting=null;status('Choose another objective input dot. It will become available after this task.');},{class:'story-port story-task-output','data-task-output':o.id,'aria-label':`Connect after objective: ${o.label}`});
            output.onpointerdown=e=>{e.preventDefault();e.stopPropagation();if(e.button!==0)return;output.setPointerCapture(e.pointerId);ui.connectingTask={stageId:s.id,id:o.id};ui.connecting=null;drag={kind:'taskwire',source:ui.connectingTask,start:{x:e.clientX,y:e.clientY}};};
            task.append(entry,button(o.label,()=>select(s.id,o.id),{class:'story-task','data-story-objective':o.id}));
            task.onclick=e=>{if(!e.target.closest('button')){e.stopPropagation();select(s.id,o.id);}};
            const scene=p().cutscenes.find(scene=>scene.id===o.cutsceneId);
            if(scene)task.append(button(`Edit cutscene: ${scene.name}`,()=>{select(s.id,o.id);state.flowReturn=`stage:${s.id}`;navigate('cutscenes',scene.id);},{class:'story-task-cutscene',title:'Plays when this objective is complete'}));
            task.append(el('div',{class:'story-task-actions'},
                button('Edit objective',()=>objectiveDialog(s.id,o),{'aria-label':`Edit objective: ${o.label}`}),
                button('Add follow-up',()=>objectiveDialog(s.id,{afterObjectiveIds:[o.id]}))
            ),output);map.append(task);});
        if(s.objectives.length)card.append(map);
        card.append(el('div',{class:'story-group-actions'},
            button('Add objective',()=>objectiveDialog(s.id),{class:'story-add-task primary'}),
            button('Edit group',()=>showSettings(s.id))
        ));
    }
    function drawTaskConnections(){
        if(!surface)return;for(const map of surface.querySelectorAll('.story-tasks-map')){const s=stage(map.dataset.objectiveDrop),svg=map.querySelector('svg');svg.replaceChildren();const r=map.getBoundingClientRect(),point=(id,dir)=>{const node=map.querySelector(`[data-task-${dir}="${CSS.escape(id)}"]`);if(!node)return null;const at=node.getBoundingClientRect();return {x:(at.left+at.width/2-r.left)/ui.zoom,y:(at.top+at.height/2-r.top)/ui.zoom};},draw=(a,b)=>{if(!a||!b)return;const path=document.createElementNS(svgNS,'path');path.setAttribute('d',`M ${a.x} ${a.y} C ${a.x} ${a.y+18}, ${b.x} ${b.y-18}, ${b.x} ${b.y}`);path.setAttribute('class','story-task-wire');svg.append(path);};
            const width=r.width/ui.zoom,height=r.height/ui.zoom;for(const o of s?.objectives??[]){if(!o.afterObjectiveIds?.length)draw({x:width/2,y:0},point(o.id,'input'));for(const previous of o.afterObjectiveIds??[])draw(point(previous,'output'),point(o.id,'input'));if(!s.objectives.some(other=>other.afterObjectiveIds?.includes(o.id)))draw(point(o.id,'output'),{x:width/2,y:height});}
        }
    }
    function sourceKey(source){return source.choiceId?`${source.stageId}:${source.choiceId}`:source.stageId;}
    function buildGraph(){
        const start=questStart(p()),nodes=[{id:'@start',kind:'start',title:'Quest start',subtitle:start.entity?`Speak to ${start.entity.name}`:'Choose who starts the quest',outputs:[{stageId:'@start',label:'Accept',target:p().entryStage}]}],edges=[];
        for(const s of p().stages)nodes.push({id:s.id,kind:s.story?.kind??'step',title:s.name,stage:s,outputs:stepOutputs(p(),s)});
        nodes.push({id:'complete',kind:'complete',title:'Quest complete',subtitle:`${p().rewards.points} quest point${p().rewards.points===1?'':'s'} and configured rewards`,outputs:[]});
        for(const n of nodes)for(const output of n.outputs)if(output.target)edges.push({from:n.id,to:output.target,source:output,key:sourceKey(output)});
        return {nodes,edges,start};
    }
    function applyTransform(){if(surface)surface.style.transform=`translate(${ui.pan.x}px,${ui.pan.y}px) scale(${ui.zoom})`;const value=document.getElementById('quest-canvas-zoom');if(value)value.textContent=`${Math.round(ui.zoom*100)}%`;}
    function focusSelected(){const node=surface?.querySelector(`[data-story-node="${CSS.escape(ui.selected)}"]`),at=ui.positions.get(ui.selected),r=viewport.getBoundingClientRect();if(node&&at){ui.pan={x:r.width/2-(at.x+node.offsetWidth/2)*ui.zoom,y:Math.max(25,r.height/2-node.offsetHeight*ui.zoom/2)-at.y*ui.zoom};applyTransform();drawConnections();}}
    function findStep(){
        const body=openDialog('Find a quest step');
        const input=el('input',{type:'search',placeholder:'Step or objective name','aria-label':'Find a quest step'});
        const results=el('div',{class:'quest-step-results'});
        function draw(){
            const query=input.value.trim().toLowerCase();
            results.replaceChildren();
            for(const point of graph.nodes){
                const matchingTask=point.stage?.objectives.find(o=>query&&o.label.toLowerCase().includes(query));
                if(!point.title.toLowerCase().includes(query)&&!matchingTask)continue;
                const jump=button(matchingTask?`${point.title} / ${matchingTask.label}`:point.title,()=>{
                    close();
                    select(point.id,matchingTask?.id??null);
                    ui.zoom=Math.max(.8,ui.zoom);
                    focusSelected();
                    surface.querySelector(`[data-story-node="${CSS.escape(point.id)}"]`)?.focus({preventScroll:true});
                });
                results.append(jump);
            }
            if(!results.children.length)results.append(el('p',{class:'quest-caption',text:'No steps match that name.'}));
        }
        input.oninput=draw;
        input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();results.querySelector('button')?.click();}};
        body.append(input,results);
        draw();
        input.focus();
    }
    function pointAt(event){const r=viewport.getBoundingClientRect();return {x:(event.clientX-r.left-ui.pan.x)/ui.zoom,y:(event.clientY-r.top-ui.pan.y)/ui.zoom};}
    function autoLayout(){
        const children=new Map(graph.nodes.map(n=>[n.id,[]])),indegree=new Map(graph.nodes.map(n=>[n.id,0]));for(const edge of graph.edges)if(children.has(edge.to)){children.get(edge.from).push(edge.to);indegree.set(edge.to,indegree.get(edge.to)+1);}
        const depth=new Map([['@start',0]]),queue=['@start'],visited=new Set();while(queue.length){const id=queue.shift();if(visited.has(id))continue;visited.add(id);for(const next of children.get(id)??[])if(!visited.has(next)){depth.set(next,Math.max(depth.get(next)??0,(depth.get(id)??0)+1));queue.push(next);}}
        let orphan=1;for(const n of graph.nodes)if(!depth.has(n.id))depth.set(n.id,n.id==='complete'?Math.max(1,...depth.values())+1:orphan++);
        const levels=new Map();for(const n of graph.nodes){const level=depth.get(n.id);if(!levels.has(level))levels.set(level,[]);levels.get(level).push(n);}
        const positions=new Map();const rowWidth=rows=>rows.reduce((sum,n)=>sum+(surface.querySelector(`[data-story-node="${CSS.escape(n.id)}"]`)?.offsetWidth??286)+70,0)-70,maxWidth=Math.max(...[...levels.values()].map(rowWidth));let y=30;for(const [level,rows] of [...levels].sort((a,b)=>a[0]-b[0])){let x=55+(maxWidth-rowWidth(rows))/2,maxHeight=0;for(const n of rows){const height=surface.querySelector(`[data-story-node="${CSS.escape(n.id)}"]`)?.offsetHeight??180;positions.set(n.id,{x,y});x+=(surface.querySelector(`[data-story-node="${CSS.escape(n.id)}"]`)?.offsetWidth??286)+70;maxHeight=Math.max(maxHeight,height);}y+=maxHeight+60;}
        for(const n of graph.nodes){const saved=p().workflow?.layout?.[n.id];if(saved)positions.set(n.id,{...saved});}ui.positions=positions;
    }
    function drawConnections(){
        drawTaskConnections();
        if(!surface||!links)return;links.replaceChildren();const defs=document.createElementNS(svgNS,'defs'),marker=document.createElementNS(svgNS,'marker');marker.setAttribute('id','quest-arrow');marker.setAttribute('viewBox','0 0 10 10');marker.setAttribute('refX','9');marker.setAttribute('refY','5');marker.setAttribute('markerWidth','7');marker.setAttribute('markerHeight','7');marker.setAttribute('orient','auto');const arrow=document.createElementNS(svgNS,'path');arrow.setAttribute('d','M 0 0 L 10 5 L 0 10 z');arrow.setAttribute('fill','#caa95e');marker.append(arrow);defs.append(marker);links.append(defs);
        for(const edge of graph.edges){const source=surface.querySelector(`[data-story-output="${CSS.escape(edge.key)}"]`),target=surface.querySelector(`[data-story-input="${CSS.escape(edge.to)}"]`);if(!source||!target)continue;const a=source.getBoundingClientRect(),b=target.getBoundingClientRect(),r=surface.getBoundingClientRect(),x1=(a.left+a.width/2-r.left)/ui.zoom,y1=(a.top+a.height/2-r.top)/ui.zoom,x2=(b.left+b.width/2-r.left)/ui.zoom,y2=(b.top+b.height/2-r.top)/ui.zoom,bend=Math.max(55,Math.abs(y2-y1)*.45),path=document.createElementNS(svgNS,'path');path.setAttribute('d',`M ${x1} ${y1} C ${x1} ${y1+bend}, ${x2} ${y2-bend}, ${x2} ${y2}`);path.setAttribute('class',y2<y1?'story-wire story-wire-loop':'story-wire');path.setAttribute('marker-end','url(#quest-arrow)');path.setAttribute('data-story-wire',edge.key);const title=document.createElementNS(svgNS,'title');title.textContent=`${stage(edge.from)?.name??'Quest start'}: ${edge.source.label}`;path.append(title);links.append(path);}
    }
    function arrange({fit=false}={}){autoLayout();let width=700,height=500;for(const n of graph.nodes){const pos=ui.positions.get(n.id),node=surface.querySelector(`[data-story-node="${CSS.escape(n.id)}"]`);Object.assign(node.style,{left:`${pos.x}px`,top:`${pos.y}px`});width=Math.max(width,pos.x+node.offsetWidth+55);height=Math.max(height,pos.y+node.offsetHeight+80);}surface.style.width=`${width}px`;surface.style.height=`${height}px`;links.setAttribute('width',width);links.setAttribute('height',height);if(fit){const bounds=viewport.getBoundingClientRect();ui.zoom=Math.max(.01,Math.min(1,(bounds.width-40)/width,(bounds.height-40)/height));ui.pan={x:(bounds.width-width*ui.zoom)/2,y:(bounds.height-height*ui.zoom)/2};}applyTransform();requestAnimationFrame(drawConnections);}
    function savePosition(id,position){change(()=>{initializeQuestWorkflow(p());p().workflow.layout[id]={x:Math.max(0,Math.round(position.x)),y:Math.max(0,Math.round(position.y))};});}
    function connect(source,target){try{change(()=>connectQuestSteps(p(),source,target));status('Steps connected.');}catch(error){status(error.message,true);}}
    function render(parent){
        if(ui.projectId!==p().id){Object.assign(ui,{projectId:p().id,selected:'@start',objective:null,settings:false,fit:false,pan:{x:0,y:0},zoom:1});ctx.renderReference();}
        let reveal=!!ui.reveal;if(state.flowReturn){reveal=true;const id=state.flowReturn.replace(/^stage:/,'');if(id!==ui.selected&&(id==='@start'||id==='complete'||stage(id)))Object.assign(ui,{selected:id,objective:null,settings:false});state.flowReturn=null;ctx.renderReference();}
        if(ui.objective&&!stage(ui.selected)?.objectives.some(o=>o.id===ui.objective))ui.objective=null;
        graph=buildGraph();
        const toolbar=el('div',{class:'story-toolbar'},el('h1',{text:'Quest flow'}),button('Fit quest',()=>{reveal=false;arrange({fit:true});}),button('Find step',findStep),button('−',()=>{ui.zoom=Math.max(.12,ui.zoom-.1);applyTransform();drawConnections();},{'aria-label':'Zoom out quest'}),button('+',()=>{ui.zoom=Math.min(1.5,ui.zoom+.1);applyTransform();drawConnections();},{'aria-label':'Zoom in quest'}),button('100%',()=>{ui.zoom=1;focusSelected();},{id:'quest-canvas-zoom','aria-label':'Focus selected component at full size'}),button('Auto arrange',()=>change(()=>{initializeQuestWorkflow(p());p().workflow.layout={};ui.fit=true;})),button('Test quest',()=>navigate('test'),{class:'primary'}),button('Inspector',()=>{document.body.classList.toggle('quest-inspector-hidden');requestAnimationFrame(drawConnections);},{'aria-label':'Show or hide node inspector'}));parent.append(toolbar);
        viewport=el('div',{class:'story-viewport',tabIndex:0,'aria-label':'Quest node canvas. Drag empty space to pan. Drag a node by its title. Connect an output dot to an input dot.'});surface=el('div',{class:'story-surface'});links=document.createElementNS(svgNS,'svg');links.setAttribute('class','story-connections');links.setAttribute('aria-hidden','true');surface.append(links);viewport.append(surface);parent.append(viewport);
        for(const point of graph.nodes){const card=el('article',{class:`story-node story-${point.kind}${ui.selected===point.id?' selected':''}`,'data-story-node':point.id,tabIndex:0,'aria-label':point.title});
            const head=el('header',{class:'story-node-header'},el('span',{class:'story-node-kind',text:point.kind==='objectives'?'All objectives':point.kind==='branch'?'Player choice':point.kind==='empty'?'Next step':point.kind.charAt(0).toUpperCase()+point.kind.slice(1)}),button(point.title,()=>select(point.id),{class:'story-node-title'}));card.append(head);
            head.onpointerdown=e=>{
                if(e.button!==0)return;
                const title=e.target.closest('button');
                if(!title){e.preventDefault();select(point.id);}
                (title??head).setPointerCapture(e.pointerId);
                drag={kind:'node',id:point.id,start:{x:e.clientX,y:e.clientY},position:{...(ui.positions.get(point.id)??{x:55,y:55})}};
            };
            if(point.id!=='@start'){const port=button('',()=>{if(ui.connecting){connect(ui.connecting,point.id);ui.connecting=null;}else select(point.id);},{class:'story-port story-input','data-story-input':point.id,'aria-label':`Connect into ${point.title}`});card.append(port);}
            if(point.id==='@start'){
                card.append(el('p',{text:point.subtitle}));
                if(p().requirements.length)card.append(el('p',{class:'story-requirements',text:p().requirements.filter(r=>r.when!=='progress').map(describeRequirement).join(', ')}));
                if(graph.start.dialogue)card.append(button('Write opening dialogue',()=>openDialogue(graph.start.dialogue.id)));
                card.append(graph.start.entity?button('Edit start',()=>showSettings('@start')):button('Choose quest giver',()=>chooseGiver(),{class:'primary'}));
            }
            else if(point.id==='complete')card.append(el('p',{text:point.subtitle}),button('Edit rewards',()=>editRewards()));
            else if(point.kind==='empty')card.append(el('p',{text:'Choose what the player does after accepting the quest.'}),newMenu({stageId:'@start'},'Add first step…'));
            else if(point.stage){
                const s=point.stage,dialogue=p().dialogues.find(d=>d.id===s.story?.dialogueId);
                if(dialogue)card.append(el('p',{class:'story-excerpt',text:dialogue.nodes[0]?.text||'No dialogue yet'}));
                if(point.kind==='objectives'){
                    card.dataset.objectiveDrop=s.id;
                    renderTasks(card,s);
                }else{
                    const scene=p().cutscenes.find(c=>c.id===s.story?.cutsceneId);
                    if(scene)card.append(el('p',{text:`${scene.actors.length} actors · ${scene.cues.length} cues`}));
                    card.append(button(editLabel(point.kind),()=>edit(point)));
                    for(const o of s.objectives)card.append(
                        button(o.label,()=>select(s.id,o.id),{class:'story-task','data-story-objective':o.id}),
                        button('Edit objective',()=>editStageObjective(s,o),{'aria-label':`Edit objective: ${o.label}`})
                    );
                }
            }
            const outputs=el('div',{class:'story-outputs'});for(const output of point.outputs){const key=sourceKey(output),row=el('div',{class:'story-output-row'},el('span',{text:output.label})),port=button('',()=>{ui.connecting=output;ui.connectingTask=null;status('Choose the input dot of the next step. Escape cancels.');},{class:'story-port story-output','data-story-output':key,'aria-label':`Connect from ${point.title}: ${output.label}`});port.onpointerdown=e=>{e.preventDefault();e.stopPropagation();if(e.button!==0)return;port.setPointerCapture(e.pointerId);ui.connecting=output;ui.connectingTask=null;drag={kind:'wire',source:output,start:{x:e.clientX,y:e.clientY}};};row.append(port,button(output.target?'Change next…':'Add next…',()=>chooseConnection(output),{class:'story-next-button'}));outputs.append(row);}card.append(outputs);card.onclick=e=>{if(!e.target.closest('button,select'))select(point.id);};card.onkeydown=e=>{if(e.target===card&&(e.key==='Enter'||e.key===' ')){e.preventDefault();select(point.id);}};surface.append(card);}
        markSelection();
        viewport.ondragover=e=>{if(e.dataTransfer.types.includes('application/x-quest-node')){e.preventDefault();e.dataTransfer.dropEffect='copy';viewport.classList.add('story-drag-over');}};viewport.ondragleave=e=>{if(!viewport.contains(e.relatedTarget))viewport.classList.remove('story-drag-over');};viewport.ondrop=e=>{const type=e.dataTransfer.getData('application/x-quest-node');if(!BANK.some(([id])=>id===type))return;e.preventDefault();viewport.classList.remove('story-drag-over');const group=e.target.closest('[data-objective-drop]');if(group&&TASK_TYPES.some(([id])=>id===type))objectiveDialog(group.dataset.objectiveDrop,{type});else make(type,{stageId:'@detached'},pointAt(e));};
        viewport.onpointerdown=e=>{if(e.button!==0||e.target.closest('.story-node'))return;e.preventDefault();viewport.setPointerCapture(e.pointerId);drag={kind:'pan',start:{x:e.clientX,y:e.clientY},pan:{...ui.pan}};};
        const move=e=>{if(!drag)return;if(drag.kind==='pan'){ui.pan={x:drag.pan.x+e.clientX-drag.start.x,y:drag.pan.y+e.clientY-drag.start.y};applyTransform();}else if(drag.kind==='node'){const pos={x:Math.max(0,drag.position.x+(e.clientX-drag.start.x)/ui.zoom),y:Math.max(0,drag.position.y+(e.clientY-drag.start.y)/ui.zoom)},node=surface.querySelector(`[data-story-node="${CSS.escape(drag.id)}"]`);node.style.left=pos.x+'px';node.style.top=pos.y+'px';ui.positions.set(drag.id,pos);drawConnections();}else if(drag.kind==='wire'||drag.kind==='taskwire'){const at=pointAt(e);wire??=document.createElementNS(svgNS,'path');wire.setAttribute('class','story-wire story-wire-draft');const a=surface.querySelector(drag.kind==='taskwire'?`[data-task-output="${CSS.escape(drag.source.id)}"]`:`[data-story-output="${CSS.escape(sourceKey(drag.source))}"]`).getBoundingClientRect(),r=surface.getBoundingClientRect(),x=(a.x+a.width/2-r.x)/ui.zoom,y=(a.y+a.height/2-r.y)/ui.zoom;wire.setAttribute('d',`M ${x} ${y} C ${x} ${y+50}, ${at.x} ${at.y-50}, ${at.x} ${at.y}`);links.append(wire);}};
        const up=e=>{if(!drag)return;const current=drag;drag=null;wire?.remove();wire=null;if(current.kind==='node'){const pos=ui.positions.get(current.id);if(Math.hypot(e.clientX-current.start.x,e.clientY-current.start.y)>3)savePosition(current.id,pos);}if(current.kind==='taskwire'){const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-task-input]');if(target)connectTasks(current.source,target.dataset.taskGroup,target.dataset.taskInput);else if(Math.hypot(e.clientX-current.start.x,e.clientY-current.start.y)>5)ui.connectingTask=null;}if(current.kind==='wire'){const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-story-input]');if(target){connect(current.source,target.dataset.storyInput);ui.connecting=null;}else if(Math.hypot(e.clientX-current.start.x,e.clientY-current.start.y)>5){ui.connecting=null;status('Drop the connection on an input dot, or use Add next.');}}};
        viewport.onwheel=e=>{e.preventDefault();const at=pointAt(e),bounds=viewport.getBoundingClientRect();ui.zoom=Math.max(.12,Math.min(1.5,ui.zoom*Math.exp(-e.deltaY*.0015)));ui.pan={x:e.clientX-bounds.left-at.x*ui.zoom,y:e.clientY-bounds.top-at.y*ui.zoom};applyTransform();drawConnections();};
        viewport.onpointermove=move;viewport.onpointerup=up;viewport.onpointercancel=()=>{drag=null;ui.connecting=null;ui.connectingTask=null;wire?.remove();wire=null;};for(const head of surface.querySelectorAll('.story-node-header')){head.onpointermove=move;head.onpointerup=up;}viewport.onkeydown=e=>{if(e.key==='Escape'){drag=null;ui.connecting=null;ui.connectingTask=null;wire?.remove();wire=null;status('Connection cancelled.');}else if(e.target===viewport&&e.key.toLowerCase()==='f'){reveal=false;arrange({fit:true});}};
        resizeObserver?.disconnect();resizeObserver=new ResizeObserver(()=>requestAnimationFrame(drawConnections));resizeObserver.observe(viewport);const renderedViewport=viewport;requestAnimationFrame(()=>{if(viewport!==renderedViewport||!renderedViewport.isConnected)return;arrange({fit:ui.fit});if(reveal&&!ui.fit){const node=surface.querySelector(`[data-story-node="${CSS.escape(ui.selected)}"]`),at=ui.positions.get(ui.selected),r=viewport.getBoundingClientRect();if(node&&at){ui.pan={x:r.width/2-(at.x+node.offsetWidth/2)*ui.zoom,y:Math.max(25,r.height/2-node.offsetHeight*ui.zoom/2)-at.y*ui.zoom};applyTransform();drawConnections();}}ui.fit=false;ui.reveal=false;});
    }
    function newMenu(source,label='Add next…'){const select=el('select',{'aria-label':label},el('option',{value:'',text:label}),...BANK.map(([id,text])=>el('option',{value:id,text})));select.onchange=()=>{if(select.value)make(select.value,source);};return select;}
    function editLabel(kind){return ({cutscene:'Edit cutscene',conversation:'Edit conversation',branch:'Edit choices',message:'Edit narration'})[kind]??'Edit step';}
    function editStageObjective(s,o){select(s.id,o.id);state.flowReturn=`stage:${s.id}`;navigate('stages',s.id,{kind:'objective',id:o.id});}
    function editRewards(){state.flowReturn='complete';navigate('overview',null,{kind:'settings',id:'rewards'});}
    function renderBank(parent){
        parent.replaceChildren(el('h2',{text:'Add a step'}),el('p',{class:'quest-caption',text:'Click to add. Drag to position.'}));const search=el('input',{type:'search',placeholder:'Find a node…','aria-label':'Find a quest node',value:ui.query}),list=el('div',{class:'story-node-bank'});parent.append(search,list);const draw=()=>{ui.query=search.value;list.replaceChildren();for(const [type,name,description] of BANK.filter(row=>row.join(' ').toLowerCase().includes(ui.query.toLowerCase()))){const node=button('',()=>{if(TASK_TYPES.some(([id])=>id===type)&&stage(ui.selected)?.story?.kind==='objectives')objectiveDialog(ui.selected,{type});else make(type,ui.selected&&stage(ui.selected)?{stageId:ui.selected}:{stageId:'@detached'});},{class:`story-bank-node bank-${type}`,draggable:true,'data-node-type':type,'aria-label':`Add ${name}`,title:description});node.append(el('strong',{text:name}),el('small',{text:description}));node.ondragstart=e=>{e.dataTransfer.setData('application/x-quest-node',type);e.dataTransfer.effectAllowed='copy';};list.append(node);}};search.oninput=draw;draw();parent.append(button('World placements',()=>navigate('world')),button('Quest settings & rewards',()=>navigate('overview')));
    }
    function renderInspector(parent){
        parent.replaceChildren();const selected=ui.selected==='@start'?null:stage(ui.selected),start=questStart(p());
        if(ui.selected==='@start'){
            parent.append(el('h2',{text:'Quest start'}));
            if(start.entity){
                parent.append(el('p',{class:'quest-caption',text:`Speak to ${start.entity.name}`}),button('Show quest giver on map',()=>workbench.showOnMap(start.entity,start.entity.id)));
                if(ui.settings)ctx.renderStartSettings(parent);
                else parent.append(button('Edit start',()=>showSettings('@start')));
            }
            parent.append(button(start.entity?'Change quest giver':'Choose quest giver',()=>chooseGiver()));
            if(start.dialogue)parent.append(button('Write opening dialogue',()=>openDialogue(start.dialogue.id)));
            return;
        }
        if(ui.selected==='complete'){parent.append(el('h2',{text:'Quest complete'}),button('Edit rewards',editRewards));return;}
        if(!selected){parent.append(el('h2',{text:'Select a step'}));return;}
        const kind=selected.story?.kind??'step';
        const objective=selected.objectives.find(o=>o.id===ui.objective);
        if(objective){
            parent.append(el('h2',{text:objective.label}),el('p',{class:'quest-caption',text:selected.name}),
                button('Edit objective',()=>kind==='objectives'?objectiveDialog(selected.id,objective):editStageObjective(selected,objective)));
            const at=objective.type==='location'?objective:p().entities.find(e=>e.id===objective.entityId);
            if(at)parent.append(button('Show objective on map',()=>{state.flowReturn=`stage:${selected.id}`;workbench.showOnMap(at,objective.entityId||null);}));
            parent.append(button('Select objective group',()=>select(selected.id)));
            return;
        }
        parent.append(el('h2',{text:selected.name}));
        if(kind==='objectives'){
            if(ui.settings){
                ctx.field(parent,'Group name',selected,'name',{maxLength:100});
                ctx.field(parent,'Quest journal entry',selected,'journal',{multiline:true});
            }else parent.append(button('Edit group',()=>showSettings(selected.id)));
            parent.append(button('Add objective',()=>objectiveDialog(selected.id)));
        }else{
            parent.append(button(editLabel(kind),()=>edit({id:selected.id})));
            if(selected.story)parent.append(button('Advanced step settings',()=>{state.flowReturn=`stage:${selected.id}`;navigate('stages',selected.id);}));
        }
        const scene=p().cutscenes.find(c=>c.id===selected.story?.cutsceneId),conversation=p().dialogues.find(d=>d.id===selected.story?.dialogueId),at=scene?.location??p().entities.find(e=>e.id===conversation?.nodes.find(n=>n.entityId)?.entityId);if(at)parent.append(button('Show component in world',()=>{state.flowReturn=`stage:${selected.id}`;workbench.showOnMap(at);}));
        const connections=el('details',{class:'quest-objective-options'},el('summary',{text:'Connections'}));
        for(const output of stepOutputs(p(),selected)){
            const target=output.target==='complete'?'Quest complete':stage(output.target)?.name;
            connections.append(el('p',{class:'quest-caption',text:target?`${output.label} → ${target}`:output.label}),button(target?'Change next step':'Add next step',()=>chooseConnection(output)));
        }
        if(stepOutputs(p(),selected).some(output=>output.target))connections.append(button('Disconnect next steps',()=>change(()=>{for(const output of stepOutputs(p(),selected))connectQuestSteps(p(),output,'');})));
        parent.append(connections);
        if(selected.story?.kind!=='empty')parent.append(button('Duplicate component',()=>change(()=>{const copy=duplicateQuestStep(p(),selected.id);const at=ui.positions.get(selected.id);if(at)p().workflow.layout[copy.id]={x:at.x+340,y:at.y};Object.assign(ui,{selected:copy.id,settings:false,reveal:true});})));
        parent.append(button('Remove component',()=>{const body=openDialog(`Remove ${selected.name}?`);body.append(el('p',{text:'Incoming connections continue to the next step where possible. You can undo this change.'}),button('Remove component',()=>{change(()=>{removeQuestStep(p(),selected.id);Object.assign(ui,{selected:'@start',settings:false,reveal:true});});close();},{class:'danger'}));},{class:'danger'}));
    }
    return {render,renderBank,renderInspector,chooseGiver,make,objectiveDialog,ui};
}
