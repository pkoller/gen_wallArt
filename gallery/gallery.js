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

// The pictures a design was made from: a ref is the SHA-256 of a stored
// picture (/api/exports?picture=) or the path of a built-in preset picture.
const isRef = (r) => /^[0-9a-f]{64}$/.test(r || '');
const isPresetPic = (r) => /^presets\/[\w.-]+$/.test(r || '');
const pictureURL = (r) => (isRef(r) ? '/api/exports?picture=' + r : isPresetPic(r) ? '/' + r : null);
async function pictureData(ref) {
  if (isPresetPic(ref)) return ref; // the generator loads it from the site
  const r = await fetch(pictureURL(ref));
  if (!r.ok) throw new Error(r.status === 404 ? 'The picture is no longer stored.' : 'Picture: error ' + r.status);
  const blob = await r.blob();
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
}
// the design as Save writes it: settings plus image / shapeImage as data URLs,
// so Load (or Open) brings the pictures back
async function fullDesign(s) {
  const { imageRef, shapeImageRef, ...d } = s;
  if (imageRef) d.image = await pictureData(imageRef);
  if (shapeImageRef) d.shapeImage = await pictureData(shapeImageRef);
  return d;
}
const pictureNote = (s) => (s.imageRef || s.shapeImageRef ? 'with picture' : (s.hasImage || s.shape === 'image') ? 'picture not stored' : '');
function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function busy(btn, job) {
  btn.disabled = true;
  try { await job(); } catch (e) { alert(e.message); } finally { btn.disabled = false; }
}

function designButtons(el, s, name, del) {
  el.querySelector('[data-open]').onclick = (e) => busy(e.currentTarget, async () => {
    // the generator picks this up once on load (see main.js, "Opened from the gallery")
    const win = window.open('about:blank', '_blank'); // opened now: after the await a pop-up blocker may refuse
    try {
      const d = await fullDesign(s);
      try { localStorage.setItem('wallart-open', JSON.stringify(d)); } catch {
        throw new Error('The picture is too big to hand over directly. Use JSON to download the design, then Load it in the generator.');
      }
      if (win) win.location = '/'; else window.open('/', '_blank');
    } catch (err) { win?.close(); throw err; }
  });
  el.querySelector('[data-json]').onclick = (e) => busy(e.currentTarget, async () => {
    save(new Blob([JSON.stringify(await fullDesign(s))], { type: 'application/json' }), `${name}.json`);
  });
  for (const b of el.querySelectorAll('[data-pic]')) {
    b.onclick = () => busy(b, async () => {
      const ref = s[b.dataset.pic];
      const r = await fetch(pictureURL(ref));
      if (!r.ok) throw new Error(r.status === 404 ? 'The picture is no longer stored.' : 'Error ' + r.status);
      const blob = await r.blob();
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[blob.type] || 'png';
      save(blob, `${name}_${b.dataset.pic === 'shapeImageRef' ? 'shape' : 'image'}.${ext}`);
    });
  }
  el.querySelector('[data-del]').onclick = async () => {
    if (!confirm(`Delete ${del.label}? This cannot be undone.`)) return;
    const r = await fetch('/api/exports?' + del.query, { method: 'DELETE' });
    if (r.ok) el.remove(); else alert('Delete failed: ' + r.status);
  };
}

const buttons = (s) => `
    <div class="btns">
      <button class="primary" data-open>Open</button>
      <button data-json title="The design with its pictures, for Load in the generator">JSON</button>
      ${s.shapeImageRef ? '<button data-pic="shapeImageRef" title="Download the shape picture">Shape pic</button>' : ''}
      ${s.imageRef ? '<button data-pic="imageRef" title="Download the photo used for the pattern">Picture</button>' : ''}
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
      ${pictureNote(s) ? `<div class="row"><span class="tag ${s.imageRef || s.shapeImageRef ? '' : 'warn'}" title="${s.imageRef || s.shapeImageRef ? 'Open and JSON bring the picture along' : 'Exported before pictures were kept: Open it, then pick the same picture again'}">${pictureNote(s)}</span></div>` : ''}
      ${s.fileName ? `<div class="row"><span>${esc(s.fileName)}.json</span></div>` : ''}
      <div class="row muted"><span>${it.pieces ?? '?'} pieces${s.cell ? ` · ${esc(s.grid || '')} ${esc(s.cell)} mm` : ''}</span><span>#${it.id}</span></div>
      <div class="row"><span class="sw">${swatches(s)}</span><span class="muted">${esc(when(it.ts))}</span></div>
    </div>${buttons(s)}`;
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
      <div class="row muted"><span>${it.pieces ?? '?'} pieces${it.grams ? ` · ${it.grams} g` : ''}${pictureNote(s) ? ' · ' + pictureNote(s) : ''}</span>${s.priceEstimate ? `<span>${esc(s.priceEstimate)}</span>` : ''}</div>
      <div class="row"><span class="sw">${swatches(s)}</span><span class="muted">${esc(when(it.ts))}</span></div>
    </div>${buttons(s)}`;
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
