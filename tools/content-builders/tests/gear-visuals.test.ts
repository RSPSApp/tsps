import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
import {PlayerPoseGeometry} from '../../../client/render/webgpu/actors/actorPlayers';
import {BuilderCache} from '../cache';
import {newProject,makePart,validateProject} from '../shared/project.mjs';
import {newGearVisuals,newTexture,newParticles,newModelTrack,validateGearVisuals,sampleParticles,renderTexture,sampleModelTrack,moveVertex,sampleVisualGeometry,basisPoint,unbasisPoint,newGearAlignment,validateGearAlignments,rigidPoseFrame,applyAnimationAlignment,rotate,turnGearAlignment} from '../shared/gear-visuals.mjs';
import {previewGearVisuals,compileGearVisualMesh} from '../shared/gear-visual-compile.mjs';
import {compileProject,pluginZip} from '../export.mjs';
import {loadFromPayload} from '../../../client/common/gamemode/GamemodeContentStore';
import {CustomItemRegistry} from '../../../client/custom/items/CustomItemRegistry';
import {CustomModelRegistry} from '../../../client/custom/items/CustomModelRegistry';
import {GearVisualRegistry,GEAR_TEXTURE_START,GEAR_TEXTURE_COUNT} from '../../../client/custom/items/GearVisualRegistry';
import {GearTextureLoader} from '../../../client/custom/items/GearTextureLoader';
import {updateGearVisuals} from '../../../client/custom/items/GearVisualRuntime';
import {IndexModelLoader} from '../../../client/rs/model/ModelLoader';
import {PlayerAppearance} from '../../../client/rs/config/player/PlayerAppearance';
import {CustomObjTypeLoader} from '../../../client/custom/items/CustomObjTypeLoader';
import {PlayerModelLoader} from '../../../client/rs/config/player/PlayerModelLoader';
import {Model} from '../../../client/rs/model/Model';
import {withSeqHandItems} from '../../../client/rs/config/player/Equipment';
const root=path.resolve(import.meta.dirname,'../../..');

test('batched visual sampling preserves individual transforms through skewed and reflected bases',()=>{
    const input=[[1,-12,24],[-20,17,6],[4.5,-.5,12]],base=newModelTrack('part');
    const transform={...base,origin:[20,-5,10],basis:[[1,.2,0],[.3,1,0],[0,.3,-1]],vertexIndices:[0,1,2],pivot:[3,-2,9],keys:base.keys.map((key,i)=>({...key,rotation:[i*37,i*-61,i*28]}))};
    const wave={...base,type:'wave',origin:[-5,3,2],basis:[[1,0,0],[0,1,0],[0,0,1]],vertexIndices:[1,2]};
    for(const time of [0,.13,1,2,7.35]){
        const actual=structuredClone(input),expected=structuredClone(input);
        for(const track of [transform,wave])for(const index of track.vertexIndices)expected[index]=basisPoint(moveVertex(unbasisPoint(expected[index],track.origin,track.basis),track,time),track.origin,track.basis);
        sampleVisualGeometry(actual,[],[],{models:[transform,wave],particles:[]},time);
        assert.deepEqual(actual,expected);
    }
});

test('visual schemas preserve valid layers and reject invalid frame data, selections and budgets',()=>{
    const visuals=newGearVisuals(),texture=newTexture('part'),particles=newParticles('part'),model=newModelTrack('part');
    visuals.textures.push(texture);visuals.particles.push(particles);visuals.models.push(model);
    assert.deepEqual(validateGearVisuals(visuals),visuals);
    const invalid=(fn:any,pattern:RegExp)=>{const v=structuredClone(visuals);fn(v);assert.throws(()=>validateGearVisuals(v),pattern);};
    invalid(v=>v.particles[0].lifetime=Infinity,/Lifetime/);
    invalid(v=>v.textures[0].scale[0]=0,/scale/);
    invalid(v=>v.textures[0].source='frames',/Import at least/);
    invalid(v=>v.textures[0].frames=[{size:64,pixels:'AAAA'}],/pixels/);
    invalid(v=>v.models[0].keys[1].time=0,/share a time/);
    invalid(v=>v.models[0].vertices=[1,1],/selection/);
    invalid(v=>{v.particles=[0,1,2].map(i=>({...particles,id:`emitter-${i}`,capacity:128}));},/256/);
    invalid(v=>v.models[0].axis[0]=2,/Wave direction/);
});

