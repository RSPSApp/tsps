import {bounds,nearestRig,reparentPart,connectionDependents} from './mesh.mjs';
import {connectionOpenings} from './sculpt.mjs';

export function validateGearDesign(input={}){
 const {intent='unspecified',brief=''}=input;
 if(!['custom','variant','unspecified'].includes(intent)||typeof brief!=='string'||brief.length>3000)throw new Error('Choose a gear design intent and a brief of at most 3000 characters.');
 return {intent,brief};
}
// Triangle provenance explains construction. It cannot decide whether a bespoke
// blade or a native blade with an elaborate new hilt satisfies an artistic brief.
export function gearConstruction(item,sourceFor,variant='male'){
 const parts=item.parts.filter(p=>p.visible&&(p.variant===variant||p.variant==='all')),contributors=new Map(),rows=[];let total=0,borrowed=0;
 for(const part of parts){
  const visible=part.mesh.faces.flatMap((f,i)=>(part.mesh.alpha?.[i]??0)<250?[f]:[]),origin=part.geometrySource??part.source,mapping=part.mesh.geometryVertices??part.mesh.sourceVertices;
  let retained=0;
  if(!part.shape&&!['generated','custom'].includes(origin.region)){
   const donor=sourceFor(origin),triangles=new Set(donor.mesh.faces.map(f=>f.slice(0,3).sort((a,b)=>a-b).join('/')));
   retained=visible.filter(f=>triangles.has(f.slice(0,3).map(i=>mapping?.[i]??i).sort((a,b)=>a-b).join('/'))).length;
   if(retained){const key=`${origin.kind}/${origin.id}/${origin.variant}`,row=contributors.get(key)??{...origin,name:donor.name,faces:0};row.faces+=retained;contributors.set(key,row);}
  }
  total+=visible.length;borrowed+=retained;
  const openings=connectionOpenings(item.parts,part.id);
  rows.push({partId:part.id,name:part.name,faces:visible.length,donorFaces:retained,openingCount:openings.length,openings:openings.slice(0,32)});
 }
 const sources=[...contributors.values()].map(row=>({...row,share:row.faces/Math.max(1,total)})).sort((a,b)=>b.faces-a.faces),warnings=[];
 if(!total)warnings.push('Assemble visible geometry in this view.');
 if(item.design?.intent==='custom'&&sources[0]?.share>=.9)warnings.push('One donor supplies nearly all visible geometry. Inspect the silhouette and explain the reshaping, new hilt, fittings or other identity changes.');
 if(item.design?.intent==='custom'&&borrowed<total*.5)warnings.push('Most geometry is custom. Review surface detail carefully and use native donor fittings where they improve quality. A bespoke blade can still be appropriate.');
 return {variant,design:item.design,visibleFaces:total,contributors:sources,composition:{donorFaces:borrowed,customFaces:total-borrowed,donorShare:borrowed/Math.max(1,total),measurement:'Triangle provenance, not a quality or originality score. No NPC donor-percentage requirement applies to gear.'},parts:rows,openingCount:rows.reduce((n,p)=>n+p.openingCount,0),warnings,next:'Inspect visible joins, grip, silhouette and materials. Open boundaries may be intentional or covered. Finish in Paint with an assembly-wide palette, then review every model view and complete movement.'};
}

export function fitGearRig(item,part,reference,labels){
 if(!['male','female'].includes(part.variant))throw new Error('Fit a Male worn or Female worn part to the player rig.');
 if(connectionDependents(item.parts,new Set([part.id])).size>1||item.parts.some(p=>p.parentId===part.id)||part.mesh.vertexLinks||part.pair)throw new Error('Fit this part before adding children, pairs or connections.');
 for(let ancestor=item.parts.find(p=>p.id===part.parentId);ancestor;ancestor=item.parts.find(p=>p.id===ancestor.parentId))if(ancestor.pair)throw new Error('Fit this part before pairing its parent.');
 const used=reference.vertices.flatMap((_,i)=>(reference.skins?.[i]>=0||reference.bones?.[i]?.length)&&(!labels?.length||labels.includes(reference.skins?.[i]))?[i]:[]);
 if(!used.length)throw new Error('Choose native rig labels present in the worn template.');
 const target={vertices:used.map(i=>reference.vertices[i]),skins:used.map(i=>reference.skins?.[i]??-1),bones:used.map(i=>reference.bones?.[i]??[]),weights:used.map(i=>reference.weights?.[i]??[])};
 if(!part.geometrySource&&!part.shape){part.geometrySource=structuredClone(part.source);part.mesh.geometryVertices=[...(part.mesh.sourceVertices??part.mesh.vertices.map((_,i)=>i))];}
 reparentPart(item.parts,part.id,null);nearestRig(part.mesh,target);
 part.parentId=null;part.position=[0,0,0];part.rotation=[0,0,0];part.scale=[1,1,1];part.pivot=bounds(part.mesh).center;part.mirror=false;part.rigMode='source';part.bindLabel=-1;part.bindBone=-1;
 return {labels:[...new Set(part.mesh.skins)].filter(n=>n>=0),vertices:part.mesh.vertices.length};
}
