/* ==========================================================================
   PlywoodPro – validation.js
   jQuery Validation defaults (Bootstrap 5 styling) + custom rules.
   ========================================================================== */
(function ($, PP) {
  'use strict';

  $.validator.setDefaults({
    errorElement: 'div',
    errorClass: 'invalid-feedback',
    ignore: ':hidden:not(.validate-hidden)',
    highlight: function (el) { $(el).addClass('is-invalid'); $(el).closest('.pp-segment, .pp-image-slot').addClass('is-invalid'); },
    unhighlight: function (el) { $(el).removeClass('is-invalid'); $(el).closest('.pp-segment, .pp-image-slot').removeClass('is-invalid'); },
    errorPlacement: function (error, el) {
      var $slot = el.closest('.pp-image-slot');
      if ($slot.length) { error.appendTo($slot.find('.pp-image-meta').parent()); return; }
      var $g = el.closest('.input-group, .pp-segment');
      if ($g.length) error.insertAfter($g); else error.insertAfter(el);
    },
    invalidHandler: function (e, v) {
      if (v.numberOfInvalids()) {
        PP.toast('Please correct the ' + v.numberOfInvalids() + ' highlighted field' + (v.numberOfInvalids() > 1 ? 's' : '') + '.', 'danger');
        setTimeout(function () {
          var $f = $(v.errorList[0].element);
          var $t = $f.closest('.pp-field, .pp-image-slot');
          ($t.length ? $t : $f)[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
          $f.trigger('focus');
        }, 30);
      }
    }
  });

  $.extend($.validator.messages, {
    required: 'This field is required.',
    number: 'Enter a valid number.',
    min: 'Enter a value of at least {0}.',
    max: 'Enter a value no more than {0}.'
  });

  /* Indian mobile / landline: 10-digit mobile (6-9 start) with optional +91/0,
     or landline with STD code (e.g. 0484 2523456). */
  $.validator.addMethod('phoneIN', function (v, el) {
    if (this.optional(el)) return true;
    var d = v.replace(/[\s-]/g, '');
    return /^(\+91|91|0)?[6-9]\d{9}$/.test(d) || /^0\d{2,4}\d{6,8}$/.test(d);
  }, 'Enter a valid 10-digit mobile number or landline with STD code.');

  /* Indian vehicle registration, e.g. KL-40-K-1234, KL 07 AB 1234, 22BH1234AA */
  $.validator.addMethod('vehicleNo', function (v, el) {
    if (this.optional(el)) return true;
    var s = v.toUpperCase().replace(/[\s-]/g, '');
    return /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$/.test(s) || /^\d{2}BH\d{4}[A-Z]{1,2}$/.test(s);
  }, 'Enter a valid vehicle number, e.g. KL-40-K-1234.');

  $.validator.addMethod('ifsc', function (v, el) {
    return this.optional(el) || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v.toUpperCase());
  }, 'Enter a valid 11-character IFSC, e.g. FDRL0001234.');

  $.validator.addMethod('accountNo', function (v, el) {
    return this.optional(el) || /^\d{9,18}$/.test(v.replace(/\s/g, ''));
  }, 'Account number must be 9 to 18 digits.');

  $.validator.addMethod('nonNegative', function (v, el) {
    return this.optional(el) || Number(v) >= 0;
  }, 'Value cannot be negative.');

  $.validator.addMethod('positive', function (v, el) {
    return this.optional(el) || Number(v) > 0;
  }, 'Value must be greater than zero.');

  $.validator.addMethod('username', function (v, el) {
    return this.optional(el) || /^[a-z0-9._]{3,30}$/i.test(v);
  }, 'Use 3–30 letters, numbers, dots or underscores.');

  /**
   * unique: {coll, field, exceptId(fn), normalise(fn)}
   * Case-insensitive duplicate check against a LocalStorage collection.
   */
  $.validator.addMethod('unique', function (v, el, p) {
    if (this.optional(el)) return true;
    var norm = p.normalise || function (s) { return String(s || '').trim().toLowerCase(); };
    var except = typeof p.exceptId === 'function' ? p.exceptId() : p.exceptId;
    var target = norm(v);
    return !PP.DB.all(p.coll).some(function (r) {
      return r.id !== except && (!p.scope || p.scope(r)) && norm(r[p.field]) === target;
    });
  }, function (p) { return p.message || 'This value already exists.'; });

  /** Generic callback rule: {fn(value, el) -> true | 'error message'} */
  $.validator.addMethod('custom', function (v, el, p) {
    var r = p.fn(v, el);
    $.data(el, 'pp-custom-msg', r === true ? '' : r);
    return r === true;
  }, function (p, el) { return $.data(el, 'pp-custom-msg') || 'Invalid value.'; });

  PP.normaliseVehicle = function (s) { return String(s || '').toUpperCase().replace(/[\s-]/g, ''); };
})(jQuery, window.PP);

/* GSTIN: 2-digit state + PAN (5 letters, 4 digits, 1 letter) + entity + Z + check char */
jQuery.validator.addMethod('gstin', function (v, el) {
  return this.optional(el) || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v.toUpperCase().trim());
}, 'Enter a valid 15-character GSTIN, e.g. 32AAACP1234F1Z5.');

/* HSN code: 4, 6 or 8 digits */
jQuery.validator.addMethod('hsn', function (v, el) {
  return this.optional(el) || /^\d{4}(\d{2}){0,2}$/.test(v.trim());
}, 'HSN must be 4, 6 or 8 digits, e.g. 4403.');
