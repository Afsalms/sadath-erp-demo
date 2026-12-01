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
    { group: 'Masters', icon: 'database', items: [
      { key: 'parties', label: 'Party Master', icon: 'people', href: 'masters/parties.html', perm: 'masters.view' },
      { key: 'companies', label: 'Company Master', icon: 'building', href: 'masters/companies.html', perm: 'masters.view' },
      { key: 'categories', label: 'Category & Subcategory', icon: 'tags', href: 'masters/categories.html', perm: 'masters.view' },
      { key: 'unions', label: 'Trade Union Master', icon: 'person-badge', href: 'masters/unions.html', perm: 'masters.view' },
      { key: 'vehicles', label: 'Vehicle Master', icon: 'truck', href: 'masters/vehicles.html', perm: 'masters.view' },
      { key: 'employees', label: 'Employee Master', icon: 'person-vcard', href: 'masters/employees.html', perm: 'masters.view' },
      { key: 'roles', label: 'Role Management', icon: 'shield-lock', href: 'masters/roles.html', perm: 'masters.view' }
    ] },
    { group: 'Weighbridge', icon: 'speedometer2', items: [
      { key: 'slip-new', label: 'Create Weighing Slip', icon: 'plus-square', href: 'weighbridge/slip-form.html', perm: 'slips.create' },
      { key: 'slips', label: 'Weighing Slip Register', icon: 'journal-text', href: 'weighbridge/slips.html', perm: 'slips.view' }
    ] },
    { group: 'Inventory', icon: 'box-seam', items: [
      { key: 'stock', label: 'Stock Summary', icon: 'box-seam', href: 'inventory/stock.html', perm: 'stock.view' },
      { key: 'stock-movement', label: 'Stock Movement', icon: 'arrow-left-right', href: 'inventory/stock-movement.html', perm: 'stock.view' }
    ] },
    { group: 'Accounts', icon: 'calculator', items: [
      { key: 'statements', label: 'Party Statements', icon: 'file-earmark-text', href: 'accounts/party-statements.html', perm: 'accounts.view' },
      { key: 'daybook', label: 'Day Book', icon: 'book', href: 'accounts/day-book.html', perm: 'accounts.view' },
      { key: 'income-expenses', label: 'Income & Expense Entries', icon: 'arrow-down-up', href: 'accounts/income-expenses.html', perm: 'accounts.view' },
      { key: 'banks', label: 'Bank Management', icon: 'bank', href: 'accounts/banks.html', perm: 'accounts.view' },
      { key: 'payments', label: 'Payments', icon: 'box-arrow-up-right', href: 'accounts/payments.html', perm: 'accounts.view' },
      { key: 'receipts', label: 'Receipts', icon: 'box-arrow-in-down-left', href: 'accounts/receipts.html', perm: 'accounts.view' }
    ] }
  ];

  function navItem(it, active) {
    return '<li><a class="pp-nav-link' + (it.key === active ? ' active' : '') + '" href="' + PP.url(it.href) + '"' +
      (it.key === active ? ' aria-current="page"' : '') + ' title="' + PP.esc(it.label) + '">' +
      '<i class="bi bi-' + it.icon + '"></i><span>' + PP.esc(it.label) + '</span></a></li>';
  }

  function sidebarHtml(active) {
    var html = '';
    PP.NAV.forEach(function (n) {
      if (n.group) {
        var items = n.items.filter(function (i) { return PP.Auth.can(i.perm); });
        if (!items.length) return;
        html += '<li class="pp-nav-group"><span>' + PP.esc(n.group) + '</span></li>' + items.map(function (i) { return navItem(i, active); }).join('');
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
    var quick = PP.Auth.can('slips.create') ?
      '<a class="btn btn-primary btn-sm d-none d-sm-inline-flex align-items-center gap-1" href="' + PP.url('weighbridge/slip-form.html') + '"><i class="bi bi-plus-lg"></i> New slip</a>' : '';
    return '<header class="pp-topbar">' +
      '<button class="btn pp-icon-btn" type="button" data-pp-toggle aria-label="Toggle menu" aria-controls="ppSidebar"><i class="bi bi-list"></i></button>' +
      '<div class="pp-topbar-date d-none d-md-block"><i class="bi bi-calendar3 me-1"></i>' + PP.fmt.date(PP.today()) + ' · FY ' + PP.financialYear() + '</div>' +
      '<div class="ms-auto d-flex align-items-center gap-2">' + quick +
      '<div class="dropdown"><button class="btn pp-user-btn" type="button" data-bs-toggle="dropdown" aria-expanded="false">' +
      '<span class="pp-avatar">' + PP.esc(initials) + '</span><span class="d-none d-md-inline text-start lh-sm"><span class="d-block fw-semibold small">' + PP.esc(user.name) + '</span>' +
      '<span class="d-block text-muted" style="font-size:.72rem">' + PP.esc(role.name) + '</span></span><i class="bi bi-chevron-down small"></i></button>' +
      '<ul class="dropdown-menu dropdown-menu-end shadow-sm">' + menu + '</ul></div></div></header>';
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
      if (!PP.Auth.user()) { location.replace(PP.url('login.html')); return; }
      buildShell();
      var perm = document.body.getAttribute('data-perm');
      if (perm && !PP.Auth.can(perm)) {
        $('#pp-page').html(PP.accessDeniedHtml());
      } else if (PP.pages[pageKey]) {
        $('#pp-page').empty();
        PP.pages[pageKey].init();
        PP.enhanceToolbars();
      }
      PP.showFlash();
    });
  });
})(window.PP, jQuery);
