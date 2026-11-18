// Owner's gallery of exported designs (data from /api/exports, behind Cloudflare Access)
const LABEL = { kit: 'print kit', save: 'saved JSON', png: 'PNG', map: 'assembly map' };
const grid = document.getElementById('grid');
const msg = document.getElementById('msg');
const more = document.getElementById('more');
const filter = document.getElementById('filter');
let before = null;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hex = (s) => (/^#[0-9a-f]{3,8}$/i.test(s) ? s : '#ccc');
const when = (ts) => new Date(ts.replace(' ', 'T') + 'Z').toLocaleString();

async function load(reset) {
  if (reset) { grid.innerHTML = ''; before = null; }
  more.hidden = true;
  msg.textContent = 'Loading…';
  const q = new URLSearchParams({ limit: 48 });
  if (before !== null) q.set('before', before);
  if (filter.value) q.set('action', filter.value);
  let data;
  try {
    const r = await fetch('/api/exports?' + q);
    if (!r.ok) throw new Error(r.status === 403 ? 'Not signed in (Cloudflare Access).' : r.status === 503 ? (await r.text()) : 'Error ' + r.status);
    data = await r.json();
  } catch (e) { msg.textContent = e.message; return; }

  document.getElementById('totals').innerHTML = data.totals.length
    ? data.totals.map((t) => `<span>${esc(LABEL[t.action] || t.action)}: <b>${t.n}</b>${t.pieces ? ` · ${t.pieces} pieces` : ''}</span>`).join('')
    : '';
  for (const it of data.items) grid.appendChild(card(it));
  if (data.items.length) before = data.items[data.items.length - 1].id;
  msg.textContent = grid.children.length ? '' : 'No exports yet.';
  more.hidden = !data.more;
}

function card(it) {
  const s = it.settings || {};
  const n = Math.max(1, Math.min(6, s.colorCount || 1));
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = `
    <div class="thumb">${it.hasThumb ? `<img loading="lazy" alt="" src="/api/exports?thumb=${it.id}">` : (s.hasImage ? 'photo relief, no preview' : 'no preview')}</div>
    <div class="info">
      <div class="row"><b>${esc(s.width)} × ${esc(s.height)} mm · ${esc(s.shape)}</b><span class="tag">${esc(LABEL[it.action] || it.action)}</span></div>
      ${s.fileName ? `<div class="row"><span>${esc(s.fileName)}.json</span></div>` : ''}
      <div class="row muted"><span>${it.pieces ?? '?'} pieces${s.cell ? ` · ${esc(s.grid || '')} ${esc(s.cell)} mm` : ''}</span><span>#${it.id}</span></div>
      <div class="row"><span class="sw">${(s.palette || []).slice(0, n).map((c) => `<i style="background:${hex(c)}"></i>`).join('')}</span><span class="muted">${esc(when(it.ts))}</span></div>
    </div>
    <div class="btns">
      <button class="primary" data-open>Open</button>
      <button data-json>JSON</button>
      <button class="del" data-del title="Delete this entry">Delete</button>
    </div>`;
  el.querySelector('[data-open]').onclick = () => {
    // the generator picks this up once on load (see main.js, "Opened from the gallery")
    localStorage.setItem('wallart-open', JSON.stringify(s));
    window.open('/', '_blank');
  };
  el.querySelector('[data-json]').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(s)], { type: 'application/json' }));
    a.download = `${s.fileName || 'export_' + it.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  el.querySelector('[data-del]').onclick = async () => {
    if (!confirm(`Delete export #${it.id}? This cannot be undone.`)) return;
    const r = await fetch('/api/exports?id=' + it.id, { method: 'DELETE' });
    if (r.ok) el.remove(); else alert('Delete failed: ' + r.status);
  };
  return el;
}

filter.onchange = () => load(true);
more.onclick = () => load(false);
load(true);
