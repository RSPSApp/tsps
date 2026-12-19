import {worldPoint,extract} from './mesh.mjs';

export function validateNpcDesign(input){
 const d=input??{intent:'unspecified',brief:''};if(!['custom','variant','unspecified'].includes(d.intent))throw new Error('Choose custom design or source variant.');
 if(typeof d.brief!=='string'||d.brief.length>3000)throw new Error('The NPC design brief must be at most 3000 characters.');
 const notes=d.notes??{};for(const [key,value]of Object.entries(notes))if(!['silhouette','anatomy','outfit','equipment','motion'].includes(key)||typeof value!=='string'||value.length>1000)throw new Error('Invalid NPC design review notes.');
 return {intent:d.intent,brief:d.brief,notes:{...notes}};
}
// Construction diagnostics describe provenance, not visual quality or originality.
export function npcDesignReview(project,sourceFor){
 const visible=project.parts.filter(p=>p.visible&&!p.placeholder),sources=new Map(),whole=[],contributions=new Map();let total=0,borrowed=0;
 for(const part of visible){
  const faces=part.mesh.faces.filter((_,i)=>(part.mesh.alpha?.[i]??0)<250);total+=faces.length;
  if(part.source.region==='generated'||part.shape)continue;
  const origin=part.geometrySource??part.source,key=`${origin.kind}/${origin.id}/${origin.variant}`;
  if(!sources.has(key))sources.set(key,sourceFor(origin));const source=sources.get(key),mapping=part.mesh.geometryVertices??part.mesh.sourceVertices??part.mesh.vertices.map((_,i)=>i),donorFaces=new Set(source.mesh.faces.map(f=>f.slice(0,3).sort((a,b)=>a-b).join(',')));
  let retained=0,unchanged=0;
  const originalPoint=id=>{const v=source.mesh.vertices[id],m=part.geometryPlacement;if(!v)return null;return m?m.origin.map((n,a)=>n+v.reduce((sum,x,i)=>sum+x*m.basis[i][a],0)):v;};
  for(const face of faces){const vertices=face.slice(0,3),native=vertices.map(i=>mapping[i]);if(donorFaces.has([...native].sort((a,b)=>a-b).join(','))){retained++;if(vertices.every((v,i)=>originalPoint(native[i])?.every((n,a)=>Math.abs(n-part.mesh.vertices[v][a])<.25)))unchanged++;}}
  if(retained){borrowed+=retained;const row=contributions.get(key)??{kind:origin.kind,id:origin.id,variant:origin.variant,name:source.name,faces:0,parts:[]};row.faces+=retained;row.parts.push({id:part.id,name:part.name,faces:retained});contributions.set(key,row);}
  if(retained/source.mesh.faces.length>.7)whole.push({partId:part.id,name:part.name,sourceId:source.id,sourceName:source.name,donorFaces:source.mesh.faces.length,retainedTopologyFaces:retained,unchangedGeometryFaces:unchanged,shareOfVisibleFaces:faces.length});
 }
 for(const row of whole)row.shareOfVisibleFaces/=Math.max(1,total);
 const contributors=[...contributions.values()].map(row=>({...row,share:row.faces/Math.max(1,total)})).sort((a,b)=>b.faces-a.faces),detailFaces=total-borrowed,customShare=detailFaces/Math.max(1,total),meaningful=contributors.filter(row=>row.share>=.05),placeholders=project.parts.filter(p=>p.visible&&p.placeholder).map(p=>p.id),issues=[];
 if(placeholders.length||!visible.length)issues.push({code:'EMPTY_KITBASH',message:'Assemble visible donor pieces before reviewing the character.'});
 if(visible.length&&customShare>.5)issues.push({code:'GENERATED_GEOMETRY_DOMINATES',message:'Custom geometry forms most of this model. Build the main anatomy, outfit and equipment from native donor pieces; reserve generated geometry for minor details.'});
 if(visible.length&&meaningful.length<2)issues.push({code:'INSUFFICIENT_DONOR_VARIETY',message:'Use substantial visible pieces from several donors. A whole mob with a small accessory, or a model built mainly from new shapes, does not meet the kitbash brief.'});
 if(contributors[0]?.share>=.9||whole.some(row=>row.shareOfVisibleFaces>.65&&row.unchangedGeometryFaces/row.donorFaces>.35))issues.push({code:'SINGLE_DONOR_DOMINATES',message:'One vanilla donor still dominates the character. Combine substantial anatomy, clothing or equipment from other donors, then reshape and paint the assembly.'});
 const custom=project.design?.intent==='custom',requiresGeometryChanges=custom&&issues.length>0;
 return {intent:project.design?.intent??'unspecified',brief:project.design?.brief??'',visibleParts:visible.length,contributors,composition:{donorFaces:borrowed,detailFaces,donorShare:borrowed/Math.max(1,total),customShare,measurement:'Visible triangle provenance, not an artistic quality or originality score. Reshaping and paint keep donor provenance.'},donorWholeMeshes:whole,placeholders,issues,requiresGeometryChanges,warnings:custom?issues.map(issue=>issue.message):[],next:requiresGeometryChanges?'Kitbash the main character from several native sources, preserve their detail, reshape the joins and apply a coherent paint job. Use custom geometry for small additions.':'Review donor variety, preserved detail, coherent joins, paint and movement. Provenance diagnostics do not judge artistic quality.'};
}
export function placeShapeMesh(mesh,placement){if(placement){mesh.vertices=mesh.vertices.map(v=>placement.origin.map((n,a)=>n+v.reduce((sum,x,i)=>sum+x*placement.basis[i][a],0)));const [a,b,c]=placement.basis,det=a[0]*(b[1]*c[2]-b[2]*c[1])-a[1]*(b[0]*c[2]-b[2]*c[0])+a[2]*(b[0]*c[1]-b[1]*c[0]);if(det<0)mesh.faces=mesh.faces.map(f=>[f[2],f[1],f[0],f[3]]);}return mesh;}
// Refresh generated vertices without resetting the part's hierarchy or authored motion.
export function refreshPartBinding(part,source){
 const {labels,fit}=part.binding,placement=part.binding.placement??{origin:fit.position,basis:part.donorBasis??fit.scale.map((n,i)=>[0,1,2].map(a=>a===i?n:0))};
 const used=new Set(source.mesh.faces.flatMap(f=>f.slice(0,3))),candidates=[...used].filter(i=>(!labels.length||labels.includes(source.mesh.skins?.[i]))&&(source.mesh.skins?.[i]>=0||source.mesh.bones?.[i]?.length));
 if(!candidates.length)throw new Error('This source selection has no usable animation joints.');
 const native=candidates.map(i=>({i,point:placement.origin.map((n,a)=>n+source.mesh.vertices[i].reduce((sum,x,j)=>sum+x*placement.basis[j][a],0))}));
 const mapping=part.mesh.vertices.map((point,vertex)=>{let best=-1,distance=Infinity;const originalLabel=part.mesh.skins?.[vertex],matching=part.binding.preserveLabels&&originalLabel>=0?native.filter(row=>source.mesh.skins?.[row.i]===originalLabel):[];for(const row of matching.length?matching:native){const d=row.point.reduce((n,x,a)=>n+(x-point[a])**2,0);if(best<0||d<distance-Math.max(1,distance)*1e-10){best=row.i;distance=d;}}return best;});
 part.mesh.sourceVertices=mapping;part.mesh.skins=mapping.map(i=>source.mesh.skins?.[i]??-1);
 if(source.mesh.bones){part.mesh.bones=mapping.map(i=>[...(source.mesh.bones[i]??[])]);part.mesh.weights=mapping.map(i=>[...(source.mesh.weights?.[i]??[])]);}else{delete part.mesh.bones;delete part.mesh.weights;}
 return {mappedVertices:mapping.length,labels:[...new Set(part.mesh.skins)].filter(n=>n>=0)};
}
export function bindPartToSource(part,parts,source,{labels=[],sequences,preserveLabels=false,fit={scale:[1,1,1],position:[0,0,0]}}={}){
 for(const [key,min]of [['scale',.01],['position',-16000]])if(!Array.isArray(fit[key])||fit[key].length!==3||fit[key].some(n=>!Number.isFinite(n)||n<min||n>(key==='scale'?100:16000)))throw new Error('Invalid rig fitting transform.');
 if(parts.some(p=>p.parentId===part.id)&&(part.parentId||part.position.some(n=>n)||part.rotation.some(n=>n)||part.scale.some(n=>n!==1)))throw new Error('Bind the part before attaching children, or reset its placement first.');
 const origin=worldPoint([0,0,0],part,parts),basis=[0,1,2].map(a=>worldPoint([0,1,2].map(i=>i===a?1:0),part,parts).map((n,i)=>n-origin[i])),transform=v=>origin.map((n,a)=>n+v.reduce((sum,x,i)=>sum+x*basis[i][a],0));
 if(part.source.region!=='generated'&&!part.shape){part.geometrySource??=structuredClone(part.source);part.mesh.geometryVertices??=[...(part.mesh.sourceVertices??part.mesh.vertices.map((_,i)=>i))];const previous=part.geometryPlacement;part.geometryPlacement=previous?{origin:transform(previous.origin),basis:previous.basis.map(column=>transform(column).map((n,a)=>n-origin[a]))}:{origin,basis};}
 if(part.shape){const previous=part.shapePlacement;part.shapePlacement=previous?{origin:transform(previous.origin),basis:previous.basis.map(column=>transform(column).map((n,a)=>n-origin[a]))}:{origin,basis};}
 const points=part.mesh.vertices.map(v=>worldPoint(v,part,parts));
 part.mesh.vertices=points;part.position=[0,0,0];part.rotation=[0,0,0];part.scale=[1,1,1];part.pivot=[0,0,0];part.parentId=null;part.mirror=false;part.pair=false;part.rigMode='source';part.donorPivot=[0,0,0];delete part.donorBasis;
 part.source={kind:source.kind,id:source.id,variant:source.variant,region:part.source.region??'generated'};part.donorBasis=fit.scale.map((n,i)=>[0,1,2].map(a=>a===i?n:0));part.motion.mode='own';part.motion.sequences={...part.motion.sequences,...sequences};part.binding={kind:source.kind,id:source.id,variant:source.variant,labels:[...labels],preserveLabels,fit:structuredClone(fit),placement:{origin:[...fit.position],basis:structuredClone(part.donorBasis)}};return refreshPartBinding(part,source);
}

