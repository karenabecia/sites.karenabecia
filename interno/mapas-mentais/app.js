const cfg = window.MAPAS_CONFIG;
const app = document.getElementById('app');
const saved = JSON.parse(localStorage.getItem('mapas_session') || 'null');
const state = { session: saved, user: null, member: null, maps: [], map: null, selected: null, view: 'map', zoom: 1, panX: 0, panY: 0, search: '', sort: 'updated_desc', mine: false, saving: false, dirty: false, conflict: false, readonly: false };
let saveTimer, toastTimer, pointer;

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function toast(message) { const el = document.getElementById('toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3200); }
function brand() { return '<div class="brand"><span class="brand-mark">✳</span><span>Mapas da equipe</span></div>'; }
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
  try { await request('/auth/v1/logout',{method:'POST'}); } catch { /* local logout still applies */ }
  saveSession(null); state.user = null; state.member = null; hash('login'); renderLogin();
}
async function resetPassword(email) {
  const redirect_to = `${location.origin}${location.pathname}`;
  await request(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirect_to)}`,{method:'POST',body:{email},auth:false});
}

function renderLogin(message = '') {
  app.innerHTML = `<div class="login-wrap"><div class="login-card card">${brand()}<h1>Entre na sua conta</h1><p class="muted">Acesse e edite os mapas da equipe.</p><form id="login-form"><div class="field"><label for="email">E-mail</label><input id="email" type="email" autocomplete="username" required></div><div class="field"><label for="password">Senha</label><input id="password" type="password" autocomplete="current-password" required></div><p id="login-error" class="error">${esc(message)}</p><button class="btn primary" type="submit">Entrar</button></form><div class="login-links"><button id="forgot" class="link-btn">Esqueci minha senha</button></div></div></div>`;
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
  document.getElementById('forgot-form').onsubmit = async event => { event.preventDefault(); try { await resetPassword(document.getElementById('email').value.trim()); toast('Se a conta existir, você receberá um e-mail.'); renderLogin(); } catch(error) { document.getElementById('login-error').textContent = error.message; } };
  document.getElementById('back').onclick = () => renderLogin();
}
function renderReset() {
  const params = new URLSearchParams(location.hash.includes('access_token=') ? location.hash.slice(location.hash.indexOf('access_token=')) : '');
  const accessToken = params.get('access_token');
  if (!accessToken) { renderLogin('Abra o link de recuperação recebido por e-mail.'); return; }
  app.innerHTML = `<div class="login-wrap"><div class="login-card card">${brand()}<h1>Nova senha</h1><form id="reset-form"><div class="field"><label for="password">Nova senha</label><input id="password" type="password" minlength="8" autocomplete="new-password" required></div><p id="reset-error" class="error"></p><button class="btn primary">Salvar senha</button></form></div></div>`;
  document.getElementById('reset-form').onsubmit = async event => { event.preventDefault(); try { await request('/auth/v1/user',{method:'PUT',body:{password:document.getElementById('password').value},token:accessToken}); location.hash = '#/login'; renderLogin(); toast('Senha atualizada. Entre na sua conta.'); } catch(error) { document.getElementById('reset-error').textContent = error.message; } };
}

async function loadMaps() { state.maps = await request('/rest/v1/maps?select=id,title,creator_email,created_by,public_token,updated_at&order=updated_at.desc',{schema:true}); }
function renderHome() {
  const q = state.search.toLocaleLowerCase('pt-BR');
  let rows = state.maps.filter(m => (!state.mine || m.created_by === state.user?.id) && (!q || m.title.toLocaleLowerCase('pt-BR').includes(q) || m.creator_email.toLocaleLowerCase('pt-BR').includes(q)));
  rows.sort((a,b) => state.sort === 'name_asc' ? a.title.localeCompare(b.title,'pt-BR') : state.sort === 'name_desc' ? b.title.localeCompare(a.title,'pt-BR') : state.sort === 'updated_asc' ? new Date(a.updated_at)-new Date(b.updated_at) : new Date(b.updated_at)-new Date(a.updated_at));
  app.innerHTML = `<div class="page"><header class="topbar">${brand()}<button id="logout" class="btn flat small">Sair</button></header><div class="heading-row"><div><h1>Mapas mentais</h1><p class="muted">Organize ideias e trabalhe junto com a equipe.</p></div><button id="new-map" class="btn primary">＋ Novo mapa</button></div><div class="filters card"><input id="search" class="input search" type="search" placeholder="Buscar mapa ou criador" value="${esc(state.search)}" aria-label="Buscar mapas"><select id="sort" class="input" aria-label="Classificar"><option value="updated_desc">Última edição: recente</option><option value="updated_asc">Última edição: antiga</option><option value="name_asc">Nome: A–Z</option><option value="name_desc">Nome: Z–A</option></select><label class="check"><input id="mine" type="checkbox" ${state.mine?'checked':''}> Apenas meus mapas</label></div><div class="card table-wrap"><table class="maps-table"><thead><tr><th>Nome do mapa</th><th>Quem criou</th><th>Link público</th><th>Última edição</th></tr></thead><tbody>${rows.map(m => `<tr><td><a class="map-name" href="#/map/${m.id}">${esc(m.title)}</a></td><td><span class="avatar">${esc(m.creator_email.slice(0,1).toUpperCase())}</span>${esc(m.creator_email)}</td><td>${m.public_token ? `<button class="btn small copy-public" data-token="${m.public_token}">Copiar link</button>` : '<span class="muted tiny">Desativado</span>'}</td><td class="muted">${date(m.updated_at)}</td></tr>`).join('')}</tbody></table>${rows.length ? '' : '<div class="empty">Nenhum mapa encontrado.</div>'}</div></div>`;
  document.getElementById('sort').value = state.sort;
  document.getElementById('search').oninput = event => { state.search = event.target.value; renderHome(); document.getElementById('search').focus(); };
  document.getElementById('sort').onchange = event => { state.sort = event.target.value; renderHome(); };
  document.getElementById('mine').onchange = event => { state.mine = event.target.checked; renderHome(); };
  document.getElementById('logout').onclick = logout;
  document.getElementById('new-map').onclick = createMap;
  document.querySelectorAll('.copy-public').forEach(el => el.onclick = () => copy(publicUrl(el.dataset.token)));
}
function makeRoot(title='Ideia central') { return {id:crypto.randomUUID(),parentId:null,title,color:'#6758d5',bold:true,link:'',assignee:'',side:'right'}; }
async function createMap() {
  const content = {nodes:[makeRoot()]};
  try { const rows = await request('/rest/v1/maps',{method:'POST',schema:true,returnRows:true,body:{title:'Novo mapa',content}}); hash('map', rows[0].id); }
  catch(error) { toast(error.message); }
}
async function openMap(id, readonly=false) {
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
    state.readonly = readonly; state.selected = state.map.content?.nodes?.[0]?.id || null; state.view = 'map'; state.zoom = 1; state.panX = 0; state.panY = 0; state.dirty = false; state.conflict = false;
    renderEditor();
  } catch(error) { app.innerHTML = `<div class="page"><p class="error">${esc(error.message)}</p><a href="#/home">Voltar</a></div>`; }
}
function nodes() { return state.map?.content?.nodes || []; }
function node(id) { return nodes().find(n => n.id === id); }
function childNodes(id) { return nodes().filter(n => n.parentId === id); }
function select(id) { state.selected = id; renderEditor(); }
function markDirty() { if (state.readonly) return; state.dirty = true; document.getElementById('save-state').textContent = state.conflict ? 'Conflito · recarregue' : 'Alterações pendentes'; clearTimeout(saveTimer); if(!state.conflict) saveTimer = setTimeout(saveMap, 900); }
async function saveMap() {
  if (!state.dirty || state.saving || state.readonly || state.conflict) return;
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
  const next = {id:crypto.randomUUID(),parentId:parent.id,title:'Novo tópico',color:'#ffffff',bold:false,link:'',assignee:'',side:parent.parentId ? parent.side : (siblings.length % 2 ? 'left' : 'right')};
  nodes().push(next); state.selected=next.id; renderEditor(); markDirty(); document.getElementById('topic-title')?.focus(); document.getElementById('topic-title')?.select();
}
function addSibling() { const current=node(state.selected); if (!current?.parentId) return addChild(); state.selected=current.parentId; addChild(); }
function deleteNode() {
  const current=node(state.selected); if (!current?.parentId || state.readonly) return;
  const remove = new Set([current.id]); let changed=true; while(changed){ changed=false; nodes().forEach(n => {if(n.parentId && remove.has(n.parentId) && !remove.has(n.id)){remove.add(n.id);changed=true;}}); }
  state.map.content.nodes=nodes().filter(n => !remove.has(n.id)); state.selected=current.parentId; renderEditor(); markDirty();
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
    let cursor=0;
    function walk(n,depth) {
      const children=childNodes(n.id);
      const childYs=children.map(child=>walk(child,depth+1));
      const y=childYs.length ? (childYs[0]+childYs[childYs.length-1])/2 : cursor++*104;
      result.set(n.id,{x:(side==='right'?1:-1)*depth*230,y});
      return y;
    }
    const branches=childNodes(root.id).filter(n=>n.side===side);
    branches.forEach(n=>walk(n,1));
    const entries=nodes().filter(n=>n.id!==root.id && (result.get(n.id)?.x||0)*(side==='right'?1:-1)>0);
    if(entries.length){const ys=entries.map(n=>result.get(n.id).y),shift=(Math.min(...ys)+Math.max(...ys))/2;entries.forEach(n=>result.get(n.id).y-=shift);}
  }
  return result;
}
function svgMarkup() {
  const positions=layout(), root=nodes().find(n=>!n.parentId);
  if(!root) return '';
  const edges=nodes().filter(n=>n.parentId && positions.has(n.id) && positions.has(n.parentId)).map(n=>{const a=positions.get(n.parentId),b=positions.get(n.id),sign=b.x>=a.x?1:-1,x1=a.x+sign*85,x2=b.x-sign*85;return `<path d="M${x1} ${a.y} C${x1+sign*70} ${a.y},${x2-sign*70} ${b.y},${x2} ${b.y}" fill="none" stroke="${esc(n.color==='#ffffff'?'#b7b9d9':n.color)}" stroke-width="3"/>`;}).join('');
  const cards=nodes().filter(n=>positions.has(n.id)).map(n=>{const p=positions.get(n.id),isRoot=n.id===root.id,fill=n.color||'#fff',textColor=fill==='#ffffff'?'#25304a':'#ffffff',title=n.title.length>26?n.title.slice(0,25)+'…':n.title;return `<g class="node ${state.selected===n.id?'selected':''}" data-id="${n.id}" transform="translate(${p.x-85},${p.y-27})"><rect width="170" height="54" rx="13" fill="${esc(fill)}" stroke="${isRoot?'#584bc6':'#dce0eb'}" stroke-width="${isRoot?2:1}"/><text x="85" y="32" text-anchor="middle" fill="${textColor}" font-size="14" font-weight="${n.bold?'700':'500'}">${esc(title)}</text>${n.link?`<circle cx="158" cy="10" r="5" fill="#2dbe9a"/>`:''}</g>`;}).join('');
  return edges+cards;
}
function updateViewBox() {
  const svg=document.getElementById('map-svg'); if(!svg) return;
  const rect=svg.getBoundingClientRect(), w=rect.width/state.zoom, h=rect.height/state.zoom;
  svg.setAttribute('viewBox',`${state.panX-w/2} ${state.panY-h/2} ${w} ${h}`);
  const label=document.getElementById('zoom-label'); if(label) label.textContent=`${Math.round(state.zoom*100)}%`;
}
function renderOutline() {
  const root=nodes().find(n=>!n.parentId); if(!root) return '';
  function row(n,depth=0){const children=childNodes(n.id);return `<li><button class="outline-node ${n.id===state.selected?'selected':''} ${depth===0?'root-row':''}" data-id="${n.id}"><span class="color-preview" style="background:${esc(n.color||'#fff')}"></span>${esc(n.title)}${n.assignee?`<span class="node-meta">${esc(n.assignee)}</span>`:''}</button>${children.length?`<ul>${children.map(x=>row(x,depth+1)).join('')}</ul>`:''}</li>`;}
  return `<div class="outline"><ul>${row(root)}</ul></div>`;
}
function renderEditor() {
  const selected=node(state.selected)||nodes()[0];
  const readonly=state.readonly;
  app.innerHTML=`<div class="editor"><header class="editor-header"><button id="back-home" class="btn flat small">← Mapas</button>${brand()}<input id="map-title" class="editor-title" value="${esc(state.map.title)}" aria-label="Nome do mapa" ${readonly?'readonly':''}><span class="spacer"></span><span id="save-state" class="save-state">${readonly?'Somente leitura':state.dirty?'Alterações pendentes':'Salvo'}</span>${readonly?'':`<button id="copy-map" class="btn small">Copiar link</button><button id="export" class="btn small">↓ PNG</button><button id="share" class="btn primary small">Compartilhar</button>`}</header>${readonly?'<div class="readonly-banner">Visualização pública · somente leitura</div>':''}<div class="editor-main"><div class="workspace" id="workspace">${state.view==='map'?`<svg id="map-svg" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Mapa mental">${svgMarkup()}</svg>`:renderOutline()}${readonly?'':`<div class="toolbox floating"><button id="add-child" class="btn small">＋ Tópico</button><button id="add-sibling" class="btn small">＋ Mesmo nível</button><button id="delete-node" class="btn small danger" ${selected?.parentId?'':'disabled'}>Excluir</button></div>`}<div class="view-tools floating"><button id="view-map" class="btn small ${state.view==='map'?'active':''}">Mapa</button><button id="view-outline" class="btn small ${state.view==='outline'?'active':''}">Tópicos</button></div>${state.view==='map'?`<div class="zoom-tools floating"><button id="zoom-out" class="btn small">−</button><span id="zoom-label" class="tiny muted">100%</span><button id="zoom-in" class="btn small">＋</button><button id="zoom-reset" class="btn small">Centralizar</button></div>`:''}</div><aside class="side-panel"><h2>${readonly?'Detalhes do tópico':'Editar tópico'}</h2>${selected?`<div class="field"><label for="topic-title">Texto</label><input id="topic-title" value="${esc(selected.title)}" ${readonly?'readonly':''}></div><div class="field"><label for="topic-color">Cor</label><input id="topic-color" type="color" value="${esc(selected.color||'#ffffff')}" ${readonly?'disabled':''}></div><label class="check field"><input id="topic-bold" type="checkbox" ${selected.bold?'checked':''} ${readonly?'disabled':''}> Negrito</label><div class="field"><label for="topic-link">Link</label><input id="topic-link" type="url" placeholder="https://" value="${esc(selected.link||'')}" ${readonly?'readonly':''}></div><div class="field"><label for="topic-assignee">Responsável</label><input id="topic-assignee" placeholder="Nome ou e-mail" value="${esc(selected.assignee||'')}" ${readonly?'readonly':''}></div>${selected.link?`<a href="${esc(safeUrl(selected.link))}" target="_blank" rel="noopener noreferrer">Abrir link ↗</a>`:''}`:''}${!readonly&&state.map.public_token?`<hr><button id="disable-share" class="btn danger small">Desativar link público</button>`:''}</aside></div></div>`;
  document.getElementById('back-home').onclick=()=>hash('home');
  document.getElementById('view-map').onclick=()=>{state.view='map';renderEditor();};
  document.getElementById('view-outline').onclick=()=>{state.view='outline';renderEditor();};
  document.querySelectorAll('.outline-node[data-id]').forEach(el=>el.onclick=()=>select(el.dataset.id));
  if(state.view==='map'){
    updateViewBox(); const svg=document.getElementById('map-svg');
    svg.onclick=e=>{const selected=e.target.closest('.node');if(selected)select(selected.dataset.id);};
    svg.onpointerdown=e=>{if(e.target.closest('.node'))return;pointer={x:e.clientX,y:e.clientY};svg.setPointerCapture(e.pointerId);svg.classList.add('dragging');};
    svg.onpointermove=e=>{if(!pointer)return;state.panX-=(e.clientX-pointer.x)/state.zoom;state.panY-=(e.clientY-pointer.y)/state.zoom;pointer={x:e.clientX,y:e.clientY};updateViewBox();};
    svg.onpointerup=()=>{pointer=null;svg.classList.remove('dragging');};
    svg.onwheel=e=>{e.preventDefault();state.zoom=Math.max(.35,Math.min(2.5,state.zoom*(e.deltaY<0?1.1:.9)));updateViewBox();};
    document.getElementById('zoom-in').onclick=()=>{state.zoom=Math.min(2.5,state.zoom*1.2);updateViewBox();};
    document.getElementById('zoom-out').onclick=()=>{state.zoom=Math.max(.35,state.zoom/1.2);updateViewBox();};
    document.getElementById('zoom-reset').onclick=()=>{state.zoom=1;state.panX=0;state.panY=0;updateViewBox();};
  }
  if(!readonly){
    document.getElementById('map-title').oninput=e=>{state.map.title=e.target.value;markDirty();};
    document.getElementById('add-child').onclick=addChild;document.getElementById('add-sibling').onclick=addSibling;document.getElementById('delete-node').onclick=deleteNode;
    document.getElementById('copy-map').onclick=()=>copy(mapUrl());document.getElementById('share').onclick=share;document.getElementById('export').onclick=exportPng;
    document.getElementById('disable-share')?.addEventListener('click',disableShare);
    for(const [id,key,kind] of [['topic-title','title','input'],['topic-color','color','input'],['topic-bold','bold','change'],['topic-link','link','change'],['topic-assignee','assignee','change']]){
      document.getElementById(id)?.addEventListener(kind,e=>{const n=node(state.selected);if(!n)return;n[key]=key==='bold'?e.target.checked:e.target.value;if(key==='title'||key==='color'||key==='bold'){const svg=document.getElementById('map-svg');if(svg)svg.innerHTML=svgMarkup();}markDirty();});
    }
  }
}
function safeUrl(value){try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)?url.href:'#';}catch{return '#';}}
async function exportPng(){
  if(state.view==='outline') { exportOutlinePng(); return; }
  const positions=layout(), values=[...positions.values()]; if(!values.length)return;
  const minX=Math.min(...values.map(p=>p.x))-120,maxX=Math.max(...values.map(p=>p.x))+120,minY=Math.min(...values.map(p=>p.y))-80,maxY=Math.max(...values.map(p=>p.y))+80;
  const width=Math.max(400,maxX-minX),height=Math.max(250,maxY-minY);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}"><rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="#fafbfe"/>${svgMarkup()}</svg>`;
  const blob=new Blob([svg],{type:'image/svg+xml;charset=utf-8'}),url=URL.createObjectURL(blob),image=new Image();
  image.onload=()=>{const canvas=document.createElement('canvas');canvas.width=width*2;canvas.height=height*2;const ctx=canvas.getContext('2d');ctx.scale(2,2);ctx.drawImage(image,0,0);URL.revokeObjectURL(url);const a=document.createElement('a');a.href=canvas.toDataURL('image/png');a.download=(state.map.title||'mapa').replace(/[\\/:*?"<>|]/g,'-')+'.png';a.click();};
  image.onerror=()=>{URL.revokeObjectURL(url);toast('Não foi possível gerar o PNG.');};image.src=url;
}
function exportOutlinePng(){
  const rows=[]; const root=nodes().find(n=>!n.parentId); if(!root)return;
  function walk(n,depth){rows.push({n,depth});childNodes(n.id).forEach(c=>walk(c,depth+1));} walk(root,0);
  const width=1000,height=Math.max(220,rows.length*53+55),canvas=document.createElement('canvas');canvas.width=width*2;canvas.height=height*2;
  const ctx=canvas.getContext('2d');ctx.scale(2,2);ctx.fillStyle='#fafbfe';ctx.fillRect(0,0,width,height);
  rows.forEach(({n,depth},i)=>{const y=40+i*53,x=36+depth*34;ctx.fillStyle=n.color||'#fff';ctx.fillRect(x,y-21,8,34);ctx.fillStyle='#25304a';ctx.font=`${n.bold?'700':'500'} ${depth?16:21}px system-ui`;ctx.fillText(n.title,x+22,y,Math.max(100,width-x-60));if(n.assignee){ctx.fillStyle='#778198';ctx.font='12px system-ui';ctx.fillText(n.assignee,x+22,y+17,Math.max(100,width-x-60));}});
  const a=document.createElement('a');a.href=canvas.toDataURL('image/png');a.download=(state.map.title||'topicos').replace(/[\\/:*?"<>|]/g,'-')+'.png';a.click();
}
async function navigate(){
  if(state.conflict && !state.readonly && state.map && !confirm('Há alterações sem salvar devido a um conflito. Sair deste mapa?')) { history.replaceState(null,'',`#/map/${state.map.id}`); return; }
  clearTimeout(saveTimer); if(state.dirty&&!state.readonly) await saveMap();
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
navigate().catch(error=>{renderLogin(error.message);});

