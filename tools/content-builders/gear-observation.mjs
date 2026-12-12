import {animationContactSheet,animationPlayback,encodePng} from './animation-observation.mjs';
import {sampleVertexFrame} from './shared/motion.mjs';
import {gearPreviewSequence} from './shared/gear-preview.mjs';
import {modelVertexOrder} from './shared/model-codec.mjs';
import {assemble,bounds} from './shared/mesh.mjs';
import {isGearSet,documentItems,equippedItems,equipmentSlot,EQUIPMENT_SLOTS} from './shared/gear-set.mjs';
import {gearItem,gearError} from './shared/gear-authoring.mjs';
import {compileGearVisualMesh,compileGearVisualScene} from './shared/gear-visual-compile.mjs';
import {sampleVisualGeometry,renderTexture} from './shared/gear-visuals.mjs';

export function gearReferenceImage(asset,kind,cache){
    if(kind==='texture')return encodePng(asset.size,asset.size,Buffer.from(asset.frames[0],'base64'));
    const mesh=asset.mesh,raw=asset.frames??[{duration:1000,vertices:mesh.vertices}],indices=[...new Set([0,Math.floor(raw.length/3),Math.floor(raw.length*2/3)])];
    let cursor=0;const starts=raw.map(frame=>{const time=cursor;cursor+=frame.duration;return time;});
    return animationContactSheet({mesh,frames:indices.map(index=>raw[index]),times:indices.map(index=>Math.round(starts[index])),views:['perspective','side'],size:200,rig:{joints:[]},texture(id){const t=cache.texture(id);return {...t,rgba:Buffer.from(t.frames[0],'base64'),rgbaFrames:t.frames.map(f=>Buffer.from(f,'base64'))};}}).png;
}

