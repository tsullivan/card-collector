/**
 * Web app that writes collection entries to this spreadsheet.
 *
 * Apps Script web apps can't set HTTP status codes, so every reply has status
 * 200 and errors are {ok: false, code, retryable}.
 */

var COLLECTION_COLUMNS = [
  'Name', 'Kind', 'Details', 'Set', 'Set Name', 'Collector #', 'Finish', 'Condition',
  'Language', 'Quantity', 'Price USD (each)', 'Scryfall ID', 'Scryfall URL', 'Image URL',
  'First Added', 'Last Updated', 'Key',
];
var LOG_COLUMNS = ['ID', 'Time', 'Operation', 'Entry', 'Key', 'Before', 'After', 'Status', 'Result'];

/** 1-based column numbers. */
var COL = { quantity: 10, price: 11, firstAdded: 15, updated: 16, key: 17 };
var LOG = { id: 1, time: 2, op: 3, entry: 4, key: 5, before: 6, after: 7, status: 8, result: 9 };
var NUMERIC_COLUMNS = [COL.quantity, COL.price, COL.firstAdded, COL.updated];

var STARTED = 'started';
var DONE = 'done';
var NEEDS_CHECK = 'needs manual check';

var FINISHES = ['nonfoil', 'foil', 'etched'];
var CONDITIONS = ['NM', 'LP', 'MP', 'HP', 'DMG'];

/** Health check: open the /exec URL in a browser. */
function doGet() {
  return reply_({ ok: true });
}

function doPost(e) {
  var request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_(error_('invalid', false, 'The request is not JSON'));
  }
  var token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!token || !request || request.token !== token) {
    return reply_(error_('bad_token', false));
  }
  var problem = validate_(request);
  if (problem) return reply_(error_('invalid', false, problem));

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return reply_(error_('busy', true));
  }
  try {
    return reply_(handle_(request));
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    return reply_(error_('internal', true, String(err)));
  } finally {
    lock.releaseLock();
  }
}

