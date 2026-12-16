const money = n => Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
let lines = [], ctype = 'Walk-in', allProds = [], lastCost = {}, lastBill = null;
const defPrice = p => ((ctype === 'Dukandar' ? p.dukandarPrice ?? p.walkinPrice : p.walkinPrice ?? p.dukandarPrice) ?? 0);

async function refreshBilling() {
  allProds = await db.products.orderBy('name').toArray();
  $('blist').innerHTML = allProds.map(p => `<option value="${esc(p.name)}">`).join('');
  lastCost = {};
  await db.stockIn.orderBy('id').each(s => { lastCost[s.productId] = s.price; });
  drawLines();
}
function totals() {
  const listed = lines.reduce((s, l) => s + l.qty * l.listed, 0);
  const total = lines.reduce((s, l) => s + l.qty * l.charged, 0);
  return { listed, total, diff: listed - total };
}
function drawLines() {
  $('btable').tBodies[0].innerHTML = lines.map((l, i) => `<tr><td>${esc(l.p.name)}</td><td>${l.qty}</td><td><input class="pin" data-i="${i}" type="number" step="0.01" value="${l.charged}"></td><td>${money(l.qty * l.charged)}</td><td><button type="button" data-rm="${i}">Remove</button></td></tr>`).join('');
  const t = totals();
  $('btotals').innerHTML = `<b>Total: Rs ${money(t.total)}</b>` + (t.diff ? ` <span>(listed ${money(t.listed)}, ${t.diff > 0 ? 'discount' : 'extra'} ${money(Math.abs(t.diff))})</span>` : '');
}
$('ctype').onclick = e => {
  const t = e.target.dataset.t; if (!t) return;
  ctype = t;
  document.querySelectorAll('#ctype button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  lines.forEach(l => { l.listed = defPrice(l.p); if (!l.edited) l.charged = l.listed; });
  drawLines();
};
$('badd').onclick = async () => {
  const p = allProds.find(x => x.name.toLowerCase() === $('bprod').value.trim().toLowerCase());
  const qty = Number($('bqty').value);
  if (!p || !(qty > 0)) { toast('Pick a product and a quantity'); return; }
  const have = ((await stockMap())[p.id] || 0) - lines.filter(l => l.p.id === p.id).reduce((s, l) => s + l.qty, 0);
  if (have - qty < 0 && !confirm('Stock is ' + have + '. This will go to ' + (have - qty) + '. Continue?')) return;
  const price = defPrice(p);
  lines.push({ p, qty, listed: price, charged: price, edited: false });
  $('bprod').value = ''; $('bqty').value = 1; drawLines(); $('bprod').focus();
};
$('btable').onchange = e => {
  const i = e.target.dataset.i; if (i == null) return;
  const v = Number(e.target.value); if (!(v >= 0)) return;
  lines[i].charged = v; lines[i].edited = v !== lines[i].listed; drawLines();
};
$('btable').onclick = e => { const i = e.target.dataset.rm; if (i == null) return; lines.splice(i, 1); drawLines(); };

$('bsave').onclick = async () => {
  if (!lines.length) { toast('Add at least one item'); return; }
  const low = lines.find(l => lastCost[l.p.id] != null && l.charged < lastCost[l.p.id]);
  if (low && !confirm(low.p.name + ' is below its purchase price (' + lastCost[low.p.id] + '). Save anyway?')) return;
  if ($('bmode').value === 'Credit' && !curCust) { toast('Choose a saved customer for Credit bills'); return; }
  const t = totals(), d = new Date();
  const bill = {
    date: today(), time: d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }),
    customerType: ctype, customerName: $('bname').value.trim() || ctype, customerId: curCust ? curCust.id : null,
    items: lines.map(l => ({ productId: l.p.id, name: l.p.name, unit: l.p.unit, qty: l.qty, listed: l.listed, charged: l.charged })),
    subtotal: t.listed, total: t.total, mode: $('bmode').value, status: 'saved'
  };
  bill.id = await db.bills.add(bill);
  const paid = Number($('bpaid').value);
  if (bill.mode === 'Credit' && paid > 0) await db.payments.add({ customerId: curCust.id, billId: bill.id, date: bill.date, time: bill.time, amount: Math.min(paid, bill.total), mode: 'Cash', note: 'paid at billing', status: 'ok' });
  lastBill = bill; lines = []; drawLines();
  $('bmsg').textContent = 'Bill ' + String(bill.id).padStart(4, '0') + ' saved. Total Rs ' + money(bill.total);
  $('bdone').hidden = false;
};
function billText(b, owner) {
  const bar = '--------------------------------', diff = b.subtotal - b.total;
  const dt = new Date(b.date + 'T00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const items = b.items.map((l, i) => `${i + 1}. ${l.name}\n   ${l.qty} x ${money(l.charged)}${owner && l.charged !== l.listed ? '*' : ''} = ${money(l.qty * l.charged)}`).join('\n');
  let t = (owner ? '*OWNER COPY*\n' : '') + `*${SHOP.name}*\nPh: ${SHOP.phone}\n${SHOP.address}\n${bar}\nBill No: ${String(b.id).padStart(4, '0')}\nDate: ${dt}\nTime: ${b.time}\nCustomer: ${b.customerName}\n${bar}\n${items}\n${bar}\nItems: ${b.items.length}   Qty: ${b.items.reduce((s, l) => s + l.qty, 0)}\n`;
  if (diff > 0) t += `Subtotal: Rs ${money(b.subtotal)}\nDiscount: - Rs ${money(diff)}\n`;
  t += `*TOTAL: Rs ${money(b.total)}*\nPaid by: ${b.mode}\n${bar}\n`;
  if (owner) {
    b.items.filter(l => l.charged !== l.listed).forEach(l => { t += `* ${l.name}: listed ${money(l.listed)}\n`; });
    if (diff > 0) t += `Discount given: Rs ${money(diff)}\n`;
    if (diff < 0) t += `Extra charged: Rs ${money(-diff)}\n`;
  } else {
    if (diff > 0) t += `You saved Rs ${money(diff)} today!\n`;
    t += 'Thank you! Visit again.';
  }
  return t;
}
$('bdone').onclick = e => {
  const k = e.target.dataset.send;
  if (k) window.open('https://wa.me/' + (k === 'owner' ? SHOP.ownerWhatsApp : '') + '?text=' + encodeURIComponent(billText(lastBill, k === 'owner')), '_blank');
  if (e.target.id === 'bnew') { $('bdone').hidden = true; $('bname').value = ''; $('bpaid').value = ''; curCust = null; $('cnote').textContent = ''; refreshBilling(); }
};
refreshBilling();
