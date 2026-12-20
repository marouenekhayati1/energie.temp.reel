const SHEET_ID = "18TxUO_KZ5gd7j2gMTfkJyIqltLf86Pgre7sp1kRaiPI";
const HEADERS = ["date", "time", "conso", "prod", "delta", "g1", "g2", "randa", "bvm", "smt", "aux"];
const DAILY_SUMMARY_SHEET = "BILAN_JOURNALIER";
const DAILY_HEADERS = ["date", "conso", "prod", "g1", "g2", "randa", "bvm", "smt", "aux"];
const STOPPAGE_SHEET = "stoppage";
const STOPPAGE_BUILD_SHEET = "__STOPPAGE_REBUILD_TMP__";
const STOPPAGE_HEADERS = [
  "group", "startDate", "startTime", "endDate", "endTime",
  "durationSec", "type", "state", "lastObservedDate", "lastObservedTime"
];
const STOPPAGE_BATCH_SIZE = 20;
const STOPPAGE_REBUILD_STATE_KEY = "stoppageRebuildState";
const MAX_GAP_SEC = 300;
const STOP_POWER_THRESHOLD = 0.4;
const MIN_STOP_SEC = 3 * 60;
const LONG_STOP_SEC = 90 * 60;
const DAY_SHEET_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function fmtTime_(v) {
  if (typeof v === "string") return v.substring(0, 8);
  if (Object.prototype.toString.call(v) === "[object Date]") {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), "HH:mm:ss");
  }
  return String(v || "").substring(0, 8);
}

function cellToSec_(v) {
  if (Object.prototype.toString.call(v) === "[object Date]") {
    return (v.getHours() * 3600) + (v.getMinutes() * 60) + v.getSeconds();
  }
  const s = String(v || "00:00:00").substring(0, 8);
  const h = Number(s.substring(0, 2)) || 0;
  const m = Number(s.substring(3, 5)) || 0;
  const sec = Number(s.substring(6, 8)) || 0;
  return (h * 3600) + (m * 60) + sec;
}

function emptyStat_() {
  return { conso: 0, prod: 0, g1: 0, g2: 0, randa: 0, bvm: 0, smt: 0, aux: 0 };
}

function getOrCreateDailySummarySheet_(ss) {
  let summary = ss.getSheetByName(DAILY_SUMMARY_SHEET);
  if (!summary) {
    summary = ss.insertSheet(DAILY_SUMMARY_SHEET);
    summary.appendRow(DAILY_HEADERS);
  }
  return summary;
}

function findSummaryRowIndex_(summarySheet, dateStr) {
  const lastRow = summarySheet.getLastRow();
  if (lastRow < 2) return -1;
  const dates = summarySheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < dates.length; i++) {
    const cellDate = Object.prototype.toString.call(dates[i][0]) === "[object Date]"
      ? Utilities.formatDate(dates[i][0], Session.getScriptTimeZone(), "yyyy-MM-dd")
      : String(dates[i][0]).substring(0, 10);
    if (cellDate === dateStr) return i + 2;
  }
  return -1;
}

function computeSheetEnergy_(sheet) {
  const lastRow = sheet.getLastRow();
  const stat = emptyStat_();
  if (lastRow < 3) return stat;

  const values = sheet.getRange(2, 2, lastRow - 1, 10).getValues();
  let prevSec = cellToSec_(values[0][0]);
  let previous = values[0].slice(1).map(value => Number(value) || 0);

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const currSec = cellToSec_(row[0]);
    const dt = currSec - prevSec;
    const current = row.slice(1).map(value => Number(value) || 0);

    if (dt > 0 && dt <= MAX_GAP_SEC) {
      const factor = (dt / 3600) * 0.5;
      stat.conso += factor * (previous[0] + current[0]);
      stat.prod += factor * (previous[1] + current[1]);
      stat.g1 += factor * (previous[3] + current[3]);
      stat.g2 += factor * (previous[4] + current[4]);
      stat.randa += factor * (previous[5] + current[5]);
      stat.bvm += factor * (previous[6] + current[6]);
      stat.smt += factor * (previous[7] + current[7]);
      stat.aux += factor * (previous[8] + current[8]);
    }

    prevSec = currSec;
    previous = current;
  }
  return stat;
}

