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
  function kgPerSqft(v) { return Number(v.sqftPerTon) > 0 ? 1000 / Number(v.sqftPerTon) : 0; }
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
        (v.remarks ? '<dt>Notes</dt><dd>' + PP.esc(v.remarks) + '</dd>' : '') + '</dl></div></div>');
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
        subtitle: 'Enter the sq ft of veneer made. Logs, waste and short core are worked out from each type\'s veneer BOM — change them if the actual figures were different.' }));
      var used = rec ? (rec.outputs || []).map(function (o) { return o.subcategoryId; }) : [];
      var types = subs('VENEER').filter(function (s) { return P.veneerBomFor(s.id) || used.indexOf(s.id) !== -1; });
      if (!types.length) {
        $p.append('<div class="card pp-card">' + PP.emptyHtml({ icon: 'diagram-3', title: 'No veneer BOM yet', text: 'Create a veneer BOM for each veneer type first.', action: '<a class="btn btn-primary" href="veneer-bom.html?action=new">New veneer BOM</a>' }) + '</div>');
        return;
      }
      var x = rec || { date: PP.today(), outputs: [{ subcategoryId: PP.qs('sub') || '', qty: '' }] };
      $p.append('<form id="vForm" novalidate><div class="row g-3"><div class="col-xl-8">' +
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' + PP.field({ name: 'date', label: 'Date', type: 'date', required: true, col: 'col-sm-4' }, x.date) +
        PP.field({ name: 'remarks', label: 'Remarks (optional)', col: 'col-sm-8', placeholder: 'e.g. Rotary peeler 1, day shift' }, x.remarks) + '</div></div></div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-layers"></i></span><h2>Veneer made</h2><button class="btn btn-sm btn-light border ms-auto" type="button" id="addOut"><i class="bi bi-plus-lg"></i> Add veneer type</button></div><div class="card-body" id="outs"></div></div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-tree"></i></span><h2>Logs used</h2><button class="btn btn-sm btn-light border ms-auto" type="button" id="resetQty"><i class="bi bi-arrow-counterclockwise"></i> Use BOM quantities</button></div><div id="cons"></div></div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-recycle"></i></span><h2>By-products</h2></div><div id="byp"></div></div>' +
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' + PP.field({ name: 'otherCost', label: 'Labour + other expenses for this run (₹)', type: 'money', required: true, col: 'col-sm-6', help: '<span id="otherHint"></span>' }, x.otherCost) + '</div></div></div>' +
        '</div><div class="col-xl-4">' + stickyCard('Production cost', 'vSum') + '</div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?view=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save production</button></div></form>');
      var no = 0, actual = {}, actualBy = {};
      if (rec) {
        (rec.consumption || []).forEach(function (c) { actual[c.key] = c.qty; });
        (rec.byproducts || []).forEach(function (c) { actualBy[c.key] = c.qty; });
      }
      var typeOpts = types.map(function (s) { return { value: s.id, label: s.name }; });
      function outHtml(o) {
        var i = no++;
        return '<div class="row g-2 align-items-end js-out mb-2"><div class="col-sm-7"><label class="form-label small">Veneer type</label><select class="form-select js-sub" name="out_sub_' + i + '" required>' + opt(typeOpts, o.subcategoryId, 'Choose veneer…') + '</select><div class="form-text js-bom"></div></div>' +
          '<div class="col-8 col-sm-4"><label class="form-label small">Sq ft made</label><input class="form-control pp-num js-qty" type="number" min="0.01" step="0.01" name="out_qty_' + i + '" value="' + PP.esc(o.qty) + '" required placeholder="0"></div>' +
          '<div class="col-4 col-sm-1"><button class="btn btn-light border w-100 js-del" type="button" aria-label="Remove"><i class="bi bi-x-lg"></i></button></div></div>';
      }
      (x.outputs || []).forEach(function (o) { $('#outs').append(outHtml(o)); });
      function bomOf(subId) {
        var b = P.veneerBomFor(subId);
        if (!b && rec) { var o = (rec.outputs || []).filter(function (y) { return y.subcategoryId === subId; })[0]; if (o) b = DB.get('veneerBoms', o.veneerBomId); }
        return b;
      }
      function outputs() {
        return $('#outs .js-out').map(function () {
          var sub = $(this).find('.js-sub').val(), q = PP.round2(Number($(this).find('.js-qty').val()) || 0);
          return { subcategoryId: sub, qty: q, bom: sub ? bomOf(sub) : null };
        }).get();
      }
      function addTo(list, key, q) { var ex = list.filter(function (y) { return y.key === key; })[0]; if (ex) ex.required = PP.round2(ex.required + q); else list.push({ key: key, required: PP.round2(q) }); }
      /** Logs = sq ft ÷ sq ft per ton × 1000; by-products = tons of logs × per-ton figures. */
      function needed() {
        var logs = [], by = [];
        outputs().forEach(function (o) {
          if (!o.bom || !o.qty) return;
          var kg = o.qty * kgPerSqft(o.bom);
          addTo(logs, P.vbomLogKey(o.bom), kg);
          if (o.bom.wasteKgPerTon) addTo(by, P.wasteKey(o.bom), kg / 1000 * o.bom.wasteKgPerTon);
          if (o.bom.shortCoreSqftPerTon) addTo(by, P.shortCoreKey(), kg / 1000 * o.bom.shortCoreSqftPerTon);
        });
        return { logs: logs, by: by };
      }
      var otherTouched = !!(rec && PP.round2(rec.otherCost) !== PP.round2((rec.outputs || []).reduce(function (s, o) { return s + (o.labour || 0); }, 0)));
      function table(list, cls, act, unitHead, stockCol) {
        return '<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Item</th><th class="text-end">BOM</th><th class="text-end" style="width:170px">Actual ' + unitHead + '</th>' + (stockCol ? '<th class="text-end">In stock</th>' : '') + '</tr></thead><tbody>' +
          list.map(function (m, i) {
            var cat = S.parseKey(m.key).categoryId, val = act[m.key] !== undefined ? act[m.key] : m.required;
            return '<tr class="' + cls + '" data-key="' + PP.esc(m.key) + '" data-req="' + m.required + '"><td class="td-primary">' + PP.esc(S.labelOf(m.key)) + '</td><td class="text-end pp-num" data-label="BOM">' + qtyText(m.required, cat) + '</td>' +
              '<td data-label="Actual"><input class="form-control form-control-sm text-end pp-num js-act" type="number" min="0" step="0.01" name="' + cls + '_' + i + '" value="' + val + '" aria-label="Actual ' + PP.esc(S.labelOf(m.key)) + '"></td>' +
              (stockCol ? '<td class="text-end pp-num js-av" data-label="In stock">' + qtyText(S.balance(m.key, null, rec && rec.id), cat) + '</td>' : '') + '</tr>';
          }).join('') + '</tbody></table></div>';
      }
      function draw() {
        $('#outs .js-out').each(function () {
          var sub = $(this).find('.js-sub').val(), b = sub ? bomOf(sub) : null;
          $(this).find('.js-bom').html(b ? PP.fmt.num(b.sqftPerTon) + ' sq ft per ton of ' + PP.esc(S.labelOf(P.vbomLogKey(b)).replace(/^\w+ · /, '')) + ' · labour + other ' + money4(P.extraPerUnit(b)) + '/sq ft' : '');
        });
        var nd = needed();
        $('#cons').html(nd.logs.length ? table(nd.logs, 'js-log', actual, '(kg)', true) : '<div class="p-3 small text-muted">Choose the veneer types and sq ft made.</div>');
        $('#byp').html(nd.by.length ? table(nd.by, 'js-by', actualBy, '', false) + '<div class="pp-table-count">By-products come into stock at no cost.</div>' : '<div class="p-3 small text-muted">No by-products in these veneer BOMs.</div>');
        summary();
      }
      function rows(cls) { return $('tr.' + cls).map(function () { return { key: $(this).data('key'), required: Number($(this).data('req')), qty: PP.round2(Number($(this).find('.js-act').val()) || 0) }; }).get(); }
      function bomExtra() { return PP.round2(outputs().reduce(function (s, o) { return s + (o.bom ? o.qty * P.extraPerUnit(o.bom) : 0); }, 0)); }
      function summary() {
        if (!otherTouched) $('#f_otherCost').val(bomExtra() || '');
        $('#otherHint').text('From the veneer BOMs: ' + PP.fmt.money(bomExtra()));
        var mat = 0, short = 0, kg = 0;
        $('tr.js-log').each(function () {
          var k = $(this).data('key'), u = Number($(this).find('.js-act').val()) || 0, bad = u > S.balance(k, null, rec && rec.id) + 1e-9;
          if (bad) short++;
          $(this).find('.js-act').toggleClass('is-invalid', bad); $(this).find('.js-av').toggleClass('text-danger fw-semibold', bad);
          mat += u * S.avgCost(k, rec && rec.id); kg += u;
        });
        var other = Number($('#f_otherCost').val()) || 0, made = outputs().reduce(function (s, o) { return s + o.qty; }, 0);
        $('#vSum').html('<dl class="pp-dl small mb-2"><dt>Logs ' + PP.fmt.kg(kg) + '</dt><dd class="text-end pp-num">' + PP.fmt.money(mat) + '</dd><dt>Labour + other</dt><dd class="text-end pp-num">' + PP.fmt.money(other) + '</dd>' +
          '<dt>Veneer made</dt><dd class="text-end pp-num">' + sqft(made) + '</dd></dl>' +
          '<div class="pp-calc"><div class="pp-calc-label">Average cost per sq ft</div><div class="pp-calc-value">' + money4(made ? (mat + other) / made : 0) + '</div><div class="pp-calc-formula">Total ' + PP.fmt.money(mat + other) + ' · shared between types by their BOM</div></div>' +
          (short ? '<div class="alert alert-danger small mt-3 mb-0"><i class="bi bi-exclamation-triangle me-1"></i>' + short + ' log item' + (short > 1 ? 's are' : ' is') + ' short in stock.</div>' : ''));
      }
      var $f = $('#vForm');
      $('#addOut').on('click', function () { $('#outs').append(outHtml({ qty: '' })); draw(); });
      $f.on('click', '.js-del', function () {
        if ($('#outs .js-out').length === 1) { PP.toast('Keep at least one veneer type.', 'warning'); return; }
        $(this).closest('.js-out').remove(); actual = {}; actualBy = {}; draw();
      });
      // redraw while typing / on picking a type — not again on leaving the field, which would replace the field being clicked next
      $f.on('change', '#outs .js-sub', function () { actual = {}; actualBy = {}; draw(); });
      $f.on('input', '#outs .js-qty', function () { actual = {}; actualBy = {}; draw(); });
      $f.on('input', 'tr.js-log .js-act', function () { actual[$(this).closest('tr').data('key')] = Number($(this).val()) || 0; summary(); });
      $f.on('input', 'tr.js-by .js-act', function () { actualBy[$(this).closest('tr').data('key')] = Number($(this).val()) || 0; });
      $f.on('input', '#f_otherCost', function () { otherTouched = true; summary(); });
      $('#resetQty').on('click', function () { actual = {}; actualBy = {}; otherTouched = false; draw(); });
      draw();
      $f.validate({
        rules: { otherCost: { required: true, number: true, nonNegative: true } },
        submitHandler: function () {
          if (!PP.Auth.check('production.manage', 'record production')) return false;
          var outs = outputs(), cons = rows('js-log');
          if (outs.some(function (o) { return !o.subcategoryId || !(o.qty > 0); })) { PP.toast('Choose a veneer type and enter the sq ft made on every line.', 'danger'); return false; }
          var ids = outs.map(function (o) { return o.subcategoryId; });
          if (ids.some(function (v, i) { return ids.indexOf(v) !== i; })) { PP.toast('Each veneer type can be listed once. Add the sq ft together.', 'danger'); return false; }
          if (outs.some(function (o) { return !o.bom; })) { PP.toast('Every veneer type needs an active veneer BOM.', 'danger'); return false; }
          var short = cons.filter(function (c) { return c.qty > S.balance(c.key, null, rec && rec.id) + 1e-9; })[0];
          if (short) { PP.toast('Not enough ' + S.labelOf(short.key) + ' in stock (' + PP.fmt.kg(S.balance(short.key, null, rec && rec.id)) + ').', 'danger'); return false; }
          var out = { kind: 'veneer', date: $('#f_date').val(), remarks: $('#f_remarks').val(), otherCost: PP.round2($('#f_otherCost').val()),
            outputs: outs.map(function (o) { return { subcategoryId: o.subcategoryId, qty: o.qty, veneerBomId: o.bom.id, logKey: P.vbomLogKey(o.bom), needKg: PP.round2(o.qty * kgPerSqft(o.bom)), labour: PP.round2(o.qty * P.extraPerUnit(o.bom)) }; }),
            consumption: cons, byproducts: rows('js-by'), productName: outs.map(function (o) { return lineLabel(o); }).join(', ') };
          var saved = rec ? DB.update('productions', rec.id, out)
            : DB.insert('productions', $.extend(out, { number: PP.nextNumber('VNR', out.date, 'productions', 'number'), createdBy: PP.Auth.user().id, createdByName: PP.Auth.user().name }));
          DB.update('productions', saved.id, { materialsCost: P.postVeneer(saved) });
          PP.go('production/veneer.html?view=' + saved.id, saved.number + ' saved. ' + sqft(sum(saved.outputs)) + ' of veneer added to stock.');
          return false;
        }
      });
    },
    view: function (x) {
      var $p = $('#pp-page');
      if (!x || x.kind !== 'veneer') { $p.html(notFound('Production', 'veneer.html')); return; }
      $p.html(header(x));
      var made = sum(x.outputs);
      $p.append('<div class="row g-3"><div class="col-lg-8">' + movementTable(x) + bomVsActual((x.consumption || []).concat(x.byproducts || []), 'BOM vs actual (logs and by-products)') + '</div>' +
        '<div class="col-lg-4"><div class="card pp-card"><div class="card-body"><dl class="pp-dl">' +
        '<dt>Logs used</dt><dd class="pp-num">' + PP.fmt.kg(sum(x.consumption)) + '</dd><dt>Veneer made</dt><dd class="pp-num fw-bold">' + sqft(made) + '</dd>' +
        ((x.byproducts || []).filter(function (b) { return b.qty; }).map(function (b) { return '<dt>' + PP.esc(S.labelOf(b.key).replace(/^[^·]+· /, '')) + '</dt><dd class="pp-num">' + qtyText(b.qty, S.parseKey(b.key).categoryId) + '</dd>'; }).join('')) +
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
})(window.PP, jQuery);
