/* ==========================================================================
   PlywoodPro – auth.js
   Simulated login + role-based permissions.
   Prototype only: credentials live in LocalStorage in plain text so the
   demo works offline. The real build must authenticate on the server
   (Django auth, hashed passwords) and enforce permissions there too.
   ========================================================================== */
window.PP = window.PP || {};

(function (PP) {
  'use strict';

  var SESSION_KEY = 'pp_session';

  /** Every permission the UI checks. `locked` ones are Owner-only. */
  PP.PERMISSIONS = [
    { group: 'General', key: 'dashboard.view', label: 'View dashboard' },
    { group: 'Masters', key: 'masters.view', label: 'View master records' },
    { group: 'Masters', key: 'masters.manage', label: 'Create, edit and delete master records' },
    { group: 'Masters', key: 'employees.manage', label: 'Manage employees and logins', locked: true },
    { group: 'Masters', key: 'roles.manage', label: 'Modify role permissions', locked: true },
    { group: 'Weighbridge', key: 'slips.view', label: 'View weighing slips' },
    { group: 'Weighbridge', key: 'slips.create', label: 'Create weighing slips' },
    { group: 'Weighbridge', key: 'slips.edit', label: 'Edit saved weighing slips' },
    { group: 'Weighbridge', key: 'slips.delete', label: 'Delete (void) weighing slips' },
    { group: 'Inventory', key: 'stock.view', label: 'View stock summary and movement' },
    { group: 'Inventory', key: 'stock.manage', label: 'Record stock adjustments' },
    { group: 'Production', key: 'production.view', label: 'View production and BOMs' },
    { group: 'Production', key: 'production.manage', label: 'Record production and edit BOMs' },
    { group: 'Production', key: 'production.calibrate', label: 'Approve yard stock checks and change BOM ratios' },
    { group: 'Sales & Purchase', key: 'sales.view', label: 'View sales invoices' },
    { group: 'Sales & Purchase', key: 'sales.manage', label: 'Create, edit and delete sales invoices' },
    { group: 'Sales & Purchase', key: 'purchase.view', label: 'View purchases' },
    { group: 'Sales & Purchase', key: 'purchase.manage', label: 'Create, edit and delete purchases' },
    { group: 'Accounts', key: 'accounts.view', label: 'View accounts, statements and balances' },
    { group: 'Accounts', key: 'accounts.manage', label: 'Enter payments, receipts, income, expenses and banks' },
    { group: 'System', key: 'system.reset', label: 'Reset demo data', locked: true }
  ];

  PP.Auth = {
    login: function (username, password) {
      var u = String(username || '').trim().toLowerCase();
      var emp = PP.DB.all('employees').filter(function (e) {
        return e.username.toLowerCase() === u;
      })[0];
      if (!emp || emp.password !== password) return { ok: false, message: 'Incorrect username or password.' };
      if (emp.status !== 'Active') return { ok: false, message: 'This employee account is inactive. Contact the owner.' };
      var role = PP.DB.get('roles', emp.roleId);
      if (!role || role.status === 'Inactive') return { ok: false, message: 'No active role is assigned to this account.' };
      var companies = PP.Company.all().filter(function (c) { return PP.Auth.hasCompany(c.id, emp); });
      if (!companies.length) return { ok: false, message: 'Your account has not been given access to any company. Contact the owner.' };
      localStorage.setItem(SESSION_KEY, JSON.stringify({ empId: emp.id, at: new Date().toISOString() }));
      return { ok: true, employee: emp };
    },
    logout: function () { localStorage.removeItem(SESSION_KEY); },

    /* ----- company access -----
       Owners always reach every own company. Other employees have
       companyAccess 'all' (every own company, including ones added later)
       or 'selected' with a list of companyIds. */
    hasCompany: function (companyId, emp) {
      emp = emp || PP.Auth.user();
      if (!emp) return true; // login page, sample data
      var role = PP.DB.get('roles', emp.roleId);
      if (role && role.code === 'OWNER') return true;
      if (emp.companyAccess !== 'selected') return true;
      return (emp.companyIds || []).indexOf(companyId) !== -1;
    },
    companyAccessText: function (emp) {
      var role = PP.DB.get('roles', emp.roleId);
      if ((role && role.code === 'OWNER') || emp.companyAccess !== 'selected') return 'All companies';
      var names = (emp.companyIds || []).map(function (id) { var c = PP.DB.get('companies', id); return c ? c.name : null; }).filter(Boolean);
      return names.length ? names.join(', ') : 'No company';
    },
    session: function () {
      try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch (e) { return null; }
    },
    user: function () {
      var s = PP.Auth.session();
      if (!s) return null;
      var emp = PP.DB.get('employees', s.empId);
      if (!emp || emp.status !== 'Active') return null;
      return emp;
    },
    role: function () {
      var u = PP.Auth.user();
      return u ? PP.DB.get('roles', u.roleId) : null;
    },
    isOwner: function () {
      var r = PP.Auth.role();
      return !!(r && r.code === 'OWNER');
    },
    can: function (perm) {
      var r = PP.Auth.role();
      if (!r) return false;
      if (r.code === 'OWNER') return true;
      return (r.permissions || []).indexOf(perm) !== -1;
    },
    /**
     * Guard for actions: checks the permission at the moment the action
     * runs (not just when the button was drawn). Returns true if allowed.
     */
    check: function (perm, what) {
      if (PP.Auth.can(perm)) return true;
      PP.toast('You do not have permission to ' + (what || 'do this') + '.', 'danger');
      return false;
    }
  };
})(window.PP);

