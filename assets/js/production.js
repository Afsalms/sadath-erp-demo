/* ==========================================================================
   PlywoodPro – production.js
   Production screens (posting lives in stock.js → PP.Production):
     • Plywood BOM        – per plywood product (grade × size × thickness):
                            veneer sq ft, resin kg, waste %, labour and other
                            expenses per board.
     • Veneer BOM         – per veneer type: log used, sq ft per ton of logs,
                            by-products (waste kg and short core sq ft per ton),
                            labour and other expenses per sq ft.
     • Resin BOM          – per batch: chemicals in (kg), resin kg out,
                            labour and other expenses per batch.
     • Veneer production  – logs out → veneer + by-products in.
     • Plywood production – several products in one entry (BOM × boards).
     • Resin production   – several recipes in one entry (BOM × batches).
     • Dryer log          – date & time, employees, steam reading + photo.
   Records: boms, veneerBoms, resinBoms (shared); productions, dryerLogs (per company).
   ========================================================================== */
(function (PP, $) {
  'use strict';
  var DB = PP.DB, S = PP.Stock, P = PP.Production;

  /* ---------------- small helpers ---------------- */
  function catId(code) { var c = DB.all('categories').filter(function (x) { return x.code === code; })[0]; return c ? c.id : null; }
  function subs(code, include) {
    var id = catId(code);
    return DB.where('subcategories', function (s) { return s.categoryId === id && (s.status === 'Active' || s.id === include); })
      .sort(function (a, b) { return a.name.localeCompare(b.name); });
  }
  function opt(list, sel, placeholder) {
    return (placeholder !== false ? '<option value="">' + PP.esc(placeholder || 'Select…') + '</option>' : '') +
      list.map(function (o) { return '<option value="' + PP.esc(o.value) + '"' + (String(o.value) === String(sel) ? ' selected' : '') + '>' + PP.esc(o.label) + '</option>'; }).join('');
  }
  function subOpts(code, sel) { return subs(code, sel).map(function (s) { return { value: s.id, label: s.name }; }); }
  function sizeOpts(sel) { return PP.options('sizes', { include: sel }); }
  function thkOpts(sel) { return PP.options('thicknesses', { include: sel }).sort(function (a, b) { return (DB.get('thicknesses', a.value) || {}).mm - (DB.get('thicknesses', b.value) || {}).mm; }); }
  function notFound(what, back) {
    return '<div class="card pp-card">' + PP.emptyHtml({ icon: 'question-circle', title: what + ' not found', text: 'It may have been deleted.', action: '<a class="btn btn-primary" href="' + back + '">Back</a>' }) + '</div>';
  }
  function resinKey(b) { return S.key(catId('RESIN'), b.resinSubId || null); }
  function lineLabel(l) { return S.labelOf(P.lineKey(l)).replace(/^Veneer · /, ''); }
  function totalSheets(b) { return PP.round2((b.lines || []).reduce(function (s, l) { return s + Number(l.qty || 0); }, 0)); }
  function sqft(n) { n = PP.round2(n || 0); return PP.fmt.num(n, n % 1 ? 2 : 0) + ' sq ft'; }
  function money4(n) { return '₹' + PP.fmt.num(n, 2); }
  /** Sheets / sq ft through the stock formatter, kg with up to 2 decimals. */
  function qtyText(n, cat) { return S.isSheet(cat) || S.isSqft(cat) ? S.fmtQty(n, cat) : PP.fmt.num(n, 2) + ' kg'; }
  function sum(list, f) { return (list || []).reduce(function (s, l) { return s + Number(l[f || 'qty'] || 0); }, 0); }
  function labourOf(b) { return Number(b.labour !== undefined ? b.labour : b.otherCost) || 0; }
  function stickyCard(title, id, icon) {
    return '<div class="card pp-card" style="position:sticky;top:76px"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-' + (icon || 'calculator') + '"></i></span><h2>' + title + '</h2></div><div class="card-body" id="' + id + '"></div></div>';
  }
  function listToolbar(ph) {
    return '<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100"><div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="' + ph + '"></div></div>' +
      '<div><label class="form-label" for="fst">Status</label><select class="form-select" id="fst"><option value="">All</option><option>Active</option><option>Inactive</option></select></div></div></div><div id="tbl"></div></div>';
  }
  function viewButtons(can, id) {
    return '<a class="btn btn-sm btn-light" href="?id=' + id + '"><i class="bi bi-eye"></i> View</a>' + (can ? ' <a class="btn btn-sm btn-light" href="?action=edit&id=' + id + '"><i class="bi bi-pencil"></i> Edit</a>' : '');
  }

  /* ---------------- "other expenses" lines (name + amount per unit) ---------------- */
  function expenseRow(e) {
    return '<div class="row g-2 align-items-end js-exp mb-2"><div class="col-7"><input class="form-control form-control-sm js-exp-name" placeholder="e.g. Electricity, Diesel, Hot press" maxlength="40" value="' + PP.esc(e.name || '') + '" aria-label="Expense name"></div>' +
      '<div class="col-3"><input class="form-control form-control-sm pp-num js-exp-amt" type="number" min="0" step="0.01" placeholder="₹" value="' + PP.esc(e.amount === undefined ? '' : e.amount) + '" aria-label="Amount"></div>' +
      '<div class="col-2"><button class="btn btn-sm btn-light border w-100 js-exp-del" type="button" aria-label="Remove expense"><i class="bi bi-x-lg"></i></button></div></div>';
  }
  function expensesCard(title, list, per) {
    return '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-receipt"></i></span><h2>' + title + '</h2>' +
      '<button class="btn btn-sm btn-light border ms-auto js-exp-add" type="button"><i class="bi bi-plus-lg"></i> Add expense</button></div>' +
      '<div class="card-body"><div class="small text-muted mb-2">Named costs ' + per + ', e.g. electricity, diesel, maintenance. Leave empty if none.</div><div class="js-exp-list">' + (list || []).map(expenseRow).join('') + '</div></div></div>';
  }
  function readExpenses() {
    return $('.js-exp').map(function () {
      return { name: $(this).find('.js-exp-name').val().trim(), amount: PP.round2(Number($(this).find('.js-exp-amt').val()) || 0) };
    }).get().filter(function (e) { return e.name || e.amount; });
  }
  function bindExpenses($f, onChange) {
    $f.on('click', '.js-exp-add', function () { $('.js-exp-list').append(expenseRow({})); $('.js-exp-name').last().trigger('focus'); onChange(); });
    $f.on('click', '.js-exp-del', function () { $(this).closest('.js-exp').remove(); onChange(); });
  }
  function expensesOk(list) {
    if (list.some(function (e) { return !e.name; })) { PP.toast('Give every other expense a name.', 'danger'); return false; }
    return true;
  }
  function expenseRows(list, unit) {
    return (list || []).map(function (e) { return '<dt>' + PP.esc(e.name) + '</dt><dd class="text-end pp-num">' + money4(e.amount) + (unit ? ' / ' + unit : '') + '</dd>'; }).join('');
  }

  /* ===================================================================
     PLYWOOD BOM
     =================================================================== */
  function bomMaterialCost(b) {
    var c = (b.lines || []).reduce(function (s, l) { return s + Number(l.qty || 0) * S.avgCost(P.lineKey(l)); }, 0);
    return c + Number(b.resinKg || 0) * S.avgCost(resinKey(b));
  }
  function bomCostPerBoard(b) { return PP.round2(bomMaterialCost(b) * (1 + Number(b.wastePct || 0) / 100) + P.extraPerUnit(b)); }

  PP.pages.bom = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get('boms', PP.qs('id')), true);
      else if (PP.qs('id')) this.view(DB.get('boms', PP.qs('id')));
      else this.list();
    },
    list: function () {
      var can = PP.Auth.can('production.manage'), $p = $('#pp-page');
      $p.html(PP.pageHeader({ title: 'Plywood BOM', crumbs: [{ label: 'Production' }, { label: 'Plywood BOM' }],
        subtitle: 'What one plywood board uses: veneer (sq ft), resin, a waste allowance, labour and other expenses. Plywood production takes stock out using these.',
        actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> New BOM</a>' : '' }));
      $p.append(listToolbar('Grade, size or thickness'));
      var t = new PP.Table($('#tbl'), { pageSize: 15, empty: { icon: 'diagram-3', title: 'No BOMs yet', text: can ? 'Create a BOM for each plywood product you make.' : 'Nothing matches.',
        action: can ? '<a class="btn btn-primary btn-sm" href="?action=new"><i class="bi bi-plus-lg"></i> New BOM</a>' : '' }, columns: [
        { label: 'Product', primary: true, render: function (b) { return '<a class="fw-semibold" href="?id=' + b.id + '">' + PP.esc(P.bomName(b)) + '</a>'; } },
        { label: 'Veneer per board', render: function (b) { return '<span class="small">' + (b.lines || []).map(function (l) { return sqft(l.qty) + ' ' + PP.esc(lineLabel(l)); }).join('<br>') + '</span>'; } },
        { label: 'Resin', cls: 'text-end pp-num', render: function (b) { return PP.fmt.num(b.resinKg, 2) + ' kg'; } },
        { label: 'Labour + other', cls: 'text-end pp-num', render: function (b) { return PP.fmt.money(P.extraPerUnit(b)); } },
        { label: 'Waste', cls: 'text-end pp-num', render: function (b) { return PP.fmt.num(b.wastePct, 1) + '%'; } },
        { label: 'Est. cost / board', cls: 'text-end pp-num fw-semibold', render: function (b) { return PP.fmt.money(bomCostPerBoard(b)); } },
        { label: 'Status', render: function (b) { return PP.statusBadge(b.status); } },
        { label: '', actions: true, render: function (b) { return viewButtons(can, b.id); } }
      ] });
      function apply() {
        var q = $('#q').val().trim(), st = $('#fst').val();
        t.setRows(DB.all('boms').filter(function (b) { return (!st || b.status === st) && PP.matches(q, [P.bomName(b)]); })
          .sort(function (a, b) { return P.bomName(a).localeCompare(P.bomName(b)); }));
      }
      $p.on('input change', '#q, #fst', apply);
      apply();
    },

    form: function (rec, editing) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('production.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && !rec) { $p.html(notFound('BOM', 'bom.html')); return; }
      var b = rec || { lines: [{ qty: 64 }, { qty: '' }], resinKg: '', labour: '', expenses: [], wastePct: 3, status: 'Active' };
      var title = rec ? 'Edit Plywood BOM' : 'New Plywood BOM';
      var grades = subOpts('PLYWOOD', b.subcategoryId), resins = subOpts('RESIN', b.resinSubId);
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Production' }, { label: 'Plywood BOM', href: 'production/bom.html' }, { label: title }] }));
      $p.append('<form id="bomForm" novalidate><div class="row g-3"><div class="col-xl-8">' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-layers"></i></span><h2>Plywood product</h2></div><div class="card-body"><div class="row g-3">' +
        (grades.length ? PP.field({ name: 'subcategoryId', label: 'Grade', type: 'select', required: true, col: 'col-md-4', options: grades, help: 'Plywood subcategories' }, b.subcategoryId) : '') +
        PP.field({ name: 'sizeId', label: 'Size', type: 'select', required: true, col: grades.length ? 'col-md-4' : 'col-md-6', options: sizeOpts(b.sizeId) }, b.sizeId) +
        PP.field({ name: 'thicknessId', label: 'Thickness', type: 'select', required: true, col: grades.length ? 'col-md-4' : 'col-md-6', options: thkOpts(b.thicknessId) }, b.thicknessId) +
        '</div></div></div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-stack"></i></span><h2>Veneer per board (sq ft)</h2>' +
        '<button class="btn btn-sm btn-light border ms-auto" type="button" id="addLine"><i class="bi bi-plus-lg"></i> Add veneer</button></div><div class="card-body" id="lines"></div></div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-droplet"></i></span><h2>Resin, waste &amp; labour per board</h2></div><div class="card-body"><div class="row g-3">' +
        (resins.length ? PP.field({ name: 'resinSubId', label: 'Resin type', type: 'select', required: true, col: 'col-md-3', options: resins }, b.resinSubId) : '') +
        PP.field({ name: 'resinKg', label: 'Resin / glue (kg)', type: 'number', required: true, col: resins.length ? 'col-md-3' : 'col-md-4', min: 0, step: '0.01', placeholder: 'e.g. 3.2' }, b.resinKg) +
        PP.field({ name: 'wastePct', label: 'Expected waste %', type: 'number', required: true, col: resins.length ? 'col-md-3' : 'col-md-4', min: 0, step: '0.1', placeholder: 'e.g. 3', help: 'Extra veneer and resin allowed for' }, b.wastePct) +
        PP.field({ name: 'labour', label: 'Labour (₹ per board)', type: 'money', required: true, col: resins.length ? 'col-md-3' : 'col-md-4', placeholder: 'e.g. 60' }, labourOf(b) || (rec ? 0 : '')) +
        '</div></div></div>' +
        expensesCard('Other expenses per board', b.expenses, 'per board') +
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'status', label: 'Status', type: 'radio', options: ['Active', 'Inactive'], required: true, col: 'col-md-6' }, b.status) +
        PP.field({ name: 'remarks', label: 'Notes (optional)', type: 'textarea', col: 'col-md-6', placeholder: 'e.g. Phenol bonded, 2 face + 11 core' }, b.remarks) +
        '</div></div></div></div>' +
        '<div class="col-xl-4">' + stickyCard('Cost per board', 'bomCost') + '</div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?id=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save BOM</button></div></form>');

      var vs = subs('VENEER');
      var defSub = [vs.filter(function (x) { return /0\.5mm$/.test(x.name); })[0], vs.filter(function (x) { return /1\.6mm$/.test(x.name); })[0]];
      var n = 0;
      function lineHtml(l) {
        var i = n++;
        return '<div class="row g-2 align-items-end js-line mb-2"><div class="col-sm-8"><label class="form-label small">Veneer type</label><select class="form-select js-sub" name="line_sub_' + i + '" required>' +
          opt(subOpts('VENEER', l.subcategoryId), l.subcategoryId || (!rec && defSub[i] ? defSub[i].id : ''), 'Choose veneer…') + '</select></div>' +
          '<div class="col-8 col-sm-3"><label class="form-label small">Sq ft</label><input class="form-control pp-num js-qty" type="number" min="0.01" step="0.01" name="line_qty_' + i + '" value="' + PP.esc(l.qty) + '" required placeholder="e.g. 64"></div>' +
          '<div class="col-4 col-sm-1"><button class="btn btn-light border w-100 js-del-line" type="button" aria-label="Remove veneer line"><i class="bi bi-x-lg"></i></button></div></div>';
      }
      (b.lines || []).forEach(function (l) { $('#lines').append(lineHtml(l)); });
      function current() {
        return { lines: $('#lines .js-line').map(function () { return { subcategoryId: $(this).find('.js-sub').val(), qty: PP.round2(Number($(this).find('.js-qty').val()) || 0) }; }).get(),
          resinKg: Number($('#f_resinKg').val()) || 0, resinSubId: $('#f_resinSubId').val() || null, labour: Number($('#f_labour').val()) || 0,
          expenses: readExpenses(), wastePct: Number($('#f_wastePct').val()) || 0 };
      }
      function cost() {
        var c = current(), rows = '';
        c.lines.forEach(function (l) {
          if (!l.subcategoryId) return;
          var r = S.avgCost(P.lineKey(l));
          rows += '<dt>' + sqft(l.qty) + ' ' + PP.esc(lineLabel(l)) + '</dt><dd class="text-end pp-num">' + (r ? PP.fmt.money(l.qty * r) : '<span class="text-muted" title="No stock cost yet">—</span>') + '</dd>';
        });
        var rr = S.avgCost(resinKey(c));
        rows += '<dt>Resin ' + PP.fmt.num(c.resinKg, 2) + ' kg</dt><dd class="text-end pp-num">' + (rr ? PP.fmt.money(c.resinKg * rr) : '<span class="text-muted">—</span>') + '</dd>';
        var mat = bomMaterialCost(c), waste = mat * c.wastePct / 100;
        $('#bomCost').html('<dl class="pp-dl small mb-2">' + rows + '<dt>Waste allowance ' + PP.fmt.num(c.wastePct, 1) + '%</dt><dd class="text-end pp-num">' + PP.fmt.money(waste) + '</dd>' +
          '<dt>Labour</dt><dd class="text-end pp-num">' + PP.fmt.money(c.labour) + '</dd>' + expenseRows(c.expenses) + '</dl>' +
          '<div class="pp-calc"><div class="pp-calc-label">Estimated cost per board</div><div class="pp-calc-value">' + PP.fmt.money(mat + waste + P.extraPerUnit(c)) + '</div>' +
          '<div class="pp-calc-formula">' + sqft(totalSheets(c)) + ' of veneer · at today\'s average stock costs</div></div>');
      }
      var $f = $('#bomForm');
      $('#addLine').on('click', function () { $('#lines').append(lineHtml({ qty: '' })); cost(); });
      $f.on('click', '.js-del-line', function () {
        if ($('#lines .js-line').length === 1) { PP.toast('A BOM needs at least one veneer line.', 'warning'); return; }
        $(this).closest('.js-line').remove(); cost();
      });
      bindExpenses($f, cost);
      $f.on('input change', 'input, select', cost);
      cost();
      $f.validate({
        rules: {
          resinKg: { required: true, number: true, nonNegative: true },
          labour: { required: true, number: true, nonNegative: true },
          wastePct: { required: true, number: true, nonNegative: true, max: 50 },
          thicknessId: { required: true, custom: { fn: function () {
            var g = $('#f_subcategoryId').val() || null, sz = $('#f_sizeId').val(), th = $('#f_thicknessId').val();
            if (!sz || !th) return true;
            var dup = DB.where('boms', function (x) { return x.id !== (rec && rec.id) && x.status === 'Active' && (x.subcategoryId || null) === g && x.sizeId === sz && x.thicknessId === th; })[0];
            return dup ? 'An active BOM for ' + P.bomName(dup) + ' already exists.' : true;
          } } }
        },
        submitHandler: function () {
          if (!PP.Auth.check('production.manage', 'save BOMs')) return false;
          var c = current();
          if (!c.lines.length || c.lines.some(function (l) { return !l.subcategoryId || !(l.qty > 0); })) { PP.toast('Choose a veneer type and enter the sq ft on every veneer line.', 'danger'); return false; }
          var ids = c.lines.map(function (l) { return l.subcategoryId; });
          if (ids.some(function (x, i) { return ids.indexOf(x) !== i; })) { PP.toast('Each veneer type can be listed once. Add the sq ft together.', 'danger'); return false; }
          if (!expensesOk(c.expenses)) return false;
          var out = { subcategoryId: $('#f_subcategoryId').val() || null, sizeId: $('#f_sizeId').val(), thicknessId: $('#f_thicknessId').val(), lines: c.lines,
            resinSubId: c.resinSubId, resinKg: PP.round2(c.resinKg), labour: PP.round2(c.labour), expenses: c.expenses, wastePct: PP.round2(c.wastePct),
            status: $('[name=status]:checked').val(), remarks: $('#f_remarks').val() };
          out.otherCost = P.extraPerUnit(out);
          out.name = P.bomName(out);
          var saved = rec ? DB.update('boms', rec.id, out) : DB.insert('boms', out);
          PP.go('production/bom.html?id=' + saved.id, 'BOM for ' + saved.name + ' saved.');
          return false;
        }
      });
    },

    view: function (b) {
      var $p = $('#pp-page');
      if (!b) { $p.html(notFound('BOM', 'bom.html')); return; }
      var can = PP.Auth.can('production.manage');
      var used = DB.raw('productions').filter(function (x) { return (x.items || []).some(function (it) { return it.bomId === b.id; }); }).length;
      $p.html(PP.pageHeader({ title: P.bomName(b), subtitle: 'Plywood BOM · ' + PP.statusBadge(b.status),
        crumbs: [{ label: 'Production' }, { label: 'Plywood BOM', href: 'production/bom.html' }, { label: P.bomName(b) }],
        actions: (can && b.status === 'Active' ? '<a class="btn btn-primary" href="plywood.html?action=new&bom=' + b.id + '"><i class="bi bi-plus-lg"></i> Record production</a>' : '') +
          (can ? '<a class="btn btn-light" href="?action=edit&id=' + b.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') }));
      var mat = bomMaterialCost(b), waste = mat * b.wastePct / 100;
      $p.append('<div class="row g-3"><div class="col-lg-7"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-stack"></i></span><h2>Per board</h2></div>' +
        '<div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><thead><tr><th>Material</th><th class="text-end">Qty</th><th class="text-end">Avg cost</th><th class="text-end">Amount</th><th class="text-end">In stock</th></tr></thead><tbody>' +
        (b.lines || []).map(function (l) {
          var k = P.lineKey(l), r = S.avgCost(k);
          return '<tr><td class="td-primary">Veneer · ' + PP.esc(lineLabel(l)) + '</td><td class="text-end pp-num" data-label="Qty">' + sqft(l.qty) + '</td><td class="text-end pp-num" data-label="Avg cost">' + (r ? money4(r) : '—') + '</td>' +
            '<td class="text-end pp-num" data-label="Amount">' + PP.fmt.money(l.qty * r) + '</td><td class="text-end pp-num" data-label="In stock">' + S.fmtQty(S.balance(k), P.veneerCat()) + '</td></tr>';
        }).join('') +
        '<tr><td class="td-primary">' + PP.esc(S.labelOf(resinKey(b))) + '</td><td class="text-end pp-num" data-label="Qty">' + PP.fmt.num(b.resinKg, 2) + ' kg</td><td class="text-end pp-num" data-label="Avg cost">' + (S.avgCost(resinKey(b)) ? PP.fmt.money(S.avgCost(resinKey(b))) : '—') + '</td>' +
        '<td class="text-end pp-num" data-label="Amount">' + PP.fmt.money(b.resinKg * S.avgCost(resinKey(b))) + '</td><td class="text-end pp-num" data-label="In stock">' + PP.fmt.kg(S.balance(resinKey(b))) + '</td></tr>' +
        '</tbody><tfoot><tr><td colspan="3" class="td-primary">Materials</td><td class="text-end pp-num" data-label="Materials">' + PP.fmt.money(mat) + '</td><td class="td-empty-mobile"></td></tr></tfoot></table></div></div></div>' +
        '<div class="col-lg-5"><div class="card pp-card"><div class="card-body"><dl class="pp-dl">' +
        '<dt>Product</dt><dd>' + PP.esc(S.labelOf(P.bomOutputKey(b))) + '</dd><dt>Veneer</dt><dd>' + sqft(totalSheets(b)) + ' per board</dd>' +
        '<dt>Materials</dt><dd class="pp-num">' + PP.fmt.money(mat) + '</dd><dt>Waste ' + PP.fmt.num(b.wastePct, 1) + '%</dt><dd class="pp-num">' + PP.fmt.money(waste) + '</dd>' +
        '<dt>Labour</dt><dd class="pp-num">' + PP.fmt.money(labourOf(b)) + '</dd>' + expenseRows(b.expenses) +
        '<dt class="fw-bold text-body">Cost per board</dt><dd class="pp-num fw-bold">' + PP.fmt.money(bomCostPerBoard(b)) + '</dd>' +
        '<dt>Plywood in stock</dt><dd>' + S.fmtQty(S.balance(P.bomOutputKey(b)), P.plywoodCat()) + '</dd><dt>Used in</dt><dd>' + used + ' production entr' + (used === 1 ? 'y' : 'ies') + '</dd>' +
        (b.remarks ? '<dt>Notes</dt><dd>' + PP.esc(b.remarks) + '</dd>' : '') + '</dl><p class="small text-muted mb-0 mt-2">Costs use today\'s average stock costs, so they change as purchase and production costs change.</p></div></div></div></div>');
      $('#delBtn').on('click', function () {
        if (!PP.Auth.check('production.manage', 'delete BOMs')) return;
        if (used) { PP.toast('This BOM has been used in production. Mark it Inactive instead.', 'warning'); return; }
        PP.confirmInline($(this), { text: 'Delete this BOM?', onConfirm: function () { DB.remove('boms', b.id); PP.go('production/bom.html', 'BOM deleted.'); } });
      });
    }
  };

  /* ===================================================================
     VENEER BOM: per veneer type — log used, sq ft per ton, by-products
     (waste kg and short core sq ft per ton), labour + other expenses per sq ft.
     =================================================================== */
  function logItems(include) {
    var cats = ['WOOD', 'UNSIZE'].map(catId).filter(Boolean);
    return S.items().filter(function (i) { return cats.indexOf(i.categoryId) !== -1 && (i.active || i.key === include); });
  }
  /** kg of logs for one sq ft of veneer = 1000 ÷ (sq ft per ton). */
  function kgPerSqft(v, date) { var r = v.versions ? P.sqftOn(v, date) : Number(v.sqftPerTon); return r > 0 ? 1000 / r : 0; }
  function vbomCost(v) { return Number(kgPerSqft(v) * S.avgCost(P.vbomLogKey(v)) + P.extraPerUnit(v)); }
  function vbomName(v) { var s = DB.get('subcategories', v.subcategoryId); return s ? s.name : '?'; }

  PP.pages.veneerBom = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get('veneerBoms', PP.qs('id')), true);
      else if (PP.qs('id')) this.view(DB.get('veneerBoms', PP.qs('id')));
      else this.list();
    },
    list: function () {
      var can = PP.Auth.can('production.manage'), $p = $('#pp-page');
      $p.html(PP.pageHeader({ title: 'Veneer BOM', crumbs: [{ label: 'Production' }, { label: 'Veneer BOM' }],
        subtitle: 'Per ton of logs: how many sq ft of veneer, how much waste and short core come out; plus labour and other expenses per sq ft.',
        actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> New veneer BOM</a>' : '' }));
      $p.append(listToolbar('Veneer type or log'));
      var t = new PP.Table($('#tbl'), { pageSize: 15, empty: { icon: 'diagram-3', title: 'No veneer BOMs yet', text: can ? 'Create one for each veneer type you peel.' : 'Nothing matches.',
        action: can ? '<a class="btn btn-primary btn-sm" href="?action=new"><i class="bi bi-plus-lg"></i> New veneer BOM</a>' : '' }, columns: [
        { label: 'Veneer type', primary: true, render: function (v) { return '<a class="fw-semibold" href="?id=' + v.id + '">' + PP.esc(vbomName(v)) + '</a>'; } },
        { label: 'Log used', render: function (v) { return PP.esc(S.labelOf(P.vbomLogKey(v))); } },
        { label: 'Sq ft / ton', cls: 'text-end pp-num fw-semibold', render: function (v) { return PP.fmt.num(v.sqftPerTon); } },
        { label: 'Waste / ton', cls: 'text-end pp-num', render: function (v) { return v.wasteKgPerTon ? PP.fmt.kg(v.wasteKgPerTon) : '—'; } },
        { label: 'Short core / ton', cls: 'text-end pp-num', render: function (v) { return v.shortCoreSqftPerTon ? sqft(v.shortCoreSqftPerTon) : '—'; } },
        { label: 'Labour + other / sq ft', cls: 'text-end pp-num', render: function (v) { return money4(P.extraPerUnit(v)); } },
        { label: 'Est. cost / sq ft', cls: 'text-end pp-num fw-semibold', render: function (v) { return money4(vbomCost(v)); } },
        { label: 'Status', render: function (v) { return PP.statusBadge(v.status); } },
        { label: '', actions: true, render: function (v) { return viewButtons(can, v.id); } }
      ] });
      function apply() {
        var q = $('#q').val().trim(), st = $('#fst').val();
        t.setRows(DB.all('veneerBoms').filter(function (v) { return (!st || v.status === st) && PP.matches(q, [vbomName(v), S.labelOf(P.vbomLogKey(v))]); })
          .sort(function (a, b) { return vbomName(a).localeCompare(vbomName(b)); }));
      }
      $p.on('input change', '#q, #fst', apply);
      apply();
    },
    form: function (rec, editing) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('production.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && !rec) { $p.html(notFound('Veneer BOM', 'veneer-bom.html')); return; }
      var v = rec || { subcategoryId: PP.qs('sub') || '', sqftPerTon: '', labour: '', expenses: [], wasteKgPerTon: '', shortCoreSqftPerTon: '', status: 'Active' };
      var title = rec ? 'Edit Veneer BOM' : 'New Veneer BOM';
      var types = subOpts('VENEER', v.subcategoryId), wastes = subOpts('WASTE', v.wasteSubId);
      var logKey = rec ? P.vbomLogKey(rec) : '';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Production' }, { label: 'Veneer BOM', href: 'production/veneer-bom.html' }, { label: title }] }));
      if (!types.length) {
        $p.append('<div class="card pp-card">' + PP.emptyHtml({ icon: 'layers', title: 'No veneer types yet', text: 'Add a Veneer subcategory (log, length and thickness) first.',
          action: '<a class="btn btn-primary" href="' + PP.url('masters/categories.html?action=new-sub&cat=' + catId('VENEER')) + '">Add veneer type</a>' }) + '</div>');
        return;
      }
      var defWaste = v.wasteSubId || (wastes[0] || {}).value;
      $p.append('<form id="vbForm" novalidate><div class="row g-3"><div class="col-xl-8">' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-tree"></i></span><h2>Veneer and logs</h2></div><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'subcategoryId', label: 'Veneer type', type: 'select', required: true, col: 'col-md-6', options: types, help: 'Veneer subcategories, e.g. Jungle-3feet-1.5mm' }, v.subcategoryId) +
        PP.field({ name: 'logKey', label: 'Log used', type: 'select', required: true, col: 'col-md-6', options: logItems(logKey).map(function (i) { return { value: i.key, label: i.label }; }), help: 'Filled in from the veneer type; change it if needed.' }, logKey) +
        PP.field({ name: 'sqftPerTon', label: 'Veneer: sq ft per ton', type: 'number', required: true, col: 'col-md-6', min: 1, step: '1', placeholder: 'e.g. 3000', attrs: ' inputmode="numeric"', help: 'Veneer you get from 1 ton (1,000 kg) of logs' }, v.sqftPerTon) +
        (rec ? PP.field({ name: 'effectiveFrom', label: 'New ratio applies from', type: 'date', col: 'col-md-6 js-eff', help: 'Production before this date keeps the old ratio.' }, PP.today()) : '') +
        '</div></div></div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-recycle"></i></span><h2>By-products per ton of logs</h2></div><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'wasteKgPerTon', label: 'Waste (kg per ton)', type: 'number', col: 'col-md-4', min: 0, step: '1', placeholder: 'e.g. 250', help: 'Goes into Waste stock' }, v.wasteKgPerTon) +
        (wastes.length ? PP.field({ name: 'wasteSubId', label: 'Waste item', type: 'select', col: 'col-md-4', options: wastes, placeholderOption: false }, defWaste) : '') +
        PP.field({ name: 'shortCoreSqftPerTon', label: 'Short core (sq ft per ton)', type: 'number', col: 'col-md-4', min: 0, step: '1', placeholder: 'e.g. 400', help: 'Goes into Core · Short Core stock' }, v.shortCoreSqftPerTon) +
        '<div class="col-12 small text-muted">By-products come into stock at no cost; the whole log cost stays with the veneer.</div>' +
        '</div></div></div>' +
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'labour', label: 'Labour (₹ per sq ft)', type: 'number', required: true, col: 'col-md-6', min: 0, step: '0.01', placeholder: 'e.g. 0.10' }, labourOf(v) || (rec ? 0 : '')) +
        '</div></div></div>' +
        expensesCard('Other expenses per sq ft', v.expenses, 'per sq ft of veneer') +
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'status', label: 'Status', type: 'radio', options: ['Active', 'Inactive'], required: true, col: 'col-md-6' }, v.status) +
        PP.field({ name: 'remarks', label: 'Notes (optional)', type: 'textarea', col: 'col-md-6', placeholder: 'e.g. Rotary peeler 1' }, v.remarks) +
        '</div></div></div></div><div class="col-xl-4">' + stickyCard('Cost per sq ft', 'vbCost') + '</div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?id=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save veneer BOM</button></div></form>');
      var wasteTouched = !!(rec && rec.wasteSubId);
      function fillLog() {
        var sc = DB.get('subcategories', $('#f_subcategoryId').val()), wood = catId('WOOD');
        if (sc && sc.logSubId && wood) { var k = S.key(wood, sc.logSubId); if ($('#f_logKey option[value="' + k + '"]').length) $('#f_logKey').val(k); }
        matchWaste();
      }
      /** Waste item defaults to the waste of the same wood as the log (Rubber log → Rubber waste). */
      function matchWaste() {
        if (wasteTouched) return;
        var log = DB.get('subcategories', S.parseKey($('#f_logKey').val() || '').subcategoryId);
        var hit = log && wastes.filter(function (w) { return w.label.toLowerCase() === log.name.toLowerCase(); })[0];
        if (hit) $('#f_wasteSubId').val(hit.value);
      }
      function current() {
        var lk = S.parseKey($('#f_logKey').val() || '');
        return { logCategoryId: lk.categoryId, logSubId: lk.subcategoryId, sqftPerTon: Number($('#f_sqftPerTon').val()) || 0, labour: Number($('#f_labour').val()) || 0, expenses: readExpenses(),
          wasteKgPerTon: Number($('#f_wasteKgPerTon').val()) || 0, shortCoreSqftPerTon: Number($('#f_shortCoreSqftPerTon').val()) || 0 };
      }
      function cost() {
        var c = current(), k = $('#f_logKey').val(), r = k ? S.avgCost(k) : 0, kg = kgPerSqft(c);
        $('#vbCost').html('<dl class="pp-dl small mb-2"><dt>Logs per sq ft</dt><dd class="text-end pp-num">' + PP.fmt.num(kg, 3) + ' kg</dd>' +
          '<dt>Log cost (' + (r ? PP.fmt.money(r) + '/kg' : 'no stock cost yet') + ')</dt><dd class="text-end pp-num">' + money4(kg * r) + '</dd>' +
          '<dt>Labour</dt><dd class="text-end pp-num">' + money4(c.labour) + '</dd>' + expenseRows(c.expenses) + '</dl>' +
          '<div class="pp-calc"><div class="pp-calc-label">Estimated cost per sq ft</div><div class="pp-calc-value">' + money4(kg * r + P.extraPerUnit(c)) + '</div>' +
          '<div class="pp-calc-formula">1 ton of logs → ' + PP.fmt.num(c.sqftPerTon) + ' sq ft veneer' + (c.wasteKgPerTon ? ' + ' + PP.fmt.kg(c.wasteKgPerTon) + ' waste' : '') +
          (c.shortCoreSqftPerTon ? ' + ' + sqft(c.shortCoreSqftPerTon) + ' short core' : '') + '</div></div>');
      }
      var $f = $('#vbForm');
      $f.on('change', '#f_subcategoryId', function () { fillLog(); cost(); });
      $f.on('change', '#f_logKey', function () { matchWaste(); });
      function effSync() { var ch = rec && Number($('#f_sqftPerTon').val()) !== Number(rec.sqftPerTon); $('.js-eff').toggle(!!ch); }
      $f.on('input change', '#f_sqftPerTon', effSync); effSync();
      $f.on('change', '#f_wasteSubId', function () { wasteTouched = true; });
      bindExpenses($f, cost);
      $f.on('input change', 'input, select', cost);
      if (!rec) fillLog();
      cost();
      $f.validate({
        rules: {
          sqftPerTon: { required: true, number: true, positive: true },
          labour: { required: true, number: true, nonNegative: true },
          wasteKgPerTon: { number: true, nonNegative: true, max: 1000 },
          shortCoreSqftPerTon: { number: true, nonNegative: true },
          subcategoryId: { required: true, custom: { fn: function (val) {
            var dup = DB.where('veneerBoms', function (x) { return x.id !== (rec && rec.id) && x.status === 'Active' && x.subcategoryId === val; })[0];
            return dup && $('[name=status]:checked').val() === 'Active' ? 'An active veneer BOM for this type already exists.' : true;
          } } }
        },
        submitHandler: function () {
          if (!PP.Auth.check('production.manage', 'save veneer BOMs')) return false;
          var c = current();
          if (!expensesOk(c.expenses)) return false;
          var out = $.extend(c, { subcategoryId: $('#f_subcategoryId').val(), labour: Number(c.labour.toFixed(4)), wasteSubId: $('#f_wasteSubId').val() || null,
            status: $('[name=status]:checked').val(), remarks: $('#f_remarks').val() });
          out.otherCost = P.extraPerUnit(out);
          out.name = vbomName(out);
          // ratio history: a change becomes a new version from its effective date
          var vs = rec && rec.versions ? rec.versions.slice() : [];
          if (!rec) vs = [{ from: '2000-01-01', sqftPerTon: out.sqftPerTon, by: PP.Auth.user().name, note: 'Starting ratio' }];
          else if (Number(out.sqftPerTon) !== Number(rec.sqftPerTon)) {
            if (!vs.length) vs.push({ from: '2000-01-01', sqftPerTon: Number(rec.sqftPerTon), note: 'Starting ratio' });
            var eff = $('#f_effectiveFrom').val() || PP.today();
            vs = vs.filter(function (x) { return x.from !== eff; });
            vs.push({ from: eff, sqftPerTon: out.sqftPerTon, by: PP.Auth.user().name, note: 'Edited by hand' });
          }
          out.versions = vs;
          if (vs.length) out.sqftPerTon = vs.slice().sort(function (x, y) { return x.from < y.from ? -1 : 1; }).pop().sqftPerTon;
          var saved = rec ? DB.update('veneerBoms', rec.id, out) : DB.insert('veneerBoms', out);
          PP.go('production/veneer-bom.html?id=' + saved.id, 'Veneer BOM for ' + saved.name + ' saved.');
          return false;
        }
      });
    },
    view: function (v) {
      var $p = $('#pp-page');
      if (!v) { $p.html(notFound('Veneer BOM', 'veneer-bom.html')); return; }
      var can = PP.Auth.can('production.manage'), lk = P.vbomLogKey(v), sub = DB.get('subcategories', v.subcategoryId) || {};
      var used = DB.raw('productions').filter(function (x) { return x.kind === 'veneer' && (x.outputs || []).some(function (o) { return o.veneerBomId === v.id; }); }).length;
      $p.html(PP.pageHeader({ title: vbomName(v), subtitle: 'Veneer BOM · ' + PP.statusBadge(v.status),
        crumbs: [{ label: 'Production' }, { label: 'Veneer BOM', href: 'production/veneer-bom.html' }, { label: vbomName(v) }],
        actions: (can && v.status === 'Active' ? '<a class="btn btn-primary" href="veneer.html?action=new&sub=' + v.subcategoryId + '"><i class="bi bi-plus-lg"></i> Record veneer production</a>' : '') +
          (can ? '<a class="btn btn-light" href="?action=edit&id=' + v.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') }));
      var r = S.avgCost(lk);
      $p.append('<div class="card pp-card pp-form-narrow"><div class="card-body"><dl class="pp-dl">' +
        '<dt>Veneer type</dt><dd>' + PP.esc(vbomName(v)) + '</dd>' +
        '<dt>Length / thickness</dt><dd>' + (sub.lengthFt ? sub.lengthFt + ' ft' : '—') + ' · ' + PP.esc((DB.get('thicknesses', sub.thicknessId) || {}).name || '—') + '</dd>' +
        '<dt>Log used</dt><dd>' + PP.esc(S.labelOf(lk)) + ' <span class="small text-muted">(' + PP.fmt.kg(S.balance(lk)) + ' in stock)</span></dd>' +
        '<dt>Per ton of logs</dt><dd class="pp-num"><b>' + PP.fmt.num(v.sqftPerTon) + ' sq ft veneer</b>' + (v.wasteKgPerTon ? '<br>' + PP.fmt.kg(v.wasteKgPerTon) + ' ' + PP.esc(S.labelOf(P.wasteKey(v))) : '') +
        (v.shortCoreSqftPerTon ? '<br>' + sqft(v.shortCoreSqftPerTon) + ' short core' : '') + '</dd>' +
        '<dt>Log cost per sq ft</dt><dd class="pp-num">' + money4(kgPerSqft(v) * r) + (r ? ' <span class="small text-muted">' + PP.fmt.num(kgPerSqft(v), 3) + ' kg at ' + PP.fmt.money(r) + '/kg</span>' : '') + '</dd>' +
        '<dt>Labour</dt><dd class="pp-num">' + money4(labourOf(v)) + ' per sq ft</dd>' + expenseRows(v.expenses, 'sq ft') +
        '<dt class="fw-bold text-body">Cost per sq ft</dt><dd class="pp-num fw-bold">' + money4(vbomCost(v)) + '</dd>' +
        '<dt>Veneer in stock</dt><dd>' + S.fmtQty(S.balance(P.lineKey(v)), P.veneerCat()) + '</dd>' +
        '<dt>Used in</dt><dd>' + used + ' production run' + (used === 1 ? '' : 's') + '</dd>' +
        (v.remarks ? '<dt>Notes</dt><dd>' + PP.esc(v.remarks) + '</dd>' : '') + '</dl></div></div>' +
        '<div class="card pp-card pp-form-narrow"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-clock-history"></i></span><h2>Ratio history</h2></div>' +
        '<div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><thead><tr><th>From</th><th class="text-end">Sq ft per ton</th><th>Changed by</th><th>Why</th></tr></thead><tbody>' +
        ((v.versions && v.versions.length ? v.versions : [{ from: '', sqftPerTon: v.sqftPerTon, note: 'Starting ratio' }]).slice().sort(function (a, b) { return a.from < b.from ? 1 : -1; }).map(function (x, i) {
          return '<tr><td class="td-primary">' + (x.from && x.from > '2000-01-01' ? PP.fmt.date(x.from) : 'Start') + (i === 0 ? ' <span class="badge text-bg-success pp-badge">current</span>' : '') + '</td>' +
            '<td class="text-end pp-num fw-semibold" data-label="Sq ft per ton">' + PP.fmt.num(x.sqftPerTon) + '</td><td data-label="Changed by">' + PP.esc(x.by || '—') + '</td><td data-label="Why"><span class="small">' + PP.esc(x.note || '') + '</span></td></tr>';
        })).join('') + '</tbody></table></div><div class="pp-table-count">Production uses the ratio in force on its date; earlier entries are never recalculated.</div></div>');
      $('#delBtn').on('click', function () {
        if (!PP.Auth.check('production.manage', 'delete veneer BOMs')) return;
        if (used) { PP.toast('This veneer BOM has been used in production. Mark it Inactive instead.', 'warning'); return; }
        PP.confirmInline($(this), { text: 'Delete this veneer BOM?', onConfirm: function () { DB.remove('veneerBoms', v.id); PP.go('production/veneer-bom.html', 'Veneer BOM deleted.'); } });
      });
    }
  };

  /* ===================================================================
     RESIN BOM: one batch = chemicals in (kg) → resin kg out,
     plus labour and other expenses per batch.
     =================================================================== */
  function chemItems(include) {
    var ply = catId('PLYWOOD'), res = catId('RESIN');
    var list = S.items().filter(function (i) { return i.categoryId !== ply && i.categoryId !== res && !S.isSheet(i.categoryId) && !S.isSqft(i.categoryId) && (i.active || include.indexOf(i.key) !== -1); });
    var chem = catId('CHEMICAL');
    return list.sort(function (a, b) { return (b.categoryId === chem) - (a.categoryId === chem) || a.label.localeCompare(b.label); });
  }
  function rbomMat(r) { return (r.lines || []).reduce(function (s, l) { return s + Number(l.qty || 0) * S.avgCost(l.key); }, 0); }
  function rbomCost(r) { return PP.round2(rbomMat(r) + P.extraPerUnit(r)); }

  PP.pages.resinBom = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get('resinBoms', PP.qs('id')), true);
      else if (PP.qs('id')) this.view(DB.get('resinBoms', PP.qs('id')));
      else this.list();
    },
    list: function () {
      var can = PP.Auth.can('production.manage'), $p = $('#pp-page');
      $p.html(PP.pageHeader({ title: 'Resin BOM', crumbs: [{ label: 'Production' }, { label: 'Resin BOM' }],
        subtitle: 'Resin recipes per batch: chemicals in, resin out, labour and other expenses. Resin production uses these.',
        actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> New resin BOM</a>' : '' }));
      $p.append(listToolbar('Recipe name or chemical'));
      var t = new PP.Table($('#tbl'), { pageSize: 15, empty: { icon: 'eyedropper', title: 'No resin BOMs yet', text: can ? 'Create a recipe for each resin you make.' : 'Nothing matches.',
        action: can ? '<a class="btn btn-primary btn-sm" href="?action=new"><i class="bi bi-plus-lg"></i> New resin BOM</a>' : '' }, columns: [
        { label: 'Recipe', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a><div class="small text-muted">' + PP.esc(S.labelOf(P.resinOutputKey(r))) + '</div>'; } },
        { label: 'Per batch', render: function (r) { return '<span class="small">' + (r.lines || []).map(function (l) { return PP.fmt.kg(l.qty) + ' ' + PP.esc(S.labelOf(l.key).replace(/^[^·]+· /, '')); }).join('<br>') + '</span>'; } },
        { label: 'Resin out', cls: 'text-end pp-num fw-semibold', render: function (r) { return PP.fmt.kg(r.outputKg); } },
        { label: 'Labour + other', cls: 'text-end pp-num', render: function (r) { return PP.fmt.money(P.extraPerUnit(r)); } },
        { label: 'Est. cost / kg', cls: 'text-end pp-num fw-semibold', render: function (r) { return money4(r.outputKg ? rbomCost(r) / r.outputKg : 0); } },
        { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } },
        { label: '', actions: true, render: function (r) { return viewButtons(can, r.id); } }
      ] });
      function apply() {
        var q = $('#q').val().trim(), st = $('#fst').val();
        t.setRows(DB.all('resinBoms').filter(function (r) { return (!st || r.status === st) && PP.matches(q, [r.name].concat((r.lines || []).map(function (l) { return S.labelOf(l.key); }))); })
          .sort(function (a, b) { return a.name.localeCompare(b.name); }));
      }
      $p.on('input change', '#q, #fst', apply);
      apply();
    },
    form: function (rec, editing) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('production.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && !rec) { $p.html(notFound('Resin BOM', 'resin-bom.html')); return; }
      var r = rec || { name: '', lines: [{}, {}], outputKg: '', labour: '', expenses: [], status: 'Active' };
      var title = rec ? 'Edit Resin BOM' : 'New Resin BOM';
      var resins = subOpts('RESIN', r.resinSubId);
      var items = chemItems((r.lines || []).map(function (l) { return l.key; }));
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Production' }, { label: 'Resin BOM', href: 'production/resin-bom.html' }, { label: title }] }));
      if (!items.length) {
        $p.append('<div class="card pp-card">' + PP.emptyHtml({ icon: 'droplet', title: 'No chemicals yet', text: 'Add chemicals (e.g. Formalin, Powder) as subcategories of the Chemicals category first.',
          action: '<a class="btn btn-primary" href="' + PP.url('masters/categories.html') + '">Open categories</a>' }) + '</div>');
        return;
      }
      var itemOpts = items.map(function (i) { return { value: i.key, label: i.label }; });
      var defaults = [items.filter(function (i) { return /formalin/i.test(i.label); })[0], items.filter(function (i) { return /powder/i.test(i.label); })[0]];
      $p.append('<form id="rbForm" novalidate><div class="row g-3"><div class="col-xl-8">' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-eyedropper"></i></span><h2>Recipe</h2></div><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'name', label: 'Recipe name', required: true, col: 'col-md-6', placeholder: 'e.g. UF resin – 1,000 kg batch', attrs: ' maxlength="60"' }, r.name) +
        (resins.length ? PP.field({ name: 'resinSubId', label: 'Resin made', type: 'select', required: true, col: 'col-md-3', options: resins }, r.resinSubId) : '') +
        PP.field({ name: 'outputKg', label: 'Resin out per batch (kg)', type: 'number', required: true, col: resins.length ? 'col-md-3' : 'col-md-6', min: 0.01, step: '0.01', placeholder: 'e.g. 1000' }, r.outputKg) +
        '</div></div></div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-droplet-half"></i></span><h2>Chemicals per batch (kg)</h2>' +
        '<button class="btn btn-sm btn-light border ms-auto" type="button" id="addLine"><i class="bi bi-plus-lg"></i> Add chemical</button></div><div class="card-body" id="lines"></div></div>' +
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'labour', label: 'Labour (₹ per batch)', type: 'money', required: true, col: 'col-md-6', placeholder: 'e.g. 800' }, labourOf(r) || (rec ? 0 : '')) +
        '</div></div></div>' +
        expensesCard('Other expenses per batch', r.expenses, 'per batch') +
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'status', label: 'Status', type: 'radio', options: ['Active', 'Inactive'], required: true, col: 'col-md-6' }, r.status) +
        PP.field({ name: 'remarks', label: 'Notes (optional)', type: 'textarea', col: 'col-md-6', placeholder: 'e.g. Reactor 1, cook 4 hours' }, r.remarks) +
        '</div></div></div></div><div class="col-xl-4">' + stickyCard('Cost per batch', 'rbCost') + '</div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?id=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save resin BOM</button></div></form>');
      var n = 0;
      function lineHtml(l) {
        var i = n++;
        return '<div class="row g-2 align-items-end js-line mb-2"><div class="col-sm-8"><label class="form-label small">Chemical</label><select class="form-select js-key" name="rl_key_' + i + '" required>' +
          opt(itemOpts, l.key || (!rec && defaults[i] ? defaults[i].key : ''), 'Choose…') + '</select></div>' +
          '<div class="col-8 col-sm-3"><label class="form-label small">Kg</label><input class="form-control pp-num js-qty" type="number" min="0.01" step="0.01" name="rl_qty_' + i + '" value="' + PP.esc(l.qty === undefined ? '' : l.qty) + '" required placeholder="0"></div>' +
          '<div class="col-4 col-sm-1"><button class="btn btn-light border w-100 js-del-line" type="button" aria-label="Remove chemical"><i class="bi bi-x-lg"></i></button></div></div>';
      }
      (r.lines || []).forEach(function (l) { $('#lines').append(lineHtml(l)); });
      function current() {
        return { lines: $('#lines .js-line').map(function () { return { key: $(this).find('.js-key').val(), qty: PP.round2(Number($(this).find('.js-qty').val()) || 0) }; }).get(),
          outputKg: Number($('#f_outputKg').val()) || 0, labour: Number($('#f_labour').val()) || 0, expenses: readExpenses() };
      }
      function cost() {
        var c = current(), rows = '';
        c.lines.forEach(function (l) {
          if (!l.key) return;
          var rate = S.avgCost(l.key);
          rows += '<dt>' + PP.fmt.kg(l.qty) + ' ' + PP.esc(S.labelOf(l.key).replace(/^[^·]+· /, '')) + '</dt><dd class="text-end pp-num">' + (rate ? PP.fmt.money(l.qty * rate) : '<span class="text-muted" title="No stock cost yet">—</span>') + '</dd>';
        });
        var total = rbomMat(c) + P.extraPerUnit(c), inKg = sum(c.lines);
        $('#rbCost').html('<dl class="pp-dl small mb-2">' + rows + '<dt>Labour</dt><dd class="text-end pp-num">' + PP.fmt.money(c.labour) + '</dd>' + expenseRows(c.expenses) + '</dl>' +
          '<div class="pp-calc"><div class="pp-calc-label">Estimated cost per batch</div><div class="pp-calc-value">' + PP.fmt.money(total) + '</div>' +
          '<div class="pp-calc-formula">' + PP.fmt.kg(inKg) + ' in → ' + PP.fmt.kg(c.outputKg) + ' resin · ' + money4(c.outputKg ? total / c.outputKg : 0) + ' per kg</div></div>');
      }
      var $f = $('#rbForm');
      $('#addLine').on('click', function () { $('#lines').append(lineHtml({})); cost(); });
      $f.on('click', '.js-del-line', function () {
        if ($('#lines .js-line').length === 1) { PP.toast('A recipe needs at least one chemical.', 'warning'); return; }
        $(this).closest('.js-line').remove(); cost();
      });
      bindExpenses($f, cost);
      $f.on('input change', 'input, select', cost);
      cost();
      $f.validate({
        rules: {
          name: { required: true, minlength: 3, custom: { fn: function (v) {
            return DB.all('resinBoms').some(function (x) { return x.id !== (rec && rec.id) && x.name.toLowerCase() === v.trim().toLowerCase(); }) ? 'A recipe with this name already exists.' : true;
          } } },
          outputKg: { required: true, number: true, positive: true },
          labour: { required: true, number: true, nonNegative: true }
        },
        submitHandler: function () {
          if (!PP.Auth.check('production.manage', 'save resin BOMs')) return false;
          var c = current();
          if (!c.lines.length || c.lines.some(function (l) { return !l.key || !(l.qty > 0); })) { PP.toast('Choose a chemical and enter the kg on every line.', 'danger'); return false; }
          var ks = c.lines.map(function (l) { return l.key; });
          if (ks.some(function (k, i) { return ks.indexOf(k) !== i; })) { PP.toast('Each chemical can be listed once. Add the kg together.', 'danger'); return false; }
          if (!expensesOk(c.expenses)) return false;
          var out = $.extend(c, { name: $('#f_name').val().trim(), resinSubId: $('#f_resinSubId').val() || null, outputKg: PP.round2(c.outputKg), labour: PP.round2(c.labour),
            status: $('[name=status]:checked').val(), remarks: $('#f_remarks').val() });
          out.otherCost = P.extraPerUnit(out);
          var saved = rec ? DB.update('resinBoms', rec.id, out) : DB.insert('resinBoms', out);
          PP.go('production/resin-bom.html?id=' + saved.id, 'Resin BOM ' + saved.name + ' saved.');
          return false;
        }
      });
    },
    view: function (r) {
      var $p = $('#pp-page');
      if (!r) { $p.html(notFound('Resin BOM', 'resin-bom.html')); return; }
      var can = PP.Auth.can('production.manage');
      var used = DB.raw('productions').filter(function (x) { return (x.items || []).some(function (it) { return it.bomId === r.id; }); }).length;
      $p.html(PP.pageHeader({ title: r.name, subtitle: 'Resin BOM · ' + PP.statusBadge(r.status),
        crumbs: [{ label: 'Production' }, { label: 'Resin BOM', href: 'production/resin-bom.html' }, { label: r.name }],
        actions: (can && r.status === 'Active' ? '<a class="btn btn-primary" href="resin.html?action=new&bom=' + r.id + '"><i class="bi bi-plus-lg"></i> Record resin production</a>' : '') +
          (can ? '<a class="btn btn-light" href="?action=edit&id=' + r.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') }));
      var mat = rbomMat(r), total = rbomCost(r);
      $p.append('<div class="row g-3"><div class="col-lg-7"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-droplet-half"></i></span><h2>Per batch</h2></div>' +
        '<div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><thead><tr><th>Chemical</th><th class="text-end">Kg</th><th class="text-end">Avg cost</th><th class="text-end">Amount</th><th class="text-end">In stock</th></tr></thead><tbody>' +
        (r.lines || []).map(function (l) {
          var rate = S.avgCost(l.key);
          return '<tr><td class="td-primary">' + PP.esc(S.labelOf(l.key)) + '</td><td class="text-end pp-num" data-label="Kg">' + PP.fmt.kg(l.qty) + '</td><td class="text-end pp-num" data-label="Avg cost">' + (rate ? PP.fmt.money(rate) : '—') + '</td>' +
            '<td class="text-end pp-num" data-label="Amount">' + PP.fmt.money(l.qty * rate) + '</td><td class="text-end pp-num" data-label="In stock">' + PP.fmt.kg(S.balance(l.key)) + '</td></tr>';
        }).join('') + '</tbody><tfoot><tr><td colspan="3" class="td-primary">Materials</td><td class="text-end pp-num" data-label="Materials">' + PP.fmt.money(mat) + '</td><td class="td-empty-mobile"></td></tr></tfoot></table></div></div></div>' +
        '<div class="col-lg-5"><div class="card pp-card"><div class="card-body"><dl class="pp-dl">' +
        '<dt>Resin made</dt><dd>' + PP.esc(S.labelOf(P.resinOutputKey(r))) + '</dd><dt>Out per batch</dt><dd class="pp-num fw-bold">' + PP.fmt.kg(r.outputKg) + '</dd>' +
        '<dt>Materials</dt><dd class="pp-num">' + PP.fmt.money(mat) + '</dd><dt>Labour</dt><dd class="pp-num">' + PP.fmt.money(labourOf(r)) + '</dd>' + expenseRows(r.expenses) +
        '<dt class="fw-bold text-body">Cost per batch</dt><dd class="pp-num fw-bold">' + PP.fmt.money(total) + '</dd><dt>Cost per kg</dt><dd class="pp-num">' + money4(r.outputKg ? total / r.outputKg : 0) + '</dd>' +
        '<dt>Resin in stock</dt><dd>' + PP.fmt.kg(S.balance(P.resinOutputKey(r))) + '</dd><dt>Used in</dt><dd>' + used + ' production entr' + (used === 1 ? 'y' : 'ies') + '</dd>' +
        (r.remarks ? '<dt>Notes</dt><dd>' + PP.esc(r.remarks) + '</dd>' : '') + '</dl></div></div></div></div>');
      $('#delBtn').on('click', function () {
        if (!PP.Auth.check('production.manage', 'delete resin BOMs')) return;
        if (used) { PP.toast('This resin BOM has been used in production. Mark it Inactive instead.', 'warning'); return; }
        PP.confirmInline($(this), { text: 'Delete this resin BOM?', onConfirm: function () { DB.remove('resinBoms', r.id); PP.go('production/resin-bom.html', 'Resin BOM deleted.'); } });
      });
    }
  };

  /* ===================================================================
     shared pieces for production entries
     =================================================================== */
  var KINDS = {
    veneer: { title: 'Veneer Production', page: 'production/veneer.html', icon: 'tree' },
    plywood: { title: 'Plywood Production', page: 'production/plywood.html', icon: 'layers' },
    resin: { title: 'Resin Production', page: 'production/resin.html', icon: 'droplet-half' }
  };
  function header(x) {
    var K = KINDS[x.kind], can = PP.Auth.can('production.manage');
    return PP.pageHeader({ title: x.number, subtitle: K.title + ' · ' + PP.fmt.date(x.date),
      crumbs: [{ label: 'Production' }, { label: K.title, href: K.page }, { label: x.number }],
      actions: '<button class="btn btn-light" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' +
        (can ? '<a class="btn btn-light" href="?action=edit&id=' + x.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') });
  }
  /** Delete a production entry (blocked if what it made was already used). */
  function bindDelete(x) {
    $('#printBtn').on('click', function () { window.print(); });
    $('#delBtn').on('click', function () {
      if (!PP.Auth.check('production.manage', 'delete production')) return;
      var short = S.bySource('production', x.id).filter(function (m) { return m.qtyIn && S.balance(m.key) - m.qtyIn < -1e-9; })[0];
      if (short) { PP.toast(S.labelOf(short.key) + ' from this entry has already been used or sold. Reverse that first.', 'warning'); return; }
      PP.confirmInline($(this), { text: 'Delete ' + x.number + '? Stock will be reversed.', onConfirm: function () {
        S.post('production', x.id, []);
        DB.remove('productions', x.id);
        PP.go(KINDS[x.kind].page, x.number + ' deleted and stock reversed.');
      } });
    });
  }
  function movementTable(x) {
    var rows = S.bySource('production', x.id);
    return '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-arrow-left-right"></i></span><h2>Stock movement</h2></div>' +
      '<div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><thead><tr><th>Item</th><th>Movement</th><th class="text-end">Quantity</th><th class="text-end">Value</th></tr></thead><tbody>' +
      rows.map(function (m) {
        return '<tr><td class="td-primary"><a href="' + PP.url('inventory/stock-movement.html?item=' + encodeURIComponent(m.key)) + '">' + PP.esc(S.labelOf(m.key)) + '</a></td>' +
          '<td data-label="Movement"><span class="pp-type-badge ' + (m.qtyIn ? 'text-bg-info' : 'text-bg-secondary') + '">' + (m.qtyIn ? 'Stock in' : 'Stock out') + '</span></td>' +
          '<td data-label="Quantity" class="text-end pp-num ' + (m.qtyIn ? 'pp-amount-cr' : 'pp-amount-dr') + '">' + (m.qtyIn ? '+' : '−') + qtyText(m.qtyIn || m.qtyOut, m.categoryId) + '</td>' +
          '<td data-label="Value" class="text-end pp-num">' + PP.fmt.money(m.qtyIn ? m.value : m.costOut || 0) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }
  function bomVsActual(list, title) {
    return '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-clipboard-check"></i></span><h2>' + PP.esc(title || 'BOM vs actual') + '</h2></div><div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><thead><tr><th>Item</th><th class="text-end">BOM</th><th class="text-end">Actual</th><th class="text-end">Difference</th></tr></thead><tbody>' +
      (list || []).map(function (c) {
        var cat = S.parseKey(c.key).categoryId, diff = PP.round2(c.qty - (c.required || 0));
        return '<tr><td class="td-primary">' + PP.esc(S.labelOf(c.key)) + '</td><td class="text-end pp-num" data-label="BOM">' + qtyText(c.required || 0, cat) + '</td><td class="text-end pp-num" data-label="Actual">' + qtyText(c.qty, cat) + '</td>' +
          '<td class="text-end pp-num ' + (diff > 0 ? 'pp-out' : diff < 0 ? 'pp-in' : '') + '" data-label="Difference">' + (diff > 0 ? '+' : diff < 0 ? '−' : '') + qtyText(Math.abs(diff), cat) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }
  function recordedBy(x) {
    return '<dt>Remarks</dt><dd>' + (PP.esc(x.remarks) || '—') + '</dd><dt>Recorded by</dt><dd>' + PP.esc(x.createdByName || '') + '<br><span class="small text-muted">' + PP.fmt.dateTime(x.createdAt) + '</span></dd>';
  }
  /** Production register for any kind. */
  function register(kind, cols, strip) {
    var K = KINDS[kind], can = PP.Auth.can('production.manage'), $p = $('#pp-page');
    $p.html(PP.pageHeader({ title: K.title, crumbs: [{ label: 'Production' }, { label: K.title }],
      subtitle: { veneer: 'Logs peeled into veneer. Logs go out using the veneer BOM; veneer comes in at log + labour cost, with waste and short core as by-products.',
        plywood: 'Boards pressed. One entry can hold several products; veneer and resin go out using each BOM and the plywood comes in at production cost.',
        resin: 'Resin cooked from chemicals. One entry can hold several batches/recipes; chemicals go out and the resin comes in at cost.' }[kind],
      actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> Record ' + kind + ' production</a>' : '' }));
    $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
      '<div><label class="form-label" for="from">From</label><input class="form-control" type="date" id="from"></div><div><label class="form-label" for="to">To</label><input class="form-control" type="date" id="to"></div>' +
      '<div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Number, product or remarks"></div></div>' +
      '</div></div><div class="px-3 pt-3" id="totals"></div><div id="tbl"></div></div>');
    cols = [
      { label: 'Number', primary: true, render: function (x) { return '<a class="pp-num fw-semibold" href="?view=' + x.id + '">' + PP.esc(x.number) + '</a>'; } },
      { label: 'Date', render: function (x) { return PP.fmt.date(x.date); } }
    ].concat(cols).concat([{ label: '', actions: true, render: function (x) { return '<a class="btn btn-sm btn-light" href="?view=' + x.id + '"><i class="bi bi-eye"></i> View</a>' + (can ? ' <a class="btn btn-sm btn-light" href="?action=edit&id=' + x.id + '"><i class="bi bi-pencil"></i> Edit</a>' : ''); } }]);
    var t = new PP.Table($('#tbl'), { pageSize: 12, columns: cols, empty: { icon: K.icon, title: 'No ' + kind + ' production yet', text: can ? 'Record production to update stock.' : 'Nothing recorded.' } });
    function apply() {
      var from = $('#from').val(), to = $('#to').val(), q = $('#q').val().trim();
      var rows = DB.where('productions', function (x) {
        return x.kind === kind && (!from || x.date >= from) && (!to || x.date <= to) && PP.matches(q, [x.number, x.productName, x.remarks]);
      }).sort(function (a, b) { return (b.date + b.createdAt).localeCompare(a.date + a.createdAt); });
      $('#totals').html('<div class="pp-kv-strip">' + strip(rows) + '</div>');
      t.setRows(rows);
    }
    $p.on('input change', '.pp-toolbar input', apply);
    apply();
  }
  function cost(x) { return (x.materialsCost || 0) + (x.otherCost || 0); }
  function kv(k, v) { return '<div><div class="k">' + k + '</div><div class="v">' + v + '</div></div>'; }

  /* ===================================================================
     VENEER PRODUCTION: veneer types × sq ft → logs out (from the veneer
     BOMs, editable), veneer in, waste and short core in at no cost.
     =================================================================== */
  PP.pages.veneerProduction = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get('productions', PP.qs('id')), true);
      else if (PP.qs('view')) this.view(DB.get('productions', PP.qs('view')));
      else register('veneer', [
        { label: 'Logs used', cls: 'text-end pp-num', render: function (x) { return PP.fmt.kg(sum(x.consumption)); } },
        { label: 'Veneer made', render: function (x) { return '<span class="small">' + (x.outputs || []).map(function (o) { return sqft(o.qty) + ' ' + PP.esc(lineLabel(o)); }).join('<br>') + '</span>'; } },
        { label: 'By-products', render: function (x) { return '<span class="small">' + (x.byproducts || []).filter(function (b) { return b.qty; }).map(function (b) { return qtyText(b.qty, S.parseKey(b.key).categoryId) + ' ' + PP.esc(S.labelOf(b.key).replace(/^[^·]+· /, '')); }).join('<br>') + '</span>' || '—'; } },
        { label: 'Cost', cls: 'text-end pp-num', render: function (x) { return PP.fmt.money(cost(x)); } }
      ], function (rows) {
        return kv('Runs', rows.length) + kv('Logs peeled', PP.fmt.kg(rows.reduce(function (s, x) { return s + sum(x.consumption); }, 0))) +
          kv('Veneer made', sqft(rows.reduce(function (s, x) { return s + sum(x.outputs); }, 0))) + kv('Production cost', PP.fmt.money(rows.reduce(function (s, x) { return s + cost(x); }, 0)));
      });
    },
    form: function (rec, editing) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('production.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && (!rec || rec.kind !== 'veneer')) { $p.html(notFound('Production', 'veneer.html')); return; }
      var title = rec ? 'Edit ' + rec.number : 'Record Veneer Production';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Production' }, { label: 'Veneer Production', href: 'production/veneer.html' }, { label: title }],
        subtitle: 'Count the sheets by width for each timber, thickness and log length. Sq ft = sheets × length × width × thickness ÷ 144. Logs go out, and veneer, waste and short core come in, by the veneer BOM.' }));
      var recBoms = rec ? (rec.sections || []).map(function (x) { return x.veneerBomId; }) : [];
      var list = P.vbomList(recBoms);
      if (!list.length) {
        $p.append('<div class="card pp-card">' + PP.emptyHtml({ icon: 'diagram-3', title: 'No veneer BOM yet', text: 'Create a veneer BOM for each timber and thickness first.', action: '<a class="btn btn-primary" href="veneer-bom.html?action=new">New veneer BOM</a>' }) + '</div>');
        return;
      }
      var widths = DB.where('veneerWidths', function (w) { return w.status === 'Active'; }).map(function (w) { return Number(w.inches); }).sort(function (a, b) { return b - a; });
      var units = [{ value: 'nos', label: 'nos' }].concat(DB.where('bundleSizes', function (b) { return b.status === 'Active'; }).sort(function (a, b) { return a.sheets - b.sheets; })
        .map(function (b) { return { value: b.id, label: b.name }; }));
      var timbers = [];
      list.forEach(function (i) { if (timbers.indexOf(i.woodSubId) === -1) timbers.push(i.woodSubId); });
      var timberOpts = timbers.map(function (id) { return { value: id, label: (DB.get('subcategories', id) || {}).name || id }; });
      function thkOpts(wood) {
        var seen = {}, out = [];
        list.forEach(function (i) { if (i.woodSubId === wood && !seen[i.thicknessId]) { seen[i.thicknessId] = 1; out.push({ value: i.thicknessId, label: i.thkName, mm: i.mm }); } });
        return out.sort(function (a, b) { return a.mm - b.mm; });
      }
      function lenOpts(wood, thk) {
        return list.filter(function (i) { return i.woodSubId === wood && i.thicknessId === thk; }).sort(function (a, b) { return a.lengthIn - b.lengthIn; })
          .map(function (i) { return { value: i.bom.id, label: PP.veneerWidthName(i.lengthIn) + ' (' + PP.fmt.num(i.lengthIn / 12, i.lengthIn % 12 ? 1 : 0) + ' ft)' }; });
      }
      var x = rec || { date: PP.today(), sections: [{}] };
      $p.append('<form id="vForm" novalidate><div class="row g-3"><div class="col-xl-8">' +
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' + PP.field({ name: 'date', label: 'Date', type: 'date', required: true, col: 'col-sm-4' }, x.date) +
        PP.field({ name: 'remarks', label: 'Remarks (optional)', col: 'col-sm-8', placeholder: 'e.g. Rotary peeler 1, day shift' }, x.remarks) + '</div></div></div>' +
        '<div id="secs"></div>' +
        '<div class="mb-3"><button class="btn btn-light border" type="button" id="addSec"><i class="bi bi-plus-lg"></i> Add section (another timber, thickness or length)</button></div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-tree"></i></span><h2>Logs used, by the BOM</h2></div><div id="cons"></div></div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-recycle"></i></span><h2>Waste and short core, by the BOM</h2></div><div id="byp"></div></div>' +
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' + PP.field({ name: 'otherCost', label: 'Labour + other expenses for this run (₹)', type: 'money', required: true, col: 'col-sm-6', help: '<span id="otherHint"></span>' }, x.otherCost) + '</div></div></div>' +
        '</div><div class="col-xl-4">' + stickyCard('Totals', 'vSum') + '</div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?view=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save production</button></div></form>');
      var no = 0;
      function rowHtml(w, r, extra) {
        r = r || {};
        return '<tr class="js-row"><td class="td-primary">' + (extra ? '<input class="form-control form-control-sm pp-num js-w" type="number" min="0.5" step="0.5" value="' + PP.esc(w || '') + '" aria-label="Width in inches" placeholder="inches" style="max-width:90px">'
            : '<span class="fw-semibold pp-num">' + PP.veneerWidthName(w) + '</span><input type="hidden" class="js-w" value="' + w + '">') + '</td>' +
          '<td data-label="Unit"><select class="form-select form-select-sm js-unit" aria-label="Unit">' + opt(units, r.unit || 'nos') + '</select></td>' +
          '<td data-label="Count"><input class="form-control form-control-sm pp-num text-end js-count" type="number" min="0" step="1" inputmode="numeric" value="' + PP.esc(r.count || '') + '" placeholder="0" aria-label="Count"></td>' +
          '<td class="text-end pp-num small text-muted js-sheets" data-label="Sheets"></td><td class="text-end pp-num fw-semibold js-sqft" data-label="Sq ft"></td></tr>';
      }
      function secHtml(sec) {
        var i = no++, info = sec.veneerBomId ? list.filter(function (l) { return l.bom.id === sec.veneerBomId; })[0] : null;
        var wood = info ? info.woodSubId : (timbers.length === 1 ? timbers[0] : ''), thk = info ? info.thicknessId : '';
        var byW = {}; (sec.rows || []).forEach(function (r) { byW[Number(r.widthIn)] = r; });
        var rowsH = widths.map(function (w) { return rowHtml(w, byW[w]); }).join('') +
          (sec.rows || []).filter(function (r) { return widths.indexOf(Number(r.widthIn)) === -1; }).map(function (r) { return rowHtml(r.widthIn, r, true); }).join('');
        return '<div class="card pp-card js-sec" data-i="' + i + '"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-layers"></i></span><h2 class="js-sec-title">Section</h2>' +
          '<button class="btn btn-sm btn-light border ms-auto js-del-sec" type="button"><i class="bi bi-x-lg"></i> Remove</button></div>' +
          '<div class="card-body pb-2"><div class="row g-2">' +
          '<div class="col-sm-4"><label class="form-label small">Timber</label><select class="form-select js-wood" name="wood_' + i + '" required>' + opt(timberOpts, wood, 'Choose timber…') + '</select></div>' +
          '<div class="col-6 col-sm-4"><label class="form-label small">Thickness</label><select class="form-select js-thk" name="thk_' + i + '" required data-sel="' + PP.esc(thk) + '"></select></div>' +
          '<div class="col-6 col-sm-4"><label class="form-label small">Log length</label><select class="form-select js-len" name="len_' + i + '" required data-sel="' + PP.esc(sec.veneerBomId || '') + '"></select></div>' +
          '<div class="col-12 form-text js-bom mt-1"></div></div></div>' +
          '<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0 pp-vcount"><thead><tr><th>Width</th><th style="width:175px">Unit</th><th class="text-end" style="width:120px">Count</th><th class="text-end">Sheets</th><th class="text-end">Sq ft</th></tr></thead><tbody>' + rowsH + '</tbody></table></div>' +
          '<div class="card-body py-2 d-flex flex-wrap gap-2 align-items-center"><button class="btn btn-sm btn-light border js-add-row" type="button"><i class="bi bi-plus-lg"></i> Other width</button><span class="ms-auto small text-muted js-sub"></span></div>' +
          '<div class="card-body border-top pp-vsum js-secsum"></div></div>';
      }
      (x.sections && x.sections.length ? x.sections : [{}]).forEach(function (sec) { $('#secs').append(secHtml(sec)); });
      function fillSelects($sec) {
        var wood = $sec.find('.js-wood').val(), $t = $sec.find('.js-thk'), tsel = $t.val() || $t.data('sel'), to = wood ? thkOpts(wood) : [];
        if (to.length === 1) tsel = to[0].value;
        $t.html(opt(to, tsel, wood ? 'Choose thickness…' : 'Choose timber first')).prop('disabled', !wood).data('sel', '');
        var thk = $t.val(), $l = $sec.find('.js-len'), lsel = $l.val() || $l.data('sel'), lo = wood && thk ? lenOpts(wood, thk) : [];
        if (lo.length === 1) lsel = lo[0].value;
        $l.html(opt(lo, lsel, thk ? 'Choose length…' : 'Choose thickness first')).prop('disabled', !thk).data('sel', '');
      }
      function readSections() {
        return $('#secs .js-sec').map(function () {
          var $s = $(this);
          return { veneerBomId: $s.find('.js-len').val() || null, rows: $s.find('tr.js-row').map(function () {
            return { widthIn: Number($(this).find('.js-w').val()) || 0, unit: $(this).find('.js-unit').val(), count: Number($(this).find('.js-count').val()) || 0 };
          }).get() };
        }).get();
      }
      function f3(n) { return PP.fmt.num(n, 3); }
      function sumBox(sqftV, kg, logKey, ratio) {
        var rate = logKey ? S.avgCost(logKey, rec && rec.id) : 0, t = kg / 1000;
        return '<dl class="pp-dl pp-vsum-dl mb-0"><dt>Total sq ft</dt><dd class="pp-num fw-bold fs-5 text-warning-emphasis">' + f3(sqftV) + '</dd>' +
          '<dt>Log tons (BOM)</dt><dd class="pp-num">' + PP.fmt.num(t, 3) + '</dd>' +
          '<dt>Price / ton</dt><dd class="pp-num">' + PP.fmt.money(rate * 1000) + '</dd>' +
          '<dt class="text-success">Sq ft / ton</dt><dd class="pp-num text-success fw-semibold">' + (ratio ? PP.fmt.num(ratio, 2) : t ? PP.fmt.num(sqftV / t, 2) : '—') + '</dd>' +
          '<dt class="text-success">Price / sq ft</dt><dd class="pp-num text-success fw-semibold">' + (sqftV ? money4(kg * rate / sqftV) : '—') + '</dd></dl>';
      }
      function rtable(lst, stockCol) {
        return '<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Item</th><th class="text-end">Quantity</th>' + (stockCol ? '<th class="text-end">In stock</th>' : '') + '</tr></thead><tbody>' +
          lst.map(function (m) {
            var cat = S.parseKey(m.key).categoryId, av = S.balance(m.key, null, rec && rec.id), bad = stockCol && m.required > av + 1e-9;
            return '<tr class="js-logrow' + (bad ? ' table-danger' : '') + '" data-bad="' + (bad ? 1 : 0) + '"><td class="td-primary">' + PP.esc(S.labelOf(m.key)) + '</td><td class="text-end pp-num fw-semibold" data-label="Quantity">' + qtyText(m.required, cat) + '</td>' +
              (stockCol ? '<td class="text-end pp-num' + (bad ? ' text-danger fw-semibold' : '') + '" data-label="In stock">' + qtyText(av, cat) + '</td>' : '') + '</tr>';
          }).join('') + '</tbody></table></div>';
      }
      var otherTouched = !!(rec && PP.round2(rec.otherCost) !== PP.round2((rec.outputs || []).reduce(function (s, o) { return s + (o.labour || 0); }, 0)));
      var calc = null;
      function draw() {
        var date = $('#f_date').val(), secs = readSections();
        calc = P.veneerCalc(secs, date);
        $('#secs .js-sec').each(function (k) {
          var $s = $(this), sec = secs[k], b = sec.veneerBomId ? DB.get('veneerBoms', sec.veneerBomId) : null, info = b ? P.vbomInfo(b) : null;
          $s.find('.js-sec-title').text('Section ' + (k + 1) + (info ? ' — ' + PP.veneerWidthName(info.lengthIn) + ' · ' + info.thkName + ' · ' + ((DB.get('subcategories', info.woodSubId) || {}).name || '') : ''));
          $s.find('.js-bom').html(b ? 'Veneer BOM <a href="veneer-bom.html?id=' + b.id + '">' + PP.esc(info.name) + '</a>: ' + PP.fmt.num(P.sqftOn(b, date)) + ' sq ft per ton of logs' : '');
          $s.find('tr.js-row').each(function () {
            var w = Number($(this).find('.js-w').val()) || 0, r = { unit: $(this).find('.js-unit').val(), count: Number($(this).find('.js-count').val()) || 0 };
            var sh = P.sheetsOf(r), q = info ? P.rowSqft(sh, info.lengthIn, w, info.mm) : 0;
            $(this).toggleClass('pp-row-filled', r.count > 0);
            $(this).find('.js-sheets').text(r.count > 0 && r.unit !== 'nos' ? sh + ' sheets' : '');
            $(this).find('.js-sqft').text(r.count > 0 && info ? f3(q) : '');
          });
          $s.find('.js-sub').text(info ? 'Subtotal: ' + f3(sec.sqft || 0) + ' sq ft · ' + (sec.sheets || 0) + ' sheets' : '');
          $s.find('.js-secsum').html(info && sec.sqft ? sumBox(sec.sqft, sec.logKg, P.vbomLogKey(b), sec.sqftPerTon) : '<div class="small text-muted">' + (info ? 'Enter the count for each width.' : 'Choose timber, thickness and log length.') + '</div>');
        });
        $('#cons').html(calc.consumption.length ? rtable(calc.consumption, true) : '<div class="p-3 small text-muted">Logs are worked out from the sections above.</div>');
        $('#byp').html(calc.byproducts.length ? rtable(calc.byproducts, false) + '<div class="pp-table-count">Waste and short core come into stock at no cost.</div>' : '<div class="p-3 small text-muted">No waste or short core in these BOMs.</div>');
        summary();
      }
      function summary() {
        if (!otherTouched) $('#f_otherCost').val(calc.labour || '');
        $('#otherHint').text('From the veneer BOMs: ' + PP.fmt.money(calc.labour));
        var kg = 0, mat = 0;
        calc.consumption.forEach(function (c) { kg += c.required; mat += c.required * S.avgCost(c.key, rec && rec.id); });
        var other = Number($('#f_otherCost').val()) || 0, short = $('tr.js-logrow[data-bad=1]').length;
        $('#vSum').html('<dl class="pp-dl pp-vsum-dl mb-2"><dt>Total sq ft</dt><dd class="pp-num fw-bold fs-5">' + f3(calc.sqft) + '</dd><dt>Log tons (BOM)</dt><dd class="pp-num">' + PP.fmt.num(kg / 1000, 3) + '</dd>' +
          '<dt>Log cost</dt><dd class="pp-num">' + PP.fmt.money(mat) + '</dd><dt>Labour + other</dt><dd class="pp-num">' + PP.fmt.money(other) + '</dd>' +
          '<dt class="text-success">Sq ft / ton</dt><dd class="pp-num text-success fw-semibold">' + (kg ? PP.fmt.num(calc.sqft / (kg / 1000), 2) : '—') + '</dd></dl>' +
          '<div class="pp-calc"><div class="pp-calc-label">Cost per sq ft</div><div class="pp-calc-value">' + money4(calc.sqft ? (mat + other) / calc.sqft : 0) + '</div><div class="pp-calc-formula">Logs ' + money4(calc.sqft ? mat / calc.sqft : 0) + ' + labour/other ' + money4(calc.sqft ? other / calc.sqft : 0) + '</div></div>' +
          (short ? '<div class="alert alert-danger small mt-3 mb-0"><i class="bi bi-exclamation-triangle me-1"></i>Not enough logs in stock for this production.</div>' : ''));
      }
      var $f = $('#vForm');
      $('#secs .js-sec').each(function () { fillSelects($(this)); });
      $('#addSec').on('click', function () { var $s = $(secHtml({})); $('#secs').append($s); fillSelects($s); draw(); });
      $f.on('click', '.js-del-sec', function () {
        if ($('#secs .js-sec').length === 1) { PP.toast('Keep at least one section.', 'warning'); return; }
        $(this).closest('.js-sec').remove(); draw();
      });
      $f.on('click', '.js-add-row', function () { $(this).closest('.js-sec').find('tbody').append(rowHtml('', null, true)); });
      $f.on('change', '.js-wood', function () { var $s = $(this).closest('.js-sec'); $s.find('.js-thk').val(''); $s.find('.js-len').val(''); fillSelects($s); draw(); });
      $f.on('change', '.js-thk', function () { var $s = $(this).closest('.js-sec'); $s.find('.js-len').val(''); fillSelects($s); draw(); });
      $f.on('change', '.js-len, .js-unit, #f_date', draw);
      $f.on('input', '.js-count, input.js-w', draw);
      $f.on('input', '#f_otherCost', function () { otherTouched = true; summary(); });
      draw();
      $f.validate({
        rules: { otherCost: { required: true, number: true, nonNegative: true } },
        submitHandler: function () {
          if (!PP.Auth.check('production.manage', 'record production')) return false;
          var secs = readSections();
          if (secs.some(function (s) { return !s.veneerBomId; })) { PP.toast('Choose timber, thickness and log length in every section.', 'danger'); return false; }
          if (secs.some(function (s) { return s.rows.some(function (r) { return r.count > 0 && !(r.widthIn > 0); }); })) { PP.toast('Enter the width (inches) for every extra row with a count.', 'danger'); return false; }
          if (secs.some(function (s) { return s.rows.some(function (r) { return r.count % 1; }); })) { PP.toast('Counts must be whole numbers.', 'danger'); return false; }
          var c = P.veneerCalc(secs, $('#f_date').val());
          if (c.sections.some(function (s) { return !s.sqft; })) { PP.toast('Enter at least one count in every section, or remove the empty section.', 'danger'); return false; }
          var short = c.consumption.filter(function (l) { return l.qty > S.balance(l.key, null, rec && rec.id) + 1e-9; })[0];
          if (short) { PP.toast('Not enough ' + S.labelOf(short.key) + ' in stock (' + PP.fmt.kg(S.balance(short.key, null, rec && rec.id)) + ').', 'danger'); return false; }
          var out = { kind: 'veneer', date: $('#f_date').val(), remarks: $('#f_remarks').val(), otherCost: PP.round2($('#f_otherCost').val()),
            sections: c.sections, outputs: c.outputs, consumption: c.consumption, byproducts: c.byproducts,
            productName: c.outputs.map(function (o) { return lineLabel(o); }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ') };
          var saved = rec ? DB.update('productions', rec.id, out)
            : DB.insert('productions', $.extend(out, { number: PP.nextNumber('VNR', out.date, 'productions', 'number'), createdBy: PP.Auth.user().id, createdByName: PP.Auth.user().name }));
          DB.update('productions', saved.id, { materialsCost: P.postVeneer(saved) });
          PP.go('production/veneer.html?view=' + saved.id, saved.number + ' saved. ' + PP.fmt.num(c.sqft, 3) + ' sq ft of veneer added to stock.');
          return false;
        }
      });
    },
    view: function (x) {
      var $p = $('#pp-page');
      if (!x || x.kind !== 'veneer') { $p.html(notFound('Production', 'veneer.html')); return; }
      $p.html(header(x));
      var made = sum(x.outputs), f3 = function (n) { return PP.fmt.num(n, 3); };
      var secHtml = (x.sections || []).map(function (sec, k) {
        var wood = (DB.get('subcategories', sec.woodSubId) || {}).name || '', th = (DB.get('thicknesses', sec.thicknessId) || {}).name || '', b = DB.get('veneerBoms', sec.veneerBomId);
        var lk = b ? P.vbomLogKey(b) : null, rate = lk ? S.avgCost(lk) : 0, t = (sec.logKg || 0) / 1000;
        return '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-layers"></i></span><h2>Section ' + (k + 1) + ' — ' + PP.veneerWidthName(sec.lengthIn) + ' · ' + PP.esc(th) + ' · ' + PP.esc(wood) + '</h2></div>' +
          '<div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><thead><tr><th>Width</th><th>Unit</th><th class="text-end">Count</th><th class="text-end">Sheets</th><th class="text-end">Sq ft</th></tr></thead><tbody>' +
          (sec.rows || []).map(function (r) {
            var u = r.unit === 'nos' ? 'nos' : ((DB.get('bundleSizes', r.unit) || {}).name || 'bundle');
            return '<tr><td class="td-primary pp-num">' + PP.veneerWidthName(r.widthIn) + '</td><td data-label="Unit"><span class="text-primary">' + PP.esc(u) + '</span></td><td class="text-end pp-num" data-label="Count">' + r.count + '</td>' +
              '<td class="text-end pp-num text-muted" data-label="Sheets">' + r.sheets + '</td><td class="text-end pp-num fw-semibold" data-label="Sq ft">' + f3(r.sqft) + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<div class="card-body border-top pp-vsum"><dl class="pp-dl pp-vsum-dl mb-0"><dt>Total sq ft</dt><dd class="pp-num fw-bold fs-5">' + f3(sec.sqft) + '</dd>' +
          '<dt>Log tons (BOM)</dt><dd class="pp-num">' + PP.fmt.num(t, 3) + '</dd><dt>Price / ton</dt><dd class="pp-num">' + PP.fmt.money(rate * 1000) + '</dd>' +
          '<dt class="text-success">Sq ft / ton</dt><dd class="pp-num text-success fw-semibold">' + PP.fmt.num(sec.sqftPerTon || 0, 2) + '</dd>' +
          '<dt class="text-success">Price / sq ft</dt><dd class="pp-num text-success fw-semibold">' + (sec.sqft ? money4(sec.logKg * rate / sec.sqft) : '—') + '</dd></dl></div></div>';
      }).join('');
      $p.append('<div class="row g-3"><div class="col-lg-8">' + secHtml + movementTable(x) + '</div>' +
        '<div class="col-lg-4"><div class="card pp-card"><div class="card-body"><dl class="pp-dl">' +
        '<dt>Veneer made</dt><dd class="pp-num fw-bold">' + f3(made) + ' sq ft</dd><dt>Logs used (BOM)</dt><dd class="pp-num">' + PP.fmt.kg(sum(x.consumption)) + '</dd>' +
        ((x.byproducts || []).filter(function (b) { return b.qty; }).map(function (b) { return '<dt>' + PP.esc(S.labelOf(b.key)) + '</dt><dd class="pp-num">' + qtyText(b.qty, S.parseKey(b.key).categoryId) + '</dd>'; }).join('')) +
        '<dt>Log cost</dt><dd class="pp-num">' + PP.fmt.money(x.materialsCost) + '</dd><dt>Labour + other</dt><dd class="pp-num">' + PP.fmt.money(x.otherCost) + '</dd>' +
        '<dt class="fw-bold text-body">Cost per sq ft</dt><dd class="pp-num fw-bold">' + money4(made ? cost(x) / made : 0) + '</dd>' + recordedBy(x) + '</dl></div></div></div></div>');
      bindDelete(x);
    }
  };

  /* ===================================================================
     PLYWOOD and RESIN PRODUCTION: several products in one entry.
     Each product = BOM × quantity (boards or batches); its materials are
     filled in from the BOM (editable) and its output comes in at
     materials + labour/other cost.
     =================================================================== */
  function multiProduction(cfg) {
    return {
      init: function () {
        var a = PP.qs('action');
        if (a === 'new') this.form(null);
        else if (a === 'edit') this.form(DB.get('productions', PP.qs('id')), true);
        else if (PP.qs('view')) this.view(DB.get('productions', PP.qs('view')));
        else register(cfg.kind, [
          { label: cfg.kind === 'resin' ? 'Recipes' : 'Products', render: function (x) { return '<span class="small">' + (x.items || []).map(function (it) { return PP.esc(cfg.qtyText(it)) + ' · ' + PP.esc(it.productName); }).join('<br>') + '</span>'; } },
          { label: cfg.outHead, cls: 'text-end pp-num fw-semibold', render: function (x) { return cfg.outText(sum(x.items, 'outQty')); } },
          { label: 'Materials', cls: 'text-end pp-num', render: function (x) { return PP.fmt.money(x.materialsCost); } },
          { label: 'Labour + other', cls: 'text-end pp-num', render: function (x) { return PP.fmt.money(x.otherCost); } },
          { label: 'Total cost', cls: 'text-end pp-num', render: function (x) { return PP.fmt.money(cost(x)); } }
        ], function (rows) {
          var out = rows.reduce(function (s, x) { return s + sum(x.items, 'outQty'); }, 0), c = rows.reduce(function (s, x) { return s + cost(x); }, 0);
          return kv('Entries', rows.length) + kv(cfg.outHead, cfg.outText(out)) + kv('Production cost', PP.fmt.money(c)) + kv('Average per ' + cfg.outUnit, money4(out ? c / out : 0));
        });
      },

      form: function (rec, editing) {
        var $p = $('#pp-page');
        if (!PP.Auth.can('production.manage')) { $p.html(PP.accessDeniedHtml()); return; }
        if (editing && (!rec || rec.kind !== cfg.kind)) { $p.html(notFound('Production', cfg.back)); return; }
        var title = rec ? 'Edit ' + rec.number : 'Record ' + KINDS[cfg.kind].title;
        $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Production' }, { label: KINDS[cfg.kind].title, href: KINDS[cfg.kind].page }, { label: title }],
          subtitle: cfg.formHelp }));
        var usedIds = rec ? (rec.items || []).map(function (it) { return it.bomId; }) : [];
        var boms = DB.where(cfg.bomColl, function (b) { return b.status === 'Active' || usedIds.indexOf(b.id) !== -1; }).sort(function (a, b) { return cfg.bomName(a).localeCompare(cfg.bomName(b)); });
        if (!boms.length) {
          $p.append('<div class="card pp-card">' + PP.emptyHtml({ icon: 'diagram-3', title: 'No ' + cfg.bomWord + ' yet', text: 'Create a ' + cfg.bomWord + ' first.', action: '<a class="btn btn-primary" href="' + cfg.bomPage + '?action=new">New ' + cfg.bomWord + '</a>' }) + '</div>');
          return;
        }
        var bomOpts = boms.map(function (b) { return { value: b.id, label: cfg.bomName(b) + (b.status !== 'Active' ? ' (inactive)' : '') }; });
        var x = rec || { date: PP.today(), items: [{ bomId: PP.qs('bom') || '', qty: '' }] };
        $p.append('<form id="mForm" novalidate><div class="row g-3"><div class="col-xl-8">' +
          '<div class="card pp-card"><div class="card-body"><div class="row g-3">' + PP.field({ name: 'date', label: 'Date', type: 'date', required: true, col: 'col-sm-4' }, x.date) +
          PP.field({ name: 'remarks', label: 'Remarks (optional)', col: 'col-sm-8', placeholder: cfg.remarksPh }, x.remarks) + '</div></div></div>' +
          '<div id="items" class="my-3"></div>' +
          '<button class="btn btn-light border w-100 mb-3" type="button" id="addItem"><i class="bi bi-plus-lg"></i> Add another ' + cfg.itemWord + '</button>' +
          '</div><div class="col-xl-4">' + stickyCard('Production cost', 'mSum') + '</div></div>' +
          '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?view=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save production</button></div></form>');
        var seq = 0;
        function blockHtml() {
          var i = seq++;
          return '<div class="card pp-card js-item" data-i="' + i + '"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-' + KINDS[cfg.kind].icon + '"></i></span><h2 class="js-item-title">' + cfg.titleWord + ' ' + (i + 1) + '</h2>' +
            '<button class="btn btn-sm btn-light border ms-auto js-del-item" type="button"><i class="bi bi-x-lg"></i> Remove</button></div><div class="card-body"><div class="row g-3">' +
            '<div class="col-sm-7"><label class="form-label">' + cfg.bomLabel + ' <span class="text-danger">*</span></label><select class="form-select js-bom" name="bom_' + i + '" required>' + opt(bomOpts, '', 'Choose…') + '</select></div>' +
            '<div class="col-sm-5"><label class="form-label">' + cfg.qtyLabel + ' <span class="text-danger">*</span></label><input class="form-control pp-num js-n" type="number" min="' + cfg.step + '" step="' + cfg.step + '" name="n_' + i + '" required placeholder="0" inputmode="decimal"></div>' +
            '</div></div><div class="js-mats"></div><div class="card-body pt-0"><div class="row g-3">' +
            '<div class="col-sm-6"><label class="form-label">' + cfg.outLabel + '</label><input class="form-control pp-num js-out" type="number" min="0" step="' + cfg.outStep + '" name="out_' + i + '"' + (cfg.outEditable ? '' : ' readonly tabindex="-1"') + '><div class="form-text js-out-hint"></div></div>' +
            '<div class="col-sm-6"><label class="form-label">Labour + other expenses (₹)</label><input class="form-control pp-num js-other" type="number" min="0" step="0.01" name="oc_' + i + '"><div class="form-text js-other-hint"></div></div>' +
            '</div></div></div>';
        }
        function addBlock(it) {
          var $b = $(blockHtml()).appendTo('#items');
          var st = { actual: {}, otherTouched: false, outTouched: false };
          if (it && it.bomId) {
            $b.find('.js-bom').val(it.bomId);
            if (it.qty) $b.find('.js-n').val(it.qty);
            (it.consumption || []).forEach(function (c) { st.actual[c.key] = c.qty; });
            if (it.otherCost !== undefined && it.qty) { var b0 = DB.get(cfg.bomColl, it.bomId); st.otherTouched = !b0 || PP.round2(P.extraPerUnit(b0) * it.qty) !== PP.round2(it.otherCost); $b.find('.js-other').val(it.otherCost); }
            if (it.outQty !== undefined && it.qty) { var b1 = DB.get(cfg.bomColl, it.bomId); st.outTouched = !b1 || PP.round2(cfg.outQty(b1, it.qty)) !== PP.round2(it.outQty); $b.find('.js-out').val(it.outQty); }
          }
          $b.data('st', st);
          drawBlock($b);
          renumber();
        }
        function renumber() { $('#items .js-item').each(function (i) { $(this).find('.js-item-title').text(cfg.titleWord + ' ' + (i + 1)); }); }
        function bomOf($b) { return DB.get(cfg.bomColl, $b.find('.js-bom').val()); }
        function nOf($b) { var v = Number($b.find('.js-n').val()) || 0; return cfg.whole ? Math.max(0, Math.round(v)) : Math.max(0, PP.round2(v)); }
        function drawBlock($b) {
          var b = bomOf($b), n = nOf($b), st = $b.data('st');
          if (!b) { $b.find('.js-mats').html('<div class="px-3 pb-3 small text-muted">Choose a ' + cfg.bomWord + '.</div>'); summary(); return; }
          var list = cfg.needed(b, n);
          $b.find('.js-mats').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Material</th><th class="text-end">Per ' + cfg.unitSingle + '</th><th class="text-end">BOM need</th><th class="text-end" style="width:150px">Actually used</th><th class="text-end">In stock</th></tr></thead><tbody>' +
            list.map(function (m, i) {
              var cat = S.parseKey(m.key).categoryId, val = st.actual[m.key] !== undefined ? st.actual[m.key] : m.required;
              return '<tr class="js-mat" data-key="' + PP.esc(m.key) + '" data-req="' + m.required + '" data-per="' + m.perUnit + '"><td class="td-primary">' + PP.esc(S.labelOf(m.key)) + '</td><td class="text-end pp-num" data-label="Per ' + cfg.unitSingle + '">' + qtyText(m.perUnit, cat) + '</td>' +
                '<td class="text-end pp-num" data-label="BOM need">' + qtyText(m.required, cat) + '</td>' +
                '<td data-label="Actually used"><input class="form-control form-control-sm text-end pp-num js-act" type="number" min="0" step="0.01" name="act_' + $b.data('i') + '_' + i + '" value="' + val + '" aria-label="Actual ' + PP.esc(S.labelOf(m.key)) + '"></td>' +
                '<td class="text-end pp-num js-av" data-label="In stock">' + qtyText(S.balance(m.key, null, rec && rec.id), cat) + '</td></tr>';
            }).join('') + '</tbody></table></div>' + (cfg.matNote ? '<div class="pp-table-count">' + cfg.matNote(b) + '</div>' : ''));
          if (!st.otherTouched) $b.find('.js-other').val(n ? PP.round2(P.extraPerUnit(b) * n) : '');
          $b.find('.js-other-hint').text('BOM: ' + PP.fmt.money(P.extraPerUnit(b)) + ' per ' + cfg.unitSingle);
          if (!st.outTouched) $b.find('.js-out').val(n ? PP.round2(cfg.outQty(b, n)) : '');
          $b.find('.js-out-hint').text(cfg.outHint(b));
          summary();
        }
        function readBlock($b) {
          var b = bomOf($b);
          return { bom: b, qty: nOf($b), outQty: PP.round2(Number($b.find('.js-out').val()) || 0), otherCost: PP.round2(Number($b.find('.js-other').val()) || 0),
            consumption: $b.find('tr.js-mat').map(function () { return { key: $(this).data('key'), perUnit: Number($(this).data('per')), required: Number($(this).data('req')), qty: PP.round2(Number($(this).find('.js-act').val()) || 0) }; }).get() };
        }
        function totalsByKey() {
          var t = {};
          $('#items .js-item').each(function () { readBlock($(this)).consumption.forEach(function (c) { t[c.key] = (t[c.key] || 0) + c.qty; }); });
          return t;
        }
        function summary() {
          var t = totalsByKey(), short = Object.keys(t).filter(function (k) { return t[k] > S.balance(k, null, rec && rec.id) + 1e-9; });
          $('tr.js-mat').each(function () {
            var bad = short.indexOf($(this).data('key')) !== -1;
            $(this).find('.js-act').toggleClass('is-invalid', bad); $(this).find('.js-av').toggleClass('text-danger fw-semibold', bad);
          });
          var rows = '', mat = 0, oth = 0, out = 0;
          $('#items .js-item').each(function () {
            var r = readBlock($(this)), m = r.consumption.reduce(function (s, c) { return s + c.qty * S.avgCost(c.key, rec && rec.id); }, 0);
            mat += m; oth += r.otherCost; out += r.outQty;
            if (r.bom) rows += '<dt>' + PP.esc(cfg.bomName(r.bom)) + '<div class="text-muted">' + cfg.outText(r.outQty) + ' · ' + money4(r.outQty ? (m + r.otherCost) / r.outQty : 0) + ' per ' + cfg.outUnit + '</div></dt><dd class="text-end pp-num">' + PP.fmt.money(m + r.otherCost) + '</dd>';
          });
          $('#mSum').html('<dl class="pp-dl small mb-2">' + rows + '<dt>Materials</dt><dd class="text-end pp-num">' + PP.fmt.money(mat) + '</dd><dt>Labour + other</dt><dd class="text-end pp-num">' + PP.fmt.money(oth) + '</dd></dl>' +
            '<div class="pp-calc"><div class="pp-calc-label">Total production cost</div><div class="pp-calc-value">' + PP.fmt.money(mat + oth) + '</div><div class="pp-calc-formula">' + cfg.outText(out) + ' added to stock</div></div>' +
            (short.length ? '<div class="alert alert-danger small mt-3 mb-0"><i class="bi bi-exclamation-triangle me-1"></i>Short in stock: ' + short.map(function (k) { return PP.esc(S.labelOf(k)); }).join(', ') + '.</div>' : ''));
        }
        (x.items || []).forEach(addBlock);
        var $f = $('#mForm');
        $('#addItem').on('click', function () { addBlock(null); $('#items .js-item').last().find('.js-bom').trigger('focus'); });
        $f.on('click', '.js-del-item', function () {
          if ($('#items .js-item').length === 1) { PP.toast('Keep at least one ' + cfg.itemWord + '.', 'warning'); return; }
          $(this).closest('.js-item').remove(); renumber(); summary();
        });
        $f.on('change', '.js-bom', function () { var $b = $(this).closest('.js-item'); $b.data('st', { actual: {}, otherTouched: false, outTouched: false }); drawBlock($b); });
        $f.on('input', '.js-n', function () { var $b = $(this).closest('.js-item'), st = $b.data('st'); st.actual = {}; drawBlock($b); });
        $f.on('input', '.js-act', function () { var $b = $(this).closest('.js-item'); $b.data('st').actual[$(this).closest('tr').data('key')] = Number($(this).val()) || 0; summary(); });
        $f.on('input', '.js-other', function () { $(this).closest('.js-item').data('st').otherTouched = true; summary(); });
        $f.on('input', '.js-out', function () { $(this).closest('.js-item').data('st').outTouched = true; summary(); });
        $f.validate({
          submitHandler: function () {
            if (!PP.Auth.check('production.manage', 'record production')) return false;
            var blocks = $('#items .js-item').map(function () { return readBlock($(this)); }).get();
            if (blocks.some(function (r) { return !r.bom || !(r.qty > 0); })) { PP.toast('Choose a ' + cfg.bomWord + ' and enter ' + cfg.qtyLabel.toLowerCase() + ' for every ' + cfg.itemWord + '.', 'danger'); return false; }
            if (cfg.whole && blocks.some(function (r) { return Number($('#items .js-item').eq(blocks.indexOf(r)).find('.js-n').val()) % 1; })) { PP.toast('Enter whole ' + cfg.unitPlural + '.', 'danger'); return false; }
            var ids = blocks.map(function (r) { return r.bom.id; });
            if (ids.some(function (v, i) { return ids.indexOf(v) !== i; })) { PP.toast('Each ' + cfg.bomWord + ' can be used once per entry. Add the quantities together.', 'danger'); return false; }
            if (blocks.some(function (r) { return !(r.outQty > 0); })) { PP.toast('Enter the ' + cfg.outLabel.toLowerCase() + ' for every ' + cfg.itemWord + '.', 'danger'); return false; }
            var t = totalsByKey(), short = Object.keys(t).filter(function (k) { return t[k] > S.balance(k, null, rec && rec.id) + 1e-9; })[0];
            if (short) { PP.toast('Not enough ' + S.labelOf(short) + ' in stock (' + qtyText(S.balance(short, null, rec && rec.id), S.parseKey(short).categoryId) + ').', 'danger'); return false; }
            var items = blocks.map(function (r) {
              return { bomId: r.bom.id, productName: cfg.bomName(r.bom), outputKey: cfg.outputKey(r.bom), qty: r.qty, outQty: r.outQty, otherCost: r.otherCost, consumption: r.consumption };
            });
            var out = { kind: cfg.kind, date: $('#f_date').val(), remarks: $('#f_remarks').val(), items: items,
              productName: items.map(function (i) { return i.productName; }).join(', '), otherCost: PP.round2(sum(items, 'otherCost')), boards: cfg.kind === 'plywood' ? sum(items, 'outQty') : undefined };
            var saved = rec ? DB.update('productions', rec.id, out)
              : DB.insert('productions', $.extend(out, { number: PP.nextNumber(cfg.prefix, out.date, 'productions', 'number'), createdBy: PP.Auth.user().id, createdByName: PP.Auth.user().name }));
            var mat = P.postItems(saved);
            DB.update('productions', saved.id, { items: saved.items, materialsCost: mat });
            PP.go(KINDS[cfg.kind].page + '?view=' + saved.id, saved.number + ' saved. ' + cfg.outText(sum(items, 'outQty')) + ' added to stock.');
            return false;
          }
        });
      },

      view: function (x) {
        var $p = $('#pp-page');
        if (!x || x.kind !== cfg.kind) { $p.html(notFound('Production', cfg.back)); return; }
        $p.html(header(x));
        var out = sum(x.items, 'outQty');
        var itemsTable = '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-list-ul"></i></span><h2>' + (cfg.kind === 'resin' ? 'Recipes' : 'Products') + '</h2></div>' +
          '<div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><thead><tr><th>' + cfg.bomLabel + '</th>' + (cfg.outEditable ? '<th class="text-end">' + cfg.qtyLabel + '</th>' : '') + '<th class="text-end">' + cfg.outHead + '</th><th class="text-end">Materials</th><th class="text-end">Labour + other</th><th class="text-end">Cost per ' + cfg.outUnit + '</th></tr></thead><tbody>' +
          (x.items || []).map(function (it) {
            return '<tr><td class="td-primary"><a href="' + cfg.bomPage + '?id=' + it.bomId + '">' + PP.esc(it.productName) + '</a></td>' + (cfg.outEditable ? '<td class="text-end pp-num" data-label="' + cfg.qtyLabel + '">' + PP.fmt.num(it.qty, cfg.whole ? 0 : 2) + '</td>' : '') +
              '<td class="text-end pp-num fw-semibold" data-label="' + cfg.outHead + '">' + cfg.outText(it.outQty) + '</td><td class="text-end pp-num" data-label="Materials">' + PP.fmt.money(it.materialsCost) + '</td>' +
              '<td class="text-end pp-num" data-label="Labour + other">' + PP.fmt.money(it.otherCost) + '</td><td class="text-end pp-num" data-label="Cost per ' + cfg.outUnit + '">' + money4(it.outQty ? ((it.materialsCost || 0) + it.otherCost) / it.outQty : 0) + '</td></tr>';
          }).join('') + '</tbody></table></div></div>';
        $p.append('<div class="row g-3"><div class="col-lg-8">' + itemsTable +
          (x.items || []).map(function (it) { return bomVsActual(it.consumption, 'BOM vs actual · ' + it.productName); }).join('') + movementTable(x) + '</div>' +
          '<div class="col-lg-4"><div class="card pp-card"><div class="card-body"><dl class="pp-dl">' +
          '<dt>' + cfg.outHead + '</dt><dd class="pp-num fw-bold">' + cfg.outText(out) + '</dd>' +
          '<dt>Materials</dt><dd class="pp-num">' + PP.fmt.money(x.materialsCost) + '</dd><dt>Labour + other</dt><dd class="pp-num">' + PP.fmt.money(x.otherCost) + '</dd>' +
          '<dt class="fw-bold text-body">Total cost</dt><dd class="pp-num fw-bold">' + PP.fmt.money(cost(x)) + '</dd><dt>Average per ' + cfg.outUnit + '</dt><dd class="pp-num">' + money4(out ? cost(x) / out : 0) + '</dd>' +
          recordedBy(x) + '</dl></div></div></div></div>');
        bindDelete(x);
      }
    };
  }

  PP.pages.plywoodProduction = multiProduction({
    kind: 'plywood', prefix: 'PRD', back: 'plywood.html', titleWord: 'Product', itemWord: 'product', bomColl: 'boms', bomWord: 'plywood BOM', bomPage: 'bom.html',
    bomLabel: 'Product (BOM)', qtyLabel: 'Boards made', unitSingle: 'board', unitPlural: 'boards', whole: true, step: '1',
    outLabel: 'Boards into stock', outStep: '1', outEditable: false, outHead: 'Boards made', outUnit: 'board',
    remarksPh: 'e.g. Hot press 2, night shift',
    formHelp: 'Add each product pressed. Materials are filled in from its BOM (with the waste allowance) — change them if actual use was different.',
    bomName: P.bomName, outputKey: P.bomOutputKey,
    outQty: function (b, n) { return n; },
    outText: function (n) { return PP.fmt.num(n) + ' board' + (Number(n) === 1 ? '' : 's'); },
    qtyText: function (it) { return PP.fmt.num(it.qty) + ' boards'; },
    outHint: function () { return 'Same as boards made.'; },
    matNote: function (b) { return 'BOM need includes the ' + PP.fmt.num(b.wastePct, 1) + '% waste allowance.'; },
    needed: function (b, n) {
      var w = 1 + Number(b.wastePct || 0) / 100, list = [];
      (b.lines || []).forEach(function (l) {
        var k = P.lineKey(l), ex = list.filter(function (y) { return y.key === k; })[0];
        if (ex) { ex.perUnit += l.qty; ex.required = PP.round2(ex.perUnit * n * w); return; }
        list.push({ key: k, perUnit: l.qty, required: PP.round2(l.qty * n * w) });
      });
      list.push({ key: resinKey(b), perUnit: Number(b.resinKg), required: PP.round2(Number(b.resinKg) * n * w) });
      return list;
    }
  });

  PP.pages.resinProduction = multiProduction({
    kind: 'resin', prefix: 'RSN', back: 'resin.html', titleWord: 'Batch', itemWord: 'recipe', bomColl: 'resinBoms', bomWord: 'resin BOM', bomPage: 'resin-bom.html',
    bomLabel: 'Recipe (resin BOM)', qtyLabel: 'Batches', unitSingle: 'batch', unitPlural: 'batches', whole: false, step: '0.01',
    outLabel: 'Resin made (kg)', outStep: '0.01', outEditable: true, outHead: 'Resin made', outUnit: 'kg',
    remarksPh: 'e.g. Reactor 1, morning cook',
    formHelp: 'Add each recipe cooked and the number of batches. Chemicals and resin out are filled in from the BOM — change them to the actual figures.',
    bomName: function (r) { return r.name; }, outputKey: function (r) { return P.resinOutputKey(r); },
    outQty: function (r, n) { return Number(r.outputKg) * n; },
    outText: function (n) { return PP.fmt.kg(n); },
    qtyText: function (it) { return PP.fmt.num(it.qty, 2) + ' batch' + (Number(it.qty) === 1 ? '' : 'es'); },
    outHint: function (r) { return 'BOM: ' + PP.fmt.kg(r.outputKg) + ' per batch. Change it to the actual yield.'; },
    needed: function (r, n) { return (r.lines || []).map(function (l) { return { key: l.key, perUnit: l.qty, required: PP.round2(l.qty * n) }; }); }
  });

  /* ===================================================================
     DRYER LOG: date & time, number of employees, steam reading + photo.
     Photos are kept in the browser's image store under "dryer:<id>".
     =================================================================== */
  function dryerPhotoUrl(d) {
    return PP.Images.get('dryer:' + d.id).then(function (b) { return b ? URL.createObjectURL(b) : null; }).catch(function () { return null; });
  }
  function dtText(v) { return v ? PP.fmt.dateTime(v.length === 16 ? v + ':00' : v) : '—'; }
  PP.pages.dryerLog = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get('dryerLogs', PP.qs('id')), true);
      else if (PP.qs('id')) this.view(DB.get('dryerLogs', PP.qs('id')));
      else this.list();
    },
    list: function () {
      var can = PP.Auth.can('production.manage'), $p = $('#pp-page');
      $p.html(PP.pageHeader({ title: 'Dryer Log', crumbs: [{ label: 'Production' }, { label: 'Dryer Log' }],
        subtitle: 'One entry per dryer reading: date and time, employees on the dryer, the steam reading and a photo of it.',
        actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> New dryer entry</a>' : '' }));
      $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
        '<div><label class="form-label" for="from">From</label><input class="form-control" type="date" id="from"></div><div><label class="form-label" for="to">To</label><input class="form-control" type="date" id="to"></div>' +
        '<div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Dryer or remarks"></div></div>' +
        '</div></div><div class="px-3 pt-3" id="totals"></div><div id="tbl"></div></div>');
      var t = new PP.Table($('#tbl'), { pageSize: 15, empty: { icon: 'thermometer-sun', title: 'No dryer entries yet', text: can ? 'Add the first dryer reading.' : 'Nothing recorded.' }, columns: [
        { label: 'Date & time', primary: true, render: function (d) { return '<a class="fw-semibold" href="?id=' + d.id + '">' + dtText(d.dateTime) + '</a>'; } },
        { label: 'Dryer', render: function (d) { return PP.esc(d.dryer || '—'); } },
        { label: 'Employees', cls: 'text-end pp-num', render: function (d) { return PP.fmt.num(d.employees); } },
        { label: 'Steam', cls: 'text-end pp-num fw-semibold', render: function (d) { return PP.fmt.num(d.steam, 2); } },
        { label: 'Photo', render: function (d) { return d.hasPhoto ? '<i class="bi bi-image text-success" title="Photo attached"></i> Yes' : '<span class="text-muted">—</span>'; } },
        { label: 'Remarks', render: function (d) { return '<span class="small">' + PP.esc(d.remarks || '') + '</span>'; } },
        { label: '', actions: true, render: function (d) { return viewButtons(can, d.id); } }
      ] });
      function apply() {
        var from = $('#from').val(), to = $('#to').val(), q = $('#q').val().trim();
        var rows = DB.where('dryerLogs', function (d) { var day = (d.dateTime || '').slice(0, 10); return (!from || day >= from) && (!to || day <= to) && PP.matches(q, [d.dryer, d.remarks]); })
          .sort(function (a, b) { return String(b.dateTime).localeCompare(String(a.dateTime)); });
        var avg = rows.length ? rows.reduce(function (s, d) { return s + Number(d.steam || 0); }, 0) / rows.length : 0;
        $('#totals').html('<div class="pp-kv-strip">' + kv('Entries', rows.length) + kv('Average steam', PP.fmt.num(avg, 2)) +
          kv('Average employees', PP.fmt.num(rows.length ? rows.reduce(function (s, d) { return s + Number(d.employees || 0); }, 0) / rows.length : 0, 1)) + '</div>');
        t.setRows(rows);
      }
      $p.on('input change', '.pp-toolbar input', apply);
      apply();
    },
    form: function (rec, editing) {
      var $p = $('#pp-page'), self = this;
      if (!PP.Auth.can('production.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && !rec) { $p.html(notFound('Dryer entry', 'dryer.html')); return; }
      var now = new Date(), pad = function (n) { return String(n).padStart(2, '0'); };
      var d = rec || { dateTime: PP.today() + 'T' + pad(now.getHours()) + ':' + pad(now.getMinutes()), employees: '', steam: '', dryer: '' };
      var title = rec ? 'Edit dryer entry' : 'New Dryer Entry';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Production' }, { label: 'Dryer Log', href: 'production/dryer.html' }, { label: title }] }));
      $p.append('<form id="dForm" class="pp-form-narrow" novalidate><div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'dateTime', label: 'Date and time', type: 'datetime-local', required: true, col: 'col-md-6' }, d.dateTime) +
        PP.field({ name: 'dryer', label: 'Dryer (optional)', col: 'col-md-6', placeholder: 'e.g. Dryer 1', attrs: ' maxlength="30"' }, d.dryer) +
        PP.field({ name: 'employees', label: 'Number of employees', type: 'number', required: true, col: 'col-md-6', min: 0, step: '1', placeholder: 'e.g. 6', attrs: ' inputmode="numeric"' }, d.employees) +
        PP.field({ name: 'steam', label: 'Steam', type: 'number', required: true, col: 'col-md-6', min: 0, step: '0.01', placeholder: 'Reading', help: 'The steam reading as shown on the gauge' }, d.steam) +
        '<div class="col-12 pp-field"><label class="form-label">Steam photo <span class="text-danger">*</span></label>' +
        '<div class="pp-image-slot" id="slot_steam" style="max-width:320px"><div class="pp-image-preview"><i class="bi bi-image"></i></div><div class="pp-image-meta"><span class="small">Photo of the steam gauge</span><span class="d-flex gap-1">' +
        '<label class="btn btn-sm btn-light border mb-0" for="img_steam"><i class="bi bi-upload"></i><span class="js-upload-label">Upload</span></label>' +
        '<button class="btn btn-sm btn-light border btn-icon text-danger d-none js-img-remove" type="button" aria-label="Remove photo"><i class="bi bi-x-lg"></i></button></span></div>' +
        '<input class="pp-image-input validate-hidden" type="file" accept="image/*" capture="environment" id="img_steam" name="img_steam"></div></div>' +
        PP.field({ name: 'remarks', label: 'Remarks (optional)', type: 'textarea', col: 'col-12', placeholder: 'e.g. Low pressure after 3 pm' }, d.remarks) +
        '</div></div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?id=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save entry</button></div></form>');
      var photo = null;
      function show() {
        var $s = $('#slot_steam');
        $s.toggleClass('has-image', !!photo);
        $s.find('.pp-image-preview').html(photo ? '<img src="' + photo.url + '" alt="Steam photo">' : '<i class="bi bi-image"></i>');
        $s.find('.js-upload-label').text(photo ? 'Replace' : 'Upload');
        $s.find('.js-img-remove').toggleClass('d-none', !photo);
      }
      if (rec) dryerPhotoUrl(rec).then(function (u) { if (u) { photo = { url: u, existing: true }; show(); } });
      var $f = $('#dForm');
      $f.on('change', '#img_steam', function () {
        var input = this, file = this.files && this.files[0];
        if (!file) return;
        if (!/^image\//.test(file.type)) { PP.toast('Please choose an image file (JPG or PNG).', 'danger'); input.value = ''; return; }
        if (file.size > 10 * 1024 * 1024) { PP.toast('That image is larger than 10 MB.', 'danger'); input.value = ''; return; }
        PP.Images.compress(file).then(function (blob) {
          photo = { blob: blob, url: URL.createObjectURL(blob), changed: true };
          show(); input.value = ''; $f.validate().element(input);
        }).catch(function (err) { PP.toast(err.message, 'danger'); input.value = ''; });
      });
      $f.on('click', '.js-img-remove', function () { photo = null; show(); });
      $f.validate({
        rules: {
          employees: { required: true, number: true, nonNegative: true, custom: { fn: function (v) { return Number(v) % 1 ? 'Enter a whole number.' : true; } } },
          steam: { required: true, number: true, nonNegative: true },
          dateTime: { required: true, custom: { fn: function (v) { return v && v.slice(0, 10) > PP.today() ? 'Date cannot be in the future.' : true; } } },
          img_steam: { custom: { fn: function () { return photo ? true : 'Upload a photo of the steam reading.'; } } }
        },
        submitHandler: function () {
          if (!PP.Auth.check('production.manage', 'save dryer entries')) return false;
          var out = { dateTime: $('#f_dateTime').val(), dryer: $('#f_dryer').val().trim(), employees: Number($('#f_employees').val()), steam: Number($('#f_steam').val()), remarks: $('#f_remarks').val(), hasPhoto: true };
          var saved = rec ? DB.update('dryerLogs', rec.id, out) : DB.insert('dryerLogs', $.extend(out, { createdBy: PP.Auth.user().id, createdByName: PP.Auth.user().name }));
          var write = photo && photo.changed ? PP.Images.put('dryer:' + saved.id, photo.blob) : Promise.resolve();
          write.then(function () { PP.go('production/dryer.html?id=' + saved.id, 'Dryer entry saved.'); })
            .catch(function (e) { PP.toast('Could not save the photo: ' + (e && e.message ? e.message : 'storage error'), 'danger'); });
          return false;
        }
      });
      self.photo = photo;
    },
    view: function (d) {
      var $p = $('#pp-page');
      if (!d) { $p.html(notFound('Dryer entry', 'dryer.html')); return; }
      var can = PP.Auth.can('production.manage');
      $p.html(PP.pageHeader({ title: 'Dryer · ' + dtText(d.dateTime), crumbs: [{ label: 'Production' }, { label: 'Dryer Log', href: 'production/dryer.html' }, { label: dtText(d.dateTime) }],
        actions: can ? '<a class="btn btn-light" href="?action=edit&id=' + d.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '' }));
      $p.append('<div class="row g-3"><div class="col-lg-6"><div class="card pp-card"><div class="card-body"><dl class="pp-dl">' +
        '<dt>Date and time</dt><dd>' + dtText(d.dateTime) + '</dd><dt>Dryer</dt><dd>' + (PP.esc(d.dryer) || '—') + '</dd>' +
        '<dt>Employees</dt><dd class="pp-num">' + PP.fmt.num(d.employees) + '</dd><dt>Steam</dt><dd class="pp-num fw-bold">' + PP.fmt.num(d.steam, 2) + '</dd>' +
        '<dt>Remarks</dt><dd>' + (PP.esc(d.remarks) || '—') + '</dd><dt>Recorded by</dt><dd>' + PP.esc(d.createdByName || '') + '<br><span class="small text-muted">' + PP.fmt.dateTime(d.createdAt) + '</span></dd></dl></div></div></div>' +
        '<div class="col-lg-6"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-camera"></i></span><h2>Steam photo</h2></div><div class="card-body" id="photo"><div class="small text-muted">Loading…</div></div></div></div></div>');
      dryerPhotoUrl(d).then(function (u) { $('#photo').html(u ? '<img src="' + u + '" alt="Steam reading photo" class="img-fluid rounded border">' : '<div class="small text-muted">No photo saved for this entry.</div>'); });
      $('#delBtn').on('click', function () {
        if (!PP.Auth.check('production.manage', 'delete dryer entries')) return;
        PP.confirmInline($(this), { text: 'Delete this dryer entry?', onConfirm: function () {
          PP.Images.remove('dryer:' + d.id).catch(function () {});
          DB.remove('dryerLogs', d.id); PP.go('production/dryer.html', 'Dryer entry deleted.');
        } });
      });
    }
  };

  /* ===================================================================
     YARD STOCK CHECK — logs lie in one mixed pile per wood type, so they
     cannot be counted log by log. Each period the supervisor estimates
     what is left in tonnes. The system compares it with the stock the BOM says should be
     left, and the owner decides whether the BOM ratio changes.
     =================================================================== */
  var Y = PP.Yard;
  function woodTypes() {
    return DB.where('subcategories', function (x) { return x.categoryId === 'cat_wood' && x.status !== 'Inactive'; })
      .sort(function (a, b) { return Y.bomsFor(S.key('cat_wood', b.id)).length - Y.bomsFor(S.key('cat_wood', a.id)).length || String(a.name).localeCompare(b.name); });
  }
  function woodName(key) { return (DB.get('subcategories', S.parseKey(key).subcategoryId) || {}).name || S.labelOf(key); }
  function tSigned(kg) { return (kg > 0 ? '+' : kg < 0 ? '−' : '') + Y.tons(Math.abs(kg)); }
  function moneySigned(v) { return (v > 0 ? '' : v < 0 ? '−' : '') + PP.fmt.money(Math.abs(v)); }
  function varianceText(kg, val) {
    if (Math.abs(kg) < 0.5) return '<span class="text-success">Matches the BOM</span>';
    return '<span class="' + (kg > 0 ? 'text-danger' : 'text-success') + ' fw-semibold">' + Y.tons(Math.abs(kg)) + ' ' + (kg > 0 ? 'short' : 'extra') + '</span>' +
      ' <span class="small text-muted">' + PP.fmt.money(Math.abs(val)) + '</span>';
  }
  function ratio(sqftVal, kg) { return kg > 0 ? PP.fmt.num(sqftVal / (kg / 1000), 0) + ' sq ft/t' : '—'; }
  /** One row of the BOM vs calculated table. worseIfHigher: a higher calculated figure means more logs used. */
  function cmpRow(label, bom, calc, fmt, worseIfHigher) {
    var ok = bom !== null && calc !== null && isFinite(bom) && isFinite(calc), d = ok ? calc - bom : 0, pct = ok && bom ? d / bom * 100 : null;
    var bad = worseIfHigher ? d > 0 : d < 0, tiny = !ok || Math.abs(pct || 0) < 0.5;
    return '<tr><td class="td-primary">' + label + '</td><td class="text-end pp-num" data-label="By the BOM">' + (bom === null || !isFinite(bom) ? '—' : fmt(bom)) + '</td>' +
      '<td class="text-end pp-num fw-semibold" data-label="Calculated">' + (calc === null || !isFinite(calc) ? '—' : fmt(calc)) + '</td>' +
      '<td class="text-end pp-num" data-label="Difference">' + (!ok ? '—' : tiny ? '<span class="text-success">Same</span>' :
        '<span class="' + (bad ? 'text-danger' : 'text-success') + '">' + (d > 0 ? '+' : '−') + fmt(Math.abs(d)) + ' <span class="small">(' + (d > 0 ? '+' : '−') + PP.fmt.num(Math.abs(pct), 1) + '%)</span></span>') + '</td></tr>';
  }
  function yardStatus(c) { return c.status === 'Closed' ? '<span class="badge text-bg-success pp-badge">' + 'Closed' + '</span>' : '<span class="badge text-bg-warning pp-badge">Waiting for owner</span>'; }

  PP.pages.yardCheck = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get('yardChecks', PP.qs('id')), true);
      else if (PP.qs('id')) this.view(DB.get('yardChecks', PP.qs('id')));
      else this.list();
    },
    list: function () {
      var can = PP.Auth.can('production.manage'), $p = $('#pp-page');
      $p.html(PP.pageHeader({ title: 'Yard Stock Check', crumbs: [{ label: 'Production' }, { label: 'Yard Stock Check' }],
        subtitle: 'Logs lie in one pile per wood type, so the yard stock below is an estimate: received minus what the veneer BOM says was used. Check the yard each period; the owner then updates the BOM from the check.',
        actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> New yard check</a>' : '' }));
      var cards = woodTypes().map(function (w) {
        var key = S.key('cat_wood', w.id), bal = S.balance(key), last = Y.lastClosed(key), boms = Y.bomsFor(key);
        var pending = Y.all(key).filter(function (c) { return c.status !== 'Closed'; })[0];
        var days = last ? Math.round((new Date(PP.today()) - new Date(last.date)) / 864e5) : null;
        return '<div class="col-md-6 col-xl-4"><div class="card pp-card h-100 pp-yard-card"><div class="card-body">' +
          '<div class="d-flex justify-content-between align-items-start gap-2"><div><div class="text-muted small">' + PP.esc(w.name) + ' logs · estimate</div>' +
          '<div class="fs-3 fw-bold pp-num">' + Y.tons(bal) + '</div></div>' +
          (can && !pending ? '<a class="btn btn-sm btn-light border" href="?action=new&wood=' + w.id + '"><i class="bi bi-rulers"></i> Check</a>' : '') + '</div>' +
          '<div class="small mt-2">' + (last ? 'Last checked ' + PP.fmt.date(last.date) + ' (' + days + ' day' + (days === 1 ? '' : 's') + ' ago) · ' + varianceText(Number(last.varianceKg), Number(last.varianceValue)) : '<span class="text-muted">Not checked yet</span>') + '</div>' +
          (pending ? '<div class="small mt-1"><a href="?id=' + pending.id + '">' + PP.esc(pending.number) + '</a> is waiting for the owner</div>' : '') +
          '<div class="small text-muted mt-1">' + (boms.length ? boms.length + ' veneer BOM' + (boms.length === 1 ? '' : 's') + ' use these logs' : 'No veneer BOM uses these logs') + '</div>' +
          '</div></div></div>';
      }).join('');
      $p.append('<div class="row g-3 mb-3">' + (cards || '<div class="col-12"><div class="alert alert-light border">Add wood subcategories (Masters → Categories) to track logs.</div></div>') + '</div>');
      $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
        '<div><label class="form-label" for="wood">Wood type</label><select class="form-select" id="wood"><option value="">All</option>' + woodTypes().map(function (w) { return '<option value="' + S.key('cat_wood', w.id) + '">' + PP.esc(w.name) + '</option>'; }).join('') + '</select></div>' +
        '<div><label class="form-label" for="st">Status</label><select class="form-select" id="st"><option value="">All</option><option>Waiting for owner</option><option>Closed</option></select></div>' +
        '</div></div><div id="tbl"></div></div>');
      var t = new PP.Table($('#tbl'), { pageSize: 15, empty: { icon: 'rulers', title: 'No yard checks yet', text: can ? 'Record the first yard check at the end of a period.' : 'Nothing recorded.' }, columns: [
        { label: 'Check', primary: true, render: function (c) { return '<a class="fw-semibold" href="?id=' + c.id + '">' + PP.esc(c.number) + '</a><div class="small text-muted">' + PP.fmt.date(c.date) + '</div>'; } },
        { label: 'Wood', render: function (c) { return PP.esc(woodName(c.key)); } },
        { label: 'Estimated left', cls: 'text-end pp-num', render: function (c) { return Y.tons(c.estimatedKg); } },
        { label: 'Difference', render: function (c) { var r = c.status === 'Closed' ? { variance: c.varianceKg, varianceValue: c.varianceValue } : Y.compute(c); return varianceText(Number(r.variance), Number(r.varianceValue)); } },
        { label: 'Status', render: yardStatus },
        { label: 'Decision', render: function (c) { return c.decision ? PP.esc({ applied: 'BOM updated (suggested)', kept: 'Kept BOM', edited: 'BOM updated (own ratio)' }[c.decision]) : '—'; } },
        { label: '', actions: true, render: function (c) { return '<a class="btn btn-sm btn-light border" href="?id=' + c.id + '">' + (c.status === 'Closed' ? 'View' : 'Review') + '</a>'; } }
      ] });
      function apply() {
        var w = $('#wood').val(), st = $('#st').val();
        t.setRows(Y.all(w || null).filter(function (c) { return !st || (st === 'Closed') === (c.status === 'Closed'); }).reverse());
      }
      $p.on('change', '.pp-toolbar select', apply);
      apply();
    },
    form: function (rec, editing) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('production.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && (!rec || rec.status === 'Closed')) { $p.html(notFound('Open yard check', 'yard.html')); return; }
      var woods = woodTypes();
      var pre = rec ? S.parseKey(rec.key).subcategoryId : (PP.qs('wood') || (woods[0] || {}).id);
      var c = rec || { date: PP.today(), method: 'tons' };
      var title = rec ? 'Edit ' + rec.number : 'New Yard Check';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Production' }, { label: 'Yard Stock Check', href: 'production/yard.html' }, { label: title }],
        subtitle: 'At the end of the period, look at the pile and estimate the tonnes left.' }));
      $p.append('<form id="yForm" class="pp-form-narrow" novalidate><div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'woodId', label: 'Wood type', type: 'select', required: true, col: 'col-md-6', options: woods.map(function (w) { return { value: w.id, label: w.name }; }), attrs: rec ? ' disabled' : '' }, pre) +
        PP.field({ name: 'date', label: 'Period end date', type: 'date', required: true, col: 'col-md-6' }, c.date) +
        '<div class="col-12" id="since"></div>' +
        PP.field({ name: 'tons', label: 'Estimated logs left (tonnes)', type: 'number', required: true, col: 'col-md-6', min: 0, step: '0.01', placeholder: 'e.g. 12.5', attrs: ' inputmode="decimal"', help: 'Look at the pile and estimate the weight of logs left' }, rec ? PP.round2(rec.estimatedKg / 1000) : '') +
        PP.field({ name: 'remarks', label: 'Remarks (optional)', type: 'textarea', col: 'col-12', placeholder: 'e.g. Front row very wet after rain' }, c.remarks) +
        '</div></div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?id=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save for owner review</button></div></form>');
      var $f = $('#yForm');
      function key() { return S.key('cat_wood', $('#f_woodId').val()); }
      function lastOf() { return Y.lastClosed(key()); }
      function estKg() { var v = $('#f_tons').val(); return v === '' ? NaN : PP.round2(Number(v) * 1000); }
      function maxKg() { var r = Y.compute({ key: key(), date: $('#f_date').val() || PP.today(), estimatedKg: 0, id: rec ? rec.id : null }); return PP.round2(r.opening + r.received - r.otherOut); }
      function capMsg() { var est = estKg(), mx = maxKg(); return !isNaN(est) && est > mx + 0.5 ? 'More than came into the yard since the last check (' + Y.tons(Math.max(0, mx)) + '). Check the estimate.' : true; }
      function sync() {
        var last = lastOf(), k = key();
        $('#since').html('<div class="pp-calc-note">' + (last ? 'Period starts after the last check on <b>' + PP.fmt.date(last.date) + '</b> (' + Y.tons(last.estimatedKg) + ' left then).' : 'First check for this wood type: the period starts from the beginning of the stock records.') +
          ' The system says <b>' + Y.tons(S.balance(k, Y.addDays($('#f_date').val() || PP.today(), 1))) + '</b> should be left on this date.</div>');
      }
      $f.on('change', '#f_woodId, #f_date', function () { sync();
        // re-check at once so a cleared error does not shift the layout under the next click
        if (this.id === 'f_woodId' && $(this).hasClass('is-invalid')) $f.validate().element('#f_woodId'); });
      sync();
      $f.validate({
        rules: {
          woodId: { required: true, custom: { fn: function () {
            var open = Y.all(key()).filter(function (x) { return x.status !== 'Closed' && (!rec || x.id !== rec.id); })[0];
            return open ? open.number + ' for this wood type is still waiting for the owner. Close it first.' : true; } } },
          date: { required: true, custom: { fn: function (v) {
            if (v > PP.today()) return 'Date cannot be in the future.';
            var last = lastOf(); return last && v <= last.date ? 'Must be after the last check (' + PP.fmt.date(last.date) + ').' : true; } } },
          tons: { required: true, number: true, nonNegative: true, custom: { fn: capMsg } },
          remarks: {}
        },
        submitHandler: function () {
          if (!PP.Auth.check('production.manage', 'record yard checks')) return false;
          var out = { key: key(), date: $('#f_date').val(), estimatedKg: PP.round2(estKg()),
            remarks: $('#f_remarks').val(), status: 'Pending' };
          var u = PP.Auth.user();
          var saved = rec ? DB.update('yardChecks', rec.id, out) : DB.insert('yardChecks', $.extend(out, { number: PP.nextNumber('YRD', out.date, 'yardChecks', 'number'), createdBy: u.id, createdByName: u.name }));
          PP.go('production/yard.html?id=' + saved.id, 'Yard check ' + saved.number + ' saved. The owner can now update the BOM from it.');
          return false;
        }
      });
    },
    view: function (c) {
      var $p = $('#pp-page');
      if (!c) { $p.html(notFound('Yard check', 'yard.html')); return; }
      var closed = c.status === 'Closed', r = Y.compute(c);
      if (closed) $.extend(r, { opening: c.openingKg, received: c.receivedKg, otherOut: c.otherOutKg, bomCons: c.bomConsKg, system: c.systemKg, actual: c.actualKg,
        variance: c.varianceKg, varianceValue: c.varianceValue, veneer: c.veneerSqft, gapPct: c.gapPct, from: c.periodFrom, warn: c.gapPct !== null && Math.abs(c.gapPct) > Y.WARN_PCT });
      var canEdit = !closed && PP.Auth.can('production.manage'), canCal = !closed && PP.Auth.can('production.calibrate');
      $p.html(PP.pageHeader({ title: c.number + ' · ' + woodName(c.key), subtitle: 'Yard check · ' + PP.fmt.date(c.date) + ' · ' + yardStatus(c),
        crumbs: [{ label: 'Production' }, { label: 'Yard Stock Check', href: 'production/yard.html' }, { label: c.number }],
        actions: canEdit ? '<a class="btn btn-light" href="?action=edit&id=' + c.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '' }));
      var line = function (k, v, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + k + '</td><td class="text-end pp-num">' + v + '</td></tr>'; };
      $p.append('<div class="row g-3"><div class="col-lg-7"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-calculator"></i></span><h2>The period</h2>' +
        '<span class="ms-auto small text-muted">' + (r.from ? PP.fmt.date(Y.addDays(r.from, 1)) : 'Start') + ' to ' + PP.fmt.date(c.date) + (r.days !== null && r.days !== undefined ? ' · ' + r.days + ' days' : '') + '</span></div>' +
        '<table class="table pp-table mb-0 pp-yard-calc"><tbody>' +
        line(r.from ? 'Left at the last check' : 'Stock at the start', Y.tons(r.opening)) + line('+ Logs received', Y.tons(r.received)) +
        (r.otherOut ? line('− Other logs out (sales, adjustments)', Y.tons(r.otherOut)) : '') +
        line('− Used for ' + sqft(r.veneer) + ' veneer, by the BOM', Y.tons(r.bomCons)) +
        line('<b>Should be left, by the BOM</b>', '<b>' + Y.tons(r.system) + '</b>', 'table-light') +
        line('<b>Estimated left in the yard</b>', '<b>' + Y.tons(r.estimated) + '</b>') +
        line('<b>Difference</b>', varianceText(r.variance, r.varianceValue), 'table-light') +
        '</tbody></table></div>' +
        '<div class="card pp-card mt-3"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-arrow-left-right"></i></span><h2>BOM vs calculated</h2>' +
        '<span class="ms-auto small text-muted">for ' + sqft(r.veneer) + ' veneer made in this period</span></div>' +
        '<div class="pp-table-wrap"><table class="table pp-table table-cards mb-0 pp-bom-vs"><thead><tr><th></th><th class="text-end">By the BOM</th><th class="text-end">Calculated from the yard</th><th class="text-end">Difference</th></tr></thead><tbody>' +
        cmpRow('Logs used', r.bomCons, r.actual, function (v) { return Y.tons(v); }, true) +
        cmpRow('Veneer per ton of logs', r.bomCons > 0 ? r.veneer / (r.bomCons / 1000) : null, r.actual > 0 ? r.veneer / (r.actual / 1000) : null, function (v) { return PP.fmt.num(v, 0) + ' sq ft'; }, false) +
        cmpRow('Logs for 1,000 sq ft veneer', r.veneer > 0 ? r.bomCons / r.veneer * 1000 : null, r.veneer > 0 ? r.actual / r.veneer * 1000 : null, function (v) { return PP.fmt.num(v, 0) + ' kg'; }, true) +
        cmpRow('Log cost', r.bomCons * r.rate, r.actual * r.rate, function (v) { return PP.fmt.money(v); }, true) +
        '</tbody></table></div>' +
        '<div class="card-body border-top small text-muted">Calculated from the yard = left at the last check + received − other out − estimated left. ' +
        (r.veneer > 0 ? '' : 'No veneer was made from these logs in this period, so only the stock difference applies.') + '</div>' +
        '<div class="card-body pt-0">' +
        (r.warn ? '<div class="alert alert-warning mt-3 mb-0 small"><i class="bi bi-exclamation-triangle"></i> Actual use is ' + PP.fmt.num(Math.abs(r.gapPct), 1) + '% ' + (r.gapPct > 0 ? 'more' : 'less') + ' than the BOM (over ' + Y.WARN_PCT + '%). Check the estimate and whether logs went elsewhere before changing the BOM.</div>' : '') +
        (r.rate ? '<div class="small text-muted mt-2">Value at the average log rate of ' + PP.fmt.money(r.rate) + '/kg.</div>' : '') +
        '</div></div></div>' +
        '<div class="col-lg-5"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-person-check"></i></span><h2>Check details</h2></div>' +
        '<div class="card-body small"><dl class="pp-dl mb-0"><dt>Checked by</dt><dd>' + PP.esc(c.createdByName || '') + '<br><span class="text-muted">' + PP.fmt.dateTime(c.createdAt) + '</span></dd>' +
        '<dt>Remarks</dt><dd>' + (PP.esc(c.remarks) || '—') + '</dd>' + (closed ? '<dt>Closed by</dt><dd>' + PP.esc(c.closedBy || '') + '<br><span class="text-muted">' + PP.fmt.dateTime(c.closedAt) + '</span></dd>' : '') + '</dl></div></div></div></div>');

      // ---- BOM calibration ----
      var bomCard = '<div class="card pp-card mt-3"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-sliders"></i></span><h2>Veneer BOM for ' + PP.esc(woodName(c.key)) + ' logs</h2></div>';
      if (closed) {
        var adj = c.adjustmentId ? DB.get('stockAdjustments', c.adjustmentId) : null;
        var canUndo = PP.Auth.can('production.calibrate') && Y.canUndo(c);
        bomCard += '<div class="card-body"><p class="mb-2"><b>' + ({ applied: 'The owner updated the BOM to the suggested ratio.', kept: 'The owner kept the BOM as it was.', edited: 'The owner updated the BOM with their own ratio.' }[c.decision] || '') + '</b></p>' +
          ((c.changes || []).length ? '<ul class="mb-2">' + c.changes.map(function (x) { return '<li><a href="veneer-bom.html?id=' + x.bomId + '">' + PP.esc(x.name) + '</a>: ' + PP.fmt.num(x.from) + ' → <b>' + PP.fmt.num(x.to) + ' sq ft/t</b> from ' + PP.fmt.date(x.effective) + '</li>'; }).join('') + '</ul>' : '') +
          '<p class="small text-muted mb-0">' + (adj ? 'Yard stock corrected by adjustment <a href="../inventory/stock-movement.html?item=' + encodeURIComponent(c.key) + '">' + PP.esc(adj.number) + '</a> (' + adj.direction.toLowerCase() + ' ' + Y.tons(adj.qty) + ').' : 'No stock correction was needed.') +
          ' Production before this check keeps the ratio it was recorded with.</p>' +
          (canUndo ? '<div class="mt-3"><button class="btn btn-outline-danger btn-sm" id="undoBtn" type="button"><i class="bi bi-arrow-counterclockwise"></i> Undo</button> <span class="small text-muted ms-1">Removes the stock correction and the new BOM ratio; the check goes back to waiting.</span></div>' : '') +
          '</div></div>';
        $p.append(bomCard);
        $('#undoBtn').on('click', function () {
          if (!PP.Auth.check('production.calibrate', 'undo yard checks')) return;
          PP.confirmInline($(this), { text: 'Undo the stock correction and BOM change of ' + c.number + '?', onConfirm: function () {
            Y.undo(c); PP.go('production/yard.html?id=' + c.id, c.number + ' undone. It is waiting for the owner again.');
          } });
        });
        return;
      }
      if (!r.boms.length) { $p.append(bomCard + '<div class="card-body small text-muted">No active veneer BOM uses these logs, so there is no ratio to adjust. Closing still corrects the yard stock.</div>' + (canCal ? '<div class="card-body border-top"><button class="btn btn-primary" id="keepBtn" type="button"><i class="bi bi-check2"></i> Close and correct stock</button></div>' : '') + '</div>'); }
      else {
        bomCard += '<div class="card-body pb-0 small">' + (r.factor ? 'Suggestion uses the last ' + r.periods + ' period' + (r.periods === 1 ? '' : 's') + ': logs the BOM expected ÷ logs actually used = <b>' + PP.fmt.num(r.factor, 3) + '</b>.' : 'Not enough data for a suggestion (no veneer produced or no logs used).') + '</div>' +
          '<div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><thead><tr><th>Veneer</th><th class="text-end">Current sq ft/t</th><th class="text-end">Suggested</th><th class="text-end" style="width:170px">New ratio</th></tr></thead><tbody>' +
          r.boms.map(function (b) {
            return '<tr><td class="td-primary"><a href="veneer-bom.html?id=' + b.id + '">' + PP.esc(b.name) + '</a></td><td class="text-end pp-num" data-label="Current">' + PP.fmt.num(b.current) + '</td>' +
              '<td class="text-end pp-num fw-semibold" data-label="Suggested">' + PP.fmt.num(b.suggested) + '</td>' +
              '<td data-label="New ratio">' + (canCal ? '<input class="form-control form-control-sm text-end js-new" type="number" min="1" step="1" inputmode="numeric" data-id="' + b.id + '" aria-label="New sq ft per ton for ' + PP.esc(b.name) + '" value="' + b.suggested + '">' : '—') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
        if (canCal) bomCard += '<div class="card-body border-top"><div class="small text-muted mb-2">Closing corrects the yard stock to the estimate (' + tSigned(-r.variance) + ', ' + moneySigned(-r.varianceValue) + '). A new ratio applies from ' + PP.fmt.date(Y.addDays(c.date, 1)) + '; earlier production is not recalculated.</div>' +
          '<div class="d-flex flex-wrap gap-2"><button class="btn btn-primary" id="updateBtn" type="button"><i class="bi bi-arrow-repeat"></i> Update BOM</button>' +
          '<button class="btn btn-light border" id="keepBtn" type="button"><i class="bi bi-lock"></i> Keep BOM as is</button></div>' +
          '<div class="small text-muted mt-2">Update BOM uses the figures in the New ratio column (the suggestion, unless you change it).</div>' +
          '<div class="invalid-feedback d-block" id="calErr"></div></div>';
        else bomCard += '<div class="card-body border-top small text-muted"><i class="bi bi-hourglass-split"></i> Waiting for the owner' + '' + '. Only someone allowed to approve yard checks can close it and change BOM ratios.</div>';
        $p.append(bomCard + '</div>');
      }
      function finish(decision) {
        if (!PP.Auth.check('production.calibrate', 'close yard checks')) return;
        var vals = {}, bad = false;
        $('.js-new').each(function () { var v = Number(this.value); if (!(v > 0) || v % 1) bad = true; vals[$(this).data('id')] = v; });
        if (decision !== 'kept' && bad) { $('#calErr').text('Enter a whole number above zero for every new ratio.'); return; }
        var saved = Y.close(c, decision, vals, PP.Auth.user());
        PP.go('production/yard.html?id=' + saved.id, c.number + ' closed.' + ((saved.changes || []).length ? ' BOM updated from ' + PP.fmt.date(Y.addDays(c.date, 1)) + '.' : ''));
      }
      $('#updateBtn').on('click', function () {
        var same = true;
        $('.js-new').each(function () { var id = $(this).data('id'); if (Number(this.value) !== (r.boms.filter(function (b) { return b.id === id; })[0] || {}).suggested) same = false; });
        finish(same && r.factor ? 'applied' : 'edited');
      });
      $('#keepBtn').on('click', function () { finish('kept'); });
      $('#delBtn').on('click', function () {
        if (!PP.Auth.check('production.manage', 'delete yard checks')) return;
        PP.confirmInline($(this), { text: 'Delete this yard check?', onConfirm: function () {
          DB.remove('yardChecks', c.id); PP.go('production/yard.html', 'Yard check deleted.');
        } });
      });
    }
  };
})(window.PP, jQuery);
