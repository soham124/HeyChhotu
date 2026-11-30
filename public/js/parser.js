/*
 * Chotu Hinglish command parser.
 * Turns a spoken sentence (Latin Hinglish, Devanagari, or a mix) into a structured action.
 * Works fully offline, no API key needed. Shared by browser and Node (tests).
 */
(function (root) {
  'use strict';

  // ---------- Devanagari -> Latin ----------
  const WORDS = {
    'उधार': 'udhaar', 'उधारी': 'udhaar', 'को': 'ko', 'ने': 'ne', 'का': 'ka', 'की': 'ki', 'के': 'ke', 'से': 'se',
    'दिए': 'diye', 'दिये': 'diye', 'दे': 'de', 'दिया': 'diya', 'दी': 'di', 'दो': 'do', 'किलो': 'kilo', 'लीटर': 'litre',
    'पैकेट': 'packet', 'रुपये': 'rupaye', 'रुपए': 'rupaye', 'रुपया': 'rupaye', 'रूपये': 'rupaye', 'शक्कर': 'cheeni',
    'चीनी': 'cheeni', 'आटा': 'aata', 'चावल': 'chawal', 'तेल': 'tel', 'दाल': 'daal', 'नमक': 'namak', 'चाय': 'chai',
    'चायपत्ती': 'chai', 'दूध': 'doodh', 'साबुन': 'sabun', 'बिस्कुट': 'biscuit', 'कितना': 'kitna', 'कितनी': 'kitni',
    'कितने': 'kitne', 'बचा': 'bacha', 'बची': 'bachi', 'बचे': 'bache', 'स्टॉक': 'stock', 'स्टोक': 'stock', 'हिसाब': 'hisaab',
    'आज': 'aaj', 'जमा': 'jama', 'आया': 'aaya', 'आई': 'aayi', 'आए': 'aaye', 'आये': 'aaye', 'बेचा': 'becha', 'बेची': 'bechi',
    'बेचे': 'beche', 'एक': 'ek', 'तीन': 'teen', 'चार': 'chaar', 'पांच': 'paanch', 'पाँच': 'paanch', 'छह': 'chhah',
    'छः': 'chhah', 'सात': 'saat', 'आठ': 'aath', 'नौ': 'nau', 'दस': 'das', 'बीस': 'bees', 'पच्चीस': 'pachchees',
    'तीस': 'tees', 'चालीस': 'chaalis', 'पचास': 'pachaas', 'सौ': 'sau', 'हज़ार': 'hazaar', 'हजार': 'hazaar',
    'आधा': 'aadha', 'डेढ़': 'dedh', 'डेढ': 'dedh', 'ढाई': 'dhaai', 'सवा': 'sava', 'बाकी': 'baaki', 'बाक़ी': 'baaki',
    'जी': 'ji', 'है': 'hai', 'हैं': 'hain', 'दिन': 'din', 'नकद': 'nakad', 'नक़द': 'nakad', 'कैश': 'cash', 'लिख': 'likh',
    'लिखो': 'likho', 'मिले': 'mile', 'मिला': 'mila', 'वापस': 'wapas', 'चुकाया': 'chukaya', 'चुकाए': 'chukaye',
  };
  const CONS = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
    'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p',
    'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h' };
  const NUKTA = { 'k': 'q', 'kh': 'kh', 'g': 'g', 'j': 'z', 'd': 'r', 'dh': 'rh', 'ph': 'f', 'y': 'y' };
  const VOW = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri', 'ऑ': 'o' };
  const MATRA = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॉ': 'o', 'ॅ': 'e' };
  const DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };

  function translitWord(w) {
    if (WORDS[w]) return WORDS[w];
    let out = '', pendingA = false, lastCons = '';
    const flush = () => { if (pendingA) { out += 'a'; pendingA = false; } };
    for (const ch of w) {
      if (CONS[ch]) { flush(); out += CONS[ch]; lastCons = CONS[ch]; pendingA = true; }
      else if (ch === '़') { if (lastCons && NUKTA[lastCons]) { out = out.slice(0, -lastCons.length) + NUKTA[lastCons]; lastCons = NUKTA[lastCons]; } }
      else if (MATRA[ch]) { out += MATRA[ch]; pendingA = false; }
      else if (ch === '्') { pendingA = false; }
      else if (ch === 'ं' || ch === 'ँ') { flush(); out += 'n'; }
      else if (ch === 'ः') { flush(); out += 'h'; }
      else if (VOW[ch]) { flush(); out += VOW[ch]; }
      else if (DIGITS[ch]) { flush(); out += DIGITS[ch]; }
      else { flush(); out += ch; }
    }
    // schwa deletion at word end (रमेश -> ramesh, not ramesha)
    return out;
  }

  function translit(text) {
    return text.replace(/[ऀ-ॿ]+/g, (w) => translitWord(w));
  }

  // ---------- phonetic key: makes "cheeni", "chini", "chīnī" compare equal ----------
  function key(s) {
    return String(s).toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .replace(/aa+/g, 'a').replace(/ee+/g, 'i').replace(/ii+/g, 'i').replace(/oo+/g, 'u').replace(/uu+/g, 'u')
      .replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k').replace(/ck/g, 'k')
      .replace(/(.)\1+/g, '$1');
  }

  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m || !n) return m || n;
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }

  function close(a, b) {
    if (a === b) return true;
    const L = Math.min(a.length, b.length);
    if (L < 4) return false;
    return lev(a, b) <= (L >= 6 ? 2 : 1);
  }

  // ---------- numbers ----------
  const NUM = {
    ek: 1, ik: 1, char: 4, chaar: 4, teen: 3, tin: 3, paanch: 5, panch: 5, paach: 5, chhe: 6, chhah: 6, chhai: 6, che: 6,
    saat: 7, sat: 7, aath: 8, ath: 8, nau: 9, das: 10, dus: 10, gyarah: 11, baarah: 12, barah: 12, terah: 13,
    chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19, bees: 20, bis: 20, pachchees: 25,
    pachees: 25, tees: 30, chalis: 40, chaalis: 40, pachaas: 50, pachas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90,
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
    thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
    aadha: 0.5, adha: 0.5, half: 0.5, dedh: 1.5, dhaai: 2.5, dhai: 2.5, sava: 1.25, paav: 0.25, pav: 0.25,
  };
  const MULT = { sau: 100, so: 100, hundred: 100, hazaar: 1000, hazar: 1000, thousand: 1000, lakh: 100000 };
  const UNITS = {
    kilo: 'kg', kg: 'kg', kilogram: 'kg', kgs: 'kg', kilos: 'kg', litre: 'litre', liter: 'litre', ltr: 'litre', l: 'litre',
    packet: 'packet', packets: 'packet', pack: 'packet', paket: 'packet', piece: 'piece', pieces: 'piece', pcs: 'piece',
    dabba: 'packet', dabbe: 'packet', gram: 'gram', grams: 'gram', gm: 'gram', bori: 'bori', bottle: 'packet',
  };
  const MONEY_AFTER = new Set(['rupaye', 'rupaya', 'rupay', 'rupee', 'rupees', 'rs', 'rupiya', 'rupiye', 'ka', 'ke', 'ki']);

  // Collapse number words into numeric tokens: "paanch sau" -> 500, "do hazaar paanch sau" -> 2500
  function collapseNumbers(tokens) {
    const out = [];
    let total = null, cur = null;
    const isNumWord = (t, next) => {
      if (/^\d+(\.\d+)?$/.test(t)) return true;
      if (t === 'do') return !!next && (MULT[next] !== undefined || UNITS[next] !== undefined || NUM[next] !== undefined || /^\d/.test(next) || ITEM_WORDS.has(key(next)));
      return NUM[t] !== undefined;
    };
    const emit = () => {
      if (total !== null || cur !== null) out.push(String((total || 0) + (cur || 0)));
      total = null; cur = null;
    };
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i], next = tokens[i + 1];
      if (isNumWord(t, next)) {
        const v = /^\d/.test(t) ? parseFloat(t) : (t === 'do' ? 2 : NUM[t]);
        if (cur !== null && cur >= 1 && v < 10 && cur % 10 === 0 && cur < 100) cur += v; // twenty five
        else if (cur !== null) { emit(); cur = v; }
        else cur = v;
      } else if (MULT[t] !== undefined && (cur !== null || total !== null)) {
        const m = MULT[t];
        if (m >= 1000) { total = (total || 0) + (cur === null ? 1 : cur) * m; cur = null; }
        else { cur = (cur === null ? 1 : cur) * m; }
      } else {
        emit();
        out.push(t);
      }
    }
    emit();
    return out;
  }

  // ---------- catalogue ----------
  const ITEM_SYNONYMS = {
    cheeni: ['cheeni', 'chini', 'cheni', 'sugar', 'shakkar', 'shakar', 'chinni'],
    aata: ['aata', 'atta', 'ata', 'flour', 'aatta'],
    chawal: ['chawal', 'chaval', 'chawl', 'rice', 'chaawal'],
    tel: ['tel', 'oil', 'teil', 'tail'],
    daal: ['daal', 'dal', 'dhal', 'lentil', 'dall'],
    namak: ['namak', 'salt', 'namakk', 'nimak'],
    chai: ['chai', 'chay', 'tea', 'chaipatti', 'chaypatti', 'patti'],
    doodh: ['doodh', 'dudh', 'milk', 'dood'],
    sabun: ['sabun', 'saabun', 'soap', 'sabon'],
    biscuit: ['biscuit', 'biskut', 'biscuits', 'biskit', 'biscut', 'biskoot'],
  };
  const ITEM_WORDS = new Set();
  Object.values(ITEM_SYNONYMS).forEach((l) => l.forEach((w) => ITEM_WORDS.add(key(w))));

  const KW = (list) => new Set(list.map(key));
  const K = {
    udhaar: KW(['udhaar', 'udhar', 'udhari', 'udhaari', 'credit', 'khata', 'khate', 'likh', 'likho', 'likhdo', 'likhna', 'baaki', 'odhar']),
    pay: KW(['jama', 'chukaya', 'chukaye', 'chukai', 'wapas', 'lautaye', 'lautaya', 'paid', 'payment', 'mile', 'mila', 'mili', 'diye', 'diya', 'deke', 'de']),
    sale: KW(['becha', 'bechi', 'beche', 'bech', 'bika', 'biki', 'bike', 'sale', 'sold', 'nakad', 'cash', 'naqad', 'nagad', 'kharida', 'liya', 'liye', 'le', 'gaya']),
    add: KW(['aaya', 'aayi', 'aaye', 'aya', 'ayi', 'aye', 'mangaya', 'mangwaya', 'bhara', 'add', 'jodo', 'jod', 'daalo', 'aagaya', 'arrived', 'naya', 'nayi']),
    q: KW(['kitna', 'kitni', 'kitne', 'kya', 'how', 'much', 'bacha', 'bachi', 'bache', 'bachaa', 'left', 'khatam', 'check', 'batao', 'bataao', 'dikhao']),
    stock: KW(['stock', 'stok', 'istock', 'maal', 'saman', 'samaan', 'inventory']),
    summary: KW(['hisaab', 'hisab', 'summary', 'report', 'kamai', 'galla', 'galla']),
    overdue: KW(['overdue', 'kiska', 'kiske', 'kinka', 'reminder', 'yaad', 'pending', 'bakaya', 'bakaaya']),
    nakad: KW(['nakad', 'cash', 'naqad', 'nagad']),
    filler: KW(['ji', 'sahab', 'saab', 'bhai', 'bhaiya', 'didi', 'aunty', 'uncle', 'madam', 'sir', 'ko', 'ne', 'ka', 'ki', 'ke', 'se', 'hai', 'hain', 'aur', 'and', 'the', 'of', 'to', 'rupaye', 'rs', 'rupees', 'mein', 'me', 'diye', 'diya', 'de', 'do', 'gaye', 'gaya', 'dena', 'lena', 'liya', 'kar', 'karo', 'please', 'abhi', 'aaj', 'kal', 'wala', 'wale', 'wali', 'chotu', 'chhotu', 'hey', 'hi', 'haan', 'na', 'nahi', 'bhi', 'sab', 'total']),
  };

  function tokenize(text) {
    let t = translit(String(text || ''));
    t = t.toLowerCase()
      .replace(/₹\s*/g, ' rs ')
      .replace(/(\d),(\d)/g, '$1$2')
      .replace(/(\d)\s*(kg|kilo|rs|ltr|l|gm|gram)\b/g, '$1 $2')
      .replace(/\b(rs|inr)\.?(\d)/g, 'rs $2')
      .replace(/[^a-z0-9.\s]/g, ' ')
      .replace(/\.(?!\d)/g, ' ');
    return collapseNumbers(t.split(/\s+/).filter(Boolean));
  }

  function matchItem(tok, stock) {
    const k = key(tok);
    if (!k) return null;
    for (const item of stock) {
      const syns = (ITEM_SYNONYMS[item.key] || [item.key]).concat([item.name]);
      if (syns.some((s) => key(s) === k)) return item.key;
    }
    if (k.length >= 4) {
      for (const item of stock) {
        const syns = (ITEM_SYNONYMS[item.key] || [item.key]).concat([item.name]);
        if (syns.some((s) => close(key(s), k))) return item.key;
      }
    }
    return null;
  }

  function matchCustomer(tokens, customers) {
    // try two-word then one-word windows
    for (let i = 0; i < tokens.length; i++) {
      for (const c of customers) {
        const ck = key(c.name.replace(/\bji\b/i, ''));
        const one = key(tokens[i]);
        const two = key(tokens[i] + (tokens[i + 1] || ''));
        if (one && (one === ck || close(one, ck))) return { customer: c.name, index: i, span: 1 };
        if (two && two !== one && (two === ck || two === key(c.name))) return { customer: c.name, index: i, span: 2 };
      }
    }
    return null;
  }

  function guessNewName(tokens, used) {
    // "<Name> ko ..." / "<Name> ne ..." / "<Name> se ..." where Name is not a known word
    for (let i = 0; i < tokens.length - 1; i++) {
      const nxt = tokens[i + 1];
      if (!['ko', 'ne', 'se', 'ka', 'ki', 'ke'].includes(nxt)) continue;
      const t = tokens[i];
      if (used.has(i) || /\d/.test(t) || t.length < 3) continue;
      const k = key(t);
      const known = Object.values(K).some((s) => s.has(k)) || ITEM_WORDS.has(k) || UNITS[t] || NUM[t] !== undefined || MULT[t];
      if (known) continue;
      return { customer: t.charAt(0).toUpperCase() + t.slice(1), index: i, isNew: true };
    }
    return null;
  }

  /**
   * parse(text, ctx) -> action or null
   * ctx = { customers:[{name,balance}], stock:[{key,name,unit,qty,price}] }
   * action = { intent, customer?, isNew?, amount?, items:[{key,qty}], confidence, tokens }
   */
  function parse(text, ctx) {
    const customers = (ctx && ctx.customers) || [];
    const stock = (ctx && ctx.stock) || [];
    const tokens = tokenize(text);
    if (!tokens.length) return null;
    const keys = tokens.map(key);
    const has = (set) => keys.some((k) => set.has(k));
    const used = new Set();

    // customer
    let cust = matchCustomer(tokens, customers);
    if (cust) for (let j = 0; j < cust.span; j++) used.add(cust.index + j);

    // items with quantities
    const items = [];
    tokens.forEach((t, i) => {
      if (used.has(i)) return;
      const itemKey = matchItem(t, stock);
      if (!itemKey) return;
      used.add(i);
      let qty = null, worth = null, unit = null;
      // look back up to 3 tokens for "<num> [unit]" or "<num> ka/rupaye ka"
      for (let b = i - 1; b >= Math.max(0, i - 3); b--) {
        if (used.has(b)) break;
        if (UNITS[tokens[b]]) { unit = UNITS[tokens[b]]; used.add(b); continue; }
        if (MONEY_AFTER.has(tokens[b])) { worth = true; used.add(b); continue; }
        if (/^\d/.test(tokens[b])) {
          const v = parseFloat(tokens[b]);
          if (!unit && !worth && v >= 20) break; // "Ramesh ko 500 cheeni": 500 is money, not 500 kg
          qty = v; used.add(b); break;
        }
        break;
      }
      const sItem = stock.find((s) => s.key === itemKey);
      if (qty !== null && worth && sItem && sItem.price) { qty = Math.round((qty / sItem.price) * 100) / 100; }
      else if (qty !== null && unit === 'gram') qty = qty / 1000;
      const existing = items.find((x) => x.key === itemKey);
      if (existing) existing.qty += qty || 1;
      else items.push({ key: itemKey, qty: qty === null ? 1 : qty, qtyGuessed: qty === null });
    });

    // amount = first remaining number (prefer one marked as rupees)
    let amount = null;
    tokens.forEach((t, i) => {
      if (used.has(i) || !/^\d/.test(t)) return;
      const nextIsMoney = MONEY_AFTER.has(tokens[i + 1] || '') || tokens[i - 1] === 'rs';
      if (amount === null || nextIsMoney) { amount = parseFloat(t); }
      used.add(i);
    });

    if (!cust) {
      const g = guessNewName(tokens, used);
      if (g && (amount !== null || items.length) ) { cust = g; used.add(g.index); }
    }

    let afterIdx = cust ? cust.index + (cust.span || 1) : -1;
    while (cust && ['ji', 'sahab', 'saab', 'bhai', 'bhaiya', 'didi', 'madam', 'sir', 'uncle', 'aunty'].includes(tokens[afterIdx])) afterIdx++;
    const neAfter = cust && tokens[afterIdx] === 'ne';
    const seAfter = cust && tokens[afterIdx] === 'se';
    const isQ = has(K.q);
    let intent = null, confidence = 0.9;

    if (has(K.summary) || (keys.includes(key('aaj')) && keys.includes(key('bikri')))) intent = 'summary';
    else if (has(K.overdue) && !amount && !items.length) intent = 'overdue';
    else if (cust && isQ && amount === null && !items.length) intent = 'balance';
    else if (!cust && isQ && (has(K.stock) || items.length || keys.some((k) => ['bacha', 'bachi', 'bache'].includes(k)))) intent = 'stock_query';
    else if (!cust && has(K.stock) && !items.length && amount === null) intent = 'stock_query';
    else if (cust && (neAfter || (seAfter && has(K.pay)) || keys.some((k) => ['jama', 'chukaya', 'chukaye', 'paid', 'payment', 'vapas', 'lautaye'].includes(k))) && amount !== null && !has(K.udhaar)) intent = 'payment';
    else if (cust && has(K.nakad) && (amount !== null || items.length)) intent = 'sale';
    else if (cust && (amount !== null || items.length)) intent = 'udhaar';
    else if (!cust && items.length && has(K.add)) intent = 'stock_add';
    else if (!cust && items.length) intent = 'sale';
    else if (!cust && amount !== null && has(K.sale)) intent = 'sale';

    if (!intent) return null;
    if (cust && cust.isNew) confidence -= 0.25;
    if (items.some((x) => x.qtyGuessed) && intent !== 'stock_query') confidence -= 0.15;
    if ((intent === 'udhaar' || intent === 'payment') && amount === null && !items.length) return null;

    return {
      intent,
      customer: cust ? cust.customer : null,
      isNew: !!(cust && cust.isNew),
      amount,
      items: items.map(({ key: k, qty }) => ({ key: k, qty })),
      confidence: Math.max(0.1, confidence),
      tokens,
    };
  }

  const api = { parse, tokenize, translit, key, lev };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChotuParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
