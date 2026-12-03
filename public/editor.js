'use strict';
// Aba "Alterações": incluir, editar, mover e apagar serviços e pontos (protegida pela senha do administrador).
const PRI_RANK = { 'P1 · Crítica': 1, 'P2 · Alta': 2, 'P3 · Média': 3, 'P4 · Baixa': 4, 'A validar': 5 };
let EDMODE = null;   // 'add' | 'move' | null (tela do mapa de edição)
let DRAFT = null;    // ponto em edição (cópia de trabalho)
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const clone = o => JSON.parse(JSON.stringify(o));

function editCrumbs(extra) {
  return `<div class="crumbs"><a href="#/">Mapa geral</a> › <a href="#/editar">Alterações</a>${extra ? ' › ' + extra : ''}</div>`;
}

async function viewEditor(parts) {
  if (!SENHA) return viewReportLogin(null, () => render(), 'Alterações');
  const [k, mid, pid] = parts;
  if (k === 'm') return viewEditMap(mid);
  if (k === 'p') return viewEditPoint(mid, pid);
  if (k === 'novo') return viewEditPoint(mid, null);
  return viewEditHome();
}

function viewEditHome() {
  const card = (m, label, sub) => `<a class="card" href="#/editar/m/${m.id}"><span style="flex:1;min-width:0"><div class="t">${esc(label)}</div><div class="s">${sub}</div></span><span class="go">›</span></a>`;
  const porto = mapById('modelo-porto');
  app.innerHTML = `
    ${editCrumbs()}
    <h1>Alterações</h1>
    <p class="sub">Escolha o mapa. Lá você inclui um ponto novo tocando no lugar, arrasta pontos, edita textos, prioridade e fotos, ou apaga serviços. O que você salvar aparece na hora para a equipe.</p>
    <div class="list two">
      ${card(porto, 'Mapa geral · pátio', porto.points.length + ' pontos')}
      ${D.buildings.flatMap(b => b.plans.map(pid => { const m = mapById(pid); return card(m, m.title, m.points.length + ' pontos'); })).join('')}
    </div>
    <div class="note">Para levar as alterações ao seu HTML, use <b>Relatório → Baixar cadastro atualizado</b> e importe o arquivo no HTML.</div>
    <div class="row"><button class="btn" id="sairEd" type="button">Sair das alterações</button></div>`;
  $('#sairEd').onclick = () => { SENHA = ''; try { sessionStorage.removeItem('cn_rel'); } catch {} location.hash = '#/'; };
}

function svgPoint(svg, ev) {
  const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
  const q = pt.matrixTransform(svg.getScreenCTM().inverse()); return { x: q.x, y: q.y };
}

