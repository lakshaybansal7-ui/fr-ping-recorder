import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const header = Array(20).fill('');
header[0] = 'Status'; header[1] = 'E Code'; header[11] = 'Region'; header[19] = 'OG:\nSA_ID';
const hrHeader = Array(20).fill('');
hrHeader[2] = 'person STATUS'; hrHeader[3] = 'EMPLOYEE CODE'; hrHeader[4] = 'EMPLOYEE NAME';
hrHeader[7] = 'DESIGNATION'; hrHeader[11] = 'MAIN LOCATION';
hrHeader[17] = 'Personal Email'; hrHeader[19] = 'Category';
const fr = [[], [], [], header], hr = [hrHeader];
for (let i = 1; i <= 191; i++) {
  const f = Array(20).fill(''), h = Array(20).fill('');
  f[0] = 'Active'; f[1] = String(i); f[11] = 'Hyderabad'; f[19] = String(1000 + i);
  h[3] = String(i); h[17] = `FR${i}@example.com`;
  fr.push(f); hr.push(h);
}
const ignored = Array(20).fill(''); ignored[0] = 'Inactive'; ignored[1] = '201'; ignored[19] = '1201';
fr.push(ignored);
const pilot = Array(20).fill(''), pilotHr = Array(20).fill('');
pilot[0] = 'Active'; pilot[1] = 'FY202'; pilotHr[3] = 'FY202'; pilotHr[17] = 'user@example.com';
fr.push(pilot); hr.push(pilotHr);
const pending = Array(20).fill('');
pending[2] = 'CONFIRM DOJ PENDING'; pending[3] = 'FY203'; pending[4] = 'Pending FR';
pending[7] = 'Field Recruiter'; pending[11] = 'Pune';
pending[17] = 'user@example.com'; pending[19] = 'HouseHelp';
hr.push(pending);
const resigned = Array(20).fill(''), resignedHr = [...pending];
resigned[0] = 'Resign'; resigned[1] = 'FY204';
resignedHr[3] = 'FY204'; resignedHr[17] = 'user@example.com';
fr.push(resigned); hr.push(resignedHr);
let sent;
const tab = values => ({ getLastRow: () => values.length,
  getRange: (row, column, count) => ({ getDisplayValues: () => values.slice(row - 1, row - 1 + count) }) });
const context = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ({ getId: () => 'REDACTED_ID',
    getSheetByName: name => tab(name === 'FR Level Review - HH' ? fr : hr) }) },
  ScriptApp: { getOAuthToken: () => 'test-token' },
  UrlFetchApp: { fetch: (_url, options) => { sent = options; return { getResponseCode: () => 200, getContentText: () => '{}' }; } },
  console,
};
runInNewContext(readFileSync(new URL('Code.gs', import.meta.url), 'utf8') + '\nsyncFrEmailEnrollment()', context);
const rows = JSON.parse(sent.payload).rows;
assert.equal(rows.length, 194);
assert.deepEqual(rows[0], { email: 'user@example.com', ops_agent_id: '1001' });
assert.deepEqual(rows.at(-3), { email: 'user@example.com', ops_agent_id: 'REDACTED_ID' });
assert.deepEqual(rows.at(-2), { email: 'user@example.com', ops_agent_id: 'REDACTED_ID' });
assert.deepEqual(rows.at(-1), { email: 'user@example.com', ops_agent_id: 'REDACTED_ID' });
assert.equal(sent.headers.Authorization, 'Bearer test-token');
console.log('Hawkish sync check passed');
