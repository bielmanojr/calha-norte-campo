'use strict';
// Calha Norte · Serviços em campo
const PRI = {
  'P1 · Crítica': { c: '#c62828', t: '#fff', k: 'p1', n: 'Crítica' },
  'P2 · Alta': { c: '#e8711a', t: '#fff', k: 'p2', n: 'Alta' },
  'P3 · Média': { c: '#e6b417', t: '#1f2a26', k: 'p3', n: 'Média' },
  'P4 · Baixa': { c: '#2f6db3', t: '#fff', k: 'p4', n: 'Baixa' },
  'A validar': { c: '#7b8580', t: '#fff', k: 'pv', n: 'A validar' },
};
const ORDER = ['P1 · Crítica', 'P2 · Alta', 'P3 · Média', 'P4 · Baixa'];
const GREEN = '#2e9e5b', TEAL = '#21533C';
const TAGU = 0.767; // etiquetas do mapa geral em escala fixa (mesmo arranjo do PDF)
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
let D = null, ST = {}, NAME = '', REV = 'base';
let FILTRO = (() => { try { return localStorage.getItem('cn_filtro') || 'todos'; } catch { return 'todos'; } })();
let BUSCA = '';
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const svgCache = {};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pri = p => PRI[p] || PRI['A validar'];
const fmt = iso => { try { return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return iso; } };

// ---------- dados e situação ----------
const mapById = id => D.maps.find(m => m.id === id);
const svc = id => D.services[id];
const svcDone = id => (ST[id] ? !!ST[id].done : svc(id).statusCadastro === 'Concluído');
const pointDone = p => p.services.every(svcDone);
function pointPrio(p) {
  const pend = p.services.filter(s => !svcDone(s)).map(s => svc(s).priority);
  if (!pend.length) return null;
  const known = pend.filter(x => ORDER.includes(x));
  return known.length ? known.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0] : 'A validar';
}
const pointColor = p => { const pr = pointPrio(p); return pr ? pri(pr) : { c: GREEN, t: '#fff', k: 'ok', n: 'Concluído' }; };
const pointTitle = p => (p.name ? p.name + ' · ' : '') + svc(p.services[0]).title + (p.services.length > 1 ? ` + ${p.services.length - 1} serviço` : '');
function mapProgress(ids) {
  let t = 0, d = 0;
  ids.forEach(id => mapById(id).points.forEach(p => { t++; if (pointDone(p)) d++; }));
  return { t, d };
}

// ---------- rede ----------
async function api(path, opt) {
  const r = await fetch(path, opt);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function loadDados() {
  try {
    const r = await fetch('/api/dados', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    REV = r.headers.get('x-rev') || 'base';
    return await r.json();
  } catch (e) { REV = 'base'; return fetch('dados.json').then(r => r.json()); }
}
async function loadStatus() {
  try {
    const resp = await fetch('/api/status', { cache: 'no-store' });
    if (!resp.ok) throw new Error(resp.status);
    const rows = await resp.json();
    const rev = resp.headers.get('x-rev');
    if (rev && rev !== REV && !location.hash.startsWith('#/editar')) { D = await loadDados(); ST = {}; }
    const m = {}; rows.forEach(r => { m[r.sid] = { done: !!r.done, by: r.nome, at: r.quando, foto: r.foto || null }; });
    const changed = JSON.stringify(m) !== JSON.stringify(ST);
    ST = m; if (changed && !(document.activeElement && document.activeElement.id === 'q')) render();
  } catch (e) { /* sem conexão: mantém o último estado */ }
}
async function shrinkImage(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  let q = 0.8, blob;
  do { blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q)); q -= 0.1; } while (blob.size > 1300000 && q > 0.35);
  return { blob, w: c.width, h: c.height };
}

