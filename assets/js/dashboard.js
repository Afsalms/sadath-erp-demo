/* ==========================================================================
   PlywoodPro – dashboard.js
   Dashboard (all figures computed from stored data) + Reset demo data page.
   ========================================================================== */
(function (PP, $) {
  'use strict';
  var DB = PP.DB;

  function stat(icon, cls, label, value, sub, href) {
    var inner = '<div class="pp-stat"><span class="pp-stat-icon ' + cls + '"><i class="bi bi-' + icon + '"></i></span><div class="min-w-0">' +
      '<div class="pp-stat-label">' + label + '</div><div class="pp-stat-value">' + value + '</div>' + (sub ? '<div class="pp-stat-sub">' + sub + '</div>' : '') + '</div></div>';
    return '<div class="col-sm-6 col-xl-4"><' + (href ? 'a href="' + PP.url(href) + '" class="card pp-card d-block text-reset h-100"' : 'div class="card pp-card h-100"') + '>' + inner + '</' + (href ? 'a' : 'div') + '></div>';
  }

  PP.pages.dashboard = {
    init: function () {
      var today = PP.today();
      var canAcc = PP.Auth.can('accounts.view');
      var wbOn = PP.Company.has('weighbridge');
      var canSlips = wbOn && PP.Auth.can('slips.view');
      var user = PP.Auth.user();
      var slips = DB.where('slips', function (s) { return s.status !== 'Void'; });
      var todays = slips.filter(function (s) { return s.date === today; });
      var todayNet = todays.reduce(function (a, s) { return a + s.net; }, 0);
      var todayCharge = todays.reduce(function (a, s) { return a + Number(s.charge || 0); }, 0);
      var hour = new Date().getHours();
      var greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

      var $p = $('#pp-page');
      $p.html(PP.pageHeader({
        title: 'Dashboard', crumbs: [{ label: 'Dashboard' }],
        subtitle: greet + ', ' + PP.esc(user.name.split(' ')[0]) + '. Here is <b>' + PP.esc(PP.Company.current().name || '') + '</b> on ' + PP.fmt.date(today) + '.' +
          (PP.Company.list().length > 1 ? ' <span class="text-muted">Switch company at the top to see another company\'s books.</span>' : ''),
        actions: (wbOn && PP.Auth.can('slips.create') ? '<a class="btn btn-primary" href="' + PP.url('weighbridge/slip-form.html') + '"><i class="bi bi-plus-lg"></i> New weighing slip</a>' : '') +
          (canAcc && PP.Auth.can('accounts.manage') ? '<a class="btn btn-light" href="' + PP.url('accounts/payments.html?action=new') + '"><i class="bi bi-box-arrow-up-right"></i> Payment</a><a class="btn btn-light" href="' + PP.url('accounts/receipts.html?action=new') + '"><i class="bi bi-box-arrow-in-down-left"></i> Receipt</a>' : '')
      }));

      /* ---- 1. money position: payables, receivables, bank, net balance ---- */
      if (canAcc) {
        var np = PP.Ledger.netPosition();
        var tot = { receivable: np.receivable, payable: np.payable }, bankTotal = np.bank, cash = np.cash, lab = { advance: np.labourAdvance, due: np.wagesDue };
        var stockVal = np.stock, gstNet = np.gstNet, net = np.net;
        var top = stat('arrow-up-right-circle', 'warn', 'Total Party Payables', PP.fmt.money(tot.payable), 'Owed to suppliers', 'accounts/outstanding.html?tab=payable') +
          stat('arrow-down-left-circle', 'info', 'Total Party Receivables', PP.fmt.money(tot.receivable), 'Due from customers', 'accounts/outstanding.html?tab=receivable') +
          stat('bank', 'grey', 'Total Bank Balance', PP.fmt.money(bankTotal), 'Cash in hand ' + PP.fmt.money(cash), 'accounts/banks.html');
        top = top.replace(/col-sm-6 col-xl-4/g, 'col-sm-6 col-xl-3');
        top += '<div class="col-sm-6 col-xl-3"><div class="card pp-card pp-net-card h-100"><div class="pp-stat"><span class="pp-stat-icon" style="background:rgba(255,255,255,.14);color:#fff"><i class="bi bi-wallet2"></i></span><div class="min-w-0">' +
          '<div class="pp-stat-label">Net balance (company position)</div><div class="pp-stat-value">' + (net < 0 ? '−' : '') + PP.fmt.money(Math.abs(net)) + '</div>' +
          '<button class="btn btn-sm p-0 text-white text-decoration-underline small border-0" type="button" data-bs-toggle="collapse" data-bs-target="#netBreak" aria-expanded="false" aria-controls="netBreak">How is this calculated?</button>' +
          ' <a class="small text-white ms-2" href="' + PP.url('accounts/current-position.html') + '">Full report</a></div></div></div></div>';
        function br(label, v, sign) { return '<div><span>' + label + '</span><b>' + sign + ' ' + PP.fmt.money(Math.abs(v)) + '</b></div>'; }
        $p.append('<div class="row g-3 mb-2">' + top + '</div>' +
          '<div class="collapse mb-3" id="netBreak"><div class="card pp-card pp-net-card"><div class="card-body"><div class="pp-net-break">' +
          br('Cash in hand', cash, '+') + br('Bank balances', bankTotal, '+') + br('Receivable from parties', tot.receivable, '+') + br('Advances to labour', lab.advance, '+') +
          br('Stock value (raw, veneer, plywood)', stockVal, '+') + br('Payable to parties', tot.payable, '−') + br('Wages due to labour', lab.due, '−') +
          (gstNet >= 0 ? br('GST payable (output − input)', gstNet, '−') : br('GST input credit', -gstNet, '+')) +
          '<div><span>Net balance</span><b class="fs-6">' + (net < 0 ? '−' : '') + PP.fmt.money(Math.abs(net)) + '</b></div></div>' +
          '<div class="small mt-2" style="color:#cfe3d7">What the business is worth from the figures recorded in PlywoodPro: money and stock it holds plus what it is owed, minus what it owes. Machinery, buildings and loans are not recorded here.</div></div></div></div>');
      }

      /* ---- 2. raw material stock with values ---- */
      if (PP.Auth.can('stock.view')) {
        var stockCats = PP.Stock.stockCategories();
        var totalVal = 0;
        var cells = stockCats.map(function (c) {
          var bal = PP.Stock.categoryBalance(c.id), val = PP.Stock.categoryValue(c.id), sheet = PP.Stock.isSheet(c.id);
          totalVal += val;
          var inToday = DB.where('stock', function (m) { return m.categoryId === c.id && m.date === today; }).reduce(function (a, m) { return a + m.qtyIn - m.qtyOut; }, 0);
          return '<div><div class="k">' + PP.esc(c.name) + '</div><div class="v">' + PP.fmt.money(val) + '</div><div class="small text-muted">' + PP.Stock.fmtQty(bal, c.id) +
            ' · avg ' + (bal ? PP.fmt.money(val / bal) : '—') + '/' + PP.Stock.unitShort(c.id) + ' · today ' + (inToday >= 0 ? '+' : '−') + PP.Stock.fmtQty(Math.abs(inToday), c.id) + '</div></div>';
        }).join('');
        $p.append('<div class="card pp-card mb-3"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-box-seam"></i></span><h2>Stock <span class="fw-normal text-muted">·</span> ' + PP.fmt.money(totalVal) + '</h2>' +
          '<span class="ms-auto small text-muted d-none d-md-inline">Raw materials in kg, veneer in sq ft, plywood in sheets · at average cost (excl. GST)</span><a class="small ms-2" href="' + PP.url('inventory/stock.html') + '">Stock summary</a></div>' +
          '<div class="card-body"><div class="pp-kv-strip">' + cells + '</div></div></div>');
      }

      /* ---- 3. today at the weighbridge ---- */
      var cards = '';
      if (canSlips || (wbOn && PP.Auth.can('slips.create'))) {
        cards += stat('journal-text', '', "Today's Weighing Slips", todays.length, slips.length + ' active slips in total', canSlips ? 'weighbridge/slips.html?from=' + today + '&to=' + today : null);
        cards += stat('speedometer2', 'info', "Today's Total Net Weight", PP.fmt.kg(todayNet), PP.fmt.num(todayNet / 1000, 2) + ' tonnes');
        cards += stat('cash-coin', '', "Today's Weighbridge Income", PP.fmt.money(todayCharge), todays.filter(function (s) { return s.chargeMode === 'Party'; }).length + ' charged to party account · incl. GST');
      }
      if (cards) $p.append('<div class="row g-3 mb-3">' + cards + '</div>');

      /* ---- 4. log yard: estimated stock and the last check's ₹ difference ---- */
      if (PP.Company.has('veneer') && PP.Auth.can('production.view') && PP.Yard) {
        var Y = PP.Yard, woods = DB.where('subcategories', function (x) { return x.categoryId === 'cat_wood' && x.status !== 'Inactive' && Y.bomsFor(PP.Stock.key('cat_wood', x.id)).length; });
        if (woods.length) {
          var pend = Y.all().filter(function (c) { return c.status !== 'Closed'; }).length;
          var cells2 = woods.map(function (w) {
            var k = PP.Stock.key('cat_wood', w.id), last = Y.lastClosed(k), v = last ? Number(last.varianceValue) : 0;
            return '<div><div class="k">' + PP.esc(w.name) + ' logs (estimate)</div><div class="v">' + Y.tons(PP.Stock.balance(k)) + '</div>' +
              '<div class="small ' + (!last ? 'text-muted' : v > 0.5 ? 'text-danger' : 'text-success') + '">' + (last ? 'Last check ' + PP.fmt.date(last.date) + ': ' + (Math.abs(Number(last.varianceKg)) < 0.5 ? 'matched' : PP.fmt.money(Math.abs(v)) + (v > 0 ? ' short' : ' extra')) : 'Not checked yet') + '</div></div>';
          }).join('');
          $p.append('<div class="card pp-card mb-3"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-rulers"></i></span><h2>Log yard</h2>' +
            (pend ? '<span class="badge text-bg-warning pp-badge ms-2">' + pend + ' check' + (pend === 1 ? '' : 's') + ' waiting for owner</span>' : '') +
            '<a class="ms-auto small" href="' + PP.url('production/yard.html') + '">Yard stock check</a></div><div class="card-body"><div class="pp-kv-strip">' + cells2 + '</div></div></div>');
        }
      }

      // charts + lists
      var html = '<div class="row g-3">';
      if (canSlips) {
        html += '<div class="col-xl-5"><div class="card pp-card h-100"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-bar-chart"></i></span><h2>Net weight, last 7 days</h2><span class="small text-muted ms-auto">tonnes</span></div><div class="card-body" id="chart7"></div></div></div>';
        html += '<div class="col-xl-7"><div class="card pp-card h-100"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-journal-text"></i></span><h2>Recent weighing slips</h2><a class="ms-auto small" href="' + PP.url('weighbridge/slips.html') + '">View register</a></div><div id="recentSlips"></div></div></div>';
      }
      if (canAcc) {
        html += '<div class="col-lg-6 col-xl-4"><div class="card pp-card h-100"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-box-arrow-up-right"></i></span><h2>Recent payments</h2><a class="ms-auto small" href="' + PP.url('accounts/payments.html') + '">All</a></div><div id="recentPay"></div></div></div>';
        html += '<div class="col-lg-6 col-xl-4"><div class="card pp-card h-100"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-box-arrow-in-down-left"></i></span><h2>Recent receipts</h2><a class="ms-auto small" href="' + PP.url('accounts/receipts.html') + '">All</a></div><div id="recentRct"></div></div></div>';
        html += '<div class="col-xl-4"><div class="card pp-card h-100"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-arrow-down-up"></i></span><h2>Today\'s income &amp; expenses</h2><span class="ms-auto small text-muted">excl. GST</span></div><div class="card-body" id="todayIE"></div></div></div>';
      }
      html += '</div>';
      $p.append(html);

      if (canSlips) {
        var days = [];
        for (var i = 6; i >= 0; i--) days.push(PP.addDays(today, -i));
        var vals = days.map(function (d) { return slips.filter(function (s) { return s.date === d; }).reduce(function (a, s) { return a + s.net; }, 0) / 1000; });
        var max = Math.max.apply(null, vals.concat([1]));
        $('#chart7').html('<div class="pp-bars" role="img" aria-label="Net weight per day for the last seven days">' + days.map(function (d, i) {
          var dt = new Date(d + 'T00:00:00');
          return '<div class="pp-bar' + (d === today ? ' is-today' : '') + '"><span class="pp-bar-val">' + PP.fmt.num(vals[i], 1) + '</span>' +
            '<div class="pp-bar-fill" style="height:' + Math.max(1, vals[i] / max * 100) + '%"></div>' +
            '<span class="pp-bar-lab">' + (d === today ? 'Today' : dt.toLocaleDateString('en-IN', { weekday: 'short' })) + '</span></div>';
        }).join('') + '</div>');

        var recent = DB.all('slips').sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); }).slice(0, 6);
        new PP.Table($('#recentSlips'), { rows: recent, pageSize: 0, empty: { icon: 'truck', title: 'No slips yet' }, rowClass: function (s) { return s.status === 'Void' ? 'row-void' : ''; }, columns: [
          { label: 'Slip No.', primary: true, render: function (s) { return '<a class="pp-num fw-semibold" href="' + PP.url('weighbridge/slip-details.html?id=' + s.id) + '">' + PP.esc(s.slipNo) + '</a>' + (s.status === 'Void' ? ' ' + PP.statusBadge('Void') : ''); } },
          { label: 'Time', render: function (s) { return PP.fmt.dateTime(s.createdAt); } },
          { label: 'Party', render: function (s) { return PP.esc((DB.get('parties', s.partyId) || {}).name); } },
          { label: 'Vehicle', render: function (s) { return '<span class="pp-num">' + PP.esc((DB.get('vehicles', s.vehicleId) || {}).number) + '</span>'; } },
          { label: 'Net Weight', cls: 'text-end pp-num', render: function (s) { return PP.fmt.kg(s.net); } }
        ] }).render();
      }
      if (canAcc) {
        ['payment', 'receipt'].forEach(function (k) {
          var rows = DB.all(k + 's').sort(function (a, b) { return (b.date + b.createdAt).localeCompare(a.date + a.createdAt); }).slice(0, 5);
          new PP.Table($(k === 'payment' ? '#recentPay' : '#recentRct'), { rows: rows, pageSize: 0, empty: { icon: 'receipt', title: 'Nothing yet' }, columns: [
            { label: 'Number', primary: true, render: function (v) { return '<a class="pp-num" href="' + PP.url('accounts/' + k + 's.html?view=' + v.id) + '">' + PP.esc(v.number) + '</a><div class="small text-muted d-none d-md-block">' + PP.fmt.date(v.date) + '</div>'; } },
            { label: 'Party', render: function (v) { return PP.esc((DB.get('parties', v.partyId) || {}).name); } },
            { label: 'Amount', cls: 'text-end pp-num fw-semibold', render: function (v) { return PP.fmt.money(v.amount); } }
          ] }).render();
        });
        var led = DB.where('ledger', function (e) { return e.date === today && ['INCOME', 'SALES', 'EXPENSE', 'WB_INCOME', 'WAGES'].indexOf(e.type) !== -1; });
        var inc = 0, exp = 0, wb = 0;
        led.forEach(function (e) { if (e.type === 'EXPENSE' || e.type === 'WAGES') exp += e.plAmount; else if (e.type === 'WB_INCOME') wb += e.plAmount; else inc += e.plAmount; });
        var net = wb + inc - exp;
        $('#todayIE').html('<dl class="pp-dl mb-3"><dt>Weighbridge income</dt><dd class="text-end pp-num">' + PP.fmt.money(wb) + '</dd>' +
          '<dt>Sales &amp; other income</dt><dd class="text-end pp-num">' + PP.fmt.money(inc) + '</dd><dt>Expenses</dt><dd class="text-end pp-num">− ' + PP.fmt.money(exp) + '</dd>' +
          '<dt class="fw-bold text-body">Net for the day</dt><dd class="text-end pp-num fw-bold ' + (net < 0 ? 'text-danger' : 'text-primary') + '">' + PP.fmt.money(net) + '</dd></dl>' +
          '<a class="btn btn-light btn-sm w-100" href="' + PP.url('accounts/day-book.html') + '"><i class="bi bi-book"></i> Open today\'s day book</a>');
      }
      if (!canSlips && !canAcc) $p.append('<div class="card pp-card">' + PP.emptyHtml({ icon: 'grid', title: 'Nothing to show', text: 'Your role has no dashboard widgets.' }) + '</div>');
    }
  };

  PP.pages.system = {
    init: function () {
      var $p = $('#pp-page');
      var counts = ['parties', 'slips', 'ledger', 'payments', 'receipts', 'incomeExpenses'].map(function (c) { return [c, DB.all(c).length]; });
      var used = 0;
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf('pp_') === 0) used += (localStorage.getItem(k) || '').length; });
      $p.html(PP.pageHeader({ title: 'Reset Demo Data', crumbs: [{ label: 'System' }, { label: 'Reset Demo Data' }] }));
      $p.append('<div class="pp-form-narrow"><div class="alert alert-warning small"><i class="bi bi-exclamation-triangle me-1"></i>This prototype keeps its data in this browser only (LocalStorage for records, IndexedDB for slip photos). It is not a production database — clearing browser data or using another device starts fresh.</div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-hdd"></i></span><h2>Stored records</h2></div><div class="card-body"><dl class="pp-dl">' +
        counts.map(function (c) { return '<dt>' + c[0].replace('incomeExpenses', 'income / expense entries').replace('ledger', 'ledger entries') + '</dt><dd>' + c[1] + '</dd>'; }).join('') +
        '<dt>LocalStorage used</dt><dd>' + PP.fmt.num(used / 1024, 1) + ' KB</dd></dl></div></div>' +
        '<div class="card pp-card"><div class="card-body"><h2 class="h6 fw-bold">Reset to the original sample data</h2><p class="small text-muted">Deletes every record and photo you have added and reloads the sample parties, slips and accounts. You will stay signed in if your account still exists.</p>' +
        '<button class="btn btn-outline-danger" id="resetBtn" type="button"><i class="bi bi-arrow-counterclockwise"></i> Reset demo data</button></div></div></div>');
      $('#resetBtn').on('click', function () {
        if (!PP.Auth.check('system.reset', 'reset demo data')) return;
        PP.confirmInline($(this), { text: 'Erase all changes and reload samples?', yes: 'Yes, reset', onConfirm: function () {
          PP.busy($('#resetBtn'), true, 'Resetting…');
          PP.resetDemoData().then(function () {
            if (!PP.Auth.user()) { PP.Auth.logout(); location.href = PP.url('login.html'); return; }
            PP.go('index.html', 'Demo data has been reset.');
          });
        } });
      });
    }
  };
})(window.PP, jQuery);
