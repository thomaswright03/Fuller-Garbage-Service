import { addDays, startOfWeek, weekdayOf } from "./util";

/**
 * City of Phoenix trash/recycling holiday rules.
 * Source (checked 2026-12-13): https://www.phoenix.gov/administration/departments/publicworks/popular-requests-resources/holiday-collection-schedule.html
 * Collection only changes for Thanksgiving, Christmas and New Year's Day. On the holiday there is no pickup;
 * that day's customers are picked up the next day, and every later day that week moves one day (Friday → Saturday).
 * No change for MLK, Presidents, Cesar Chavez, Memorial, Juneteenth, Independence, Labor, Indigenous Peoples' or Veterans Day.
 */
export const PHOENIX_HOLIDAY_SOURCE = "https://www.phoenix.gov/administration/departments/publicworks/popular-requests-resources/holiday-collection-schedule.html";

export type CityHoliday = { date: string; name: string };

/** Thanksgiving (4th Thursday of November), Christmas and New Year's Day for a year, as YYYY-MM-DD. */
export function cityHolidays(year: number): CityHoliday[] {
  const nov1 = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const thanks = 1 + ((4 - nov1 + 7) % 7) + 21;
  const iso = (m: number, d: number) => `${year}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return [
    { date: iso(1, 1), name: "New Year's Day" },
    { date: iso(11, thanks), name: "Thanksgiving" },
    { date: iso(12, 25), name: "Christmas" },
  ];
}

/** The city holiday that falls on a weekday (Mon–Fri) in the Sun–Sat week of this date, if any. */
export function holidayInWeek(date: string): CityHoliday | null {
  const sun = startOfWeek(date);
  const sat = addDays(sun, 6);
  const years = new Set([Number(sun.slice(0, 4)), Number(sat.slice(0, 4))]);
  for (const y of years) for (const h of cityHolidays(y)) {
    const wd = new Date(h.date + "T12:00:00Z").getUTCDay();
    if (h.date >= sun && h.date <= sat && wd >= 1 && wd <= 5) return h;
  }
  return null;
}

/**
 * Whose pickup happens on this date under the city rules: the weekday name, or null for none (the holiday itself).
 * `moved` is true when the date's customers differ from a normal week.
 */
export function cityPickupDay(date: string): { day: string | null; moved: boolean; holiday: CityHoliday | null } {
  const h = holidayInWeek(date);
  if (!h || date < h.date) return { day: weekdayOf(date), moved: false, holiday: h };
  if (date === h.date) return { day: null, moved: true, holiday: h };
  // After the holiday: serve the previous day's customers (Saturday picks up Friday's).
  const prev = addDays(date, -1);
  const prevWd = new Date(prev + "T12:00:00Z").getUTCDay();
  if (prevWd === 0 || prevWd === 6) return { day: weekdayOf(date), moved: false, holiday: h };
  return { day: weekdayOf(prev), moved: true, holiday: h };
}