/* ---------- login page ---------- */
(function (PP, $) {
  'use strict';
  PP.pages = PP.pages || {};
  PP.pages.login = {
    init: function () {
      if (PP.Auth.user()) { location.replace(PP.url('index.html')); return; }
      var demo = [
        { u: 'owner', p: 'owner123', r: 'Owner', n: 'Anil Varghese', i: 'person-gear' },
        { u: 'admin', p: 'admin123', r: 'Admin', n: 'Fathima Nazar', i: 'person-check' },
        { u: 'weigh', p: 'weigh123', r: 'Weighbridge User', n: 'Bijo Paul · Plywoods only', i: 'truck' },
        { u: 'shaji', p: 'admin123', r: 'Admin (one company)', n: 'Shaji Thomas · Veneers & Boards only', i: 'building' },
        { u: 'ramesh', p: 'weigh123', r: 'Weighbridge User (two companies)', n: 'Ramesh Kumar · both companies', i: 'buildings' }
      ];
      $('#demoUsers').html(demo.map(function (d) {
        return '<button type="button" class="btn btn-light border pp-demo-user" data-u="' + d.u + '" data-p="' + d.p + '">' +
          '<i class="bi bi-' + d.i + ' text-primary fs-5"></i><span class="lh-sm"><span class="d-block fw-semibold small">' + d.r + '</span>' +
          '<span class="d-block text-muted" style="font-size:.75rem">' + d.n + ' · ' + d.u + ' / ' + d.p + '</span></span></button>';
      }).join(''));
      $('#demoUsers').on('click', '.pp-demo-user', function () {
        $('#username').val($(this).data('u'));
        $('#password').val($(this).data('p'));
        $('#loginForm').valid();
        $('#loginForm button[type=submit]').trigger('focus');
      });
      $('#togglePwd').on('click', function () {
        var $p = $('#password'), show = $p.attr('type') === 'password';
        $p.attr('type', show ? 'text' : 'password');
        $(this).find('i').toggleClass('bi-eye bi-eye-slash');
        $(this).attr('aria-label', show ? 'Hide password' : 'Show password');
      });
      $('#loginForm').validate({
        messages: { username: 'Enter your username.', password: 'Enter your password.' },
        submitHandler: function (form) {
          var res = PP.Auth.login($('#username').val(), $('#password').val());
          if (!res.ok) { $('#loginAlert').text(res.message).removeClass('d-none'); return false; }
          PP.flash('Welcome, ' + res.employee.name + '.');
          location.href = PP.url(PP.Auth.can('dashboard.view') ? 'index.html' : 'weighbridge/slips.html');
          return false;
        }
      });
    }
  };
})(window.PP, jQuery);