test('deterministic particles loop without changing seed, and texture and model controls change their output',()=>{
    const particles=newParticles('part');particles.gravity=[0,0,0];particles.turbulence=2;particles.orbit=1;
    assert.deepEqual(sampleParticles(particles,.625),sampleParticles(particles,8.625));
    assert.notDeepEqual(sampleParticles(particles,.625),sampleParticles({...particles,seed:55},.625));
    assert.ok(sampleParticles(particles,1).every(p=>p.opacity>=0&&p.opacity<=1&&p.size>=0));
    const texture=newTexture('part'),frame=renderTexture(texture,16,0);
    assert.equal(frame.length,16*16*4);assert.notDeepEqual(frame,renderTexture(texture,16,.5));
    assert.notDeepEqual(frame,renderTexture({...texture,hue:90},16,0));
    assert.ok(renderTexture({...texture,opacity:.5},8,0).filter((_,i)=>i%4===3).every(n=>n===127));
    const model=newModelTrack('part');assert.deepEqual(sampleModelTrack(model,0).position,[0,0,0]);assert.deepEqual(sampleModelTrack(model,1).position,[0,-4,0]);
    assert.deepEqual(sampleModelTrack({...model,loop:'once'},50).position,[0,0,0]);
    assert.deepEqual(sampleModelTrack({...model,loop:'pingpong'},3).position,[0,-4,0]);
    assert.deepEqual(moveVertex([0,3,0],{...model,type:'wave',loop:'once'},50),moveVertex([0,3,0],{...model,type:'wave',loop:'once'},2),'wave tracks must respect the same loop modes as keyframes');
});