// Worn item meshes already contain the native weapon/hand alignment. A display
// rotation fitted to look upright at rest must not be baked into that alignment.
export function equipNativePart(part,parts,actor,item,rig,{size=1,handLabel}={}){
 if(!['male','female'].includes(item.variant)||item.kind!=='item')throw new Error('Choose a native male or female worn item mesh.');
 if(parts.some(p=>p.parentId===part.id))throw new Error('Equip the item before attaching decorations to it.');
 if(!actor.binding||actor.parentId||actor.rotation.some(n=>n)||actor.scale.some(n=>n!==1))throw new Error('Choose an unparented fitted body as the equipment motion driver.');
 const priorMotion=part.equipment?.actorPartId===actor.id?structuredClone(part.motion):null;
 const originSource=part.geometrySource??part.source;
 let faceIds=part.mesh.sourceFaces;
 if(!faceIds&&originSource.region!=='whole'){
  const mapping=part.mesh.geometryVertices??part.mesh.sourceVertices,faces=new Set(part.mesh.faces.map(f=>f.slice(0,3).map(i=>mapping?.[i]).sort((a,b)=>a-b).join('/')));
  faceIds=item.mesh.faces.flatMap((f,i)=>faces.has(f.slice(0,3).sort((a,b)=>a-b).join('/'))?[i]:[]);
 }
 if(faceIds&&!faceIds.length)throw new Error('This selected equipment part lost its native face mapping. Restore its source selection first.');
 const mesh=faceIds&&faceIds.length<item.mesh.faces.length?extract(item.mesh,faceIds):structuredClone(item.mesh),labels=[...new Set(mesh.skins??[])].filter(n=>n>=0);
 if(!labels.length||labels.some(label=>!rig.mesh.skins?.includes(label)))throw new Error('The complete actor rig does not contain this item’s native equipment joints.');
 handLabel??=labels.includes(50)?27:labels.includes(161)?28:labels[0];
 const hand=rig.mesh.vertices.filter((_,i)=>rig.mesh.skins?.[i]===handLabel);
 if(!hand.length)throw new Error('Choose a hand label present on the complete actor rig.');
 const grip=[0,1,2].map(a=>hand.reduce((n,v)=>n+v[a],0)/hand.length),placement=actor.binding.placement??{origin:actor.binding.fit.position,basis:actor.donorBasis},origin=placement.origin.map((n,a)=>n+actor.position[a]),basis=placement.basis;
 const paint=new Map(part.mesh.faces.map((f,i)=>[part.mesh.sourceFaces?.[i]??i,f[3]])),mapping=part.mesh.geometryVertices??(!part.geometrySource?part.mesh.sourceVertices:null),trianglePaint=new Map(mapping?part.mesh.faces.map(f=>[f.slice(0,3).map(i=>mapping[i]).sort((a,b)=>a-b).join('/'),f[3]]):[]);
 mesh.faces.forEach((f,i)=>{const id=mesh.sourceFaces?.[i]??i,key=f.slice(0,3).map(v=>mesh.sourceVertices?.[v]??v).sort((a,b)=>a-b).join('/');if(trianglePaint.has(key))f[3]=trianglePaint.get(key);else if(paint.has(id))f[3]=paint.get(id);});
 mesh.vertices=mesh.vertices.map(v=>origin.map((n,a)=>n+basis.reduce((sum,column,j)=>sum+(grip[j]+(v[j]-grip[j])*size)*column[a],0)));
 part.mesh=mesh;part.source={kind:item.kind,id:item.id,variant:item.variant,region:mesh.faces.length<item.mesh.faces.length?'selected':'whole'};delete part.geometrySource;delete part.geometryPlacement;
 part.parentId=null;part.position=[0,0,0];part.rotation=[0,0,0];part.scale=[1,1,1];part.pivot=actor.pivot.map((n,a)=>n+actor.position[a]);part.mirror=false;part.pair=false;
 bindPartToSource(part,parts,rig,{labels,preserveLabels:true,fit:{scale:[1,1,1],position:[0,0,0]}});
 part.binding.placement={origin,basis:structuredClone(basis)};part.donorBasis=structuredClone(basis);refreshPartBinding(part,rig);
 part.pivot=origin.map((n,a)=>n+basis.reduce((sum,column,j)=>sum+grip[j]*column[a],0));
 part.geometryPlacement={origin:origin.map((n,a)=>n+basis.reduce((sum,column,j)=>sum+grip[j]*(1-size)*column[a],0)),basis:basis.map(column=>column.map(n=>n*size))};
 part.motion=priorMotion??{mode:'follow',sequences:{},keys:{},speed:1,phase:0,strength:1};part.motion.mode='follow';
 part.equipment={actorPartId:actor.id,handLabel,size,gripPoint:grip};
 return {actorPartId:actor.id,equipmentLabels:labels,handLabel,gripPoint:grip};
}
