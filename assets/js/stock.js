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

  PP.STOCK_CODES = ['WOOD', 'UNSIZE', 'WASTE'];
  PP.STOCK_REASONS = {
    In: ['Opening stock', 'Physical count – excess', 'Return from production', 'Other receipt'],
    Out: ['Issued to production', 'Sale', 'Wastage / loss', 'Physical count – shortage', 'Other issue']
  };

  var Stock = {
    isStockCategory: function (catId) {
      var c = DB.get('categories', catId);
      return !!(c && PP.STOCK_CODES.indexOf(c.code) !== -1);
    },
    key: function (catId, subId) { return catId + '|' + (subId || ''); },
    parseKey: function (k) { var p = String(k || '').split('|'); return { categoryId: p[0], subcategoryId: p[1] || null }; },
    label: function (catId, subId) {
      var c = DB.get('categories', catId), s = DB.get('subcategories', subId);
      return (c ? c.name : '?') + (s ? ' · ' + s.name : subId ? '' : ' · (no subcategory)');
    },
    slipQty: function (slip) {
      if (slip.scenario === 'WOOD') return Math.max(0, (Number(slip.net) || 0) - (Number(slip.deduction) || 0));
      return Number(slip.net) || 0;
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
      if (slip.status !== 'Void' && slip.scenario && Stock.isStockCategory(slip.categoryId)) {
        var qty = Stock.slipQty(slip);
        var veh = DB.get('vehicles', slip.vehicleId) || {};
        if (qty > 0) rows.push({
          date: slip.date, ts: slip.createdAt, ref: slip.slipNo, kind: 'SLIP',
          categoryId: slip.categoryId, subcategoryId: slip.subcategoryId || null, key: Stock.key(slip.categoryId, slip.subcategoryId),
          qtyIn: qty, qtyOut: 0, partyId: slip.partyId, value: PP.round2(slip.netRate || 0),
          description: 'Purchase from ' + ((DB.get('parties', slip.partyId) || {}).name || 'party') + ' · ' + (veh.number || '') +
            (slip.scenario === 'WOOD' && Number(slip.deduction) ? ' · net ' + PP.fmt.kg(slip.net) + ' − ' + PP.fmt.kg(slip.deduction) + ' deduction' : '')
        });
      }
      Stock.post('slip', slip.id, rows);
    },
    postAdjustment: function (a) {
      var isIn = a.direction === 'In';
      Stock.post('adjustment', a.id, [{
        date: a.date, ts: a.date + 'T' + (a.createdAt || '').slice(11, 19), ref: a.number, kind: isIn ? 'ADJ_IN' : 'ADJ_OUT',
        categoryId: a.categoryId, subcategoryId: a.subcategoryId || null, key: Stock.key(a.categoryId, a.subcategoryId),
        qtyIn: isIn ? a.qty : 0, qtyOut: isIn ? 0 : a.qty, partyId: null, value: isIn ? PP.round2(a.qty * (Number(a.rate) || 0)) : 0,
        description: a.reason + (a.remarks ? ' · ' + a.remarks : '')
      }]);
    },

    balance: function (key, beforeDate, excludeSource) {
      return DB.all('stock').reduce(function (s, m) {
        if (m.key !== key) return s;
        if (beforeDate && m.date >= beforeDate) return s;
        if (excludeSource && m.sourceId === excludeSource) return s;
        return s + m.qtyIn - m.qtyOut;
      }, 0);
    },
    /** Weighted average cost (₹/kg) of every priced stock-in for an item (purchase value excl. GST). */
    avgCost: function (key) {
      var q = 0, v = 0;
      DB.all('stock').forEach(function (m) { if (m.key === key && m.qtyIn && m.value > 0) { q += m.qtyIn; v += m.value; } });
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

    /** Every stock item: each subcategory of a stock category, plus any key seen in movements. */
    items: function () {
      var cats = DB.all('categories').filter(function (c) { return PP.STOCK_CODES.indexOf(c.code) !== -1; })
        .sort(function (a, b) { return (a.sort || 99) - (b.sort || 99); });
      var list = [], seen = {};
      cats.forEach(function (c) {
        DB.where('subcategories', function (s) { return s.categoryId === c.id; }).sort(function (a, b) { return a.name.localeCompare(b.name); })
          .forEach(function (s) { var k = Stock.key(c.id, s.id); seen[k] = 1; list.push({ key: k, categoryId: c.id, subcategoryId: s.id, label: Stock.label(c.id, s.id), active: s.status === 'Active' && c.status === 'Active' }); });
        var k0 = Stock.key(c.id, null);
        if (!DB.where('subcategories', function (s) { return s.categoryId === c.id; }).length) { seen[k0] = 1; list.push({ key: k0, categoryId: c.id, subcategoryId: null, label: c.name, active: c.status === 'Active' }); }
      });
      DB.all('stock').forEach(function (m) {
        if (!seen[m.key]) { seen[m.key] = 1; list.push({ key: m.key, categoryId: m.categoryId, subcategoryId: m.subcategoryId, label: Stock.label(m.categoryId, m.subcategoryId), active: false }); }
      });
      return list;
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
    }
  };
  PP.Stock = Stock;

  var KIND = {
    SLIP: { label: 'Slip purchase', cls: 'success' },
    ADJ_IN: { label: 'Adjustment in', cls: 'primary' },
    ADJ_OUT: { label: 'Adjustment out', cls: 'warning' }
  };
  function kindBadge(k) { return '<span class="pp-type-badge text-bg-' + KIND[k].cls + '">' + KIND[k].label + '</span>'; }
  function t(n) { return PP.fmt.num(n / 1000, 2) + ' t'; }
  function qty(n) { return n ? PP.fmt.num(n) : ''; }
  function refLink(m) {
    var href = m.sourceType === 'slip' ? 'weighbridge/slip-details.html?id=' + m.sourceId : 'inventory/stock-movement.html?view=' + m.sourceId;
    var ok = m.sourceType === 'slip' ? PP.Auth.can('slips.view') : true;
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
    var own = DB.where('companies', function (c) { return c.isOwn && c.status === 'Active'; })[0] || {};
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
        subtitle: 'Raw-material stock in kg. Own-company Wood, Unsize and Waste slips add stock automatically; adjustments record issues, wastage and counts.',
        actions: '<button class="btn btn-light" id="csvBtn" type="button"><i class="bi bi-download"></i> CSV</button><button class="btn btn-light" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' +
          (can ? '<a class="btn btn-primary" href="stock-movement.html?action=new"><i class="bi bi-plus-slash-minus"></i> Stock adjustment</a>' : '')
      }));
      var cats = DB.all('categories').filter(function (c) { return PP.STOCK_CODES.indexOf(c.code) !== -1; }).sort(function (a, b) { return (a.sort || 99) - (b.sort || 99); });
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
        PP.downloadCsv('stock-summary-' + PP.today() + '.csv', ['Category', 'Item', 'Opening kg', 'In kg', 'Out kg', 'Closing kg', 'Avg rate', 'Value'],
          self.rows.map(function (r) { return [(DB.get('categories', r.i.categoryId) || {}).name, r.i.label, r.open, r.inQ, r.outQ, r.close, PP.round2(r.rate), r.value]; }));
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
        return '<div class="col-sm-4"><div class="card pp-card h-100"><div class="pp-stat"><span class="pp-stat-icon"><i class="bi bi-box-seam"></i></span><div class="min-w-0">' +
          '<div class="pp-stat-label">' + PP.esc(c.name) + ' in stock</div><div class="pp-stat-value">' + PP.fmt.kg(bal) + '</div><div class="pp-stat-sub">Value <b>' + PP.fmt.money(Stock.categoryValue(c.id)) + '</b> · ' + t(bal) + ' · today +' + PP.fmt.kg(todayIn) + '</div></div></div></div></div>';
      }).join(''));
      $('#printHead').html(printHeader('Stock Summary', period(from, to)));

      if (!rows.length) { $('#tbl').html(PP.emptyHtml({ icon: 'box-seam', title: 'No stock items match', text: 'Change the filters.' })); return; }
      var tot = { open: 0, inQ: 0, outQ: 0, close: 0, value: 0 };
      rows.forEach(function (r) { tot.open += r.open; tot.inQ += r.inQ; tot.outQ += r.outQ; tot.close += r.close; tot.value += r.value; });
      var qs = (from ? '&from=' + from : '') + (to ? '&to=' + to : '');
      $('#tbl').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Item</th><th class="text-end">Opening (kg)</th><th class="text-end">In (kg)</th><th class="text-end">Out (kg)</th><th class="text-end">Closing (kg)</th><th class="text-end">Avg rate</th><th class="text-end">Value</th><th>Last movement</th><th></th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr class="' + (r.close || r.inQ || r.outQ ? '' : 'row-void') + '"><td class="td-primary"><a class="fw-semibold" href="stock-movement.html?item=' + encodeURIComponent(r.i.key) + qs + '">' + PP.esc(r.i.label) + '</a>' + (r.i.active ? '' : ' <span class="badge text-bg-secondary pp-badge">Inactive</span>') + '</td>' +
            '<td class="text-end pp-num" data-label="Opening">' + PP.fmt.num(r.open) + '</td><td class="text-end pp-num pp-amount-cr" data-label="In">' + (r.inQ ? '+' + PP.fmt.num(r.inQ) : '0') + '</td>' +
            '<td class="text-end pp-num pp-amount-dr" data-label="Out">' + (r.outQ ? '−' + PP.fmt.num(r.outQ) : '0') + '</td>' +
            '<td class="text-end pp-num fw-semibold" data-label="Closing">' + PP.fmt.num(r.close) + '<div class="small text-muted fw-normal">' + t(r.close) + '</div></td>' +
            '<td class="text-end pp-num" data-label="Avg rate">' + (r.rate ? PP.fmt.money(r.rate) + '<span class="small text-muted">/kg</span>' : '<span class="text-muted">—</span>') + '</td>' +
            '<td class="text-end pp-num fw-semibold" data-label="Value">' + PP.fmt.money(r.value) + '</td>' +
            '<td data-label="Last movement">' + (r.last ? PP.fmt.date(r.last) : '<span class="text-muted">—</span>') + '</td>' +
            '<td class="td-actions"><a class="btn btn-sm btn-light" href="stock-movement.html?item=' + encodeURIComponent(r.i.key) + qs + '"><i class="bi bi-arrow-left-right"></i> Movement</a></td></tr>';
        }).join('') + '</tbody><tfoot><tr><td class="td-primary">Total</td><td class="text-end pp-num" data-label="Opening">' + PP.fmt.num(tot.open) + '</td><td class="text-end pp-num" data-label="In">' + PP.fmt.num(tot.inQ) + '</td>' +
        '<td class="text-end pp-num" data-label="Out">' + PP.fmt.num(tot.outQ) + '</td><td class="text-end pp-num" data-label="Closing">' + PP.fmt.num(tot.close) + '</td><td></td><td class="text-end pp-num" data-label="Value">' + PP.fmt.money(tot.value) + '</td><td colspan="2"></td></tr></tfoot></table></div>' +
        '<div class="pp-table-count">' + (from || to ? 'Opening = stock before ' + (from ? PP.fmt.date(from) : 'the period') + '. ' : '') + 'Wood is counted at accepted weight (net − deduction). Value = closing kg × weighted average purchase rate (excl. GST).</div>');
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
        PP.downloadCsv('stock-movement-' + PP.today() + '.csv', ['Date', 'Reference', 'Item', 'Movement', 'Details', 'In kg', 'Out kg', 'Balance kg'],
          self.rows.map(function (r) { return [r.m.date, r.m.ref, Stock.label(r.m.categoryId, r.m.subcategoryId), KIND[r.m.kind].label, r.m.description, r.m.qtyIn || '', r.m.qtyOut || '', r.bal === null ? '' : r.bal]; }));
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
      var label = single ? Stock.label(Stock.parseKey(item).categoryId, Stock.parseKey(item).subcategoryId) : 'All items';
      $('#summary').html('<div class="pp-kv-strip">' +
        '<div><div class="k">Item</div><div class="v" style="font-size:.95rem">' + PP.esc(label) + '</div></div>' +
        '<div><div class="k">Opening stock</div><div class="v">' + PP.fmt.kg(open) + '</div></div>' +
        '<div><div class="k">Stock in</div><div class="v pp-amount-cr">' + PP.fmt.kg(inQ) + '</div></div>' +
        '<div><div class="k">Stock out</div><div class="v pp-amount-dr">' + PP.fmt.kg(outQ) + '</div></div>' +
        '<div><div class="k">Closing stock</div><div class="v">' + PP.fmt.kg(close) + '</div><div class="small text-muted">' + t(close) + '</div></div></div>' +
        (k || q ? '<div class="small text-muted mt-2"><i class="bi bi-funnel me-1"></i>Filtered — in/out totals count the rows shown; the balance still counts every movement.</div>' : ''));
      $('#printHead').html(printHeader('Stock Movement', PP.esc(label) + ' · ' + period(from, to)));

      var head = '<thead><tr><th>Date</th><th>Reference</th>' + (single ? '' : '<th>Item</th>') + '<th>Movement</th><th>Details</th><th class="text-end">In (kg)</th><th class="text-end">Out (kg)</th>' + (single ? '<th class="text-end">Balance (kg)</th>' : '') + '</tr></thead>';
      var cols = single ? 7 : 7;
      var body = (single ? '<tr class="row-opening"><td data-label="Date">' + (from ? PP.fmt.date(from) : '—') + '</td><td class="td-primary">' + (from ? 'Balance brought forward' : 'Opening') + '</td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="text-end pp-num fw-semibold" data-label="Balance">' + PP.fmt.num(open) + '</td></tr>' : '') +
        rows.map(function (r) {
          var m = r.m;
          return '<tr><td data-label="Date" class="text-nowrap">' + PP.fmt.date(m.date) + '</td><td class="td-primary">' + refLink(m) + '</td>' +
            (single ? '' : '<td data-label="Item">' + PP.esc(Stock.label(m.categoryId, m.subcategoryId)) + '</td>') +
            '<td data-label="Movement">' + kindBadge(m.kind) + '</td><td data-label="Details" class="small">' + PP.esc(m.description) + '</td>' +
            '<td data-label="In" class="text-end pp-num pp-amount-cr">' + (m.qtyIn ? '+' + PP.fmt.num(m.qtyIn) : '') + '</td>' +
            '<td data-label="Out" class="text-end pp-num pp-amount-dr">' + (m.qtyOut ? '−' + PP.fmt.num(m.qtyOut) : '') + '</td>' +
            (single ? '<td data-label="Balance" class="text-end pp-num fw-semibold">' + PP.fmt.num(r.bal) + '</td>' : '') + '</tr>';
        }).join('') + (rows.length ? '' : '<tr><td colspan="' + cols + '" class="text-center text-muted py-4">No stock movements for these filters.</td></tr>');
      var foot = '<tfoot><tr><td colspan="' + (single ? 4 : 5) + '" class="td-primary">' + (single ? 'Closing stock' : 'Total') + '</td><td class="text-end pp-num" data-label="In">' + PP.fmt.num(inQ) + '</td><td class="text-end pp-num" data-label="Out">' + PP.fmt.num(outQ) + '</td>' +
        (single ? '<td class="text-end pp-num" data-label="Closing">' + PP.fmt.num(close) + '</td>' : '') + '</tr></tfoot>';
      $('#tbl').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0">' + head + '<tbody>' + body + '</tbody>' + foot + '</table></div>');
    },

    form: function (rec, editing) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('stock.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && !rec) { $p.html('<div class="card pp-card">' + PP.emptyHtml({ icon: 'question-circle', title: 'Adjustment not found', action: '<a class="btn btn-primary" href="?">Back</a>' }) + '</div>'); return; }
      var r = rec || { date: PP.today(), direction: 'Out' };
      var key = rec ? Stock.key(rec.categoryId, rec.subcategoryId) : PP.qs('item');
      var title = rec ? 'Edit ' + rec.number : 'Stock Adjustment';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Inventory' }, { label: 'Stock Movement', href: 'inventory/stock-movement.html' }, { label: title }],
        subtitle: 'Use for opening stock, issues to production, sales, wastage and physical count corrections. Slip purchases are added automatically.' }));
      $p.append('<form id="adjForm" class="pp-form-narrow" novalidate><div class="row g-3"><div class="col-lg-8"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-plus-slash-minus"></i></span><h2>Adjustment details</h2>' +
        '<span class="ms-auto pp-num small text-muted">' + (rec ? PP.esc(rec.number) : 'Number assigned on save') + '</span></div><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'date', label: 'Date', type: 'date', required: true, col: 'col-sm-6' }, r.date) +
        PP.field({ name: 'direction', label: 'Movement', type: 'radio', required: true, col: 'col-sm-6', options: [{ value: 'In', label: 'Stock in (+)' }, { value: 'Out', label: 'Stock out (−)' }] }, r.direction) +
        '<div class="col-12 pp-field" data-field="item"><label class="form-label" for="f_item">Item <span class="text-danger" aria-hidden="true">*</span></label><select class="form-select" id="f_item" name="item" required><option value="">Select item…</option>' + itemOptions(key, true) + '</select></div>' +
        PP.field({ name: 'qty', label: 'Quantity', type: 'number', required: true, col: 'col-sm-6', min: 0, step: '1', placeholder: '0', attrs: ' inputmode="numeric"', help: 'Kilograms' }, r.qty) +
        PP.field({ name: 'reason', label: 'Reason', type: 'select', required: true, col: 'col-sm-6', options: [] }) +
        PP.field({ name: 'rate', label: 'Rate (₹ per kg)', type: 'number', col: 'col-sm-6 js-rate', min: 0, step: '0.01', placeholder: '0.00', help: 'Used to value the stock. Leave blank to use the current average rate.' }, r.rate || '') +
        PP.field({ name: 'remarks', label: 'Remarks', type: 'textarea', col: 'col-12', placeholder: 'e.g. Issued to peeling line 2' }, r.remarks) +
        '</div></div></div></div><div class="col-lg-4"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-box-seam"></i></span><h2>Stock check</h2></div><div class="card-body" id="stockCheck"></div></div></div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?view=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save adjustment</button></div></form>');

      function available() { var k = $('#f_item').val(); return k ? Stock.balance(k, null, rec && rec.id) : 0; }
      function fillReasons() {
        var dir = $('[name=direction]:checked').val();
        var sel = $('#f_reason').val() || r.reason;
        $('#f_reason').html('<option value="">Select reason…</option>' + PP.STOCK_REASONS[dir].map(function (x) { return '<option' + (x === sel ? ' selected' : '') + '>' + x + '</option>'; }).join(''));
      }
      function check() {
        var k = $('#f_item').val(), dir = $('[name=direction]:checked').val(), q = Number($('#f_qty').val()) || 0;
        if (!k) { $('#stockCheck').html('<p class="small text-muted mb-0">Select an item to see its stock.</p>'); return; }
        var av = available(), after = dir === 'In' ? av + q : av - q;
        $('#stockCheck').html('<dl class="pp-dl small mb-0"><dt>Current stock</dt><dd class="text-end pp-num">' + PP.fmt.kg(av) + '</dd>' +
          '<dt>This adjustment</dt><dd class="text-end pp-num ' + (dir === 'In' ? 'pp-amount-cr' : 'pp-amount-dr') + '">' + (dir === 'In' ? '+' : '−') + PP.fmt.kg(q) + '</dd>' +
          '<dt class="fw-bold text-body">Stock after</dt><dd class="text-end pp-num fw-bold ' + (after < 0 ? 'text-danger' : '') + '">' + PP.fmt.kg(after) + '</dd></dl>');
      }
      function syncRate() { $('.js-rate').toggleClass('d-none', $('[name=direction]:checked').val() !== 'In'); }
      fillReasons(); check(); syncRate();
      $('#adjForm').on('change', '[name=direction]', function () { fillReasons(); check(); syncRate(); if ($('#f_qty').val()) $('#adjForm').validate().element('#f_qty'); });
      $('#adjForm').on('change input', '#f_item, #f_qty', check);
      $('#adjForm').validate({
        rules: {
          rate: { number: true, nonNegative: true },
          qty: { required: true, number: true, positive: true, custom: { fn: function (v) {
            if ($('[name=direction]:checked').val() !== 'Out') return true;
            var av = available();
            return Number(v) <= av ? true : 'Only ' + PP.fmt.kg(av) + ' is in stock for this item.';
          } } }
        },
        messages: { qty: { positive: 'Quantity must be greater than zero.' } },
        submitHandler: function () {
          if (!PP.Auth.check('stock.manage', 'record stock adjustments')) return false;
          var d = PP.formData($('#adjForm'));
          var k = Stock.parseKey(d.item);
          var out = { date: d.date, direction: d.direction, categoryId: k.categoryId, subcategoryId: k.subcategoryId, qty: Math.round(Number(d.qty)), reason: d.reason, remarks: d.remarks,
            rate: d.direction === 'In' ? (Number(d.rate) || PP.round2(Stock.avgCost(d.item))) : 0 };
          var saved = rec ? DB.update('stockAdjustments', rec.id, out)
            : DB.insert('stockAdjustments', $.extend(out, { number: PP.nextNumber('STK', d.date, 'stockAdjustments', 'number'), createdBy: PP.Auth.user().id, createdByName: PP.Auth.user().name }));
          Stock.postAdjustment(saved);
          PP.go('inventory/stock-movement.html?item=' + encodeURIComponent(d.item), 'Adjustment ' + saved.number + ' saved. ' + Stock.label(k.categoryId, k.subcategoryId) + ' stock: ' + PP.fmt.kg(Stock.balance(d.item)) + '.');
          return false;
        }
      });
    },

    view: function (a) {
      var $p = $('#pp-page');
      if (!a) { $p.html('<div class="card pp-card">' + PP.emptyHtml({ icon: 'question-circle', title: 'Adjustment not found', text: 'It may have been deleted.', action: '<a class="btn btn-primary" href="?">Back</a>' }) + '</div>'); return; }
      var can = PP.Auth.can('stock.manage');
      var key = Stock.key(a.categoryId, a.subcategoryId);
      $p.html(PP.pageHeader({ title: a.number, subtitle: 'Stock ' + (a.direction === 'In' ? 'in' : 'out') + ' · ' + PP.fmt.date(a.date),
        crumbs: [{ label: 'Inventory' }, { label: 'Stock Movement', href: 'inventory/stock-movement.html' }, { label: a.number }],
        actions: (can ? '<a class="btn btn-light" href="?action=edit&id=' + a.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') +
          '<a class="btn btn-primary" href="?item=' + encodeURIComponent(key) + '"><i class="bi bi-arrow-left-right"></i> Item movement</a>' }));
      $p.append('<div class="card pp-card pp-form-narrow"><div class="card-body"><dl class="pp-dl">' +
        '<dt>Number</dt><dd class="pp-num">' + PP.esc(a.number) + '</dd><dt>Date</dt><dd>' + PP.fmt.date(a.date) + '</dd>' +
        '<dt>Item</dt><dd>' + PP.esc(Stock.label(a.categoryId, a.subcategoryId)) + '</dd>' +
        '<dt>Movement</dt><dd>' + kindBadge(a.direction === 'In' ? 'ADJ_IN' : 'ADJ_OUT') + '</dd>' +
        '<dt>Quantity</dt><dd class="pp-num fw-bold">' + (a.direction === 'In' ? '+' : '−') + PP.fmt.kg(a.qty) + '</dd>' +
        '<dt>Reason</dt><dd>' + PP.esc(a.reason) + '</dd><dt>Remarks</dt><dd>' + (PP.esc(a.remarks) || '—') + '</dd>' +
        '<dt>Recorded by</dt><dd>' + PP.esc(a.createdByName || '') + ' · ' + PP.fmt.dateTime(a.createdAt) + '</dd>' +
        '<dt>Item stock now</dt><dd class="pp-num">' + PP.fmt.kg(Stock.balance(key)) + '</dd></dl></div></div>');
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