test('real exported gear carries all visual layers through native models and the live item loaders',()=>{
    const cache=new BuilderCache(root);
    try{
        const project=newProject('visual-gear','gear',cache.describe('item',24424,'inventory'),{definition:60870,modelBase:1186000},cache.info.name);
        for(const variant of ['male','female'])project.parts.push(makePart(cache.describe('item',24424,variant),variant));
        project.settings.equipmentType='WEAPON';project.visuals=newGearVisuals();
        for(const part of project.parts){
            const surface=newTexture(part.id);surface.faces=[0,1];surface.projection='xy';
            const emitter=newParticles(part.id);emitter.capacity=4;emitter.rate=4;emitter.origin=[0,-60,0];
            const track=newModelTrack(part.id);track.vertices=[0,1,2];
            project.visuals.textures.push(surface);project.visuals.particles.push(emitter);project.visuals.models.push(track);
        }
        const normal=validateProject(project);assert.equal(normal.visuals.textures.length,3);
        const compiled=compileProject(project,cache);assert.equal(compiled.content.item.visuals.models.length,3);assert.ok(pluginZip(compiled).length);
        const model=compiled.content.item.visuals.models.find(m=>m.modelId===project.ids.modelBase+1),baseline=compileGearVisualMesh(project,'male');
        assert.equal(model.vertexCount,baseline.mesh.vertices.length);assert.equal(model.faceCount,baseline.mesh.faces.length);
        const projectionStart=project.parts[1].mesh.vertices.length;
        for(let i=projectionStart;i<projectionStart+3;i++)assert.ok(baseline.mesh.skins[i]>=0||baseline.mesh.bones[i].length,'planar mapping anchors must inherit the item rig');
        const fitting=cache.animateGear([normal],'male',808,cache.mannequin('male','WEAPON','dummy').mesh,{visible:true,style:'dummy'});
        assert.deepEqual(fitting.visualLayers,{textures:1,particles:1,models:1},'native player movement previews must retain every authored visual type');
        assert.equal(fitting.mesh.visualTextures.length,1);assert.ok(fitting.frames.length>1);assert.ok(fitting.frames.every(f=>f.vertices.length===fitting.mesh.vertices.length&&f.colours.length===fitting.mesh.faces.length&&f.alpha.length===fitting.mesh.faces.length));
        loadFromPayload({gamemodeId:'test-visuals',datasets:[{key:'customModels',rows:compiled.content.models},{key:'customItems',rows:[compiled.content.item]}]});
        const loader=new IndexModelLoader({getFile(){throw new Error('Custom models must not read the cache');}} as any);
        GearVisualRegistry.setTime(0);const first=loader.getModel(model.modelId)!;
        GearVisualRegistry.setTime(1000);const next=loader.getModel(model.modelId)!;
        assert.notDeepEqual(first.verticesY,next.verticesY,'independent motion and particles run in the native model loader');
        assert.ok(next.faceTextures!.includes(GEAR_TEXTURE_START+1));
        assert.ok(model.particles[0].faceIndices.some(i=>(next.faceAlphas![i]&255)<255),'some particles are visible');
        const unchanged=first.verticesX[10];next.verticesX[10]=99999;assert.equal(loader.getModel(model.modelId)!.verticesX[10],unchanged,'sampling and edits must never mutate registered model bytes');
        const preview=previewGearVisuals(project,'male',1);assert.equal(preview.faces.length,model.faceCount);
        const native=cache as any,objects=new CustomObjTypeLoader(native.factory.getObjTypeLoader(),cache.info),textures=new GearTextureLoader(native.factory.getTextureLoader());
        const playerModels=new PlayerModelLoader(native.factory.getIdkTypeLoader(),objects,native.factory.getModelLoader(),textures);
        for(const gender of [0,1]){
            const equipment=Array(14).fill(-1);equipment[3]=project.ids.definition;
            const appearance=new PlayerAppearance(gender,[0,0,0,0,0],Array(7).fill(-1),equipment);
            const mesh=playerModels.buildStaticModelFromEquipment(appearance,equipment);assert.ok(mesh?.faceCount>=model.faceCount,'both worn views compose through the real player model loader');
            GearVisualRegistry.setTime(0);const key=appearance.getCacheKey();GearVisualRegistry.setTime(50);assert.notEqual(appearance.getCacheKey(),key);
        }
        const ids=textures.getTextureIds();assert.equal(ids.length,native.factory.getTextureLoader().getTextureIds().length+GEAR_TEXTURE_COUNT);
        assert.deepEqual(textures.getMaterial(GEAR_TEXTURE_START),{animU:0,animV:0,frameCount:1,animSpeed:0,alphaCutOff:.01});
        const pixels=GearVisualRegistry.texturePixel(GEAR_TEXTURE_START,textures.base,16)!.slice(),rgba=renderTexture(compiled.content.item.visuals.models[0].textures[0],16,GearVisualRegistry.time),argb=pixels[0]>>>0;
        assert.deepEqual([(argb>>>16)&255,(argb>>>8)&255,argb&255,argb>>>24],Array.from(rgba.slice(0,4)),'the atlas expects ARGB words, whose BGRA bytes are swizzled by both shaders');
        GearVisualRegistry.setTime(1300);assert.notDeepEqual(GearVisualRegistry.texturePixel(GEAR_TEXTURE_START,textures.base,16),pixels);
        const old=GearVisualRegistry.model(model.modelId);const invalid=structuredClone(compiled.content.item);invalid.visuals.models[1].particles[0].vertexIndices[0]=999999;
        assert.throws(()=>CustomItemRegistry.register(invalid),/selection/);assert.equal(GearVisualRegistry.model(model.modelId),old,'failed replacement leaves the active visuals intact');
        const registered=CustomItemRegistry.get(project.ids.definition);assert.throws(()=>CustomItemRegistry.replaceAll([invalid]),/selection/);assert.equal(CustomItemRegistry.get(project.ids.definition),registered,'invalid datasets cannot partially clear valid gear');
        CustomItemRegistry.register(compiled.content.item);assert.ok(GearVisualRegistry.model(model.modelId),'hot replacement reuses its atlas allocation');
        const once=structuredClone(compiled.content.item);for(const m of once.visuals.models)for(const track of m.models)track.loop='once';CustomItemRegistry.register(once);
        const equipment=Array(14).fill(-1);equipment[3]=project.ids.definition;equipment[5]=1201;
        GearVisualRegistry.setTime(120000);const firstWearer=new PlayerAppearance(0,[0,0,0,0,0],Array(7).fill(-1),equipment);firstWearer.getCacheKey();playerModels.buildStaticModelFromEquipment(firstWearer,equipment);
        GearVisualRegistry.setTime(121000);const actionAppearance=withSeqHandItems(firstWearer,{leftHandItem:0,rightHandItem:-1});assert.equal(actionAppearance.visualClockKey,firstWearer.visualClockKey,'sequence hand substitutions must not restart one-shot motion');
        const firstPose=playerModels.buildStaticModelFromEquipment(actionAppearance,actionAppearance.equip),secondWearer=new PlayerAppearance(0,[0,0,0,0,0],Array(7).fill(-1),actionAppearance.equip.slice());secondWearer.getCacheKey();const secondPose=playerModels.buildStaticModelFromEquipment(secondWearer,secondWearer.equip);
        assert.notDeepEqual(firstPose!.verticesY,secondPose!.verticesY,'one-shot motion starts separately for each worn appearance, even long after page load');assert.notEqual(actionAppearance.getCacheKey(),secondWearer.getCacheKey(),'different one-shot ages cannot share posed geometry');
        CustomItemRegistry.register(compiled.content.item);
        for(const backend of ['webgl','webgpu']){
            let uploads=0;
            const loadedTextureIds=new Set<number>(),upload=(changes:Map<number,Int32Array>)=>{
                uploads++;
                for(const id of changes.keys())loadedTextureIds.add(id);
            };
            const target=backend==='webgpu'?{loadedTextureIds,uploadMapTextures:upload}:{loadedTextureIds,textureArray:{},updateTextureArray:upload};
            GearVisualRegistry.setTime(1500);updateGearVisuals(target,textures,[GEAR_TEXTURE_START]);
            GearVisualRegistry.setTime(1501);updateGearVisuals(target,textures,[GEAR_TEXTURE_START]);
            assert.equal(uploads,1,`${backend} uploads each visual frame once`);
            GearVisualRegistry.setTime(1550);updateGearVisuals(target,textures,[GEAR_TEXTURE_START]);assert.equal(uploads,2);
        }
        CustomItemRegistry.clear();assert.equal(GearVisualRegistry.model(model.modelId),undefined);assert.equal(GearVisualRegistry.texturePixel(GEAR_TEXTURE_START,textures.base),undefined,'world changes clear material and emitter state');
    }finally{CustomItemRegistry.clear();CustomModelRegistry.clear();cache.close();}
});


