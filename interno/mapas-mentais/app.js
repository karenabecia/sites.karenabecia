const cfg = window.MAPAS_CONFIG;
const app = document.getElementById('app');
const saved = JSON.parse(localStorage.getItem('mapas_session') || 'null');
const state = { session: saved, user: null, member: null, maps: [], map: null, selected: null, view: 'map', zoom: 1, panX: 0, panY: 0, search: '', sort: 'updated_desc', page: 1, mine: false, saving: false, dirty: false, conflict: false, readonly: false };
let saveTimer, syncTimer, syncBusy=false, toastTimer, pointer, cardDrag, ignoreCardClick=false;

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function toast(message) { const el = document.getElementById('toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3200); }
function brand() { return `<div class="brand"><span class="brand-mark">✳</span><span>Mapas da equipe</span>${cfg.demo?'<span class="demo-badge">DEMO LOCAL</span>':''}</div>`; }
function route() { const [kind, id] = location.hash.slice(2).split('/'); return {kind, id}; }
function hash(kind, id = '') { location.hash = `#/${kind}${id ? '/' + id : ''}`; }
function date(value) { return value ? new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value)) : '—'; }
function authHeaders(token = state.session?.access_token) { const h = {apikey:cfg.publishableKey}; if (token) h.Authorization = `Bearer ${token}`; return h; }
function saveSession(session) { state.session = session; if (session) localStorage.setItem('mapas_session', JSON.stringify(session)); else localStorage.removeItem('mapas_session'); }