// Concluir exige uma foto do serviço pronto; desfazer apaga a foto e volta a pendente.
let PROOF = null;
async function setDone(sid, done) {
  if (!NAME) { askName(false); return; }
  if (done) { pickProof(sid); return; }
  const prev = ST[sid];
  ST[sid] = { done: false, by: NAME, at: new Date().toISOString(), foto: null };
  render();
  try {
    await api('/api/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sid, done: false, nome: NAME }) });
    toast('Marcação desfeita. A foto de comprovação foi apagada.');
  } catch (e) {
    if (prev) ST[sid] = prev; else delete ST[sid];
    render(); toast('Não foi possível salvar. Verifique a internet e tente de novo.');
  }
}
function pickProof(sid) {
  const inp = $('#proofInput'); inp.value = '';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    try { const img = await shrinkImage(f); PROOF = { sid, ...img, url: URL.createObjectURL(img.blob) }; showProof(); }
    catch (e) { toast('Não foi possível abrir a foto. Tente de novo.'); }
  };
  inp.click();
}
function showProof() {
  const box = $('#proof'); $('#proofImg').src = PROOF.url; $('#proofTitle').textContent = svc(PROOF.sid).title;
  $('#proofMsg').textContent = ''; $('#proofOk').disabled = false; $('#proofOk').textContent = 'Confirmar conclusão';
  box.hidden = false; lockScroll(true);
}
function closeProof() { $('#proof').hidden = true; lockScroll(false); if (PROOF) URL.revokeObjectURL(PROOF.url); PROOF = null; }
$('#proofCancel').onclick = closeProof;
$('#proofRetake').onclick = () => { const sid = PROOF.sid; closeProof(); pickProof(sid); };
$('#proofOk').onclick = async () => {
  const P = PROOF; if (!P) return;
  const btn = $('#proofOk'); btn.disabled = true; btn.textContent = 'Enviando foto…';
  try {
    const fd = new FormData(); fd.append('sid', P.sid); fd.append('nome', NAME); fd.append('foto', P.blob, 'comprovante.jpg');
    const r = await fetch('/api/check', { method: 'POST', body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || r.status);
    ST[P.sid] = { done: true, by: NAME, at: j.quando, foto: j.foto };
    closeProof(); render(); toast('Concluído com foto ✓');
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Tentar de novo';
    $('#proofMsg').textContent = 'Não foi possível enviar. Verifique a internet.';
  }
};

// ---------- interface comum ----------
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }
function topbar() {
  const all = D.maps.flatMap(m => m.points); const d = all.filter(pointDone).length;
  $('#prog').textContent = `${d} de ${all.length} pontos concluídos`;
  $('#progbar').style.width = (all.length ? 100 * d / all.length : 0) + '%';
  $('#who').textContent = NAME ? '👤 ' + NAME : 'Entrar';
}
function legend() {
  return `<div class="legend">${Object.values(PRI).map(p => `<span><i style="background:${p.c}"></i>${p.n}</span>`).join('')}<span><i style="background:${GREEN}"></i>Concluído</span></div>`;
}
function dotHtml(p) { const c = pointColor(p); return `<span class="dot ${c.k}" style="background:${c.c}">${p.n}</span>`; }
function chip(prio) { const p = pri(prio); return `<span class="chip ${p.k}" style="background:${p.c}">${p.n}</span>`; }
async function getSvg(file) {
  if (!svgCache[file]) svgCache[file] = fetch(file).then(r => r.text());
  return svgCache[file];
}
const NS = 'http://www.w3.org/2000/svg';
function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e); return e;
}
function ppu(svg, m) { const w = svg.getBoundingClientRect().width || 1; return w / m.viewBox[2]; }

async function mountMap(box, m, draw) {
  box.innerHTML = await getSvg(m.svg);
  const svg = box.querySelector('svg');
  const ratio = m.viewBox[2] / m.viewBox[3];
  if (!box.classList.contains('mini')) {
    if (m.id === 'modelo-porto') { box.classList.add('wide'); box.style.setProperty('--minw', '1050px'); }
    else if (ratio > 1.7) { box.classList.add('wide'); box.style.setProperty('--minw', Math.round(Math.min(900, 330 * ratio)) + 'px'); }
  }
  const layer = el('g', { class: 'overlay' }, svg);
  const paint = () => { layer.innerHTML = ''; draw(layer, ppu(svg, m)); };
  requestAnimationFrame(paint);
  svg.addEventListener('click', ev => { const g = ev.target.closest('[data-go]'); if (g && g.getAttribute('data-go')) location.hash = g.getAttribute('data-go'); });
  box._paint = paint;
}

function drawPoint(layer, p, x, y, r, go, opts = {}) {
  const c = pointColor(p);
  const g = el('g', { class: 'pt', 'data-go': go }, layer);
  if (opts.ring) el('circle', { cx: x, cy: y, r: r * 1.55, fill: 'none', stroke: c.c, 'stroke-width': r * 0.22 }, g);
  el('circle', { cx: x, cy: y, r: r * 1.35, fill: 'transparent' }, g); // área de toque
  el('circle', { cx: x, cy: y, r, fill: c.c, stroke: '#fff', 'stroke-width': r * 0.16 }, g);
  const t = el('text', { x, y: y + r * 0.37, 'text-anchor': 'middle', 'font-size': r * 1.05, fill: c.t }, g);
  t.textContent = p.n;
}

