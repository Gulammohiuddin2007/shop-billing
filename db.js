// Local database stored inside the tablet's browser (works offline).
const db = new Dexie('shopdb');
db.version(1).stores({
  products: '++id, name, code',
  stockIn: '++id, productId, date'
});
// Ask Chrome not to clear this data when storage runs low.
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
db.version(2).stores({ bills: '++id, date, customerType' });
db.version(3).stores({ returns: '++id, billId, date' });
db.version(4).stores({
  bills: '++id, date, customerType, customerId',
  customers: '++id, name',
  payments: '++id, customerId, date'
});
db.version(5).stores({ repacks: '++id, date' });
