// Run: node test/parser.test.js
const assert = require('assert');
const { parse } = require('../public/js/parser.js');
const { seed } = require('../public/js/seed.js');
const ctx = seed();
const cases = [
  ['Ramesh ko 500 udhaar, 2 kilo cheeni', { intent: 'udhaar', customer: 'Ramesh', amount: 500, items: [['cheeni', 2]] }],
  ['Sharma ji ne 200 de diye', { intent: 'payment', customer: 'Sharma ji', amount: 200 }],
  ['Kitna stock bacha hai?', { intent: 'stock_query' }],
  ['cheeni kitni bachi hai', { intent: 'stock_query', items: [['cheeni', 1]] }],
  ['Suresh ne paanch sau diye', { intent: 'payment', customer: 'Suresh', amount: 500 }],
  ['Imran se five hundred mile', { intent: 'payment', customer: 'Imran', amount: 500 }],
  ['Priya ko do packet biscuit aur ek litre doodh', { intent: 'udhaar', customer: 'Priya', items: [['biscuit', 2], ['doodh', 1]] }],
  ['50 kilo aata aaya', { intent: 'stock_add', items: [['aata', 50]] }],
  ['dedh kilo daal becha', { intent: 'sale', items: [['daal', 1.5]] }],
  ['din ka hisaab batao', { intent: 'summary' }],
  ['Ramesh ka kitna udhaar hai', { intent: 'balance', customer: 'Ramesh' }],
  ['Mohan ko 300 udhaar likh do', { intent: 'udhaar', customer: 'Mohan', amount: 300, isNew: true }],
  ['रमेश को 500 उधार 2 किलो चीनी', { intent: 'udhaar', customer: 'Ramesh', amount: 500, items: [['cheeni', 2]] }],
  ['शर्मा जी ने 200 दे दिए', { intent: 'payment', customer: 'Sharma ji', amount: 200 }],
  ['इमरान ने दो हज़ार पांच सौ जमा किए', { intent: 'payment', customer: 'Imran', amount: 2500 }],
  ['kiska udhaar baaki hai', { intent: 'overdue' }],
  ['100 ka tel becha', { intent: 'sale', items: [['tel', 100 / 160]] }],
  ['Ramesh ko 500 gram namak', { intent: 'udhaar', customer: 'Ramesh', items: [['namak', 0.5]] }],
  ['hmm haan', null],
];
let fail = 0;
for (const [text, exp] of cases) {
  const got = parse(text, ctx);
  try {
    if (exp === null) { assert.strictEqual(got, null); }
    else {
      assert.ok(got, 'no parse');
      for (const k of ['intent', 'customer', 'amount', 'isNew']) if (k in exp) assert.strictEqual(got[k], exp[k], k);
      if (exp.items) assert.deepStrictEqual(got.items.map((i) => [i.key, Math.round(i.qty * 100) / 100]), exp.items.map(([k, q]) => [k, Math.round(q * 100) / 100]));
    }
    console.log('ok  ', text);
  } catch (e) { fail++; console.log('FAIL', text, '->', e.message, JSON.stringify(got && { ...got, tokens: got.tokens.join(' ') })); }
}
console.log(fail ? `${fail} failed` : 'all passed');
process.exit(fail ? 1 : 0);