function drawTag(layer, { ax, ay, tx, ty, align, num, label, color, go, u }) {
  const fs = 12.5 / u, h = 24 / u, bw = 24 / u, pad = 7 / u;
  const g = el('g', { class: 'clk', 'data-go': go }, layer);
  const txt = el('text', { class: 'tagtxt', 'font-size': fs }, g); txt.textContent = label;
  const tw = txt.getComputedTextLength() + bw + pad * 2;
  const x0 = align === 'c' ? tx - tw / 2 : align === 'r' ? tx - tw : tx, y0 = ty - h / 2;
  const ex = Math.min(Math.max(ax, x0), x0 + tw), ey = Math.min(Math.max(ay, y0), y0 + h);
  const line = el('line', { x1: ax, y1: ay, x2: ex, y2: ey, stroke: color, 'stroke-width': 1.3 / u });
  g.insertBefore(line, txt);
  const dot = el('circle', { cx: ax, cy: ay, r: 4 / u, fill: color, stroke: '#fff', 'stroke-width': 1.2 / u }); g.insertBefore(dot, txt);
  const rect = el('rect', { x: x0, y: y0, width: tw, height: h, rx: 5 / u, fill: '#fff', stroke: color, 'stroke-width': 1.4 / u }); g.insertBefore(rect, txt);
  const badge = el('rect', { x: x0, y: y0, width: bw, height: h, rx: 5 / u, fill: color }); g.insertBefore(badge, txt);
  const n = el('text', { class: 'tagn', x: x0 + bw / 2, y: y0 + h / 2 + fs * 0.36, 'text-anchor': 'middle', 'font-size': fs }, g); n.textContent = num;
  txt.setAttribute('x', x0 + bw + pad); txt.setAttribute('y', y0 + h / 2 + fs * 0.36);
}

// ---------- telas ----------
async function viewHome() {
  const m = mapById('modelo-porto');
  app.innerHTML = `
    <h1>Mapa geral do porto</h1>
    <div class="search"><input id="q" type="search" placeholder="Buscar serviço, local ou número…" value="${esc(BUSCA)}" autocomplete="off" aria-label="Buscar serviço"></div>
    <div id="results"></div>
    <div id="homeBody">
    <p class="sub">Toque no nome da construção para abrir a planta. Toque no número para abrir o serviço.</p>
    <div class="mapbox" id="mbox"></div>
    <p class="hint">Arraste o mapa para o lado para ver tudo. Use dois dedos para aproximar.</p>
    ${legend()}
    <h2 class="sec">Construções</h2>
    <div class="grid">${D.buildings.map(b => {
      const pr = mapProgress(b.plans);
      return `<a class="card" href="#/m/${b.plans[0]}"><span class="num">${b.n}</span><span style="flex:1;min-width:0"><div class="t">${esc(b.name)}</div>
        <div class="s">${pr.d}/${pr.t} pontos concluídos${b.plans.length > 1 ? ' · 2 pavimentos' : ''}</div><div class="bar"><b style="width:${pr.t ? 100 * pr.d / pr.t : 0}%"></b></div></span><span class="go">›</span></a>`;
    }).join('')}</div>
    <div class="sechead"><h2 class="sec">Pontos no pátio</h2>${filterBar()}</div>
    <div id="yard">${listHtml(m, m.points)}</div>
    <div class="row" style="margin-top:18px"><a class="btn" href="#/relatorio">🔒 Relatório e histórico</a><a class="btn" href="#/editar">🔒 Alterações</a></div>
    <p class="foot">${esc(D.versao)} · prioridades preliminares, sujeitas à validação técnica.</p>
    </div>`;
  const showResults = () => {
    const box = $('#results'), body = $('#homeBody');
    if (!BUSCA.trim()) { box.innerHTML = ''; body.hidden = false; return; }
    const found = applyFilter(searchPoints(BUSCA));
    body.hidden = true;
    box.innerHTML = `<div class="sechead"><h2 class="sec">${found.length} resultado${found.length === 1 ? '' : 's'}</h2>${filterBar()}</div>
      ${found.length ? `<div class="list two">${sortPoints(found).map(p => pointCard(mapOf(p), p, true)).join('')}</div>` : '<div class="empty">Nada encontrado. Tente outra palavra, como "calçada", "pintura" ou o nome do local.</div>'}`;
    wireFilters(() => showResults());
  };
  $('#q').addEventListener('input', e => { BUSCA = e.target.value; showResults(); });
  const refYard = () => { $('#yard').innerHTML = listHtml(m, m.points); app.querySelectorAll('[data-filtro]').forEach(b => { b.classList.toggle('on', b.dataset.filtro === FILTRO); b.setAttribute('aria-pressed', b.dataset.filtro === FILTRO); }); };
  wireFilters(refYard);
  showResults();
  await mountMap($('#mbox'), m, (layer, u) => {
    D.buildings.forEach(b => {
      const [kind, g] = b.foot;
      const go = '#/m/' + b.plans[0];
      if (kind === 'rect') el('rect', { x: g[0] - 4, y: g[1] - 4, width: g[2] + 8, height: g[3] + 8, fill: 'transparent', class: 'clk', 'data-go': go }, layer);
      else el('circle', { cx: g[0], cy: g[1], r: g[2] + 4, fill: 'transparent', class: 'clk', 'data-go': go }, layer);
      drawTag(layer, { ax: b.anchor[0], ay: b.anchor[1], tx: b.tag[0], ty: b.tag[1], align: b.tag[2], num: b.n,
        label: b.name + (b.plans.length > 1 ? ' · 2 pav.' : ''), color: TEAL, go, u: TAGU });
    });
    m.points.forEach(p => {
      const c = pointColor(p);
      const [tx, ty] = p.tag || [p.x + 40, p.y - 30];
      drawTag(layer, { ax: p.x, ay: p.y, tx, ty, align: 'c', num: p.n, label: p.name || svc(p.services[0]).title.slice(0, 26), color: c.c, go: `#/p/${m.id}/${p.n}`, u: TAGU });
    });
  });
}

