import {fitGearRig} from '/shared/gear-design.mjs';

export function createGearConstruction(ctx){
 const {state,element:e,button:b}=ctx,bar=e('section',{class:'gear-construction','aria-label':'Custom gear construction'}),dialog=e('dialog',{class:'npc-review-dialog gear-review-dialog'});
 document.getElementById('build-library').prepend(bar);document.body.append(dialog);
 const safe=fn=>ctx.safe(fn),tool=async(name,args)=>{const r=await ctx.api('gear-agent',{tool:name,arguments:args});if(r.isError)throw new Error(r.structuredContent?.message??r.content[0].text);return r;};
 async function start(){
  const source=state.source;if(source?.kind!=='item')throw new Error('Choose an item template in the library first.');
  if(state.dirty){await ctx.save();if(state.dirty)return;}
  const r=await tool('gear_create',{name:`Custom ${source.name}`,items:[{template:String(source.id)}],appearance:'blank',intent:'custom'});ctx.open(await ctx.api('projects/'+r.structuredContent.projectId));ctx.status('Template data and hidden reference views retained. Kitbash native pieces, fit the worn rig, then generate other views.');
 }
 async function fit(){
  const p=state.project,part=ctx.selected();if(!part)throw new Error('Select a worn part to fit.');const snapshot=JSON.stringify(p),reference=await ctx.api(`source?kind=item&id=${p.baseId}&variant=${part.variant}`);
  if(state.project!==p||snapshot!==JSON.stringify(p))throw new Error('The item changed while the fitting reference loaded. Try again.');
  const candidate=structuredClone(p),next=candidate.parts.find(row=>row.id===part.id);fitGearRig(candidate,next,reference.mesh);ctx.change(()=>p.parts[p.parts.indexOf(part)]=next);ctx.status('Fitted to native equipment joints at the current placement. Review the complete player movement in both worn views.');
 }
 async function review(){
  await ctx.save();if(state.dirty||!state.project)return;
  const p=state.project,document=ctx.currentDocument(),saved={projectId:document.id,revision:state.revision,item:p.id},variant=state.variant==='all'?'male':state.variant;
  dialog.replaceChildren(e('div',{class:'row spread'},e('h2',{text:'Review gear construction'}),b('Close',()=>dialog.close())));
  const report=(await tool('gear_inspect',{projectId:document.id,item:p.id,view:'construction',variant})).structuredContent;
  const image=e('img',{alt:'Gear donor comparison or full animation'}),note=e('p',{class:'note',text:`${report.openingCount} open boundaries to inspect. Some are intentional or covered. ${report.warnings.join(' ')}`}),camera=e('select',{'aria-label':'Gear review camera'},...['perspective','front','side','back'].map(value=>e('option',{value,text:value}))),buttons=e('div',{class:'actions'});
  dialog.append(note,camera,buttons,image);
  const draw=async(name,args)=>{try{const r=await tool(name,{...saved,variant,size:320,...args});image.src='data:image/png;base64,'+r.content.find(c=>c.type==='image').data;note.textContent=r.structuredContent.notes?.join(' ')??'Donor on the left, edited gear on the right. Also inspect the coloured model and every visible seam.';}catch(error){note.textContent=error.message;}};
  buttons.append(b('Compare silhouette',safe(()=>draw('gear_compare',{views:['front','side','back'],mode:'clay'}))),b('Inspect joins',safe(()=>draw('gear_preview',{views:['front','side','back'],timesMs:[0],body:false,focusPart:ctx.selected()?.id}))));
  if(['male','female'].includes(variant))for(const role of ['idle','walk','run','attack','block','death',...(p.effects.special?.animation>=0?['special']:[])])buttons.append(b(role,safe(()=>draw('gear_preview',{format:'animation',role,loop:['idle','walk','run'].includes(role),views:[camera.value]}))));
  dialog.showModal();await draw('gear_compare',{views:['front','side','back']});
 }
 function render(){
  const gear=(state.project?.kind??document.body.dataset.workspace)==='gear';bar.hidden=!gear;if(!gear)return;
  bar.replaceChildren(e('h3',{text:'Kitbash custom equipment'}),e('p',{class:'note',text:'Combine detailed native pieces and reshape their joins. Custom blades, hilts and fittings can define the design. Finish with Paint → Apply palette across the assembly.'}),e('div',{class:'actions'},b('Start gear kitbash',safe(start),{id:'gear-start-kitbash'}),b('Add custom component',safe(()=>ctx.openShape()),{id:'gear-create-shape',disabled:!state.project}),b('Edit component shape',safe(()=>ctx.openShape(ctx.selected())),{id:'gear-edit-shape',disabled:!ctx.selected()?.shape}),b('Fit to equipment rig',safe(fit),{id:'gear-fit-rig',disabled:!['male','female'].includes(ctx.selected()?.variant)}),b('Review joins and movement',safe(review),{id:'gear-review-construction',disabled:!state.project})));
  const p=state.project;if(!p)return;const intent=e('select',{'aria-label':'Gear design intent'},...['custom','variant','unspecified'].map(value=>e('option',{value,text:{custom:'Custom design',variant:'Source variant',unspecified:'Unspecified'}[value],selected:value===(p.design?.intent??'unspecified')}))),brief=e('textarea',{'aria-label':'Gear design brief',rows:2,value:p.design?.brief??'',placeholder:'Silhouette, donor pieces, custom components, materials and grip.'});
  intent.onchange=brief.onchange=()=>ctx.change(()=>p.design={intent:intent.value,brief:brief.value});bar.append(intent,brief);
 }
 return {render};
}
