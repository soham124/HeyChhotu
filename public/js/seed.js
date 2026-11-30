/* Demo data: 5 customers, 10 stock items, a few of today's entries so "Din ka hisaab" is never empty. */
(function (root) {
  'use strict';
  const DAY = 86400000;

  function seed(now) {
    now = now || Date.now();
    const today = new Date(now); today.setHours(9, 30, 0, 0);
    const t = (h, m) => today.getTime() + ((h - 9.5) * 60 + m) * 60000;
    return {
      version: 1,
      customers: [
        { name: 'Ramesh', balance: 1000, since: now - 6 * DAY, phone: '' },
        { name: 'Sharma ji', balance: 750, since: now - 12 * DAY, phone: '' },
        { name: 'Priya', balance: 320, since: now - 3 * DAY, phone: '' },
        { name: 'Imran', balance: 2300, since: now - 21 * DAY, phone: '' },
        { name: 'Suresh', balance: 900, since: now - 17 * DAY, phone: '' },
      ],
      stock: [
        { key: 'cheeni', name: 'Cheeni', unit: 'kilo', qty: 25, price: 45, low: 5 },
        { key: 'aata', name: 'Aata', unit: 'kilo', qty: 40, price: 40, low: 10 },
        { key: 'chawal', name: 'Chawal', unit: 'kilo', qty: 30, price: 60, low: 8 },
        { key: 'tel', name: 'Tel', unit: 'litre', qty: 12, price: 160, low: 4 },
        { key: 'daal', name: 'Daal', unit: 'kilo', qty: 18, price: 120, low: 5 },
        { key: 'namak', name: 'Namak', unit: 'kilo', qty: 3, price: 25, low: 5 },
        { key: 'chai', name: 'Chai patti', unit: 'packet', qty: 15, price: 120, low: 4 },
        { key: 'doodh', name: 'Doodh', unit: 'litre', qty: 20, price: 60, low: 6 },
        { key: 'sabun', name: 'Sabun', unit: 'piece', qty: 4, price: 35, low: 6 },
        { key: 'biscuit', name: 'Biscuit', unit: 'packet', qty: 48, price: 10, low: 12 },
      ],
      ledger: [
        { id: 1, ts: t(9, 40), type: 'sale', customer: null, amount: 240, items: [{ key: 'tel', qty: 1 }, { key: 'biscuit', qty: 8 }] },
        { id: 2, ts: t(10, 15), type: 'udhaar', customer: 'Priya', amount: 120, items: [{ key: 'doodh', qty: 2 }] },
        { id: 3, ts: t(10, 50), type: 'payment', customer: 'Ramesh', amount: 300, items: [] },
        { id: 4, ts: t(11, 5), type: 'sale', customer: null, amount: 180, items: [{ key: 'aata', qty: 3 }, { key: 'namak', qty: 1 }, { key: 'chai', qty: 0.5 }] },
      ].filter((e) => e.ts <= now),
      nextId: 5,
    };
  }

  const api = { seed, DAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChotuSeed = api;
})(typeof window !== 'undefined' ? window : globalThis);
