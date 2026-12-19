import {createQuestFlowEditor} from '/quest-flow-editor.mjs';
import {createQuestReferenceView} from '/quest-reference.mjs';
export function createQuestOverview(ctx){
    const editor=createQuestFlowEditor(ctx),reference=createQuestReferenceView({...ctx,editObjective:editor.objectiveDialog}),ui={reference:false,projectId:null};
    const sync=()=>{if(ui.projectId!==ctx.state.project.id){ui.projectId=ctx.state.project.id;ui.reference=false;}};
    return {
        render(parent){sync();
            document.body.classList.toggle('quest-canvas-mode',!ui.reference);
            const switcher=ctx.el('div',{class:'story-view-switch'},ctx.button(ui.reference?'Back to node canvas':'All components',()=>{ui.reference=!ui.reference;ctx.render();}));
            parent.append(switcher);(ui.reference?reference:editor).render(parent);
        },
        renderBank(parent){sync();if(ui.reference){parent.replaceChildren(ctx.button('Back to node canvas',()=>{ui.reference=false;ctx.render();}),ctx.el('p',{class:'quest-caption',text:'Read every interaction, event and cue here. Switch back to the canvas to add and connect quest components.'}));}else editor.renderBank(parent);},
        renderInspector(parent){sync();if(ui.reference){parent.replaceChildren(ctx.el('h2',{text:'Component actions'}),ctx.el('p',{class:'quest-caption',text:'Use Edit or Show on map beside a component.'}));}else editor.renderInspector(parent);},
        editObjective(stage,objective){ui.reference=false;ctx.navigate('flow');editor.objectiveDialog(stage.id,objective);},
        editor,
    };
}