async function viewEditMap(mid) {
  const m = mapById(mid); if (!m) { location.hash = '#/editar'; return; }
  const modeTxt = EDMODE === 'add' ? 'Toque no mapa no lugar do novo ponto.' : EDMODE === 'move' ? 'Arraste um ponto até o lugar certo. A posição é salva ao soltar.' : 'Toque em um ponto para editar.';
  app.innerHTML = `
    ${editCrumbs(esc(m.title))}
    <h1>${esc(m.title)}</h1>
    <div class="row toolbar">
      <button class="btn ${EDMODE === 'add' ? 'primary' : ''}" id="mAdd" type="button">＋ Novo ponto</button>
      <button class="btn ${EDMODE === 'move' ? 'primary' : ''}" id="mMove" type="button">✥ Mover pontos</button>
    </div>
    <div class="modehint ${EDMODE ? 'on' : ''}">${modeTxt}</div>
    <div class="mapbox plan edit ${EDMODE ? 'mode-' + EDMODE : ''}" id="mbox"></div>
    <h2 class="sec">Pontos (${m.points.length})</h2>
    <div class="list two">${[...m.points].sort((a, b) => a.n - b.n).map(p => `<a class="card" href="#/editar/p/${m.id}/${encodeURIComponent(p.id)}">${dotHtml(p)}<span style="flex:1;min-width:0"><div class="t">${esc(pointTitle(p))}</div><div class="s">${p.services.length} serviço${p.services.length > 1 ? 's' : ''} · editar</div></span><span class="go">›</span></a>`).join('') || '<div class="empty">Nenhum ponto ainda.</div>'}</div>`;
  $('#mAdd').onclick = () => { EDMODE = EDMODE === 'add' ? null : 'add'; viewEditMap(mid); };
  $('#mMove').onclick = () => { EDMODE = EDMODE === 'move' ? null : 'move'; viewEditMap(mid); };
  const box = $('#mbox');
  await mountMap(box, m, (layer, u) => {
    [...m.points].sort((a, b) => b.n - a.n).forEach(p => {
      drawPoint(layer, p, p.x, p.y, 14 / u, EDMODE ? '' : `#/editar/p/${m.id}/${encodeURIComponent(p.id)}`);
      layer.lastChild.setAttribute('data-pid', p.id);
    });
  });
  const svg = box.querySelector('svg');
  if (EDMODE === 'add') {
    svg.addEventListener('click', ev => {
      const q = svgPoint(svg, ev);
      DRAFT = { mid, isNew: true, point: { n: 0, id: 'pt-' + uid(), x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10, services: [] }, services: {}, removed: [] };
      addService(DRAFT);
      EDMODE = null; location.hash = `#/editar/novo/${mid}`;
    });
  }
  if (EDMODE === 'move') {
    let drag = null;
    svg.addEventListener('pointerdown', ev => {
      const g = ev.target.closest('[data-pid]'); if (!g) return;
      ev.preventDefault(); svg.setPointerCapture(ev.pointerId);
      const p = m.points.find(x => x.id === g.getAttribute('data-pid'));
      drag = { g, p, start: svgPoint(svg, ev), moved: false };
      g.classList.add('dragging');
    });
    svg.addEventListener('pointermove', ev => {
      if (!drag) return; ev.preventDefault();
      const q = svgPoint(svg, ev); const dx = q.x - drag.start.x, dy = q.y - drag.start.y;
      drag.moved = drag.moved || Math.hypot(dx, dy) > 2; drag.g.setAttribute('transform', `translate(${dx} ${dy})`);
    });
    const end = async ev => {
      if (!drag) return; const d = drag; drag = null; d.g.classList.remove('dragging');
      if (!d.moved) { d.g.removeAttribute('transform'); return; }
      const q = svgPoint(svg, ev);
      const vb = m.viewBox, x = Math.min(Math.max(q.x, vb[0]), vb[0] + vb[2]), y = Math.min(Math.max(q.y, vb[1]), vb[1] + vb[3]);
      const E = clone(D); const pe = E.maps.find(x2 => x2.id === mid).points.find(x2 => x2.id === d.p.id);
      pe.x = Math.round(x * 10) / 10; pe.y = Math.round(y * 10) / 10; pe.movido = true;
      if (pe.tag) { pe.tag = [pe.tag[0] + (pe.x - d.p.x), pe.tag[1] + (pe.y - d.p.y)]; }
      await salvar(E, `Moveu o ponto ${d.p.n} (${m.title})`, () => viewEditMap(mid));
    };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  }
}

function addService(dr) {
  const sid = 'CAMPO-' + uid();
  dr.services[sid] = { title: '', body: '', comps: [], obs: '', priority: 'A validar', code: '', statusCadastro: 'Não concluído', photos: [], novo: true };
  dr.point.services.push(sid);
  return sid;
}

