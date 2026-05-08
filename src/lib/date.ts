const DAY_MS = 24 * 60 * 60 * 1000;

export function getWeekStart(date: Date) {
  const normalized = new Date(date);
  normalized.setHours(0, 0, 0, 0);
  const day = normalized.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  normalized.setDate(normalized.getDate() + diff);
  return normalized;
}

export function addDays(date: Date, days: number) {
  return new Date(date.getTime() + DAY_MS * days);
}

export function formatCycleLabel(cycleDays: number) {
  if (cycleDays === 7) return "週1";
  if (cycleDays === 30) return "月1";
  return `${cycleDays}日ごと`;
}
