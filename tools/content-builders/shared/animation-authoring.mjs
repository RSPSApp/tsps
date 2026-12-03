import {sampleAnimation,animationDuration,defaultTransform,validateAnimationProject} from './animation-project.mjs';
import {evaluateClassicPose,jointPosition,mirrorPose,rigFingerprint} from './animation-rig.mjs';
export const MOTION_PRESETS={wave:'Wave',swing:'Swing',rotate:'Rotate',float:'Float',bounce:'Bounce',breathe:'Breathe','follow-through':'Follow through'};
export function insertKey(p,time,channels=null){
    time=Math.max(0,Math.min(animationDuration(p)-20,Math.round(time/20)*20));let index=0,offset=time;
    while(index<p.frames.length-1&&offset>=p.frames[index].duration)offset-=p.frames[index++].duration;
    if(!offset){if(p.frames[index].mask&&channels)p.frames[index].mask=[...new Set([...p.frames[index].mask,...channels])];else if(channels===null)delete p.frames[index].mask;return index;}
    const values=sampleAnimation({...p,layers:[]},time),frame=p.frames[index],remaining=frame.duration-offset;
    frame.duration=offset;p.frames.splice(index+1,0,{duration:remaining,easing:frame.easing,...(frame.easings?{easings:{...frame.easings}}:{}),values,...(channels===null?{}:{mask:[...new Set(channels)]})});return index+1;
}
export function applyPose(p,pose,index,mask=null){if(pose.signature&&pose.signature!==rigFingerprint(p.channels))throw new Error('This pose uses a different native rig. Map its groups before applying it.');const channels=mask??pose.channels??p.channels.map((_,i)=>i);for(const c of channels)p.frames[index].values[c]=[...pose.values[c]];if(p.frames[index].mask)p.frames[index].mask=[...new Set([...p.frames[index].mask,...channels])];}
export function retimeAnimation(p,duration){
    duration=Math.round(duration/20)*20;if(duration<p.frames.length*20||duration>30000)throw new Error(`Use ${p.frames.length*20} to 30000 ms so every key has a native frame.`);
    const old=animationDuration(p),durations=p.frames.map(f=>Math.max(20,Math.floor(f.duration*duration/old/20)*20));
    let difference=duration-durations.reduce((a,b)=>a+b,0),i=0;
    while(difference){const at=i++%durations.length;if(difference>0){durations[at]+=20;difference-=20;}else if(durations[at]>20){durations[at]-=20;difference+=20;}}
    p.frames.forEach((f,i)=>f.duration=durations[i]);if(p.loopRange){p.loopRange.start=Math.round(p.loopRange.start*duration/old/20)*20;p.loopRange.end=Math.round(p.loopRange.end*duration/old/20)*20;}for(const m of p.markers??[])m.time=Math.min(duration,Math.round(m.time*duration/old/20)*20);
}
export function applyMotionPreset(p,channels,{type='swing',intensity=24,cycles=1,phase=0,axis=0,delay=0}={}){
    if(!Object.hasOwn(MOTION_PRESETS,type))throw new Error('Choose a motion preset.');
    const duration=animationDuration(p),base=structuredClone(p.frames[0].values),count=Math.min(Math.floor(duration/20),120,Math.max(8,Math.ceil(cycles*16))),next=structuredClone(p),all=p.channels.map((_,i)=>i);
    // Replace only the requested tracks. Other keys and their easing keep their original times.
    next.frames.forEach((f,i)=>{if(i)f.mask=(f.mask??all).filter(c=>!channels.includes(c));});
    for(let i=0;i<count;i++){
        const time=Math.min(duration-20,Math.round(i*duration/count/20)*20),index=insertKey(next,time,channels),frame=next.frames[index],t=time/duration;frame.easings??={};
        channels.forEach((c,j)=>{const angle=(t*cycles+phase-j*delay)*Math.PI*2,amount=type==='rotate'?t*256*cycles:type==='bounce'?Math.abs(Math.sin(angle))*intensity:Math.sin(angle)*intensity;
            frame.values[c]=[...base[c]];frame.values[c][axis]=Math.round(base[c][axis]+amount);frame.easings[c]='smooth';
        });
    }
    validateAnimationProject(next);p.frames=next.frames;
}
/** Coordinate descent over the selected native operations. No invented weighted skeleton. */
export function solveJointTarget(mesh,p,values,rig,joint,target,{iterations=8,lockFeet=false,bothHands=false}={}){
    const result=structuredClone(values),chain=[joint],seen=new Set([joint.id]);let parent=rig.joints.find(j=>j.id===joint.parent);
    while(parent&&chain.length<3&&!seen.has(parent.id)){chain.push(parent);seen.add(parent.id);parent=rig.joints.find(j=>j.id===parent.parent);}
    const feet=lockFeet?rig.joints.filter(j=>j.part==='Leg'&&j.id!==joint.id):[],initial=evaluateClassicPose(mesh,p.channels,values),anchors=feet.map(j=>jointPosition(j,initial,true));
    const error=()=>{const posed=evaluateClassicPose(mesh,p.channels,result),point=jointPosition(joint,posed,true);let sum=point.reduce((n,v,a)=>n+(v-target[a])**2,0);feet.forEach((j,i)=>{const v=jointPosition(j,posed,true);sum+=v.reduce((n,c,a)=>n+(c-anchors[i][a])**2,0)*2;});return sum;};
    for(let pass=0;pass<iterations;pass++)for(const j of chain)for(let axis=0;axis<3;axis++){
        const before=result[j.channel][axis],step=Math.max(1,Math.round(8*(1-pass/iterations)));let best=before,score=error();
        for(const sign of [-1,1]){result[j.channel][axis]=before+step*sign;const e=error();if(e<score){best=result[j.channel][axis];score=e;}}result[j.channel][axis]=best;
    }
    if(bothHands&&joint.part==='Arm'){
        const other=rig.joints.find(j=>j.id===joint.mirror)??rig.joints.find(j=>j.part==='Arm'&&j.side&&j.side!==joint.side);
        if(other){const old=jointPosition(joint,initial,true),anchor=jointPosition(other,initial,true),otherTarget=anchor.map((n,a)=>n+target[a]-old[a]);return solveJointTarget(mesh,p,result,rig,other,otherTarget,{iterations:Math.max(2,Math.floor(iterations/2)),lockFeet,bothHands:false});}
    }
    return result;
}
export function animationIssues(p,mesh,rig){
    const issues=[],labels=new Set(mesh.skins??[]),faceLabels=new Set(mesh.faceLabels??[]),duration=animationDuration(p);
    p.channels.forEach((c,channel)=>{if(c.type!==0&&c.labels.length&&!c.labels.some(n=>(c.type>=5?faceLabels:labels).has(n)))issues.push({severity:'warning',channel,message:`${c.name} has no visible groups in this preview. It may belong to hidden equipment.`});if(c.type===3&&p.frames.some(f=>f.values[channel].some(n=>n<=0)))issues.push({severity:'warning',channel,message:`${c.name} has zero or negative scale. Inspect the intended collapse or mirrored geometry.`});});
    if(p.loopRange&&p.loopRange.end<duration)issues.push({severity:'warning',time:p.loopRange.end,message:'The compiled loop ends before the final editor key. Trailing keys remain in the project and are excluded from the looping sequence.'});
    if(p.loop){const a=sampleAnimation(p,p.loopRange?.start??0),b=sampleAnimation(p,(p.loopRange?.end??duration)-20);let largest=0,channel=0;for(let c=0;c<a.length;c++)for(let axis=0;axis<3;axis++){let delta=Math.abs(a[c][axis]-b[c][axis]);if(p.channels[c].type===2)delta=Math.min(delta%256,256-delta%256);if(delta>largest){largest=delta;channel=c;}}if(largest>8)issues.push({severity:'warning',channel,key:p.frames.length-1,message:'The loop endpoints differ. Inspect the last-to-first transition.'});}
    const end=p.frames.reduce((n,f)=>n+f.duration,0);for(const m of p.markers??[])if(m.type==='impact'&&m.time%600)issues.push({severity:'info',time:m.time,message:`${m.name||'Impact'} is between server ticks. Gameplay timing remains server-controlled.`});
    if(p.frames.filter(f=>f.easing!=='hold').reduce((n,f)=>n+Math.ceil(f.duration/20),0)+p.frames.filter(f=>f.easing==='hold').length>240)issues.push({severity:'warning',message:'Native export must use fewer transition samples to stay within 240 frames. Every key boundary is retained.'});
    if(rig.joints.length<2)issues.push({severity:'warning',message:'This rig has few independent groups. Use the advanced group controls to configure it.'});
    return issues;
}
export {mirrorPose};
