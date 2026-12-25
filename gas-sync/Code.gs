const HAWKISH_ID = 'REDACTED_ID';
const SYNC_URL = 'https://example.invalid';
// Active CLMs from OG_Attendance_V3 > clm details (26 Oct 2026).
const CLM_EMAILS = {
  kudalpandey: 'user@example.com',
  ravindrabandujadhav: 'user@example.com',
  roshanpralhaddode: 'user@example.com',
  amirqureshi: 'user@example.com',
  rushikeshovhal: 'user@example.com',
  pushpendrasingh: 'user@example.com',
  sunilsamal: 'user@example.com',
  nagarajacs: 'user@example.com',
  vishwavijay: 'user@example.com',
  sumitshrikantsingh: 'user@example.com',
  devindrav: 'user@example.com',
  tusharpatil: 'user@example.com',
  arvindkumarvishwakarma: 'user@example.com',
  ashishwakale: 'user@example.com',
  tribhuvanrajpatjaiswal: 'user@example.com',
  anandas: 'user@example.com',
  bhodanapusaisohith: 'user@example.com',
  viveksonawane: 'user@example.com',
  vishwanathreddy: 'user@example.com',
  aftab: 'user@example.com',
  kushalja: 'user@example.com',
  // Names currently used in FR <> CLM Mapping.
  priyankatatikayala: 'user@example.com',
  amrutakamble: 'user@example.com',
  debasharma: 'user@example.com',
  debendra: 'user@example.com',
  person: 'user@example.com',
  rayappa: 'user@example.com',
  kudal: 'user@example.com',
  ravindrajadhav: 'user@example.com',
  roshan: 'user@example.com',
  roshandode: 'user@example.com',
  amir: 'user@example.com',
  sunilkumarsamal: 'user@example.com',
  sumitsingh: 'user@example.com',
  devindra: 'user@example.com',
  tusharshankarpatil: 'user@example.com',
  arvind: 'user@example.com',
  arvindvishwakarma: 'user@example.com',
  tribhuwan: 'user@example.com',
  tribhuwanjaiswal: 'user@example.com',
  ananda: 'user@example.com',
  saisohith: 'user@example.com',
  aftabbarid: 'user@example.com',
};

function syncFrEmailEnrollment() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  if (!book || book.getId() !== HAWKISH_ID) throw Error('Script is not bound to Hawkish');
  const frTab = book.getSheetByName('FR Level Review - HH');
  const hrTab = book.getSheetByName("HR Data (Don't edit)");
  const fr = frTab.getRange(4, 1, frTab.getLastRow() - 3, 20).getDisplayValues();
  const hr = hrTab.getRange(1, 1, hrTab.getLastRow(), 20).getDisplayValues();
  if (fr[0][0].trim() !== 'Status' || fr[0][1].trim() !== 'E Code' ||
      fr[0][11].trim() !== 'Region' ||
      fr[0][19].replace(/\s+/g, ' ').trim().toUpperCase() !== 'OG: SA_ID' ||
      hr[0][2].trim() !== 'person STATUS' || hr[0][3].trim() !== 'EMPLOYEE CODE' ||
      hr[0][4].trim() !== 'EMPLOYEE NAME' || hr[0][7].trim() !== 'DESIGNATION' ||
      hr[0][11].trim() !== 'MAIN LOCATION' || hr[0][17].trim() !== 'Personal Email')
    throw Error('Hawkish headers changed');

  const byCode = new Map(), conflicts = new Set();
  for (const row of hr.slice(1)) {
    const code = row[3].trim().toUpperCase(), email = row[17].trim().toLowerCase().replace(/^[\s•]+/, '');
    if (!code || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) continue;
    if (byCode.has(code) && byCode.get(code) !== email) conflicts.add(code);
    byCode.set(code, email);
  }

  const pendingHr = hr.slice(1).filter(row =>
    row[2].trim().toUpperCase() === 'CONFIRM DOJ PENDING' &&
    ['FIELD RECRUITER', 'SENIOR FIELD RECRUITER'].includes(row[7].trim().toUpperCase()) &&
    row[3].trim());
  const pendingCodes = new Set(pendingHr.map(row => row[3].trim().toUpperCase()));
  const frCodes = new Set(fr.slice(1).map(row => row[1].trim().toUpperCase()));
  const pendingOnly = pendingHr.filter(row => !frCodes.has(row[3].trim().toUpperCase())).map(row => {
    const item = Array(20).fill('');
    item[0] = 'CONFIRM DOJ PENDING'; item[1] = row[3]; item[2] = row[4]; item[11] = row[11];
    return item;
  });

  const rows = [], emails = new Set(), ids = new Set(), frById = new Map();
  let missingEmail = 0, pilotIds = 0;
  for (const row of [...fr.slice(1), ...pendingOnly]) {
    const status = row[0].trim().toUpperCase(), code = row[1].trim().toUpperCase();
    if (!code || !(['ACTIVE', 'PIP'].includes(status) || pendingCodes.has(code))) continue;
    const email = byCode.get(code);
    let id = row[19].trim();
    if (!email || conflicts.has(code)) { missingEmail++; continue; }
    if (!/^\d+$/.test(id)) {
      const digits = code.replace(/\D/g, '');
      if (!digits) throw Error('FR without OA ID has no numeric E-code');
      id = (code.startsWith('FY') ? '82' : '81') + digits.padStart(10, '0');
      pilotIds++;
    }
    if (emails.has(email) || ids.has(id)) throw Error('Duplicate FR email or OA ID');
    emails.add(email); ids.add(id);
    rows.push({ email, ops_agent_id: id });
    frById.set(id, { code, name: row[2].trim(), region: row[11].trim().toUpperCase() });
  }
  if (!rows.length || rows.length > 500) throw Error('Unexpected roster size: ' + rows.length);

  const response = UrlFetchApp.fetch(SYNC_URL, {
    method: 'post', contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    payload: JSON.stringify({ rows }), muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200)
    throw Error('Enrollment sync failed: ' + response.getResponseCode() + ' ' + response.getContentText().slice(0, 180));
  const result = JSON.parse(response.getContentText());
  if (Array.isArray(result.stale)) {
    try { sendStaleLocationAlerts(result.stale, frById, book); }
    catch (error) { console.error('Location alert failed: ' + error); }
  }
  console.log('FR enrollment sync: ' + response.getContentText() + '; missing email ' + missingEmail + '; pilot IDs ' + pilotIds);
}

