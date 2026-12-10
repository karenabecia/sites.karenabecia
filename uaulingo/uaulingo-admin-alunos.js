(() => {
  const $ = selector => document.querySelector(selector);
  const api = window.UauSupabase;
  let users = [], staffRole = '';
  const canManage=()=>['admin','support'].includes(staffRole);
  let importRows = [], pointsImportRows = [], pointBatchId = '', toastTimer;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const today = () => new Intl.DateTimeFormat('pt-BR').format(new Date());
  const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  const displayDate = value => value ? new Intl.DateTimeFormat('pt-BR', { timeZone:'America/Sao_Paulo' }).format(new Date(value)) : '—';
  const accessTimeZone = 'America/Sao_Paulo';
  const accessDateTime = new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:accessTimeZone});
  const accessDate = new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeZone:accessTimeZone});
  const accessTime = new Intl.DateTimeFormat('pt-BR',{timeStyle:'short',timeZone:accessTimeZone});
  function displayAccess(value){
    const date=value?new Date(value):null;
    return date&&!Number.isNaN(date.getTime())?accessDateTime.format(date):'—';
  }
  const friendlyError = error => error?.code === '23505' ? 'Este e-mail já está cadastrado.' : error?.code === '42501' ? 'Seu acesso não permite esta operação.' : error?.message === 'Email not confirmed' ? 'Confirme seu e-mail antes de entrar.' : (error?.message || 'Não foi possível salvar. Tente novamente.');
  const fromRow = row => ({
    id:row.id, name:row.full_name, email:row.purchase_email, status:row.status,
    created:displayDate(row.created_at), lastAccess:displayAccess(row.last_access_at), xp:0, tickets:0
  });
  async function loadUsers() {
    const rows = await api.table('uaulingo_students','?select=id,full_name,purchase_email,status,created_at,last_access_at&order=created_at.desc');
    users = rows.map(fromRow);
    const ledger = await api.table('uaulingo_xp_ledger','?select=student_id,xp');
    for (const entry of ledger) { const student=users.find(item=>item.id===entry.student_id);if(student)student.xp+=Number(entry.xp)||0; }
    render();
  }
  async function requireStaff() {
    const current = await api.session();
    if (!current?.user?.id) return false;
    const rows = await api.table('uaulingo_staff',`?select=role&user_id=eq.${current.user.id}`);
    staffRole = rows[0]?.role || '';
    return !!staffRole;
  }
  async function enterAdmin() {
    if (!await requireStaff()) throw new Error('Este e-mail não tem acesso à área da equipe.');
    $('#importPoints').hidden=!canManage();
    $('#syncHotmart').hidden=!canManage();
    await loadUsers();
    await window.UauLoading.complete();
    $('#adminGate').hidden = true;
    $('#adminShell').hidden = false;
    window.dispatchEvent(new Event('UauAdminAuthenticated'));
    const studentId = new URLSearchParams(location.search).get('aluno');
    if (studentId) {
      if (!users.some(user => user.id === studentId)) {
        toast('Aluno não encontrado.');
      } else {
        await showDetails(studentId).catch(() => toast('Não foi possível abrir os detalhes do aluno.'));
      }
    }
  }

  function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3600);
  }
  async function syncHotmart(button) {
    if(!canManage())return;
    button.disabled=true;
    const original=button.textContent;
    let pageToken='',pages=0,active=0,skipped=0,errors=0;
    try{
      do{
        button.textContent='↻ Consultando a Hotmart · página '+(pages+1);
        const result=await api.invokeFunction('uaulingo-hotmart-sync',{page_token:pageToken});
        active+=Number(result.active)||0;
        skipped+=Number(result.skipped)||0;
        errors+=Number(result.errors)||0;
        pageToken=result.next_page_token||'';
        pages++;
        if(pages>=200&&pageToken)throw new Error('A consulta chegou ao limite de páginas. Continue mais tarde.');
      }while(pageToken);
      await loadUsers();
      toast('Hotmart: '+active+' compra(s) ativa(s) registrada(s) · '+skipped+' já conferida(s)'+(errors?' · '+errors+' erro(s)':'')+'.');
    }catch(error){toast(friendlyError(error))}
    finally{button.disabled=false;button.textContent=original}
  }
  function render() {
    const q = $('#search').value.trim().toLocaleLowerCase('pt-BR');
    const filter = $('#statusFilter').value;
    const shown = users.filter(u => (filter === 'all' || u.status === filter) && (!q || (u.name + ' ' + u.email).toLocaleLowerCase('pt-BR').includes(q)));
    $('#totalCount').textContent = users.length;
    $('#activeCount').textContent = users.filter(u => u.status === 'active').length;
    $('#blockedCount').textContent = users.filter(u => u.status === 'blocked').length;
    $('#tableCount').textContent = `${shown.length} de ${users.length} alunos`;
    $('#studentsBody').innerHTML = shown.length ? shown.map(u => `
      <tr>
        <td><div class="person"><span class="avatar">${esc(u.name.charAt(0).toUpperCase())}</span><strong>${esc(u.name)}</strong></div></td>
        <td>${esc(u.email)}</td>
        <td><button class="badge status-btn ${u.status}" data-toggle="${esc(u.id)}" aria-label="Alterar status de ${esc(u.name)}: ${u.status === 'active' ? 'ativo' : 'bloqueado'}" title="Clique para alterar o status">${u.status === 'active' ? 'Ativo' : 'Bloqueado'}</button></td>
        <td>${esc(u.created)}</td><td>${esc(u.lastAccess || '—')}</td>
        <td><div class="row-actions"><button class="btn small soft" data-detail="${esc(u.id)}">Detalhes</button></div></td>
      </tr>`).join('') : '<tr><td colspan="6" class="empty">Nenhum aluno encontrado.</td></tr>';
  }
  function modal(title, subtitle, body) {
    $('#scrim .modal').classList.remove('detail-modal');
    $('#modalTitle').textContent = title;
    $('#modalSubtitle').textContent = subtitle;
    $('#modalContent').innerHTML = body;
    $('#scrim').hidden = false;
    $('#closeModal').focus();
  }
  function closeModal() { $('#scrim').hidden = true; importRows = []; pointsImportRows=[]; }
  function showAdd() {
    modal('Adicionar aluno', 'Cadastre uma pessoa informando nome e e-mail.', `
      <form id="addForm"><label class="field"><span>Nome completo</span><input id="studentName" maxlength="120" required placeholder="Nome do aluno"></label>
      <label class="field"><span>E-mail de compra da Hotmart</span><input id="studentEmail" type="email" maxlength="254" required placeholder="aluno@exemplo.com"></label>
      <p class="form-error" id="formError"></p><div class="modal-actions"><button type="button" class="btn soft" data-close>Cancelar</button><button class="btn green">Adicionar aluno</button></div></form>`);
    $('#studentName').focus();
  }
  function showImport() {
    modal('Importar alunos por CSV', 'O arquivo deve conter as colunas nome e email.', `
      <a class="inline-link" href="modelo-importacao-alunos.csv" download="modelo-importacao-alunos.csv">↓ Baixar arquivo de exemplo</a>
      <label class="file-box"><strong>▤ Escolher arquivo CSV</strong><small>UTF-8 · uma pessoa por linha</small><input id="csvFile" type="file" accept=".csv,text/csv"></label>
      <div id="csvPreview" class="preview">Selecione um arquivo para conferir os registros antes de importar.</div>
      <p class="form-error" id="formError"></p><div class="modal-actions"><button class="btn soft" data-close>Cancelar</button><button class="btn purple" id="confirmImport" disabled>Importar alunos</button></div>`);
  }
  function showPointsImport() {
    if(!canManage())return;
    pointsImportRows=[];pointBatchId=crypto.randomUUID();
    modal('Importar pontos por CSV','O arquivo deve conter email, pontos e motivo. Confira todos os lançamentos antes de confirmar.',`
      <a class="inline-link" href="modelo-importacao-pontos.csv" download="modelo-importacao-pontos.csv">↓ Baixar arquivo de exemplo</a>
      <label class="file-box"><strong>▤ Escolher arquivo CSV</strong><small>UTF-8 · até 500 alunos · um lançamento por e-mail</small><input id="pointsCsvFile" type="file" accept=".csv,text/csv"></label>
      <div id="pointsCsvPreview" class="preview">Selecione um arquivo para conferir os lançamentos.</div>
      <p class="form-error" id="formError"></p><div class="modal-actions"><button class="btn soft" data-close>Cancelar</button><button class="btn purple" id="confirmPointsImport" disabled>Importar pontos</button></div>`);
  }
  async function showDetails(id) {
    const u = users.find(item => item.id === id); if (!u) return;
    const studentId = encodeURIComponent(u.id);
    const [doubts, steps, manualOptions] = await Promise.all([
      api.table('uaulingo_support_tickets','?select=id,subject,status,created_at&student_id=eq.'+studentId+'&order=updated_at.desc,id').catch(()=>null),
      api.rpc('staff_student_completed_steps',{p_student_id:u.id}).catch(()=>null),
      canManage()&&u.status==='active'?api.rpc('manual_stage_options',{p_student_id:u.id}).catch(()=>null):[]
    ]);
    u.manualOptions=manualOptions;
    let completed = null;
    try {
      const [released,definitions,ledger,implementations,termAcceptances,studyDiagnoses,accessHistory,studyProgress]=await Promise.all([
        api.table('uaulingo_student_achievements',`?select=achievement_id,released_at&student_id=eq.${u.id}`),
        api.table('uaulingo_achievements','?select=id,title,certificate_enabled,certificate_image_path'),
        api.table('uaulingo_xp_ledger',`?select=id,implementation_id,source,xp,reason,created_at,awarded_by,reverses_xp_id&student_id=eq.${u.id}&order=created_at.desc`),
        api.table('uaulingo_implementations','?select=id,title,implementation_number&order=implementation_number.asc'),
        api.rpc('staff_term_acceptance_details',{p_student_id:u.id}),
        api.table('uaulingo_study_diagnoses',`?select=result_key,completed_at&student_id=eq.${u.id}&order=completed_at.desc&limit=5`),
        api.rpc('student_access_history',{p_student_id:u.id}).catch(()=>null),
        api.table('uaulingo_study_course_progress',`?select=result_key,course_name&student_id=eq.${u.id}`)
      ]);
      u.termAcceptedAt=termAcceptances?.accepted_at||null;
      u.termRecordedByStaff=!!termAcceptances?.recorded_by_staff;
      u.termReference=termAcceptances?.reference||'';
      u.studyDiagnoses=studyDiagnoses;u.studyProgress=studyProgress;
      u.accessHistory=Array.isArray(accessHistory)?accessHistory.map(row=>displayAccess(row.accessed_at)):null;
      u.achievementDefinitions=definitions;u.implementations=implementations;
      u.ledger=ledger;u.xp=ledger.reduce((sum,row)=>sum+(Number(row.xp)||0),0);
      const firstLevel=implementations.find(item=>Number(item.implementation_number)===1);
      u.firstLevel=firstLevel?{id:firstLevel.id,title:firstLevel.title,completed:{
        tutorial:ledger.some(item=>item.reason==='Tutorial concluído'),
        group:ledger.some(item=>item.reason==='Entrada no grupo de WhatsApp'),
        lesson:steps?.some(item=>item.implementation_id===firstLevel.id&&item.lesson)??false
      }}:null;
      const completionByItem = new Map();
      if(u.termAcceptedAt) completionByItem.set('terms',{title:'Termos de acesso',date:u.termAcceptedAt});
      const firstSteps = {'Tutorial concluído':'Tutorial','Entrada no grupo de WhatsApp':'Grupo de WhatsApp'};
      const titles = new Map(implementations.map(item=>[item.id,item.title]));
      for(const row of ledger){
        if(Object.hasOwn(firstSteps,row.reason)){
          const title=firstSteps[row.reason];
          completionByItem.set(title,{title,date:row.created_at});
        }
        if(row.source==='challenge'||(row.source==='exercise'&&row.reason==='Quiz concluído')){
          const label=row.source==='challenge'?'Desafio':'Quiz';
          completionByItem.set(label+row.implementation_id,{
            title:label+' · '+(titles.get(row.implementation_id)||'Implementação'),date:row.created_at
          });
        }
      }
      for(const step of steps || []){
        for(const [kind,label] of Object.entries({lesson:'Aula',quiz:'Quiz',challenge:'Desafio'})){
          const key=label+step.implementation_id;
          if(step[kind]&&!completionByItem.has(key)){
            completionByItem.set(key,{title:label+' · '+(titles.get(step.implementation_id)||'Implementação')});
          }
        }
      }
      completed = [...completionByItem.values()].sort((a,b)=>(b.date||'').localeCompare(a.date||''));
      const byId=new Map(definitions.map(item=>[item.id,item]));
      u.achievements=released.map(item=>({
        id:item.achievement_id,title:byId.get(item.achievement_id)?.title||item.achievement_id,
        date:displayDate(item.released_at),released:true,
        certificateReady:!!(byId.get(item.achievement_id)?.certificate_enabled&&byId.get(item.achievement_id)?.certificate_image_path),
        certificateEnabled:!!byId.get(item.achievement_id)?.certificate_enabled
      }));
    } catch(error) {u.achievements=[];u.achievementDefinitions=[];u.implementations=[];u.firstLevel=null;u.ledger=[];u.termAcceptedAt=null;u.termRecordedByStaff=false;u.termReference='';u.studyDiagnoses=[];u.studyProgress=[];u.accessHistory=null;toast('Não foi possível carregar os detalhes: '+friendlyError(error))}
    const activity = {
      accesses: Array.isArray(u.accessHistory)&&u.accessHistory.length ? u.accessHistory : (u.lastAccess!=='—'?[u.lastAccess]:[]),
      completed,
      doubts,
      achievements: u.achievements||[]
    };
    const list = (rows, renderRow, empty) => rows.length ? `<ul class="activity-list">${rows.map(renderRow).join('')}</ul>` : `<p class="empty-detail">${empty}</p>`;
    const ticketStatuses = {pending:'Aguardando equipe',closed:'Encerrado',resolved:'Resolvido'};
    const completedSection = list(activity.completed||[],item=>'<li><span class="activity-dot green-dot"></span><span><strong>'+esc(item.title)+'</strong>'+(item.date?'<small>Concluído em '+esc(displayDate(item.date))+'</small>':'')+'</span></li>',steps&&completed?'Nenhum item concluído.':'');
    const completedWarning = !steps||!completed ? '<p class="empty-detail">Não foi possível carregar todas as etapas.</p>' : '';
    const doubtsSection = activity.doubts===null
      ? '<p class="empty-detail">Não foi possível carregar os atendimentos.</p>'
      : list(activity.doubts,item=>'<li><span class="activity-dot purple-dot"></span><span><strong>'+esc(item.subject)+'</strong><small>'+esc(displayDate(item.created_at))+' · '+esc(ticketStatuses[item.status]||'Respondido · em conversa')+'</small></span><a class="btn small soft" href="uaulingo-admin-atendimentos.html?ticket='+encodeURIComponent(item.id)+'">Abrir conversa</a></li>','Nenhuma dúvida registrada.');
    const reversed = new Set((u.ledger||[]).map(row=>row.reverses_xp_id).filter(Boolean));
    const pointsHistory = list(u.ledger||[], row=>{
      const points=Number(row.xp), isReversed=reversed.has(row.id);
      const canReverse=canManage()&&row.source==='bonus'&&row.awarded_by&&points>0&&!isReversed;
      return `<li><span class="activity-dot purple-dot"></span><span><strong> ${points>0?'+':''}${esc(points)} XP · ${esc(row.reason||row.source)}</strong><small>${esc(displayDate(row.created_at))}${isReversed?' · Estornado':''}</small></span>${canReverse?`<button class="btn small soft" type="button" data-xp-adjust="${esc(row.id)}" data-user="${esc(u.id)}">Estornar</button>`:''}</li>`;
    },'Nenhum ponto lançado.');
    modal(u.name, 'Cadastro e acesso do aluno', `
      <div class="detail-grid"><div><small>STATUS</small><strong>${u.status === 'active' ? 'Ativo' : 'Bloqueado'}</strong></div><div><small>XP TOTAL</small><strong>${esc(u.xp || 0)}</strong></div><div><small>ITENS CONCLUÍDOS</small><strong>${steps&&activity.completed ? activity.completed.length : '—'}</strong></div><div><small>DÚVIDAS</small><strong>${activity.doubts?.length ?? '—'}</strong></div><div><small>TRILHA DE ESTUDOS</small><strong>${u.studyDiagnoses?.length?'Concluída':'Não realizada'}</strong></div><div><small>TERMOS DE ACESSO</small><strong>${u.termAcceptedAt?'Aceito':'Pendente'}</strong>${u.termAcceptedAt?`<small>${esc(displayDate(u.termAcceptedAt))}${u.termRecordedByStaff?' · Registrado pela equipe':''}</small>`:''}${u.termReference?`<small>${esc(u.termReference)}</small>`:''}</div></div>
      <div class="detail-columns"><section class="detail-section"><h3>Histórico de acessos</h3><p class="empty-detail">Até 20 sessões recentes · horário de Brasília.</p>${list(activity.accesses, date => `<li><span class="activity-dot green-dot"></span><span>${esc(date)}</span></li>`, 'Nenhum acesso registrado.')}<button class="btn small soft" type="button" data-all-access="${esc(u.id)}">Ver todos os acessos</button></section>
      <section class="detail-section"><h3>Itens concluídos</h3>${completedSection}${completedWarning}</section></div>
      <section class="detail-section"><h3>Dúvidas</h3>${doubtsSection}</section>
      <section class="detail-section"><h3>Trilha de estudos</h3>${list(u.studyDiagnoses||[],item=>`<li><span class="activity-dot green-dot"></span><span><strong>${esc(({produtividade:'Produtividade nota 11',dashboards:'Dashboards Pro',automacao:'Mestre das Automações',profissional_uau:'Profissional UAU'})[item.result_key]||item.result_key)}</strong><small>Concluída em ${esc(new Date(item.completed_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}))} · ${(u.studyProgress||[]).filter(progress=>progress.result_key===item.result_key).length} treinamentos marcados pelo aluno</small></span></li>`,'O aluno ainda não concluiu o diagnóstico da trilha.')}</section>
      <section class="detail-section"><h3>Conquistas e certificados</h3>${activity.achievements.length ? `<div class="achievement-list">${activity.achievements.map(a => `<article class="achievement-item ${a.released ? 'released' : 'waiting'}"><span class="achievement-icon">${a.released ? '★' : '◇'}</span><div><strong>${esc(a.title)}</strong><small>${a.released ? 'Liberada em '+esc(a.date) : 'Aguardando liberação'}</small></div>${a.certificateReady ? `<button class="btn small purple" data-certificate="${esc(a.id)}" data-user="${esc(u.id)}" aria-label="Emitir certificado PDF de ${esc(a.title)}">↓ Certificado PDF</button>` : `<span class="waiting-tag">${a.certificateEnabled?'Certificado pendente':'Sem certificado'}</span>`}</article>`).join('')}</div>` : '<p class="empty-detail">Nenhuma conquista liberada.</p>'}</section>
      <section class="detail-section"><h3>Histórico de pontos</h3>${pointsHistory}</section>
      ${canManage()?`<section class="detail-section manual-awards"><h3>Lançamentos da equipe</h3><button class="btn small soft" type="button" data-xp-adjust="" data-user="${esc(u.id)}">Retirar pontos</button>
        <form id="bonusXpForm" data-user="${esc(u.id)}" class="award-form"><label class="field"><span>Pontos extras</span><input name="points" type="number" min="1" max="2000" required></label><label class="field"><span>Motivo</span><input name="reason" maxlength="300" minlength="3" required placeholder="Ex.: participação na aula"></label><button class="btn green">Atribuir pontos</button></form>
        <form id="grantAchievementForm" data-user="${esc(u.id)}" class="award-form"><label class="field"><span>Conquista manual</span><select name="achievement" required><option value="">Selecione</option>${u.achievementDefinitions.filter(a=>!u.achievements.some(g=>g.id===a.id)).map(a=>`<option value="${esc(a.id)}">${esc(a.title)}</option>`).join('')}</select></label><button class="btn purple">Liberar conquista</button></form>
        ${manualStageForm(u)}<p class="form-error" id="awardError" role="alert"></p></section>` : ''}
      <form id="emailEditForm" data-user="${esc(u.id)}"><label class="field"><span>E-mail de compra</span><input id="editEmail" type="email" maxlength="254" required value="${esc(u.email)}"></label><p class="form-error" id="formError"></p><button class="btn green" type="submit">Salvar e-mail</button></form>
      ${canManage()?`<div class="detail-actions"><button class="btn green" data-account="code" data-user="${esc(u.id)}">Gerar código de acesso</button><button class="btn soft" data-account="reset" data-user="${esc(u.id)}">Redefinir senha</button><button class="btn purple" data-account="resend" data-user="${esc(u.id)}">Reenviar acesso</button></div>`:''}
      <div class="modal-actions"><button class="btn soft" data-close>Fechar</button></div>`);
    $('#scrim .modal').classList.add('detail-modal');
  }

  function manualStageForm(student){
    if(student.status!=='active')return '';
    const rows=student.manualOptions;
    if(!Array.isArray(rows))return '<p class="empty-detail">Não foi possível carregar as etapas para conclusão manual.</p>';
    if(!rows.length&&!student.firstLevel)return '<p class="empty-detail">Nenhuma etapa pendente em fases publicadas.</p>';
    const phases=new Map();
    if(student.firstLevel)phases.set(student.firstLevel.id,{implementation_id:student.firstLevel.id,level_number:1,level_title:student.firstLevel.title});
    for(const row of rows)phases.set(row.implementation_id,row);
    const phasesHtml=[...phases.values()].map(row=>'<option value="'+esc(row.implementation_id)+'">Nível '+esc(row.level_number)+' · '+esc(row.level_title)+'</option>').join('');
    const todayInBrasilia=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
    return '<form id="manualStageForm" data-user="'+esc(student.id)+'" class="award-form">'+
      '<h4>Concluir etapa do mapa</h4>'+
      '<label class="field"><span>Fase</span><select name="implementation" required><option value="">Selecione</option>'+phasesHtml+'</select></label>'+
      '<label class="field"><span>Etapa</span><select name="stage" required disabled><option value="">Selecione</option></select></label>'+
      '<label class="field"><span>Pontuação</span><select name="percent" required disabled><option value="100">100% do XP</option><option value="50">50% do XP</option></select></label>'+
      '<div class="manual-term-fields" hidden><label class="field"><span>Data do aceite</span><input type="date" name="termDate" min="2026-11-10" max="'+todayInBrasilia+'" value="'+todayInBrasilia+'" disabled required></label>'+ 
      '<label class="field"><span>Referência do aceite recebido</span><input name="termReference" maxlength="250" minlength="3" placeholder="Ex.: atendimento nº 123" disabled required></label></div>'+ 
      '<button class="btn purple" type="submit" disabled>Marcar como concluída</button>'+
      '<p class="manual-stage-feedback" role="status"></p></form>';
  }
  function updateManualStage(form,phaseChanged=false){
    const student=users.find(item=>item.id===form.dataset.user);
    const phase=form.elements.implementation.value;
    const rows=(student?.manualOptions||[]).filter(row=>row.implementation_id===phase);
    const firstLevel=!!phase&&student?.firstLevel?.id===phase;
    const stages=form.elements.stage;
    if(phaseChanged){
      const options=firstLevel?[
        {stage:'tutorial',label:'Tutorial'},
        {stage:'group',label:'Grupo de WhatsApp'},
        {stage:'lesson',label:'Onboarding'}
      ]:rows;
      stages.innerHTML='<option value="">Selecione</option>'+options.map(option=>{
        const enabled=rows.some(row=>row.stage===option.stage);
        const status=student?.firstLevel?.completed[option.stage]?' · Concluída':' · Indisponível';
        return '<option value="'+esc(option.stage)+'"'+(enabled?'':' disabled')+'>'+esc(option.label)+(enabled?'':status)+'</option>';
      }).join('');
      if(firstLevel)stages.insertAdjacentHTML('beforeend',student.termAcceptedAt?'<option disabled>Termo de acesso · Aceito</option>':'<option value="terms">Termo de acesso</option>');
    }
    const selected=rows.find(row=>row.stage===stages.value);
    const percent=Number(form.elements.percent.value);
    const term=firstLevel&&stages.value==='terms'&&!student.termAcceptedAt;
    stages.disabled=!firstLevel&&!rows.length;
    form.elements.percent.disabled=!selected||term;
    form.elements.termDate.disabled=!term;
    form.elements.termReference.disabled=!term;
    form.querySelector('.manual-term-fields').hidden=!term;
    const submit=form.querySelector('button');
    submit.disabled=!selected&&!term;
    submit.textContent=term?'Registrar aceite recebido':'Marcar como concluída';
    const feedback=form.querySelector('.manual-stage-feedback');
    feedback.textContent=term?'Informe a data e onde ficou registrado o aceite do aluno. Esta etapa vale 0 XP.':selected
      ? '+'+Math.max(0,Math.round(selected.base_xp*percent/100)-selected.credited_xp)+' XP a creditar'+
        (selected.credited_xp?' · '+selected.credited_xp+' XP já recebidos nesta etapa':'')
      : firstLevel&&!rows.length&&student.termAcceptedAt?'Nenhuma etapa de Primeiros passos disponível para conclusão manual.':'';
  }
  async function submitManualStage(form){
    const button=form.querySelector('button'),feedback=form.querySelector('.manual-stage-feedback');
    const studentId=form.dataset.user;
    button.disabled=true;
    const term=form.elements.stage.value==='terms';
    let result;
    try{
      result=term?await api.rpc('staff_record_term_acceptance',{
        p_student_id:studentId,p_accepted_on:form.elements.termDate.value,p_reference:form.elements.termReference.value.trim()
      }):await api.rpc('complete_stage_manually',{
        p_student_id:studentId,p_implementation_id:form.elements.implementation.value,
        p_stage:form.elements.stage.value,p_percent:Number(form.elements.percent.value)
      });
    }catch(error){
      feedback.textContent=friendlyError(error);
      button.disabled=false;
      return;
    }
    toast(term?'Aceite do termo registrado.':'Etapa concluída · +'+result.xp_earned+' XP.');
    try{await loadUsers();if(form.isConnected)await showDetails(studentId)}
    catch{if(form.isConnected)feedback.textContent='Etapa registrada. Reabra os detalhes para atualizar.'}
  }

  function showAllAccesses(id) {
    const student=users.find(item=>item.id===id);
    if(!student||!staffRole)return;
    modal('Todos os acessos',student.name,`

      <table class="access-history-table" aria-label="Histórico de acessos">
        <thead><tr><th scope="col">Data</th><th scope="col">Hora</th></tr></thead>
        <tbody id="allAccessList"></tbody>
      </table>
      <p class="empty-detail" id="allAccessStatus" role="status"></p>
      <div class="modal-actions">
        <button class="btn soft" type="button" data-detail="${esc(id)}">Voltar para detalhes</button>
        <button class="btn green" type="button" id="loadMoreAccess">Carregar mais</button>
      </div>`);
    const list=$('#allAccessList'),status=$('#allAccessStatus'),button=$('#loadMoreAccess');
    let offset=0,snapshot=null;
    async function loadPage(){
      if(button.disabled)return;
      button.disabled=true;
      status.textContent='Carregando acessos…';
      try{
        const page=await api.rpc('student_access_history_page',{
          p_student_id:student.id,p_offset:offset,p_snapshot:snapshot
        });
        if(!Array.isArray(page?.entries)||!page.snapshot_at)throw Error('Não foi possível carregar os acessos.');
        if(!list.isConnected||$('#scrim').hidden)return;
        snapshot=page.snapshot_at;
        list.insertAdjacentHTML('beforeend',page.entries.map(value=>{
          const date=new Date(value);
          return '<tr><td>'+accessDate.format(date)+'</td><td>'+accessTime.format(date)+'</td></tr>';
        }).join(''));
        offset+=page.entries.length;
        if(!offset)status.textContent=student.lastAccess&&student.lastAccess!=='—'
          ? 'Último acesso registrado antes do histórico detalhado: '+student.lastAccess+'.'
          : 'Nenhum acesso registrado.';
        else status.textContent=offset+(offset===1?' acesso exibido.':' acessos exibidos.');
        button.hidden=!page.has_more;
      }catch(error){
        if(status.isConnected)status.textContent=friendlyError(error);
        button.textContent='Tentar novamente';
      }finally{
        button.disabled=false;
      }
    }
    button.addEventListener('click',()=>{button.textContent='Carregar mais';loadPage();});
    loadPage();
  }
  function showXpAdjustment(studentId, entryId) {
    const student=users.find(item=>item.id===studentId);
    if(!student||!canManage())return;
    const entry=entryId&&student.ledger.find(row=>row.id===entryId);
    if(entryId&&!entry)return;
    const label=entry?'Estornar lançamento':'Retirar pontos';
    const summary=entry
      ? `<p class="confirm-text"><strong>${esc(entry.xp)} XP</strong> · ${esc(entry.reason)}. O estorno ficará registrado no histórico.</p>`
      : '<p class="confirm-text">Informe a quantidade de XP a retirar do saldo do aluno.</p>';
    const pointsField=entry?'':'<label class="field"><span>XP a retirar</span><input name="points" type="number" min="1" max="2000" required></label>';
    modal(label,student.name,`<form id="xpAdjustForm" data-user="${esc(student.id)}" data-entry="${esc(entry?.id||'')}" data-request="${crypto.randomUUID()}">${summary}${pointsField}<label class="field"><span>Motivo</span><input name="reason" minlength="3" maxlength="300" required></label><p class="form-error" role="alert"></p><div class="modal-actions"><button class="btn soft" type="button" data-detail="${esc(student.id)}">Cancelar</button><button class="btn warn" type="submit">${label}</button></div></form>`);
  }
  async function submitXpAdjustment(form) {
    const button=form.querySelector('[type=submit]'),error=form.querySelector('.form-error');
    if(button.disabled)return;
    button.disabled=true;
    error.textContent='';
    const {user,entry,request}=form.dataset;
    try {
      await api.rpc('uaulingo_adjust_xp',{
        p_student_id:user,p_request_id:request,p_reverses_xp_id:entry||null,
        p_points:entry?null:Number(form.elements.points.value),p_reason:form.elements.reason.value.trim()
      });
    } catch(cause) {
      error.textContent=friendlyError(cause);
      button.disabled=false;
      return;
    }
    toast(entry?'Lançamento estornado.':'Pontos retirados.');
    try {
      await loadUsers();
      if(form.isConnected)await showDetails(user);
    } catch(cause) {
      error.textContent='Ajuste registrado. Reabra a ficha para atualizar os dados.';
    }
  }
  function confirmStatus(id) {
    const u = users.find(item => item.id === id); if (!u) return;
    const action = u.status === 'active' ? 'bloquear' : 'desbloquear';
    modal('Alterar status', `Aluno: ${u.name}`, `<p class="confirm-text">Gostaria de confirmar a mudança de status para <strong>${action}</strong> o acesso de ${esc(u.name)}?</p><div class="modal-actions"><button class="btn soft" data-close>Cancelar</button><button class="btn ${action === 'bloquear' ? 'warn' : 'green'}" data-confirm-status="${esc(u.id)}">${action === 'bloquear' ? 'Bloquear' : 'Desbloquear'}</button></div>`);
  }
  function showAccountAction(id, action) {
    const u = users.find(item => item.id === id); if (!u) return;
    if(!canManage())return;
    if(action==='code'){
      if(!canManage())return;
      modal('Código de acesso sem e-mail',u.name,`<p class="confirm-text">Gere um código para <strong>${esc(u.email)}</strong> e envie a mensagem pronta ao aluno. O código vence em 24 horas, funciona uma vez e um novo código cancela o anterior.</p><p class="form-error" id="accessCodeError" role="alert"></p><div class="modal-actions"><button class="btn soft" data-close>Cancelar</button><button class="btn green" data-issue-code="${esc(u.id)}">Gerar código</button></div>`);
      return;
    }
    const title = action === 'reset' ? 'Redefinir senha' : 'Reenviar acesso';
    const description = action === 'reset'
      ? 'Enviaremos um link para o aluno definir uma nova senha. Se ele ainda não criou a conta, use “Reenviar acesso”.'
      : 'Enviaremos um link para confirmar o primeiro acesso. Se o aluno já tiver uma conta confirmada, enviaremos um link para redefinir a senha.';
    modal(title, u.name, `<p class="confirm-text">${description}<br><br>Destino: <strong>${esc(u.email)}</strong></p><p class="form-error" id="accountEmailError" role="alert"></p><div class="modal-actions"><button class="btn soft" data-close>Cancelar</button><button class="btn green" data-send-account="${esc(action)}" data-user="${esc(u.id)}">Enviar e-mail</button></div>`);
  }
  function parseCSV(text) {
    const rows=[]; let row=[],cell='',quoted=false;
    for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else quoted=!quoted}else if((c===','||c===';')&&!quoted){row.push(cell);cell=''}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell=''}else cell+=c}
    row.push(cell); if(row.some(x=>x.trim()))rows.push(row); if(quoted)throw Error('O CSV tem aspas sem fechamento.'); return rows;
  }
  function prepareCSV(text) {
    const rows=parseCSV(text.replace(/^\uFEFF/,'')); if(!rows.length)throw Error('O arquivo está vazio.');
    const header=rows.shift().map(x=>x.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''));
    const ni=header.indexOf('nome'),ei=header.findIndex(x=>x==='email'||x==='e-mail');
    if(ni<0||ei<0)throw Error('Use as colunas nome e email no cabeçalho.');
    const existing=new Set(users.map(u=>u.email.toLowerCase())),seen=new Set(),valid=[],invalid=[];
    for(const [i,row] of rows.entries()){const name=(row[ni]||'').trim(),email=(row[ei]||'').trim().toLowerCase();if(!name||!validEmail(email)){invalid.push('Linha '+(i+2)+': nome ou e-mail inválido');continue}if(existing.has(email)||seen.has(email)){invalid.push('Linha '+(i+2)+': e-mail duplicado');continue}seen.add(email);valid.push({name,email})}
    return {valid,invalid};
  }
  function preparePointsCSV(text) {
    const rows=parseCSV(text.replace(/^\uFEFF/,''));if(!rows.length)throw Error('O arquivo está vazio.');
    const header=rows.shift().map(x=>x.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''));
    const ei=header.findIndex(x=>x==='email'||x==='e-mail'),pi=header.indexOf('pontos'),mi=header.indexOf('motivo');
    if(ei<0||pi<0||mi<0)throw Error('Use as colunas email, pontos e motivo.');
    if(!rows.length||rows.length>500)throw Error('O arquivo deve ter entre 1 e 500 alunos.');
    const seen=new Set(),result=[];
    for(const [index,row] of rows.entries()){
      const email=(row[ei]||'').trim().toLowerCase(),points=Number((row[pi]||'').trim()),reason=(row[mi]||'').trim();
      if(!validEmail(email)||!users.some(u=>u.email.toLowerCase()===email))throw Error(`Linha ${index+2}: e-mail não cadastrado.`);
      if(seen.has(email))throw Error(`Linha ${index+2}: e-mail repetido.`);
      if(!Number.isInteger(points)||points<1||points>2000)throw Error(`Linha ${index+2}: informe de 1 a 2000 pontos.`);
      if(reason.length<3||reason.length>300)throw Error(`Linha ${index+2}: motivo deve ter de 3 a 300 caracteres.`);
      seen.add(email);result.push({email,pontos:points,motivo:reason});
    }
    return result;
  }
  function downloadUsers() {
    const quote = value => {const text=String(value ?? '');const safe=/^[\s]*[=+\-@]/.test(text)?"'"+text:text;return `"${safe.replace(/"/g,'""')}"`};
    const rows=[['nome','email','status','cadastro','ultimo_acesso'],...users.map(u=>[u.name,u.email,u.status==='active'?'ativo':'bloqueado',u.created,u.lastAccess||''])];
    const csv='\uFEFF'+rows.map(row=>row.map(quote).join(',')).join('\r\n')+'\r\n';
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a'); a.href=url; a.download='uaulingo-alunos.csv'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast('Arquivo de alunos baixado.');
  }
  async function issueCertificate(userId, achievementId) {
    const user = users.find(item => item.id === userId);
    const achievements = Array.isArray(user?.achievements) ? user.achievements : (demoDetails[userId]?.achievements || []);
    const achievement = achievements.find(item => item.id === achievementId && item.released && item.date);
    if (!user || !achievement?.certificateReady) { toast('Esta conquista ainda não tem certificado liberado.'); return; }
    const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 1100;
    const custom = await window.UauCertificate.getRemote(achievementId).catch(() => null);
    if (custom?.backgroundBlob) {
      await window.UauCertificate.renderCustom(canvas,custom,user.name,achievement.completedDate||achievement.date);
      const filename='certificado-'+achievement.id+'-'+user.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.pdf';
      window.UauCertificate.downloadPdf(canvas,filename);
      toast('Certificado PDF emitido com o modelo personalizado.');
      return;
    }
    toast('Não foi possível carregar a imagem do certificado.');
    return;
  }
  document.addEventListener('click', e => {
    if(e.target.closest('[data-close]')||e.target.id==='closeModal'||e.target.id==='scrim'){closeModal();return}
    if(e.target.id==='linksToggle'){const nav=$('#navLinks'),open=!nav.classList.contains('open');nav.classList.toggle('open',open);$('#linksToggle').setAttribute('aria-expanded',String(open));return}
    if(e.target.id==='logoutButton'){api.signOut().finally(()=>{$('#adminShell').hidden=true;$('#adminGate').hidden=false;updateGate('login')});return}
    if(e.target.id==='addUser'){showAdd();return}
    if(e.target.id==='importUsers'){showImport();return}
    if(e.target.id==='syncHotmart'){syncHotmart(e.target);return}
    if(e.target.id==='importPoints'){showPointsImport();return}
    if(e.target.id==='exportUsers'){downloadUsers();return}
    const allAccess=e.target.closest('[data-all-access]');if(allAccess){showAllAccesses(allAccess.dataset.allAccess);return}
    const detail=e.target.closest('[data-detail]');if(detail){showDetails(detail.dataset.detail).catch(error=>toast(friendlyError(error)));return}
    const toggle=e.target.closest('[data-toggle]');if(toggle){confirmStatus(toggle.dataset.toggle);return}
    const confirmed=e.target.closest('[data-confirm-status]');if(confirmed){const u=users.find(item=>item.id===confirmed.dataset.confirmStatus);if(!u)return;const status=u.status==='active'?'blocked':'active';confirmed.disabled=true;api.table('uaulingo_students',`?id=eq.${u.id}`,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({status})}).then(loadUsers).then(()=>{closeModal();toast(`${u.name}: acesso ${status==='active'?'desbloqueado':'bloqueado'}.`)}).catch(error=>{$('#modalSubtitle').textContent=friendlyError(error);confirmed.disabled=false});return}
    const xpAdjustment=e.target.closest('[data-xp-adjust]');if(xpAdjustment){showXpAdjustment(xpAdjustment.dataset.user,xpAdjustment.dataset.xpAdjust);return}
    const account=e.target.closest('[data-account]');if(account){showAccountAction(account.dataset.user,account.dataset.account);return}
    const sendAccount=e.target.closest('[data-send-account]');if(sendAccount){
      const u=users.find(item=>item.id===sendAccount.dataset.user);if(!u||!canManage())return;
      const action=sendAccount.dataset.sendAccount;
      sendAccount.disabled=true;$('#accountEmailError').textContent='';
      api.invokeFunction('uaulingo-student-access-email',{action,student_id:u.id}).then(result=>{
        const description=result.kind==='invite'?'Convite de primeiro acesso enviado.':result.kind==='confirmation'?'Confirmação de primeiro acesso reenviada.':'Link para redefinir a senha enviado.';
        modal('E-mail enviado',u.name,`<p class="confirm-text">${description}<br><br>Destinatário: <strong>${esc(u.email)}</strong>.</p><div class="modal-actions"><button class="btn green" data-close>Fechar</button></div>`);
        toast(description);
      }).catch(error=>{$('#accountEmailError').textContent=friendlyError(error);sendAccount.disabled=false});
      return;
    }
    const issue=e.target.closest('[data-issue-code]');if(issue){
      const u=users.find(item=>item.id===issue.dataset.issueCode);if(!u||!canManage())return;
      issue.disabled=true;
      api.invokeFunction('uaulingo-access-code',{action:'issue',student_id:u.id}).then(result=>{
        const expiry=new Date(result.expires_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
        const firstName=(u.name||'').trim().split(/\s+/)[0]||'aluno(a)';
        const accessMessage=[
          `Olá, ${firstName}! Seu acesso ao Uaulingo está pronto.`,
          '',
          '1. Acesse: https://sites.karenabecia.com.br/uaulingo/uaulingo-acesso.html',
          '2. Clique em “Tenho um código”.',
          `3. Informe seu e-mail cadastrado: ${result.email}`,
          `4. Digite este código: ${result.code}`,
          '5. Crie e confirme sua senha (mínimo de 8 caracteres) e clique em “Criar senha e entrar”.',
          '',
          `O código pode ser usado uma vez e vale até ${expiry} (horário de Brasília). Não compartilhe sua senha com ninguém.`
        ].join('\n');
        modal('Código gerado',u.name,`<p class="confirm-text">Confira e copie a mensagem abaixo para enviar ao aluno por um canal privado. O código aparece apenas agora.</p><div class="access-code-value" id="issuedAccessCode">${esc(result.code)}</div><label class="access-message-label" for="accessCodeMessage">Mensagem para o aluno</label><textarea class="access-message" id="accessCodeMessage" rows="10" spellcheck="false"></textarea><div class="modal-actions"><button class="btn soft" data-close>Fechar</button><button class="btn green" data-copy-access-message>Copiar mensagem</button></div><p class="form-error" id="accessCodeError" role="status"></p>`);
        $('#accessCodeMessage').value=accessMessage;
      }).catch(error=>{$('#accessCodeError').textContent=friendlyError(error);issue.disabled=false});
      return;
    }
    if(e.target.closest('[data-copy-access-message]')){const value=$('#accessCodeMessage')?.value||'';navigator.clipboard.writeText(value).then(()=>toast('Mensagem copiada.')).catch(()=>{$('#accessCodeMessage').focus();$('#accessCodeMessage').select();$('#accessCodeError').textContent='Mensagem selecionada. Pressione Ctrl+C para copiar.'});return}
    const certificate=e.target.closest('[data-certificate]');if(certificate){issueCertificate(certificate.dataset.user,certificate.dataset.certificate).catch(()=>toast('Não foi possível emitir o certificado.'));return}
    if(e.target.id==='confirmImport'&&importRows.length){const rows=[...importRows];e.target.disabled=true;api.table('uaulingo_students','',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(rows.map(r=>({full_name:r.name,purchase_email:r.email})))}).then(loadUsers).then(()=>{closeModal();toast(rows.length+' aluno(s) importado(s).')}).catch(error=>{$('#formError').textContent=friendlyError(error);$('#confirmImport').disabled=false});return}
    if(e.target.id==='confirmPointsImport'&&pointsImportRows.length){const button=e.target,rows=[...pointsImportRows];button.disabled=true;api.rpc('uaulingo_import_bonus_xp',{p_rows:rows,p_batch_id:pointBatchId}).then(loadUsers).then(()=>{closeModal();toast(rows.length+' aluno(s) receberam pontos e notificações.')}).catch(error=>{$('#formError').textContent=friendlyError(error);button.disabled=false});return}
  });
  document.addEventListener('submit', e => {
    if(e.target.id==='addForm'){e.preventDefault();const name=$('#studentName').value.trim(),email=$('#studentEmail').value.trim().toLowerCase();if(users.some(u=>u.email.toLowerCase()===email)){$('#formError').textContent='Este e-mail já está cadastrado.';return}const button=e.target.querySelector('button[type=submit],button:not([type])');button.disabled=true;api.table('uaulingo_students','',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({full_name:name,purchase_email:email})}).then(loadUsers).then(()=>{closeModal();toast(name+' adicionado(a).')}).catch(error=>{$('#formError').textContent=friendlyError(error);button.disabled=false});return}
    if(e.target.id==='emailEditForm'){e.preventDefault();const u=users.find(item=>item.id===e.target.dataset.user),email=$('#editEmail').value.trim().toLowerCase();if(!u)return;if(!validEmail(email)){$('#formError').textContent='Informe um e-mail válido.';return}if(users.some(item=>item.id!==u.id&&item.email.toLowerCase()===email)){$('#formError').textContent='Este e-mail já está cadastrado.';return}const button=e.target.querySelector('button[type=submit]');button.disabled=true;api.table('uaulingo_students',`?id=eq.${u.id}`,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({purchase_email:email})}).then(loadUsers).then(()=>{showDetails(u.id);toast('E-mail atualizado.')}).catch(error=>{$('#formError').textContent=friendlyError(error);button.disabled=false});return}
    if(e.target.id==='xpAdjustForm'){e.preventDefault();submitXpAdjustment(e.target);return}
    if(e.target.id==='manualStageForm'){e.preventDefault();if(!e.target.querySelector('button').disabled)submitManualStage(e.target);return}
    if(['bonusXpForm','grantAchievementForm'].includes(e.target.id)){
      e.preventDefault();const form=e.target,studentId=form.dataset.user,button=form.querySelector('button');button.disabled=true;
      const request=form.id==='bonusXpForm'?api.rpc('uaulingo_award_bonus_xp',{p_student_id:studentId,p_points:Number(form.elements.points.value),p_reason:form.elements.reason.value.trim()}):
        api.rpc('uaulingo_grant_achievement',{p_student_id:studentId,p_achievement_id:form.elements.achievement.value});
      request.then(loadUsers).then(()=>showDetails(studentId)).then(()=>toast(form.id==='grantAchievementForm'?'Conquista liberada.':'Conclusão e pontos registrados; aluno notificado.')).catch(error=>{const el=$('#awardError');if(el)el.textContent=friendlyError(error);button.disabled=false});return;
    }
  });
  document.addEventListener('change',async e=>{if(e.target.id!=='csvFile'&&e.target.id!=='pointsCsvFile')return;const file=e.target.files?.[0];if(!file)return;
    if(e.target.id==='pointsCsvFile'){try{pointsImportRows=preparePointsCSV(await file.text());$('#pointsCsvPreview').innerHTML='<strong>'+pointsImportRows.length+' aluno(s) · '+pointsImportRows.reduce((sum,row)=>sum+row.pontos,0)+' XP no total</strong><ul>'+pointsImportRows.slice(0,8).map(row=>'<li>'+esc(row.email)+' · +'+row.pontos+' XP · '+esc(row.motivo)+'</li>').join('')+'</ul>';$('#confirmPointsImport').disabled=false;$('#formError').textContent=''}catch(error){pointsImportRows=[];$('#pointsCsvPreview').textContent='Corrija o arquivo e selecione novamente.';$('#formError').textContent=error.message;$('#confirmPointsImport').disabled=true}return}
    try{const result=prepareCSV(await file.text());importRows=result.valid;$('#csvPreview').innerHTML='<strong>'+result.valid.length+' novo(s) aluno(s) · '+result.invalid.length+' linha(s) ignorada(s)</strong>'+(result.valid.length?'<ul>'+result.valid.slice(0,5).map(r=>'<li>'+esc(r.name)+' · '+esc(r.email)+'</li>').join('')+'</ul>':'')+(result.invalid.length?'<small>'+esc(result.invalid.slice(0,3).join(' | '))+'</small>':'');$('#confirmImport').disabled=!result.valid.length;$('#formError').textContent=''}catch(err){importRows=[];$('#csvPreview').textContent='Não foi possível ler o arquivo.';$('#formError').textContent=err.message;$('#confirmImport').disabled=true}});
  $('#search').addEventListener('input',render);
  document.addEventListener('change',event=>{
    const form=event.target.form;
    if(form?.id==='manualStageForm')updateManualStage(form,event.target.name==='implementation');
  });
  $('#statusFilter').addEventListener('change',render);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#scrim').hidden)closeModal()});

  let gateMode='login';
  document.querySelectorAll('[data-password-toggle]').forEach(button=>button.addEventListener('click',()=>{
    const input=document.getElementById(button.dataset.passwordToggle),visible=input.type==='password';
    input.type=visible?'text':'password';button.setAttribute('aria-pressed',String(visible));
    const label=button.dataset.passwordToggle==='adminConfirm'?'confirmação da senha':'senha';
    button.setAttribute('aria-label',`${visible?'Ocultar':'Mostrar'} ${label}`);
    button.title=`${visible?'Ocultar':'Mostrar'} ${label}`;
  }));
  function updateGate(mode) {
    gateMode=mode;
    const requestingLink=mode==='first'||mode==='recover';
    const intro={login:'',first:'Informe o e-mail da equipe para receber um link e criar sua senha.',recover:'Informe o e-mail da equipe para receber um link de redefinição de senha.',sent:'Se o e-mail estiver cadastrado, você receberá um link para definir a senha.',set:'Use pelo menos 8 caracteres.'};
    $('#gateTitle').textContent={login:'Entrar',first:'Primeiro acesso',recover:'Redefinir senha',sent:'Verifique seu e-mail',set:'Defina sua senha'}[mode];
    $('#gateIntro').textContent=intro[mode];$('#gateIntro').hidden=mode==='login';
    $('#adminAuthForm').hidden=mode==='sent';
    $('#emailWrap').hidden=mode==='set';$('#adminEmail').required=mode!=='set';
    $('#passwordWrap').hidden=requestingLink;$('#adminPassword').required=mode==='login'||mode==='set';
    $('#adminPassword').autocomplete=mode==='set'?'new-password':'current-password';
    $('#confirmWrap').hidden=mode!=='set';$('#adminConfirm').required=mode==='set';
    $('#gateSubmit').textContent={login:'Entrar',first:'Enviar link para criar senha',recover:'Enviar link de recuperação',sent:'',set:'Salvar senha'}[mode];
    $('#firstAccessButton').textContent=mode==='login'?'Primeiro acesso? Criar senha':'Voltar para entrar';
    document.querySelectorAll('[data-password-toggle]').forEach(button=>{
      const input=document.getElementById(button.dataset.passwordToggle);input.type='password';button.setAttribute('aria-pressed','false');
      const label=button.dataset.passwordToggle==='adminConfirm'?'confirmação da senha':'senha';
      button.setAttribute('aria-label',`Mostrar ${label}`);button.title=`Mostrar ${label}`;
    });
    const forgotPasswordButton=$('#forgotPasswordButton');
    if(forgotPasswordButton)forgotPasswordButton.hidden=mode!=='login';
    $('#gateError').textContent='';$('#adminAuthForm').reset();
  }
  function openEmailGate(mode) {
    const email=$('#adminEmail').value;
    updateGate(mode);
    $('#adminEmail').value=email;
    $('#adminEmail').focus();
  }
  $('#firstAccessButton').addEventListener('click',()=>openEmailGate(gateMode==='login'?'first':'login'));
  $('#forgotPasswordButton')?.addEventListener('click',()=>openEmailGate('recover'));
  $('#adminAuthForm').addEventListener('submit',async e=>{
    e.preventDefault();
    const email=$('#adminEmail').value.trim().toLowerCase(),password=$('#adminPassword').value,error=$('#gateError');
    error.textContent='';$('#gateSubmit').disabled=true;
    try {
      if (gateMode==='first'||gateMode==='recover') {
        await api.sendPasswordLink(email);
        updateGate('sent');
      } else if (gateMode==='set') {
        if(password.length<8)throw new Error('Use pelo menos 8 caracteres.');
        if(password!==$('#adminConfirm').value)throw new Error('As senhas não coincidem.');
        await api.updatePassword(password);
        await enterAdmin();
      } else {
        await api.signIn(email,password);
        await enterAdmin();
      }
    } catch (cause) {
      if(gateMode==='login')await api.signOut();
      error.textContent=cause?.message==='Invalid login credentials'?'E-mail ou senha incorretos.':friendlyError(cause);
    } finally {$('#gateSubmit').disabled=false}
  });
  updateGate('login');
  (async()=>{
    if(await api.acceptPasswordLink()) {
      if(!await requireStaff())throw new Error('Este link não pertence a uma conta da equipe.');
      updateGate('set');await window.UauLoading.complete();$('#adminGate').hidden=false;return;
    }
    if(await api.session()){await enterAdmin();return}
    await window.UauLoading.complete();$('#adminGate').hidden=false;
  })().catch(async error=>{api.clear();updateGate('login');$('#gateError').textContent=friendlyError(error);await window.UauLoading.complete();$('#adminGate').hidden=false});
})();
