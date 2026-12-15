/* ==========================================================================
   PlywoodPro – reports.js
   Outstanding (payables / receivables / labour), Profit & Loss with chart,
   GST summary. Every figure is computed from the shared ledger.
   ========================================================================== */
(function (PP, $) {
  'use strict';
  var DB = PP.DB, L = PP.Ledger;

  function nameOf(coll, id) { var r = DB.get(coll, id); return r ? r.name : ''; }
  function printHeader(title, sub) {
    var own = PP.Gst.ownCompany();
    return '<div class="print-only mb-3"><div class="d-flex justify-content-between align-items-end border-bottom border-2 pb-2" style="border-color:#1e4d36!important">' +
      '<div><div class="fw-bold fs-5">' + PP.esc(own.name || 'PlywoodPro') + '</div><div class="small">' + PP.esc(own.address || '') + (own.gstin ? ' · GSTIN ' + PP.esc(own.gstin) : '') + '</div></div>' +
      '<div class="text-end"><div class="fw-bold">' + PP.esc(title) + '</div><div class="small">' + sub + '</div></div></div></div>';
  }
  function opts(list, sel) { return list.map(function (o) { return '<option value="' + PP.esc(o.value) + '"' + (o.value === sel ? ' selected' : '') + '>' + PP.esc(o.label) + '</option>'; }).join(''); }
  function fyStart(d) { return '20' + PP.financialYear(d).slice(0, 2) + '-04-01'; }
  function monthStart(d) { return d.slice(0, 8) + '01'; }
  function monthEnd(d) { var x = new Date(d.slice(0, 7) + '-01T00:00:00'); x.setMonth(x.getMonth() + 1); x.setDate(0); return PP.isoDate(x); }
  function periodText(from, to) { return (from ? PP.fmt.date(from) : 'Start') + ' to ' + (to ? PP.fmt.date(to) : 'today'); }

  /* ===================================================================
     OUTSTANDING: PAYABLES / RECEIVABLES / LABOUR
     =================================================================== */
  PP.pages.outstanding = {
    init: function () {
      var $p = $('#pp-page');
      var tab = PP.qs('tab') || 'receivable';
      $p.html(PP.pageHeader({ title: 'Payables & Receivables', crumbs: [{ label: 'Accounts' }, { label: 'Payables & Receivables' }],
        subtitle: 'Outstanding balances as on a date, including opening balances. Filter by supplier or customer category.',
        actions: '<button class="btn btn-light" id="csvBtn" type="button"><i class="bi bi-download"></i> CSV</button><button class="btn btn-primary" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' }));
      $p.append('<div class="nav nav-pills pp-tabs gap-1 mb-3 no-print" role="tablist">' +
        [['receivable', 'Receivables', 'arrow-down-left-circle'], ['payable', 'Payables', 'arrow-up-right-circle'], ['labour', 'Labour', 'person-workspace']].map(function (t) {
          return '<button class="nav-link' + (t[0] === tab ? ' active' : '') + '" type="button" role="tab" data-tab="' + t[0] + '" aria-selected="' + (t[0] === tab) + '"><i class="bi bi-' + t[2] + ' me-1"></i>' + t[1] + '</button>';
        }).join('') + '</div><div id="printHead"></div><div id="summary" class="mb-3"></div>' +
        '<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
        '<div><label class="form-label" for="asOn">As on</label><input class="form-control" type="date" id="asOn" value="' + PP.today() + '"></div>' +
        '<div class="js-party"><label class="form-label" for="ptype">Party type</label><select class="form-select" id="ptype"><option value="">All types</option><option>Customer</option><option>Supplier</option><option>Both</option></select></div>' +
        '<div class="js-party"><label class="form-label" for="scat">Supplier category</label><select class="form-select" id="scat"><option value="">All</option>' + opts(PP.options('supplierCategories')) + '</select></div>' +
        '<div class="js-party"><label class="form-label" for="ccat">Customer category</label><select class="form-select" id="ccat"><option value="">All</option>' + opts(PP.options('customerCategories')) + '</select></div>' +
        '<div class="js-labour d-none"><label class="form-label" for="dept">Department</label><select class="form-select" id="dept"><option value="">All</option>' + opts(PP.options('departments')) + '</select></div>' +
        '<div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Name, phone or GSTIN"></div></div>' +
        '<div class="d-flex align-items-end"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="hideZero" checked><label class="form-check-label small" for="hideZero">Hide settled</label></div></div>' +
        '</div></div><div id="tbl"></div></div>');
      var self = this;
      this.tab = tab;
      $p.on('click', '[data-tab]', function () {
        self.tab = $(this).data('tab');
        $('[data-tab]').removeClass('active').attr('aria-selected', 'false');
        $(this).addClass('active').attr('aria-selected', 'true');
        history.replaceState(null, '', '?tab=' + self.tab);
        self.render();
      });
      $p.on('input change', '.pp-toolbar input, .pp-toolbar select', function () { self.render(); });
      $('#printBtn').on('click', function () { window.print(); });
      $('#csvBtn').on('click', function () {
        if (!self.rows.length) { PP.toast('Nothing to export.', 'warning'); return; }
        PP.downloadCsv(self.tab + '-as-on-' + $('#asOn').val() + '.csv', ['Name', 'Category', 'Phone', 'GSTIN', 'Last transaction', 'Amount', 'Dr/Cr'],
          self.rows.map(function (r) { return [r.name, r.catText, r.phone, r.gstin || '', r.last || '', Math.abs(r.bal), r.bal > 0 ? 'Dr' : 'Cr']; }));
      });
      this.render();
    },

    balanceAsOn: function (entries, opening, openingDate, asOn, dKey, cKey) {
      var bal = !asOn || openingDate <= asOn ? opening : 0, last = null;
      entries.forEach(function (e) { if (!asOn || e.date <= asOn) { bal += e[dKey] - e[cKey]; last = e.date; } });
      return { bal: PP.round2(bal), last: last };
    },

    render: function () {
      var self = this, tab = this.tab, asOn = $('#asOn').val(), q = $('#q').val().trim(), hide = $('#hideZero').is(':checked');
      $('.js-party').toggleClass('d-none', tab === 'labour');
      $('.js-labour').toggleClass('d-none', tab !== 'labour');
      var rows;
      if (tab === 'labour') {
        var dep = $('#dept').val();
        rows = DB.all('labours').filter(function (l) { return !dep || l.departmentId === dep; }).map(function (l) {
          var b = self.balanceAsOn(L.labourEntries(l.id), L.labourOpening(l), l.openingDate, asOn, 'labourDebit', 'labourCredit');
          return { id: l.id, name: l.name, phone: l.phone, catText: nameOf('departments', l.departmentId), bal: b.bal, last: b.last, href: 'masters/labours.html?id=' + l.id };
        });
      } else {
        var pt = $('#ptype').val(), sc = $('#scat').val(), cc = $('#ccat').val();
        rows = DB.all('parties').filter(function (p) {
          return (!pt || p.type === pt) && (!sc || p.supplierCategoryId === sc) && (!cc || p.customerCategoryId === cc);
        }).map(function (p) {
          var b = self.balanceAsOn(L.partyEntries(p.id), L.partyOpening(p), p.openingDate, asOn, 'partyDebit', 'partyCredit');
          return { id: p.id, name: p.name, phone: p.phone, gstin: p.gstin, cat: PP.partyCategoryLabel(p), catText: PP.partyCategoryLabel(p).replace(/<br>/g, ' / '),
            scat: p.supplierCategoryId, ccat: p.customerCategoryId, type: p.type, bal: b.bal, last: b.last, href: 'accounts/party-statements.html?id=' + p.id };
        }).filter(function (r) { return tab === 'receivable' ? r.bal > 0 || (!hide && r.bal === 0) : r.bal < 0 || (!hide && r.bal === 0); });
      }
      rows = rows.filter(function (r) { return (!hide || r.bal) && PP.matches(q, [r.name, r.phone, r.gstin]); })
        .sort(function (a, b) { return Math.abs(b.bal) - Math.abs(a.bal); });
      this.rows = rows;

      // summary strip, grouped by category
      var total = rows.reduce(function (s, r) { return s + Math.abs(r.bal); }, 0);
      var groups = {};
      if (tab === 'labour') {
        var adv = 0, due = 0;
        rows.forEach(function (r) { if (r.bal > 0) adv += r.bal; else due -= r.bal; });
        $('#summary').html('<div class="pp-kv-strip"><div><div class="k">Advances outstanding</div><div class="v pp-amount-dr">' + PP.fmt.money(adv) + '</div><div class="small text-muted">Labour owes us</div></div>' +
          '<div><div class="k">Wages due</div><div class="v pp-amount-cr">' + PP.fmt.money(due) + '</div><div class="small text-muted">We owe labour</div></div><div><div class="k">Labours</div><div class="v">' + rows.length + '</div></div></div>');
      } else {
        var collName = tab === 'receivable' ? 'customerCategories' : 'supplierCategories';
        var key = tab === 'receivable' ? 'ccat' : 'scat';
        rows.forEach(function (r) { var g = nameOf(collName, r[key]) || 'Uncategorised'; groups[g] = (groups[g] || 0) + Math.abs(r.bal); });
        $('#summary').html('<div class="pp-kv-strip"><div><div class="k">Total ' + (tab === 'receivable' ? 'receivable' : 'payable') + '</div><div class="v ' + (tab === 'receivable' ? 'pp-amount-dr' : 'pp-amount-cr') + '">' + PP.fmt.money(total) + '</div><div class="small text-muted">' + rows.length + ' part' + (rows.length === 1 ? 'y' : 'ies') + ' · as on ' + PP.fmt.date(asOn) + '</div></div>' +
          Object.keys(groups).sort().map(function (g) { return '<div><div class="k">' + PP.esc(g) + '</div><div class="v">' + PP.fmt.money(groups[g]) + '</div></div>'; }).join('') + '</div>');
      }
      var title = tab === 'labour' ? 'Labour Balances' : tab === 'receivable' ? 'Receivables' : 'Payables';
      var filt = [];
      if (tab !== 'labour') { if ($('#scat').val()) filt.push('Supplier: ' + nameOf('supplierCategories', $('#scat').val())); if ($('#ccat').val()) filt.push('Customer: ' + nameOf('customerCategories', $('#ccat').val())); }
      $('#printHead').html(printHeader(title, 'As on ' + PP.fmt.date(asOn) + (filt.length ? ' · ' + PP.esc(filt.join(', ')) : '')));

      if (!rows.length) { $('#tbl').html(PP.emptyHtml({ icon: 'check2-circle', title: 'Nothing outstanding', text: 'No balances match these filters.' })); return; }
      $('#tbl').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>' + (tab === 'labour' ? 'Labour' : 'Party') + '</th><th>' + (tab === 'labour' ? 'Department' : 'Category') + '</th><th>Phone</th>' + (tab === 'labour' ? '' : '<th>GSTIN</th>') + '<th>Last transaction</th><th class="text-end">Balance</th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr><td class="td-primary"><a class="fw-semibold" href="' + PP.url(r.href) + '">' + PP.esc(r.name) + '</a></td><td data-label="' + (tab === 'labour' ? 'Department' : 'Category') + '" class="small">' + (tab === 'labour' ? PP.esc(r.catText) : r.cat || '—') + '</td>' +
            '<td data-label="Phone" class="pp-num">' + (PP.esc(r.phone) || '—') + '</td>' + (tab === 'labour' ? '' : '<td data-label="GSTIN" class="pp-num small">' + (PP.esc(r.gstin) || '<span class="text-muted">—</span>') + '</td>') +
            '<td data-label="Last transaction">' + (r.last ? PP.fmt.date(r.last) : '<span class="text-muted">Opening only</span>') + '</td>' +
            '<td data-label="Balance" class="text-end pp-num fw-semibold">' + (tab === 'labour' ? PP.labourBalanceHtml(r.bal) : '<span class="' + (r.bal > 0 ? 'pp-amount-dr' : 'pp-amount-cr') + '">' + PP.fmt.balance(r.bal) + '</span>') + '</td></tr>';
        }).join('') + '</tbody><tfoot><tr><td colspan="' + (tab === 'labour' ? 4 : 5) + '" class="td-primary">Total</td><td class="text-end pp-num" data-label="Total">' + PP.fmt.money(total) + '</td></tr></tfoot></table></div>');
    }
  };

  /* ===================================================================
     PROFIT & LOSS
     Income = weighbridge charges (excl. GST) + other income heads.
     Expenses are grouped into six fixed types, each with its own colour;
     colour follows the type, never its rank.
     =================================================================== */
  var INCOME_COLOR = '#008a17';
  var EXPENSE_TYPES = [
    { key: 'wood', label: 'Wood purchases', color: '#257de0', heads: ['Purchase – Wood'] },
    { key: 'raw', label: 'Other raw material purchases', color: '#f47230', heads: ['Purchase – Waste', 'Purchase – Unsize', 'Purchase – Veneer', 'Purchase – Resin', 'Purchase – Core'] },
    { key: 'wages', label: 'Wages & salaries', color: '#6a4ce2', heads: ['Salaries & Wages'] },
    { key: 'power', label: 'Power & fuel', color: '#ee7fac', heads: ['Electricity', 'Diesel & Fuel'] },
    { key: 'repair', label: 'Repairs & handling', color: '#f2a600', heads: ['Repairs & Maintenance', 'Loading & Unloading'] },
    { key: 'other', label: 'Office & other expenses', color: '#ec4647', heads: [] }
  ];
  function expenseType(head) {
    for (var i = 0; i < EXPENSE_TYPES.length - 1; i++) if (EXPENSE_TYPES[i].heads.indexOf(head) !== -1) return EXPENSE_TYPES[i];
    return EXPENSE_TYPES[EXPENSE_TYPES.length - 1];
  }
  /** Raw-material stock value at the start of a date, using current average rates. */
  function stockValueBefore(date) {
    if (!PP.Stock) return 0;
    var qty = {};
    DB.all('stock').forEach(function (m) {
      // "Opening stock" adjustments dated on the first day count as already held
      var isOpening = m.kind === 'ADJ_IN' && String(m.description).indexOf('Opening stock') === 0;
      if (m.date < date || (m.date === date && isOpening)) qty[m.key] = (qty[m.key] || 0) + m.qtyIn - m.qtyOut;
    });
    return PP.round2(Object.keys(qty).reduce(function (s, k) { return s + Math.max(0, qty[k]) * PP.Stock.avgCost(k); }, 0));
  }

  PP.pages.profitLoss = {
    init: function () {
      var $p = $('#pp-page'), today = PP.today();
      $p.html(PP.pageHeader({ title: 'Profit & Loss', crumbs: [{ label: 'Accounts' }, { label: 'Profit & Loss' }],
        subtitle: 'Amounts exclude GST. Income in green; each type of expense has its own colour.',
        actions: '<button class="btn btn-light" id="csvBtn" type="button"><i class="bi bi-download"></i> CSV</button><button class="btn btn-primary" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' }));
      $p.append('<div class="card pp-card mb-3 no-print"><div class="card-body py-2"><div class="pp-toolbar">' +
        '<div class="pp-grow"><label class="form-label" for="preset">Period</label><select class="form-select" id="preset"><option value="month">This month</option><option value="last">Last month</option><option value="30">Last 30 days</option><option value="fy" selected>This financial year</option><option value="custom">Custom</option></select></div>' +
        '<div><label class="form-label" for="from">From</label><input class="form-control" type="date" id="from"></div><div><label class="form-label" for="to">To</label><input class="form-control" type="date" id="to"></div>' +
        '<div class="d-flex align-items-end"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="withStock" checked><label class="form-check-label small" for="withStock">Adjust for raw-material stock</label></div></div>' +
        '</div></div></div><div id="printHead"></div><div id="plSummary" class="mb-3"></div>' +
        '<div class="row g-3"><div class="col-xl-7"><div class="card pp-card h-100"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-bar-chart-steps"></i></span><h2>Income vs expenses</h2></div><div class="card-body" id="plChart"></div></div></div>' +
        '<div class="col-xl-5"><div class="card pp-card h-100"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-pie-chart"></i></span><h2>Expenses by type</h2></div><div class="card-body" id="plTypes"></div></div></div>' +
        '<div class="col-12"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-list-columns"></i></span><h2>Statement</h2></div><div id="plTable"></div></div></div></div>' +
        '<div id="plTip" class="pp-tip" role="tooltip" hidden></div>');
      var self = this;
      function preset() {
        var v = $('#preset').val();
        if (v === 'month') { $('#from').val(monthStart(today)); $('#to').val(today); }
        if (v === 'last') { var d = PP.addDays(monthStart(today), -1); $('#from').val(monthStart(d)); $('#to').val(monthEnd(d)); }
        if (v === '30') { $('#from').val(PP.addDays(today, -29)); $('#to').val(today); }
        if (v === 'fy') { $('#from').val(fyStart(today)); $('#to').val(today); }
      }
      $('#preset').on('change', function () { preset(); self.render(); });
      $('#from, #to').on('change', function () { $('#preset').val('custom'); self.render(); });
      $('#withStock').on('change', function () { self.render(); });
      $('#printBtn').on('click', function () { window.print(); });
      $('#csvBtn').on('click', function () {
        PP.downloadCsv('profit-loss-' + $('#from').val() + '-to-' + $('#to').val() + '.csv', ['Section', 'Type', 'Head', 'Amount'], self.csv);
      });
      // tooltip for chart segments
      $p.on('mouseenter focus', '[data-tip]', function (e) {
        var r = this.getBoundingClientRect();
        $('#plTip').html($(this).attr('data-tip')).prop('hidden', false).css({ left: Math.min(window.innerWidth - 240, r.left + r.width / 2 - 100) + 'px', top: (r.top - 8 + window.scrollY) + 'px' });
      });
      $p.on('mouseleave blur', '[data-tip]', function () { $('#plTip').prop('hidden', true); });
      preset();
      this.render();
    },

    render: function () {
      var from = $('#from').val(), to = $('#to').val(), withStock = $('#withStock').is(':checked');
      var rows = L.all().filter(function (e) { return e.plAmount && (!from || e.date >= from) && (!to || e.date <= to); });
      var income = {}, expense = {};
      rows.forEach(function (e) {
        if (e.type === 'WB_INCOME' || e.type === 'INCOME' || e.type === 'SALES') income[e.account] = (income[e.account] || 0) + e.plAmount;
        else if (e.type === 'PURCHASE' || e.type === 'EXPENSE' || e.type === 'WAGES') expense[e.account] = (expense[e.account] || 0) + e.plAmount;
      });
      var stockOpen = withStock ? stockValueBefore(from || '0000-01-01') : 0;
      var stockClose = withStock ? stockValueBefore(PP.addDays(to || PP.today(), 1)) : 0;
      var stockChange = PP.round2(stockClose - stockOpen); // increase reduces cost
      var incList = Object.keys(income).map(function (k) { return { head: k, amt: PP.round2(income[k]) }; }).sort(function (a, b) { return b.amt - a.amt; });
      var types = EXPENSE_TYPES.map(function (t) { return { t: t, heads: [], amt: 0 }; });
      Object.keys(expense).forEach(function (k) {
        var ty = expenseType(k), g = types.filter(function (x) { return x.t === ty; })[0];
        g.heads.push({ head: k, amt: PP.round2(expense[k]) }); g.amt += expense[k];
      });
      types.forEach(function (g) { g.amt = PP.round2(g.amt); g.heads.sort(function (a, b) { return b.amt - a.amt; }); });
      var incTotal = PP.round2(incList.reduce(function (s, i) { return s + i.amt; }, 0));
      var expGross = PP.round2(types.reduce(function (s, g) { return s + g.amt; }, 0));
      var expTotal = PP.round2(expGross - stockChange);
      var net = PP.round2(incTotal - expTotal);

      $('#printHead').html(printHeader('Profit & Loss', periodText(from, to)));
      $('#plSummary').html('<div class="pp-kv-strip"><div><div class="k">Income</div><div class="v pp-in">' + PP.fmt.money(incTotal) + '</div></div>' +
        '<div><div class="k">Expenses</div><div class="v pp-out">' + PP.fmt.money(expTotal) + '</div>' + (withStock && stockChange ? '<div class="small text-muted">after stock ' + (stockChange > 0 ? 'increase' : 'decrease') + ' ' + PP.fmt.money(Math.abs(stockChange)) + '</div>' : '') + '</div>' +
        '<div><div class="k">' + (net >= 0 ? 'Net profit' : 'Net loss') + '</div><div class="v ' + (net >= 0 ? 'pp-in' : 'pp-out') + '">' + PP.fmt.money(Math.abs(net)) + '</div><div class="small text-muted">' + (incTotal && net > 0 ? PP.fmt.num(net / incTotal * 100, 1) + '% of income' : 'Income minus expenses') + '</div></div></div>');

      // ---- chart 1: two stacked bars on one scale ----
      var max = Math.max(incTotal, expGross, 1);
      function seg(amt, color, tip, cls) {
        if (amt <= 0) return '';
        return '<div class="pp-seg ' + (cls || '') + '" tabindex="0" style="width:' + (amt / max * 100) + '%;background:' + color + '" data-tip="' + PP.esc(tip) + '"></div>';
      }
      var incBar = incList.map(function (i, n) {
        return seg(i.amt, INCOME_COLOR, '<b>' + PP.esc(i.head) + '</b><br>' + PP.fmt.money(i.amt) + ' · ' + PP.fmt.num(i.amt / (incTotal || 1) * 100, 1) + '% of income', n % 2 ? 'pp-seg-alt' : '');
      }).join('');
      var expBar = types.map(function (g) {
        return seg(g.amt, g.t.color, '<b>' + PP.esc(g.t.label) + '</b><br>' + PP.fmt.money(g.amt) + ' · ' + PP.fmt.num(g.amt / (expGross || 1) * 100, 1) + '% of expenses<br><span>' + g.heads.map(function (h) { return PP.esc(h.head); }).join(', ') + '</span>');
      }).join('');
      $('#plChart').html(rows.length ? '<div class="pp-pl-rows">' +
        '<div class="pp-pl-row"><div class="pp-pl-label">Income</div><div class="pp-pl-track">' + incBar + '</div><div class="pp-pl-val pp-num">' + PP.fmt.money(incTotal) + '</div></div>' +
        '<div class="pp-pl-row"><div class="pp-pl-label">Expenses</div><div class="pp-pl-track">' + expBar + '</div><div class="pp-pl-val pp-num">' + PP.fmt.money(expGross) + '</div></div></div>' +
        '<div class="pp-legend-row mt-3"><span><i style="background:' + INCOME_COLOR + '"></i>Income</span>' +
        types.filter(function (g) { return g.amt > 0; }).map(function (g) { return '<span><i style="background:' + g.t.color + '"></i>' + PP.esc(g.t.label) + '</span>'; }).join('') + '</div>' +
        '<p class="small text-muted mt-3 mb-0">' + (net >= 0 ? 'Income is higher than expenses by ' : 'Expenses are higher than income by ') + '<b>' + PP.fmt.money(Math.abs(net)) + '</b>' +
        (withStock && stockChange ? ' after adjusting ' + PP.fmt.money(Math.abs(stockChange)) + ' for raw material ' + (stockChange > 0 ? 'still in stock' : 'used from stock') : '') + '. Hover or tap a segment for details.</p>'
        : PP.emptyHtml({ icon: 'bar-chart', title: 'No income or expenses', text: 'Nothing was recorded in this period.' }));

      // ---- chart 2: expense types ranked, each in its own colour ----
      var ranked = types.filter(function (g) { return g.amt > 0; }).sort(function (a, b) { return b.amt - a.amt; });
      var tmax = ranked.length ? ranked[0].amt : 1;
      $('#plTypes').html(ranked.length ? ranked.map(function (g) {
        return '<div class="pp-type-row" tabindex="0" data-tip="<b>' + PP.esc(g.t.label) + '</b><br>' + PP.esc(PP.fmt.money(g.amt)) + '"><div class="d-flex justify-content-between small mb-1"><span><i class="pp-swatch" style="background:' + g.t.color + '"></i>' + PP.esc(g.t.label) + '</span>' +
          '<span class="pp-num fw-semibold">' + PP.fmt.money(g.amt) + ' <span class="text-muted fw-normal">' + PP.fmt.num(g.amt / expGross * 100, 1) + '%</span></span></div>' +
          '<div class="pp-type-track"><div style="width:' + (g.amt / tmax * 100) + '%;background:' + g.t.color + '"></div></div></div>';
      }).join('') : PP.emptyHtml({ icon: 'pie-chart', title: 'No expenses' }));

      // ---- statement table ----
      var csv = [], body = '';
      body += '<tr class="row-total"><td colspan="2" class="td-primary">Income</td><td class="text-end pp-num pp-in" data-label="Total">' + PP.fmt.money(incTotal) + '</td></tr>';
      incList.forEach(function (i) {
        body += '<tr><td data-label="Type"><i class="pp-swatch" style="background:' + INCOME_COLOR + '"></i>Income</td><td class="td-primary">' + PP.esc(i.head) + '</td><td class="text-end pp-num" data-label="Amount">' + PP.fmt.money(i.amt) + '</td></tr>';
        csv.push(['Income', 'Income', i.head, i.amt]);
      });
      body += '<tr class="row-total"><td colspan="2" class="td-primary">Expenses</td><td class="text-end pp-num pp-out" data-label="Total">' + PP.fmt.money(expTotal) + '</td></tr>';
      types.forEach(function (g) {
        g.heads.forEach(function (h) {
          body += '<tr><td data-label="Type"><i class="pp-swatch" style="background:' + g.t.color + '"></i>' + PP.esc(g.t.label) + '</td><td class="td-primary">' + PP.esc(h.head) + '</td><td class="text-end pp-num" data-label="Amount">' + PP.fmt.money(h.amt) + '</td></tr>';
          csv.push(['Expense', g.t.label, h.head, h.amt]);
        });
      });
      if (withStock && stockChange) {
        body += '<tr><td data-label="Type"><i class="pp-swatch" style="background:#8a918e"></i>Stock adjustment</td><td class="td-primary">Less: ' + (stockChange > 0 ? 'increase' : 'decrease') + ' in raw-material stock<div class="small text-muted">Opening ' + PP.fmt.money(stockOpen) + ' → closing ' + PP.fmt.money(stockClose) + '</div></td><td class="text-end pp-num" data-label="Amount">' + (stockChange > 0 ? '− ' : '+ ') + PP.fmt.money(Math.abs(stockChange)) + '</td></tr>';
        csv.push(['Expense', 'Stock adjustment', 'Change in raw-material stock', -stockChange]);
      }
      csv.push(['Result', '', net >= 0 ? 'Net profit' : 'Net loss', net]);
      this.csv = csv;
      $('#plTable').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Type</th><th>Head</th><th class="text-end">Amount</th></tr></thead><tbody>' + body + '</tbody>' +
        '<tfoot><tr><td colspan="2" class="td-primary">' + (net >= 0 ? 'Net profit' : 'Net loss') + '</td><td class="text-end pp-num ' + (net >= 0 ? 'pp-in' : 'pp-out') + '" data-label="Result">' + PP.fmt.money(Math.abs(net)) + '</td></tr></tfoot></table></div>' +
        '<div class="pp-table-count">Weighbridge income and other income exclude GST. Purchases are at net rate (after union and tea deductions, excluding GST). Advances to labour are not expenses.</div>');
    }
  };

  /* ===================================================================
     GST SUMMARY
     =================================================================== */
  PP.pages.gst = {
    init: function () {
      var $p = $('#pp-page'), today = PP.today();
      var can = PP.Auth.can('accounts.manage');
      var own = PP.Gst.ownCompany();
      $p.html(PP.pageHeader({ title: 'GST Summary', crumbs: [{ label: 'Accounts' }, { label: 'GST Summary' }],
        subtitle: 'Output GST on weighbridge charges and income, input GST on purchases and expenses. CGST + SGST within ' + (PP.Gst.ownState() === '32' ? 'Kerala' : 'the state') + ', IGST for other states.',
        actions: '<button class="btn btn-light" id="csvBtn" type="button"><i class="bi bi-download"></i> CSV</button><button class="btn btn-primary" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' }));
      $p.append('<div class="card pp-card mb-3 no-print"><div class="card-body"><div class="row g-3 align-items-end">' +
        '<div class="col-md-4"><div class="small text-muted">Our GSTIN</div><div class="fw-semibold pp-num">' + (own.gstin ? PP.esc(own.gstin) : '<span class="text-danger">Not set</span>') + '</div>' +
        '<div class="small"><a href="' + PP.url('masters/companies.html?id=' + own.id) + '">Change in Company Master</a></div></div>' +
        '<div class="col-md-4"><label class="form-label" for="wbRate">GST on weighbridge charges</label><select class="form-select" id="wbRate"' + (can ? '' : ' disabled') + '>' +
        PP.gstRateOptions(DB.setting('wbGstRate', 18), ' · charge includes GST').map(function (o) { return '<option value="' + o.value + '"' + (Number(DB.setting('wbGstRate', 18)) === Number(o.value) ? ' selected' : '') + '>' + PP.esc(o.label) + '</option>'; }).join('') + '</select>' +
        '<div class="form-text"><a href="' + PP.url('masters/gst-rates.html') + '">Manage GST rates</a></div></div>' +
        '<div class="col-md-4 small text-muted">The weighbridge rate applies to new and edited slips. Purchase GST defaults come from each category in Category &amp; Subcategory.</div>' +
        '</div></div></div>');
      $p.append('<div class="card pp-card mb-3 no-print"><div class="card-body py-2"><div class="pp-toolbar">' +
        '<div class="pp-grow"><label class="form-label" for="month">Month</label><input class="form-control" type="month" id="month" value="' + today.slice(0, 7) + '"></div>' +
        '<div><label class="form-label" for="from">From</label><input class="form-control" type="date" id="from"></div><div><label class="form-label" for="to">To</label><input class="form-control" type="date" id="to"></div>' +
        '<div><label class="form-label" for="dir">Show</label><select class="form-select" id="dir"><option value="">Output and input</option><option value="output">Output GST only</option><option value="input">Input GST only</option></select></div>' +
        '</div></div></div><div id="printHead"></div><div id="gstSummary" class="mb-3"></div><div class="card pp-card"><div id="tbl"></div></div>');
      var self = this;
      function fromMonth() { var m = $('#month').val(); if (!m) return; $('#from').val(m + '-01'); $('#to').val(monthEnd(m + '-01')); }
      $('#month').on('change', function () { fromMonth(); self.render(); });
      $('#from, #to').on('change', function () { $('#month').val(''); self.render(); });
      $('#dir').on('change', function () { self.render(); });
      $('#wbRate').on('change', function () {
        if (!PP.Auth.check('accounts.manage', 'change GST settings')) return;
        DB.setSetting('wbGstRate', Number($(this).val()));
        PP.toast('Weighbridge GST set to ' + $(this).val() + '%. It applies to slips saved from now on.');
      });
      $('#printBtn').on('click', function () { window.print(); });
      $('#csvBtn').on('click', function () {
        if (!self.rows.length) { PP.toast('Nothing to export.', 'warning'); return; }
        PP.downloadCsv('gst-' + $('#from').val() + '-to-' + $('#to').val() + '.csv', ['Date', 'Reference', 'Party', 'GSTIN', 'Type', 'HSN', 'Taxable', 'Rate %', 'CGST', 'SGST', 'IGST', 'Total GST'],
          self.rows.map(function (r) { return [r.e.date, r.e.ref, r.party, r.gstin, r.e.gstDir, r.e.hsn || '', r.e.taxable, r.e.gstRate, r.cgst, r.sgst, r.igst, r.e.gst]; }));
      });
      fromMonth();
      this.render();
    },
    render: function () {
      var from = $('#from').val(), to = $('#to').val(), dir = $('#dir').val();
      var rows = L.all().filter(function (e) { return e.gst && (!from || e.date >= from) && (!to || e.date <= to) && (!dir || e.gstDir === dir); }).sort(L.byTime).map(function (e) {
        var inter = PP.Gst.isInterState(e.partyId);
        var half = PP.round2(e.gst / 2);
        var p = DB.get('parties', e.partyId) || {};
        return { e: e, party: p.name || '', gstin: p.gstin || '', igst: inter ? e.gst : 0, cgst: inter ? 0 : half, sgst: inter ? 0 : PP.round2(e.gst - half) };
      });
      this.rows = rows;
      var t = { output: { taxable: 0, cgst: 0, sgst: 0, igst: 0, gst: 0 }, input: { taxable: 0, cgst: 0, sgst: 0, igst: 0, gst: 0 } };
      rows.forEach(function (r) { var x = t[r.e.gstDir]; x.taxable += r.e.taxable; x.cgst += r.cgst; x.sgst += r.sgst; x.igst += r.igst; x.gst += r.e.gst; });
      var net = PP.round2(t.output.gst - t.input.gst);
      function block(label, x, cls) {
        return '<div><div class="k">' + label + '</div><div class="v ' + cls + '">' + PP.fmt.money(x.gst) + '</div><div class="small text-muted">CGST ' + PP.fmt.money(x.cgst) + ' · SGST ' + PP.fmt.money(x.sgst) + ' · IGST ' + PP.fmt.money(x.igst) + '<br>on taxable ' + PP.fmt.money(x.taxable) + '</div></div>';
      }
      $('#gstSummary').html('<div class="pp-kv-strip">' + block('Output GST (collected)', t.output, 'pp-in') + block('Input GST (paid)', t.input, 'pp-out') +
        '<div><div class="k">' + (net >= 0 ? 'Net GST payable' : 'Input credit carried forward') + '</div><div class="v">' + PP.fmt.money(Math.abs(net)) + '</div><div class="small text-muted">Output − input for the period</div></div></div>');
      $('#printHead').html(printHeader('GST Summary', periodText(from, to)));
      if (!rows.length) { $('#tbl').html(PP.emptyHtml({ icon: 'receipt', title: 'No GST entries', text: 'No taxable transactions in this period.' })); return; }
      $('#tbl').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Date</th><th>Reference</th><th>Party</th><th>Type</th><th>HSN</th><th class="text-end">Taxable</th><th class="text-end">Rate</th><th class="text-end">CGST</th><th class="text-end">SGST</th><th class="text-end">IGST</th></tr></thead><tbody>' +
        rows.map(function (r) {
          var l = L.sourceLink(r.e);
          return '<tr><td data-label="Date" class="text-nowrap">' + PP.fmt.date(r.e.date) + '</td><td class="td-primary">' + (l ? '<a class="pp-num" href="' + PP.url(l) + '">' + PP.esc(r.e.ref) + '</a>' : PP.esc(r.e.ref)) + '<div class="small text-muted">' + PP.esc(r.e.account) + '</div></td>' +
            '<td data-label="Party">' + (PP.esc(r.party) || '—') + (r.gstin ? '<div class="small text-muted pp-num">' + PP.esc(r.gstin) + '</div>' : '') + '</td>' +
            '<td data-label="Type"><span class="pp-type-badge ' + (r.e.gstDir === 'output' ? 'text-bg-success' : 'text-bg-warning') + '">' + (r.e.gstDir === 'output' ? 'Output' : 'Input') + '</span></td>' +
            '<td data-label="HSN" class="pp-num small">' + (PP.esc(r.e.hsn) || '<span class="text-muted">—</span>') + '</td>' +
            '<td data-label="Taxable" class="text-end pp-num">' + PP.fmt.money(r.e.taxable) + '</td><td data-label="Rate" class="text-end pp-num">' + r.e.gstRate + '%</td>' +
            '<td data-label="CGST" class="text-end pp-num">' + PP.fmt.amt(r.cgst) + '</td><td data-label="SGST" class="text-end pp-num">' + PP.fmt.amt(r.sgst) + '</td><td data-label="IGST" class="text-end pp-num">' + PP.fmt.amt(r.igst) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<div class="pp-table-count">Prototype summary to help reconcile — file returns from your accounting / GST software. Rates shown are the defaults set in PlywoodPro; confirm them with your tax consultant.</div>');
    }
  };

  /* ===================================================================
     CURRENT POSITION: customers who owe us | suppliers we owe,
     then every raw material (and stock we made) with value,
     then the net balance — same figure as the dashboard.
     =================================================================== */
  PP.pages.currentPosition = {
    init: function () {
      var $p = $('#pp-page'), S = PP.Stock, L = PP.Ledger;
      $p.html(PP.pageHeader({ title: 'Current Position', crumbs: [{ label: 'Reports' }, { label: 'Current Position' }],
        subtitle: 'Where ' + PP.esc(PP.Company.current().name) + ' stands right now: who owes us, whom we owe, the stock we hold and the net balance.',
        actions: '<button class="btn btn-light" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' }));
      $p.append('<div class="card pp-card mb-3 no-print"><div class="card-body py-2 d-flex flex-wrap gap-3 align-items-center">' +
        '<div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" id="showZero"><label class="form-check-label small" for="showZero">Show parties and items with zero balance</label></div>' +
        '<div class="pp-search ms-auto" style="min-width:220px"><i class="bi bi-search"></i><input class="form-control form-control-sm" id="q" type="search" placeholder="Search party or item"></div></div></div>' +
        printHeader('Current Position', 'As on ' + PP.fmt.date(PP.today())) + '<div id="cpBody"></div>');

      function partySide(rows, total, title, icon, cls, empty) {
        return '<div class="col-lg-6"><div class="card pp-card h-100"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-' + icon + '"></i></span><h2>' + title + '</h2>' +
          '<span class="ms-auto fw-bold pp-num ' + cls + '">' + PP.fmt.money(total) + '</span></div>' +
          (rows.length ? '<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Party</th><th>Category</th><th class="text-end">Amount</th></tr></thead><tbody>' +
            rows.map(function (r) {
              return '<tr><td class="td-primary"><a href="' + PP.url('accounts/party-statements.html?id=' + r.p.id) + '">' + PP.esc(r.p.name) + '</a></td>' +
                '<td data-label="Category"><span class="small text-muted">' + PP.esc(r.cat || '—') + '</span></td>' +
                '<td class="text-end pp-num fw-semibold" data-label="Amount">' + PP.fmt.money(Math.abs(r.b)) + '</td></tr>';
            }).join('') + '</tbody><tfoot><tr><td colspan="2" class="td-primary">Total · ' + rows.length + ' part' + (rows.length === 1 ? 'y' : 'ies') + '</td><td class="text-end pp-num ' + cls + '" data-label="Total">' + PP.fmt.money(total) + '</td></tr></tfoot></table></div>'
            : '<div class="card-body small text-muted">' + empty + '</div>') + '</div></div>';
      }
      function stockTable(title, icon, items, note) {
        var html = '', grand = 0, byCat = {};
        items.forEach(function (i) { (byCat[i.categoryId] = byCat[i.categoryId] || []).push(i); });
        S.stockCategories().forEach(function (c) {
          var list = byCat[c.id];
          if (!list) return;
          var catVal = 0;
          html += '<tr class="pp-subhead"><td colspan="4" class="td-primary fw-semibold">' + PP.esc(c.name) + '</td></tr>';
          list.forEach(function (i) {
            catVal += i.value;
            html += '<tr><td class="td-primary">' + PP.esc(i.label.replace(/^[^·]+· /, '')) + '</td><td class="text-end pp-num" data-label="Quantity">' + S.fmtQty(i.qty, i.categoryId) + '</td>' +
              '<td class="text-end pp-num" data-label="Avg rate">' + (i.qty ? '₹' + PP.fmt.num(i.value / i.qty, 2) + '/' + S.unitShort(i.categoryId) : '—') + '</td><td class="text-end pp-num fw-semibold" data-label="Value">' + PP.fmt.money(i.value) + '</td></tr>';
          });
          html += '<tr class="pp-subtotal"><td class="td-primary">' + PP.esc(c.name) + ' total</td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="text-end pp-num fw-semibold" data-label="' + PP.esc(c.name) + ' total">' + PP.fmt.money(catVal) + '</td></tr>';
          grand += catVal;
        });
        return { total: grand, html: '<div class="card pp-card mb-3"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-' + icon + '"></i></span><h2>' + title + '</h2><span class="ms-auto fw-bold pp-num">' + PP.fmt.money(grand) + '</span></div>' +
          (html ? '<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Item</th><th class="text-end">Quantity</th><th class="text-end">Avg rate</th><th class="text-end">Value</th></tr></thead><tbody>' + html +
            '</tbody></table></div>' : '<div class="card-body small text-muted">Nothing in stock.</div>') +
          '<div class="pp-table-count">' + note + '</div></div>' };
      }
      function render() {
        var zero = $('#showZero').is(':checked'), q = $('#q').val().trim();
        var recv = [], pay = [];
        DB.all('parties').forEach(function (p) {
          if (!PP.matches(q, [p.name])) return;
          var b = PP.round2(L.partyBalance(p.id));
          if (b > 0.004) recv.push({ p: p, b: b, cat: nameOf('customerCategories', p.customerCategoryId) || p.type });
          else if (b < -0.004) pay.push({ p: p, b: b, cat: nameOf('supplierCategories', p.supplierCategoryId) || p.type });
          else if (zero) {
            if (p.type !== 'Supplier') recv.push({ p: p, b: 0, cat: nameOf('customerCategories', p.customerCategoryId) || p.type });
            if (p.type !== 'Customer') pay.push({ p: p, b: 0, cat: nameOf('supplierCategories', p.supplierCategoryId) || p.type });
          }
        });
        recv.sort(function (a, b) { return b.b - a.b; });
        pay.sort(function (a, b) { return a.b - b.b; });
        var np = L.netPosition();
        var made = ['VENEER', 'CORE', 'PLYWOOD'];
        var items = S.items().map(function (i) { return $.extend({}, i, { qty: PP.round2(S.balance(i.key)), value: PP.round2(S.value(i.key)) }); })
          .filter(function (i) { return (zero || Math.abs(i.qty) > 0.004) && PP.matches(q, [i.label]); });
        function codeOf(i) { return (DB.get('categories', i.categoryId) || {}).code; }
        var raw = stockTable('Raw materials', 'box-seam', items.filter(function (i) { return made.indexOf(codeOf(i)) === -1; }), 'Valued at average purchase / production cost, excluding GST.');
        var rawAll = PP.round2(S.items().filter(function (i) { return made.indexOf(codeOf(i)) === -1; }).reduce(function (t, i) { return t + S.value(i.key); }, 0));
        var own = stockTable('Made in the factory (veneer, short core, plywood)', 'layers', items.filter(function (i) { return made.indexOf(codeOf(i)) !== -1; }), 'Valued at production cost.');
        function line(label, v, sign, cls, href) {
          return '<tr><td class="td-primary">' + (href ? '<a href="' + PP.url(href) + '">' + label + '</a>' : label) + '</td><td class="text-end pp-num ' + (cls || '') + '" data-label="Amount">' + sign + ' ' + PP.fmt.money(Math.abs(v)) + '</td></tr>';
        }
        var gstLine = np.gstNet >= 0 ? line('GST payable (output − input)', np.gstNet, '−', 'pp-amount-cr', 'accounts/gst.html') : line('GST input credit', -np.gstNet, '+', '', 'accounts/gst.html');
        $('#cpBody').html('<div class="row g-3 mb-3">' +
          partySide(recv, np.receivable, 'Customers — they owe us', 'arrow-down-left-circle', 'pp-amount-dr', 'Nobody owes us anything.') +
          partySide(pay, np.payable, 'Suppliers — we owe them', 'arrow-up-right-circle', 'pp-amount-cr', 'We owe nobody.') + '</div>' +
          (q ? '<div class="small text-muted mb-2">Lists are filtered by “' + PP.esc(q) + '”; totals below are for everything.</div>' : '') +
          raw.html + own.html +
          '<div class="card pp-card pp-net-card"><div class="card-header border-0"><span class="pp-section-icon" style="background:rgba(255,255,255,.14);color:#fff"><i class="bi bi-wallet2"></i></span><h2 class="text-white">Net balance</h2>' +
          '<span class="ms-auto fs-4 fw-bold pp-num text-white">' + (np.net < 0 ? '−' : '') + PP.fmt.money(Math.abs(np.net)) + '</span></div>' +
          '<div class="bg-white"><div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><tbody>' +
          line('Receivable from customers', np.receivable, '+', 'pp-amount-dr', 'accounts/outstanding.html?tab=receivable') +
          line('Cash in hand', np.cash, '+', '', 'accounts/banks.html') + line('Bank balances', np.bank, '+', '', 'accounts/banks.html') +
          line('Raw materials stock', rawAll, '+', '', 'inventory/stock.html') + line('Veneer, short core and plywood stock', np.stock - rawAll, '+', '', 'inventory/stock.html') +
          (np.labourAdvance ? line('Advances given to labour', np.labourAdvance, '+', '', 'accounts/outstanding.html?tab=labour') : '') +
          line('Payable to suppliers', np.payable, '−', 'pp-amount-cr', 'accounts/outstanding.html?tab=payable') +
          (np.wagesDue ? line('Wages due to labour', np.wagesDue, '−', 'pp-amount-cr', 'accounts/outstanding.html?tab=labour') : '') + gstLine +
          '</tbody><tfoot><tr><td class="td-primary fw-bold">Net balance</td><td class="text-end pp-num fw-bold fs-6" data-label="Net balance">' + (np.net < 0 ? '−' : '') + PP.fmt.money(Math.abs(np.net)) + '</td></tr></tfoot></table></div>' +
          '<div class="pp-table-count">What the business is worth from the figures recorded here: money and stock it holds plus what it is owed, minus what it owes. Machinery, buildings and loans are not recorded.</div></div></div>');
      }
      $('#showZero, #q').on('input change', render);
      $('#printBtn').on('click', function () { window.print(); });
      render();
    }
  };
})(window.PP, jQuery);
