/* ==========================================================================
   PlywoodPro – production.js
   Production screens:
     • BOM               – recipe per plywood product (grade × size × thickness):
                           veneer sq ft per board, resin kg per board,
                           labour/other cost per board, expected waste %.
     • Veneer production – logs (kg) out of stock → veneer (sq ft) in.
     • Plywood production – choose a BOM + boards made; veneer and resin are
                           taken out of stock (with the waste allowance) and
                           the plywood is added at production cost.
   Stock posting lives in stock.js (PP.Production) so sample data can use it.
   Records: `boms` (shared by all companies), `productions` (per company).
   ========================================================================== */
(function (PP, $) {
  'use strict';
  var DB = PP.DB, S = PP.Stock, P = PP.Production;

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
  function ceil(n) { return Math.ceil(n - 1e-9); }
  function lineLabel(l) { return S.labelOf(P.lineKey(l)).replace(/^Veneer · /, ''); }
  function totalSheets(b) { return PP.round2((b.lines || []).reduce(function (s, l) { return s + Number(l.qty || 0); }, 0)); }
  function sqft(n) { n = PP.round2(n || 0); return PP.fmt.num(n, n % 1 ? 2 : 0) + ' sq ft'; }

  /** Material cost of one board at today's average costs (excluding waste). */
  function bomMaterialCost(b) {
    var c = (b.lines || []).reduce(function (s, l) { return s + Number(l.qty || 0) * S.avgCost(P.lineKey(l)); }, 0);
    return c + Number(b.resinKg || 0) * S.avgCost(resinKey(b));
  }
  function bomCostPerBoard(b) { return PP.round2(bomMaterialCost(b) * (1 + Number(b.wastePct || 0) / 100) + Number(b.otherCost || 0)); }

  /* ===================================================================
     BOM
     =================================================================== */
  PP.pages.bom = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get('boms', PP.qs('id')), true);
      else if (PP.qs('id')) this.view(DB.get('boms', PP.qs('id')));
      else this.list();
    },
    list: function () {
      var can = PP.Auth.can('production.manage');
      var $p = $('#pp-page');
      $p.html(PP.pageHeader({ title: 'Plywood BOM', crumbs: [{ label: 'Production' }, { label: 'Plywood BOM' }],
        subtitle: 'What one plywood board uses: veneer (sq ft), resin and labour/other cost, plus a waste allowance. Plywood production takes stock out using these.',
        actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> New BOM</a>' : '' }));
      $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100"><div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Grade, size or thickness"></div></div>' +
        '<div><label class="form-label" for="fst">Status</label><select class="form-select" id="fst"><option value="">All</option><option>Active</option><option>Inactive</option></select></div></div></div><div id="tbl"></div></div>');
      var t = new PP.Table($('#tbl'), { pageSize: 15, empty: { icon: 'diagram-3', title: 'No BOMs yet', text: can ? 'Create a BOM for each plywood product you make.' : 'Nothing matches.',
        action: can ? '<a class="btn btn-primary btn-sm" href="?action=new"><i class="bi bi-plus-lg"></i> New BOM</a>' : '' }, columns: [
        { label: 'Product', primary: true, render: function (b) { return '<a class="fw-semibold" href="?id=' + b.id + '">' + PP.esc(P.bomName(b)) + '</a>'; } },
        { label: 'Veneer per board', render: function (b) { return '<span class="small">' + (b.lines || []).map(function (l) { return l.qty + ' × ' + PP.esc(lineLabel(l)); }).join('<br>') + '</span>'; } },
        { label: 'Resin', cls: 'text-end pp-num', render: function (b) { return PP.fmt.num(b.resinKg, 2) + ' kg'; } },
        { label: 'Labour/other', cls: 'text-end pp-num', render: function (b) { return PP.fmt.money(b.otherCost); } },
        { label: 'Waste', cls: 'text-end pp-num', render: function (b) { return PP.fmt.num(b.wastePct, 1) + '%'; } },
        { label: 'Est. cost / board', cls: 'text-end pp-num fw-semibold', render: function (b) { return PP.fmt.money(bomCostPerBoard(b)); } },
        { label: 'Status', render: function (b) { return PP.statusBadge(b.status); } },
        { label: '', actions: true, render: function (b) { return '<a class="btn btn-sm btn-light" href="?id=' + b.id + '"><i class="bi bi-eye"></i> View</a>' + (can ? ' <a class="btn btn-sm btn-light" href="?action=edit&id=' + b.id + '"><i class="bi bi-pencil"></i> Edit</a>' : ''); } }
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
      var b = rec || { lines: [{ qty: 2 }, { qty: '' }], resinKg: '', otherCost: '', wastePct: 3, status: 'Active' };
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
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-droplet"></i></span><h2>Resin, cost &amp; waste per board</h2></div><div class="card-body"><div class="row g-3">' +
        (resins.length ? PP.field({ name: 'resinSubId', label: 'Resin type', type: 'select', required: true, col: 'col-md-3', options: resins }, b.resinSubId) : '') +
        PP.field({ name: 'resinKg', label: 'Resin / glue (kg)', type: 'number', required: true, col: resins.length ? 'col-md-3' : 'col-md-4', min: 0, step: '0.01', placeholder: 'e.g. 3.2' }, b.resinKg) +
        PP.field({ name: 'otherCost', label: 'Labour / other cost (₹)', type: 'money', required: true, col: resins.length ? 'col-md-3' : 'col-md-4', placeholder: 'e.g. 85' }, b.otherCost) +
        PP.field({ name: 'wastePct', label: 'Expected waste %', type: 'number', required: true, col: resins.length ? 'col-md-3' : 'col-md-4', min: 0, step: '0.1', placeholder: 'e.g. 3', help: 'Extra veneer and resin allowed for' }, b.wastePct) +
        PP.field({ name: 'status', label: 'Status', type: 'radio', options: ['Active', 'Inactive'], required: true, col: 'col-md-6' }, b.status) +
        PP.field({ name: 'remarks', label: 'Notes (optional)', type: 'textarea', col: 'col-md-6', placeholder: 'e.g. Phenol bonded, 2 face + 11 core' }, b.remarks) +
        '</div></div></div></div>' +
        '<div class="col-xl-4"><div class="card pp-card" style="position:sticky;top:76px"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-calculator"></i></span><h2>Cost per board</h2></div><div class="card-body" id="bomCost"></div></div></div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?id=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save BOM</button></div></form>');

      var vs = subs('VENEER');
      function byName(n) { return vs.filter(function (x) { return x.name.toLowerCase() === n; })[0]; }
      var defSub = [byName('jungle-8feet-0.5mm'), byName('rubber-8feet-1.6mm')];
      function lineHtml(l, i) {
        return '<div class="row g-2 align-items-end js-line mb-2" data-i="' + i + '">' +
          '<div class="col-sm-8"><label class="form-label small">Veneer type</label><select class="form-select js-sub" name="line_sub_' + i + '" required>' + opt(subOpts('VENEER', l.subcategoryId), l.subcategoryId || (!rec && defSub[i] ? defSub[i].id : ''), 'Choose veneer…') + '</select></div>' +
          '<div class="col-8 col-sm-3"><label class="form-label small">Sq ft</label><input class="form-control pp-num js-qty" type="number" min="0.01" step="0.01" name="line_qty_' + i + '" value="' + PP.esc(l.qty) + '" required placeholder="e.g. 64"></div>' +
          '<div class="col-4 col-sm-1"><button class="btn btn-light border w-100 js-del-line" type="button" aria-label="Remove veneer line"><i class="bi bi-x-lg"></i></button></div></div>';
      }
      var n = 0;
      function addLine(l) { $('#lines').append(lineHtml(l || { qty: '' }, n++)); }
      (b.lines || []).forEach(addLine);
      function lines() {
        return $('#lines .js-line').map(function () {
          var $r = $(this);
          return { subcategoryId: $r.find('.js-sub').val(), qty: PP.round2(Number($r.find('.js-qty').val()) || 0) };
        }).get();
      }
      function current() {
        return { lines: lines(), resinKg: Number($('#f_resinKg').val()) || 0, resinSubId: $('#f_resinSubId').val() || null,
          otherCost: Number($('#f_otherCost').val()) || 0, wastePct: Number($('#f_wastePct').val()) || 0 };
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
          '<dt>Labour / other</dt><dd class="text-end pp-num">' + PP.fmt.money(c.otherCost) + '</dd></dl>' +
          '<div class="pp-calc"><div class="pp-calc-label">Estimated cost per board</div><div class="pp-calc-value">' + PP.fmt.money(mat + waste + c.otherCost) + '</div>' +
          '<div class="pp-calc-formula">' + sqft(totalSheets(c)) + ' of veneer · at today\'s average stock costs</div></div>');
      }
      var $f = $('#bomForm');
      $('#addLine').on('click', function () { addLine({ qty: '' }); cost(); });
      $f.on('click', '.js-del-line', function () {
        if ($('#lines .js-line').length === 1) { PP.toast('A BOM needs at least one veneer line.', 'warning'); return; }
        $(this).closest('.js-line').remove(); cost();
      });
      $f.on('input change', 'input, select', cost);
      cost();
      $f.validate({
        rules: {
          resinKg: { required: true, number: true, nonNegative: true },
          otherCost: { required: true, number: true, nonNegative: true },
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
          var bad = c.lines.filter(function (l) { return !l.subcategoryId || !(l.qty > 0); });
          if (!c.lines.length || bad.length) { PP.toast('Choose a veneer type and enter the sq ft on every veneer line.', 'danger'); return false; }
          var ids = c.lines.map(function (l) { return l.subcategoryId; });
          if (ids.some(function (x, i) { return ids.indexOf(x) !== i; })) { PP.toast('Each veneer type can be listed once. Add the sq ft together.', 'danger'); return false; }
          var out = { subcategoryId: $('#f_subcategoryId').val() || null, sizeId: $('#f_sizeId').val(), thicknessId: $('#f_thicknessId').val(), lines: c.lines,
            resinSubId: c.resinSubId, resinKg: PP.round2(c.resinKg), otherCost: PP.round2(c.otherCost), wastePct: PP.round2(c.wastePct),
            status: $('[name=status]:checked').val(), remarks: $('#f_remarks').val() };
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
      var used = DB.where('productions', function (x) { return x.bomId === b.id; }).length;
      $p.html(PP.pageHeader({ title: P.bomName(b), subtitle: 'Bill of materials · ' + PP.statusBadge(b.status),
        crumbs: [{ label: 'Production' }, { label: 'Plywood BOM', href: 'production/bom.html' }, { label: P.bomName(b) }],
        actions: (can && b.status === 'Active' ? '<a class="btn btn-primary" href="plywood.html?action=new&bom=' + b.id + '"><i class="bi bi-plus-lg"></i> Record production</a>' : '') +
          (can ? '<a class="btn btn-light" href="?action=edit&id=' + b.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') }));
      var mat = bomMaterialCost(b), waste = mat * b.wastePct / 100;
      $p.append('<div class="row g-3"><div class="col-lg-7"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-stack"></i></span><h2>Per board</h2></div>' +
        '<div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><thead><tr><th>Material</th><th class="text-end">Qty</th><th class="text-end">Avg cost</th><th class="text-end">Amount</th><th class="text-end">In stock</th></tr></thead><tbody>' +
        (b.lines || []).map(function (l) {
          var k = P.lineKey(l), r = S.avgCost(k);
          return '<tr><td class="td-primary">Veneer · ' + PP.esc(lineLabel(l)) + '</td><td class="text-end pp-num" data-label="Qty">' + sqft(l.qty) + '</td><td class="text-end pp-num" data-label="Avg cost">' + (r ? PP.fmt.money(r) : '—') + '</td>' +
            '<td class="text-end pp-num" data-label="Amount">' + PP.fmt.money(l.qty * r) + '</td><td class="text-end pp-num" data-label="In stock">' + S.fmtQty(S.balance(k), PP.Production.veneerCat()) + '</td></tr>';
        }).join('') +
        '<tr><td class="td-primary">' + PP.esc(S.labelOf(resinKey(b))) + '</td><td class="text-end pp-num" data-label="Qty">' + PP.fmt.num(b.resinKg, 2) + ' kg</td><td class="text-end pp-num" data-label="Avg cost">' + (S.avgCost(resinKey(b)) ? PP.fmt.money(S.avgCost(resinKey(b))) : '—') + '</td>' +
        '<td class="text-end pp-num" data-label="Amount">' + PP.fmt.money(b.resinKg * S.avgCost(resinKey(b))) + '</td><td class="text-end pp-num" data-label="In stock">' + PP.fmt.kg(S.balance(resinKey(b))) + '</td></tr>' +
        '</tbody><tfoot><tr><td colspan="3" class="td-primary">Materials</td><td class="text-end pp-num" data-label="Materials">' + PP.fmt.money(mat) + '</td><td class="td-empty-mobile"></td></tr></tfoot></table></div></div></div>' +
        '<div class="col-lg-5"><div class="card pp-card"><div class="card-body"><dl class="pp-dl">' +
        '<dt>Product</dt><dd>' + PP.esc(S.labelOf(P.bomOutputKey(b))) + '</dd><dt>Veneer</dt><dd>' + sqft(totalSheets(b)) + ' per board</dd>' +
        '<dt>Materials</dt><dd class="pp-num">' + PP.fmt.money(mat) + '</dd><dt>Waste ' + PP.fmt.num(b.wastePct, 1) + '%</dt><dd class="pp-num">' + PP.fmt.money(waste) + '</dd>' +
        '<dt>Labour / other</dt><dd class="pp-num">' + PP.fmt.money(b.otherCost) + '</dd><dt class="fw-bold text-body">Cost per board</dt><dd class="pp-num fw-bold">' + PP.fmt.money(mat + waste + Number(b.otherCost)) + '</dd>' +
        '<dt>Plywood in stock</dt><dd>' + S.fmtQty(S.balance(P.bomOutputKey(b)), PP.Production.plywoodCat()) + '</dd><dt>Used in</dt><dd>' + used + ' production run' + (used === 1 ? '' : 's') + '</dd>' +
        (b.remarks ? '<dt>Notes</dt><dd>' + PP.esc(b.remarks) + '</dd>' : '') + '</dl><p class="small text-muted mb-0 mt-2">Costs use today\'s average stock costs, so they change as purchase and production costs change.</p></div></div></div></div>');
      $('#delBtn').on('click', function () {
        if (!PP.Auth.check('production.manage', 'delete BOMs')) return;
        if (DB.raw('productions').some(function (x) { return x.bomId === b.id; })) { PP.toast('This BOM has been used in production. Mark it Inactive instead.', 'warning'); return; }
        PP.confirmInline($(this), { text: 'Delete this BOM?', onConfirm: function () { DB.remove('boms', b.id); PP.go('production/bom.html', 'BOM deleted.'); } });
      });
    }
  };

  /* ===================================================================
     shared register for veneer / plywood production
     =================================================================== */
  function register(kind) {
    var can = PP.Auth.can('production.manage');
    var isPly = kind === 'plywood';
    var $p = $('#pp-page');
    $p.html(PP.pageHeader({ title: isPly ? 'Plywood Production' : 'Veneer Production', crumbs: [{ label: 'Production' }, { label: isPly ? 'Plywood Production' : 'Veneer Production' }],
      subtitle: isPly ? 'Boards pressed. Veneer and resin are taken out of stock using the BOM; the plywood is added at production cost.'
        : 'Logs peeled into veneer. Logs are taken out of stock using the veneer BOM; veneer is added at log + labour cost.',
      actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> Record ' + (isPly ? 'plywood' : 'veneer') + ' production</a>' : '' }));
    $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
      '<div><label class="form-label" for="from">From</label><input class="form-control" type="date" id="from"></div><div><label class="form-label" for="to">To</label><input class="form-control" type="date" id="to"></div>' +
      '<div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Number, product or remarks"></div></div>' +
      '</div></div><div class="px-3 pt-3" id="totals"></div><div id="tbl"></div></div>');
    var cols = isPly ? [
      { label: 'Number', primary: true, render: function (x) { return '<a class="pp-num fw-semibold" href="?view=' + x.id + '">' + PP.esc(x.number) + '</a>'; } },
      { label: 'Date', render: function (x) { return PP.fmt.date(x.date); } },
      { label: 'Product', render: function (x) { return PP.esc(x.productName); } },
      { label: 'Boards', cls: 'text-end pp-num fw-semibold', render: function (x) { return PP.fmt.num(x.boards); } },
      { label: 'Materials', cls: 'text-end pp-num', render: function (x) { return PP.fmt.money(x.materialsCost); } },
      { label: 'Labour/other', cls: 'text-end pp-num', render: function (x) { return PP.fmt.money(x.otherCost); } },
      { label: 'Cost / board', cls: 'text-end pp-num', render: function (x) { return PP.fmt.money((x.materialsCost + x.otherCost) / (x.boards || 1)); } }
    ] : [
      { label: 'Number', primary: true, render: function (x) { return '<a class="pp-num fw-semibold" href="?view=' + x.id + '">' + PP.esc(x.number) + '</a>'; } },
      { label: 'Date', render: function (x) { return PP.fmt.date(x.date); } },
      { label: 'Logs used', cls: 'text-end pp-num', render: function (x) { return PP.fmt.kg(sum(x.consumption)); } },
      { label: 'Veneer made', render: function (x) { return '<span class="small">' + (x.outputs || []).map(function (o) { return sqft(o.qty) + ' ' + PP.esc(lineLabel(o)); }).join('<br>') + '</span>'; } },
      { label: 'Total', cls: 'text-end pp-num fw-semibold', render: function (x) { return sqft(sum(x.outputs)); } },
      { label: 'Cost', cls: 'text-end pp-num', render: function (x) { return PP.fmt.money((x.materialsCost || 0) + (x.otherCost || 0)); } }
    ];
    cols.push({ label: '', actions: true, render: function (x) { return '<a class="btn btn-sm btn-light" href="?view=' + x.id + '"><i class="bi bi-eye"></i> View</a>' + (can ? ' <a class="btn btn-sm btn-light" href="?action=edit&id=' + x.id + '"><i class="bi bi-pencil"></i> Edit</a>' : ''); } });
    var t = new PP.Table($('#tbl'), { pageSize: 12, columns: cols, empty: { icon: isPly ? 'layers' : 'tree', title: 'No ' + kind + ' production yet', text: can ? 'Record a production run to update stock.' : 'Nothing recorded.' } });
    function apply() {
      var from = $('#from').val(), to = $('#to').val(), q = $('#q').val().trim();
      var rows = DB.where('productions', function (x) {
        return x.kind === kind && (!from || x.date >= from) && (!to || x.date <= to) && PP.matches(q, [x.number, x.productName, x.remarks]);
      }).sort(function (a, b) { return (b.date + b.createdAt).localeCompare(a.date + a.createdAt); });
      var strip;
      if (isPly) {
        var boards = rows.reduce(function (s, x) { return s + x.boards; }, 0), val = rows.reduce(function (s, x) { return s + x.materialsCost + x.otherCost; }, 0);
        strip = '<div><div class="k">Runs</div><div class="v">' + rows.length + '</div></div><div><div class="k">Boards made</div><div class="v">' + PP.fmt.num(boards) + '</div></div>' +
          '<div><div class="k">Production cost</div><div class="v">' + PP.fmt.money(val) + '</div></div><div><div class="k">Average per board</div><div class="v">' + PP.fmt.money(boards ? val / boards : 0) + '</div></div>';
      } else {
        var kg = rows.reduce(function (s, x) { return s + sum(x.consumption); }, 0), sh = rows.reduce(function (s, x) { return s + sum(x.outputs); }, 0);
        strip = '<div><div class="k">Runs</div><div class="v">' + rows.length + '</div></div><div><div class="k">Logs peeled</div><div class="v">' + PP.fmt.kg(kg) + '</div></div>' +
          '<div><div class="k">Veneer made</div><div class="v">' + sqft(sh) + '</div></div><div><div class="k">Production cost</div><div class="v">' + PP.fmt.money(rows.reduce(function (s, x) { return s + (x.materialsCost || 0) + (x.otherCost || 0); }, 0)) + '</div></div>';
      }
      $('#totals').html('<div class="pp-kv-strip">' + strip + '</div>');
      t.setRows(rows);
    }
    $p.on('input change', '.pp-toolbar input', apply);
    apply();
  }
  /** Sheets as whole numbers, kg with up to 2 decimals. */
  function qtyText(n, catId) { return S.isSheet(catId) || S.isSqft(catId) ? S.fmtQty(n, catId) : PP.fmt.num(n, 2) + ' kg'; }
  function sum(list) { return (list || []).reduce(function (s, l) { return s + Number(l.qty || 0); }, 0); }

  /** Shared delete for a production run (blocks if its output was already used). */
  function bindDelete(x, back) {
    $('#delBtn').on('click', function () {
      if (!PP.Auth.check('production.manage', 'delete production')) return;
      var short = S.bySource('production', x.id).filter(function (m) { return m.qtyIn; }).filter(function (m) { return S.balance(m.key) - m.qtyIn < 0; })[0];
      if (short) { PP.toast(S.labelOf(short.key) + ' from this run has already been used or sold. Reverse that first.', 'warning'); return; }
      PP.confirmInline($(this), { text: 'Delete ' + x.number + '? Stock will be reversed.', onConfirm: function () {
        S.post('production', x.id, []);
        DB.remove('productions', x.id);
        PP.go(back, x.number + ' deleted and stock reversed.');
      } });
    });
  }
  function header(x, isPly) {
    var can = PP.Auth.can('production.manage');
    return PP.pageHeader({ title: x.number, subtitle: (isPly ? 'Plywood production' : 'Veneer production') + ' · ' + PP.fmt.date(x.date),
      crumbs: [{ label: 'Production' }, { label: isPly ? 'Plywood Production' : 'Veneer Production', href: 'production/' + (isPly ? 'plywood' : 'veneer') + '.html' }, { label: x.number }],
      actions: '<button class="btn btn-light" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' +
        (can ? '<a class="btn btn-light" href="?action=edit&id=' + x.id + '"><i class="bi bi-pencil"></i> Edit</a><button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '') });
  }
  function movementTable(x) {
    var rows = S.bySource('production', x.id);
    return '<div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><thead><tr><th>Item</th><th>Movement</th><th class="text-end">Quantity</th><th class="text-end">Value</th></tr></thead><tbody>' +
      rows.map(function (m) {
        return '<tr><td class="td-primary"><a href="' + PP.url('inventory/stock-movement.html?item=' + encodeURIComponent(m.key)) + '">' + PP.esc(S.labelOf(m.key)) + '</a></td>' +
          '<td data-label="Movement"><span class="pp-type-badge ' + (m.qtyIn ? 'text-bg-info' : 'text-bg-secondary') + '">' + (m.qtyIn ? 'Stock in' : 'Stock out') + '</span></td>' +
          '<td data-label="Quantity" class="text-end pp-num ' + (m.qtyIn ? 'pp-amount-cr' : 'pp-amount-dr') + '">' + (m.qtyIn ? '+' : '−') + qtyText(m.qtyIn || m.qtyOut, m.categoryId) + '</td>' +
          '<td data-label="Value" class="text-end pp-num">' + PP.fmt.money(m.qtyIn ? m.value : m.costOut || 0) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  /** BOM need vs what was actually used (shared by both production views). */
  function bomVsActual(x) {
    return '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-clipboard-check"></i></span><h2>BOM vs actual</h2></div><div class="pp-table-wrap"><table class="table pp-table table-cards mb-0"><thead><tr><th>Material</th><th class="text-end">BOM need</th><th class="text-end">Actually used</th><th class="text-end">Difference</th></tr></thead><tbody>' +
      (x.consumption || []).map(function (c) {
        var cat = S.parseKey(c.key).categoryId, diff = PP.round2(c.qty - (c.required || 0));
        return '<tr><td class="td-primary">' + PP.esc(S.labelOf(c.key)) + '</td><td class="text-end pp-num" data-label="BOM need">' + qtyText(c.required || 0, cat) + '</td><td class="text-end pp-num" data-label="Used">' + qtyText(c.qty, cat) + '</td>' +
          '<td class="text-end pp-num ' + (diff > 0 ? 'pp-out' : diff < 0 ? 'pp-in' : '') + '" data-label="Difference">' + (diff > 0 ? '+' : diff < 0 ? '−' : '') + qtyText(Math.abs(diff), cat) + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="pp-table-count">Red = used more than the BOM allows, green = used less.</div></div>';
  }

  /* ===================================================================
     VENEER BOM: per veneer type — log used, square feet of veneer per
     ton of logs, labour/other cost per sq ft.
     =================================================================== */
  function logItems(include) {
    var cats = ['WOOD', 'UNSIZE'].map(catId).filter(Boolean);
    return S.items().filter(function (i) { return cats.indexOf(i.categoryId) !== -1 && (i.active || i.key === include); });
  }
  /** kg of logs for one sq ft of veneer = 1000 ÷ (sq ft per ton). */
  function kgPerSqft(v) { return Number(v.sqftPerTon) > 0 ? 1000 / Number(v.sqftPerTon) : 0; }
  function vbomCost(v) { return Number(kgPerSqft(v) * S.avgCost(P.vbomLogKey(v)) + Number(v.otherCost || 0)); }
  function money4(n) { return '₹' + PP.fmt.num(n, 2); }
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
        subtitle: 'How many square feet of veneer one ton of logs gives, and the labour/other cost per sq ft. Veneer production takes logs out of stock using these.',
        actions: can ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> New veneer BOM</a>' : '' }));
      $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100"><div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Veneer type or log"></div></div>' +
        '<div><label class="form-label" for="fst">Status</label><select class="form-select" id="fst"><option value="">All</option><option>Active</option><option>Inactive</option></select></div></div></div><div id="tbl"></div></div>');
      var t = new PP.Table($('#tbl'), { pageSize: 15, empty: { icon: 'diagram-3', title: 'No veneer BOMs yet', text: can ? 'Create one for each veneer type you peel.' : 'Nothing matches.',
        action: can ? '<a class="btn btn-primary btn-sm" href="?action=new"><i class="bi bi-plus-lg"></i> New veneer BOM</a>' : '' }, columns: [
        { label: 'Veneer type', primary: true, render: function (v) { return '<a class="fw-semibold" href="?id=' + v.id + '">' + PP.esc(vbomName(v)) + '</a>'; } },
        { label: 'Log used', render: function (v) { return PP.esc(S.labelOf(P.vbomLogKey(v))); } },
        { label: 'Sq ft per ton', cls: 'text-end pp-num fw-semibold', render: function (v) { return PP.fmt.num(v.sqftPerTon); } },
        { label: 'Labour/other / sq ft', cls: 'text-end pp-num', render: function (v) { return money4(v.otherCost); } },
        { label: 'Est. cost / sq ft', cls: 'text-end pp-num fw-semibold', render: function (v) { return money4(vbomCost(v)); } },
        { label: 'Status', render: function (v) { return PP.statusBadge(v.status); } },
        { label: '', actions: true, render: function (v) { return '<a class="btn btn-sm btn-light" href="?id=' + v.id + '"><i class="bi bi-eye"></i> View</a>' + (can ? ' <a class="btn btn-sm btn-light" href="?action=edit&id=' + v.id + '"><i class="bi bi-pencil"></i> Edit</a>' : ''); } }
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
      var v = rec || { subcategoryId: PP.qs('sub') || '', sqftPerTon: '', otherCost: '', status: 'Active' };
      var title = rec ? 'Edit Veneer BOM' : 'New Veneer BOM';
      var types = subOpts('VENEER', v.subcategoryId);
      var logKey = rec ? P.vbomLogKey(rec) : '';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Production' }, { label: 'Veneer BOM', href: 'production/veneer-bom.html' }, { label: title }] }));
      if (!types.length) {
        $p.append('<div class="card pp-card">' + PP.emptyHtml({ icon: 'layers', title: 'No veneer types yet', text: 'Add a Veneer subcategory (log, length and thickness) first.',
          action: '<a class="btn btn-primary" href="' + PP.url('masters/categories.html?action=new-sub&cat=' + catId('VENEER')) + '">Add veneer type</a>' }) + '</div>');
        return;
      }
      $p.append('<form id="vbForm" class="pp-form-narrow" novalidate><div class="row g-3"><div class="col-lg-8"><div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'subcategoryId', label: 'Veneer type', type: 'select', required: true, col: 'col-12', options: types, help: 'Veneer subcategories, e.g. Jungle-3feet-1.5mm' }, v.subcategoryId) +
        PP.field({ name: 'logKey', label: 'Log used', type: 'select', required: true, col: 'col-12', options: logItems(logKey).map(function (i) { return { value: i.key, label: i.label }; }), help: 'Filled in from the veneer type; change it if needed.' }, logKey) +
        PP.field({ name: 'sqftPerTon', label: 'Square feet per ton', type: 'number', required: true, col: 'col-sm-6', min: 1, step: '1', placeholder: 'e.g. 3000', attrs: ' inputmode="numeric"', help: 'Veneer you get from 1 ton (1,000 kg) of logs, after peeling loss' }, v.sqftPerTon) +
        PP.field({ name: 'otherCost', label: 'Labour / other cost per sq ft (₹)', type: 'number', required: true, col: 'col-sm-6', min: 0, step: '0.01', placeholder: 'e.g. 0.12' }, v.otherCost) +
        PP.field({ name: 'status', label: 'Status', type: 'radio', options: ['Active', 'Inactive'], required: true, col: 'col-sm-6' }, v.status) +
        PP.field({ name: 'remarks', label: 'Notes (optional)', type: 'textarea', col: 'col-12', placeholder: 'e.g. Rotary peeler 1' }, v.remarks) +
        '</div></div></div></div><div class="col-lg-4"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-calculator"></i></span><h2>Cost per sq ft</h2></div><div class="card-body" id="vbCost"></div></div></div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?id=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save veneer BOM</button></div></form>');
      function fillLog() {
        var sc = DB.get('subcategories', $('#f_subcategoryId').val()), wood = catId('WOOD');
        if (sc && sc.logSubId && wood) { var k = S.key(wood, sc.logSubId); if ($('#f_logKey option[value="' + k + '"]').length) $('#f_logKey').val(k); }
      }
      function cost() {
        var k = $('#f_logKey').val(), spt = Number($('#f_sqftPerTon').val()) || 0, oc = Number($('#f_otherCost').val()) || 0, r = k ? S.avgCost(k) : 0;
        var kg = spt ? 1000 / spt : 0;
        $('#vbCost').html('<dl class="pp-dl small mb-2"><dt>Logs per sq ft</dt><dd class="text-end pp-num">' + PP.fmt.num(kg, 3) + ' kg</dd>' +
          '<dt>Log cost (' + (r ? PP.fmt.money(r) + '/kg' : 'no stock cost yet') + ')</dt><dd class="text-end pp-num">' + money4(kg * r) + '</dd>' +
          '<dt>Labour / other</dt><dd class="text-end pp-num">' + money4(oc) + '</dd><dt>Ton of logs</dt><dd class="text-end pp-num">' + (r ? PP.fmt.money(r * 1000) : '—') + '</dd></dl>' +
          '<div class="pp-calc"><div class="pp-calc-label">Estimated cost per sq ft</div><div class="pp-calc-value">' + money4(kg * r + oc) + '</div><div class="pp-calc-formula">1 ton → ' + PP.fmt.num(spt) + ' sq ft · at today\'s average log cost</div></div>');
      }
      var $f = $('#vbForm');
      $f.on('change', '#f_subcategoryId', function () { fillLog(); cost(); });
      $f.on('input change', 'input, select', cost);
      if (!rec) fillLog();
      cost();
      $f.validate({
        rules: {
          sqftPerTon: { required: true, number: true, positive: true },
          otherCost: { required: true, number: true, nonNegative: true },
          subcategoryId: { required: true, custom: { fn: function (val) {
            var dup = DB.where('veneerBoms', function (x) { return x.id !== (rec && rec.id) && x.status === 'Active' && x.subcategoryId === val; })[0];
            return dup && $('[name=status]:checked').val() === 'Active' ? 'An active veneer BOM for this type already exists.' : true;
          } } }
        },
        submitHandler: function () {
          if (!PP.Auth.check('production.manage', 'save veneer BOMs')) return false;
          var lk = S.parseKey($('#f_logKey').val());
          var out = { subcategoryId: $('#f_subcategoryId').val(), logCategoryId: lk.categoryId, logSubId: lk.subcategoryId,
            sqftPerTon: Number($('#f_sqftPerTon').val()), otherCost: Number(Number($('#f_otherCost').val()).toFixed(4)), status: $('[name=status]:checked').val(), remarks: $('#f_remarks').val() };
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
        '<dt>Yield</dt><dd class="pp-num fw-bold">' + PP.fmt.num(v.sqftPerTon) + ' sq ft per ton <span class="small text-muted fw-normal">(' + PP.fmt.num(kgPerSqft(v), 3) + ' kg logs per sq ft)</span></dd>' +
        '<dt>Log cost per sq ft</dt><dd class="pp-num">' + money4(kgPerSqft(v) * r) + (r ? ' <span class="small text-muted">at ' + PP.fmt.money(r) + '/kg</span>' : '') + '</dd>' +
        '<dt>Labour / other</dt><dd class="pp-num">' + money4(v.otherCost) + ' per sq ft</dd>' +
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
     VENEER PRODUCTION: veneer types × sq ft → logs needed from the
     veneer BOMs (sq ft ÷ sq ft per ton × 1000 kg, editable) go out,
     veneer (sq ft) comes in.
     =================================================================== */
  PP.pages.veneerProduction = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get('productions', PP.qs('id')), true);
      else if (PP.qs('view')) this.view(DB.get('productions', PP.qs('view')));
      else register('veneer');
    },
    form: function (rec, editing) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('production.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && (!rec || rec.kind !== 'veneer')) { $p.html(notFound('Production', 'veneer.html')); return; }
      var title = rec ? 'Edit ' + rec.number : 'Record Veneer Production';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Production' }, { label: 'Veneer Production', href: 'production/veneer.html' }, { label: title }],
        subtitle: 'Enter the square feet of veneer made. Logs to use are worked out from each type\'s veneer BOM — change them if actual use was different.' }));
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
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' + PP.field({ name: 'otherCost', label: 'Labour / other cost for this run (₹)', type: 'money', required: true, col: 'col-sm-6', help: '<span id="otherHint"></span>' }, x.otherCost) + '</div></div></div>' +
        '</div><div class="col-xl-4"><div class="card pp-card" style="position:sticky;top:76px"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-calculator"></i></span><h2>Production cost</h2></div><div class="card-body" id="vSum"></div></div></div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?view=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save production</button></div></form>');
      var no = 0, actual = {};
      if (rec) (rec.consumption || []).forEach(function (c) { actual[c.key] = c.qty; });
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
          var sub = $(this).find('.js-sub').val(), q = PP.round2(Number($(this).find('.js-qty').val()) || 0), b = sub ? bomOf(sub) : null;
          return { subcategoryId: sub, qty: q, bom: b };
        }).get();
      }
      /** Logs needed = sq ft ÷ (sq ft per ton) × 1000 kg, grouped by log. */
      function needed() {
        var list = [];
        outputs().forEach(function (o) {
          if (!o.bom || !o.qty) return;
          var k = P.vbomLogKey(o.bom), ex = list.filter(function (y) { return y.key === k; })[0];
          var kg = PP.round2(o.qty * kgPerSqft(o.bom));
          if (ex) ex.required = PP.round2(ex.required + kg); else list.push({ key: k, required: kg });
        });
        return list;
      }
      var otherTouched = !!(rec && PP.round2(rec.otherCost) !== PP.round2((rec.outputs || []).reduce(function (s, o) { return s + (o.labour || 0); }, 0)));
      function draw() {
        $('#outs .js-out').each(function () {
          var sub = $(this).find('.js-sub').val(), b = sub ? bomOf(sub) : null;
          $(this).find('.js-bom').html(b ? PP.fmt.num(b.sqftPerTon) + ' sq ft per ton of ' + PP.esc(S.labelOf(P.vbomLogKey(b)).replace(/^\w+ · /, '')) + ' · labour ' + money4(b.otherCost) + '/sq ft' : '');
        });
        var list = needed();
        if (!list.length) { $('#cons').html('<div class="p-3 small text-muted">Choose the veneer types and sq ft made.</div>'); summary(); return; }
        $('#cons').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Logs</th><th class="text-end">BOM need</th><th class="text-end" style="width:160px">Actually used (kg)</th><th class="text-end">In stock</th></tr></thead><tbody>' +
          list.map(function (m, i) {
            var av = S.balance(m.key, null, rec && rec.id), val = actual[m.key] !== undefined ? actual[m.key] : m.required;
            return '<tr data-key="' + PP.esc(m.key) + '" data-req="' + m.required + '"><td class="td-primary">' + PP.esc(S.labelOf(m.key)) + '</td><td class="text-end pp-num" data-label="BOM need">' + PP.fmt.num(m.required, 2) + ' kg</td>' +
              '<td data-label="Actually used"><input class="form-control form-control-sm text-end pp-num js-act" type="number" min="0" step="0.01" name="act_' + i + '" value="' + val + '" aria-label="Actual ' + PP.esc(S.labelOf(m.key)) + '"></td>' +
              '<td class="text-end pp-num js-av" data-label="In stock">' + PP.fmt.kg(av) + '</td></tr>';
          }).join('') + '</tbody></table></div>');
        summary();
      }
      function consumption() { return $('#cons tr[data-key]').map(function () { return { key: $(this).data('key'), required: Number($(this).data('req')), qty: Number($(this).find('.js-act').val()) || 0 }; }).get(); }
      function bomLabour() { return PP.round2(outputs().reduce(function (s, o) { return s + (o.bom ? o.qty * o.bom.otherCost : 0); }, 0)); }
      function summary() {
        if (!otherTouched) $('#f_otherCost').val(bomLabour() || '');
        $('#otherHint').text('From the veneer BOMs: ' + PP.fmt.money(bomLabour()));
        var mat = 0, short = 0, kg = 0;
        $('#cons tr[data-key]').each(function () {
          var k = $(this).data('key'), u = Number($(this).find('.js-act').val()) || 0, av = S.balance(k, null, rec && rec.id), bad = u > av + 1e-9;
          if (bad) short++;
          $(this).find('.js-act').toggleClass('is-invalid', bad); $(this).find('.js-av').toggleClass('text-danger fw-semibold', bad);
          mat += u * S.avgCost(k, rec && rec.id); kg += u;
        });
        var other = Number($('#f_otherCost').val()) || 0, sheets = outputs().reduce(function (s, o) { return s + o.qty; }, 0);
        $('#vSum').html('<dl class="pp-dl small mb-2"><dt>Logs ' + PP.fmt.kg(kg) + '</dt><dd class="text-end pp-num">' + PP.fmt.money(mat) + '</dd><dt>Labour / other</dt><dd class="text-end pp-num">' + PP.fmt.money(other) + '</dd>' +
          '<dt>Veneer made</dt><dd class="text-end pp-num">' + sqft(sheets) + '</dd></dl>' +
          '<div class="pp-calc"><div class="pp-calc-label">Average cost per sq ft</div><div class="pp-calc-value">' + money4(sheets ? (mat + other) / sheets : 0) + '</div><div class="pp-calc-formula">Total ' + PP.fmt.money(mat + other) + ' · shared between types by their BOM</div></div>' +
          (short ? '<div class="alert alert-danger small mt-3 mb-0"><i class="bi bi-exclamation-triangle me-1"></i>' + short + ' log item' + (short > 1 ? 's are' : ' is') + ' short in stock.</div>' : ''));
      }
      var $f = $('#vForm');
      $('#addOut').on('click', function () { $('#outs').append(outHtml({ qty: '' })); draw(); });
      $f.on('click', '.js-del', function () {
        if ($('#outs .js-out').length === 1) { PP.toast('Keep at least one veneer type.', 'warning'); return; }
        $(this).closest('.js-out').remove(); actual = {}; draw();
      });
      $f.on('change input', '#outs .js-sub, #outs .js-qty', function () { actual = {}; draw(); });
      $f.on('input', '.js-act', function () { actual[$(this).closest('tr').data('key')] = Number($(this).val()) || 0; summary(); });
      $f.on('input', '#f_otherCost', function () { otherTouched = true; summary(); });
      $('#resetQty').on('click', function () { actual = {}; otherTouched = false; draw(); });
      draw();
      $f.validate({
        rules: { otherCost: { required: true, number: true, nonNegative: true } },
        submitHandler: function () {
          if (!PP.Auth.check('production.manage', 'record production')) return false;
          var outs = outputs(), cons = consumption();
          if (outs.some(function (o) { return !o.subcategoryId || !(o.qty > 0); })) { PP.toast('Choose a veneer type and enter the sq ft made on every line.', 'danger'); return false; }
          var ids = outs.map(function (o) { return o.subcategoryId; });
          if (ids.some(function (v, i) { return ids.indexOf(v) !== i; })) { PP.toast('Each veneer type can be listed once. Add the sq ft together.', 'danger'); return false; }
          if (outs.some(function (o) { return !o.bom; })) { PP.toast('Every veneer type needs an active veneer BOM.', 'danger'); return false; }
          var short = cons.filter(function (c) { return c.qty > S.balance(c.key, null, rec && rec.id) + 1e-9; })[0];
          if (short) { PP.toast('Not enough ' + S.labelOf(short.key) + ' in stock (' + PP.fmt.kg(S.balance(short.key, null, rec && rec.id)) + ').', 'danger'); return false; }
          var out = { kind: 'veneer', date: $('#f_date').val(), remarks: $('#f_remarks').val(), otherCost: PP.round2($('#f_otherCost').val()),
            outputs: outs.map(function (o) { return { subcategoryId: o.subcategoryId, qty: o.qty, veneerBomId: o.bom.id, logKey: P.vbomLogKey(o.bom), needKg: PP.round2(o.qty * kgPerSqft(o.bom)), labour: PP.round2(o.qty * o.bom.otherCost) }; }),
            consumption: cons.map(function (c) { return { key: c.key, required: c.required, qty: PP.round2(c.qty) }; }),
            productName: outs.map(function (o) { return lineLabel(o); }).join(', ') };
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
      $p.html(header(x, false));
      var sheets = sum(x.outputs), total = (x.materialsCost || 0) + (x.otherCost || 0);
      $p.append('<div class="row g-3"><div class="col-lg-8"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-arrow-left-right"></i></span><h2>Stock movement</h2></div>' + movementTable(x) + '</div>' + bomVsActual(x) + '</div>' +
        '<div class="col-lg-4"><div class="card pp-card"><div class="card-body"><dl class="pp-dl">' +
        '<dt>Logs used</dt><dd class="pp-num">' + PP.fmt.kg(sum(x.consumption)) + '</dd><dt>Veneer made</dt><dd class="pp-num fw-bold">' + sqft(sheets) + '</dd>' +
        '<dt>Log cost</dt><dd class="pp-num">' + PP.fmt.money(x.materialsCost) + '</dd><dt>Labour / other</dt><dd class="pp-num">' + PP.fmt.money(x.otherCost) + '</dd>' +
        '<dt class="fw-bold text-body">Cost per sq ft</dt><dd class="pp-num fw-bold">' + money4(sheets ? total / sheets : 0) + '</dd>' +
        '<dt>Remarks</dt><dd>' + (PP.esc(x.remarks) || '—') + '</dd><dt>Recorded by</dt><dd>' + PP.esc(x.createdByName || '') + '<br><span class="small text-muted">' + PP.fmt.dateTime(x.createdAt) + '</span></dd></dl></div></div></div></div>');
      $('#printBtn').on('click', function () { window.print(); });
      bindDelete(x, 'production/veneer.html');
    }
  };

  /* ===================================================================
     PLYWOOD PRODUCTION: BOM × boards → veneer + resin out, plywood in
     =================================================================== */
  PP.pages.plywoodProduction = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new') this.form(null);
      else if (a === 'edit') this.form(DB.get('productions', PP.qs('id')), true);
      else if (PP.qs('view')) this.view(DB.get('productions', PP.qs('view')));
      else register('plywood');
    },
    form: function (rec, editing) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('production.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      if (editing && (!rec || rec.kind !== 'plywood')) { $p.html(notFound('Production', 'plywood.html')); return; }
      var x = rec || { date: PP.today(), bomId: PP.qs('bom'), boards: '' };
      var title = rec ? 'Edit ' + rec.number : 'Record Plywood Production';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Production' }, { label: 'Plywood Production', href: 'production/plywood.html' }, { label: title }],
        subtitle: 'Choose the BOM and how many boards were pressed. Quantities to use are filled in from the BOM (with its waste allowance) — change them if actual use was different.' }));
      var boms = DB.where('boms', function (b) { return b.status === 'Active' || b.id === x.bomId; }).sort(function (a, b) { return P.bomName(a).localeCompare(P.bomName(b)); });
      if (!boms.length) {
        $p.append('<div class="card pp-card">' + PP.emptyHtml({ icon: 'diagram-3', title: 'No BOM yet', text: 'Create a bill of materials for the plywood product first.', action: '<a class="btn btn-primary" href="bom.html?action=new">New BOM</a>' }) + '</div>');
        return;
      }
      $p.append('<form id="pForm" novalidate><div class="row g-3"><div class="col-xl-8">' +
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'date', label: 'Date', type: 'date', required: true, col: 'col-sm-4' }, x.date) +
        PP.field({ name: 'bomId', label: 'Product (BOM)', type: 'select', required: true, col: 'col-sm-5', options: boms.map(function (b) { return { value: b.id, label: P.bomName(b) + (b.status !== 'Active' ? ' (inactive)' : '') }; }) }, x.bomId) +
        PP.field({ name: 'boards', label: 'Boards made', type: 'number', required: true, col: 'col-sm-3', min: 1, step: '1', placeholder: '0', attrs: ' inputmode="numeric"' }, x.boards) +
        PP.field({ name: 'remarks', label: 'Remarks (optional)', col: 'col-12', placeholder: 'e.g. Hot press 2, night shift' }, x.remarks) +
        '</div></div></div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-box-arrow-up"></i></span><h2>Materials used</h2><button class="btn btn-sm btn-light border ms-auto" type="button" id="resetQty"><i class="bi bi-arrow-counterclockwise"></i> Use BOM quantities</button></div><div id="cons"></div></div>' +
        '<div class="card pp-card"><div class="card-body"><div class="row g-3">' + PP.field({ name: 'otherCost', label: 'Labour / other cost for this run (₹)', type: 'money', required: true, col: 'col-sm-6', help: '<span id="otherHint"></span>' }, x.otherCost) + '</div></div></div>' +
        '</div><div class="col-xl-4"><div class="card pp-card" style="position:sticky;top:76px"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-calculator"></i></span><h2>Production cost</h2></div><div class="card-body" id="pSum"></div></div></div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?view=' + rec.id : '?') + '">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save production</button></div></form>');

      var actual = {}, rb = rec && DB.get('boms', rec.bomId);
      var otherTouched = !!(rec && (!rb || PP.round2(rb.otherCost * rec.boards) !== PP.round2(rec.otherCost)));
      if (rec) (rec.consumption || []).forEach(function (c) { actual[c.key] = c.qty; });
      function bom() { return DB.get('boms', $('#f_bomId').val()); }
      function boards() { return Math.max(0, Math.round(Number($('#f_boards').val()) || 0)); }
      /** Materials needed = per board × boards × (1 + waste %). */
      function needed() {
        var b = bom(), n = boards(), w = 1 + Number(b ? b.wastePct : 0) / 100, list = [];
        if (!b) return list;
        (b.lines || []).forEach(function (l) {
          var k = P.lineKey(l), ex = list.filter(function (x) { return x.key === k; })[0];
          if (ex) { ex.perBoard += l.qty; ex.required = PP.round2(ex.perBoard * n * w); return; }
          list.push({ key: k, perBoard: l.qty, required: PP.round2(l.qty * n * w) });
        });
        list.push({ key: resinKey(b), perBoard: Number(b.resinKg), required: PP.round2(Number(b.resinKg) * n * w) });
        return list;
      }
      function draw() {
        var b = bom(), list = needed();
        if (!b) { $('#cons').html('<div class="p-3 small text-muted">Choose a product.</div>'); summary(); return; }
        $('#cons').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Material</th><th class="text-end">Per board</th><th class="text-end">BOM need</th><th class="text-end" style="width:150px">Actually used</th><th class="text-end">In stock</th></tr></thead><tbody>' +
          list.map(function (m, i) {
            var cat = S.parseKey(m.key).categoryId, av = S.balance(m.key, null, rec && rec.id);
            var val = actual[m.key] !== undefined ? actual[m.key] : m.required;
            return '<tr data-key="' + PP.esc(m.key) + '"><td class="td-primary">' + PP.esc(S.labelOf(m.key)) + '</td><td class="text-end pp-num" data-label="Per board">' + qtyText(m.perBoard, cat) + '</td>' +
              '<td class="text-end pp-num" data-label="BOM need">' + qtyText(m.required, cat) + '</td>' +
              '<td data-label="Actually used"><input class="form-control form-control-sm text-end pp-num js-act" type="number" min="0" step="0.01" name="act_' + i + '" value="' + val + '" aria-label="Actual ' + PP.esc(S.labelOf(m.key)) + '"></td>' +
              '<td class="text-end pp-num js-av" data-label="In stock">' + S.fmtQty(av, cat) + '</td></tr>';
          }).join('') + '</tbody></table></div><div class="pp-table-count">BOM need includes the ' + PP.fmt.num(b.wastePct, 1) + '% waste allowance.</div>');
        summary();
      }
      function consumption() {
        return $('#cons tr[data-key]').map(function () { return { key: $(this).data('key'), qty: Number($(this).find('.js-act').val()) || 0 }; }).get();
      }
      function summary() {
        var b = bom(), n = boards(), mat = 0, short = 0;
        if (b && !otherTouched) $('#f_otherCost').val(n ? PP.round2(b.otherCost * n) : '');
        $('#otherHint').text(b ? 'BOM: ' + PP.fmt.money(b.otherCost) + ' per board' : '');
        $('#cons tr[data-key]').each(function () {
          var k = $(this).data('key'), used = Number($(this).find('.js-act').val()) || 0, av = S.balance(k, null, rec && rec.id);
          var bad = used > av + 1e-9;
          if (bad) short++;
          $(this).find('.js-act').toggleClass('is-invalid', bad);
          $(this).find('.js-av').toggleClass('text-danger fw-semibold', bad);
          mat += used * S.avgCost(k, rec && rec.id);
        });
        var other = Number($('#f_otherCost').val()) || 0;
        $('#pSum').html('<dl class="pp-dl small mb-2"><dt>Materials</dt><dd class="text-end pp-num">' + PP.fmt.money(mat) + '</dd><dt>Labour / other</dt><dd class="text-end pp-num">' + PP.fmt.money(other) + '</dd>' +
          '<dt>Boards</dt><dd class="text-end pp-num">' + PP.fmt.num(n) + '</dd></dl>' +
          '<div class="pp-calc"><div class="pp-calc-label">Cost per board</div><div class="pp-calc-value">' + PP.fmt.money(n ? (mat + other) / n : 0) + '</div><div class="pp-calc-formula">Total ' + PP.fmt.money(mat + other) + ' · added to plywood stock</div></div>' +
          (short ? '<div class="alert alert-danger small mt-3 mb-0"><i class="bi bi-exclamation-triangle me-1"></i>' + short + ' material' + (short > 1 ? 's are' : ' is') + ' short in stock.</div>' : ''));
      }
      var $f = $('#pForm');
      $f.on('change', '#f_bomId', function () { actual = {}; draw(); });
      $f.on('input change', '#f_boards', function () { actual = {}; draw(); });
      $f.on('input', '.js-act', function () { actual[$(this).closest('tr').data('key')] = Number($(this).val()) || 0; summary(); });
      $f.on('input', '#f_otherCost', function () { otherTouched = true; summary(); });
      $('#resetQty').on('click', function () { actual = {}; otherTouched = false; draw(); });
      draw();
      $f.validate({
        rules: { boards: { required: true, number: true, positive: true, custom: { fn: function (v) { return Number(v) % 1 ? 'Enter whole boards.' : true; } } }, otherCost: { required: true, number: true, nonNegative: true } },
        submitHandler: function () {
          if (!PP.Auth.check('production.manage', 'record production')) return false;
          var b = bom(), cons = consumption();
          var short = cons.filter(function (c) { return c.qty > S.balance(c.key, null, rec && rec.id) + 1e-9; })[0];
          if (short) { PP.toast('Not enough ' + S.labelOf(short.key) + ' in stock. Record veneer production or a stock adjustment first.', 'danger'); return false; }
          var req = needed();
          var out = { kind: 'plywood', date: $('#f_date').val(), bomId: b.id, productName: P.bomName(b), outputKey: P.bomOutputKey(b),
            subcategoryId: b.subcategoryId, sizeId: b.sizeId, thicknessId: b.thicknessId, boards: boards(),
            consumption: cons.map(function (c) { var r = req.filter(function (x) { return x.key === c.key; })[0] || {}; return { key: c.key, perBoard: r.perBoard, required: r.required, qty: PP.round2(c.qty) }; }),
            otherCost: PP.round2($('#f_otherCost').val()), remarks: $('#f_remarks').val() };
          var saved = rec ? DB.update('productions', rec.id, out)
            : DB.insert('productions', $.extend(out, { number: PP.nextNumber('PRD', out.date, 'productions', 'number'), createdBy: PP.Auth.user().id, createdByName: PP.Auth.user().name }));
          var cost = P.postPlywood(saved);
          DB.update('productions', saved.id, { materialsCost: cost });
          PP.go('production/plywood.html?view=' + saved.id, saved.number + ' saved. ' + saved.boards + ' boards of ' + saved.productName + ' added to stock.');
          return false;
        }
      });
    },
    view: function (x) {
      var $p = $('#pp-page');
      if (!x || x.kind !== 'plywood') { $p.html(notFound('Production', 'plywood.html')); return; }
      $p.html(header(x, true));
      var total = x.materialsCost + x.otherCost;
      var over = (x.consumption || []).filter(function (c) { return c.required !== undefined && c.qty > c.required; });
      $p.append('<div class="row g-3"><div class="col-lg-8"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-arrow-left-right"></i></span><h2>Stock movement</h2></div>' + movementTable(x) + '</div>' +
        bomVsActual(x) + '</div>' +
        '<div class="col-lg-4"><div class="card pp-card"><div class="card-body"><dl class="pp-dl">' +
        '<dt>Product</dt><dd>' + PP.esc(x.productName) + '</dd><dt>Boards made</dt><dd class="pp-num fw-bold">' + PP.fmt.num(x.boards) + '</dd>' +
        '<dt>Materials</dt><dd class="pp-num">' + PP.fmt.money(x.materialsCost) + '</dd><dt>Labour / other</dt><dd class="pp-num">' + PP.fmt.money(x.otherCost) + '</dd>' +
        '<dt class="fw-bold text-body">Cost per board</dt><dd class="pp-num fw-bold">' + PP.fmt.money(total / (x.boards || 1)) + '</dd>' +
        '<dt>Plywood in stock now</dt><dd>' + S.fmtQty(S.balance(x.outputKey), PP.Production.plywoodCat()) + '</dd>' +
        '<dt>BOM</dt><dd><a href="bom.html?id=' + x.bomId + '">' + PP.esc(x.productName) + '</a></dd>' +
        '<dt>Remarks</dt><dd>' + (PP.esc(x.remarks) || '—') + '</dd><dt>Recorded by</dt><dd>' + PP.esc(x.createdByName || '') + '<br><span class="small text-muted">' + PP.fmt.dateTime(x.createdAt) + '</span></dd></dl>' +
        (over.length ? '<div class="alert alert-warning small mb-0 mt-3"><i class="bi bi-exclamation-triangle me-1"></i>' + over.length + ' material' + (over.length > 1 ? 's' : '') + ' used above the BOM allowance.</div>' : '') + '</div></div></div></div>');
      $('#printBtn').on('click', function () { window.print(); });
      bindDelete(x, 'production/plywood.html');
    }
  };
})(window.PP, jQuery);
