importScripts('history.js', 'buyer-labels.js', 'popup/purchases.js');
const captureWrites = new Map();

async function saveCapturedHistory(value) {
  const records = purchaseCsv(value?.responses || []).completedRecords;
  await expenseHistory.writeHistory(records);
  if (value?.automation?.force && records.length) {
    await chrome.storage.local.remove(records.map(order => `order:${order.id}`));
  }
}

chrome.downloads.onChanged.addListener(async ({id, state}) => {
  if (!state || !['complete', 'interrupted'].includes(state.current)) return;
  await finalizeExport(id, state.current);
});

async function finalizeExport(id, state) {
  const key = `download:${id}`;
  const { [key]: records } = await chrome.storage.session.get(key);
  if (!records) return;
  if (state === 'complete' && records.length) {
    await expenseHistory.writeHistory(records.filter(record => typeof record !== 'string'));
    await chrome.storage.local.set(Object.fromEntries(records.map(record =>
      [`order:${typeof record === 'string' ? record : record.id}`, true])));
  }
  await chrome.storage.session.remove(key);
}

async function migrateHistory() {
  const values = await chrome.storage.local.get(null);
  const legacy = Object.entries(values).filter(([key, value]) => /^order:\d+$/.test(key) && value?.id);
  await expenseHistory.writeHistory(legacy.map(([, value]) => value));
  if (legacy.length) await chrome.storage.local.set(Object.fromEntries(legacy.map(([key]) => [key, true])));
}

chrome.runtime.onInstalled.addListener(() => migrateHistory().catch(console.error));

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type === 'recover-history') {
    (async () => {
      const values = await chrome.storage.session.get(null);
      for (const [key, value] of Object.entries(values)) {
        if (key.startsWith('capture:')) await saveCapturedHistory(value);
      }
      reply(true);
    })().catch(() => reply(false));
    return true;
  }
  if (message.type === 'capture-session' && sender.tab?.id != null) {
    const key = `capture:${sender.tab.id}`;
    const previous = captureWrites.get(key) || Promise.resolve();
    const task = previous.catch(() => {}).then(async () => {
        if (message.action === 'get') {
          const items = await chrome.storage.session.get(key);
          return {ok: true, value: items[key]};
        }
        if (message.action === 'clear') {
          await chrome.storage.session.remove(key);
          return {ok: true};
        }
        if (message.action !== 'set') return {ok: false};
        const automation = message.value.automation;
        await expenseHistory.writeQueue(message.value.discoveries || [], message.value.failedId);
        await saveCapturedHistory(message.value);
        if (automation.phase === 'scan' && automation.state === 'done' && automation.reachedEnd && automation.found > 0) {
          await chrome.storage.local.set({orderQueueScanComplete: true});
        }
        await chrome.storage.session.set({[key]: {automation}});
        return {ok: true};
    });
    if (message.action !== 'get') captureWrites.set(key, task);
    task.then(() => {
      if (captureWrites.get(key) === task) captureWrites.delete(key);
    }, () => {
      if (captureWrites.get(key) === task) captureWrites.delete(key);
    });
    task.then(reply, () => reply({ok: false}));
    return true;
  }
  if (message.type !== 'track-csv') return;
  (async () => {
    const {id, records} = message;
    await chrome.storage.session.set({[`download:${id}`]: records});
    const [file] = await chrome.downloads.search({id});
    if (file && file.state !== 'in_progress') await finalizeExport(id, file.state);
    reply(true);
  })().catch(() => reply(false));
  return true;
});

chrome.tabs.onRemoved.addListener(async id => {
  const key = `capture:${id}`;
  try { await captureWrites.get(key); } catch {}
  await chrome.storage.session.remove(key);
});
