import {randomUUID} from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import {animationPlaytest} from './animation-playtest';
import {AnimationStore} from './animation-store.mjs';
import {newAnimationProject,validateAnimationProject} from './shared/animation-project.mjs';
import {newProject,makePart} from './shared/project.mjs';
import {compileAnimation,animationStagingZip} from './animation-export.mjs';
import {pluginZip} from './export.mjs';
export function createAnimationApi({directory,cache,reserve,json,body,root,creatureStore,allocateCreature,allocateGear}:any) {
    const store=new AnimationStore(path.join(directory,'animations'));
    const actor=(input:any)=>({actorKind:input.actorKind==='npc'?'npc':'player',gender:input.gender==='female'?'female':'male',npcId:Number.isInteger(input.npcId)?input.npcId:-1,...(Array.isArray(input.equipment)?{equipment:input.equipment}:{})});
    const compile=(p:any)=>compileAnimation(p,cache,{resolveAssignment:(id:string)=>store.read(id).project});
    const resolveAnimationProject=(id:string)=>compile(store.read(id).project).summary;
    // Bind saved dependencies to the current assembled model, including edits made in Creator.
    const cacheForProject=(document:any)=>{
        const projects=document.items??[document],dependencies=projects.flatMap((p:any)=>p.animationDependencies??[]),resolved=new Map();
        const resolve=(id:number,source?:any)=>{
            const dependency=dependencies.find((d:any)=>d.sequenceId===id);if(!dependency)return null;
            let p=resolved.get(id);if(!p){p=store.read(dependency.projectId).project;const summary=compile(p).summary;if(p.sequenceId!==id||summary.pluginName!==dependency.pluginName)throw new Error('A saved animation dependency changed. Reapply its animation set.');cache.assertAnimationRig(p);resolved.set(id,p);}
            if(source&&!(p.actorKind==='npc'&&source.kind==='npc'&&source.id===p.npcId||p.actorKind==='player'&&source.kind==='gear'))throw new Error('This saved animation belongs to a different creature rig. Choose a compatible movement.');
            return p;
        };
        const adapted=Object.create(cache);
        adapted.movementChoices=(query='',offset=0,options:any={})=>{const id=Number(query),p=dependencies.some((d:any)=>d.sequenceId===id)?resolve(id):null;if(p&&options.actor==='player'&&p.actorKind==='player')return {rows:[{id,name:p.name}],total:1};return cache.movementChoices(query,offset,options);};
        adapted.animateGear=(items:any[],variant:string,id:number,body:any,reference:any)=>{const p=resolve(id,{kind:'gear'});return cache.animateGear(items,variant,id,body,reference,p);};
        adapted.sample=(mesh:any,id:number,source?:any)=>{const p=resolve(id,source);return p?cache.sampleAnimationProject(p,mesh):cache.sample(mesh,id);};
        adapted.animate=(mesh:any,id:number,count=24)=>{const owner=projects.find((p:any)=>(p.animationDependencies??[]).some((d:any)=>d.sequenceId===id)),p=resolve(id,owner?{kind:owner.kind,id:owner.baseId}:undefined);return p?cache.animationEditorPreview(p,count,undefined,mesh):cache.animate(mesh,id,count);};
        return adapted;
    };
    const createActor=(p:any)=>{
        const kind=p.actorKind==='npc'?'npc':'gear',itemId=p.equipment[3];
        if(kind==='gear'&&itemId<0)throw new Error('Equip the weapon that should use this animation set first.');
        const compiled=compile(p),source=cache.describe(kind==='npc'?'npc':'item',kind==='npc'?p.npcId:itemId,kind==='npc'?'body':'inventory'),project=newProject(`creation-${randomUUID().slice(0,8)}`,kind,source,kind==='npc'?allocateCreature():allocateGear(),cache.info.name);
        if(kind==='gear')for(const variant of ['male','female','maleHead','femaleHead'])try{project.parts.push(makePart(cache.describe('item',itemId,variant),variant));}catch(error){if(['male','female'].includes(variant))throw error;}
        project.name=p.name.slice(0,65)+(kind==='npc'?' actor':' weapon');project.animationDependencies=[{projectId:p.id,sequenceId:p.sequenceId,pluginName:compiled.summary.pluginName},...compiled.summary.dependencies.map((d:any)=>({projectId:d.id,sequenceId:d.sequenceId,pluginName:d.pluginName}))];
        for(const [slot,id]of Object.entries(compiled.content.metadata.assignments))if(Object.hasOwn(project.animations,slot))project.animations[slot]=id;
        if(!Object.values(project.animations).includes(p.sequenceId))project.animations.attack=compiled.content.metadata.assignments.slash??compiled.content.metadata.assignments.stab??p.sequenceId;
        return creatureStore.save(project,null);
    };
    return {store,compile,createActor,resolveAnimationProject,cacheForProject, async handle(req:any,res:any,route:string,url:URL) {
        const get=req.method==='GET',post=req.method==='POST';
        if(get&&route==='/api/animation-projects'){json(res,200,{projects:store.list()});return true;}
        if(get&&route==='/api/animation-history'){json(res,200,{versions:store.history(url.searchParams.get('id'))});return true;}
        if(get&&route==='/api/animation-version'){json(res,200,{project:store.version(url.searchParams.get('id'),url.searchParams.get('revision'))});return true;}
        if(get&&route.startsWith('/api/animation-projects/')){json(res,200,store.read(decodeURIComponent(route.slice('/api/animation-projects/'.length))));return true;}
        if(get&&route==='/api/animation-source'){
            const selection=actor({actorKind:url.searchParams.get('actorKind'),gender:url.searchParams.get('gender'),npcId:Number(url.searchParams.get('npcId')??-1)});
            json(res,200,cache.animationEditorSource(selection,Number(url.searchParams.get('sequenceId')??-1)));return true;
        }
        if(!post||!['/api/animation-create','/api/animation-save','/api/animation-import','/api/animation-clip-preview','/api/animation-native-preview','/api/animation-rig','/api/animation-verify','/api/animation-export','/api/animation-stage','/api/animation-resolve','/api/animation-test','/api/animation-create-actor'].includes(route))return false;
        const input=await body(req);
        if(route==='/api/animation-test'){
            if(input.operation==='start'){const p=validateAnimationProject(input.project),compiled=compile(p);input.row=compiled.content.row;input.actor={actorKind:p.actorKind,npcId:p.npcId,gender:p.gender,equipment:p.equipment};input.duration=compiled.summary.duration;delete input.project;}
            const env=fs.existsSync(path.join(root,'.env'))?fs.readFileSync(path.join(root,'.env'),'utf8'):'',clientPort=Number(process.env.PORT??env.match(/^PORT=(\d+)$/m)?.[1]??3000);json(res,200,await animationPlaytest(input,clientPort));return true;
        }
        if(route==='/api/animation-native-preview'){
            const selection=actor(input.actor??{}),sequence=Number(input.sequenceId);
            if(!cache.movementChoices(String(sequence),0,{actor:selection.actorKind,npcId:selection.npcId}).rows.some((r:any)=>r.id===sequence))throw new Error('Choose a compatible movement for this actor.');
            json(res,200,cache.animate(cache.animationEditorMesh(selection),sequence,24));return true;
        }
        if(route==='/api/animation-create'){
            const selection=actor(input),source=cache.animationEditorSource(selection,Number(input.sequenceId??-1)),p=newAnimationProject(`motion-${randomUUID().slice(0,8)}`,cache.info.name,reserve(),selection,source);
            json(res,201,store.save(p,null));return true;
        }
        if(route==='/api/animation-import'){
            const p=validateAnimationProject(input.project);p.id=`motion-${randomUUID().slice(0,8)}`;p.sequenceId=reserve();
            if(p.cache!==cache.info.name)throw new Error(`This project targets ${p.cache}. Open it against that cache; cross-revision retargeting has not been verified.`);
            cache.assertAnimationRig(p);cache.animationEditorPreview(p,1);json(res,201,store.save(p,null));return true;
        }
        if(route==='/api/animation-resolve'){json(res,200,resolveAnimationProject(input.id));return true;}
        const p=validateAnimationProject(input.project);
        if(route==='/api/animation-create-actor'){
            const saved=store.read(p.id);
            if((input.revision&&input.revision!==saved.revision)||JSON.stringify(saved.project)!==JSON.stringify(p))throw Object.assign(new Error('Save the current animation before creating an actor from its set.'),{status:409});
            json(res,201,createActor(saved.project));return true;
        }
        if(route==='/api/animation-rig'){json(res,200,cache.animationRig(p));return true;}
        if(route==='/api/animation-save'){
            const existing=store.read(p.id).project;if(existing.sequenceId!==p.sequenceId)throw new Error('Keep the reserved animation ID. Save a copy to reserve another.');
            json(res,200,store.save(p,input.revision));return true;
        }
        if(route==='/api/animation-clip-preview'){json(res,200,cache.animationEditorPreview(p,48,Number.isFinite(input.time)?input.time:undefined));return true;}
        const compiled=compile(p);
        if(route==='/api/animation-verify'){json(res,200,compiled.summary);return true;}
        const saved=store.read(p.id);
        if(input.revision&&input.revision!==saved.revision)throw Object.assign(new Error('The reviewed animation has changed. Open the export check again.'),{status:409});
        if(JSON.stringify(saved.project)!==JSON.stringify(p))throw new Error('Save the animation before exporting so cutscenes resolve the same version.');
        if(route==='/api/animation-export'&&p.textureEdits.length&&input.motionOnly!==true)throw new Error('Native texture clones require the staging archive. Choose the motion-only plugin explicitly to export just the clip.');
        const data=route==='/api/animation-stage'?animationStagingZip(p,compiled):pluginZip(compiled);res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':`attachment; filename="${compiled.manifest.id}${route==='/api/animation-stage'?'-native-stage':''}.zip"`});res.end(data);return true;
    }};
}
