import assert from 'node:assert/strict';
import { validPoint } from './validation.ts';

const now = Date.parse('2026-10-13T12:00:00Z');
const good = {
  id: '00000000-0000-0000-0000-000000000000',
  captured_at: '2026-10-13T11:59:00Z', lat: 19.076, lng: 72.8777, accuracy_m: 12,
};
assert.equal(validPoint(good, now), true);
assert.equal(validPoint({ ...good, lat: 91 }, now), false);
assert.equal(validPoint({ ...good, captured_at: '2026-09-01T00:00:00Z' }, now), false);
assert.equal(validPoint({ ...good, captured_at: '2026-10-13T12:10:00Z' }, now), false);
assert.equal(validPoint({ ...good, captured_at: '2026-10-13 11:59:00' }, now), false);
assert.equal(validPoint({ ...good, accuracy_m: 1001 }, now), false);
assert.equal(validPoint({ ...good, id: 'not-a-uuid' }, now), false);
console.log('mobile ping validation passed');