function applyFilter(pts) {
  if (FILTRO === 'pendentes') return pts.filter(p => !pointDone(p));
  if (FILTRO === 'concluidos') return pts.filter(pointDone);
  return pts;
}
function filterBar(total) {
  const opts = [['todos', 'Todos'], ['pendentes', 'Pendentes'], ['concluidos', 'Concluídos']];
  return `<div class="seg" role="group" aria-label="Filtrar pontos">${opts.map(([k, l]) => `<button type="button" data-filtro="${k}" class="${FILTRO === k ? 'on' : ''}" aria-pressed="${FILTRO === k}">${l}</button>`).join('')}</div>`;
}
function listHtml(m, pts, where) {
  const shown = sortPoints(applyFilter(pts));
  if (!shown.length) return `<div class="empty">${FILTRO === 'pendentes' ? 'Nenhum ponto pendente aqui.' : FILTRO === 'concluidos' ? 'Nenhum ponto concluído aqui ainda.' : 'Nenhum ponto.'}</div>`;
  return `<div class="list two">${shown.map(p => pointCard(m || mapOf(p), p, where)).join('')}</div>`;
}
const mapOf = p => D.maps.find(m => m.points.includes(p));
function whereOf(m) {
  if (m.id === 'modelo-porto') return 'Pátio';
  const b = D.buildings.find(x => x.id === m.building); return b.name + (m.floor ? ' · ' + m.floor : '');
}
function searchPoints(q) {
  const terms = norm(q).split(/\s+/).filter(Boolean); if (!terms.length) return [];
  const out = [];
  D.maps.forEach(m => m.points.forEach(p => {
    const hay = norm([whereOf(m), 'ponto ' + p.n, p.name, ...p.services.flatMap(s => { const v = svc(s); return [v.title, v.body, v.obs, v.code, ...v.comps]; })].join(' '));
    if (terms.every(t => hay.includes(t))) out.push(p);
  }));
  return out;
}
function wireFilters(rerender) {
  app.querySelectorAll('[data-filtro]').forEach(b => b.onclick = () => {
    FILTRO = b.dataset.filtro; try { localStorage.setItem('cn_filtro', FILTRO); } catch {}
    rerender();
  });
}
function sortPoints(pts) { return [...pts].sort((x, y) => (pointDone(x) - pointDone(y)) || (x.n - y.n)); }
function pointCard(m, p, where) {
  const pr = pointPrio(p);
  const st = pointDone(p) ? (() => { const last = p.services.map(s => ST[s]).filter(Boolean).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
    return `<span class="ok">Concluído</span>${last && last.by ? ' · ' + esc(last.by) : ''}`; })() : esc(pri(pr).n);
  return `<a class="card${pointDone(p) ? ' is-done' : ''}" href="#/p/${m.id}/${p.n}">${dotHtml(p)}<span style="flex:1;min-width:0"><div class="t">${esc(pointTitle(p))}</div><div class="s">${where ? esc(whereOf(m)) + ' · Ponto ' + p.n + ' · ' : ''}${st}</div></span><span class="go">›</span></a>`;
}

