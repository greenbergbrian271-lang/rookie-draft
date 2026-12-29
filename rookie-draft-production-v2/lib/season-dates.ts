// Football season dates, worked out from the calendar so nothing needs changing each year.
const DAY = 86400000;
const pad = (n: number) => String(n).padStart(2, "0");
export const dateKey = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;

/** The season a date belongs to. January and February are the end of the season that began the year before. */
export const footballSeasonYear = (d = new Date()) => (d.getMonth() < 2 ? d.getFullYear() - 1 : d.getFullYear());

/** A day counted from Labor Day (first Monday in September), at noon so clock changes can't move it to another date. */
function fromLaborDay(year: number, days: number) {
  const weekday = new Date(year, 8, 1).getDay();
  return new Date(year, 8, 1 + ((8 - weekday) % 7) + days, 12);
}
/** Wednesday after Labor Day: every regular-season NFL game is on or after it, every preseason game before it. */
export const nflSeasonStart = (year: number) => fromLaborDay(year, 2);
/** Wednesday before college football's Week 0. */
export const cfbSeasonStart = (year: number) => fromLaborDay(year, -12);

/** Whether a YYYYMMDD day is in an NFL regular season or playoffs, rather than preseason or the offseason. */
export function inNflSeason(day: string) {
  const year = Number(day.slice(0, 4)),
    month = Number(day.slice(4, 6));
  return month <= 2 || day >= dateKey(nflSeasonStart(year));
}

/** Weeks from a season's start to a date, held to the weeks the picker offers. */
export function weeksSince(start: Date, now: Date, weeks: number) {
  return Math.min(weeks - 1, Math.max(0, Math.floor((now.getTime() - start.getTime()) / (7 * DAY))));
}

/** First and last Thursday of the full-season college schedule load (Week 0 through mid-December), in UTC. */
export function cfbSeasonThursdays(year: number) {
  const at = (days: number) => {
    const d = fromLaborDay(year, days);
    return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 16));
  };
  return { first: at(-11), last: at(101) };
}
