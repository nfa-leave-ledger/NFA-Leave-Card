import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateWorkingLeaveDays,
  formatHolidayKindLabel,
  formatHolidayShortDate,
  getPhilippineHolidayForDate,
  getPhilippineHolidaysForMonth,
  getPhilippineHolidaysForYear,
  isWeekendIsoDate,
} from './philippineHolidays.ts';

test('2026 Philippine holiday calendar includes proclaimed regular and special non-working days', () => {
  assert.equal(getPhilippineHolidayForDate('2026-01-01')?.name, "New Year's Day");
  assert.equal(getPhilippineHolidayForDate('2026-02-17')?.name, 'Chinese New Year');
  assert.equal(getPhilippineHolidayForDate('2026-03-20')?.name, "Eid'l Fitr");
  assert.equal(getPhilippineHolidayForDate('2026-04-02')?.name, 'Maundy Thursday');
  assert.equal(getPhilippineHolidayForDate('2026-04-03')?.name, 'Good Friday');
  assert.equal(getPhilippineHolidayForDate('2026-04-04')?.name, 'Black Saturday');
  assert.equal(getPhilippineHolidayForDate('2026-04-09')?.name, 'Araw ng Kagitingan');
  assert.equal(getPhilippineHolidayForDate('2026-05-01')?.name, 'Labor Day');
  assert.equal(getPhilippineHolidayForDate('2026-05-27')?.name, "Eid'l Adha");
  assert.equal(getPhilippineHolidayForDate('2026-06-12')?.name, 'Independence Day');
  assert.equal(getPhilippineHolidayForDate('2026-08-21')?.name, 'Ninoy Aquino Day');
  assert.equal(getPhilippineHolidayForDate('2026-08-31')?.name, 'National Heroes Day');
  assert.equal(getPhilippineHolidayForDate('2026-11-01')?.name, "All Saints' Day");
  assert.equal(getPhilippineHolidayForDate('2026-11-02')?.name, "All Souls' Day");
  assert.equal(getPhilippineHolidayForDate('2026-11-30')?.name, 'Bonifacio Day');
  assert.equal(getPhilippineHolidayForDate('2026-12-08')?.name, 'Feast of the Immaculate Conception');
  assert.equal(getPhilippineHolidayForDate('2026-12-24')?.name, 'Christmas Eve');
  assert.equal(getPhilippineHolidayForDate('2026-12-25')?.name, 'Christmas Day');
  assert.equal(getPhilippineHolidayForDate('2026-12-30')?.name, 'Rizal Day');
  assert.equal(getPhilippineHolidayForDate('2026-12-31')?.name, 'Last Day of the Year');

  // Feb 25 (EDSA) is a Special Working Day in 2026, so it remains a working day
  assert.equal(getPhilippineHolidayForDate('2026-02-25'), null);
});

test('2025 and 2027 official proclaimed holidays resolve accurately', () => {
  assert.equal(getPhilippineHolidayForDate('2025-04-01')?.name, "Eid'l Fitr");
  assert.equal(getPhilippineHolidayForDate('2025-06-06')?.name, "Eid'l Adha");
  assert.equal(getPhilippineHolidayForDate('2025-04-17')?.name, 'Maundy Thursday');
  assert.equal(getPhilippineHolidayForDate('2025-04-18')?.name, 'Good Friday');
  assert.equal(getPhilippineHolidayForDate('2025-10-31')?.name, "All Saints' Day Eve");
  assert.equal(getPhilippineHolidayForDate('2025-02-25'), null);

  assert.equal(getPhilippineHolidayForDate('2027-02-06')?.name, 'Chinese New Year');
  assert.equal(getPhilippineHolidayForDate('2027-03-25')?.name, 'Maundy Thursday');
  assert.equal(getPhilippineHolidayForDate('2027-03-26')?.name, 'Good Friday');
  assert.equal(getPhilippineHolidayForDate('2027-08-30')?.name, 'National Heroes Day');
  assert.equal(getPhilippineHolidayForDate('2027-02-25'), null);
});

test('fallback calendar computes Easter Holy Week and last Monday of August for unproclaimed years', () => {
  const y2028 = getPhilippineHolidaysForYear(2028);
  assert.ok(y2028.some((h) => h.date === '2028-04-13' && h.name === 'Maundy Thursday'));
  assert.ok(y2028.some((h) => h.date === '2028-04-14' && h.name === 'Good Friday'));
  assert.ok(y2028.some((h) => h.date === '2028-08-28' && h.name === 'National Heroes Day'));
  assert.ok(y2028.some((h) => h.date === '2028-12-25' && h.name === 'Christmas Day'));
});