function rebuildDailySummary() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const summary = getOrCreateDailySummarySheet_(ss);
  const daySheets = ss.getSheets()
    .filter(sheet => DAY_SHEET_REGEX.test(sheet.getName()))
    .sort((a, b) => a.getName().localeCompare(b.getName()));
  const rows = daySheets.map(sheet => {
    const stat = computeSheetEnergy_(sheet);
    return [
      sheet.getName(), stat.conso, stat.prod, stat.g1, stat.g2,
      stat.randa, stat.bvm, stat.smt, stat.aux
    ];
  });

  summary.clearContents();
  summary.appendRow(DAILY_HEADERS);
  if (rows.length > 0) {
    summary.getRange(2, 1, rows.length, DAILY_HEADERS.length).setValues(rows);
  }
}

function updateDailySummaryIncremental_(ss, dateStr, previousRow, newRow) {
  if (!previousRow || !newRow) return;
  const dt = cellToSec_(newRow[1]) - cellToSec_(previousRow[1]);
  if (dt <= 0 || dt > MAX_GAP_SEC) return;

  const factor = (dt / 3600) * 0.5;
  const delta = [
    factor * ((Number(previousRow[2]) || 0) + (Number(newRow[2]) || 0)),
    factor * ((Number(previousRow[3]) || 0) + (Number(newRow[3]) || 0)),
    factor * ((Number(previousRow[5]) || 0) + (Number(newRow[5]) || 0)),
    factor * ((Number(previousRow[6]) || 0) + (Number(newRow[6]) || 0)),
    factor * ((Number(previousRow[7]) || 0) + (Number(newRow[7]) || 0)),
    factor * ((Number(previousRow[8]) || 0) + (Number(newRow[8]) || 0)),
    factor * ((Number(previousRow[9]) || 0) + (Number(newRow[9]) || 0)),
    factor * ((Number(previousRow[10]) || 0) + (Number(newRow[10]) || 0))
  ];

  const summary = getOrCreateDailySummarySheet_(ss);
  const rowIndex = findSummaryRowIndex_(summary, dateStr);
  if (rowIndex === -1) {
    summary.appendRow([dateStr].concat(delta));
    return;
  }

  const current = summary.getRange(rowIndex, 2, 1, 8).getValues()[0];
  summary.getRange(rowIndex, 2, 1, 8).setValues([current.map((value, i) =>
    (Number(value) || 0) + delta[i]
  )]);
}

function readPowerCell_(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const power = Number(value);
  return Number.isFinite(power) ? power : null;
}

function pointTimestamp_(dateStr, timeValue) {
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  const timeStr = fmtTime_(timeValue);
  const timeParts = /^(\d{2}):(\d{2}):(\d{2})$/.exec(timeStr);
  if (!dateParts || !timeParts) return null;

  const year = Number(dateParts[1]);
  const month = Number(dateParts[2]);
  const day = Number(dateParts[3]);
  const hour = Number(timeParts[1]);
  const minute = Number(timeParts[2]);
  const second = Number(timeParts[3]);
  if (hour > 23 || minute > 59 || second > 59) return null;

  const timestamp = Date.UTC(year, month - 1, day, hour, minute, second);
  const parsed = new Date(timestamp);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) return null;

  return { timestamp, date: dateStr, time: timeStr };
}

function makeStoppage_(group, start, end, state) {
  const durationSec = Math.max(0, (end.timestamp - start.timestamp) / 1000);
  if (durationSec < MIN_STOP_SEC) return null;

  return {
    group,
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    durationSec,
    type: durationSec <= LONG_STOP_SEC ? "Court" : "Long",
    state,
    lastObservedDate: end.date,
    lastObservedTime: end.time
  };
}