test('per-sequence held-item alignment survives project validation and export without baking inventory geometry',()=>{
    const cache=new BuilderCache(root);
    try{
        const project=newProject('aligned-gear','gear',cache.describe('item',24424,'inventory'),{definition:60871,modelBase:1186010},cache.info.name);
        for(const variant of ['male','female'])project.parts.push(makePart(cache.describe('item',24424,variant),variant));
        project.settings.equipmentType='WEAPON';
        for(const part of project.parts.filter(p=>p.variant!=='inventory')){part.bindLabel=50;part.mesh.bones=part.mesh.bones.map(()=>[]);part.mesh.weights=part.mesh.weights.map(()=>[]);}
        project.animationAlignments=[{sequenceId:819,variant:'male',pivot:[-30,-95,0],position:[8,-5,12],rotation:[0,0,25]}];
        assert.deepEqual(validateProject(project).animationAlignments,project.animationAlignments);
        const compiled=compileProject(project,cache);
        assert.ok(compiled.content.item.retainWornModelForAnimations.includes(819));
        assert.equal(compiled.content.item.visuals.models.length,1);
        assert.deepEqual(compiled.content.item.visuals.models[0].alignments,project.animationAlignments);
        assert.equal(compiled.content.item.visuals.models[0].rigLabel,50);
        const alignment=project.animationAlignments[0],body=cache.mannequin('male','WEAPON','dummy').mesh;
        const raw=cache.animateGear([validateProject(project)],'male',819,body,{visible:true,durationMs:160,unaligned:true});
        const fitted=cache.animateGear([validateProject(project)],'male',819,body,{visible:true,durationMs:160});
        const binding=raw.fittings[0],selected=new Set(binding.vertexIndices);
        assert.equal(binding.editable,true);assert.ok(binding.pivot[0]<0);
        for(let sample=0;sample<raw.frames.length;sample++){
            const expected=structuredClone(raw.frames[sample].vertices);applyAnimationAlignment(expected,binding.vertexIndices,alignment,raw.frames[sample].fitting[project.id]);
            assert.deepEqual(fitted.frames[sample].vertices,expected);
            for(let i=0;i<expected.length;i++)if(!selected.has(i))assert.deepEqual(expected[i],raw.frames[sample].vertices[i]);
        }
        assert.notDeepEqual(fitted.frames[0].vertices,raw.frames[0].vertices);
        loadFromPayload({gamemodeId:'test-alignment',datasets:[{key:'customModels',rows:compiled.content.models},{key:'customItems',rows:[compiled.content.item]}]});
        const native=cache as any,objects=new CustomObjTypeLoader(native.factory.getObjTypeLoader(),cache.info),playerModels=new PlayerModelLoader(native.factory.getIdkTypeLoader(),objects,native.factory.getModelLoader(),native.factory.getTextureLoader());
        for(const gender of [0,1]){
            const equipment=Array(14).fill(-1);equipment[3]=project.ids.definition;
            const appearance=new PlayerAppearance(gender,[0,0,0,0,0],Array(7).fill(-1),equipment),base=playerModels.buildStaticModelFromEquipment(appearance,equipment)!;
            assert.equal(GearVisualRegistry.hasAlignment(base,819),gender===0);assert.equal(GearVisualRegistry.hasAlignment(base,808),false);
            if(gender!==0)continue;
            const posed=Model.copyAnimated(base,false,true),seq=native.loader('seq').load(819);posed.animateInterpolated(native.factory.getSeqFrameLoader().load(seq.frameIds[0]),native.factory.getSeqFrameLoader().load(seq.frameIds[1]),.35,!!seq.op14);
            const before=Array.from({length:posed.verticesCount},(_,i)=>[posed.verticesX[i],posed.verticesY[i],posed.verticesZ[i]]),rest=Array.from({length:base.verticesCount},(_,i)=>[base.verticesX[i],base.verticesY[i],base.verticesZ[i]]),indices=Array.from(base.vertexLabels![50]);
            const expected=structuredClone(before);applyAnimationAlignment(expected,indices,alignment,rigidPoseFrame(rest,before,indices));GearVisualRegistry.align(base,posed,819);
            for(let i=0;i<expected.length;i++)for(let axis=0;axis<3;axis++)assert.ok(Math.abs([posed.verticesX[i],posed.verticesY[i],posed.verticesZ[i]][axis]-expected[i][axis])<.001);
            const client:any={textureLoader:native.factory.getTextureLoader(),seqTypeLoader:native.factory.getSeqTypeLoader(),seqFrameLoader:native.factory.getSeqFrameLoader()};
            const gpu:any=new PlayerPoseGeometry(client,new Map(),new Set(),()=>{}),baseRecord={baseModel:base,baseCenterX:0,baseCenterZ:0};
            assert.equal(gpu.poseFor('aligned',baseRecord,{seqId:819,frameIdx:0}),undefined,'WebGPU falls back to CPU for fitted sequences');
            const align=GearVisualRegistry.align;let alignCalls=0;
            GearVisualRegistry.align=function(...args){alignCalls++;return align.apply(this,args);};
            try{assert.ok(gpu.build(base,0,0,{seqId:819,frameIdx:0}));assert.equal(alignCalls,1,'the WebGPU CPU path fits after posing, before building geometry');}finally{GearVisualRegistry.align=align;}
            (globalThis as any).self??=globalThis;
            const require=createRequire(path.join(root,'client/package.json')),{PlayerRenderer}=require(path.join(root,'client/render/player/PlayerRenderer'));
            const webgl:any=new PlayerRenderer({osrsClient:client});assert.equal(webgl.poseFor('aligned',baseRecord,{seqId:819,frameIdx:0}),undefined,'WebGL falls back to CPU for fitted sequences');
            const hands=withSeqHandItems(appearance,{rightHandItem:4587,leftHandItem:-1});const substituted=playerModels.buildStaticModelFromEquipment(hands,hands.equip)!;assert.equal(GearVisualRegistry.hasAlignment(substituted,819),false,'native hand substitutions must not inherit another item alignment');
        }
        CustomItemRegistry.clear();CustomModelRegistry.clear();
    }finally{cache.close();}
});


