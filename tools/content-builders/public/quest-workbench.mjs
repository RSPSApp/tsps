import {cameraRigVisual,relocateScene} from '/shared/quest-camera.mjs';
import {cueDuration,cameraPose,frameCamera} from '/shared/quest-timeline.mjs';
import {Viewport,thumbnail} from '/viewport.mjs';
import {newEntity,newQuestItem,newFlag,newEvent,newAction,newCondition,emptyConditions,authoringId,TRIGGERS,ACTIONS,CONDITIONS,referencesTo} from '/shared/quest-authoring.mjs';
import {newDialogue,newCue,checkQuest,isQuestDraftIssue} from '/shared/quest.mjs';
import {questStart,setQuestGiver} from '/shared/quest-builder.mjs';
export function createQuestWorkbench(ctx){
    const {el,button,field,check,section,change,api,state,status,openDialog,selectRef}=ctx;
    const modes=[['world','World'],['events','Events'],['flags','Flags'],['areas','Areas'],['items','Quest items'],['journal','Journal & rewards']];
    const ui={at:{x:3222,y:3218,z:0},selected:null,placement:null,areaCorners:[],routeTiles:[],previewActors:null,previewTick:0,search:'',test:null,scene:null},sources=new Map();
    let controller,testPoll,autosaveTimer,startingTest=false;
    const name=(kind,id,otherwise='Choose…')=>state.project[kind]?.find(v=>v.id===id)?.name??otherwise;
    const assetKind=e=>e.kind==='npc'?'npc':'loc';
    const p=()=>state.project;
    function ref(parent,label,obj,key,kind,extra=[]){field(parent,label,obj,key,{values:[['','Choose…'],...extra,...p()[kind].map(v=>[v.id,v.name??v.text?.slice(0,50)??v.id])],after:id=>{if(kind==='flags'&&Object.hasOwn(obj,'value'))obj.value=p().flags.find(f=>f.id===id)?.default??true;}});}
    function remove(parent,kind,row){parent.append(button(`Delete ${row.name??'entry'}`,()=>{const uses=referencesTo(p(),row.id),body=openDialog('Delete this entry?');body.append(el('p',{text:uses.length?`${uses.length} references need your attention before this can be deleted.`:'This entry has no references.'}));if(uses.length){uses.forEach(use=>body.append(button(`${use.section}: ${use.name}`,()=>{document.getElementById('quest-dialog').close();ctx.navigate(use.section,use.id);})));return;}body.append(button('Delete entry',()=>{document.getElementById('quest-dialog').close();change(()=>{p()[kind].splice(p()[kind].indexOf(row),1);state.selected=null;});},{class:'danger'}));},{class:'danger'}));}
    const source=async(kind,id)=>{const key=`${kind}:${id}`;if(!sources.has(key)){while(sources.size>=80)sources.delete(sources.keys().next().value);sources.set(key,api(`quest-asset?kind=${kind}&id=${id}`).catch(error=>{sources.delete(key);throw error;}));}return sources.get(key);};
    function asset(parent,label,object,key,kind='item',nameKey){ctx.assetField(parent,label,object,key,kind,nameKey);}
    function heading(parent,title,text){parent.append(el('h1',{text:title}),el('p',{class:'quest-intro',text}));}
    function buttonsForRows(rows,kind){return rows.map(row=>button('',()=>{ui.selected=row.id;ctx.navigate(kind,row.id);},{class:state.selected===row.id?'selected':'','aria-label':row.name}));}
    function outline(parent){const key=state.section,rows=key==='world'?p().entities:p()[key];if(!Array.isArray(rows))return false;parent.replaceChildren();if(key==='world')parent.append(el('p',{class:'quest-caption',text:'Quest entities'}));rows.forEach(row=>{const b=button(row.name??row.text?.slice(0,45)??'Journal entry',()=>{if(key==='world'&&!ui.placement&&!ui.existingPicker)showOnMap(row,row.id);else {state.selected=row.id;ui.selected=row.id;ctx.render();}},{class:state.selected===row.id?'selected':''});b.append(el('small',{text:key==='world'?`${row.kind==='npc'?'NPC':'Object'} · ${row.x}, ${row.y}${row.z?(` on floor ${row.z}`):''}`:key==='events'?`${TRIGGERS.find(([t])=>t===row.trigger.type)?.[1]??row.trigger.type}`:key==='flags'?({boolean:'Yes / No',number:'Number',choice:'Choice'}[row.type]):''}));parent.append(b);});if(!rows.length)parent.append(el('p',{class:'quest-caption',text:`No ${key==='world'?'quest entities':key} yet.`}));return true;}
    function closeDialog(){document.getElementById('quest-dialog').close();}
    function choosePlacement(kind,options={}){
        const identity={name:options.copy?.name??'',asset:options.copy?{id:options.copy.assetId,name:options.copy.name}:null};let mode;
        function details(){
            const onCancel=mode?closeDialog:options.onCancel;
            const body=openDialog(kind==='npc'?'New quest character':'New quest object',{onCancel});body.append(el('p',{class:'quest-intro',text:'Choose a name and an appearance. Next, preview the position and facing in the world before confirming.'}));
            const nameInput=el('input',{'aria-label':kind==='npc'?'Character name':'Object name',maxLength:100,value:identity.name,placeholder:kind==='npc'?'e.g. Mara the smith':'e.g. The sealed chest'}),next=button(mode?.candidate?'Review position':'Choose position',()=>{if(!identity.name.trim()||!identity.asset)throw new Error('Enter a name and choose an appearance first.');
                const entity=mode?.draft??(options.copy?structuredClone(options.copy):newEntity(kind,identity.asset,ui.at));entity.name=identity.name.trim();entity.assetId=identity.asset.id;
                mode??={kind,returnTo:options.returnTo??state.section,selected:state.selected,onPlaced:options.onPlaced,afterPlacement:options.afterPlacement,options:{cancel:options.onCancel},candidate:null};Object.assign(mode,{draft:entity,asset:identity.asset,details});ui.placement=mode;ui.existingPicker=null;state.selected=null;closeDialog();ctx.navigate('world');status('Click a tile to preview the position. Drag the map to orbit. Confirm when ready.');
            },{class:'primary',disabled:!identity.name.trim()||!identity.asset});
            nameInput.oninput=()=>{identity.name=nameInput.value;next.disabled=!identity.name.trim()||!identity.asset;};nameInput.onchange=nameInput.oninput;body.append(el('label',{},kind==='npc'?'Character name':'Object name',nameInput));
            const appearance=el('div',{class:'quest-character-appearance'});appearance.append(button(identity.asset?`${identity.asset.name} · Change appearance`:'Choose appearance',()=>ctx.pickAsset(kind==='npc'?'npc':'loc',chosen=>{identity.asset=chosen;details();},{commit:false,onCancel:details})));body.append(appearance);
            if(identity.asset){const canvas=el('canvas',{width:280,height:230,'aria-label':'Character appearance preview'}),note=el('p',{class:'quest-caption',text:'Loading appearance…'});appearance.append(canvas,note);source(kind==='npc'?'npc':'loc',identity.asset.id).then(data=>{if(!canvas.isConnected)return;const view=thumbnail(canvas,data.mesh);view.yaw=.4;view.draw(0);note.textContent='Appearance only. The name above belongs to your quest character.';}).catch(error=>{if(note.isConnected)note.textContent=error.message;});}
            body.append(el('div',{class:'quest-dialog-actions'},button(mode?'Back to placement':'Cancel',()=>{if(onCancel)onCancel();else closeDialog();}),next));nameInput.focus();
        }details();
    }
    function reviewExistingNpc(existing,picker){
        ui.existingPicker=null;let entity=existing.assetId!==undefined?existing:p().entities.find(e=>e.source==='existing'&&e.assetId===existing.id&&e.x===existing.x&&e.y===existing.y&&e.z===existing.z);entity=entity?structuredClone(entity):newEntity('npc',{id:existing.id,name:existing.name},existing);entity.source='existing';ui.placement={existing:true,draft:entity,candidate:{x:entity.x,y:entity.y,z:entity.z},previewReady:true,onPlaced:picker,returnTo:'flow'};ctx.render();
    }
    function selectedEntity(){return p().entities.find(e=>e.id===(state.selected??ui.selected));}
    function primaryInteraction(entity){
        const option=entity.kind==='npc'?'Talk-to':'Search';
        const existing=entity.interactions.find(row=>row.option.toLowerCase()===option.toLowerCase());
        if(existing)return existing;
        if(entity.interactions.length>=5)throw new Error(`Remove an interaction before adding ${option}.`);
        const row={option,dialogueId:'',eventId:''};
        entity.interactions.push(row);
        return row;
    }
    function writeEntityDialogue(entity){
        let selected;
        change(()=>{
            const project=p(),giver=questStart(project);
            if(entity.kind==='npc'&&!giver.entity){
                const dialogue=setQuestGiver(project,entity.id);
                dialogue.nodes[0].text='Hello, adventurer. Could you help me?';
                selected=dialogue.id;
                return;
            }
            const interaction=primaryInteraction(entity);
            const existing=project.dialogues.find(row=>row.id===interaction.dialogueId);
            if(existing){selected=existing.id;return;}
            const dialogue=newDialogue(authoringId('dialogue')),line=dialogue.nodes[0];
            dialogue.name=`${entity.name.slice(0,78)}: first conversation`;
            if(entity.kind==='npc'){line.entityId=entity.id;line.npcId=entity.assetId;line.text='Hello, adventurer.';}
            else {line.speaker='narrator';line.text=`You inspect ${entity.name}.`;}
            project.dialogues.push(dialogue);
            interaction.dialogueId=dialogue.id;
            selected=dialogue.id;
        });
        ctx.navigate('dialogues',selected);
    }
    function pickLocation(object,options={}){
        ui.placement={object,options,returnTo:options.returnTo??state.section,selected:state.selected,candidate:null,draft:options.actor?{...structuredClone(object),kind:'npc',assetId:object.npcId,rotation:object.rotation??0}:object.kind?structuredClone(object):null};ui.existingPicker=null;ui.at={x:object.x??p().start.x,y:object.y??p().start.y,z:object.z??p().start.z};ctx.navigate('world');status('Click a tile to preview the destination. Drag to orbit. Confirm when ready.');loadWorld();
    }
    function previewEntities(){
        const rows=ui.scene?ui.previewActors??ui.scene.actors:p().entities,mode=ui.placement;if(!mode?.draft||!mode.candidate)return rows;
        return [...rows.filter(e=>e.id!==mode.draft.id),{...mode.draft,...mode.candidate,preview:true}];
    }
    function placementFeedback(){
        const mode=ui.placement;if(!mode)return;const ready=!!mode.candidate&&(!mode.draft||mode.previewReady===true);
        for(const b of document.querySelectorAll('[data-confirm-placement]'))b.disabled=!ready;
        const feedback=document.getElementById('quest-placement-feedback');if(feedback)feedback.textContent=mode.previewError||(!mode.candidate?'Choose a tile in the world.':mode.draft&&!mode.previewReady?'Loading appearance…':mode.warning||'Preview ready. Adjust the position or facing, then confirm.');
    }
    function confirmPlacement(){
        const mode=ui.placement;if(!mode?.candidate||mode.draft&&!mode.previewReady)throw new Error('Choose a position and wait for its preview before confirming.');
        const at={...mode.candidate};
        if(mode.options?.relocate)change(()=>{mode.options.relocate(at);ui.placement=null;});
        else ui.placement=null;
        if(mode.existing){change(()=>{let entity=p().entities.find(e=>e.id===mode.draft.id||e.source==='existing'&&e.assetId===mode.draft.assetId&&e.x===at.x&&e.y===at.y&&e.z===at.z);if(!entity){entity={...mode.draft,...at};p().entities.push(entity);}state.selected=entity.id;ui.selected=entity.id;mode.onPlaced?.(entity);});}
        else if(mode.kind){change(()=>{const entity={...mode.draft,...at,placementWarning:mode.warning??''};p().entities.push(entity);state.selected=entity.id;ui.selected=entity.id;mode.onPlaced?.(entity);});}
        else if(!mode.options?.relocate){const update=()=>{Object.assign(mode.object,at);if(mode.draft)mode.object.rotation=mode.draft.rotation;if(mode.object.kind)mode.object.placementWarning=mode.warning??'';};if(mode.options.commit===false)update();else change(update);}
        if(mode.returnTo&&mode.returnTo!=='world')ctx.navigate(mode.returnTo,mode.selected);else ctx.render();mode.options?.apply?.(at);mode.afterPlacement?.(p().entities.find(e=>e.id===mode.draft.id));status(`${mode.draft?.name??'Quest location'} confirmed.`);
    }
    function renderPlacement(parent,{compact=false}={}){
        const mode=ui.placement;if(!mode||mode.area||mode.route)return false;
        const box=el('div',{class:compact?'quest-placement-banner':'quest-placement-review'});parent.append(box);
        if(compact){box.append(el('strong',{text:mode.draft?`Position ${mode.draft.name}`:'Choose the destination'}),el('span',{id:'quest-placement-feedback',role:'status'}));if(mode.draft&&!mode.existing)box.append(button('Turn left',()=>rotateDraft(-1)),button('Turn right',()=>rotateDraft(1)));box.append(button('Cancel placement',cancelPlacement),button('Confirm placement',confirmPlacement,{class:'primary','data-confirm-placement':'',disabled:true}));}
        else {box.append(el('h2',{text:mode.draft?.name??'Location preview'}),el('p',{class:'quest-caption',text:'This is a preview. The quest changes only when you confirm.'}));if(mode.details)box.append(button('Edit name or appearance',mode.details));if(mode.candidate)box.append(el('p',{class:'quest-position-readout',text:`Tile ${mode.candidate.x}, ${mode.candidate.y} · ${['Ground floor','First floor','Second floor','Third floor'][mode.candidate.z]}`}));
            if(mode.draft&&!mode.existing){const facing=el('select',{'aria-label':'Preview facing'},...['South','West','North','East'].map((name,i)=>el('option',{value:i,text:name,selected:i===mode.draft.rotation})));facing.onchange=()=>{mode.draft.rotation=Number(facing.value);drawWorld();ctx.renderReference();};box.append(el('label',{},'Facing',facing));}
            if(mode.candidate&&!mode.existing){const nudge=el('div',{class:'quest-position-nudge','aria-label':'Move preview one tile'});for(const [label,x,y]of [['North',0,1],['West',-1,0],['East',1,0],['South',0,-1]])nudge.append(button(label,()=>chooseTile({...mode.candidate,x:mode.candidate.x+x,y:mode.candidate.y+y})));box.append(el('p',{class:'quest-caption',text:'Move one tile'}),nudge);}
            if(mode.existing)box.append(button('Choose a different character',()=>{ui.existingPicker=mode.onPlaced;ui.placement=null;ctx.render();}),el('p',{class:'quest-caption',text:'This NPC stays in the existing world. Confirm to attach it to this quest.'}));else box.append(el('p',{class:'quest-caption',text:'Click another tile to reposition. Drag to orbit, Shift-drag to pan, scroll to zoom.'}));
            if(mode.returnTo==='flow')box.append(el('p',{class:'quest-caption',text:'Confirming returns to the quest overview.'}));
        }placementFeedback();return true;
    }
    function rotateDraft(delta){const mode=ui.placement;if(!mode?.draft||mode.existing)return;mode.draft.rotation=(mode.draft.rotation+delta+4)%4;drawWorld();ctx.renderReference();}
    function chooseTile(at){
        if(controller?.loading){status('Wait for this part of the world to finish loading.',true);return;}
        const mode=ui.placement,ground=controller?.scene?.tiles.find(t=>t.x===at.x&&t.y===at.y&&t.z===at.z);if(!mode||!ground){status('Choose a visible ground tile on this floor.',true);return;}
        mode.candidate={...at};mode.warning=ground.water?'This tile is water. Choose dry ground for a character or player destination.':ground.blocked?'This tile has collision. Review access or choose a different tile.':'';mode.previewReady=!mode.draft;mode.previewError='';drawWorld();ctx.renderReference();placementFeedback();
    }
    function tileAt(hit){if(!controller?.scene||!hit?.point)return null;const s=controller.scene;return {x:s.x+Math.floor((hit.point[0]+64)/128),y:s.y+Math.floor((hit.point[2]+64)/128),z:s.plane};}
    function place(hit){const at=tileAt(hit);if(!at)return;const ground=controller.scene.tiles.find(t=>t.x===at.x&&t.y===at.y&&t.z===at.z);if(!ground){status('Choose a visible ground tile on this plane.',true);return;}const mode=ui.placement;if(!mode)return;
        if(mode.route){if(ui.routeTiles.length>=40){status('A walking route supports up to 40 stops.',true);return;}ui.routeTiles.push(at);status(`${ui.routeTiles.length} route stops selected.`);drawWorld();ctx.render();return;}
        if(mode.area){if(ui.areaCorners.length>=64){status('A quest area supports up to 64 corners.',true);return;}ui.areaCorners.push(at);status(`${ui.areaCorners.length} corners selected. Finish the area when it encloses the quest space.`);drawWorld();ctx.render();return;}
        chooseTile(at);
    }
    function initializeWorld(){if(controller)return controller;const root=el('div',{class:'quest-world-stage'}),canvas=el('canvas',{id:'quest-world-canvas',tabIndex:0,'aria-label':'Quest world. Click an entity to select it. Drag to orbit, Shift-drag to pan and scroll to zoom.'}),labels=el('div',{class:'quest-world-labels'});root.append(canvas,labels);
        const view=new Viewport(canvas,{clipNear:()=>state.section==='cutscenes'&&ui.shotView,editing:hit=>state.section==='cutscenes'&&!ui.shotView&&(String(hit?.partId).startsWith('entity-')||String(hit?.partId).startsWith('scene-camera'))?'move':null,startEdit:hit=>beginSceneDrag(hit),edit:(hit,movement)=>moveSceneDrag(movement),endEdit:()=>finishSceneDrag(),reviewPlacement:true,placing:()=>!!ui.placement&&!ui.placement.existing,place,select:hit=>{if(!hit)return;const item=view.items.find(v=>v.id===hit.partId);if(state.section==='cutscenes'&&ui.scene){if(String(hit.partId).startsWith('scene-camera')){ui.directorOptions?.onSelectCue?.(ui.cameraCue);}else if(item?.entityId){ui.sceneActor=item.entityId;ui.sceneControl=`entity-${item.entityId}`;ui.directorOptions?.onSelectActor?.(item.entityId);}return;}if(ui.existingPicker||ui.placement?.existing){const existing=item?.entityId?p().entities.find(e=>e.id===item.entityId):item?.meta;if(existing?.kind==='npc')reviewExistingNpc(existing,ui.existingPicker??ui.placement.onPlaced);return;}if(item?.entityId){state.selected=item.entityId;ui.selected=item.entityId;ctx.render();}else if(['object','npc'].includes(item?.meta?.kind)){controller.selectedExisting=item.meta;state.selected=null;ctx.render();}},hover:hit=>{const at=tileAt(hit);if(at){const target=document.getElementById('quest-world-hover');if(target)target.textContent=`Tile ${at.x}, ${at.y} · plane ${at.z}`;}}});view.toolPick=(raw,point)=>{if(state.section==='cutscenes'&&!ui.shotView&&ui.cameraCue&&controller?.scene){const a=ui.cameraCue;for(const [partId,x,y,height] of [['scene-camera',a.x,a.y,a.height],['scene-camera-target',a.lookX,a.lookY,a.lookHeight]]){const [px,ground,pz]=entityPosition({x,y,z:a.z}),[sx,sy]=view.project([px,ground-height,pz]);if(Math.hypot(point[0]-sx,point[1]-sy)<20)return {partId,point:[px,ground-height,pz]};}}return raw;};view.gizmo=false;view.grid=false;view.outline=false;view.pitch=-.6;view.yaw=.45;view.distance=2400;view.target=[0,-70,0];
        const draw=view.draw.bind(view);view.draw=time=>{draw(time);drawGuides(view);const alive=new Set();for(const e of previewEntities()){if(!controller?.scene||e.z!==controller.scene.plane||e.preview&&!ui.placement?.previewReady)continue;const position=entityPosition(e),[x,y]=view.project([position[0],position[1]-200,position[2]]);if(x<0||y<0||x>view.width||y>view.height)continue;alive.add(e.id);let label=labels.querySelector(`[data-world-label="${CSS.escape(e.id)}"]`);if(!label){label=button('',()=>{if(ui.placement)return;if(state.section==='cutscenes'){ui.sceneActor=e.id;ui.sceneControl=`entity-${e.id}`;ui.directorOptions?.onSelectActor?.(e.id);return;}state.selected=e.id;ui.selected=e.id;ctx.render();},{'data-world-label':e.id});labels.append(label);sceneLabelDrag(label,e.id);}label.textContent=e.preview?`${e.name} · Preview`:e.name;label.className=e.preview?'quest-preview-label':e.id===state.selected?'selected':'';label.style.left=x+'px';label.style.top=y+'px';}for(const label of [...labels.children])if(!alive.has(label.dataset.worldLabel))label.remove();};
        for(const type of ['pointerdown','wheel'])canvas.addEventListener(type,event=>{if(state.section==='cutscenes'&&ui.shotView){event.preventDefault();event.stopImmediatePropagation();}},{capture:true,passive:false});
        controller={root,canvas,labels,view,scene:null,selectedExisting:null,terrain:[],nativeNpcs:[],drawPending:false,drawing:false,request:null,loading:false};return controller;
    }
    const heightMaps=new WeakMap();
    function terrainHeight(e,scene){
        if(!heightMaps.has(scene))heightMaps.set(scene,new Map(scene.tiles.map(t=>[`${t.x}:${t.y}:${t.z}`,t.height])));
        const heights=heightMaps.get(scene),x=Math.floor(e.x),y=Math.floor(e.y),fx=e.x-x,fy=e.y-y;
        const at=(dx,dy)=>heights.get(`${x+dx}:${y+dy}:${e.z}`),h=at(0,0)??0;
        return h*(1-fx)*(1-fy)+(at(1,0)??h)*fx*(1-fy)+(at(0,1)??h)*(1-fx)*fy+(at(1,1)??h)*fx*fy;
    }
    function entityPosition(e,scene=controller.scene){
        return [(e.x-scene.x)*128,terrainHeight(e,scene),(e.y-scene.y)*128];
    }
    function cameraGroundPose(shot,scene){
        return {...shot,height:shot.height-terrainHeight(shot,scene),lookHeight:shot.lookHeight-terrainHeight({x:shot.lookX,y:shot.lookY,z:shot.z},scene)};
    }
    function positionedMesh(mesh,e,scene){
        const [x,y,z]=entityPosition(e,scene),angle=(e.rotation??0)*Math.PI/2,co=Math.cos(angle),si=Math.sin(angle);
        return {...mesh,vertices:mesh.vertices.map(([vx,vy,vz])=>[vx*co-vz*si+x,vy+y,vx*si+vz*co+z])};
    }
    function actorFrame(clip,tick){
        let time=Math.max(0,tick*600),frame;
        for(const next of clip.frames){frame=next;if(time<next.duration)break;time-=next.duration;}
        if(!frame)return clip.mesh;
        const mesh=clip.mesh;
        return {...mesh,vertices:frame.vertices,alpha:frame.alpha??mesh.alpha,...(frame.colours?{faces:mesh.faces.map((f,i)=>[...f.slice(0,3),frame.colours[i]])}:{})};
    }
    async function paintWorld(c){
        const scene=c.scene,project=p(),section=state.section,activeScene=ui.scene,placement=ui.placement,candidate=placement?.candidate;
        const tick=ui.previewTick,drag=ui.sceneDrag,shot=activeScene&&!ui.shotView&&ui.cameraCue&&section==='cutscenes'?sceneCameraPose():null;
        const entities=previewEntities().map(a=>{
            const row=activeScene?{...a,kind:'npc',assetId:a.npcId??a.assetId}:{...a};
            if(drag?.id===row.id)Object.assign(row,drag.at);
            return row;
        });
        const visible=entities.filter(e=>e.z===scene.plane&&Math.abs(e.x-scene.x)<=scene.radius+1&&Math.abs(e.y-scene.y)<=scene.radius+1);
        let ready=false,previewError='';
        const actors=await Promise.all(visible.map(async e=>{
            try{
                const base=()=>e.id==='player'?playerSource():source(assetKind(e),e.assetId);
                const preview=activeScene&&(e.equipment?.length||e.previewAction||e.previewCue);
                const data=await (preview?sceneActorPreview(e).catch(base):base());
                const clip=e.previewCue?data.clip:null;
                const mesh=clip?actorFrame(clip,tick-e.previewCue.tick):data.mesh;
                if(e.preview)ready=true;
                return {id:`entity-${e.id}`,entityId:e.id,mesh:positionedMesh(mesh,e,scene)};
            }catch(error){if(e.preview)previewError=`Could not load this appearance: ${error.message}`;return null;}
        }));
        if(c.scene!==scene||p()!==project||state.section!==section||activeScene!==ui.scene||placement!==ui.placement||candidate!==placement?.candidate)return;
        const native=c.nativeNpcs.filter(({meta:e})=>!entities.some(q=>q.source==='existing'&&q.assetId===e.id&&q.x===e.x&&q.y===e.y&&q.z===e.z));
        const items=[...c.terrain,...native,...actors.filter(Boolean)];
        if(shot&&!ui.shotView)items.push({id:'scene-camera',mesh:cameraRigVisual(cameraGroundPose(shot,scene),scene,c.view.width/c.view.height).mesh});
        if(placement?.draft){placement.previewReady=ready;placement.previewError=previewError;}
        c.view.setItems(items);placementFeedback();
    }
    function drawWorld(){
        const c=controller;
        if(!c?.scene||!['world','cutscenes'].includes(state.section))return;
        c.drawPending=true;
        if(c.drawing)return;
        c.drawing=true;
        requestAnimationFrame(async()=>{
            try{c.drawPending=false;if(c.scene&&['world','cutscenes'].includes(state.section))await paintWorld(c);}
            finally{c.drawing=false;if(c.drawPending)drawWorld();}
        });
    }
    async function loadNativeNpcs(c,scene){
        const rows=await Promise.all((scene.npcs??[]).map(async e=>{
            try{
                const {mesh}=await source('npc',e.id);
                return {id:`native-npc-${e.id}-${e.x}-${e.y}`,meta:e,mesh:positionedMesh(mesh,e,scene)};
            }catch{return null;}
        }));
        if(c.scene!==scene)return;
        c.nativeNpcs=rows.filter(Boolean);drawWorld();
    }
    function worldFeedback(message){
        const note=document.getElementById('quest-world-loading');
        if(note)note.textContent=message;
    }
    function loadWorld(){
        const c=initializeWorld(),at={...ui.at},key=`${at.x}/${at.y}/${at.z}`;
        if(c.request?.key===key){worldFeedback('Loading terrain…');return c.request.promise;}
        if(c.scene?.x===at.x&&c.scene.y===at.y&&c.scene.plane===at.z){worldFeedback('');drawWorld();return Promise.resolve();}
        const request={key};c.request=request;c.loading=true;c.scene=null;c.terrain=[];c.nativeNpcs=[];
        c.view.setItems([]);c.labels.replaceChildren();worldFeedback('Loading terrain…');
        request.promise=(async()=>{
            try{
                const scene=await api(`quest-world?x=${at.x}&y=${at.y}&z=${at.z}`);
                if(c.request!==request)return;
                c.scene=scene;c.loading=false;
                c.terrain=scene.items.map(item=>({...item,reference:false}));
                c.view.setItems(c.terrain);
                const mode=ui.placement;
                if(mode?.candidate&&(mode.candidate.z!==scene.plane||Math.abs(mode.candidate.x-scene.x)>scene.radius||Math.abs(mode.candidate.y-scene.y)>scene.radius)){
                    mode.candidate=null;mode.previewReady=false;placementFeedback();
                }
                if(ui.existingPicker||mode)ctx.renderReference();
                c.applyDirector?.();drawWorld();void loadNativeNpcs(c,scene);
                worldFeedback('');
            }catch(error){
                if(c.request!==request)return;
                c.loading=false;worldFeedback(error.message);status(error.message,true);
            }finally{if(c.request===request)c.request=null;}
        })();
        return request.promise;
    }
    function renderWorld(parent){heading(parent,'Quest world','Place quest characters and objects on real OSRS tiles, then connect their conversations and events.');const toolbar=el('div',{class:'quest-world-toolbar'}),locations=el('select',{'aria-label':'Go to location'},el('option',{value:'',text:'Go to a location…'}));api('quest-locations').then(({locations:rows})=>rows.forEach((r,i)=>locations.append(el('option',{value:i,text:r.name,selected:r.x===ui.at.x&&r.y===ui.at.y&&r.z===ui.at.z})))).catch(()=>{});locations.onchange=ctx.safe(async()=>{const {locations:rows}=await api('quest-locations'),chosen=rows[Number(locations.value)];if(chosen){ui.at={x:chosen.x,y:chosen.y,z:chosen.z};await loadWorld();}});
        const findPlace=el('input',{type:'search','aria-label':'Find a place',placeholder:'Find a place…'});findPlace.oninput=()=>{for(const option of locations.options)option.hidden=!!option.value&&!option.textContent.toLowerCase().includes(findPlace.value.toLowerCase());};
        const plane=el('select',{'aria-label':'World plane'},...[0,1,2,3].map(z=>el('option',{value:z,text:['Ground floor','First floor','Second floor','Third floor'][z],selected:z===ui.at.z})));plane.onchange=()=>{ui.at.z=Number(plane.value);loadWorld();};
        toolbar.append(findPlace,locations,plane,button('Add NPC',()=>choosePlacement('npc'),{disabled:!!ui.placement}),button('Add object',()=>choosePlacement('object'),{disabled:!!ui.placement}),button('Set quest start',()=>pickLocation(p().start),{disabled:!!ui.placement}),button('Draw area',()=>{ui.areaCorners=[];ui.placement={area:true};status('Click the corners of the quest area.');ctx.render();},{disabled:!!ui.placement}));parent.append(toolbar);if(ui.existingPicker)parent.append(el('div',{class:'quest-placement-banner'},el('span',{text:'Choose an existing NPC in the world. Move to another location if needed.'}),button('Cancel choosing NPC',()=>{ui.existingPicker=null;ctx.navigate('flow');})));
        const arrows=el('div',{class:'quest-world-pan','aria-label':'Move around the world'});for(const [label,dx,dy] of [['West',-12,0],['North',0,12],['South',0,-12],['East',12,0]])arrows.append(button(label,()=>{ui.at.x=Math.max(12,Math.min(16370,ui.at.x+dx));ui.at.y=Math.max(12,Math.min(16370,ui.at.y+dy));loadWorld();}));parent.append(arrows);
        renderPlacement(parent,{compact:true});if(ui.placement&&(ui.placement.area||ui.placement.route)){const placing=el('div',{class:'quest-placement-banner'},el('span',{text:ui.placement.route?`Route: ${ui.routeTiles.length} stops`:ui.placement.area?`Area: ${ui.areaCorners.length} corners`:`Click a tile ${ui.placement.asset?`to place ${ui.placement.asset.name}`:'to choose the position'}.`}),button('Cancel',()=>{cancelPlacement();}));if(ui.placement.area||ui.placement.route)placing.append(button('Undo last point',()=>{(ui.placement.area?ui.areaCorners:ui.routeTiles).pop();ctx.render();},{disabled:!(ui.placement.area?ui.areaCorners:ui.routeTiles).length}));if(ui.placement.route)placing.append(button('Finish route',()=>{change(()=>{ui.placement.route.route=ui.routeTiles.slice();ui.routeTiles=[];ui.placement=null;});},{disabled:ui.routeTiles.length<2}));if(ui.placement.area)placing.append(button('Finish area',()=>{if(ui.areaCorners.length<3)throw new Error('Choose at least three corners.');change(()=>{const area={id:authoringId('area'),name:'New quest area',z:ui.at.z,tiles:ui.areaCorners.map(({x,y})=>({x,y})),access:emptyConditions(),deniedMessage:'You cannot enter this area yet.'};p().areas.push(area);state.selected=area.id;ui.areaCorners=[];ui.placement=null;});ctx.navigate('areas',state.selected);},{disabled:ui.areaCorners.length<3}));parent.append(placing);}
        const c=initializeWorld(),camera=el('div',{class:'quest-camera-controls','aria-label':'World camera controls'});for(const [label,action]of [['Rotate view left',()=>c.view.yaw-=.3],['Rotate view right',()=>c.view.yaw+=.3],['Zoom in',()=>c.view.distance=Math.max(300,c.view.distance*.8)],['Zoom out',()=>c.view.distance=Math.min(12000,c.view.distance*1.25)],['Reset view',()=>{Object.assign(c.view,{yaw:.45,pitch:-.6,distance:2400,target:[0,-70,0]});}]])camera.append(button(label,()=>{action();c.view.dirty=true;}));parent.append(camera);parent.append(c.root,el('div',{class:'row spread'},el('span',{id:'quest-world-loading',class:'quest-caption'}),el('span',{id:'quest-world-hover',class:'quest-id'})));loadWorld();
        parent.append(el('p',{class:'quest-caption',text:'Only quest content is edited here. Terrain and the original map remain unchanged. Drag to orbit. Shift-drag or middle-drag to pan. Scroll to zoom. A click previews a position; Confirm placement saves it.'}));
    }
    function inspector(parent){parent.replaceChildren();if(renderPlacement(parent))return;if(ui.existingPicker){parent.append(el('h2',{text:'Choose an existing character'}),el('p',{class:'quest-caption',text:'Click a character in the world or choose one below. You will review it before adding it to the quest.'}));const rows=controller?.scene?.npcs??[];for(const npc of rows)parent.append(button(`${npc.name} (${npc.x}, ${npc.y})`,()=>reviewExistingNpc(npc,ui.existingPicker),{class:'quest-existing-npc-option'}));if(!rows.length)parent.append(el('p',{text:controller?.loading?'Loading characters…':'No NPCs are loaded here. Choose another location.'}));return;}const e=selectedEntity();if(!e){const existing=controller?.selectedExisting;parent.append(el('h2',{text:existing?.name??'Choose an entity'}),el('p',{class:'quest-caption',text:'Select a quest character or object to edit its interactions. Click existing scenery to attach quest behaviour.'}));if(existing)parent.append(button(`Use this existing ${existing.kind==='npc'?'NPC':'object'}`,()=>change(()=>{const e=newEntity(existing.kind==='npc'?'npc':'object',{id:existing.id,name:existing.name},existing);e.source='existing';e.objectType=existing.type??10;e.rotation=existing.rotation??0;p().entities.push(e);state.selected=e.id;controller.selectedExisting=null;})));return;}
        parent.append(el('h2',{text:e.kind==='npc'?'Quest character':'Quest object'}));field(parent,'Name',e,'name',{maxLength:100});field(parent,'Entity visibility',e,'source',{values:[['private','Quest entity for this player'],['existing','Use an existing world entity']]});parent.append(button('Change appearance',()=>ctx.pickAsset(assetKind(e),a=>{e.assetId=a.id;},{commit:true})),button('Move on map',()=>pickLocation(e)));
        const turn=el('div',{class:'actions'});turn.append(button('Turn left',()=>change(()=>e.rotation=(e.rotation+3)%4)),button('Turn right',()=>change(()=>e.rotation=(e.rotation+1)%4)));parent.append(turn);if(e.kind==='npc'){field(parent,'Wander radius in tiles',e,'wanderRadius',{min:0,max:16});parent.append(button(e.route.length?`Redraw walking route (${e.route.length} stops)`:'Draw walking route',()=>{ui.routeTiles=[];ui.placement={route:e};ctx.render();}));if(e.route.length)parent.append(button('Clear walking route',()=>change(()=>e.route=[])));}parent.append(button('Duplicate entity',()=>{const copy=structuredClone(e);copy.source='private';copy.id=authoringId(e.kind);delete copy.definitionId;copy.name=`${e.name.slice(0,95)} copy`;choosePlacement(e.kind,{copy});}));
        const interactions=section(parent,'Interactions',button('Add interaction',()=>change(()=>e.interactions.push({option:e.kind==='npc'?'Talk-to':'Search',dialogueId:'',eventId:''})),{disabled:e.interactions.length>=5}));
        for(const i of e.interactions){const block=el('div',{class:'quest-block'});field(block,'Menu option',i,'option');ref(block,'Conversation',i,'dialogueId','dialogues');field(block,'Event',i,'eventId',{values:[['','No event'],...p().events.filter(event=>['talk','object'].includes(event.trigger.type)&&(!event.trigger.entityId||event.trigger.entityId===e.id)).map(event=>[event.id,event.name])]});block.append(button('Remove interaction',()=>change(()=>e.interactions.splice(e.interactions.indexOf(i),1))));interactions.append(block);}
        parent.append(button('Write dialogue',()=>writeEntityDialogue(e)),button('Add event for this entity',()=>{
            let selected;
            change(()=>{
                const interaction=primaryInteraction(e),event=newEvent(e.id,e.kind==='npc'?'talk':'object');
                event.name=`${e.name.slice(0,85)}: interaction`;
                event.trigger.option=interaction.option;
                event.actions.push(newAction('message'));
                p().events.push(event);
                interaction.eventId=event.id;
                selected=event.id;
            });
            ctx.navigate('events',selected);
        }));
        conditions(parent,e.visible,'Visible when');remove(parent,'entities',e);
    }
    function conditions(parent,group,label='Conditions'){
        const node=el('details',{class:'quest-conditions',open:group.conditions?.length>0},el('summary',{text:`${label}${group.conditions?.length?` (${group.conditions.length})`:': always'}`}));parent.append(node);
        if(!group.conditions){const leaf=structuredClone(group);for(const key of Object.keys(group))delete group[key];Object.assign(group,{op:'all',conditions:[leaf]});}
        field(node,'Match',group,'op',{values:[['all','All conditions'],['any','Any condition'],['not','None of these conditions']]});
        group.conditions.forEach((c,i)=>{const row=el('div',{class:'quest-condition'});if(['all','any','not'].includes(c.op))conditions(row,c,'Condition group');else{field(row,'Condition',c,'op',{values:CONDITIONS});if(c.op==='stage')ref(row,'Stage',c,'stageId','stages',[['not-started','Not started'],['complete','Complete']]);if(c.op==='flag'){ref(row,'Flag',c,'flagId','flags');const flag=p().flags.find(f=>f.id===c.flagId);if(flag?.type==='boolean')field(row,'Is',c,'value',{values:[['true','Yes'],['false','No']],after:v=>c.value=v==='true'});else if(flag?.type==='choice')field(row,'Value',c,'value',{values:flag.choices});else field(row,'Value',c,'value',{type:'number',after:v=>c.value=Number(v)});field(row,'Comparison',c,'comparison',{values:[['eq','Equals'],['ne','Does not equal'],['gte','At least'],['lte','At most']]});}if(['item','equipped'].includes(c.op)){itemReference(row,c);field(row,'Amount',c,'amount',{min:1,max:2147483647});}if(c.op==='skill'){field(row,'Skill',c,'skill',{values:ctx.skills});field(row,'Level',c,'level',{min:1,max:126});}if(c.op==='quest')catalogField(row,'Completed quest',c,'questKey','quest-catalog');if(c.op==='kills'){ref(row,'Defeated NPC',c,'entityId','entities');field(row,'Defeats needed',c,'amount',{min:1,max:1000000});}if(c.op==='location')ref(row,'Area',c,'areaId','areas');if(c.op==='chance')field(row,'Chance percent',c,'percent',{min:0,max:100});}row.append(button('Remove condition',()=>change(()=>group.conditions.splice(i,1))));node.append(row);});
        node.append(el('div',{class:'actions'},button('Add condition',()=>change(()=>group.conditions.push(newCondition()))),button('Add group',()=>change(()=>group.conditions.push(emptyConditions())))));
    }
    function itemReference(parent,obj){if(p().items.length)ref(parent,'Quest item',obj,'itemRef','items',[['','Use a cache item']]);if(!obj.itemRef)asset(parent,'Item',obj,'itemId','item');}
    function actions(parent,list,title='Actions'){
        const box=section(parent,title),addType=el('select',{'aria-label':`Add ${title.toLowerCase()} type`},...ACTIONS.map(([id,name])=>el('option',{value:id,text:name})));box.append(el('div',{class:'quest-add-action'},addType,button('Add action',()=>change(()=>list.push(newAction(addType.value))))));
        list.forEach((a,i)=>{const block=el('article',{class:'quest-action'});block.setAttribute('data-action',a.id);const h=el('header',{},el('strong',{text:`${i+1}. ${ACTIONS.find(([t])=>t===a.type)?.[1]??a.type}`}),button('↑',()=>change(()=>{list.splice(i,1);list.splice(i-1,0,a);}),{disabled:i===0,'aria-label':'Move action up'}),button('↓',()=>change(()=>{list.splice(i,1);list.splice(i+1,0,a);}),{disabled:i===list.length-1,'aria-label':'Move action down'}),button('Copy',()=>change(()=>{const copy=structuredClone(a);copy.id=authoringId('action');list.splice(i+1,0,copy);})),button('Remove',()=>change(()=>list.splice(i,1)),{class:'danger'}));block.append(h);
            if(a.type==='message')field(block,'Message',a,'text',{multiline:true});if(a.type==='stage')ref(block,'Go to stage',a,'stageId','stages');if(a.type==='dialogue')ref(block,'Conversation',a,'dialogueId','dialogues');if(a.type==='cutscene')ref(block,'Cutscene',a,'cutsceneId','cutscenes');if(['flag','increment'].includes(a.type)){ref(block,'Flag',a,'flagId','flags');const flag=p().flags.find(f=>f.id===a.flagId);if(a.type==='increment')field(block,'Change by',a,'amount');else if(flag?.type==='boolean')field(block,'Set to',a,'value',{values:[['true','Yes'],['false','No']],after:v=>a.value=v==='true'});else if(flag?.type==='choice')field(block,'Set to',a,'value',{values:flag.choices});else field(block,'Set to',a,'value',{type:'number',after:v=>a.value=Number(v)});}
            if(['give','remove'].includes(a.type)){itemReference(block,a);field(block,'Quantity',a,'amount',{min:1,max:2147483647});}if(['spawn','despawn','move','face','animation','graphic'].includes(a.type))ref(block,'Actor or entity',a,'entityId','entities',[['player','Player']]);if(['move','face','teleport'].includes(a.type))block.append(button('Choose destination on map',()=>pickLocation(a)));
            if(a.type==='animation'){asset(block,'Animation',a,'animationId','seq');block.append(button('Choose saved animation',()=>ctx.pickSavedAnimation(a,{actors:p().entities.map(e=>({id:e.id,npcId:e.assetId}))})));check(block,'Wait for the action',a,'wait');field(block,'Wait duration in ticks',a,'ticks',{min:1,max:6000});}if(a.type==='sound')asset(block,'Sound',a,'soundId','sound');if(a.type==='music')catalogField(block,'Music track',a,'musicId','quest-music');if(a.type==='graphic')asset(block,'Graphic',a,'graphicId','effect');if(['damage','heal'].includes(a.type))field(block,'Hitpoints',a,'amount',{min:1,max:1000});if(a.type==='delay')field(block,'Ticks to wait',a,'ticks',{min:1,max:6000});if(a.type==='parallel')actions(block,a.actions,'Together');if(a.type==='fade'){field(block,'Fade',a,'value',{values:[['true','To black'],['false','From black']],after:v=>a.value=v==='true'});field(block,'Duration in ticks',a,'ticks',{min:1,max:100});}if(a.type==='camera'){check(block,'Restore normal camera',a,'reset');if(!a.reset)block.append(button('Capture camera from world',()=>captureCamera(a)));}
            box.append(block);
        });
    }
    function renderEvents(parent){heading(parent,'Quest events','When something happens, check the conditions and run a list of actions.');parent.append(button('New event',()=>change(()=>{const e=newEvent();p().events.push(e);state.selected=e.id;})),button('Delivery template',()=>template('delivery')),button('Collection template',()=>template('collection')),button('Kill-count template',()=>template('kills')),button('Escort template',()=>template('escort')),button('Locked door template',()=>template('door')));const e=p().events.find(e=>e.id===state.selected)??p().events[0];if(!e){parent.append(el('p',{class:'quest-empty',text:'Add an event, or select a world entity and choose Add event.'}));return;}state.selected=e.id;field(parent,'Event name',e,'name');check(parent,'Enabled',e,'enabled');const trigger=section(parent,'When');field(trigger,'When',e.trigger,'type',{values:TRIGGERS});if(['talk','object','item-npc','item-object','kill'].includes(e.trigger.type))ref(trigger,'Entity',e.trigger,'entityId','entities');if(['item','item-npc','item-object','obtain','equip'].includes(e.trigger.type))itemReference(trigger,e.trigger);if(['area-enter','area-leave'].includes(e.trigger.type))ref(trigger,'Area',e.trigger,'areaId','areas');if(e.trigger.type==='stage')ref(trigger,'Stage',e.trigger,'stageId','stages');if(e.trigger.type==='dialogue')ref(trigger,'Conversation',e.trigger,'dialogueId','dialogues');if(e.trigger.type==='cutscene')ref(trigger,'Cutscene',e.trigger,'cutsceneId','cutscenes');if(e.trigger.type==='timer')field(trigger,'Ticks after starting',e.trigger,'ticks',{min:1,max:6000});if(['talk','object','item'].includes(e.trigger.type))field(trigger,'Menu option, blank for any',e.trigger,'option');field(trigger,'Run this event',e,'repeat',{values:[['once','Once per player'],['per-stage','Once in each stage'],['always','Whenever conditions match']]});conditions(parent,e.conditions,'If');actions(parent,e.actions,'Do');remove(parent,'events',e);}
    function template(type){change(()=>{const e=newEvent('',type==='door'?'object':type==='collection'?'obtain':type==='kills'?'kill':type==='escort'?'talk':'item-npc');if(type==='kills'){e.name='Defeat the quest enemies';e.actions.push(newAction('stage'));}else if(type==='escort'){e.name='Escort the quest character';e.actions.push(newAction('move'),newAction('dialogue'),newAction('stage'));}else e.name=type==='door'?'Open the quest door':type==='collection'?'Collect the quest item':'Deliver the quest item';if(type==='kills'){e.conditions.conditions.push(newCondition('kills'));}else if(type==='escort'){}else if(type==='door'){e.conditions.conditions.push(newCondition('stage'));e.actions.push(newAction('teleport'));}else{e.conditions.conditions.push(newCondition('item'));if(type==='delivery')e.actions.push(newAction('remove'));e.actions.push(newAction('message'),newAction('stage'));}p().events.push(e);state.selected=e.id;});}
    function renderFlags(parent){heading(parent,'Quest flags','Remember discoveries and choices without adding another stage.');const type=el('select',{'aria-label':'New flag type'},el('option',{value:'boolean',text:'Yes / No'}),el('option',{value:'number',text:'Number'}),el('option',{value:'choice',text:'Choice'}));parent.append(el('div',{class:'actions'},type,button('Add flag',()=>change(()=>{const f=newFlag(type.value);p().flags.push(f);state.selected=f.id;}))));for(const f of p().flags){const b=section(parent,f.name);field(b,'Flag name',f,'name');if(f.type==='boolean')field(b,'Default value',f,'default',{values:[['true','Yes'],['false','No']],after:v=>f.default=v==='true'});if(f.type==='number')field(b,'Default value',f,'default');if(f.type==='choice'){const proxy={choices:f.choices.join('\n')};field(b,'Named choices, one per line',proxy,'choices',{multiline:true,after:()=>{f.choices=proxy.choices.split('\n').map(v=>v.trim()).filter(Boolean);if(!f.choices.includes(f.default))f.default=f.choices[0]??'';}});field(b,'Default choice',f,'default',{values:f.choices});}const uses=referencesTo(p(),f.id);b.append(el('p',{class:'quest-caption',text:`Used by ${uses.length} entries.`}));uses.forEach(use=>b.append(button(use.name,()=>ctx.navigate(use.section,use.id))));remove(b,'flags',f);}}
    function renderAreas(parent){heading(parent,'Quest areas','Draw a quest boundary to trigger exploration, encounters or access checks.');parent.append(button('Draw a new area',()=>{ui.placement={area:true};ui.areaCorners=[];ctx.navigate('world');}));for(const a of p().areas){const box=section(parent,a.name);field(box,'Area name',a,'name');box.append(el('p',{class:'quest-caption',text:`${a.tiles.length} corners on ${['the ground floor','the first floor','the second floor','the third floor'][a.z]}.`}),button('Show on map',()=>{ui.at={...a.tiles[0],z:a.z};ctx.navigate('world');loadWorld();}));conditions(box,a.access,'May enter when');field(box,'Blocked entry message',a,'deniedMessage');box.append(button('Add an entry event',()=>{let id;change(()=>{const e=newEvent('','area-enter');e.name=`Enter ${a.name}`;e.trigger.areaId=a.id;p().events.push(e);id=e.id;});ctx.navigate('events',id);}));remove(box,'areas',a);}}
    function renderItems(parent){heading(parent,'Quest items','Borrow an existing item appearance and configure only what this quest needs.');parent.append(button('Add quest item',()=>ctx.pickAsset('item',a=>{const item=newQuestItem(a);p().items.push(item);state.selected=item.id;})));for(const item of p().items){const box=section(parent,item.name);field(box,'Quest item name',item,'name');check(box,'Create a quest-specific variant',item,'variant');if(item.variant){field(box,'Examine text',item,'examine',{maxLength:300});field(box,'Inventory option',item,'inventoryOption',{maxLength:40});check(box,'Stackable',item,'stackable');check(box,'Tradeable',item,'tradeable');check(box,'May be equipped',item,'canEquip');if(item.canEquip)conditions(box,item.equipConditions,'May equip when');field(box,'On death',item,'death',{values:[['keep','Keep'],['drop','Follow the normal death rules']]});}check(box,'Essential to the quest',item,'essential');field(box,'Recover a lost item from',item,'recovery',{values:[['none','No recovery method'],['npc','Quest NPC'],['object','Quest object']],after:()=>item.recoveryEntityId=''});if(item.recovery!=='none'){selectRef(box,'Recovery source',item,'recoveryEntityId',p().entities.filter(e=>e.kind===item.recovery));conditions(box,item.recoveryConditions,'Recover only when');}box.append(button('Change appearance',()=>ctx.pickAsset('item',a=>{item.baseId=a.id;})));remove(box,'items',item);}}
    const portraits=new Map();
    function portrait(parent,node){if(node.speaker!=='npc')return;const entity=p().entities.find(e=>e.id===node.entityId),id=entity?.assetId??node.npcId,key=`${id}:${node.expression}:${node.animationId}`,canvas=el('canvas',{width:150,height:140,class:'quest-chathead','aria-label':`${entity?.name??'NPC'} chathead`});parent.prepend(canvas);if(!portraits.has(key)){while(portraits.size>=24)portraits.delete(portraits.keys().next().value);portraits.set(key,api(`quest-portrait?id=${id}&expression=${node.expression}&animation=${node.animationId??-1}`).catch(error=>{portraits.delete(key);throw error;}));}portraits.get(key).then(clip=>{if(!canvas.isConnected)return;const v=thumbnail(canvas,clip.mesh);v.background='#c9b78b';v.yaw=.1;v.play(clip);const draw=time=>{if(!canvas.isConnected)return;v.draw(time);requestAnimationFrame(draw);};requestAnimationFrame(draw);}).catch(error=>{if(canvas.isConnected)canvas.replaceWith(el('span',{class:'quest-caption quest-portrait-unavailable',text:error.message?.includes('no head model')?'This NPC has no chathead. Choose an appearance with a portrait.':'Portrait could not load.'}));});}
    function renderJournal(parent){heading(parent,'Quest journal','Preview the journal at each stage and add entries controlled by flags or discoveries.');field(parent,'How to start the quest',p(),'startInstructions',{multiline:true});field(parent,'Completion journal text',p(),'completionText',{multiline:true});const stage=el('select',{'aria-label':'Journal preview stage'},...p().stages.map(s=>el('option',{value:s.id,text:s.name}))),preview=el('div',{class:'quest-native-journal'});const show=()=>{const s=p().stages.find(s=>s.id===stage.value);preview.replaceChildren(el('h2',{text:p().name}),el('p',{text:s?.journal??''}),...s?.objectives.map(o=>el('p',{text:o.label}))??[]);};stage.onchange=show;parent.append(stage,preview);show();const rows=section(parent,'Conditional entries',button('Add journal entry',()=>change(()=>p().journal.push({id:authoringId('journal'),text:'A new discovery.',conditions:emptyConditions(),crossedOut:false}))));for(const j of p().journal){const b=el('div',{class:'quest-block'});field(b,'Entry text',j,'text',{multiline:true});check(b,'Cross out this entry',j,'crossedOut');conditions(b,j.conditions,'Show when');b.append(button('Remove entry',()=>change(()=>p().journal.splice(p().journal.indexOf(j),1))));rows.append(b);}parent.append(button('Edit completion rewards',()=>ctx.navigate('overview')));}
    function captureCamera(cue,{commit=true}={}){
        const c=initializeWorld(),scene=c.scene;
        if(!scene)throw new Error('Wait for the scene to load before capturing the camera.');
        const apply=()=>{
            const v=c.view,[tx,ty,tz]=v.target,cy=Math.cos(v.yaw),sy=Math.sin(v.yaw),cp=Math.cos(v.pitch),sp=Math.sin(v.pitch);
            const tile=n=>Math.max(0,Math.min(16383,Math.round(n))),height=n=>Math.max(0,Math.min(10000,Math.round(n)));
            const z=scene.plane,x=tile(scene.x+(tx-v.distance*sy*cp)/128),y=tile(scene.y+(tz-v.distance*cy*cp)/128);
            const lookX=tile(scene.x+tx/128),lookY=tile(scene.y+tz/128);
            Object.assign(cue,{x,y,z,height:height(terrainHeight({x,y,z},scene)-ty-v.distance*sp),lookX,lookY,lookHeight:height(terrainHeight({x:lookX,y:lookY,z},scene)-ty)});
        };
        if(commit)change(apply);else apply();status('Camera shot captured.');
    }
    let playerPromise;
    const playerSource=()=>playerPromise??=api('quest-player');
    function drawGuides(view){if(!controller?.scene)return;const g=view.ctx;g.save();g.globalAlpha=1;g.lineWidth=2;const path=(tiles,z,closed,colour)=>{if(z!==controller.scene.plane||!tiles.length)return;const points=tiles.map(t=>view.project(entityPosition({...t,z})));g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));if(closed)g.closePath();g.strokeStyle=colour;g.stroke();if(closed){g.fillStyle=colour+'26';g.fill();}for(const [x,y] of points){g.beginPath();g.arc(x,y,4,0,Math.PI*2);g.fillStyle=colour;g.fill();}};
        const preview=ui.placement?.candidate;if(preview){path([{x:preview.x,y:preview.y},{x:preview.x+1,y:preview.y},{x:preview.x+1,y:preview.y+1},{x:preview.x,y:preview.y+1}],preview.z,true,'#edce85');if(ui.placement.draft){const offsets=[[0,-1],[-1,0],[0,1],[1,0]],delta=offsets[ui.placement.draft.rotation??0];path([preview,{x:preview.x+delta[0],y:preview.y+delta[1]}],preview.z,false,'#edce85');}}
        if(ui.scene){for(const a of ui.previewActors??[]){if(a.hit&&ui.previewTick<a.hit.until){const [x,y]=view.project(entityPosition(a));g.fillStyle=a.hit.amount?'#ba2823':'#2c79ae';g.beginPath();g.arc(x,y-65,14,0,Math.PI*2);g.fill();g.fillStyle='white';g.font='bold 14px sans-serif';g.textAlign='center';g.fillText(String(a.hit.amount),x,y-60);}}const shot=ui.cameraCue;if(shot){path([shot,{x:shot.lookX,y:shot.lookY}],shot.z,false,'#9bc2ce');if(!ui.shotView){const visual=cameraRigVisual(cameraGroundPose(sceneCameraPose(),controller.scene),controller.scene,view.width/view.height),[cx,cy]=view.project(visual.eye),[tx,ty]=view.project(visual.target);g.strokeStyle='#e8ca7b';g.lineWidth=1.5;g.globalAlpha=.8;const corners=visual.corners.map(p=>view.project(p)),lens=view.project(visual.lens);g.beginPath();for(const corner of corners){g.moveTo(lens[0],lens[1]);g.lineTo(corner[0],corner[1]);}corners.forEach((p,i)=>{if(!i)g.moveTo(p[0],p[1]);else g.lineTo(p[0],p[1]);});g.closePath();g.stroke();g.globalAlpha=1;g.beginPath();g.arc(tx,ty,7,0,Math.PI*2);g.stroke();g.font='12px sans-serif';g.fillStyle='#f0d98e';g.textAlign='center';g.fillText('Camera',cx,cy-25);if(shot.cameraEnd){g.strokeStyle='#e8ca7b';g.beginPath();for(let i=0;i<=24;i++){const pose=cameraPose(shot,shot.tick+(shot.duration??4)*i/24),p=entityPosition(pose),q=view.project([p[0],p[1]-pose.height,p[2]]);if(i)g.lineTo(q[0],q[1]);else g.moveTo(q[0],q[1]);}g.stroke();}}}}
        if(!ui.scene){for(const a of p().areas)path(a.tiles,a.z,true,'#9bc2ce');path(ui.areaCorners,ui.at.z,true,'#edce85');for(const e of p().entities)if(e.route.length)path([{x:e.x,y:e.y},...e.route],e.z,false,'#aed1a4');path(ui.routeTiles,ui.at.z,false,'#edce85');}g.restore();}
    const scenePreviews=new Map();
    function sceneActorPreview(actor){
        const input={
            actor:{actorKind:actor.id==='player'?'player':'npc',npcId:actor.npcId,gender:actor.gender??'male',action:actor.previewAction?.type},
            equipment:actor.equipment,animationId:actor.previewCue?.animationId??-1,
            animationProjectId:actor.previewCue?.animationProjectId||undefined,
        };
        const key=JSON.stringify(input);
        if(!scenePreviews.has(key)){
            while(scenePreviews.size>=24)scenePreviews.delete(scenePreviews.keys().next().value);
            const request=api('quest-actor-preview',input).catch(error=>{
                if(ui.scene)status(`Animation preview: ${error.message}`,true);
                throw error;
            });
            scenePreviews.set(key,request);
        }
        return scenePreviews.get(key);
    }
    function sceneCameraPose(){const shot={...ui.cameraCue,...(ui.sceneDrag?.id==='camera'?ui.sceneDrag.at:{})},pose={...cameraPose(shot,ui.previewTick)},actor=ui.previewActors?.find(a=>a.id===shot.lookActor);if(actor){pose.lookX=actor.x;pose.lookY=actor.y;}return pose;}
    function sceneLabelDrag(label,id){label.onpointerdown=event=>{if(state.section!=='cutscenes'||ui.shotView||event.button!==0)return;event.preventDefault();event.stopPropagation();label.setPointerCapture(event.pointerId);beginSceneDrag({partId:`entity-${id}`});let x=event.clientX,y=event.clientY;const move=event=>{if(!ui.sceneDrag)return;const dx=event.clientX-x,dy=event.clientY-y;x=event.clientX;y=event.clientY;const v=controller.view,units=v.distance/Math.max(1,v.height*1.25),cy=Math.cos(v.yaw),sy=Math.sin(v.yaw),sp=Math.sin(v.pitch);moveSceneDrag([(dx*cy+dy*sp*sy)*units,0,(-dx*sy+dy*sp*cy)*units]);};const finish=cancel=>{window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',abort,true);if(cancel){ui.sceneDrag=null;void drawWorld();}else finishSceneDrag();};const up=()=>finish(false),abort=()=>finish(true);window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',up,{capture:true,once:true});window.addEventListener('pointercancel',abort,{capture:true,once:true});};}
    function beginSceneDrag(hit){if(!ui.scene||ui.shotView)return;const id=String(hit.partId).startsWith('scene-camera')?'camera':String(hit.partId).replace('entity-',''),row=id==='camera'?ui.cameraCue:ui.previewActors?.find(a=>a.id===id);if(!row)return;ui.sceneActor=id;const target=String(hit.partId).endsWith('target');ui.sceneDrag={id,target,original:{x:target?row.lookX:row.x,y:target?row.lookY:row.y,z:row.z},at:{x:row.x,y:row.y,z:row.z},dx:0,dy:0};if(id!=='camera'){ui.sceneControl=`entity-${id}`;ui.directorOptions?.onSelectActor?.(id);}}
    function moveSceneDrag(movement){const drag=ui.sceneDrag;if(!drag)return;drag.dx+=movement[0]/128;drag.dy+=movement[2]/128;drag.at.x=Math.max(0,Math.min(16383,Math.round(drag.original.x+drag.dx)));drag.at.y=Math.max(0,Math.min(16383,Math.round(drag.original.y+drag.dy)));if(drag.id==='camera'){if(drag.target){drag.at.lookX=drag.at.x;drag.at.lookY=drag.at.y;drag.at.x=ui.cameraCue.x;drag.at.y=ui.cameraCue.y;}}void drawWorld();}
    function finishSceneDrag(){const drag=ui.sceneDrag;ui.sceneDrag=null;if(!drag||drag.dx===0&&drag.dy===0)return;const scene=ui.scene;let cue;change(()=>{if(drag.id==='camera'){cue=ui.cameraCue;if(drag.target){cue.lookX=drag.at.lookX;cue.lookY=drag.at.lookY;}else Object.assign(cue,drag.at);}else if(Math.round(state.tick)===0){if(drag.id==='player')scene.playerStart={...drag.at};else Object.assign(scene.actors.find(a=>a.id===drag.id),drag.at);}else{cue={...newCue('move'),actor:drag.id,tick:Math.min(5999,Math.round(state.tick)),...drag.at,wait:false};scene.timing='tracks';scene.cues.push(cue);scene.duration=Math.max(scene.duration,cue.tick+cueDuration(scene,cue));}});if(cue)ui.directorOptions?.onAddCue?.(cue);status(drag.id==='camera'?'Camera moved.':Math.round(state.tick)===0?'Actor placed.':'Walk recorded on the timeline.');}
    function installSceneGizmos(c,scene,options){
        let edit;
        const controls=()=>{const a=ui.cameraCue;if(!a)return [];const position=(p,height=p.height)=>{const [x,y,z]=entityPosition({...p,z:a.z},c.scene);return [x,y-height,z];};const result=[{id:'scene-camera',point:position(a)},{id:'scene-camera-target',point:position({x:a.lookX,y:a.lookY,height:a.lookHeight})}];if(a.cameraEnd)result.push({id:'scene-camera-end',point:position(a.cameraEnd)});if(a.cameraEnd&&a.motion==='arc'){const bend=a.cameraControl??{x:(a.x+a.cameraEnd.x)/2,y:(a.y+a.cameraEnd.y)/2,height:(a.height+a.cameraEnd.height)/2+(a.arcHeight??200)};result.push({id:'scene-camera-curve',point:position(bend)});}return result;};
        c.view.toolInteraction=()=>{if(state.section==='cutscenes'&&!ui.shotView&&c.scene&&ui.sceneControl?.startsWith('entity-')){const id=ui.sceneControl.slice(7),a=ui.previewActors?.find(a=>a.id===id);if(a){const point=()=>({id:ui.sceneControl,point:entityPosition(ui.sceneDrag?.id===id?{...a,...ui.sceneDrag.at}:a)});let last=[0,0,0];return {points:()=>[point()],select:()=>{},start:()=>{last=[0,0,0];beginSceneDrag({partId:`entity-${id}`});},move:(_id,delta)=>{const movement=delta.movement.map((n,i)=>n-last[i]);last=[...delta.movement];moveSceneDrag(movement);},end:cancel=>{if(cancel){ui.sceneDrag=null;drawWorld();}else finishSceneDrag();},gizmo:()=>({origin:point().point,directions:[[1,0,0],[0,-1,0],[0,0,1]],axisMask:[true,false,true],axisNames:['X','Height','Y'],partId:ui.sceneControl,mode:'move'})};}}if(state.section!=='cutscenes'||ui.shotView||!c.scene||!ui.cameraCue)return null;const selected=()=>controls().find(p=>p.id===(ui.sceneControl??'scene-camera'))??controls()[0];return {points:controls,select:id=>{ui.sceneControl=id;options.onSelectCue?.(ui.cameraCue);},start:id=>{const a=ui.cameraCue;edit={cue:a,id,before:structuredClone(a)};},move:(id,delta)=>{if(!edit)return;const before=edit.before,key=id==='scene-camera-end'?'cameraEnd':id==='scene-camera-curve'?'cameraControl':null,origin=key?(before[key]??{x:(before.x+before.cameraEnd.x)/2,y:(before.y+before.cameraEnd.y)/2,height:(before.height+before.cameraEnd.height)/2+(before.arcHeight??200)}):id==='scene-camera-target'?{x:before.lookX,y:before.lookY,height:before.lookHeight}:before,point={x:Math.max(0,Math.min(16383,Math.round(origin.x+delta.movement[0]/128))),y:Math.max(0,Math.min(16383,Math.round(origin.y+delta.movement[2]/128))),height:Math.max(0,Math.min(10000,Math.round(origin.height-delta.movement[1])))};if(key)edit.cue[key]={...before[key],...point};else if(id==='scene-camera-target'){edit.cue.lookActor='';Object.assign(edit.cue,{lookX:point.x,lookY:point.y,lookHeight:point.height});}else Object.assign(edit.cue,point);void drawWorld();},end:cancel=>{if(!edit)return;const {cue,before}=edit,after=structuredClone(cue);edit=null;for(const key of Object.keys(cue))delete cue[key];Object.assign(cue,before);if(!cancel)change(()=>Object.assign(cue,after));else drawWorld();},gizmo:()=>{const point=selected();return point?{origin:point.point,directions:[[1,0,0],[0,-1,0],[0,0,1]],axisDirections:[[1,0,0],[0,-1,0],[0,0,1]],axisNames:['X','Height','Y'],partId:point.id,mode:'move'}:null;}};};
    }
    function presetCamera(cue,scene,actorId,preset='wide'){const actor=ui.previewActors?.find(a=>a.id===actorId)??scene.actors.find(a=>a.id===actorId)??{id:'player',name:'Player',...scene.location};Object.assign(cue,frameCamera(actor,preset,controller?.view.yaw??.45),{lookActor:actor.id,motion:'cut',name:`${({wide:'Wide shot',close:'Close-up',shoulder:'Over shoulder'})[preset]} · ${actor.name}`});}
    function director(parent,scene,options={}){ui.scene=scene;ui.directorOptions=options;ui.at={...scene.location};const c=initializeWorld();
        const toolbar=el('div',{class:'actions'}),free=button('Freecam',()=>setMode(false)),shot=button('Camera view',()=>setMode(true)),badge=el('div',{class:'scene-director-badge'});const controls=el('select',{'aria-label':'Camera gizmo control'},...['Start','Look target','End','Curve'].map((text,i)=>el('option',{value:['scene-camera','scene-camera-target','scene-camera-end','scene-camera-curve'][i],text})));controls.onchange=()=>{ui.sceneControl=controls.value;c.view.dirty=true;};for(const a of [{id:'player',name:'Player'},...scene.actors])controls.append(el('option',{value:`entity-${a.id}`,text:`Actor: ${a.name}`}));toolbar.append(free,shot,controls,button('Choose cutscene location',()=>pickLocation(scene.location,{scene,relocate:at=>relocateScene(scene,at)})),button('Capture camera shot',()=>{const cue=newCue('camera');cue.tick=Math.min(Math.floor(state.tick),scene.duration-1);captureCamera(cue,{commit:false});change(()=>{cue.duration=Math.min(4,scene.duration-cue.tick);scene.cues.push(cue);});options.onAddCue?.(cue);}));parent.append(toolbar,c.root,el('p',{id:'quest-world-loading',class:'quest-caption',role:'status'}));c.root.append(badge);for(const node of c.root.querySelectorAll('.scene-director-badge'))if(node!==badge)node.remove();
        function setMode(value){if(value&&!ui.shotView)ui.freeCamera={target:[...c.view.target],yaw:c.view.yaw,pitch:c.view.pitch,distance:c.view.distance};if(!value&&ui.freeCamera)Object.assign(c.view,ui.freeCamera);ui.shotView=value;update(state.tick);}
        function applyShot(){if(!c.scene||c.scene.x!==scene.location.x||c.scene.y!==scene.location.y||c.scene.plane!==scene.location.z||!ui.shotView||!ui.cameraCue||state.section!=='cutscenes')return;const v=c.view,a={...cameraPose(ui.cameraCue,ui.previewTick)},target=ui.previewActors?.find(a=>a.id===ui.cameraCue.lookActor);if(target){a.lookX=target.x;a.lookY=target.y;}const framed=cameraGroundPose(a,c.scene);const dx=(a.x-a.lookX)*128,dz=(a.y-a.lookY)*128,dy=framed.lookHeight-framed.height,distance=Math.max(50,Math.hypot(dx,dy,dz));v.target=[(a.lookX-c.scene.x)*128,-framed.lookHeight,(a.lookY-c.scene.y)*128];v.distance=distance;v.yaw=Math.atan2(-dx,-dz);v.pitch=Math.asin(Math.max(-.97,Math.min(.97,dy/distance)));v.dirty=true;}
        function update(tick){ui.previewTick=tick;ui.cameraCue=[...scene.cues].filter(a=>a.type==='camera'&&a.tick<=tick&&(!a.duration||tick<a.tick+a.duration)).sort((a,b)=>b.tick-a.tick)[0]??scene.cues.find(a=>a.type==='camera');free.classList.toggle('scene-mode-selected',!ui.shotView);shot.classList.toggle('scene-mode-selected',!!ui.shotView);badge.textContent=ui.shotView?(ui.cameraCue?.name||'Camera view'):'Freecam · drag actors or camera to move';shot.disabled=!ui.cameraCue;controls.disabled=ui.shotView;controls.options[2].disabled=!ui.cameraCue?.cameraEnd;controls.options[3].disabled=!ui.cameraCue?.cameraEnd||ui.cameraCue?.motion!=='arc';if(ui.sceneControl)controls.value=ui.sceneControl;
            const actors=[{id:'player',name:'Player',...(scene.playerStart??scene.location)},...scene.actors].map(a=>({...a,equipment:[]}));for(const cue of [...scene.cues].sort((a,b)=>a.tick-b.tick)){if(cue.tick>tick)continue;const actor=actors.find(a=>a.id===cue.actor);if(!actor)continue;if(['move','teleport'].includes(cue.type)){const length=Math.max(Math.abs(cue.x-actor.x),Math.abs(cue.y-actor.y)),fraction=cue.type==='teleport'?1:Math.min(1,(tick-cue.tick)/Math.max(1,length));actor.x+=(cue.x-actor.x)*fraction;actor.y+=(cue.y-actor.y)*fraction;actor.z=cue.z;}if(cue.type==='face')actor.rotation=Math.atan2(cue.x-actor.x,cue.y-actor.y)/(Math.PI/2);if(cue.type==='equip'){actor.equipment=actor.equipment.filter(a=>a.equipmentSlot!==cue.equipmentSlot);if(!cue.unequip)actor.equipment.push(cue);}if(cue.type==='animation'&&cue.animationChosen!==false&&(!cue.duration||tick<cue.tick+cue.duration)){actor.previewCue=cue;}if(cue.type==='attack'&&tick>=cue.tick&&tick<cue.tick+4){actor.previewAction={type:'attack'};actor.previewCue={...cue,animationId:cue.animationId>0?cue.animationId:-1};}if(cue.type==='attack'&&tick>=cue.tick+(cue.hitDelay??1)){const target=actors.find(a=>a.id===cue.targetActor);if(target){target.hit={amount:cue.damage??1,until:cue.tick+(cue.hitDelay??1)+2};if(cue.kill){target.previewAction={type:'death'};target.previewCue={...cue,actor:target.id,tick:cue.tick+(cue.hitDelay??1),animationId:-1};target.dead=tick>=cue.tick+(cue.hitDelay??1)+3;}}if(cue.animationId>0&&tick<cue.tick+4){actor.previewCue=cue;}}if(cue.type==='death'){actor.previewAction={type:'death'};actor.previewCue={...cue,animationId:-1};actor.dead=tick>=cue.tick+3;}}
            ui.previewActors=actors.filter(a=>!a.dead);applyShot();void drawWorld();}
        installSceneGizmos(c,scene,options);c.applyDirector=applyShot;loadWorld();return {update,setMode};
    }
    const catalogs=new Map();
    function catalogField(parent,label,obj,key,route){const input=el('select',{'aria-label':label},el('option',{value:obj[key]??'',text:'Choose…'}));parent.append(el('label',{},label,input));input.onchange=()=>change(()=>{obj[key]=route==='quest-music'?Number(input.value):input.value;if(route==='quest-catalog')obj.questName=input.selectedOptions[0]?.textContent;});if(!catalogs.has(route))catalogs.set(route,api(route).catch(error=>{catalogs.delete(route);throw error;}));catalogs.get(route).then(data=>{const rows=data.rows??data.quests;input.replaceChildren(el('option',{value:'',text:'Choose…'}),...rows.map(r=>el('option',{value:r.key??r.id,text:r.name,selected:String(r.key??r.id)===String(obj[key])})));}).catch(error=>{input.replaceChildren(el('option',{value:obj[key]??'',text:'Start the local world to load choices'}));status(error.message,true);});return input;}
    async function testOperation(operation,extra={}){
        const current=ui.test;
        if(!current)return;
        const {id,revision}=current;
        const result=await api('quest-test',{id,operation,...extra});
        if(ui.test?.id!==id||operation==='stop'||operation==='snapshot'&&ui.test.revision!==revision)return result;
        ui.test={...ui.test,...result,...(operation==='reload'?{project:extra.project,revision:extra.revision}:{})};
        if(ui.test.connected&&ui.test.replayScene){
            const cutsceneId=ui.test.replayScene;
            ui.test.replayScene=null;
            await testOperation('cutscene',{cutsceneId});
        }
        renderTestState(operation==='reload');
        return result;
    }
    function renderTestState(force=false){
        const pane=document.getElementById('quest-test-inspector'),test=ui.test;
        if(!pane||!test||!force&&pane.contains(document.activeElement))return;
        const {project}=test;
        pane.replaceChildren(el('h2',{text:test.connected?'Live isolated game session':'Opening game…'}),el('p',{class:'quest-good',text:'Temporary player. No live account is loaded or saved.'}));
        if(state.dirty||test.revision!==state.revision)pane.append(el('p',{class:'quest-caption',text:'Reload the saved draft to playtest your latest edits.'}));
        const stage=el('select',{'aria-label':'Test stage'},el('option',{value:'not-started',text:'Not started'}),...project.stages.map(s=>el('option',{value:s.id,text:s.name})),el('option',{value:'complete',text:'Complete'}));
        stage.value=test.stage;
        stage.onchange=ctx.safe(()=>testOperation('stage',{stage:stage.value}));
        pane.append(stage,button('Reset progress',()=>testOperation('reset')),button('Give an item',()=>ctx.pickAsset('item',a=>testOperation('item',{itemId:a.id,amount:1}),{commit:false})),button('Reload current draft',async()=>{
            const saved=await ctx.save();
            if(ui.test?.id===test.id)await testOperation('reload',saved);
        }));
        for(const f of project.flags){
            const value=test.flags[f.id]??f.default;
            const input=f.type==='boolean'?el('select',{'aria-label':f.name},el('option',{value:'true',text:'Yes'}),el('option',{value:'false',text:'No'})):f.type==='choice'?el('select',{'aria-label':f.name},...f.choices.map(v=>el('option',{value:v,text:v}))):el('input',{type:'number','aria-label':f.name});
            input.value=String(value);
            input.onchange=ctx.safe(()=>testOperation('flag',{flagId:f.id,value:f.type==='boolean'?input.value==='true':f.type==='number'?Number(input.value):input.value}));
            pane.append(el('label',{},f.name,input));
        }
        const travel=el('select',{'aria-label':'Teleport to quest entity'},el('option',{value:'',text:'Teleport to an entity…'}),...project.entities.map(e=>el('option',{value:e.id,text:e.name})));
        travel.onchange=ctx.safe(()=>travel.value?testOperation('teleport',{entityId:travel.value}):undefined);
        pane.append(travel,button('Open native journal',()=>testOperation('journal')),button('Set all skills to level 1',()=>testOperation('skills',{level:1})),button('Set all skills to level 99',()=>testOperation('skills',{level:99})));
        for(const d of project.dialogues)pane.append(button(`Replay ${d.name}`,()=>testOperation('dialogue',{dialogueId:d.id})));
        for(const s of project.cutscenes)pane.append(button(`Replay ${s.name}`,()=>testOperation('cutscene',{cutsceneId:s.id})));
        const log=section(pane,'Event inspector');
        for(const entry of [...(test.traces??[])].reverse().slice(0,30)){
            const row=el('details',{class:'quest-trace'},el('summary',{text:entry.type==='event'?`${entry.passed?'Passed':'Skipped'}: ${entry.name}`:entry.message??`${entry.type}: ${entry.action??''}`}));
            for(const c of entry.checks??[])row.append(el('p',{class:c.passed?'quest-good':'quest-danger',text:`${c.condition.op}: ${c.passed?'matched':'did not match'}`}));
            log.append(row);
        }
    }
    async function startTest(stage,external=false,replayScene=null){
        if(startingTest)return;
        const tab=external?window.open('about:blank','quest-playtest'):null;
        if(external&&!tab)throw new Error('Allow this editor to open a tab, or use the embedded game.');
        startingTest=true;
        try {
            const saved=await ctx.save();
            if(ui.test)await testOperation('stop');
            clearInterval(testPoll);
            const result=await api('quest-test',{operation:'start',...saved,stage});
            if(p().id!==saved.project.id){
                tab?.close();
                await api('quest-test',{operation:'stop',id:result.id});
                return;
            }
            const renderer=new URLSearchParams(location.search).get('renderer');
            if(renderer==='webgl'||renderer==='webgpu'){
                const gameUrl=new URL(result.gameUrl);
                gameUrl.searchParams.set('renderer',renderer);
                result.gameUrl=gameUrl.href;
            }
            document.getElementById('quest-game-host').replaceChildren();
            ui.test={...result,...saved,external,replayScene};
            if(tab)tab.location.href=result.gameUrl;
            ctx.render();
            document.getElementById('quest-game-host').scrollIntoView({block:'start'});
            testPoll=setInterval(()=>{if(ui.test?.id===result.id)void testOperation('snapshot').catch(error=>{if(ui.test?.id===result.id){clearInterval(testPoll);status(error.message,true);}});},1000);
        } catch(error){tab?.close();throw error;}
        finally{startingTest=false;}
    }
    async function testScene(scene){ctx.navigate('test');await startTest('not-started',false,scene.id);status('Opening the game. The cutscene will play when the temporary player connects.');}
    function renderTesting(parent){heading(parent,'Playtest & publish','Run the actual game with a temporary player, then publish the saved quest when the checks are clear.');const report=checkQuest(p());const issues=section(parent,'Validation');for(const issue of report.issues??[])issues.append(button(`${issue.severity==='warning'?'Warning: ':''}${issue.message}`,()=>ctx.navigate(issue.section,issue.id),{class:issue.severity==='error'?'quest-danger':''}));for(const message of report.errors.filter(m=>!report.issues?.some(i=>i.message===m)))issues.append(el('p',{class:'quest-danger',text:message}));if(!report.errors.length)issues.append(el('p',{class:'quest-good',text:'Quest structure is ready for game validation.'}));
        const startStage=el('select',{'aria-label':'Start playtest from'},el('option',{value:'not-started',text:'Start from the beginning'}),...p().stages.map(s=>el('option',{value:s.id,text:`Start at ${s.name}`})));parent.append(el('div',{class:'actions'},startStage,button('Test quest in game',()=>startTest(startStage.value),{class:'primary',disabled:report.errors.some(m=>!isQuestDraftIssue(m))}),button('Check game assets',async()=>ctx.showReport(await api('quest-verify',{project:p()})))));
        if(ui.test){parent.append(el('div',{class:'actions'},button('Start a new test in a separate tab',()=>startTest(startStage.value,true)),button('End playtest',async()=>{await testOperation('stop');clearInterval(testPoll);ui.test=null;document.getElementById('quest-game-host').replaceChildren();ctx.render();},{class:'danger'})));const frame=ui.test.external?null:ui.test.frame??=el('iframe',{class:'quest-game-frame',title:'Isolated quest playtest',src:ui.test.gameUrl,allow:'cross-origin-isolated'});const host=document.getElementById('quest-game-host');host.hidden=false;if(!host.querySelector('#quest-test-inspector')){host.replaceChildren(...(frame?[frame]:[]),el('div',{id:'quest-test-inspector'}));}renderTestState();}
        const publish=section(parent,'Publish');const review=el('input',{type:'checkbox',checked:ui.reviewedWarnings===state.version});review.onchange=()=>ui.reviewedWarnings=review.checked?state.version:null;publish.append(el('label',{class:'check'},review,'I have reviewed the validation warnings'));publish.append(button('Publish saved quest to this world',async()=>{const reviewedWarnings=ui.reviewedWarnings===state.version,saved=await ctx.save();await api('quest-publish',{...saved,reviewedWarnings});status(`Published ${saved.project.name}. Restart the world to load this version.`);},{disabled:report.errors.length>0,class:'primary'}),el('p',{class:'quest-caption',text:'Publishing installs the quest plugin locally. It does not restart the world or change existing player progress.'}));
    }
    function history(){return ctx.safe(async()=>{const body=openDialog('Saved quest history'),data=await api(`quest-history?id=${p().id}`);if(!data.history.length)body.append(el('p',{text:'Save another version to start the history. The latest 15 previous saves are kept.'}));for(const row of data.history)body.append(button(`Restore ${new Date(row.modified).toLocaleString()}`,async()=>{const saved=await api(`quest-revision?id=${p().id}&revision=${row.revision}`);change(()=>state.project=saved.project);document.getElementById('quest-dialog').close();status('Restored this revision as an unsaved draft.');}));})();}
    function autosave(){clearTimeout(autosaveTimer);if(state.dirty)autosaveTimer=setTimeout(()=>{if(state.dirty&&!ui.placement&&!ui.existingPicker)void ctx.save().catch(error=>status(error.message,true));},1800);}
    function pickExistingNpc(onChosen){ui.existingPicker=onChosen;ctx.navigate('world');status('Click an existing NPC in the world to select the quest character.');}
    function placeObjectiveTarget(kind,onPlaced,onCancel){choosePlacement(kind,{afterPlacement:onPlaced,onCancel,returnTo:'flow'});}
    function placeNpc(onChosen){choosePlacement('npc',{onPlaced:onChosen,returnTo:'flow'});}
    function showOnMap(at,entityId){ui.at={x:at.x,y:at.y,z:at.z??0};ctx.navigate('world',entityId??null);loadWorld();}
    function refreshViews(){if(controller&&['world','cutscenes'].includes(state.section)){if(state.section==='cutscenes')ui.previewActors=null;void drawWorld();}}
    function onProject(){scenePreviews.clear();ui.placement=null;ui.existingPicker=null;ui.selected=null;ui.areaCorners=[];ui.routeTiles=[];if(controller)controller.selectedExisting=null;ui.previewActors=null;ui.scene=null;ui.at={...p().start};if(ui.test){void testOperation('stop').catch(()=>{});clearInterval(testPoll);ui.test=null;document.getElementById('quest-game-host').replaceChildren();}if(controller){controller.scene=null;controller.request=null;controller.loading=false;controller.terrain=[];controller.nativeNpcs=[];controller.view.setItems([]);Object.assign(controller.view,{yaw:.45,pitch:-.6,distance:2400,target:[0,-70,0]});}}
    function cancelPlacement(){const mode=ui.placement;ui.placement=null;drawWorld();ui.areaCorners=[];if(mode?.returnTo&&mode.returnTo!=='world')ctx.navigate(mode.returnTo,mode.selected);else ctx.render();mode?.options?.cancel?.();autosave();}
    function beforeReplace(action){if(!ui.placement&&!ui.existingPicker)return false;const body=openDialog('Discard this placement preview?');body.append(el('p',{text:'Confirm or cancel the current placement before replacing this quest.'}),button('Keep placing',closeDialog,{class:'primary'}),button('Discard preview and continue',()=>{closeDialog();ui.placement=null;ui.existingPicker=null;ui.areaCorners=[];ui.routeTiles=[];ctx.render();action();}));return true;}
    function beforeNavigate(section,id,focus){if(section==='world'||!ui.placement&&!ui.existingPicker)return true;const body=openDialog('Finish this placement first');body.append(el('p',{text:'Your preview has not been added to the quest. Continue placing it, or discard the preview and leave.'}),button('Keep placing',closeDialog,{class:'primary'}),button('Discard preview and leave',()=>{closeDialog();ui.placement=null;ui.existingPicker=null;ui.areaCorners=[];ui.routeTiles=[];drawWorld();ctx.navigate(section,id,focus);}));return false;}
    function onNavigate(section){if(section!=='cutscenes')scenePreviews.clear();if(section!=='cutscenes'&&ui.shotView){if(controller&&ui.freeCamera)Object.assign(controller.view,ui.freeCamera);ui.shotView=false;}if(section!=='cutscenes'&&!ui.placement?.options?.scene){ui.scene=null;ui.previewActors=null;}}
    window.addEventListener('keydown',e=>{if(e.key==='Escape'&&state.section==='cutscenes'){if(controller?.view.drag?.tool){controller.view.drag.tool.end(true);controller.view.drag=null;e.preventDefault();return;}if(ui.sceneDrag){ui.sceneDrag=null;drawWorld();e.preventDefault();return;}}if(e.key==='Escape'&&ui.placement&&!document.getElementById('quest-dialog').open){e.preventDefault();cancelPlacement();status('Placement canceled.');}});
    window.addEventListener('pagehide',()=>{clearInterval(testPoll);clearTimeout(autosaveTimer);if(ui.test)void fetch('/api/quest-test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation:'stop',id:ui.test.id}),keepalive:true});});
    return {modes,outline,renderWorld,inspector,conditions,actions,renderEvents,renderFlags,renderAreas,renderItems,renderJournal,portrait,pickLocation,director,presetCamera,captureCamera,testScene,renderTesting,catalogField,ref,history,autosave,pickExistingNpc,placeNpc,placeObjectiveTarget,showOnMap,onProject,onNavigate,beforeNavigate,beforeReplace,refreshViews,source,thumbnail,ui};
}
