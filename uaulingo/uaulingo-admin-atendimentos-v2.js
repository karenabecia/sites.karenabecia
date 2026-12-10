(()=>{
  'use strict';
  const api=window.UauSupabase,$=s=>document.querySelector(s);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date=v=>v?new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date(v)):'—';
  const day=v=>v?new Intl.DateTimeFormat('pt-BR',{dateStyle:'full',timeZone:'America/Sao_Paulo'}).format(new Date(v)):'Sem data';
  const allowed=['image/png','image/jpeg','image/webp','image/gif','application/pdf','text/plain','text/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
  const avatar=(kind,label)=>kind==='student'?`<span class="msn-avatar-ring student"><img class="msn-avatar student" src="uaulingo-avatar-aluno.png" alt="${esc(label||'Aluno')}"></span>`:`<span class="msn-avatar-ring team"><span class="msn-avatar mascot ${kind==='gptina'?'gptina':'excelo'}" role="img" aria-label="${kind==='gptina'?'GPTina':'Excelo'}"></span></span>`;
  const targetTicket=new URLSearchParams(location.search).get('ticket');
  let tickets=[],messages=[],selected=targetTicket||'',filter=targetTicket?'all':'pending',sort='desc',historyStudentId='',staffName='',staffUserId='',unreadTicketIds=new Set(),unreadNotices=new Map(),urls=[],sending=false,polling=false,resolvingTicketId='';
  const readsSavedHere=new Set(), markingTickets=new Set();
  const status=(text,error=false)=>{$('#pageStatus').textContent=text;$('#pageStatus').style.color=error?'#ac334a':'#176c44'};
  function zoomImage(img){if(!img.src)return;let dialog=$('#supportImageZoom');if(!dialog){dialog=document.createElement('dialog');dialog.id='supportImageZoom';dialog.className='support-image-zoom';dialog.innerHTML='<button type="button" aria-label="Fechar imagem ampliada">×</button><img alt="Imagem ampliada">';dialog.querySelector('button').onclick=()=>dialog.close();dialog.onclick=e=>{if(e.target===dialog)dialog.close()};document.body.appendChild(dialog)}dialog.querySelector('img').src=img.src;dialog.querySelector('img').alt=img.alt||'Imagem anexada ampliada';dialog.showModal()}
  const clearUrls=()=>{urls.forEach(URL.revokeObjectURL);urls=[]};
  function ticketStatus(ticket){
    if(ticket.status==='closed')return 'Encerrado';
    if(ticket.status==='resolved')return 'Resolvido';
    if(ticket.status!=='pending')return 'Respondido · em conversa';
    return unreadTicketIds.has(ticket.id)?'Aguardando equipe':'Lida · aguardando resposta';
  }
  function orderedTickets(){
    const email=$('#emailFilter').value.trim().toLowerCase();
    return tickets.filter(ticket=>(!historyStudentId||ticket.student_id===historyStudentId)&&
      (!email||ticket.uaulingo_students?.purchase_email?.toLowerCase().includes(email)))
      .sort((a,b)=>sort==='desc'?new Date(b.created_at)-new Date(a.created_at):new Date(a.created_at)-new Date(b.created_at));
  }
  function visibleInFilter(ticket){
    return historyStudentId||filter==='all'||filter==='pending'&&ticket.status==='pending'||
      filter==='unread'&&unreadTicketIds.has(ticket.id);
  }
  function nextPending(currentId){
    const queue=orderedTickets();
    const next=queue.findIndex(ticket=>ticket.id===currentId)+1;
    return [...queue.slice(next),...queue.slice(0,next)].find(ticket=>
      ticket.id!==currentId&&ticket.status==='pending'&&visibleInFilter(ticket));
  }
  function list(){
    $('#sortTickets').textContent=sort==='desc'?'Mais recentes ↓':'Mais antigos ↑';
    const shown=orderedTickets().filter(visibleInFilter);
    $('#ticketList').innerHTML=shown.length?shown.map(t=>`<button type="button" class="ticket ${selected===t.id?'selected':''}" data-ticket="${esc(t.id)}">${avatar('student',t.uaulingo_students?.full_name)}<span><strong>${esc(t.subject)}${unreadTicketIds.has(t.id)?' <span class="msn-unread-dot" aria-label="Não lida">●</span>':''}</strong><small>${esc(t.uaulingo_students?.full_name||'Aluno')} · ${esc(t.uaulingo_students?.purchase_email||'')}</small><small>${esc(date(t.created_at))} · <span class="state ${t.status==='pending'&&unreadTicketIds.has(t.id)?'pending':''}">${ticketStatus(t)}</span></small></span></button>`).join(''):'<div class="empty">Nenhum atendimento neste filtro.</div>';
  }
  function bubble(m,previous){const newDay=!previous||day(previous.created_at)!==day(m.created_at),sameSender=!newDay&&previous.author_kind===m.author_kind&&(m.author_kind==='student'||previous.sender_name===m.sender_name);return `${newDay?`<div class="msn-day"><span>${esc(day(m.created_at))}</span></div>`:''}<div class="bubble ${m.author_kind==='staff'?'staff':'student'} ${sameSender?'msn-followup':''}">${sameSender?'':`<strong>${esc(m.sender_name||(m.author_kind==='staff'?'Equipe':'Aluno'))}</strong>`}<div>${esc(m.body)}</div>${m.attachment_path?`<button class="attachment" type="button" data-attachment="${esc(m.attachment_path)}" data-filename="${esc(m.attachment_name)}">📎 ${esc(m.attachment_name||'Anexo')}</button>${m.attachment_type?.startsWith('image/')?`<img data-image="${esc(m.attachment_path)}" alt="Imagem anexada">`:''}`:''}</div>`}
  function detail(){
    const t=tickets.find(x=>x.id===selected);if(!t){$('#ticketDetail').innerHTML='Selecione um atendimento para ver a conversa.';return}
    const s=t.uaulingo_students||{};$('#ticketDetail').classList.remove('empty');
    $('#ticketDetail').innerHTML=`<div class="chat-header"><span class="chat-avatar">${esc((s.full_name||'A')[0])}</span><button class="chat-person" type="button" id="openStudentProfile">${esc(s.full_name||'Aluno')}<small>${esc(s.purchase_email||'')} · <span id="chatTicketStatus">${ticketStatus(t)}</span></small></button><a class="btn open-student-details" href="uaulingo-admin-alunos.html?aluno=${encodeURIComponent(t.student_id)}">Detalhes do aluno</a></div><div class="chat-body" id="chatBody">${messages.map((m,i)=>bubble(m,messages[i-1])).join('')}</div>${t.status==='closed'?'':`<form id="replyForm" class="reply"><label for="replyBody"><strong>Responder como ${esc(staffName||'Equipe')}</strong></label><div class="reply-row"><textarea id="replyBody" maxlength="4000" placeholder="Escreva uma mensagem..."></textarea><button class="btn green" type="submit">Enviar</button></div><label class="file-label">📎 Anexar arquivo ou imagem (até 10 MB)<input type="file" id="replyFile" accept="image/png,image/jpeg,image/webp,image/gif,.pdf,.txt,.csv,.docx,.xlsx"></label> <span class="file-name" id="chosenFile"></span></form>`}`;
    for(const img of document.querySelectorAll('[data-image]'))api.supportDownload(img.dataset.image).then(blob=>{if(!img.isConnected)return;const url=URL.createObjectURL(blob);urls.push(url);img.src=url}).catch(()=>{img.alt='Imagem indisponível'});
  }
  function decorateDetail(){const container=$('#ticketDetail'),ticket=tickets.find(t=>t.id===selected);if(!ticket||container.querySelector('.msn-titlebar'))return;const title=document.createElement('div');title.className='msn-titlebar';title.innerHTML='<span class="msn-presence">●</span> Uaulingo Messenger <span class="msn-window-controls" aria-hidden="true">▁ □ ×</span>';container.prepend(title);const toolbar=document.createElement('div');toolbar.className='msn-toolbar';toolbar.innerHTML='<button type="button" data-msn="unread" aria-pressed="false">✉ <span>Não lidos</span></button><button type="button" data-msn="new">✦ <span>Nova mensagem</span></button><button type="button" data-msn="sort">↕ <span>Classificar</span></button><button type="button" data-msn="mark-read">✓ <span>Marcar como lida</span></button><button type="button" data-msn="resolve">✓ <span>Marcar como resolvido</span></button><button type="button" data-msn="history" aria-pressed="false">▣ <span>Histórico do aluno</span></button>';title.after(toolbar);updateReadState();toolbar.querySelector('[data-msn="unread"]').setAttribute('aria-pressed',String(filter==='unread'));toolbar.querySelector('[data-msn="history"]').setAttribute('aria-pressed',String(!!historyStudentId));const body=container.querySelector('.chat-body'),form=container.querySelector('.reply');if(!body)return;const stage=document.createElement('div');stage.className='msn-stage';body.before(stage);const main=document.createElement('div');main.className='msn-main';main.append(body);if(form)main.append(form);stage.append(main);const mascot=ticket.support_mascot||'excelo',name=mascot==='gptina'?'GPTina':'Excelo';const portraits=document.createElement('aside');portraits.className='msn-portraits';portraits.innerHTML=`<div class="msn-portrait student"><small>${esc(ticket.uaulingo_students?.full_name||'Aluno')}</small>${avatar('student',ticket.uaulingo_students?.full_name)}</div><div class="msn-portrait team"><small>${name} · equipe</small>${avatar(mascot)}</div>`;stage.append(portraits)}
  async function refreshUnread(){const [notices,reads]=await Promise.all([api.table('uaulingo_staff_notifications','?select=id,category,support_ticket_id'),api.table('uaulingo_staff_notification_reads',`?select=notification_id&staff_user_id=eq.${encodeURIComponent(staffUserId)}`)]),seen=new Set(reads.map(r=>r.notification_id));unreadNotices=new Map();for(const notice of notices)if(notice.support_ticket_id&&notice.category?.startsWith('support_')&&!seen.has(notice.id)&&!readsSavedHere.has(notice.id)){const ids=unreadNotices.get(notice.support_ticket_id)||[];ids.push(notice.id);unreadNotices.set(notice.support_ticket_id,ids)}unreadTicketIds=new Set(unreadNotices.keys());updateReadState()}
  function updateReadState(){
    const ticket=tickets.find(item=>item.id===selected);
    const label=$('#chatTicketStatus');
    if(ticket&&label)label.textContent=ticketStatus(ticket);
    const resolveButton=$('#ticketDetail [data-msn="resolve"]');
    const reply=$('#replyForm');
    const resolved=ticket?.status==='resolved';
    if(resolveButton){
      resolveButton.disabled=!ticket||resolved||ticket.status==='closed'||Boolean(resolvingTicketId);
      resolveButton.querySelector('span').textContent=resolved?'Resolvido':resolvingTicketId===selected?'Resolvendo…':'Marcar como resolvido';
    }
    if(reply)reply.style.display=resolved?'none':'';
    const button=$('#ticketDetail [data-msn="mark-read"]');
    if(!button)return;
    const marking=markingTickets.has(selected),unread=unreadTicketIds.has(selected);
    button.disabled=marking||!unread;
    button.querySelector('span').textContent=marking?'Marcando…':unread?'Marcar como lida':'Conversa lida';
  }
  async function markTicketRead(id){
    if(markingTickets.has(id))return;
    const ids=unreadNotices.get(id)||[];
    if(!ids.length)return;
    markingTickets.add(id);
    updateReadState();
    try{
      await api.table('uaulingo_staff_notification_reads','?on_conflict=notification_id,staff_user_id',{
        method:'POST',headers:{Prefer:'resolution=ignore-duplicates'},
        body:JSON.stringify(ids.map(notification_id=>({notification_id,staff_user_id:staffUserId})))
      });
      ids.forEach(noticeId=>readsSavedHere.add(noticeId));
      const remaining=(unreadNotices.get(id)||[]).filter(noticeId=>!readsSavedHere.has(noticeId));
      if(remaining.length)unreadNotices.set(id,remaining);
      else{unreadNotices.delete(id);unreadTicketIds.delete(id)}
      list();
      window.dispatchEvent(new Event('UauStaffNoticesChanged'));
      if(selected===id)status(remaining.length?'Há uma nova mensagem não lida.':'Conversa marcada como lida.');
    }catch(error){
      if(selected===id)status(error.message||'Não foi possível marcar a conversa como lida.',true);
    }finally{
      markingTickets.delete(id);
      updateReadState();
    }
  }
  async function resolveTicket(){
    const ticket=tickets.find(item=>item.id===selected);
    if(!ticket||ticket.status==='resolved'||ticket.status==='closed'||resolvingTicketId||sending)return;
    resolvingTicketId=ticket.id;
    updateReadState();
    try{
      const updated=await api.rpc('resolve_support_ticket',{p_ticket_id:ticket.id,p_expected_updated_at:ticket.updated_at});
      Object.assign(tickets.find(item=>item.id===ticket.id)||ticket,updated);
      await refreshUnread().catch(()=>{});
      list();
      window.dispatchEvent(new Event('UauAdminQueuesChanged'));
      window.dispatchEvent(new Event('UauStaffNoticesChanged'));
      if(selected===ticket.id)await advanceAfterResolution(ticket.id);
      else status('Atendimento marcado como resolvido.');
    }catch(error){
      status(error.message||'Não foi possível resolver o atendimento.',true);
    }finally{
      resolvingTicketId='';
      updateReadState();
    }
  }
  async function advanceAfterResolution(resolvedId){
    const next=nextPending(resolvedId);
    if(next){
      try{
        await open(next.id);
        if(selected===next.id)status('Atendimento resolvido. Próxima conversa aberta.');
      }catch(error){
        if(selected!==next.id)return;
        clearSelection('Selecione um atendimento para ver a conversa.');
        status('Atendimento resolvido. Não foi possível abrir a próxima conversa.',true);
      }
      return;
    }
    clearSelection('Nenhum atendimento pendente neste filtro.');
    status('Atendimento marcado como resolvido.');
  }
  function clearSelection(message){
    clearUrls();
    selected='';
    messages=[];
    list();
    const panel=$('#ticketDetail');
    panel.classList.add('empty');
    panel.textContent=message;
  }
  async function open(id){clearUrls();selected=id;const incoming=await api.table('uaulingo_support_messages',`?select=id,author_kind,sender_name,body,attachment_path,attachment_name,attachment_type,created_at&ticket_id=eq.${encodeURIComponent(id)}&order=created_at.asc`);if(selected!==id)return;messages=incoming;list();detail();decorateDetail();const historyButton=$('#ticketDetail [data-msn="history"]');if(historyButton)historyButton.querySelector('span').textContent=historyStudentId?'Todas as conversas':'Histórico do aluno';const body=$('#chatBody');if(body)requestAnimationFrame(()=>{if(body.isConnected)body.scrollTop=body.scrollHeight})}
  async function load(){const [latest]=await Promise.all([api.table('uaulingo_support_tickets','?select=*,uaulingo_students(id,full_name,purchase_email)&order=updated_at.desc'),refreshUnread()]);tickets=latest;if(!selected&&tickets.length)selected=tickets.find(t=>t.status==='pending')?.id||tickets[0].id;list();window.dispatchEvent(new Event('UauAdminQueuesChanged'));if(selected&&tickets.some(t=>t.id===selected))await open(selected);else detail()}
  async function poll(){if(polling||sending||resolvingTicketId)return;polling=true;try{const previous=JSON.stringify(tickets.map(t=>[t.id,t.status,t.updated_at]));const [latest]=await Promise.all([api.table('uaulingo_support_tickets','?select=*,uaulingo_students(id,full_name,purchase_email)&order=updated_at.desc'),refreshUnread()]);if(resolvingTicketId)return;if(previous===JSON.stringify(latest.map(t=>[t.id,t.status,t.updated_at]))){list();return}tickets=latest;list();updateReadState();window.dispatchEvent(new Event('UauAdminQueuesChanged'));if(selected&&tickets.some(t=>t.id===selected)){if(!$('#replyBody')?.value.trim()&&!$('#replyFile')?.files?.length)await open(selected);else{const incoming=await api.table('uaulingo_support_messages',`?select=id,author_kind,sender_name,body,attachment_path,attachment_name,attachment_type,created_at&ticket_id=eq.${encodeURIComponent(selected)}&order=created_at.asc`),known=new Set(messages.map(m=>m.id)),body=$('#chatBody');for(let i=0;i<incoming.length;i++)if(!known.has(incoming[i].id)&&body)body.insertAdjacentHTML('beforeend',bubble(incoming[i],incoming[i-1]));messages=incoming;if(body){body.scrollTop=body.scrollHeight;for(const img of body.querySelectorAll('[data-image]:not([src])'))api.supportDownload(img.dataset.image).then(blob=>{if(!img.isConnected)return;const url=URL.createObjectURL(blob);urls.push(url);img.src=url}).catch(()=>{img.alt='Imagem indisponível'})}}}}catch(error){status(error.message||'Não foi possível atualizar os atendimentos.',true)}finally{polling=false}}
  async function profile(){const t=tickets.find(x=>x.id===selected);if(!t)return;const award=await api.table('uaulingo_student_achievements',`?select=achievement_id,released_at,uaulingo_achievements(title)&student_id=eq.${encodeURIComponent(t.student_id)}&order=released_at.desc`);const related=tickets.filter(x=>x.student_id===t.student_id).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));const d=$('#studentProfile');d.innerHTML=`<header><div><h2>${esc(t.uaulingo_students?.full_name||'Aluno')}</h2><small>${esc(t.uaulingo_students?.purchase_email||'')}</small></div><button class="btn" id="closeProfile">Fechar</button></header><div class="profile-section"><strong>Conquistas</strong>${award.length?award.map(a=>`<p>★ ${esc(a.uaulingo_achievements?.title||a.achievement_id)} · ${esc(date(a.released_at))}</p>`).join(''):'<p class="muted">Nenhuma conquista liberada.</p>'}</div><div class="profile-section"><strong>Todas as dúvidas (${related.length})</strong>${related.map(x=>`<button class="profile-ticket" data-profile-ticket="${esc(x.id)}">${esc(x.subject)}<small>${esc(date(x.created_at))}</small></button>`).join('')}</div>`;d.showModal()}
  document.addEventListener('click',async e=>{try{if(e.target.matches('#ticketDetail [data-image]')){zoomImage(e.target);return}const t=e.target.closest('[data-ticket]');if(t){await open(t.dataset.ticket);return}const tab=e.target.closest('[data-filter]');if(tab){filter=tab.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x===tab));list();return}if(e.target.id==='sortTickets'){sort=sort==='desc'?'asc':'desc';list();return}if(e.target.id==='openStudentProfile'){await profile();return}if(e.target.id==='closeProfile'){$('#studentProfile').close();return}const p=e.target.closest('[data-profile-ticket]');if(p){$('#studentProfile').close();filter='all';document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x.dataset.filter==='all'));await open(p.dataset.profileTicket);return}const a=e.target.closest('[data-attachment]');if(a){const blob=await api.supportDownload(a.dataset.attachment),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=a.dataset.filename||'anexo';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);return}}catch(error){status(error.message||'Não foi possível concluir a ação.',true)}});
  document.addEventListener('click',e=>{const button=e.target.closest('#ticketDetail [data-msn]');if(!button)return;const action=button.dataset.msn;if(action==='resolve'){resolveTicket();return}if(action==='mark-read'){markTicketRead(selected);return}if(action==='unread'){filter=filter==='unread'?'all':'unread';document.querySelectorAll('.filters [data-filter]').forEach(x=>x.classList.toggle('active',x.dataset.filter===filter));button.setAttribute('aria-pressed',String(filter==='unread'));list()}if(action==='new'){if($('#replyBody'))$('#replyBody').focus();else status('Selecione uma conversa para responder.')}if(action==='sort')$('#sortTickets').click();if(action==='attach')$('#replyFile')?.click()});
  document.addEventListener('click',e=>{const button=e.target.closest('#ticketDetail [data-msn="history"]');if(!button)return;const ticket=tickets.find(t=>t.id===selected);if(!ticket)return;historyStudentId=historyStudentId?'':ticket.student_id;$('#emailFilter').value='';button.setAttribute('aria-pressed',String(!!historyStudentId));button.querySelector('span').textContent=historyStudentId?'Todas as conversas':'Histórico do aluno';$('#ticketList').previousElementSibling.textContent=historyStudentId?`Conversas de ${ticket.uaulingo_students?.full_name||'Aluno'}`:'Conversas';list()});
  $('#emailFilter').addEventListener('input',list);
  $('#ticketDetail').addEventListener('change',e=>{if(e.target.id==='replyFile')$('#chosenFile').textContent=e.target.files?.[0]?.name||''});
  $('#ticketDetail').addEventListener('keydown',e=>{if(e.target.id==='replyBody'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();if(e.target.value.trim()||$('#replyFile')?.files?.length)e.target.form?.requestSubmit()}});
  $('#ticketDetail').addEventListener('submit',async e=>{if(e.target.id!=='replyForm')return;e.preventDefault();const body=$('#replyBody').value.trim(),file=$('#replyFile').files?.[0],button=e.target.querySelector('button');if(!body&&!file)return;if(file&&(file.size>10485760||!allowed.includes(file.type))){status('Use um arquivo permitido de até 10 MB.',true);return}sending=true;button.disabled=true;status('Enviando resposta...');try{let path=null;if(file){path=`${selected}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-80)}`;await api.supportUpload(path,file)}await api.rpc('uaulingo_send_support_message',{p_ticket_id:selected,p_body:body,p_attachment_path:path,p_attachment_name:file?.name||null,p_attachment_type:file?.type||null,p_attachment_size:file?.size||null});await load();status('Resposta enviada. A conversa foi atualizada.')}catch(error){status(error.message||'Não foi possível enviar a resposta.',true);button.disabled=false}finally{sending=false}});
  $('#logoutButton').onclick=()=>api.signOut().finally(()=>location.href='uaulingo-admin-alunos.html');
  (async()=>{const session=await api.session();if(!session?.user?.id){location.replace('uaulingo-admin-alunos.html');return}staffUserId=session.user.id;const staff=await api.table('uaulingo_staff',`?select=role,display_name&user_id=eq.${session.user.id}`);if(!staff.length){location.replace('uaulingo-admin-alunos.html');return}staffName=staff[0].display_name||session.user.email?.split('@')[0]||'Equipe';$('#page').hidden=false;if(targetTicket)document.querySelector('[data-filter="all"]')?.click();await load();await window.UauLoading.complete();setInterval(poll,30000)})().catch(async error=>{$('#page').hidden=false;status(error.message||'Não foi possível carregar os atendimentos.',true);await window.UauLoading.complete()});
})();
