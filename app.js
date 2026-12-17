const $ = id => document.getElementById(id);
const num = v => (v === '' || v == null ? null : Number(v));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
function toast(msg) { const t = $('toast'); t.textContent = msg; t.className = 'show'; setTimeout(() => (t.className = ''), 2500); }

// ---- Tabs ----
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('#tabs button, .tab').forEach(e => e.classList.remove('active'));
  b.classList.add('active'); $(b.dataset.tab).classList.add('active');
  const t = b.dataset.tab; if (t === 'stockin') refreshStock(); else if (t === 'billing') refreshBilling(); else if (t === 'bills') refreshBills(); else if (t === 'customers') refreshCustomers(); else if (t === 'repack') refreshRepack(); else if (t === 'reports') refreshReports(); else if (t === 'backup') refreshBackup(); else renderProducts();
});

// ---- Products ----
async function stockMap() {
  const m = {};
  await db.stockIn.each(s => { m[s.productId] = (m[s.productId] || 0) + s.qty; });
  await db.bills.each(b => { if (b.status !== 'cancelled') b.items.forEach(i => { m[i.productId] = (m[i.productId] || 0) - i.qty; }); });
  await db.returns.each(r => r.items.forEach(i => { m[i.productId] = (m[i.productId] || 0) + i.qty; }));
  await db.repacks.each(r => { if (r.status === 'cancelled') return; m[r.sourceId] = (m[r.sourceId] || 0) - r.packs; r.outputs.forEach(o => { m[o.productId] = (m[o.productId] || 0) + o.qty; }); });
  return m;
}
async function renderProducts() {
  const q = $('psearch').value.trim().toLowerCase();
  const [list, stock] = await Promise.all([db.products.orderBy('name').toArray(), stockMap()]);
  $('ptable').tBodies[0].innerHTML = list
    .filter(p => !q || p.name.toLowerCase().includes(q) || (p.code || '').toLowerCase().includes(q))
    .map(p => `<tr><td>${esc(p.name)}</td><td>${esc(p.code)}</td><td>${esc(p.unit)}</td><td>${p.dukandarPrice ?? ''}</td><td>${p.walkinPrice ?? ''}</td><td>${stock[p.id] || 0}</td><td><button data-edit="${p.id}">Edit</button></td></tr>`)
    .join('');
}
function clearForm() { $('pform').reset(); $('pid').value = ''; }
$('pcancel').onclick = clearForm;
$('psearch').oninput = renderProducts;
$('ptable').onclick = async e => {
  const id = e.target.dataset.edit; if (!id) return;
  const p = await db.products.get(Number(id));
  $('pid').value = p.id; $('pname').value = p.name; $('pcode').value = p.code || ''; $('punit').value = p.unit;
  $('pdp').value = p.dukandarPrice ?? ''; $('pwp').value = p.walkinPrice ?? ''; $('ppack').value = p.packSize ?? '';
  window.scrollTo(0, 0);
};
$('pform').onsubmit = async e => {
  e.preventDefault();
  const id = $('pid').value ? Number($('pid').value) : null;
  const name = $('pname').value.trim();
  const dup = (await db.products.toArray()).find(p => p.id !== id && p.name.toLowerCase() === name.toLowerCase());
  if (dup && !confirm('"' + dup.name + '" already exists. Add this one anyway?')) return;
  const rec = { name, code: $('pcode').value.trim(), unit: $('punit').value, dukandarPrice: num($('pdp').value), walkinPrice: num($('pwp').value), packSize: num($('ppack').value) };
  if (id) await db.products.update(id, rec); else await db.products.add(rec);
  clearForm(); toast('Product saved'); renderProducts();
};

// ---- CSV import (Excel: File > Save As > CSV) ----
function parseCSV(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
$('pcsv').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const rows = parseCSV((await f.text()).replace(/^\uFEFF/, ''));
  const head = rows.shift().map(h => h.toLowerCase());
  const ix = k => head.findIndex(h => h.includes(k));
  const c = { name: ix('name'), code: ix('code'), unit: ix('unit'), dp: ix('dukandar'), wp: ix('walk'), qty: ix('stock ('), cost: ix('purchase'), pk: ix('pack size') };
  if (c.name < 0) { toast('No "Product Name" column found'); return; }
  const get = (r, i) => (i < 0 ? '' : (r[i] || '').trim());
  const have = new Set((await db.products.toArray()).map(p => p.name.toLowerCase()));
  let added = 0, skipped = 0;
  for (const r of rows) {
    const name = get(r, c.name);
    if (!name || have.has(name.toLowerCase())) { skipped++; continue; }
    const id = await db.products.add({ name, code: get(r, c.code), unit: get(r, c.unit) || 'Packet', dukandarPrice: num(get(r, c.dp)), walkinPrice: num(get(r, c.wp)), packSize: num(get(r, c.pk)) });
    const qty = num(get(r, c.qty)), cost = num(get(r, c.cost));
    if (qty > 0) await db.stockIn.add({ productId: id, qty, price: cost ?? 0, date: today(), supplier: 'Opening stock' });
    have.add(name.toLowerCase()); added++;
  }
  e.target.value = ''; toast(added + ' added, ' + skipped + ' skipped'); renderProducts();
};

// ---- Stock in ----
let plist = [];
const findProd = () => plist.find(p => p.name.toLowerCase() === $('sprod').value.trim().toLowerCase());
async function lastPrice(p) {
  const rows = await db.stockIn.where('productId').equals(p.id).sortBy('id');
  return rows.length ? rows[rows.length - 1].price : null;
}
async function refreshStock() {
  plist = await db.products.orderBy('name').toArray();
  $('plist').innerHTML = plist.map(p => `<option value="${esc(p.name)}">`).join('');
  if (!$('sdate').value) $('sdate').value = today();
  const names = Object.fromEntries(plist.map(p => [p.id, p.name]));
  const rows = await db.stockIn.orderBy('id').reverse().limit(20).toArray();
  $('stable').tBodies[0].innerHTML = rows.map(s => `<tr><td>${s.date}</td><td>${esc(names[s.productId])}</td><td>${s.qty}</td><td>${s.price}</td><td>${esc(s.supplier)}</td></tr>`).join('');
}
$('sprod').onchange = async () => {
  const p = findProd(); if (!p) return;
  const lp = await lastPrice(p);
  $('sprice').value = lp ?? '';
  $('snote').textContent = lp != null ? 'Last purchase price: ' + lp : 'First purchase of this product';
};
$('sprice').oninput = async () => {
  const p = findProd(); if (!p) return;
  const lp = await lastPrice(p);
  $('snote').textContent = lp == null ? '' : Number($('sprice').value) !== lp ? 'Price changed (last: ' + lp + ')' : 'Last purchase price: ' + lp;
};
$('sform').onsubmit = async e => {
  e.preventDefault();
  const p = findProd(); if (!p) { toast('Pick a product from the list'); return; }
  await db.stockIn.add({ productId: p.id, qty: Number($('sqty').value), price: Number($('sprice').value), date: $('sdate').value, supplier: $('ssup').value.trim() });
  $('sform').reset(); $('sdate').value = today(); $('snote').textContent = '';
  toast('Stock saved'); refreshStock();
};

renderProducts();
