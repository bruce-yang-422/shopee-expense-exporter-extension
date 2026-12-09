const status = document.querySelector('#status');
const autoStatus = document.querySelector('#auto-status');
const scanList = document.querySelector('#scan-list');
const scanFull = document.querySelector('#scan-full');
const fillDetails = document.querySelector('#fill-details');
const stopCapture = document.querySelector('#stop-capture');
const clearCapture = document.querySelector('#clear-capture');
const refillDetails = document.querySelector('#refill-details');
const runBadge = document.querySelector('#run-badge');
const activityList = document.querySelector('#activity-list');
const limitEnabled = document.querySelector('#scan-limit-enabled');
const limitChoice = document.querySelector('#scan-limit-choice');
const limitValue = document.querySelector('#scan-limit');
let activityRevision;

limitEnabled.disabled = true;
const scanPreferencesReady = chrome.storage.local.get(['scanLimitEnabled', 'scanLimitCount']).then(async values => {
  limitEnabled.checked = values.scanLimitEnabled !== false;
  if (values.scanLimitCount === 200) {
    limitValue.value = '150';
    await chrome.storage.local.set({scanLimitCount: 150});
  } else if ([25, 50, 100, 150].includes(values.scanLimitCount)) {
    limitValue.value = String(values.scanLimitCount);
  }
}).catch(console.error).finally(() => {
  limitEnabled.disabled = false;
  limitChoice.hidden = !limitEnabled.checked;
});
function saveScanPreferences() {
  limitChoice.hidden = !limitEnabled.checked;
  chrome.storage.local.set({
    scanLimitEnabled: limitEnabled.checked, scanLimitCount: Number(limitValue.value)
  }).catch(console.error);
}
limitEnabled.addEventListener('change', saveScanPreferences);
limitValue.addEventListener('change', saveScanPreferences);

const activityTime = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function renderActivity(run) {
  const revision = JSON.stringify(run?.activity || []);
  document.querySelector('#duplicate-count').textContent = run?.force
    ? '本輪重撈已採集的訂單'
    : run?.phase === 'scan' ? `新增 ${run.added || 0} 筆 · 已保存，跳過 ${run.skipped || 0} 筆`
      : `未取得明細 ${run?.missed || 0} 筆`;
  if (activityRevision === revision) return;
  activityRevision = revision;
  const entries = [...(run?.activity || [])].reverse();
  const rows = entries.map(entry => {
    const row = document.createElement('li');
    const time = document.createElement('time');
    time.className = 'muted';
    time.dateTime = entry.at;
    time.textContent = activityTime.format(new Date(entry.at));
    const status = buyerLabels.status(entry.status);
    const message = {
      scan: '掃描全部購買清單',
      continue: '從目前位置繼續往下找訂單',
      batch: '開始讀取下一批訂單明細',
      reading: `${entry.id} · 讀取明細中`,
      refreshing: `${entry.id} · 已採集，重新讀取`,
      captured: `${entry.id} · 已取得明細${status ? ` · ${status}` : ''}`,
      failed: `${entry.id} · 未取得明細`,
      retry: `${entry.id} · 重新嘗試讀取`,
      skipped: entry.status > 1 ? `已跳過 ${entry.status} 筆重複訂單（含 ${entry.id}）`
        : `${entry.id} · 已採集，跳過`
    }[entry.kind];
    row.append(time, document.createTextNode(message || '採集狀態更新'));
    return row;
  });
  if (!rows.length) {
    const empty = document.createElement('li');
    empty.className = 'muted';
    empty.textContent = '開始採集後會顯示進度。';
    rows.push(empty);
  }
  activityList.replaceChildren(...rows);
}

async function queueState() {
  const [records, history, entries] = await Promise.all([
    chrome.storage.local.get(null), expenseHistory.readOrderIds(), expenseHistory.readQueue({includePreview: false})
  ]);
  const completed = new Set([...history.map(String),
    ...Object.keys(records).filter(key => /^order:\d+$/.test(key)).map(key => key.slice(6))]);
  return {
    entries, completed, detailCount: history.length,
    pending: entries.filter(entry => !completed.has(entry.id)),
    fullScanDone: Boolean(records.orderQueueScanComplete)
  };
}

