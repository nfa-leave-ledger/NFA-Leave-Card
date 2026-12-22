import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEAVE_PRESET_OPTIONS,
  addDaysToIsoDate,
  calculateInclusiveLeaveDays,
  computeTardiDayEquivalent,
  formatLeaveCardPeriod,
  formatPresetParticulars,
  formatTardiParticulars,
  getAutoLeaveDeductions,
  getLeavePresetById,
  getPresetCodeOrLabel,
  parseIsoDateParts,
} from './leavePresets.ts';

test('LEAVE_PRESET_OPTIONS contains all 16 leave preset types in order with selective short terms', () => {
  assert.equal(LEAVE_PRESET_OPTIONS.length, 16);
  assert.deepEqual(
    LEAVE_PRESET_OPTIONS.map((p) => p.label),
    [
      'Vacation Leave',
      'Mandatory/Force Leave',
      'Sick Leave',
      'Maternity Leave',
      'Paternity Leave',
      'Special Privilege Leave',
      'Solo Parent Leave',
      'Study Leave',
      'VAWC Leave',
      'Rehabilitation Leave',
      'Special leave benefits for woman',
      'Special Emergency (Calamity) Leave',
      'Monetization of leave for credits',
      'Terminal Leave',
      'Adoption Leave',
      'LC/Tardi',
    ],
  );

  assert.equal(getLeavePresetById('sick-leave').shortTerm, 'SL');
  assert.equal(getLeavePresetById('vacation-leave').shortTerm, 'VL');
  assert.equal(getLeavePresetById('solo-parent-leave').shortTerm, null);
  assert.equal(getPresetCodeOrLabel(getLeavePresetById('sick-leave')), 'SL');
  assert.equal(getPresetCodeOrLabel(getLeavePresetById('adoption-leave')), 'Adoption Leave');
  assert.equal(getPresetCodeOrLabel(getLeavePresetById('lc-tardi')), 'LC/Tardi');
});

test('calculateInclusiveLeaveDays and addDaysToIsoDate compute exact leave spans', () => {
  assert.equal(calculateInclusiveLeaveDays('2026-05-04', '2026-05-04'), 1);
  assert.equal(calculateInclusiveLeaveDays('2026-05-04', '2026-05-06'), 3);
  assert.equal(calculateInclusiveLeaveDays('2026-05-06', '2026-05-04'), 0);
  assert.equal(addDaysToIsoDate('2026-05-04', 2), '2026-05-06');
  assert.deepEqual(parseIsoDateParts('2026-05-04'), { year: '2026', mmdd: '05/04' });
});

test('formatPresetParticulars formats code/label with optional date range and day count', () => {
  const sl = getLeavePresetById('sick-leave');
  const solo = getLeavePresetById('solo-parent-leave');
  const lcTardi = getLeavePresetById('lc-tardi');

  assert.equal(formatPresetParticulars(sl, '', '', ''), 'SL');
  assert.equal(formatPresetParticulars(sl, '2026-05-04', '2026-05-06', '3'), 'SL (05/04–05/06, 3 days)');
  assert.equal(formatPresetParticulars(solo, '2026-06-10', '2026-06-10', '1'), 'Solo Parent Leave (06/10, 1 day)');
  assert.equal(formatPresetParticulars(lcTardi, '', '', ''), 'LC/Tardi');
});

test('getAutoLeaveDeductions populates the matching VL or SL deduction field from working days', () => {
  const vl = getLeavePresetById('vacation-leave');
  const fl = getLeavePresetById('mandatory-force-leave');
  const sl = getLeavePresetById('sick-leave');
  const spl = getLeavePresetById('special-privilege-leave');
  const ml = getLeavePresetById('maternity-leave');

  assert.deepEqual(getAutoLeaveDeductions(vl, '3'), { vlDeduction: '3', slDeduction: '0' });
  assert.deepEqual(getAutoLeaveDeductions(fl, '2'), { vlDeduction: '2', slDeduction: '0' });
  assert.deepEqual(getAutoLeaveDeductions(sl, '4'), { vlDeduction: '0', slDeduction: '4' });
  assert.deepEqual(getAutoLeaveDeductions(spl, '2'), { vlDeduction: '0', slDeduction: '0' });
  assert.deepEqual(getAutoLeaveDeductions(ml, '10'), { vlDeduction: '0', slDeduction: '0' });
  assert.deepEqual(getAutoLeaveDeductions(vl, ''), { vlDeduction: '0', slDeduction: '0' });
  assert.deepEqual(getAutoLeaveDeductions(sl, '0'), { vlDeduction: '0', slDeduction: '0' });
  assert.deepEqual(getAutoLeaveDeductions(vl, '-1'), { vlDeduction: '0', slDeduction: '0' });
});

test('computeTardiDayEquivalent converts 169 minutes ÷ 480 to 0.352 and handles combined d-h-m', () => {
  const res169 = computeTardiDayEquivalent('0', '0', '169');
  assert.equal(res169.totalEquivalent, 0.352);
  assert.equal(res169.formatted, '0.352');
  assert.equal(res169.formulaLabel, '169 min ÷ 480 = 0.352');

  const resHours = computeTardiDayEquivalent('0', '4', '0');
  assert.equal(resHours.totalEquivalent, 0.5);
  assert.equal(resHours.formatted, '0.500');

  const resMixed = computeTardiDayEquivalent('1', '2', '60');
  // 1 + 0.25 + 0.125 = 1.375
  assert.equal(resMixed.totalEquivalent, 1.375);
  assert.equal(resMixed.formatted, '1.375');

  const resEmpty = computeTardiDayEquivalent('', '', '');
  assert.equal(resEmpty.totalEquivalent, 0);
  assert.equal(resEmpty.formatted, '0');
});

test('formatTardiParticulars and formatLeaveCardPeriod match NFA Leave Card notation', () => {
  assert.equal(formatTardiParticulars('0', '0', '169', '1'), 'LC/Tardi 0-0-169 1x');
  assert.equal(formatTardiParticulars('0', '0', '169', ''), 'LC/Tardi 0-0-169');
  assert.equal(formatTardiParticulars('', '', '', ''), 'LC/Tardi');

  assert.equal(formatLeaveCardPeriod('2026-07-01', '2026-07-31'), '07/1-31');
  assert.equal(formatLeaveCardPeriod('2026-07-15', '2026-07-15'), '07/15');
  assert.equal(formatLeaveCardPeriod('', ''), '');
});