test('per-part visual previews do not validate whole-item grip alignments against moving fragments',()=>{
    const cache=new BuilderCache(root);
    try{
        const project=newProject('aligned-visual-fragments','gear',cache.describe('item',24424,'inventory'),{definition:60871,modelBase:1186010},cache.info.name);
        const grip=makePart(cache.describe('item',24424,'male'),'male'),moving=structuredClone(grip);moving.id='moving-head';
        for(const part of [grip,moving]){part.bindLabel=50;part.mesh.bones=part.mesh.bones.map(()=>[]);part.mesh.weights=part.mesh.weights.map(()=>[]);}
        project.parts.push(grip,moving);project.visuals=newGearVisuals();project.visuals.models.push(newModelTrack(moving.id));
        project.animationAlignments=[newGearAlignment(819,'male')];
        assert.doesNotThrow(()=>compileGearVisualMesh(project,'male',{remap:false}),'the assembled weapon has a rigid grip');
        const fragment=compileGearVisualMesh(project,'male',{remap:false,only:new Set([moving.id])});
        assert.equal(fragment.compiled.models.length,1,'the moving head keeps its visual layer');
        assert.equal(fragment.compiled.alignments,undefined,'rest-part previews do not apply whole-item alignment');
        grip.visible=false;
        assert.throws(()=>compileGearVisualMesh(project,'male',{remap:false}),/rigid grip/,'full model validation still protects alignment');
    }finally{cache.close();}
});

