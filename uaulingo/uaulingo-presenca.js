(()=>{
  'use strict';
  const api=window.UauSupabase;
  const $=selector=>document.querySelector(selector);
  const params=new URLSearchParams(location.search);
  const onboarding=params.get('onboarding')==='1';
  let listId=params.get('lista');

  function showError(message){
    $('#listStatus').hidden=false;
    $('#listStatus').textContent=message;
    $('#listStatus').className='notice error';
  }
  function showSurvey(card,survey){
    const template=$('#attendanceSurvey');
    if(!template)return false;
    const section=template.content.firstElementChild.cloneNode(true);
    const form=section.querySelector('form');
    const number=Number(survey.implementation_number);
    if(number>0)form.querySelector('#surveyRatingLabel').textContent='Em uma escala de 1 a 10, como você avalia a Implementação '+number+'?';
    const ratingOptions=form.querySelector('#surveyRating');
    for(let rating=1;rating<=10;rating++){
      const label=document.createElement('label');
      const input=document.createElement('input');
      input.type='radio';input.name='rating';input.value=String(rating);input.required=true;
      label.append(input,String(rating));ratingOptions.append(label);
    }
    const profession=form.elements.profession;
    form.querySelector('#surveyProfession').hidden=!survey.ask_profession;
    profession.disabled=!survey.ask_profession;
    profession.required=!!survey.ask_profession;
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const button=form.querySelector('button[type=submit]'),error=form.querySelector('#surveyError');
      if(button.disabled)return;
      button.disabled=true;error.hidden=true;
      const answers=Object.fromEntries(new FormData(form));
      try{
        const result=await api.rpc('attendance_survey',{p_list_id:listId,p_answers:answers});
        if(!result?.answered)throw Error('A pesquisa está indisponível.');
        const thanks=document.createElement('p');
        thanks.setAttribute('role','status');thanks.textContent='Avaliação enviada. Obrigado!';
        section.replaceWith(thanks);
      }catch(cause){
        error.textContent=cause.message||'Não foi possível enviar a avaliação.';
        error.hidden=false;button.disabled=false;
      }
    });
    card.append(section);
    return true;
  }

  function showSuccess(survey){
    const mapUrl='uaulingo.html?view=map&retomar=1';
    const card=$('.card');
    card.innerHTML='<h1 class="attendance-confirmed" role="status">Presença confirmada</h1>';
    const showFeedback=survey?.available&&!survey.answered&&showSurvey(card,survey);
    const back=document.createElement('a');
    back.className=showFeedback?'muted-link':'btn';
    back.href=mapUrl;back.textContent='Voltar para o Uaulingo';
    card.append(back);
    if(!showFeedback)setTimeout(()=>location.assign(mapUrl),7000);
  }
  async function register(){
    if(onboarding&&!listId)listId=await api.rpc('uaulingo_onboarding_attendance_list');
    if(!listId)throw new Error('A lista de presença será liberada durante a aula.');
    await api.rpc('uaulingo_register_attendance',{p_list_id:listId});
    const survey=$('#attendanceSurvey')
      ? await api.rpc('attendance_survey',{p_list_id:listId}).catch(()=>null)
      : null;
    showSuccess(survey);
  }
  const passwordField=$('#password');
  const passwordToggle=$('#passwordToggle');
  function setPasswordVisible(visible){
    passwordField.type=visible?'text':'password';
    if(!passwordToggle)return;
    const label=visible?'Ocultar senha':'Mostrar senha';
    passwordToggle.setAttribute('aria-label',label);
    passwordToggle.setAttribute('aria-pressed',String(visible));
    passwordToggle.title=label;
  }
  passwordToggle?.addEventListener('click',()=>setPasswordVisible(passwordField.type==='password'));

  $('#loginForm').addEventListener('submit',async event=>{
    event.preventDefault();
    const button=event.submitter;
    button.disabled=true;
    button.textContent='Confirmando…';
    setPasswordVisible(false);
    $('#message').textContent='';
    try{
      await api.signIn($('#email').value.trim(),passwordField.value);
      passwordField.value='';
      await register();
    }catch(error){
      showError(error.message||'Não foi possível confirmar sua presença.');
      button.disabled=false;
      button.textContent='Receber XP';
    }
  });
  if(!onboarding&&!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(listId||'')){
    showError('Use o link da lista de presença enviado pela equipe.');
  }else{
    $('#listStatus').hidden=true;
    $('#loginForm').hidden=false;
  }
})();