function crumbsFor(m, extra) {
  const b = D.buildings.find(x => x.id === m.building);
  const parts = [`<a href="#/">Mapa geral</a>`];
  if (b) parts.push(`<a href="#/m/${m.id}">${esc(b.name)}${m.floor ? ' · ' + esc(m.floor) : ''}</a>`);
  if (extra) parts.push(extra);
  return `<div class="crumbs">${parts.join(' › ')}</div>`;
}

async function viewPlan(mid) {
  const m = mapById(mid); if (!m) return viewHome();
  if (m.id === 'modelo-porto') return viewHome();
  const b = D.buildings.find(x => x.id === m.building);
  const tabs = b.plans.length > 1 ? `<div class="tabs">${b.plans.map(pid => { const o = mapById(pid);
    return `<a class="tab ${pid === mid ? 'on' : ''}" href="#/m/${pid}">${esc(o.floor)}</a>`; }).join('')}</div>` : '';
  const pr = mapProgress([mid]);
  app.innerHTML = `
    ${crumbsFor(m)}
    <h1>${esc(m.title)}</h1>
    <p class="sub">${pr.d}/${pr.t} pontos concluídos · toque no número para abrir o serviço.</p>
    ${tabs}
    <div class="mapbox plan" id="mbox"></div>
    ${m.viewBox[2] / m.viewBox[3] > 1.7 ? '<p class="hint only-m">Arraste a planta para o lado para ver tudo.</p>' : ''}
    ${legend()}
    <div class="sechead"><h2 class="sec">Pontos desta planta (${m.points.length})</h2>${filterBar()}</div>
    <div id="plist">${listHtml(m, m.points)}</div>
    <div class="row" style="margin-top:14px"><a class="btn" href="#/">‹ Mapa geral</a></div>`;
  const refilter = () => { $('#plist').innerHTML = listHtml(m, m.points); app.querySelectorAll('[data-filtro]').forEach(b => { b.classList.toggle('on', b.dataset.filtro === FILTRO); b.setAttribute('aria-pressed', b.dataset.filtro === FILTRO); }); };
  wireFilters(refilter);
  await mountMap($('#mbox'), m, (layer, u) => {
    [...m.points].sort((a, b) => b.n - a.n).forEach(p => drawPoint(layer, p, p.x, p.y, 14 / u, `#/p/${m.id}/${p.n}`));
  });
}

