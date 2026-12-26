/** When the app was built, in the phone's notation and time zone. */
export function formatBuild(
  timestamp: string,
  locale = navigator.language,
): string {
  const moment = new Date(timestamp);
  return Number.isNaN(moment.getTime())
    ? timestamp // None in development.
    : moment.toLocaleString(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
}
