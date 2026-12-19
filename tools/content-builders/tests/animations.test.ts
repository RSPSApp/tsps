import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {BuilderCache} from '../cache';
import {makePart,newProject,validateProject} from '../shared/project.mjs';
import {extract} from '../shared/mesh.mjs';
import {compileMotion,sampleVertexFrame,applyJointMotion} from '../shared/motion.mjs';
import {modelVertexOrder} from '../shared/model-codec.mjs';
import {compileProject,pluginZip} from '../export.mjs';
import {planBridge,pickBoundary} from '../shared/sculpt.mjs';
import {assemble,validateMesh} from '../shared/mesh.mjs';
import {SampledAnimationRegistry} from '../../../client/custom/animations/SampledAnimationRegistry';
import {CustomModelRegistry} from '../../../client/custom/items/CustomModelRegistry';
import {NpcType} from '../../../client/rs/config/npctype/NpcType';
import {NpcModelLoader} from '../../../client/rs/config/npctype/NpcModelLoader';
import {registerSampledAnimations,customAnimationRows} from '../../../server/src/main/typescript/elvarg/game/cache/CustomAnimations';
import {getSequenceStall,getSequencePriority} from '../../../server/src/main/typescript/elvarg/game/cache/NpcAnimationScanner';
import {bindPartToSource} from '../shared/npc-design.mjs';
import {animationPlayback} from '../animation-observation.mjs';
test('joint overlays use the posed knee pivot and leave the torso and equipment unchanged',()=>{
    const mesh={vertices:[[0,-10,0],[0,0,0],[0,10,0],[10,10,0],[20,0,0]],skins:[8,34,31,31,50]},frame={vertices:mesh.vertices.map(([x,y,z])=>[x+100,y-50,z])},pose={position:[0,0,0],rotation:[90,0,0],scale:[1,1,1]},layer={labels:[31],pivotLabels:[34],keys:[{time:0,...pose},{time:40,...pose}],interpolation:'smooth'},out=applyJointMotion(mesh,frame,[layer],20);
    assert.deepEqual(out.vertices[0],frame.vertices[0]);assert.deepEqual(out.vertices[4],frame.vertices[4]);assert.ok(Math.abs(out.vertices[2][1]+50)<1e-8);assert.ok(Math.abs(out.vertices[2][2]-10)<1e-8);assert.deepEqual(frame.vertices[2],[100,-40,0],'source clips remain reusable');
});
test('equipment pose offsets rotate at the moving grip before the native weapon joint',()=>{
    const mesh={vertices:[[0,0,0],[10,0,0],[0,10,0]],faces:[[0,1,2,100]],skins:[50,50,50]},source={kind:'npc',id:655,variant:'body',name:'Grip fixture',mesh,fields:{combatLevel:1}};
    const p=newProject('grip-offset','npc',source,{definition:58000,modelBase:1100000,sequenceBase:50000},'fixture'),actor=p.parts[0],item=makePart(source,'body');actor.motion.mode='own';actor.motion.sequences.attack=1;
    bindPartToSource(item,[actor,item],source,{labels:[50],preserveLabels:true});item.equipment={actorPartId:actor.id,handLabel:50,size:1,gripPoint:[0,0,0]};item.motion.mode='follow';item.motion.keys.attack=[{time:0,position:[0,0,0],rotation:[0,0,90],scale:[1,1,1]},{time:40,position:[0,0,0],rotation:[0,0,90],scale:[1,1,1]}];p.parts.push(item);
    actor.motion.roleSettings={attack:{speed:.5}};item.motion.roleSettings={attack:{interpolation:'smooth'}};
    const cache={describe:()=>source,sample:()=>({duration:40,frames:[0,1].map(i=>({duration:20,vertices:mesh.vertices.map(([x,y,z])=>[x+100+i*100,y,z])}))})},clip=compileMotion(validateProject(p),cache,'attack');
    assert.deepEqual(clip.frames[0].vertices.slice(3),[[100,0,0],[100,10,0],[90,0,0]],'a weapon adjustment must not orbit around the unmoving world origin');
    assert.equal(clip.frames[1].vertices[3][0],150,'overriding weapon pose interpolation must retain the body driver’s action speed');
});
test('ground contact translates the complete assembly and long previews retain at least 25 frames per second',()=>{
    const source={kind:'npc',id:655,variant:'body',name:'Grounded fixture',mesh:{vertices:[[0,-10,0],[10,0,0],[0,0,-10]],faces:[[0,1,2,100]],skins:[1,1,1]},fields:{combatLevel:0,size:1}};
    const p=newProject('ground-fit','npc',source,{definition:58000,modelBase:1100000,sequenceBase:50000},'fixture'),part=p.parts[0];part.motion.mode='own';part.motion.sequences.walk=1;p.motionGrounding={walk:{parts:[part.id],mode:'plant',floorY:0}};
    const cache={describe:()=>source,sample:()=>({duration:80,frames:[0,10,30,10].map(y=>({duration:20,vertices:source.mesh.vertices.map(([x,yy,z])=>[x,yy+y,z])}))})},clip=compileMotion(validateProject(p),cache,'walk');
    for(const frame of clip.frames){assert.equal(Math.max(...frame.vertices.map(v=>v[1])),0);assert.equal(frame.vertices[1][1]-frame.vertices[0][1],10,'grounding preserves the assembled body');}
    const playback=animationPlayback({mesh:source.mesh,clip:{duration:5040,frames:[{duration:5040,vertices:source.mesh.vertices}]},loop:true,size:160,view:'back'});assert.ok(playback.times.every((t,i)=>!i||t-playback.times[i-1]<=40));assert.ok(playback.png.includes(Buffer.from('acTL')));
});
test('fitted donor joints rotate the retained geometry offset instead of only translating nearest vertices',()=>{
    const source={kind:'npc',id:655,variant:'body',name:'Joint rotation',mesh:{vertices:[[0,0,0],[10,0,0],[0,10,0]],faces:[[0,1,2,100]],skins:[1,1,1]},fields:{}};
    const p=newProject('rotated-fit','npc',source,{definition:58000,modelBase:1100000,sequenceBase:50000},'fixture'),part=p.parts[0];part.mesh.vertices=part.mesh.vertices.map(v=>v.map(n=>n*2));
    bindPartToSource(part,p.parts,source,{preserveLabels:true,sequences:{attack:1}});
    const cache={describe:()=>source,sample:()=>({duration:40,frames:[{duration:20,vertices:source.mesh.vertices},{duration:20,vertices:source.mesh.vertices.map(([x,y,z])=>[-y,x,z])}]})};
    const clip=compileMotion(p,cache,'attack');assert.deepEqual(clip.frames[1].vertices,[[0,0,0],[0,20,0],[-20,0,0]]);
});
test('cow + goblin arm retains independent attack motion in exported native game models',()=>{
    const cache=new BuilderCache(path.resolve(import.meta.dirname,'../../..'));
    try{
        const nativeSeqCount=cache.counts().seq;const cow=cache.describe('npc',2790),goblin=cache.describe('npc',655),offer=goblin.parts.find(p=>p.name==='Right arm')!;
        const project=newProject('axe-cow','npc',cow,{definition:58000,modelBase:1100000,sequenceBase:50000},cache.info.name);
        const arm=makePart(goblin,'body',offer.key);arm.mesh=extract(goblin.mesh,offer.faces);arm.mesh.vertices=arm.mesh.vertices.map(v=>v.map((n,a)=>n-offer.pivot[a]));arm.donorPivot=[...offer.pivot];arm.parentId=project.parts[0].id;arm.position=[45,-85,0];arm.motion.mode='own';arm.motion.sequences=newProject('donor','npc',goblin,project.ids,cache.info.name).animations;project.parts.push(arm);
        const normalized=validateProject(project),clip=compileMotion(normalized,cache,'attack');assert.ok(clip);assert.notDeepEqual(clip.frames[0].vertices.slice(cow.mesh.vertices.length),clip.frames.at(-1).vertices.slice(cow.mesh.vertices.length),'arm deforms during its own attack');
        const still=structuredClone(normalized);still.parts[1].motion.mode='still';const host=compileMotion(still,cache,'attack');assert.ok(clip.frames.some((frame,i)=>frame.vertices.slice(cow.mesh.vertices.length).some((v,j)=>Math.hypot(...v.map((n,a)=>n-host.frames[Math.min(i,host.frames.length-1)].vertices[cow.mesh.vertices.length+j][a]))>8)),'own attack differs from following the cow');
        const compiled=compileProject(normalized,cache);assert.ok(pluginZip(compiled).length>0);assert.equal(compiled.content.animations.attack,50003);assert.equal(compiled.content.definition.fields.idleSeqId,50000);
        registerSampledAnimations(compiled.content.animationRows,'test:axe-cow',cache.counts().seq,()=>false);assert.equal(getSequencePriority(50003),0);assert.ok(getSequenceStall(50003).ticks>0);assert.ok(customAnimationRows().length);
        for(const row of compiled.content.models)CustomModelRegistry.register(row);
        const rows=compiled.content.animationRows.filter(row=>row.id===50003);for(const row of [...rows].reverse())SampledAnimationRegistry.accept(row);
        const factory=(cache as any).factory,loader=new NpcModelLoader(factory.getNpcTypeLoader(),factory.getModelLoader(),factory.getTextureLoader(),factory.getSeqTypeLoader(),factory.getSeqFrameLoader(),factory.getSkeletalSeqLoader(),{} as any),type=new NpcType(58000,cache.info);type.modelIds=[1100000];
        const order=modelVertexOrder(clip.mesh),first=loader.getModel(type,50003,0)!,last=loader.getModel(type,50003,rows[0].frameLengths.length-1)!;
        assert.equal(first.verticesCount,order.length,'single custom model keeps coincident donor vertices');
        for(let i=0;i<order.length;i++){assert.deepEqual([first.verticesX[i],first.verticesY[i],first.verticesZ[i]],clip.frames[0].vertices[order[i]]);assert.deepEqual([last.verticesX[i],last.verticesY[i],last.verticesZ[i]],clip.frames.at(-1).vertices[order[i]]);}
        assert.throws(()=>registerSampledAnimations(compiled.content.animationRows,'different-owner',nativeSeqCount,()=>false),/another package/);
        SampledAnimationRegistry.clear();assert.equal(SampledAnimationRegistry.get(50003),undefined,'disconnect clears sampled animation assets');
        const authored=structuredClone(normalized);authored.parts[0].motion.mode='still';authored.parts[1].motion.mode='still';authored.parts[1].motion.keys.attack=[{time:0,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]},{time:400,position:[0,0,0],rotation:[70,0,0],scale:[1,1,1]},{time:800,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]}];
        const custom=compileProject(authored,cache);assert.ok(custom.content.animationRows.some(row=>row.id===50003),'a wholly authored movement exports without a native sequence');
    }finally{SampledAnimationRegistry.clear();CustomModelRegistry.clear();cache.close();}
});

