import { addDays } from "@/lib/date";

const DATE_KEY_LOCALE = "sv-SE";

export function normalizeDateOnly(value: Date) {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function dateKey(value: Date) {
  return normalizeDateOnly(value).toLocaleDateString(DATE_KEY_LOCALE);
}

export function isSunday(value: Date) {
  return value.getDay() === 0;
}

export function isSaturday(value: Date) {
  return value.getDay() === 6;
}

export function isOperatingDay(
  value: Date,
  nonOperatingDateKeys: Set<string>,
  operatingOverrideDateKeys: Set<string> = new Set(),
) {
  if (isSunday(value)) return false;
  if (isSaturday(value)) return operatingOverrideDateKeys.has(dateKey(value));
  return !nonOperatingDateKeys.has(dateKey(value));
}

export function addOperatingDays(
  fromDate: Date,
  operatingDays: number,
  nonOperatingDateKeys: Set<string>,
  operatingOverrideDateKeys: Set<string> = new Set(),
) {
  let current = normalizeDateOnly(fromDate);
  let remaining = operatingDays;
  while (remaining > 0) {
    current = addDays(current, 1);
    if (isOperatingDay(current, nonOperatingDateKeys, operatingOverrideDateKeys)) {
      remaining -= 1;
    }
  }
  return current;
}
