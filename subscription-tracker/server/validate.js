
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const bad = (message) => new HttpError(400, message);

// Positive integer id 
export function parseId(value, label = 'id') {
  const s = String(value ?? '');
  if (!/^\d{1,10}$/.test(s)) throw bad(`Invalid ${label}`);
  const n = Number(s);
  if (n < 1 || n > 2147483647) throw bad(`Invalid ${label}`);
  return n;
}

export function parseIdList(value, label = 'id list', max = 50) {
  if (value === undefined || value === null || value === '') return [];
  const parts = Array.isArray(value) ? value : String(value).split(',');
  const clean = parts.map((p) => String(p).trim()).filter(Boolean);
  if (clean.length > max) throw bad(`Too many values for ${label}`);
  return clean.map((p) => parseId(p, label));
}

export function parsePrice(value, label = 'price') {
  const s = String(value ?? '').trim();
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) throw bad(`${label} must be a number from 0 to 999999.99`);
  return s;
}

// A real calendar date in YYYY-MM-DD form ('2026-02-30' is rejected)
export function parseDate(value, label = 'date') {
  const s = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw bad(`${label} must be a date (YYYY-MM-DD)`);
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
    throw bad(`${label} is not a real calendar date`);
  }
  return s;
}


export function parseText(value, label, { max, required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw bad(`${label} is required`);
    return null;
  }
  if (typeof value !== 'string') throw bad(`${label} must be text`);
  // eslint-disable-next-line no-control-regex
  const s = value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
  if (!s) {
    if (required) throw bad(`${label} is required`);
    return null;
  }
  if (s.length > max) throw bad(`${label} must be at most ${max} characters`);
  return s;
}

// Value must be one of a fixed list (e.g. the ENUM values read from the database)
export function parseOneOf(value, allowed, label) {
  if (!allowed.includes(value)) throw bad(`Invalid ${label}`);
  return value;
}

export function parseEmail(value) {
  const s = parseText(value, 'Email', { max: 255, required: true }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw bad('Please enter a valid email address');
  return s;
}

// Escapes LIKE wildcards so a search for "100%" or "a_b" matches those literal characters
// (the value is still bound as a parameter; this only stops % and _ acting as wildcards).
export const escapeLike = (s) => s.replace(/[\\%_]/g, '\\$&');
