import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const sent = [], properties = new Map();
const lastPing = '2026-10-26T05:00:00Z';
const context = {
  Utilities: { formatDate: (_date, _zone, pattern) => pattern === 'HHmm' ? '1200' : '26 Oct 2026, 12:00 PM' },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
  PropertiesService: { getScriptProperties: () => ({
    getProperty: key => properties.get(key), setProperty: (key, value) => properties.set(key, value),
  }) },
  MailApp: { sendEmail: (...args) => sent.push(args) },
  console,
};
runInNewContext(readFileSync(new URL('Code.gs', import.meta.url), 'utf8'), context);
assert.equal(context.clmEmail('Sunil Kumar Samal'), 'user@example.com');
assert.equal(context.clmEmail('Priyanka Tatikayala'), 'user@example.com');
assert.equal(context.clmEmail('person'), 'user@example.com');
assert.equal(context.clmEmail('Sharvar Sayed'), null); // inactive
const book = { getSheetByName: () => ({ getLastRow: () => 2, getRange: () => ({ getDisplayValues: () => [
  ['FR E-code', '', '', '', '', 'CLM Name'], ['123', '', '', '', '', 'Nagaraja CS'],
] }) }) };
const fr = new Map([
  ['456', { code: '123', name: 'FR One', region: 'HYDERABAD' }],
  ['789', { code: '123', name: 'FR BLR', region: 'BANGALORE' }],
]);
const stale = [
  { ops_agent_id: '456', last_ping_at: lastPing, pings_1h: 1, pings_3h: 7, pings_today: 32 },
  { ops_agent_id: '789', last_ping_at: lastPing, pings_1h: 0, pings_3h: 0, pings_today: 0 },
];
context.sendStaleLocationAlerts(stale, fr, book);
context.sendStaleLocationAlerts(stale, fr, book);
assert.equal(sent.length, 1);
assert.equal(sent[0][0], 'user@example.com');
assert.match(sent[0][1], /30 minutes/);
assert.match(sent[0][2], /FR One/);
assert.match(sent[0][2], /location has not been shared since/);
assert.match(sent[0][2], /last 1 hour 1, last 3 hours 7, today since 7:00 AM IST 32/);
assert.match(sent[0][3].htmlBody, /<table[\s>]/);
assert.match(sent[0][3].htmlBody, /<th scope="col"/);
assert.match(sent[0][3].htmlBody, /FR One/);
assert.doesNotMatch(sent[0][2], /FR BLR/);
assert.equal(properties.get('location_alert_456'), lastPing);
assert.match(context.alertHtml([{ fr: { name: '<FR>', code: '123' }, item: stale[0] }]), /&lt;FR&gt;/);
console.log('Location alert check passed');