function viewEditPoint(mid, pid) {
  const m = mapById(mid); if (!m) { location.hash = '#/editar'; return; }
  if (pid !== null) {
    const p = m.points.find(x => x.id === decodeURIComponent(pid));
    if (!p) { location.hash = `#/editar/m/${mid}`; return; }
    if (!DRAFT || DRAFT.isNew || DRAFT.point.id !== p.id) {
      DRAFT = { mid, isNew: false, point: clone(p), services: Object.fromEntries(p.services.map(s => [s, clone(svc(s))])), removed: [] };
    }
  } else if (!DRAFT || !DRAFT.isNew || DRAFT.mid !== mid) { location.hash = `#/editar/m/${mid}`; return; }
  const dr = DRAFT, p = dr.point;
  const opts = Object.keys(PRI_RANK).map(k => `<option value="${esc(k)}">${esc(pri(k).n)}</option>`).join('');
  app.innerHTML = `
    ${editCrumbs(`<a href="#/editar/m/${mid}">${esc(m.title)}</a>`)}
    <h1>${dr.isNew ? 'Novo ponto' : 'Ponto ' + p.n} <span class="sub-inline">· ${esc(whereOf(m))}</span></h1>
    ${mid === 'modelo-porto' ? `<label class="fld"><span>Nome do ponto no mapa (opcional)</span><input id="fName" maxlength="40" value="${esc(p.name || '')}" placeholder="Ex.: Casa de bomba"></label>` : ''}
    <div id="svcs">${p.services.map((sid, i) => svcForm(sid, dr.services[sid], i, p.services.length, opts)).join('')}</div>
    <div class="row"><button class="btn" id="addSvc" type="button">＋ Adicionar outro serviço neste ponto</button></div>
    <div class="savebar">
      <button class="btn primary big" id="salvar" type="button">Salvar</button>
      <a class="btn" href="#/editar/m/${mid}" id="cancelar">Cancelar</a>
      ${dr.isNew ? '' : '<button class="btn danger" id="apagarPt" type="button">Apagar ponto</button>'}
    </div>`;
  p.services.forEach(sid => { const sel = app.querySelector(`[data-f="priority"][data-sid="${sid}"]`); if (sel) sel.value = dr.services[sid].priority; });
  app.querySelectorAll('[data-f]').forEach(inp => inp.addEventListener('input', () => {
    const s = dr.services[inp.dataset.sid]; s[inp.dataset.f] = inp.value; s.editado = true;
  }));
  const fName = $('#fName'); if (fName) fName.oninput = () => { p.name = fName.value.trim() || null; };
  app.querySelectorAll('[data-delph]').forEach(b => b.onclick = () => {
    const [sid, i] = b.dataset.delph.split('|'); dr.services[sid].photos.splice(+i, 1); dr.services[sid].fotosEditadas = true; dr.services[sid].editado = true; viewEditPoint(mid, dr.isNew ? null : encodeURIComponent(p.id));
  });
  app.querySelectorAll('[data-addph]').forEach(inp => inp.onchange = () => uploadPhotos(inp, dr, inp.dataset.addph, mid));
  app.querySelectorAll('[data-delsvc]').forEach(b => b.onclick = () => {
    const sid = b.dataset.delsvc;
    if (!confirm('Tirar este serviço do ponto? Ele deixa de aparecer para a equipe.')) return;
    p.services = p.services.filter(x => x !== sid);
    if (!dr.services[sid].novo) dr.removed.push(sid);
    delete dr.services[sid];
    viewEditPoint(mid, dr.isNew ? null : encodeURIComponent(p.id));
  });
  $('#addSvc').onclick = () => { addService(dr); viewEditPoint(mid, dr.isNew ? null : encodeURIComponent(p.id)); };
  $('#cancelar').onclick = () => { DRAFT = null; };
  $('#salvar').onclick = () => salvarPonto(dr);
  const ap = $('#apagarPt'); if (ap) ap.onclick = () => {
    if (!confirm(`Apagar o ponto ${p.n} e ${p.services.length > 1 ? 'os seus ' + p.services.length + ' serviços' : 'o seu serviço'}? Eles deixam de aparecer para a equipe.`)) return;
    dr.removed.push(...p.services.filter(s => !dr.services[s].novo)); p.services = []; salvarPonto(dr);
  };
}