function sendStaleLocationAlerts(stale, frById, book) {
  const time = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'HHmm');
  if (time < '0730' || time >= '1900' || !stale.length) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) return;
  try {
    const mapping = book.getSheetByName('FR <> CLM Mapping');
    const values = mapping.getRange(1, 1, mapping.getLastRow(), 6).getDisplayValues();
    if (values[0][0] !== 'FR E-code' || values[0][5] !== 'CLM Name')
      throw Error('FR <> CLM Mapping headers changed');
    const clmByCode = new Map(values.slice(1).map(row => [row[0].trim().toUpperCase(), row[5].trim()]));
    const props = PropertiesService.getScriptProperties();
    const byEmail = new Map();
    for (const item of stale) {
      const fr = frById.get(item.ops_agent_id);
      if (!fr || !['HYDERABAD', 'HYD', 'PUNE'].includes(fr.region) ||
          !Number.isFinite(Date.parse(item.last_ping_at)) ||
          ![item.pings_1h, item.pings_3h, item.pings_today].every(count =>
            Number.isSafeInteger(count) && count >= 0)) continue;
      const key = 'location_alert_' + item.ops_agent_id;
      if (props.getProperty(key) === item.last_ping_at) continue;
      const clm = clmByCode.get(fr.code);
      if (!clm) { console.log('No CLM for FR ' + fr.code); continue; }
      const email = clmEmail(clm);
      if (!email) { console.log('No unambiguous CLM email for ' + clm); continue; }
      if (!byEmail.has(email)) byEmail.set(email, []);
      byEmail.get(email).push({ fr, item, key });
    }
    for (const [email, alerts] of byEmail) {
      const lines = alerts.map(({ fr, item }) =>
        fr.name + ' (' + fr.code + '): location has not been shared since ' +
        Utilities.formatDate(new Date(item.last_ping_at), 'Asia/Kolkata', 'dd MMM yyyy, h:mm a') + ' IST' +
        '\nPings received: last 1 hour ' + item.pings_1h + ', last 3 hours ' + item.pings_3h +
        ', today since 7:00 AM IST ' + item.pings_today);
      MailApp.sendEmail(email, 'FR location not shared for over 30 minutes',
        'Please check that location and tracking are on for:\n\n' + lines.join('\n\n') +
        '\n\nNo newer GPS ping has reached the recorder.',
        { htmlBody: alertHtml(alerts) });
      for (const { item, key } of alerts) props.setProperty(key, item.last_ping_at);
    }
  } finally { lock.releaseLock(); }
}

function alertHtml(alerts) {
  const safe = value => String(value).replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const cell = value => '<td style="border:1px solid #dce2e8;padding:9px 12px">' + safe(value) + '</td>';
  const rows = alerts.map(({ fr, item }) => '<tr>' +
    cell(fr.name) + cell(fr.code) +
    cell(Utilities.formatDate(new Date(item.last_ping_at), 'Asia/Kolkata', 'dd MMM yyyy, h:mm a') + ' IST') +
    cell(item.pings_1h) + cell(item.pings_3h) + cell(item.pings_today) + '</tr>').join('');
  return '<div style="font:14px Arial,sans-serif;color:#233044;max-width:860px">' +
    '<p>Please check that location and tracking are on for these FRs:</p>' +
    '<table style="border-collapse:collapse;width:100%"><thead><tr style="background:#edf3f8">' +
    ['FR name', 'E-code', 'Last shared (IST)', 'Pings · 1 hour', 'Pings · 3 hours', 'Pings · today since 7 AM IST']
      .map(label => '<th scope="col" style="border:1px solid #dce2e8;padding:9px 12px;text-align:left">' + label + '</th>').join('') +
    '</tr></thead><tbody>' + rows + '</tbody></table>' +
    '<p>No newer GPS ping has reached the recorder. <a href="https://example.invalid">Open FR Day Path</a></p></div>';
}

function clmEmail(name) {
  return CLM_EMAILS[String(name || '').toLowerCase().replace(/[^a-z]/g, '')] || null;
}

function installDailyTrigger() {
  for (const trigger of ScriptApp.getProjectTriggers())
    if (trigger.getHandlerFunction() === 'syncFrEmailEnrollment') ScriptApp.deleteTrigger(trigger);
  ScriptApp.newTrigger('syncFrEmailEnrollment').timeBased().atHour(8).nearMinute(45)
    .everyDays(1).inTimezone('Asia/Kolkata').create();
}
