import {makePart,SLOTS,SKILLS,BONUSES,GEAR_NUMBERS,GEAR_FLAGS} from './project.mjs';
import {validateDocument,documentItems,isGearSet,SET_FORMAT,SET_ITEM_LIMIT,removeSetItem,fullSetRequirement} from './gear-set.mjs';
import {bounds,extract,regionFaces,nearestRig,reparentPart,connectionDependents} from './mesh.mjs';
import * as sculpt from './sculpt.mjs';
import {parsePaintColour,createBrushPlan,createPalettePlan,createMaterialPalettePlan,applyPaintPlan,sourceMaterialPlan,restoreSourceMaterials} from './paint.mjs';
import {shapeMesh,validateShape} from './shapes.mjs';
import {placeShapeMesh} from './npc-design.mjs';
import {fitGearRig} from './gear-design.mjs';
import {copyParts,pasteParts} from './part-clipboard.mjs';
import {generateGearViews,gearViewParts} from './gear-views.mjs';
import {newSpecial,newNativeSpecial,newPassive,effectPreset} from './effects.mjs';
import {gearPreviewSequence} from './gear-preview.mjs';
import {newTexture,newParticles,newModelTrack,newGearAlignment,visualLayers} from './gear-visuals.mjs';

export function gearError(code,message,details={}){throw Object.assign(new Error(message),{code,details});}
export const normalized=value=>String(value).trim().toLowerCase();
export function choose(rows,reference,kind){
    const exact=rows.filter(row=>String(row.id)===String(reference));if(exact.length===1)return exact[0];
    const named=rows.filter(row=>normalized(row.name)===normalized(reference));if(named.length===1)return named[0];
    gearError(named.length?'AMBIGUOUS_ASSET':'ASSET_NOT_FOUND',`Choose an exact returned ${kind} ID or unique name.`,{reference,candidates:(named.length?named:rows).slice(0,20).map(({id,name})=>({id,name}))});
}
export function gearItem(document,reference){const items=documentItems(document);if(!reference&&items.length===1)return items[0];return choose(items,reference,'set item');}
export const gearPart=(item,reference)=>choose(item.parts,reference,'part');
export function selectGearFaces(mesh,selection={}){
    const indices=selection.indices?new Set(selection.indices):null,region=selection.region?new Set(regionFaces(mesh,selection.region)):null;
    if(selection.bounds&&selection.bounds.min.some((n,i)=>n>selection.bounds.max[i]))gearError('INVALID_SELECTION','Selection minimum exceeds maximum.');
    for(const index of indices??[])if(!mesh.faces[index])gearError('INVALID_SELECTION','A selected face does not exist.',{index,faceCount:mesh.faces.length});
    if(selection.connectedTo!==undefined&&!mesh.faces[selection.connectedTo])gearError('INVALID_SELECTION','The connected seed face does not exist.');
    const connected=selection.connectedTo===undefined?null:sculpt.connectedFaces(mesh,new Set([selection.connectedTo]));
    const colour=selection.colour===undefined?undefined:parsePaintColour(selection.colour);
    return new Set(mesh.faces.flatMap((face,index)=>{
        const center=[0,1,2].map(axis=>face.slice(0,3).reduce((sum,i)=>sum+mesh.vertices[i][axis],0)/3);
        const hit=(!indices||indices.has(index))&&(!region||region.has(index))&&(!connected||connected.has(index))&&(colour===undefined||face[3]===colour)&&(selection.texture===undefined||(mesh.textures?.[index]??-1)===selection.texture)&&(selection.skin===undefined||face.slice(0,3).some(i=>(mesh.skins?.[i]??-1)===selection.skin))&&(!selection.bounds||center.every((n,i)=>n>=selection.bounds.min[i]&&n<=selection.bounds.max[i]));
        return hit!==!!selection.invert?[index]:[];
    }));
}
export function selectDonorFaces(source, region, selection) {
    const selected = selection ? selectGearFaces(source.mesh, selection) : null;
    const donorPart = region === 'whole' ? null : choose(source.parts.map(part => ({...part, id: part.key})), region, 'donor region');
    const faceIds = donorPart ? donorPart.faces.filter(index => !selected || selected.has(index)) : selected;
    if (faceIds && !(faceIds.size ?? faceIds.length)) gearError('EMPTY_SELECTION', 'These filters select no donor faces.');
    return {donorPart, faceIds};
}

