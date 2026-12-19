const mean=points=>points.length?[0,1,2].map(a=>points.reduce((n,v)=>n+v[a],0)/points.length):[0,0,0];
const distance=(a,b)=>Math.hypot(...a.map((n,i)=>n-b[i]));
export function rigFingerprint(channels){let n=2166136261;for(const c of JSON.stringify(channels.map(({type,labels})=>({type,labels}))))n=Math.imul(n^c.charCodeAt(0),16777619);return (n>>>0).toString(16);}
/** Overlay only: never invent conventional bone parenting for overlapping native operations. */
export function describeAnimationRig(mesh,channels){
    const all=mesh.vertices,ys=all.map(v=>v[1]),height=Math.max(1,Math.max(...ys)-Math.min(...ys)),middle=mean(all),seen=new Set(),joints=[];
    let pivot=-1;
    channels.forEach((c,channel)=>{
        if(c.type===0)pivot=channel;
        if(c.type!==2)return;
        const vertices=all.flatMap((_,i)=>c.labels.includes(mesh.skins?.[i])?[i]:[]);if(!vertices.length)return;
        const signature=vertices.join(',');if(seen.has(signature))return;seen.add(signature);
        const points=vertices.map(i=>all[i]),centre=mean(points),pivotLabels=channels[pivot]?.labels??[],pivotVertices=all.flatMap((_,i)=>pivotLabels.includes(mesh.skins?.[i])?[i]:[]),origin=pivotVertices.length?mean(pivotVertices.map(i=>all[i])):centre;
        const tipVertices=[...vertices].sort((a,b)=>distance(all[b],origin)-distance(all[a],origin)).slice(0,Math.max(1,Math.ceil(points.length*.12))),tip=mean(tipVertices.map(i=>all[i]));
        const side=centre[0]<middle[0]-height*.035?'Left':centre[0]>middle[0]+height*.035?'Right':'';
        const nearFloor=Math.max(...points.map(v=>v[1]))>Math.max(...ys)-height*.18,share=vertices.length/all.length;
        let part=share>.92?'Root':share>.35?'Torso':nearFloor?'Leg':!side&&centre[1]<Math.min(...ys)+height*.25?'Head':side?'Arm':'Body';
        const name=part==='Root'?'Whole body':`${side} ${part.toLowerCase()}`.trim();
        joints.push({id:`joint-${channel}`,channel,pivot,name,side,part,vertices,pivotVertices,tipVertices,origin,tip,centre,parent:null,mirror:null});
    });
    for(const j of joints){
        const parents=joints.filter(p=>p!==j&&p.vertices.length>j.vertices.length&&j.vertices.every(v=>p.vertices.includes(v))).sort((a,b)=>a.vertices.length-b.vertices.length);
        j.parent=parents[0]?.id??null;
        if(j.side){const reflected=[-j.centre[0],j.centre[1],j.centre[2]],candidates=joints.filter(p=>p.side&&p.side!==j.side&&p.part===j.part&&Math.abs(p.vertices.length-j.vertices.length)<Math.max(15,j.vertices.length*.5)).sort((a,b)=>distance(a.centre,reflected)-distance(b.centre,reflected));if(candidates[0]&&distance(candidates[0].centre,reflected)<height*.2)j.mirror=candidates[0].id;}
    }
    const order=['Root','Torso','Head','Arm','Leg','Body'];joints.sort((a,b)=>order.indexOf(a.part)-order.indexOf(b.part)||a.side.localeCompare(b.side)||b.vertices.length-a.vertices.length||a.channel-b.channel);
    const duplicates=new Map();for(const j of joints){const count=(duplicates.get(j.name)??0)+1;duplicates.set(j.name,count);if(count>1)j.name+=` ${count}`;}
    return {signature:rigFingerprint(channels),joints,notes:'Inferred names and hierarchy are guides. Native group order and pivots remain authoritative.'};
}
const sin=Array.from({length:2048},(_,i)=>Math.trunc(Math.sin(i*Math.PI/1024)*65536)),cos=Array.from({length:2048},(_,i)=>Math.trunc(Math.cos(i*Math.PI/1024)*65536));
/** Integer operations match Model.transform0. The server verifies preview/export parity. */
export function evaluateClassicPose(mesh,channels,values){
    const vertices=mesh.vertices.map(v=>[...v]),alpha=[...(mesh.alpha??mesh.faces.map(()=>0))],faces=mesh.faces.map(f=>[...f]),groups=[],faceGroups=[];let origin=[0,0,0];
    (mesh.skins??[]).forEach((label,i)=>{if(label>=0)(groups[label]??=[]).push(i);});(mesh.faceLabels??[]).forEach((label,i)=>{if(label>=0)(faceGroups[label]??=[]).push(i);});
    channels.forEach((c,index)=>{
        const [tx,ty,tz]=values[index],ids=c.labels.flatMap(label=>groups[label]??[]);
        if(c.type===0){origin=mean(ids.map(i=>vertices[i])).map((n,a)=>(n|0)+values[index][a]);return;}
        if(c.type===5||c.type===7){for(const label of c.labels)for(const f of faceGroups[label]??[]){if(c.type===5)alpha[f]=Math.max(0,Math.min(255,alpha[f]+tx*8));else{const colour=faces[f][3],h=(((colour>>10)+tx)&63),s=Math.max(0,Math.min(7,((colour>>7)&7)+ty)),l=Math.max(0,Math.min(127,(colour&127)+tz));faces[f][3]=(h<<10)+(s<<7)+l;}}return;}
        for(const i of ids){const v=vertices[i];if(c.type===1){v[0]+=tx;v[1]+=ty;v[2]+=tz;continue;}let [x,y,z]=v.map((n,a)=>n-origin[a]);
            if(c.type===2){const ax=(tx&255)*8,ay=(ty&255)*8,az=(tz&255)*8;let t;if(az){t=(sin[az]*y+cos[az]*x)>>16;y=(cos[az]*y-sin[az]*x)>>16;x=t;}if(ax){t=(cos[ax]*y-sin[ax]*z)>>16;z=(sin[ax]*y+cos[ax]*z)>>16;y=t;}if(ay){t=(sin[ay]*z+cos[ay]*x)>>16;z=(cos[ay]*z-sin[ay]*x)>>16;x=t;}}
            else if(c.type===3){x=x*tx/128|0;y=y*ty/128|0;z=z*tz/128|0;}vertices[i]=[x+origin[0],y+origin[1],z+origin[2]];
        }
    });return {...mesh,vertices,alpha,faces};
}
export function jointPosition(joint,mesh,tip=false){const ids=tip?joint.tipVertices:joint.pivotVertices;return ids?.length?mean(ids.map(i=>mesh.vertices[i])):joint.origin;}
export function mirrorPose(values,rig,channels=null,editedChannels=null){
    const count=values.length,map=Array.from({length:count},(_,i)=>i),claimed=new Set(),pairs=new Set();
    for(const joint of rig.joints){
        const other=rig.joints.find(j=>j.id===joint.mirror);
        if(!other||other.mirror!==joint.id||pairs.has(other.id))continue;
        pairs.add(joint.id);pairs.add(other.id);
        if(!channels){map[joint.channel]=other.channel;map[other.channel]=joint.channel;continue;}
        const a=channels[joint.channel].labels,b=channels[other.channel].labels;
        for(const type of [0,1,2,3]){
            const indices=labels=>channels.flatMap((c,i)=>c.type===type&&c.labels.length===labels.length&&c.labels.every(n=>labels.includes(n))?[i]:[]);
            const left=indices(a),right=indices(b);
            for(let n=0;n<Math.min(left.length,right.length);n++){const x=left[n],y=right[n];if(claimed.has(x)||claimed.has(y))continue;map[x]=y;map[y]=x;claimed.add(x);claimed.add(y);}
        }
    }
    return values.map((_,i)=>{if(editedChannels&&(map[i]===i||!editedChannels.includes(map[i])))return [...values[i]];const v=values[map[i]],type=channels?.[i].type??2;return type===2?[v[0],-v[1],-v[2]]:type===0||type===1?[-v[0],v[1],v[2]]:[...v];});
}
