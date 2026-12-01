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

  /* ---------------------------------------------------------------- config */
  var ENTITIES = {
    parties: {
      title: 'Party Master', singular: 'Party', coll: 'parties', icon: 'people', perm: 'masters.manage',
      subtitle: 'Customers and suppliers. A party can be both.',
      fields: [
        { name: 'name', label: 'Party Name', placeholder: 'e.g. Joseph Mathew Timbers', required: true },
        { name: 'phone', label: 'Phone Number', type: 'tel', placeholder: '10-digit mobile, e.g. 9847012345', required: true },
        { name: 'type', label: 'Party Type', type: 'radio', options: ['Customer', 'Supplier', 'Both'], default: 'Supplier', required: true, col: 'col-md-6' },
        STATUS,
        { name: 'openingBalance', label: 'Opening Balance', type: 'money', default: '0', required: true, col: 'col-md-4', help: 'Enter 0 if nothing was outstanding.' },
        { name: 'openingType', label: 'Opening Balance Type', type: 'radio', options: ['Receivable', 'Payable'], default: 'Payable', required: true, col: 'col-md-4' },
        { name: 'openingDate', label: 'Opening Balance Date', type: 'date', required: true, col: 'col-md-4' },
        { name: 'address', label: 'Address', type: 'textarea', placeholder: 'Street, place, district – PIN', col: 'col-12', required: true }
      ],
      rules: function () {
        return {
          name: { required: true, minlength: 3, maxlength: 80, unique: { coll: 'parties', field: 'name', exceptId: currentId, message: 'A party with this name already exists.' } },
          phone: { required: true, phoneIN: true },
          openingBalance: { required: true, number: true, nonNegative: true }
        };
      },
      defaults: function () { return { openingDate: '20' + PP.financialYear().slice(0, 2) + '-04-01' }; },
      filters: [{ name: 'type', label: 'Party type', options: ['Customer', 'Supplier', 'Both'] }],
      search: function (r) { return [r.name, r.phone, r.address]; },
      columns: function () {
        var cols = [
          { label: 'Party', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a><div class="small text-muted d-none d-md-block">' + PP.esc(r.address) + '</div>'; } },
          { label: 'Phone', render: function (r) { return '<span class="pp-num">' + PP.esc(r.phone) + '</span>'; } },
          { label: 'Type', render: function (r) { return PP.esc(r.type); } }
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
        return { name: d.name, phone: d.phone, type: d.type, openingBalance: PP.round2(d.openingBalance), openingType: d.openingType, openingDate: d.openingDate, address: d.address, status: d.status };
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
      subtitle: 'Companies a load can be weighed for. Exactly one active record is marked as our own company — own-company slips are treated as purchases.',
      fields: [
        { name: 'name', label: 'Company Name', placeholder: 'e.g. Malabar Timber Traders', required: true },
        { name: 'phone', label: 'Phone Number', type: 'tel', placeholder: 'Mobile or landline with STD code', required: true },
        { name: 'isOwn', label: 'Is Own Company', type: 'radio', options: ['No', 'Yes'], default: 'No', required: true,
          help: 'Selecting the own company on a weighing slip treats the load as a purchase.' },
        STATUS,
        { name: 'address', label: 'Address', type: 'textarea', col: 'col-12', placeholder: 'Street, place, district – PIN', required: true }
      ],
      rules: function () {
        return {
          name: { required: true, minlength: 3, maxlength: 80, unique: { coll: 'companies', field: 'name', exceptId: currentId, message: 'A company with this name already exists.' } },
          phone: { required: true, phoneIN: true },
          isOwn: { custom: { fn: function () {
            var own = $('[name=isOwn]:checked').val() === 'Yes';
            var active = $('[name=status]:checked').val() === 'Active';
            if (!own || !active) return true;
            var other = DB.where('companies', function (c) { return c.isOwn && c.status === 'Active' && c.id !== currentId(); })[0];
            return other ? 'Only one active own company is allowed. "' + other.name + '" is already marked as own — mark it inactive or "No" first.' : true;
          } } }
        };
      },
      search: function (r) { return [r.name, r.phone, r.address]; },
      filters: [{ name: 'isOwn', label: 'Ownership', options: [{ value: 'yes', label: 'Own company' }, { value: 'no', label: 'External' }],
        test: function (r, v) { return v === 'yes' ? r.isOwn : !r.isOwn; } }],
      columns: function () {
        return [
          { label: 'Company', primary: true, render: function (r) { return '<a class="fw-semibold" href="?id=' + r.id + '">' + PP.esc(r.name) + '</a>' + (r.isOwn ? ' <span class="badge text-bg-primary pp-badge ms-1">Own company</span>' : ''); } },
          { label: 'Phone', render: function (r) { return '<span class="pp-num">' + PP.esc(r.phone) + '</span>'; } },
          { label: 'Address', render: function (r) { return '<span class="small">' + PP.esc(r.address) + '</span>'; } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      toForm: function (r) { return $.extend({}, r, { isOwn: r.isOwn ? 'Yes' : 'No' }); },
      toRecord: function (d) { return { name: d.name, phone: d.phone, isOwn: d.isOwn === 'Yes', address: d.address, status: d.status }; },
      inUse: function (id) { return slipsUsing('companyId', id); },
      viewRows: function (r) { return [['Company Name', PP.esc(r.name)], ['Phone', PP.esc(r.phone)], ['Own Company', r.isOwn ? 'Yes — slips are treated as purchases' : 'No'], ['Address', PP.esc(r.address)], ['Status', PP.statusBadge(r.status)], ['Weighing slips', slipsUsing('companyId', r.id)]]; }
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
          STATUS
        ];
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
          { label: 'Phone', render: function (r) { return '<span class="pp-num">' + PP.esc(r.phone) + '</span>'; } },
          { label: 'Status', render: function (r) { return PP.statusBadge(r.status); } }
        ];
      },
      toForm: function (r) { return $.extend({}, r, { password: '', password2: '' }); },
      toRecord: function (d, existing) {
        var rec = { name: d.name, phone: d.phone, username: d.username.toLowerCase(), roleId: d.roleId, status: d.status };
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
          ['Password', '<span class="text-muted">Hidden</span>'], ['Role', ro ? PP.esc(ro.name) : '—'], ['Status', PP.statusBadge(r.status)],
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
      }).sort(function (a, b) { return String(a.name || a.number).localeCompare(String(b.name || b.number)); });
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
    $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Masters' }, { label: cfg.title, href: 'masters/' + cfg.coll + '.html' }, { label: title }] }));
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
        if (!PP.Auth.check(cfg.perm, 'save ' + cfg.singular.toLowerCase() + ' records')) return false;
        var d = PP.formData($form);
        var out = cfg.toRecord(d, rec);
        var saved;
        if (rec) saved = DB.update(cfg.coll, rec.id, out);
        else saved = DB.insert(cfg.coll, out);
        if (cfg.afterSave) cfg.afterSave(saved);
        PP.go('masters/' + cfg.coll + '.html?id=' + saved.id, cfg.singular + (rec ? ' updated.' : ' created.'));
        return false;
      }
    });
    // re-validate dependent rules
    $form.on('change', '[name=status]', function () { if ($('[name=isOwn]').length) $form.validate().element('[name=isOwn]:first'); });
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
      if (cfg.coll === 'companies' && next === 'Active' && rec.isOwn) {
        var other = DB.where('companies', function (c) { return c.isOwn && c.status === 'Active' && c.id !== rec.id; })[0];
        if (other) { PP.toast('"' + other.name + '" is already the active own company.', 'danger'); return; }
      }
      if (cfg.coll === 'employees' && next === 'Inactive') {
        var ro = DB.get('roles', rec.roleId);
        if (ro && ro.code === 'OWNER' && !DB.where('employees', function (e) { return e.id !== rec.id && e.roleId === rec.roleId && e.status === 'Active'; }).length) {
          PP.toast('At least one active Owner is required.', 'danger'); return;
        }
      }
      DB.update(cfg.coll, rec.id, { status: next });
      PP.go('masters/' + cfg.coll + '.html?id=' + rec.id, cfg.singular + ' marked ' + next.toLowerCase() + '.');
    });
    $('#delRec').on('click', function () {
      var $b = $(this);
      if (!PP.Auth.check(cfg.perm, 'delete records')) return;
      var used = cfg.inUse ? cfg.inUse(rec.id) : 0;
      if (used) { PP.toast('This ' + cfg.singular.toLowerCase() + ' is used in ' + used + ' transaction(s) and cannot be deleted. Mark it Inactive instead.', 'warning'); return; }
      var can = cfg.canDelete ? cfg.canDelete(rec) : true;
      if (can !== true) { PP.toast(can, 'danger'); return; }
      PP.confirmInline($b, { text: 'Delete permanently?', onConfirm: function () {
        if (!PP.Auth.check(cfg.perm, 'delete records')) return;
        DB.remove(cfg.coll, rec.id);
        PP.go('masters/' + cfg.coll + '.html', cfg.singular + ' deleted.');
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
      crumbs: [{ label: 'Masters' }, { label: cfg.title, href: 'masters/' + cfg.coll + '.html' }, { label: name }],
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
        subtitle: 'One level of subcategory only. The six system categories cannot be deleted.',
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
            (c.system ? '<span class="badge text-bg-light pp-badge" title="System default category"><i class="bi bi-lock-fill me-1"></i>System</span>' : '') + PP.statusBadge(c.status) + '</div>' +
            '<ul class="list-group list-group-flush">' + (shownSubs.length ? shownSubs.map(function (s) {
              return '<li class="list-group-item"><span>' + PP.esc(s.name) + (s.status !== 'Active' ? ' <span class="badge text-bg-secondary pp-badge">Inactive</span>' : '') + '</span>' +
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
        '<div class="col-12"><div class="form-text"><i class="bi bi-info-circle me-1"></i>System default: <b>' + (c && c.system ? 'Yes' : 'No') + '</b></div></div>' +
        '</div></div></div><div class="pp-form-actions"><a class="btn btn-light" href="?">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save category</button></div></form>');
      $('#catForm').validate({
        rules: { name: { required: true, maxlength: 40, unique: { coll: 'categories', field: 'name', exceptId: id, message: 'This category already exists.' } } },
        submitHandler: function () {
          if (!PP.Auth.check('masters.manage', 'save categories')) return false;
          var d = PP.formData($('#catForm'));
          if (c) DB.update('categories', c.id, { name: c.system ? c.name : d.name, status: d.status });
          else DB.insert('categories', { name: d.name, code: 'CUSTOM', system: false, status: d.status, sort: 50 });
          PP.go('masters/categories.html', 'Category saved.');
          return false;
        }
      });
    },
    subForm: function (id, catId) {
      var $p = $('#pp-page');
      if (!PP.Auth.can('masters.manage')) { $p.html(PP.accessDeniedHtml()); return; }
      var s = id ? DB.get('subcategories', id) : null;
      var title = s ? 'Edit Subcategory' : 'Add Subcategory';
      $p.html(PP.pageHeader({ title: title, crumbs: [{ label: 'Masters' }, { label: 'Category & Subcategory', href: 'masters/categories.html' }, { label: title }] }));
      $p.append('<form id="subForm" class="pp-form-narrow" novalidate><div class="card pp-card"><div class="card-body"><div class="row g-3">' +
        PP.field({ name: 'categoryId', label: 'Category', type: 'select', required: true, options: PP.options('categories', { include: s ? s.categoryId : catId }) }, s ? s.categoryId : catId) +
        PP.field({ name: 'name', label: 'Subcategory Name', required: true, placeholder: 'e.g. Panji' }, s && s.name) +
        PP.field(STATUS, s && s.status) +
        '<div class="col-12 pp-hint"><i class="bi bi-diagram-2 me-1"></i>Subcategories have one level only — they cannot have their own subcategories.</div>' +
        '</div></div></div><div class="pp-form-actions"><a class="btn btn-light" href="?">Cancel</a><button class="btn btn-primary" type="submit"><i class="bi bi-check2"></i> Save subcategory</button></div></form>');
      $('#subForm').validate({
        rules: { name: { required: true, maxlength: 40, unique: { coll: 'subcategories', field: 'name', exceptId: id, scope: function (r) { return r.categoryId === $('#f_categoryId').val(); }, message: 'This subcategory already exists under the selected category.' } } },
        submitHandler: function () {
          if (!PP.Auth.check('masters.manage', 'save subcategories')) return false;
          var d = PP.formData($('#subForm'));
          var rec = { categoryId: d.categoryId, name: d.name, status: d.status };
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
