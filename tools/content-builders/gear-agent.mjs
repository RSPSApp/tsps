import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import contract from './gear-mcp.cjs';
import {gearGuide} from './gear-guide.mjs';
import {gearContactSheet,gearReferenceImage} from './gear-observation.mjs';
import {applyGearPlan,choose,gearItem,gearPart,gearError,normalized,selectGearFaces,selectDonorFaces} from './shared/gear-authoring.mjs';
import {newProject,makePart,validId} from './shared/project.mjs';
import {validateDocument,documentItems,isGearSet,SET_FORMAT,copyGearItem,equippedItems} from './shared/gear-set.mjs';
import {assemble,bounds,extract} from './shared/mesh.mjs';
import {gearConstruction} from './shared/gear-design.mjs';
import {animationContactSheet} from './animation-observation.mjs';
import {meshTopology,connectionOpenings} from './shared/sculpt.mjs';
import {collectPaintPalette} from './shared/paint.mjs';
import {visualLayers} from './shared/gear-visuals.mjs';
import {compileGearVisualMesh,gearFitting} from './shared/gear-visual-compile.mjs';
import {effectRequirements,previewPassive} from './shared/effects.mjs';
import {combatPreview} from './shared/combat-preview.mjs';
import {pluginZip} from './export.mjs';

