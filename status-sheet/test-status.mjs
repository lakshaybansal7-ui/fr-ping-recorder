import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const grid = Array.from({ length: 10 }, () => Array(12).fill(''));
grid[4][1] = 'Ops Agent ID';
grid[4][5] = 'CLM';
grid[4].splice(6, 3, 'Uploads / 15m', 'Uploads / 30m', 'Uploads today');
grid[5].splice(0, 5, 'Phone', '123', 'Existing Name', 'HYD', 'user@example.com');
grid[5][5] = 'Existing CLM';
grid[6][0] = 'All enrolled IDs';
const range = (row, col, height = 1, width = 1) => ({
  getDisplayValue: () => String(grid[row - 1][col - 1] ?? ''),
  getDisplayValues: () => grid.slice(row - 1, row - 1 + height)
    .map(values => values.slice(col - 1, col - 1 + width).map(value => String(value ?? ''))),
  getValue: () => grid[row - 1][col - 1],
  setValue(value) { grid[row - 1][col - 1] = value; },
  setValues(values) { values.forEach((line, i) => line.forEach((value, j) => {
    grid[row - 1 + i][col - 1 + j] = value;
  })); },
  setNumberFormat() {},
});
const sheet = {
  getLastRow: () => grid.findIndex(row => row[0] === 'All enrolled IDs') + 1,
  getRange(a, b, c, d) {
    if (typeof a === 'string') {
      const match = a.match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
      const col = letters => [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0);
      return range(Number(match[2]), col(match[1]),
        match[4] ? Number(match[4]) - Number(match[2]) + 1 : 1,
        match[3] ? col(match[3]) - col(match[1]) + 1 : 1);
    }
    return range(a, b, c, d);
  },
  insertRowsBefore(row, count) { grid.splice(row - 1, 0, ...Array.from({ length: count }, () => Array(12).fill(''))); },
};
const payload = { checked_at: '2026-10-26T13:00:00Z', rows: [
  { ops_agent_id: '123', last15: 2, last30: 3, today: 4, total: 5,
    median_gap: 3, latest_upload_at: '2026-10-26T12:59:00Z' },
  { ops_agent_id: '456', email: 'user@example.com', device_model: 'New phone',
    last15: 1, last30: 1, today: 1, total: 1, median_gap: null,
    latest_upload_at: '2026-10-26T12:58:00Z' },
] };
let title, triggers = [{ getHandlerFunction: () => 'refreshPingStatus' }];
const book = { getId: () => 'REDACTED_ID',
  getSheetByName: () => sheet, rename: value => { title = value; } };
const context = {
  SpreadsheetApp: { getActiveSpreadsheet: () => book, flush() {} },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(payload) }) },
  ScriptApp: { getOAuthToken: () => 'test', getProjectTriggers: () => triggers,
    deleteTrigger: trigger => { triggers = triggers.filter(value => value !== trigger); },
    newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create: () =>
      triggers.push({ getHandlerFunction: () => 'refreshPingStatus' }) }) }) }) },
  Utilities: { formatDate: () => '26 Oct 2026, 18:30' },
  Date, Map, Set, Number, Array, JSON, Error,
};
runInNewContext(readFileSync(new URL('Code.gs', import.meta.url), 'utf8') + '\ninstallStatusTrigger()', context);
assert.equal(grid[5][2], 'Existing Name');
assert.equal(grid[5][5], 'Existing CLM');
assert.deepEqual(grid[6].slice(0, 5), ['New phone', '456', '', '', 'user@example.com']);
assert.equal(grid[6][5], '');
assert.equal(grid[7][0], 'All enrolled IDs');
assert.deepEqual(grid[7].slice(6, 10), [3, 4, 5, 6]);
assert.equal(triggers.length, 1);
assert.match(title, /18:30 IST$/);
console.log('Status refresh check passed');
