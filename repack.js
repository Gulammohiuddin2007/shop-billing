let rOuts = [], rProds = [];
const rFind = v => rProds.find(p => p.name.toLowerCase() === v.trim().toLowerCase());
async function refreshRepack() {
  rProds = await db.products.orderBy('name').toArray();
  $('rlist').innerHTML = rProds.map(p => `<option value="${esc(p.name)}">`).join('');
  drawRepack();
  const reps = await db.repacks.orderBy('id').reverse().limit(15).toArray();
  $('rhist').tBodies[0].innerHTML = reps.map(r => `<tr class="${r.status === 'cancelled' ? 'dim' : ''}"><td>${r.date}</td><td>${r.packs} x ${esc(r.sourceName)}</td><td>${r.outputs.map(o => o.qty + ' x ' + esc(o.name)).join(', ')}</td><td>${money(r.wasteG)} g</td><td>${r.status === 'cancelled' ? 'Cancelled' : `<button data-rx="${r.id}">Cancel</button>`}</td></tr>`).join('');
}
function rTotals() {
  const src = rFind($('rsrc').value), packs = Number($('rpacks').value);
  return { src, packs, used: src && src.packSize ? packs * src.packSize : null, made: rOuts.reduce((s, o) => s + o.qty * o.size, 0) };
}
function drawRepack() {
  $('rtable').tBodies[0].innerHTML = rOuts.map((o, i) => `<tr><td>${esc(o.name)}</td><td>${o.qty}</td><td>${money(o.qty * o.size)} g</td><td><button type="button" data-rrm="${i}">Remove</button></td></tr>`).join('');
  const t = rTotals();
  $('rsum').innerHTML = t.used == null ? 'Choose the source product (it needs a Pack Size in grams).'
    : `Opened: <b>${money(t.used)} g</b> &middot; Made: <b>${money(t.made)} g</b> &middot; ` + (t.used >= t.made ? 'Waste: <b>' + money(t.used - t.made) + ' g</b>' : '<span class="neg">Made is more than opened</span>');
}
$('rsrc').oninput = drawRepack; $('rpacks').oninput = drawRepack;
$('radd').onclick = () => {
  const p = rFind($('rout').value), qty = Number($('rqty').value);
  if (!p || !(qty > 0)) { toast('Pick a packet and a quantity'); return; }
  if (!p.packSize) { toast(p.name + ' needs a Pack Size (g) on the Products tab'); return; }
  const ex = rOuts.find(o => o.productId === p.id);
  if (ex) ex.qty += qty; else rOuts.push({ productId: p.id, name: p.name, qty, size: p.packSize });
  $('rout').value = ''; $('rqty').value = 1; drawRepack();
};
$('rtable').onclick = e => { const i = e.target.dataset.rrm; if (i == null) return; rOuts.splice(i, 1); drawRepack(); };
$('rsave').onclick = async () => {
  const t = rTotals();
  if (!t.src) { toast('Choose the source product'); return; }
  if (!t.src.packSize) { toast(t.src.name + ' needs a Pack Size (g) on the Products tab'); return; }
  if (!(t.packs > 0) || !rOuts.length) { toast('Enter packs opened and add what you made'); return; }
  if (t.made > t.used) { toast('Made weight is more than the opened weight'); return; }
  const have = (await stockMap())[t.src.id] || 0;
  if (have - t.packs < 0 && !confirm('Stock of ' + t.src.name + ' is ' + have + '. It will go to ' + (have - t.packs) + '. Continue?')) return;
  await db.repacks.add({ date: today(), time: nowT(), sourceId: t.src.id, sourceName: t.src.name, packs: t.packs, outputs: rOuts.map(o => ({ ...o })), usedG: t.used, madeG: t.made, wasteG: t.used - t.made, status: 'ok' });
  rOuts = []; $('rsrc').value = ''; $('rpacks').value = 1; toast('Repack saved'); refreshRepack();
};
$('rhist').onclick = async e => {
  const id = e.target.dataset.rx; if (!id || !confirm('Cancel this repack? Stock goes back.')) return;
  await db.repacks.update(Number(id), { status: 'cancelled' }); refreshRepack();
};
