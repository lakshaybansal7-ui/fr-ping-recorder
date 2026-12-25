const STATUS_SHEET_ID = 'REDACTED_ID';
const STATUS_URL = 'https://example.invalid';

function refreshPingStatus() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    if (!book || book.getId() !== STATUS_SHEET_ID) throw Error('Wrong spreadsheet');
    const sheet = book.getSheetByName('Ping status');
    if (!sheet || sheet.getRange('B5').getDisplayValue() !== 'Ops Agent ID' ||
        sheet.getRange('G5:I5').getDisplayValues()[0].join('|') !==
        'Uploads / 15m|Uploads / 30m|Uploads today') throw Error('Status sheet headers changed');

    const response = UrlFetchApp.fetch(STATUS_URL, {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    });
    if (response.getResponseCode() !== 200)
      throw Error('Status API failed: ' + response.getResponseCode());
    const { checked_at: checkedAt, rows } = JSON.parse(response.getContentText());
    if (!Array.isArray(rows) || !rows.length || rows.length >= 500 ||
        !Number.isFinite(Date.parse(checkedAt))) throw Error('Invalid status response');
    const byId = new Map();
    for (const row of rows) {
      if (!/^\d+$/.test(row.ops_agent_id) || byId.has(row.ops_agent_id) ||
          !['last15', 'last30', 'today', 'total'].every(key =>
            Number.isSafeInteger(row[key]) && row[key] >= 0) ||
          (row.latest_upload_at && !Number.isFinite(Date.parse(row.latest_upload_at))))
        throw Error('Invalid status row');
      byId.set(row.ops_agent_id, row);
    }

    const existing = sheet.getRange(6, 1, sheet.getLastRow() - 5, 5).getDisplayValues();
    const footer = existing.findIndex(row => row[0] === 'All enrolled IDs');
    if (footer < 0) throw Error('Totals row missing');
    const ids = existing.slice(0, footer).map(row => row[1].trim());
    if (new Set(ids).size !== ids.length || ids.some(id => !byId.has(id)))
      throw Error('Sheet roster does not match Supabase');
    const newRows = rows.filter(row => !ids.includes(row.ops_agent_id));
    const footerRow = footer + 6;
    if (newRows.length) {
      sheet.insertRowsBefore(footerRow, newRows.length);
      sheet.getRange(footerRow, 1, newRows.length, 5).setValues(newRows.map(row =>
        [row.device_model || '', row.ops_agent_id, '', '', row.email || '']));
      sheet.getRange(footerRow, 7, newRows.length, 4).setNumberFormat('#,##0');
      sheet.getRange(footerRow, 11, newRows.length, 1).setNumberFormat('0.0');
      sheet.getRange(footerRow, 12, newRows.length, 1).setNumberFormat('dd mmm yyyy hh:mm');
    }
    const ordered = [...ids.map(id => byId.get(id)), ...newRows];
    sheet.getRange(6, 7, ordered.length, 6).setValues(ordered.map(row => [
      row.last15, row.last30, row.today, row.total, row.median_gap ?? '',
      row.latest_upload_at ? new Date(row.latest_upload_at) : '',
    ]));
    const sums = ['last15', 'last30', 'today', 'total'].map(key =>
      rows.reduce((total, row) => total + row[key], 0));
    sheet.getRange(footerRow + newRows.length, 7, 1, 4).setValues([sums]);
    sheet.getRange('B2').setValue(new Date(checkedAt));
    book.rename('FR Ping Recorder Status — ' +
      Utilities.formatDate(new Date(checkedAt), 'Asia/Kolkata', 'dd MMM yyyy, HH:mm') + ' IST');
    SpreadsheetApp.flush();
    if (sheet.getRange(footerRow + newRows.length, 10).getValue() !== sums[3])
      throw Error('Sheet totals did not save');
  } finally {
    lock.releaseLock();
  }
}

function installStatusTrigger() {
  refreshPingStatus();
  for (const trigger of ScriptApp.getProjectTriggers())
    if (trigger.getHandlerFunction() === 'refreshPingStatus') ScriptApp.deleteTrigger(trigger);
  ScriptApp.newTrigger('refreshPingStatus').timeBased().everyMinutes(15).create();
}