async function request(path, {method='GET', body, auth=true, schema=false, returnRows=false, token} = {}) {
  const headers = {...authHeaders(token || (auth ? state.session?.access_token : null))};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (schema) headers[method === 'GET' ? 'Accept-Profile' : 'Content-Profile'] = cfg.schema;
  if (returnRows) headers.Prefer = 'return=representation';
  const response = await fetch(cfg.supabaseUrl + path, {method, headers, body: body === undefined ? undefined : JSON.stringify(body)});
  if (response.status === 401 && auth && !token && state.session?.refresh_token && !path.includes('/auth/v1/token')) {
    await refreshSession();
    return request(path, {method,body,auth,schema,returnRows});
  }
  if (!response.ok) {
    let detail; try { detail = await response.json(); } catch { detail = {}; }
    throw new Error(detail.msg || detail.message || detail.error_description || detail.error || `Erro ${response.status}`);
  }
  if (response.status === 204) return null;
  return response.json();
}
async function refreshSession() {
  const result = await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:state.session.refresh_token},auth:false});
  saveSession(result); return result;
}
async function login(email,password) {
  const result = await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password},auth:false});
  saveSession(result); await loadIdentity();
}
async function loadIdentity() {
  if (!state.session) return false;
  try {
    const user = await request('/auth/v1/user');
    state.user = user;
    const rows = await request(`/rest/v1/members?select=user_id,display_name,active&user_id=eq.${user.id}`,{schema:true});
    state.member = rows.find(row => row.active) || null;
    return Boolean(state.member);
  } catch (error) {
    saveSession(null); state.user = null; state.member = null; return false;
  }
}
async function logout() {
  stopMapSync();
  try { await request('/auth/v1/logout',{method:'POST'}); } catch { /* local logout still applies */ }
  saveSession(null); state.user = null; state.member = null; hash('login'); renderLogin();
}
async function resetPassword(email) {
  const redirect_to = `${location.origin}${location.pathname}`;
  await request(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirect_to)}`,{method:'POST',body:{email},auth:false});
}

function renderLogin(message = '') {
  app.innerHTML = `<div class="login-wrap"><div class="login-card card">${brand()}<h1>Entre na sua conta</h1><p class="muted">Acesse e edite os mapas da equipe.</p><form id="login-form"><div class="field"><label for="email">E-mail</label><input id="email" type="email" autocomplete="username" required></div><div class="field"><label for="password">Senha</label><input id="password" type="password" autocomplete="current-password" required></div><p id="login-error" class="error">${esc(message)}</p><button class="btn primary" type="submit">Entrar</button></form><div class="login-links"><button id="forgot" class="link-btn">Esqueci minha senha</button></div></div></div>`;
  document.querySelector('.login-wrap').insertAdjacentHTML('beforeend',footerMarkup());
  document.getElementById('login-form').onsubmit = async event => {
    event.preventDefault(); const button = event.target.querySelector('button'); button.disabled = true;
    try { await login(document.getElementById('email').value.trim(), document.getElementById('password').value); if (!state.member) { await logout(); renderLogin('Esta conta ainda não tem acesso aos mapas. Fale com a administração.'); return; } const target=route(); if(target.kind==='map'&&target.id) await openMap(target.id); else {hash('home');await loadMaps();renderHome();} }
    catch (error) { document.getElementById('login-error').textContent = error.message; }
    finally { button.disabled = false; }
  };
  document.getElementById('forgot').onclick = () => renderForgot();
}
function renderForgot() {
  app.innerHTML = `<div class="login-wrap"><div class="login-card card">${brand()}<h1>Recuperar senha</h1><p class="muted">Enviaremos um link para o seu e-mail.</p><form id="forgot-form"><div class="field"><label for="email">E-mail</label><input id="email" type="email" required></div><p id="login-error" class="error"></p><button class="btn primary">Enviar link</button></form><div class="login-links"><button id="back" class="link-btn">Voltar ao login</button></div></div></div>`;
  document.querySelector('.login-wrap').insertAdjacentHTML('beforeend',footerMarkup());
  document.getElementById('forgot-form').onsubmit = async event => { event.preventDefault(); try { await resetPassword(document.getElementById('email').value.trim()); toast('Se a conta existir, você receberá um e-mail.'); renderLogin(); } catch(error) { document.getElementById('login-error').textContent = error.message; } };
  document.getElementById('back').onclick = () => renderLogin();
}
function renderReset() {
  const params = new URLSearchParams(location.hash.includes('access_token=') ? location.hash.slice(location.hash.indexOf('access_token=')) : '');
  const accessToken = params.get('access_token');
  if (!accessToken) { renderLogin('Abra o link de recuperação recebido por e-mail.'); return; }
  app.innerHTML = `<div class="login-wrap"><div class="login-card card">${brand()}<h1>Nova senha</h1><form id="reset-form"><div class="field"><label for="password">Nova senha</label><input id="password" type="password" minlength="8" autocomplete="new-password" required></div><p id="reset-error" class="error"></p><button class="btn primary">Salvar senha</button></form></div></div>`;
  document.querySelector('.login-wrap').insertAdjacentHTML('beforeend',footerMarkup());
  document.getElementById('reset-form').onsubmit = async event => { event.preventDefault(); try { await request('/auth/v1/user',{method:'PUT',body:{password:document.getElementById('password').value},token:accessToken}); location.hash = '#/login'; renderLogin(); toast('Senha atualizada. Entre na sua conta.'); } catch(error) { document.getElementById('reset-error').textContent = error.message; } };
}

async function loadMaps() { state.maps = await request('/rest/v1/maps?select=id,title,creator_email,created_by,public_token,updated_at&order=updated_at.desc',{schema:true}); }
function visibleMaps() {
  const q = state.search.toLocaleLowerCase('pt-BR');
  let rows = state.maps.filter(m => (!state.mine || m.created_by === state.user?.id) && (!q || m.title.toLocaleLowerCase('pt-BR').includes(q) || m.creator_email.toLocaleLowerCase('pt-BR').includes(q)));
  rows.sort((a,b) => state.sort === 'name_asc' ? a.title.localeCompare(b.title,'pt-BR') : state.sort === 'name_desc' ? b.title.localeCompare(a.title,'pt-BR') : state.sort === 'creator_asc' ? a.creator_email.localeCompare(b.creator_email,'pt-BR')||a.title.localeCompare(b.title,'pt-BR') : state.sort === 'creator_desc' ? b.creator_email.localeCompare(a.creator_email,'pt-BR')||a.title.localeCompare(b.title,'pt-BR') : state.sort === 'updated_asc' ? new Date(a.updated_at)-new Date(b.updated_at) : new Date(b.updated_at)-new Date(a.updated_at));
  return rows;
}
function mapRowsMarkup(rows) {
  let previousCreator=null;
  return rows.map(m => {
    const group=state.sort.startsWith('creator_')&&m.creator_email!==previousCreator?`<tr class="creator-group"><td colspan="4">${esc(m.creator_email)}</td></tr>`:'';
    previousCreator=m.creator_email;
    return `${group}<tr class="map-row" data-map-id="${m.id}" title="Clique duas vezes para abrir"><td><a class="map-name" href="#/map/${m.id}">${esc(m.title)}</a></td><td><span class="avatar">${esc(m.creator_email.slice(0,1).toUpperCase())}</span>${esc(m.creator_email)}</td><td>${m.public_token ? `<button class="btn small copy-public" data-token="${m.public_token}">Copiar link</button>` : '<span class="muted tiny">Desativado</span>'}</td><td class="muted">${date(m.updated_at)}</td></tr>`;
  }).join('');
}
function updateMapTable() {
  const rows=visibleMaps();
  const pages=Math.max(1,Math.ceil(rows.length/20));state.page=Math.max(1,Math.min(state.page,pages));
  document.getElementById('maps-body').innerHTML=mapRowsMarkup(rows.slice((state.page-1)*20,state.page*20));
  document.getElementById('empty-maps').hidden=rows.length>0;
  const pager=document.getElementById('maps-pagination');pager.hidden=pages<=1;
  document.getElementById('page-info').textContent=`Página ${state.page} de ${pages} · ${rows.length} mapas`;
  document.getElementById('page-prev').disabled=state.page===1;
  document.getElementById('page-next').disabled=state.page===pages;
  for(const [field,id] of [['name','sort-name'],['creator','sort-creator'],['updated','sort-updated']]) {
    const active=state.sort.startsWith(field+'_');
    const direction=state.sort.endsWith('_asc')?'ascending':'descending';
    const button=document.getElementById(id);
    button.querySelector('.sort-arrow').textContent=active?(direction==='ascending'?'↑':'↓'):'↕';
    button.closest('th').setAttribute('aria-sort',active?direction:'none');
  }
}
function renderHome() {
  app.innerHTML = `<div class="page"><header class="topbar">${brand()}<button id="logout" class="btn small">Sair</button></header><div class="heading-row"><div><h1>Mapas mentais</h1><p class="muted">Organize ideias e trabalhe junto com a equipe.</p></div><button id="new-map" class="btn primary">＋ Novo mapa</button></div><div class="filters card"><input id="search" class="input search" type="search" placeholder="Buscar mapa ou criador" value="${esc(state.search)}" aria-label="Buscar mapas"><label class="check"><input id="mine" type="checkbox" ${state.mine?'checked':''}> Apenas meus mapas</label></div><div class="card table-wrap"><table class="maps-table"><thead><tr><th aria-sort="none"><button id="sort-name" class="sort-button" type="button">Nome do mapa <span class="sort-arrow" aria-hidden="true">↕</span></button></th><th>Quem criou</th><th>Link público</th><th aria-sort="none"><button id="sort-updated" class="sort-button" type="button">Última edição <span class="sort-arrow" aria-hidden="true">↕</span></button></th></tr></thead><tbody id="maps-body"></tbody></table><div id="empty-maps" class="empty" hidden>Nenhum mapa encontrado.</div></div></div>`;
  document.querySelector('.page').insertAdjacentHTML('beforeend',footerMarkup());
  const creatorHeader=document.querySelectorAll('.maps-table thead th')[1];creatorHeader.setAttribute('aria-sort','none');creatorHeader.innerHTML='<button id="sort-creator" class="sort-button" type="button">Quem criou <span class="sort-arrow" aria-hidden="true">↕</span></button>';
  const pager=document.createElement('div');pager.id='maps-pagination';pager.className='pagination';pager.innerHTML='<button id="page-prev" class="btn small" type="button">← Anterior</button><span id="page-info" class="muted tiny"></span><button id="page-next" class="btn small" type="button">Próxima →</button>';document.querySelector('.table-wrap').after(pager);
  updateMapTable();
  document.getElementById('search').oninput = event => { state.search = event.target.value;state.page=1; updateMapTable(); };
  document.getElementById('mine').onchange = event => { state.mine = event.target.checked;state.page=1; updateMapTable(); };
  document.getElementById('sort-name').onclick = () => { state.sort=state.sort==='name_asc'?'name_desc':'name_asc';state.page=1;updateMapTable(); };
  document.getElementById('sort-creator').onclick = () => { state.sort=state.sort==='creator_asc'?'creator_desc':'creator_asc';state.page=1;updateMapTable(); };
  document.getElementById('sort-updated').onclick = () => { state.sort=state.sort==='updated_desc'?'updated_asc':'updated_desc';state.page=1;updateMapTable(); };
  document.getElementById('page-prev').onclick = () => {state.page--;updateMapTable();};
  document.getElementById('page-next').onclick = () => {state.page++;updateMapTable();};
  document.getElementById('logout').onclick = logout;
  document.getElementById('new-map').onclick = createMap;
  document.getElementById('maps-body').onclick = event => { const button=event.target.closest('.copy-public');if(button){event.stopPropagation();copy(publicUrl(button.dataset.token));} };
  document.getElementById('maps-body').ondblclick = event => {if(event.target.closest('.copy-public'))return;const row=event.target.closest('.map-row');if(row)hash('map',row.dataset.mapId);};
}
function makeRoot(title='Ideia central') { return {id:crypto.randomUUID(),parentId:null,title,color:'#6758d5',bold:true,link:'',assignee:'',side:'right'}; }
function footerMarkup(){return '<footer class="app-footer">Desenvolvido por Escola Karen Abecia</footer>';}
async function createMap() {
  const content = {nodes:[makeRoot()]};
  try { const rows = await request('/rest/v1/maps',{method:'POST',schema:true,returnRows:true,body:{title:'Novo mapa',content}}); hash('map', rows[0].id); }
  catch(error) { toast(error.message); }
}
async function openMap(id, readonly=false) {
  stopMapSync();
  app.innerHTML = '<div class="loading">Carregando mapa…</div>';
  try {
    if (readonly) {
      const token = id;
      const result = await request('/rest/v1/rpc/public_map',{method:'POST',schema:true,auth:false,body:{share_token:token}});
      if (!result) throw new Error('Link público inválido ou desativado.');
      state.map = result;
    } else {
      const rows = await request(`/rest/v1/maps?select=*&id=eq.${encodeURIComponent(id)}`,{schema:true});
      if (!rows.length) throw new Error('Mapa não encontrado.');
      state.map = rows[0];
    }
    state.readonly = readonly; state.selected = null; state.view = 'map'; state.zoom = 1; state.panX = 0; state.panY = 0; state.dirty = false; state.conflict = false;
    let paletteUpdated=false;for(const item of state.map.content?.nodes||[]){if(item.color?.toLowerCase()==='#fbf8cc'){item.color='#fff675';paletteUpdated=true;}}
    renderEditor(); fitMap();if(paletteUpdated&&!readonly)markDirty();startMapSync();
  } catch(error) { app.innerHTML = `<div class="page"><p class="error">${esc(error.message)}</p><a href="#/home">Voltar</a></div>`; }
}
function nodes() { return state.map?.content?.nodes || []; }
function stopMapSync() { clearInterval(syncTimer); syncTimer = null; }
function startMapSync() { stopMapSync(); syncTimer = setInterval(checkMapUpdates, 5000); }
async function checkMapUpdates() {
  if(syncBusy || !state.map || state.conflict || !['map','public'].includes(route().kind)) return;
  const id=state.map.id, readonly=state.readonly;
  syncBusy=true;
  try {
    const latest=readonly
      ? await request('/rest/v1/rpc/public_map',{method:'POST',schema:true,auth:false,body:{share_token:route().id}})
      : (await request(`/rest/v1/maps?select=*&id=eq.${encodeURIComponent(id)}`,{schema:true}))[0];
    if(!latest || state.map?.id!==id || state.readonly!==readonly || !['map','public'].includes(route().kind)) return;
    const changed=readonly ? latest.updated_at!==state.map.updated_at : latest.version>state.map.version;
    if(!changed) return;
    const active=document.activeElement, field={ 'topic-title':'title', 'topic-link':'link', 'topic-assignee':'assignee', 'topic-description':'description' }[active?.id];
    const editing=Boolean(document.querySelector('#inline-topic-editor,#outline-inline-editor')) || (active?.id==='map-title' && active.value!==state.map.title) || (field && active.value!==String(node(state.selected)?.[field]||''));
    if(editing && !state.dirty) return;
    if(state.dirty || state.saving) {
      if(!readonly){state.conflict=true;clearTimeout(saveTimer);const label=document.getElementById('save-state');if(label)label.textContent='Conflito · recarregue';toast('Outro colega atualizou o mapa. Copie suas alterações antes de recarregar.');}
      return;
    }
    const selected=state.selected;
    state.map=latest;
    state.selected=latest.content?.nodes?.some(n=>n.id===selected)?selected:null;
    renderEditor();
    if(state.view==='map') fitMap();
    toast('Mapa atualizado pela equipe.');
  } catch(error) { /* Uma falha temporária de rede não interrompe a edição. */ }
  finally { syncBusy=false; }
}
function node(id) { return nodes().find(n => n.id === id); }
function childNodes(id) { return nodes().filter(n => n.parentId === id); }
function select(id) { const active=document.activeElement;if(active&&['INPUT','TEXTAREA'].includes(active.tagName))active.blur();if(state.selected===id)return;state.selected = id; renderEditor(); }
const branchPalette=['#fff675','#fde4cf','#ffcfd2','#f1c0e8','#cfbaf0','#a3c4f3','#90dbf4','#8eecf5','#98f5e1','#b9fbc0'];
function nextBranchColor(){const content=state.map.content;const index=content.nextBranchColorIndex??childNodes(nodes()[0]?.id).length;content.nextBranchColorIndex=index+1;return branchPalette[index%branchPalette.length];}
function textColorFor(fill){const hex=String(fill||'#ffffff').replace('#','');if(!/^[0-9a-f]{6}$/i.test(hex))return '#25304a';const rgb=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722>.28?'#25304a':'#ffffff';}
function branchColor(n) { if(n.color && n.color!=='#ffffff') return n.color;const parent=node(n.parentId);return parent?branchColor(parent):'#6758d5'; }
function visibleChildren(n) { return n.collapsed ? [] : childNodes(n.id); }
function wrapLines(text,limit=21) {
  const lines=[];
  for(const paragraph of String(text||'').split('\n')) {
    let line='';
    for(const word of paragraph.split(/\s+/).filter(Boolean)) {
      if(line && `${line} ${word}`.length<=limit) {line+=` ${word}`;continue;}
      if(line){lines.push(line);line='';}
      let rest=word;
      while(rest.length>limit){lines.push(rest.slice(0,limit));rest=rest.slice(limit);}
      line=rest;
    }
    lines.push(line);
  }
  return lines.length?lines:[''];
}
function nodeWidth(n){return n.parentId?170:238;}
function nodeHeight(n){const base=Math.max(54,wrapLines(n.title,n.parentId?21:29).length*20+24);return n.parentId?base:Math.round(base*1.4);}
function markDirty() { if (state.readonly) return; state.dirty = true; document.getElementById('save-state').textContent = state.conflict ? 'Conflito · recarregue' : 'Alterações pendentes'; clearTimeout(saveTimer); if(!state.conflict) saveTimer = setTimeout(saveMap, 900); }
async function saveMap() {
  if (!state.dirty || state.saving || state.readonly || state.conflict) return;
  if(state.view==='outline'&&['outline-inline-editor','topic-title','topic-description'].includes(document.activeElement?.id)){clearTimeout(saveTimer);saveTimer=setTimeout(saveMap,900);return;}
  state.saving = true; const label = document.getElementById('save-state'); if(label) label.textContent='Salvando…';
  const snapshot = JSON.stringify(state.map.content), title = state.map.title, oldVersion = state.map.version;
  try {
    const rows = await request(`/rest/v1/maps?id=eq.${state.map.id}&version=eq.${oldVersion}`,{method:'PATCH',schema:true,returnRows:true,body:{title,content:JSON.parse(snapshot),version:oldVersion+1}});
    if (!rows.length) { state.conflict = true; throw new Error('Outro colega atualizou este mapa. Copie suas alterações antes de recarregar.'); }
    state.map.version = rows[0].version; state.map.updated_at = rows[0].updated_at;
    state.dirty = JSON.stringify(state.map.content) !== snapshot || state.map.title !== title;
    if(label) label.textContent = state.dirty ? 'Alterações pendentes' : 'Salvo';
  } catch(error) { if(label) label.textContent=state.conflict?'Conflito · recarregue':'Erro ao salvar'; toast(error.message); }
  finally { state.saving = false; if (state.dirty && !state.conflict) { clearTimeout(saveTimer); saveTimer=setTimeout(saveMap,1500); } }
}
function addChild() {
  if (state.readonly) return;
  const parent = node(state.selected) || nodes()[0]; if (!parent) return;
  const siblings = childNodes(parent.id);
  const next = {id:crypto.randomUUID(),parentId:parent.id,title:'Novo tópico',color:parent.parentId?'#ffffff':nextBranchColor(),bold:false,link:'',assignee:'',description:'',collapsed:false,side:parent.parentId ? parent.side : (siblings.length % 2 ? 'left' : 'right')};
  nodes().push(next); state.selected=next.id; renderEditor(); fitMap(); markDirty(); document.getElementById('topic-title')?.focus(); document.getElementById('topic-title')?.select();
}
function addSibling() { const current=node(state.selected); if (!current?.parentId) return addChild(); state.selected=current.parentId; addChild(); }
function deleteNode() {
  const current=node(state.selected); if (!current?.parentId || state.readonly) return;
  const remove = new Set([current.id]); let changed=true; while(changed){ changed=false; nodes().forEach(n => {if(n.parentId && remove.has(n.parentId) && !remove.has(n.id)){remove.add(n.id);changed=true;}}); }
  state.map.content.nodes=nodes().filter(n => !remove.has(n.id)); state.selected=current.parentId; renderEditor(); markDirty();
}
function subtreeIds(id){const ids=new Set([id]);for(const child of childNodes(id))for(const descendant of subtreeIds(child.id))ids.add(descendant);return ids;}
function moveNode(sourceId,targetId,clientX) {
  const source=node(sourceId),target=node(targetId);
  if(!source?.parentId||!target||sourceId===targetId)return false;
  const movingIds=subtreeIds(sourceId);
  if(movingIds.has(targetId))return false;
  const targetRect=document.querySelector(`.node[data-id="${targetId}"] > rect`)?.getBoundingClientRect();
  const rootSide=target.parentId?null:(clientX<(targetRect?targetRect.left+targetRect.width/2:window.innerWidth/2)?'left':'right');
  const nextSide=rootSide||target.side||'right';
  if(source.parentId===targetId&&source.side===nextSide)return false;
  const moving=nodes().filter(n=>movingIds.has(n.id));
  source.parentId=targetId;
  for(const n of moving)n.side=nextSide;
  if(!target.parentId){target[`collapsed${nextSide[0].toUpperCase()+nextSide.slice(1)}`]=false;if(source.color==='#ffffff')source.color=nextBranchColor();}
  else target.collapsed=false;
  state.map.content.nodes=[...nodes().filter(n=>!movingIds.has(n.id)),...moving];
  state.selected=sourceId;renderEditor();fitMap();markDirty();
  return true;
}
function dropTargetAt(x,y,sourceId){
  const card=document.elementFromPoint(x,y)?.closest('.node');
  if(!card||card.dataset.id===sourceId||subtreeIds(sourceId).has(card.dataset.id))return null;
  return card;
}
function drawDragPreview(target,placement,ghost){
  const svg=document.getElementById('map-svg');if(!svg)return;
  let preview=svg.querySelector('.drag-preview');
  if(!target){preview?.remove();return;}
  if(!preview){preview=document.createElementNS('http://www.w3.org/2000/svg','path');preview.classList.add('drag-preview');svg.insertBefore(preview,svg.querySelector('.node'));}
  const targetNode=node(target.dataset.id),position=layout().get(targetNode.id),ghostBox=ghost.getBoundingClientRect(),inverse=svg.getScreenCTM()?.inverse();
  if(!position||!inverse){preview.remove();return;}
  const horizontal=placement==='left'||placement==='right',sign=placement==='left'||placement==='top'?-1:1;
  const end=new DOMPoint(horizontal?(placement==='left'?ghostBox.right:ghostBox.left):ghostBox.left+ghostBox.width/2,horizontal?ghostBox.top+ghostBox.height/2:(placement==='top'?ghostBox.bottom:ghostBox.top)).matrixTransform(inverse);
  const startX=position.x+(horizontal?sign*nodeWidth(targetNode)/2:0),startY=position.y+(horizontal?0:sign*nodeHeight(targetNode)/2);
  preview.setAttribute('d',horizontal?`M${startX} ${startY} C${startX+sign*55} ${startY},${end.x-sign*55} ${end.y},${end.x} ${end.y}`:`M${startX} ${startY} C${startX} ${startY+sign*55},${end.x} ${end.y-sign*55},${end.x} ${end.y}`);
  preview.setAttribute('stroke','#24a788');
  preview.dataset.targetId=targetNode.id;
}
function updateCardDrag(x,y,pointerId){
  if(!cardDrag)return;
  if(!cardDrag.dragging&&Math.hypot(x-cardDrag.startX,y-cardDrag.startY)<7)return;
  if(!cardDrag.dragging){const svg=document.getElementById('map-svg');try{svg?.setPointerCapture(pointerId);}catch{}svg?.classList.add('topic-moving');document.querySelector(`.node[data-id="${cardDrag.id}"]`)?.classList.add('drag-source');}
  cardDrag.dragging=true;
  if(!cardDrag.ghost){const ghost=document.createElement('div'),item=node(cardDrag.id);ghost.className='topic-drag-ghost';ghost.textContent=item?.title||'Tópico';ghost.style.backgroundColor=item?.color||'#fff';ghost.style.color=textColorFor(item?.color);document.body.appendChild(ghost);cardDrag.ghost=ghost;}
  document.querySelectorAll('.node.drop-target').forEach(el=>el.classList.remove('drop-target'));
  const target=dropTargetAt(x,y,cardDrag.id);target?.classList.add('drop-target');
  const targetNode=target&&node(target.dataset.id),targetBox=target?.querySelector('rect')?.getBoundingClientRect(),side=targetNode?.parentId?targetNode.side||'right':targetBox&&x<targetBox.left+targetBox.width/2?'left':'right',workspaceBox=document.getElementById('workspace')?.getBoundingClientRect(),ghostWidth=cardDrag.ghost.offsetWidth,ghostHeight=cardDrag.ghost.offsetHeight;
  let placement=side,ghostX=x+16,ghostY=y+16;
  if(targetBox&&workspaceBox){
    const sideX=side==='left'?targetBox.left-ghostWidth-58:targetBox.right+58;
    if(sideX>=workspaceBox.left+12&&sideX+ghostWidth<=workspaceBox.right-12)ghostX=sideX;
    else{placement=targetBox.top-workspaceBox.top>ghostHeight+48?'top':'bottom';ghostX=Math.max(workspaceBox.left+12,Math.min(targetBox.left+targetBox.width/2-ghostWidth/2,workspaceBox.right-ghostWidth-12));ghostY=placement==='top'?targetBox.top-ghostHeight-36:targetBox.bottom+36;}
  }
  cardDrag.ghost.style.transform=`translate3d(${ghostX}px,${ghostY}px,0)`;
  drawDragPreview(target,placement,cardDrag.ghost);
  cardDrag.targetId=target?.dataset.id||null;
  cardDrag.ghost.classList.toggle('invalid',!target);
}
function finishCardDrag(e){
  if(!cardDrag)return;
  const drag=cardDrag;cardDrag=null;
  drag.ghost?.remove();document.querySelector('.drag-preview')?.remove();document.querySelectorAll('.node.drop-target,.node.drag-source').forEach(el=>el.classList.remove('drop-target','drag-source'));
  document.getElementById('map-svg')?.classList.remove('topic-moving');
  try{document.getElementById('map-svg')?.releasePointerCapture(e.pointerId);}catch{}
  if(drag.dragging){ignoreCardClick=true;setTimeout(()=>ignoreCardClick=false,0);if(drag.targetId)moveNode(drag.id,drag.targetId,e.clientX);}
}
function toggleCollapse(id,side) {
  const n=node(id);if(!n)return;
  if(!n.parentId){const key=`collapsed${side[0].toUpperCase()+side.slice(1)}`;n[key]=!n[key];}
  else n.collapsed=!n.collapsed;
  state.selected=id;renderEditor();if(!state.readonly)markDirty();
}
function showNodeInfo(id) {
  const existing=document.getElementById('node-info-popover');
  if(existing?.dataset.id===id){existing.remove();return;}
  existing?.remove();
  const n=node(id),workspace=document.getElementById('workspace'),svg=document.getElementById('map-svg');
  if(!n||!workspace||!svg)return;
  const bubble=[...svg.querySelectorAll('.info-bubble')].find(el=>el.dataset.id===id);
  if(!bubble)return;
  const box=bubble.getBoundingClientRect(),parent=workspace.getBoundingClientRect();
  const popup=document.createElement('div');popup.id='node-info-popover';popup.dataset.id=id;popup.className='node-info-popover';
  popup.innerHTML=`<button class="info-close" aria-label="Fechar detalhes">×</button><strong>${esc(n.title)}</strong>${n.description?`<p>${esc(n.description)}</p>`:''}${n.assignee?`<div><span class="muted">Responsável:</span> ${esc(n.assignee)}</div>`:''}${n.link?`<div><a href="${esc(safeUrl(n.link))}" target="_blank" rel="noopener noreferrer">Abrir link ↗</a></div>`:''}`;
  popup.style.left=`${Math.max(8,Math.min(parent.width-288,box.left-parent.left-240))}px`;
  popup.style.top=`${Math.max(8,Math.min(parent.height-180,box.bottom-parent.top+8))}px`;
  workspace.appendChild(popup);popup.querySelector('.info-close').onclick=()=>popup.remove();
}
function openInlineEditor(id) {
  if(state.readonly)return;
  if(state.selected!==id)select(id);
  document.getElementById('inline-topic-editor')?.remove();
  const n=node(id),svg=document.getElementById('map-svg');
  const card=[...svg.querySelectorAll('.node')].find(el=>el.dataset.id===id);
  if(!n||!card)return;
  const height=nodeHeight(n),foreign=document.createElementNS('http://www.w3.org/2000/svg','foreignObject');foreign.setAttribute('x','3');foreign.setAttribute('y','3');foreign.setAttribute('width',String(nodeWidth(n)-6));foreign.setAttribute('height',String(height-6));
  const input=document.createElement('textarea');input.id='inline-topic-editor';input.value=n.title;input.style.fontStyle=n.italic?'italic':'normal';input.setAttribute('aria-label','Editar texto do tópico');
  foreign.appendChild(input);card.appendChild(foreign);card.querySelector('.node-label').style.visibility='hidden';
  let done=false;
  function finish(save){if(done)return;done=true;const next=input.value.trim();foreign.remove();card.querySelector('.node-label').style.visibility='';if(save&&next&&next!==n.title){n.title=next;if(!n.parentId)state.map.title=next;renderEditor();fitMap();markDirty();}}
  input.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();finish(false);}else if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();finish(true);}};
  input.onblur=()=>finish(true);
  input.focus();input.select();
}
function publicUrl(token) { return `${location.origin}${location.pathname}#/public/${token}`; }
function mapUrl() { return `${location.origin}${location.pathname}#/map/${state.map.id}`; }
async function copy(value) { try { await navigator.clipboard.writeText(value); toast('Link copiado.'); } catch { prompt('Copie o link:',value); } }
async function share() {
  if(state.dirty) await saveMap();
  if(state.dirty) {toast('Salve o mapa antes de compartilhar.');return;}
  if (!state.map.public_token) {
    state.map.public_token=crypto.randomUUID();
    try { const rows=await request(`/rest/v1/maps?id=eq.${state.map.id}`,{method:'PATCH',schema:true,returnRows:true,body:{public_token:state.map.public_token}}); state.map.updated_at=rows[0].updated_at; } catch(error) { state.map.public_token=null; toast(error.message); return; }
  }
  copy(publicUrl(state.map.public_token)); renderEditor();
}
async function disableShare() {
  try { await request(`/rest/v1/maps?id=eq.${state.map.id}`,{method:'PATCH',schema:true,body:{public_token:null}}); state.map.public_token=null; renderEditor(); toast('Link público desativado.'); } catch(error) {toast(error.message);}
}