function replaceStoppageSheet_(ss, events) {
  let sheet = ss.getSheetByName(STOPPAGE_SHEET);
  if (!sheet) sheet = ss.insertSheet(STOPPAGE_SHEET);
  sheet.clearContents();
  sheet.getRange(1, 1, 1, STOPPAGE_HEADERS.length).setValues([STOPPAGE_HEADERS]);

  if (events.length) {
    const rows = events.map(event => [
      event.group, event.startDate, event.startTime, event.endDate, event.endTime,
      event.durationSec, event.type, event.state, event.lastObservedDate, event.lastObservedTime
    ]);
    sheet.getRange(2, 1, rows.length, STOPPAGE_HEADERS.length).setValues(rows);
  }
}

function newStoppageGroupState_() {
  return { start: null, lastLow: null, lastValid: null };
}

function processStoppagePoint_(state, group, field, point, events) {
  function finish(status, end) {
    if (state.start && end) {
      const event = makeStoppage_(group, state.start, end, status);
      if (event) events.push(event);
    }
    state.start = null;
    state.lastLow = null;
  }

  const power = point[field];
  if (power === null) {
    finish("interrupted", state.lastLow);
    state.lastValid = null;
    return;
  }

  if (state.lastValid && point.timestamp - state.lastValid.timestamp > MAX_GAP_SEC * 1000) {
    finish("interrupted", state.lastLow);
  }

  if (power < STOP_POWER_THRESHOLD) {
    if (!state.start) state.start = point;
    state.lastLow = point;
  } else {
    finish("finished", point);
  }
  state.lastValid = point;
}

function finishOpenStoppage_(state, group, events) {
  if (state.start && state.lastLow) {
    const event = makeStoppage_(group, state.start, state.lastLow, "open");
    if (event) events.push(event);
  }
  state.start = null;
  state.lastLow = null;
  state.lastValid = null;
}

function appendStoppageEvents_(sheet, events) {
  if (!events.length) return;
  const rows = events.map(event => [
    event.group, event.startDate, event.startTime, event.endDate, event.endTime,
    event.durationSec, event.type, event.state, event.lastObservedDate, event.lastObservedTime
  ]);
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, STOPPAGE_HEADERS.length).setValues(rows);
}

function ensureStoppageContinuationTrigger_() {
  const exists = ScriptApp.getProjectTriggers()
    .some(trigger => trigger.getHandlerFunction() === "continueStoppageRebuild");
  if (!exists) {
    ScriptApp.newTrigger("continueStoppageRebuild")
      .timeBased()
      .everyMinutes(1)
      .create();
  }
}

function removeStoppageContinuationTriggers_() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === "continueStoppageRebuild")
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
}

function startStoppageRebuild() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    removeStoppageContinuationTriggers_();
    let buildSheet = ss.getSheetByName(STOPPAGE_BUILD_SHEET);
    if (!buildSheet) buildSheet = ss.insertSheet(STOPPAGE_BUILD_SHEET);
    buildSheet.clearContents();
    buildSheet.getRange(1, 1, 1, STOPPAGE_HEADERS.length).setValues([STOPPAGE_HEADERS]);

    PropertiesService.getScriptProperties().setProperty(STOPPAGE_REBUILD_STATE_KEY, JSON.stringify({
      lastDate: "",
      g1: newStoppageGroupState_(),
      g2: newStoppageGroupState_()
    }));
    ensureStoppageContinuationTrigger_();
  } finally {
    lock.releaseLock();
  }
  continueStoppageRebuild();
}

