/* ==========================================================================
   PlywoodPro – accounts.js
   Party statements, day book, income & expense entries, bank management,
   payments and receipts. All figures come from the shared ledger.
   ========================================================================== */
(function (PP, $) {
  'use strict';
  var DB = PP.DB, L = PP.Ledger;

  /* ---------------------------------------------------------------- helpers */
  function nameOf(coll, id, key) { var r = DB.get(coll, id); return r ? r[key || 'name'] : ''; }
  function ownCompany() { return DB.where('companies', function (c) { return c.isOwn && c.status === 'Active'; })[0] || {}; }
  function typeBadge(t) { var d = PP.ENTRY_TYPES[t]; return '<span class="pp-type-badge text-bg-' + d.cls + '">' + d.label + '</span>'; }
  function maskAcc(n) { n = String(n || ''); return n.length > 4 ? '•••• ' + n.slice(-4) : n; }
  function bankLabel(b) { return b ? b.bankName + ' · ' + maskAcc(b.accountNumber) : ''; }
  function accName(id) { return id === L.CASH ? 'Cash in Hand' : bankLabel(DB.get('banks', id)); }
  function refLink(e) {
    var l = L.sourceLink(e);
    return l ? '<a class="pp-num text-nowrap" href="' + PP.url(l) + '">' + PP.esc(e.ref) + '</a>' : '<span class="pp-num">' + PP.esc(e.ref) + '</span>';
  }
  function notFound(what, back) {
    return '<div class="card pp-card">' + PP.emptyHtml({ icon: 'question-circle', title: what + ' not found', text: 'It may have been deleted.', action: '<a class="btn btn-primary" href="' + back + '">Back</a>' }) + '</div>';
  }
  function printHeader(title, sub) {
    var own = ownCompany();
    return '<div class="print-only mb-3"><div class="d-flex justify-content-between align-items-end border-bottom border-2 pb-2" style="border-color:#1e4d36!important">' +
      '<div><div class="fw-bold fs-5">' + PP.esc(own.name || 'PlywoodPro') + '</div><div class="small">' + PP.esc(own.address || '') + '</div></div>' +
      '<div class="text-end"><div class="fw-bold">' + PP.esc(title) + '</div><div class="small">' + sub + '</div></div></div></div>';
  }
  function dateFilters(from, to) {
    return '<div><label class="form-label" for="from">From</label><input class="form-control" type="date" id="from" value="' + (from || '') + '"></div>' +
      '<div><label class="form-label" for="to">To</label><input class="form-control" type="date" id="to" value="' + (to || '') + '"></div>';
  }
  function periodText(from, to) {
    if (from && to) return PP.fmt.date(from) + ' to ' + PP.fmt.date(to);
    if (from) return 'From ' + PP.fmt.date(from);
    if (to) return 'Up to ' + PP.fmt.date(to);
    return 'All dates';
  }
  function bankOptions(include) { return PP.options('banks', { include: include, labelKey: 'bankName', label: bankLabel }); }

  /** Indian-system amount in words (for vouchers). */
  PP.amountInWords = function (amount) {
    var ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    var tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    function two(n) { return n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : ''); }
    function three(n) { return (n >= 100 ? ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : '') + (n % 100 ? two(n % 100) : ''); }
    var rupees = Math.floor(amount), paise = Math.round((amount - rupees) * 100);
    if (!rupees && !paise) return 'Zero Rupees Only';
    var parts = [], cr = Math.floor(rupees / 10000000), lk = Math.floor(rupees / 100000) % 100, th = Math.floor(rupees / 1000) % 100, rest = rupees % 1000;
    if (cr) parts.push(three(cr) + ' Crore');
    if (lk) parts.push(two(lk) + ' Lakh');
    if (th) parts.push(two(th) + ' Thousand');
    if (rest) parts.push(three(rest));
    return 'Rupees ' + (parts.join(' ') || 'Zero') + (paise ? ' and ' + two(paise) + ' Paise' : '') + ' Only';
  };

  /** Printable voucher used for payments, receipts, income and expenses. */
  function voucherDoc(o) {
    var own = ownCompany();
    return '<div class="slip-doc voucher-doc"><div class="slip-head"><div class="slip-brand"><span class="pp-logo"><i class="bi bi-layers-fill"></i></span><div>' +
      '<div class="slip-brand-name">' + PP.esc(own.name || 'PlywoodPro') + '</div><div class="slip-brand-sub">' + PP.esc(own.address || '') + '</div></div></div>' +
      '<div class="slip-no"><div class="lbl">' + PP.esc(o.title) + '</div><div class="val">' + PP.esc(o.number) + '</div><div class="small">' + PP.fmt.date(o.date) + '</div></div></div>' +
      '<table class="slip-table">' + o.rows.map(function (r) { return '<tr><th>' + r[0] + '</th><td>' + r[1] + '</td></tr>'; }).join('') +
      '<tr class="em"><th>Amount</th><td>' + PP.fmt.money(o.amount) + '</td></tr></table>' +
      '<div class="small mt-2"><b>In words:</b> ' + PP.amountInWords(Number(o.amount)) + '</div>' +
      '<div class="slip-signs"><div>Prepared by</div><div>' + PP.esc(o.sign2 || 'Receiver') + '</div><div>Authorised Signatory</div></div>' +
      '<div class="slip-foot"><span>Computer-generated voucher</span><span>PlywoodPro</span></div></div>';
  }

  /** Mode + bank fields used by vouchers and income/expense forms. */
  function modeFields(rec) {
    return PP.field({ name: 'mode', label: 'Payment Mode', type: 'select', required: true, options: PP.PAYMENT_MODES, placeholderOption: false, col: 'col-sm-6' }, rec.mode || 'Cash') +
      PP.field({ name: 'bankId', label: 'Bank Account', type: 'select', options: bankOptions(rec.bankId), col: 'col-sm-6 js-bank', placeholderOption: 'Select bank account…',
        help: 'Required for bank transfer, UPI and cheque.' }, rec.bankId);
  }
  function bindModeToggle() {
    function sync() {
      var need = PP.modeNeedsBank($('#f_mode').val());
      $('.js-bank').toggleClass('d-none', !need);
      $('.js-bank .form-label').html('Bank Account' + (need ? ' <span class="text-danger" aria-hidden="true">*</span>' : ''));
      $('.js-ref-label').html(({ Cheque: 'Cheque Number', UPI: 'UPI Transaction ID', 'Bank Transfer': 'UTR / Reference Number' })[$('#f_mode').val()] || 'Reference Number');
    }
    $('#f_mode').on('change', sync);
    sync();
  }
  var bankRule = { required: function () { return PP.modeNeedsBank($('#f_mode').val()); } };

  /* ===================================================================
     PARTY STATEMENTS
     =================================================================== */
  PP.pages.statements = {
    init: function () { if (PP.qs('id')) this.statement(PP.qs('id')); else this.list(); },

    list: function () {
      var $p = $('#pp-page');
      $p.html(PP.pageHeader({ title: 'Party Statements', crumbs: [{ label: 'Accounts' }, { label: 'Party Statements' }],
        subtitle: 'Balances include each party\'s opening balance. Dr = receivable from the party, Cr = payable to the party.' }));
      var tot = L.partyTotals();
      $p.append('<div class="pp-kv-strip mb-3"><div><div class="k">Total receivables</div><div class="v pp-amount-dr">' + PP.fmt.money(tot.receivable) + '</div></div>' +
        '<div><div class="k">Total payables</div><div class="v pp-amount-cr">' + PP.fmt.money(tot.payable) + '</div></div>' +
        '<div><div class="k">Parties</div><div class="v">' + DB.all('parties').length + '</div></div></div>');
      $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100"><div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Party name or phone"></div></div>' +
        '<div><label class="form-label" for="ftype">Party type</label><select class="form-select" id="ftype"><option value="">All</option><option>Customer</option><option>Supplier</option><option>Both</option></select></div>' +
        '<div><label class="form-label" for="fbal">Balance</label><select class="form-select" id="fbal"><option value="">All</option><option value="r">Receivable</option><option value="p">Payable</option><option value="z">Settled</option></select></div></div></div><div id="tbl"></div></div>');
      var table = new PP.Table($('#tbl'), { pageSize: 12, empty: { icon: 'people', title: 'No parties match' }, columns: [
        { label: 'Party', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.p.id + '">' + PP.esc(r.p.name) + '</a>' + (r.p.status !== 'Active' ? ' ' + PP.statusBadge(r.p.status) : ''); } },
        { label: 'Type', render: function (r) { return PP.esc(r.p.type); } },
        { label: 'Opening', cls: 'text-end pp-num', render: function (r) { return PP.fmt.balance(L.partyOpening(r.p)); } },
        { label: 'Debits', cls: 'text-end pp-num', render: function (r) { return PP.fmt.money(r.dr); } },
        { label: 'Credits', cls: 'text-end pp-num', render: function (r) { return PP.fmt.money(r.cr); } },
        { label: 'Current Balance', cls: 'text-end pp-num fw-semibold', render: function (r) { return '<span class="' + (r.bal > 0 ? 'pp-amount-dr' : r.bal < 0 ? 'pp-amount-cr' : '') + '">' + PP.fmt.balance(r.bal) + '</span>'; } },
        { label: '', actions: true, render: function (r) { return '<a class="btn btn-sm btn-light" href="?id=' + r.p.id + '"><i class="bi bi-file-earmark-text"></i> Statement</a>'; } }
      ] });
      var data = DB.all('parties').map(function (p) {
        var dr = 0, cr = 0;
        L.partyEntries(p.id).forEach(function (e) { dr += e.partyDebit; cr += e.partyCredit; });
        return { p: p, dr: dr, cr: cr, bal: L.partyBalance(p.id) };
      }).sort(function (a, b) { return a.p.name.localeCompare(b.p.name); });
      function apply() {
        var q = $('#q').val().trim(), t = $('#ftype').val(), b = $('#fbal').val();
        table.setRows(data.filter(function (r) {
          if (t && r.p.type !== t) return false;
          if (b === 'r' && !(r.bal > 0)) return false;
          if (b === 'p' && !(r.bal < 0)) return false;
          if (b === 'z' && r.bal !== 0) return false;
          return PP.matches(q, [r.p.name, r.p.phone]);
        }));
      }
      $p.on('input change', '#q, #ftype, #fbal', apply);
      apply();
    },

    statement: function (id) {
      var p = DB.get('parties', id);
      var $p = $('#pp-page');
      if (!p) { $p.html(notFound('Party', 'party-statements.html')); return; }
      var self = this;
      $p.html(PP.pageHeader({
        title: p.name, subtitle: 'Party statement · ' + PP.esc(p.type) + ' · ' + PP.esc(p.phone),
        crumbs: [{ label: 'Accounts' }, { label: 'Party Statements', href: 'accounts/party-statements.html' }, { label: p.name }],
        actions: '<button class="btn btn-light" id="csvBtn" type="button"><i class="bi bi-download"></i> Download CSV</button><button class="btn btn-primary" id="printBtn" type="button"><i class="bi bi-printer"></i> Print statement</button>' +
          (PP.Auth.can('accounts.manage') ? '<a class="btn btn-light" href="payments.html?action=new&party=' + p.id + '"><i class="bi bi-box-arrow-up-right"></i> Payment</a><a class="btn btn-light" href="receipts.html?action=new&party=' + p.id + '"><i class="bi bi-box-arrow-in-down-left"></i> Receipt</a>' : '')
      }));
      var typeOpts = ['WB_INCOME', 'PURCHASE', 'PAYMENT', 'RECEIPT'].map(function (k) { return '<option value="' + k + '">' + PP.ENTRY_TYPES[k].label + '</option>'; }).join('');
      $p.append('<div id="printHead"></div><div id="summary" class="mb-3"></div>' +
        '<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
        '<div class="pp-grow"><label class="form-label" for="party">Party</label><select class="form-select" id="party">' + DB.all('parties').sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (x) { return '<option value="' + x.id + '"' + (x.id === p.id ? ' selected' : '') + '>' + PP.esc(x.name) + '</option>'; }).join('') + '</select></div>' +
        dateFilters(PP.qs('from'), PP.qs('to')) +
        '<div><label class="form-label" for="ftype">Transaction type</label><select class="form-select" id="ftype"><option value="">All types</option>' + typeOpts + '</select></div>' +
        '<div><button class="btn btn-light w-100" id="clearF" type="button"><i class="bi bi-x-circle"></i> Clear</button></div>' +
        '</div></div><div id="tbl"></div></div>');
      $('#party').on('change', function () { location.href = '?id=' + $(this).val(); });
      $p.on('change', '#from, #to, #ftype', function () { self.renderStatement(p); });
      $('#clearF').on('click', function () { $('#from, #to, #ftype').val(''); self.renderStatement(p); });
      $('#printBtn').on('click', function () { window.print(); });
      $('#csvBtn').on('click', function () {
        var d = self.data;
        PP.downloadCsv('statement-' + p.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-' + PP.today() + '.csv',
          ['Date', 'Reference', 'Transaction Type', 'Description', 'Debit', 'Credit', 'Running Balance'],
          [[d.openDate || '', '', d.openLabel, '', '', '', PP.fmt.balance(d.openBal)]].concat(d.rows.map(function (r) {
            return [r.e.date, r.e.ref, PP.ENTRY_TYPES[r.e.type].label, r.e.description, r.e.partyDebit || '', r.e.partyCredit || '', PP.fmt.balance(r.bal)];
          })).concat([['', '', 'Closing balance', '', d.dr || '', d.cr || '', PP.fmt.balance(d.closing)]]));
      });
      this.renderStatement(p);
    },

    renderStatement: function (p) {
      var from = $('#from').val(), to = $('#to').val(), t = $('#ftype').val();
      var all = L.partyEntries(p.id);
      var opening = L.partyOpening(p);
      var bf = opening;
      all.forEach(function (e) { if (from && e.date < from) bf += e.partyDebit - e.partyCredit; });
      var openLabel = from && from > p.openingDate ? 'Balance brought forward' : 'Opening balance';
      var bal = bf, rows = [], dr = 0, cr = 0;
      all.forEach(function (e) {
        if ((from && e.date < from) || (to && e.date > to)) return;
        bal += e.partyDebit - e.partyCredit;
        if (t && e.type !== t) return;
        dr += e.partyDebit; cr += e.partyCredit;
        rows.push({ e: e, bal: PP.round2(bal) });
      });
      var closing = PP.round2(bal);
      this.data = { rows: rows, openBal: PP.round2(bf), openLabel: openLabel, openDate: from || p.openingDate, dr: dr, cr: cr, closing: closing };

      // summary cards (totals over the selected period, by type)
      var sum = { PURCHASE: 0, WB_INCOME: 0, PAYMENT: 0, RECEIPT: 0 };
      all.forEach(function (e) { if ((!from || e.date >= from) && (!to || e.date <= to)) sum[e.type] += e.partyDebit + e.partyCredit; });
      var current = L.partyBalance(p.id);
      $('#summary').html('<div class="pp-kv-strip">' +
        '<div><div class="k">Party</div><div class="v" style="font-size:.95rem">' + PP.esc(p.name) + '</div><div class="small text-muted">' + PP.esc(p.type) + '</div></div>' +
        '<div><div class="k">Opening balance</div><div class="v">' + PP.fmt.balance(opening) + '</div><div class="small text-muted">' + PP.fmt.date(p.openingDate) + '</div></div>' +
        '<div><div class="k">Total receivables</div><div class="v pp-amount-dr">' + PP.fmt.money(sum.WB_INCOME) + '</div><div class="small text-muted">Charges on account</div></div>' +
        '<div><div class="k">Total payables</div><div class="v pp-amount-cr">' + PP.fmt.money(sum.PURCHASE) + '</div><div class="small text-muted">Purchases from slips</div></div>' +
        '<div><div class="k">Paid / Received</div><div class="v">' + PP.fmt.money(sum.PAYMENT) + ' / ' + PP.fmt.money(sum.RECEIPT) + '</div><div class="small text-muted">Payments / receipts</div></div>' +
        '<div><div class="k">Current balance</div><div class="v ' + (current > 0 ? 'pp-amount-dr' : current < 0 ? 'pp-amount-cr' : '') + '">' + PP.fmt.balance(current) + '</div><div class="small text-muted">' + PP.fmt.balanceLabel(current) + ' (all dates)</div></div></div>' +
        (t ? '<div class="small text-muted mt-2"><i class="bi bi-funnel me-1"></i>Filtered by type — the running balance still counts every transaction.</div>' : ''));
      $('#printHead').html(printHeader('Party Statement', PP.esc(p.name) + ' · ' + periodText(from, to)));

      var html = '<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Date</th><th>Reference</th><th>Type</th><th>Description</th><th class="text-end">Debit</th><th class="text-end">Credit</th><th class="text-end">Running Balance</th></tr></thead><tbody>' +
        '<tr class="row-opening"><td data-label="Date">' + PP.fmt.date(from || p.openingDate) + '</td><td class="td-empty-mobile"></td><td class="td-primary">' + openLabel + '</td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="text-end pp-num fw-semibold" data-label="Balance">' + PP.fmt.balance(bf) + '</td></tr>' +
        rows.map(function (r) {
          return '<tr><td data-label="Date" class="text-nowrap">' + PP.fmt.date(r.e.date) + '</td><td class="td-primary">' + refLink(r.e) + '</td><td data-label="Type">' + typeBadge(r.e.type) + '</td>' +
            '<td data-label="Description" class="small">' + PP.esc(r.e.description) + '</td><td data-label="Debit" class="text-end pp-num">' + PP.fmt.amt(r.e.partyDebit) + '</td>' +
            '<td data-label="Credit" class="text-end pp-num">' + PP.fmt.amt(r.e.partyCredit) + '</td><td data-label="Balance" class="text-end pp-num fw-semibold text-nowrap">' + PP.fmt.balance(r.bal) + '</td></tr>';
        }).join('') +
        (rows.length ? '' : '<tr><td colspan="7" class="text-center text-muted py-4">No transactions in this period.</td></tr>') +
        '</tbody><tfoot><tr><td colspan="4" class="td-primary">Closing balance</td><td class="text-end pp-num" data-label="Total debit">' + PP.fmt.money(dr) + '</td><td class="text-end pp-num" data-label="Total credit">' + PP.fmt.money(cr) + '</td><td class="text-end pp-num text-nowrap" data-label="Closing">' + PP.fmt.balance(closing) + '</td></tr></tfoot></table></div>' +
        '<div class="pp-table-count">Debit = receivable / paid to party · Credit = payable / received from party</div>';
      $('#tbl').html(html);
    }
  };

  /* ===================================================================
     DAY BOOK
     =================================================================== */
  PP.pages.daybook = {
    init: function () {
      var $p = $('#pp-page');
      var today = PP.today();
      $p.html(PP.pageHeader({ title: 'Day Book', crumbs: [{ label: 'Accounts' }, { label: 'Day Book' }],
        subtitle: 'Every financial transaction in date order. Green = money in, red = money out. Tap a row for full details.',
        actions: '<button class="btn btn-primary" id="printBtn" type="button"><i class="bi bi-printer"></i> Print day book</button>' }));
      var typeOpts = Object.keys(PP.ENTRY_TYPES).map(function (k) { return '<option value="' + k + '">' + PP.ENTRY_TYPES[k].label + '</option>'; }).join('');
      $p.append('<div id="printHead"></div><div class="card pp-card mb-3 no-print"><div class="card-body py-2"><div class="pp-toolbar">' + dateFilters(PP.qs('from') || today, PP.qs('to') || today) +
        '<div><label class="form-label" for="ftype">Transaction type</label><select class="form-select" id="ftype"><option value="">All types</option>' + typeOpts + '</select></div>' +
        '<div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Reference, party, account or description"></div></div>' +
        '<div><label class="form-label d-none d-sm-block">&nbsp;</label><div class="btn-group w-100" role="group" aria-label="Quick dates"><button class="btn btn-light border js-q" data-d="0" type="button">Today</button><button class="btn btn-light border js-q" data-d="6" type="button">7 days</button><button class="btn btn-light border js-q" data-d="29" type="button">30 days</button></div></div>' +
        '<div class="d-flex align-items-end"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="showDetails"><label class="form-check-label small" for="showDetails">Show all details</label></div></div>' +
        '</div></div></div><div id="summary" class="mb-3"></div><div class="card pp-card"><div id="tbl"></div></div>');
      var self = this;
      $p.on('input change', '#from, #to, #ftype, #q, #showDetails', function () { self.render(); });
      $p.on('click', '.dbk-row', function (e) {
        if ($(e.target).closest('a').length) return;
        var id = $(this).data('id'), $d = $('tr.dbk-detail[data-for="' + id + '"]'), open = $d.hasClass('d-none');
        $d.toggleClass('d-none', !open);
        $(this).find('.js-dbk-toggle').attr('aria-expanded', open).find('i').toggleClass('bi-chevron-down', !open).toggleClass('bi-chevron-up', open);
      });
      $p.on('click', '.js-q', function () { $('#to').val(today); $('#from').val(PP.addDays(today, -Number($(this).data('d')))); self.render(); });
      $('#printBtn').on('click', function () { window.print(); });
      this.render();
    },

    render: function () {
      var from = $('#from').val(), to = $('#to').val(), t = $('#ftype').val(), q = $('#q').val().trim();
      var showAll = $('#showDetails').is(':checked');
      if (from && to && from > to) { $('#tbl').html('<div class="p-3">' + PP.emptyHtml({ icon: 'calendar-x', title: 'Check the dates', text: '"From" must be on or before "To".' }) + '</div>'); return; }
      var entries = L.all().filter(function (e) { return (!from || e.date >= from) && (!to || e.date <= to); }).sort(L.byTime);
      var opening = L.totalMoney(from || null);
      var inTotal = 0, outTotal = 0;
      entries.forEach(function (e) { if (e.cashDelta > 0) inTotal += e.cashDelta; else outTotal -= e.cashDelta; });
      var closing = PP.round2(opening + inTotal - outTotal);
      function who(e) { return nameOf('parties', e.partyId) || nameOf('labours', e.labourId); }
      var shown = entries.filter(function (e) {
        if (t && e.type !== t) return false;
        return PP.matches(q, [e.ref, e.description, e.account, who(e)]);
      });
      var dr = 0, cr = 0;
      shown.forEach(function (e) { dr += e.debit; cr += e.credit; });
      $('#summary').html('<div class="pp-kv-strip">' +
        '<div><div class="k">Opening balance</div><div class="v">' + PP.fmt.money(opening) + '</div><div class="small text-muted">Cash + bank' + (from ? ' on ' + PP.fmt.date(from) : '') + '</div></div>' +
        '<div><div class="k"><i class="bi bi-arrow-down-left text-success"></i> Money in</div><div class="v pp-in">' + PP.fmt.money(inTotal) + '</div></div>' +
        '<div><div class="k"><i class="bi bi-arrow-up-right text-danger"></i> Money out</div><div class="v pp-out">' + PP.fmt.money(outTotal) + '</div></div>' +
        '<div><div class="k">Closing balance</div><div class="v">' + PP.fmt.money(closing) + '</div><div class="small text-muted">Cash + bank' + (to ? ' at end of ' + PP.fmt.date(to) : '') + '</div></div>' +
        '<div><div class="k">Debit / Credit total</div><div class="v">' + PP.fmt.money(dr) + ' / ' + PP.fmt.money(cr) + '</div><div class="small text-muted">' + shown.length + ' entr' + (shown.length === 1 ? 'y' : 'ies') + (t || q ? ' (filtered)' : '') + '</div></div></div>');
      $('#printHead').html(printHeader('Day Book', periodText(from, to)));

      if (!shown.length) { $('#tbl').html(PP.emptyHtml({ icon: 'book', title: 'No transactions', text: 'Nothing was recorded for these dates and filters.' })); return; }
      var byDate = {};
      shown.forEach(function (e) { (byDate[e.date] = byDate[e.date] || []).push(e); });
      var cashByDate = {};
      entries.forEach(function (e) { cashByDate[e.date] = (cashByDate[e.date] || 0) + e.cashDelta; });
      var body = Object.keys(byDate).sort().map(function (d) {
        var list = byDate[d], ddr = 0, dcr = 0;
        var dayOpen = L.totalMoney(d);
        var dayClose = PP.round2(dayOpen + (cashByDate[d] || 0));
        var rows = list.map(function (e) {
          ddr += e.debit; dcr += e.credit;
          var dir = e.cashDelta > 0 ? 'in' : e.cashDelta < 0 ? 'out' : 'none';
          var bank = e.cashDelta ? accName(e.bankId || L.CASH) : '';
          var detail = '<div class="dbk-detail-grid">' +
            '<div><span class="dbk-lbl">Reference</span>' + refLink(e) + ' ' + typeBadge(e.type) + '</div>' +
            '<div><span class="dbk-lbl">Details</span>' + PP.esc(e.description) + '</div>' +
            '<div><span class="dbk-lbl">Cash / bank</span>' + (e.cashDelta ? '<b class="' + (dir === 'in' ? 'pp-in' : 'pp-out') + '">' + (dir === 'in' ? 'In ' : 'Out ') + PP.fmt.money(Math.abs(e.cashDelta)) + '</b> · ' + PP.esc(bank) : 'No cash movement (on account)') + '</div>' +
            (e.gst ? '<div><span class="dbk-lbl">GST</span>' + PP.fmt.money(e.gst) + ' @ ' + e.gstRate + '% ' + (e.gstDir === 'output' ? 'output' : 'input') + ' · taxable ' + PP.fmt.money(e.taxable) + '</div>' : '') +
            '</div>';
          return '<tr class="dbk-row dbk-' + dir + '" data-id="' + e.id + '"><td data-label="Date" class="text-nowrap">' + PP.fmt.date(e.date) + '</td>' +
            '<td class="td-primary">' + (PP.esc(who(e)) || '<span class="text-muted">—</span>') + '</td>' +
            '<td data-label="Account">' + PP.esc(e.account) + '</td>' +
            '<td data-label="Debit" class="text-end pp-num pp-out">' + PP.fmt.amt(e.debit) + '</td><td data-label="Credit" class="text-end pp-num pp-in">' + PP.fmt.amt(e.credit) + '</td>' +
            '<td class="td-actions dbk-toggle-cell"><button type="button" class="btn btn-sm btn-light btn-icon js-dbk-toggle" aria-expanded="' + showAll + '" aria-label="Show details for ' + PP.esc(e.ref) + '"><i class="bi bi-chevron-' + (showAll ? 'up' : 'down') + '"></i></button></td></tr>' +
            '<tr class="dbk-detail' + (showAll ? '' : ' d-none') + '" data-for="' + e.id + '"><td colspan="6">' + detail + '</td></tr>';
        }).join('');
        return '<tr class="row-opening"><td colspan="4" class="td-primary">' + PP.fmt.date(d) + ' · opening cash &amp; bank</td><td class="text-end pp-num" data-label="Opening">' + PP.fmt.money(dayOpen) + '</td><td class="td-empty-mobile"></td></tr>' + rows +
          '<tr class="row-total"><td colspan="3" class="td-primary">Daily total · ' + PP.fmt.date(d) + '</td><td class="text-end pp-num pp-out" data-label="Debit">' + PP.fmt.money(ddr) + '</td><td class="text-end pp-num pp-in" data-label="Credit">' + PP.fmt.money(dcr) + '</td><td class="td-empty-mobile"></td></tr>' +
          '<tr class="row-opening"><td colspan="4" class="td-primary">Closing cash &amp; bank · ' + PP.fmt.date(d) + '</td><td class="text-end pp-num fw-semibold" data-label="Closing">' + PP.fmt.money(dayClose) + '</td><td class="td-empty-mobile"></td></tr>';
      }).join('');
      $('#tbl').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0 dbk-table"><thead><tr><th>Date</th><th>Party</th><th>Account</th><th class="text-end">Debit</th><th class="text-end">Credit</th><th class="text-end"><span class="visually-hidden">Details</span></th></tr></thead><tbody>' + body + '</tbody>' +
        '<tfoot><tr><td colspan="3" class="td-primary">Total for period</td><td class="text-end pp-num pp-out" data-label="Debit">' + PP.fmt.money(dr) + '</td><td class="text-end pp-num pp-in" data-label="Credit">' + PP.fmt.money(cr) + '</td><td class="td-empty-mobile"></td></tr></tfoot></table></div>' +
        '<div class="pp-table-count"><span class="dbk-key dbk-key-in"></span>Money in &nbsp; <span class="dbk-key dbk-key-out"></span>Money out &nbsp; <span class="dbk-key"></span>On account (no cash). Debit in red, credit in green. Tap a row to see its details.</div>');
    }
  };

  /* ===================================================================
     INCOME, EXPENSE & WAGES
     Manual income / expense entries (with GST) and labour wage entries:
       Wages      – wages earned for a period, less advance recovered, amount paid now
       Advance    – money given to a labour in advance
       Settlement – paying wages that were left due earlier
     Every entry appears in the day book; labour entries also in the
     labour's statement.
     =================================================================== */
  function gstOptions(include) { return PP.gstRateOptions(include); }

  PP.pages.incomeExpenses = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null, PP.qs('kind') === 'expense' ? 'expense' : 'income');
      else if (a === 'edit') this.form(DB.get('incomeExpenses', PP.qs('id')));
      else if (a === 'labour') this.labourForm(null, PP.qs('type'));
      else if (a === 'wedit') this.labourForm(DB.get('labourEntries', PP.qs('id')));
      else if (PP.qs('view')) this.view(DB.get('incomeExpenses', PP.qs('view')));
      else if (PP.qs('wview')) this.labourView(DB.get('labourEntries', PP.qs('wview')));
      else this.list();
    },

    list: function () {
      var can = PP.Auth.can('accounts.manage');
      var $p = $('#pp-page');
      $p.html(PP.pageHeader({ title: 'Income, Expense & Wages', crumbs: [{ label: 'Accounts' }, { label: 'Income, Expense & Wages' }],
        subtitle: 'Manual entries. Weighbridge income is posted automatically from weighing slips. Wages and advances also update each labour\'s statement.',
        actions: can ? '<a class="btn btn-primary" href="?action=new&kind=income"><i class="bi bi-plus-lg"></i> Income</a><a class="btn btn-outline-primary" href="?action=new&kind=expense"><i class="bi bi-dash-lg"></i> Expense</a>' +
          '<a class="btn btn-outline-primary" href="?action=labour&type=Wages"><i class="bi bi-cash-stack"></i> Wages</a><a class="btn btn-outline-primary" href="?action=labour&type=Advance"><i class="bi bi-arrow-up-right-circle"></i> Advance</a>' : '' }));
      var heads = DB.all('heads').filter(function (h) { return !h.auto; });
      $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
        '<div><label class="form-label" for="fkind">Type</label><select class="form-select" id="fkind"><option value="">All entries</option><option value="income">Income</option><option value="expense">Expense</option><option value="labour">Wages &amp; advances</option></select></div>' +
        dateFilters('', '') +
        '<div><label class="form-label" for="fhead">Head</label><select class="form-select" id="fhead"><option value="">All heads</option>' + heads.map(function (h) { return '<option>' + PP.esc(h.name) + '</option>'; }).join('') + '</select></div>' +
        '<div><label class="form-label" for="flab">Labour</label><select class="form-select" id="flab"><option value="">All labours</option>' + PP.options('labours').map(function (o) { return '<option value="' + o.value + '">' + PP.esc(o.label) + '</option>'; }).join('') + '</select></div>' +
        '<div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Number, party, labour or description"></div></div>' +
        '</div></div><div class="px-3 pt-3" id="totals"></div><div id="tbl"></div></div>');
      function link(r) { return r.isLabour ? '?wview=' + r.id : '?view=' + r.id; }
      var table = new PP.Table($('#tbl'), { pageSize: 12, empty: { icon: 'arrow-down-up', title: 'No entries found', text: 'Change the filters' + (can ? ' or add a new entry.' : '.') }, columns: [
        { label: 'Number', primary: true, render: function (r) { return '<a class="pp-num fw-semibold" href="' + link(r) + '">' + PP.esc(r.number) + '</a>'; } },
        { label: 'Date', render: function (r) { return PP.fmt.date(r.date); } },
        { label: 'Type', render: function (r) { return typeBadge(r.typeKey); } },
        { label: 'Head', render: function (r) { return PP.esc(r.head); } },
        { label: 'Party / Labour', render: function (r) { return PP.esc(r.who) || '<span class="text-muted">—</span>'; } },
        { label: 'Mode', render: function (r) { return PP.esc(r.mode) + (r.bankId ? '<div class="small text-muted">' + PP.esc(nameOf('banks', r.bankId, 'bankName')) + '</div>' : ''); } },
        { label: 'GST', cls: 'text-end pp-num', render: function (r) { return r.gst ? PP.fmt.money(r.gst) : '<span class="text-muted">—</span>'; } },
        { label: 'Amount', cls: 'text-end pp-num fw-semibold', render: function (r) { return '<span class="' + (r.isIn ? 'pp-amount-cr' : 'pp-amount-dr') + '">' + PP.fmt.money(r.total) + '</span>'; } },
        { label: '', actions: true, render: function (r) { return '<a class="btn btn-sm btn-light" href="' + link(r) + '"><i class="bi bi-eye"></i> View</a>' + (can ? ' <a class="btn btn-sm btn-light" href="' + (r.isLabour ? '?action=wedit&id=' : '?action=edit&id=') + r.id + '"><i class="bi bi-pencil"></i> Edit</a>' : ''); } }
      ] });
      var all = DB.all('incomeExpenses').map(function (r) {
        var gst = Number(r.gstAmount) || 0;
        return { id: r.id, number: r.number, date: r.date, createdAt: r.createdAt, kind: r.kind, typeKey: r.kind === 'income' ? 'INCOME' : 'EXPENSE', head: r.head,
          who: nameOf('parties', r.partyId), mode: r.mode, bankId: r.bankId, gst: gst, total: PP.round2(r.amount + gst), isIn: r.kind === 'income', desc: r.description };
      }).concat(DB.all('labourEntries').map(function (w) {
        var tk = w.type === 'Wages' ? 'WAGES' : w.type === 'Advance' ? 'ADVANCE' : 'WAGE_PAYMENT';
        return { id: w.id, number: w.number, date: w.date, createdAt: w.createdAt, kind: 'labour', typeKey: tk, head: w.type === 'Wages' ? 'Salaries & Wages' : w.type === 'Advance' ? 'Labour Advance' : 'Wages Payable',
          labourId: w.labourId, who: nameOf('labours', w.labourId), mode: w.mode, bankId: w.bankId, gst: 0, total: w.type === 'Wages' ? w.paid : w.amount, isLabour: true, isIn: false, desc: w.period || w.description };
      }));
      function apply() {
        var k = $('#fkind').val(), from = $('#from').val(), to = $('#to').val(), h = $('#fhead').val(), lb = $('#flab').val(), q = $('#q').val().trim();
        var rows = all.filter(function (r) {
          return (!k || r.kind === k) && (!from || r.date >= from) && (!to || r.date <= to) && (!h || r.head === h) && (!lb || r.labourId === lb) &&
            PP.matches(q, [r.number, r.desc, r.head, r.who]);
        }).sort(function (a, b) { return (b.date + b.createdAt).localeCompare(a.date + a.createdAt); });
        var inc = 0, exp = 0, wag = 0;
        rows.forEach(function (r) { if (r.kind === 'income') inc += r.total; else if (r.kind === 'expense') exp += r.total; else wag += r.total; });
        $('#totals').html('<div class="pp-kv-strip"><div><div class="k">Income</div><div class="v pp-amount-cr">' + PP.fmt.money(inc) + '</div></div><div><div class="k">Expenses</div><div class="v pp-amount-dr">' + PP.fmt.money(exp) + '</div></div>' +
          '<div><div class="k">Wages &amp; advances paid</div><div class="v pp-amount-dr">' + PP.fmt.money(wag) + '</div></div></div>');
        table.setRows(rows);
      }
      $p.on('input change', '.pp-toolbar input, .pp-toolbar select', apply);
      apply();
    },

    form: function (rec, kind) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('accounts.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (PP.qs('action') === 'edit' && !rec) { $p.html(notFound('Entry', 'income-expenses.html')); return; }
      kind = rec ? rec.kind : kind;
      var r = rec || { date: PP.today(), mode: 'Cash', gstRate: 0 };
      var label = kind === 'income' ? 'Income' : 'Expense';
      var title = (rec ? 'Edit ' : 'New ') + label + ' Entry';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Accounts' }, { label: 'Income, Expense & Wages', href: 'accounts/income-expenses.html' }, { label: title }] }));
      var heads = DB.all('heads').filter(function (h) { return h.kind === kind; }).map(function (h) {
        return { value: h.name, label: h.name + (h.auto ? ' — posted automatically from weighing slips' : ''), disabled: !!h.auto };
      });
      $p.append('<form id="ieForm" class="pp-form-narrow" novalidate><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-' + (kind === 'income' ? 'plus' : 'dash') + '-circle"></i></span><h2>' + label + ' details</h2>' +
        (rec ? '<span class="ms-auto pp-num small text-muted">' + PP.esc(rec.number) + '</span>' : '<span class="ms-auto pp-num small text-muted">Number assigned on save</span>') + '</div><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'date', label: 'Date', type: 'date', required: true, col: 'col-sm-6' }, r.date) +
        PP.field({ name: 'head', label: label + ' Head', type: 'select', required: true, options: heads, col: 'col-sm-6', help: kind === 'expense' ? '<span id="wageHint"></span>' : '' }, r.head) +
        PP.field({ name: 'amount', label: 'Amount (before GST)', type: 'money', required: true, col: 'col-sm-4', placeholder: '0.00' }, r.amount) +
        PP.field({ name: 'gstRate', label: 'GST', type: 'select', required: true, options: gstOptions(r.gstRate || 0), placeholderOption: false, col: 'col-sm-4', help: '<a href="' + PP.url('masters/gst-rates.html') + '">GST rates master</a>' }, String(r.gstRate || 0)) +
        '<div class="col-sm-4"><div class="pp-calc h-100 py-2"><div class="pp-calc-label">Total</div><div class="pp-calc-value fs-5" id="ieTotal">₹0.00</div><div class="pp-calc-formula" id="ieGst"></div></div></div>' +
        PP.field({ name: 'partyId', label: 'Party (optional)', type: 'select', options: PP.options('parties', { include: r.partyId }), placeholderOption: 'No party', col: 'col-sm-6' }, r.partyId) +
        '<div class="col-sm-6"></div>' +
        modeFields(r) +
        PP.field({ name: 'description', label: 'Description', type: 'textarea', col: 'col-12', placeholder: 'What is this ' + label.toLowerCase() + ' for?', required: true }, r.description) +
        '</div></div></div><div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?view=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save ' + label.toLowerCase() + '</button></div></form>');
      bindModeToggle();
      function calc() {
        var a = Number($('#f_amount').val()) || 0, g = Number($('#f_gstRate').val()) || 0, gst = PP.round2(a * g / 100);
        $('#ieTotal').text(PP.fmt.money(a + gst));
        $('#ieGst').text(g ? 'Includes GST ' + PP.fmt.money(gst) + (kind === 'income' ? ' (output)' : ' (input credit)') : 'No GST');
        $('#wageHint').html($('#f_head').val() === 'Salaries & Wages' ? 'Paying a factory labour? Use <a href="?action=labour&type=Wages">Wages entry</a> so it shows in the labour\'s statement.' : '');
      }
      $('#ieForm').on('input change', '#f_amount, #f_gstRate, #f_head', calc);
      calc();
      $('#ieForm').validate({
        rules: {
          amount: { required: true, number: true, positive: true },
          bankId: bankRule,
          head: { required: true, custom: { fn: function (v) { return v === PP.WB_INCOME_HEAD ? 'Weighbridge income is recorded automatically when a weighing slip is saved. Do not enter it again here.' : true; } } },
          description: { required: true, maxlength: 200 }
        },
        submitHandler: function () {
          if (!PP.Auth.check('accounts.manage', 'save income or expense entries')) return false;
          var d = PP.formData($('#ieForm'));
          var amt = PP.round2(d.amount), g = Number(d.gstRate) || 0;
          var out = { kind: kind, date: d.date, head: d.head, partyId: d.partyId || null, amount: amt, gstRate: g, gstAmount: PP.round2(amt * g / 100), mode: d.mode,
            bankId: PP.modeNeedsBank(d.mode) ? d.bankId : null, description: d.description, createdBy: PP.Auth.user().id };
          var saved = rec ? DB.update('incomeExpenses', rec.id, out)
            : DB.insert('incomeExpenses', $.extend(out, { number: PP.nextNumber(kind === 'income' ? 'INC' : 'EXP', d.date, 'incomeExpenses', 'number') }));
          L.postIncomeExpense(saved);
          PP.go('accounts/income-expenses.html?view=' + saved.id, label + ' ' + saved.number + ' saved.');
          return false;
        }
      });
    },

    view: function (r) {
      var $p = $('#pp-page');
      if (!r) { $p.html(notFound('Entry', 'income-expenses.html')); return; }
      var can = PP.Auth.can('accounts.manage');
      var label = r.kind === 'income' ? 'Income' : 'Expense';
      var gst = Number(r.gstAmount) || 0;
      $p.html(PP.pageHeader({ title: r.number, subtitle: label + ' · ' + PP.fmt.date(r.date),
        crumbs: [{ label: 'Accounts' }, { label: 'Income, Expense & Wages', href: 'accounts/income-expenses.html' }, { label: r.number }],
        actions: '<button class="btn btn-primary" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' +
          (can ? '<a class="btn btn-light" href="?action=edit&id=' + r.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') }));
      var bank = DB.get('banks', r.bankId);
      var rows = [[label + ' Head', PP.esc(r.head)], ['Party', PP.esc(nameOf('parties', r.partyId)) || '—'], ['Payment Mode', PP.esc(r.mode) + (bank ? ' · ' + PP.esc(bankLabel(bank)) : '')]];
      if (gst) rows.push(['Taxable value', PP.fmt.money(r.amount)], ['GST ' + r.gstRate + '%', PP.fmt.money(gst)]);
      rows.push(['Description', PP.esc(r.description)]);
      $p.append('<div class="pp-paper pp-form-narrow">' + voucherDoc({ title: label + ' Voucher', number: r.number, date: r.date, amount: PP.round2(r.amount + gst), sign2: r.kind === 'income' ? 'Received by' : 'Paid by', rows: rows }) + '</div>');
      $('#printBtn').on('click', function () { window.print(); });
      $('#delBtn').on('click', function () {
        if (!PP.Auth.check('accounts.manage', 'delete entries')) return;
        PP.confirmInline($(this), { text: 'Delete this entry and its day book row?', onConfirm: function () {
          L.unpost(r.kind, r.id);
          DB.remove('incomeExpenses', r.id);
          PP.go('accounts/income-expenses.html', label + ' ' + r.number + ' deleted.');
        } });
      });
    },

    /* ----- wages / advance / pending wages ----- */
    labourForm: function (rec, type) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('accounts.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (PP.qs('action') === 'wedit' && !rec) { $p.html(notFound('Entry', 'income-expenses.html')); return; }
      type = rec ? rec.type : (PP.LABOUR_ENTRY_TYPES[type] ? type : 'Wages');
      var r = rec || { date: PP.today(), mode: 'Cash', labourId: PP.qs('labour'), type: type };
      var title = rec ? 'Edit ' + rec.number : 'Wages / Advance Entry';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Accounts' }, { label: 'Income, Expense & Wages', href: 'accounts/income-expenses.html' }, { label: title }],
        subtitle: 'Updates the labour\'s statement and the day book.' }));
      var labOpts = PP.options('labours', { include: r.labourId, label: function (l) { return l.name + ' · ' + ((DB.get('departments', l.departmentId) || {}).name || ''); } });
      $p.append('<form id="lwForm" novalidate><div class="row g-3"><div class="col-lg-8"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-cash-stack"></i></span><h2>Entry details</h2>' +
        '<span class="ms-auto pp-num small text-muted">' + (rec ? PP.esc(rec.number) : 'Number assigned on save') + '</span></div><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'type', label: 'Entry type', type: 'radio', required: true, col: 'col-12', options: [{ value: 'Wages', label: 'Wages' }, { value: 'Advance', label: 'Advance' }, { value: 'Settlement', label: 'Pay pending wages' }] }, type) +
        PP.field({ name: 'labourId', label: 'Labour', type: 'select', required: true, options: labOpts, col: 'col-sm-6' }, r.labourId) +
        PP.field({ name: 'date', label: 'Date', type: 'date', required: true, col: 'col-sm-6' }, r.date) +
        PP.field({ name: 'period', label: 'Wage period', col: 'col-sm-6 js-wages', placeholder: 'e.g. Week ending 06 Dec 2026' }, r.period) +
        PP.field({ name: 'gross', label: 'Wages earned', type: 'money', required: true, col: 'col-sm-6 js-wages', placeholder: '0.00' }, r.gross) +
        PP.field({ name: 'recovery', label: 'Less advance recovered', type: 'money', col: 'col-sm-6 js-wages', placeholder: '0.00', help: '<span id="advHint"></span>' }, r.recovery || '') +
        PP.field({ name: 'paid', label: 'Paid now', type: 'money', required: true, col: 'col-sm-6 js-wages', placeholder: '0.00', help: '<span id="dueHint"></span>' }, r.paid) +
        PP.field({ name: 'amount', label: 'Amount', type: 'money', required: true, col: 'col-sm-6 js-amount', placeholder: '0.00', help: '<span id="amtHint"></span>' }, r.amount) +
        '<div class="col-sm-6 js-amount"></div>' +
        modeFields(r) +
        PP.field({ name: 'description', label: 'Remarks (optional)', type: 'textarea', col: 'col-12', placeholder: 'e.g. Festival advance' }, r.description) +
        '</div></div></div></div><div class="col-lg-4"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-person-workspace"></i></span><h2>Labour balance</h2></div><div class="card-body" id="labCheck"></div></div></div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?wview=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save entry</button></div></form>');
      bindModeToggle();
      var paidTouched = !!rec;
      function before() {
        var id = $('#f_labourId').val();
        if (!id) return 0;
        var b = L.labourBalance(id);
        if (rec && rec.labourId === id) L.bySource('labour', rec.id).forEach(function (e) { b -= e.labourDebit - e.labourCredit; });
        return PP.round2(b);
      }
      function n(id) { return Number($(id).val()) || 0; }
      function sync() {
        var t = $('[name=type]:checked').val();
        $('.js-wages').toggleClass('d-none', t !== 'Wages');
        $('.js-amount').toggleClass('d-none', t === 'Wages');
        var b = before(), adv = Math.max(0, b), due = Math.max(0, -b);
        if (t === 'Wages' && !paidTouched) $('#f_paid').val(Math.max(0, PP.round2(n('#f_gross') - n('#f_recovery'))) || '');
        var effect, after;
        if (t === 'Wages') { after = b + n('#f_paid') - n('#f_gross'); effect = '−' + PP.fmt.money(n('#f_gross')) + ' earned, +' + PP.fmt.money(n('#f_paid')) + ' paid'; }
        else { after = b + n('#f_amount'); effect = '+' + PP.fmt.money(n('#f_amount')) + (t === 'Advance' ? ' advance' : ' paid'); }
        $('#advHint').text(adv ? 'Advance outstanding: ' + PP.fmt.money(adv) : 'No advance outstanding');
        var left = PP.round2(n('#f_gross') - n('#f_recovery') - n('#f_paid'));
        $('#dueHint').text(left > 0 ? PP.fmt.money(left) + ' will stay as wages due' : '');
        $('#amtHint').text(t === 'Settlement' ? (due ? 'Wages due now: ' + PP.fmt.money(due) : 'No wages due for this labour') : '');
        $('#labCheck').html(!$('#f_labourId').val() ? '<p class="small text-muted mb-0">Select a labour.</p>' :
          '<dl class="pp-dl small mb-0"><dt>Before</dt><dd class="text-end">' + PP.labourBalanceHtml(b) + '</dd><dt>This entry</dt><dd class="text-end pp-num">' + effect + '</dd>' +
          '<dt class="fw-bold text-body">After</dt><dd class="text-end fw-bold">' + PP.labourBalanceHtml(after) + '</dd></dl>' +
          '<a class="small d-block mt-2" href="' + PP.url('masters/labours.html?id=' + $('#f_labourId').val()) + '">Open statement</a>');
      }
      $('#lwForm').on('change input', '[name=type], #f_labourId, #f_gross, #f_recovery, #f_amount', sync);
      $('#lwForm').on('input', '#f_paid', function () { paidTouched = true; sync(); });
      sync();
      var v = $('#lwForm').validate({
        rules: {
          bankId: bankRule,
          gross: { required: true, number: true, positive: true },
          recovery: { number: true, nonNegative: true, custom: { fn: function (val) {
            var adv = Math.max(0, before());
            if (Number(val) > adv) return 'Only ' + PP.fmt.money(adv) + ' advance is outstanding.';
            if (Number(val) > n('#f_gross')) return 'Recovery cannot be more than the wages earned.';
            return true;
          } } },
          paid: { required: true, number: true, nonNegative: true, custom: { fn: function (val) {
            var max = PP.round2(n('#f_gross') - n('#f_recovery'));
            return Number(val) <= max ? true : 'Paid now cannot be more than wages minus recovery (' + PP.fmt.money(max) + ').';
          } } },
          amount: { required: true, number: true, positive: true, custom: { fn: function (val) {
            if ($('[name=type]:checked').val() !== 'Settlement') return true;
            var due = Math.max(0, -before());
            return Number(val) <= due ? true : 'Only ' + PP.fmt.money(due) + ' is due to this labour. Use Advance to pay more.';
          } } }
        },
        submitHandler: function () {
          if (!PP.Auth.check('accounts.manage', 'save wage entries')) return false;
          var d = PP.formData($('#lwForm'));
          var out = { type: d.type, labourId: d.labourId, date: d.date, mode: d.mode, bankId: PP.modeNeedsBank(d.mode) ? d.bankId : null, description: d.description };
          if (d.type === 'Wages') $.extend(out, { period: d.period, gross: PP.round2(d.gross), recovery: PP.round2(d.recovery || 0), paid: PP.round2(d.paid), amount: 0 });
          else $.extend(out, { amount: PP.round2(d.amount), gross: 0, recovery: 0, paid: 0, period: '' });
          if (d.type === 'Wages' && !out.paid) { out.mode = 'Cash'; out.bankId = null; }
          var saved = rec ? DB.update('labourEntries', rec.id, out)
            : DB.insert('labourEntries', $.extend(out, { number: PP.nextNumber(PP.LABOUR_ENTRY_TYPES[d.type].prefix, d.date, 'labourEntries', 'number'), createdBy: PP.Auth.user().id }));
          L.postLabourEntry(saved);
          PP.go('accounts/income-expenses.html?wview=' + saved.id, saved.number + ' saved. ' + nameOf('labours', saved.labourId) + ': ' + PP.labourBalanceText(L.labourBalance(saved.labourId)) + '.');
          return false;
        }
      });
      $('#lwForm').on('change', '[name=type]', function () { v.resetForm(); $('#lwForm .is-invalid').removeClass('is-invalid'); });
    },

    labourView: function (w) {
      var $p = $('#pp-page');
      if (!w) { $p.html(notFound('Entry', 'income-expenses.html')); return; }
      var can = PP.Auth.can('accounts.manage');
      var lab = DB.get('labours', w.labourId) || {};
      var label = PP.LABOUR_ENTRY_TYPES[w.type].label;
      $p.html(PP.pageHeader({ title: w.number, subtitle: label + ' · ' + PP.esc(lab.name) + ' · ' + PP.fmt.date(w.date),
        crumbs: [{ label: 'Accounts' }, { label: 'Income, Expense & Wages', href: 'accounts/income-expenses.html' }, { label: w.number }],
        actions: '<button class="btn btn-primary" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' +
          '<a class="btn btn-light" href="' + PP.url('masters/labours.html?id=' + lab.id) + '"><i class="bi bi-file-earmark-text"></i> Labour statement</a>' +
          (can ? '<a class="btn btn-light" href="?action=wedit&id=' + w.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') }));
      var bank = DB.get('banks', w.bankId);
      var rows = [['Labour', PP.esc(lab.name) + ' <small>' + PP.esc((DB.get('departments', lab.departmentId) || {}).name || '') + '</small>']];
      if (w.type === 'Wages') {
        rows.push(['Wage period', PP.esc(w.period) || '—'], ['Wages earned', PP.fmt.money(w.gross)], ['Less advance recovered', PP.fmt.money(w.recovery || 0)]);
        var left = PP.round2(w.gross - (w.recovery || 0) - w.paid);
        if (left > 0) rows.push(['Left as wages due', PP.fmt.money(left)]);
      }
      rows.push(['Payment Mode', PP.esc(w.mode) + (bank ? ' · ' + PP.esc(bankLabel(bank)) : '')], ['Remarks', PP.esc(w.description) || '—'], ['Labour balance now', PP.labourBalanceHtml(L.labourBalance(lab.id))]);
      $p.append('<div class="pp-paper pp-form-narrow">' + voucherDoc({ title: label + ' Voucher', number: w.number, date: w.date, amount: w.type === 'Wages' ? w.paid : w.amount, sign2: 'Received by (labour)', rows: rows }) + '</div>');
      $('#printBtn').on('click', function () { window.print(); });
      $('#delBtn').on('click', function () {
        if (!PP.Auth.check('accounts.manage', 'delete wage entries')) return;
        PP.confirmInline($(this), { text: 'Delete ' + w.number + '? The labour statement and day book will be updated.', onConfirm: function () {
          L.unpost('labour', w.id);
          DB.remove('labourEntries', w.id);
          PP.go('accounts/income-expenses.html', w.number + ' deleted.');
        } });
      });
    }
  };

  /* ===================================================================
     BANK MANAGEMENT
     =================================================================== */
  PP.pages.banks = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get('banks', PP.qs('id')), true);
      else if (PP.qs('id')) this.details(PP.qs('id'));
      else this.list();
    },
    list: function () {
      var can = PP.Auth.can('accounts.manage');
      var $p = $('#pp-page');
      $p.html(PP.pageHeader({ title: 'Bank Management', crumbs: [{ label: 'Accounts' }, { label: 'Bank Management' }],
        subtitle: 'Bank accounts and cash in hand. Balances update from payments, receipts, income, expenses and weighbridge cash.',
        actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> Add bank account</a>' : '' }));
      var banks = DB.all('banks');
      var bankTotal = L.totalMoney(null, true), cash = L.accountBalance(L.CASH);
      $p.append('<div class="pp-kv-strip mb-3"><div><div class="k">Total bank balance</div><div class="v">' + PP.fmt.money(bankTotal) + '</div><div class="small text-muted">' + banks.filter(function (b) { return b.status === 'Active'; }).length + ' active accounts</div></div>' +
        '<div><div class="k">Cash in hand</div><div class="v">' + PP.fmt.money(cash) + '</div><div class="small"><a href="?id=CASH">Cash book</a></div></div>' +
        '<div><div class="k">Cash + bank</div><div class="v">' + PP.fmt.money(bankTotal + cash) + '</div></div></div>');
      $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100"><div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Bank, account, branch or IFSC"></div></div>' +
        '<div><label class="form-label" for="fst">Status</label><select class="form-select" id="fst"><option value="">All</option><option>Active</option><option>Inactive</option></select></div></div></div><div id="tbl"></div></div>');
      var table = new PP.Table($('#tbl'), { pageSize: 10, empty: { icon: 'bank', title: 'No bank accounts found' }, columns: [
        { label: 'Bank', primary: true, render: function (b) { return '<a class="fw-semibold" href="?id=' + b.id + '">' + PP.esc(b.bankName) + '</a><div class="small text-muted">' + PP.esc(b.accountName) + '</div>'; } },
        { label: 'Account No.', render: function (b) { return '<span class="pp-num">' + PP.esc(b.accountNumber) + '</span>'; } },
        { label: 'Branch / IFSC', render: function (b) { return PP.esc(b.branch) + '<div class="small text-muted pp-num">' + PP.esc(b.ifsc) + '</div>'; } },
        { label: 'Current Balance', cls: 'text-end pp-num fw-semibold', render: function (b) { return PP.fmt.money(L.accountBalance(b.id)); } },
        { label: 'Status', render: function (b) { return PP.statusBadge(b.status); } },
        { label: '', actions: true, render: function (b) { return '<a class="btn btn-sm btn-light" href="?id=' + b.id + '"><i class="bi bi-list-columns"></i> Statement</a>' + (can ? ' <a class="btn btn-sm btn-light" href="?action=edit&id=' + b.id + '"><i class="bi bi-pencil"></i> Edit</a>' : ''); } }
      ] });
      function apply() {
        var q = $('#q').val().trim(), st = $('#fst').val();
        table.setRows(banks.filter(function (b) { return (!st || b.status === st) && PP.matches(q, [b.bankName, b.accountName, b.accountNumber, b.branch, b.ifsc]); }));
      }
      $p.on('input change', '#q, #fst', apply);
      apply();
    },
    form: function (b, editing) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('accounts.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && !b) { $p.html(notFound('Bank account', 'banks.html')); return; }
      var r = b || { openingDate: '20' + PP.financialYear().slice(0, 2) + '-04-01', openingBalance: 0 };
      var title = b ? 'Edit Bank Account' : 'Add Bank Account';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Accounts' }, { label: 'Bank Management', href: 'accounts/banks.html' }, { label: title }] }));
      $p.append('<form id="bankForm" class="pp-form-narrow" novalidate><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-bank"></i></span><h2>Account details</h2></div><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'bankName', label: 'Bank Name', required: true, placeholder: 'e.g. Federal Bank' }, r.bankName) +
        PP.field({ name: 'accountName', label: 'Account Name', required: true, placeholder: 'Name as per bank records' }, r.accountName) +
        PP.field({ name: 'accountNumber', label: 'Account Number', required: true, placeholder: '9 to 18 digits', attrs: ' inputmode="numeric" autocomplete="off"' }, r.accountNumber) +
        PP.field({ name: 'branch', label: 'Branch', required: true, placeholder: 'e.g. Perumbavoor' }, r.branch) +
        PP.field({ name: 'ifsc', label: 'IFSC', required: true, placeholder: 'e.g. FDRL0001056', attrs: ' style="text-transform:uppercase" autocomplete="off"' }, r.ifsc) +
        PP.field({ name: 'status', label: 'Status', type: 'radio', options: ['Active', 'Inactive'], required: true }, r.status || 'Active') +
        PP.field({ name: 'openingBalance', label: 'Opening Balance', type: 'money', required: true }, r.openingBalance) +
        PP.field({ name: 'openingDate', label: 'Opening Balance Date', type: 'date', required: true }, r.openingDate) +
        '</div></div></div><div class="pp-form-actions"><a class="btn btn-light" href="' + (b ? '?id=' + b.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save account</button></div></form>');
      $('#bankForm').validate({
        rules: {
          accountNumber: { required: true, accountNo: true, unique: { coll: 'banks', field: 'accountNumber', exceptId: b && b.id, message: 'This account number is already added.' } },
          ifsc: { required: true, ifsc: true },
          openingBalance: { required: true, number: true, nonNegative: true }
        },
        submitHandler: function () {
          if (!PP.Auth.check('accounts.manage', 'save bank accounts')) return false;
          var d = PP.formData($('#bankForm'));
          var out = { bankName: d.bankName, accountName: d.accountName, accountNumber: d.accountNumber.replace(/\s/g, ''), branch: d.branch, ifsc: d.ifsc.toUpperCase(),
            openingBalance: PP.round2(d.openingBalance), openingDate: d.openingDate, status: d.status };
          var saved = b ? DB.update('banks', b.id, out) : DB.insert('banks', out);
          PP.go('accounts/banks.html?id=' + saved.id, 'Bank account saved.');
          return false;
        }
      });
    },
    details: function (id) {
      var isCash = id === L.CASH;
      var b = isCash ? { id: L.CASH, bankName: 'Cash in Hand', status: 'Active' } : DB.get('banks', id);
      var $p = $('#pp-page');
      if (!b) { $p.html(notFound('Bank account', 'banks.html')); return; }
      var can = PP.Auth.can('accounts.manage');
      var self = this;
      $p.html(PP.pageHeader({ title: isCash ? 'Cash in Hand' : b.bankName, subtitle: isCash ? 'Cash book' : PP.esc(b.accountName) + ' · A/c ' + PP.esc(b.accountNumber) + ' · ' + PP.esc(b.ifsc) + ' · ' + PP.statusBadge(b.status),
        crumbs: [{ label: 'Accounts' }, { label: 'Bank Management', href: 'accounts/banks.html' }, { label: isCash ? 'Cash in Hand' : b.bankName }],
        actions: '<button class="btn btn-primary" id="printBtn" type="button"><i class="bi bi-printer"></i> Print statement</button>' +
          (!isCash && can ? '<a class="btn btn-light" href="?action=edit&id=' + b.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-light" id="toggleSt" type="button">Mark ' + (b.status === 'Active' ? 'Inactive' : 'Active') + '</button><button class="btn btn-outline-danger" id="delBank" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') }));
      $p.append('<div id="printHead"></div><div id="summary" class="mb-3"></div><div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' + dateFilters(PP.qs('from'), PP.qs('to')) +
        '<div><button class="btn btn-light w-100" id="clearF" type="button"><i class="bi bi-x-circle"></i> Clear</button></div></div></div><div id="tbl"></div></div>');
      $p.on('change', '#from, #to', function () { self.renderStatement(b); });
      $('#clearF').on('click', function () { $('#from, #to').val(''); self.renderStatement(b); });
      $('#printBtn').on('click', function () { window.print(); });
      $('#toggleSt').on('click', function () {
        if (!PP.Auth.check('accounts.manage', 'change bank status')) return;
        DB.update('banks', b.id, { status: b.status === 'Active' ? 'Inactive' : 'Active' });
        PP.go('accounts/banks.html?id=' + b.id, 'Bank account status updated.');
      });
      $('#delBank').on('click', function () {
        if (!PP.Auth.check('accounts.manage', 'delete bank accounts')) return;
        if (L.accountEntries(b.id).length) { PP.toast('This account has transactions and cannot be deleted. Mark it Inactive instead.', 'warning'); return; }
        PP.confirmInline($(this), { text: 'Delete this bank account?', onConfirm: function () { DB.remove('banks', b.id); PP.go('accounts/banks.html', 'Bank account deleted.'); } });
      });
      this.renderStatement(b);
    },
    renderStatement: function (b) {
      var from = $('#from').val(), to = $('#to').val();
      var op = L.accountOpening(b.id);
      var entries = L.accountEntries(b.id);
      var bf = op.amount;
      entries.forEach(function (e) { if (from && e.date < from) bf += e.cashDelta; });
      var bal = bf, dep = 0, wd = 0, rows = [];
      entries.forEach(function (e) {
        if ((from && e.date < from) || (to && e.date > to)) return;
        bal += e.cashDelta;
        if (e.cashDelta > 0) dep += e.cashDelta; else wd -= e.cashDelta;
        rows.push({ e: e, bal: PP.round2(bal) });
      });
      $('#summary').html('<div class="pp-kv-strip"><div><div class="k">Current balance</div><div class="v">' + PP.fmt.money(L.accountBalance(b.id)) + '</div></div>' +
        '<div><div class="k">Opening balance</div><div class="v">' + PP.fmt.money(op.amount) + '</div><div class="small text-muted">' + PP.fmt.date(op.date) + '</div></div>' +
        '<div><div class="k">Deposits' + (from || to ? ' (period)' : '') + '</div><div class="v pp-amount-cr">' + PP.fmt.money(dep) + '</div></div>' +
        '<div><div class="k">Withdrawals' + (from || to ? ' (period)' : '') + '</div><div class="v pp-amount-dr">' + PP.fmt.money(wd) + '</div></div></div>');
      $('#printHead').html(printHeader(b.id === L.CASH ? 'Cash Book' : 'Bank Statement', PP.esc(b.id === L.CASH ? 'Cash in Hand' : b.bankName + ' · ' + b.accountNumber) + ' · ' + periodText(from, to)));
      var openLabel = from && from > op.date ? 'Balance brought forward' : 'Opening balance';
      $('#tbl').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Date</th><th>Reference</th><th>Description</th><th class="text-end">Deposit</th><th class="text-end">Withdrawal</th><th class="text-end">Balance</th></tr></thead><tbody>' +
        '<tr class="row-opening"><td data-label="Date">' + PP.fmt.date(from || op.date) + '</td><td class="td-primary">' + openLabel + '</td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="text-end pp-num fw-semibold" data-label="Balance">' + PP.fmt.money(bf) + '</td></tr>' +
        rows.map(function (r) {
          return '<tr><td data-label="Date" class="text-nowrap">' + PP.fmt.date(r.e.date) + '</td><td class="td-primary">' + refLink(r.e) + ' ' + typeBadge(r.e.type) + '</td><td data-label="Description" class="small">' + PP.esc(r.e.description) + '</td>' +
            '<td data-label="Deposit" class="text-end pp-num">' + PP.fmt.amt(r.e.cashDelta > 0 ? r.e.cashDelta : 0) + '</td><td data-label="Withdrawal" class="text-end pp-num">' + PP.fmt.amt(r.e.cashDelta < 0 ? -r.e.cashDelta : 0) + '</td>' +
            '<td data-label="Balance" class="text-end pp-num fw-semibold">' + PP.fmt.money(r.bal) + '</td></tr>';
        }).join('') + (rows.length ? '' : '<tr><td colspan="6" class="text-center text-muted py-4">No transactions in this period.</td></tr>') +
        '</tbody><tfoot><tr><td colspan="3" class="td-primary">Closing balance</td><td class="text-end pp-num" data-label="Deposits">' + PP.fmt.money(dep) + '</td><td class="text-end pp-num" data-label="Withdrawals">' + PP.fmt.money(wd) + '</td><td class="text-end pp-num" data-label="Closing">' + PP.fmt.money(bal) + '</td></tr></tfoot></table></div>');
    }
  };

  /* ===================================================================
     PAYMENTS & RECEIPTS
     =================================================================== */
  PP.pages.vouchers = {
    init: function () {
      var kind = document.body.getAttribute('data-kind');
      this.kind = kind;
      this.coll = kind + 's';
      this.label = kind === 'payment' ? 'Payment' : 'Receipt';
      this.prefix = kind === 'payment' ? 'PAY' : 'RCT';
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get(this.coll, PP.qs('id')), true);
      else if (PP.qs('view')) this.view(DB.get(this.coll, PP.qs('view')));
      else this.list();
    },
    list: function () {
      var self = this, can = PP.Auth.can('accounts.manage');
      var $p = $('#pp-page');
      $p.html(PP.pageHeader({ title: this.label + 's', crumbs: [{ label: 'Accounts' }, { label: this.label + 's' }],
        subtitle: this.kind === 'payment' ? 'Money paid to parties. Each payment reduces what we owe the party and the cash or bank balance.' : 'Money received from parties. Each receipt reduces what the party owes and increases cash or bank.',
        actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> New ' + this.label.toLowerCase() + '</a>' : '' }));
      $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
        '<div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Number, reference or description"></div></div>' +
        dateFilters('', '') +
        '<div><label class="form-label" for="fparty">Party</label><select class="form-select" id="fparty"><option value="">All parties</option>' + DB.all('parties').sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (x) { return '<option value="' + x.id + '">' + PP.esc(x.name) + '</option>'; }).join('') + '</select></div>' +
        '<div><label class="form-label" for="fmode">Mode</label><select class="form-select" id="fmode"><option value="">All modes</option>' + PP.PAYMENT_MODES.map(function (m) { return '<option>' + m + '</option>'; }).join('') + '</select></div>' +
        '</div></div><div class="px-3 pt-3" id="totals"></div><div id="tbl"></div></div>');
      var table = new PP.Table($('#tbl'), { pageSize: 10, empty: { icon: 'receipt', title: 'No ' + this.label.toLowerCase() + 's found', text: 'Change the filters' + (can ? ' or record a new ' + this.label.toLowerCase() + '.' : '.') }, columns: [
        { label: this.label + ' No.', primary: true, render: function (v) { return '<a class="pp-num fw-semibold" href="?view=' + v.id + '">' + PP.esc(v.number) + '</a>'; } },
        { label: 'Date', render: function (v) { return PP.fmt.date(v.date); } },
        { label: 'Party', render: function (v) { return PP.esc(nameOf('parties', v.partyId)); } },
        { label: 'Amount', cls: 'text-end pp-num fw-semibold', render: function (v) { return PP.fmt.money(v.amount); } },
        { label: 'Mode', render: function (v) { return PP.esc(v.mode) + (v.bankId ? '<div class="small text-muted">' + PP.esc(nameOf('banks', v.bankId, 'bankName')) + '</div>' : ''); } },
        { label: 'Reference', render: function (v) { return v.reference ? '<span class="pp-num small">' + PP.esc(v.reference) + '</span>' : '<span class="text-muted">—</span>'; } },
        { label: '', actions: true, render: function (v) {
          return '<a class="btn btn-sm btn-light btn-icon" href="?view=' + v.id + '" title="View" aria-label="View ' + v.number + '"><i class="bi bi-eye"></i></a> ' +
            '<a class="btn btn-sm btn-light btn-icon" href="?view=' + v.id + '&print=1" title="Print" aria-label="Print ' + v.number + '"><i class="bi bi-printer"></i></a>' +
            (can ? ' <a class="btn btn-sm btn-light btn-icon" href="?action=edit&id=' + v.id + '" title="Edit" aria-label="Edit ' + v.number + '"><i class="bi bi-pencil"></i></a>' : '');
        } }
      ] });
      function apply() {
        var q = $('#q').val().trim(), from = $('#from').val(), to = $('#to').val(), pt = $('#fparty').val(), m = $('#fmode').val();
        var rows = DB.all(self.coll).filter(function (v) {
          return (!from || v.date >= from) && (!to || v.date <= to) && (!pt || v.partyId === pt) && (!m || v.mode === m) &&
            PP.matches(q, [v.number, v.reference, v.description, nameOf('parties', v.partyId)]);
        }).sort(function (a, b) { return (b.date + b.createdAt).localeCompare(a.date + a.createdAt); });
        var total = rows.reduce(function (a, v) { return a + v.amount; }, 0);
        $('#totals').html('<div class="pp-kv-strip"><div><div class="k">' + self.label + 's</div><div class="v">' + rows.length + '</div></div><div><div class="k">Total amount</div><div class="v">' + PP.fmt.money(total) + '</div></div></div>');
        table.setRows(rows);
      }
      $p.on('input change', '.pp-toolbar input, .pp-toolbar select', apply);
      apply();
    },
    form: function (rec, editing) {
      var self = this;
      var $p = $('#pp-page');
      if (!PP.Auth.can('accounts.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && !rec) { $p.html(notFound(this.label, this.coll + '.html')); return; }
      var r = rec || { date: PP.today(), mode: 'Cash', partyId: PP.qs('party') };
      var title = (rec ? 'Edit ' : 'New ') + this.label;
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Accounts' }, { label: this.label + 's', href: 'accounts/' + this.coll + '.html' }, { label: title }] }));
      $p.append('<form id="vForm" class="pp-form-narrow" novalidate><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-' + (this.kind === 'payment' ? 'box-arrow-up-right' : 'box-arrow-in-down-left') + '"></i></span><h2>' + this.label + ' details</h2></div><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'numberView', label: this.label + ' Number', readonly: true, col: 'col-sm-6', attrs: ' tabindex="-1"', help: rec ? '' : 'Assigned when saved' }, rec ? rec.number : PP.peekNumber(this.prefix, r.date)) +
        PP.field({ name: 'date', label: 'Date', type: 'date', required: true, col: 'col-sm-6' }, r.date) +
        PP.field({ name: 'partyId', label: 'Party', type: 'select', required: true, options: PP.options('parties', { include: r.partyId, label: function (x) { return x.name + ' (' + x.type + ')'; } }), help: '<span id="partyBal"></span>' }, r.partyId) +
        PP.field({ name: 'amount', label: this.label + ' Amount', type: 'money', required: true, placeholder: '0.00' }, r.amount) +
        modeFields(r) +
        '<div class="col-sm-6 pp-field" data-field="reference"><label class="form-label js-ref-label" for="f_reference">Reference Number</label><input class="form-control" id="f_reference" name="reference" placeholder="Cheque / UTR / UPI ID" value="' + PP.esc(r.reference) + '"></div>' +
        PP.field({ name: 'description', label: 'Description', type: 'textarea', col: 'col-12', placeholder: 'e.g. Payment against rubber wood loads' }, r.description) +
        '</div></div></div><div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?view=' + rec.id : '?') + '">Cancel</a>' +
        '<button class="btn btn-outline-primary" type="submit" data-then="print"><i class="bi bi-printer"></i> Save &amp; print</button>' +
        '<button class="btn btn-primary" type="submit" data-then="view"><i class="bi bi-check2"></i> Save ' + this.label.toLowerCase() + '</button></div></form>');
      bindModeToggle();
      function showBal() {
        var id = $('#f_partyId').val();
        if (!id) { $('#partyBal').text(''); return; }
        var b = L.partyBalance(id);
        if (rec && rec.partyId === id) b += self.kind === 'payment' ? -rec.amount : rec.amount; // balance before this voucher
        $('#partyBal').html('Balance' + (rec ? ' before this ' + self.label.toLowerCase() : '') + ': <b class="' + (b > 0 ? 'pp-amount-dr' : b < 0 ? 'pp-amount-cr' : '') + '">' + PP.fmt.balance(b) + '</b> (' + PP.fmt.balanceLabel(b).toLowerCase() + ')');
      }
      $('#f_partyId').on('change', showBal);
      showBal();
      $('#f_date').on('change', function () { if (!rec) $('#f_numberView').val(PP.peekNumber(self.prefix, $(this).val() || PP.today())); });
      var then = 'view';
      $('#vForm').on('click', 'button[type=submit]', function () { then = $(this).data('then'); });
      $('#vForm').validate({
        rules: { amount: { required: true, number: true, positive: true }, bankId: bankRule,
          reference: { required: function () { return $('#f_mode').val() === 'Cheque'; }, maxlength: 40 } },
        messages: { reference: { required: 'Enter the cheque number.' }, amount: { positive: 'Amount must be greater than zero.' } },
        submitHandler: function () {
          if (!PP.Auth.check('accounts.manage', 'save ' + self.kind + 's')) return false;
          var d = PP.formData($('#vForm'));
          var out = { date: d.date, partyId: d.partyId, amount: PP.round2(d.amount), mode: d.mode, bankId: PP.modeNeedsBank(d.mode) ? d.bankId : null,
            reference: d.reference, description: d.description };
          var saved = rec ? DB.update(self.coll, rec.id, out)
            : DB.insert(self.coll, $.extend(out, { number: PP.nextNumber(self.prefix, d.date, self.coll, 'number'), createdBy: PP.Auth.user().id }));
          L.postVoucher(self.kind, saved);
          PP.go('accounts/' + self.coll + '.html?view=' + saved.id + (then === 'print' ? '&print=1' : ''), self.label + ' ' + saved.number + ' saved. Party balance: ' + PP.fmt.balance(L.partyBalance(saved.partyId)) + '.');
          return false;
        }
      });
    },
    view: function (v) {
      var self = this;
      var $p = $('#pp-page');
      if (!v) { $p.html(notFound(this.label, this.coll + '.html')); return; }
      var can = PP.Auth.can('accounts.manage');
      var party = DB.get('parties', v.partyId) || {};
      $p.html(PP.pageHeader({ title: v.number, subtitle: this.label + ' · ' + PP.fmt.date(v.date),
        crumbs: [{ label: 'Accounts' }, { label: this.label + 's', href: 'accounts/' + this.coll + '.html' }, { label: v.number }],
        actions: '<button class="btn btn-primary" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' +
          (can ? '<a class="btn btn-light" href="?action=edit&id=' + v.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') }));
      var bank = DB.get('banks', v.bankId);
      $p.append('<div class="row g-3"><div class="col-xl-8"><div class="pp-paper">' + voucherDoc({ title: this.label + ' Voucher', number: v.number, date: v.date, amount: v.amount,
        sign2: this.kind === 'payment' ? 'Received by (party)' : 'Paid by (party)',
        rows: [[this.kind === 'payment' ? 'Paid to' : 'Received from', PP.esc(party.name) + ' <small>' + PP.esc(party.phone || '') + '</small>'],
          ['Payment Mode', PP.esc(v.mode) + (bank ? ' · ' + PP.esc(bank.bankName + ' A/c ' + bank.accountNumber) : '')],
          ['Reference Number', PP.esc(v.reference) || '—'], ['Description', PP.esc(v.description) || '—']] }) + '</div></div>' +
        '<div class="col-xl-4 no-print"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-person"></i></span><h2>' + PP.esc(party.name) + '</h2></div><div class="card-body">' +
        '<dl class="pp-dl small"><dt>Balance now</dt><dd>' + PP.fmt.balance(L.partyBalance(party.id)) + '</dd><dt>Effect</dt><dd>' + (this.kind === 'payment' ? 'Debit to party · cash/bank out' : 'Credit to party · cash/bank in') + '</dd></dl>' +
        '<a class="btn btn-light btn-sm w-100 mt-2" href="party-statements.html?id=' + party.id + '"><i class="bi bi-file-earmark-text"></i> Party statement</a></div></div></div></div>');
      $('#printBtn').on('click', function () { window.print(); });
      $('#delBtn').on('click', function () {
        if (!PP.Auth.check('accounts.manage', 'delete ' + self.kind + 's')) return;
        PP.confirmInline($(this), { text: 'Delete ' + v.number + '? Party and bank balances will be reversed.', onConfirm: function () {
          L.unpost(self.kind, v.id);
          DB.remove(self.coll, v.id);
          PP.go('accounts/' + self.coll + '.html', self.label + ' ' + v.number + ' deleted.');
        } });
      });
      if (PP.qs('print') === '1') { history.replaceState(null, '', location.pathname + '?view=' + v.id); setTimeout(function () { window.print(); }, 300); }
    }
  };
})(window.PP, jQuery);