function reply_(body) {
  return ContentService.createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

function error_(code, retryable, message) {
  var out = { ok: false, code: code, retryable: retryable };
  if (message) out.message = message;
  return out;
}

/** Returns a description of what's wrong, or null. */
function validate_(request) {
  var text = function (v) { return typeof v === 'string'; };
  var filled = function (v) { return text(v) && v.length > 0; };
  if (!filled(request.id) || request.id.length > 100) return 'Bad id';
  if (request.op !== 'add' && request.op !== 'adjust') return 'Bad operation';
  var entry = request.entry;
  if (!entry || typeof entry !== 'object') return 'Missing entry';
  var required = ['scryfallId', 'name', 'set', 'collectorNumber'];
  for (var i = 0; i < required.length; i++) {
    if (!filled(entry[required[i]])) return 'Missing ' + required[i];
  }
  var optional = ['details', 'setName', 'scryfallUrl', 'imageUrl'];
  for (var j = 0; j < optional.length; j++) {
    if (!text(entry[optional[j]])) return 'Bad ' + optional[j];
  }
  if (entry.kind !== 'Card' && entry.kind !== 'Token') return 'Bad kind';
  if (FINISHES.indexOf(entry.finish) < 0) return 'Bad finish';
  if (CONDITIONS.indexOf(entry.condition) < 0) return 'Bad condition';
  if (!text(entry.language) || !/^[a-z]{2,3}$/.test(entry.language)) return 'Bad language';
  if (!text(entry.priceUsd) || !/^(\d+(\.\d+)?)?$/.test(entry.priceUsd)) return 'Bad price';
  var q = entry.quantity;
  if (typeof q !== 'number' || !isFinite(q) || Math.floor(q) !== q) return 'Bad quantity';
  // A zero change would leave crash recovery unable to tell if it was applied.
  if (request.op === 'add' && (q < 1 || q > 99)) return 'Quantity must be 1 to 99';
  if (request.op === 'adjust' && q === 0) return 'Quantity change must not be zero';
  return null;
}

/** Must only run while holding the script lock. */
function handle_(request) {
  var sheets = sheets_();
  recover_(sheets);

  var previous = findRow_(sheets.log, LOG.id, request.id);
  if (previous) {
    // Recovery has run, so this row is done or needs a manual check.
    return JSON.parse(String(sheets.log.getRange(previous, LOG.result).getValue()));
  }

  var entry = request.entry;
  var key = [entry.scryfallId, entry.finish, entry.condition, entry.language].join('|');
  var row = findRow_(sheets.collection, COL.key, key);

  if (request.op === 'adjust' && !row) {
    var missing = error_('missing_row', false, 'There is no row to adjust');
    appendLog_(sheets.log, request, key, 0, 0, DONE, JSON.stringify(missing));
    SpreadsheetApp.flush();
    return missing;
  }

  var before = row ? quantityAt_(sheets.collection, row) : 0;
  var after = Math.max(0, before + entry.quantity);
  var logRow = appendLog_(sheets.log, request, key, before, after, STARTED, '');
  SpreadsheetApp.flush();

  apply_(sheets.collection, request.op, entry, key, row, after);
  return finish_(sheets.log, logRow, success_(request.op, before, after));
}

function success_(op, before, after) {
  var action;
  if (op === 'add') action = before === 0 ? 'appended' : 'merged';
  else action = after === 0 ? 'deleted' : 'adjusted';
  return { ok: true, action: action, quantity: after };
}

function finish_(log, logRow, result) {
  SpreadsheetApp.flush();
  log.getRange(logRow, LOG.status, 1, 2)
    .setValues([[result.ok ? DONE : NEEDS_CHECK, JSON.stringify(result)]]);
  SpreadsheetApp.flush();
  return result;
}

/** Finishes any operation that was interrupted after its intent was logged. */
function recover_(sheets) {
  var logRow;
  while ((logRow = findRow_(sheets.log, LOG.status, STARTED))) {
    var values = sheets.log.getRange(logRow, 1, 1, LOG_COLUMNS.length).getValues()[0];
    var op = String(values[LOG.op - 1]);
    var entry = JSON.parse(String(values[LOG.entry - 1]));
    var key = String(values[LOG.key - 1]);
    var before = Number(values[LOG.before - 1]);
    var after = Number(values[LOG.after - 1]);
    var row = findRow_(sheets.collection, COL.key, key);
    var current = row ? quantityAt_(sheets.collection, row) : 0;

    if (current === after) {
      finish_(sheets.log, logRow, success_(op, before, after));
    } else if (current === before) {
      apply_(sheets.collection, op, entry, key, row, after);
      finish_(sheets.log, logRow, success_(op, before, after));
    } else {
      finish_(sheets.log, logRow, error_('needs_check', false, 'Check this row by hand'));
    }
  }
}

/** Sets the row for `key` to quantity `after`; 0 means no row. */
function apply_(sheet, op, entry, key, row, after) {
  var now = new Date();
  if (after === 0) {
    if (row) sheet.deleteRow(row);
    return;
  }
  var price = entry.priceUsd === '' ? '' : Number(entry.priceUsd);
  if (row) {
    sheet.getRange(row, COL.quantity).setValue(after);
    sheet.getRange(row, COL.updated).setValue(now);
    if (op === 'add' && price !== '') sheet.getRange(row, COL.price).setValue(price);
    return;
  }
  writeRow_(sheet, sheet.getLastRow() + 1, [
    entry.name, entry.kind, entry.details, entry.set, entry.setName, entry.collectorNumber,
    entry.finish, entry.condition, entry.language, after, price, entry.scryfallId,
    entry.scryfallUrl, entry.imageUrl, now, now, key,
  ], NUMERIC_COLUMNS);
}

/**
 * Writes one row. Text columns are made plain text first, because names such as
 * "+2 Mace" can be read as formulas. Anything that still turns into a formula
 * or changes is rewritten with an apostrophe, which forces text.
 */
function writeRow_(sheet, row, values, numericColumns) {
  for (var column = 1; column <= values.length; column++) {
    if (numericColumns.indexOf(column) < 0) sheet.getRange(row, column).setNumberFormat('@');
  }
  sheet.getRange(row, 1, 1, values.length).setValues([values]);
  for (var c = 1; c <= values.length; c++) {
    var wanted = values[c - 1];
    if (typeof wanted !== 'string' || !/^[=+\-@']/.test(wanted)) continue;
    var cell = sheet.getRange(row, c);
    if (cell.getFormula() !== '' || cell.getValue() !== wanted) cell.setValue("'" + wanted);
  }
}

function appendLog_(log, request, key, before, after, status, result) {
  var row = log.getLastRow() + 1;
  writeRow_(log, row, [
    request.id, new Date(), request.op, JSON.stringify(request.entry), key,
    before, after, status, result,
  ], [LOG.time, LOG.before, LOG.after]);
  return row;
}

function quantityAt_(sheet, row) {
  return Number(sheet.getRange(row, COL.quantity).getValue()) || 0;
}

/** The row whose cell in `column` is exactly `value`, or 0. */
function findRow_(sheet, column, value) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var found = sheet.getRange(2, column, last - 1, 1)
    .createTextFinder(value)
    .matchEntireCell(true)
    .matchCase(true)
    .findNext();
  return found ? found.getRow() : 0;
}

function sheets_() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  return {
    collection: sheet_(book, 'Collection', COLLECTION_COLUMNS, COL.key),
    log: sheet_(book, 'Log', LOG_COLUMNS, 0),
  };
}

function sheet_(book, name, columns, hiddenColumn) {
  var sheet = book.getSheetByName(name);
  if (!sheet) sheet = book.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, columns.length).setValues([columns]);
    sheet.setFrozenRows(1);
    if (hiddenColumn) sheet.hideColumns(hiddenColumn);
  }
  return sheet;
}

/**
 * Run from the editor to test. Adds one "+2 Mace" row, then sends the same id
 * again: both replies should match, and the quantity should stay 1.
 */
function testDoPost() {
  var token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!token) throw new Error('Set the TOKEN script property first');
  var request = {
    token: token,
    id: 'test-' + Utilities.getUuid(),
    op: 'add',
    entry: {
      scryfallId: 'e882c9f9-bf30-46b6-bedc-379d2c80e5cb', name: '+2 Mace', kind: 'Card',
      details: '', set: 'afr', setName: 'Adventures in the Forgotten Realms',
      collectorNumber: '1', finish: 'nonfoil', condition: 'NM', language: 'en', quantity: 1,
      priceUsd: '0.17', scryfallUrl: 'https://scryfall.com/card/afr/1', imageUrl: '',
    },
  };
  var event = { postData: { contents: JSON.stringify(request) } };
  Logger.log(doPost(event).getContent());
  Logger.log(doPost(event).getContent());
}
