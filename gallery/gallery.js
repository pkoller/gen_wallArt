// Owner's gallery: exported designs and print requests
// (data from /api/exports, behind Cloudflare Access)
const LABEL = { kit: 'print kit', save: 'saved JSON', png: 'PNG', map: 'assembly map' };
const grid = document.getElementById('grid');
const msg = document.getElementById('msg');
const more = document.getElementById('more');
const filter = document.getElementById('filter');
const totalsEl = document.getElementById('totals');
let before = null;
let view = 'exports';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hex = (s) => (/^#[0-9a-f]{3,8}$/i.test(s) ? s : '#ccc');
const when = (ts) => new Date(ts.replace(' ', 'T') + 'Z').toLocaleString();

async function api(q) {
  const r = await fetch('/api/exports?' + q);
  if (!r.ok) throw new Error(r.status === 403 ? 'Not signed in (Cloudflare Access).' : r.status === 503 ? (await r.text()) : 'Error ' + r.status);
  return r.json();
}

async function load(reset) {
  if (reset) { grid.innerHTML = ''; before = null; }
  more.hidden = true;
  msg.textContent = 'Loading…';
  const q = new URLSearchParams({ limit: 48 });
  if (before !== null) q.set('before', before);
  if (view === 'requests') q.set('requests', '1');
  else if (filter.value) q.set('action', filter.value);
  let data;
  try { data = await api(q); } catch (e) { msg.textContent = e.message; return; }

  if (view === 'requests') {
    totalsEl.innerHTML = `<span>print requests: <b>${data.total}</b></span>`;
  } else {
    totalsEl.innerHTML = data.totals.map((t) => `<span>${esc(LABEL[t.action] || t.action)}: <b>${t.n}</b>${t.pieces ? ` · ${t.pieces} pieces` : ''}</span>`).join('');
  }
  for (const it of data.items) grid.appendChild(view === 'requests' ? requestCard(it) : card(it));
  if (data.items.length) before = data.items[data.items.length - 1].id;
  msg.textContent = grid.children.length ? '' : view === 'requests' ? 'No print requests yet.' : 'No exports yet.';
  more.hidden = !data.more;
}

function designButtons(el, s, name, del) {
  el.querySelector('[data-open]').onclick = () => {
    // the generator picks this up once on load (see main.js, "Opened from the gallery")
    localStorage.setItem('wallart-open', JSON.stringify(s));
    window.open('/', '_blank');
  };
  el.querySelector('[data-json]').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(s)], { type: 'application/json' }));
    a.download = `${name}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  el.querySelector('[data-del]').onclick = async () => {
    if (!confirm(`Delete ${del.label}? This cannot be undone.`)) return;
    const r = await fetch('/api/exports?' + del.query, { method: 'DELETE' });
    if (r.ok) el.remove(); else alert('Delete failed: ' + r.status);
  };
}

const buttons = `
    <div class="btns">
      <button class="primary" data-open>Open</button>
      <button data-json>JSON</button>
      <button class="del" data-del title="Delete this entry">Delete</button>
    </div>`;
const swatches = (s) => (s.palette || []).slice(0, Math.max(1, Math.min(6, s.colorCount || 1))).map((c) => `<i style="background:${hex(c)}"></i>`).join('');

function card(it) {
  const s = it.settings || {};
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = `
    <div class="thumb">${it.hasThumb ? `<img loading="lazy" alt="" src="/api/exports?thumb=${it.id}">` : (s.hasImage ? 'photo relief, no preview' : 'no preview')}</div>
    <div class="info">
      <div class="row"><b>${esc(s.width)} × ${esc(s.height)} mm · ${esc(s.shape)}</b><span class="tag">${esc(LABEL[it.action] || it.action)}</span></div>
      ${s.fileName ? `<div class="row"><span>${esc(s.fileName)}.json</span></div>` : ''}
      <div class="row muted"><span>${it.pieces ?? '?'} pieces${s.cell ? ` · ${esc(s.grid || '')} ${esc(s.cell)} mm` : ''}</span><span>#${it.id}</span></div>
      <div class="row"><span class="sw">${swatches(s)}</span><span class="muted">${esc(when(it.ts))}</span></div>
    </div>${buttons}`;
  designButtons(el, s, s.fileName || 'export_' + it.id, { label: `export #${it.id}`, query: 'id=' + it.id });
  return el;
}

function requestCard(it) {
  const s = it.settings || {};
  const el = document.createElement('div');
  el.className = 'card';
  const subject = encodeURIComponent(`Your wall art print request #${it.id}`);
  el.innerHTML = `
    <div class="thumb">${it.hasThumb ? `<img loading="lazy" alt="" src="/api/exports?rthumb=${it.id}">` : 'no preview'}</div>
    <div class="info">
      <div class="row"><b>${esc(it.name)}</b><span class="tag ${it.emailed ? '' : 'warn'}" title="${it.emailed ? 'Email sent' : 'No email sent (daily cap reached or email not set up)'}">${it.emailed ? 'emailed' : 'not emailed'}</span></div>
      <div class="contact"><a href="mailto:${esc(it.email)}?subject=${subject}">${esc(it.email)}</a>${it.place ? ` · ${esc(it.place)}` : ''}</div>
      ${it.message ? `<div class="msg">${esc(it.message)}</div>` : ''}
      <div class="row"><span>${esc(s.width)} × ${esc(s.height)} mm · ${esc(s.shape)}</span><span class="muted">#${it.id}</span></div>
      <div class="row muted"><span>${it.pieces ?? '?'} pieces${it.grams ? ` · ${it.grams} g` : ''}${s.hasImage ? ' · photo relief' : ''}</span>${s.priceEstimate ? `<span>${esc(s.priceEstimate)}</span>` : ''}</div>
      <div class="row"><span class="sw">${swatches(s)}</span><span class="muted">${esc(when(it.ts))}</span></div>
    </div>${buttons}`;
  designButtons(el, s, `request_${it.id}`, { label: `print request #${it.id} from ${it.name}`, query: 'request=' + it.id });
  return el;
}

function setView() {
  view = location.hash === '#requests' ? 'requests' : 'exports';
  document.getElementById('vExports').classList.toggle('on', view === 'exports');
  document.getElementById('vRequests').classList.toggle('on', view === 'requests');
  document.getElementById('filterBox').hidden = view === 'requests';
  load(true);
}

filter.onchange = () => load(true);
more.onclick = () => load(false);
window.addEventListener('hashchange', setView);
setView();
