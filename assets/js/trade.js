/* ==========================================================================
   PlywoodPro – trade.js
   Sales (plywood only) and Purchase (raw materials: everything except plywood).
   Both screens share one engine below; posting lives in ledger.js (PP.Trade)
   so sample data uses the same rules.
     Purchase → supplier payable + input GST, stock in at taxable value.
     Sale     → customer receivable + output GST, plywood stock out.
   Optional "paid / received now" settles all or part of the bill in cash or bank.
   ========================================================================== */
(function (PP, $) {
  'use strict';
  var DB = PP.DB, S = PP.Stock, T = PP.Trade;

  var STATES = { '32': 'Kerala', '33': 'Tamil Nadu', '29': 'Karnataka', '27': 'Maharashtra', '07': 'Delhi', '24': 'Gujarat', '36': 'Telangana', '37': 'Andhra Pradesh' };
  function catByCode(code) { return DB.all('categories').filter(function (c) { return c.code === code; })[0] || {}; }
  function plyCat() { return catByCode('PLYWOOD').id; }
  function stateOf(gstin) { var c = String(gstin || '').slice(0, 2); return c ? (STATES[c] || 'State ' + c) + ' (' + c + ')' : ''; }
  function itemName(key) { return S.labelOf(key); }
  function qtyText(n, key) { return S.fmtQty(n, S.parseKey(key).categoryId); }
  function opt(list, sel, ph) {
    return (ph !== false ? '<option value="">' + PP.esc(ph || 'Select…') + '</option>' : '') +
      list.map(function (o) { return '<option value="' + PP.esc(o.value) + '"' + (String(o.value) === String(sel) ? ' selected' : '') + '>' + PP.esc(o.label) + '</option>'; }).join('');
  }
  function notFound(what, back) {
    return '<div class="card pp-card">' + PP.emptyHtml({ icon: 'question-circle', title: what + ' not found', text: 'It may have been deleted.', action: '<a class="btn btn-primary" href="' + back + '">Back</a>' }) + '</div>';
  }
  function settleText(d, isSale) {
    var t = PP.round2(d.total), p = PP.round2(d.paidNow || 0);
    if (!p) return '<span class="badge text-bg-light border">On credit</span>';
    var bank = PP.modeNeedsBank(d.mode) ? DB.get('banks', d.bankId) : null;
    return '<span class="badge text-bg-' + (p >= t ? 'success' : 'warning') + '">' + (p >= t ? (isSale ? 'Received' : 'Paid') : 'Part ' + (isSale ? 'received' : 'paid')) + '</span>' +
      ' <span class="small text-muted">' + PP.esc(d.mode) + (bank ? ' · ' + PP.esc(bank.bankName) : '') + '</span>';
  }
  function gstSplit(d) {
    var inter = PP.Gst.isInterState(d.partyId);
    return inter ? { inter: true, igst: d.gst, cgst: 0, sgst: 0 } : { inter: false, igst: 0, cgst: PP.round2(d.gst / 2), sgst: PP.round2(d.gst - PP.round2(d.gst / 2)) };
  }

  function makePage(kind) {
    var K = T.KINDS[kind], isSale = kind === 'sale';
    var perm = isSale ? 'sales' : 'purchase';
    var title = isSale ? 'Sales' : 'Purchase';
    var crumbs = [{ label: 'Sales & Purchase' }, { label: isSale ? 'Sales (Plywood)' : 'Purchase (Raw Material)', href: K.page }];
    var back = K.page.split('/')[1];

    /** Items that can be picked on a line. */
    function itemList(rec) {
      var used = rec ? (rec.lines || []).map(function (l) { return l.key; }) : [];
      var ply = plyCat();
      return S.items().filter(function (i) {
        if (isSale) return i.categoryId === ply && (S.balance(i.key, null, rec && rec.id) > 0 || used.indexOf(i.key) !== -1);
        var code = (DB.get('categories', i.categoryId) || {}).code;
        if (code === 'CHEMICAL' && !PP.Company.has('resin') && used.indexOf(i.key) === -1) return false;
        return i.categoryId !== ply && (i.active || used.indexOf(i.key) !== -1);
      }).sort(function (a, b) { return a.label.localeCompare(b.label); });
    }
    function parties(include) {
      return PP.options('parties', { include: include, filter: function (p) { return K.partyTypes.indexOf(p.type) !== -1 || p.id === include; },
        label: function (p) { return p.name + (p.gstin ? '' : ' · no GSTIN'); } });
    }

    return {
      init: function () {
        var a = PP.qs('action');
        if (a === 'new') this.form(null);
        else if (a === 'edit') this.form(DB.get(K.coll, PP.qs('id')), true);
        else if (PP.qs('view')) this.view(DB.get(K.coll, PP.qs('view')));
        else this.list();
      },

      /* ---------------- register ---------------- */
      list: function () {
        var can = PP.Auth.can(perm + '.manage'), $p = $('#pp-page');
        $p.html(PP.pageHeader({ title: isSale ? 'Sales (Plywood)' : 'Purchase (Raw Material)', crumbs: [{ label: 'Sales & Purchase' }, { label: isSale ? 'Sales' : 'Purchase' }],
          subtitle: isSale ? 'Plywood sales invoices. Each invoice takes plywood out of stock and adds to the customer\'s account.'
            : 'Raw material bought without a weighing slip: wood, veneer, resin and others. Each purchase adds stock and goes to the supplier\'s account.',
          actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> New ' + (isSale ? 'sales invoice' : 'purchase') + '</a>' : '' }));
        $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
          '<div><label class="form-label" for="from">From</label><input class="form-control" type="date" id="from"></div><div><label class="form-label" for="to">To</label><input class="form-control" type="date" id="to"></div>' +
          '<div><label class="form-label" for="fparty">' + (isSale ? 'Customer' : 'Supplier') + '</label><select class="form-select" id="fparty">' + opt(parties(), '', 'All') + '</select></div>' +
          '<div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Number, item, bill no or vehicle"></div></div>' +
          '</div></div><div class="px-3 pt-3" id="totals"></div><div id="tbl"></div></div>');
        var t = new PP.Table($('#tbl'), { pageSize: 15, empty: { icon: isSale ? 'receipt' : 'bag', title: 'No ' + (isSale ? 'sales invoices' : 'purchases') + ' yet', text: can ? 'Create one to update stock and accounts.' : 'Nothing matches.',
          action: can ? '<a class="btn btn-primary btn-sm" href="?action=new"><i class="bi bi-plus-lg"></i> New ' + (isSale ? 'sales invoice' : 'purchase') + '</a>' : '' }, columns: [
          { label: 'Number', primary: true, render: function (d) { return '<a class="pp-num fw-semibold" href="?view=' + d.id + '">' + PP.esc(d.number) + '</a>'; } },
          { label: 'Date', render: function (d) { return PP.fmt.date(d.date); } },
          { label: isSale ? 'Customer' : 'Supplier', render: function (d) { var p = DB.get('parties', d.partyId) || {}; return PP.esc(p.name || '—') + (!isSale && d.billNo ? '<div class="small text-muted">Bill ' + PP.esc(d.billNo) + '</div>' : ''); } },
          { label: 'Items', render: function (d) {
            var ls = d.lines || [];
            return '<span class="small">' + ls.slice(0, 2).map(function (l) { return PP.esc(itemName(l.key).replace(/^[^·]+· /, '')) + ' · ' + qtyText(l.qty, l.key); }).join('<br>') +
              (ls.length > 2 ? '<br><span class="text-muted">+' + (ls.length - 2) + ' more</span>' : '') + '</span>';
          } },
          { label: 'Taxable', cls: 'text-end pp-num', render: function (d) { return PP.fmt.money(d.taxable); } },
          { label: 'GST', cls: 'text-end pp-num', render: function (d) { return PP.fmt.money(d.gst); } },
          { label: 'Total', cls: 'text-end pp-num fw-semibold', render: function (d) { return PP.fmt.money(d.total); } },
          { label: 'Settlement', render: function (d) { return settleText(d, isSale); } },
          { label: '', actions: true, render: function (d) { return '<a class="btn btn-sm btn-light" href="?view=' + d.id + '"><i class="bi bi-eye"></i> View</a>' + (can ? ' <a class="btn btn-sm btn-light" href="?action=edit&id=' + d.id + '"><i class="bi bi-pencil"></i> Edit</a>' : ''); } }
        ] });
        function apply() {
          var from = $('#from').val(), to = $('#to').val(), pid = $('#fparty').val(), q = $('#q').val().trim();
          var rows = DB.where(K.coll, function (d) {
            return (!from || d.date >= from) && (!to || d.date <= to) && (!pid || d.partyId === pid) &&
              PP.matches(q, [d.number, d.billNo, d.vehicleNo, d.wbSlipNo, d.remarks, (DB.get('parties', d.partyId) || {}).name].concat((d.lines || []).map(function (l) { return itemName(l.key); })));
          }).sort(function (a, b) { return (b.date + b.createdAt).localeCompare(a.date + a.createdAt); });
          var sum = function (f) { return rows.reduce(function (s, d) { return s + (Number(d[f]) || 0); }, 0); };
          var credit = rows.reduce(function (s, d) { return s + Math.max(0, d.total - (d.paidNow || 0)); }, 0);
          $('#totals').html('<div class="pp-kv-strip"><div><div class="k">' + (isSale ? 'Invoices' : 'Purchases') + '</div><div class="v">' + rows.length + '</div></div>' +
            '<div><div class="k">Taxable value</div><div class="v">' + PP.fmt.money(sum('taxable')) + '</div></div>' +
            '<div><div class="k">GST</div><div class="v">' + PP.fmt.money(sum('gst')) + '</div></div>' +
            '<div><div class="k">Total</div><div class="v">' + PP.fmt.money(sum('total')) + '</div></div>' +
            '<div><div class="k">On credit</div><div class="v ' + (isSale ? 'pp-amount-dr' : 'pp-amount-cr') + '">' + PP.fmt.money(credit) + '</div><div class="small text-muted">Not ' + (isSale ? 'received' : 'paid') + ' with the bill</div></div></div>');
          t.setRows(rows);
        }
        $p.on('input change', '.pp-toolbar input, .pp-toolbar select', apply);
        apply();
      },

      /* ---------------- form ---------------- */
      form: function (rec, editing) {
        var $p = $('#pp-page');
        if (!PP.Auth.can(perm + '.manage')) { $p.html(PP.accessDeniedHtml()); return; }
        if (editing && !rec) { $p.html(notFound(title, back)); return; }
        var d = rec || { date: PP.today(), lines: [{}], settle: 'credit', mode: 'Cash' };
        if (rec) d.settle = rec.paidNow > 0 ? 'now' : 'credit';
        var heading = rec ? 'Edit ' + rec.number : (isSale ? 'New Sales Invoice' : 'New Purchase');
        $p.html(PP.pageHeader({ title: heading, crumbs: crumbs.concat([{ label: heading }]),
          subtitle: isSale ? 'Plywood only. You can sell only what is in stock.' : 'Raw materials only (plywood is made, not bought). Quantities are in each item\'s unit: kg, sq ft.' }));
        var items = itemList(rec);
        if (!items.length) {
          $p.append('<div class="card pp-card">' + PP.emptyHtml({ icon: isSale ? 'layers' : 'box', title: isSale ? 'No plywood in stock' : 'No raw material items',
            text: isSale ? 'Record plywood production first, then sell it here.' : 'Add categories and subcategories in Masters first.',
            action: isSale ? '<a class="btn btn-primary" href="' + PP.url('production/plywood.html?action=new') + '">Record plywood production</a>' : '' }) + '</div>');
          return;
        }
        var banks = PP.options('banks', { include: d.bankId, labelKey: 'bankName' });
        $p.append('<form id="tForm" novalidate><div class="row g-3"><div class="col-xl-8">' +
          '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-person-vcard"></i></span><h2>' + (isSale ? 'Invoice' : 'Bill') + ' details</h2></div><div class="card-body"><div class="row g-3">' +
          PP.field({ name: 'date', label: 'Date', type: 'date', required: true, col: 'col-sm-4' }, d.date) +
          PP.field({ name: 'partyId', label: isSale ? 'Customer' : 'Supplier', type: 'select', required: true, col: 'col-sm-8', options: parties(d.partyId), help: '<span id="partyInfo"></span>' }, d.partyId) +
          (isSale ? '' : PP.field({ name: 'billNo', label: 'Supplier bill no. (optional)', col: 'col-sm-4', placeholder: 'e.g. 1245' }, d.billNo) +
            PP.field({ name: 'billDate', label: 'Bill date (optional)', type: 'date', col: 'col-sm-4' }, d.billDate) +
            PP.field({ name: 'wbSlipNo', label: 'Weighbridge slip no. (optional)', col: 'col-sm-4', placeholder: 'Outside weighbridge', help: 'If weighed at another weighbridge' }, d.wbSlipNo)) +
          PP.field({ name: 'vehicleNo', label: 'Vehicle no. (optional)', col: 'col-sm-4', placeholder: 'e.g. KL 40 B 1234' }, d.vehicleNo) +
          PP.field({ name: 'remarks', label: 'Remarks (optional)', col: 'col-sm-8', placeholder: isSale ? 'e.g. Delivered to site' : 'e.g. PF resin drums' }, d.remarks) +
          '</div></div></div>' +
          '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-list-ul"></i></span><h2>Items</h2>' +
          '<button class="btn btn-sm btn-light border ms-auto" type="button" id="addLine"><i class="bi bi-plus-lg"></i> Add item</button></div><div class="card-body" id="lines"></div></div>' +
          '</div><div class="col-xl-4"><div class="card pp-card" style="position:sticky;top:76px"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-calculator"></i></span><h2>Total</h2></div>' +
          '<div class="card-body"><div id="tSum"></div><hr>' +
          '<div class="row g-3">' + PP.field({ name: 'settle', label: isSale ? 'Payment' : 'Payment', type: 'radio', required: true, col: 'col-12',
            options: [{ value: 'credit', label: 'On credit' }, { value: 'now', label: isSale ? 'Received now' : 'Paid now' }] }, d.settle) +
          '<div class="col-12 js-now"><div class="row g-3">' +
          PP.field({ name: 'mode', label: 'Mode', type: 'select', required: true, options: PP.PAYMENT_MODES, placeholderOption: false, col: 'col-6' }, d.mode || 'Cash') +
          PP.field({ name: 'paidNow', label: 'Amount (₹)', type: 'money', required: true, col: 'col-6', help: 'Less than the total = part payment' }, d.paidNow) +
          PP.field({ name: 'bankId', label: 'Bank account', type: 'select', options: banks, col: 'col-12 js-bank', placeholderOption: 'Select bank account…' }, d.bankId) +
          '</div></div></div></div></div></div></div>' +
          '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?view=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save ' + (isSale ? 'invoice' : 'purchase') + '</button></div></form>');

        var n = 0;
        var itemOpts = items.map(function (i) {
          var av = S.balance(i.key, null, rec && rec.id);
          return { value: i.key, label: isSale ? i.label.replace(/^[^·]+· /, '') + ' — ' + S.fmtQty(av, i.categoryId) + ' in stock' : i.label };
        });
        function lineHtml(l) {
          var i = n++, cat = l.key ? S.parseKey(l.key).categoryId : null;
          return '<div class="row g-2 align-items-end js-line mb-3 pb-3 border-bottom">' +
            '<div class="col-12 col-xxl-5"><label class="form-label small">Item</label><select class="form-select js-item" name="item_' + i + '" required>' + opt(itemOpts, l.key, 'Choose item…') + '</select><div class="form-text js-hint"></div></div>' +
            '<div class="col-6 col-md-3 col-xxl-2"><label class="form-label small">Qty <span class="js-unit text-muted">' + (cat ? S.unit(cat) : '') + '</span></label><input class="form-control pp-num js-qty" type="number" min="0" step="0.01" name="qty_' + i + '" value="' + PP.esc(l.qty) + '" required placeholder="0"></div>' +
            '<div class="col-6 col-md-3 col-xxl-2"><label class="form-label small">Rate ₹/<span class="js-ru">' + (cat ? S.unitShort(cat) : 'unit') + '</span></label><input class="form-control pp-num js-rate" type="number" min="0" step="0.01" name="rate_' + i + '" value="' + PP.esc(l.rate) + '" required placeholder="0.00"></div>' +
            '<div class="col-8 col-md-4 col-xxl-2"><label class="form-label small">GST</label><select class="form-select js-gst" name="gst_' + i + '">' + opt(PP.gstRateOptions(l.gstRate), l.gstRate === undefined ? '' : String(l.gstRate), false) + '</select></div>' +
            '<div class="col-4 col-md-2 col-xxl-1 text-end"><button class="btn btn-light border js-del" type="button" aria-label="Remove item"><i class="bi bi-x-lg"></i></button></div>' +
            '<div class="col-12 small text-end text-muted js-amt"></div></div>';
        }
        (d.lines && d.lines.length ? d.lines : [{}]).forEach(function (l) { $('#lines').append(lineHtml(l)); });

        function defaultGst(key) {
          var p = S.parseKey(key), tax = PP.itemTax(p.categoryId, p.subcategoryId), party = DB.get('parties', $('#f_partyId').val());
          if (isSale) return PP.Gst.registered() ? tax.gstRate : 0;
          return party && party.gstin ? tax.gstRate : 0;
        }
        function readLines() {
          return $('#lines .js-line').map(function () {
            var $r = $(this), key = $r.find('.js-item').val(), p = key ? S.parseKey(key) : {};
            return { key: key, qty: PP.round2(Number($r.find('.js-qty').val()) || 0), rate: PP.round2(Number($r.find('.js-rate').val()) || 0),
              gstRate: Number($r.find('.js-gst').val()) || 0, hsn: key ? PP.itemTax(p.categoryId, p.subcategoryId).hsn : '' };
          }).get();
        }
        function want(key) { return readLines().filter(function (l) { return l.key === key; }).reduce(function (s, l) { return s + l.qty; }, 0); }
        function refresh() {
          var pid = $('#f_partyId').val(), party = DB.get('parties', pid);
          $('#partyInfo').html(party ? (party.gstin ? 'GSTIN ' + PP.esc(party.gstin) + ' · ' + PP.esc(stateOf(party.gstin)) + ' · ' + (PP.Gst.isInterState(pid) ? 'IGST' : 'CGST + SGST')
            : 'No GSTIN · ' + (isSale ? 'B2C sale' : 'unregistered supplier, usually no GST')) + ' · balance ' + PP.fmt.balance(PP.Ledger.partyBalance(pid)) : '');
          $('#lines .js-line').each(function () {
            var $r = $(this), key = $r.find('.js-item').val(), l = readLines()[$r.index()];
            if (!key) { $r.find('.js-hint, .js-amt').text(''); return; }
            var cat = S.parseKey(key).categoryId, c = T.calcLine(l), av = S.balance(key, null, rec && rec.id);
            $r.find('.js-unit').text(S.unit(cat)); $r.find('.js-ru').text(S.unitShort(cat));
            $r.find('.js-qty').attr('step', S.isSheet(cat) ? '1' : '0.01');
            var p = S.parseKey(key), tax = PP.itemTax(p.categoryId, p.subcategoryId);
            var hint = 'HSN ' + (tax.hsn || '—') + ' · in stock ' + S.fmtQty(av, cat);
            if (isSale && want(key) > av + 1e-9) hint += ' · <span class="text-danger fw-semibold">not enough stock</span>';
            if (!isSale && S.avgCost(key)) hint += ' · avg cost ' + PP.fmt.money(S.avgCost(key)) + '/' + S.unitShort(cat);
            $r.find('.js-hint').html(hint);
            $r.find('.js-amt').html(PP.fmt.money(c.taxable) + ' + GST ' + PP.fmt.money(c.gst) + ' = <b class="text-body">' + PP.fmt.money(c.amount) + '</b>');
          });
          var tt = T.totals(readLines()), sp = gstSplit({ partyId: pid, gst: tt.gst });
          $('#tSum').html('<dl class="pp-dl small mb-2"><dt>Taxable value</dt><dd class="text-end pp-num">' + PP.fmt.money(tt.taxable) + '</dd>' +
            (sp.inter ? '<dt>IGST</dt><dd class="text-end pp-num">' + PP.fmt.money(sp.igst) + '</dd>'
              : '<dt>CGST</dt><dd class="text-end pp-num">' + PP.fmt.money(sp.cgst) + '</dd><dt>SGST</dt><dd class="text-end pp-num">' + PP.fmt.money(sp.sgst) + '</dd>') + '</dl>' +
            '<div class="pp-calc"><div class="pp-calc-label">' + (isSale ? 'Invoice total' : 'Bill total') + '</div><div class="pp-calc-value">' + PP.fmt.money(tt.total) + '</div>' +
            '<div class="pp-calc-formula">' + PP.esc(PP.amountInWords(tt.total)) + '</div></div>');
          var now = $('[name=settle]:checked').val() === 'now';
          $('.js-now').toggle(now); $('.js-now').find('input, select').prop('disabled', !now);
          $('.js-bank').toggle(now && PP.modeNeedsBank($('#f_mode').val())); $('#f_bankId').prop('disabled', !(now && PP.modeNeedsBank($('#f_mode').val())));
          return tt;
        }
        var $f = $('#tForm');
        $('#addLine').on('click', function () { $('#lines').append(lineHtml({})); refresh(); });
        $f.on('click', '.js-del', function () {
          if ($('#lines .js-line').length === 1) { PP.toast('Keep at least one item.', 'warning'); return; }
          $(this).closest('.js-line').remove(); refresh();
        });
        $f.on('change', '.js-item', function () {
          var key = $(this).val(), $r = $(this).closest('.js-line');
          if (key) $r.find('.js-gst').val(String(defaultGst(key)));
          refresh();
        });
        $f.on('change', '#f_partyId', function () {
          if (!isSale) $('#lines .js-line').each(function () { var k = $(this).find('.js-item').val(); if (k) $(this).find('.js-gst').val(String(defaultGst(k))); });
          refresh();
        });
        $f.on('change', '[name=settle]', function () {
          if ($(this).val() === 'now' && !$('#f_paidNow').val()) $('#f_paidNow').val(T.totals(readLines()).total || '');
          refresh();
        });
        $f.on('input change', 'input, select', refresh);
        refresh();
        $f.validate({
          rules: {
            paidNow: { required: true, number: true, positive: true, custom: { fn: function (v) { return Number(v) > T.totals(readLines()).total + 0.005 ? 'Cannot be more than the total.' : true; } } },
            bankId: { required: function () { return PP.modeNeedsBank($('#f_mode').val()); } },
            billDate: { custom: { fn: function (v) { return v && v > $('#f_date').val() ? 'Bill date cannot be after the purchase date.' : true; } } }
          },
          submitHandler: function () {
            if (!PP.Auth.check(perm + '.manage', 'save ' + (isSale ? 'sales invoices' : 'purchases'))) return false;
            var lines = readLines();
            if (lines.some(function (l) { return !l.key || !(l.qty > 0) || !(l.rate > 0); })) { PP.toast('Choose an item and enter quantity and rate on every line.', 'danger'); return false; }
            var keys = lines.map(function (l) { return l.key; });
            if (keys.some(function (k, i) { return keys.indexOf(k) !== i; })) { PP.toast('Each item can be listed once. Add the quantities together.', 'danger'); return false; }
            var bad = lines.filter(function (l) { return S.isSheet(S.parseKey(l.key).categoryId) && l.qty % 1; })[0];
            if (bad) { PP.toast('Plywood is sold in whole sheets.', 'danger'); return false; }
            if (isSale) {
              var short = lines.filter(function (l) { return l.qty > S.balance(l.key, null, rec && rec.id) + 1e-9; })[0];
              if (short) { PP.toast('Not enough ' + itemName(short.key) + ' in stock (' + qtyText(S.balance(short.key, null, rec && rec.id), short.key) + ').', 'danger'); return false; }
            } else if (rec) {
              // lowering a purchase must not leave stock that was already used below zero
              var under = (rec.lines || []).filter(function (o) {
                var now = lines.filter(function (l) { return l.key === o.key; })[0];
                return S.balance(o.key) - o.qty + (now ? now.qty : 0) < -1e-9;
              })[0];
              if (under) { PP.toast(itemName(under.key) + ' from this purchase has already been used. Reduce that first.', 'danger'); return false; }
            }
            var tt = T.totals(lines), now = $('[name=settle]:checked').val() === 'now';
            var out = { date: $('#f_date').val(), partyId: $('#f_partyId').val(), vehicleNo: $('#f_vehicleNo').val().trim().toUpperCase(), remarks: $('#f_remarks').val(),
              lines: lines, taxable: tt.taxable, gst: tt.gst, total: tt.total, interState: PP.Gst.isInterState($('#f_partyId').val()),
              paidNow: now ? PP.round2($('#f_paidNow').val()) : 0, mode: now ? $('#f_mode').val() : null, bankId: now && PP.modeNeedsBank($('#f_mode').val()) ? $('#f_bankId').val() : null };
            if (!isSale) $.extend(out, { billNo: $('#f_billNo').val().trim(), billDate: $('#f_billDate').val(), wbSlipNo: $('#f_wbSlipNo').val().trim() });
            var saved = rec ? DB.update(K.coll, rec.id, out)
              : DB.insert(K.coll, $.extend(out, { number: PP.nextNumber(K.prefix, out.date, K.coll, 'number'), createdBy: PP.Auth.user().id, createdByName: PP.Auth.user().name }));
            T.post(kind, saved);
            PP.go(K.page + '?view=' + saved.id, saved.number + ' saved · ' + PP.fmt.money(saved.total) + '.');
            return false;
          }
        });
      },

      /* ---------------- view / print ---------------- */
      view: function (d) {
        var $p = $('#pp-page');
        if (!d) { $p.html(notFound(title, back)); return; }
        var can = PP.Auth.can(perm + '.manage'), own = PP.Company.current(), party = DB.get('parties', d.partyId) || {}, sp = gstSplit(d);
        var owes = PP.round2(d.total - (d.paidNow || 0));
        $p.html(PP.pageHeader({ title: d.number, subtitle: (isSale ? 'Sales invoice' : 'Purchase') + ' · ' + PP.fmt.date(d.date) + ' · ' + PP.esc(party.name || ''), crumbs: crumbs.concat([{ label: d.number }]),
          actions: '<button class="btn btn-light" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' +
            (owes > 0 && PP.Auth.can('accounts.manage') ? '<a class="btn btn-light" href="' + PP.url('accounts/' + (isSale ? 'receipts' : 'payments') + '.html?action=new&party=' + d.partyId) + '"><i class="bi bi-cash-coin"></i> ' + (isSale ? 'Record receipt' : 'Record payment') + '</a>' : '') +
            (can ? '<a class="btn btn-light" href="?action=edit&id=' + d.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') }));
        var rows = (d.lines || []).map(function (l, i) {
          var c = T.calcLine(l), cat = S.parseKey(l.key).categoryId;
          return '<tr><td>' + (i + 1) + '</td><td>' + PP.esc(itemName(l.key)) + '</td><td>' + PP.esc(l.hsn || '') + '</td><td class="text-end">' + qtyText(l.qty, l.key) + '</td>' +
            '<td class="text-end">' + PP.fmt.money(l.rate) + '/' + S.unitShort(cat) + '</td><td class="text-end">' + PP.fmt.money(c.taxable) + '</td><td class="text-end">' + l.gstRate + '%</td><td class="text-end">' + PP.fmt.money(c.gst) + '</td><td class="text-end fw-semibold">' + PP.fmt.money(c.amount) + '</td></tr>';
        }).join('');
        var bank = PP.modeNeedsBank(d.mode) ? DB.get('banks', d.bankId) : null;
        $p.append('<div class="pp-paper trade-doc-wrap"><div class="slip-doc trade-doc">' +
          '<div class="slip-head"><div class="slip-brand"><span class="pp-logo"><i class="bi bi-layers-fill"></i></span><div><div class="slip-brand-name">' + PP.esc(own.name || 'PlywoodPro') + '</div>' +
          '<div class="slip-brand-sub">' + PP.esc(own.address || '') + (own.gstin ? '<br>GSTIN ' + PP.esc(own.gstin) : '') + '</div></div></div>' +
          '<div class="slip-no"><div class="lbl">' + (isSale ? (own.gstin ? 'Tax Invoice' : 'Bill of Sale') : 'Purchase Entry') + '</div><div class="val">' + PP.esc(d.number) + '</div><div class="small">' + PP.fmt.date(d.date) + '</div></div></div>' +
          '<div class="trade-parties"><div><div class="lbl">' + (isSale ? 'Bill to' : 'Supplier') + '</div><div class="fw-semibold">' + PP.esc(party.name || '') + '</div><div class="small">' + PP.esc(party.address || '') +
          (party.phone ? '<br>Ph ' + PP.esc(party.phone) : '') + (party.gstin ? '<br>GSTIN ' + PP.esc(party.gstin) : '') + '</div></div>' +
          '<div><div class="lbl">Details</div><div class="small">' + (party.gstin ? 'Place of supply: ' + PP.esc(stateOf(party.gstin)) + '<br>' : '') +
          (d.billNo ? 'Supplier bill: ' + PP.esc(d.billNo) + (d.billDate ? ' dated ' + PP.fmt.date(d.billDate) : '') + '<br>' : '') +
          (d.wbSlipNo ? 'Weighbridge slip: ' + PP.esc(d.wbSlipNo) + '<br>' : '') + (d.vehicleNo ? 'Vehicle: ' + PP.esc(d.vehicleNo) + '<br>' : '') +
          (d.remarks ? PP.esc(d.remarks) : '') + '</div></div></div>' +
          '<div class="table-responsive"><table class="trade-lines"><thead><tr><th>#</th><th>Item</th><th>HSN</th><th class="text-end">Qty</th><th class="text-end">Rate</th><th class="text-end">Taxable</th><th class="text-end">GST</th><th class="text-end">GST amt</th><th class="text-end">Amount</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
          '<div class="trade-foot"><div class="small"><b>In words:</b> ' + PP.esc(PP.amountInWords(d.total)) + '<div class="mt-2">' +
          (d.paidNow ? (isSale ? 'Received ' : 'Paid ') + PP.fmt.money(d.paidNow) + ' by ' + PP.esc(d.mode) + (bank ? ' (' + PP.esc(bank.bankName) + ')' : '') + (owes > 0 ? ' · balance ' + PP.fmt.money(owes) + ' on credit' : '') : 'On credit') + '</div></div>' +
          '<table class="slip-table trade-totals"><tr><th>Taxable value</th><td>' + PP.fmt.money(d.taxable) + '</td></tr>' +
          (sp.inter ? '<tr><th>IGST</th><td>' + PP.fmt.money(sp.igst) + '</td></tr>' : '<tr><th>CGST</th><td>' + PP.fmt.money(sp.cgst) + '</td></tr><tr><th>SGST</th><td>' + PP.fmt.money(sp.sgst) + '</td></tr>') +
          '<tr class="em"><th>Total</th><td>' + PP.fmt.money(d.total) + '</td></tr></table></div>' +
          '<div class="slip-signs"><div>Prepared by · ' + PP.esc(d.createdByName || '') + '</div><div>' + (isSale ? 'Customer' : 'Checked by') + '</div><div>Authorised Signatory</div></div>' +
          '<div class="slip-foot"><span>Computer-generated ' + (isSale ? 'invoice' : 'purchase entry') + '</span><span>PlywoodPro</span></div></div></div>');
        $('#printBtn').on('click', function () { window.print(); });
        $('#delBtn').on('click', function () {
          if (!PP.Auth.check(perm + '.manage', 'delete')) return;
          if (!isSale) {
            var used = (d.lines || []).filter(function (l) { return S.balance(l.key) - l.qty < -1e-9; })[0];
            if (used) { PP.toast(itemName(used.key) + ' from this purchase has already been used or sold. It cannot be deleted.', 'warning'); return; }
          }
          PP.confirmInline($(this), { text: 'Delete ' + d.number + '? Stock and accounts will be reversed.', onConfirm: function () {
            T.unpost(kind, d.id); DB.remove(K.coll, d.id);
            PP.go(K.page, d.number + ' deleted. Stock and accounts reversed.');
          } });
        });
      }
    };
  }

  PP.pages.sales = makePage('sale');
  PP.pages.purchases = makePage('purchase');
})(window.PP, jQuery);
