/* ==========================================================================
   PlywoodPro – common.js
   Shared helpers: formatting, notifications, tables, forms, CSV, confirm.
   ========================================================================== */
window.PP = window.PP || {};

(function (PP, $) {
  'use strict';

  /* ---------- formatting ---------- */
  var inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  PP.round2 = function (n) { return Math.round((Number(n) || 0) * 100) / 100; };
  PP.fmt = {
    money: function (n) { return inr.format(Number(n) || 0); },
    /** Money without sign, used in Dr/Cr columns; blank for zero. */
    amt: function (n) { return n ? inr.format(Number(n)) : ''; },
    num: function (n, d) {
      return (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
    },
    kg: function (n) { return PP.fmt.num(n) + ' kg'; },
    date: function (iso) {
      if (!iso) return '';
      var p = String(iso).slice(0, 10).split('-');
      return p[2] + ' ' + MONTHS[Number(p[1]) - 1] + ' ' + p[0];
    },
    dateTime: function (iso) {
      if (!iso) return '';
      var d = new Date(iso);
      var hh = d.getHours(), mm = String(d.getMinutes()).padStart(2, '0');
      var ap = hh >= 12 ? 'PM' : 'AM';
      hh = hh % 12 || 12;
      return PP.fmt.date(PP.isoDate(d)) + ', ' + hh + ':' + mm + ' ' + ap;
    },
    /** Signed balance → "₹ 12,000.00 Dr" (Dr = receivable, Cr = payable). */
    balance: function (n) {
      n = PP.round2(n);
      if (!n) return inr.format(0);
      return inr.format(Math.abs(n)) + (n > 0 ? ' Dr' : ' Cr');
    },
    balanceLabel: function (n) {
      n = PP.round2(n);
      if (!n) return 'Settled';
      return n > 0 ? 'Receivable' : 'Payable';
    }
  };

  PP.isoDate = function (d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  PP.today = function () { return PP.isoDate(new Date()); };
  PP.addDays = function (iso, n) {
    var d = new Date(iso + 'T00:00:00');
    d.setDate(d.getDate() + n);
    return PP.isoDate(d);
  };

  PP.esc = function (s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  PP.qs = function (name) { return new URLSearchParams(location.search).get(name); };
  PP.base = function () { return document.body.getAttribute('data-base') || ''; };
  PP.url = function (path) { return PP.base() + path; };
  PP.go = function (path, flashMsg, flashType) {
    if (flashMsg) PP.flash(flashMsg, flashType);
    location.href = PP.url(path);
  };

  /* ---------- notifications ---------- */
  PP.toast = function (msg, type) {
    type = type || 'success';
    var icon = { success: 'check-circle-fill', danger: 'exclamation-octagon-fill', warning: 'exclamation-triangle-fill', info: 'info-circle-fill' }[type];
    var $wrap = $('#pp-toasts');
    if (!$wrap.length) $wrap = $('<div id="pp-toasts" class="toast-container position-fixed top-0 end-0 p-3"></div>').appendTo('body');
    var $t = $(
      '<div class="toast pp-toast pp-toast-' + type + '" role="alert" aria-live="assertive" aria-atomic="true">' +
      '<div class="d-flex align-items-start gap-2 p-3"><i class="bi bi-' + icon + ' fs-5"></i>' +
      '<div class="flex-grow-1 small">' + PP.esc(msg) + '</div>' +
      '<button type="button" class="btn-close btn-sm" data-bs-dismiss="toast" aria-label="Close"></button></div></div>'
    ).appendTo($wrap);
    var t = new bootstrap.Toast($t[0], { delay: type === 'danger' ? 6000 : 3500 });
    $t.on('hidden.bs.toast', function () { $t.remove(); });
    t.show();
  };
  /** Message shown on the next page load (after redirects). */
  PP.flash = function (msg, type) {
    sessionStorage.setItem('pp_flash', JSON.stringify({ msg: msg, type: type || 'success' }));
  };
  PP.showFlash = function () {
    var f = sessionStorage.getItem('pp_flash');
    if (!f) return;
    sessionStorage.removeItem('pp_flash');
    try { f = JSON.parse(f); PP.toast(f.msg, f.type); } catch (e) { /* ignore */ }
  };

  /* ---------- small UI pieces ---------- */
  PP.statusBadge = function (s) {
    var map = { Active: 'success', Inactive: 'secondary', Void: 'danger', Draft: 'warning' };
    return '<span class="badge rounded-pill text-bg-' + (map[s] || 'light') + ' pp-badge">' + PP.esc(s) + '</span>';
  };
  PP.loadingHtml = function (text) {
    return '<div class="pp-loading"><div class="spinner-border spinner-border-sm text-primary" role="status"></div><span>' + PP.esc(text || 'Loading…') + '</span></div>';
  };
  PP.emptyHtml = function (o) {
    o = o || {};
    return '<div class="pp-empty"><div class="pp-empty-icon"><i class="bi bi-' + (o.icon || 'inbox') + '"></i></div>' +
      '<h6>' + PP.esc(o.title || 'No records found') + '</h6>' +
      '<p class="text-muted small mb-3">' + PP.esc(o.text || 'Try changing the search or filters.') + '</p>' +
      (o.action || '') + '</div>';
  };
  PP.accessDeniedHtml = function () {
    return '<div class="card pp-card"><div class="card-body">' + PP.emptyHtml({
      icon: 'shield-lock', title: 'Access restricted',
      text: 'Your role does not include access to this screen. Ask the owner if you need it.',
      action: '<a class="btn btn-primary" href="' + PP.url('index.html') + '">Back to dashboard</a>'
    }) + '</div></div>';
  };

  /**
   * Page header with breadcrumb + actions.
   * crumbs: [{label, href}] (last item is current page)
   */
  PP.pageHeader = function (o) {
    var crumbs = [{ label: 'Home', href: 'index.html' }].concat(o.crumbs || []);
    var bc = crumbs.map(function (c, i) {
      var last = i === crumbs.length - 1;
      return last ? '<li class="breadcrumb-item active" aria-current="page">' + PP.esc(c.label) + '</li>'
        : '<li class="breadcrumb-item">' + (c.href ? '<a href="' + PP.url(c.href) + '">' + PP.esc(c.label) + '</a>' : PP.esc(c.label)) + '</li>';
    }).join('');
    return '<div class="pp-page-head">' +
      '<nav aria-label="breadcrumb"><ol class="breadcrumb">' + bc + '</ol></nav>' +
      '<div class="d-flex flex-wrap align-items-center justify-content-between gap-2">' +
      '<div><h1 class="pp-title">' + PP.esc(o.title) + '</h1>' +
      (o.subtitle ? '<p class="pp-subtitle">' + o.subtitle + '</p>' : '') + '</div>' +
      '<div class="pp-actions">' + (o.actions || '') + '</div></div></div>';
  };

  /* ---------- data table (becomes cards on mobile) ---------- */
  /**
   * new PP.Table($host, {columns, rows, pageSize, empty, footer, rowClass})
   * column: {label, render(row) -> html, cls, head}
   */
  PP.Table = function ($host, opts) {
    this.$host = $host;
    this.opts = $.extend({ pageSize: 10, rows: [] }, opts);
    this.page = 1;
    this.rows = this.opts.rows;
    var self = this;
    $host.on('click', '[data-page-to]', function (e) {
      e.preventDefault();
      self.page = Number($(this).attr('data-page-to'));
      self.render();
    });
  };
  PP.Table.prototype.setRows = function (rows, keepPage) {
    this.rows = rows;
    if (!keepPage) this.page = 1;
    this.render();
  };
  PP.Table.prototype.render = function () {
    var o = this.opts, rows = this.rows || [];
    if (!rows.length) {
      this.$host.html('<div class="pp-table-empty">' + PP.emptyHtml(o.empty) + '</div>');
      return;
    }
    var size = o.pageSize || rows.length;
    var pages = Math.max(1, Math.ceil(rows.length / size));
    if (this.page > pages) this.page = pages;
    var start = (this.page - 1) * size;
    var slice = rows.slice(start, start + size);
    var head = o.columns.map(function (c) {
      return '<th class="' + (c.cls || '') + '" scope="col">' + PP.esc(c.label) + '</th>';
    }).join('');
    var body = slice.map(function (r) {
      return '<tr class="' + (o.rowClass ? o.rowClass(r) : '') + '">' + o.columns.map(function (c) {
        var label = c.label ? ' data-label="' + PP.esc(c.label) + '"' : '';
        var cls = (c.cls || '') + (c.actions ? ' td-actions' : '') + (c.primary ? ' td-primary' : '');
        return '<td class="' + cls + '"' + label + '>' + c.render(r) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    var foot = o.footer ? '<tfoot>' + o.footer(rows) + '</tfoot>' : '';
    var html = '<div class="pp-table-wrap"><table class="table pp-table table-cards align-middle mb-0">' +
      '<thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody>' + foot + '</table></div>';
    if (o.pageSize && rows.length > size) html += this.pager(pages, rows.length, start, slice.length);
    else html += '<div class="pp-table-count">' + rows.length + ' record' + (rows.length === 1 ? '' : 's') + '</div>';
    this.$host.html(html);
  };
  PP.Table.prototype.pager = function (pages, total, start, count) {
    var p = this.page, items = [];
    var from = Math.max(1, p - 2), to = Math.min(pages, from + 4);
    from = Math.max(1, to - 4);
    function li(n, label, disabled, active) {
      return '<li class="page-item' + (disabled ? ' disabled' : '') + (active ? ' active' : '') + '">' +
        '<a class="page-link" href="#" data-page-to="' + n + '"' + (active ? ' aria-current="page"' : '') + '>' + label + '</a></li>';
    }
    items.push(li(p - 1, '<i class="bi bi-chevron-left"></i><span class="visually-hidden">Previous</span>', p === 1));
    for (var i = from; i <= to; i++) items.push(li(i, i, false, i === p));
    items.push(li(p + 1, '<i class="bi bi-chevron-right"></i><span class="visually-hidden">Next</span>', p === pages));
    return '<div class="pp-pager"><span class="small text-muted">Showing ' + (start + 1) + '–' + (start + count) + ' of ' + total + '</span>' +
      '<ul class="pagination pagination-sm mb-0">' + items.join('') + '</ul></div>';
  };

  /* ---------- inline confirmation for destructive actions ---------- */
  /**
   * Replaces the clicked button with "Are you sure? [Yes] [No]".
   */
  PP.confirmInline = function ($btn, o) {
    if ($btn.data('confirming')) return;
    $btn.data('confirming', true);
    var $box = $('<span class="pp-inline-confirm"><span class="small fw-semibold me-1">' + PP.esc(o.text || 'Are you sure?') + '</span>' +
      '<button type="button" class="btn btn-sm btn-danger js-yes">' + PP.esc(o.yes || 'Yes, delete') + '</button>' +
      '<button type="button" class="btn btn-sm btn-light js-no">Cancel</button></span>');
    $btn.addClass('d-none').after($box);
    $box.find('.js-no').on('click', function () { $box.remove(); $btn.removeClass('d-none').data('confirming', false); });
    $box.find('.js-yes').on('click', function () { $box.remove(); $btn.removeClass('d-none').data('confirming', false); o.onConfirm(); });
  };

  /* ---------- form field builder ---------- */
  /**
   * f: {name, label, type, options, required, placeholder, col, help, min, step, readonly, attrs}
   */
  PP.field = function (f, value) {
    var id = 'f_' + f.name;
    var v = value === undefined || value === null ? (f.default !== undefined ? f.default : '') : value;
    var req = f.required ? ' <span class="text-danger" aria-hidden="true">*</span>' : '';
    var attrs = ' id="' + id + '" name="' + f.name + '"' + (f.required ? ' required' : '') +
      (f.placeholder ? ' placeholder="' + PP.esc(f.placeholder) + '"' : '') +
      (f.readonly ? ' readonly' : '') + (f.disabled ? ' disabled' : '') + (f.attrs || '');
    var input;
    switch (f.type) {
      case 'select':
        input = '<select class="form-select"' + attrs + '>' +
          (f.placeholderOption !== false ? '<option value="">' + PP.esc(f.placeholderOption || 'Select…') + '</option>' : '') +
          (f.options || []).map(function (op) {
            var val = typeof op === 'object' ? op.value : op, lab = typeof op === 'object' ? op.label : op;
            return '<option value="' + PP.esc(val) + '"' + (String(val) === String(v) ? ' selected' : '') +
              (op.disabled ? ' disabled' : '') + '>' + PP.esc(lab) + '</option>';
          }).join('') + '</select>';
        break;
      case 'static':
        input = '<div class="pp-static">' + (f.html || '') + '</div>';
        break;
      case 'checks':
        var sel = Array.isArray(v) ? v : [];
        input = '<div class="pp-checks" id="' + id + '">' + (f.options || []).map(function (op, i) {
          var cid = id + '_' + i;
          return '<div class="form-check"><input class="form-check-input" type="checkbox" name="' + f.name + '" id="' + cid + '" value="' + PP.esc(op.value) + '"' +
            (sel.indexOf(op.value) !== -1 ? ' checked' : '') + (i === 0 ? ' data-first="1"' : '') + '><label class="form-check-label" for="' + cid + '">' + PP.esc(op.label) + '</label></div>';
        }).join('') + '</div>';
        break;
      case 'textarea':
        input = '<textarea class="form-control" rows="' + (f.rows || 2) + '"' + attrs + '>' + PP.esc(v) + '</textarea>';
        break;
      case 'radio':
        input = '<div class="pp-segment" role="radiogroup">' + f.options.map(function (op, i) {
          var val = typeof op === 'object' ? op.value : op, lab = typeof op === 'object' ? op.label : op;
          var rid = id + '_' + i;
          return '<input type="radio" class="btn-check" name="' + f.name + '" id="' + rid + '" value="' + PP.esc(val) + '"' +
            (String(val) === String(v) ? ' checked' : '') + (f.required && i === 0 ? ' required' : '') + '>' +
            '<label class="btn btn-outline-primary" for="' + rid + '">' + PP.esc(lab) + '</label>';
        }).join('') + '</div>';
        break;
      case 'money':
        input = '<div class="input-group"><span class="input-group-text">₹</span><input type="number" class="form-control" step="0.01" min="0" inputmode="decimal" value="' + PP.esc(v) + '"' + attrs + '></div>';
        break;
      default:
        input = '<input type="' + (f.type || 'text') + '" class="form-control"' +
          (f.min !== undefined ? ' min="' + f.min + '"' : '') + (f.step ? ' step="' + f.step + '"' : '') +
          (f.type === 'number' ? ' inputmode="decimal"' : '') + (f.type === 'tel' ? ' inputmode="tel"' : '') +
          ' value="' + PP.esc(v) + '"' + attrs + '>';
    }
    return '<div class="' + (f.col || 'col-md-6') + ' pp-field" data-field="' + f.name + '">' +
      '<label class="form-label" for="' + (f.type === 'radio' || f.type === 'checks' ? id + '_0' : id) + '">' + PP.esc(f.label) + req + '</label>' +
      input + (f.help ? '<div class="form-text">' + f.help + '</div>' : '') + '</div>';
  };

  /** Serialises a form into an object (numbers stay strings; convert where needed). */
  PP.formData = function ($form) {
    var o = {};
    $form.serializeArray().forEach(function (p) { o[p.name] = typeof p.value === 'string' ? p.value.trim() : p.value; });
    return o;
  };

  /** Disables a submit button with a spinner while async work runs. */
  PP.busy = function ($btn, on, text) {
    if (on) {
      $btn.data('html', $btn.html()).prop('disabled', true)
        .html('<span class="spinner-border spinner-border-sm me-1" role="status"></span>' + PP.esc(text || 'Saving…'));
    } else {
      $btn.prop('disabled', false).html($btn.data('html'));
    }
  };

  /* ---------- CSV export ---------- */
  PP.downloadCsv = function (filename, headers, rows) {
    function cell(v) {
      v = v === undefined || v === null ? '' : String(v);
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    var lines = [headers.map(cell).join(',')].concat(rows.map(function (r) { return r.map(cell).join(','); }));
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };

  /* ---------- option lists from masters ---------- */
  PP.options = function (coll, opts) {
    opts = opts || {};
    return PP.DB.all(coll)
      .filter(function (r) { return r.status === 'Active' || r.id === opts.include; })
      .filter(opts.filter || function () { return true; })
      .sort(function (a, b) { return String(a[opts.labelKey || 'name']).localeCompare(String(b[opts.labelKey || 'name'])); })
      .map(function (r) {
        return { value: r.id, label: (opts.label ? opts.label(r) : r[opts.labelKey || 'name']) + (r.status !== 'Active' ? ' (inactive)' : '') };
      });
  };

  /** Indian-system amount in words, e.g. "Rupees One Lakh Twenty Thousand Only". */
  PP.amountInWords = function (amount) {
    var ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    var tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    function two(n) { return n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : ''); }
    function three(n) { return (n >= 100 ? ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : '') + (n % 100 ? two(n % 100) : ''); }
    var rupees = Math.floor(amount), paise = Math.round((amount - rupees) * 100);
    if (!rupees && !paise) return 'Zero Rupees Only';
    var parts = [], cr = Math.floor(rupees / 10000000), lk = Math.floor(rupees / 100000) % 100, th = Math.floor(rupees / 1000) % 100, rest = rupees % 1000;
    if (cr) parts.push(three(cr) + ' Crore');
    if (lk) parts.push(two(lk) + ' Lakh');
    if (th) parts.push(two(th) + ' Thousand');
    if (rest) parts.push(three(rest));
    return 'Rupees ' + (parts.join(' ') || 'Zero') + (paise ? ' and ' + two(paise) + ' Paise' : '') + ' Only';
  };

  /** Simple text match across several values. */
  PP.matches = function (q, values) {
    if (!q) return true;
    q = q.toLowerCase();
    return values.some(function (v) { return String(v || '').toLowerCase().indexOf(q) !== -1; });
  };
})(window.PP, jQuery);

/* ---------- labour / party helpers shared by masters & accounts ---------- */
(function (PP) {
  'use strict';
  PP.labourBalanceText = function (b) {
    b = PP.round2(b);
    if (!b) return 'Settled';
    return PP.fmt.money(Math.abs(b)) + (b > 0 ? ' Advance' : ' Wages due');
  };
  PP.labourBalanceHtml = function (b) {
    b = PP.round2(b);
    return '<span class="pp-num ' + (b > 0 ? 'pp-amount-dr' : b < 0 ? 'pp-amount-cr' : '') + '">' + PP.esc(PP.labourBalanceText(b)) + '</span>';
  };
  PP.partyCategoryLabel = function (p) {
    var s = PP.DB.get('supplierCategories', p.supplierCategoryId), c = PP.DB.get('customerCategories', p.customerCategoryId);
    return [s ? 'Supplier · ' + s.name : '', c ? 'Customer · ' + c.name : ''].filter(Boolean).map(PP.esc).join('<br>');
  };
})(window.PP);