const checkKeys=(values,allowed,kind)=>{for(const key of Object.keys(values))if(!allowed.includes(key))gearError('INVALID_FIELD',`Unsupported ${kind} field: ${key}.`,{allowed});};
const settingKeys=[...Object.keys(GEAR_NUMBERS),...GEAR_FLAGS,'equipmentType','weaponInterface','bonuses','requirements','specialFrom','specialEnergy'];
const partKeys=['name','visible','position','rotation','scale','pivot','mirror','pair','bindLabel','bindBone','twinBindLabel','twinBindBone','rigMode','donorPivot','donorBasis','role','motion'];
function namedValues(array,values,names){for(const [key,value]of Object.entries(values??{})){const index=/^\d+$/.test(key)?Number(key):names.findIndex(name=>normalized(name)===normalized(key));if(index<0||index>=names.length)gearError('INVALID_FIELD',`Unknown field ${key}.`,{allowed:names});array[index]=value;}}
function patch(item,op){
    if(!op.path.startsWith('/'))gearError('INVALID_PATH','Use a JSON pointer beginning with /.');
    const keys=op.path.slice(1).split('/').map(key=>key.replace(/~1/g,'/').replace(/~0/g,'~'));
    if(keys.some(key=>['__proto__','prototype','constructor'].includes(key))||!['name','examine','members','settings','parts','effects','visuals','animations','animationDependencies','animationAlignments'].includes(keys[0]))gearError('INVALID_PATH','This path is not an editable gear field.');
    let target=item;for(const key of keys.slice(0,-1)){if(!target||typeof target!=='object'||!Object.hasOwn(target,key))gearError('INVALID_PATH','An intermediate path does not exist.',{path:op.path});target=target[key];}
    const key=keys.at(-1);if(!target||typeof target!=='object')gearError('INVALID_PATH','The parent path is not an object.');
    if(Array.isArray(target)){
        const index=key==='-'?target.length:/^(0|[1-9]\d*)$/.test(key)?Number(key):-1;
        if(index<0||index>target.length||op.remove&&index===target.length)gearError('INVALID_PATH','The array index is outside this field.');
        if(op.remove)target.splice(index,1);else {if(op.value===undefined)gearError('INVALID_ARGUMENTS','A patch needs value or remove=true.');target[index]=structuredClone(op.value);}
    }else if(op.remove){if(!Object.hasOwn(target,key))gearError('INVALID_PATH','The field to remove does not exist.');delete target[key];}
    else {if(op.value===undefined)gearError('INVALID_ARGUMENTS','A patch needs a value.');target[key]=structuredClone(op.value);}
}

