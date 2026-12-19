import {Viewport} from '/viewport.mjs';
import {drawGizmo,pickGizmo,gizmoDelta} from '/gizmo.mjs';
import {sampleAnimation,animationDuration} from '/shared/animation-project.mjs';
import {evaluateClassicPose,jointPosition} from '/shared/animation-rig.mjs';
import {solveJointTarget} from '/shared/animation-authoring.mjs';
const previewMeshes = new WeakMap();

function previewMesh(mesh) {
    if (previewMeshes.has(mesh)) return previewMeshes.get(mesh);

    // Some cache models carry their bounds as two rings of unbound corner triangles.
    // Match the complete marker layout and preserve the face and vertex indices for posing.
    const markerColour = 38119;
    const planes = new Map([[0, []], [-256, []]]);
    mesh.faces.forEach((face, index) => {
        if (face[3] !== markerColour || (mesh.textures?.[index] ?? -1) >= 0) return;
        const indices = face.slice(0, 3);
        if (!indices.every(vertex => [-1, 255].includes(mesh.skins?.[vertex] ?? -1) && !mesh.bones?.[vertex]?.length)) return;
        const points = indices.map(vertex => mesh.vertices[vertex]);
        const corner = points.find(([x, y, z]) => planes.has(y) && Math.abs(x) === 64 && Math.abs(z) === 64);
        if (!corner) return;
        const [x, y, z] = corner;
        const hasPoint = (px, pz) => points.some(([vx, vy, vz]) => vx === px && vy === y && vz === pz);
        if (hasPoint(x, Math.sign(z) * 44) && hasPoint(Math.sign(x) * 44, z)) {
            planes.get(y).push({index, corner: `${x},${z}`});
        }
    });
    const rings = [...planes.values()];
    if (!rings.every(faces => faces.length === 4 && new Set(faces.map(face => face.corner)).size === 4)) {
        previewMeshes.set(mesh, mesh);
        return mesh;
    }
    const renderTypes = mesh.renderTypes?.slice() ?? Array(mesh.faces.length).fill(0);
    for (const {index} of rings.flat()) renderTypes[index] = 2;
    const visibleMesh = {...mesh, renderTypes};
    previewMeshes.set(mesh, visibleMesh);
    return visibleMesh;
}

