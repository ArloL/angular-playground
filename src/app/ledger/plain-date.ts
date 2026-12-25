/** A calendar day as `YYYY-MM-DD`, without a time zone; sorts as text. */
export type PlainDate = string;

/** The day on the phone's own calendar. */
export function toPlainDate(moment: Date): PlainDate {
  const year = String(moment.getFullYear()).padStart(4, '0');
  const month = String(moment.getMonth() + 1).padStart(2, '0');
  const day = String(moment.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** `Fri, Dec 25`, with the year unless it is the current one. */
export function formatPlainDate(
  date: PlainDate,
  today: PlainDate,
  locale = navigator.language,
): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(locale, {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
  });
}
