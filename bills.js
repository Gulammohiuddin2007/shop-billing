const pad = id => String(id).padStart(4, '0');
let openBill = null, lastRet = null;

async function refreshBills() {
  const q = $('qbills').value.trim().toLowerCase();
  const [bills, rets] = await Promise.all([db.bills.orderBy('id').reverse().toArray(), db.returns.toArray()]);
  const back = {}; rets.forEach(r => { back[r.billId] = (back[r.billId] || 0) + r.amount; });
  $('billtable').tBodies[0].innerHTML = bills
    .filter(b => !q || pad(b.id).includes(q) || b.customerName.toLowerCase().includes(q) || b.date.includes(q))
    .map(b => `<tr><td>${pad(b.id)}</td><td>${b.date}</td><td>${esc(b.customerName)}</td><td>${money(b.total)}</td><td>${money(b.total - (back[b.id] || 0))}</td><td>${b.status === 'cancelled' ? 'Cancelled' : esc(b.mode)}</td><td><button data-open="${b.id}">Open</button></td></tr>`).join('');
}
async function showBill(id) {
  const b = await db.bills.get(id);
  const rets = await db.returns.where('billId').equals(id).toArray();
  const done = {}; rets.forEach(r => r.items.forEach(i => { done[i.productId] = (done[i.productId] || 0) + i.qty; }));
  const refunded = rets.reduce((s, r) => s + r.amount, 0), live = b.status !== 'cancelled';
  openBill = { b, done };
  $('bdetail').hidden = false; $('retsend').hidden = true; $('bdact').hidden = !live;
  $('bdhead').innerHTML = `<b>Bill ${pad(b.id)}</b> &middot; ${b.date} ${b.time} &middot; ${esc(b.customerName)} &middot; ${esc(b.mode)}<br>Total Rs ${money(b.total)}` +
    (refunded ? ` &middot; Returned Rs ${money(refunded)} &middot; <b>Net Rs ${money(b.total - refunded)}</b>` : '') + (live ? '' : ' &middot; <b>CANCELLED</b>');
  $('bditems').tBodies[0].innerHTML = b.items.map((l, i) => {
    const left = l.qty - (done[l.productId] || 0);
    return `<tr><td>${esc(l.name)}</td><td>${l.qty}</td><td>${money(l.charged)}</td><td>${done[l.productId] || 0}</td><td>${live && left > 0 ? `<input class="pin" data-ret="${i}" type="number" min="0" max="${left}" step="0.01" placeholder="0">` : ''}</td></tr>`;
  }).join('');
}
$('qbills').oninput = refreshBills;
$('billtable').onclick = e => { const id = e.target.dataset.open; if (id) showBill(Number(id)); };

$('bret').onclick = async () => {
  const { b, done } = openBill, sold = {}, want = {}, items = [];
  b.items.forEach(l => { sold[l.productId] = (sold[l.productId] || 0) + l.qty; });
  document.querySelectorAll('[data-ret]').forEach(inp => {
    const q = Number(inp.value);
    if (q > 0) { const l = b.items[inp.dataset.ret]; items.push({ productId: l.productId, name: l.name, qty: q, charged: l.charged }); want[l.productId] = (want[l.productId] || 0) + q; }
  });
  if (!items.length) { toast('Enter a return quantity'); return; }
  for (const id in want) if (want[id] + (done[id] || 0) > sold[id]) { toast('Cannot return more than was bought'); return; }
  const r = { billId: b.id, date: today(), time: new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }), items, amount: items.reduce((s, i) => s + i.qty * i.charged, 0), refund: $('bref').value };
  r.id = await db.returns.add(r); lastRet = r;
  toast('Return saved: Rs ' + money(r.amount));
  await showBill(b.id); $('retsend').hidden = false; refreshBills();
};
$('bcancel').onclick = async () => {
  const { b } = openBill;
  if (await db.returns.where('billId').equals(b.id).count()) { toast('This bill has returns, so it cannot be cancelled'); return; }
  if (!confirm('Cancel bill ' + pad(b.id) + '? Stock will be restored.')) return;
  await db.bills.update(b.id, { status: 'cancelled', cancelledAt: new Date().toISOString() });
  await showBill(b.id); refreshBills(); toast('Bill cancelled');
};
$('retsend').onclick = () => {
  const r = lastRet, b = openBill.b, bar = '--------------------------------';
  const t = `*RETURN NOTE*\n*${SHOP.name}*\nBill No: ${pad(b.id)}\nDate: ${r.date} ${r.time}\nCustomer: ${b.customerName}\n${bar}\n` +
    r.items.map((i, n) => `${n + 1}. ${i.name}\n   ${i.qty} x ${money(i.charged)} = ${money(i.qty * i.charged)}`).join('\n') + `\n${bar}\n*REFUND: Rs ${money(r.amount)}* (${r.refund})`;
  window.open('https://wa.me/' + SHOP.ownerWhatsApp + '?text=' + encodeURIComponent(t), '_blank');
};