async function viewPoint(mid, n) {
  const m = mapById(mid); const p = m && m.points.find(x => x.n === +n);
  if (!p) return viewPlan(mid);
  const idx = m.points.indexOf(p), prev = m.points[idx - 1], next = m.points[idx + 1];
  const back = m.id === 'modelo-porto' ? '#/' : `#/m/${m.id}`;
  const where = m.id === 'modelo-porto' ? 'Pátio · mapa geral' : m.title;
  const multi = p.services.length > 1;
  const svcHtml = p.services.map((sid, i) => {
    const s = svc(sid); const st = ST[sid]; const done = svcDone(sid);
    const sections = [s.body && ['O que fazer', s.body], ...s.comps.map(c => ['Complemento', c]), s.obs && ['Observação', s.obs]].filter(Boolean);
    let action;
    if (done) {
      const who = st && st.by ? `por <b>${esc(st.by)}</b> em ${fmt(st.at)}` : 'no cadastro';
      const ph = st && st.foto ? `<button type="button" class="proofthumb" data-photo="/api/fotos/${esc(st.foto)}" aria-label="Ver foto de comprovação"><img src="/api/fotos/${esc(st.foto)}" alt="Foto de comprovação"><span>Foto de comprovação</span></button>` : '';
      action = `<div class="donebox">✓ Concluído ${who}${ph}</div><div class="row"><button class="btn" data-undo="${sid}">Desfazer</button></div>`;
    } else action = `<div class="row"><button class="btn primary big" data-done="${sid}">📷 Concluir com foto</button></div><p class="hint">Para concluir, tire uma foto do serviço pronto.</p>`;
    return `<div class="svc">${multi ? `<div class="crumbs">Serviço ${i + 1} de ${p.services.length}</div>` : ''}${chip(s.priority)}
      <h3>${esc(s.title)}</h3>${sections.map(([h, t]) => `<div class="lbl">${h}</div><p>${esc(t)}</p>`).join('')}${action}</div>`;
  }).join('');
  const photos = p.services.flatMap(sid => svc(sid).photos.map(ph => ({ ...ph, sid })));
  app.innerHTML = `
    ${crumbsFor(m, 'Ponto ' + p.n)}
    <h1>Ponto ${p.n}${p.name ? ' · ' + esc(p.name) : ''} ${pointDone(p) ? '<span class="state ok">Concluído</span>' : '<span class="state">Pendente</span>'}</h1>
    <p class="sub">${esc(where)}</p>
    <div class="row"><a class="btn" href="${back}">‹ Voltar ${m.id === 'modelo-porto' ? 'ao mapa geral' : 'à planta'}</a>${m.id !== 'modelo-porto' ? '<a class="btn" href="#/">Mapa geral</a>' : ''}</div>
    <div class="layout point">
      <div class="a-svc">${svcHtml}</div>
      <div class="a-fotos"><h2 class="sec" style="margin-top:0">Fotos (${photos.length})</h2>
        ${photos.length ? `<button type="button" class="hero" data-photo="${esc(photos[0].src)}" aria-label="Ampliar foto 1"><img src="${esc(photos[0].src)}" alt="Foto 1"></button>
        ${photos.length > 1 ? `<div class="photos">${photos.slice(1).map((ph, i) => `<button type="button" data-photo="${esc(ph.src)}" aria-label="Ampliar foto ${i + 2}"><img loading="lazy" src="${esc(ph.src)}" alt="Foto ${i + 2}"></button>`).join('')}</div>` : ''}
        <p class="hint">Toque na foto para ampliar.</p>` : '<div class="empty">Sem foto vinculada.</div>'}
      </div>
      <div class="a-mapa"><h2 class="sec" style="margin-top:0">Onde fica</h2><div class="mapbox mini" id="mbox"></div><p class="hint">Ponto ${p.n} destacado. Toque nele para voltar ${m.id === 'modelo-porto' ? 'ao mapa geral' : 'à planta'}.</p></div>
    </div>
    <div class="row" style="margin-top:14px;justify-content:space-between">
      ${prev ? `<a class="btn" href="#/p/${m.id}/${prev.n}">‹ Ponto ${prev.n}</a>` : '<span></span>'}
      ${next ? `<a class="btn" href="#/p/${m.id}/${next.n}">Ponto ${next.n} ›</a>` : ''}
    </div>`;
  app.querySelectorAll('[data-done]').forEach(b => b.onclick = () => setDone(b.dataset.done, true));
  app.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => { if (confirm('Desfazer a conclusão? A foto de comprovação será apagada e o serviço volta a ficar pendente.')) setDone(b.dataset.undo, false); });
  app.querySelectorAll('[data-photo]').forEach(b => b.onclick = () => openPhoto(b.dataset.photo));
  await mountMap($('#mbox'), m, (layer, u) => {
    m.points.filter(o => o !== p).forEach(o => el('circle', { cx: o.x, cy: o.y, r: 5 / u, fill: '#b8c0bb' }, layer));
    drawPoint(layer, p, p.x, p.y, 13 / u, back, { ring: true });
  });
}

