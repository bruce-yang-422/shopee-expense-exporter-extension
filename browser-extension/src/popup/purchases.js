const purchaseCsvHeader = ['訂單編號', '訂單狀態', '下單時間', '商品小計',
  '實付金額', '商品名稱', '商品 ID', '規格', '規格 ID',
  '蝦皮商品編碼', '商品原價', '購買單價', '購買數量',
  '單項商品小計', '訂單 ID', '包裹序號', '賣場', '幣別', '訂單金額', '付款時間',
  'record_key', 'line_index', 'snapshot_id', '包裹小計', 'updated_at', '付款方式', '發票號碼'];

function detailPaymentMethod(detail) {
  const payment = detail?.payment_method;
  const channel = payment?.payment_channel_name;
  const text = typeof channel === 'string' ? channel : channel?.text;
  if (typeof text === 'string' && /[\u3400-\u9fff]/.test(text)) return text.trim();
  const code = payment?.payment_method ?? detail?.pc_processing_info?.order_payment_method;
  return {6: '貨到付款', 18: '信用卡／金融卡', 24: '蝦皮晚點付'}[code] || '';
}

function detailInvoiceNumbers(detail) {
  const invoice = detail?.invoice_v2;
  const values = [detail?.ereceipt?.egui_number, invoice?.egui_number,
    ...(Array.isArray(invoice?.egui_numbers) ? invoice.egui_numbers : [])];
  const numbers = values.flatMap(value => {
    if (typeof value !== 'string' || !/^[a-z]{2}-?\d{8}$/i.test(value.trim())) return [];
    return [value.trim().toUpperCase().replace('-', '')];
  });
  return [...new Set(numbers)];
}

function purchaseCsv(responses, exported = new Set()) {
  const orders = new Map();
  const listPath = '/api/v4/order/get_all_order_and_checkout_list';
  const detailPath = '/api/v4/order/get_order_detail';
  function save(id, kind, data, time) {
    if (!id || (typeof id === 'number' && !Number.isSafeInteger(id))) return;
    const key = String(id);
    if (exported.has(key)) return;
    const entry = orders.get(key) || {};
    if (!entry[kind] || entry[kind].time <= time) entry[kind] = {data, time};
    orders.set(key, entry);
  }
  for (const response of responses) {
    const url = new URL(response.url);
    if (url.pathname !== listPath && url.pathname !== detailPath) continue;
    let body;
    try {
      body = JSON.parse(response.rawBody, (key, value, context) =>
        /_id$/.test(key) && typeof value === 'number' && context?.source
          ? context.source : value);
    } catch {
      continue;
    }
    if (!body || body.error) continue;
    if (url.pathname === detailPath && body.data) {
      save(url.searchParams.get('order_id'), 'detail', body.data, response.capturedAt);
    }
    if (url.pathname === listPath) {
      for (const item of body.new_data?.order_or_checkout_data || []) {
        const order = item.order_list_detail;
        save(order?.info_card?.order_id, 'list', order, response.capturedAt);
      }
    }
  }
  const rows = [purchaseCsvHeader];
  const money = value => Number.isSafeInteger(value) ? String(value / 100000) : '';
  const completedRecords = [];
  const taipei = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'medium'
  });
  const date = value => Number.isSafeInteger(value) && value > 0 ? taipei.format(value * 1000) : '';
  for (const [id, entry] of orders) {
    const firstRow = rows.length;
    const detail = entry.detail?.data;
    const list = entry.list?.data;
    const card = {...list?.info_card, ...detail?.info_card};
    const processing = detail?.pc_processing_info;
    const status = detail?.status || list?.status;
    const statusCode = status?.status_label?.text;
    const orderStatus = buyerLabels.status(statusCode) || buyerLabels.status(status?.list_view_status_label?.text);
    const paymentMethod = detailPaymentMethod(detail);
    const invoiceNumbers = detailInvoiceNumbers(detail);
    const cards = card.parcel_cards?.length ? card.parcel_cards : card.order_list_cards || [];
    const items = cards.flatMap(parcel => (parcel.product_info?.item_groups || [])
      .flatMap(group => group.items || [])
      .flatMap(item => item.ext_info?.bundle_order?.bundle_deal_items?.length
        ? item.ext_info.bundle_order.bundle_deal_items : [item])
      .map(item => ({item, parcel})));
    if (!items.length) items.push({item: {}, parcel: {}});
    const occurrences = new Map();
    const lineIndexes = new Map();
    const products = [];
    for (const {item, parcel} of items) {
      const parcelNo = parcel.parcel_no ?? (card.parcel_cards?.length === 1 ? 1 : '');
      let recordKey = '';
      let lineIndex = '';
      if (item.name) {
        lineIndex = lineIndexes.get(parcelNo) ?? 0;
        lineIndexes.set(parcelNo, lineIndex + 1);
        const identity = [parcelNo, item.shop_id ?? parcel.shop_info?.shop_id ?? '',
          item.item_id ?? '', item.model_id ?? ''];
        const group = JSON.stringify(identity);
        const occurrence = (occurrences.get(group) || 0) + 1;
        occurrences.set(group, occurrence);
        recordKey = JSON.stringify([id, ...identity, occurrence]);
        products.push({
          key: recordKey,
          name: item.name,
          variant: item.model_name || '',
          parcelNo,
          lineIndex,
          itemId: item.item_id,
          modelId: item.model_id,
          snapshotId: item.snapshot_id,
          shopName: parcel.shop_info?.shop_name || '',
          quantity: item.amount,
          unitPrice: money(item.item_price),
          parcelPaidTotal: money(parcel.payment_info?.total_price),
          paymentRows: (parcel.payment_info?.info_rows || []).flatMap(row => {
            const label = row.info_label?.text;
            const value = row.info_value?.value;
            if (!/^label_odp_[a-z_]+$/.test(label || '')) return [];
            return [{label, value, type: row.info_value?.type}];
          })
        });
      }
      rows.push([
        processing?.order_sn, orderStatus,
        date(processing?.create_time), money(card.subtotal), money(card.amount_paid),
        item.name, item.item_id, item.model_name, item.model_id,
        item.item_id != null && item.model_id != null ? `${item.item_id}_${item.model_id}` : '',
        money(item.price_before_discount), money(item.item_price), item.amount,
        Number.isSafeInteger(item.amount) && Number.isSafeInteger(item.item_price)
          ? money(item.amount * item.item_price) : '',
        id, parcelNo, parcel.shop_info?.shop_name, card.currency || 'TWD',
        money(card.final_total), date(processing?.pay_time),
        recordKey, lineIndex, item.snapshot_id, money(parcel.payment_info?.total_price),
        (entry.detail || entry.list)?.time, paymentMethod, invoiceNumbers.join('、')
      ]);
    }
    if (detail) completedRecords.push({
      id, orderNumber: processing?.order_sn || '', orderedAt: date(processing?.create_time), products,
      currency: card.currency || 'TWD', paidTotal: money(card.amount_paid),
      checkoutTotal: money(card.final_total), status: statusCode, paymentMethod, invoiceNumbers,
      updatedAt: entry.detail.time, csvRows: rows.slice(firstRow)
    });
  }
  return {count: orders.size, csv: encodePurchaseRows(rows), completedRecords, rows};
}

