/* ==========================================================================
   PlywoodPro – stock.js
   Raw-material stock (Wood, Unsize, Waste) by subcategory.

   Stock movements live in the `stock` collection. Like ledger rows, each
   movement keeps sourceType + sourceId:
     • slip        → created automatically when an own-company Wood /
                     Unsize / Waste slip is saved (re-saving replaces it,
                     voiding a slip removes it)
     • adjustment  → manual stock in / out (opening stock, issue to
                     production, wastage, physical count …)

   Quantity received from a slip:
     Wood          → Net Weight − Deduction  (accepted weight)
     Waste/Unsize  → Net Weight
   ========================================================================== */
window.PP = window.PP || {};
PP.pages = PP.pages || {};

(function (PP, $) {
  'use strict';
  var DB = PP.DB;

  /* Stock categories. Raw materials are counted in kg; veneer and plywood in
     sheets, kept separately per subcategory × size × thickness. */
  PP.STOCK_CODES = ['WOOD', 'UNSIZE', 'WASTE', 'RESIN', 'CHEMICAL', 'VENEER', 'CORE', 'PLYWOOD'];
  PP.SHEET_CODES = ['PLYWOOD'];
  /* Veneer is counted in square feet (the veneer BOM gives sq ft per ton of logs). */
  PP.SQFT_CODES = ['VENEER', 'CORE'];
  /* Plywood is kept per grade × size × thickness. A veneer type already
     includes its length and thickness (e.g. Jungle-3feet-1.5mm), so veneer is
     kept per subcategory only. */
  PP.SIZED_CODES = ['PLYWOOD'];
  PP.STOCK_REASONS = {
    In: ['Opening stock', 'Physical count – excess', 'Return from production', 'Other receipt'],
    Out: ['Issued to production', 'Sale', 'Wastage / loss', 'Physical count – shortage', 'Other issue']
  };

  function catOf(id) { return DB.get('categories', id) || {}; }

  var Stock = {
    isStockCategory: function (catId) { return PP.STOCK_CODES.indexOf(catOf(catId).code) !== -1; },
    isSheet: function (catId) { return PP.SHEET_CODES.indexOf(catOf(catId).code) !== -1; },
    isSized: function (catId) { return PP.SIZED_CODES.indexOf(catOf(catId).code) !== -1; },
    isSqft: function (catId) { return PP.SQFT_CODES.indexOf(catOf(catId).code) !== -1; },
    unit: function (catId) { return Stock.isSheet(catId) ? 'sheets' : Stock.isSqft(catId) ? 'sq ft' : 'kg'; },
    /** Unit for rates: "sheet", "sq ft" or "kg". */
    unitShort: function (catId) { return Stock.isSheet(catId) ? 'sheet' : Stock.isSqft(catId) ? 'sq ft' : 'kg'; },
    /** Quantity with its unit, e.g. "1,250 kg" or "120 sheets". */
    fmtQty: function (n, catId) {
      if (Stock.isSheet(catId)) { n = Math.round(n || 0); return PP.fmt.num(n) + (Math.abs(n) === 1 ? ' sheet' : ' sheets'); }
      if (Stock.isSqft(catId)) { n = PP.round2(n || 0); return PP.fmt.num(n, n % 1 ? 2 : 0) + ' sq ft'; }
      return PP.fmt.kg(n);
    },
    key: function (catId, subId, sizeId, thkId) {
      var k = catId + '|' + (subId || '');
      return Stock.isSized(catId) ? k + '|' + (sizeId || '') + '|' + (thkId || '') : k;
    },
    parseKey: function (k) {
      var p = String(k || '').split('|');
      return { categoryId: p[0], subcategoryId: p[1] || null, sizeId: p[2] || null, thicknessId: p[3] || null };
    },
    label: function (catId, subId, sizeId, thkId) {
      var c = catOf(catId), s = DB.get('subcategories', subId);
      var sz = DB.get('sizes', sizeId), th = DB.get('thicknesses', thkId);
      var hasSubs = DB.where('subcategories', function (x) { return x.categoryId === catId; }).length;
      return (c.name || '?') + (s ? ' · ' + s.name : subId || hasSubs ? ' · (no subcategory)' : '') +
        (sz ? ' · ' + sz.name : '') + (th ? ' · ' + th.name : '');
    },
    labelOf: function (key) { var p = Stock.parseKey(key); return Stock.label(p.categoryId, p.subcategoryId, p.sizeId, p.thicknessId); },
    slipQty: function (slip) {
      if (slip.scenario === 'WOOD') return Math.max(0, (Number(slip.net) || 0) - (Number(slip.deduction) || 0));
      return Number(slip.net) || 0;
    },
    /** A stock movement row for an item key. */
    row: function (key, o) {
      var p = Stock.parseKey(key);
      return Object.assign({ categoryId: p.categoryId, subcategoryId: p.subcategoryId, sizeId: p.sizeId, thicknessId: p.thicknessId,
        key: key, unit: Stock.unit(p.categoryId), qtyIn: 0, qtyOut: 0, value: 0, partyId: null }, o);
    },

    all: function () { return DB.all('stock').sort(Stock.byTime); },
    byTime: function (a, b) { return (a.date + (a.ts || '')).localeCompare(b.date + (b.ts || '')); },
    bySource: function (type, id) { return DB.where('stock', function (m) { return m.sourceType === type && m.sourceId === id; }); },
    post: function (type, id, rows) {
      var keep = DB.all('stock').filter(function (m) { return !(m.sourceType === type && m.sourceId === id); });
      rows.forEach(function (r) { r.sourceType = type; r.sourceId = id; r.id = r.id || PP.uid('stk'); keep.push(r); });
      DB.saveAll('stock', keep);
    },

    /** Own company + Wood/Unsize/Waste slip → stock in. */
    postSlip: function (slip) {
      var rows = [];
      if (slip.status !== 'Void' && slip.status !== 'Draft' && slip.scenario && Stock.isStockCategory(slip.categoryId)) {
        var qty = Stock.slipQty(slip);
        var veh = DB.get('vehicles', slip.vehicleId) || {};
        if (qty > 0) rows.push(Stock.row(Stock.key(slip.categoryId, slip.subcategoryId), {
          date: slip.date, ts: slip.createdAt, ref: slip.slipNo, kind: 'SLIP',
          qtyIn: qty, partyId: slip.partyId, value: PP.round2(slip.netRate || 0),
          description: 'Purchase from ' + ((DB.get('parties', slip.partyId) || {}).name || 'party') + ' · ' + (veh.number || '') +
            (slip.scenario === 'WOOD' && Number(slip.deduction) ? ' · net ' + PP.fmt.kg(slip.net) + ' − ' + PP.fmt.kg(slip.deduction) + ' deduction' : '')
        }));
      }
      Stock.post('slip', slip.id, rows);
    },
    postAdjustment: function (a) {
      var isIn = a.direction === 'In';
      Stock.post('adjustment', a.id, [Stock.row(Stock.key(a.categoryId, a.subcategoryId, a.sizeId, a.thicknessId), {
        date: a.date, ts: a.date + 'T' + (a.createdAt || '').slice(11, 19), ref: a.number, kind: isIn ? 'ADJ_IN' : 'ADJ_OUT',
        qtyIn: isIn ? a.qty : 0, qtyOut: isIn ? 0 : a.qty, value: isIn ? PP.round2(a.qty * (Number(a.rate) || 0)) : 0,
        description: a.reason + (a.remarks ? ' · ' + a.remarks : '')
      })]);
    },

    balance: function (key, beforeDate, excludeSource) {
      return DB.all('stock').reduce(function (s, m) {
        if (m.key !== key) return s;
        if (beforeDate && m.date >= beforeDate) return s;
        if (excludeSource && m.sourceId === excludeSource) return s;
        return s + m.qtyIn - m.qtyOut;
      }, 0);
    },
    /** Weighted average cost per unit (₹/kg or ₹/sheet) of every priced stock-in (excl. GST). */
    avgCost: function (key, excludeSource) {
      var q = 0, v = 0;
      DB.all('stock').forEach(function (m) { if (m.key === key && m.qtyIn && m.value > 0 && m.sourceId !== excludeSource) { q += m.qtyIn; v += m.value; } });
      return q ? v / q : 0;
    },
    value: function (key) { return PP.round2(Math.max(0, Stock.balance(key)) * Stock.avgCost(key)); },
    categoryValue: function (catId) {
      return PP.round2(Stock.items().filter(function (i) { return i.categoryId === catId; }).reduce(function (s, i) { return s + Stock.value(i.key); }, 0));
    },
    totalValue: function () {
      return PP.round2(Stock.items().reduce(function (s, i) { return s + Stock.value(i.key); }, 0));
    },
    categoryBalance: function (catId) {
      return DB.all('stock').reduce(function (s, m) { return m.categoryId === catId ? s + m.qtyIn - m.qtyOut : s; }, 0);
    },
    stockCategories: function () {
      return DB.all('categories').filter(function (c) { return PP.STOCK_CODES.indexOf(c.code) !== -1; }).sort(function (a, b) { return (a.sort || 99) - (b.sort || 99); });
    },

    /** Every stock item: kg items for each subcategory, plus any sheet (size × thickness) item seen in stock or BOMs. */
    items: function () {
      var list = [], seen = {};
      function add(k, active) {
        if (seen[k]) return;
        seen[k] = 1;
        var p = Stock.parseKey(k);
        list.push({ key: k, categoryId: p.categoryId, subcategoryId: p.subcategoryId, sizeId: p.sizeId, thicknessId: p.thicknessId, label: Stock.labelOf(k), active: active !== false, unit: Stock.unit(p.categoryId) });
      }
      Stock.stockCategories().forEach(function (c) {
        if (Stock.isSized(c.id)) return;
        var subs = DB.where('subcategories', function (s) { return s.categoryId === c.id; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
        subs.forEach(function (s) { add(Stock.key(c.id, s.id), s.status === 'Active' && c.status === 'Active'); });
        if (!subs.length) add(Stock.key(c.id, null), c.status === 'Active');
      });
      DB.all('stock').forEach(function (m) { add(m.key, false); });
      (DB.all('boms') || []).forEach(function (b) {
        if (b.status !== 'Active') return;
        add(PP.Production.bomOutputKey(b));
        (b.lines || []).forEach(function (l) { add(PP.Production.lineKey(l)); });
      });
      (DB.all('veneerBoms') || []).forEach(function (v) {
        if (v.status !== 'Active') return;
        add(PP.Production.lineKey(v));
        add(PP.Production.vbomLogKey(v));
        if (v.wasteKgPerTon) add(PP.Production.wasteKey(v));
        if (v.shortCoreSqftPerTon) add(PP.Production.shortCoreKey());
      });
      (DB.all('resinBoms') || []).forEach(function (r) {
        if (r.status !== 'Active') return;
        add(PP.Production.resinOutputKey(r));
        (r.lines || []).forEach(function (l) { add(l.key); });
      });
      var order = {};
      Stock.stockCategories().forEach(function (c, i) { order[c.id] = i; });
      return list.sort(function (a, b) { return (order[a.categoryId] - order[b.categoryId]) || a.label.localeCompare(b.label); });
    },

    /** Older browsers' data (before stock existed): build stock from saved slips once. */
    migrate: function () {
      if (localStorage.getItem('pp_stock') === null) {
        DB.saveAll('stock', []);
        DB.all('slips').forEach(Stock.postSlip);
      }
      if (!DB.setting('stockPermsAdded', false)) {
        DB.all('roles').forEach(function (r) {
          if (r.code === 'ADMIN') DB.update('roles', r.id, { permissions: (r.permissions || []).filter(function (p) { return p.indexOf('stock.') !== 0; }).concat(['stock.view', 'stock.manage']) });
        });
        DB.setSetting('stockPermsAdded', true);
      }
      if (!DB.setting('productionPermsAdded', false)) {
        DB.all('roles').forEach(function (r) {
          if (r.code === 'ADMIN') DB.update('roles', r.id, { permissions: (r.permissions || []).filter(function (p) { return p.indexOf('production.') !== 0; }).concat(['production.view', 'production.manage']) });
        });
        DB.setSetting('productionPermsAdded', true);
      }
      if (!DB.setting('tradePermsAdded', false)) {
        var tp = ['sales.view', 'sales.manage', 'purchase.view', 'purchase.manage'];
        DB.all('roles').forEach(function (r) {
          if (r.code === 'ADMIN') DB.update('roles', r.id, { permissions: (r.permissions || []).filter(function (p) { return tp.indexOf(p) === -1; }).concat(tp) });
        });
        DB.setSetting('tradePermsAdded', true);
      }
    }
  };
  PP.Stock = Stock;

  /* ===================================================================
     PRODUCTION ENGINE (posting only — screens are in production.js)
     Veneer production: logs (kg) out → veneer (sq ft) in, plus by-products
       (waste kg, short core sq ft) at no cost.
     Plywood / resin production: one entry holds several products
       (BOM × boards or batches); each product's materials go out at average
       cost and its output comes in at materials + labour/other cost.
     =================================================================== */
  function catByCode(code, fallback) { var c = DB.all('categories').filter(function (x) { return x.code === code; })[0]; return c ? c.id : fallback; }
  function sumExp(list) { return (list || []).reduce(function (s, e) { return s + (Number(e.amount) || 0); }, 0); }
  PP.Production = {
    bomOutputKey: function (b) { return Stock.key(plywoodCat(), b.subcategoryId, b.sizeId, b.thicknessId); },
    bomName: function (b) {
      var g = DB.get('subcategories', b.subcategoryId), sz = DB.get('sizes', b.sizeId), th = DB.get('thicknesses', b.thicknessId);
      return (g ? g.name + ' · ' : '') + (sz ? sz.name : '?') + ' · ' + (th ? th.name : '?');
    },
    /** Labour + named other expenses for one unit (board, sq ft or batch). */
    extraPerUnit: function (b) { return PP.round2((Number(b.labour !== undefined ? b.labour : b.otherCost) || 0) + sumExp(b.expenses)); },
    sumExpenses: sumExp,
    /** Active veneer BOM for a veneer type, if any. */
    veneerBomFor: function (subId) {
      return DB.where('veneerBoms', function (v) { return v.subcategoryId === subId && v.status === 'Active'; })[0] || null;
    },
    vbomLogKey: function (v) { return Stock.key(v.logCategoryId, v.logSubId); },
    wasteKey: function (v) { return Stock.key(catByCode('WASTE', 'cat_waste'), v.wasteSubId || null); },
    shortCoreKey: function () { return Stock.key(catByCode('CORE', 'cat_core'), 'sub_core_short'); },
    resinOutputKey: function (r) { return Stock.key(catByCode('RESIN', 'cat_resin'), r.resinSubId || null); },
    /**
     * Veneer production.
     * p.consumption [{key, qty}] logs used; p.outputs [{subcategoryId, qty, needKg, logKey, labour}];
     * p.byproducts [{key, qty}] waste / short core (no cost); p.otherCost labour + other for the run.
     * Log cost is shared between veneer types by the BOM value of logs each needs; labour by BOM labour.
     */
    postVeneer: function (p) {
      var rows = [], cost = 0, ts = p.date + 'T' + (p.createdAt || '').slice(11, 19);
      (p.consumption || []).forEach(function (l) {
        if (!(Number(l.qty) > 0)) return;
        var c = PP.round2(l.qty * Stock.avgCost(l.key, p.id));
        cost += c;
        rows.push(Stock.row(l.key, { date: p.date, ts: ts, ref: p.number, kind: 'PROD_OUT', qtyOut: Number(l.qty), description: 'Peeled into veneer', costOut: c }));
      });
      var outs = p.outputs || [], other = PP.round2(p.otherCost || 0);
      var w = outs.map(function (o) { return (Number(o.needKg) || 0) * (Stock.avgCost(o.logKey, p.id) || 1); });
      var wSum = w.reduce(function (a, b) { return a + b; }, 0);
      var lab = outs.map(function (o) { return Number(o.labour) || 0; }), labSum = lab.reduce(function (a, b) { return a + b; }, 0);
      var sheets = outs.reduce(function (a, o) { return a + Number(o.qty || 0); }, 0);
      var logs = PP.fmt.kg((p.consumption || []).reduce(function (s, l) { return s + Number(l.qty); }, 0));
      outs.forEach(function (o, i) {
        var share = (wSum ? cost * w[i] / wSum : sheets ? cost * o.qty / sheets : 0) + (labSum ? other * lab[i] / labSum : sheets ? other * o.qty / sheets : 0);
        rows.push(Stock.row(PP.Production.lineKey(o), { date: p.date, ts: ts + 'z', ref: p.number, kind: 'PROD_IN', qtyIn: Number(o.qty), value: PP.round2(share), description: 'Veneer from peeling · ' + logs + ' logs' }));
      });
      (p.byproducts || []).forEach(function (b) {
        if (Number(b.qty) > 0) rows.push(Stock.row(b.key, { date: p.date, ts: ts + 'zz', ref: p.number, kind: 'PROD_IN', qtyIn: Number(b.qty), value: 0, description: 'By-product of peeling (no cost)' }));
      });
      Stock.post('production', p.id, rows);
      return PP.round2(cost);
    },
    /**
     * Plywood or resin production with several products in one entry.
     * p.items [{productName, outputKey, outQty, consumption [{key, qty}], otherCost}].
     * Sets item.materialsCost; returns the total materials cost.
     */
    postItems: function (p) {
      var rows = [], total = 0, ts = p.date + 'T' + (p.createdAt || '').slice(11, 19);
      (p.items || []).forEach(function (it, i) {
        var cost = 0;
        (it.consumption || []).forEach(function (l) {
          if (!(Number(l.qty) > 0)) return;
          var c = PP.round2(l.qty * Stock.avgCost(l.key, p.id));
          cost += c;
          rows.push(Stock.row(l.key, { date: p.date, ts: ts + i, ref: p.number, kind: 'PROD_OUT', qtyOut: Number(l.qty), description: 'Used for ' + it.productName, costOut: c }));
        });
        it.materialsCost = PP.round2(cost);
        total += cost;
        var other = PP.round2(it.otherCost || 0);
        rows.push(Stock.row(it.outputKey, { date: p.date, ts: ts + i + 'z', ref: p.number, kind: 'PROD_IN', qtyIn: Number(it.outQty), value: PP.round2(cost + other),
          description: (p.kind === 'resin' ? 'Resin made' : 'Pressed') + ' · materials ' + PP.fmt.money(cost) + (other ? ' + labour/other ' + PP.fmt.money(other) : '') }));
      });
      Stock.post('production', p.id, rows);
      return PP.round2(total);
    }
  };
  /** Veneer BOM ratio in force on a date (versions keep history; old production keeps its own ratio). */
  PP.Production.sqftOn = function (b, date) {
    var vs = (b.versions || []).slice().sort(function (x, y) { return x.from < y.from ? -1 : 1; });
    if (!vs.length) return Number(b.sqftPerTon) || 0;
    var hit = vs[0];
    vs.forEach(function (v) { if (!date || v.from <= date) hit = v; });
    return Number(hit.sqftPerTon) || 0;
  };

  /* ===================================================================
     VENEER COUNT (client's veneer counter): a section = one timber,
     thickness and log length; rows = sheet width × count (nos or bundles).
       sq ft of a row = sheets × length(in) × width(in) × thickness(mm) ÷ 144
     Each section maps to the veneer BOM of that timber + thickness + length;
     logs, waste and short core follow the BOM.
     =================================================================== */
  var R3 = function (n) { return Math.round((Number(n) || 0) * 1000) / 1000; };
  PP.Production.r3 = R3;
  /** Veneer BOMs grouped for the form: timber → thickness → lengths. */
  PP.Production.vbomInfo = function (b) {
    var sub = DB.get('subcategories', b.subcategoryId) || {}, th = DB.get('thicknesses', sub.thicknessId) || {};
    return { bom: b, woodSubId: b.logSubId, thicknessId: sub.thicknessId, mm: Number(th.mm) || 0, thkName: th.name || '', lengthIn: PP.round2((Number(sub.lengthFt) || 0) * 12), subcategoryId: b.subcategoryId, name: sub.name || b.name };
  };
  PP.Production.vbomList = function (includeIds) {
    includeIds = includeIds || [];
    return DB.where('veneerBoms', function (b) { return b.status === 'Active' || includeIds.indexOf(b.id) !== -1; }).map(PP.Production.vbomInfo);
  };
  PP.Production.sheetsOf = function (row) {
    if (!row.unit || row.unit === 'nos') return Math.round(Number(row.count) || 0);
    var b = DB.get('bundleSizes', row.unit);
    return Math.round((Number(row.count) || 0) * (b ? Number(b.sheets) : 0));
  };
  PP.Production.rowSqft = function (sheets, lengthIn, widthIn, mm) { return R3(sheets * lengthIn * widthIn * mm / 144); };
  /** Sections → outputs / logs / by-products, all by the BOM in force on the date. */
  PP.Production.veneerCalc = function (sections, date) {
    var outs = [], logs = [], by = [];
    function addTo(list, key, q) { var ex = list.filter(function (y) { return y.key === key; })[0]; if (ex) ex.required = PP.round2(ex.required + q); else list.push({ key: key, required: PP.round2(q) }); }
    (sections || []).forEach(function (sec) {
      var b = DB.get('veneerBoms', sec.veneerBomId); if (!b) return;
      var info = PP.Production.vbomInfo(b), total = 0;
      sec.rows = (sec.rows || []).filter(function (r) { return Number(r.count) > 0; }).map(function (r) {
        var sh = PP.Production.sheetsOf(r);
        return { widthIn: Number(r.widthIn), unit: r.unit || 'nos', count: Number(r.count), sheets: sh, sqft: PP.Production.rowSqft(sh, info.lengthIn, Number(r.widthIn), info.mm) };
      });
      sec.rows.forEach(function (r) { total += r.sqft; });
      sec.sqft = R3(total); sec.sheets = sec.rows.reduce(function (s, r) { return s + r.sheets; }, 0);
      sec.subcategoryId = info.subcategoryId; sec.woodSubId = info.woodSubId; sec.thicknessId = info.thicknessId; sec.lengthIn = info.lengthIn; sec.mm = info.mm;
      var ratio = PP.Production.sqftOn(b, date), kg = ratio > 0 ? sec.sqft * 1000 / ratio : 0;
      sec.sqftPerTon = ratio; sec.logKg = PP.round2(kg);
      if (!sec.sqft) return;
      outs.push({ subcategoryId: info.subcategoryId, qty: sec.sqft, veneerBomId: b.id, logKey: PP.Production.vbomLogKey(b), needKg: PP.round2(kg), sqftPerTon: ratio, labour: PP.round2(sec.sqft * PP.Production.extraPerUnit(b)) });
      addTo(logs, PP.Production.vbomLogKey(b), kg);
      if (b.wasteKgPerTon) addTo(by, PP.Production.wasteKey(b), kg / 1000 * b.wasteKgPerTon);
      if (b.shortCoreSqftPerTon) addTo(by, PP.Production.shortCoreKey(), kg / 1000 * b.shortCoreSqftPerTon);
    });
    logs.forEach(function (l) { l.qty = l.required; });
    by.forEach(function (l) { l.qty = l.required; });
    return { sections: sections, outputs: outs, consumption: logs, byproducts: by,
      labour: PP.round2(outs.reduce(function (s, o) { return s + o.labour; }, 0)), sqft: R3(outs.reduce(function (s, o) { return s + o.qty; }, 0)) };
  };

  /* ===================================================================
     YARD STOCK CHECK + BOM CALIBRATION (plan of 15 Dec)
     Logs are one mixed pool per wood type. Over a period:
       closing by BOM   = opening + received − other out − BOM consumption
       logs actually used = opening + received − other out − estimated closing
       variance         = closing by BOM − estimated closing  (+ = more used than the BOM said)
     Suggested factor = Σ BOM consumption ÷ Σ actual use over the last 3 periods;
     each veneer BOM on this log gets  new sq ft/ton = current × factor.
     Closing a check posts the variance as a stock adjustment and, if chosen,
     adds a new BOM version from the next day. History is never recalculated.
     =================================================================== */
  function addDays(d, n) { var x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return PP.isoDate(x); }
  var Yard = {
    WARN_PCT: 15,
    tons: function (kg) { return PP.fmt.num((Number(kg) || 0) / 1000, 2) + ' t'; },
    all: function (key) { return DB.where('yardChecks', function (c) { return !key || c.key === key; }).sort(function (a, b) { return (a.date + a.createdAt).localeCompare(b.date + b.createdAt); }); },
    lastClosed: function (key, beforeDate) {
      var list = Yard.all(key).filter(function (c) { return c.status === 'Closed' && (!beforeDate || c.date < beforeDate); });
      return list[list.length - 1] || null;
    },
    bomsFor: function (key) { return DB.where('veneerBoms', function (v) { return v.status === 'Active' && PP.Production.vbomLogKey(v) === key; }); },
    /** All the period figures for a check (pending or closed). */
    compute: function (c) {
      var prev = Yard.lastClosed(c.key, c.date), from = prev ? prev.date : null, to = c.date;
      var r = { prev: prev, from: from, to: to, opening: prev ? Number(prev.estimatedKg) : 0, received: 0, bomCons: 0, otherOut: 0, veneer: 0 };
      DB.all('stock').forEach(function (m) {
        if (m.key !== c.key || (from && m.date <= from) || m.date > to) return;
        r.received += Number(m.qtyIn) || 0;
        if (m.kind === 'PROD_OUT') r.bomCons += Number(m.qtyOut) || 0; else r.otherOut += Number(m.qtyOut) || 0;
      });
      DB.all('productions').forEach(function (p) {
        if (p.kind !== 'veneer' || (from && p.date <= from) || p.date > to) return;
        (p.outputs || []).forEach(function (o) { if (o.logKey === c.key) r.veneer += Number(o.qty) || 0; });
      });
      r.days = from ? Math.round((new Date(to) - new Date(from)) / 864e5) : null;
      r.system = PP.round2(r.opening + r.received - r.otherOut - r.bomCons);
      r.estimated = Number(c.estimatedKg) || 0;
      r.actual = PP.round2(r.opening + r.received - r.otherOut - r.estimated);
      r.variance = PP.round2(r.system - r.estimated);
      r.rate = Stock.avgCost(c.key);
      r.varianceValue = PP.round2(r.variance * r.rate);
      r.gapPct = r.bomCons > 0 ? (r.actual - r.bomCons) / r.bomCons * 100 : null;
      r.warn = r.gapPct !== null && Math.abs(r.gapPct) > Yard.WARN_PCT;
      // last 3 periods: this one + up to 2 earlier closed checks
      var hist = Yard.all(c.key).filter(function (x) { return x.status === 'Closed' && x.date < c.date && x.id !== c.id; }).slice(-2);
      var bomSum = r.bomCons, actSum = r.actual;
      hist.forEach(function (h) { bomSum += Number(h.bomConsKg) || 0; actSum += Number(h.actualKg) || 0; });
      r.periods = hist.length + 1;
      r.factor = bomSum > 0 && actSum > 0 ? bomSum / actSum : null;
      r.boms = Yard.bomsFor(c.key).map(function (b) {
        var cur = PP.Production.sqftOn(b, to);
        return { id: b.id, name: b.name || '', current: cur, suggested: r.factor ? Math.round(cur * r.factor) : cur };
      });
      return r;
    },
    /** Owner's decision: 'applied' | 'kept' | 'edited'; values = {bomId: sqftPerTon} for applied/edited. */
    close: function (c, decision, values, user) {
      var r = Yard.compute(c), key = PP.Stock.parseKey(c.key), adjId = null;
      if (Math.abs(r.variance) >= 0.5) {
        var out = r.variance > 0;
        var a = { id: PP.uid('adj'), number: PP.nextNumber('STK', c.date, 'stockAdjustments', 'number'), date: c.date, direction: out ? 'Out' : 'In',
          categoryId: key.categoryId, subcategoryId: key.subcategoryId, qty: Math.abs(r.variance), rate: out ? 0 : PP.round2(r.rate), unit: 'kg',
          reason: 'Yard stock check', remarks: c.number + ' · ' + (out ? 'more logs used than the BOM said' : 'fewer logs used than the BOM said'),
          yardCheckId: c.id, createdAt: new Date().toISOString(), createdBy: user.id, createdByName: user.name };
        DB.insert('stockAdjustments', a);
        Stock.postAdjustment(a);
        adjId = a.id;
      }
      var changes = [];
      if (decision !== 'kept') {
        r.boms.forEach(function (b) {
          var nv = Math.round(Number(values[b.id]));
          if (!(nv > 0) || nv === Math.round(b.current)) return;
          var bom = DB.get('veneerBoms', b.id), vs = (bom.versions || []).slice();
          if (!vs.length) vs.push({ from: '2000-01-01', sqftPerTon: Number(bom.sqftPerTon), note: 'Starting ratio' });
          var from = addDays(c.date, 1);
          vs = vs.filter(function (v) { return v.from !== from; });
          vs.push({ from: from, sqftPerTon: nv, by: user.name, note: (decision === 'applied' ? 'Suggested by ' : 'Set at ') + c.number });
          var latest = vs.slice().sort(function (x, y) { return x.from < y.from ? -1 : 1; }).pop();
          DB.update('veneerBoms', b.id, { versions: vs, sqftPerTon: latest.sqftPerTon });
          changes.push({ bomId: b.id, name: b.name, from: b.current, to: nv, effective: from });
        });
      }
      return DB.update('yardChecks', c.id, {
        status: 'Closed', decision: decision, changes: changes, adjustmentId: adjId, closedAt: new Date().toISOString(), closedBy: user.name,
        openingKg: r.opening, receivedKg: PP.round2(r.received), otherOutKg: PP.round2(r.otherOut), bomConsKg: PP.round2(r.bomCons), systemKg: r.system,
        actualKg: r.actual, varianceKg: r.variance, varianceValue: r.varianceValue, veneerSqft: PP.round2(r.veneer), gapPct: r.gapPct, factor: r.factor, periodFrom: r.from
      });
    }
  };
  /** Undo the latest closed check of a wood type: remove its stock correction and BOM ratio change, back to waiting. */
  Yard.canUndo = function (c) {
    if (c.status !== 'Closed') return false;
    var later = Yard.all(c.key).filter(function (x) { return x.id !== c.id && x.date > c.date; });
    return !later.length;
  };
  Yard.undo = function (c) {
    if (c.adjustmentId) { Stock.post('adjustment', c.adjustmentId, []); DB.remove('stockAdjustments', c.adjustmentId); }
    (c.changes || []).forEach(function (x) {
      var bom = DB.get('veneerBoms', x.bomId); if (!bom) return;
      var vs = (bom.versions || []).filter(function (v) { return v.from !== x.effective; });
      var latest = vs.slice().sort(function (a, b) { return a.from < b.from ? -1 : 1; }).pop();
      DB.update('veneerBoms', bom.id, { versions: vs, sqftPerTon: latest ? latest.sqftPerTon : x.from });
    });
    return DB.update('yardChecks', c.id, { status: 'Pending', decision: null, changes: [], adjustmentId: null, closedAt: null, closedBy: null });
  };
  Yard.addDays = addDays;
  PP.Yard = Yard;

  function veneerCat() { var c = DB.all('categories').filter(function (x) { return x.code === 'VENEER'; })[0]; return c ? c.id : 'cat_veneer'; }
  function plywoodCat() { var c = DB.all('categories').filter(function (x) { return x.code === 'PLYWOOD'; })[0]; return c ? c.id : 'cat_ply'; }
  PP.Production.veneerCat = veneerCat;
  PP.Production.plywoodCat = plywoodCat;
  PP.Production.lineKey = function (l) { return Stock.key(veneerCat(), l.subcategoryId); };

  var KIND = {
    SLIP: { label: 'Slip purchase', cls: 'success' },
    ADJ_IN: { label: 'Adjustment in', cls: 'primary' },
    ADJ_OUT: { label: 'Adjustment out', cls: 'warning' },
    PROD_IN: { label: 'Production output', cls: 'info' },
    PROD_OUT: { label: 'Used in production', cls: 'secondary' },
    PUR_IN: { label: 'Purchase', cls: 'success' },
    SALE_OUT: { label: 'Sale', cls: 'danger' }
  };
  function kindBadge(k) { return '<span class="pp-type-badge text-bg-' + KIND[k].cls + '">' + KIND[k].label + '</span>'; }
  function t(n, catId) { return catId && (Stock.isSheet(catId) || Stock.isSqft(catId)) ? '' : PP.fmt.num(n / 1000, 2) + ' t'; }
  function qf(n, catId) { return Stock.fmtQty(n, catId); }
  function unitShort(catId) { return Stock.unitShort(catId); }
  function qty(n) { return n ? PP.fmt.num(n) : ''; }
  function refLink(m) {
    var prod = m.sourceType === 'production' ? DB.get('productions', m.sourceId) : null;
    var href = m.sourceType === 'slip' ? 'weighbridge/slip-details.html?id=' + m.sourceId
      : m.sourceType === 'purchase' ? 'trade/purchases.html?view=' + m.sourceId
      : m.sourceType === 'sale' ? 'trade/sales.html?view=' + m.sourceId
      : prod ? 'production/' + (prod.kind || 'plywood') + '.html?view=' + m.sourceId
        : 'inventory/stock-movement.html?view=' + m.sourceId;
    var ok = m.sourceType === 'slip' ? PP.Auth.can('slips.view') : m.sourceType === 'production' ? PP.Auth.can('production.view')
      : m.sourceType === 'purchase' ? PP.Auth.can('purchase.view') : m.sourceType === 'sale' ? PP.Auth.can('sales.view') : true;
    return ok ? '<a class="pp-num" href="' + PP.url(href) + '">' + PP.esc(m.ref) + '</a>' : '<span class="pp-num">' + PP.esc(m.ref) + '</span>';
  }
  function itemOptions(selected, onlyActive) {
    var groups = {};
    Stock.items().forEach(function (i) {
      if (onlyActive && !i.active && i.key !== selected) return;
      var c = (DB.get('categories', i.categoryId) || {}).name || '?';
      (groups[c] = groups[c] || []).push(i);
    });
    return Object.keys(groups).map(function (g) {
      return '<optgroup label="' + PP.esc(g) + '">' + groups[g].map(function (i) {
        return '<option value="' + PP.esc(i.key) + '"' + (i.key === selected ? ' selected' : '') + '>' + PP.esc(i.label) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
  }
  function printHeader(title, sub) {
    var own = PP.Company.current();
    return '<div class="print-only mb-3"><div class="d-flex justify-content-between align-items-end border-bottom border-2 pb-2" style="border-color:#1e4d36!important">' +
      '<div><div class="fw-bold fs-5">' + PP.esc(own.name || 'PlywoodPro') + '</div><div class="small">' + PP.esc(own.address || '') + '</div></div>' +
      '<div class="text-end"><div class="fw-bold">' + PP.esc(title) + '</div><div class="small">' + sub + '</div></div></div></div>';
  }
  function period(from, to) {
    if (from && to) return PP.fmt.date(from) + ' to ' + PP.fmt.date(to);
    if (from) return 'From ' + PP.fmt.date(from);
    if (to) return 'Up to ' + PP.fmt.date(to);
    return 'All dates';
  }

  /* ===================================================================
     STOCK SUMMARY
     =================================================================== */
  PP.pages.stock = {
    init: function () {
      var can = PP.Auth.can('stock.manage');
      var $p = $('#pp-page');
      $p.html(PP.pageHeader({
        title: 'Stock Summary', crumbs: [{ label: 'Inventory' }, { label: 'Stock Summary' }],
        subtitle: 'Raw materials in kg; veneer in square feet; plywood in sheets by size and thickness. Slips and production update stock automatically; adjustments record openings, issues, wastage and counts.',
        actions: '<button class="btn btn-light" id="csvBtn" type="button"><i class="bi bi-download"></i> CSV</button><button class="btn btn-light" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' +
          (can ? '<a class="btn btn-primary" href="stock-movement.html?action=new"><i class="bi bi-plus-slash-minus"></i> Stock adjustment</a>' : '')
      }));
      var cats = Stock.stockCategories();
      $p.append('<div id="printHead"></div><div id="catCards" class="row g-3 mb-3"></div>' +
        '<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
        '<div><label class="form-label" for="from">From</label><input class="form-control" type="date" id="from"></div>' +
        '<div><label class="form-label" for="to">To</label><input class="form-control" type="date" id="to"></div>' +
        '<div><label class="form-label" for="fcat">Category</label><select class="form-select" id="fcat"><option value="">All stock categories</option>' + cats.map(function (c) { return '<option value="' + c.id + '">' + PP.esc(c.name) + '</option>'; }).join('') + '</select></div>' +
        '<div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Item name"></div></div>' +
        '<div><label class="form-label" for="fshow">Show</label><select class="form-select" id="fshow"><option value="">All items</option><option value="stock">With stock or movement</option></select></div>' +
        '</div></div><div id="tbl"></div></div>');
      var self = this;
      $p.on('input change', '.pp-toolbar input, .pp-toolbar select', function () { self.render(cats); });
      $('#printBtn').on('click', function () { window.print(); });
      $('#csvBtn').on('click', function () {
        PP.downloadCsv('stock-summary-' + PP.today() + '.csv', ['Category', 'Item', 'Unit', 'Opening', 'In', 'Out', 'Closing', 'Avg rate', 'Value'],
          self.rows.map(function (r) { return [(DB.get('categories', r.i.categoryId) || {}).name, r.i.label, r.i.unit, r.open, r.inQ, r.outQ, r.close, PP.round2(r.rate), r.value]; }));
      });
      this.render(cats);
    },
    render: function (cats) {
      var from = $('#from').val(), to = $('#to').val(), fc = $('#fcat').val(), q = $('#q').val().trim(), show = $('#fshow').val();
      var moves = Stock.all();
      var rows = Stock.items().filter(function (i) { return (!fc || i.categoryId === fc) && PP.matches(q, [i.label]); }).map(function (i) {
        var open = 0, inQ = 0, outQ = 0, last = null;
        moves.forEach(function (m) {
          if (m.key !== i.key) return;
          if (to && m.date > to) return;
          if (from && m.date < from) { open += m.qtyIn - m.qtyOut; return; }
          inQ += m.qtyIn; outQ += m.qtyOut; last = m.date;
        });
        var rate = Stock.avgCost(i.key), close = open + inQ - outQ;
        return { i: i, open: open, inQ: inQ, outQ: outQ, close: close, last: last, rate: rate, value: PP.round2(Math.max(0, close) * rate) };
      }).filter(function (r) { return show !== 'stock' || r.open || r.inQ || r.outQ || r.close; });
      this.rows = rows;

      $('#catCards').html(cats.map(function (c) {
        var bal = Stock.categoryBalance(c.id);
        var todayIn = moves.filter(function (m) { return m.categoryId === c.id && m.date === PP.today(); }).reduce(function (s, m) { return s + m.qtyIn; }, 0);
        return '<div class="col-sm-6 col-xl-4"><div class="card pp-card h-100"><div class="pp-stat"><span class="pp-stat-icon' + (Stock.isSheet(c.id) || Stock.isSqft(c.id) ? ' info' : '') + '"><i class="bi bi-' + (Stock.isSheet(c.id) ? 'layers' : 'box-seam') + '"></i></span><div class="min-w-0">' +
          '<div class="pp-stat-label">' + PP.esc(c.name) + ' in stock</div><div class="pp-stat-value">' + qf(bal, c.id) + '</div><div class="pp-stat-sub">Value <b>' + PP.fmt.money(Stock.categoryValue(c.id)) + '</b>' + (t(bal, c.id) ? ' · ' + t(bal, c.id) : '') + ' · today +' + qf(todayIn, c.id) + '</div></div></div></div></div>';
      }).join(''));
      $('#printHead').html(printHeader('Stock Summary', period(from, to)));

      if (!rows.length) { $('#tbl').html(PP.emptyHtml({ icon: 'box-seam', title: 'No stock items match', text: 'Change the filters.' })); return; }
      var tot = { open: 0, inQ: 0, outQ: 0, close: 0, value: 0 };
      rows.forEach(function (r) { tot.open += r.open; tot.inQ += r.inQ; tot.outQ += r.outQ; tot.close += r.close; tot.value += r.value; });
      var qs = (from ? '&from=' + from : '') + (to ? '&to=' + to : '');
      $('#tbl').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Item</th><th class="text-end">Opening</th><th class="text-end">In</th><th class="text-end">Out</th><th class="text-end">Closing</th><th class="text-end">Avg rate</th><th class="text-end">Value</th><th>Last movement</th><th></th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr class="' + (r.close || r.inQ || r.outQ ? '' : 'row-void') + '"><td class="td-primary"><a class="fw-semibold" href="stock-movement.html?item=' + encodeURIComponent(r.i.key) + qs + '">' + PP.esc(r.i.label) + '</a>' + (r.i.active ? '' : ' <span class="badge text-bg-secondary pp-badge">Inactive</span>') + '</td>' +
            '<td class="text-end pp-num" data-label="Opening">' + PP.fmt.num(r.open) + '</td><td class="text-end pp-num pp-amount-cr" data-label="In">' + (r.inQ ? '+' + PP.fmt.num(r.inQ) : '0') + '</td>' +
            '<td class="text-end pp-num pp-amount-dr" data-label="Out">' + (r.outQ ? '−' + PP.fmt.num(r.outQ) : '0') + '</td>' +
            '<td class="text-end pp-num fw-semibold" data-label="Closing">' + qf(r.close, r.i.categoryId) + (t(r.close, r.i.categoryId) ? '<div class="small text-muted fw-normal">' + t(r.close, r.i.categoryId) + '</div>' : '') + '</td>' +
            '<td class="text-end pp-num" data-label="Avg rate">' + (r.rate ? PP.fmt.money(r.rate) + '<span class="small text-muted">/' + unitShort(r.i.categoryId) + '</span>' : '<span class="text-muted">—</span>') + '</td>' +
            '<td class="text-end pp-num fw-semibold" data-label="Value">' + PP.fmt.money(r.value) + '</td>' +
            '<td data-label="Last movement">' + (r.last ? PP.fmt.date(r.last) : '<span class="text-muted">—</span>') + '</td>' +
            '<td class="td-actions"><a class="btn btn-sm btn-light" href="stock-movement.html?item=' + encodeURIComponent(r.i.key) + qs + '"><i class="bi bi-arrow-left-right"></i> Movement</a></td></tr>';
        }).join('') + '</tbody><tfoot><tr><td class="td-primary">Total value</td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="text-end pp-num" data-label="Value">' + PP.fmt.money(tot.value) + '</td><td colspan="2" class="td-empty-mobile"></td></tr></tfoot></table></div>' +
        '<div class="pp-table-count">' + (from || to ? 'Opening = stock before ' + (from ? PP.fmt.date(from) : 'the period') + '. ' : '') + 'Wood is counted at accepted weight (net − deduction). Value = closing quantity × weighted average cost (purchase rate excl. GST, or production cost).</div>');
    }
  };

  /* ===================================================================
     STOCK MOVEMENT + ADJUSTMENTS
     =================================================================== */
  PP.pages.stockMovement = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get('stockAdjustments', PP.qs('id')), true);
      else if (PP.qs('view')) this.view(DB.get('stockAdjustments', PP.qs('view')));
      else this.list();
    },

    list: function () {
      var can = PP.Auth.can('stock.manage');
      var $p = $('#pp-page');
      $p.html(PP.pageHeader({
        title: 'Stock Movement', crumbs: [{ label: 'Inventory' }, { label: 'Stock Summary', href: 'inventory/stock.html' }, { label: 'Stock Movement' }],
        subtitle: 'Every stock in and out in date order. Pick one item to see its running balance.',
        actions: '<button class="btn btn-light" id="csvBtn" type="button"><i class="bi bi-download"></i> CSV</button><button class="btn btn-light" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' +
          (can ? '<a class="btn btn-primary" href="?action=new' + (PP.qs('item') ? '&item=' + encodeURIComponent(PP.qs('item')) : '') + '"><i class="bi bi-plus-slash-minus"></i> Stock adjustment</a>' : '')
      }));
      $p.append('<div id="printHead"></div><div id="summary" class="mb-3"></div><div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
        '<div class="pp-grow"><label class="form-label" for="fitem">Item</label><select class="form-select" id="fitem"><option value="">All items</option>' + itemOptions(PP.qs('item')) + '</select></div>' +
        '<div><label class="form-label" for="from">From</label><input class="form-control" type="date" id="from" value="' + (PP.qs('from') || '') + '"></div>' +
        '<div><label class="form-label" for="to">To</label><input class="form-control" type="date" id="to" value="' + (PP.qs('to') || '') + '"></div>' +
        '<div><label class="form-label" for="fkind">Movement</label><select class="form-select" id="fkind"><option value="">All</option>' + Object.keys(KIND).map(function (k) { return '<option value="' + k + '">' + KIND[k].label + '</option>'; }).join('') + '</select></div>' +
        '<div><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Ref, party, reason"></div></div>' +
        '</div></div><div id="tbl"></div></div>');
      var self = this;
      $p.on('input change', '.pp-toolbar input, .pp-toolbar select', function () { self.render(); });
      $('#printBtn').on('click', function () { window.print(); });
      $('#csvBtn').on('click', function () {
        if (!self.rows.length) { PP.toast('Nothing to export for these filters.', 'warning'); return; }
        PP.downloadCsv('stock-movement-' + PP.today() + '.csv', ['Date', 'Reference', 'Item', 'Unit', 'Movement', 'Details', 'In', 'Out', 'Balance'],
          self.rows.map(function (r) { return [r.m.date, r.m.ref, Stock.labelOf(r.m.key), Stock.unit(r.m.categoryId), KIND[r.m.kind].label, r.m.description, r.m.qtyIn || '', r.m.qtyOut || '', r.bal === null ? '' : r.bal]; }));
      });
      this.render();
    },

    render: function () {
      var item = $('#fitem').val(), from = $('#from').val(), to = $('#to').val(), k = $('#fkind').val(), q = $('#q').val().trim();
      var single = !!item;
      var moves = Stock.all().filter(function (m) { return !item || m.key === item; });
      var open = 0, bal, rows = [], inQ = 0, outQ = 0;
      moves.forEach(function (m) { if (from && m.date < from) open += m.qtyIn - m.qtyOut; });
      bal = open;
      moves.forEach(function (m) {
        if ((from && m.date < from) || (to && m.date > to)) return;
        bal += m.qtyIn - m.qtyOut;
        if (k && m.kind !== k) return;
        if (!PP.matches(q, [m.ref, m.description, (DB.get('parties', m.partyId) || {}).name])) return;
        inQ += m.qtyIn; outQ += m.qtyOut;
        rows.push({ m: m, bal: single ? bal : null });
      });
      this.rows = rows;
      var close = open + moves.filter(function (m) { return (!from || m.date >= from) && (!to || m.date <= to); }).reduce(function (s, m) { return s + m.qtyIn - m.qtyOut; }, 0);
      var label = single ? Stock.labelOf(item) : 'All items';
      var ic = single ? Stock.parseKey(item).categoryId : null;
      function sq(n) { return single ? qf(n, ic) : PP.fmt.num(n); }
      $('#summary').html('<div class="pp-kv-strip">' +
        '<div><div class="k">Item</div><div class="v" style="font-size:.95rem">' + PP.esc(label) + '</div></div>' +
        (single ? '<div><div class="k">Opening stock</div><div class="v">' + sq(open) + '</div></div>' +
        '<div><div class="k">Stock in</div><div class="v pp-amount-cr">' + sq(inQ) + '</div></div>' +
        '<div><div class="k">Stock out</div><div class="v pp-amount-dr">' + sq(outQ) + '</div></div>' +
        '<div><div class="k">Closing stock</div><div class="v">' + sq(close) + '</div>' + (t(close, ic) ? '<div class="small text-muted">' + t(close, ic) + '</div>' : '') + '</div>'
          : '<div><div class="k">Movements</div><div class="v">' + rows.length + '</div><div class="small text-muted">Pick an item to see its running balance</div></div>') + '</div>' +
        (k || q ? '<div class="small text-muted mt-2"><i class="bi bi-funnel me-1"></i>Filtered — in/out totals count the rows shown; the balance still counts every movement.</div>' : ''));
      $('#printHead').html(printHeader('Stock Movement', PP.esc(label) + ' · ' + period(from, to)));

      var head = '<thead><tr><th>Date</th><th>Reference</th>' + (single ? '' : '<th>Item</th>') + '<th>Movement</th><th>Details</th><th class="text-end">In</th><th class="text-end">Out</th>' + (single ? '<th class="text-end">Balance</th>' : '') + '</tr></thead>';
      var cols = single ? 7 : 7;
      var body = (single ? '<tr class="row-opening"><td data-label="Date">' + (from ? PP.fmt.date(from) : '—') + '</td><td class="td-primary">' + (from ? 'Balance brought forward' : 'Opening') + '</td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="text-end pp-num fw-semibold" data-label="Balance">' + PP.fmt.num(open) + '</td></tr>' : '') +
        rows.map(function (r) {
          var m = r.m;
          return '<tr><td data-label="Date" class="text-nowrap">' + PP.fmt.date(m.date) + '</td><td class="td-primary">' + refLink(m) + '</td>' +
            (single ? '' : '<td data-label="Item">' + PP.esc(Stock.labelOf(m.key)) + '</td>') +
            '<td data-label="Movement">' + kindBadge(m.kind) + '</td><td data-label="Details" class="small">' + PP.esc(m.description) + '</td>' +
            '<td data-label="In" class="text-end pp-num pp-amount-cr">' + (m.qtyIn ? '+' + qf(m.qtyIn, m.categoryId) : '') + '</td>' +
            '<td data-label="Out" class="text-end pp-num pp-amount-dr">' + (m.qtyOut ? '−' + qf(m.qtyOut, m.categoryId) : '') + '</td>' +
            (single ? '<td data-label="Balance" class="text-end pp-num fw-semibold">' + PP.fmt.num(r.bal) + '</td>' : '') + '</tr>';
        }).join('') + (rows.length ? '' : '<tr><td colspan="' + cols + '" class="text-center text-muted py-4">No stock movements for these filters.</td></tr>');
      var foot = single ? '<tfoot><tr><td colspan="4" class="td-primary">Closing stock</td><td class="text-end pp-num" data-label="In">' + sq(inQ) + '</td><td class="text-end pp-num" data-label="Out">' + sq(outQ) + '</td>' +
        '<td class="text-end pp-num" data-label="Closing">' + sq(close) + '</td></tr></tfoot>' : '';
      $('#tbl').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0">' + head + '<tbody>' + body + '</tbody>' + foot + '</table></div>');
    },

    form: function (rec, editing) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('stock.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && !rec) { $p.html('<div class="card pp-card">' + PP.emptyHtml({ icon: 'question-circle', title: 'Adjustment not found', action: '<a class="btn btn-primary" href="?">Back</a>' }) + '</div>'); return; }
      var r = rec || { date: PP.today(), direction: 'Out' };
      var pre = rec ? { categoryId: rec.categoryId, subcategoryId: rec.subcategoryId, sizeId: rec.sizeId, thicknessId: rec.thicknessId } : Stock.parseKey(PP.qs('item'));
      var title = rec ? 'Edit ' + rec.number : 'Stock Adjustment';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Inventory' }, { label: 'Stock Movement', href: 'inventory/stock-movement.html' }, { label: title }],
        subtitle: 'Use for opening stock, sales, wastage and physical count corrections. Slips and production update stock automatically.' }));
      var catOpts = Stock.stockCategories().map(function (c) { return { value: c.id, label: c.name + ' (' + Stock.unit(c.id) + ')' }; });
      $p.append('<form id="adjForm" class="pp-form-narrow" novalidate><div class="row g-3"><div class="col-lg-8"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-plus-slash-minus"></i></span><h2>Adjustment details</h2>' +
        '<span class="ms-auto pp-num small text-muted">' + (rec ? PP.esc(rec.number) : 'Number assigned on save') + '</span></div><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'date', label: 'Date', type: 'date', required: true, col: 'col-sm-6' }, r.date) +
        PP.field({ name: 'direction', label: 'Movement', type: 'radio', required: true, col: 'col-sm-6', options: [{ value: 'In', label: 'Stock in (+)' }, { value: 'Out', label: 'Stock out (−)' }] }, r.direction) +
        PP.field({ name: 'categoryId', label: 'Category', type: 'select', required: true, col: 'col-sm-6', options: catOpts }, pre.categoryId) +
        PP.field({ name: 'subcategoryId', label: 'Subcategory', type: 'select', col: 'col-sm-6', options: [] }) +
        PP.field({ name: 'sizeId', label: 'Size', type: 'select', required: true, col: 'col-sm-6 js-sheet', options: PP.options('sizes', { include: pre.sizeId }) }, pre.sizeId) +
        PP.field({ name: 'thicknessId', label: 'Thickness', type: 'select', required: true, col: 'col-sm-6 js-sheet', options: PP.options('thicknesses', { include: pre.thicknessId }) }, pre.thicknessId) +
        PP.field({ name: 'qty', label: 'Quantity', type: 'number', required: true, col: 'col-sm-6', min: 0, step: '1', placeholder: '0', attrs: ' inputmode="numeric"', help: '<span id="unitHelp">Kilograms</span>' }, r.qty) +
        PP.field({ name: 'reason', label: 'Reason', type: 'select', required: true, col: 'col-sm-6', options: [] }) +
        PP.field({ name: 'rate', label: 'Rate', type: 'number', col: 'col-sm-6 js-rate', min: 0, step: '0.01', placeholder: '0.00', help: 'Used to value the stock. Leave blank to use the current average rate.' }, r.rate || '') +
        PP.field({ name: 'remarks', label: 'Remarks', type: 'textarea', col: 'col-12', placeholder: 'e.g. Yard count correction' }, r.remarks) +
        '</div></div></div></div><div class="col-lg-4"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-box-seam"></i></span><h2>Stock check</h2></div><div class="card-body" id="stockCheck"></div></div></div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?view=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save adjustment</button></div></form>');

      function cat() { return $('#f_categoryId').val(); }
      function sheet() { return cat() && Stock.isSheet(cat()); }
      function sized() { return cat() && Stock.isSized(cat()); }
      function currentKey() {
        if (!cat()) return '';
        if ($('#f_subcategoryId option').length > 1 && !$('#f_subcategoryId').val()) return '';
        if (sized() && (!$('#f_sizeId').val() || !$('#f_thicknessId').val())) return '';
        return Stock.key(cat(), $('#f_subcategoryId').val() || null, $('#f_sizeId').val(), $('#f_thicknessId').val());
      }
      function fillSubs(sel) {
        var subs = cat() ? DB.where('subcategories', function (s) { return s.categoryId === cat() && (s.status === 'Active' || s.id === sel); }) : [];
        $('#f_subcategoryId').html((subs.length ? '<option value="">Select subcategory…</option>' : '<option value="">Not applicable</option>') +
          subs.map(function (s) { return '<option value="' + s.id + '"' + (s.id === sel ? ' selected' : '') + '>' + PP.esc(s.name) + '</option>'; }).join('')).prop('disabled', !subs.length);
        $('.js-sheet').toggleClass('d-none', !sized());
        $('#unitHelp').text(sheet() ? 'Sheets' : cat() && Stock.isSqft(cat()) ? 'Square feet' : 'Kilograms');
        $('.js-rate .form-label').text('Rate (₹ per ' + (cat() ? Stock.unitShort(cat()) : 'kg') + ')');
      }
      function available() { var k = currentKey(); return k ? Stock.balance(k, null, rec && rec.id) : 0; }
      function fillReasons() {
        var dir = $('[name=direction]:checked').val();
        var sel = $('#f_reason').val() || r.reason;
        $('#f_reason').html('<option value="">Select reason…</option>' + PP.STOCK_REASONS[dir].map(function (x) { return '<option' + (x === sel ? ' selected' : '') + '>' + x + '</option>'; }).join(''));
      }
      function check() {
        var k = currentKey(), dir = $('[name=direction]:checked').val(), n = Number($('#f_qty').val()) || 0;
        if (!k) { $('#stockCheck').html('<p class="small text-muted mb-0">Choose the item to see its stock.</p>'); return; }
        var av = available(), after = dir === 'In' ? av + n : av - n;
        $('#stockCheck').html('<p class="small fw-semibold mb-2">' + PP.esc(Stock.labelOf(k)) + '</p><dl class="pp-dl small mb-0"><dt>Current stock</dt><dd class="text-end pp-num">' + Stock.fmtQty(av, cat()) + '</dd>' +
          '<dt>This adjustment</dt><dd class="text-end pp-num ' + (dir === 'In' ? 'pp-amount-cr' : 'pp-amount-dr') + '">' + (dir === 'In' ? '+' : '−') + Stock.fmtQty(n, cat()) + '</dd>' +
          '<dt class="fw-bold text-body">Stock after</dt><dd class="text-end pp-num fw-bold ' + (after < 0 ? 'text-danger' : '') + '">' + Stock.fmtQty(after, cat()) + '</dd></dl>');
      }
      function syncRate() { $('.js-rate').toggleClass('d-none', $('[name=direction]:checked').val() !== 'In'); }
      fillSubs(pre.subcategoryId); fillReasons(); check(); syncRate();
      var $f = $('#adjForm');
      $f.on('change', '#f_categoryId', function () { fillSubs(); check(); });
      $f.on('change', '[name=direction]', function () { fillReasons(); check(); syncRate(); if ($('#f_qty').val()) $f.validate().element('#f_qty'); });
      $f.on('change input', '#f_subcategoryId, #f_sizeId, #f_thicknessId, #f_qty', check);
      $f.validate({
        rules: {
          subcategoryId: { required: function () { return !$('#f_subcategoryId').prop('disabled'); } },
          rate: { number: true, nonNegative: true },
          qty: { required: true, number: true, positive: true, custom: { fn: function (v) {
            if (sheet() && Number(v) % 1) return 'Enter whole sheets.';
            if ($('[name=direction]:checked').val() !== 'Out') return true;
            var av = available();
            return Number(v) <= av ? true : 'Only ' + Stock.fmtQty(av, cat()) + ' is in stock for this item.';
          } } }
        },
        messages: { qty: { positive: 'Quantity must be greater than zero.' } },
        submitHandler: function () {
          if (!PP.Auth.check('stock.manage', 'record stock adjustments')) return false;
          var d = PP.formData($f), key = currentKey(), isSheet = sheet(), isSized = sized();
          var out = { date: d.date, direction: d.direction, categoryId: d.categoryId, subcategoryId: $('#f_subcategoryId').val() || null,
            sizeId: isSized ? d.sizeId : null, thicknessId: isSized ? d.thicknessId : null, unit: Stock.unit(d.categoryId),
            qty: isSheet ? Math.round(Number(d.qty)) : PP.round2(d.qty), reason: d.reason, remarks: d.remarks,
            rate: d.direction === 'In' ? (Number(d.rate) || PP.round2(Stock.avgCost(key))) : 0 };
          var saved = rec ? DB.update('stockAdjustments', rec.id, out)
            : DB.insert('stockAdjustments', $.extend(out, { number: PP.nextNumber('STK', d.date, 'stockAdjustments', 'number'), createdBy: PP.Auth.user().id, createdByName: PP.Auth.user().name }));
          Stock.postAdjustment(saved);
          PP.go('inventory/stock-movement.html?item=' + encodeURIComponent(key), 'Adjustment ' + saved.number + ' saved. ' + Stock.labelOf(key) + ': ' + Stock.fmtQty(Stock.balance(key), d.categoryId) + '.');
          return false;
        }
      });
    },

    view: function (a) {
      var $p = $('#pp-page');
      if (!a) { $p.html('<div class="card pp-card">' + PP.emptyHtml({ icon: 'question-circle', title: 'Adjustment not found', text: 'It may have been deleted.', action: '<a class="btn btn-primary" href="?">Back</a>' }) + '</div>'); return; }
      var can = PP.Auth.can('stock.manage');
      var key = Stock.key(a.categoryId, a.subcategoryId, a.sizeId, a.thicknessId);
      $p.html(PP.pageHeader({ title: a.number, subtitle: 'Stock ' + (a.direction === 'In' ? 'in' : 'out') + ' · ' + PP.fmt.date(a.date),
        crumbs: [{ label: 'Inventory' }, { label: 'Stock Movement', href: 'inventory/stock-movement.html' }, { label: a.number }],
        actions: (can ? '<a class="btn btn-light" href="?action=edit&id=' + a.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') +
          '<a class="btn btn-primary" href="?item=' + encodeURIComponent(key) + '"><i class="bi bi-arrow-left-right"></i> Item movement</a>' }));
      $p.append('<div class="card pp-card pp-form-narrow"><div class="card-body"><dl class="pp-dl">' +
        '<dt>Number</dt><dd class="pp-num">' + PP.esc(a.number) + '</dd><dt>Date</dt><dd>' + PP.fmt.date(a.date) + '</dd>' +
        '<dt>Item</dt><dd>' + PP.esc(Stock.labelOf(key)) + '</dd>' +
        '<dt>Movement</dt><dd>' + kindBadge(a.direction === 'In' ? 'ADJ_IN' : 'ADJ_OUT') + '</dd>' +
        '<dt>Quantity</dt><dd class="pp-num fw-bold">' + (a.direction === 'In' ? '+' : '−') + Stock.fmtQty(a.qty, a.categoryId) + '</dd>' +
        (a.direction === 'In' && a.rate ? '<dt>Rate</dt><dd class="pp-num">' + PP.fmt.money(a.rate) + ' per ' + unitShort(a.categoryId) + '</dd>' : '') +
        '<dt>Reason</dt><dd>' + PP.esc(a.reason) + '</dd><dt>Remarks</dt><dd>' + (PP.esc(a.remarks) || '—') + '</dd>' +
        '<dt>Recorded by</dt><dd>' + PP.esc(a.createdByName || '') + ' · ' + PP.fmt.dateTime(a.createdAt) + '</dd>' +
        '<dt>Item stock now</dt><dd class="pp-num">' + Stock.fmtQty(Stock.balance(key), a.categoryId) + '</dd></dl></div></div>');
      $('#delBtn').on('click', function () {
        if (!PP.Auth.check('stock.manage', 'delete stock adjustments')) return;
        if (a.direction === 'In' && Stock.balance(key) - a.qty < 0) { PP.toast('Deleting this would make the stock negative. Record the stock out first or reduce it.', 'warning'); return; }
        PP.confirmInline($(this), { text: 'Delete ' + a.number + '?', onConfirm: function () {
          Stock.post('adjustment', a.id, []);
          DB.remove('stockAdjustments', a.id);
          PP.go('inventory/stock-movement.html?item=' + encodeURIComponent(key), 'Adjustment ' + a.number + ' deleted.');
        } });
      });
    }
  };
})(window.PP, jQuery);
