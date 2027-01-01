/* Local owner approval, deliberately unavailable at the relay origin. */
let pendingAIApprovals=[],approvalBusy=false,approvalError='';
function approvalPanel(){
 const cards=pendingAIApprovals.map(a=>'<article class="approval-card"><div class="card-top"><strong>'+a.operation_count+' requested operation'+(a.operation_count===1?'':'s')+'</strong><small>Expires '+e(new Date(a.expires_at).toLocaleTimeString())+'</small></div><p class="muted">Review the exact requested fields and resulting record changes. No changes have been applied.</p><details open><summary>Requested operations</summary><pre>'+e(JSON.stringify(a.operations,null,2))+'</pre></details><details><summary>Resulting changes (including automatic task updates)</summary><pre>'+e(JSON.stringify(a.changes,null,2))+'</pre></details><div class="toolbar"><button class="primary" data-action="ai-approve" data-id="'+e(a.approval_id)+'">Approve &amp; apply</button><button class="secondary" data-action="ai-decline" data-id="'+e(a.approval_id)+'">Decline</button></div></article>').join('');
 return '<div class="panel update-panel" id="aiApprovals" style="margin-top:18px"><h2>AI approvals</h2><p class="muted">Bulk changes, dependency overrides and project completion require local confirmation. Requests expire after ten minutes; database changes invalidate the preview.</p>'+(approvalError?'<p class="update-error">'+e(approvalError)+'</p>':'')+(cards||'<p class="muted">No pending requests.</p>')+'</div>';
}
async function pollAIApprovals(){
 if(document.hidden||approvalBusy||$('#editor').open)return;
 try{const next=await api('ai/approvals');const changed=JSON.stringify(next)!==JSON.stringify(pendingAIApprovals);pendingAIApprovals=next;const badge=$('#aiApprovalBadge');if(badge.hidden===!!next.length)badge.hidden=!next.length;const text='AI approvals ('+next.length+')';if(badge.textContent!==text)badge.textContent=text;if(changed&&state.page==='settings'&&!$('#editor').open){const panel=$('#aiApprovals');if(panel)panel.outerHTML=approvalPanel()}}catch(err){console.warn('AI approvals:',err.message)}
}
document.addEventListener('click',async ev=>{
 const b=ev.target.closest('[data-action]');if(!b||!['ai-approve','ai-decline'].includes(b.dataset.action)||approvalBusy)return;
 if(b.dataset.action==='ai-approve'&&!confirm('Apply every operation in this preview as one transaction?'))return;
 approvalBusy=true;approvalError='';b.disabled=true;
 try{await api('ai/approvals','POST',{id:b.dataset.id,decision:b.dataset.action==='ai-approve'?'approve':'decline'});await refresh();toast(b.dataset.action==='ai-approve'?'Approved changes applied':'Request declined')}catch(err){approvalError=err.message;toast(err.message)}finally{approvalBusy=false;await pollAIApprovals();if(state.page==='settings')render()}
});
document.querySelector('#aiApprovalBadge').onclick=()=>{nav('settings');document.querySelector('#aiApprovals')?.scrollIntoView({block:'start'})};
window.addEventListener('focus',()=>pollAIApprovals());
setInterval(()=>pollAIApprovals(),3000);
