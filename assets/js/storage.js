/* ==========================================================================
   PlywoodPro – storage.js
   Browser-side data layer for the prototype.

   IMPORTANT: LocalStorage is used only so the prototype works without a
   server. It is NOT a production database. Every collection here maps to a
   future Django model / PostgreSQL table, and every method maps to a future
   REST call, so the UI can be re-pointed at an API later.
   ========================================================================== */
window.PP = window.PP || {};

(function (PP) {
  'use strict';

  var NS = 'pp_';
  var DATA_VERSION = 15; // bump to force a re-seed after structural changes

  /* ---------- helpers ---------- */
  PP.uid = function (prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  };

  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(NS + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }
  function write(key, value) {
    localStorage.setItem(NS + key, JSON.stringify(value));
  }

  /* ---------- multi-company scoping ----------
     Masters (parties, vehicles, categories, companies, employees …) are
     shared by every own company. Transactions and company-owned records
     carry `books` (the own company's id) and are only visible while that company is
     selected in the top bar. Each party keeps a separate opening balance
     per company (party.openings[companyId]). */
  var SCOPED = { slips: 1, ledger: 1, stock: 1, stockAdjustments: 1, payments: 1, receipts: 1, incomeExpenses: 1, labourEntries: 1, banks: 1, labours: 1, productions: 1, purchases: 1, sales: 1, dryerLogs: 1, yardChecks: 1 };
  var SCOPED_SETTINGS = { cashOpening: 1, cashOpeningDate: 1 };
  var OPENING_FIELDS = ['openingBalance', 'openingType', 'openingDate'];
  var override = null;

  /* Modules an own company can switch on. Turning one off hides its menus,
     pages and dashboard parts for that company; no data is deleted. */
  PP.MODULES = [
    { key: 'plywood', label: 'Plywood', help: 'Plywood BOM, plywood production and plywood sales' },
    { key: 'veneer', label: 'Veneer', help: 'Veneer BOM, veneer production (peeling) and the dryer log' },
    { key: 'resin', label: 'Resin', help: 'Resin BOM and resin production; adds the Chemicals category (formalin, powder)' },
    { key: 'weighbridge', label: 'Weighbridge', help: 'Weighing slips, weighbridge income and the slip register' }
  ];
  PP.DEFAULT_MODULES = ['plywood', 'veneer'];
  PP.Company = {
    /** Modules switched on for a company (default for older records: everything but resin). */
    modules: function (c) {
      c = c || PP.Company.current() || {};
      return Array.isArray(c.modules) ? c.modules : ['plywood', 'veneer', 'weighbridge'];
    },
    has: function (key, c) { return PP.Company.modules(c).indexOf(key) !== -1; },
    /** Every active own company, in name order. */
    all: function () {
      return read('companies', []).filter(function (c) { return c.isOwn && c.status === 'Active'; })
        .sort(function (a, b) { return a.name.localeCompare(b.name); });
    },
    /** Active own companies the signed-in employee may open. */
    list: function () {
      return PP.Company.all().filter(function (c) { return !PP.Auth || PP.Auth.hasCompany(c.id); });
    },
    id: function () {
      if (override) return override;
      var list = PP.Company.list();
      var saved = localStorage.getItem('pp_company');
      if (saved && list.some(function (c) { return c.id === saved; })) return saved;
      return list.length ? list[0].id : null;
    },
    current: function () {
      var id = PP.Company.id();
      return read('companies', []).filter(function (c) { return c.id === id; })[0] || {};
    },
    select: function (id) { localStorage.setItem('pp_company', id); },
    /** Run fn with another company selected (used by sample data). */
    use: function (id, fn) { var prev = override; override = id; try { return fn(); } finally { override = prev; } },
    isScoped: function (coll) { return !!SCOPED[coll]; }
  };

  function cid() { return PP.Company.id(); }
  function fyStartToday() { return '20' + PP.financialYear().slice(0, 2) + '-04-01'; }

  /** Party as seen by the selected company: its opening balance is that company's. */
  function overlayParty(p) {
    var op = (p.openings || {})[cid()];
    var o = Object.assign({}, p);
    o.openingBalance = op ? op.openingBalance : 0;
    o.openingType = op ? op.openingType : (p.type === 'Customer' ? 'Receivable' : 'Payable');
    o.openingDate = op ? op.openingDate : fyStartToday();
    return o;
  }
  /** Move flat opening fields into party.openings[selected company]. */
  function storeParty(target, src) {
    var has = OPENING_FIELDS.some(function (f) { return Object.prototype.hasOwnProperty.call(src, f); });
    var out = Object.assign({}, target, src);
    OPENING_FIELDS.forEach(function (f) { delete out[f]; });
    out.openings = Object.assign({}, target.openings || {});
    if (has) {
      var prev = out.openings[cid()] || {};
      out.openings[cid()] = {
        openingBalance: src.openingBalance !== undefined ? Number(src.openingBalance) || 0 : prev.openingBalance || 0,
        openingType: src.openingType || prev.openingType || 'Payable',
        openingDate: src.openingDate || prev.openingDate || fyStartToday()
      };
    }
    return out;
  }
  function inScope(coll, r) { return !SCOPED[coll] || r.books === cid(); }

  /* ---------- generic collection API ---------- */
  var DB = {
    /** Every row of a collection, ignoring the company filter. */
    raw: function (coll) { return read(coll, []); },
    all: function (coll) {
      var rows = read(coll, []);
      if (SCOPED[coll]) { var c = cid(); rows = rows.filter(function (r) { return r.books === c; }); }
      if (coll === 'parties') rows = rows.map(overlayParty);
      return rows;
    },
    /** Replace the selected company's rows (other companies' rows are kept). */
    saveAll: function (coll, rows) {
      if (SCOPED[coll]) {
        var c = cid();
        var others = read(coll, []).filter(function (r) { return r.books !== c; });
        rows.forEach(function (r) { r.books = r.books || c; });
        write(coll, others.concat(rows));
      } else if (coll === 'parties') {
        write(coll, rows.map(function (r) { return storeParty({}, r); }));
      } else {
        write(coll, rows);
      }
    },
    get: function (coll, id) {
      if (!id) return null;
      var rows = read(coll, []);
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].id === id) {
          if (!inScope(coll, rows[i])) return null;
          return coll === 'parties' ? overlayParty(rows[i]) : rows[i];
        }
      }
      return null;
    },
    where: function (coll, fn) { return DB.all(coll).filter(fn); },
    insert: function (coll, rec) {
      var rows = read(coll, []);
      rec.id = rec.id || PP.uid(coll.slice(0, 3));
      rec.createdAt = rec.createdAt || new Date().toISOString();
      if (SCOPED[coll]) rec.books = rec.books || cid();
      var stored = coll === 'parties' ? storeParty({}, rec) : rec;
      rows.push(stored);
      write(coll, rows);
      return coll === 'parties' ? overlayParty(stored) : rec;
    },
    update: function (coll, id, patch) {
      var rows = read(coll, []);
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].id === id && inScope(coll, rows[i])) {
          var meta = { id: id, updatedAt: new Date().toISOString() };
          if (coll === 'parties') rows[i] = storeParty(rows[i], Object.assign({}, patch, meta));
          else rows[i] = Object.assign({}, rows[i], patch, meta, SCOPED[coll] ? { books: rows[i].books } : {});
          write(coll, rows);
          return coll === 'parties' ? overlayParty(rows[i]) : rows[i];
        }
      }
      return null;
    },
    remove: function (coll, id) {
      write(coll, read(coll, []).filter(function (r) { return !(r.id === id && inScope(coll, r)); }));
    },
    setting: function (key, fallback) {
      var s = read('settings', {});
      var k = SCOPED_SETTINGS[key] ? key + '@' + cid() : key;
      return Object.prototype.hasOwnProperty.call(s, k) ? s[k] : fallback;
    },
    setSetting: function (key, value) {
      var s = read('settings', {});
      s[SCOPED_SETTINGS[key] ? key + '@' + cid() : key] = value;
      write('settings', s);
    },
    clearAll: function () {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf(NS) === 0 && ['pp_session', 'pp_sidebar', 'pp_nav_groups', 'pp_company'].indexOf(k) === -1) localStorage.removeItem(k);
      });
    }
  };
  PP.DB = DB;

  /* ---------- Indian financial year + document numbers ---------- */
  PP.financialYear = function (isoDate) {
    var d = isoDate ? new Date(isoDate + (isoDate.length === 10 ? 'T00:00:00' : '')) : new Date();
    var y = d.getFullYear();
    var start = d.getMonth() >= 3 ? y : y - 1;
    return String(start).slice(2) + '-' + String(start + 1).slice(2);
  };

  /**
   * Next unique document number, e.g. WB/26-27/0016.
   * @param {string} prefix   WB | PAY | RCT | INC | EXP
   * @param {string} date     ISO date the document belongs to
   * @param {string} coll     collection to check for uniqueness
   * @param {string} field    field holding the number
   */
  PP.nextNumber = function (prefix, date, coll, field) {
    var fy = PP.financialYear(date);
    var counters = read('counters', {});
    var key = (cid() || '') + ':' + prefix + '/' + fy;
    var n = counters[key] || 0;
    var existing = {};
    DB.all(coll).forEach(function (r) { existing[r[field]] = true; });
    var num, code = companyCode();
    do {
      n += 1;
      num = code + prefix + '/' + fy + '/' + String(n).padStart(4, '0');
    } while (existing[num]);
    counters[key] = n;
    write('counters', counters);
    return num;
  };
  /** Preview the next number without consuming it. */
  PP.peekNumber = function (prefix, date) {
    var fy = PP.financialYear(date);
    var n = (read('counters', {})[(cid() || '') + ':' + prefix + '/' + fy] || 0) + 1;
    return companyCode() + prefix + '/' + fy + '/' + String(n).padStart(4, '0');
  };
  /** Each own company's document code goes in front of its numbers, e.g. PPL/WB/26-27/0001. */
  function companyCode() { var c = PP.Company.current(); return c && c.code ? c.code + '/' : ''; }

  /* ---------- IndexedDB image store ----------
     Slip photos are stored as Blobs in IndexedDB (not Base64 in
     LocalStorage). Key format: "<slipId>:<slot>" where slot is
     front | back | gross | tare. */
  var IDB_NAME = 'plywoodpro-images';
  var STORE = 'images';
  var dbPromise = null;

  function openIDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('IndexedDB is not available in this browser')); return; }
      var req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbPromise;
  }
  function tx(mode, fn) {
    return openIDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, mode);
        var store = t.objectStore(STORE);
        var result = fn(store);
        t.oncomplete = function () { resolve(result && result.result !== undefined ? result.result : undefined); };
        t.onerror = function () { reject(t.error); };
      });
    });
  }

  PP.Images = {
    SLOTS: [
      { key: 'front', label: 'Vehicle Front Picture' },
      { key: 'back', label: 'Vehicle Back Picture' },
      { key: 'gross', label: 'Gross Weight Reading' },
      { key: 'tare', label: 'Tare Weight Reading' }
    ],
    put: function (key, blob) { return tx('readwrite', function (s) { return s.put(blob, key); }); },
    get: function (key) { return tx('readonly', function (s) { return s.get(key); }); },
    remove: function (key) { return tx('readwrite', function (s) { return s.delete(key); }); },
    clear: function () { return tx('readwrite', function (s) { return s.clear(); }); },
    removeForSlip: function (slipId) {
      return Promise.all(PP.Images.SLOTS.map(function (sl) { return PP.Images.remove(slipId + ':' + sl.key); }));
    },
    /** Returns an object URL for a slip image; draws a sample image for seeded slips. */
    url: function (slip, slot) {
      var key = slip.id + ':' + slot;
      return PP.Images.get(key).then(function (blob) {
        if (blob) return URL.createObjectURL(blob);
        if (!slip.sample || (slip.images && slip.images[slot] === false)) return null;
        return PP.Images.samplePicture(slip, slot).then(function (b) {
          return PP.Images.put(key, b).then(function () { return URL.createObjectURL(b); });
        });
      }).catch(function () { return null; });
    },
    /** Resize an uploaded photo (max 1280px, JPEG) before storing it. */
    compress: function (file) {
      return new Promise(function (resolve, reject) {
        var img = new Image();
        var src = URL.createObjectURL(file);
        img.onload = function () {
          var max = 1280;
          var scale = Math.min(1, max / Math.max(img.width, img.height));
          var c = document.createElement('canvas');
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(src);
          c.toBlob(function (b) { b ? resolve(b) : reject(new Error('Could not process image')); }, 'image/jpeg', 0.82);
        };
        img.onerror = function () { URL.revokeObjectURL(src); reject(new Error('This file is not a readable image')); };
        img.src = src;
      });
    },
    /** Draws a stand-in photo for seeded sample slips. */
    samplePicture: function (slip, slot) {
      return new Promise(function (resolve) {
        var c = document.createElement('canvas');
        c.width = 640; c.height = 420;
        var g = c.getContext('2d');
        var veh = PP.DB.get('vehicles', slip.vehicleId) || { number: '' };
        if (slot === 'gross' || slot === 'tare') {
          g.fillStyle = '#2b2f33'; g.fillRect(0, 0, 640, 420);
          g.fillStyle = '#111'; g.fillRect(60, 110, 520, 170);
          g.strokeStyle = '#555'; g.lineWidth = 6; g.strokeRect(60, 110, 520, 170);
          g.fillStyle = '#ff3b30'; g.font = 'bold 96px monospace'; g.textAlign = 'right';
          var w = slot === 'gross' ? slip.gross : slip.tare;
          g.fillText(String(w), 520, 230);
          g.fillStyle = '#ddd'; g.font = 'bold 26px sans-serif'; g.textAlign = 'left';
          g.fillText((slot === 'gross' ? 'GROSS' : 'TARE') + ' WEIGHT · kg', 60, 90);
          g.font = '20px sans-serif'; g.fillStyle = '#9aa';
          g.fillText('Weighbridge indicator · ' + slip.slipNo, 60, 330);
          g.fillText(new Date(slip.createdAt).toLocaleString('en-IN'), 60, 360);
        } else {
          var sky = g.createLinearGradient(0, 0, 0, 420);
          sky.addColorStop(0, '#cfe3e8'); sky.addColorStop(1, '#eef2ee');
          g.fillStyle = sky; g.fillRect(0, 0, 640, 420);
          g.fillStyle = '#8d8d86'; g.fillRect(0, 330, 640, 90);
          var hue = (slip.slipNo.charCodeAt(slip.slipNo.length - 1) * 37) % 360;
          g.fillStyle = 'hsl(' + hue + ',45%,42%)';
          if (slot === 'front') {
            g.fillRect(190, 120, 260, 190); g.fillStyle = '#bcd7e6'; g.fillRect(215, 140, 210, 80);
            g.fillStyle = '#222'; g.fillRect(200, 300, 60, 40); g.fillRect(380, 300, 60, 40);
            g.fillStyle = '#fff'; g.fillRect(250, 250, 140, 34);
          } else {
            g.fillRect(150, 90, 340, 220);
            g.fillStyle = '#7a5230'; for (var i = 0; i < 5; i++) g.fillRect(165, 105 + i * 28, 310, 18);
            g.fillStyle = '#222'; g.fillRect(170, 300, 60, 40); g.fillRect(410, 300, 60, 40);
            g.fillStyle = '#fff'; g.fillRect(250, 262, 140, 34);
          }
          g.fillStyle = '#111'; g.font = 'bold 18px sans-serif'; g.textAlign = 'center';
          g.fillText(veh.number, 320, slot === 'front' ? 273 : 285);
          g.fillStyle = '#334'; g.font = '18px sans-serif';
          g.fillText((slot === 'front' ? 'Front view' : 'Back view') + ' · sample image', 320, 395);
        }
        c.toBlob(function (b) { resolve(b); }, 'image/jpeg', 0.8);
      });
    }
  };

  /* ---------- simulated weighbridge reader ----------
     Replace PP.Weighbridge.read() with a call to the real indicator
     (serial port / local agent / backend endpoint) later. */
  PP.Weighbridge = {
    simulated: true,
    read: function (kind, current) {
      return new Promise(function (resolve) {
        setTimeout(function () {
          var base = kind === 'tare' ? 6500 + Math.random() * 3500 : 14000 + Math.random() * 12000;
          resolve(Math.round(base / 10) * 10);
        }, 700);
      });
    }
  };

  /* ---------- bootstrapping ---------- */
  /** Called once per page by app.js after every script has loaded. */
  PP.boot = function () {
    return new Promise(function (resolve) {
      if (read('version', 0) !== DATA_VERSION) {
        DB.clearAll();
        PP.seed();
        write('version', DATA_VERSION);
        PP.Images.clear().catch(function () {}).then(resolve);
      } else {
        resolve();
      }
    });
  };

  PP.resetDemoData = function () {
    DB.clearAll();
    return PP.Images.clear().catch(function () {}).then(function () {
      PP.seed();
      write('version', DATA_VERSION);
    });
  };
})(window.PP);
