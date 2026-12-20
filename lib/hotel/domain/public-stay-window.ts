/** Validate a public stay against the property's calendar and booking limits. */
export function isPublicStayWindowAllowed(
  property: { timezone: string; minStayNights: number; maxStayNights: number },
  checkIn: string,
  checkOut: string,
  now = new Date(),
) {
  const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: property.timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (key: string) => parts.find(value => value.type === key)!.value;
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  return Number.isInteger(nights) && checkIn >= today &&
    nights >= property.minStayNights && nights <= Math.min(31, property.maxStayNights);
}