function continueStoppageRebuild() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const rawState = properties.getProperty(STOPPAGE_REBUILD_STATE_KEY);
    if (!rawState) {
      removeStoppageContinuationTriggers_();
      return;
    }

    const state = JSON.parse(rawState);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const buildSheet = ss.getSheetByName(STOPPAGE_BUILD_SHEET);
    if (!buildSheet) throw new Error(`Feuille de travail absente : ${STOPPAGE_BUILD_SHEET}`);

    const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
    const daySheets = ss.getSheets()
      .filter(sheet => {
        const name = sheet.getName();
        return DAY_SHEET_REGEX.test(name) && name < today && name > state.lastDate;
      })
      .sort((a, b) => a.getName().localeCompare(b.getName()))
      .slice(0, STOPPAGE_BATCH_SIZE);
    const events = [];

    daySheets.forEach(sheet => {
      const dateStr = sheet.getName();
      if (sheet.getLastRow() >= 2) {
        const values = sheet.getRange(2, 2, sheet.getLastRow() - 1, 6).getValues();
        const points = [];
        values.forEach(row => {
          const point = pointTimestamp_(dateStr, row[0]);
          if (!point) return;
          point.g1 = readPowerCell_(row[4]);
          point.g2 = readPowerCell_(row[5]);
          points.push(point);
        });
        points.sort((a, b) => a.timestamp - b.timestamp);
        const uniquePoints = [];
        points.forEach(point => {
          if (uniquePoints.length && uniquePoints[uniquePoints.length - 1].timestamp === point.timestamp) {
            uniquePoints[uniquePoints.length - 1] = point;
          } else {
            uniquePoints.push(point);
          }
        });
        uniquePoints.forEach(point => {
          processStoppagePoint_(state.g1, "G1", "g1", point, events);
          processStoppagePoint_(state.g2, "G2", "g2", point, events);
        });
      }
      state.lastDate = dateStr;
    });

    console.log(`Recalcul arrêt : ${state.lastDate || "début"}, ${daySheets.length} onglet(s) traité(s).`);

    if (daySheets.length === STOPPAGE_BATCH_SIZE) {
      appendStoppageEvents_(buildSheet, events);
      properties.setProperty(STOPPAGE_REBUILD_STATE_KEY, JSON.stringify(state));
      return;
    }

    finishOpenStoppage_(state.g1, "G1", events);
    finishOpenStoppage_(state.g2, "G2", events);
    appendStoppageEvents_(buildSheet, events);
    properties.setProperty(STOPPAGE_REBUILD_STATE_KEY, JSON.stringify(state));

    const finalEvents = eventsFromStoppageSheet_(buildSheet);
    const uniqueEvents = {};
    finalEvents.forEach(event => {
      const key = [
        event.group, event.startDate, event.startTime, event.endDate, event.endTime, event.state
      ].join("|");
      uniqueEvents[key] = event;
    });
    const sortedEvents = Object.keys(uniqueEvents).map(key => uniqueEvents[key]);
    sortedEvents.sort((a, b) => {
      const timeDifference = pointTimestamp_(a.startDate, a.startTime).timestamp -
        pointTimestamp_(b.startDate, b.startTime).timestamp;
      return timeDifference || a.group.localeCompare(b.group);
    });
    replaceStoppageSheet_(ss, sortedEvents);
    ss.deleteSheet(buildSheet);
    properties.deleteProperty(STOPPAGE_REBUILD_STATE_KEY);
    removeStoppageContinuationTriggers_();
    console.log(`Feuille ${STOPPAGE_SHEET} mise à jour : ${sortedEvents.length} arrêt(s), données jusqu'à J-1.`);
  } finally {
    lock.releaseLock();
  }
}

function eventsFromStoppageSheet_(sheet) {
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, STOPPAGE_HEADERS.length).getValues()
    .map(row => {
      const startMs = dateTimeMs_(row[1], row[2]);
      const endMs = dateTimeMs_(row[3], row[4]);
      if (startMs === null || endMs === null) return null;
      return {
        group: String(row[0]),
        startDate: dateFromTimestamp_(startMs),
        startTime: timeFromTimestamp_(startMs),
        endDate: dateFromTimestamp_(endMs),
        endTime: timeFromTimestamp_(endMs),
        durationSec: Number(row[5]),
        type: String(row[6]),
        state: String(row[7]),
        lastObservedDate: dateFromTimestamp_(endMs),
        lastObservedTime: timeFromTimestamp_(endMs)
      };
    })
    .filter(Boolean);
}

