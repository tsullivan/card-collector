/**
 * Web app that writes collection entries to this spreadsheet. Each deck is a
 * tab with the same columns; `Collection` is the default deck.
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

var DEFAULT_DECK = 'Collection';
var LOG_SHEET = 'Log';
var MAX_DECK_NAME = 100;

var FINISHES = ['nonfoil', 'foil', 'etched'];
/** A transfer is logged in one cell, which holds at most 50,000 characters. */
var MAX_MOVES = 100;
var MAX_PLAN_CHARS = 45000;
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
  // Only reads, so it doesn't wait for the lock.
  if (request.op === 'decks') {
    try {
      return reply_(listDecks_());
    } catch (err) {
      console.error(err && err.stack ? err.stack : err);
      return reply_(error_('internal', true, String(err)));
    }
  }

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
  if (request.op === 'decks') return null;
  if (!filled(request.id) || request.id.length > 100) return 'Bad id';
  if (request.op === 'transfer') return validateMoves_(request.moves);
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
  if (entry.deck !== undefined && !validDeck_(entry.deck)) return 'Bad deck';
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

/**
 * Moves are {from, to, key, quantity}: `quantity` copies of the row with `key`
 * (scryfallId|finish|condition|language) go from one deck tab to another.
 */
function validateMoves_(moves) {
  if (!Array.isArray(moves) || moves.length === 0) return 'Missing moves';
  if (moves.length > MAX_MOVES) return 'At most ' + MAX_MOVES + ' moves per request';
  for (var i = 0; i < moves.length; i++) {
    var m = moves[i];
    var at = 'Move ' + (i + 1) + ': ';
    if (!m || typeof m !== 'object') return at + 'not an object';
    if (!validDeck_(m.from)) return at + 'bad from';
    if (!validDeck_(m.to)) return at + 'bad to';
    if (m.from.toLowerCase() === m.to.toLowerCase()) return at + 'from and to are the same deck';
    var parts = typeof m.key === 'string' ? m.key.split('|') : [];
    if (
      parts.length !== 4 || parts[0] === '' || FINISHES.indexOf(parts[1]) < 0 ||
      CONDITIONS.indexOf(parts[2]) < 0 || !/^[a-z]{2,3}$/.test(parts[3])
    ) {
      return at + 'bad key';
    }
    var q = m.quantity;
    if (typeof q !== 'number' || !isFinite(q) || Math.floor(q) !== q || q < 1 || q > 999) {
      return at + 'quantity must be 1 to 999';
    }
  }
  return null;
}

/** A usable deck name: the same rules as src/lib/decks.ts. */
function validDeck_(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= MAX_DECK_NAME &&
    name === name.trim() &&
    !/[\u0000-\u001f\u007f]/.test(name) &&
    name.toLowerCase() !== LOG_SHEET.toLowerCase()
  );
}

function deckOf_(entry) {
  return entry.deck === undefined ? DEFAULT_DECK : entry.deck;
}