function layout() {
  const result=new Map(), root=nodes().find(n=>!n.parentId); if(!root) return result;
  result.set(root.id,{x:0,y:0});
  for(const side of ['right','left']) {
    const branches=root[`collapsed${side[0].toUpperCase()+side.slice(1)}`]?[]:childNodes(root.id).filter(n=>n.side===side);
    function measure(n){const children=visibleChildren(n);return Math.max(nodeHeight(n)+70,children.reduce((total,c)=>total+measure(c),0));}
    function place(n,depth,top){
      const size=measure(n),y=top+size/2,children=visibleChildren(n);
      result.set(n.id,{x:(side==='right'?1:-1)*depth*300,y});
      const childSize=children.reduce((total,c)=>total+measure(c),0);
      let childTop=top+(size-childSize)/2;
      for(const child of children){place(child,depth+1,childTop);childTop+=measure(child);}
    }
    const total=branches.reduce((sum,n)=>sum+measure(n),0);
    let top=-total/2;
    for(const branch of branches){place(branch,1,top);top+=measure(branch);}
  }
  return result;
}
function svgMarkup(exporting=false) {
  const positions=layout(), root=nodes().find(n=>!n.parentId);
  if(!root) return '';
  const edges=nodes().filter(n=>n.parentId && positions.has(n.id) && positions.has(n.parentId)).map(n=>{const a=positions.get(n.parentId),b=positions.get(n.id),sign=b.x>=a.x?1:-1,x1=a.x+sign*nodeWidth(node(n.parentId))/2,x2=b.x-sign*nodeWidth(n)/2;return `<path d="M${x1} ${a.y} C${x1+sign*75} ${a.y},${x2-sign*75} ${b.y},${x2} ${b.y}" fill="none" stroke="${esc(branchColor(n))}" stroke-width="3"/>`;}).join('');
  const junctions=[];
  for(const n of nodes().filter(n=>positions.has(n.id))){
    const p=positions.get(n.id);
    for(const side of (n.id===root.id?['right','left']:[n.side||'right'])){
      const children=childNodes(n.id).filter(c=>n.id!==root.id||c.side===side);
      if(!children.length)continue;
      const collapsed=n.id===root.id?Boolean(n[`collapsed${side[0].toUpperCase()+side.slice(1)}`]):Boolean(n.collapsed);
      const sign=side==='right'?1:-1,color=n.id===root.id?branchColor(children[0]):branchColor(n),edge=nodeWidth(n)/2,x=p.x+sign*(edge+(300-edge-85)/2);
      if(collapsed)junctions.push(`<path d="M${p.x+sign*edge} ${p.y} L${x} ${p.y}" stroke="${esc(color)}" stroke-width="3"/>`);
      junctions.push(`<g class="junction" data-id="${n.id}" data-side="${side}" role="button" aria-label="${collapsed?'Expandir':'Recolher'} tópicos"><title>${collapsed?'Expandir':'Recolher'} tópicos</title><circle cx="${x}" cy="${p.y}" r="11" fill="#fff" stroke="${esc(color)}" stroke-width="3"/><text x="${x}" y="${p.y+4}" text-anchor="middle" font-size="13" font-weight="700" fill="${esc(color)}">${collapsed?'+':'−'}</text></g>`);
    }
  }
  const cards=nodes().filter(n=>positions.has(n.id)).map(n=>{
    const p=positions.get(n.id),height=nodeHeight(n),width=nodeWidth(n),cx=width/2,isRoot=n.id===root.id,fill=n.color||'#ffffff',textColor=textColorFor(fill),lines=wrapLines(n.title,isRoot?29:21),firstY=height/2-(lines.length-1)*10+5,sign=n.side==='left'?-1:1;
    const text=lines.map((line,i)=>`<tspan x="${cx}" y="${firstY+i*20}">${esc(line)}</tspan>`).join('');
    const hasInfo=Boolean(n.link||n.assignee||n.description);
    const actions=state.selected===n.id&&!state.readonly&&!exporting?`${n.parentId?`<g class="node-add" data-kind="sibling" data-id="${n.id}"><title>Adicionar tópico no mesmo nível</title><circle cx="${cx}" cy="${height+19}" r="14"/><text x="${cx}" y="${height+24}">+</text></g>`:''}<g class="node-add" data-kind="child" data-id="${n.id}"><title>Adicionar tópico à frente</title><circle cx="${cx+sign*(cx+23)}" cy="${height/2}" r="14"/><text x="${cx+sign*(cx+23)}" y="${height/2+5}">+</text></g>`:'';
    return `<g class="node ${isRoot?'root':''} ${state.selected===n.id?'selected':''}" data-id="${n.id}" transform="translate(${p.x-cx},${p.y-height/2})"><rect width="${width}" height="${height}" rx="13" fill="${esc(fill)}" stroke="${isRoot?'#584bc6':'#dce0eb'}" stroke-width="${isRoot?2:1}"/><text class="node-label" x="${cx}" text-anchor="middle" fill="${textColor}" font-size="${isRoot?18:14}" font-weight="${n.bold?'700':'500'}" font-style="${n.italic?'italic':'normal'}">${text}</text>${hasInfo?`<g class="info-bubble" data-id="${n.id}"><title>Ver detalhes do tópico</title><rect x="${width-47}" y="-34" width="30" height="23" rx="10" fill="#fff" stroke="${esc(branchColor(n))}" stroke-width="1.5"/><text x="${width-32}" y="-18" text-anchor="middle" font-size="18" font-weight="700" fill="${esc(branchColor(n))}">…</text></g>`:''}${actions}</g>`;
  }).join('');
  return edges+junctions.join('')+cards;
}
function updateViewBox() {
  const svg=document.getElementById('map-svg'); if(!svg) return;
  const rect=svg.getBoundingClientRect(), w=rect.width/state.zoom, h=rect.height/state.zoom;
  svg.setAttribute('viewBox',`${state.panX-w/2} ${state.panY-h/2} ${w} ${h}`);
  const label=document.getElementById('zoom-label'); if(label) label.textContent=`${Math.round(state.zoom*100)}%`;
}
function fitMap() {
  const svg=document.getElementById('map-svg');if(!svg)return;
  const positions=layout(),visible=nodes().filter(n=>positions.has(n.id));if(!visible.length)return;
  const xs=visible.map(n=>positions.get(n.id).x),tops=visible.map(n=>positions.get(n.id).y-nodeHeight(n)/2),bottoms=visible.map(n=>positions.get(n.id).y+nodeHeight(n)/2);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...tops),maxY=Math.max(...bottoms);
  const rect=svg.getBoundingClientRect();
  state.zoom=Math.max(.35,Math.min(1,(rect.width-48)/(maxX-minX+240),(rect.height-48)/(maxY-minY+90)));
  state.panX=(minX+maxX)/2;state.panY=(minY+maxY)/2;updateViewBox();
}
function renderOutline() {
  const root=nodes().find(n=>!n.parentId); if(!root) return '';
  function row(n,depth=0){const children=childNodes(n.id),hasInfo=Boolean(n.description||n.link||n.assignee);return `<li><button class="outline-node ${n.id===state.selected?'selected':''} ${depth===0?'root-row':''}" data-id="${n.id}" style="font-weight:${n.bold?'700':'500'};font-style:${n.italic?'italic':'normal'}"><span class="color-preview" style="background:${esc(n.color||'#fff')}"></span><span class="outline-title">${esc(n.title)}</span>${hasInfo?`<span class="outline-info" title="Este tópico tem informações adicionais" style="--info-color:${esc(branchColor(n))}">…</span>`:''}${n.assignee?`<span class="node-meta">${esc(n.assignee)}</span>`:''}</button>${children.length?`<ul>${children.map(x=>row(x,depth+1)).join('')}</ul>`:''}</li>`;}
  return `<div class="outline"><ul>${row(root)}</ul></div>`;
}
function createOutlineTopic(id,kind){
  if(state.readonly)return;
  const current=node(id),parent=kind==='child'||!current?.parentId?current:node(current.parentId);if(!current||!parent)return;
  const siblings=childNodes(parent.id),next={id:crypto.randomUUID(),parentId:parent.id,title:'Novo tópico',color:parent.parentId?'#ffffff':nextBranchColor(),bold:false,italic:false,link:'',assignee:'',description:'',collapsed:false,side:parent.parentId?parent.side:kind==='sibling'&&current.parentId?current.side:(siblings.length%2?'left':'right')};
  const descendants=subtreeIds(current.id),lastIndex=Math.max(...nodes().map((item,index)=>descendants.has(item.id)?index:-1));
  nodes().splice(lastIndex+1,0,next);state.selected=next.id;renderEditor();markDirty();openOutlineEditor(next.id);
}
function openOutlineEditor(id){
  if(state.readonly)return;
  if(state.selected!==id)select(id);
  const n=node(id),row=[...document.querySelectorAll('.outline-node')].find(item=>item.dataset.id===id);if(!n||!row)return;
  const input=document.createElement('textarea');input.id='outline-inline-editor';input.className='outline-inline-editor';input.dataset.id=id;input.value=n.title;input.setAttribute('aria-label','Editar tópico');input.style.fontWeight=n.bold?'700':'500';input.style.fontStyle=n.italic?'italic':'normal';row.replaceWith(input);
  let done=false;
  function finish(save,rerender=true){if(done)return;done=true;const title=input.value.trim();if(save&&title&&title!==n.title){n.title=title;if(!n.parentId)state.map.title=title;markDirty();}if(rerender)renderEditor();}
  input.onkeydown=event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();finish(false);}else if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();finish(true,false);createOutlineTopic(id,'sibling');}else if(event.key==='Tab'){event.preventDefault();finish(true,false);createOutlineTopic(id,'child');}};
  input.onblur=()=>finish(true);input.focus();input.select();
}
function renderEditor() {
  const selected=node(state.selected);
  const readonly=state.readonly;
  app.innerHTML=`<div class="editor"><header class="editor-header"><button id="back-home" class="btn flat small">← Mapas</button>${brand()}<input id="map-title" class="editor-title" value="${esc(state.map.title)}" aria-label="Nome do mapa" ${readonly?'readonly':''}><span class="spacer"></span><span id="save-state" class="save-state">${readonly?'Somente leitura':state.dirty?'Alterações pendentes':'Salvo'}</span>${readonly?'':`<button id="copy-map" class="btn small">Copiar link</button><button id="export" class="btn small">↓ PNG</button><button id="share" class="btn primary small">Compartilhar</button>`}</header>${readonly?'<div class="readonly-banner">Visualização pública · somente leitura</div>':''}<div class="editor-main"><div class="workspace" id="workspace">${state.view==='map'?`<svg id="map-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mapa mental">${svgMarkup()}</svg>`:renderOutline()}${readonly?'':`<div class="toolbox floating"><button id="add-child" class="btn small">＋ Tópico</button><button id="add-sibling" class="btn small">＋ Mesmo nível</button><button id="delete-node" class="btn small danger" ${selected?.parentId?'':'disabled'}>Excluir</button></div>`}<div class="view-tools floating"><button id="view-map" class="btn small ${state.view==='map'?'active':''}">Mapa</button><button id="view-outline" class="btn small ${state.view==='outline'?'active':''}">Tópicos</button></div>${state.view==='map'?`<div class="zoom-tools floating"><button id="zoom-out" class="btn small">−</button><span id="zoom-label" class="tiny muted">100%</span><button id="zoom-in" class="btn small">＋</button><button id="zoom-reset" class="btn small">Centralizar</button></div>`:''}</div><aside class="side-panel"><h2>${readonly?'Detalhes do tópico':'Editar tópico'}</h2>${selected?`<div class="field"><label for="topic-title">Texto</label><input id="topic-title" value="${esc(selected.title)}" ${readonly?'readonly':''}></div><div class="field"><label for="topic-color">Cor</label><input id="topic-color" type="color" value="${esc(selected.color||'#ffffff')}" ${readonly?'disabled':''}></div><label class="check field"><input id="topic-bold" type="checkbox" ${selected.bold?'checked':''} ${readonly?'disabled':''}> Negrito</label><div class="field"><label for="topic-link">Link</label><input id="topic-link" type="url" placeholder="https://" value="${esc(selected.link||'')}" ${readonly?'readonly':''}></div><div class="field"><label for="topic-assignee">Responsável</label><input id="topic-assignee" placeholder="Nome ou e-mail" value="${esc(selected.assignee||'')}" ${readonly?'readonly':''}></div>${selected.link?`<a href="${esc(safeUrl(selected.link))}" target="_blank" rel="noopener noreferrer">Abrir link ↗</a>`:''}`:''}${!readonly&&state.map.public_token?`<hr><button id="disable-share" class="btn danger small">Desativar link público</button>`:''}</aside></div></div>`;
  document.querySelector('.editor').insertAdjacentHTML('beforeend',footerMarkup());
  document.querySelector('.toolbox')?.remove();
  if(!selected)document.querySelector('.side-panel')?.remove();
  document.getElementById('workspace').classList.toggle('outline-mode',state.view==='outline');
  if(selected){
    document.querySelector('label[for="topic-title"]').textContent='Tópico';
    const colorField=document.getElementById('topic-color').closest('.field'),currentColor=/^#[0-9a-f]{6}$/i.test(selected.color||'')?selected.color:'#ffffff';
    colorField.innerHTML=`<span class="field-label">Cor</span><div class="color-options" role="group" aria-label="Cor do tópico">${branchPalette.map((color,index)=>`<button type="button" class="color-swatch ${currentColor.toLowerCase()===color?'active':''}" data-color="${color}" style="background:${color}" aria-label="Cor ${index+1}: ${color}" aria-pressed="${currentColor.toLowerCase()===color}" ${readonly?'disabled':''}></button>`).join('')}<label class="color-swatch custom-color ${branchPalette.includes(currentColor.toLowerCase())?'':'active'}" title="Escolher outra cor" style="--custom-color:${currentColor}"><input id="topic-color" type="color" value="${currentColor}" aria-label="Escolher outra cor" ${readonly?'disabled':''}><span>＋</span></label></div>`;
    document.getElementById('topic-bold').closest('label').outerHTML=`<div class="format-controls" role="group" aria-label="Formatação do tópico"><button id="topic-bold" type="button" class="format-toggle ${selected.bold?'active':''}" aria-pressed="${Boolean(selected.bold)}" ${readonly?'disabled':''}><strong>B</strong> Negrito</button><button id="topic-italic" type="button" class="format-toggle ${selected.italic?'active':''}" aria-pressed="${Boolean(selected.italic)}" ${readonly?'disabled':''}><em>I</em> Itálico</button></div>`;
    document.getElementById('topic-assignee').closest('.field').insertAdjacentHTML('afterend',`<div class="field"><label for="topic-description">Descrição</label><textarea id="topic-description" rows="4" placeholder="Detalhes do tópico" ${readonly?'readonly':''}>${esc(selected.description||'')}</textarea></div>`);
  }
  document.getElementById('disable-share')?.remove();document.querySelector('.side-panel hr')?.remove();
  document.getElementById('back-home').onclick=()=>hash('home');
  document.getElementById('view-map').onclick=()=>{state.view='map';renderEditor();};
  document.getElementById('view-outline').onclick=()=>{state.view='outline';renderEditor();};
  document.querySelectorAll('.outline-node[data-id]').forEach(el=>{const id=el.dataset.id;el.onclick=event=>{if(event.detail>=2){openOutlineEditor(id);return;}select(id);document.querySelector(`.outline-node[data-id="${id}"]`)?.focus();};el.ondblclick=()=>openOutlineEditor(id);el.onkeydown=event=>{if(state.readonly)return;if(event.key==='Enter'||event.key==='Tab'){event.preventDefault();createOutlineTopic(id,event.key==='Tab'?'child':'sibling');}};});
  if(state.view==='map'){
    updateViewBox(); const svg=document.getElementById('map-svg');
    svg.onclick=e=>{
      if(ignoreCardClick)return;
      const add=e.target.closest('.node-add');if(add){state.selected=add.dataset.id;add.dataset.kind==='child'?addChild():addSibling();return;}
      const info=e.target.closest('.info-bubble');if(info){showNodeInfo(info.dataset.id);return;}
      const junction=e.target.closest('.junction');if(junction){toggleCollapse(junction.dataset.id,junction.dataset.side);return;}
      const card=e.target.closest('.node');if(card&&!document.getElementById('inline-topic-editor'))select(card.dataset.id);else if(!card&&!state.readonly&&state.selected){state.selected=null;renderEditor();}
    };
    svg.ondblclick=e=>{const card=e.target.closest('.node');if(card&&!e.target.closest('.node-add,.info-bubble')){e.preventDefault();openInlineEditor(card.dataset.id);}};
    svg.onpointerdown=e=>{
      const card=e.target.closest('.node');
      if(card){
        if(e.target.closest('.node-add,.info-bubble'))return;
        const id=card.dataset.id;
        if(!readonly&&node(id)?.parentId){cardDrag={id,startX:e.clientX,startY:e.clientY,dragging:false,targetId:null,ghost:null};}
        return;
      }
      if(e.target.closest('.junction'))return;
      pointer={x:e.clientX,y:e.clientY};svg.setPointerCapture(e.pointerId);svg.classList.add('dragging');
    };
    svg.onpointermove=e=>{if(cardDrag){updateCardDrag(e.clientX,e.clientY,e.pointerId);return;}if(!pointer)return;state.panX-=(e.clientX-pointer.x)/state.zoom;state.panY-=(e.clientY-pointer.y)/state.zoom;pointer={x:e.clientX,y:e.clientY};updateViewBox();};
    svg.onpointerup=e=>{const tappedId=cardDrag&&!cardDrag.dragging?cardDrag.id:!cardDrag&&!pointer?e.target.closest('.node')?.dataset.id:null;if(cardDrag)finishCardDrag(e);pointer=null;svg.classList.remove('dragging');if(tappedId&&!e.target.closest('.node-add,.info-bubble')&&!document.getElementById('inline-topic-editor'))select(tappedId);};
    svg.onpointercancel=e=>{if(cardDrag){cardDrag.ghost?.remove();document.querySelector('.drag-preview')?.remove();document.querySelectorAll('.node.drop-target,.node.drag-source').forEach(el=>el.classList.remove('drop-target','drag-source'));cardDrag=null;}pointer=null;svg.classList.remove('dragging','topic-moving');};
    svg.onwheel=e=>{e.preventDefault();state.zoom=Math.max(.35,Math.min(2.5,state.zoom*(e.deltaY<0?1.1:.9)));updateViewBox();};
    document.getElementById('zoom-in').onclick=()=>{state.zoom=Math.min(2.5,state.zoom*1.2);updateViewBox();};
    document.getElementById('zoom-out').onclick=()=>{state.zoom=Math.max(.35,state.zoom/1.2);updateViewBox();};
    document.getElementById('zoom-reset').onclick=fitMap;
  }
  if(!readonly){
    document.getElementById('map-title').oninput=e=>{state.map.title=e.target.value;markDirty();};
    document.getElementById('copy-map').onclick=()=>copy(mapUrl());document.getElementById('share').onclick=share;document.getElementById('export').onclick=exportPng;
    const refreshTopic=()=>{const svg=document.getElementById('map-svg');if(svg)svg.innerHTML=svgMarkup();else if(state.view==='outline')renderEditor();markDirty();};
    const setColor=value=>{const n=node(state.selected);if(!n)return;n.color=value;document.querySelectorAll('.color-swatch[data-color]').forEach(button=>{const active=button.dataset.color===value.toLowerCase();button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});const custom=document.querySelector('.custom-color');custom?.classList.toggle('active',!branchPalette.includes(value.toLowerCase()));if(custom)custom.style.setProperty('--custom-color',value);const picker=document.getElementById('topic-color');if(picker)picker.value=value;refreshTopic();};
    document.querySelectorAll('.color-swatch[data-color]').forEach(button=>button.onclick=()=>setColor(button.dataset.color));
    document.getElementById('topic-color')?.addEventListener('input',event=>setColor(event.target.value));
    for(const key of ['bold','italic'])document.getElementById(`topic-${key}`)?.addEventListener('click',event=>{const n=node(state.selected);if(!n)return;n[key]=!n[key];event.currentTarget.classList.toggle('active',n[key]);event.currentTarget.setAttribute('aria-pressed',String(n[key]));refreshTopic();});
    for(const [id,key,kind] of [['topic-title','title',state.view==='outline'?'change':'input'],['topic-link','link','change'],['topic-assignee','assignee','change'],['topic-description','description',state.view==='outline'?'change':'input']]){
      document.getElementById(id)?.addEventListener(kind,e=>{const n=node(state.selected);if(!n)return;n[key]=e.target.value;if(key==='title'&&!n.parentId){state.map.title=n.title;document.getElementById('map-title').value=n.title;}refreshTopic();});
    }
  }
}
function safeUrl(value){try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)?url.href:'#';}catch{return '#';}}
async function exportPng(){
  if(state.view==='outline') { exportOutlinePng(); return; }
  const positions=layout(), visible=nodes().filter(n=>positions.has(n.id)); if(!visible.length)return;
  const minX=Math.min(...visible.map(n=>positions.get(n.id).x))-160,maxX=Math.max(...visible.map(n=>positions.get(n.id).x))+160,minY=Math.min(...visible.map(n=>positions.get(n.id).y-nodeHeight(n)/2))-50,maxY=Math.max(...visible.map(n=>positions.get(n.id).y+nodeHeight(n)/2))+50;
  const width=Math.max(400,maxX-minX),height=Math.max(250,maxY-minY);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}" font-family="Inter, system-ui, Segoe UI, sans-serif"><rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#fafbfe"/>${svgMarkup(true)}</svg>`;
  const blob=new Blob([svg],{type:'image/svg+xml;charset=utf-8'}),url=URL.createObjectURL(blob),image=new Image();
  image.onload=()=>{const canvas=document.createElement('canvas');canvas.width=width*2;canvas.height=height*2;const ctx=canvas.getContext('2d');ctx.scale(2,2);ctx.drawImage(image,0,0);URL.revokeObjectURL(url);const a=document.createElement('a');a.href=canvas.toDataURL('image/png');a.download=(state.map.title||'mapa').replace(/[\\/:*?"<>|]/g,'-')+'.png';a.click();};
  image.onerror=()=>{URL.revokeObjectURL(url);toast('Não foi possível gerar o PNG.');};image.src=url;
}
function exportOutlinePng(){
  const rows=[]; const root=nodes().find(n=>!n.parentId); if(!root)return;
  function walk(n,depth){rows.push({n,depth});childNodes(n.id).forEach(c=>walk(c,depth+1));} walk(root,0);
  const width=1000,height=Math.max(220,rows.length*53+55),canvas=document.createElement('canvas');canvas.width=width*2;canvas.height=height*2;
  const ctx=canvas.getContext('2d');ctx.scale(2,2);ctx.fillStyle='#fafbfe';ctx.fillRect(0,0,width,height);
  rows.forEach(({n,depth},i)=>{const y=40+i*53,x=36+depth*34;ctx.fillStyle=n.color||'#fff';ctx.fillRect(x,y-21,8,34);ctx.fillStyle='#25304a';ctx.font=`${n.italic?'italic ':''}${n.bold?'700':'500'} ${depth?16:21}px Inter, system-ui, Segoe UI, sans-serif`;ctx.fillText(n.title,x+22,y,Math.max(100,width-x-60));if(n.assignee){ctx.fillStyle='#778198';ctx.font='12px Inter, system-ui, Segoe UI, sans-serif';ctx.fillText(n.assignee,x+22,y+17,Math.max(100,width-x-60));}});
  const a=document.createElement('a');a.href=canvas.toDataURL('image/png');a.download=(state.map.title||'topicos').replace(/[\\/:*?"<>|]/g,'-')+'.png';a.click();
}
async function navigate(){
  if(state.conflict && !state.readonly && state.map && !confirm('Há alterações sem salvar devido a um conflito. Sair deste mapa?')) { history.replaceState(null,'',`#/map/${state.map.id}`); return; }
  stopMapSync(); clearTimeout(saveTimer); if(state.dirty&&!state.readonly) await saveMap();
  if(state.conflict && !state.readonly && state.map && !confirm('Outro colega alterou este mapa. Suas alterações não foram salvas. Sair?')) { history.replaceState(null,'',`#/map/${state.map.id}`); return; }
  if(location.hash.includes('access_token=')){renderReset();return;}
  const {kind,id}=route();
  if(kind==='public'&&id){await openMap(id,true);return;}
  if(kind==='reset'){renderReset();return;}
  if(!state.session){renderLogin();return;}
  if(!state.member){app.innerHTML='<div class="loading">Verificando acesso…</div>';const ok=await loadIdentity();if(!ok){renderLogin('Esta conta ainda não tem acesso aos mapas. Fale com a administração.');return;}}
  if(kind==='map'&&id){await openMap(id);return;}
  await loadMaps();renderHome();
}
window.addEventListener('hashchange',()=>navigate().catch(error=>toast(error.message)));
window.addEventListener('beforeunload',event=>{if(state.dirty){event.preventDefault();event.returnValue='';}});
document.addEventListener('keydown',event=>{
  if(event.key!=='Delete'||state.readonly||route().kind!=='map'||!state.map)return;
  const active=document.activeElement;
  if(active&&(['INPUT','TEXTAREA','SELECT'].includes(active.tagName)||active.isContentEditable))return;
  if(!node(state.selected)?.parentId)return;
  event.preventDefault();deleteNode();
});
navigate().catch(error=>{renderLogin(error.message);});
