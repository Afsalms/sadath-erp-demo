/* ==========================================================================
   PlywoodPro – app.js
   Application shell: sidebar, top bar, session guard, page bootstrapping.

   Each page's <body> declares:
     data-base  relative path to the project root ("" or "../")
     data-page  module key in PP.pages (e.g. "masters", "slipForm")
     data-perm  permission needed to open the page
     data-nav   sidebar item to highlight
   ========================================================================== */
window.PP = window.PP || {};
PP.pages = PP.pages || {};

(function (PP, $) {
  'use strict';

  PP.NAV = [
    { key: 'dashboard', label: 'Dashboard', icon: 'grid-1x2', href: 'index.html', perm: 'dashboard.view' },
    { group: 'Sales & Purchase', icon: 'cart3', items: [
      { key: 'sales', label: 'Sales (Plywood)', icon: 'receipt', href: 'trade/sales.html', perm: 'sales.view', module: 'plywood' },
      { key: 'purchases', label: 'Purchase (Raw Material)', icon: 'bag', href: 'trade/purchases.html', perm: 'purchase.view' }
    ] },
    { group: 'Accounts', icon: 'calculator', items: [
      { key: 'statements', label: 'Party Statements', icon: 'file-earmark-text', href: 'accounts/party-statements.html', perm: 'accounts.view' },
      { key: 'daybook', label: 'Day Book', icon: 'book', href: 'accounts/day-book.html', perm: 'accounts.view' },
      { key: 'income-expenses', label: 'Income, Expense & Wages', icon: 'arrow-down-up', href: 'accounts/income-expenses.html', perm: 'accounts.view' },
      { key: 'banks', label: 'Bank Management', icon: 'bank', href: 'accounts/banks.html', perm: 'accounts.view' },
      { key: 'payments', label: 'Payments', icon: 'box-arrow-up-right', href: 'accounts/payments.html', perm: 'accounts.view' },
      { key: 'receipts', label: 'Receipts', icon: 'box-arrow-in-down-left', href: 'accounts/receipts.html', perm: 'accounts.view' }
    ] },
    { group: 'Reports', icon: 'clipboard-data', items: [
      { key: 'current-position', label: 'Current Position', icon: 'wallet2', href: 'accounts/current-position.html', perm: 'accounts.view' },
      { key: 'outstanding', label: 'Payables & Receivables', icon: 'clipboard-data', href: 'accounts/outstanding.html', perm: 'accounts.view' },
      { key: 'profit-loss', label: 'Profit & Loss', icon: 'graph-up-arrow', href: 'accounts/profit-loss.html', perm: 'accounts.view' },
      { key: 'gst', label: 'GST Summary', icon: 'percent', href: 'accounts/gst.html', perm: 'accounts.view' }
    ] },
    { group: 'Inventory', icon: 'box-seam', items: [
      { key: 'stock', label: 'Stock Summary', icon: 'box-seam', href: 'inventory/stock.html', perm: 'stock.view' },
      { key: 'stock-movement', label: 'Stock Movement', icon: 'arrow-left-right', href: 'inventory/stock-movement.html', perm: 'stock.view' }
    ] },
    { group: 'Production', icon: 'gear-wide-connected', items: [
      { key: 'veneer-production', label: 'Veneer Production', icon: 'tree', href: 'production/veneer.html', perm: 'production.view', module: 'veneer' },
      { key: 'veneer-bom', label: 'Veneer BOM', icon: 'diagram-2', href: 'production/veneer-bom.html', perm: 'production.view', module: 'veneer' },
      { key: 'dryer', label: 'Dryer Log', icon: 'thermometer-sun', href: 'production/dryer.html', perm: 'production.view', module: 'veneer' },
      { key: 'yard', label: 'Yard Stock Check', icon: 'rulers', href: 'production/yard.html', perm: 'production.view', module: 'veneer' },
      { key: 'plywood-production', label: 'Plywood Production', icon: 'layers', href: 'production/plywood.html', perm: 'production.view', module: 'plywood' },
      { key: 'bom', label: 'Plywood BOM', icon: 'diagram-3', href: 'production/bom.html', perm: 'production.view', module: 'plywood' },
      { key: 'resin-production', label: 'Resin Production', icon: 'droplet-half', href: 'production/resin.html', perm: 'production.view', module: 'resin' },
      { key: 'resin-bom', label: 'Resin BOM', icon: 'eyedropper', href: 'production/resin-bom.html', perm: 'production.view', module: 'resin' }
    ] },
    { group: 'Weighbridge', icon: 'speedometer2', items: [
      { key: 'slip-new', label: 'Create Weighing Slip', icon: 'plus-square', href: 'weighbridge/slip-form.html', perm: 'slips.create', module: 'weighbridge' },
      { key: 'slips', label: 'Weighing Slip Register', icon: 'journal-text', href: 'weighbridge/slips.html', perm: 'slips.view', module: 'weighbridge' }
    ] },
    { group: 'Masters', icon: 'database', items: [
      { key: 'parties', label: 'Party Master', icon: 'people', href: 'masters/parties.html', perm: 'masters.view' },
      { key: 'supplierCategories', label: 'Supplier Categories', icon: 'truck-flatbed', href: 'masters/supplier-categories.html', perm: 'masters.view' },
      { key: 'customerCategories', label: 'Customer Categories', icon: 'bag', href: 'masters/customer-categories.html', perm: 'masters.view' },
      { key: 'labours', label: 'Labour Master', icon: 'person-workspace', href: 'masters/labours.html', perm: 'masters.view' },
      { key: 'departments', label: 'Labour Departments', icon: 'diagram-3', href: 'masters/departments.html', perm: 'masters.view' },
      { key: 'companies', label: 'Company Master', icon: 'building', href: 'masters/companies.html', perm: 'masters.view' },
      { key: 'gstRates', label: 'GST Rates', icon: 'percent', href: 'masters/gst-rates.html', perm: 'masters.view' },
      { key: 'categories', label: 'Category & Subcategory', icon: 'tags', href: 'masters/categories.html', perm: 'masters.view' },
      { key: 'sizes', label: 'Size Master', icon: 'aspect-ratio', href: 'masters/sizes.html', perm: 'masters.view' },
      { key: 'thicknesses', label: 'Thickness Master', icon: 'layers', href: 'masters/thicknesses.html', perm: 'masters.view' },
      { key: 'veneerWidths', label: 'Veneer Width Master', icon: 'arrows', href: 'masters/veneer-widths.html', perm: 'masters.view' },
      { key: 'bundleSizes', label: 'Veneer Bundle Master', icon: 'stack', href: 'masters/bundle-sizes.html', perm: 'masters.view' },
      { key: 'unions', label: 'Trade Union Master', icon: 'person-badge', href: 'masters/unions.html', perm: 'masters.view' },
      { key: 'vehicles', label: 'Vehicle Master', icon: 'truck', href: 'masters/vehicles.html', perm: 'masters.view' },
      { key: 'employees', label: 'Employee Master', icon: 'person-vcard', href: 'masters/employees.html', perm: 'masters.view' },
      { key: 'roles', label: 'Role Management', icon: 'shield-lock', href: 'masters/roles.html', perm: 'masters.view' }
    ] }
  ];

  /** Module a page belongs to, from its sidebar key (slip details count as weighbridge). */
  PP.moduleOfNav = function (key) {
    if (!key) return null;
    var hit = null;
    PP.NAV.forEach(function (n) { (n.items || [n]).forEach(function (i) { if (i.key === key) hit = i.module || null; }); });
    return hit;
  };
  function navItem(it, active) {
    return '<li><a class="pp-nav-link' + (it.key === active ? ' active' : '') + '" href="' + PP.url(it.href) + '"' +
      (it.key === active ? ' aria-current="page"' : '') + ' title="' + PP.esc(it.label) + '">' +
      '<i class="bi bi-' + it.icon + '"></i><span>' + PP.esc(it.label) + '</span></a></li>';
  }

  /** Group open/closed state is remembered per browser; the active page's group is always open. */
  function groupOpen(name, hasActive) {
    if (hasActive) return true;
    var st = {};
    try { st = JSON.parse(localStorage.getItem('pp_nav_groups')) || {}; } catch (e) { /* ignore */ }
    return st[name] === true;
  }

  function sidebarHtml(active) {
    var html = '';
    PP.NAV.forEach(function (n) {
      if (n.group) {
        var items = n.items.filter(function (i) { return PP.Auth.can(i.perm) && (!i.module || PP.Company.has(i.module)); });
        if (!items.length) return;
        var hasActive = items.some(function (i) { return i.key === active; });
        var open = groupOpen(n.group, hasActive);
        var id = 'nav-' + n.group.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        html += '<li class="pp-nav-group-li"><button class="pp-nav-group-btn" type="button" data-pp-group="' + PP.esc(n.group) + '" aria-expanded="' + open + '" aria-controls="' + id + '" title="' + PP.esc(n.group) + '">' +
          '<i class="bi bi-' + n.icon + ' pp-group-icon"></i><span>' + PP.esc(n.group) + '</span><i class="bi bi-chevron-down"></i></button>' +
          '<ul class="list-unstyled pp-nav-sub" id="' + id + '"' + (open ? '' : ' hidden') + '>' + items.map(function (i) { return navItem(i, active); }).join('') + '</ul></li>';
      } else if (PP.Auth.can(n.perm)) {
        html += navItem(n, active);
      }
    });
    return '<aside class="pp-sidebar" id="ppSidebar" aria-label="Main navigation">' +
      '<div class="pp-brand"><a href="' + PP.url('index.html') + '" class="pp-brand-link">' +
      '<span class="pp-logo"><i class="bi bi-layers-fill"></i></span><span class="pp-brand-text">Plywood<b>Pro</b></span></a>' +
      '<button class="btn pp-icon-btn d-lg-none ms-auto" type="button" data-pp-close aria-label="Close menu"><i class="bi bi-x-lg"></i></button></div>' +
      '<nav class="pp-nav"><ul class="list-unstyled mb-0">' + html + '</ul></nav>' +
      '<div class="pp-sidebar-foot small">Phase 1 prototype · data stored in this browser</div></aside>';
  }

  function topbarHtml(user, role) {
    var initials = user.name.split(' ').map(function (p) { return p[0]; }).slice(0, 2).join('');
    var menu = '<li><h6 class="dropdown-header">' + PP.esc(user.name) + '<br><span class="fw-normal">' + PP.esc(role.name) + ' · @' + PP.esc(user.username) + '</span></h6></li>';
    if (PP.Auth.can('system.reset')) {
      menu += '<li><a class="dropdown-item" href="' + PP.url('system.html') + '"><i class="bi bi-arrow-counterclockwise me-2"></i>Reset demo data</a></li>';
    }
    menu += '<li><hr class="dropdown-divider"></li><li><button class="dropdown-item text-danger" type="button" data-pp-logout><i class="bi bi-box-arrow-right me-2"></i>Sign out</button></li>';
    var quick = PP.Auth.can('slips.create') && PP.Company.has('weighbridge') ?
      '<a class="btn btn-primary btn-sm d-none d-sm-inline-flex align-items-center gap-1" href="' + PP.url('weighbridge/slip-form.html') + '"><i class="bi bi-plus-lg"></i> New slip</a>' : '';
    return '<header class="pp-topbar">' +
      '<button class="btn pp-icon-btn" type="button" data-pp-toggle aria-label="Toggle menu" aria-controls="ppSidebar"><i class="bi bi-list"></i></button>' +
      companySwitcher() +
      '<div class="pp-topbar-date d-none d-xl-block"><i class="bi bi-calendar3 me-1"></i>' + PP.fmt.date(PP.today()) + ' · FY ' + PP.financialYear() + '</div>' +
      '<div class="ms-auto d-flex align-items-center gap-2">' + quick +
      '<div class="dropdown"><button class="btn pp-user-btn" type="button" data-bs-toggle="dropdown" aria-expanded="false">' +
      '<span class="pp-avatar">' + PP.esc(initials) + '</span><span class="d-none d-md-inline text-start lh-sm"><span class="d-block fw-semibold small">' + PP.esc(user.name) + '</span>' +
      '<span class="d-block text-muted" style="font-size:.72rem">' + PP.esc(role.name) + '</span></span><i class="bi bi-chevron-down small"></i></button>' +
      '<ul class="dropdown-menu dropdown-menu-end shadow-sm">' + menu + '</ul></div></div></header>';
  }

  /** Company selector: every screen shows the books of the selected own company. */
  function companySwitcher() {
    var list = PP.Company.list(), cur = PP.Company.id();
    if (!list.length) return '';
    var current = PP.Company.current();
    if (list.length === 1) {
      return '<div class="pp-co-single" title="Company"><i class="bi bi-building"></i><span>' + PP.esc(current.name) + '</span></div>';
    }
    return '<div class="pp-co-switch"><label class="visually-hidden" for="ppCompany">Company</label><i class="bi bi-building" aria-hidden="true"></i>' +
      '<select class="form-select form-select-sm" id="ppCompany" title="Switch company — every screen changes to this company\'s books">' +
      list.map(function (c) { return '<option value="' + c.id + '"' + (c.id === cur ? ' selected' : '') + '>' + PP.esc(c.name) + '</option>'; }).join('') + '</select></div>';
  }

  function buildShell() {
    var body = document.body;
    var user = PP.Auth.user(), role = PP.Auth.role();
    var $page = $('#pp-page');
    var $shell = $('<div class="pp-shell"></div>');
    $shell.append(sidebarHtml(body.getAttribute('data-nav')));
    $shell.append('<div class="pp-backdrop" data-pp-close></div>');
    var $main = $('<div class="pp-main"></div>').append(topbarHtml(user, role));
    var $content = $('<main class="pp-content" id="main"></main>');
    $page.detach().appendTo($content);
    $main.append($content);
    $shell.append($main);
    $('body').prepend('<a class="visually-hidden-focusable pp-skip" href="#main">Skip to content</a>').append($shell);
    if (localStorage.getItem('pp_sidebar') === 'collapsed') $('body').addClass('pp-collapsed');

    $(document).on('click', '[data-pp-toggle]', function () {
      if (window.matchMedia('(min-width: 992px)').matches) {
        $('body').toggleClass('pp-collapsed');
        localStorage.setItem('pp_sidebar', $('body').hasClass('pp-collapsed') ? 'collapsed' : 'open');
      } else {
        $('body').toggleClass('pp-drawer-open');
      }
    });
    $(document).on('click', '[data-pp-close]', function () { $('body').removeClass('pp-drawer-open'); });
    $(document).on('change', '#ppCompany', function () {
      var id = $(this).val(), co = PP.DB.get('companies', id);
      PP.Company.select(id);
      // a record open on screen belongs to the previous company, so go back to the list
      var q = new URLSearchParams(location.search);
      var keep = ['tab'].filter(function (k) { return q.get(k); }).map(function (k) { return k + '=' + encodeURIComponent(q.get(k)); }).join('&');
      PP.flash('Switched to ' + (co ? co.name : 'company') + '. All screens now show its books.', 'info');
      var path = location.pathname.replace(/slip-details\.html$/, 'slips.html');
      location.href = path + (keep ? '?' + keep : '');
    });
    $(document).on('click', '[data-pp-group]', function () {
      var $b = $(this), open = $b.attr('aria-expanded') !== 'true';
      $b.attr('aria-expanded', open);
      $('#' + $b.attr('aria-controls')).prop('hidden', !open);
      var st = {};
      try { st = JSON.parse(localStorage.getItem('pp_nav_groups')) || {}; } catch (e) { /* ignore */ }
      st[$b.data('pp-group')] = open;
      try { localStorage.setItem('pp_nav_groups', JSON.stringify(st)); } catch (e) { /* ignore */ }
    });
    $(document).on('keydown', function (e) { if (e.key === 'Escape') $('body').removeClass('pp-drawer-open'); });
    $(document).on('click', '[data-pp-logout]', function () {
      PP.Auth.logout();
      location.href = PP.url('login.html');
    });
  }

  /** On phones, keep the first search box visible and fold other filters behind a toggle. */
  PP.enhanceToolbars = function () {
    $('.pp-toolbar').each(function () {
      var $t = $(this);
      var $opts = $t.children().not('.pp-grow');
      if ($opts.length < 3 || $t.data('enhanced')) return;
      $t.data('enhanced', true);
      $opts.addClass('pp-opt');
      var $btn = $('<div class="pp-filter-toggle"><button type="button" class="btn btn-light border w-100" aria-expanded="false"><i class="bi bi-funnel"></i> Filters</button></div>');
      var $grow = $t.children('.pp-grow').first();
      if ($grow.length) $btn.insertAfter($grow); else $btn.prependTo($t);
      $btn.find('button').on('click', function () {
        var open = !$t.hasClass('pp-filters-open');
        $t.toggleClass('pp-filters-open', open);
        $(this).attr('aria-expanded', open).html('<i class="bi bi-funnel' + (open ? '-fill' : '') + '"></i> ' + (open ? 'Hide filters' : 'Filters'));
      });
    });
  };

  $(function () {
    var pageKey = document.body.getAttribute('data-page');
    $('#pp-page').html(PP.loadingHtml('Loading PlywoodPro…'));
    PP.boot().then(function () {
      if (pageKey === 'login') { PP.pages.login.init(); return; }
      if (PP.Stock) PP.Stock.migrate();
      PP.ensureGstRates();
      PP.ensureSizeMasters();
      PP.ensureSystemCategories();
      PP.ensureProductionMasters();
      PP.ensureHsn();
      PP.ensureChemicals();
      if (!PP.Auth.user()) { location.replace(PP.url('login.html')); return; }
      buildShell();
      var perm = document.body.getAttribute('data-perm');
      var navKey = document.body.getAttribute('data-nav'), mod = PP.moduleOfNav(navKey);
      if (perm && !PP.Auth.can(perm)) {
        $('#pp-page').html(PP.accessDeniedHtml());
      } else if (mod && !PP.Company.has(mod)) {
        var m = PP.MODULES.filter(function (x) { return x.key === mod; })[0] || { label: mod };
        $('#pp-page').html('<div class="card pp-card">' + PP.emptyHtml({ icon: 'toggle-off', title: m.label + ' is turned off for ' + PP.Company.current().name,
          text: 'Switch it on in Masters → Company Master (edit the company and tick ' + m.label + '), or switch company at the top.',
          action: PP.Auth.can('masters.manage') ? '<a class="btn btn-primary" href="' + PP.url('masters/companies.html?action=edit&id=' + PP.Company.id()) + '">Open company settings</a>' : '' }) + '</div>');
      } else if (PP.pages[pageKey]) {
        $('#pp-page').empty();
        PP.pages[pageKey].init();
        PP.enhanceToolbars();
      }
      PP.showFlash();
    });
  });
})(window.PP, jQuery);
