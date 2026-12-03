import {newGearAlignment,applyAnimationAlignment,basisPoint,unbasisPoint,rotate,turnGearAlignment} from '/shared/gear-visuals.mjs';

/** Edits cached native poses locally. Never requests animation frames during a drag. */
export function createGearAlignment(ctx,options){
    const {state,viewport,element:el,button}=ctx;
    let enabled=false,mode='move',drag=null,lastFrame=null,fieldsRoot;
    const clip=()=>options.preview()?.clip;
    const fitting=()=>clip()?.fittings?.find(row=>row.projectId===state.project?.id);
    const sequence=()=>clip()?.sequenceId;
    const rows=()=>state.project.animationAlignments??=[];
    const row=()=>rows().find(a=>a.sequenceId===sequence()&&a.variant===state.variant);
    const value=()=>row()??newGearAlignment(sequence(),state.variant,fitting()?.pivot);
    const write=alignment=>{for(const key of ['position','rotation','pivot'])alignment[key]=alignment[key].map(n=>Math.round(n*1e6)/1e6);const index=rows().findIndex(a=>a.sequenceId===alignment.sequenceId&&a.variant===alignment.variant);if(index<0){if(rows().length>=64)throw new Error('Keep at most 64 movement alignments. Reset an unused alignment first.');rows().push(alignment);}else rows()[index]=alignment;};
    const eligible=()=>state.mode==='animate'&&state.project?.kind==='gear'&&['male','female'].includes(state.variant)&&['WEAPON','SHIELD'].includes(state.project.settings.equipmentType);
    function refreshValues(){if(!fieldsRoot?.isConnected)return;const a=value();for(const input of fieldsRoot.querySelectorAll('[data-alignment-field]')){const [key,axis]=input.dataset.alignmentField.split('/');input.value=String(Math.round(a[key][axis]*100)/100);}}
    function finish(){ctx.changed?.();options.showFrame(options.preview(),options.time());options.refresh();}
    function edit(fn){ctx.checkpoint?.();const a=structuredClone(value());fn(a);write(a);finish();}
    async function activate(){await options.seek(options.time());if(!fitting()?.editable)throw new Error(fitting()?.reason??'Load a rigid held-item movement before aligning.');enabled=true;options.refresh();viewport.dirty=true;}
    function prepare(items){
        if(!eligible())return items;
        return items.map(item=>{
            if(!item.clip?.unaligned||!item.frame)return item;
            lastFrame=item.frame;
            const projects=ctx.gearPreview?.(state.project,state.variant)?.projects??[state.project];
            let vertices;
            for(const fit of item.clip.fittings??[]){
                const project=projects.find(p=>p.id===fit.projectId),a=project?.animationAlignments?.find(a=>a.sequenceId===item.clip.sequenceId&&a.variant===state.variant),frame=item.frame.fitting?.[fit.projectId];
                if(!a||!frame)continue;
                vertices??=[...item.mesh.vertices];applyAnimationAlignment(vertices,fit.vertexIndices,a,frame);
            }
            return vertices?{...item,mesh:{...item.mesh,vertices}}:item;
        });
    }
    const previousTool=viewport.toolInteraction;
    viewport.toolInteraction=()=>{
        if(!eligible()||!enabled||viewport.animation&&(viewport.animation.pausedAt===undefined||viewport.animation.frames!==clip()?.frames)||!fitting()?.editable||!lastFrame?.fitting?.[state.project.id])return previousTool?.();
        const frame=lastFrame.fitting[state.project.id],a=value(),origin=basisPoint(a.pivot.map((n,i)=>n+a.position[i]),frame.origin,frame.basis),id='held-item-alignment';
        const directions=frame.basis.map(v=>{const length=Math.hypot(...v)||1;return v.map(n=>n/length);});
        return {
            points:()=>[{id,point:origin}],select:()=>{},
            start:(_id,handle)=>{if(viewport.animation)options.showFrame(options.preview(),options.time());ctx.checkpoint?.();drag={before:structuredClone(value()),existed:!!row(),frame,axis:handle?.axis};},
            move:(_id,delta,handle)=>{
                if(!drag)return;const next=structuredClone(drag.before);
                if(delta.angle!==undefined){const axis=handle.axis??drag.axis;if(axis===undefined)return;next.rotation=turnGearAlignment(drag.before.rotation,axis,delta.angle);}
                else{const local=unbasisPoint(delta.movement,[0,0,0],drag.frame.basis);next.position=next.position.map((n,i)=>Math.max(-2000,Math.min(2000,n+local[i])));}
                write(next);refreshValues();viewport.dirty=true;
            },
            end:cancel=>{if(!drag)return;if(cancel){if(drag.existed)write(drag.before);else state.project.animationAlignments=rows().filter(a=>a.sequenceId!==sequence()||a.variant!==state.variant);}drag=null;finish();},
            gizmo:()=>({origin,directions,axisDirections:directions,partId:id,mode,allowPaused:true})
        };
    };
    function render(root){
        fieldsRoot=null;if(!eligible())return;
        const area=el('section',{class:'animate-section gear-alignment'},el('h3',{text:'Held-item alignment'}));root.append(area);
        area.append(el('p',{class:'animate-note',text:'Move the whole item in the hand for this movement. Saved separately for each movement and worn fit.'}));
        const controls=el('div',{class:'animate-actions'});area.append(controls);
        controls.append(button(enabled?'Hide alignment gizmo':'Align held item',()=>enabled?(enabled=false,options.refresh(),viewport.dirty=true):activate(),{'aria-pressed':enabled}));
        const fit=fitting();if(fit&&!fit.editable){area.append(el('p',{class:'animate-note animate-warning',text:fit.reason}));return;}
        if(!enabled)return;
        if(!fit){area.append(el('p',{class:'animate-note',text:'Play or try a movement, then align the item.'}));return;}
        if(!viewport.animation&&!viewport.items.some(item=>item.clip))options.showFrame(options.preview(),options.time());
        area.append(el('p',{class:'animate-note',text:`Movement ${sequence()} · ${state.variant==='female'?'Female':'Male'} worn. Pause or scrub, then drag an axis or rotation ring. Play to check the full motion.`}));
        for(const [value,label]of [['move','Move'],['rotate','Rotate']])controls.append(button(label,async()=>{await options.seek(options.time());mode=value;options.refresh();viewport.dirty=true;},{'aria-pressed':mode===value}));
        const use=el('div',{class:'animate-actions'});area.append(use);
        use.append(button('Apply & Use',()=>options.applyAndUse?.(),{class:'primary','data-alignment-use':'',disabled:!options.canApply?.(),title:`Use this fitted movement for ${options.action?.()?.toLowerCase()??'the selected action'}`}));
        fieldsRoot=area;
        for(const [key,title,min,max]of [['position','Position',-2000,2000],['rotation','Rotation (degrees)',-3600,3600],['pivot','Grip pivot',-4000,4000]]){
            const group=el('fieldset',{class:'alignment-vector'},el('legend',{text:title}));
            for(let axis=0;axis<3;axis++){
                const input=el('input',{type:'number',min,max,step:key==='rotation'?1:.5,value:value()[key][axis],'aria-label':`Alignment ${title} ${'XYZ'[axis]}`,'data-alignment-field':`${key}/${axis}`});
                input.onchange=ctx.safe(async()=>{const n=Number(input.value);if(!Number.isFinite(n)||n<min||n>max){refreshValues();throw new Error(`Use a value from ${min} to ${max}.`);}await options.seek(options.time());edit(a=>{
                    if(key==='pivot'){const diff=a.pivot.map((v,i)=>v-(i===axis?n:a.pivot[i])),rotated=rotate(diff,a.rotation);a.position=a.position.map((v,i)=>v+diff[i]-rotated[i]);}
                    a[key][axis]=n;
                });});
                group.append(el('label',{},'XYZ'[axis],input));
            }
            area.append(group);
        }
        const actions=el('div',{class:'animate-actions'});area.append(actions);
        actions.append(button('Reset alignment',()=>{ctx.checkpoint?.();state.project.animationAlignments=rows().filter(a=>a.sequenceId!==sequence()||a.variant!==state.variant);finish();}),button('Copy to other fit',()=>{
            const other=state.variant==='male'?'female':'male';ctx.checkpoint?.();const a={...structuredClone(value()),variant:other};write(a);finish();ctx.status(`Copied this movement alignment to ${other} worn. Check its fit too.`);
        }));
    }
    return {render,prepare,reset:()=>{enabled=false;drag=null;lastFrame=null;}};
}