function orderNetPaid(order) {
  if (order.paidTotal === '' || order.paidTotal == null) return null;
  const paid = Number(order.paidTotal);
  if (!Number.isFinite(paid)) return null;
  return order.refundTotal > 0 ? Math.max(0, Number((paid - order.refundTotal).toFixed(2))) : paid;
}

function orderStatusLabel(order) {
  if (order.refundTotal > 0) return orderNetPaid(order) === 0 ? '退貨／退款已完成' : '已部分退款';
  return buyerLabels.status(order.status);
}

function historyPurchaseCsv(orders) {
  const rows = [['訂單編號', '訂單日期', '訂單狀態', '實付金額（可加總）', '幣別',
    '付款時間', '付款方式', '賣場', '發票號碼', '商品名稱', '規格', '購買數量',
    '購買單價', '單項商品小計', '已確認退款金額（可加總）', '淨支出（可加總）']];
  const sorted = [...orders].sort((a, b) => (b.orderedAt || '').localeCompare(a.orderedAt || ''));
  for (const order of sorted) {
    const products = order.products?.length ? order.products : [{}];
    const lines = order.csvRows?.length ? order.csvRows : products.map(item => {
      const row = [];
      row[5] = item.name;
      row[7] = item.variant;
      row[11] = item.unitPrice;
      row[12] = item.quantity;
      row[16] = item.shopName;
      return row;
    });
    for (const [index, line] of lines.entries()) {
      rows.push([
        order.orderNumber, order.orderedAt, orderStatusLabel(order) || line[1],
        index === 0 ? order.paidTotal : '', order.currency || 'TWD', line[19],
        order.paymentMethod || line[25], line[16], order.invoiceNumbers?.join('、') || line[26],
        line[5], line[7], line[12], line[11], line[13],
        index === 0 && order.refundTotal > 0 ? order.refundTotal : '',
        index === 0 ? orderNetPaid(order) : ''
      ]);
    }
  }
  return encodePurchaseRows(rows);
}

function encodePurchaseRows(rows) {
  const identifiers = new Set(['訂單編號', '商品 ID', '規格 ID', '訂單 ID', 'snapshot_id', '商品快照 ID']);
  return rows.map(row => row.map((value, index) => {
    let cell = String(value ?? '');
    if (identifiers.has(rows[0][index]) && /^[0-9]+$/.test(cell)) cell = "'" + cell;
    else if (/^\s*[=+\-@]/.test(cell) && !/^-\d+(\.\d+)?$/.test(cell)) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
}