/** Must only run while holding the script lock. */
function handle_(request) {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var log = sheet_(book, LOG_SHEET, LOG_COLUMNS, 0);
  recover_(book, log);

  var previous = findRow_(log, LOG.id, request.id);
  if (previous) {
    // Recovery has run, so this row is done or needs a manual check.
    return JSON.parse(String(log.getRange(previous, LOG.result).getValue()));
  }
  if (request.op === 'transfer') return transfer_(book, log, request);

  var entry = request.entry;
  var rows = deckSheet_(book, deckOf_(entry));
  if (!rows) {
    return error_('not_a_deck', false, 'The tab "' + deckOf_(entry) + '" isn\'t a deck');
  }
  var key = [entry.scryfallId, entry.finish, entry.condition, entry.language].join('|');
  var row = findRow_(rows, COL.key, key);

  if (request.op === 'adjust' && !row) {
    var missing = error_('missing_row', false, 'There is no row to adjust');
    appendLog_(log, request, key, 0, 0, DONE, JSON.stringify(missing));
    SpreadsheetApp.flush();
    return missing;
  }

  var before = row ? quantityAt_(rows, row) : 0;
  var after = Math.max(0, before + entry.quantity);
  var logRow = appendLog_(log, request, key, before, after, STARTED, '');
  SpreadsheetApp.flush();

  apply_(rows, request.op, entry, key, row, after);
  return finish_(log, logRow, success_(request.op, before, after));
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
function recover_(book, log) {
  var logRow;
  while ((logRow = findRow_(log, LOG.status, STARTED))) {
    var values = log.getRange(logRow, 1, 1, LOG_COLUMNS.length).getValues()[0];
    var op = String(values[LOG.op - 1]);
    var entry = JSON.parse(String(values[LOG.entry - 1]));
    if (op === 'transfer') {
      finish_(log, logRow, settle_(book, entry));
      continue;
    }
    var key = String(values[LOG.key - 1]);
    var before = Number(values[LOG.before - 1]);
    var after = Number(values[LOG.after - 1]);
    // Entries logged before decks existed have no deck, and went to Collection.
    var rows = deckSheet_(book, deckOf_(entry));
    if (!rows) {
      finish_(log, logRow, error_('needs_check', false, 'Check this row by hand'));
      continue;
    }
    var row = findRow_(rows, COL.key, key);
    var current = row ? quantityAt_(rows, row) : 0;

    if (current === after) {
      finish_(log, logRow, success_(op, before, after));
    } else if (current === before) {
      apply_(rows, op, entry, key, row, after);
      finish_(log, logRow, success_(op, before, after));
    } else {
      finish_(log, logRow, error_('needs_check', false, 'Check this row by hand'));
    }
  }
}

/**
 * Moves cards between deck tabs in one step. The whole plan is checked before
 * anything is written, so a refused transfer changes nothing.
 */
function transfer_(book, log, request) {
  var planned = planTransfer_(book, request.moves);
  var text = planned.ok ? JSON.stringify(planned.plan) : '';
  if (planned.ok && text.length > MAX_PLAN_CHARS) {
    planned = error_('too_large', false, 'Too many moves for one request: send fewer');
  }
  if (!planned.ok) {
    appendLog_(log, request, '', '', '', DONE, JSON.stringify(planned), JSON.stringify(request.moves));
    SpreadsheetApp.flush();
    return planned;
  }
  var logRow = appendLog_(log, request, planned.plan.summary, '', '', STARTED, '', text);
  SpreadsheetApp.flush();
  return finish_(log, logRow, settle_(book, JSON.parse(text)));
}

/**
 * Works out every row a transfer changes: its quantity before and after, and,
 * for a row that will be new, a copy of the source row to start from.
 */
function planTransfer_(book, moves) {
  var tabs = {};
  var load = function (name) {
    var id = name.toLowerCase();
    if (!tabs[id]) {
      var sheet = findSheet_(book, name);
      if (sheet && !usableDeck_(sheet)) return null;
      tabs[id] = { name: sheet ? sheet.getName() : name, exists: !!sheet, rows: sheet ? keyIndex_(sheet) : {} };
    }
    return tabs[id];
  };
  var cells = {};
  var order = [];
  var cell = function (tab, key) {
    var id = tab.name.toLowerCase() + '\n' + key;
    if (!cells[id]) {
      var found = tab.rows[key];
      cells[id] = { deck: tab.name, key: key, before: found ? found.quantity : 0, after: 0, delta: 0 };
      order.push(id);
    }
    return cells[id];
  };
  var cards = 0;
  var pairs = [];
  for (var i = 0; i < moves.length; i++) {
    var m = moves[i];
    var at = 'Move ' + (i + 1) + ': ';
    var from = load(m.from);
    var to = load(m.to);
    if (!from) return error_('not_a_deck', false, at + 'the tab "' + m.from + '" isn\'t a deck');
    if (!to) return error_('not_a_deck', false, at + 'the tab "' + m.to + '" isn\'t a deck');
    if (!from.exists) return error_('not_a_deck', false, at + 'there is no tab "' + m.from + '"');
    if (!from.rows[m.key]) {
      return error_('missing_row', false, at + '"' + from.name + '" has no row ' + m.key);
    }
    cell(from, m.key).delta -= m.quantity;
    cell(to, m.key).delta += m.quantity;
    cards += m.quantity;
    var pair = from.name + ' → ' + to.name;
    if (pairs.indexOf(pair) < 0) pairs.push(pair);
  }
  var out = [];
  for (var j = 0; j < order.length; j++) {
    var c = cells[order[j]];
    if (c.delta === 0) continue;
    c.after = c.before + c.delta;
    if (c.after < 0) {
      var name = sourceRow_(tabs, c.key)[0];
      return error_('not_enough', false,
        '"' + c.deck + '" has ' + c.before + ' of ' + name + ' (' + c.key + '), but the moves take ' + -c.delta);
    }
    var planCell = { deck: c.deck, key: c.key, before: c.before, after: c.after };
    if (c.before === 0) planCell.template = toTemplate_(sourceRow_(tabs, c.key));
    out.push(planCell);
  }
  return {
    ok: true,
    plan: { summary: cards + ' cards: ' + pairs.join('; '), cards: cards, cells: out },
  };
}

/** Values of a row with `key` in any tab the transfer read. */
function sourceRow_(tabs, key) {
  for (var id in tabs) {
    if (tabs[id].rows[key]) return tabs[id].rows[key].values;
  }
  return [];
}

/**
 * Brings every row in the plan to its `after` quantity. A row already there is
 * left alone, so this also finishes a transfer that was interrupted. A row that
 * matches neither side was changed by someone else and needs a person.
 */
function settle_(book, plan) {
  var decks = [];
  var byDeck = {};
  plan.cells.forEach(function (c) {
    var id = c.deck.toLowerCase();
    if (!byDeck[id]) { byDeck[id] = []; decks.push(id); }
    byDeck[id].push(c);
  });
  var conflicts = [];
  var now = new Date();
  decks.forEach(function (id) {
    var cellsHere = byDeck[id];
    var sheet = deckSheet_(book, cellsHere[0].deck);
    if (!sheet) {
      conflicts = conflicts.concat(cellsHere);
      return;
    }
    var index = keyIndex_(sheet);
    var appends = [];
    var deletes = [];
    cellsHere.forEach(function (c) {
      var found = index[c.key];
      var current = found ? found.quantity : 0;
      if (current === c.after) return;
      if (current !== c.before) {
        conflicts.push(c);
      } else if (c.after === 0) {
        deletes.push(found.row);
      } else if (found) {
        sheet.getRange(found.row, COL.quantity).setValue(c.after);
        sheet.getRange(found.row, COL.updated).setValue(now);
      } else {
        appends.push(fromTemplate_(c.template, c.after, now));
      }
    });
    // New rows go below the existing ones, so deleting afterwards doesn't shift them.
    if (appends.length) writeRows_(sheet, sheet.getLastRow() + 1, appends, NUMERIC_COLUMNS);
    deletes.sort(function (a, b) { return b - a; }).forEach(function (row) { sheet.deleteRow(row); });
  });
  if (conflicts.length) {
    return error_('needs_check', false, 'Check these rows by hand: ' +
      conflicts.map(function (c) { return c.deck + ' ' + c.key; }).join('; '));
  }
  return {
    ok: true,
    action: 'transferred',
    cards: plan.cards,
    changes: plan.cells.map(function (c) {
      return { deck: c.deck, key: c.key, before: c.before, after: c.after };
    }),
  };
}

/** Rows of a deck tab by key: {row, quantity, values}. The first row wins. */
function keyIndex_(sheet) {
  var index = {};
  var last = sheet.getLastRow();
  if (last < 2) return index;
  var values = sheet.getRange(2, 1, last - 1, COLLECTION_COLUMNS.length).getValues();
  for (var i = 0; i < values.length; i++) {
    var key = String(values[i][COL.key - 1]);
    if (key && !index[key]) {
      index[key] = { row: i + 2, quantity: Number(values[i][COL.quantity - 1]) || 0, values: values[i] };
    }
  }
  return index;
}

/** A row's values, made safe for JSON: dates become {date: ISO text}. */
function toTemplate_(values) {
  return values.map(function (v) {
    return Object.prototype.toString.call(v) === '[object Date]' ? { date: v.toISOString() } : v;
  });
}

function fromTemplate_(template, quantity, now) {
  var row = template.map(function (v) {
    return v && typeof v === 'object' && v.date ? new Date(v.date) : v;
  });
  row[COL.quantity - 1] = quantity;
  row[COL.updated - 1] = now;
  return row;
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
  writeRows_(sheet, row, [values], numericColumns);
}

/** Writes several rows at once, with one format call per run of text columns. */
function writeRows_(sheet, row, rows, numericColumns) {
  var width = rows[0].length;
  for (var column = 1; column <= width; column++) {
    if (numericColumns.indexOf(column) >= 0) continue;
    var end = column;
    while (end < width && numericColumns.indexOf(end + 1) < 0) end++;
    sheet.getRange(row, column, rows.length, end - column + 1).setNumberFormat('@');
    column = end;
  }
  sheet.getRange(row, 1, rows.length, width).setValues(rows);
  for (var r = 0; r < rows.length; r++) {
    for (var c = 1; c <= width; c++) {
      var wanted = rows[r][c - 1];
      if (typeof wanted !== 'string' || !/^[=+\-@']/.test(wanted)) continue;
      var cell = sheet.getRange(row + r, c);
      if (cell.getFormula() !== '' || cell.getValue() !== wanted) cell.setValue("'" + wanted);
    }
  }
}

function appendLog_(log, request, key, before, after, status, result, entryText) {
  var row = log.getLastRow() + 1;
  writeRow_(log, row, [
    request.id, new Date(), request.op,
    entryText !== undefined ? entryText : JSON.stringify(request.entry), key,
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

/** The tab named `name`, ignoring letter case, or null. */
function findSheet_(book, name) {
  var exact = book.getSheetByName(name);
  if (exact) return exact;
  var wanted = name.toLowerCase();
  var all = book.getSheets();
  for (var i = 0; i < all.length; i++) {
    if (all[i].getName().toLowerCase() === wanted) return all[i];
  }
  return null;
}

/** Whether a tab has the deck header, so it's safe to write rows into. */
function isDeckSheet_(sheet) {
  if (sheet.getLastRow() === 0) return false;
  return (
    String(sheet.getRange(1, 1).getValue()) === COLLECTION_COLUMNS[0] &&
    String(sheet.getRange(1, COL.key).getValue()) === COLLECTION_COLUMNS[COL.key - 1]
  );
}

/**
 * The tab for a deck, created on its first entry. Null when a tab with that
 * name holds something else, so it's never written into.
 */
function deckSheet_(book, name) {
  var sheet = findSheet_(book, name);
  if (sheet && !usableDeck_(sheet)) return null;
  return header_(sheet || book.insertSheet(name), COLLECTION_COLUMNS, COL.key);
}

/** Empty, a deck, or Collection, which predates the check and is trusted as it is. */
function usableDeck_(sheet) {
  return sheet.getLastRow() === 0 || sheet.getName() === DEFAULT_DECK || isDeckSheet_(sheet);
}

/** Collection and every other deck tab. */
function listDecks_() {
  var decks = [DEFAULT_DECK];
  var all = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  for (var i = 0; i < all.length; i++) {
    var name = all[i].getName();
    if (name === DEFAULT_DECK || !validDeck_(name)) continue;
    if (isDeckSheet_(all[i])) decks.push(name);
  }
  return { ok: true, decks: decks };
}

function sheet_(book, name, columns, hiddenColumn) {
  return header_(book.getSheetByName(name) || book.insertSheet(name), columns, hiddenColumn);
}

/** Gives an empty tab its header row. */
function header_(sheet, columns, hiddenColumn) {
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