test('held fitting rotates about the grip in a moving hand frame and preserves body vertices',()=>{
    const rest=[[0,0,0],[10,0,0],[0,12,0],[0,0,8],[100,0,0]],indices=[0,1,2,3];
    const a={...newGearAlignment(819,'male',[3,2,1]),position:[8,-5,4],rotation:[0,0,90]};
    for(const basis of [[[0,0,-1],[0,1,0],[1,0,0]],[[1,.2,0],[.1,1,0],[0,0,-1]]]){
        const origin=[23,-17,9],posed=rest.map(v=>basisPoint(v,origin,basis)),body=[...posed[4]],frame=rigidPoseFrame(rest,posed,indices);
        applyAnimationAlignment(posed,indices,a,frame);
        for(const i of indices){const expected=basisPoint(rotate(rest[i].map((n,k)=>n-a.pivot[k]),a.rotation).map((n,k)=>n+a.pivot[k]+a.position[k]),origin,basis);assert.ok(Math.hypot(...posed[i].map((n,k)=>n-expected[k]))<1e-8);}
        assert.deepEqual(posed[4],body);
    }
    for(const rotation of [[17,73,-46],[42,90,0],[15,-90,0]])for(let axis=0;axis<3;axis++){
        const turn=[0,0,0];turn[axis]=23;const composed=turnGearAlignment(rotation,axis,23);
        for(const point of [[1,0,0],[0,1,0],[0,0,1]]){const expected=rotate(rotate(point,rotation),turn),actual=rotate(point,composed);assert.ok(Math.hypot(...actual.map((n,i)=>n-expected[i]))<1e-7,'rotation rings must turn about the displayed hand-frame axis after previous rotations');}
    }
    const plane=rest.slice(0,3),target=plane.map(v=>basisPoint(v,[5,6,7],[[0,1,0],[0,0,1],[1,0,0]]));
    assert.ok(rigidPoseFrame(plane,target));assert.equal(rigidPoseFrame([[0,0,0],[1,0,0],[2,0,0]],[[0,0,0],[1,0,0],[2,0,0]]),null);
    assert.deepEqual(validateGearAlignments([a]),[a]);assert.throws(()=>validateGearAlignments([a,a]),/one alignment/);
    assert.throws(()=>validateGearAlignments([{...a,position:[NaN,0,0]}]),/position/);
});
