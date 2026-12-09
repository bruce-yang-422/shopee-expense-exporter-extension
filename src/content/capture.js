(() => {
  const installed = Symbol.for('purchase-exporter.capture.v2');
  if (window[installed]) return;
  window[installed] = true;
  const responses = [];
  const automation = {state: 'idle'};
  const isPurchasePage = () => /^\/user\/purchase(?:\/|$)/.test(location.pathname);
  const listPath = '/api/v4/order/get_all_order_and_checkout_list';
  const detailPath = '/api/v4/order/get_order_detail';
  const batchSize = 25;
  const knownTargets = new Map();
  const scannedTargets = new Set();
  const scanLimits = [25, 50, 100, 150];
  let knownIds = new Set();
  let previewBackfillIds = new Set();

  function sessionRequest(action, value) {
    return new Promise(resolve => {
      const id = crypto.randomUUID();
      const name = `purchase-exporter:session:${id}`;
      const timeout = setTimeout(() => {
        document.removeEventListener(name, receive);
        resolve({ok: false});
      }, 10000);
      function receive(event) {
        clearTimeout(timeout);
        resolve(JSON.parse(event.detail));
      }
      document.addEventListener(name, receive, {once: true});
      document.dispatchEvent(new CustomEvent('purchase-exporter:session', {
        detail: JSON.stringify({id, action, value})
      }));
    });
  }

  async function persistRun(discoveries = [], failedId) {
    const sent = automation.phase === 'scan' ? [] : responses.slice();
    const result = await sessionRequest('set', {
      automation, discoveries, failedId,
      responses: sent
    });
    if (result?.ok) {
      for (const response of sent) {
        const index = responses.indexOf(response);
        if (index !== -1) responses.splice(index, 1);
      }
    } else {
      automation.state = 'storage-error';
    }
    return result?.ok;
  }

  function listPreview(order) {
    const card = order.info_card || {};
    const cards = card.order_list_cards || [];
    const time = order.create_time ?? card.create_time;
    const shops = cards.map(item => item.shop_info?.shop_name).filter(Boolean);
    return {
      orderNumber: order.order_sn ?? card.order_sn,
      orderedAt: Number.isSafeInteger(time) && time > 0
        ? new Intl.DateTimeFormat('sv-SE', {
          timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium'
        }).format(time * 1000) : undefined,
      status: order.status?.status_label?.text ?? order.status?.list_view_status_label?.text,
      listedTotal: Number.isSafeInteger(card.final_total) ? String(card.final_total / 100000) : undefined,
      currency: card.currency || 'TWD',
      shops: [...new Set(shops)],
      products: cards.flatMap(item => (item.product_info?.item_groups || [])
        .flatMap(group => group.items || [])
        .flatMap(product => {
          const components = product.ext_info?.bundle_order?.bundle_deal_items;
          return components?.length ? components : [product];
        })
        .map(product => ({
          name: product.name,
          variant: product.model_name,
          shopName: item.shop_info?.shop_name,
          quantity: product.amount,
          unitPrice: Number.isSafeInteger(product.item_price) ? String(product.item_price / 100000) : undefined
        })))
    };
  }

  function record(pageUrl, url, status, rawBody) {
    if (!url || new URL(url).origin !== location.origin) return;
    const pathname = new URL(url).pathname;
    if (pathname !== detailPath && pathname !== listPath) return;
    try {
      const data = JSON.parse(rawBody, (key, value, context) =>
        key === 'order_id' && typeof value === 'number' && context?.source ? context.source : value);
      if (!data || data.error) return;
      if (pathname === listPath) {
        for (const entry of data.new_data?.order_or_checkout_data || []) {
          const order = entry.order_list_detail;
          const id = order?.info_card?.order_id;
          const key = String(id);
          if (/^\d+$/.test(key) && !(typeof id === 'number' && !Number.isSafeInteger(id)) &&
              !scannedTargets.has(key)) {
            const prior = knownTargets.get(key);
            const preview = !knownIds.has(key) || previewBackfillIds.has(key)
              ? listPreview(order) : undefined;
            knownTargets.set(key, {route: prior?.route || `${listPage}order/${key}`, preview});
          }
        }
        return;
      }
    } catch {
      return;
    }
    const id = new URL(url).searchParams.get('order_id');
    const prior = responses.findIndex(response => new URL(response.url).searchParams.get('order_id') === id);
    if (prior !== -1) responses.splice(prior, 1);
    responses.push({capturedAt: new Date().toISOString(), pageUrl, url, status, rawBody});
    if (responses.length > 4) responses.shift();
  }

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const result = originalFetch.apply(this, args);
    if (isPurchasePage()) {
      const pageUrl = location.href;
      result.then(response => {
        if (!response.url || new URL(response.url).origin !== location.origin) return;
        const type = response.headers.get('content-type') || '';
        if (!/json|text\/plain/i.test(type)) return;
        return response.clone().text().then(body => record(pageUrl, response.url, response.status, body));
      }).catch(() => {});
    }
    return result;
  };

  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    if (isPurchasePage()) {
      const pageUrl = location.href;
      this.addEventListener('loadend', () => {
        if (this.responseType === '' || this.responseType === 'text') {
          record(pageUrl, this.responseURL, this.status, this.responseText);
        } else if (this.responseType === 'json' && this.response !== null) {
          record(pageUrl, this.responseURL, this.status, JSON.stringify(this.response));
        }
      }, {once: true});
    }
    return originalSend.apply(this, args);
  };

  document.addEventListener('purchase-capture:v2:request', event => {
    if (!isPurchasePage()) return;
    const {targets, knownIds, previewIds, ...progress} = automation;
    progress.targetCount = targets?.length || 0;
    const snapshot = event.detail
      ? {pageUrl: location.href, exportedAt: new Date().toISOString(), responses, automation: progress}
      : {count: responses.length + knownTargets.size, automation: progress};
    document.dispatchEvent(new CustomEvent('purchase-capture:v2:response', {
      detail: JSON.stringify(snapshot)
    }));
  });

  const listPage = '/user/purchase/';
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  let running = false;

  function logActivity(kind, id, status) {
    const activity = automation.activity ||= [];
    activity.push({kind, id, status, at: new Date().toISOString()});
    if (activity.length > 16) activity.shift();
  }

  function stopRun() {
    automation.state = 'stopped';
    persistRun();
  }

  function scrollTarget() {
    const link = document.querySelector('a[href*="/user/purchase/order/"]');
    for (let node = link?.parentElement; node && node !== document.body; node = node.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(node).overflowY) &&
          node.scrollHeight > node.clientHeight + 4) return node;
    }
    return document.scrollingElement;
  }

  function orderTargets() {
    for (const anchor of document.querySelectorAll('a[href*="/user/purchase/order/"]')) {
      const url = new URL(anchor.href);
      const match = /^\/user\/purchase\/order\/(\d+)\/?$/.exec(url.pathname);
      if (url.origin === location.origin && match && !scannedTargets.has(match[1])) {
        const id = match[1];
        knownTargets.set(id, {preview: knownTargets.get(id)?.preview, route: url.pathname + url.search});
      }
    }
    return knownTargets;
  }

  function capturedDetails() {
    return new Set(responses.filter(response => {
      if (new URL(response.url).pathname !== detailPath || response.status !== 200) return false;
      const body = JSON.parse(response.rawBody);
      return body?.data && !body.error;
    }).map(response => new URL(response.url).searchParams.get('order_id')));
  }

  function capturedStatus(id) {
    const response = responses.findLast(entry => {
      const url = new URL(entry.url);
      return url.pathname === detailPath && url.searchParams.get('order_id') === id;
    });
    return response && JSON.parse(response.rawBody).data?.status?.status_label?.text;
  }

  async function scanList() {
    let unchanged = 0;
    let found = automation.found || 0;
    let added = automation.added || 0;
    let skipped = automation.skipped || 0;
    let backfilled = automation.backfilled || 0;
    while (automation.state === 'running') {
      const remaining = automation.scanLimit ? automation.scanLimit - found : 50;
      const discoveries = [];
      const viewed = [];
      const batchLimit = Math.min(remaining, 50);
      for (const [id, {route, preview}] of orderTargets()) {
        if (viewed.length >= batchLimit) break;
        viewed.push(id);
        if (!knownIds.has(id)) {
          discoveries.push([id, route, preview]);
          added++;
        } else if (preview && previewBackfillIds.has(id)) {
          discoveries.push([id, route, preview]);
          backfilled++;
        } else {
          skipped++;
        }
      }
      found += viewed.length;
      automation.found = found;
      automation.added = added;
      automation.skipped = skipped;
      automation.backfilled = backfilled;
      if (viewed.length && !await persistRun(discoveries)) break;
      for (const id of viewed) {
        scannedTargets.add(id);
        knownTargets.delete(id);
      }
      if (automation.state !== 'running') break;
      if (automation.scanLimit && found >= automation.scanLimit) {
        automation.limitReached = true;
        automation.state = 'done';
        await persistRun();
        return;
      }
      if (knownTargets.size) continue;
      if (unchanged >= 8) {
        automation.reachedEnd = true;
        automation.state = 'done';
        await persistRun();
        return;
      }
      const scroller = scrollTarget();
      const position = scroller.scrollTop;
      const before = knownTargets.size;
      scroller.scrollBy(0, Math.max(300, scroller.clientHeight * 0.85));
      await wait(1100);
      orderTargets();
      unchanged = scroller.scrollTop === position && before === knownTargets.size ? unchanged + 1 : 0;
    }
  }

  async function run() {
    if (running || automation.state !== 'running') return;
    running = true;
    try {
      if (!document.body) {
        await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, {once: true}));
      }
      if (automation.phase === 'scan') {
        await scanList();
        return;
      }
      let failedId;
      const [currentId] = automation.targets[automation.index] || [];
      if (currentId && automation.pending === currentId) {
        for (let attempt = 0; attempt < 24 && automation.state === 'running'; attempt++) {
          if (capturedDetails().has(currentId)) break;
          await wait(500);
        }
        if (automation.state !== 'running') return;
        if (!capturedDetails().has(currentId)) {
          if (!automation.retryPending) {
            automation.retryPending = true;
            logActivity('retry', currentId);
            if (await persistRun() && automation.state === 'running') location.assign(automation.targets[automation.index][1]);
            return;
          }
          automation.missed++;
          failedId = currentId;
          logActivity('failed', currentId);
        } else {
          logActivity('captured', currentId, capturedStatus(currentId));
        }
        automation.processed++;
        automation.index++;
        automation.pending = null;
        automation.retryPending = false;
      }
      const captured = capturedDetails();
      while (automation.index < automation.targets.length &&
             captured.has(automation.targets[automation.index][0])) {
        const [id] = automation.targets[automation.index];
        logActivity('captured', id, capturedStatus(id));
        automation.processed++;
        automation.index++;
      }
      if (automation.index >= automation.targets.length) {
        automation.state = 'done';
        await persistRun([], failedId);
        return;
      }
      const [id, route] = automation.targets[automation.index];
      const nextBatch = Math.floor(automation.index / batchSize) + 1;
      if (nextBatch !== automation.batch) logActivity('batch');
      automation.batch = nextBatch;
      automation.pending = id;
      logActivity((automation.knownIds || []).includes(id) ? 'refreshing' : 'reading', id);
      if (await persistRun([], failedId) && automation.state === 'running') location.assign(route);
    } catch {
      automation.state = 'error';
      await persistRun();
    } finally {
      running = false;
    }
  }

  document.addEventListener('purchase-capture:v2:auto', event => {
    let accepted = false;
    const action = event.detail?.action;
    if (action === 'clear' && !running && automation.state !== 'running') {
      responses.length = 0;
      knownTargets.clear();
      scannedTargets.clear();
      for (const key of Object.keys(automation)) delete automation[key];
      automation.state = 'idle';
      sessionRequest('clear');
      accepted = true;
    }
    if (action === 'stop' && automation.state === 'running') {
      stopRun();
      accepted = true;
    } else if (['scan', 'fill'].includes(action) && !running && automation.state !== 'running' && isPurchasePage()) {
      const {ids = [], previewIds = [], continueInPlace = false, force = false, scanLimit} = event.detail;
      const targets = (event.detail.targets || []).filter(([id, route]) =>
        /^\/user\/purchase\/order\/(\d+)\/?(?:\?[^#]*)?$/.exec(route)?.[1] === id);
      if (action === 'fill' && !targets.length) {
        document.dispatchEvent(new CustomEvent('purchase-capture:v2:auto-result', {detail: false}));
        return;
      }
      for (const key of Object.keys(automation)) delete automation[key];
      knownIds = new Set(ids);
      previewBackfillIds = new Set(previewIds);
      Object.assign(automation, {state: 'running', phase: action,
        targets: action === 'fill' ? targets : null, found: 0, index: 0, pending: null,
        knownIds: ids, previewIds, scanLimit: scanLimits.includes(scanLimit) ? scanLimit : null,
        activity: [], processed: 0, missed: 0,
        batch: 1, force, retryPending: false});
      logActivity(action === 'scan' ? 'scan' : 'batch');
      if (action === 'scan') {
        const url = new URL(location.href);
        const onAllOrders = /^\/user\/purchase\/?$/.test(url.pathname) &&
          [...url.searchParams].every(([key, value]) => key === 'type' && value === '6');
        if (continueInPlace && onAllOrders) {
          logActivity('continue');
          run();
        } else {
          responses.length = 0;
          knownTargets.clear();
          scannedTargets.clear();
          persistRun().then(ok => {
            if (ok && automation.state === 'running') location.assign(listPage);
          });
        }
      } else {
        responses.length = 0;
        knownTargets.clear();
        run();
      }
      accepted = true;
    }
    document.dispatchEvent(new CustomEvent('purchase-capture:v2:auto-result', {detail: accepted}));
  });
  sessionRequest('get').then(async result => {
    if (automation.state !== 'idle') return;
    let saved = result?.value;
    const legacyKey = 'purchase-exporter:auto-run';
    let legacy;
    try { legacy = JSON.parse(sessionStorage.getItem(legacyKey)); } catch {}
    if (!saved) saved = legacy;
    if (!saved?.automation) return;
    responses.unshift(...(saved.responses || []).filter(response => new URL(response.url).pathname === detailPath).slice(-4));
    Object.assign(automation, saved.automation);
    knownIds = new Set(automation.knownIds);
    previewBackfillIds = new Set(automation.previewIds);
    if (automation.state === 'running' && !['scan', 'fill'].includes(automation.phase)) {
      automation.state = 'stopped';
      await persistRun();
    }
    if (legacy && (saved !== legacy || await persistRun())) {
      try { sessionStorage.removeItem(legacyKey); } catch {}
    }
    if (automation.state === 'running') run();
  });
})();
