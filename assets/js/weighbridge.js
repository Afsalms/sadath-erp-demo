/* ==========================================================================
   PlywoodPro – weighbridge.js
   Create / edit weighing slip, slip register, slip details + A4 print.
   ========================================================================== */
(function (PP, $) {
  'use strict';
  var DB = PP.DB;

  function nameOf(coll, id, key) { var r = DB.get(coll, id); return r ? r[key || 'name'] : ''; }
  function num(v) { var n = parseFloat(v); return isNaN(n) ? null : n; }
  function ownCompany() { return PP.Company.current(); }
  function coTag(c) { return c.id === PP.Company.id() ? 'own company' : c.isOwn ? 'sister company' : ''; }

  /* ===================================================================
     CREATE / EDIT
     =================================================================== */
  PP.pages.slipForm = {
    init: function () {
      var id = PP.qs('id');
      var slip = id ? DB.get('slips', id) : null;
      var $p = $('#pp-page');
      if (id && !slip) { $p.html('<div class="card pp-card">' + PP.emptyHtml({ icon: 'question-circle', title: 'Slip not found', action: '<a class="btn btn-primary" href="slips.html">Open register</a>' }) + '</div>'); return; }
      var isDraft = slip && slip.status === 'Draft';
      if (slip && !(PP.Auth.can('slips.edit') || (isDraft && PP.Auth.can('slips.create')))) { $p.html(PP.accessDeniedHtml()); return; }
      if (slip && slip.status === 'Void') { $p.html('<div class="card pp-card">' + PP.emptyHtml({ icon: 'slash-circle', title: 'This slip has been deleted', text: 'Deleted (void) slips cannot be edited.', action: '<a class="btn btn-primary" href="slip-details.html?id=' + slip.id + '">View slip</a>' }) + '</div>'); return; }
      this.slip = slip;
      this.images = {};
      this.render();
      this.bind();
      this.gstTouched = !!slip;
      if (!slip) this.defaultGst();
      this.recalc();
      if (slip) this.loadImages();
    },

    render: function () {
      var s = this.slip || {};
      var user = PP.Auth.user();
      var editing = !!this.slip, draft = s.status === 'Draft';
      var title = draft ? 'Complete ' + s.slipNo : editing ? 'Edit ' + s.slipNo : 'Create Weighing Slip';
      var $p = $('#pp-page');
      $p.html(PP.pageHeader({
        title: title, crumbs: [{ label: 'Weighbridge' }, { label: 'Weighing Slip Register', href: PP.Auth.can('slips.view') ? 'weighbridge/slips.html' : null }, { label: editing ? 'Edit slip' : 'Create slip' }],
        subtitle: draft ? 'Draft: add the remaining photos (e.g. the back side after unloading) and complete the slip. Accounts and stock are recorded only when it is completed.'
          : editing ? 'Changes update this slip\'s accounting entries — nothing is duplicated.'
          : 'Fill in everything and save. If a photo has to wait (e.g. the back side after unloading), use “Save as draft” and complete it later.'
      }));

      var companyOpts = PP.options('companies', { include: s.companyId, label: function (c) { return c.name + (coTag(c) ? ' — ' + coTag(c) : ''); } });
      var catOpts = PP.options('categories', { include: s.categoryId });
      catOpts.sort(function (a, b) { return ((DB.get('categories', a.value) || {}).sort || 99) - ((DB.get('categories', b.value) || {}).sort || 99); });
      var partyOpts = PP.options('parties', { include: s.partyId, label: function (p) { return p.name + ' (' + p.type + ')'; } });
      var vehOpts = PP.options('vehicles', { include: s.vehicleId, labelKey: 'number', label: function (v) { return v.number + ' · ' + v.type; } });
      var unionOpts = PP.options('unions', { include: s.unionId });
      var createdAt = s.createdAt || new Date().toISOString();
      function quickPanels() {
        function inp(id, label, extra) { return '<div class="col-sm-6"><label class="form-label small" for="' + id + '">' + label + '</label><input class="form-control" id="' + id + '"' + (extra || '') + '></div>'; }
        function sel(id, label, opts, val) { return '<div class="col-sm-6"><label class="form-label small" for="' + id + '">' + label + '</label><select class="form-select" id="' + id + '">' + opts.map(function (o) { return '<option' + (o === val ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select></div>'; }
        return '<div class="col-12 d-none" id="qa_party"><div class="pp-quick-add"><div class="fw-semibold small mb-2"><i class="bi bi-person-plus me-1"></i>New party</div><div class="row g-2">' +
          inp('qp_name', 'Party name *', ' placeholder="e.g. Joseph Mathew Timbers" maxlength="80" autocomplete="off"') + inp('qp_phone', 'Phone *', ' type="tel" placeholder="10-digit mobile"') +
          sel('qp_type', 'Party type', ['Supplier', 'Customer', 'Both'], 'Supplier') + inp('qp_gstin', 'GSTIN (optional)', ' maxlength="15" style="text-transform:uppercase" placeholder="e.g. 32ABCDE1234F1Z5"') +
          '<div class="col-12"><label class="form-label small" for="qp_address">Address *</label><input class="form-control" id="qp_address" placeholder="Place, district"></div>' +
          '<div class="col-12 small text-danger js-qa-err"></div><div class="col-12 d-flex gap-2"><button type="button" class="btn btn-sm btn-primary js-qa-save" data-kind="party"><i class="bi bi-check2"></i> Add party</button>' +
          '<button type="button" class="btn btn-sm btn-light border js-qa-cancel" data-kind="party">Cancel</button><span class="small text-muted align-self-center">Opening balance 0 · edit more details later in Masters</span></div></div></div></div>' +
          '<div class="col-12 d-none" id="qa_vehicle"><div class="pp-quick-add"><div class="fw-semibold small mb-2"><i class="bi bi-truck me-1"></i>New vehicle</div><div class="row g-2">' +
          inp('qv_number', 'Vehicle number *', ' placeholder="e.g. KL-40-K-1234" style="text-transform:uppercase" autocomplete="off"') +
          sel('qv_type', 'Vehicle type', ['Truck', 'Lorry', 'Mini Truck', 'Trailer', 'Tractor', 'Pickup'], 'Lorry') +
          sel('qv_wheels', 'Number of wheels', ['3', '4', '6', '10', '12', '14', '16', '18', '22'], '6') +
          '<div class="col-12 small text-danger js-qa-err"></div><div class="col-12 d-flex gap-2"><button type="button" class="btn btn-sm btn-primary js-qa-save" data-kind="vehicle"><i class="bi bi-check2"></i> Add vehicle</button>' +
          '<button type="button" class="btn btn-sm btn-light border js-qa-cancel" data-kind="vehicle">Cancel</button></div></div></div></div>';
      }

      var basic = '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-info-circle"></i></span><h2>Basic information</h2></div><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'slipNoView', label: 'Slip Number', readonly: true, col: 'col-sm-4', attrs: ' tabindex="-1"', help: editing ? '' : 'Assigned when saved' }, s.slipNo || PP.peekNumber('WB', PP.today())) +
        PP.field({ name: 'createdAtView', label: 'Created At', readonly: true, col: 'col-sm-4', attrs: ' tabindex="-1"' }, PP.fmt.dateTime(createdAt)) +
        PP.field({ name: 'createdByView', label: 'Created By', readonly: true, col: 'col-sm-4', attrs: ' tabindex="-1"' }, s.createdByName || user.name) +
        PP.field({ name: 'companyId', label: 'Company', type: 'select', options: companyOpts, required: true, placeholderOption: 'Select company…' }, s.companyId || PP.Company.id()) +
        PP.field({ name: 'categoryId', label: 'Category', type: 'select', options: catOpts, required: true, placeholderOption: 'Select category…' }, s.categoryId) +
        PP.field({ name: 'subcategoryId', label: 'Subcategory', type: 'select', options: [], placeholderOption: 'Select category first' }) +
        PP.field({ name: 'partyId', label: 'Party', type: 'select', options: partyOpts, required: true, placeholderOption: 'Select party…',
          help: '<button type="button" class="btn btn-link btn-sm p-0 js-quick" data-kind="party"><i class="bi bi-plus-circle me-1"></i>Add new party</button>' }, s.partyId) +
        PP.field({ name: 'vehicleId', label: 'Vehicle', type: 'select', options: vehOpts, required: true, placeholderOption: 'Select vehicle…',
          help: '<button type="button" class="btn btn-link btn-sm p-0 js-quick" data-kind="vehicle"><i class="bi bi-plus-circle me-1"></i>Add new vehicle</button>' }, s.vehicleId) +
        quickPanels() +
        PP.field({ name: 'unionId', label: 'Trade Union', type: 'select', options: unionOpts, required: true, placeholderOption: 'Select union…' }, s.unionId) +
        '</div></div></div>';

      function weightInput(name, label, val) {
        return '<div class="col-sm-6 col-lg-4 pp-field" data-field="' + name + '"><label class="form-label" for="f_' + name + '">' + label + ' <span class="text-danger" aria-hidden="true">*</span></label>' +
          '<div class="input-group"><input type="number" class="form-control pp-num" style="min-width:90px" id="f_' + name + '" name="' + name + '" min="0" step="1" inputmode="numeric" placeholder="0" value="' + (val === undefined || val === null ? '' : val) + '" required>' +
          '<span class="input-group-text">kg</span><button class="btn btn-light border js-read" type="button" data-target="' + name + '" title="Read from weighbridge (simulated)"><i class="bi bi-broadcast"></i><span class="visually-hidden">Read ' + label.toLowerCase() + ' from scale</span></button></div></div>';
      }
      var weight = '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-speedometer2"></i></span><h2>Weight information</h2><span class="badge text-bg-light pp-badge ms-auto" title="Hardware integration will replace this"><i class="bi bi-plug me-1"></i>Scale: simulated</span></div><div class="card-body"><div class="row g-3">' +
        weightInput('gross', 'Gross Weight', s.gross) + weightInput('tare', 'Tare Weight', s.tare) +
        '<div class="col-lg-4"><div class="pp-calc h-100"><div class="pp-calc-label">Net Weight</div><div class="pp-calc-value" id="netWeight">—</div><div class="pp-calc-formula">Gross − Tare</div></div></div>' +
        PP.field({ name: 'charge', label: 'Weighbridge Charge', type: 'money', required: true, col: 'col-sm-6', placeholder: '0.00' }, s.charge !== undefined ? s.charge : 120) +
        PP.field({ name: 'chargeMode', label: 'Charge Collection', type: 'radio', required: true, col: 'col-sm-6', options: [{ value: 'Party', label: 'Add to party account' }, { value: 'Cash', label: 'Paid in cash' }],
          help: 'Recorded as “Income From Weighbridge”.' }, s.chargeMode || 'Party') +
        '<div class="col-12 pp-hint" id="chargeGstHint"></div>' +
        '</div></div></div>';

      var purchase = '<div class="card pp-card d-none" id="purchaseCard"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-calculator"></i></span><h2 id="purchaseTitle">Purchase calculation</h2><span class="badge text-bg-primary pp-badge ms-auto">Own company purchase</span></div><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'deduction', label: 'Deduction', type: 'number', required: true, col: 'col-sm-6 col-lg-3 js-wood', min: 0, step: '1', placeholder: '0', help: 'kg, for bark / moisture' }, s.scenario === 'WOOD' ? s.deduction : '') +
        PP.field({ name: 'rate', label: 'Rate (₹ per kg)', type: 'number', required: true, col: 'col-sm-6 col-lg-3', min: 0, step: '0.01', placeholder: '0.00' }, s.scenario ? s.rate : '') +
        PP.field({ name: 'unionCharge', label: 'Union Charge', type: 'money', required: true, col: 'col-sm-6 col-lg-3 js-wood', placeholder: '0.00' }, s.scenario === 'WOOD' ? s.unionCharge : '') +
        PP.field({ name: 'teaCharge', label: 'Tea (paid in cash)', type: 'money', required: true, col: 'col-sm-6 col-lg-3 js-wood', placeholder: '0.00', help: 'Our expense, not cut from the party' }, s.scenario === 'WOOD' ? s.teaCharge : '') +
        PP.field({ name: 'gstRate', label: 'GST on purchase', type: 'select', required: true, col: 'col-sm-6 col-lg-3', placeholderOption: false,
          options: PP.gstRateOptions(s.scenario ? s.gstRate || 0 : null),
          help: '<span id="gstHint"></span>' }, s.scenario ? String(s.gstRate || 0) : '') +
        '<div class="col-12"><div class="pp-calc" id="netRateBox"><div class="d-flex flex-wrap justify-content-between gap-2 align-items-end"><div><div class="pp-calc-label">Net Rate (payable to party)</div><div class="pp-calc-value" id="netRate">₹0.00</div></div>' +
        '<div class="pp-calc-formula text-md-end" id="netRateFormula"></div></div>' +
        '<div class="d-flex flex-wrap justify-content-between gap-2 border-top mt-2 pt-2 small" id="gstLine"></div></div></div>' +
        '</div></div></div>';

      var images = '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-camera"></i></span><h2>Images</h2><span class="small text-muted ms-auto">All four are required · JPG/PNG, up to 10 MB each</span></div><div class="card-body"><div class="pp-image-grid">' +
        PP.Images.SLOTS.map(function (sl) {
          return '<div class="pp-image-slot" id="slot_' + sl.key + '"><div class="pp-image-preview"><i class="bi bi-image"></i></div>' +
            '<div class="pp-image-meta"><span class="small">' + sl.label + ' <span class="text-danger">*</span></span><span class="d-flex gap-1">' +
            '<label class="btn btn-sm btn-light border mb-0" for="img_' + sl.key + '"><i class="bi bi-upload"></i><span class="js-upload-label">Upload</span></label>' +
            '<button class="btn btn-sm btn-light border btn-icon text-danger d-none js-img-remove" type="button" data-slot="' + sl.key + '" aria-label="Remove ' + sl.label + '"><i class="bi bi-x-lg"></i></button></span></div>' +
            '<input class="pp-image-input validate-hidden" type="file" accept="image/*" id="img_' + sl.key + '" name="img_' + sl.key + '" data-slot="' + sl.key + '"></div>';
        }).join('') + '</div></div></div>';

      var remarks = '<div class="card pp-card"><div class="card-body"><div class="row">' + PP.field({ name: 'remarks', label: 'Remarks (optional)', type: 'textarea', col: 'col-12', placeholder: 'Any note to print on the slip' }, s.remarks) + '</div></div></div>';

      var summary = '<div class="card pp-card" style="position:sticky;top:76px"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-receipt"></i></span><h2>On save, PlywoodPro will record</h2></div><div class="card-body" id="postPreview"></div></div>';

      $p.append('<form id="slipForm" novalidate><div class="row g-3"><div class="col-xl-8">' + basic + weight + purchase + images + remarks + '</div><div class="col-xl-4">' + summary + '</div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="' + (editing ? 'slip-details.html?id=' + s.id : (PP.Auth.can('slips.view') ? 'slips.html' : PP.url('index.html'))) + '">Cancel</a>' +
        (!editing || draft ? '<button class="btn btn-outline-secondary" type="submit" data-then="draft"><i class="bi bi-hourglass-split"></i> Save as draft</button>' : '') +
        '<button class="btn btn-outline-primary" type="submit" data-then="print"><i class="bi bi-printer"></i> ' + (draft ? 'Complete &amp; print' : 'Save &amp; print') + '</button>' +
        '<button class="btn btn-primary" type="submit" data-then="view"><i class="bi bi-check2"></i> ' + (draft ? 'Complete slip' : editing ? 'Save changes' : 'Save slip') + '</button></div></form>');
      this.fillSubcategories(s.subcategoryId);
    },

    fillSubcategories: function (selected) {
      var catId = $('#f_categoryId').val();
      var $sub = $('#f_subcategoryId');
      var subs = catId ? DB.where('subcategories', function (x) { return x.categoryId === catId && (x.status === 'Active' || x.id === selected); }) : [];
      subs.sort(function (a, b) { return a.name.localeCompare(b.name); });
      if (!catId) {
        $sub.html('<option value="">Select category first</option>').prop('disabled', true);
      } else if (!subs.length) {
        $sub.html('<option value="">Not applicable for this category</option>').prop('disabled', true);
      } else {
        $sub.html('<option value="">Select subcategory…</option>' + subs.map(function (x) {
          return '<option value="' + x.id + '"' + (x.id === selected ? ' selected' : '') + '>' + PP.esc(x.name) + '</option>';
        }).join('')).prop('disabled', false);
      }
      $sub.closest('.pp-field').find('.form-label').html('Subcategory' + (subs.length ? ' <span class="text-danger" aria-hidden="true">*</span>' : ''));
      $sub.removeClass('is-invalid').next('.invalid-feedback').remove();
    },

    scenario: function () { return PP.slipScenario($('#f_companyId').val(), $('#f_categoryId').val()); },

    values: function () {
      var gross = num($('#f_gross').val()), tare = num($('#f_tare').val());
      var net = gross !== null && tare !== null ? gross - tare : null;
      return {
        gross: gross, tare: tare, net: net, charge: num($('#f_charge').val()) || 0,
        deduction: num($('#f_deduction').val()) || 0, rate: num($('#f_rate').val()) || 0,
        unionCharge: num($('#f_unionCharge').val()) || 0, teaCharge: num($('#f_teaCharge').val()) || 0,
        gstRate: Number($('#f_gstRate').val()) || 0
      };
    },

    /** Default purchase GST: category rate when the supplier has a GSTIN, otherwise 0. */
    defaultGst: function () {
      if (this.gstTouched) return;
      var tax = PP.itemTax($('#f_categoryId').val(), $('#f_subcategoryId').prop('disabled') ? null : $('#f_subcategoryId').val());
      var party = DB.get('parties', $('#f_partyId').val()) || {};
      var rate = party.gstin && PP.Gst.registered() ? tax.gstRate : 0;
      $('#f_gstRate').val(String(rate));
      $('#gstHint').text((tax.hsn ? 'HSN ' + tax.hsn + ' · ' : '') + (!party.id ? 'Default ' + tax.gstRate + '% from ' + tax.gstFrom : party.gstin ? 'Supplier GSTIN ' + party.gstin + (PP.Gst.isInterState(party.id) ? ' · IGST' : ' · CGST + SGST') : 'Supplier has no GSTIN — usually no GST'));
    },

    recalc: function () {
      var sc = this.scenario();
      var v = this.values();
      // net weight
      var $nw = $('#netWeight');
      if (v.net === null) $nw.text('—'); else $nw.text(PP.fmt.kg(v.net));
      $nw.closest('.pp-calc').toggleClass('is-negative', v.net !== null && v.net <= 0);
      // conditional purchase section
      var $card = $('#purchaseCard');
      if (sc) {
        var def = PP.PURCHASE_SCENARIOS[sc];
        $card.removeClass('d-none');
        $('#purchaseTitle').text('Purchase calculation · ' + def.label);
        $card.find('.js-wood').toggleClass('d-none', sc !== 'WOOD');
        var nr = PP.calcNetRate(sc, { net: v.net || 0, deduction: v.deduction, rate: v.rate, unionCharge: v.unionCharge, teaCharge: v.teaCharge });
        $('#netRate').text(PP.fmt.money(nr));
        $('#netRateBox').toggleClass('is-negative', nr < 0);
        var f;
        if (sc === 'WOOD') {
          f = '(' + PP.fmt.num(v.net || 0) + ' − ' + PP.fmt.num(v.deduction) + ') kg × ' + PP.fmt.money(v.rate) + ' − ' + PP.fmt.money(v.unionCharge);
        } else {
          f = PP.fmt.num(v.net || 0) + ' kg × ' + PP.fmt.money(v.rate);
        }
        $('#netRateFormula').html('<div class="fw-semibold">' + def.formula + '</div><div class="pp-num">' + f + '</div>');
        this.netRate = nr;
        var taxable = PP.Gst.slipTaxable(sc, { net: v.net || 0, deduction: v.deduction, rate: v.rate });
        this.taxable = taxable;
        this.gstAmount = PP.round2(taxable * v.gstRate / 100);
        $('#gstLine').html('<span>GST ' + v.gstRate + '% on goods value ' + PP.fmt.money(taxable) + ' = <b class="pp-num">' + PP.fmt.money(this.gstAmount) + '</b></span>' +
          '<span>Total payable to party <b class="pp-num fs-6">' + PP.fmt.money(nr + this.gstAmount) + '</b></span>');
      } else {
        $card.addClass('d-none');
        this.netRate = 0; this.taxable = 0; this.gstAmount = 0;
      }
      var wbr = PP.Gst.wbRate();
      var cs = PP.Gst.splitInclusive(v.charge, wbr);
      $('#chargeGstHint').html(wbr ? '<i class="bi bi-receipt me-1"></i>Charge includes GST ' + wbr + '%: taxable ' + PP.fmt.money(cs.taxable) + ' + GST ' + PP.fmt.money(cs.gst) : 'No GST on weighbridge charges (company GSTIN not set).');
      this.preview(sc, v);
    },

    preview: function (sc, v) {
      var party = DB.get('parties', $('#f_partyId').val());
      var co = DB.get('companies', $('#f_companyId').val());
      var mode = $('[name=chargeMode]:checked').val();
      var rows = [];
      rows.push('<div class="d-flex justify-content-between gap-2 py-2 border-bottom"><div><div class="fw-semibold small">Income From Weighbridge</div><div class="small text-muted">' +
        (mode === 'Party' ? 'Charged to ' + (party ? PP.esc(party.name) : 'the party') + '’s account' : 'Cash received at the weighbridge') + '</div></div><div class="pp-num fw-semibold">' + PP.fmt.money(v.charge) + '</div></div>');
      if (sc && v.teaCharge > 0 && sc === 'WOOD') rows.push('<div class="d-flex justify-content-between gap-2 py-2 border-bottom"><div><div class="fw-semibold small">Tea Expense</div><div class="small text-muted">Paid in cash · our expense</div></div><div class="pp-num fw-semibold pp-amount-dr">' + PP.fmt.money(v.teaCharge) + '</div></div>');
      if (sc) {
        rows.push('<div class="d-flex justify-content-between gap-2 py-2 border-bottom"><div><div class="fw-semibold small">Payable to party · Purchase – ' + PP.PURCHASE_SCENARIOS[sc].label + '</div><div class="small text-muted">' +
          (party ? PP.esc(party.name) : 'Select a party') + (this.gstAmount ? ' · incl. GST ' + PP.fmt.money(this.gstAmount) : '') + '</div></div><div class="pp-num fw-semibold pp-amount-cr">' + PP.fmt.money(this.netRate + (this.gstAmount || 0)) + '</div></div>');
        var stockQty = Math.max(0, sc === 'WOOD' ? (v.net || 0) - v.deduction : (v.net || 0));
        rows.push('<div class="d-flex justify-content-between gap-2 py-2 border-bottom"><div><div class="fw-semibold small">Stock in · ' +
          PP.esc(PP.Stock.label($('#f_categoryId').val(), $('#f_subcategoryId').val() || null)) + '</div><div class="small text-muted">' +
          (sc === 'WOOD' ? 'Accepted weight (net − deduction)' : 'Net weight') + '</div></div><div class="pp-num fw-semibold">+' + PP.fmt.kg(stockQty) + '</div></div>');
      }
      var kind = !co ? '<span class="text-muted">Select a company to see how this slip is treated.</span>'
        : sc ? '<span class="badge text-bg-primary pp-badge">Purchase</span> Own company + ' + PP.esc(PP.PURCHASE_SCENARIOS[sc].label) + ' — net rate becomes a payable.'
          : co.id === PP.Company.id() ? '<span class="badge text-bg-light pp-badge">Weighment</span> Own company, but this category has no purchase calculation.'
          : co.isOwn ? '<span class="badge text-bg-light pp-badge">Weighment only</span> Sister company — record its purchase in its own books (switch company at the top).'
            : '<span class="badge text-bg-light pp-badge">Weighment only</span> External company — no purchase entry.';
      $('#postPreview').html('<p class="small mb-2">' + kind + '</p>' + rows.join('') +
        '<dl class="pp-dl small mt-3 mb-0"><dt>Net weight</dt><dd class="text-end pp-num">' + (v.net === null ? '—' : PP.fmt.kg(v.net)) + '</dd>' +
        '<dt>Images added</dt><dd class="text-end">' + Object.keys(this.images).filter(function (k) { return this.images[k]; }, this).length + ' of 4</dd></dl>');
    },

    loadImages: function () {
      var self = this;
      PP.Images.SLOTS.forEach(function (sl) {
        $('#slot_' + sl.key + ' .pp-image-preview').html('<div class="spinner-border spinner-border-sm text-secondary" role="status"><span class="visually-hidden">Loading</span></div>');
        PP.Images.url(self.slip, sl.key).then(function (url) {
          if (url) self.images[sl.key] = { url: url, existing: true };
          self.showImage(sl.key);
          self.recalc();
        });
      });
    },

    showImage: function (slot) {
      var img = this.images[slot];
      var $s = $('#slot_' + slot);
      var label = PP.Images.SLOTS.filter(function (x) { return x.key === slot; })[0].label;
      $s.toggleClass('has-image', !!img);
      $s.find('.pp-image-preview').html(img ? '<img src="' + img.url + '" alt="' + label + ' preview">' : '<i class="bi bi-image"></i>');
      $s.find('.js-upload-label').text(img ? 'Replace' : 'Upload');
      $s.find('.js-img-remove').toggleClass('d-none', !img);
    },

    bind: function () {
      var self = this;
      var $form = $('#slipForm');
      var thenAction = 'view';

      $form.on('change', '#f_categoryId', function () { self.fillSubcategories(); self.defaultGst(); self.recalc(); });
      $form.on('change', '#f_subcategoryId', function () { self.defaultGst(); self.recalc(); });
      $form.on('change', '#f_companyId, #f_partyId, [name=chargeMode]', function () { self.defaultGst(); self.recalc(); });
      $form.on('change', '#f_gstRate', function () { self.gstTouched = true; self.recalc(); });
      $form.on('input change', '#f_gross, #f_tare, #f_charge, #f_deduction, #f_rate, #f_unionCharge, #f_teaCharge', function () {
        self.recalc();
        var v = $form.validate();
        if (this.id === 'f_gross' && $('#f_tare').val()) v.element('#f_tare');
        if ((this.id === 'f_gross' || this.id === 'f_tare') && $('#f_deduction').is(':visible') && $('#f_deduction').val()) v.element('#f_deduction');
        if ($('#f_rate').is(':visible') && $('#f_rate').val() && this.id !== 'f_rate') v.element('#f_rate');
      });

      $form.on('click', '.js-read', function () {
        var $b = $(this), target = $b.data('target');
        PP.busy($b, true, 'Reading');
        PP.Weighbridge.read(target).then(function (w) {
          PP.busy($b, false);
          $('#f_' + target).val(w).trigger('input');
          $form.validate().element('#f_' + target);
          PP.toast((target === 'gross' ? 'Gross' : 'Tare') + ' weight read: ' + PP.fmt.kg(w) + ' (simulated).', 'info');
        });
      });

      $form.on('change', '.pp-image-input', function () {
        var input = this, slot = $(this).data('slot'), file = this.files && this.files[0];
        if (!file) return;
        var $slot = $('#slot_' + slot);
        if (!/^image\//.test(file.type)) { PP.toast('Please choose an image file (JPG or PNG).', 'danger'); input.value = ''; return; }
        if (file.size > 10 * 1024 * 1024) { PP.toast('That image is larger than 10 MB.', 'danger'); input.value = ''; return; }
        $slot.find('.pp-image-preview').html('<div class="spinner-border spinner-border-sm text-secondary" role="status"><span class="visually-hidden">Processing</span></div>');
        PP.Images.compress(file).then(function (blob) {
          var old = self.images[slot];
          if (old && old.url && !old.existing) URL.revokeObjectURL(old.url);
          self.images[slot] = { blob: blob, url: URL.createObjectURL(blob), changed: true };
          self.showImage(slot);
          input.value = '';
          $form.validate().element(input);
          self.recalc();
        }).catch(function (err) {
          PP.toast(err.message, 'danger');
          self.showImage(slot);
          input.value = '';
        });
      });
      $form.on('click', '.js-img-remove', function () {
        var slot = $(this).data('slot');
        self.images[slot] = null;
        self.showImage(slot);
        self.recalc();
      });

      $form.on('click', 'button[type=submit]', function () { thenAction = $(this).data('then'); });

      /* quick add: new party / vehicle without leaving the slip */
      $form.on('click', '.js-quick', function () {
        var k = $(this).data('kind');
        $('#qa_' + k).removeClass('d-none').find('.js-qa-err').text('');
        $('#qa_' + k).find('input').first().trigger('focus');
      });
      $form.on('click', '.js-qa-cancel', function () { $('#qa_' + $(this).data('kind')).addClass('d-none'); });
      $form.on('keydown', '.pp-quick-add input', function (e) { if (e.key === 'Enter') { e.preventDefault(); $(this).closest('.pp-quick-add').find('.js-qa-save').trigger('click'); } });
      $form.on('click', '.js-qa-save', function () {
        var k = $(this).data('kind'), $box = $('#qa_' + k), err = function (m) { $box.find('.js-qa-err').text(m); };
        if (!PP.Auth.check('slips.create', 'add parties or vehicles here')) return;
        var rec, coll = k === 'party' ? 'parties' : 'vehicles';
        if (k === 'party') {
          var name = $('#qp_name').val().trim(), phone = $('#qp_phone').val().replace(/[\s-]/g, ''), gstin = $('#qp_gstin').val().trim().toUpperCase(), address = $('#qp_address').val().trim();
          if (name.length < 3) return err('Enter the party name (at least 3 letters).');
          if (DB.all('parties').some(function (p) { return p.name.toLowerCase() === name.toLowerCase(); })) return err('A party with this name already exists — pick it from the list.');
          if (!/^(\+91|91|0)?[6-9]\d{9}$/.test(phone) && !/^0\d{2,4}\d{6,8}$/.test(phone)) return err('Enter a valid phone number.');
          if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) return err('Enter a valid 15-character GSTIN, or leave it blank.');
          if (gstin && DB.all('parties').some(function (p) { return p.gstin === gstin; })) return err('Another party already has this GSTIN.');
          if (!address) return err('Enter the address (place is enough).');
          rec = { name: name, phone: phone, type: $('#qp_type').val(), gstin: gstin, address: address, status: 'Active', openingBalance: 0, openingType: 'Payable',
            openingDate: '20' + PP.financialYear().slice(0, 2) + '-04-01', supplierCategoryId: null, customerCategoryId: null };
        } else {
          var no = $('#qv_number').val().trim().toUpperCase(), norm = PP.normaliseVehicle(no);
          if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$/.test(norm) && !/^\d{2}BH\d{4}[A-Z]{1,2}$/.test(norm)) return err('Enter a valid vehicle number, e.g. KL-40-K-1234.');
          if (DB.all('vehicles').some(function (v) { return PP.normaliseVehicle(v.number) === norm; })) return err('This vehicle is already registered — pick it from the list.');
          rec = { number: no, type: $('#qv_type').val(), wheels: $('#qv_wheels').val(), status: 'Active' };
        }
        var saved = DB.insert(coll, rec);
        var $sel = $('#f_' + k + 'Id'), label = k === 'party' ? saved.name + ' (' + saved.type + ')' : saved.number + ' · ' + saved.type;
        $sel.append($('<option>').val(saved.id).text(label)).val(saved.id).trigger('change');
        $form.validate().element($sel[0]);
        $box.addClass('d-none').find('input').val('');
        PP.toast((k === 'party' ? 'Party ' + saved.name : 'Vehicle ' + saved.number) + ' added and selected.', 'success');
      });

      function imageRule(slot) {
        return { custom: { fn: function () { return thenAction === 'draft' || self.images[slot] ? true : 'Upload the ' + PP.Images.SLOTS.filter(function (x) { return x.key === slot; })[0].label.toLowerCase() + '.'; } } };
      }
      var rules = {
        companyId: { required: true }, categoryId: { required: true }, partyId: { required: true }, vehicleId: { required: true }, unionId: { required: true },
        subcategoryId: { required: function () { return !$('#f_subcategoryId').prop('disabled'); } },
        gross: { required: true, number: true, positive: true, max: 200000 },
        tare: { required: true, number: true, nonNegative: true, custom: { fn: function (v) {
          var g = num($('#f_gross').val());
          return g === null || Number(v) < g ? true : 'Tare weight cannot exceed or equal the gross weight (' + PP.fmt.kg(g) + ').';
        } } },
        charge: { required: true, number: true, nonNegative: true },
        deduction: { required: true, number: true, nonNegative: true, custom: { fn: function (v) {
          var n = self.values().net;
          return n === null || Number(v) <= n ? true : 'Deduction cannot exceed the net weight (' + PP.fmt.kg(n) + ').';
        } } },
        rate: { required: true, number: true, positive: true, custom: { fn: function () {
          return self.netRate >= 0 ? true : 'Net rate is negative — the union charge is more than the load value.';
        } } },
        unionCharge: { required: true, number: true, nonNegative: true },
        teaCharge: { required: true, number: true, nonNegative: true }
      };
      PP.Images.SLOTS.forEach(function (sl) { rules['img_' + sl.key] = imageRule(sl.key); });

      $form.validate({
        rules: rules,
        messages: { gross: { positive: 'Gross weight must be greater than zero.' }, rate: { positive: 'Enter a rate greater than zero.' } },
        submitHandler: function () { self.save(thenAction); return false; }
      });
    },

    save: function (thenAction) {
      var self = this, editing = !!this.slip, wasDraft = editing && this.slip.status === 'Draft', asDraft = thenAction === 'draft';
      if (!PP.Auth.check(editing && !wasDraft ? 'slips.edit' : 'slips.create', editing && !wasDraft ? 'edit weighing slips' : 'create weighing slips')) return;
      var $btn = $('#slipForm button[type=submit][data-then="' + thenAction + '"]');
      PP.busy($btn, true);
      $('#slipForm button[type=submit]').prop('disabled', true);

      var v = this.values(), sc = this.scenario();
      var user = PP.Auth.user();
      var id = editing ? this.slip.id : PP.uid('slp');
      var rec = {
        companyId: $('#f_companyId').val(), categoryId: $('#f_categoryId').val(),
        subcategoryId: $('#f_subcategoryId').prop('disabled') ? null : ($('#f_subcategoryId').val() || null),
        partyId: $('#f_partyId').val(), vehicleId: $('#f_vehicleId').val(), unionId: $('#f_unionId').val(),
        gross: v.gross, tare: v.tare, net: v.net, charge: PP.round2(v.charge), chargeMode: $('[name=chargeMode]:checked').val(),
        scenario: sc,
        deduction: sc === 'WOOD' ? v.deduction : 0, rate: sc ? v.rate : 0,
        unionCharge: sc === 'WOOD' ? PP.round2(v.unionCharge) : 0, teaCharge: sc === 'WOOD' ? PP.round2(v.teaCharge) : 0,
        remarks: $('#f_remarks').val().trim(),
        images: PP.Images.SLOTS.reduce(function (o, sl) { o[sl.key] = !!self.images[sl.key]; return o; }, {})
      };
      if (editing) rec.status = asDraft ? 'Draft' : 'Active';
      rec.netRate = PP.calcNetRate(sc, rec);
      rec.gstRate = sc ? v.gstRate : 0;
      rec.hsn = PP.itemTax(rec.categoryId, rec.subcategoryId).hsn;
      rec.taxable = sc ? PP.Gst.slipTaxable(sc, rec) : 0;
      rec.gstAmount = sc ? PP.round2(rec.taxable * rec.gstRate / 100) : 0;
      rec.totalPayable = PP.round2(rec.netRate + rec.gstAmount);
      rec.chargeGstRate = PP.Gst.wbRate();
      rec.chargeGst = PP.Gst.splitInclusive(rec.charge, rec.chargeGstRate).gst;

      var writes = PP.Images.SLOTS.filter(function (sl) { return self.images[sl.key] && self.images[sl.key].changed; })
        .map(function (sl) { return PP.Images.put(id + ':' + sl.key, self.images[sl.key].blob); });

      Promise.all(writes).then(function () {
        var saved;
        if (editing) {
          saved = DB.update('slips', id, $.extend(rec, { updatedBy: user.name }));
        } else {
          var now = new Date().toISOString();
          saved = DB.insert('slips', $.extend(rec, {
            id: id, slipNo: PP.nextNumber('WB', PP.today(), 'slips', 'slipNo'), createdAt: now, date: PP.today(),
            createdBy: user.id, createdByName: user.name, status: asDraft ? 'Draft' : 'Active'
          }));
        }
        PP.Ledger.postSlip(saved);
        var msg = asDraft ? 'Slip ' + saved.slipNo + ' saved as draft. Complete it when the remaining photos are ready.'
          : 'Slip ' + saved.slipNo + (wasDraft ? ' completed' : editing ? ' updated' : ' saved') + '.' + (saved.scenario ? ' Payable of ' + PP.fmt.money(saved.netRate) + ' recorded.' : '');
        PP.go('weighbridge/slip-details.html?id=' + saved.id + (thenAction === 'print' ? '&print=1' : ''), msg);
      }).catch(function (err) {
        PP.busy($btn, false);
        $('#slipForm button[type=submit]').prop('disabled', false);
        PP.toast('Could not save the images: ' + (err && err.message ? err.message : 'storage error') + '. Nothing was saved.', 'danger');
      });
    }
  };

  /* ===================================================================
     REGISTER
     =================================================================== */
  PP.pages.slipRegister = {
    init: function () {
      var $p = $('#pp-page');
      $p.html(PP.pageHeader({
        title: 'Weighing Slip Register', crumbs: [{ label: 'Weighbridge' }, { label: 'Weighing Slip Register' }],
        actions: '<button class="btn btn-light" id="csvBtn" type="button"><i class="bi bi-download"></i> CSV</button>' +
          (PP.Auth.can('slips.create') ? '<a class="btn btn-primary" href="slip-form.html"><i class="bi bi-plus-lg"></i> Create slip</a>' : '')
      }));
      function sel(id, label, opts) {
        return '<div><label class="form-label" for="' + id + '">' + label + '</label><select class="form-select" id="' + id + '"><option value="">All</option>' +
          opts.map(function (o) { return '<option value="' + o.value + '">' + PP.esc(o.label) + '</option>'; }).join('') + '</select></div>';
      }
      function all(coll, key) { return DB.all(coll).sort(function (a, b) { return String(a[key || 'name']).localeCompare(String(b[key || 'name'])); }).map(function (r) { return { value: r.id, label: r[key || 'name'] }; }); }
      $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
        '<div class="pp-grow"><label class="form-label" for="q">Slip number</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="e.g. WB/26-27/0012"></div></div>' +
        '<div><label class="form-label" for="from">From</label><input class="form-control" type="date" id="from"></div>' +
        '<div><label class="form-label" for="to">To</label><input class="form-control" type="date" id="to"></div>' +
        sel('company', 'Company', all('companies')) + sel('party', 'Party', all('parties')) + sel('category', 'Category', all('categories')) + sel('vehicle', 'Vehicle', all('vehicles', 'number')) +
        sel('status', 'Status', [{ value: 'Active', label: 'Completed' }, { value: 'Draft', label: 'Draft' }, { value: 'Void', label: 'Deleted (void)' }]) +
        '<div><button class="btn btn-light w-100" id="clearF" type="button"><i class="bi bi-x-circle"></i> Clear</button></div>' +
        '</div></div><div class="px-3 pt-3" id="totals"></div><div id="tbl"></div></div>');
      if (PP.qs('from')) $('#from').val(PP.qs('from'));
      if (PP.qs('to')) $('#to').val(PP.qs('to'));
      if (PP.qs('party')) $('#party').val(PP.qs('party'));

      var canEdit = PP.Auth.can('slips.edit');
      var table = new PP.Table($('#tbl'), {
        pageSize: 10, rowClass: function (s) { return s.status === 'Void' ? 'row-void' : ''; },
        empty: { icon: 'journal-text', title: 'No weighing slips found', text: 'Change the filters or create a new slip.' },
        columns: [
          { label: 'Slip No.', primary: true, render: function (s) { return '<a class="fw-semibold pp-num text-nowrap" href="slip-details.html?id=' + s.id + '">' + PP.esc(s.slipNo) + '</a>' + (s.status === 'Void' || s.status === 'Draft' ? ' ' + PP.statusBadge(s.status) : ''); } },
          { label: 'Date & Time', render: function (s) { return '<span class="text-nowrap">' + PP.fmt.dateTime(s.createdAt) + '</span>'; } },
          { label: 'Company', render: function (s) { return PP.esc(nameOf('companies', s.companyId)); } },
          { label: 'Party', render: function (s) { return PP.esc(nameOf('parties', s.partyId)); } },
          { label: 'Category', render: function (s) { return PP.esc(nameOf('categories', s.categoryId)); } },
          { label: 'Subcategory', render: function (s) { return PP.esc(nameOf('subcategories', s.subcategoryId)) || '<span class="text-muted">—</span>'; } },
          { label: 'Vehicle', render: function (s) { return '<span class="pp-num text-nowrap">' + PP.esc(nameOf('vehicles', s.vehicleId, 'number')) + '</span>'; } },
          { label: 'Gross', cls: 'text-end pp-num text-nowrap', render: function (s) { return PP.fmt.num(s.gross); } },
          { label: 'Tare', cls: 'text-end pp-num text-nowrap', render: function (s) { return PP.fmt.num(s.tare); } },
          { label: 'Net (kg)', cls: 'text-end pp-num text-nowrap fw-semibold', render: function (s) { return PP.fmt.num(s.net); } },
          { label: 'WB Charge', cls: 'text-end pp-num text-nowrap', render: function (s) { return PP.fmt.money(s.charge); } },
          { label: 'Net Rate', cls: 'text-end pp-num text-nowrap', render: function (s) { return s.scenario ? PP.fmt.money(s.netRate) : '<span class="text-muted">—</span>'; } },
          { label: 'Created By', render: function (s) { return PP.esc(s.createdByName); } },
          { label: '', actions: true, render: function (s) {
            return '<a class="btn btn-sm btn-light btn-icon" href="slip-details.html?id=' + s.id + '" title="View" aria-label="View ' + s.slipNo + '"><i class="bi bi-eye"></i></a> ' +
              (canEdit && s.status !== 'Void' ? '<a class="btn btn-sm btn-light btn-icon" href="slip-form.html?id=' + s.id + '" title="Edit" aria-label="Edit ' + s.slipNo + '"><i class="bi bi-pencil"></i></a> ' : '') +
              '<a class="btn btn-sm btn-light btn-icon" href="slip-details.html?id=' + s.id + '&print=1" title="Print" aria-label="Print ' + s.slipNo + '"><i class="bi bi-printer"></i></a>';
          } }
        ]
      });
      $('#tbl').addClass('small');
      var current = [];
      function apply() {
        var q = $('#q').val().trim().toLowerCase(), from = $('#from').val(), to = $('#to').val();
        var f = { companyId: $('#company').val(), partyId: $('#party').val(), categoryId: $('#category').val(), vehicleId: $('#vehicle').val(), status: $('#status').val() };
        current = DB.all('slips').filter(function (s) {
          if (q && s.slipNo.toLowerCase().indexOf(q) === -1) return false;
          if (from && s.date < from) return false;
          if (to && s.date > to) return false;
          for (var k in f) if (f[k] && s[k] !== f[k]) return false;
          return true;
        }).sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); });
        var act = current.filter(function (s) { return s.status !== 'Void'; });
        var net = act.reduce(function (a, s) { return a + s.net; }, 0);
        var ch = act.reduce(function (a, s) { return a + Number(s.charge); }, 0);
        var nr = act.reduce(function (a, s) { return a + (s.scenario ? s.netRate : 0); }, 0);
        $('#totals').html('<div class="pp-kv-strip"><div><div class="k">Slips</div><div class="v">' + act.length + (current.length !== act.length ? ' <span class="small text-muted fw-normal">+ ' + (current.length - act.length) + ' void</span>' : '') + '</div></div>' +
          '<div><div class="k">Total net weight</div><div class="v">' + PP.fmt.kg(net) + '</div></div>' +
          '<div><div class="k">Weighbridge charges</div><div class="v">' + PP.fmt.money(ch) + '</div></div>' +
          '<div><div class="k">Purchase value (net rate)</div><div class="v">' + PP.fmt.money(nr) + '</div></div></div>');
        table.setRows(current);
      }
      $p.on('input change', '.pp-toolbar input, .pp-toolbar select', apply);
      $('#clearF').on('click', function () { $('.pp-toolbar input, .pp-toolbar select').val(''); apply(); });
      $('#csvBtn').on('click', function () {
        if (!current.length) { PP.toast('Nothing to export for these filters.', 'warning'); return; }
        PP.downloadCsv('weighing-slips-' + PP.today() + '.csv',
          ['Slip No', 'Date', 'Time', 'Company', 'Party', 'Category', 'Subcategory', 'Vehicle', 'Union', 'Gross kg', 'Tare kg', 'Net kg', 'WB Charge', 'Deduction kg', 'Rate', 'Union Charge', 'Tea Charge', 'Net Rate', 'Created By', 'Status'],
          current.map(function (s) {
            return [s.slipNo, s.date, new Date(s.createdAt).toLocaleTimeString('en-IN'), nameOf('companies', s.companyId), nameOf('parties', s.partyId), nameOf('categories', s.categoryId),
              nameOf('subcategories', s.subcategoryId), nameOf('vehicles', s.vehicleId, 'number'), nameOf('unions', s.unionId), s.gross, s.tare, s.net, s.charge,
              s.deduction, s.rate, s.unionCharge, s.teaCharge, s.netRate, s.createdByName, s.status];
          }));
      });
      apply();
    }
  };

  /* ===================================================================
     DETAILS + PRINT
     =================================================================== */
  PP.pages.slipDetails = {
    init: function () {
      var s = DB.get('slips', PP.qs('id'));
      var $p = $('#pp-page');
      if (!s) { $p.html('<div class="card pp-card">' + PP.emptyHtml({ icon: 'question-circle', title: 'Slip not found', action: '<a class="btn btn-primary" href="slips.html">Open register</a>' }) + '</div>'); return; }
      this.slip = s;
      var isVoid = s.status === 'Void', isDraft = s.status === 'Draft';
      var actions = (isDraft && (PP.Auth.can('slips.create') || PP.Auth.can('slips.edit')) ? '<a class="btn btn-primary" href="slip-form.html?id=' + s.id + '"><i class="bi bi-check2-square"></i> Complete slip</a>' : '') +
        '<button class="btn ' + (isDraft ? 'btn-light' : 'btn-primary') + '" id="printBtn" type="button"><i class="bi bi-printer"></i> Print</button>' +
        (!isVoid && !isDraft && PP.Auth.can('slips.edit') ? '<a class="btn btn-light" href="slip-form.html?id=' + s.id + '"><i class="bi bi-pencil"></i> Edit</a>' : '') +
        (!isVoid && PP.Auth.can('slips.delete') ? '<button class="btn btn-outline-danger" id="delBtn" type="button"><i class="bi bi-trash"></i> Delete</button>' : '');
      $p.html(PP.pageHeader({
        title: s.slipNo, subtitle: PP.fmt.dateTime(s.createdAt) + (isVoid || isDraft ? ' · ' + PP.statusBadge(s.status) : ''),
        crumbs: [{ label: 'Weighbridge' }, { label: 'Weighing Slip Register', href: 'weighbridge/slips.html' }, { label: s.slipNo }],
        actions: actions
      }));
      var side = '<div id="delPanel"></div>' + this.accountingCard() + this.stockCard() + this.auditCard();
      if (isDraft) {
        var missing = PP.Images.SLOTS.filter(function (sl) { return !(s.images || {})[sl.key]; }).map(function (sl) { return sl.label.toLowerCase(); });
        $p.append('<div class="alert alert-warning d-flex gap-2 align-items-start no-print"><i class="bi bi-hourglass-split fs-5"></i><div><b>Draft slip.</b> ' +
          (missing.length ? 'Still needed: ' + PP.esc(missing.join(', ')) + '. ' : '') + 'Accounts and stock are recorded when the slip is completed.</div></div>');
      }
      $p.append('<div class="row g-3"><div class="col-xl-8"><div class="pp-paper">' + this.slipDoc() + '</div></div><div class="col-xl-4 no-print">' + side + '</div></div>');
      var self = this;
      var loaded = this.loadImages();
      $('#printBtn').on('click', function () {
        PP.busy($('#printBtn'), true, 'Preparing');
        loaded.then(function () { PP.busy($('#printBtn'), false); window.print(); });
      });
      $('#delBtn').on('click', function () { self.showDelete(); });
      if (PP.qs('print') === '1') {
        loaded.then(function () { setTimeout(function () { window.print(); }, 250); });
        history.replaceState(null, '', location.pathname + '?id=' + s.id);
      }
    },

    slipDoc: function () {
      var s = this.slip;
      var co = DB.get('companies', s.companyId) || {};
      var own = ownCompany() || {};
      var veh = DB.get('vehicles', s.vehicleId) || {};
      var cat = DB.get('categories', s.categoryId) || {};
      var sub = DB.get('subcategories', s.subcategoryId);
      function row(k, v, em) { return '<tr' + (em ? ' class="em"' : '') + '><th>' + k + '</th><td>' + v + '</td></tr>'; }
      var left = row('Company', PP.esc(co.name) + (coTag(co) ? ' <small>(' + coTag(co) + ')</small>' : '')) + row('Party', PP.esc(nameOf('parties', s.partyId))) +
        row('Vehicle Number', PP.esc(veh.number) + ' <small>' + PP.esc(veh.type || '') + '</small>') + row('Category', PP.esc(cat.name) + (s.hsn ? ' <small>HSN ' + PP.esc(s.hsn) + '</small>' : '')) +
        row('Subcategory', sub ? PP.esc(sub.name) : '—') + row('Trade Union', PP.esc(nameOf('unions', s.unionId))) + row('Operator', PP.esc(s.createdByName));
      var right = row('Gross Weight', PP.fmt.kg(s.gross)) + row('Tare Weight', PP.fmt.kg(s.tare)) + row('Net Weight', PP.fmt.kg(s.net), true) +
        row('Weighbridge Charge', PP.fmt.money(s.charge) + ' <small>(' + (s.chargeMode === 'Party' ? 'on account' : 'cash') + (s.chargeGst ? ' · incl. GST ' + s.chargeGstRate + '% ' + PP.fmt.money(s.chargeGst) : '') + ')</small>');
      var calc = '';
      if (s.scenario) {
        if (s.scenario === 'WOOD') {
          var payW = s.net - s.deduction;
          calc = row('Deduction', PP.fmt.kg(s.deduction)) + row('Payable Weight', PP.fmt.kg(payW)) + row('Rate', PP.fmt.money(s.rate) + ' / kg') +
            row('Amount', PP.fmt.money(payW * s.rate)) + row('Union Charge', '− ' + PP.fmt.money(s.unionCharge)) + row('Net Rate', PP.fmt.money(s.netRate), true);
          if (s.gstAmount) calc += row('GST ' + s.gstRate + '%', PP.fmt.money(s.gstAmount)) + row('Total Payable', PP.fmt.money(s.totalPayable), true);
          if (Number(s.teaCharge)) calc += row('Tea (paid in cash, our expense)', PP.fmt.money(s.teaCharge));
        } else {
          calc = row('Rate', PP.fmt.money(s.rate) + ' / kg') + row('Net Rate', PP.fmt.money(s.netRate), true);
          if (s.gstAmount) calc += row('GST ' + s.gstRate + '%', PP.fmt.money(s.gstAmount)) + row('Total Payable', PP.fmt.money(s.totalPayable), true);
        }
        calc = '<div class="slip-section-title">Purchase calculation · ' + PP.PURCHASE_SCENARIOS[s.scenario].label + '</div><table class="slip-table">' + calc + '</table>';
      }
      var imgs = PP.Images.SLOTS.map(function (sl) {
        return '<div class="slip-img"><div class="img-box" id="doc_img_' + sl.key + '"><div class="spinner-border spinner-border-sm text-secondary" role="status"><span class="visually-hidden">Loading</span></div></div><div class="cap">' + sl.label + '</div></div>';
      }).join('');
      var user = PP.Auth.user();
      return '<div class="slip-doc"><div class="slip-top">' +
        '<div class="slip-head"><div class="slip-brand"><span class="pp-logo"><i class="bi bi-layers-fill"></i></span><div><div class="slip-brand-name">' + PP.esc(own.name || 'PlywoodPro') + '</div>' +
        '<div class="slip-brand-sub">' + PP.esc(own.address || '') + (own.phone ? ' · Ph ' + PP.esc(own.phone) : '') + '</div><div class="slip-brand-sub fw-semibold">Weighing Slip · PlywoodPro</div></div></div>' +
        '<div class="slip-no"><div class="lbl">Slip No.</div><div class="val">' + PP.esc(s.slipNo) + '</div><div class="small">' + PP.fmt.dateTime(s.createdAt) + '</div>' + (s.status === 'Void' ? '<div class="slip-void mt-1">VOID</div>' : s.status === 'Draft' ? '<div class="slip-void mt-1">DRAFT</div>' : '') + '</div></div>' +
        '<div class="slip-grid"><div><div class="slip-section-title">Load details</div><table class="slip-table">' + left + '</table>' +
        (s.remarks ? '<div class="slip-section-title">Remarks</div><div class="small">' + PP.esc(s.remarks) + '</div>' : '') + '</div>' +
        '<div><div class="slip-section-title">Weight details</div><table class="slip-table">' + right + '</table>' + calc + '</div></div>' +
        '<div class="slip-signs"><div>Weighbridge Operator</div><div>Driver / Party</div><div>Authorised Signatory</div></div></div>' +
        '<div class="slip-bottom"><div class="slip-divider"></div><div class="slip-section-title mt-0">Image evidence</div><div class="slip-images">' + imgs + '</div>' +
        '<div class="slip-foot"><span>Printed ' + PP.fmt.dateTime(new Date().toISOString()) + ' by ' + PP.esc(user.name) + '</span><span>Computer-generated slip · ' + PP.esc(s.slipNo) + '</span></div></div></div>';
    },

    loadImages: function () {
      var s = this.slip;
      return Promise.all(PP.Images.SLOTS.map(function (sl) {
        return PP.Images.url(s, sl.key).then(function (url) {
          var $box = $('#doc_img_' + sl.key);
          if (!url) { $box.html('<span class="small text-muted">No image</span>'); return; }
          return new Promise(function (res) {
            var img = new Image();
            img.onload = img.onerror = function () { res(); };
            img.alt = sl.label;
            img.src = url;
            $box.empty().append(img);
          });
        });
      }));
    },

    accountingCard: function () {
      if (!PP.Auth.can('accounts.view')) return '';
      var rows = PP.Ledger.bySource('slip', this.slip.id);
      var party = DB.get('parties', this.slip.partyId) || {};
      return '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-link-45deg"></i></span><h2>Accounting entries</h2><span class="small text-muted ms-auto">Ref ' + PP.esc(this.slip.slipNo) + '</span></div>' +
        (rows.length ? '<ul class="list-group list-group-flush">' + rows.map(function (e) {
          return '<li class="list-group-item"><div class="d-flex justify-content-between gap-2"><span class="pp-type-badge text-bg-' + PP.ENTRY_TYPES[e.type].cls + '">' + PP.ENTRY_TYPES[e.type].label + '</span><span class="pp-num fw-semibold">' + PP.fmt.money(e.debit || e.credit) + '</span></div>' +
            '<div class="small mt-1">' + PP.esc(e.account) + '</div><div class="small text-muted">' + PP.esc(e.description) + '</div></li>';
        }).join('') + '</ul>' : '<div class="card-body small text-muted">' + (this.slip.status === 'Void' ? 'Entries were removed when this slip was deleted.' : 'No financial entries for this slip.') + '</div>') +
        '<div class="card-body border-top py-2"><a class="small" href="' + PP.url('accounts/party-statements.html?id=' + party.id) + '"><i class="bi bi-file-earmark-text me-1"></i>' + PP.esc(party.name) + ' statement · balance ' + PP.fmt.balance(PP.Ledger.partyBalance(party.id)) + '</a></div></div>';
    },

    stockCard: function () {
      var s = this.slip;
      if (!PP.Auth.can('stock.view') || !PP.Stock.isStockCategory(s.categoryId)) return '';
      var mv = PP.Stock.bySource('slip', s.id)[0];
      var key = PP.Stock.key(s.categoryId, s.subcategoryId);
      var body = mv
        ? '<div class="d-flex justify-content-between"><span class="small">' + PP.esc(PP.Stock.label(s.categoryId, s.subcategoryId)) + '</span><span class="pp-num fw-semibold pp-amount-cr">+' + PP.fmt.kg(mv.qtyIn) + '</span></div>' +
          '<div class="small text-muted">' + (s.scenario === 'WOOD' ? 'Accepted weight (net − deduction)' : 'Net weight') + ' · item stock now ' + PP.fmt.kg(PP.Stock.balance(key)) + '</div>'
        : '<div class="small text-muted">' + (s.status === 'Void' ? 'Stock entry was removed when this slip was deleted.' : 'No stock entry — only own-company slips add stock.') + '</div>';
      return '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-box-seam"></i></span><h2>Stock</h2>' +
        '<a class="ms-auto small" href="' + PP.url('inventory/stock-movement.html?item=' + encodeURIComponent(key)) + '">Movement</a></div><div class="card-body">' + body + '</div></div>';
    },

    auditCard: function () {
      var s = this.slip;
      return '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-clock-history"></i></span><h2>Record</h2></div><div class="card-body"><dl class="pp-dl small">' +
        '<dt>Created</dt><dd>' + PP.fmt.dateTime(s.createdAt) + '<br>' + PP.esc(s.createdByName) + '</dd>' +
        (s.updatedAt ? '<dt>Last edited</dt><dd>' + PP.fmt.dateTime(s.updatedAt) + (s.updatedBy ? '<br>' + PP.esc(s.updatedBy) : '') + '</dd>' : '') +
        (s.status === 'Void' ? '<dt>Deleted</dt><dd>' + PP.fmt.dateTime(s.voidedAt) + '<br>' + PP.esc(s.voidedBy || '') + '</dd>' : '') +
        '<dt>Photos</dt><dd>Stored in this browser (IndexedDB)</dd></dl></div></div>';
    },

    showDelete: function () {
      var s = this.slip;
      if (!PP.Auth.check('slips.delete', 'delete weighing slips')) return;
      var rows = PP.Ledger.bySource('slip', s.id);
      var party = DB.get('parties', s.partyId) || {};
      var bal = PP.Ledger.partyBalance(party.id);
      var after = bal;
      rows.forEach(function (e) { after -= (e.partyDebit - e.partyCredit); });
      $('#delPanel').html('<div class="card pp-card border-danger mb-3"><div class="card-body"><h2 class="h6 fw-bold text-danger"><i class="bi bi-exclamation-triangle me-1"></i>Delete ' + PP.esc(s.slipNo) + '?</h2>' +
        '<ul class="small ps-3 mb-2"><li>The slip is kept in the register marked <b>Void</b>, so slip numbers have no gaps.</li>' +
        '<li>' + (rows.length ? rows.length + ' accounting entr' + (rows.length === 1 ? 'y' : 'ies') + ' will be removed: ' + rows.map(function (e) { return PP.ENTRY_TYPES[e.type].label + ' ' + PP.fmt.money(e.debit || e.credit); }).join(', ') + '.' : 'There are no accounting entries to remove.') + '</li>' +
        (PP.Auth.can('accounts.view') ? '<li>' + PP.esc(party.name) + ' balance: ' + PP.fmt.balance(bal) + ' → <b>' + PP.fmt.balance(after) + '</b>. Payments already made are not changed.</li>' : '') +
        (function () {
          var mv = PP.Stock.bySource('slip', s.id)[0];
          if (!mv || !PP.Auth.can('stock.view')) return '';
          var bal = PP.Stock.balance(mv.key);
          return '<li>Stock of ' + PP.esc(PP.Stock.label(mv.categoryId, mv.subcategoryId)) + ' will go down by ' + PP.fmt.kg(mv.qtyIn) + ' (' + PP.fmt.kg(bal) + ' → <b class="' + (bal - mv.qtyIn < 0 ? 'text-danger' : '') + '">' + PP.fmt.kg(bal - mv.qtyIn) + '</b>).</li>';
        })() +
        '<li>This cannot be undone.</li></ul>' +
        '<div class="d-flex gap-2"><button class="btn btn-danger" id="confirmDel" type="button">Yes, delete slip</button><button class="btn btn-light" id="cancelDel" type="button">Cancel</button></div></div></div>');
      $('#delPanel')[0].scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('#cancelDel').on('click', function () { $('#delPanel').empty(); });
      $('#confirmDel').on('click', function () {
        if (!PP.Auth.check('slips.delete', 'delete weighing slips')) return;
        var saved = DB.update('slips', s.id, { status: 'Void', voidedAt: new Date().toISOString(), voidedBy: PP.Auth.user().name });
        PP.Ledger.postSlip(saved);
        PP.go('weighbridge/slip-details.html?id=' + s.id, 'Slip ' + s.slipNo + ' deleted and its accounting entries removed.', 'warning');
      });
    }
  };
})(window.PP, jQuery);