export function gearContactSheet(document,args,cache,resolveMotion){
    args={...args,loop:args.loop??(!args.role||['idle','walk','run'].includes(args.role))};
    const active=args.item?gearItem(document,args.item):documentItems(document)[0],choices={};
    for(const [slot,ref]of Object.entries(args.equipment)){
        if(!EQUIPMENT_SLOTS.some(([id])=>String(id)===slot))gearError('INVALID_EQUIPMENT','Use a numeric equipment slot from gear_guide.');
        const item=ref===null?null:gearItem(document,ref);
        if(item&&equipmentSlot(item)!==Number(slot))gearError('INVALID_EQUIPMENT','The preview item does not occupy this slot.');
        choices[slot]=item?.id??null;
    }
    const worn=['male','female'].includes(args.variant),activeSlot=equipmentSlot(active);
    const preferActive=args.item&&!Object.hasOwn(choices,activeSlot)?active.id:null;
    const projects=args.set&&worn&&isGearSet(document)?equippedItems(document,choices,preferActive):[active];
    if(!projects.some(p=>assemble(p.parts,args.variant).faces.length))gearError('EMPTY_VIEW','Assemble or generate gear in this model view first.');
    const body=worn?cache.mannequin(args.variant,projects.map(p=>p.settings.equipmentType),args.bodyStyle).mesh:null;
    const scene=worn?compileGearVisualScene(projects,args.variant,body,{visible:args.body}):compileGearVisualMesh(active,args.variant,{remap:false});
    if(!scene.mesh.faces.length)gearError('EMPTY_VIEW','This model view has no visible geometry. Add parts or choose another view.');
    let mesh=scene.mesh,frames,times=args.timesMs??[0,500,1000],notes=[],clip,movementId;
    const weapon=projects.find(p=>p.settings.equipmentType==='WEAPON'),role=args.role;
    let motion=args.motion;
    if(!motion&&role){
        const item=projects.includes(active)?active:projects.find(p=>equipmentSlot(p)===activeSlot)??weapon??projects[0];
        if(role==='special'){
            const special=item.effects.special;
            if(!special)gearError('NO_SPECIAL','Add a special attack to this item or select another movement.');
            motion=String(special.animation>=0?special.animation:gearPreviewSequence(item,'idle',weapon));
            if(special.animation<0)notes.push('This special has no assigned animation, so the preview uses idle.');
        }else motion=String(gearPreviewSequence(item,role,weapon));
    }
    if(motion){
        if(!worn)gearError('INVALID_VIEW','Player movements require the male or female worn view.');
        const movement=resolveMotion(motion);movementId=movement.id;clip=cache.animateGear(projects,args.variant,movement.id,body,{visible:args.body,style:args.bodyStyle,durationMs:args.durationMs,loop:args.loop});
        if(args.format==='animation'&&clip.duration>8000)gearError('PREVIEW_RANGE','Choose durationMs up to 8000 for this longer timeline, then inspect its later visual-cycle times with a contact sheet.',{durationMs:clip.duration});
        if(!args.timesMs)times=[...new Set([0,Math.floor((clip.duration-1)/2),Math.max(0,clip.duration-1)])];
        if(args.format!=='animation'&&times.some(t=>t>=clip.duration))gearError('INVALID_TIME','Requested time is outside this fitting clip.',{durationMs:clip.duration});
        mesh=clip.mesh;frames=times.map(time=>sampleVertexFrame(clip,time,args.loop));notes.push('Native player joints use client frame interpolation on the complete rig, including when the body is hidden.');
    }else frames=times.map(time=>{const vertices=mesh.vertices.map(v=>[...v]),alpha=[...mesh.alpha],colours=mesh.faces.map(f=>f[3]);sampleVisualGeometry(vertices,alpha,colours,scene.compiled,time/1000);return {vertices,alpha,colours};});
    // Virtual texture identities exist only in this diagnostic image. Game/export IDs
    // remain untouched; each sample uses the same texture generator as the client.
    mesh={...mesh,textures:[...mesh.textures]};const virtual=new Map();
    for(const [index,layer]of scene.compiled.textures.entries()){const id=30000+index;virtual.set(id,layer);for(const face of layer.faceIndices)mesh.textures[face]=id;}
    const decoded=new Map(),native=id=>{if(!decoded.has(id)){const t=cache.texture(id);decoded.set(id,{...t,material:t.material??{animU:0,animV:0,animSpeed:0},rgba:Buffer.from(t.frames[0],'base64'),rgbaFrames:t.frames.map(frame=>Buffer.from(frame,'base64'))});}return decoded.get(id);};
    const texture=id=>{
        if(!virtual.has(id))return native(id);const layer=virtual.get(id),memo=new Map();
        return {size:64,material:{animU:0,animV:0,animSpeed:0},sample(time){if(memo.has(time))return memo.get(time);let source;
            if(layer.source==='cache'){const t=native(layer.sourceId),at=Math.floor(time*Math.max(1,t.material.animSpeed??0))%t.rgbaFrames.length;source={size:t.size,pixels:t.rgbaFrames[at]};}
            if(layer.source==='frames'){const f=layer.frames[Math.floor(time*layer.frameRate)%layer.frames.length];source={size:f.size,pixels:Buffer.from(f.pixels,'base64')};}
            const pixels=renderTexture(layer,64,time,source);memo.set(time,pixels);return pixels;}};
    };
    if(args.format==='animation'&&!clip){
        const duration=args.durationMs??Math.max(8000,...scene.compiled.models.map(m=>m.duration*1000*(m.loop==='pingpong'?2:1)));
        if(duration>8000)gearError('PREVIEW_RANGE','Choose an explicit durationMs up to 8000 for this longer visual cycle.');
        const step=Math.max(20,Math.ceil(duration/Math.max(2,Math.min(400,Math.floor(3000000/mesh.vertices.length)))/20)*20);
        clip={duration,frames:[]};for(let time=0;time<duration;time+=step){const vertices=mesh.vertices.map(v=>[...v]),alpha=[...mesh.alpha],colours=mesh.faces.map(f=>f[3]);sampleVisualGeometry(vertices,alpha,colours,scene.compiled,time/1000);clip.frames.push({vertices,alpha,colours,duration:Math.min(step,duration-time)});}
    }
    let focusVertices;
    if(args.focusPart){
        const part=active.parts.find(p=>p.id===args.focusPart||p.name===args.focusPart);if(!part)gearError('PART_NOT_FOUND','Choose an exact item part to magnify.');
        // Visual compilation preserves base vertices ahead of emitter/projection geometry.
        let offset=0;for(const item of projects){for(const p of item.parts.filter(p=>p.visible&&[args.variant,'all'].includes(p.variant))){let paired=false,a=p;while(a){paired ||=a.pair;a=item.parts.find(q=>q.id===a.parentId);}const count=p.mesh.vertices.length*(paired?2:1);if(p===part)focusVertices=Array.from({length:count},(_,i)=>offset+i);offset+=count;}if(item!==projects.at(-1))offset+=compileGearVisualMesh(item,args.variant,{remap:false}).mesh.vertices.length-assemble(item.parts,args.variant).vertices.length;}
        // Native encoding changes vertex order for animated scenes.
        if(motion&&focusVertices){const remap=new Map(modelVertexOrder(scene.mesh).map((v,i)=>[v,i]));focusVertices=focusVertices.map(i=>remap.get(i));}
        if(!focusVertices?.length)gearError('HIDDEN_FOCUS','Show the focused part in this view first.');
    }
    const sheet=args.format==='animation'?animationPlayback({mesh,clip,loop:args.loop,view:args.views[0],size:args.size,texture,focusVertices}):animationContactSheet({mesh,frames,times,views:args.views,size:args.size,rig:{joints:[]},texture,framing:focusVertices?frames.map(f=>({vertices:focusVertices.map(i=>f.vertices[i])})):undefined});
    return {...sheet,metadata:{format:args.format,motionId:movementId,durationMs:clip?.duration,nativeDurationMs:clip?.nativeDuration,sampleStepMs:clip?.sampleStepMs,itemIds:projects.map(p=>p.id),variant:args.variant,requestedTimesMs:args.timesMs,sampledTimesMs:sheet.times??times,bodyShown:worn&&args.body,bodyStyle:worn?args.bodyStyle:undefined,vertices:mesh.vertices.length,faces:mesh.faces.length,bounds:bounds(mesh),visualLayers:Object.fromEntries(Object.entries(scene.compiled).map(([key,rows])=>[key,rows.length])),notes:[...notes,'Diagnostic rasterization uses native geometry, rig evaluation and shared visual sampling. Inventory camera settings, combat cues and final game lighting are reviewed in the main UI/game.']}};
}