function svcForm(sid, s, i, total, opts) {
  return `<div class="svc edit">
    <div class="svc-h"><b>${total > 1 ? 'Serviço ' + (i + 1) : 'Serviço'}</b>${s.code ? `<span class="code">${esc(s.code)}</span>` : ''}</div>
    <label class="fld"><span>Título *</span><input data-f="title" data-sid="${sid}" value="${esc(s.title)}" maxlength="140" placeholder="Ex.: Recuperar calçada"></label>
    <label class="fld"><span>O que fazer</span><textarea data-f="body" data-sid="${sid}" rows="3" placeholder="Descreva o serviço">${esc(s.body)}</textarea></label>
    <label class="fld"><span>Observação</span><textarea data-f="obs" data-sid="${sid}" rows="2">${esc(s.obs)}</textarea></label>
    ${s.comps && s.comps.length ? `<div class="fld"><span>Complementos (mantidos)</span>${s.comps.map(c => `<p class="comp">${esc(c)}</p>`).join('')}</div>` : ''}
    <label class="fld"><span>Prioridade</span><select data-f="priority" data-sid="${sid}">${opts}</select></label>
    <div class="fld"><span>Fotos (${s.photos.length})</span>
      <div class="ephotos">${s.photos.map((ph, k) => `<div class="eph"><img src="${esc(ph.src)}" alt=""><button type="button" data-delph="${sid}|${k}" aria-label="Remover foto">✕</button></div>`).join('')}
        <label class="eph add"><input type="file" accept="image/*" multiple data-addph="${sid}"><span>＋<br>Foto</span></label>
      </div>
      <div class="upmsg" id="up-${sid}"></div>
    </div>
    <button class="linkbtn danger" type="button" data-delsvc="${sid}">Tirar este serviço do ponto</button>
  </div>`;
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

async function uploadPhotos(inp, dr, sid, mid) {
  const files = [...inp.files]; if (!files.length) return;
  const msg = $('#up-' + sid); let ok = 0;
  for (const [i, f] of files.entries()) {
    msg.textContent = `Enviando foto ${i + 1} de ${files.length}…`;
    try {
      const { blob, w, h } = await shrinkImage(f);
      const r = await fetch('/api/fotos', { method: 'POST', headers: { 'content-type': 'image/jpeg', 'x-senha': SENHA }, body: blob });
      if (r.status === 401) { msg.textContent = 'Senha expirada. Entre de novo.'; return; }
      const j = await r.json(); if (!r.ok) throw new Error(j.erro);
      dr.services[sid].photos.push({ src: j.src, w, h }); dr.services[sid].fotosEditadas = true; dr.services[sid].editado = true; ok++;
    } catch (e) { toast('Uma foto não pôde ser enviada.'); }
  }
  // guarda os textos digitados antes de redesenhar
  viewEditPoint(mid, dr.isNew ? null : encodeURIComponent(dr.point.id));
  toast(ok ? `${ok} foto${ok > 1 ? 's' : ''} adicionada${ok > 1 ? 's' : ''}. Lembre de salvar.` : 'Nenhuma foto enviada.');
}

function renumber(E, mid) {
  const m = E.maps.find(x => x.id === mid);
  const offset = mid === 'modelo-porto' ? Math.max(0, ...E.buildings.map(b => b.n)) : 0;
  const rank = p => Math.min(...p.services.map(s => PRI_RANK[E.services[s].priority] || 5));
  const old = p => (p.n > offset ? p.n : Infinity);
  m.points.sort((a, b) => (rank(a) - rank(b)) || (old(a) - old(b)) || String(a.id).localeCompare(String(b.id)));
  m.points.forEach((p, i) => { p.n = offset + i + 1; });
}

function nextCode(E) {
  const nums = Object.values(E.services).map(s => +(String(s.code || '').match(/^P(\d+)$/) || [0, 0])[1]);
  return 'P' + (Math.max(0, ...nums) + 1);
}

async function salvarPonto(dr) {
  for (const sid of dr.point.services) {
    if (!dr.services[sid].title.trim()) { toast('Preencha o título de todos os serviços.'); return; }
  }
  const E = clone(D); const m = E.maps.find(x => x.id === dr.mid);
  E.removidos = E.removidos || [];
  for (const sid of dr.removed) { delete E.services[sid]; if (!E.removidos.includes(sid)) E.removidos.push(sid); }
  for (const sid of dr.point.services) {
    const s = clone(dr.services[sid]); s.title = s.title.trim(); s.body = (s.body || '').trim(); s.obs = (s.obs || '').trim();
    if (s.novo) { s.code = s.code || nextCode(E); delete s.novo; s.criadoNoSite = true; }
    E.services[sid] = s;
  }
  const idx = m.points.findIndex(x => x.id === dr.point.id);
  const pt = clone(dr.point);
  if (dr.mid === 'modelo-porto' && !pt.tag) pt.tag = [pt.x + 60, pt.y - 40];
  if (!pt.services.length) { if (idx >= 0) m.points.splice(idx, 1); }
  else if (idx >= 0) m.points[idx] = pt; else m.points.push(pt);
  renumber(E, dr.mid);
  const resumo = !pt.services.length ? `Apagou ponto em ${m.title}` : dr.isNew ? `Novo ponto em ${m.title}: ${E.services[pt.services[0]].title}` : `Editou ponto ${pt.n} em ${m.title}`;
  await salvar(E, resumo, () => { DRAFT = null; location.hash = `#/editar/m/${dr.mid}`; });
}

async function salvar(E, resumo, after) {
  try {
    const r = await fetch('/api/dados', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-senha': SENHA }, body: JSON.stringify({ dados: E, rev: REV, nome: NAME, resumo }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) { SENHA = ''; try { sessionStorage.removeItem('cn_rel'); } catch {} toast('Senha expirada. Entre de novo.'); render(); return; }
    if (r.status === 409) { D = await loadDados(); toast('O cadastro foi alterado em outro aparelho. Atualizei; refaça a alteração.'); render(); return; }
    if (!r.ok) throw new Error(j.erro || r.status);
    D = E; REV = j.rev; toast('Salvo. A equipe já vê a alteração.');
    after && after();
  } catch (e) { toast('Não foi possível salvar. Verifique a internet.'); }
}

// ---------- exportação para o HTML ----------
async function toDataUrl(src) {
  const b = await fetch(src).then(r => r.blob());
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); });
}
async function exportarCadastro() {
  const cad = await fetch('/privado/cadastro-base.json', { headers: { 'x-senha': SENHA } }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  const byId = Object.fromEntries(cad.services.map(s => [s.id, s]));
  const origPhotos = Object.fromEntries(cad.services.map(s => [s.id, s.photos.slice()]));
  const rooms = new Set(cad.plans.flatMap(pl => pl.rooms.map(r => pl.id + '::' + r.id)));
  let novos = 0, atualizados = 0, concluidos = 0, retirados = 0;
  for (const m of D.maps) {
    for (const p of m.points) {
      const pos = { planId: m.id, x: p.x / m.width * 100, y: p.y / m.height * 100 };
      if (p.movido) {
        const key = m.id + '::' + p.id;
        if (rooms.has(key)) { cad.markerPositions = cad.markerPositions || {}; cad.markerPositions[key] = { x: pos.x, y: pos.y }; }
        const cp = (cad.customPoints || []).find(c => c.id === p.id); if (cp) { cp.x = pos.x; cp.y = pos.y; }
      }
      for (const sid of p.services) {
        const v = D.services[sid]; let s = byId[sid];
        const desc = [v.title, ...(v.comps || []).map(c => 'Complemento CLEI AWK: ' + c)].join(' ');
        const task = (v.body || v.title) + (v.obs ? '\nObservação: ' + v.obs : '');
        if (!s) {
          s = { id: sid, code: v.code, buildingId: m.building, task, description: desc, sourceNotes: 'Cadastro no site de campo.', origin: 'Levantamento de campo — Calha Norte', priority: v.priority, status: 'Não concluído', owner: '', photos: [], position: pos };
          for (const ph of v.photos) s.photos.push(await toDataUrl(ph.src));
          cad.services.push(s); byId[sid] = s; novos++;
        } else {
          const antes = JSON.stringify([s.priority, s.position, s.description, s.task]);
          s.priority = v.priority;
          if (p.movido || !s.position || s.position.planId !== m.id) { s.position = pos; s.buildingId = m.building; }
          if (v.editado) { s.description = desc; s.task = task; }
          if (v.fotosEditadas) {
            const fotos = [];
            for (const ph of v.photos) {
              const mm = String(ph.src).match(/^fotos\/.*_(\d+)\.jpg$/);
              fotos.push(mm && origPhotos[sid] && origPhotos[sid][+mm[1]] ? origPhotos[sid][+mm[1]] : await toDataUrl(ph.src));
            }
            s.photos = fotos;
          }
          if (v.fotosEditadas || antes !== JSON.stringify([s.priority, s.position, s.description, s.task])) atualizados++;
        }
        if (ST[sid] && ST[sid].done && s.status !== 'Concluído') { s.status = 'Concluído'; concluidos++; }
      }
    }
  }
  for (const sid of D.removidos || []) if (byId[sid] && byId[sid].position) { byId[sid].position = null; retirados++; }
  cad.exportedAt = new Date().toISOString();
  const partes = [];
  if (novos) partes.push(`${novos} novo${novos > 1 ? 's' : ''}`);
  if (atualizados) partes.push(`${atualizados} atualizado${atualizados > 1 ? 's' : ''}`);
  if (concluidos) partes.push(`${concluidos} concluído${concluidos > 1 ? 's' : ''}`);
  if (retirados) partes.push(`${retirados} retirado${retirados > 1 ? 's' : ''} do mapa`);
  return { cad, resumo: 'Cadastro gerado' + (partes.length ? ': ' + partes.join(', ') + '.' : ', sem mudanças.') };
}
