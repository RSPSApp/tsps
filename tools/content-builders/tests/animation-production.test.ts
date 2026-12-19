import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
import {BuilderCache} from '../cache';
import {newAnimationProject,compileRigAnimation,sampleAnimation,animationDuration,validateAnimationProject} from '../shared/animation-project.mjs';
import {insertKey,retimeAnimation,applyMotionPreset,applyPose,solveJointTarget} from '../shared/animation-authoring.mjs';
import {evaluateClassicPose,jointPosition,rigFingerprint,mirrorPose} from '../shared/animation-rig.mjs';
import {compileAnimation,animationStagingZip} from '../animation-export.mjs';
import {RigAnimationRegistry} from '../../../client/custom/animations/RigAnimationRegistry';
import {CustomAnimationRegistry} from '../../../client/custom/animations/CustomAnimationRegistry';
import {CustomSeqTypeLoader} from '../../../client/custom/animations/CustomSeqTypeLoader';
const root=path.resolve(import.meta.dirname,'../../..'),require=createRequire(path.join(root,'server/package.json')),Zip=require('adm-zip');
const actor={actorKind:'player',gender:'male',npcId:-1};
function project(c:BuilderCache,id='production'){return newAnimationProject(id,c.info.name,53000,actor,c.animationEditorSource(actor));}
test('native staging preserves held key boundaries, loop regions, appearance and original project data',()=>{
    const cache=new BuilderCache(root);try{
        const p=project(cache);p.frames[0].duration=10000;p.frames[0].easing='hold';p.frames.push(structuredClone(p.frames[0]));p.frames[1].duration=20;p.frames[1].values[1][1]=-10;p.frames.push(structuredClone(p.frames[1]));p.frames[2].duration=5000;p.frames[2].values[1][1]=0;
        const before=JSON.stringify(p),row=compileRigAnimation(p);assert.deepEqual(row.frameLengths,[500,1,250],'short held keys cannot disappear inside long clips');assert.equal(JSON.stringify(p),before);
        p.loopRange={start:10000,end:15020};const loop=compileRigAnimation(p);assert.equal(loop.loopStart,1);assert.deepEqual(loop.frameLengths,[500,1,250]);
        CustomAnimationRegistry.register(loop);assert.equal(RigAnimationRegistry.sequence(p.sequenceId,cache.info)!.frameStep,2);CustomAnimationRegistry.clear();
        const compiled=compileAnimation(p,cache),zip=new Zip(animationStagingZip(p,compiled)),manifest=JSON.parse(zip.readAsText('manifest.json'));
        assert.equal(manifest.validation.maxVertexError,0);assert.equal(manifest.validation.maxAlphaError,0);assert.equal(manifest.validation.maxColourError,0);assert.equal(manifest.validation.timingExact,true);assert.ok(manifest.assets.every(a=>/^[a-f0-9]{64}$/.test(a.sha256)));assert.ok(zip.getEntry('project.json'));assert.equal(manifest.originalsUnchanged,true);
        for(const file of compiled.native.files)assert.deepEqual(zip.readFile(file.path),file.data);
    }finally{cache.close();}
});
test('revision242 skeletal curves are preserved, staged from index22 and loaded as native runtime references',()=>{
    const cache=new BuilderCache(root);try{
        const selection={actorKind:'npc',gender:'male',npcId:11842},source=cache.animationEditorSource(selection,9419),p=newAnimationProject('kephri-native',cache.info.name,53001,selection,source),compiled=compileAnimation(p,cache);
        assert.equal(compiled.content.row.kind,'native');assert.equal(compiled.native.report.maxVertexError,0);assert.equal(compiled.native.report.maxAlphaError,0);assert.ok(compiled.native.files.some(f=>f.path.startsWith('dependencies/22/')));
        CustomAnimationRegistry.register(compiled.content.row);const native=(cache as any).factory.getSeqTypeLoader().base??(cache as any).factory.getSeqTypeLoader(),loader=new CustomSeqTypeLoader(native,cache.info),actual=loader.load(p.sequenceId),original=native.load(9419);assert.equal(actual.skeletalId,original.skeletalId);assert.equal(actual.getSkeletalDuration(),original.getSkeletalDuration());assert.equal(actual.maxLoops,original.maxLoops);assert.equal(actual.looping,original.looping);assert.equal(actual.frameStep,original.frameStep);
        const altered=structuredClone(p);altered.loop=!p.loop;assert.throws(()=>compileAnimation(altered,cache),/preserves native/);
        const unsupported=structuredClone(p);unsupported.frames[0].values[0][0]=1;assert.throws(()=>validateAnimationProject(unsupported),/Weighted|weighted/);
    }finally{CustomAnimationRegistry.clear();cache.close();}
});
test('pose masks, layer blending, mirror, presets, IK and retiming retain editable native values',()=>{
    const cache=new BuilderCache(root);try{
        const p=project(cache),{mesh,rig}=cache.animationRig(p),joint=rig.joints.find(j=>j.part==='Arm')!,channel=joint.channel,index=insertKey(p,400);assert.equal(index,1);assert.equal(animationDuration(p),1000);
        const values=structuredClone(p.frames[index].values);values[channel][0]=64;applyPose(p,{signature:rigFingerprint(p.channels),values,channels:[channel]},index);assert.equal(p.frames[index].values[channel][0],64);assert.deepEqual(p.frames[0].values[channel],[0,0,0]);
        assert.throws(()=>applyPose(p,{signature:'wrong',values,channels:[channel]},index),/different native rig/);
        p.layers.push({id:'upper-body',name:'Upper body',enabled:true,weight:.5,channels:[channel],values});assert.equal(sampleAnimation(p,0)[channel][0],32);
        const smooth=project(cache,'partial-track'),arm=channel,leg=rig.joints.find(j=>j.part==='Leg')!.channel;
        smooth.loop=false;smooth.frames[0].easing='smooth';smooth.frames[0].duration=800;smooth.frames.push(structuredClone(smooth.frames[0]));smooth.frames[1].duration=200;smooth.frames[1].values[leg][0]=70;
        const beforeLeg=Array.from({length:50},(_,i)=>sampleAnimation(smooth,i*20)[leg]),partial=insertKey(smooth,300,[arm]);smooth.frames[partial].values[arm][0]=30;smooth.frames[partial].easing='hold';
        assert.deepEqual(Array.from({length:50},(_,i)=>sampleAnimation(smooth,i*20)[leg]),beforeLeg,'partial arm keys must preserve the complete smooth leg curve');assert.deepEqual(smooth.frames[partial].mask,[arm]);
        applyMotionPreset(smooth,[arm],{type:'swing',intensity:20,cycles:1});assert.deepEqual(Array.from({length:50},(_,i)=>sampleAnimation(smooth,i*20)[leg]),beforeLeg,'a selected-joint preset must retain unselected source curves');
        const partialRow=compileRigAnimation(smooth);let sampleTime=0;partialRow.frames.forEach((values,i)=>{assert.deepEqual(values[leg],beforeLeg[sampleTime/20]);sampleTime+=partialRow.frameLengths[i]*20;});
        const mirrored=mirrorPose(values,rig,p.channels),restored=mirrorPose(mirrored,rig,p.channels);assert.deepEqual(restored,values,'mirroring twice must preserve every operation');
        const pair=rig.joints.find(j=>j.id===joint.mirror);if(pair){const edited=mirrorPose(values,rig,p.channels,[channel]);assert.deepEqual(edited[channel],values[channel]);assert.deepEqual(edited[pair.channel],[values[channel][0],-values[channel][1],-values[channel][2]]);}
        p.markers.push({id:'impact',name:'Impact',type:'impact',time:400,assetId:-1,attachment:'hand'});retimeAnimation(p,2000);assert.equal(animationDuration(p),2000);assert.equal(p.markers[0].time,800);
        p.layers=[];applyMotionPreset(p,[channel],{type:'swing',intensity:20,cycles:1});assert.ok(p.frames.length>=8);assert.ok(p.frames.some(f=>f.values[channel][0]!==p.frames[0].values[channel][0]));assert.equal(animationDuration(p),2000);
        const base=p.channels.map(c=>c.type===3?[128,128,128]:[0,0,0]),start=jointPosition(joint,evaluateClassicPose(mesh,p.channels,base),true),target=start.map((n,i)=>n+(i===1?-20:0)),solved=solveJointTarget(mesh,p,base,rig,joint,target,{iterations:5}),at=jointPosition(joint,evaluateClassicPose(mesh,p.channels,solved),true),distance=(a,b)=>Math.hypot(...a.map((n,i)=>n-b[i]));assert.ok(distance(at,target)<distance(start,target),'drag solving must move the selected native endpoint toward its target');
    }finally{cache.close();}
});
test('Fire cape-style scroll staging clones only selected native texture faces and keeps its donor unchanged',()=>{
    const cache=new BuilderCache(root);try{
        const p=project(cache),items=cache.search('item','fire cape',0,{references:true}).rows,item=items.find(r=>r.name==='Fire cape')!,source=cache.describe('item',item.id,'male'),sourceId=source.mesh.textures.find(id=>id>=0),before=JSON.stringify(source.mesh),faces=source.mesh.faces.flatMap((_,i)=>source.mesh.textures[i]===sourceId?[i]:[]).slice(0,3);
        p.textureEdits.push({itemId:item.id,variant:'male',sourceId,direction:3,speed:2,faces});const compiled=compileAnimation(p,cache),clone=compiled.native.report.textures[0];assert.notEqual(clone.textureId,sourceId);assert.equal(clone.faces,3);assert.equal(clone.sourceDefinitionUnchanged,true);assert.equal(clone.newDefinitionRequired,true);assert.ok(compiled.native.files.some(file=>file.path.startsWith('dependencies/8/')),'staging must checksum existing sprite dependencies');assert.ok(compiled.native.files.some(file=>file.path===`dependencies/9/0/${sourceId}.bin`));
        const modelFile=compiled.native.files.find(f=>f.path===`cache/7/${clone.modelId}/0.bin`),{ModelData}=require(path.join(root,'client/rs/model/ModelData')),decoded=ModelData.decode(new Int8Array(modelFile.data));assert.equal(Array.from(decoded.faceTextures).filter(id=>id===clone.textureId).length,3);assert.equal(JSON.stringify(cache.describe('item',item.id,'male').mesh),before);
        const raw=Buffer.from((cache as any).factory.getTextureLoader().getPixelsArgb(sourceId,128,false,1).buffer);assert.ok(raw.length>0);assert.ok(compiled.summary.issues.some(i=>i.message.includes('motion plugin alone')));
    }finally{cache.close();}
});
