/* ==========================================================================
   PlywoodPro – masters.js
   Config-driven master screens (list / add / edit / view) plus the
   custom Category, Role and Party detail screens.
   URL pattern on every master page:
     ?               → listing
     ?action=new     → add form
     ?action=edit&id → edit form
     ?id=…           → details
   ========================================================================== */
(function (PP, $) {
  'use strict';

  var DB = PP.DB;
  var STATUS = { name: 'status', label: 'Status', type: 'radio', options: ['Active', 'Inactive'], default: 'Active', required: true, col: 'col-md-6' };
  function currentId() { return PP.qs('id'); }

  function slipsUsing(field, id) { return DB.where('slips', function (s) { return s[field] === id; }).length; }

  /** Name + status masters (supplier/customer categories, departments). */
  function simpleMaster(o) {
    var usedIn = o.usedIn || 'parties';
    function used(id) { return DB.where(usedIn, function (r) { return r[o.field] === id; }).length; }
    return {
      title: o.title + (o.title.indexOf('Master') === -1 ? ' Master' : ''), singular: o.singular, coll: o.coll, page: o.page, icon: o.icon, perm: 'masters.manage', subtitle: o.subtitle,
      fields: [{ name: 'name', label: o.singular + ' Name', placeholder: o.example, required: true }, STATUS],
      rules: function () { return { name: { required: true, maxlength: 40, unique: { coll: o.coll, field: 'name', exceptId: currentId, message: 'This name already exists.' } } }; },
      search: function (r) { return [r.name]; },
      columns: function () {
        return [
          { label: 'Name', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a>' + (r.system ? ' <span class="badge text-bg-light pp-badge">Default</span>' : ''); } },
          { label: usedIn === 'labours' ? 'Labours' : 'Parties', cls: 'text-end', render: function (r) { return used(r.id); } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      toRecord: function (d) { return { name: d.name, status: d.status }; },
      inUse: used,
      viewRows: function (r) {
        var list = DB.where(usedIn, function (x) { return x[o.field] === r.id; }).map(function (x) {
          return '<a href="' + PP.url('masters/' + usedIn + '.html?id=' + x.id) + '">' + PP.esc(x.name) + '</a>';
        });
        return [['Name', PP.esc(r.name)], ['Status', PP.statusBadge(r.status)], [usedIn === 'labours' ? 'Labours' : 'Parties', list.join(', ') || '<span class="text-muted">None yet</span>']];
      }
    };
  }

  /* ---------------------------------------------------------------- config */
  var ENTITIES = {
    parties: {
      title: 'Party Master', singular: 'Party', coll: 'parties', icon: 'people', perm: 'masters.manage',
      subtitle: 'Customers and suppliers. A party can be both.',
      fields: function (rec) {
        return [
          { name: 'name', label: 'Party Name', placeholder: 'e.g. Joseph Mathew Timbers', required: true },
          { name: 'phone', label: 'Phone Number', type: 'tel', placeholder: '10-digit mobile, e.g. 9847012345', required: true },
          { name: 'type', label: 'Party Type', type: 'radio', options: ['Customer', 'Supplier', 'Both'], default: 'Supplier', required: true, col: 'col-md-6' },
          STATUS,
          { name: 'supplierCategoryId', label: 'Supplier Category', type: 'select', col: 'col-md-6 js-supplier', options: PP.options('supplierCategories', { include: rec && rec.supplierCategoryId }), placeholderOption: 'Select supplier category…' },
          { name: 'customerCategoryId', label: 'Customer Category', type: 'select', col: 'col-md-6 js-customer', options: PP.options('customerCategories', { include: rec && rec.customerCategoryId }), placeholderOption: 'Select customer category…' },
          { name: 'gstin', label: 'GSTIN (optional)', placeholder: 'e.g. 32ABCDE1234F1Z5', attrs: ' style="text-transform:uppercase" autocomplete="off" maxlength="15"', help: 'Leave blank for unregistered parties. GST on purchases defaults to 0 without a GSTIN.' },
          { name: 'openingBalance', label: 'Opening Balance', type: 'money', default: '0', required: true, col: 'col-md-4', help: 'In the books of <b>' + PP.esc(PP.Company.current().name) + '</b>. Each own company keeps its own opening balance.' },
          { name: 'openingType', label: 'Opening Balance Type', type: 'radio', options: ['Receivable', 'Payable'], default: 'Payable', required: true, col: 'col-md-4' },
          { name: 'openingDate', label: 'Opening Balance Date', type: 'date', required: true, col: 'col-md-4' },
          { name: 'address', label: 'Address', type: 'textarea', placeholder: 'Street, place, district – PIN', col: 'col-12', required: true }
        ];
      },
      formReady: function ($form) {
        function sync() {
          var t = $('[name=type]:checked').val();
          $('.js-supplier').toggleClass('d-none', t === 'Customer');
          $('.js-customer').toggleClass('d-none', t === 'Supplier');
          $('.js-supplier .form-label').html('Supplier Category <span class="text-danger" aria-hidden="true">*</span>');
          $('.js-customer .form-label').html('Customer Category <span class="text-danger" aria-hidden="true">*</span>');
        }
        $form.on('change', '[name=type]', sync);
        sync();
      },
      rules: function () {
        return {
          name: { required: true, minlength: 3, maxlength: 80, unique: { coll: 'parties', field: 'name', exceptId: currentId, message: 'A party with this name already exists.' } },
          phone: { required: true, phoneIN: true },
          supplierCategoryId: { required: true },
          customerCategoryId: { required: true },
          gstin: { gstin: true, unique: { coll: 'parties', field: 'gstin', exceptId: currentId, message: 'Another party already has this GSTIN.' } },
          openingBalance: { required: true, number: true, nonNegative: true }
        };
      },
      defaults: function () { return { openingDate: '20' + PP.financialYear().slice(0, 2) + '-04-01' }; },
      filters: [{ name: 'type', label: 'Party type', options: ['Customer', 'Supplier', 'Both'] },
        { name: 'supplierCategoryId', label: 'Supplier category', options: function () { return PP.options('supplierCategories'); } },
        { name: 'customerCategoryId', label: 'Customer category', options: function () { return PP.options('customerCategories'); } }],
      search: function (r) { return [r.name, r.phone, r.address, r.gstin]; },
      columns: function () {
        var cols = [
          { label: 'Party', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a><div class="small text-muted d-none d-md-block">' + PP.esc(r.address) + '</div>'; } },
          { label: 'Phone', render: function (r) { return '<span class="pp-num">' + PP.esc(r.phone) + '</span>'; } },
          { label: 'Type', render: function (r) { return PP.esc(r.type); } },
          { label: 'Category', render: function (r) { return PP.partyCategoryLabel(r) || '<span class="text-muted">—</span>'; } },
          { label: 'GSTIN', render: function (r) { return r.gstin ? '<span class="pp-num small">' + PP.esc(r.gstin) + '</span>' : '<span class="text-muted small">Unregistered</span>'; } }
        ];
        if (PP.Auth.can('accounts.view')) {
          cols.push({ label: 'Current Balance', cls: 'text-end', render: function (r) {
            var b = PP.Ledger.partyBalance(r.id);
            return '<span class="pp-num fw-semibold ' + (b > 0 ? 'pp-amount-dr' : b < 0 ? 'pp-amount-cr' : '') + '">' + PP.fmt.balance(b) + '</span>';
          } });
        }
        cols.push({ label: 'Status', render: function (r) { return PP.statusBadge(r.status); } });
        return cols;
      },
      toRecord: function (d) {
        return { name: d.name, phone: d.phone, type: d.type, openingBalance: PP.round2(d.openingBalance), openingType: d.openingType, openingDate: d.openingDate, address: d.address, status: d.status,
          supplierCategoryId: d.type !== 'Customer' ? d.supplierCategoryId : null, customerCategoryId: d.type !== 'Supplier' ? d.customerCategoryId : null,
          gstin: (d.gstin || '').toUpperCase() };
      },
      inUse: function (id) {
        return slipsUsing('partyId', id) + DB.where('payments', function (p) { return p.partyId === id; }).length +
          DB.where('receipts', function (p) { return p.partyId === id; }).length +
          DB.where('incomeExpenses', function (p) { return p.partyId === id; }).length;
      },
      view: function (r) { return partyView(r); }
    },

    companies: {
      title: 'Company Master', singular: 'Company', coll: 'companies', icon: 'building', perm: 'masters.manage',
      subtitle: 'Companies a load can be weighed for. Mark your own companies as “Own” — each one keeps separate books and can be selected from the company switcher at the top.',
      fields: [
        { name: 'name', label: 'Company Name', placeholder: 'e.g. Malabar Timber Traders', required: true },
        { name: 'phone', label: 'Phone Number', type: 'tel', placeholder: 'Mobile or landline with STD code', required: true },
        { name: 'isOwn', label: 'Is Own Company', type: 'radio', options: ['No', 'Yes'], default: 'No', required: true,
          help: 'Own companies get their own books (slips, accounts, stock, banks, labour). A slip is a purchase when the load is for the company currently selected at the top.' },
        STATUS,
        { name: 'code', label: 'Document code', placeholder: 'e.g. PPL', col: 'col-md-6 js-own-only', attrs: ' style="text-transform:uppercase" maxlength="6" autocomplete="off"',
          help: 'Goes in front of this company\'s numbers, e.g. <b>PPL</b>/WB/26-27/0001, so every company has separate numbers. Changing it affects new documents only.' },
        { name: 'modules', label: 'What this company does', type: 'checks', col: 'col-12 js-own-only', options: PP.MODULES.map(function (m) { return { value: m.key, label: m.label + ' — ' + m.help }; }),
          help: 'Only ticked parts show in the menu and dashboard for this company. Unticking hides them; no data is deleted.' },
        { name: 'gstin', label: 'GSTIN', placeholder: 'e.g. 32AAACP1234F1Z5', attrs: ' style="text-transform:uppercase" autocomplete="off" maxlength="15"',
          help: 'For the own company this turns on GST: weighbridge charges and purchases use it, and its state decides CGST + SGST or IGST.' },
        { name: 'address', label: 'Address', type: 'textarea', col: 'col-12', placeholder: 'Street, place, district – PIN', required: true }
      ],
      rules: function () {
        return {
          name: { required: true, minlength: 3, maxlength: 80, unique: { coll: 'companies', field: 'name', exceptId: currentId, message: 'A company with this name already exists.' } },
          phone: { required: true, phoneIN: true },
          gstin: { gstin: true },
          code: {
            required: function () { return $('[name=isOwn]:checked').val() === 'Yes'; },
            custom: { fn: function (v) { return !v || /^[A-Z0-9]{2,6}$/i.test(v) ? true : 'Use 2–6 letters or digits, e.g. PPL.'; } },
            unique: { coll: 'companies', field: 'code', exceptId: currentId, message: 'Another company already uses this code.' }
          },
          isOwn: { custom: { fn: function () {
            var own = $('[name=isOwn]:checked').val() === 'Yes';
            var active = $('[name=status]:checked').val() === 'Active';
            var id = currentId();
            if (id && id === PP.Company.id() && (!own || !active)) return 'This is the company you are working in. Switch to another company at the top before changing it.';
            if (id && (!own || !active)) {
              var others = PP.Company.all().filter(function (c) { return c.id !== id; });
              if (!others.length) return 'At least one active own company is required.';
            }
            return true;
          } } }
        };
      },
      search: function (r) { return [r.name, r.phone, r.address]; },
      filters: [{ name: 'isOwn', label: 'Ownership', options: [{ value: 'yes', label: 'Own company' }, { value: 'no', label: 'External' }],
        test: function (r, v) { return v === 'yes' ? r.isOwn : !r.isOwn; } }],
      columns: function () {
        return [
          { label: 'Company', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a>' + (r.isOwn ? ' <span class="badge text-bg-primary pp-badge ms-1">Own company</span>' : '') + (r.id === PP.Company.id() ? ' <span class="badge text-bg-light pp-badge">Selected</span>' : '') + (r.code ? ' <span class="badge text-bg-light pp-badge pp-num">' + PP.esc(r.code) + '</span>' : ''); } },
          { label: 'Phone', render: function (r) { return '<span class="pp-num">' + PP.esc(r.phone) + '</span>'; } },
          { label: 'Address', render: function (r) { return '<span class="small">' + PP.esc(r.address) + '</span>'; } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      toForm: function (r) { return $.extend({}, r, { isOwn: r.isOwn ? 'Yes' : 'No', modules: r.isOwn ? PP.Company.modules(r) : PP.DEFAULT_MODULES.slice() }); },
      defaults: function () { return { modules: PP.DEFAULT_MODULES.slice() }; },
      toRecord: function (d) {
        var own = d.isOwn === 'Yes';
        return { name: d.name, phone: d.phone, isOwn: own, code: own ? (d.code || '').toUpperCase() : '', gstin: (d.gstin || '').toUpperCase(), address: d.address, status: d.status,
          modules: own ? $('[name=modules]:checked').map(function () { return this.value; }).get() : [] };
      },
      formReady: function ($form) {
        function sync() { $('.js-own-only').toggleClass('d-none', $('[name=isOwn]:checked').val() !== 'Yes'); }
        $form.on('change', '[name=isOwn]', sync);
        sync();
      },
      inUse: function (id) { return slipsUsing('companyId', id); },
      viewRows: function (r) { return [['Company Name', PP.esc(r.name)], ['Phone', PP.esc(r.phone)], ['Own Company', r.isOwn ? 'Yes — has its own books' + (r.id === PP.Company.id() ? ' <span class="badge text-bg-primary pp-badge">Currently selected</span>' : '') : 'No'], ['Document code', r.isOwn ? (r.code ? '<span class="pp-num fw-semibold">' + PP.esc(r.code) + '</span> — numbers look like ' + PP.esc(r.code) + '/WB/' + PP.financialYear() + '/0001' : '<span class="text-danger">Not set</span>') : '—'],
          ['What this company does', r.isOwn ? (PP.Company.modules(r).map(function (k) { return '<span class="badge text-bg-light pp-badge me-1">' + PP.esc((PP.MODULES.filter(function (m) { return m.key === k; })[0] || { label: k }).label) + '</span>'; }).join('') || '<span class="text-muted">Nothing ticked</span>') : '—'],
          ['GSTIN', PP.esc(r.gstin) || '<span class="text-muted">Not registered</span>'], ['Address', PP.esc(r.address)], ['Status', PP.statusBadge(r.status)], ['Weighing slips', slipsUsing('companyId', r.id)]]; }
    },

    unions: {
      title: 'Trade Union Master', singular: 'Trade Union', coll: 'unions', icon: 'person-badge', perm: 'masters.manage',
      subtitle: 'Headload / loading unions recorded on weighing slips.',
      fields: [
        { name: 'name', label: 'Union Name', placeholder: 'e.g. CITU Headload Workers Union', required: true },
        { name: 'phone', label: 'Phone Number', type: 'tel', placeholder: '10-digit mobile', required: true },
        { name: 'address', label: 'Address', type: 'textarea', col: 'col-md-6', placeholder: 'Office address', required: true },
        STATUS
      ],
      rules: function () {
        return {
          name: { required: true, minlength: 3, maxlength: 100, unique: { coll: 'unions', field: 'name', exceptId: currentId, message: 'This union already exists.' } },
          phone: { required: true, phoneIN: true }
        };
      },
      search: function (r) { return [r.name, r.phone, r.address]; },
      columns: function () {
        return [
          { label: 'Union', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a>'; } },
          { label: 'Phone', render: function (r) { return '<span class="pp-num">' + PP.esc(r.phone) + '</span>'; } },
          { label: 'Address', render: function (r) { return '<span class="small">' + PP.esc(r.address) + '</span>'; } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      toRecord: function (d) { return { name: d.name, phone: d.phone, address: d.address, status: d.status }; },
      inUse: function (id) { return slipsUsing('unionId', id); },
      viewRows: function (r) { return [['Union Name', PP.esc(r.name)], ['Phone', PP.esc(r.phone)], ['Address', PP.esc(r.address)], ['Status', PP.statusBadge(r.status)], ['Weighing slips', slipsUsing('unionId', r.id)]]; }
    },

    vehicles: {
      title: 'Vehicle Master', singular: 'Vehicle', coll: 'vehicles', icon: 'truck', perm: 'masters.manage',
      subtitle: 'Vehicles that come to the weighbridge. Vehicle numbers are unique.',
      fields: [
        { name: 'number', label: 'Vehicle Number', placeholder: 'e.g. KL-40-K-1234', required: true, attrs: ' style="text-transform:uppercase" autocomplete="off"' },
        { name: 'type', label: 'Vehicle Type', type: 'select', options: ['Truck', 'Lorry', 'Mini Truck', 'Trailer', 'Tractor', 'Pickup'], required: true },
        { name: 'wheels', label: 'Number of Wheels', type: 'select', options: ['3', '4', '6', '10', '12', '14', '16', '18', '22'], required: true },
        STATUS
      ],
      rules: function () {
        return { number: { required: true, vehicleNo: true, unique: { coll: 'vehicles', field: 'number', exceptId: currentId, normalise: PP.normaliseVehicle, message: 'This vehicle number is already registered.' } } };
      },
      filters: [{ name: 'type', label: 'Vehicle type', options: ['Truck', 'Lorry', 'Mini Truck', 'Trailer', 'Tractor', 'Pickup'] }],
      search: function (r) { return [r.number, PP.normaliseVehicle(r.number), r.type]; },
      columns: function () {
        return [
          { label: 'Vehicle Number', primary: true, render: function (r) { return '<a class="fw-semibold pp-num" href="?id=' + r.id + '">' + PP.esc(r.number) + '</a>'; } },
          { label: 'Type', render: function (r) { return PP.esc(r.type); } },
          { label: 'Wheels', render: function (r) { return PP.esc(r.wheels); } },
          { label: 'Slips', cls: 'text-end', render: function (r) { return slipsUsing('vehicleId', r.id); } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      toRecord: function (d) {
        var n = d.number.toUpperCase().replace(/\s+/g, '-').replace(/-+/g, '-');
        return { number: n, type: d.type, wheels: Number(d.wheels), status: d.status };
      },
      inUse: function (id) { return slipsUsing('vehicleId', id); },
      viewRows: function (r) { return [['Vehicle Number', PP.esc(r.number)], ['Vehicle Type', PP.esc(r.type)], ['Number of Wheels', r.wheels], ['Status', PP.statusBadge(r.status)], ['Weighing slips', slipsUsing('vehicleId', r.id)]]; }
    },

    supplierCategories: simpleMaster({ coll: 'supplierCategories', page: 'supplier-categories', title: 'Supplier Category', singular: 'Supplier Category', icon: 'truck-flatbed',
      subtitle: 'Groups suppliers for the payables report, e.g. Veneer, Wood, Face.', field: 'supplierCategoryId', example: 'e.g. Veneer' }),
    customerCategories: simpleMaster({ coll: 'customerCategories', page: 'customer-categories', title: 'Customer Category', singular: 'Customer Category', icon: 'bag',
      subtitle: 'Groups customers for the receivables report, e.g. Plywood, Waste.', field: 'customerCategoryId', example: 'e.g. Plywood' }),
    departments: simpleMaster({ coll: 'departments', title: 'Labour Department', singular: 'Department', icon: 'diagram-3', usedIn: 'labours',
      subtitle: 'Departments labours work in, e.g. Peeling, Press, Dryer, Driver.', field: 'departmentId', example: 'e.g. Peeling' }),

    sizes: {
      title: 'Size Master', singular: 'Size', coll: 'sizes', icon: 'aspect-ratio', perm: 'masters.manage',
      subtitle: 'Sheet sizes as width × height in feet, e.g. 8 × 4 ft. Shared by every company.',
      fields: [
        { name: 'width', label: 'Width (ft)', type: 'number', min: 0, step: '0.25', required: true, col: 'col-sm-4', placeholder: 'e.g. 8' },
        { name: 'height', label: 'Height (ft)', type: 'number', min: 0, step: '0.25', required: true, col: 'col-sm-4', placeholder: 'e.g. 4' },
        { name: 'areaView', label: 'Area', readonly: true, col: 'col-sm-4', attrs: ' tabindex="-1"', help: 'Square feet per sheet' },
        { name: 'name', label: 'Display name (optional)', placeholder: 'Filled automatically, e.g. 8 × 4 ft', help: 'Leave blank to use width × height.' },
        STATUS
      ],
      rules: function () {
        return {
          width: { required: true, number: true, positive: true, max: 20 },
          height: { required: true, number: true, positive: true, max: 20, custom: { fn: function () {
            var w = Number($('#f_width').val()), h = Number($('#f_height').val());
            if (!w || !h) return true;
            var dup = DB.where('sizes', function (s) { return s.id !== currentId() && Number(s.width) === w && Number(s.height) === h; })[0];
            return dup ? 'This size already exists as "' + dup.name + '".' : true;
          } } },
          name: { maxlength: 30, unique: { coll: 'sizes', field: 'name', exceptId: currentId, message: 'Another size already uses this name.' } }
        };
      },
      formReady: function ($form) {
        function sync() {
          var w = Number($('#f_width').val()), h = Number($('#f_height').val());
          $('#f_areaView').val(w && h ? PP.fmt.num(w * h, (w * h) % 1 ? 2 : 0) + ' sq ft' : '');
          $('#f_name').attr('placeholder', w && h ? PP.sizeName(w, h) : 'Filled automatically, e.g. 8 × 4 ft');
        }
        $form.on('input change', '#f_width, #f_height', function () { sync(); if ($('#f_height').val()) $form.validate().element('#f_height'); });
        sync();
      },
      search: function (r) { return [r.name, r.width, r.height]; },
      sortKey: function (r) { return -(r.area || r.width * r.height); },
      columns: function () {
        return [
          { label: 'Size', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a>' + (r.system ? ' <span class="badge text-bg-light pp-badge">Default</span>' : ''); } },
          { label: 'Width', cls: 'text-end', render: function (r) { return '<span class="pp-num">' + PP.fmt.num(r.width, r.width % 1 ? 2 : 0) + ' ft</span>'; } },
          { label: 'Height', cls: 'text-end', render: function (r) { return '<span class="pp-num">' + PP.fmt.num(r.height, r.height % 1 ? 2 : 0) + ' ft</span>'; } },
          { label: 'Area', cls: 'text-end', render: function (r) { var a = r.width * r.height; return '<span class="pp-num">' + PP.fmt.num(a, a % 1 ? 2 : 0) + ' sq ft</span>'; } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      toForm: function (r) { return $.extend({}, r, { name: r.name === PP.sizeName(r.width, r.height) ? '' : r.name }); },
      toRecord: function (d) {
        var w = PP.round2(d.width), h = PP.round2(d.height);
        return { width: w, height: h, area: PP.round2(w * h), name: d.name || PP.sizeName(w, h), status: d.status };
      },
      inUse: function () { return 0; },
      viewRows: function (r) {
        var a = r.width * r.height;
        return [['Size', PP.esc(r.name)], ['Width', PP.fmt.num(r.width, r.width % 1 ? 2 : 0) + ' ft (' + PP.fmt.num(r.width * 304.8, 0) + ' mm)'],
          ['Height', PP.fmt.num(r.height, r.height % 1 ? 2 : 0) + ' ft (' + PP.fmt.num(r.height * 304.8, 0) + ' mm)'],
          ['Area per sheet', PP.fmt.num(a, a % 1 ? 2 : 0) + ' sq ft (' + PP.fmt.num(a * 0.092903, 2) + ' sq m)'], ['Status', PP.statusBadge(r.status)]];
      }
    },

    thicknesses: {
      title: 'Thickness Master', singular: 'Thickness', coll: 'thicknesses', icon: 'layers', perm: 'masters.manage',
      subtitle: 'Board and veneer thicknesses in millimetres, e.g. 18 mm. Shared by every company.',
      fields: [
        { name: 'mm', label: 'Thickness (mm)', type: 'number', min: 0, step: '0.1', required: true, col: 'col-sm-6', placeholder: 'e.g. 18' },
        { name: 'name', label: 'Display name (optional)', col: 'col-sm-6', placeholder: 'Filled automatically, e.g. 18 mm', help: 'Leave blank to use the thickness, e.g. “18 mm”.' },
        STATUS
      ],
      rules: function () {
        return {
          mm: { required: true, number: true, positive: true, max: 100,
            unique: { coll: 'thicknesses', field: 'mm', exceptId: currentId, normalise: function (v) { return String(Number(v)); }, message: 'This thickness already exists.' } },
          name: { maxlength: 30, unique: { coll: 'thicknesses', field: 'name', exceptId: currentId, message: 'Another thickness already uses this name.' } }
        };
      },
      formReady: function ($form) {
        function sync() { var mm = Number($('#f_mm').val()); $('#f_name').attr('placeholder', mm ? PP.thicknessName(mm) : 'Filled automatically, e.g. 18 mm'); }
        $form.on('input', '#f_mm', sync);
        sync();
      },
      search: function (r) { return [r.name, r.mm]; },
      sortKey: function (r) { return r.mm; },
      columns: function () {
        return [
          { label: 'Thickness', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a>' + (r.system ? ' <span class="badge text-bg-light pp-badge">Default</span>' : ''); } },
          { label: 'Millimetres', cls: 'text-end', render: function (r) { return '<span class="pp-num">' + PP.fmt.num(r.mm, r.mm % 1 ? 1 : 0) + ' mm</span>'; } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      toForm: function (r) { return $.extend({}, r, { name: r.name === PP.thicknessName(r.mm) ? '' : r.name }); },
      toRecord: function (d) { var mm = PP.round2(d.mm); return { mm: mm, name: d.name || PP.thicknessName(mm), status: d.status }; },
      inUse: function () { return 0; },
      viewRows: function (r) {
        return [['Thickness', PP.esc(r.name)], ['Millimetres', PP.fmt.num(r.mm, r.mm % 1 ? 1 : 0) + ' mm'], ['Inches (approx.)', PP.fmt.num(r.mm / 25.4, 2) + '″'], ['Status', PP.statusBadge(r.status)]];
      }
    },

    veneerWidths: {
      title: 'Veneer Width Master', singular: 'Veneer width', coll: 'veneerWidths', page: 'veneer-widths', lower: 'veneer width', icon: 'arrows', perm: 'masters.manage',
      subtitle: 'Sheet widths in inches. Every active width is filled in as a row on the veneer production form, widest first.',
      fields: [
        { name: 'inches', label: 'Width (inches)', type: 'number', min: 0, step: '0.5', required: true, col: 'col-sm-6', placeholder: 'e.g. 24' },
        STATUS
      ],
      rules: function () {
        return { inches: { required: true, number: true, positive: true, max: 120,
          unique: { coll: 'veneerWidths', field: 'inches', exceptId: currentId, normalise: function (v) { return String(Number(v)); }, message: 'This width already exists.' } } };
      },
      search: function (r) { return [r.inches]; },
      sortKey: function (r) { return -r.inches; },
      columns: function () {
        return [
          { label: 'Width', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.veneerWidthName(r.inches) + '</a>' + (r.system ? ' <span class="badge text-bg-light pp-badge">Default</span>' : ''); } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      toRecord: function (d) { return { inches: PP.round2(d.inches), status: d.status }; },
      inUse: function () { return 0; },
      viewRows: function (r) { return [['Width', PP.veneerWidthName(r.inches)], ['Centimetres (approx.)', PP.fmt.num(r.inches * 2.54, 1) + ' cm'], ['Status', PP.statusBadge(r.status)]]; }
    },

    bundleSizes: {
      title: 'Veneer Bundle Master', singular: 'Bundle size', coll: 'bundleSizes', page: 'bundle-sizes', lower: 'bundle size', icon: 'stack', perm: 'masters.manage',
      subtitle: 'How many veneer sheets make a bundle. Veneer can be counted in sheets (nos) or in any of these bundles.',
      fields: [
        { name: 'sheets', label: 'Sheets per bundle', type: 'number', min: 1, step: '1', required: true, col: 'col-sm-6', placeholder: 'e.g. 25' },
        { name: 'name', label: 'Display name (optional)', col: 'col-sm-6', placeholder: 'Filled automatically, e.g. Bundle of 25' },
        STATUS
      ],
      rules: function () {
        return { sheets: { required: true, digits: true, min: 1, max: 1000,
          unique: { coll: 'bundleSizes', field: 'sheets', exceptId: currentId, normalise: function (v) { return String(Number(v)); }, message: 'A bundle of this size already exists.' } },
          name: { maxlength: 30 } };
      },
      search: function (r) { return [r.name, r.sheets]; },
      sortKey: function (r) { return r.sheets; },
      columns: function () {
        return [
          { label: 'Bundle', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a>' + (r.system ? ' <span class="badge text-bg-light pp-badge">Default</span>' : ''); } },
          { label: 'Sheets', cls: 'text-end', render: function (r) { return '<span class="pp-num">' + r.sheets + '</span>'; } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      toForm: function (r) { return $.extend({}, r, { name: r.name === PP.bundleName(r.sheets) ? '' : r.name }); },
      toRecord: function (d) { var n = Math.round(Number(d.sheets)); return { sheets: n, name: d.name || PP.bundleName(n), status: d.status }; },
      inUse: function () { return 0; },
      viewRows: function (r) { return [['Bundle', PP.esc(r.name)], ['Sheets per bundle', r.sheets], ['Status', PP.statusBadge(r.status)]]; }
    },

    gstRates: {
      title: 'GST Rates Master', singular: 'GST Rate', coll: 'gstRates', page: 'gst-rates', lower: 'GST rate', icon: 'percent', perm: 'masters.manage',
      subtitle: 'Rates offered in every GST dropdown — purchase slips, weighbridge charges, income/expense entries and category defaults. Saved entries keep the rate they were saved with.',
      fields: function (rec) {
        var used = rec ? PP.gstRateUsage(rec.rate) : 0;
        return [
          { name: 'name', label: 'Name', placeholder: 'e.g. GST 18%', required: true },
          { name: 'rate', label: 'Rate (%)', type: 'number', min: 0, step: '0.01', required: true, readonly: !!used, placeholder: 'e.g. 18',
            help: used ? 'Used in ' + used + ' place' + (used === 1 ? '' : 's') + ', so the percentage is locked. Add a new rate instead.' : 'CGST and SGST are each half of this; IGST is the full rate.' },
          { name: 'hsn', label: 'HSN / SAC codes (optional)', placeholder: 'e.g. 4403, 4412, 9973' },
          STATUS,
          { name: 'description', label: 'Used for (optional)', type: 'textarea', col: 'col-12', placeholder: 'e.g. Wood in rough, plywood, weighment services' }
        ];
      },
      rules: function () {
        return {
          name: { required: true, maxlength: 40, unique: { coll: 'gstRates', field: 'name', exceptId: currentId, message: 'A GST rate with this name already exists.' } },
          rate: { required: true, number: true, nonNegative: true, max: 100, unique: { coll: 'gstRates', field: 'rate', exceptId: currentId, normalise: function (v) { return String(Number(v)); }, message: 'This percentage already exists.' } }
        };
      },
      search: function (r) { return [r.name, r.rate, r.hsn, r.description]; },
      columns: function () {
        return [
          { label: 'Name', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a>' + (r.system ? ' <span class="badge text-bg-light pp-badge">Default</span>' : ''); } },
          { label: 'Rate', cls: 'text-end', render: function (r) { return '<span class="pp-num fw-semibold">' + PP.fmt.num(r.rate, r.rate % 1 ? 2 : 0) + '%</span>'; } },
          { label: 'CGST + SGST', cls: 'text-end', render: function (r) { var h = r.rate / 2; return '<span class="pp-num small">' + PP.fmt.num(h, h % 1 ? 2 : 0) + '% + ' + PP.fmt.num(h, h % 1 ? 2 : 0) + '%</span>'; } },
          { label: 'HSN / SAC', render: function (r) { return r.hsn ? '<span class="pp-num small">' + PP.esc(r.hsn) + '</span>' : '<span class="text-muted">—</span>'; } },
          { label: 'Used for', render: function (r) { return '<span class="small">' + (PP.esc(r.description) || '—') + '</span>'; } },
          { label: 'In use', cls: 'text-end', render: function (r) { return PP.gstRateUsage(r.rate); } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      sortKey: function (r) { return r.rate; },
      toRecord: function (d, existing) {
        var used = existing ? PP.gstRateUsage(existing.rate) : 0;
        return { name: d.name, rate: used ? existing.rate : PP.round2(d.rate), hsn: d.hsn, description: d.description, status: d.status };
      },
      inUse: function (id) { var r = DB.get('gstRates', id); return r ? PP.gstRateUsage(r.rate) : 0; },
      viewRows: function (r) {
        var h = r.rate / 2, cats = DB.where('categories', function (c) { return Number(c.gstRate) === Number(r.rate); }).map(function (c) { return PP.esc(c.name); })
          .concat(DB.where('subcategories', function (s) { return s.ownGst && Number(s.gstRate) === Number(r.rate); }).map(function (s) { return PP.esc((DB.get('categories', s.categoryId) || {}).name + ' · ' + s.name); }));
        return [['Name', PP.esc(r.name)], ['Rate', PP.fmt.num(r.rate, r.rate % 1 ? 2 : 0) + '%'], ['Within Kerala', 'CGST ' + h + '% + SGST ' + h + '%'], ['Other states', 'IGST ' + r.rate + '%'],
          ['HSN / SAC', PP.esc(r.hsn) || '—'], ['Used for', PP.esc(r.description) || '—'], ['Category default for', cats.join(', ') || '—'],
          ['Weighbridge charges', Number(DB.setting('wbGstRate', 18)) === Number(r.rate) ? 'Yes — current weighbridge rate' : 'No'],
          ['Times used', PP.gstRateUsage(r.rate)], ['Status', PP.statusBadge(r.status)]];
      }
    },

    labours: {
      title: 'Labour Master', singular: 'Labour', coll: 'labours', icon: 'person-workspace', perm: 'masters.manage',
      subtitle: 'Factory workers of the selected company. Each labour has a statement of wages, advances and payments.',
      fields: function (rec) {
        return [
          { name: 'name', label: 'Labour Name', placeholder: 'Full name', required: true },
          { name: 'phone', label: 'Phone Number (optional)', type: 'tel', placeholder: '10-digit mobile' },
          { name: 'departmentId', label: 'Department', type: 'select', required: true, options: PP.options('departments', { include: rec && rec.departmentId }) },
          STATUS,
          { name: 'openingBalance', label: 'Opening Balance', type: 'money', default: '0', required: true, col: 'col-md-4', help: 'Enter 0 if nothing is outstanding.' },
          { name: 'openingType', label: 'Opening Balance Type', type: 'radio', options: ['Advance', 'Wages due'], default: 'Advance', required: true, col: 'col-md-4',
            help: 'Advance = labour owes us. Wages due = we owe the labour.' },
          { name: 'openingDate', label: 'Opening Balance Date', type: 'date', required: true, col: 'col-md-4' }
        ];
      },
      rules: function () {
        return {
          name: { required: true, minlength: 3, maxlength: 60, unique: { coll: 'labours', field: 'name', exceptId: currentId, message: 'A labour with this name already exists.' } },
          phone: { phoneIN: true },
          openingBalance: { required: true, number: true, nonNegative: true }
        };
      },
      defaults: function () { return { openingDate: '20' + PP.financialYear().slice(0, 2) + '-04-01' }; },
      filters: [{ name: 'departmentId', label: 'Department', options: function () { return PP.options('departments'); } }],
      search: function (r) { return [r.name, r.phone]; },
      columns: function () {
        var cols = [
          { label: 'Labour', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a>'; } },
          { label: 'Department', render: function (r) { return PP.esc((DB.get('departments', r.departmentId) || {}).name); } },
          { label: 'Phone', render: function (r) { return r.phone ? '<span class="pp-num">' + PP.esc(r.phone) + '</span>' : '<span class="text-muted">—</span>'; } }
        ];
        if (PP.Auth.can('accounts.view')) cols.push({ label: 'Balance', cls: 'text-end', render: function (r) { return PP.labourBalanceHtml(PP.Ledger.labourBalance(r.id)); } });
        cols.push({ label: 'Status', render: function (r) { return PP.statusBadge(r.status); } });
        return cols;
      },
      toRecord: function (d) {
        return { name: d.name, phone: d.phone, departmentId: d.departmentId, openingBalance: PP.round2(d.openingBalance), openingType: d.openingType, openingDate: d.openingDate, status: d.status };
      },
      inUse: function (id) { return DB.where('labourEntries', function (w) { return w.labourId === id; }).length; },
      view: function (r) { return labourView(r); }
    },

    employees: {
      title: 'Employee Master', singular: 'Employee', coll: 'employees', icon: 'person-vcard', perm: 'employees.manage',
      subtitle: 'Staff who can sign in to PlywoodPro. Passwords are never shown in listings.',
      fields: function (rec) {
        return [
          { name: 'name', label: 'Employee Name', placeholder: 'Full name', required: true },
          { name: 'phone', label: 'Phone Number', type: 'tel', placeholder: '10-digit mobile', required: true },
          { name: 'username', label: 'Username', placeholder: 'e.g. bijo', required: true, attrs: ' autocomplete="off" autocapitalize="none"' },
          { name: 'roleId', label: 'Role', type: 'select', required: true, options: PP.options('roles', { include: rec && rec.roleId }) },
          { name: 'password', label: rec ? 'New Password' : 'Password', type: 'password', required: !rec, attrs: ' autocomplete="new-password"',
            placeholder: rec ? 'Leave blank to keep current password' : 'At least 6 characters' },
          { name: 'password2', label: 'Confirm Password', type: 'password', required: !rec, attrs: ' autocomplete="new-password"', placeholder: 'Re-enter password' },
          STATUS,
          { name: 'companyAccess', label: 'Company access', type: 'radio', required: true, col: 'col-md-6 js-access',
            options: [{ value: 'all', label: 'All companies' }, { value: 'selected', label: 'Selected companies' }], default: 'all',
            help: '“All companies” also includes own companies added later.' },
          { name: 'companyIds', label: 'Companies this employee can open', type: 'checks', col: 'col-md-6 js-access js-access-list',
            options: PP.Company.all().map(function (c) { return { value: c.id, label: c.name }; }) },
          { name: 'ownerNote', label: 'Company access', type: 'static', col: 'col-12 js-owner-note',
            html: '<div class="alert alert-light border small mb-0"><i class="bi bi-buildings me-1"></i>Owners always have access to every company.</div>' }
        ];
      },
      formReady: function ($form) {
        function sync() {
          var role = DB.get('roles', $('#f_roleId').val());
          var owner = !!(role && role.code === 'OWNER');
          $('.js-access').toggleClass('d-none', owner);
          $('.js-owner-note').toggleClass('d-none', !owner);
          $('.js-access-list').toggleClass('d-none', owner || $('[name=companyAccess]:checked').val() !== 'selected');
        }
        $form.on('change', '#f_roleId, [name=companyAccess]', sync);
        sync();
      },
      rules: function () {
        return {
          name: { required: true, minlength: 3, maxlength: 60 },
          phone: { required: true, phoneIN: true },
          username: { required: true, username: true, unique: { coll: 'employees', field: 'username', exceptId: currentId, message: 'This username is taken.' } },
          password: { minlength: 6 },
          password2: { equalTo: '#f_password' },
          status: { custom: { fn: function (v) {
            var id = currentId();
            if (v === 'Inactive' && id && id === (PP.Auth.user() || {}).id) return 'You cannot deactivate your own account.';
            return true;
          } } },
          companyAccess: { custom: { fn: function (v) {
            var role = DB.get('roles', $('#f_roleId').val());
            if ((role && role.code === 'OWNER') || v !== 'selected') return true;
            return $('[name=companyIds]:checked').length ? true : 'Tick at least one company.';
          } } },
          roleId: { custom: { fn: function (v) {
            var id = currentId();
            var ownerRole = DB.all('roles').filter(function (r) { return r.code === 'OWNER'; })[0];
            if (!id || !ownerRole) return true;
            var me = DB.get('employees', id);
            if (me && me.roleId === ownerRole.id && v !== ownerRole.id) {
              var others = DB.where('employees', function (e) { return e.id !== id && e.roleId === ownerRole.id && e.status === 'Active'; });
              if (!others.length) return 'At least one active Owner is required.';
            }
            return true;
          } } }
        };
      },
      messages: { password2: { equalTo: 'Passwords do not match.' } },
      filters: [{ name: 'roleId', label: 'Role', options: function () { return PP.options('roles'); } }],
      search: function (r) { return [r.name, r.username, r.phone]; },
      columns: function () {
        return [
          { label: 'Employee', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a>'; } },
          { label: 'Username', render: function (r) { return '<code>' + PP.esc(r.username) + '</code>'; } },
          { label: 'Role', render: function (r) { var ro = DB.get('roles', r.roleId); return ro ? PP.esc(ro.name) : '—'; } },
          { label: 'Company access', render: function (r) { return '<span class="small">' + PP.esc(PP.Auth.companyAccessText(r)) + '</span>'; } },
          { label: 'Phone', render: function (r) { return '<span class="pp-num">' + PP.esc(r.phone) + '</span>'; } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      toForm: function (r) { return $.extend({}, r, { password: '', password2: '', companyAccess: r.companyAccess || 'all', companyIds: r.companyIds || [] }); },
      toRecord: function (d, existing) {
        var role = DB.get('roles', d.roleId);
        var owner = !!(role && role.code === 'OWNER');
        var ids = $('[name=companyIds]:checked').map(function () { return this.value; }).get();
        var rec = { name: d.name, phone: d.phone, username: d.username.toLowerCase(), roleId: d.roleId, status: d.status,
          companyAccess: owner ? 'all' : d.companyAccess, companyIds: owner || d.companyAccess !== 'selected' ? [] : ids };
        if (d.password) rec.password = d.password;
        else if (!existing) rec.password = '';
        return rec;
      },
      canDelete: function (r) {
        if (r.id === (PP.Auth.user() || {}).id) return 'You cannot delete your own account.';
        return true;
      },
      inUse: function (id) { return slipsUsing('createdBy', id); },
      viewRows: function (r) {
        var ro = DB.get('roles', r.roleId);
        return [['Employee Name', PP.esc(r.name)], ['Phone', PP.esc(r.phone)], ['Username', '<code>' + PP.esc(r.username) + '</code>'],
          ['Password', '<span class="text-muted">Hidden</span>'], ['Role', ro ? PP.esc(ro.name) : '—'], ['Company access', PP.esc(PP.Auth.companyAccessText(r))], ['Status', PP.statusBadge(r.status)],
          ['Slips created', slipsUsing('createdBy', r.id)]];
      }
    }
  };

  /* ---------------------------------------------------------------- engine */
  function fieldsOf(cfg, rec) { return typeof cfg.fields === 'function' ? cfg.fields(rec) : cfg.fields; }

  function listView(cfg) {
    var canManage = PP.Auth.can(cfg.perm);
    var $p = $('#pp-page');
    $p.html(PP.pageHeader({
      title: cfg.title, subtitle: cfg.subtitle, crumbs: [{ label: 'Masters' }, { label: cfg.title }],
      actions: canManage ? '<a class="btn btn-primary" href="?action=new"><i class="bi bi-plus-lg"></i> Add ' + PP.esc(cfg.singular) + '</a>' : ''
    }));
    var filterHtml = (cfg.filters || []).map(function (f) {
      var opts = typeof f.options === 'function' ? f.options() : f.options;
      return '<div><label class="form-label" for="flt_' + f.name + '">' + PP.esc(f.label) + '</label><select class="form-select" id="flt_' + f.name + '" data-filter="' + f.name + '"><option value="">All</option>' +
        opts.map(function (o) { var v = typeof o === 'object' ? o.value : o, l = typeof o === 'object' ? o.label : o; return '<option value="' + PP.esc(v) + '">' + PP.esc(l) + '</option>'; }).join('') + '</select></div>';
    }).join('');
    $p.append('<div class="card pp-card"><div class="card-header"><div class="pp-toolbar w-100">' +
      '<div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Search ' + cfg.title.replace(' Master', '').toLowerCase() + '…"></div></div>' +
      filterHtml +
      '<div><label class="form-label" for="flt_status">Status</label><select class="form-select" id="flt_status"><option value="">All</option><option>Active</option><option>Inactive</option></select></div>' +
      '</div></div><div id="tbl"></div></div>');
    if (!canManage) $p.find('.pp-page-head').after('<div class="alert alert-light border small py-2"><i class="bi bi-eye me-1"></i>View only — your role cannot change ' + cfg.title.replace(' Master', '').toLowerCase() + ' records.</div>');

    var cols = cfg.columns().concat([{ label: '', actions: true, render: function (r) {
      return '<a class="btn btn-sm btn-light" href="?id=' + r.id + '"><i class="bi bi-eye"></i> View</a>' +
        (canManage ? ' <a class="btn btn-sm btn-light" href="?action=edit&id=' + r.id + '"><i class="bi bi-pencil"></i> Edit</a>' : '');
    } }]);
    var table = new PP.Table($('#tbl'), {
      columns: cols, pageSize: 10,
      empty: { icon: cfg.icon, title: 'No ' + cfg.title.replace(' Master', '').toLowerCase() + ' found', text: 'Change the search or filters' + (canManage ? ', or add a new record.' : '.'),
        action: canManage ? '<a class="btn btn-primary btn-sm" href="?action=new"><i class="bi bi-plus-lg"></i> Add ' + PP.esc(cfg.singular) + '</a>' : '' }
    });
    function apply() {
      var q = $('#q').val().trim(), st = $('#flt_status').val();
      var rows = DB.all(cfg.coll).filter(function (r) {
        if (st && r.status !== st) return false;
        for (var i = 0; i < (cfg.filters || []).length; i++) {
          var f = cfg.filters[i], v = $('#flt_' + f.name).val();
          if (v && !(f.test ? f.test(r, v) : String(r[f.name]) === v)) return false;
        }
        return PP.matches(q, cfg.search(r));
      }).sort(cfg.sortKey ? function (a, b) { return cfg.sortKey(a) - cfg.sortKey(b); } : function (a, b) { return String(a.name || a.number).localeCompare(String(b.name || b.number)); });
      table.setRows(rows);
    }
    $p.on('input change', '#q, select', apply);
    apply();
  }

  function formView(cfg, id) {
    var rec = id ? DB.get(cfg.coll, id) : null;
    var $p = $('#pp-page');
    if (!PP.Auth.can(cfg.perm)) { $p.html(PP.accessDeniedHtml()); return; }
    if (id && !rec) { $p.html(notFound(cfg)); return; }
    var data = rec ? (cfg.toForm ? cfg.toForm(rec) : rec) : $.extend({}, cfg.defaults ? cfg.defaults() : {});
    var title = (rec ? 'Edit ' : 'Add ') + cfg.singular;
    $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Masters' }, { label: cfg.title, href: 'masters/' + (cfg.page || cfg.coll) + '.html' }, { label: title }] }));
    var fields = fieldsOf(cfg, rec);
    $p.append('<form id="masterForm" class="pp-form-narrow" novalidate><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-' + cfg.icon + '"></i></span><h2>' + PP.esc(cfg.singular) + ' details</h2></div>' +
      '<div class="card-body"><div class="row g-3">' + fields.map(function (f) { return PP.field(f, data[f.name]); }).join('') + '</div></div></div>' +
      '<div class="pp-form-actions"><a class="btn btn-light" href="' + (rec ? '?id=' + rec.id : '?') + '">Cancel</a>' +
      '<button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> ' + (rec ? 'Save changes' : 'Save ' + cfg.singular) + '</button></div></form>');

    var $form = $('#masterForm');
    $form.validate({
      rules: cfg.rules ? cfg.rules() : {},
      messages: cfg.messages || {},
      submitHandler: function () {
        if (!PP.Auth.check(cfg.perm, 'save ' + (cfg.lower || cfg.singular.toLowerCase()) + ' records')) return false;
        var d = PP.formData($form);
        var out = cfg.toRecord(d, rec);
        var saved;
        if (rec) saved = DB.update(cfg.coll, rec.id, out);
        else saved = DB.insert(cfg.coll, out);
        if (cfg.afterSave) cfg.afterSave(saved);
        PP.go('masters/' + (cfg.page || cfg.coll) + '.html?id=' + saved.id, cfg.singular + (rec ? ' updated.' : ' created.'));
        return false;
      }
    });
    // re-validate dependent rules
    $form.on('change', '[name=status]', function () { if ($('[name=isOwn]').length) $form.validate().element('[name=isOwn]:first'); });
    if (cfg.formReady) cfg.formReady($form, rec);
    $form.find('input:not([type=radio]):visible:first').trigger('focus');
  }

  function notFound(cfg) {
    return '<div class="card pp-card"><div class="card-body">' + PP.emptyHtml({ icon: 'question-circle', title: cfg.singular + ' not found', text: 'It may have been deleted.',
      action: '<a class="btn btn-primary" href="?">Back to list</a>' }) + '</div></div>';
  }

  function detailActions(cfg, rec) {
    if (!PP.Auth.can(cfg.perm)) return '';
    return '<a class="btn btn-primary" href="?action=edit&id=' + rec.id + '"><i class="bi bi-pencil"></i> Edit</a>' +
      '<button class="btn btn-light" type="button" id="toggleStatus"><i class="bi bi-toggle-' + (rec.status === 'Active' ? 'off' : 'on') + '"></i> Mark ' + (rec.status === 'Active' ? 'Inactive' : 'Active') + '</button>' +
      '<button class="btn btn-outline-danger" type="button" id="delRec"><i class="bi bi-trash"></i> Delete</button>';
  }

  function bindDetailActions(cfg, rec) {
    $('#toggleStatus').on('click', function () {
      if (!PP.Auth.check(cfg.perm, 'change status')) return;
      var next = rec.status === 'Active' ? 'Inactive' : 'Active';
      if (cfg.coll === 'employees' && next === 'Inactive' && rec.id === PP.Auth.user().id) { PP.toast('You cannot deactivate your own account.', 'danger'); return; }
      if (cfg.coll === 'companies' && next === 'Inactive' && rec.id === PP.Company.id()) {
        PP.toast('You are working in this company. Switch to another company at the top first.', 'danger'); return;
      }
      if (cfg.coll === 'employees' && next === 'Inactive') {
        var ro = DB.get('roles', rec.roleId);
        if (ro && ro.code === 'OWNER' && !DB.where('employees', function (e) { return e.id !== rec.id && e.roleId === rec.roleId && e.status === 'Active'; }).length) {
          PP.toast('At least one active Owner is required.', 'danger'); return;
        }
      }
      DB.update(cfg.coll, rec.id, { status: next });
      PP.go('masters/' + (cfg.page || cfg.coll) + '.html?id=' + rec.id, cfg.singular + ' marked ' + next.toLowerCase() + '.');
    });
    $('#delRec').on('click', function () {
      var $b = $(this);
      if (!PP.Auth.check(cfg.perm, 'delete records')) return;
      var used = cfg.inUse ? cfg.inUse(rec.id) : 0;
      if (used) { PP.toast('This ' + (cfg.lower || cfg.singular.toLowerCase()) + ' is used in ' + used + ' transaction(s) and cannot be deleted. Mark it Inactive instead.', 'warning'); return; }
      var can = cfg.canDelete ? cfg.canDelete(rec) : true;
      if (can !== true) { PP.toast(can, 'danger'); return; }
      PP.confirmInline($b, { text: 'Delete permanently?', onConfirm: function () {
        if (!PP.Auth.check(cfg.perm, 'delete records')) return;
        DB.remove(cfg.coll, rec.id);
        PP.go('masters/' + (cfg.page || cfg.coll) + '.html', cfg.singular + ' deleted.');
      } });
    });
  }

  function detailView(cfg, id) {
    var rec = DB.get(cfg.coll, id);
    var $p = $('#pp-page');
    if (!rec) { $p.html(notFound(cfg)); return; }
    var name = rec.name || rec.number;
    $p.html(PP.pageHeader({
      title: name, subtitle: PP.statusBadge(rec.status),
      crumbs: [{ label: 'Masters' }, { label: cfg.title, href: 'masters/' + (cfg.page || cfg.coll) + '.html' }, { label: name }],
      actions: detailActions(cfg, rec)
    }));
    if (cfg.view) { $p.append(cfg.view(rec)); if (cfg.afterView) cfg.afterView(rec); }
    else {
      $p.append('<div class="card pp-card pp-form-narrow"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-' + cfg.icon + '"></i></span><h2>' + PP.esc(cfg.singular) + ' details</h2></div><div class="card-body"><dl class="pp-dl">' +
        cfg.viewRows(rec).map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl></div></div>');
    }
    bindDetailActions(cfg, rec);
  }

  /* ---------------------------------------------------------------- party details */
  function partyView(p) {
    var canAcc = PP.Auth.can('accounts.view');
    var html = '';
    if (canAcc) {
      var bal = PP.Ledger.partyBalance(p.id);
      var entries = PP.Ledger.partyEntries(p.id);
      var dr = 0, cr = 0;
      entries.forEach(function (e) { dr += e.partyDebit; cr += e.partyCredit; });
      html += '<div class="pp-kv-strip mb-3">' +
        '<div><div class="k">Current balance</div><div class="v ' + (bal > 0 ? 'pp-amount-dr' : bal < 0 ? 'pp-amount-cr' : '') + '">' + PP.fmt.balance(bal) + '</div><div class="small text-muted">' + PP.fmt.balanceLabel(bal) + '</div></div>' +
        '<div><div class="k">Opening balance</div><div class="v">' + PP.fmt.money(p.openingBalance) + '</div><div class="small text-muted">' + PP.esc(p.openingType) + ' · ' + PP.fmt.date(p.openingDate) + '</div></div>' +
        '<div><div class="k">Total debits</div><div class="v">' + PP.fmt.money(dr) + '</div><div class="small text-muted">Payments made, charges on account</div></div>' +
        '<div><div class="k">Total credits</div><div class="v">' + PP.fmt.money(cr) + '</div><div class="small text-muted">Purchases, receipts</div></div></div>';
    }
    html += '<div class="row g-3"><div class="col-lg-5"><div class="card pp-card h-100"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-person"></i></span><h2>Basic information</h2></div><div class="card-body"><dl class="pp-dl">' +
      '<dt>Party Name</dt><dd>' + PP.esc(p.name) + '</dd><dt>Phone</dt><dd>' + PP.esc(p.phone) + '</dd><dt>Party Type</dt><dd>' + PP.esc(p.type) + '</dd>' +
      '<dt>Category</dt><dd>' + (PP.partyCategoryLabel(p) || '—') + '</dd><dt>GSTIN</dt><dd>' + (p.gstin ? '<span class="pp-num">' + PP.esc(p.gstin) + '</span>' + (PP.Gst.isInterState(p.id) ? ' <span class="badge text-bg-light pp-badge">Interstate</span>' : '') : 'Unregistered') + '</dd>' +
      '<dt>Opening Balance</dt><dd>' + PP.fmt.money(p.openingBalance) + ' ' + PP.esc(p.openingType) + '</dd><dt>Opening Date</dt><dd>' + PP.fmt.date(p.openingDate) + '</dd>' +
      '<dt>Address</dt><dd>' + PP.esc(p.address) + '</dd><dt>Status</dt><dd>' + PP.statusBadge(p.status) + '</dd></dl>' +
      (canAcc ? '<a class="btn btn-outline-primary w-100 mt-3" href="' + PP.url('accounts/party-statements.html?id=' + p.id) + '"><i class="bi bi-file-earmark-text"></i> Open party statement</a>' : '') +
      '</div></div></div>';
    html += '<div class="col-lg-7">';
    if (canAcc) {
      html += '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-clock-history"></i></span><h2>Transaction history</h2><span class="small text-muted ms-auto">Latest 8</span></div><div id="ptx"></div></div>';
    }
    html += '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-journal-text"></i></span><h2>Related weighing slips</h2></div><div id="pslips"></div></div></div></div>';
    setTimeout(function () {
      if (canAcc) {
        var rows = PP.Ledger.partyEntries(p.id).slice().reverse().slice(0, 8);
        new PP.Table($('#ptx'), { rows: rows, pageSize: 0, empty: { icon: 'receipt', title: 'No transactions yet', text: 'Slips, payments and receipts for this party will appear here.' }, columns: [
          { label: 'Date', render: function (e) { return PP.fmt.date(e.date); } },
          { label: 'Reference', primary: true, render: function (e) { var l = PP.Ledger.sourceLink(e); return l ? '<a class="pp-num" href="' + PP.url(l) + '">' + PP.esc(e.ref) + '</a>' : PP.esc(e.ref); } },
          { label: 'Type', render: function (e) { return PP.ENTRY_TYPES[e.type].label; } },
          { label: 'Debit', cls: 'text-end pp-num', render: function (e) { return PP.fmt.amt(e.partyDebit); } },
          { label: 'Credit', cls: 'text-end pp-num', render: function (e) { return PP.fmt.amt(e.partyCredit); } }
        ] }).render();
      }
      var slips = DB.where('slips', function (s) { return s.partyId === p.id; }).sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); });
      var t = new PP.Table($('#pslips'), { rows: slips, pageSize: 5, empty: { icon: 'truck', title: 'No weighing slips', text: 'Slips recorded for this party will appear here.' }, columns: [
        { label: 'Slip No.', primary: true, render: function (s) { return PP.Auth.can('slips.view') ? '<a class="pp-num" href="' + PP.url('weighbridge/slip-details.html?id=' + s.id) + '">' + PP.esc(s.slipNo) + '</a>' : PP.esc(s.slipNo); } },
        { label: 'Date', render: function (s) { return PP.fmt.date(s.date); } },
        { label: 'Category', render: function (s) { var c = DB.get('categories', s.categoryId); return c ? PP.esc(c.name) : ''; } },
        { label: 'Net Weight', cls: 'text-end pp-num', render: function (s) { return PP.fmt.kg(s.net); } },
        { label: 'Net Rate', cls: 'text-end pp-num', render: function (s) { return s.scenario ? PP.fmt.money(s.netRate) : '—'; } },
        { label: 'Status', render: function (s) { return s.status === 'Void' ? PP.statusBadge('Void') : ''; } }
      ] });
      t.render();
    }, 0);
    return html;
  }

  /* ---------------------------------------------------------------- labour details + statement */
  function labourView(l) {
    var canAcc = PP.Auth.can('accounts.view'), canEntry = PP.Auth.can('accounts.manage');
    var dep = DB.get('departments', l.departmentId) || {};
    var html = '<div class="row g-3"><div class="col-lg-4"><div class="card pp-card h-100"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-person-workspace"></i></span><h2>Basic information</h2></div><div class="card-body"><dl class="pp-dl">' +
      '<dt>Name</dt><dd>' + PP.esc(l.name) + '</dd><dt>Department</dt><dd>' + PP.esc(dep.name) + '</dd><dt>Phone</dt><dd>' + (PP.esc(l.phone) || '—') + '</dd>' +
      '<dt>Opening</dt><dd>' + PP.fmt.money(l.openingBalance) + ' ' + PP.esc(l.openingType) + '<br><span class="small text-muted">' + PP.fmt.date(l.openingDate) + '</span></dd><dt>Status</dt><dd>' + PP.statusBadge(l.status) + '</dd></dl>' +
      (canEntry ? '<div class="d-grid gap-2 mt-3">' +
        '<a class="btn btn-primary" href="' + PP.url('accounts/income-expenses.html?action=labour&type=Wages&labour=' + l.id) + '"><i class="bi bi-cash-stack"></i> Enter wages</a>' +
        '<a class="btn btn-light border" href="' + PP.url('accounts/income-expenses.html?action=labour&type=Advance&labour=' + l.id) + '"><i class="bi bi-arrow-up-right-circle"></i> Give advance</a>' +
        '<a class="btn btn-light border" href="' + PP.url('accounts/income-expenses.html?action=labour&type=Settlement&labour=' + l.id) + '"><i class="bi bi-check2-circle"></i> Pay pending wages</a></div>' : '') +
      '</div></div></div><div class="col-lg-8">';
    if (canAcc) {
      html += '<div id="labSummary" class="mb-3"></div><div id="labPrintHead"></div><div class="card pp-card"><div class="card-header"><h2 class="me-auto">Statement</h2>' +
        '<div class="pp-toolbar"><div><label class="form-label" for="lfrom">From</label><input class="form-control" type="date" id="lfrom"></div><div><label class="form-label" for="lto">To</label><input class="form-control" type="date" id="lto"></div>' +
        '<div class="d-flex gap-2 align-items-end"><button class="btn btn-light border" type="button" id="labCsv"><i class="bi bi-download"></i> CSV</button><button class="btn btn-light border" type="button" id="labPrint"><i class="bi bi-printer"></i> Print</button></div></div></div><div id="labTbl"></div></div>';
    } else {
      html += '<div class="card pp-card">' + PP.emptyHtml({ icon: 'lock', title: 'Statement needs accounts access' }) + '</div>';
    }
    html += '</div></div>';
    if (canAcc) setTimeout(function () { renderLabourStatement(l); $('#lfrom, #lto').on('change', function () { renderLabourStatement(l); }); $('#labPrint').on('click', function () { window.print(); }); }, 0);
    return html;
  }

  function renderLabourStatement(l) {
    var from = $('#lfrom').val(), to = $('#lto').val();
    var all = PP.Ledger.labourEntries(l.id), bf = PP.Ledger.labourOpening(l), bal, rows = [], dr = 0, cr = 0, wages = 0, adv = 0, paid = 0;
    all.forEach(function (e) { if (from && e.date < from) bf += e.labourDebit - e.labourCredit; });
    bal = bf;
    all.forEach(function (e) {
      if ((from && e.date < from) || (to && e.date > to)) return;
      bal += e.labourDebit - e.labourCredit; dr += e.labourDebit; cr += e.labourCredit;
      wages += e.labourCredit;
      if (e.type === 'ADVANCE') adv += e.labourDebit; else paid += e.labourDebit;
      rows.push({ e: e, bal: PP.round2(bal) });
    });
    var cur = PP.Ledger.labourBalance(l.id);
    $('#labSummary').html('<div class="pp-kv-strip"><div><div class="k">Current balance</div><div class="v">' + PP.labourBalanceHtml(cur) + '</div></div>' +
      '<div><div class="k">Wages earned</div><div class="v">' + PP.fmt.money(wages) + '</div></div><div><div class="k">Wages paid</div><div class="v">' + PP.fmt.money(paid) + '</div></div>' +
      '<div><div class="k">Advances given</div><div class="v">' + PP.fmt.money(adv) + '</div></div></div>');
    var own = PP.Gst.ownCompany();
    $('#labPrintHead').html('<div class="print-only mb-2"><b>' + PP.esc(own.name || 'PlywoodPro') + '</b> · Labour statement · ' + PP.esc(l.name) + ' (' + PP.esc((DB.get('departments', l.departmentId) || {}).name) + ')' + (from || to ? ' · ' + (from ? PP.fmt.date(from) : '…') + ' to ' + (to ? PP.fmt.date(to) : 'today') : '') + '</div>');
    $('#labTbl').html('<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0"><thead><tr><th>Date</th><th>Reference</th><th>Type</th><th>Details</th><th class="text-end">Paid / Advance (Dr)</th><th class="text-end">Wages earned (Cr)</th><th class="text-end">Balance</th></tr></thead><tbody>' +
      '<tr class="row-opening"><td data-label="Date">' + PP.fmt.date(from || l.openingDate) + '</td><td class="td-primary">' + (from && from > l.openingDate ? 'Balance brought forward' : 'Opening balance') + '</td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="td-empty-mobile"></td><td class="text-end pp-num fw-semibold" data-label="Balance">' + PP.labourBalanceHtml(bf) + '</td></tr>' +
      rows.map(function (r) {
        var e = r.e;
        return '<tr><td data-label="Date" class="text-nowrap">' + PP.fmt.date(e.date) + '</td><td class="td-primary"><a class="pp-num" href="' + PP.url(PP.Ledger.sourceLink(e)) + '">' + PP.esc(e.ref) + '</a></td>' +
          '<td data-label="Type"><span class="pp-type-badge text-bg-' + PP.ENTRY_TYPES[e.type].cls + '">' + PP.ENTRY_TYPES[e.type].label + '</span></td><td data-label="Details" class="small">' + PP.esc(e.description) + '</td>' +
          '<td data-label="Paid / Advance" class="text-end pp-num pp-amount-dr">' + PP.fmt.amt(e.labourDebit) + '</td><td data-label="Wages earned" class="text-end pp-num pp-amount-cr">' + PP.fmt.amt(e.labourCredit) + '</td>' +
          '<td data-label="Balance" class="text-end pp-num fw-semibold">' + PP.labourBalanceHtml(r.bal) + '</td></tr>';
      }).join('') + (rows.length ? '' : '<tr><td colspan="7" class="text-center text-muted py-4">No wages, advances or payments in this period.</td></tr>') +
      '</tbody><tfoot><tr><td colspan="4" class="td-primary">Closing balance</td><td class="text-end pp-num" data-label="Total Dr">' + PP.fmt.money(dr) + '</td><td class="text-end pp-num" data-label="Total Cr">' + PP.fmt.money(cr) + '</td><td class="text-end pp-num" data-label="Closing">' + PP.labourBalanceHtml(bal) + '</td></tr></tfoot></table></div>' +
      '<div class="pp-table-count">Balance shown as <b>Advance</b> (labour owes us) or <b>Wages due</b> (we owe the labour).</div>');
    $('#labCsv').off('click').on('click', function () {
      PP.downloadCsv('labour-statement-' + l.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '.csv', ['Date', 'Reference', 'Type', 'Details', 'Paid/Advance', 'Wages earned', 'Balance'],
        rows.map(function (r) { return [r.e.date, r.e.ref, PP.ENTRY_TYPES[r.e.type].label, r.e.description, r.e.labourDebit || '', r.e.labourCredit || '', PP.labourBalanceText(r.bal)]; }));
    });
  }

  /* ---------------------------------------------------------------- generic page */
  PP.pages.masters = {
    init: function () {
      var cfg = ENTITIES[document.body.getAttribute('data-entity')];
      var action = PP.qs('action'), id = PP.qs('id');
      if (action === 'new') formView(cfg);
      else if (action === 'edit') formView(cfg, id);
      else if (id) detailView(cfg, id);
      else listView(cfg);
    }
  };

  /* ---------------------------------------------------------------- categories */
  PP.pages.categories = {
    init: function () {
      var a = PP.qs('action');
      if (a === 'new-category' || a === 'edit-category') this.categoryForm(PP.qs('id'));
      else if (a === 'new-sub' || a === 'edit-sub') this.subForm(PP.qs('id'), PP.qs('cat'));
      else this.list();
    },
    list: function () {
      var can = PP.Auth.can('masters.manage');
      var $p = $('#pp-page');
      $p.html(PP.pageHeader({
        title: 'Category & Subcategory', crumbs: [{ label: 'Masters' }, { label: 'Category & Subcategory' }],
        subtitle: 'One level of subcategory only. System categories (Wood, Unsize, Waste, Core, Veneer, Plywood, Resin) cannot be deleted. Subcategories use their category\'s HSN code and GST rate unless they have their own (marked “own”).',
        actions: can ? '<a class="btn btn-primary" href="?action=new-category"><i class="bi bi-plus-lg"></i> Add Category</a>' : ''
      }));
      $p.append('<div class="card pp-card mb-3"><div class="card-body py-2"><div class="pp-toolbar"><div class="pp-grow"><label class="form-label" for="q">Search</label><div class="pp-search"><i class="bi bi-search"></i><input class="form-control" id="q" type="search" placeholder="Search categories or subcategories…"></div></div>' +
        '<div><label class="form-label" for="flt_status">Status</label><select class="form-select" id="flt_status"><option value="">All</option><option>Active</option><option>Inactive</option></select></div></div></div></div><div class="row g-3" id="catGrid"></div>');
      function render() {
        var q = $('#q').val().trim(), st = $('#flt_status').val();
        var cats = DB.all('categories').sort(function (a, b) { return (a.sort || 99) - (b.sort || 99) || a.name.localeCompare(b.name); });
        var html = cats.map(function (c) {
          var subs = DB.where('subcategories', function (s) { return s.categoryId === c.id; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
          var catMatch = PP.matches(q, [c.name]);
          var shownSubs = subs.filter(function (s) { return (!st || s.status === st) && (catMatch || PP.matches(q, [s.name])); });
          if (!catMatch && !shownSubs.length) return '';
          if (st && c.status !== st && !shownSubs.length) return '';
          var used = slipsUsing('categoryId', c.id);
          return '<div class="col-md-6 col-xl-4"><div class="card pp-card h-100 pp-cat-card"><div class="card-header">' +
            '<span class="pp-section-icon"><i class="bi bi-tag"></i></span><h2 class="me-auto">' + PP.esc(c.name) + '</h2>' +
            '<span class="badge text-bg-light pp-badge pp-num" title="HSN code">HSN ' + (PP.esc(c.hsn) || '—') + '</span><span class="badge text-bg-light pp-badge" title="Default GST on purchases">GST ' + (c.gstRate || 0) + '%</span>' +
            (c.system ? '<span class="badge text-bg-light pp-badge" title="System default category"><i class="bi bi-lock-fill me-1"></i>System</span>' : '') + PP.statusBadge(c.status) + '</div>' +
            '<ul class="list-group list-group-flush">' + (shownSubs.length ? shownSubs.map(function (s) {
              var tx = PP.itemTax(c.id, s.id);
              var taxLine = '<span class="d-block small text-muted pp-num">HSN ' + (PP.esc(tx.hsn) || '—') + (s.ownHsn ? ' <span class="badge text-bg-warning pp-badge" title="Own HSN, not the category\'s">own</span>' : '') +
                ' · GST ' + tx.gstRate + '%' + (s.ownGst ? ' <span class="badge text-bg-warning pp-badge" title="Own GST rate, not the category\'s">own</span>' : '') + '</span>';
              return '<li class="list-group-item"><span>' + PP.esc(s.name) + (s.status !== 'Active' ? ' <span class="badge text-bg-secondary pp-badge">Inactive</span>' : '') + taxLine + '</span>' +
                (can ? '<span class="d-flex gap-1"><a class="btn btn-sm btn-light btn-icon" href="?action=edit-sub&id=' + s.id + '" aria-label="Edit ' + PP.esc(s.name) + '"><i class="bi bi-pencil"></i></a>' +
                  '<button class="btn btn-sm btn-light btn-icon text-danger js-del-sub" data-id="' + s.id + '" aria-label="Delete ' + PP.esc(s.name) + '"><i class="bi bi-trash"></i></button></span>' : '') + '</li>';
            }).join('') : '<li class="list-group-item text-muted small">No subcategories' + (subs.length ? ' match' : '') + '</li>') + '</ul>' +
            '<div class="card-body border-top py-2 d-flex flex-wrap gap-2 align-items-center"><span class="small text-muted me-auto">' + used + ' slip' + (used === 1 ? '' : 's') + '</span>' +
            (can ? '<a class="btn btn-sm btn-light" href="?action=new-sub&cat=' + c.id + '"><i class="bi bi-plus"></i> Subcategory</a><a class="btn btn-sm btn-light" href="?action=edit-category&id=' + c.id + '"><i class="bi bi-pencil"></i> Edit</a>' +
              (!c.system ? '<button class="btn btn-sm btn-light text-danger js-del-cat" data-id="' + c.id + '"><i class="bi bi-trash"></i> Delete</button>' : '') : '') +
            '</div></div></div>';
        }).join('');
        $('#catGrid').html(html || '<div class="col-12"><div class="card pp-card">' + PP.emptyHtml({ icon: 'tags', title: 'Nothing matches', text: 'Try a different search.' }) + '</div></div>');
      }
      $p.on('input change', '#q, #flt_status', render);
      $p.on('click', '.js-del-cat', function () {
        var c = DB.get('categories', $(this).data('id'));
        if (!PP.Auth.check('masters.manage', 'delete categories')) return;
        if (c.system) { PP.toast('System default categories cannot be deleted.', 'danger'); return; }
        if (slipsUsing('categoryId', c.id)) { PP.toast('This category is used on weighing slips. Mark it Inactive instead.', 'warning'); return; }
        PP.confirmInline($(this), { text: 'Delete category and its subcategories?', onConfirm: function () {
          DB.saveAll('subcategories', DB.where('subcategories', function (s) { return s.categoryId !== c.id; }));
          DB.remove('categories', c.id);
          PP.toast('Category deleted.'); render();
        } });
      });
      $p.on('click', '.js-del-sub', function () {
        var s = DB.get('subcategories', $(this).data('id'));
        if (!PP.Auth.check('masters.manage', 'delete subcategories')) return;
        if (slipsUsing('subcategoryId', s.id)) { PP.toast('This subcategory is used on weighing slips. Mark it Inactive instead.', 'warning'); return; }
        PP.confirmInline($(this), { text: 'Delete?', yes: 'Delete', onConfirm: function () { DB.remove('subcategories', s.id); PP.toast('Subcategory deleted.'); render(); } });
      });
      render();
    },
    categoryForm: function (id) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('masters.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      var c = id ? DB.get('categories', id) : null;
      var title = c ? 'Edit Category' : 'Add Category';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Masters' }, { label: 'Category & Subcategory', href: 'masters/categories.html' }, { label: title }] }));
      $p.append('<form id="catForm" class="pp-form-narrow" novalidate><div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'name', label: 'Category Name', required: true, readonly: c && c.system, placeholder: 'e.g. Veneer',
          help: c && c.system ? 'System default — the name is fixed because weighing-slip calculations depend on it.' : '' }, c && c.name) +
        PP.field(STATUS, c && c.status) +
        PP.field({ name: 'hsn', label: 'HSN code', placeholder: 'e.g. 4403', attrs: ' inputmode="numeric" maxlength="8" autocomplete="off"', help: '4, 6 or 8 digits.' }, c ? c.hsn : '') +
        PP.field({ name: 'gstRate', label: 'Default GST % on purchases', type: 'select', required: true, placeholderOption: false,
          options: PP.gstRateOptions(c ? c.gstRate || 0 : 18), help: 'Used on own-company purchase slips when the supplier has a GSTIN. Confirm rates with your accountant.' }, String(c ? c.gstRate || 0 : 18)) +
        (c ? (function () {
          var subs = DB.where('subcategories', function (s) { return s.categoryId === c.id; });
          var follow = subs.filter(function (s) { return !s.ownHsn || !s.ownGst; }).length;
          return subs.length ? '<div class="col-12"><div class="alert alert-light border small mb-0"><i class="bi bi-diagram-2 me-1"></i>' + follow + ' of ' + subs.length + ' subcategories follow this category\'s HSN and/or GST, so they change with it. Subcategories with their own values keep them.</div></div>' : '';
        })() : '') +
        '<div class="col-12"><div class="form-text"><i class="bi bi-info-circle me-1"></i>System default: <b>' + (c && c.system ? 'Yes' : 'No') + '</b></div></div>' +
        '</div></div></div><div class="pp-form-actions"><a class="btn btn-light" href="?">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save category</button></div></form>');
      $('#catForm').validate({
        rules: { name: { required: true, maxlength: 40, unique: { coll: 'categories', field: 'name', exceptId: id, message: 'This category already exists.' } }, hsn: { hsn: true } },
        submitHandler: function () {
          if (!PP.Auth.check('masters.manage', 'save categories')) return false;
          var d = PP.formData($('#catForm'));
          if (c) DB.update('categories', c.id, { name: c.system ? c.name : d.name, status: d.status, gstRate: Number(d.gstRate), hsn: d.hsn });
          else DB.insert('categories', { name: d.name, code: 'CUSTOM', system: false, status: d.status, gstRate: Number(d.gstRate), hsn: d.hsn, sort: 50 });
          PP.go('masters/categories.html', 'Category saved.');
          return false;
        }
      });
    },
    subForm: function (id, catId) {
      function logOptions(sel) {
        var wood = DB.all('categories').filter(function (c) { return c.code === 'WOOD'; })[0];
        return DB.where('subcategories', function (x) { return wood && x.categoryId === wood.id && (x.status === 'Active' || x.id === sel); })
          .sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (x) { return { value: x.id, label: x.name }; });
      }
      function thkOptions(sel) {
        return DB.where('thicknesses', function (t) { return t.status === 'Active' || t.id === sel; }).sort(function (a, b) { return a.mm - b.mm; })
          .map(function (t) { return { value: t.id, label: t.name }; });
      }
      var $p = $('#pp-page');
      if (!PP.Auth.can('masters.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      var s = id ? DB.get('subcategories', id) : null;
      var title = s ? 'Edit Subcategory' : 'Add Subcategory';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Masters' }, { label: 'Category & Subcategory', href: 'masters/categories.html' }, { label: title }] }));
      $p.append('<form id="subForm" class="pp-form-narrow" novalidate><div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'categoryId', label: 'Category', type: 'select', required: true, options: PP.options('categories', { include: s ? s.categoryId : catId }) }, s ? s.categoryId : catId) +
        '<div class="col-12" id="veneerSpec" hidden><div class="row g-3">' +
        PP.field({ name: 'logSubId', label: 'Log used', type: 'select', required: true, col: 'col-md-4', options: logOptions(s && s.logSubId), help: 'Wood subcategories' }, s && s.logSubId) +
        PP.field({ name: 'lengthFt', label: 'Length (feet)', type: 'number', required: true, col: 'col-md-4', min: 0.5, step: '0.5', placeholder: 'e.g. 3', attrs: ' inputmode="decimal"' }, s && s.lengthFt) +
        PP.field({ name: 'thicknessId', label: 'Thickness', type: 'select', required: true, col: 'col-md-4', options: thkOptions(s && s.thicknessId),
          help: '<a href="' + PP.url('masters/thicknesses.html?action=new') + '">Add a thickness</a>' }, s && s.thicknessId) +
        '</div></div>' +
        PP.field({ name: 'name', label: 'Subcategory Name', required: true, placeholder: 'e.g. Panji', help: '<span id="nameHelp"></span>' }, s && s.name) +
        PP.field(STATUS, s && s.status) +
        '<div class="col-12 pp-hint"><i class="bi bi-diagram-2 me-1"></i>Subcategories have one level only — they cannot have their own subcategories.</div>' +
        '</div></div></div>' +
        '<div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-percent"></i></span><h2>HSN &amp; GST</h2><span class="small text-muted ms-auto">Defaults come from the category</span></div><div class="card-body"><div class="row g-3">' +
        '<div class="col-md-6"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="sameHsn"' + (s && s.ownHsn ? '' : ' checked') + '><label class="form-check-label" for="sameHsn">Same HSN as category</label></div>' +
        '<div class="pp-field" data-field="hsn"><label class="form-label" for="f_hsn">HSN code</label><input class="form-control pp-num" id="f_hsn" name="hsn" inputmode="numeric" maxlength="8" autocomplete="off" placeholder="e.g. 4403"></div><div class="form-text" id="hsnNote"></div></div>' +
        '<div class="col-md-6"><div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="sameGst"' + (s && s.ownGst ? '' : ' checked') + '><label class="form-check-label" for="sameGst">Same GST rate as category</label></div>' +
        '<div class="pp-field" data-field="gstRate"><label class="form-label" for="f_gstRate">GST % on purchases</label><select class="form-select" id="f_gstRate" name="gstRate"></select></div><div class="form-text" id="gstNote"></div></div>' +
        '</div></div></div>' +
        '<div class="pp-form-actions"><a class="btn btn-light" href="?">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save subcategory</button></div></form>');
      var ownHsn = s && s.ownHsn ? s.hsn : '', ownGst = s && s.ownGst ? String(s.gstRate) : null;
      /* Veneer: name is built from log used + length + thickness, e.g. Jungle-3feet-1.5mm */
      function isVeneer() { var c = DB.get('categories', $('#f_categoryId').val()); return !!c && c.code === 'VENEER'; }
      function veneerName() {
        var log = DB.get('subcategories', $('#f_logSubId').val()), len = Number($('#f_lengthFt').val()), th = DB.get('thicknesses', $('#f_thicknessId').val());
        if (!log || !(len > 0) || !th) return '';
        return log.name + '-' + len + 'feet-' + Number(th.mm) + 'mm';
      }
      function syncVeneer() {
        var v = isVeneer();
        $('#veneerSpec').prop('hidden', !v);
        $('#veneerSpec').find('select, input').prop('disabled', !v);
        $('#f_name').prop('readonly', v);
        if (v) $('#f_name').val(veneerName()).attr('placeholder', 'Filled in from log, length and thickness');
        else $('#f_name').attr('placeholder', 'e.g. Panji');
        $('#nameHelp').text(v ? 'Created automatically, e.g. Jungle-3feet-1.5mm' : '');
      }
      $('#f_categoryId').on('change', function () { if (isVeneer() && !(s && s.logSubId)) $('#f_name').val(''); syncVeneer(); });
      $('#f_logSubId, #f_lengthFt, #f_thicknessId').on('input change', function () {
        syncVeneer();
        if ($('#f_name').val()) $('#subForm').validate().element('#f_name');
      });
      syncVeneer();
      function syncTax() {
        var cat = DB.get('categories', $('#f_categoryId').val()) || {};
        var sameH = $('#sameHsn').is(':checked'), sameG = $('#sameGst').is(':checked');
        var catGst = String(cat.gstRate || 0);
        var gstVal = sameG ? catGst : (ownGst !== null ? ownGst : catGst);
        $('#f_gstRate').html(PP.gstRateOptions(gstVal).map(function (o) { return '<option value="' + o.value + '"' + (o.value === gstVal ? ' selected' : '') + '>' + PP.esc(o.label) + '</option>'; }).join(''));
        $('#f_hsn').val(sameH ? cat.hsn || '' : ownHsn).prop('readonly', sameH);
        $('#f_gstRate').prop('disabled', sameG);
        $('#hsnNote').text(sameH ? 'Follows ' + (cat.name || 'the category') + (cat.hsn ? ' (' + cat.hsn + ')' : '') + ' — changes when the category changes.' : 'This subcategory\'s own HSN.');
        $('#gstNote').text(sameG ? 'Follows ' + (cat.name || 'the category') + ' (' + (cat.gstRate || 0) + '%) — changes when the category changes.' : 'This subcategory\'s own GST rate.');
      }
      $('#sameHsn, #sameGst').on('change', function () {
        if (!$('#sameHsn').is(':checked') && !ownHsn) ownHsn = $('#f_hsn').val();
        if (!$('#sameGst').is(':checked') && ownGst === null) ownGst = $('#f_gstRate').val();
        syncTax();
        if (!$('#sameHsn').is(':checked')) $('#f_hsn').trigger('focus');
      });
      $('#f_hsn').on('input', function () { if (!$('#sameHsn').is(':checked')) ownHsn = $(this).val(); });
      $('#f_gstRate').on('change', function () { if (!$('#sameGst').is(':checked')) ownGst = $(this).val(); });
      $('#f_categoryId').on('change', syncTax);
      syncTax();
      $('#subForm').validate({
        rules: {
          name: { required: true, maxlength: 40, unique: { coll: 'subcategories', field: 'name', exceptId: id, scope: function (r) { return r.categoryId === $('#f_categoryId').val(); }, message: 'This subcategory already exists under the selected category.' } },
          hsn: { hsn: true, required: function () { return !$('#sameHsn').is(':checked'); } },
          lengthFt: { required: true, number: true, positive: true, max: 20 }
        },
        messages: { name: { required: function () { return isVeneer() ? 'Choose the log used, length and thickness.' : 'This field is required.'; } }, hsn: { required: 'Enter this subcategory\'s HSN, or switch on “Same HSN as category”.' } },
        submitHandler: function () {
          if (!PP.Auth.check('masters.manage', 'save subcategories')) return false;
          var d = PP.formData($('#subForm'));
          var sameH = $('#sameHsn').is(':checked'), sameG = $('#sameGst').is(':checked');
          var rec = { categoryId: d.categoryId, name: d.name, status: d.status,
            ownHsn: !sameH, hsn: sameH ? '' : $('#f_hsn').val().trim(), ownGst: !sameG, gstRate: sameG ? null : Number($('#f_gstRate').val()),
            logSubId: null, lengthFt: null, thicknessId: null };
          if (isVeneer()) { rec.name = veneerName(); rec.logSubId = $('#f_logSubId').val(); rec.lengthFt = Number($('#f_lengthFt').val()); rec.thicknessId = $('#f_thicknessId').val(); }
          if (s) DB.update('subcategories', s.id, rec); else DB.insert('subcategories', rec);
          PP.go('masters/categories.html', 'Subcategory saved.');
          return false;
        }
      });
      $('#f_categoryId').on('change', function () { if ($('#f_name').val()) $('#subForm').validate().element('#f_name'); });
    }
  };

  /* ---------------------------------------------------------------- roles */
  PP.pages.roles = {
    init: function () {
      var can = PP.Auth.can('roles.manage');
      var roles = DB.all('roles');
      var $p = $('#pp-page');
      $p.html(PP.pageHeader({ title: 'Role Management', crumbs: [{ label: 'Masters' }, { label: 'Role Management' }],
        subtitle: 'What each role can see and do. Permissions are checked when an action runs, not only by hiding menus.' }));
      $p.append('<div class="row g-3 mb-3">' + roles.map(function (r) {
        var count = DB.where('employees', function (e) { return e.roleId === r.id && e.status === 'Active'; }).length;
        return '<div class="col-md-4"><div class="card pp-card h-100"><div class="card-body"><div class="d-flex align-items-center gap-2 mb-2"><span class="pp-section-icon"><i class="bi bi-shield' + (r.code === 'OWNER' ? '-fill-check' : r.code === 'ADMIN' ? '-check' : '') + '"></i></span>' +
          '<h2 class="h6 fw-bold mb-0">' + PP.esc(r.name) + '</h2><span class="badge text-bg-light pp-badge ms-auto">' + count + ' active user' + (count === 1 ? '' : 's') + '</span></div>' +
          '<p class="small text-muted mb-0">' + PP.esc(r.description) + '</p></div></div></div>';
      }).join('') + '</div>');
      var groups = [];
      PP.PERMISSIONS.forEach(function (p) { if (groups.indexOf(p.group) === -1) groups.push(p.group); });
      var rows = groups.map(function (g) {
        return '<tr class="row-total"><td colspan="' + (roles.length + 1) + '">' + g + '</td></tr>' + PP.PERMISSIONS.filter(function (p) { return p.group === g; }).map(function (p) {
          return '<tr><td>' + PP.esc(p.label) + (p.locked ? ' <i class="bi bi-lock text-muted" title="Owner only"></i>' : '') + '</td>' + roles.map(function (r) {
            var on = r.code === 'OWNER' || r.permissions.indexOf(p.key) !== -1;
            var disabled = !can || r.code === 'OWNER' || p.locked;
            return '<td class="text-center"><input class="form-check-input" type="checkbox" aria-label="' + PP.esc(r.name + ': ' + p.label) + '" data-role="' + r.id + '" data-perm="' + p.key + '"' + (on ? ' checked' : '') + (disabled ? ' disabled' : '') + '></td>';
          }).join('') + '</tr>';
        }).join('');
      }).join('');
      $p.append('<form id="roleForm"><div class="card pp-card"><div class="card-header"><span class="pp-section-icon"><i class="bi bi-grid-3x3-gap"></i></span><h2>Permission matrix</h2>' +
        '<span class="pp-legend ms-auto"><i class="bi bi-lock me-1"></i>Owner-only permissions cannot be granted to other roles</span></div>' +
        '<div class="table-responsive"><table class="table pp-perm-table mb-0"><thead><tr><th>Permission</th>' + roles.map(function (r) { return '<th class="text-center">' + PP.esc(r.name) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows + '</tbody></table></div></div>' +
        (can ? '<div class="pp-form-actions"><a class="btn btn-light" href="?">Discard changes</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save permissions</button></div>'
          : '<div class="alert alert-light border small mt-3"><i class="bi bi-eye me-1"></i>View only — only the Owner can modify role permissions.</div>') + '</form>');
      $('#roleForm').on('submit', function (e) {
        e.preventDefault();
        if (!PP.Auth.check('roles.manage', 'modify role permissions')) return;
        DB.all('roles').forEach(function (r) {
          if (r.code === 'OWNER') return;
          var perms = [];
          $('#roleForm input[data-role="' + r.id + '"]:checked').each(function () {
            var key = $(this).data('perm');
            var def = PP.PERMISSIONS.filter(function (p) { return p.key === key; })[0];
            if (def && !def.locked) perms.push(key);
          });
          DB.update('roles', r.id, { permissions: perms });
        });
        PP.go('masters/roles.html', 'Role permissions saved.');
      });
    }
  };
})(window.PP, jQuery);
