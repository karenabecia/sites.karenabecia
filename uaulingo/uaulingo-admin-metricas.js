(()=>{
  'use strict';
  const api=window.UauSupabase, $=selector=>document.querySelector(selector);
  const integers=new Intl.NumberFormat('pt-BR');
  const decimals=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1,minimumFractionDigits:1});
  const percentages=new Intl.NumberFormat('pt-BR',{style:'percent',maximumFractionDigits:1});
  const dates=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});
  const status=$('#metricsStatus');
  let rows=[];
  const sum=(items,key)=>items.reduce((total,item)=>total+Number(item[key]||0),0);
  const average=(ratings,count)=>count?decimals.format(ratings/count):'—';
  const byImplementation=(row)=>!$('#implementationFilter').value||String(row.implementation_number)===$('#implementationFilter').value;
  const addOptions=(select,options)=>{
    const previous=select.value;
    select.replaceChildren(new Option('Todas',''),...options.map(([id,label])=>new Option(label,id)));
    if(options.some(([id])=>String(id)===previous))select.value=previous;
  };
  function setLessons(){
    addOptions($('#lessonFilter'),rows.filter(byImplementation).map(row=>[row.list_id,`${row.implementation_title} · Aula ${row.lesson_index+1}`]));
  }
  function chart(id,items,labels,key,responses){
    const container=document.createDocumentFragment();
    labels.forEach((label,index)=>{
      const count=items.reduce((total,item)=>total+Number(item[key]?.[index]||0),0);
      const ratio=count/responses;
      const line=document.createElement('div'),caption=document.createElement('span');
      const track=document.createElement('span'),bar=document.createElement('span');
      const value=document.createElement('span'),percent=document.createElement('span');
      line.className=count?'metric-bar':'metric-bar is-zero';
      caption.className='metric-caption';caption.textContent=label;
      track.className='metric-track';track.setAttribute('aria-hidden','true');
      bar.className='metric-fill';bar.style.width=Math.min(1,ratio)*100+'%';track.append(bar);
      value.className='metric-count';value.textContent=integers.format(count);
      percent.className='metric-percent';percent.textContent=percentages.format(ratio);
      line.append(caption,track,value,percent);container.append(line);
    });
    $(id).replaceChildren(container);
  }
  function listState(row){
    if(row.manual_state==='closed')return 'Fechada manualmente';
    if(row.manual_state==='open')return 'Aberta manualmente';
    if(Date.now()<Date.parse(row.opens_at))return 'Programada';
    return Date.now()<Date.parse(row.closes_at)?'Aberta':'Encerrada';
  }
  function table(items){
    const body=document.createDocumentFragment();
    items.forEach(row=>{
      const tr=document.createElement('tr'),th=document.createElement('th'),meta=document.createElement('small');
      th.scope='row';th.textContent=`${row.implementation_title} · Aula ${row.lesson_index+1}`;
      meta.textContent=`${row.lesson_title} · ${dates.format(new Date(row.opens_at))}`;
      th.append(meta);tr.append(th);
      [listState(row),integers.format(row.present_count),integers.format(row.response_count),average(row.rating_sum,row.response_count)].forEach(value=>{
        const td=document.createElement('td');td.textContent=value;tr.append(td);
      });
      body.append(tr);
    });
    $('#lessonRows').replaceChildren(body);
  }
  function render(){
    const lesson=$('#lessonFilter').value;
    const items=rows.filter(row=>byImplementation(row)&&(!lesson||row.list_id===lesson));
    $('#metricsResults').hidden=!items.length;
    if(!items.length){status.textContent='Nenhuma lista de presença neste filtro.';return;}
    status.textContent='';
    const responses=sum(items,'response_count'),present=sum(items,'present_count');
    const eligible=items.filter(row=>row.nps_enabled||Number(row.response_count)>0);
    const eligiblePresent=sum(eligible,'present_count');
    $('#presentCount').textContent=integers.format(present);
    $('#responseCount').textContent=integers.format(responses);
    $('#meanRating').textContent=average(sum(items,'rating_sum'),responses);
    $('#responseRate').textContent=eligiblePresent
      ? decimals.format(100*responses/eligiblePresent)+'% das presenças em listas com pesquisa.'
      : 'Sem presenças em listas com pesquisa.';
    $('#surveyResults').hidden=!responses;
    $('#surveyEmpty').hidden=!!responses;
    if(responses){
      const chartBase=$('#chartResponseBase');
      if(chartBase)chartBase.textContent='Percentuais calculados sobre '+integers.format(responses)+(responses===1?' resposta.':' respostas.');
      chart('#ratingChart',items,Array.from({length:10},(_,i)=>String(i+1)),'rating_counts',responses);
      chart('#applicabilityChart',items,['Não','Em partes','Sim'],'applicability_counts',responses);
      chart('#difficultyChart',items,['Fácil','Médio','Difícil'],'difficulty_counts',responses);
    }else{
      $('#surveyEmpty').textContent=eligible.length?'Nenhuma resposta recebida até agora.':'A pesquisa está desativada nas listas selecionadas.';
    }
    table(items);
  }
  async function load(){
    const button=$('#refreshMetrics');
    button.disabled=true;status.textContent='Carregando métricas…';
    try {
      rows=await api.rpc('attendance_metrics');
      addOptions($('#implementationFilter'),[...new Map(rows.map(row=>[row.implementation_number,row.implementation_title]))].sort(([a],[b])=>a-b));
      setLessons();render();
    } catch(error) {
      if(error?.status===401){location.replace('uaulingo-admin-alunos.html');return}
      status.textContent='Não foi possível atualizar as métricas. Tente novamente.';
    } finally {button.disabled=false}
  }
  $('#implementationFilter').addEventListener('change',()=>{setLessons();render()});
  $('#lessonFilter').addEventListener('change',render);
  $('#refreshMetrics').addEventListener('click',load);
  $('#logoutButton').addEventListener('click',()=>api.signOut().finally(()=>location.replace('uaulingo-admin-alunos.html')));
  (async()=>{
    const session=await api.session();
    if(!session?.user){location.replace('uaulingo-admin-alunos.html');return}
    const role=await api.table('uaulingo_staff',`?select=user_id&user_id=eq.${encodeURIComponent(session.user.id)}&limit=1`);
    if(!role.length){location.replace('uaulingo-admin-alunos.html');return}
    $('#page').hidden=false;await load();
  })().catch(()=>{
    $('#page').hidden=false;
    status.textContent='Não foi possível verificar seu acesso. Recarregue a página.';
  });
})();