test('calculateWorkingLeaveDays excludes weekends and Philippine holidays without double counting', () => {
  // Normal Mon–Wed with no holidays (May 4–6, 2026)
  const normal = calculateWorkingLeaveDays('2026-05-04', '2026-05-06');
  assert.equal(normal.totalCalendarDays, 3);
  assert.equal(normal.workingDays, 3);
  assert.equal(normal.weekendDaysExcluded, 0);
  assert.equal(normal.weekdayHolidaysExcluded.length, 0);

  // Holy Week + weekend span: Wed Apr 1 – Mon Apr 6, 2026
  // Apr 1 (Wed: work), Apr 2 (Thu: Maundy Thu), Apr 3 (Fri: Good Fri),
  // Apr 4 (Sat: Black Sat + weekend), Apr 5 (Sun: weekend), Apr 6 (Mon: work)
  const holyWeek = calculateWorkingLeaveDays('2026-04-01', '2026-04-06');
  assert.equal(holyWeek.totalCalendarDays, 6);
  assert.equal(holyWeek.workingDays, 2);
  assert.equal(holyWeek.weekendDaysExcluded, 2);
  assert.deepEqual(
    holyWeek.weekdayHolidaysExcluded.map((h) => h.date),
    ['2026-04-02', '2026-04-03'],
  );
  assert.deepEqual(
    holyWeek.weekendHolidaysInRange.map((h) => h.date),
    ['2026-04-04'],
  );

  // Single weekday holiday (Christmas Day, Fri Dec 25, 2026)
  const singleHoliday = calculateWorkingLeaveDays('2026-12-25', '2026-12-25');
  assert.equal(singleHoliday.totalCalendarDays, 1);
  assert.equal(singleHoliday.workingDays, 0);
  assert.equal(singleHoliday.weekdayHolidaysExcluded.length, 1);

  // Single weekend day (Sat May 2, 2026)
  assert.equal(isWeekendIsoDate('2026-05-02'), true);
  assert.equal(isWeekendIsoDate('2026-05-04'), false);
  const singleWeekend = calculateWorkingLeaveDays('2026-05-02', '2026-05-02');
  assert.equal(singleWeekend.workingDays, 0);
  assert.equal(singleWeekend.weekendDaysExcluded, 1);

  // Cross-year range: Dec 29, 2026 (Tue) – Jan 4, 2027 (Mon)
  // Dec 29 work, Dec 30 Rizal Day, Dec 31 Last Day of Year, Jan 1 New Year's Day,
  // Jan 2 Sat, Jan 3 Sun, Jan 4 work => 2 working days
  const crossYear = calculateWorkingLeaveDays('2026-12-29', '2027-01-04');
  assert.equal(crossYear.totalCalendarDays, 7);
  assert.equal(crossYear.workingDays, 2);
  assert.equal(crossYear.weekendDaysExcluded, 2);
  assert.deepEqual(
    crossYear.weekdayHolidaysExcluded.map((h) => h.date),
    ['2026-12-30', '2026-12-31', '2027-01-01'],
  );

  // Invalid / reversed range
  assert.equal(calculateWorkingLeaveDays('2026-05-10', '2026-05-05').workingDays, 0);
  assert.equal(formatHolidayShortDate('2026-04-02'), 'Apr 2');
});

test('getPhilippineHolidaysForMonth and formatHolidayKindLabel return accurate monthly lists', () => {
  const june2026 = getPhilippineHolidaysForMonth(2026, 5);
  assert.deepEqual(
    june2026.map((h) => `${h.date}:${h.name}`),
    ['2026-06-12:Independence Day'],
  );

  const dec2026 = getPhilippineHolidaysForMonth(2026, 11);
  assert.equal(dec2026.length, 5);
  assert.equal(dec2026[0].name, 'Feast of the Immaculate Conception');
  assert.equal(dec2026[2].name, 'Christmas Day');
  assert.equal(formatHolidayKindLabel('regular'), 'Regular Holiday');
  assert.equal(formatHolidayKindLabel('special_non_working'), 'Special (Non-Working)');

  // July and September 2026 have no proclaimed holidays
  assert.equal(getPhilippineHolidaysForMonth(2026, 6).length, 0);
  assert.equal(getPhilippineHolidaysForMonth(2026, 8).length, 0);
  assert.equal(getPhilippineHolidaysForMonth(2026, 12).length, 0);
});
