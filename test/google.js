// A stand-in for Google sign-in, Drive and Sheets. It replaces `fetch` and
// `chrome.identity` where it runs, and holds one spreadsheet in `google.grid`.
// Self-contained, because the tests also evaluate it inside the service worker.
export function fakeGoogle() {
  const google = { grid: null, fail: null, calls: [] };
  globalThis.google = google;
  const text = (cell) => cell.userEnteredValue.stringValue;
  const reply = (status, data) => new Response(JSON.stringify(data), { status });
  Object.assign(chrome.identity, {
    getAuthToken: async () => ({ token: 'token' }),
    removeCachedAuthToken: async () => {},
    clearAllCachedAuthTokens: async () => {},
  });

  globalThis.fetch = async (url, { body }) => {
    const { pathname } = new URL(url);
    const data = body && JSON.parse(body);
    google.calls.push({ pathname, data });
    if (google.fail) return reply(google.fail, { error: { message: 'Something broke' } });
    if (pathname === '/drive/v3/files') {
      return reply(200, { files: google.grid ? [{ id: 'sheet', webViewLink: 'https://docs.google.com/spreadsheets/d/sheet' }] : [] });
    }
    if (pathname === '/v4/spreadsheets') {
      google.grid = data.sheets[0].data[0].rowData.map((row) => row.values.map(text));
      return reply(200, { spreadsheetId: 'sheet', spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet' });
    }
    if (pathname === '/v4/spreadsheets/sheet/values:batchGetByDataFilter') {
      return reply(200, { valueRanges: data.dataFilters.map((filter) => {
        const { startRowIndex, endRowIndex, startColumnIndex, endColumnIndex } = filter.gridRange;
        return { dataFilters: [filter], valueRange: {
          values: google.grid.slice(startRowIndex, endRowIndex).map((row) => row.slice(startColumnIndex, endColumnIndex)),
        } };
      }).reverse() }); // Google promises no order
    }
    if (pathname === '/v4/spreadsheets/sheet:batchUpdate') {
      for (const { updateCells, appendCells, deleteDimension } of data.requests) {
        if (updateCells) google.grid[updateCells.start.rowIndex] = updateCells.rows[0].values.map(text);
        if (appendCells) google.grid.push(...appendCells.rows.map((row) => row.values.map(text)));
        if (deleteDimension) google.grid.splice(deleteDimension.range.startIndex, deleteDimension.range.endIndex - deleteDimension.range.startIndex);
      }
      return reply(200, {});
    }
    return reply(404, {});
  };
  return google;
}