function rebuildStoppageSheet() {
  startStoppageRebuild();
}

function installDailyStoppageTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(trigger =>
      trigger.getHandlerFunction() === "rebuildStoppageSheet" ||
      trigger.getHandlerFunction() === "startStoppageRebuild"
    )
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));

  ScriptApp.newTrigger("startStoppageRebuild")
    .timeBased()
    .atHour(1)
    .everyDays(1)
    .inTimezone(Session.getScriptTimeZone())
    .create();
}

function setupStoppageTracking() {
  installDailyStoppageTrigger();
  startStoppageRebuild();
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function dateTimeMs_(dateValue, timeValue) {
  const dateStr = Object.prototype.toString.call(dateValue) === "[object Date]"
    ? Utilities.formatDate(dateValue, Session.getScriptTimeZone(), "yyyy-MM-dd")
    : String(dateValue).substring(0, 10);
  const point = pointTimestamp_(dateStr, timeValue);
  return point ? point.timestamp : null;
}

function dateFromTimestamp_(timestamp) {
  return Utilities.formatDate(new Date(timestamp), "UTC", "yyyy-MM-dd");
}

function timeFromTimestamp_(timestamp) {
  return Utilities.formatDate(new Date(timestamp), "UTC", "HH:mm:ss");
}

function getMonthStoppages_(ss, month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error("Invalid month parameter");
  }

  const monthStart = Date.UTC(Number(month.substring(0, 4)), Number(month.substring(5, 7)) - 1, 1);
  const monthEnd = Date.UTC(Number(month.substring(0, 4)), Number(month.substring(5, 7)), 1);
  const sheet = ss.getSheetByName(STOPPAGE_SHEET);
  if (!sheet || sheet.getLastRow() < 2) return [];

  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, STOPPAGE_HEADERS.length).getValues();
  const result = [];
  values.forEach(row => {
    const startMs = dateTimeMs_(row[1], row[2]);
    const endMs = dateTimeMs_(row[3], row[4]);
    if (startMs === null || endMs === null) return;

    const segmentStart = Math.max(startMs, monthStart);
    const segmentEnd = Math.min(endMs, monthEnd);
    if (segmentEnd <= segmentStart) return;

    const segmentStartDate = dateFromTimestamp_(segmentStart);
    const segmentEndDate = dateFromTimestamp_(segmentEnd);
    result.push({
      group: String(row[0]),
      date: segmentStartDate === segmentEndDate
        ? segmentStartDate
        : `${segmentStartDate} → ${segmentEndDate}`,
      start: timeFromTimestamp_(segmentStart),
      end: row[7] === "open" ? "—" : timeFromTimestamp_(segmentEnd),
      durationSec: (segmentEnd - segmentStart) / 1000,
      type: String(row[6]),
      state: String(row[7]),
      lastObservedTime: String(row[9])
    });
  });
  return result;
}

