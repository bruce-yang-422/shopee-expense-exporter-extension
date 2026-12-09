(function () {
  function openHistory() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('shopee-expenses', 2);
      request.onupgradeneeded = event => {
        if (event.oldVersion < 1) {
          const orders = request.result.createObjectStore('orders', {keyPath: 'id'});
          orders.createIndex('orderedAt', 'orderedAt');
          const items = request.result.createObjectStore('order_items', {keyPath: 'key'});
          items.createIndex('orderId', 'orderId');
          items.createIndex('orderedAt', 'orderedAt');
        }
        if (event.oldVersion < 2) {
          request.result.createObjectStore('order_queue', {keyPath: 'id'});
        }
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => request.result.close();
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('請關閉舊版的管理後台，再重新開啟外掛。'));
    });
  }

  async function writeHistory(records, {restoring = false} = {}) {
    const counts = {inserted: 0, updated: 0, skipped: 0};
    if (!records.length) return counts;
    const database = await openHistory();
    try {
      await new Promise((resolve, reject) => {
        const tx = database.transaction(['orders', 'order_items', 'order_queue'], 'readwrite');
        const orders = tx.objectStore('orders');
        const items = tx.objectStore('order_items');
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        for (const record of records) {
          const {products = [], ...order} = record;
          const current = orders.get(order.id);
          current.onsuccess = () => {
            const previous = current.result;
            const oldTime = previous?.updatedAt;
            const incomingRefundIsNewer = order.refundUpdatedAt &&
              order.refundUpdatedAt > (previous?.refundUpdatedAt || '');
            if ((oldTime && (!order.updatedAt || oldTime > order.updatedAt)) ||
                (restoring && previous && (!order.updatedAt || oldTime === order.updatedAt))) {
              if (incomingRefundIsNewer) {
                orders.put({...previous, refundTotal: order.refundTotal, refundUpdatedAt: order.refundUpdatedAt});
                counts.updated++;
                return;
              }
              counts.skipped++;
              return;
            }
            if (previous?.refundUpdatedAt && !incomingRefundIsNewer) {
              order.refundTotal = previous.refundTotal;
              order.refundUpdatedAt = previous.refundUpdatedAt;
            }
            counts[previous ? 'updated' : 'inserted']++;
            orders.put(order);
            const queue = tx.objectStore('order_queue');
            const target = queue.get(order.id);
            target.onsuccess = () => {
              if (target.result?.failed || target.result?.preview) {
                const {preview, ...entry} = target.result;
                queue.put({...entry, failed: false});
              }
            };
            const prior = items.index('orderId').getAllKeys(order.id);
            prior.onsuccess = () => {
              for (const key of prior.result) items.delete(key);
              for (const product of products) {
                items.put({...product, orderId: order.id, orderedAt: order.orderedAt});
              }
            };
          };
        }
      });
      return counts;
    } finally {
      database.close();
    }
  }

  async function saveRefund(id, value) {
    const database = await openHistory();
    try {
      return await new Promise((resolve, reject) => {
        const tx = database.transaction('orders', 'readwrite');
        const store = tx.objectStore('orders');
        let saved;
        tx.oncomplete = () => saved ? resolve(saved) : reject(new Error('找不到可更新的訂單。'));
        tx.onabort = () => reject(tx.error);
        const request = store.get(id);
        request.onsuccess = () => {
          const order = request.result;
          if (!order) return;
          if (!Number.isFinite(value) || value < 0 ||
              (value > 0 && (!Number.isFinite(Number(order.paidTotal)) || value > Number(order.paidTotal)))) {
            reject(new Error('退款金額須介於 0 與原始實付金額之間。'));
            return;
          }
          saved = {refundTotal: value, refundUpdatedAt: new Date().toISOString()};
          store.put({...order, ...saved});
        };
      });
    } finally {
      database.close();
    }
  }

  async function readHistory({includeCsvRows = true} = {}) {
    const database = await openHistory();
    try {
      return await new Promise((resolve, reject) => {
        const tx = database.transaction(['orders', 'order_items']);
        const grouped = new Map();
        const cursor = tx.objectStore('orders').openCursor();
        cursor.onsuccess = () => {
          const current = cursor.result;
          if (!current) return;
          const order = current.value;
          if (!includeCsvRows) delete order.csvRows;
          grouped.set(order.id, {...order, products: []});
          current.continue();
        };
        const items = tx.objectStore('order_items').getAll();
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => {
          for (const item of items.result) grouped.get(item.orderId)?.products.push(item);
          resolve(grouped);
        };
      });
    } finally {
      database.close();
    }
  }

  async function readOrderIds() {
    const database = await openHistory();
    try {
      return await new Promise((resolve, reject) => {
        const tx = database.transaction('orders');
        const keys = tx.objectStore('orders').getAllKeys();
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => resolve(keys.result);
      });
    } finally {
      database.close();
    }
  }

  async function writeQueue(targets, failedId) {
    if (!targets.length && !failedId) return;
    const database = await openHistory();
    try {
      await new Promise((resolve, reject) => {
        const tx = database.transaction(['order_queue', 'orders'], 'readwrite');
        const queue = tx.objectStore('order_queue');
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
        for (const [id, route, preview] of targets) {
          const match = /^\/user\/purchase\/order\/(\d+)\/?(?:\?[^#]*)?$/.exec(route);
          if (match?.[1] !== id) continue;
          const prior = queue.get(id);
          prior.onsuccess = () => {
            const write = complete => queue.put({
              id,
              route: prior.result?.route.includes('?') && !route.includes('?') ? prior.result.route : route,
              failed: prior.result?.failed || false,
              discoveredAt: prior.result?.discoveredAt || new Date().toISOString(),
              preview: complete ? undefined : preview || prior.result?.preview
            });
            if (preview) {
              const existing = tx.objectStore('orders').getKey(id);
              existing.onsuccess = () => write(existing.result !== undefined);
            } else {
              write(false);
            }
          };
        }
        if (failedId) {
          const entry = queue.get(failedId);
          entry.onsuccess = () => {
            if (entry.result) queue.put({...entry.result, failed: true});
          };
        }
      });
    } finally {
      database.close();
    }
  }

  async function readQueue({includePreview = true} = {}) {
    const database = await openHistory();
    try {
      return await new Promise((resolve, reject) => {
        const tx = database.transaction('order_queue');
        const entries = [];
        const request = tx.objectStore('order_queue').openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          const entry = cursor.value;
          if (!includePreview) {
            entry.hasPreview = Boolean(entry.preview);
            delete entry.preview;
          }
          entries.push(entry);
          cursor.continue();
        };
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => resolve(entries);
      });
    } finally {
      database.close();
    }
  }

  globalThis.expenseHistory = {writeHistory, saveRefund, readHistory, readOrderIds, writeQueue, readQueue};
})();
