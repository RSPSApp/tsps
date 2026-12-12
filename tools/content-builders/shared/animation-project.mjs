export const ANIMATION_FORMAT = 'ghostscape-animation-1';
export const TRANSFORM_NAMES = {0:'Pivot',1:'Move',2:'Rotate',3:'Scale',5:'Transparency',7:'Colour'};
const int = (n,min,max) => Number.isInteger(n)&&n>=min&&n<=max;
export const defaultTransform = type => Array(3).fill(type===3?128:0);
export function validateAnimationProject(input) {
    if(!input||input.format!==ANIMATION_FORMAT)throw new Error('Choose an Animation Editor project.');
    const p=structuredClone(input);
    if(!/^[a-z][a-z0-9-]{0,55}$/.test(p.id))throw new Error('Invalid animation project ID.');
    if(typeof p.name!=='string'||!p.name.trim()||p.name.length>100)throw new Error('Name the animation using at most 100 characters.');
    if(p.intent!==undefined&&(typeof p.intent!=='string'||p.intent.length>2000))throw new Error('Keep the animation intent within 2000 characters.');
    if(!['player','npc'].includes(p.actorKind)||!['male','female'].includes(p.gender)||!int(p.npcId,-1,65534))throw new Error('Choose a player or creature preview.');
    if(p.actorKind==='npc'&&p.npcId<0)throw new Error('Choose a creature first.');
    if(!int(p.sequenceId,50000,65534)||!int(p.priority,0,10)||typeof p.loop!=='boolean'||typeof p.cache!=='string'||p.cache.length>100)throw new Error('Invalid animation settings.');
    if(!Array.isArray(p.channels)||!p.channels.length||p.channels.length>256)throw new Error('Use 1 to 256 joint channels.');
    for(const c of p.channels)if(!c||!Object.hasOwn(TRANSFORM_NAMES,c.type)||typeof c.name!=='string'||c.name.length>100||!Array.isArray(c.labels)||c.labels.length>256||new Set(c.labels).size!==c.labels.length||c.labels.some(n=>!int(n,0,255)))throw new Error('Invalid joint channel. Choose native skin groups from the preview.');
    if(!Array.isArray(p.frames)||!p.frames.length||p.frames.length>240)throw new Error('Use 1 to 240 keyframes.');
    for(const f of p.frames)if(!f||!int(f.duration,20,30000)||f.duration%20||!['hold','linear','smooth','ease-in','ease-out'].includes(f.easing)||!Array.isArray(f.values)||f.values.length!==p.channels.length||f.values.some(v=>!Array.isArray(v)||v.length!==3||v.some(n=>!int(n,-32768,32767))))throw new Error('Invalid keyframe. Times use 20 ms steps and transforms use signed 16-bit values.');
    for(const f of p.frames)if(f.mask!==undefined&&(!Array.isArray(f.mask)||new Set(f.mask).size!==f.mask.length||f.mask.some(c=>!int(c,0,p.channels.length-1))))throw new Error('Partial keys must reference valid joint channels.');
    for(const f of p.frames)if(f.easings!==undefined&&(!f.easings||typeof f.easings!=='object'||Array.isArray(f.easings)||Object.entries(f.easings).some(([c,e])=>!int(Number(c),0,p.channels.length-1)||!['hold','linear','smooth','ease-in','ease-out'].includes(e))))throw new Error('Invalid joint-track easing.');
    if(animationDuration(p)>30000)throw new Error('Keep a clip within 30 seconds.');
    if(p.loopRange&&(!int(p.loopRange.start,0,animationDuration(p)-20)||!int(p.loopRange.end,p.loopRange.start+20,animationDuration(p))||p.loopRange.start%20||p.loopRange.end%20))throw new Error('Loop start and end must enclose at least one native frame inside the clip.');
    p.equipment??=Array(14).fill(-1);if(!Array.isArray(p.equipment)||p.equipment.length!==14||p.equipment.some(n=>!int(n,-1,65534)))throw new Error('Invalid preview equipment.');
    p.markers??=[];if(!Array.isArray(p.markers)||p.markers.length>128)throw new Error('Use at most 128 timing markers.');
    for(const m of p.markers)if(!m||typeof m.id!=='string'||m.id.length>56||!['impact','release','footstep','graphic','sound','loop'].includes(m.type)||typeof m.name!=='string'||m.name.length>100||!int(m.time,0,animationDuration(p))||m.time%20||!int(m.assetId??-1,-1,65534)||!['feet','hand','tip','target'].includes(m.attachment??'feet'))throw new Error('Invalid timing marker. Markers use native 20 ms units.');
    p.layers??=[];if(!Array.isArray(p.layers)||p.layers.length>12)throw new Error('Use at most 12 pose layers.');
    for(const layer of p.layers)if(!layer||typeof layer.id!=='string'||typeof layer.name!=='string'||layer.name.length>80||typeof layer.enabled!=='boolean'||layer.solo!==undefined&&typeof layer.solo!=='boolean'||!Number.isFinite(layer.weight)||layer.weight<0||layer.weight>1||!Array.isArray(layer.channels)||layer.channels.some(c=>!int(c,0,p.channels.length-1))||!Array.isArray(layer.values)||layer.values.length!==p.channels.length||layer.values.some(v=>!Array.isArray(v)||v.length!==3||v.some(n=>!int(n,-32768,32767))))throw new Error('Invalid pose layer.');
    p.poses??=[];if(!Array.isArray(p.poses)||p.poses.length>48)throw new Error('Use at most 48 saved poses.');
    for(const pose of p.poses)if(!pose||typeof pose.name!=='string'||pose.name.length>80||!Array.isArray(pose.channels)||pose.channels.some(c=>!int(c,0,p.channels.length-1))||!Array.isArray(pose.values)||pose.values.length!==p.channels.length||pose.values.some(v=>!Array.isArray(v)||v.length!==3||v.some(n=>!int(n,-32768,32767))))throw new Error('Invalid saved pose.');
    p.assignments??={};if(!p.assignments||Array.isArray(p.assignments)||Object.entries(p.assignments).some(([slot,id])=>!['idle','walk','run','attack','stab','slash','block','death','special'].includes(slot)||!(id==='self'||int(id,-1,65534)||typeof id==='string'&&/^[a-z][a-z0-9-]{0,55}$/.test(id))))throw new Error('Invalid animation set assignment.');
    if(p.nativeSource){const n=p.nativeSource;if(n.kind!=='skeletal'||!int(n.sequenceId,0,49999)||!int(n.duration,20,30000)||p.frames.length!==1||p.frames[0].duration!==n.duration||p.frames[0].values.some(v=>v.some(n=>n!==0))||p.layers.some(l=>l.enabled))throw new Error('This weighted source preserves native curves. Pose editing and retiming require a supported skeletal exporter.');}
    if(p.referenceRig!==undefined&&(typeof p.referenceRig!=='string'||p.referenceRig.length>64))throw new Error('Invalid reference rig fingerprint.');
    p.textureEdits??=[];if(!Array.isArray(p.textureEdits)||p.textureEdits.length>2)throw new Error('Use at most two cloned native texture edits.');
    for(const e of p.textureEdits)if(!e||!int(e.itemId,0,49999)||!['inventory','male','female'].includes(e.variant)||!int(e.sourceId,0,32766)||!int(e.direction,0,4)||!int(e.speed,0,255)||!Array.isArray(e.faces)||e.faces.length>24000||e.faces.some(n=>!int(n,0,100000)))throw new Error('Invalid native texture edit.');
    if(p.nativeSource&&p.loopRange&&(p.loopRange.start!==0||p.loopRange.end!==animationDuration(p)))throw new Error('Weighted curve loop edits require a skeletal sequence writer.');
    return p;
}
export const animationDuration = p => p.frames.reduce((n,f)=>n+f.duration,0);
export function sampleAnimation(p,time) {
    const duration=animationDuration(p),range=p.loopRange??{start:0,end:duration};time=p.loop&&time>=range.end?range.start+(time-range.start)%(range.end-range.start):Math.max(0,Math.min(duration-1,time));
    const starts=[];let start=0;for(const frame of p.frames){starts.push(start);start+=frame.duration;}
    // Each track follows its own keys. A hand key must not restart the leg's easing.
    const pose=p.channels.map((channel,c)=>{
        let previous=0,next=-1;
        for(let i=1;i<p.frames.length;i++)if(!p.frames[i].mask||p.frames[i].mask.includes(c)){if(starts[i]<=time)previous=i;else{next=i;break;}}
        const a=p.frames[previous],b=next>=0?p.frames[next]:p.loop?p.frames[0]:a,end=next>=0?starts[next]:duration;
        const easing=a.easings?.[c]??a.easing;let t=easing==='hold'?0:(time-starts[previous])/Math.max(20,end-starts[previous]);
        if(easing==='smooth')t=t*t*(3-2*t);if(easing==='ease-in')t=t*t;if(easing==='ease-out')t=1-(1-t)*(1-t);
        return a.values[c].map((n,axis)=>{let delta=b.values[c][axis]-n;if(channel.type===2)delta=((delta+128)%256+256)%256-128;return Math.round(n+delta*t);});
    });
    const solo=p.layers?.some(layer=>layer.enabled&&layer.solo);for(const layer of p.layers??[])if(layer.enabled&&(!solo||layer.solo))for(const c of layer.channels)for(let a=0;a<3;a++){let delta=layer.values[c][a]-pose[c][a];if(p.channels[c].type===2)delta=((delta+128)%256+256)%256-128;pose[c][a]=Math.round(pose[c][a]+delta*layer.weight);}
    return pose;
}
export function compileRigAnimation(input) {
    const p=validateAnimationProject(input),duration=animationDuration(p),frames=[],frameLengths=[];
    if(p.nativeSource)return {kind:'native',id:p.sequenceId,baseSequenceId:p.nativeSource.sequenceId,frameLengths:[duration/20],loop:p.loop,priority:p.priority};
    // Keep every authored boundary. Native held keys must round-trip without uniform resampling.
    const range=p.loop&&p.loopRange?p.loopRange:{start:0,end:duration};let step=20;
    const times=(transitions=true)=>{let start=0;const times=new Set([0,range.start]),easing=p.channels.map(()=>p.frames[0].easing);for(const f of p.frames){if(start>=range.end)break;times.add(start);for(const c of f.mask??p.channels.map((_,i)=>i))easing[c]=f.easings?.[c]??f.easing;if(transitions&&easing.some(e=>e!=='hold'))for(let offset=step;offset<f.duration&&start+offset<range.end;offset+=step)times.add(start+offset);start+=f.duration;}return [...times].sort((a,b)=>a-b);};
    if(times(false).length>240)throw new Error('The loop boundary needs an extra native frame. Remove a key before exporting.');
    while(times().length>240)step+=20;
    const boundaries=times();boundaries.forEach((time,i)=>{frames.push(sampleAnimation(p,time));frameLengths.push(((boundaries[i+1]??range.end)-time)/20);});
    return {kind:'rig',id:p.sequenceId,priority:p.priority,loop:p.loop,...(p.loopRange&&p.loop?{loopStart:boundaries.indexOf(range.start)}:{}),channels:p.channels.map(({type,labels})=>({type,labels})),frames,frameLengths};
}
export function newAnimationProject(id,cache,sequenceId,actor,source) {
    return validateAnimationProject({format:ANIMATION_FORMAT,id,name:'Untitled animation',cache,sequenceId,actorKind:actor.actorKind??'player',gender:actor.gender??'male',npcId:actor.npcId??-1,equipment:actor.equipment??Array(14).fill(-1),loop:source.loop??true,priority:source.priority??5,sourceSequenceId:source.sourceSequenceId??-1,...(source.loopRange?{loopRange:source.loopRange}:{}),referenceRig:source.rig?.signature,channels:source.channels,frames:source.frames,...(source.nativeSource?{nativeSource:source.nativeSource}:{})});
}
