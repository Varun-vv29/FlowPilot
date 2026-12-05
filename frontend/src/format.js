// Date and time formats fixed by DESIGN.md: times as local HH:MM, dates as "9 Dec 2026".

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-12-05T04:30:00.000Z" → "10:00" (browser's local time)
export function formatTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// "2026-12-09" or an ISO time → "9 Dec 2026"
export function formatDate(value) {
  // A plain date ("2026-12-09") is read as that calendar day, not converted from UTC
  const plain = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = plain ? new Date(`${value}T00:00:00`) : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

// A submitted value for display: dates formatted, missing values as "–"
export function formatValue(value, field) {
  if (value === undefined || value === null || value === '') return '–';
  if (field && field.type === 'date') return formatDate(value);
  return String(value);
}
