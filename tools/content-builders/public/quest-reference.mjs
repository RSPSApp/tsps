import {describeRequirement} from '/shared/quest-requirements.mjs';
import {buildQuestFlow} from '/shared/quest-flow.mjs';

export function createQuestReferenceView(ctx){
    const {el,button,state,navigate,workbench}=ctx;
    const ui={details:false,query:'',names:new Map()};
    let current;
    function open(point){
        const {section,id,focus}=point.target;
        if(section==='stages'&&focus?.kind==='objective'){
            const stage=state.project.stages.find(s=>s.id===id);
            const objective=stage?.objectives.find(o=>o.id===focus.id);
            if(stage?.story?.kind==='objectives'&&objective)return ctx.editObjective(id,objective);
        }
        state.flowReturn=point.key;
        navigate(section,id,focus);
    }
    function map(point){state.flowReturn=point.key;workbench.showOnMap(point.map,point.map.entityId);}
    function scroll(key){const target=document.getElementById(`flow-${key}`);for(let node=target?.parentElement;node;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;target?.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
    function render(parent){
        const p=state.project,requested=new Map(),model=buildQuestFlow(p,{assetName:(kind,id,fallback)=>{const key=`${kind}:${id}`;if(ui.names.has(key))return ui.names.get(key)??fallback;if(Number.isInteger(id))requested.set(key,{kind,id});return fallback;}}),seen=new Set();current=model;
        parent.append(el('h1',{text:'All quest components'}));
        const toolbar=el('div',{class:'quest-flow-toolbar'}),search=el('input',{type:'search','aria-label':'Find a point in quest flow',placeholder:'Find a character, objective or scene…',value:ui.query});
        const filter=()=>{ui.query=search.value;const needle=ui.query.trim().toLowerCase();for(const group of parent.querySelectorAll('[data-flow-group]'))group.hidden=!!needle&&!group.textContent.toLowerCase().includes(needle);};search.oninput=filter;
        toolbar.append(search,button(ui.details?'Collapse dialogue and cue details':'Show every dialogue line and cue',()=>{ui.details=!ui.details;ctx.render();}),button('Edit quest details',()=>navigate('overview')));parent.append(toolbar);
        const chain=el('div',{class:'quest-story-chain','aria-label':'Complete quest flow'});parent.append(chain);
        function card(point,{compact=false}={}){
            const box=el('article',{class:`quest-flow-point flow-${point.kind}${compact?' flow-compact':''}`,id:`flow-${point.key}`,'data-flow-key':point.key});
            const top=el('div',{class:'quest-flow-point-head'},el('span',{class:'quest-flow-kind',text:({stage:'Stage',event:'Event',interaction:'Interaction',dialogue:'Conversation',line:'Dialogue',choice:'Response',scene:'Cutscene',cue:'Cue',start:'Quest start',complete:'Ending',talk:'Talk',kill:'Defeat',item:'Collect',object:'Interact','item-npc':'Hand in','item-object':'Use item',location:'Explore',action:'Action'})[point.kind]??'Objective'}),el('strong',{class:'quest-flow-title',text:point.label}),editButton(point));
            if(point.map)top.append(button('Show on map',()=>map(point),{class:'quest-flow-map','aria-label':`Show ${point.label} on map`}));box.append(top);
            if(point.detail)box.append(el('p',{class:'quest-flow-detail',text:point.detail}));
            if(point.condition&&point.condition!=='Always')box.append(el('p',{class:'quest-flow-condition',text:`If ${point.condition}`}));
            if(point.enabled===false)box.append(el('p',{class:'quest-flow-condition',text:'Disabled event'}));
            return box;
        }
        function editButton(point){
            return button('Edit',()=>open(point),{class:'quest-flow-edit','aria-label':`Edit ${point.label}`});
        }
        function routes(box,point){
            for(const route of point.routes.filter(r=>r.kind==='branch')){const target=model.nodes.get(route.to);if(target)box.append(button(`${route.label}: ${target.label}`,()=>scroll(target.key),{class:'quest-flow-route'}));}
        }
        function sequence(box,keys,parallel=false){
            if(!keys?.length)return;const list=el(parallel?'div':'ol',{class:parallel?'quest-flow-parallel':'quest-flow-sequence'});if(parallel)box.append(el('p',{class:'quest-caption',text:'Do together'}));box.append(list);
            for(const key of keys){const point=model.nodes.get(key);if(!point)continue;const item=el(parallel?'div':'li'),node=card(point);item.append(node);list.append(item);sequence(node,point.children,point.parallel);references(node,point);routes(node,point);}
        }
        function references(box,point){
            for(const route of point.routes.filter(r=>r.kind==='reference')){const target=model.nodes.get(route.to);if(!target)continue;
                if(target.kind==='line'){box.append(button(`${route.label}: ${target.label.slice(0,75)}`,()=>scroll(target.key),{class:'quest-flow-route'}));continue;}
                box.append(el('p',{class:'quest-caption',text:route.label}));story(box,target);
            }
        }
        function story(parent,point){
            if(seen.has(point.key)){const reuse=card({...point,detail:'Shared point, shown elsewhere in this flow.'},{compact:true});reuse.removeAttribute('id');reuse.append(button('Find in overview',()=>scroll(point.key),{class:'quest-flow-route'}));parent.append(reuse);return;}
            seen.add(point.key);const box=card(point);parent.append(box);
            if(point.kind==='dialogue'){
                const summary=el('div',{class:'quest-flow-story-summary'});box.append(summary);
                const quickRow=(point,label=point.label)=>el('div',{class:'quest-flow-quick-head'},el('span',{text:label}),editButton(point));
                function actionSummary(parent,keys){
                    for(const key of keys??[]){
                        const action=model.nodes.get(key),row=el('div',{class:'quest-flow-quick-action'},quickRow(action));
                        parent.append(row);
                        routes(row,action);
                        actionSummary(row,action.children);
                    }
                }
                for(const key of point.children){
                    const line=model.nodes.get(key),excerpt=line.label.length>100?`${line.label.slice(0,100)}…`:line.label;
                    const row=el('div',{class:'quest-flow-quick-line'},quickRow(line,`${line.detail}: ${excerpt}`));
                    summary.append(row);
                    if(line.condition!=='Always')row.append(el('p',{class:'quest-flow-condition',text:`If ${line.condition}`}));
                    actionSummary(row,line.children);
                    if(!line.choices.length)continue;
                    const branches=el('div',{class:'quest-flow-branches'});row.append(branches);
                    for(const key of line.choices){
                        const choice=model.nodes.get(key),branch=el('div',{class:'quest-flow-quick-choice'},quickRow(choice));
                        branches.append(branch);
                        if(choice.condition!=='Always')branch.append(el('p',{class:'quest-flow-condition',text:`If ${choice.condition}`}));
                        actionSummary(branch,choice.children);
                        for(const route of choice.routes){
                            const target=model.nodes.get(route.to);
                            if(target)branch.append(button(`Go to ${target.label.slice(0,60)}`,()=>scroll(target.key),{class:'quest-flow-route'}));
                        }
                        if(!choice.children.length&&!choice.routes.length)branch.append(el('small',{text:'End conversation'}));
                    }
                }
                const content=el('details',{class:'quest-flow-dialogue',open:ui.details},el('summary',{text:`${point.children.length} dialogue line${point.children.length===1?'':'s'}`}));box.append(content);summary.hidden=ui.details;content.ontoggle=()=>summary.hidden=content.open;
                for(const key of point.children){const line=model.nodes.get(key),row=card(line);if(key===point.entry)row.prepend(el('span',{class:'quest-flow-entry',text:'Conversation begins here'}));content.append(row);sequence(row,line.children);
                    if(line.choices.length){const branches=el('div',{class:'quest-flow-branches','aria-label':'Dialogue branches'});row.append(branches);for(const key of line.choices){const choice=model.nodes.get(key),branch=card(choice);branches.append(branch);sequence(branch,choice.children);routes(branch,choice);references(branch,choice);if(!choice.children.length&&!choice.routes.length)branch.append(el('p',{class:'quest-caption',text:'End conversation'}));}}
                    references(row,line);if(!line.choices.length&&!line.routes.length)row.append(el('p',{class:'quest-caption',text:'End conversation'}));
                }
            }else if(point.kind==='scene'){
                const content=el('details',{class:'quest-flow-dialogue',open:ui.details},el('summary',{text:`${point.children.length} timed cues`}));box.append(content);sequence(content,point.children);
            }else{sequence(box,point.children);references(box,point);routes(box,point);}
        }
        const beginning=card(model.nodes.get('start'));chain.append(beginning);beginning.append(button('Place a quest giver',()=>navigate('world')));if(p.requirements.length)beginning.append(el('p',{class:'quest-flow-condition',text:`Requirements: ${p.requirements.map(describeRequirement).join('; ')}`}));
        if(model.before.length){const group=el('div',{'data-flow-group':'start',class:'quest-flow-event-group'},el('h2',{text:'How the quest begins'}));model.before.forEach(key=>story(group,model.nodes.get(key)));chain.append(group);}
        for(const [index,key] of model.ordered.entries()){
            const point=model.nodes.get(key),group=el('section',{'data-flow-group':key,class:'quest-flow-stage-group'}),head=card({...point,label:`${index+1}. ${point.label}`});group.append(head);chain.append(group);
            if(point.objectives.length){head.append(el('p',{class:'quest-caption',text:point.objectives.length>1?'Complete these objectives in any order.':'Quest objective'}));const objectives=el('div',{class:'quest-flow-objectives'});head.append(objectives);for(const key of point.objectives){const objective=model.nodes.get(key),box=card(objective);objectives.append(box);references(box,objective);sequence(box,objective.children);}}
            if(point.events.length){const events=el('div',{class:'quest-flow-event-group'},el('h3',{text:'Interactions during this stage'}));head.append(events);point.events.forEach(key=>story(events,model.nodes.get(key)));}
            if(!point.objectives.length&&!point.events.length)head.append(el('p',{class:'quest-caption',text:'Progress through the conversations and events below, or add an objective.'}));routes(head,point);
        }
        if(model.global.length){const group=el('section',{'data-flow-group':'global',class:'quest-flow-event-group'},el('h2',{text:'Events available across stages'}),el('p',{class:'quest-caption',text:'These interactions use their own conditions. They can connect to any stage in the story.'}));model.global.forEach(key=>story(group,model.nodes.get(key)));chain.append(group);}
        const ending=card(model.nodes.get('complete'));ending.setAttribute('data-flow-group','complete');ending.append(el('ul',{class:'quest-flow-rewards'},...model.nodes.get('complete').rewards.map(text=>el('li',{text}))));chain.append(ending);
        if(model.after.length){const group=el('section',{'data-flow-group':'after',class:'quest-flow-event-group'},el('h2',{text:'After completion'}));model.after.forEach(key=>story(group,model.nodes.get(key)));chain.append(group);}
        const remaining=[...model.nodes.values()].filter(n=>['dialogue','scene'].includes(n.kind)&&!seen.has(n.key));
        if(remaining.length){const group=el('section',{'data-flow-group':'other',class:'quest-flow-event-group'},el('h2',{text:'Other conversations and cinematics'}),el('p',{class:'quest-caption',text:'These points can be opened directly or connected to an interaction.'}));remaining.forEach(point=>story(group,point));chain.append(group);}
        filter();
        if(state.flowReturn){const point=model.nodes.get(state.flowReturn);if(point)requestAnimationFrame(()=>scroll(point.key));state.flowReturn=null;}
        const generation=state.version;
        if(requested.size)Promise.all([...requested].slice(0,60).map(async([key,{kind,id}])=>{try{ui.names.set(key,null);const result=await ctx.api(`search?kind=${kind}&q=${id}`);ui.names.set(key,result.rows.find(row=>row.id===id)?.name??null);}catch{ui.names.set(key,null);}})).then(()=>{if(state.section==='flow'&&state.version===generation&&parent.isConnected)ctx.render();});
    }
    return {render,get model(){return current;}};
}