const result=data=>({structuredContent:data,content:[{type:'text',text:JSON.stringify(data)}]});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const REVISION=/^[a-f0-9]{20}$/;
export function createGearAgent({cache,store,allocate,compile,cacheForProject=()=>cache,savedAnimation=()=>gearError('ANIMATION_UNAVAILABLE','Enable the Animation Editor to use saved animation dependencies.')}={}){
    const artifactRoot=path.join(store.directory,'.gear-agent','artifacts');
    const previewRoot=path.join(store.directory,'.gear-agent','previews');
    function read(id,revision){const saved=store.read(id);if(saved.project.kind!=='gear')gearError('WRONG_CREATOR','Choose a gear project.');if(revision&&saved.revision!==revision)gearError('REVISION_CONFLICT','This project changed. No edits were applied.',{projectId:id,revision:saved.revision,unchanged:true});return saved;}
    function search(kind,query,offset=0){
        if(kind==='project'){const rows=store.list().filter(row=>row.kind==='gear'&&!row.error&&normalized(row.name+' '+row.id).includes(normalized(query)));return {rows:rows.slice(offset,offset+50),total:rows.length};}
        if(kind==='special')return cache.specialDonors(query,offset);
        if(kind==='passive')return cache.effectReferences('set',query,offset);
        if(kind==='texture')return cache.textureCatalog(/^\d+$/.test(query)?`texture ${Number(query)} ·`:query,offset);
        if(kind==='motion')return cache.movementChoices(query,offset,{actor:'player'});
        return cache.search(kind==='graphic'?'effect':kind,query,offset,{references:kind==='item'});
    }
    const resolve=(kind,ref)=>choose(search(kind,ref).rows,ref,kind);
    const illustrated=(metadata,asset,kind,preview)=>{const response=result(metadata);if(preview)response.content.push({type:'image',mimeType:'image/png',data:gearReferenceImage(asset,kind,cache).toString('base64')});return response;};
    const source=(kind,ref,variant)=>cache.describe(kind,resolve(kind,ref).id,variant);
    function createItem(template,reserved=[],appearance='template',intent='unspecified'){
        const native=source('item',template,'inventory'),item=newProject(`creation-${randomUUID().slice(0,8)}`,'gear',native,allocate(reserved),cache.info.name);
        for(const variant of ['male','female','maleHead','femaleHead'])try{item.parts.push(makePart(cache.describe('item',native.id,variant),variant));}catch(e){if(['male','female'].includes(variant))item.warnings.push(e.message);}
        item.design={intent:appearance==='blank'?'custom':intent,brief:''};if(appearance==='blank')for(const part of item.parts)part.visible=false;
        return validateDocument(item);
    }
    function reassign(document){const reserved=documentItems(document).map(item=>item.ids);for(const item of documentItems(document)){item.ids=allocate(reserved);reserved.push(item.ids);}}
    function copyDocument(input,name){const document=validateDocument(input);if(document.kind!=='gear')gearError('WRONG_CREATOR','Import a Gear Creator project or set.');
        reassign(document);for(const item of documentItems(document))if(item.cache!==cache.info.name)item.warnings.push(`Imported from ${item.cache}. Review templates and rig compatibility against ${cache.info.name}.`);
        document.id=`${isGearSet(document)?'gear-set':'creation'}-${randomUUID().slice(0,8)}`;if(name)document.name=name;return validateDocument(document);
    }
    const gripPivot=(item,variant)=>cache.mannequin(variant,[],'dummy').hands[item.settings.equipmentType==='SHIELD'?'left':'right']??[0,0,0];
    const context={gripPivot,source,createItem,copyItem:(item,reserved)=>copyGearItem(item,allocate,reserved),reassign,special:ref=>resolve('special',ref),motion:ref=>resolve('motion',ref),savedAnimation,readProject:(id,revision)=>read(id,revision).project,rigMesh(item,variant){
        if(!['male','female'].includes(variant))gearError('INVALID_VIEW','Fit a worn model to the native equipment rig.');
        return cache.describe('item',item.baseId,variant).mesh;
    }};
    // This directory contains only MCP-created exports. Bound retention globally
    // and per project without touching editable projects or browser state.
    function retain(root,perProject,maxBytes){if(!fs.existsSync(root))return;const files=[];for(const row of fs.readdirSync(root,{withFileTypes:true}))if(row.isDirectory()&&/^[a-z][a-z0-9-]{0,55}$/.test(row.name))for(const name of fs.readdirSync(path.join(root,row.name)))if(/^[a-f0-9]{20}(?:-(?:project|plugin))?\.(?:json|zip)$/.test(name)){const file=path.join(root,row.name,name),stat=fs.statSync(file);files.push({file,project:row.name,bytes:stat.size,time:stat.mtimeMs});}
        const counts=new Map();let bytes=0;for(const file of files.sort((a,b)=>b.time-a.time||a.file.localeCompare(b.file))){const count=(counts.get(file.project)??0)+1;counts.set(file.project,count);if(count>perProject||bytes+file.bytes>maxBytes)fs.rmSync(file.file);else bytes+=file.bytes;}
    }
    const save=(project,previous=null)=>store.save(project,previous?.revision??null);
    const history=id=>store.history(id);
    const reviewUrl=id=>`/?view=gear&project-id=${id}`;
    const construction=(item,variant='male')=>gearConstruction(item,s=>cache.describe(s.kind,s.id,s.variant),variant);
    function partSummary(part){return {id:part.id,viewSourceId:part.viewSourceId,name:part.name,variant:part.variant,visible:part.visible,parentId:part.parentId,position:part.position,rotation:part.rotation,scale:part.scale,pivot:part.pivot,mirror:part.mirror,pair:part.pair,rigMode:part.rigMode,bindLabel:part.bindLabel,bindBone:part.bindBone,source:part.source,vertices:part.mesh.vertices.length,faces:part.mesh.faces.length,bounds:bounds(part.mesh)};}
    function summary(saved){const p=saved.project;return {projectId:p.id,revision:saved.revision,name:p.name,set:isGearSet(p),items:documentItems(p).map(item=>({id:item.id,name:item.name,ids:item.ids,slot:item.settings.equipmentType,views:[...new Set(item.parts.map(part=>part.variant))],parts:item.parts.length,special:item.effects.special?.name??null,passives:item.effects.passives.map(({id,name})=>({id,name})),visuals:visualLayers(item.visuals).map(({type,layer})=>({kind:type,id:layer.id,name:layer.name,partId:layer.partId,enabled:layer.enabled})),warnings:item.warnings})),reviewUrl:reviewUrl(p.id),agentUrl:`/gear-agent?project-id=${p.id}`,next:'Inspect the relevant item/parts, edit using this revision, then preview inventory and both worn views before validating/exporting.'};}
    function geometry(mesh,args,selected=selectGearFaces(mesh,args.selection)){const faces=[...selected],vertices=[...new Set(faces.flatMap(i=>mesh.faces[i].slice(0,3)))].sort((a,b)=>a-b),topology=meshTopology(mesh);return {coordinates:'Part-local native units; +Y down.',vertexCount:mesh.vertices.length,faceCount:mesh.faces.length,selectedFaceCount:faces.length,selectedVertexCount:vertices.length,offset:args.offset,limit:args.limit,faces:faces.slice(args.offset,args.offset+args.limit).map(index=>({index,vertices:mesh.faces[index].slice(0,3),colour:mesh.faces[index][3],alpha:mesh.alpha?.[index]??0,texture:mesh.textures?.[index]??-1,textureCoord:mesh.textureCoords?.[index]??-1,textureMapping:mesh.textureMappings?.[mesh.textureCoords?.[index]],priority:mesh.priorities?.[index]??0,label:mesh.faceLabels?.[index]??-1})),vertices:vertices.slice(args.offset,args.offset+args.limit).map(index=>({index,position:mesh.vertices[index],skin:mesh.skins?.[index]??-1,bones:mesh.bones?.[index]??[],weights:mesh.weights?.[index]??[]})),bounds:bounds(mesh),boundaryEdgeCount:topology.boundaryEdges.length,selectedFaceIndices:faces.slice(args.offset,args.offset+args.limit),nextOffset:Math.max(faces.length,vertices.length)>args.offset+args.limit?args.offset+args.limit:null};}
    function visualChecks(document){for(const item of documentItems(document))for(const variant of ['inventory','male','female','maleHead','femaleHead'])compileGearVisualMesh(item,variant);}
    function artifact(saved,format,bytes){const dir=path.join(artifactRoot,saved.project.id),filename=`${saved.revision}-${format}.${format==='project'?'json':'zip'}`,file=path.join(dir,filename);fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(file,bytes,{mode:0o600});retain(artifactRoot,6,128*1024*1024);return {path:file,url:`/api/gear-artifacts/${saved.project.id}/${filename}`,mcpUri:`gear://artifact/${saved.project.id}/${filename}`,bytes:bytes.length,sha256:hash(bytes)};}
    function previewArtifact(saved,args,bytes){
        const dir=path.join(previewRoot,saved.project.id),filename=`${saved.revision}-preview-${hash(Buffer.from(JSON.stringify(args))).slice(0,12)}.png`;fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,filename);fs.writeFileSync(file,bytes,{mode:0o600});
        let total=0;const files=fs.readdirSync(dir).filter(n=>/^[a-f0-9]{20}-preview-[a-f0-9]{12}\.png$/.test(n)).map(n=>({file:path.join(dir,n),stat:fs.statSync(path.join(dir,n))})).sort((a,b)=>b.stat.mtimeMs-a.stat.mtimeMs);
        for(const [i,row]of files.entries()){total+=row.stat.size;if(i>=24||total>64*1024*1024)fs.rmSync(row.file);}
        return {path:file,url:`/api/gear-artifacts/${saved.project.id}/${filename}`,mcpUri:`gear://artifact/${saved.project.id}/${filename}`,bytes:bytes.length,sha256:hash(bytes)};
    }
    function requirements(document){return [...new Set(documentItems(document).flatMap(item=>[...effectRequirements(item.effects),...(visualLayers(item.visuals).length||item.animationAlignments.length?['item-visuals/1']:[]),...item.animationDependencies.map(d=>`plugin:${d.pluginName}`)]))];}
    async function call(name,input){try{
        const args=contract.parseCall(name,input);
        if(name==='gear_guide')return result(gearGuide(args.topic,cache));
        if(name==='gear_search'){const found=search(args.kind,args.query,args.offset);return result({kind:args.kind,total:found.total,offset:args.offset,rows:found.rows.slice(0,args.limit).map(row=>{const {mesh,frames,parts,pixels,...rest}=row;return rest;}),nextOffset:args.offset+Math.min(args.limit,found.rows.length)<found.total?args.offset+Math.min(args.limit,found.rows.length):null});}
        if(name==='gear_reference'){
            const row=resolve(args.kind,args.asset);
            if(['item','npc'].includes(args.kind)){
                const native=cache.describe(args.kind,row.id,args.variant??(args.kind==='npc'?'body':'inventory'));
                const {donorPart,faceIds}=selectDonorFaces(native,args.region,args.selection);
                const selected=faceIds?{...native,mesh:extract(native.mesh,faceIds)}:native;
                const rig=[...new Set(native.mesh.skins??[])].filter(n=>n>=0).map(label=>{const points=native.mesh.vertices.filter((_,i)=>native.mesh.skins[i]===label);return {label,vertices:points.length,...bounds({vertices:points}),centroid:[0,1,2].map(a=>points.reduce((n,v)=>n+v[a],0)/points.length)};});
                return illustrated({...cache.gameData(args.kind,row.id),variant:native.variant,region:donorPart?.key??'whole',warnings:native.warnings,vertices:selected.mesh.vertices.length,faces:selected.mesh.faces.length,bounds:bounds(selected.mesh),rig,parts:native.parts.map(({faces,...part})=>({...part,faceCount:faces.length})),palette:collectPaintPalette([{mesh:selected.mesh}],{limit:40}),...(args.geometry?{geometry:geometry(native.mesh,args,faceIds??undefined)}:{})},selected,args.kind,args.preview);
            }
            if(args.kind==='graphic'){const effect=cache.effect(row.id);return illustrated({...row,vertices:effect.mesh?.vertices.length,faces:effect.mesh?.faces.length,frameCount:effect.frames?.length,previewUrl:`/api/visual-effect?id=${row.id}`},effect,'graphic',args.preview);}
            if(args.kind==='texture'){const texture=cache.texture(row.id);return illustrated({...row,size:texture.size,frameCount:texture.frames.length,material:texture.material},texture,'texture',args.preview);}
            if(args.kind==='motion'&&args.preview)return illustrated(row,cache.movementPreview(row.id,{actor:'player'}),'motion',true);
            if(args.kind==='sound'&&args.preview){const response=result(row);response.content.push({type:'audio',mimeType:'audio/wav',data:cache.sound(row.id,1).toString('base64')});return response;}
            return result(row);
        }
        if(name==='gear_create'){
            const items=[],reserved=[];
            for(const entry of args.items){
                const item='template' in entry
                    ?createItem(entry.template,reserved,args.appearance,args.intent)
                    :copyGearItem(gearItem(read(entry.projectId,entry.revision).project,entry.item),allocate,reserved);
                if(entry.name)item.name=entry.name;
                items.push(item);reserved.push(item.ids);
            }
            let p=args.set||items.length>1?{format:SET_FORMAT,id:`gear-set-${randomUUID().slice(0,8)}`,kind:'gear',name:args.name,items}:{...items[0],name:args.name};
            const edited=applyGearPlan(p,args.operations,context);visualChecks(edited.project);return result({...summary(save(edited.project)),applied:edited.events});
        }
        if(name==='gear_import')return result(summary(save(copyDocument(args.project,args.name))));
        const saved=read(args.projectId,args.revision),p=saved.project;
        if(name==='gear_inspect'){
            if(args.view==='project')return result(saved);if(args.view==='summary')return result(summary(saved));if(args.view==='history')return result({projectId:p.id,revision:saved.revision,versions:history(p.id),retention:'Up to 8 previous versions and 16 MiB per project, shared with all UI saves and Creator agents.'});
            const item=gearItem(p,args.item),base={projectId:p.id,revision:saved.revision,itemId:item.id};
            if(args.view==='construction')return result({...base,...construction(item,args.variant)});
            if(args.view==='animation'){const fit=compileGearVisualMesh(item,args.variant);const binding=gearFitting(item,args.variant,fit.mesh,fit.compiled),fitting=binding?{editable:binding.editable,reason:binding.reason,rigLabel:binding.rigLabel,vertexCount:binding.vertexIndices.length}:null;return result({...base,animations:item.animations,alignments:item.animationAlignments,variant:args.variant,pivot:gripPivot(item,args.variant),fitting,units:'Position and pivot use native model units (+Y down); rotations use degrees in the hand frame. Alignments apply after player posing to the entire held item.'});}
            if(args.view==='data')return result({...base,name:item.name,examine:item.examine,members:item.members,baseId:item.baseId,ids:item.ids,settings:item.settings,animations:item.animations,animationAlignments:item.animationAlignments,animationDependencies:item.animationDependencies});
            if(args.view==='parts')return result({...base,parts:item.parts.slice(args.offset,args.offset+args.limit).map(partSummary),total:item.parts.length});
            if(args.view==='effects')return result({...base,effects:item.effects});if(args.view==='visuals')return result({...base,visuals:item.visuals});
            if(args.view==='palette')return result({...base,palette:collectPaintPalette(args.part?[gearPart(item,args.part)]:item.parts,{textureMode:'replace',limit:256})});
            const part=gearPart(item,args.part),openings=connectionOpenings(item.parts,part.id);return result({...base,part:partSummary(part),...geometry(part.mesh,args),openings:openings.slice(args.offset,args.offset+args.limit),openingCount:openings.length});
        }
        if(name==='gear_edit'){
            const edited=applyGearPlan(p,args.operations,context);visualChecks(edited.project);const next=args.dryRun?{project:edited.project,revision:saved.revision}:save(edited.project,saved);return result({...summary(next),dryRun:args.dryRun,unchanged:args.dryRun,applied:edited.events});
        }
        if(name==='gear_preview'){
            const draft=args.operations.length>0,document=draft?applyGearPlan(p,args.operations,context).project:p;
            const previewCache=cacheForProject(document);
            const sheet=gearContactSheet(document,args,previewCache,ref=>{
                const dependency=documentItems(document).flatMap(item=>item.animationDependencies).find(d=>d.projectId===ref);
                const query=dependency?String(dependency.sequenceId):ref;
                return choose(previewCache.movementChoices(query,0,{actor:'player'}).rows,query,'player movement');
            });
            const metadata={projectId:p.id,revision:saved.revision,...sheet.metadata,width:sheet.width,height:sheet.height,panels:sheet.panels,frames:sheet.frames,reviewUrl:reviewUrl(p.id),draft,...(!draft&&args.format==='animation'?{artifact:previewArtifact(saved,args,sheet.png)}:{})};
            return {structuredContent:metadata,content:[{type:'text',text:JSON.stringify(metadata)},{type:'image',mimeType:'image/png',data:sheet.png.toString('base64')}]};
        }
        if(name==='gear_compare'){
            const item=gearItem(p,args.item),diagnostic=construction(item,args.variant),main=diagnostic.contributors[0];
            const donor=args.source?source(args.sourceKind,args.source,args.sourceVariant??args.variant):main?cache.describe(main.kind,main.id,main.variant):cache.describe('item',item.baseId,args.variant);
            const left=donor.mesh,right=assemble(item.parts,args.variant);if(!right.faces.length)gearError('EMPTY_VIEW','Assemble visible geometry before comparing this view.');
            const vertices=[...left.vertices,...right.vertices],faces=[...left.faces,...right.faces.map(f=>[...f.slice(0,3).map(i=>i+left.vertices.length),f[3]])].map(f=>[...f.slice(0,3),5000]),mesh={vertices,faces};
            const frames=[{vertices,alpha:[...left.faces.map((_,i)=>left.alpha?.[i]??0),...right.faces.map(()=>255)]},{vertices,alpha:[...left.faces.map(()=>255),...right.faces.map((_,i)=>right.alpha?.[i]??0)]}];
            const sheet=animationContactSheet({mesh,frames,times:[0,1],views:args.views,size:args.size,rig:{joints:[]},flat:args.mode==='silhouette'}),metadata={projectId:p.id,revision:saved.revision,columns:[donor.name,item.name],sharedScale:true,construction:diagnostic,width:sheet.width,height:sheet.height};
            return {structuredContent:metadata,content:[{type:'text',text:JSON.stringify(metadata)},{type:'image',mimeType:'image/png',data:sheet.png.toString('base64')}]};
        }
        if(name==='gear_simulate'){
            const item=gearItem(p,args.item),rule=item.effects.special;
            const sources=new Set([rule?.nativeFrom,...(rule?.nativeFeatures??[]).map(feature=>feature.source)].filter(Number.isInteger));
            const references=[...sources].map(id=>resolve('special',String(id)));
            const weapon=isGearSet(p)?equippedItems(p,{},item.id).find(member=>member.settings.equipmentType==='WEAPON')??item:item;
            const ammunition=rule?cache.previewAmmunition(weapon.baseId):null;
            const preview=rule?combatPreview(weapon,rule,{preset:args.preset,impactMs:args.impactMs,references,targetIsPlayer:args.targetIsPlayer,ammoStrength:ammunition?.strength,ammoName:ammunition?.name}):null;
            return result({projectId:p.id,revision:saved.revision,itemId:item.id,weaponId:weapon.id,ammunition,special:preview,passives:item.effects.passives.map(effect=>({id:effect.id,name:effect.name,trigger:effect.trigger,estimate:previewPassive(effect,args.context)})),note:'Deterministic UI estimates. Native callbacks, proc chances, equipment requirements and combat state need an in-game check.'});
        }
        if(name==='gear_validate'){try{const compiled=compile(p),bytes=pluginZip(compiled);return result({projectId:p.id,revision:saved.revision,exportReady:true,summary:compiled.summary,pluginBytes:bytes.length,requirements:requirements(p),warnings:documentItems(p).flatMap(item=>item.warnings)});}catch(error){return result({projectId:p.id,revision:saved.revision,exportReady:false,errors:[{code:error.code??'EXPORT_VALIDATION',message:error.message}],next:'Correct this issue with gear_edit, then validate the returned revision.'});}}
        if(name==='gear_export'){const compiled=args.format==='plugin'?compile(p):null,bytes=compiled?pluginZip(compiled):Buffer.from(JSON.stringify(p,null,2));return result({...summary(saved),format:args.format,artifact:artifact(saved,args.format,bytes),summary:compiled?.summary,requirements:requirements(p),installed:false});}
        if(name==='gear_restore'){
            if(!args.version&&!args.copyName)gearError('INVALID_ARGUMENTS','Choose a history version or copyName.');let restored=p;
            if(args.version){if(!REVISION.test(args.version))gearError('INVALID_REVISION','Choose a returned history revision.');if(!history(p.id).some(row=>row.revision===args.version))gearError('VERSION_EXPIRED','This recovery version is unavailable. Import an editable backup instead.');restored=store.version(p.id,args.version);}
            if(args.copyName)restored=copyDocument(restored,args.copyName);visualChecks(restored);return result(summary(save(restored,args.copyName?null:saved)));
        }
        gearError('UNKNOWN_TOOL','Unsupported gear tool.');
    }catch(error){return contract.errorResult(error);}}
    const agent={call,artifactFile(projectId,filename){validId(projectId);const preview=/^[a-f0-9]{20}-preview-[a-f0-9]{12}\.png$/.test(filename);if(!preview&&!/^[a-f0-9]{20}-(?:plugin\.zip|project\.json)$/.test(filename))gearError('INVALID_ARTIFACT','Choose a returned gear artifact.');const file=path.join(preview?previewRoot:artifactRoot,projectId,filename);if(!fs.existsSync(file))gearError('ARTIFACT_EXPIRED','This export expired. Export the saved revision again.');return file;},readArtifact(args){const file=agent.artifactFile(args.projectId,args.filename);return {mimeType:file.endsWith('.zip')?'application/zip':file.endsWith('.png')?'image/png':'application/json',blob:fs.readFileSync(file).toString('base64')};}};
    return agent;
}