let HDIAS = '31';
let SENHA = (() => { try { return sessionStorage.getItem('cn_rel') || ''; } catch { return ''; } })();
function viewReportLogin(msg, after, titulo) {
  after = after || viewReport; titulo = titulo || 'Relatório e histórico';
  app.innerHTML = `
    <div class="crumbs"><a href="#/">Mapa geral</a> › ${esc(titulo)}</div>
    <h1>${esc(titulo)}</h1>
    <form class="lock" id="relForm">
      <div class="lock-ic" aria-hidden="true">🔒</div>
      <p>Área restrita. Digite a senha do administrador.</p>
      <input id="relSenha" type="password" autocomplete="current-password" placeholder="Senha" required>
      ${msg ? `<p class="err">${esc(msg)}</p>` : ''}
      <button class="btn primary big" type="submit">Entrar</button>
    </form>`;
  setTimeout(() => $('#relSenha') && $('#relSenha').focus(), 50);
  $('#relForm').onsubmit = async e => {
    e.preventDefault();
    const btn = $('#relForm button'); btn.disabled = true; btn.textContent = 'Conferindo…';
    const senha = $('#relSenha').value;
    try {
      const r = await fetch('/api/relatorio/entrar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ senha }) });
      if (r.ok) { SENHA = senha; try { sessionStorage.setItem('cn_rel', senha); } catch {} after(); return; }
      const j = await r.json().catch(() => ({}));
      viewReportLogin(r.status === 401 ? 'Senha incorreta.' : (j.erro || 'Não foi possível entrar.'), after, titulo);
    } catch { viewReportLogin('Sem conexão. Tente de novo.', after, titulo); }
  };
}
function histWhat(h) {
  const s = h.sid && D.services[h.sid];
  return h.acao === 'entrada' ? 'Entrou no site' : h.acao === 'alterou' ? 'Alterou o cadastro: ' + (h.sid || '') : (h.acao === 'concluiu' ? 'Marcou concluído: ' : 'Desfez concluído: ') + (s ? s.title : (h.sid || ''));
}
async function viewReport() {
  if (!SENHA) return viewReportLogin();
  app.innerHTML = `<div class="crumbs"><a href="#/">Mapa geral</a> › Relatório</div><h1>Relatório e histórico</h1><p class="sub">Carregando…</p>`;
  let hist = [];
  try {
    await loadStatus();
    const r = await fetch('/api/historico?dias=' + HDIAS, { headers: { 'x-senha': SENHA } });
    if (r.status === 401 || r.status === 503) { SENHA = ''; try { sessionStorage.removeItem('cn_rel'); } catch {} return viewReportLogin('Digite a senha novamente.'); }
    hist = await r.json();
  } catch (e) { toast('Sem conexão para carregar o histórico.'); }
  const rows = [];
  D.maps.forEach(m => m.points.forEach(p => p.services.forEach(sid => {
    const s = svc(sid), st = ST[sid], done = svcDone(sid);
    const b = D.buildings.find(x => x.id === m.building);
    rows.push({ local: m.id === 'modelo-porto' ? 'Pátio' : (b.name + (m.floor ? ' · ' + m.floor : '')), ponto: p.n + (p.name ? ' · ' + p.name : ''),
      codigo: s.code || '', servico: s.title, prioridade: pri(s.priority).n, situacao: done ? 'Concluído' : 'Não concluído',
      por: st && st.done ? st.by : '', quando: st && st.done ? fmt(st.at) : '', foto: st && st.done && st.foto ? '/api/fotos/' + st.foto : '' });
  })));
  const nd = rows.filter(r => r.situacao === 'Concluído').length;
  app.innerHTML = `
    <div class="crumbs"><a href="#/">Mapa geral</a> › Relatório</div>
    <h1>Relatório e histórico</h1>
    <p class="sub">${nd} de ${rows.length} serviços concluídos.</p>
    <div class="row">
      <button class="btn primary" id="csv">Baixar planilha (CSV)</button>
      <button class="btn" id="sair" type="button">Sair do relatório</button>
      <button class="btn" id="cad">Baixar cadastro atualizado (para o HTML)</button>
    </div>
    <h2 class="sec">Situação dos serviços</h2>
    <div class="tblwrap"><table><thead><tr><th>Local</th><th>Ponto</th><th>Serviço</th><th>Prioridade</th><th>Situação</th><th>Quem marcou</th><th>Quando</th><th>Comprovação</th></tr></thead>
    <tbody>${rows.map(r => `<tr><td>${esc(r.local)}</td><td>${esc(r.ponto)}</td><td>${esc(r.servico)}</td><td>${esc(r.prioridade)}</td><td class="${r.situacao === 'Concluído' ? 'ok' : ''}">${r.situacao}</td><td>${esc(r.por)}</td><td>${esc(r.quando)}</td><td>${r.foto ? `<a href="#" data-photo="${esc(r.foto)}">ver foto</a>` : ''}</td></tr>`).join('')}</tbody></table></div>
    <div class="sechead"><h2 class="sec">Histórico (entradas, marcações e alterações)</h2>
      <div class="seg" role="group" aria-label="Período">${[['31', '31 dias'], ['90', '90 dias'], ['tudo', 'Tudo']].map(([k, l]) => `<button type="button" data-dias="${k}" class="${HDIAS === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <p class="hint" style="margin:-2px 2px 8px">Nada é apagado: o registro completo fica guardado. ${hist.length} registro${hist.length === 1 ? '' : 's'} no período.</p>
    ${hist.length ? `<div class="row"><button class="btn" id="histcsv" type="button">Baixar histórico (CSV)</button></div>
    <div class="tblwrap"><table><thead><tr><th>Quando</th><th>Quem</th><th>O que fez</th></tr></thead><tbody>${hist.map(h => `<tr><td>${fmt(h.quando)}</td><td>${esc(h.nome)}</td><td>${esc(histWhat(h))}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhum registro no período.</div>'}`;
  app.querySelectorAll('[data-dias]').forEach(b => b.onclick = () => { HDIAS = b.dataset.dias; viewReport(); });
  const hc = $('#histcsv'); if (hc) hc.onclick = () => {
    const lines = [['Quando', 'Quem', 'O que fez'], ...hist.map(h => [fmt(h.quando), h.nome, histWhat(h)])].map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(';'));
    download(new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `Calha_Norte_Historico_${stamp()}.csv`);
  };
  app.querySelectorAll('[data-photo]').forEach(b => b.onclick = ev => { ev.preventDefault(); openPhoto(b.dataset.photo); });
  $('#sair').onclick = () => { SENHA = ''; try { sessionStorage.removeItem('cn_rel'); } catch {} location.hash = '#/'; };
  $('#csv').onclick = () => {
    const head = ['Local', 'Ponto', 'Código', 'Serviço', 'Prioridade', 'Situação', 'Quem marcou', 'Quando', 'Foto de comprovação'];
    const lines = [head, ...rows.map(r => [r.local, r.ponto, r.codigo, r.servico, r.prioridade, r.situacao, r.por, r.quando, r.foto ? location.origin + r.foto : ''])]
      .map(a => a.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(';'));
    download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `Calha_Norte_Relatorio_${stamp()}.csv`);
  };
  $('#cad').onclick = async () => {
    const btn = $('#cad'); btn.disabled = true; btn.textContent = 'Preparando…';
    try {
      const { cad, resumo } = await exportarCadastro();
      download(new Blob([JSON.stringify(cad)], { type: 'application/json' }), `Calha_Norte_Cadastro_${stamp()}.json`);
      toast(resumo);
    } catch (e) { toast('Não foi possível gerar o cadastro.'); }
    btn.disabled = false; btn.textContent = 'Baixar cadastro atualizado (para o HTML)';
  };
}
const stamp = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 16).replace(/[: ]/g, '-');
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }

