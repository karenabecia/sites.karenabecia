(()=>{'use strict';const api=window.UauSupabase,$=s=>document.querySelector(s);let implementations=[],lists=[],user,editingId=null;
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const localDate=value=>{const d=new Date(value);return Number.isNaN(d.getTime())?'—':new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(d)};
const toInput=value=>{const d=new Date(value);if(Number.isNaN(d.getTime()))return '';const p=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`};
const link=id=>new URL('uaulingo-presenca.html?lista='+encodeURIComponent(id),location.href).href;
const defaultAttendanceXp=30;
function fillAttendanceXp(implementationId,lessonIndex){
  const row=implementations.find(item=>item.id===implementationId);
  const saved=lists.find(item=>item.implementation_id===implementationId&&item.lesson_index===Number(lessonIndex));
  const nps=$('#npsEnabled');if(nps)nps.checked=!!saved?.nps_enabled;
  $('#xpReward').value=saved?.xp_reward??(row&&Number(row.implementation_number)>1?defaultAttendanceXp:row?$('#xpReward').defaultValue:'');
}
async function load(){
  implementations=await api.table('uaulingo_implementations','?select=id,implementation_number,title,lessons&order=implementation_number.asc');
  $('#lessonSelect').innerHTML='<option value="">Selecione a aula</option>'+implementations.flatMap(row=>(row.lessons||[]).map((lesson,index)=>`<option value="${escape(row.id)}:${index}">${String(row.implementation_number).padStart(2,'0')} · ${escape(row.title)} · Aula ${index+1}: ${escape(lesson.title||'Aula')}</option>`)).join('');
  const first=implementations.find(row=>row.implementation_number===1);if(first){$('#lessonSelect').value=first.id+':0';$('#opensAt').value=toInput(first.lessons?.[0]?.scheduled_at||'');$('#closesAt').value=toInput(new Date(new Date(first.lessons?.[0]?.scheduled_at).getTime()+90*60000));}
  await loadLists();
  fillAttendanceXp(...$('#lessonSelect').value.split(':'));
}
let presenceCounts=new Map();
async function loadLists(){
  lists=await api.table('uaulingo_attendance_lists','?select=*&order=opens_at.asc,lesson_index.asc,id.asc');
  const records=await api.table('uaulingo_attendance_records','?select=list_id');
  presenceCounts=new Map();
  records.forEach(record=>presenceCounts.set(record.list_id,(presenceCounts.get(record.list_id)||0)+1));
  renderLists();
}
function listStatus(row){
  const mode=effectiveMode(row);
  if(mode==='open'||(mode==='auto'&&isScheduledOpen(row)))return {key:'open',label:'Aberta',mode};
  if(mode==='closed')return {key:'closed',label:'Fechada manualmente',mode};
  if(Date.now()>=Date.parse(row.closes_at))return {key:'closed',label:'Encerrada',mode};
  return {key:'scheduled',label:'Programada',mode};
}
function renderLists(){
  const filter=$('#attendanceFilter')?.value||'all';
  const visible=lists.map(row=>({row,status:listStatus(row)}))
    .filter(item=>filter==='all'||item.status.key===filter);
  $('#attendanceList').innerHTML=visible.length?visible.map(({row,status})=>{
    const count=presenceCounts.get(row.id)||0;
    const implementation=implementations.find(item=>item.id===row.implementation_id);
    const title=implementation?`${implementation.title} · ${row.lesson_title}`:row.lesson_title;
    const id=escape(row.id);
    const open=status.key==='open';
    return `<div class="row"><div><span class="badge ${status.key}">${status.label}</span>
      <strong>${escape(title)} · até ${row.xp_reward} XP</strong>
      <small>${localDate(row.opens_at)} até ${localDate(row.closes_at)} · ${count} presença${count===1?'':'s'}${row.nps_enabled?' · NPS ativado':''}</small>
      </div><div class="row-actions">
      <button class="btn secondary" type="button" data-list-action="copy" data-id="${id}">Copiar link</button>
      <button class="btn secondary" type="button" data-list-action="edit" data-id="${id}">Editar lista</button>
      <button class="btn ${open?'secondary':''}" type="button" data-list-action="${open?'close':'open'}" data-id="${id}">${open?'Fechar lista':'Abrir lista'}</button>
      <button class="btn secondary" type="button" data-list-action="download" data-id="${id}">Baixar lista de presença</button>
      ${status.mode!=='auto'?`<button class="btn secondary" type="button" data-list-action="auto" data-id="${id}">Retomar programação</button>`:''}
      ${row.nps_enabled?`<button class="btn secondary" type="button" data-list-action="survey" data-id="${id}">Baixar respostas do NPS</button>`:''}
      </div></div>`;
  }).join(''):'<p>Nenhuma lista neste filtro.</p>';
}
async function save(){
  const button=$('#scheduleButton'),status=$('#formStatus');status.textContent='';
  const [implementationId,indexText]=$('#lessonSelect').value.split(':');
  const row=implementations.find(item=>item.id===implementationId),index=Number(indexText);
  if(!row||!Number.isInteger(index)||!row.lessons?.[index]){status.textContent='Selecione uma aula.';return}
  const opens=new Date($('#opensAt').value),closes=new Date($('#closesAt').value),xp=Number($('#xpReward').value);
  if(!Number.isFinite(opens.getTime())||!Number.isFinite(closes.getTime())||closes<=opens){status.textContent='O fechamento precisa ser posterior à abertura.';return}
  if(!Number.isInteger(xp)||xp<0||xp>2000){status.textContent='Informe uma pontuação entre 0 e 2000.';return}
  button.disabled=true;
  try{
    const current=lists.find(item=>item.id===editingId)||lists.find(item=>item.implementation_id===implementationId&&item.lesson_index===index);
    const payload={implementation_id:implementationId,lesson_index:index,lesson_title:row.lessons[index].title,opens_at:opens.toISOString(),closes_at:closes.toISOString(),xp_reward:xp};
    const nps=$('#npsEnabled');if(nps)payload.nps_enabled=nps.checked;
    if(current)await api.table('uaulingo_attendance_lists',`?id=eq.${current.id}`,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(payload)});
    else{payload.created_by=user.id;await api.table('uaulingo_attendance_lists','',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(payload)})}
    editingId=null;button.textContent='Programar lista';$('#lessonSelect').disabled=false;
    await loadLists();status.style.color='#087744';status.textContent='✓ Lista salva.';
  }catch(error){status.style.color='#8b2551';status.textContent=error.message||'Não foi possível salvar a lista.'}
  finally{button.disabled=false}
}
function editList(row){
  editingId=row.id;
  $('#lessonSelect').value=row.implementation_id+':'+row.lesson_index;
  $('#lessonSelect').disabled=true;
  $('#opensAt').value=toInput(row.opens_at);
  $('#closesAt').value=toInput(row.closes_at);
  $('#xpReward').value=row.xp_reward;
  const nps=$('#npsEnabled');if(nps)nps.checked=!!row.nps_enabled;
  $('#scheduleButton').textContent='Salvar alterações';
  $('#formStatus').textContent='Ajuste os horários, o XP ou a pesquisa e salve.';
  $('#scheduleForm').scrollIntoView({behavior:'smooth',block:'start'});
}
function csvCell(value){
  const raw=String(value??'');
  const safe=/^[=+\-@]/.test(raw)?"'"+raw:raw;
  return '"'+safe.replaceAll('"','""')+'"';
}
async function downloadList(row){
  const records=await api.table('uaulingo_attendance_records',`?select=student_id,attended_at&list_id=eq.${row.id}&order=attended_at.asc`);
  const ids=records.map(item=>item.student_id);
  const [students,ledger]=records.length?await Promise.all([
    api.table('uaulingo_students',`?select=id,full_name,purchase_email&id=in.(${ids.join(',')})`),
    api.table('uaulingo_xp_ledger',`?select=student_id,xp,reason&source=eq.bonus&student_id=in.(${ids.join(',')})`)
  ]):[[],[]];
  const names=new Map(students.map(item=>[item.id,item]));
  const awarded=new Map(ledger.filter(item=>item.reason?.startsWith(`Presença na aula [${row.id}]`)).map(item=>[item.student_id,item.xp]));
  const lines=[['Nome','E-mail','Aula','Data e hora da presença','XP'].map(csvCell).join(',')];
  records.forEach(item=>{const student=names.get(item.student_id)||{};lines.push([student.full_name||'',student.purchase_email||'',row.lesson_title,localDate(item.attended_at),awarded.get(item.student_id)??0].map(csvCell).join(','))});
  const url=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download=`presenca-${row.lesson_title.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-')}.csv`;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function downloadSurvey(row){
  const answers=[];
  const pageSize=500;
  for(let offset=0;;offset+=pageSize){
    const page=await api.table('attendance_feedback',`?select=rating,applicability,difficulty,improvement,automation,profession,created_at&list_id=eq.${row.id}&order=created_at.asc&limit=${pageSize}&offset=${offset}`);
    answers.push(...page);
    if(page.length<pageSize)break;
  }
  const lines=[['Nota','Aplicabilidade','Dificuldade','O que melhorar','Pedido de melhoria/automação','Profissão/área','Respondido em'].map(csvCell).join(',')];
  answers.forEach(item=>lines.push([item.rating,item.applicability,item.difficulty,item.improvement,item.automation,item.profession,localDate(item.created_at)].map(csvCell).join(',')));
  const url=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download='nps-'+row.id+'.csv';anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function effectiveMode(row){
  return row.manual_state==='open'&&row.manual_open_until&&Date.now()>=Date.parse(row.manual_open_until)
    ? 'auto':row.manual_state;
}
function isScheduledOpen(row){
  const now=Date.now();
  return now>=Date.parse(row.opens_at)&&now<Date.parse(row.closes_at);
}
async function setListMode(row,mode){
  await api.table('uaulingo_attendance_lists',`?id=eq.${row.id}`,{
    method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({manual_state:mode})
  });
  await loadLists();
  const status=$('#formStatus');status.style.color='#087744';
  status.textContent=mode==='auto'?'A lista voltou ao horário programado.':mode==='open'?'Lista aberta temporariamente por até 90 minutos. O horário programado foi preservado.':'Lista fechada manualmente.';
}
async function actOnList(event){
  const button=event.target.closest('[data-list-action]');if(!button)return;
  const row=lists.find(item=>item.id===button.dataset.id);if(!row)return;
  const action=button.dataset.listAction;
  if(action==='edit'){editList(row);return}
  button.disabled=true;
  try{
    if(action==='copy'){await navigator.clipboard.writeText(link(row.id));button.textContent='Copiado!'}
    if(action==='download')await downloadList(row);
    if(action==='survey')await downloadSurvey(row);
    if(action==='open')await setListMode(row,'open');
    if(action==='close')await setListMode(row,isScheduledOpen(row)?'closed':'auto');
    if(action==='auto')await setListMode(row,'auto');
  }catch(error){$('#formStatus').style.color='#8b2551';$('#formStatus').textContent=error.message||'Não foi possível concluir esta ação.'}
  finally{button.disabled=false}
}
$('#scheduleForm').addEventListener('submit',event=>{event.preventDefault();save()});
$('#openNow').addEventListener('click',async event=>{
  const [id,index]=$('#lessonSelect').value.split(':');
  const current=lists.find(item=>item.id===editingId||item.implementation_id===id&&item.lesson_index===Number(index));
  if(!current){
    $('#opensAt').value=toInput(new Date(Date.now()-60000));
    $('#closesAt').value=toInput(new Date(Date.now()+90*60000));
    await save();return;
  }
  const button=event.currentTarget;button.disabled=true;
  try{await setListMode(current,'open')}
  catch(error){const status=$('#formStatus');status.style.color='#8b2551';status.textContent=error.message||'Não foi possível abrir a lista.'}
  finally{button.disabled=false}
});
$('#lessonSelect').addEventListener('change',()=>{
  const [id,index]=$('#lessonSelect').value.split(':');
  const saved=lists.find(item=>item.implementation_id===id&&item.lesson_index===Number(index));
  const lesson=implementations.find(item=>item.id===id)?.lessons?.[Number(index)];
  const at=lesson?.scheduled_at;
  $('#opensAt').value=saved?toInput(saved.opens_at):at?toInput(at):'';
  $('#closesAt').value=saved?toInput(saved.closes_at):at?toInput(new Date(Date.parse(at)+90*60000)):'';
  fillAttendanceXp(id,index);
});
$('#attendanceFilter')?.addEventListener('change',renderLists);
$('#attendanceList').addEventListener('click',actOnList);
$('#logoutButton').addEventListener('click',async()=>{await api.signOut();location.replace('uaulingo-admin-alunos.html')});
(async()=>{try{const session=await api.session();if(!session?.user){location.replace('uaulingo-admin-alunos.html');return}user=session.user;const staff=await api.table('uaulingo_staff',`?select=user_id&user_id=eq.${user.id}&limit=1`);if(!staff?.length){location.replace('uaulingo-admin-alunos.html');return}$('#page').hidden=false;await load()}catch(error){$('#page').hidden=false;$('#formStatus').textContent=error.message||'Não foi possível carregar a lista de presença.'}})();
})();