async function getSnapshot(tabId) {
  const [{result}] = await chrome.scripting.executeScript({
    target: {tabId},
    world: 'MAIN',
    func: () => {
      let snapshot = null;
      const receive = event => { snapshot = JSON.parse(event.detail); };
      document.addEventListener('purchase-capture:v2:response', receive, {once: true});
      try {
        document.dispatchEvent(new CustomEvent('purchase-capture:v2:request'));
      } finally {
        document.removeEventListener('purchase-capture:v2:response', receive);
      }
      return snapshot;
    }
  });
  return result;
}

async function readActiveTab() {
  let queue = await queueState();
  const scanState = document.querySelector('#scan-state');
  const fillState = document.querySelector('#fill-state');
  function describeQueue() {
    const knownCount = new Set([...queue.completed, ...queue.entries.map(entry => entry.id)]).size;
    scanState.textContent = knownCount ? `已保存 ${knownCount} 筆訂單編號` : '先保存購買清單中的訂單編號。';
    const failed = queue.pending.filter(entry => entry.failed).length;
    fillState.textContent = knownCount
      ? `明細已取得 ${queue.detailCount} 筆 · 待補 ${queue.pending.length} 筆${failed ? `（含 ${failed} 筆待重試）` : ''}。`
      : '掃描清單後即可補明細。';
  }
  describeQueue();
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (!tab?.id || !/^https:\/\/shopee\.tw\/user\/purchase(?:[/?#]|$)/.test(tab.url || '')) {
    status.textContent = '請先開啟蝦皮購買清單或訂單明細。';
    return;
  }
  let commandPending = false;
  let queueRevision;
  async function refresh() {
    const snapshot = await getSnapshot(tab.id);
    status.textContent = snapshot
      ? '掃描清單與補明細可以分開進行。'
      : '請重新整理購買清單或訂單明細，再開啟此外掛。';
    const run = snapshot?.automation;
    const targetCount = run?.targetCount ?? run?.targets?.length ?? 0;
    const running = run?.state === 'running';
    const revision = JSON.stringify([run?.phase, run?.state, run?.found, run?.processed]);
    if (queueRevision !== revision) {
      queue = await queueState();
      queueRevision = revision;
      describeQueue();
    }
    renderActivity(run);
    const inactive = !snapshot || running || commandPending;
    scanList.hidden = !snapshot || running || (queue.fullScanDone && queue.pending.length > 0 && !run?.limitReached);
    scanList.disabled = inactive;
    scanList.textContent = run?.limitReached ? '繼續掃描' : queue.fullScanDone ? '找新訂單' : '掃描購買清單';
    fillDetails.hidden = !snapshot || running || !queue.pending.length;
    fillDetails.disabled = inactive;
    fillDetails.textContent = queue.pending.some(entry => entry.failed) || queue.completed.size
      ? '繼續補明細' : '補齊明細';
    stopCapture.hidden = !running;
    stopCapture.disabled = commandPending;
    clearCapture.disabled = inactive || (!snapshot?.count && run?.state === 'idle');
    scanFull.disabled = inactive;
    refillDetails.disabled = inactive || !queue.completed.size;
    runBadge.textContent = {
      running: run?.phase === 'scan' ? '掃描中' : '補明細中',
      done: run?.phase === 'scan' ? '清單已保存' : '已完成', stopped: '已停止', error: '採集中斷',
      'storage-error': '暫存不足'
    }[run?.state] || '待命';
    runBadge.className = run?.state === 'done' ? 'badge success' :
      run?.state === 'running' ? 'badge pending' : 'badge';
    const progress = document.querySelector('#run-progress');
    progress.hidden = run?.state !== 'running';
    const maxProgress = run?.phase === 'fill' ? targetCount : 0;
    const progressCount = run?.phase === 'scan' ? run.found || 0 : run?.index || 0;
    if (maxProgress) {
      progress.max = maxProgress;
      progress.value = progressCount;
    } else {
      progress.removeAttribute('value');
    }
    const percent = maxProgress ? Math.round(100 * progressCount / maxProgress) : null;
    const dial = document.querySelector('#capture-dial');
    dial.hidden = percent == null;
    dial.style.setProperty('--completion', `${percent ?? 0}%`);
    document.querySelector('#capture-percent').textContent = percent == null ? '—' : `${percent}%`;
    document.querySelector('#order-count').textContent = run?.phase === 'scan' ? run.found || 0 : run?.processed ?? 0;
    autoStatus.textContent = {
      running: targetCount
        ? `第 ${run.batch || 1}／${Math.ceil(targetCount / 25)} 批，已處理 ${run.index}／${targetCount} 筆。`
        : `已查看 ${run?.found ?? 0}${run?.scanLimit ? `／${run.scanLimit}` : ''} 筆訂單，新增 ${run?.added ?? 0} 筆。`,
      done: run?.phase === 'scan' ? (run.found
        ? (run.limitReached ? `已達 ${run.scanLimit} 筆上限。可繼續掃描或先補明細。`
          : run.added ? `找到 ${run.added} 筆新訂單，可進到第 2 步補明細。` : '目前這段清單沒有新訂單。') +
          (run.backfilled ? `已補上 ${run.backfilled} 筆舊清單預覽。` : '')
        : (queue.entries.length ? '目前清單沒有更多可掃描的訂單。' : '未找到訂單。請確認已登入且購買清單已載入。'))
        : `採集完成：處理 ${run?.processed ?? run?.index ?? 0} 筆，${run?.missed ?? 0} 筆未取得明細。`,
      stopped: '已停止採集。已存好的紀錄可在管理後台下載。',
      error: '採集中斷。已存好的紀錄可在管理後台下載。',
      'storage-error': '儲存失敗，已停止採集。'
    }[run?.state] || '';
  }
  async function command(action) {
    if (commandPending) return;
    commandPending = true;
    for (const button of [scanList, scanFull, fillDetails, refillDetails, stopCapture, clearCapture]) button.disabled = true;
    try {
      queue = await queueState();
      let instruction = {action};
      if (action === 'scan' || action === 'scan-full') {
        await scanPreferencesReady;
        instruction = {action: 'scan', continueInPlace: action === 'scan',
          scanLimit: limitEnabled.checked ? Number(limitValue.value) : null,
          ids: [...new Set([...queue.completed, ...queue.entries.map(entry => entry.id)])],
          previewIds: action === 'scan-full' ? queue.pending.filter(entry => !entry.hasPreview).map(entry => entry.id) : []};
      } else if (action === 'fill' || action === 'refill') {
        const force = action === 'refill';
        const routes = new Map(queue.entries.map(entry => [entry.id, entry.route]));
        instruction = {action: 'fill', force, targets: force
          ? [...queue.completed].map(id => [id, routes.get(id) || `/user/purchase/order/${id}`])
          : queue.pending.map(entry => [entry.id, entry.route])};
      }
      const [{result}] = await chrome.scripting.executeScript({
        target: {tabId: tab.id},
        world: 'MAIN',
        args: [instruction],
        func: instruction => {
          let accepted = null;
          const receive = event => { accepted = event.detail; };
          document.addEventListener('purchase-capture:v2:auto-result', receive);
          try {
            document.dispatchEvent(new CustomEvent('purchase-capture:v2:auto', {detail: instruction}));
          } finally {
            document.removeEventListener('purchase-capture:v2:auto-result', receive);
          }
          return accepted;
        }
      });
      if (result !== true) {
        autoStatus.textContent = result === null
          ? '網頁未載入採集腳本，請重新整理蝦皮購買清單。'
          : '目前無法執行。請在購買清單啟動採集，或等待目前的採集停止。';
        return;
      }
    } catch {
      autoStatus.textContent = '頁面正在切換，正在重新連線…';
    } finally {
      commandPending = false;
      await refresh().catch(() => {});
    }
  }
  scanList.addEventListener('click', () => command('scan'));
  scanFull.addEventListener('click', () => command('scan-full'));
  fillDetails.addEventListener('click', () => command('fill'));
  refillDetails.addEventListener('click', () => command('refill'));
  stopCapture.addEventListener('click', () => command('stop'));
  clearCapture.addEventListener('click', () => command('clear'));
  if (!await getSnapshot(tab.id)) {
    await chrome.scripting.executeScript({
      target: {tabId: tab.id}, files: ['src/content/session.js']
    });
    await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      world: 'MAIN',
      files: ['src/content/capture.js']
    });
  }
  await refresh();
  let refreshing = false;
  setInterval(async () => {
    if (refreshing) return;
    refreshing = true;
    try {
      await refresh();
    } catch {
      status.textContent = '訂單頁面切換中，正在重新連線…';
    } finally {
      refreshing = false;
    }
  }, 1200);
}

readActiveTab().catch(() => {
  status.textContent = '無法讀取目前頁面，請重新整理後再試。';
});