function openPhoto(src) { const lb = $('#lightbox'); $('img', lb).src = src; lb.hidden = false; }
$('#lightbox').addEventListener('click', () => { $('#lightbox').hidden = true; });

// ---------- nome (tela de entrada) ----------
function lockScroll(on) {
  document.documentElement.classList.toggle('gate-open', on);
  document.body.classList.toggle('gate-open', on);
}
function askName(animar) {
  const g = $('#gate');
  g.classList.toggle('anim', !!animar && !matchMedia('(prefers-reduced-motion: reduce)').matches);
  g.classList.toggle('static', !animar);
  $('#nameInput').value = NAME;
  $('#gateCancel').hidden = !NAME;
  g.hidden = false; lockScroll(true);
  setTimeout(() => $('#nameInput').focus({ preventScroll: true }), animar ? 2600 : 60);
}
function closeGate() { $('#gate').hidden = true; lockScroll(false); }
$('#nameForm').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('#nameInput').value.trim().replace(/\s+/g, ' ').slice(0, 60); if (!v) return;
  const changed = v !== NAME; NAME = v;
  try { localStorage.setItem('cn_nome', v); } catch {}
  if (changed) { try { sessionStorage.setItem('cn_entrada', ''); } catch {} registerEntry(); }
  $('#nameInput').blur(); closeGate(); topbar();
});
$('#gateCancel').addEventListener('click', closeGate);
$('#gate').addEventListener('touchmove', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); }, { passive: false });
$('#who').addEventListener('click', () => askName(false));
function registerEntry() {
  try { if (sessionStorage.getItem('cn_entrada') === NAME) return; sessionStorage.setItem('cn_entrada', NAME); } catch {}
  fetch('/api/entrada', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nome: NAME }) }).catch(() => {});
}

// ---------- rotas ----------
let rendering = 0;
async function render() {
  if (!D) return;
  topbar();
  const keep = window.scrollY; const h = location.hash.replace(/^#\/?/, '').split('/');
  const token = ++rendering;
  if (h[0] === 'm') await viewPlan(h[1]);
  else if (h[0] === 'p') await viewPoint(h[1], h[2]);
  else if (h[0] === 'relatorio') await viewReport();
  else if (h[0] === 'editar') await viewEditor(h.slice(1));
  else await viewHome();
  if (token === rendering && render._same) window.scrollTo(0, keep);
}
window.addEventListener('hashchange', () => { render._same = false; render().then(() => { window.scrollTo(0, 0); render._same = true; }); });
let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { const b = $('#mbox'); if (b && b._paint) b._paint(); }, 150); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadStatus(); });

(async function init() {
  try { NAME = localStorage.getItem('cn_nome') || ''; } catch {}
  if (!NAME) askName(true);
  D = await loadDados();
  await loadStatus();
  render._same = false; await render(); render._same = true;
  if (NAME) registerEntry();
  setInterval(() => { if (!document.hidden) { render._same = true; loadStatus(); } }, 20000);
})();