/** The UI and MCP share all geometry/material/effect validators and algorithms. */
export function applyGearPlan(input,operations,context){
    let document=validateDocument(input);const events=[];
    for(const [operationIndex,op]of operations.entries())try{
        const event={type:op.type};
        if(op.type==='document_name')document.name=op.name;
        else if(op.type==='reassign_ids'){context.reassign(document);event.identities=documentItems(document).map(item=>({itemId:item.id,ids:item.ids}));}
        else if(op.type==='item_add'||op.type==='item_copy'){
            if(!isGearSet(document))document={format:SET_FORMAT,id:document.id,kind:'gear',name:document.name,items:[document]};
            if(document.items.length>=SET_ITEM_LIMIT)gearError('ITEM_LIMIT',`A gear set supports at most ${SET_ITEM_LIMIT} items.`);
            const reserved=document.items.map(item=>item.ids);
            const item=op.type==='item_add'
                ?context.createItem(op.template,reserved)
                :context.copyItem(gearItem(op.source?context.readProject(op.source.projectId,op.source.revision):document,op.item),reserved);
            if(op.name)item.name=op.name;document.items.push(item);event.itemId=item.id;event.name=item.name;
        }else if(op.type==='item_remove'){if(!isGearSet(document))gearError('INVALID_SET','Keep at least one gear item.');removeSetItem(document,gearItem(document,op.item).id);}
        else{
            const item=gearItem(document,op.item);event.itemId=item.id;
            if(op.type==='design'){item.design={intent:op.intent,brief:op.brief};
            }else if(op.type==='settings'){
                if(op.name!==undefined)item.name=op.name;if(op.examine!==undefined)item.examine=op.examine;if(op.members!==undefined)item.members=op.members;
                checkKeys(op.values??{},settingKeys,'setting');Object.assign(item.settings,structuredClone(op.values??{}));namedValues(item.settings.bonuses,op.bonuses,BONUSES);namedValues(item.settings.requirements,op.requirements,SKILLS);
            }else if(op.type==='part_add'){
                const source=context.source(op.sourceKind,op.source,op.sourceVariant??(op.sourceKind==='npc'?'body':op.variant==='all'?'inventory':op.variant));
                const part=makePart(source,op.variant),{donorPart,faceIds}=selectDonorFaces(source,op.region,op.selection);
                if(donorPart){part.source.region=donorPart.key;part.role=donorPart.role;}
                if(op.selection)part.source.region='selected';
                if(faceIds)part.mesh=extract(source.mesh,faceIds);
                if(op.fitRig)nearestRig(part.mesh,context.rigMesh(item,op.variant));
                if(op.name)part.name=op.name;item.parts.push(part);
                if(op.parent){const parent=gearPart(item,op.parent);reparentPart(item.parts,part.id,parent.id);const added=gearPart(item,part.id);added.rigMode='parent';}
                event.partId=part.id;event.name=part.name;
            }else if(op.type==='fit_rig'){
                const part=gearPart(item,op.part),source=context.source('item',op.source??String(item.baseId),part.variant);
                Object.assign(event,fitGearRig(item,part,source.mesh,op.labels));
            }else if(op.type==='shape'){
                const spec=validateShape(op.spec),old=op.part?gearPart(item,op.part):null;
                if(!old&&!op.variant)gearError('INVALID_ARGUMENTS','Choose a model view for the new shape.');
                if(old&&visualLayers(item.visuals).some(({layer})=>layer.partId===old.id))gearError('VISUAL_TARGET_REPLACED','Remove or retarget visual layers before regenerating this component.');
                if(old&&(connectionDependents(item.parts,new Set([old.id])).size>1||item.parts.some(p=>p.parentId===old.id)||old.mesh.vertexLinks))gearError('PART_DEPENDENCIES','Regenerate the component before adding children or connections.');
                const part=old??makePart({kind:'item',id:item.baseId,variant:op.variant,name:op.name??'Custom component',mesh:shapeMesh(spec)},op.variant,'custom');
                const previous=part.mesh,mesh=placeShapeMesh(shapeMesh(spec),part.shapePlacement);
                if(old&&previous.vertices.length===mesh.vertices.length&&previous.faces.length===mesh.faces.length){mesh.skins=previous.skins;mesh.bones=previous.bones;mesh.weights=previous.weights;}
                part.mesh=mesh;part.shape=spec;part.source.region='custom';delete part.geometrySource;if(op.name)part.name=op.name;if(!old)item.parts.push(part);
                if(op.fitRig&&['male','female'].includes(part.variant))fitGearRig(item,part,context.source('item',String(item.baseId),part.variant).mesh);
                event.partId=part.id;
            }else if(op.type==='part_copy'){
                const donor=op.sourceProjectId?gearItem(context.readProject(op.sourceProjectId),op.sourceItem):op.sourceItem?gearItem(document,op.sourceItem):item;
                const part=gearPart(donor,op.part),copied=copyParts(donor,part.id),result=pasteParts(item,copied,op.variant),ids=new Map([...copied.frames,...copied.parts].map((row,index)=>[row.id,result.parts[item.parts.length+index].id]));
                item.parts=result.parts;if(op.name)gearPart(item,result.selected).name=op.name;
                if(op.visuals)for(const {type,layer}of visualLayers(donor.visuals))if(ids.has(layer.partId))item.visuals[type].push({...structuredClone(layer),id:crypto.randomUUID(),partId:ids.get(layer.partId)});
                event.partId=result.selected;event.copiedParts=result.count;
            }else if(op.type==='part_update'){
                const part=gearPart(item,op.part);checkKeys(op.values,partKeys,'part');Object.assign(part,structuredClone(op.values));event.partId=part.id;
            }else if(op.type==='part_parent'){
                const part=gearPart(item,op.part),parent=op.parent?gearPart(item,op.parent):null;reparentPart(item.parts,part.id,parent?.id??null);gearPart(item,part.id).rigMode=op.follow&&parent?'parent':'source';
            }else if(op.type==='part_remove'){
                const ids=connectionDependents(item.parts,new Set([gearPart(item,op.part).id]));item.parts=item.parts.filter(part=>!ids.has(part.id));for(const type of ['textures','particles','models'])item.visuals[type]=item.visuals[type].filter(layer=>!ids.has(layer.partId));event.removedParts=[...ids];
            }else if(op.type==='generate_views'){
                const references={};for(const variant of ['male',...op.targets])try{references[variant]=context.source('item',String(item.baseId),variant).mesh;}catch{}
                const generated=generateGearViews(item,op.targets,references);
                item.parts=generated.parts;item.visuals=generated.visuals;if(generated.iconSettings)Object.assign(item.settings,generated.iconSettings);event.notes=generated.notes;
            }else if(op.type==='special'){
                item.effects.special=op.remove?null:{...(op.template?newNativeSpecial(context.special(op.template)):item.effects.special??newSpecial()),...structuredClone(op.values)};item.settings.specialFrom=-1;
            }else if(op.type==='passive'){
                let effect=op.effect?choose(item.effects.passives,op.effect,'passive'):null;
                if(op.remove){if(!effect)gearError('INVALID_EFFECT','Choose a passive to remove.');item.effects.passives.splice(item.effects.passives.indexOf(effect),1);}
                else{
                    if(!effect){effect={...(op.preset?effectPreset(op.preset):newPassive()),id:`effect-${crypto.randomUUID()}`};item.effects.passives.push(effect);}
                    Object.assign(effect,structuredClone(op.values));if(op.fullSet){if(!isGearSet(document))gearError('INVALID_SET','Create a gear set before requiring its pieces.');effect.set=fullSetRequirement(document,item.id);}event.effectId=effect.id;
                }
            }else if(op.type==='visual'){
                const rows=item.visuals[op.kind];let layer=op.layer?choose(rows,op.layer,'visual layer'):null;if(op.copy&&!layer)gearError('INVALID_LAYER','Choose a source layer to copy.');
                if(op.remove){if(!layer)gearError('INVALID_LAYER','Choose a layer to remove.');rows.splice(rows.indexOf(layer),1);}
                else{
                    const target=op.part?gearPart(item,op.part):layer?gearPart(item,layer.partId):null;if(!target)gearError('INVALID_LAYER','Choose a target part for a new visual layer.');
                    if(op.copy||!layer){layer=op.copy?{...structuredClone(layer),id:crypto.randomUUID()}:{textures:newTexture,particles:newParticles,models:newModelTrack}[op.kind](target.id);if(!layer?.id)gearError('INVALID_LAYER','Choose a source layer to copy.');rows.push(layer);}
                    if(target.id!==layer.partId){delete layer.space;delete layer.viewSourceId;delete layer.viewTwin;if(op.kind==='textures')layer.faces=[];if(op.kind==='models')layer.vertices=[];}
                    checkKeys(op.values,Object.keys(layer).filter(key=>!['id','partId'].includes(key)),'visual layer');layer.partId=target.id;Object.assign(layer,structuredClone(op.values));
                    if(op.index!==undefined){rows.splice(rows.indexOf(layer),1);rows.splice(op.index,0,layer);}event.layerId=layer.id;
                }
            }else if(op.type==='animation_align'){
                if(!['WEAPON','SHIELD'].includes(item.settings.equipmentType))gearError('INVALID_SLOT','Align a held weapon or shield.');
                if(!!op.motion===!!op.role)gearError('INVALID_ARGUMENTS','Choose motion or role for the alignment.');
                const sequenceId=op.motion?context.motion(op.motion).id:op.role==='special'?item.effects.special?.animation:gearPreviewSequence(item,op.role);
                if(!Number.isInteger(sequenceId)||sequenceId<0)gearError('INVALID_MOTION','Choose an actual compatible player movement before aligning.');
                for(const variant of op.variant==='both'?['male','female']:[op.variant]){
                    const index=item.animationAlignments.findIndex(a=>a.sequenceId===sequenceId&&a.variant===variant);
                    if(op.reset){if(index>=0)item.animationAlignments.splice(index,1);continue;}
                    const alignment=index<0?newGearAlignment(sequenceId,variant,context.gripPivot(item,variant)):item.animationAlignments[index];
                    for(const key of ['pivot','position','rotation'])if(op[key]!==undefined)alignment[key]=[...op[key]];
                    if(index<0)item.animationAlignments.push(alignment);
                }
                event.sequenceId=sequenceId;event.alignments=item.animationAlignments.filter(a=>a.sequenceId===sequenceId);
            }else if(op.type==='animation'){
                if(op.saved&&op.motion){const motion=context.savedAnimation(op.motion);if(motion.actorKind!=='player')gearError('INCOMPATIBLE_RIG','Gear requires a player animation.');item.animations[op.role]=motion.sequenceId;item.animationDependencies=item.animationDependencies.filter(d=>d.sequenceId!==motion.sequenceId);item.animationDependencies.push({projectId:motion.id,sequenceId:motion.sequenceId,pluginName:motion.pluginName});}
                else item.animations[op.role]=op.motion?context.motion(op.motion).id:-1;
                item.animationDependencies=item.animationDependencies.filter(d=>Object.values(item.animations).includes(d.sequenceId)||item.animationAlignments.some(a=>a.sequenceId===d.sequenceId));
            }else if(op.type==='patch')patch(item,op);
            else if(op.type==='connect'){
                const first=gearPart(item,op.source),second=gearPart(item,op.destination);
                const options={...op.options,variant:first.variant};
                let plan;
                if(op.mode==='openings'){
                    const a=sculpt.connectionOpenings(item.parts,first.id)[op.sourceOpening];
                    const b=sculpt.connectionOpenings(item.parts,second.id)[op.targetOpening];
                    plan=sculpt.planBridge(item.parts,a,b,options);
                }else if(op.mode==='guided'){
                    plan=sculpt.planGuidedConnection(item.parts,first.id,second.id,options);
                }else{
                    const sourceHit=sculpt.connectionHit(item.parts,first,op.sourceHit);
                    const targetHit=sculpt.connectionHit(item.parts,second,op.targetHit);
                    if(op.mode==='placed'){
                        plan=sculpt.planPlacedConnection(item.parts,first.id,second.id,{...options,sourceHit:sourceHit??options.sourceHit,targetHit:targetHit??options.targetHit});
                    }else{
                        if(!sourceHit||!targetHit)gearError('MISSING_CONNECTION_FACES','Supply sourceHit and targetHit for this connection mode.');
                        const a=sculpt.pickConnectionSurface(item.parts,sourceHit,op);
                        const b=sculpt.pickConnectionSurface(item.parts,targetHit,op);
                        plan=op.mode==='surface'
                            ?sculpt.planSurfaceConnection(item.parts,a,b,{...options,placement:op.placement})
                            :sculpt.planBridge(item.parts,a,b,options);
                    }
                }
                if(op.mirror)plan=sculpt.mirrorConnectionPlan(item.parts,plan);
                if(op.removeEnclosed||op.removeLoose)plan=sculpt.planConnectionCleanup(item.parts,plan,op);
                for(const [id,replacement]of plan.replacements??[])Object.assign(gearPart(item,id),replacement);
                if(op.name)plan.part.name=op.name;
                item.parts.push(plan.part);event.partId=plan.part.id;
                if(plan.cleanup)event.cleanup=plan.cleanup;
            }else if(op.type==='palette'){
                if(!!op.colours===!!op.swaps)gearError('INVALID_ARGUMENTS','Supply palette colours or material-family swaps.');
                if(op.variation!==undefined&&!op.colours)gearError('INVALID_ARGUMENTS','Palette variation requires colours.');
                const parts=op.parts?gearViewParts(item.parts,op.parts.map(ref=>gearPart(item,ref))):item.parts;
                const plans=op.swaps?parts.map(part=>{const origin=part.geometrySource??part.source,source=op.fromSource&&!part.shape&&!['custom','generated'].includes(origin.region)?context.source(origin.kind,String(origin.id),origin.variant).mesh:null;return createMaterialPalettePlan(part,op.swaps,{source,keepShading:op.keepShading});}):[createPalettePlan(parts,op.colours,op)];
                const plan={changes:plans.flatMap(p=>p.changes),skippedTextures:plans.reduce((n,p)=>n+p.skippedTextures,0)};event.changedFaces=applyPaintPlan(parts,plan);event.skippedTextures=plan.skippedTextures;
            }else if(op.type==='mesh'&&!op.part){
                if(!op.variant)gearError('INVALID_ARGUMENTS','Choose a model view for new geometry.');const part=makePart({name:op.name??'Custom mesh',kind:'item',id:item.baseId,variant:op.variant,mesh:op.mesh},op.variant,'custom');if(op.fitRig)nearestRig(part.mesh,context.rigMesh(item,op.variant));item.parts.push(part);event.partId=part.id;
            }else{
                const part=gearPart(item,op.part),mesh=part.mesh;event.partId=part.id;
                const faces=()=>selectGearFaces(mesh,op.selection);
                if(op.type==='mesh'){part.mesh=structuredClone(op.mesh);part.source.region='custom';delete part.shape;delete part.geometrySource;delete part.geometryPlacement;if(op.fitRig)nearestRig(part.mesh,context.rigMesh(item,part.variant));}
                else if(op.type==='vertices'){
                    for(const update of op.updates)if(!mesh.vertices[update.index])gearError('INVALID_VERTEX','A vertex does not exist.',{index:update.index});
                    let updates=new Map(op.updates.map(row=>[row.index,row.position]));if(op.mirror)updates=sculpt.mirroredVertexUpdates(mesh,updates,part.pivot[0]);const plan=sculpt.safeVertexUpdates(mesh,updates);if(plan.skipped)gearError('INVALID_GEOMETRY','The vertex edit would fold or collapse faces.',{skipped:plan.skipped});sculpt.applyVertexUpdates(mesh,plan.updates);
                }else if(op.type==='sculpt'){
                    const options={...op,faces:faces(),pivot:part.pivot[0]},plan=op.tool==='offset'?sculpt.planRegionOffset(mesh,options.faces,options):op.tool==='flatten'&&!op.center?sculpt.planFlatten(mesh,options.faces,options):sculpt.planSculpt(mesh,{...options,center:op.center??bounds(mesh).center});event.changedVertices=sculpt.applyVertexUpdates(mesh,plan.updates);event.skipped=plan.skipped;
                }else if(op.type==='faces_delete')part.mesh=sculpt.deleteFaces(mesh,faces());
                else if(op.type==='face_add')part.mesh=sculpt.buildFace(mesh,op.corners.map(c=>typeof c==='number'?{vertex:c}:c),{...op,pivot:part.pivot[0]});
                else if(op.type==='fill_opening')part.mesh=sculpt.fillOpening(mesh,op.vertices,op.materialFace,{...op,pivot:part.pivot[0]});
                else if(op.type==='paint'){const plan=createBrushPlan(part,faces(),op.colour,op);event.changedFaces=applyPaintPlan(item.parts,plan);event.skippedTextures=plan.skippedTextures;}
                else if(op.type==='restore_materials'){const source=context.source(part.source.kind,String(part.source.id),part.source.variant),plan=sourceMaterialPlan(mesh,source.mesh);event.changedFaces=restoreSourceMaterials(mesh,plan);event.skippedFaces=plan.skipped.length;}
                else if(op.type!=='palette')gearError('UNKNOWN_OPERATION','Unsupported gear operation.');
            }
        }
        events.push(event);
    }catch(error){error.details={...error.details,operationIndex,operationType:op.type,unchanged:true};throw error;}
    try{return {project:validateDocument(document),events};}catch(error){error.details={...error.details,unchanged:true,stage:'document validation'};throw error;}
}

export const gearDataFields={slots:SLOTS,skills:SKILLS,bonuses:BONUSES,numbers:GEAR_NUMBERS,flags:GEAR_FLAGS,settingKeys,partKeys};
