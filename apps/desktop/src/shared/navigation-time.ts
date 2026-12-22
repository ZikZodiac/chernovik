export interface DayRange {
  from: number;
  to: number;
}

export function getLocalDayRange(now: Date = new Date()): DayRange {
  const from = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  const to = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
  ).getTime();
  return { from, to };
}
