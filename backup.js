const TABLES = ['products', 'stockIn', 'bills', 'returns', 'customers', 'payments', 'repacks'];
const stamp = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16).replace('T', '-').replace(':', ''); };
async function makeBackup() {
  const data = { app: 'shop-billing', created: new Date().toISOString() };
  for (const t of TABLES) data[t] = await db.table(t).toArray();
  return new File([JSON.stringify(data)], 'shop-backup-' + stamp() + '.json', { type: 'application/json' });
}
function saveFile(file) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function showBk() {
  let t = null; try { t = localStorage.getItem('lastBackup'); } catch (e) {}
  const el = $('bk');
  if (!t) { el.textContent = 'No backup yet. Open the Backup tab.'; el.className = 'bad'; return; }
  const d = new Date(t);
  el.textContent = 'Last backup: ' + d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  el.className = (Date.now() - d) / 36e5 > 24 ? 'bad' : 'ok';
}
function markBackup() { try { localStorage.setItem('lastBackup', new Date().toISOString()); } catch (e) {} showBk(); }
$('bkgo').onclick = async () => { saveFile(await makeBackup()); markBackup(); toast('Backup saved'); };
$('bkshare').onclick = async () => {
  const f = await makeBackup();
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f], title: 'Shop backup' }); markBackup(); } catch (e) { /* cancelled */ }
  } else { saveFile(f); markBackup(); toast('Sharing is not available here, so the file was saved instead'); }
};
const csvCell = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
const toCSV = rows => '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
$('bkcsv').onclick = async () => {
  const [prods, stock, bills] = await Promise.all([db.products.orderBy('name').toArray(), stockMap(), db.bills.toArray()]);
  const p = [['Product', 'Code', 'Unit', 'Dukandar', 'Walk-in', 'Stock']].concat(prods.map(x => [x.name, x.code, x.unit, x.dukandarPrice, x.walkinPrice, stock[x.id] || 0]));
  const b = [['Bill', 'Date', 'Time', 'Customer', 'Mode', 'Status', 'Item', 'Qty', 'Listed', 'Charged']];
  bills.forEach(x => x.items.forEach(l => b.push([pad(x.id), x.date, x.time, x.customerName, x.mode, x.status, l.name, l.qty, l.listed, l.charged])));
  saveFile(new File([toCSV(p)], 'products-' + stamp() + '.csv', { type: 'text/csv' }));
  setTimeout(() => saveFile(new File([toCSV(b)], 'bills-' + stamp() + '.csv', { type: 'text/csv' })), 800);
};
$('bkfile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let data; try { data = JSON.parse(await f.text()); } catch (er) { toast('This is not a valid backup file'); return; }
  if (data.app !== 'shop-billing') { toast('This is not a shop backup file'); return; }
  if (!confirm('Restore will REPLACE all data on this device with the backup from ' + data.created + '. Continue?')) return;
  await db.transaction('rw', TABLES.map(t => db.table(t)), async () => {
    for (const t of TABLES) { await db.table(t).clear(); if (data[t] && data[t].length) await db.table(t).bulkAdd(data[t]); }
  });
  toast('Restored. Reloading...'); setTimeout(() => location.reload(), 1200);
};

// ---- PIN (stops casual access; it is not strong security) ----
const sha = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('shopbill:' + s)))).map(b => b.toString(16).padStart(2, '0')).join('');
const getPin = () => { try { return localStorage.getItem('pinhash'); } catch (e) { return null; } };
function lockNow() { $('lock').hidden = false; $('lpin').value = ''; $('lpin').focus(); }
function drawPin() { $('pinstate').textContent = getPin() ? 'PIN is ON' : 'PIN is OFF'; }
$('lbtn').onclick = async () => {
  if (await sha($('lpin').value) === getPin()) { $('lock').hidden = true; $('lmsg').textContent = ''; }
  else { $('lmsg').textContent = 'Wrong PIN'; $('lpin').value = ''; }
};
$('lpin').onkeydown = e => { if (e.key === 'Enter') $('lbtn').click(); };
$('pinset').onclick = async () => {
  const cur = getPin(), n = $('pinnew').value.trim();
  if (cur && (await sha($('pincur').value)) !== cur) { toast('Current PIN is wrong'); return; }
  if (!/^\d{4,8}$/.test(n)) { toast('PIN must be 4 to 8 digits'); return; }
  localStorage.setItem('pinhash', await sha(n)); $('pinnew').value = ''; $('pincur').value = ''; toast('PIN saved'); drawPin();
};
$('pinoff').onclick = async () => {
  const cur = getPin(); if (!cur) return;
  if ((await sha($('pincur').value)) !== cur) { toast('Enter the current PIN'); return; }
  localStorage.removeItem('pinhash'); $('pincur').value = ''; toast('PIN removed'); drawPin();
};
$('pinlock').onclick = () => { if (getPin()) lockNow(); else toast('Set a PIN first'); };
function refreshBackup() { drawPin(); showBk(); }
showBk(); drawPin(); if (getPin()) lockNow();