function doGet(e) {
  try {
    const action = e && e.parameter ? e.parameter.action : null;
    const ss = SpreadsheetApp.openById(SHEET_ID);

    if (action === "days") {
      const days = ss.getSheets()
        .map(sheet => sheet.getName())
        .filter(name => DAY_SHEET_REGEX.test(name))
        .sort();
      return json_({ ok: true, days });
    }

    if (action === "read") {
      const date = e.parameter.date;
      const start = Number(e.parameter.start || "00");
      const end = Number(e.parameter.end || "23");
      const sheet = ss.getSheetByName(date);
      if (!sheet || sheet.getLastRow() < 2) return json_({ ok: true, data: [] });

      const values = sheet.getRange(2, 2, sheet.getLastRow() - 1, 10).getValues();
      const data = [];
      values.forEach(row => {
        const time = fmtTime_(row[0]);
        const hour = Number(time.substring(0, 2));
        if (hour < start || hour > end) return;
        data.push({
          date, time,
          conso: Number(row[1]) || 0,
          prod: Number(row[2]) || 0,
          delta: Number(row[3]) || 0,
          g1: Number(row[4]) || 0,
          g2: Number(row[5]) || 0,
          randa: Number(row[6]) || 0,
          bvm: Number(row[7]) || 0,
          smt: Number(row[8]) || 0,
          aux: Number(row[9]) || 0
        });
      });
      return json_({ ok: true, data });
    }

    if (action === "stoppages") {
      const month = e.parameter.month;
      if (!month) return json_({ ok: false, error: "Month parameter required" });
      return json_({ ok: true, data: getMonthStoppages_(ss, month) });
    }

    if (action === "yearly") {
      const year = e.parameter.year;
      if (!/^\d{4}$/.test(String(year || ""))) {
        return json_({ ok: false, error: "Valid year parameter required" });
      }

      const monthly = {};
      for (let month = 1; month <= 12; month++) {
        monthly[String(month).padStart(2, "0")] = emptyStat_();
      }

      const coveredDates = {};
      const summary = ss.getSheetByName(DAILY_SUMMARY_SHEET);
      if (summary && summary.getLastRow() >= 2) {
        const rows = summary.getRange(2, 1, summary.getLastRow() - 1, 9).getValues();
        rows.forEach(row => {
          const dateStr = Object.prototype.toString.call(row[0]) === "[object Date]"
            ? Utilities.formatDate(row[0], Session.getScriptTimeZone(), "yyyy-MM-dd")
            : String(row[0]).substring(0, 10);
          if (!dateStr.startsWith(year + "-") || !DAY_SHEET_REGEX.test(dateStr)) return;
          coveredDates[dateStr] = true;
          const stats = monthly[dateStr.substring(5, 7)];
          stats.conso += Number(row[1]) || 0;
          stats.prod += Number(row[2]) || 0;
          stats.g1 += Number(row[3]) || 0;
          stats.g2 += Number(row[4]) || 0;
          stats.randa += Number(row[5]) || 0;
          stats.bvm += Number(row[6]) || 0;
          stats.smt += Number(row[7]) || 0;
          stats.aux += Number(row[8]) || 0;
        });
      }

      ss.getSheets().forEach(sheet => {
        const name = sheet.getName();
        if (!name.startsWith(year + "-") || !DAY_SHEET_REGEX.test(name) || coveredDates[name]) return;
        const stats = computeSheetEnergy_(sheet);
        const monthStats = monthly[name.substring(5, 7)];
        Object.keys(stats).forEach(key => monthStats[key] += stats[key]);
      });
      return json_({ ok: true, year, monthly });
    }

    return json_({ ok: false, error: "unknown action" });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return json_({ ok: false, error: "busy" });

  try {
    const data = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const dateStr = String(data.date || "").substring(0, 10);
    if (!DAY_SHEET_REGEX.test(dateStr)) throw new Error("Invalid date");

    let sheet = ss.getSheetByName(dateStr);
    let previousRow = null;
    if (!sheet) {
      sheet = ss.insertSheet(dateStr);
      sheet.appendRow(HEADERS);
      ss.setActiveSheet(sheet);
      ss.moveActiveSheet(1);
    } else if (sheet.getLastRow() >= 2) {
      previousRow = sheet.getRange(sheet.getLastRow(), 1, 1, HEADERS.length).getValues()[0];
    }

    const optionalPower = value => value === null || value === undefined ? "" : value;
    const newRow = [
      dateStr, data.time, data.conso, data.prod, data.delta,
      optionalPower(data.g1), optionalPower(data.g2),
      data.randa, data.bvm, data.smt, data.aux
    ];
    sheet.appendRow(newRow);
    updateDailySummaryIncremental_(ss, dateStr, previousRow, newRow);
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