export function createAnimationStage({state,$,selected,selectJoint,beginPose,updatePose,endPose,status}){
    let mesh=null,rig=null,posed=null,drag=null,handles=[],source=null,target=null,lastPosed=-1;const effects=new Map();
    const view=new Viewport($('view'));view.gizmo=false;view.outline=false;view.gridStep=128;
    const rawDraw=view.draw.bind(view);
    const values=()=>state.working??(state.project?sampleAnimation(state.project,state.cursor):null);
    function render(){
        if(!mesh||!state.project||state.project.nativeSource)return;
        posed=evaluateClassicPose(mesh,state.project.channels,values());
        const items=[{id:'actor',mesh:posed}];
        if($('onion').checked){const duration=animationDuration(state.project);for(const offset of Array.from({length:Math.max(1,Math.min(4,Number($('onion-count').value)||1))},(_,i)=>(i+1)*200).flatMap(n=>[-n,n])){const ghost=evaluateClassicPose(mesh,state.project.channels,sampleAnimation(state.project,Math.max(0,Math.min(duration-20,state.cursor+offset))));items.unshift({id:`ghost-${offset}`,mesh:{...ghost,alpha:ghost.faces.map((_,i)=>Math.round(255-(255-ghost.alpha[i])*Number($('onion-opacity').value)))},reference:true,opacity:1});}}
        if($('compare').checked&&source){let time=state.cursor%source.frames.reduce((n,f)=>n+f.duration,0),frame=source.frames[0];for(const f of source.frames){frame=f;if(time<f.duration)break;time-=f.duration;}items.push({id:'comparison',mesh:{...source.mesh,vertices:frame.vertices.map(v=>[v[0]+180,v[1],v[2]])},reference:true});}
        if($('dummy').checked&&target)items.push({id:'target',mesh:{...target,vertices:target.vertices.map(v=>[v[0]+165,v[1],v[2]])},reference:true});
        for(const marker of state.project.markers??[])if(marker.type==='graphic'&&marker.assetId>=0&&effects.has(marker.assetId)){
            const effect=effects.get(marker.assetId),elapsed=state.cursor-marker.time,total=effect.frames?.reduce((n,f)=>n+f.duration,0)??600;if(elapsed<0||elapsed>=total)continue;
            let time=elapsed,frame=effect.frames?.[0];for(const f of effect.frames??[]){frame=f;if(time<f.duration)break;time-=f.duration;}
            const joint=selected(),anchor=marker.attachment==='target'?[165,0,0]:['hand','tip'].includes(marker.attachment)&&joint?jointPosition(joint,posed,true):[0,0,0];
            items.push({id:`cue-${marker.id}`,mesh:{...effect.mesh,...frame,vertices:(frame?.vertices??effect.mesh.vertices).map(v=>v.map((n,a)=>n+anchor[a]))},reference:true});
        }
        view.setItems(items);lastPosed=state.cursor;
    }
    function overlays(){
        if(!state.rig||!rig||!posed||state.project?.nativeSource)return;
        const ctx=view.ctx,active=selected();
        if($('trails').checked&&active){const duration=animationDuration(state.project),points=[];for(let i=0;i<24;i++){const pose=evaluateClassicPose(mesh,state.project.channels,sampleAnimation(state.project,i*duration/24));points.push(view.project(jointPosition(active,pose,true)));}ctx.save();ctx.strokeStyle='#e2ac75';ctx.lineWidth=2;ctx.setLineDash([3,4]);ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.stroke();ctx.restore();}
        if(!$('skeleton').checked)return;
        ctx.save();ctx.lineCap='round';
        for(const j of rig.joints){const chosen=state.joints.has(j.id),point=view.project(jointPosition(j,posed)),tip=view.project(jointPosition(j,posed,true));ctx.strokeStyle=chosen?'#f5d48c':'#bbc8aa88';ctx.lineWidth=chosen?3:1.5;ctx.beginPath();ctx.moveTo(point[0],point[1]);ctx.lineTo(tip[0],tip[1]);ctx.stroke();ctx.beginPath();ctx.arc(tip[0],tip[1],chosen?6:4,0,Math.PI*2);ctx.fillStyle=chosen?'#f5d48c':'#273a3f';ctx.fill();ctx.stroke();}
        if(active){const point=view.project(jointPosition(active,posed,true));ctx.font='12px system-ui';ctx.fillStyle='#f5e3b6';ctx.strokeStyle='#16252d';ctx.lineWidth=4;ctx.strokeText(active.name,point[0]+10,point[1]-10);ctx.fillText(active.name,point[0]+10,point[1]-10);}
        ctx.restore();
        handles=active&&state.tool!=='ik'?drawGizmo(view,{origin:jointPosition(active,posed),directions:[[1,0,0],[0,1,0],[0,0,1]],partId:active.id,mode:state.tool}):[];
    }
    view.draw=time=>{if(state.playing&&!state.project?.nativeSource&&lastPosed!==state.cursor)render();rawDraw(time);overlays();};
    const point=e=>{const r=$('view').getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];};
    function hitJoint(e){if(!rig||!posed||!$('skeleton').checked)return null;const [x,y]=point(e);return rig.joints.map(j=>({j,p:view.project(jointPosition(j,posed,true))})).filter(({p})=>Math.hypot(p[0]-x,p[1]-y)<13).sort((a,b)=>Math.hypot(a.p[0]-x,a.p[1]-y)-Math.hypot(b.p[0]-x,b.p[1]-y))[0]?.j??null;}
    $('view').addEventListener('pointerdown',e=>{
        if(e.button!==0||!state.project||!state.rig||state.project.nativeSource||e.shiftKey&&!hitJoint(e))return;
        const pt=point(e),handle=pickGizmo(handles,...pt),joint=handle?rig.joints.find(j=>j.id===handle.partId):hitJoint(e);if(!joint)return;
        e.preventDefault();e.stopImmediatePropagation();selectJoint(joint.id,e.shiftKey);if(state.tool!=='ik'&&state.editChannel(joint,state.tool)===null)return;const before=beginPose();
        drag={joint,handle,before,start:[e.clientX,e.clientY],endpoint:jointPosition(joint,posed,true),values:structuredClone(values())};$('view').setPointerCapture(e.pointerId);
    },true);
    $('view').addEventListener('pointermove',e=>{
        if(!drag)return;e.preventDefault();e.stopImmediatePropagation();const dx=e.clientX-drag.start[0],dy=e.clientY-drag.start[1];let result=structuredClone(drag.values);
        if(state.tool==='ik'){
            const units=view.distance/Math.max(1,view.height*1.25),cy=Math.cos(view.yaw),sy=Math.sin(view.yaw),sp=Math.sin(view.pitch),cp=Math.cos(view.pitch),delta=[dx*cy+dy*sp*sy,dy*cp,-dx*sy+dy*sp*cy].map(n=>n*units),target=drag.endpoint.map((n,a)=>n+delta[a]);
            result=solveJointTarget(mesh,state.project,result,rig,drag.joint,target,{iterations:4,lockFeet:$('lock-feet').checked,bothHands:$('both-hands').checked});
        }else if(drag.handle){const delta=gizmoDelta(drag.handle,dx,dy),channel=state.editChannel(drag.joint,state.tool);
            if(state.tool==='rotate')result[channel][drag.handle.axis]=Math.round(drag.values[channel][drag.handle.axis]+delta.angle*256/360);
            else if(state.tool==='move')result[channel]=drag.values[channel].map((n,a)=>Math.round(n+delta.movement[a]));
            else result[channel][drag.handle.axis]=Math.max(1,Math.round(drag.values[channel][drag.handle.axis]*delta.factor));
        }else{const channel=drag.joint.channel;result[channel][2]=Math.round(drag.values[channel][2]+dx*.25);result[channel][0]=Math.round(drag.values[channel][0]+dy*.25);}
        updatePose(result,{mirror:$('mirror').checked,channels:result.flatMap((v,c)=>v.some((n,a)=>n!==drag.values[c][a])?[c]:[])});render();
    },true);
    const finish=e=>{if(!drag)return;e.stopImmediatePropagation();const changed=Math.hypot(e.clientX-drag.start[0],e.clientY-drag.start[1])>2;endPose(drag.before,e.type==='pointercancel'||!changed);drag=null;render();};
    $('view').addEventListener('pointerup',finish,true);$('view').addEventListener('pointercancel',finish,true);
    for(const id of ['skeleton','wire','rig','onion','onion-opacity','onion-count','trails','dummy','compare'])$(id).oninput=()=>{view.wire=$('wire').checked;view.rig=$('rig').checked;render();view.dirty=true;};
    for(const b of document.querySelectorAll('[data-camera]'))b.onclick=()=>{const [yaw,pitch]={front:[0,0],side:[Math.PI/2,0],back:[Math.PI,0],top:[0,1.3]}[b.dataset.camera];view.yaw=yaw;view.pitch=pitch;view.dirty=true;};
    $('fit').onclick=()=>view.fit();$('game-scale').onclick=()=>{view.distance=850;view.pitch=.4;view.yaw=.65;view.dirty=true;};
    $('rest').onclick=()=>{if(mesh){view.setItems([{id:'rest',mesh}]);$('preview-label').textContent='Rest pose. Scrub or edit to return to the clip.';}};
    return {view,render,get mesh(){return mesh;},get rig(){return rig;},get posed(){return posed;},load(data,fit=true){mesh=previewMesh(data.mesh);rig=data.rig;posed=mesh;if(state.project.nativeSource)view.setItems([{id:'rest',mesh}]);else render();if(fit)view.fit();},setSource(clip){source=clip?{...clip,mesh:previewMesh(clip.mesh)}:null;if(source)render();},setTarget(mesh){target=previewMesh(mesh);render();},setEffect(id,clip){effects.set(id,clip);while(effects.size>8)effects.delete(effects.keys().next().value);render();},showNative(clip,time=0,playing=false,speed=1){clip={...clip,mesh:previewMesh(clip.mesh)};view.setItems([{id:'native',mesh:clip.mesh}]);if(playing)view.animation={...clip,frames:clip.frames.map(f=>({...f,duration:f.duration/speed})),start:performance.now()-time/speed};else {let cursor=time,frame=clip.frames[0];for(const f of clip.frames){frame=f;if(cursor<f.duration)break;cursor-=f.duration;}view.setItems([{id:'native',mesh:{...clip.mesh,...frame}}]);}view.dirty=true;},focus(){const j=selected();if(j&&posed){view.target=jointPosition(j,posed,true);view.distance=250;view.dirty=true;}}};
}
