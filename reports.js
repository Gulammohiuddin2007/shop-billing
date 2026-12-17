const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
async function costMap() {
  const pm = {}; (await db.products.toArray()).forEach(p => { pm[p.id] = p; });
  const cost = {}; await db.stockIn.orderBy('id').each(s => { cost[s.productId] = s.price; });
  const derived = {}; (await db.repacks.orderBy('id').toArray()).forEach(r => { if (r.status !== 'cancelled') r.outputs.forEach(o => { derived[o.productId] = r; }); });
  const get = pid => {
    if (cost[pid] > 0) return cost[pid];
    const r = derived[pid], p = pm[pid], s = r && pm[r.sourceId];
    return r && p && p.packSize && s && s.packSize && cost[r.sourceId] > 0 ? cost[r.sourceId] / s.packSize * p.packSize : 0;
  };
  return { get, pm };
}
const trs = (rows, cols) => rows.map(r => '<tr>' + cols.map(c => `<td>${c(r)}</td>`).join('') + '</tr>').join('');
async function refreshReports() {
  if (!$('rdate').value) $('rdate').value = today();
  const day = $('rdate').value, thr = Number($('rthr').value) || 0;
  const [bills, rets, stock, { get, pm }, sin] = await Promise.all([db.bills.toArray(), db.returns.toArray(), stockMap(), costMap(), db.stockIn.toArray()]);
  const bmap = {}; bills.forEach(b => { bmap[b.id] = b; });
  const live = bills.filter(b => b.status !== 'cancelled' && b.date === day);
  const rday = rets.filter(r => r.date === day && bmap[r.billId] && bmap[r.billId].status !== 'cancelled');
  const sales = live.reduce((s, b) => s + b.total, 0), back = rday.reduce((s, r) => s + r.amount, 0);
  const disc = live.reduce((s, b) => s + Math.max(0, b.subtotal - b.total), 0), modes = {};
  live.forEach(b => { modes[b.mode] = (modes[b.mode] || 0) + b.total; });
  const items = {}, slot = (id, name) => items[id] || (items[id] = { name, qty: 0, sales: 0, cost: 0 });
  live.forEach(b => b.items.forEach(l => { const x = slot(l.productId, l.name); x.qty += l.qty; x.sales += l.qty * l.charged; x.cost += l.qty * get(l.productId); }));
  rday.forEach(r => r.items.forEach(l => { const x = slot(l.productId, l.name); x.qty -= l.qty; x.sales -= l.qty * l.charged; x.cost -= l.qty * get(l.productId); }));
  const rows = Object.values(items).sort((a, b) => b.sales - a.sales);
  const profit = rows.reduce((s, x) => s + x.sales - x.cost, 0);
  $('rsumm').innerHTML = `<b>${day}</b><br>Bills: ${live.length} &middot; Sales: Rs ${money(sales)} &middot; Returns: Rs ${money(back)}<br><b>Net sales: Rs ${money(sales - back)}</b><br>Discount given: Rs ${money(disc)} &middot; Estimated profit: Rs ${money(profit)}<br>` +
    (Object.keys(modes).map(m => m + ' ' + money(modes[m])).join(' &middot; ') || 'No bills') + '<br><small>Credit = not yet paid. Profit uses the last purchase price.</small>';
  $('ritems').tBodies[0].innerHTML = trs(rows, [x => esc(x.name), x => x.qty, x => money(x.sales), x => money(x.sales - x.cost)]);
  const prods = Object.values(pm), seen = new Set(sin.map(s => s.productId)), cut = ago(30), sold = {};
  bills.forEach(b => { if (b.status !== 'cancelled' && b.date >= cut) b.items.forEach(l => { sold[l.productId] = (sold[l.productId] || 0) + l.qty; seen.add(l.productId); }); });
  const st = p => stock[p.id] || 0;
  $('rneg').tBodies[0].innerHTML = trs(prods.filter(p => st(p) < 0), [p => esc(p.name), p => st(p)]);
  $('rlow').tBodies[0].innerHTML = trs(prods.filter(p => seen.has(p.id) && st(p) >= 0 && st(p) <= thr).sort((a, b) => st(a) - st(b)), [p => esc(p.name), p => st(p)]);
  $('rtop').tBodies[0].innerHTML = trs(Object.entries(sold).sort((a, b) => b[1] - a[1]).slice(0, 10), [e => esc(pm[e[0]] ? pm[e[0]].name : '?'), e => e[1]]);
  const slow = prods.filter(p => st(p) > 0 && !sold[p.id]).map(p => esc(p.name));
  $('rslow').innerHTML = slow.length ? slow.slice(0, 40).join(', ') + (slow.length > 40 ? ' ... (+' + (slow.length - 40) + ' more)' : '') : 'None';
}
$('rdate').onchange = refreshReports; $('rthr').onchange = refreshReports;
