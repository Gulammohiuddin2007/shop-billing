let allCust = [], curCust = null, openCust = null, lastRcpt = null;
const waNum = n => { n = String(n || '').replace(/\D/g, ''); return n.length === 10 ? '91' + n : n; };
const nowT = () => new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

async function balances() {
  const [bills, rets, pays] = await Promise.all([db.bills.toArray(), db.returns.toArray(), db.payments.toArray()]);
  const bal = {}, bmap = {};
  (await db.customers.toArray()).forEach(c => { if (c.openingBalance) bal[c.id] = c.openingBalance; });
  bills.forEach(b => { bmap[b.id] = b; if (b.customerId && b.status !== 'cancelled' && b.mode === 'Credit') bal[b.customerId] = (bal[b.customerId] || 0) + b.total; });
  rets.forEach(r => { const b = bmap[r.billId]; if (b && b.customerId && b.status !== 'cancelled' && (b.mode === 'Credit' || r.refund === 'Credit for next bill')) bal[b.customerId] = (bal[b.customerId] || 0) - r.amount; });
  pays.forEach(p => { if (p.status !== 'cancelled') bal[p.customerId] = (bal[p.customerId] || 0) - p.amount; });
  return bal;
}
async function ledger(cid) {
  const [bills, rets, pays] = await Promise.all([db.bills.where('customerId').equals(cid).toArray(), db.returns.toArray(), db.payments.where('customerId').equals(cid).toArray()]);
  const bmap = {}, ev = []; bills.forEach(b => { bmap[b.id] = b; });
  const cu = await db.customers.get(cid);
  if (cu && cu.openingBalance) ev.push({ date: cu.openingDate || '', sd: '0000-00-00', k: -1, id: 0, label: 'Opening balance', delta: cu.openingBalance });
  bills.forEach(b => { if (b.status !== 'cancelled' && b.mode === 'Credit') ev.push({ date: b.date, k: 0, id: b.id, label: 'Bill ' + pad(b.id), delta: b.total }); });
  rets.forEach(r => { const b = bmap[r.billId]; if (b && b.status !== 'cancelled' && (b.mode === 'Credit' || r.refund === 'Credit for next bill')) ev.push({ date: r.date, k: 1, id: r.id, label: 'Return, bill ' + pad(b.id), delta: -r.amount }); });
  pays.forEach(p => ev.push({ date: p.date, k: 2, id: p.id, label: 'Payment (' + p.mode + ')' + (p.note ? ', ' + p.note : ''), delta: -p.amount, pay: p.id, cancelled: p.status === 'cancelled' }));
  ev.sort((a, b) => (a.sd || a.date).localeCompare(b.sd || b.date) || a.k - b.k || a.id - b.id);
  let run = 0; ev.forEach(x => { if (!x.cancelled) run += x.delta; x.bal = run; });
  return { ev, balance: run };
}
async function loadCustList() {
  allCust = await db.customers.orderBy('name').toArray();
  $('clist').innerHTML = allCust.map(c => `<option value="${esc(c.name)}">`).join('');
}
async function refreshCustomers() {
  await loadCustList();
  const bal = await balances(); let owed = 0;
  $('ctable').tBodies[0].innerHTML = allCust.map(c => {
    const b = bal[c.id] || 0; if (b > 0) owed += b;
    return `<tr><td>${esc(c.name)}</td><td>${c.type}</td><td class="${b < 0 ? 'neg' : ''}">${money(b)}</td><td>${c.usualPayment ?? ''}</td><td><button data-copen="${c.id}">Open</button> <button data-cedit="${c.id}">Edit</button></td></tr>`;
  }).join('');
  $('owed').innerHTML = `<b>Total owed to you: Rs ${money(owed)}</b>`;
}
function clearC() { $('cform').reset(); $('cid').value = ''; }
$('ccancel').onclick = clearC;
$('cform').onsubmit = async e => {
  e.preventDefault();
  const id = $('cid').value ? Number($('cid').value) : null, name = $('cname').value.trim();
  if (allCust.some(c => c.id !== id && c.name.toLowerCase() === name.toLowerCase())) { toast('A customer with this name already exists'); return; }
  const rec = { name, type: $('cstype').value, whatsapp: $('cwa').value.trim(), usualPayment: num($('cusual').value), openingBalance: num($('copen').value) || 0 };
  const old = id ? await db.customers.get(id) : null; rec.openingDate = (old && old.openingDate) || today();
  if (id) await db.customers.update(id, rec); else await db.customers.add(rec);
  clearC(); toast('Customer saved'); refreshCustomers();
};
$('ctable').onclick = async e => {
  const o = e.target.dataset.copen, ed = e.target.dataset.cedit;
  if (o) showCust(Number(o));
  if (ed) {
    const c = await db.customers.get(Number(ed));
    $('cid').value = c.id; $('cname').value = c.name; $('cstype').value = c.type; $('cwa').value = c.whatsapp || ''; $('cusual').value = c.usualPayment ?? ''; $('copen').value = c.openingBalance || '';
    window.scrollTo(0, 0);
  }
};
async function showCust(id) {
  const c = await db.customers.get(id), L = await ledger(id);
  openCust = { c, L }; $('cdetail').hidden = false; $('crcpt').hidden = true;
  $('chead').innerHTML = `<b>${esc(c.name)}</b> &middot; ${c.type}${c.whatsapp ? ' &middot; ' + esc(c.whatsapp) : ' &middot; no WhatsApp number'}<br><span class="big">Balance: Rs ${money(L.balance)}</span>`;
  $('cpay').value = c.usualPayment ?? '';
  $('chist').tBodies[0].innerHTML = L.ev.slice(-30).reverse().map(x => `<tr class="${x.cancelled ? 'dim' : ''}"><td>${x.date}</td><td>${esc(x.label)}${x.cancelled ? ' (cancelled)' : ''}</td><td>${x.delta > 0 ? '+' : '-'}${money(Math.abs(x.delta))}</td><td>${money(x.bal)}</td><td>${x.pay && !x.cancelled ? `<button data-cx="${x.pay}">Cancel</button>` : ''}</td></tr>`).join('');
}
$('cpayb').onclick = async () => {
  const amt = Number($('cpay').value); if (!(amt > 0)) { toast('Enter an amount'); return; }
  const { c } = openCust, t = nowT(), mode = $('cmode').value;
  await db.payments.add({ customerId: c.id, date: today(), time: t, amount: amt, mode, note: '', status: 'ok' });
  await showCust(c.id);
  lastRcpt = `*${SHOP.name}*\nPayment received\nCustomer: ${c.name}\nDate: ${today()} ${t}\nReceived: Rs ${money(amt)} (${mode})\n*Balance: Rs ${money(openCust.L.balance)}*`;
  $('crcpt').hidden = false; toast('Payment recorded'); refreshCustomers();
};
$('chist').onclick = async e => {
  const id = e.target.dataset.cx; if (!id || !confirm('Cancel this payment?')) return;
  await db.payments.update(Number(id), { status: 'cancelled' });
  await showCust(openCust.c.id); refreshCustomers();
};
$('cstmt').onclick = () => {
  const { c, L } = openCust, bar = '--------------------------------';
  const t = `*${SHOP.name}*\nStatement for ${c.name}\nDate: ${today()}\n${bar}\n` +
    L.ev.filter(x => !x.cancelled).slice(-15).map(x => `${x.date}  ${x.label}  ${x.delta > 0 ? '+' : '-'}${money(Math.abs(x.delta))}`).join('\n') + `\n${bar}\n*Balance due: Rs ${money(L.balance)}*`;
  window.open('https://wa.me/' + waNum(c.whatsapp) + '?text=' + encodeURIComponent(t), '_blank');
};
$('crcpt').onclick = () => window.open('https://wa.me/' + waNum(openCust.c.whatsapp) + '?text=' + encodeURIComponent(lastRcpt), '_blank');

// Billing: pick a saved customer
$('bname').onchange = () => {
  const c = allCust.find(x => x.name.toLowerCase() === $('bname').value.trim().toLowerCase());
  curCust = c || null;
  if (c) { document.querySelector('#ctype button[data-t="' + c.type + '"]').click(); balances().then(b => { $('cnote').textContent = 'Saved customer. Balance: Rs ' + money(b[c.id] || 0); }); }
  else $('cnote').textContent = '';
};
$('bmode').onchange = () => { $('paidwrap').hidden = $('bmode').value !== 'Credit'; };
document.querySelector('[data-tab="billing"]').addEventListener('click', loadCustList);
loadCustList();