test('bridges stay on independent animated endpoints through validation, save JSON and compiled game transport',()=>{
    const cache=new BuilderCache(path.resolve(import.meta.dirname,'../../..'));
    try{
        const source={kind:'npc',id:655,variant:'body',name:'Joined pieces',fields:{combatLevel:1},mesh:{vertices:[[0,0,0],[0,10,0],[-10,0,0]],faces:[[0,1,2,32000]],skins:[0,0,0]}};
        const project=newProject('moving-connection','npc',source,{definition:58000,modelBase:1100000,sequenceBase:50000},cache.info.name);
        project.animations={idle:-1,walk:-1,run:-1,attack:-1,block:-1,death:-1};
        const body=project.parts[0],head=makePart({...source,mesh:{...source.mesh,vertices:[[10,0,0],[10,10,0],[20,0,0]],faces:[[0,2,1,32000]]}},'body');
        body.motion.mode='still';head.motion.mode='still';head.motion.keys.attack=[{time:0,position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]},{time:400,position:[0,0,20],rotation:[0,0,0],scale:[1,1,1]}];project.parts.push(head);
        const a=pickBoundary(project.parts,{partId:body.id,faceId:0,point:[0,5,0]},{opening:false}),b=pickBoundary(project.parts,{partId:head.id,faceId:0,point:[10,5,0]},{opening:false});
        project.parts.push(planBridge(project.parts,a,b).part);
        const normalized=validateProject(JSON.parse(JSON.stringify(project))),clip=compileMotion(normalized,cache,'attack'),start=body.mesh.vertices.length+head.mesh.vertices.length;
        validateMesh(assemble(normalized.parts,'body'));
        for(const frame of clip.frames)normalized.parts[2].mesh.vertexLinks.forEach((ref,i)=>{const index=ref.partId===body.id?ref.vertex:body.mesh.vertices.length+ref.vertex;assert.deepEqual(frame.vertices[start+i],frame.vertices[index]);});
        assert.notDeepEqual(clip.frames[0].vertices.slice(start),clip.frames.at(-1).vertices.slice(start),'moving endpoint actually moves');
        const exported=compileProject(normalized,cache);assert.ok(exported.content.animationRows.some(row=>row.id===50003));assert.ok(pluginZip(exported).length);
        const missing=structuredClone(normalized);missing.parts.splice(1,1);assert.throws(()=>validateProject(missing),/endpoint/);
        const collapsed=structuredClone(normalized);collapsed.parts[1].position=[-10,0,0];assert.throws(()=>validateProject(collapsed),/collapsed/);
    }finally{cache.close();}
});

 test('native sampling interpolates poses, holds one-shot endings and bounds a death terminal hold',()=>{
    const clip={duration:400400,frames:[{duration:200,vertices:[[0,0,0]]},{duration:200,vertices:[[100,0,0]]},{duration:400000,vertices:[[0,50,0]]}]};
    assert.deepEqual(sampleVertexFrame(clip,100,false).vertices,[[50,0,0]],'mid-key motion must interpolate rather than hold and jump');
    assert.deepEqual(sampleVertexFrame(clip,300,false).vertices,[[50,25,0]]);assert.deepEqual(sampleVertexFrame(clip,500000,false).vertices,[[0,50,0]],'one-shot motion must hold its terminal pose');
    const source={kind:'npc',id:655,variant:'body',name:'Death fixture',mesh:{vertices:[[0,0,0],[10,0,0],[0,-10,0]],faces:[[0,2,1,100]],skins:[1,1,1]},fields:{}};
    const p=newProject('terminal-hold','npc',source,{definition:58000,modelBase:1100000,sequenceBase:50000},'fixture');p.settings.deathTicks=4;p.parts[0].motion.mode='own';p.parts[0].motion.sequences.death=1;
    const frames=clip.frames.map(f=>({...f,vertices:source.mesh.vertices.map(v=>v.map((n,a)=>n+f.vertices[0][a]))})),cache={describe:()=>source,sample:()=>({...clip,frames})};
    const compiled=compileMotion(p,cache,'death');assert.equal(compiled.duration,2400);assert.equal(compiled.frames.reduce((n,f)=>n+f.duration,0),2400);assert.deepEqual(compiled.frames.at(-1).vertices[0],[0,50,0]);
 });
