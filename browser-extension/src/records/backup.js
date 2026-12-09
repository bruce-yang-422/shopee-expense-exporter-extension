const ORDER_BACKUP_FORMAT = 'shopee-expense-exporter-orders';

function restoreOrderBackup(source) {
  let backup;
  try {
    backup = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('無法讀取 JSON，請選擇此外掛匯出的訂單備份。');
  }
  if (backup?.format !== ORDER_BACKUP_FORMAT || backup.version !== 1 || !Array.isArray(backup.orders)) {
    throw new Error('訂單備份格式或版本有誤。');
  }

  const ids = new Set();
  const keys = new Set();
  const optionalText = value => value == null || typeof value === 'string';
  const scalar = value => value == null || ['string', 'number', 'boolean'].includes(typeof value);
  const validMoney = value => value == null || value === '' ||
    (['string', 'number'].includes(typeof value) && /^-?\d+(?:\.\d+)?$/.test(String(value)) && Number.isFinite(Number(value)));

  for (const [index, order] of backup.orders.entries()) {
    const invalid = () => new Error(`第 ${index + 1} 筆訂單的備份資料有誤。`);
    if (!order || typeof order.id !== 'string' || !/^\d+$/.test(order.id) ||
        ids.has(order.id) || !Array.isArray(order.products) ||
        ![order.orderNumber, order.orderedAt, order.status, order.paymentMethod, order.updatedAt].every(optionalText) ||
        (order.updatedAt && !Number.isFinite(Date.parse(order.updatedAt))) ||
        (order.currency && (typeof order.currency !== 'string' || !/^[A-Z]{3}$/.test(order.currency))) ||
        ![order.paidTotal, order.checkoutTotal].every(validMoney) ||
        ((order.refundTotal != null || order.refundUpdatedAt != null) && (!Number.isFinite(order.refundTotal) || order.refundTotal < 0 ||
          !Number.isFinite(Date.parse(order.refundUpdatedAt)))) ||
        (order.invoiceNumbers != null && (!Array.isArray(order.invoiceNumbers) ||
          !order.invoiceNumbers.every(number => typeof number === 'string'))) ||
        (order.csvRows != null && (!Array.isArray(order.csvRows) ||
          !order.csvRows.every(row => Array.isArray(row) && row.every(scalar))))) {
      throw invalid();
    }
    ids.add(order.id);
    for (const item of order.products) {
      if (!item || typeof item.key !== 'string' || keys.has(item.key) ||
          ![item.name, item.variant, item.shopName].every(optionalText) ||
          ![item.unitPrice, item.parcelPaidTotal].every(validMoney) ||
          (item.paymentRows != null && (!Array.isArray(item.paymentRows) ||
            !item.paymentRows.every(row => row && typeof row.label === 'string' &&
              scalar(row.value) && scalar(row.type))))) {
        throw invalid();
      }
      let key;
      try {
        key = JSON.parse(item.key);
      } catch {
        throw invalid();
      }
      if (!Array.isArray(key) || key[0] !== order.id) throw invalid();
      keys.add(item.key);
    }
  }
  return backup.orders;
}

(() => {
  const preferenceKeys = ['appearanceTheme', 'scanLimitEnabled', 'scanLimitCount'];
  const scanLimits = [25, 50, 100, 150];
  const themes = ['system', 'light', 'dark'];
  const format = 'shopee-expense-exporter-preferences';
  const buttons = ['export-orders', 'import-orders', 'export-preferences', 'import-preferences']
    .map(id => document.getElementById(id));
  const [exportOrders, importOrders, exportPreferences, importPreferences] = buttons;
  const status = document.getElementById('backup-status');

  async function run(action) {
    buttons.forEach(button => { button.disabled = true; });
    status.hidden = false;
    status.textContent = '處理中…';
    try {
      status.textContent = await action();
    } catch (error) {
      status.textContent = error?.message || '處理失敗，請再試一次。';
    } finally {
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  async function downloadBackup(backup, subject) {
    const date = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Taipei', dateStyle: 'short'}).format();
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], {type: 'application/json'}));
    try {
      await chrome.downloads.download({url, filename: `shopee-${subject}-${date}.json`, saveAs: true});
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
  }

  function chooseFile(button, inputId, importFile) {
    const input = document.getElementById(inputId);
    button.addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      const file = input.files[0];
      input.value = '';
      if (file) run(async () => importFile(await file.text()));
    });
  }

  exportOrders.addEventListener('click', () => run(async () => {
    const history = await expenseHistory.readHistory();
    if (!history.size) return '目前沒有已取得明細的訂單。';
    await downloadBackup({format: ORDER_BACKUP_FORMAT, version: 1, orders: [...history.values()]}, 'orders-backup');
    return `已送出 ${history.size} 筆訂單的 JSON 備份下載。`;
  }));
  chooseFile(importOrders, 'orders-file', async source => {
    const records = restoreOrderBackup(source);
    const {inserted, updated, skipped} = await expenseHistory.writeHistory(records, {restoring: true});
    scheduleHistoryRefresh();
    return `匯入完成，新增 ${inserted} 筆、更新 ${updated} 筆、略過 ${skipped} 筆。`;
  });

  exportPreferences.addEventListener('click', () => run(async () => {
    const current = await chrome.storage.local.get(preferenceKeys);
    const preferences = {
      appearanceTheme: themes.includes(current.appearanceTheme) ? current.appearanceTheme : 'system',
      scanLimitEnabled: current.scanLimitEnabled !== false,
      scanLimitCount: scanLimits.includes(current.scanLimitCount) ? current.scanLimitCount
        : current.scanLimitCount === 200 ? 150 : 50
    };
    await downloadBackup({format, version: 1, preferences}, 'preferences');
    return '已送出偏好設定 JSON 下載。';
  }));
  chooseFile(importPreferences, 'preferences-file', async source => {
    let backup;
    try {
      backup = JSON.parse(source.replace(/^\uFEFF/, ''));
    } catch {
      throw new Error('無法讀取 JSON。請選擇此外掛匯出的偏好設定。');
    }
    const settings = backup?.preferences;
    if (backup?.format !== format || backup.version !== 1 || !themes.includes(settings?.appearanceTheme) ||
        typeof settings.scanLimitEnabled !== 'boolean' || !scanLimits.includes(settings.scanLimitCount)) {
      throw new Error('偏好設定格式或版本有誤。');
    }
    await chrome.storage.local.set(Object.fromEntries(preferenceKeys.map(key => [key, settings[key]])));
    return '已套用外觀與掃描上限設定。';
  });
})();
