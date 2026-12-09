const query = document.querySelector('#query');
const dateFrom = document.querySelector('#date-from');
const dateTo = document.querySelector('#date-to');
const filterStatus = document.querySelector('#filter-status');
const filterCaptureStage = document.querySelector('#filter-capture-stage');
const filterYear = document.querySelector('#filter-year');
const monthButtons = document.querySelector('#month-buttons');
const drawer = document.querySelector('#order-drawer');
const orderList = document.querySelector('#records');
const summary = document.querySelector('#summary');
const queueStatus = document.querySelector('#queue-status');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const pageLabel = document.querySelector('#page');
const downloadAll = document.querySelector('#download-all');
const downloadStatus = document.querySelector('#download-status');
const trendPlot = document.querySelector('#trend-plot');
const trendButtons = [...document.querySelectorAll('[data-trend-type]')];
for (const button of trendButtons) {
  button.addEventListener('click', () => {
    trendPlot.dataset.trendView = button.dataset.trendType;
    for (const option of trendButtons) option.setAttribute('aria-pressed', String(option === button));
  });
}
const pageSize = 50;
const effectiveStatuses = new Set(['待出貨', '待收貨', '已送達', '訂單已完成']);
const captureStageLabels = {
  list: '清單已取得 · 資料不完整',
  retry: '明細待重試 · 資料不完整',
  detail: '明細已取得',
  index: '僅舊版索引 · 資料不完整'
};
const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Taipei', dateStyle: 'short'}).format(new Date());
const [currentYear, currentMonth, currentDay] = today.split('-');
let orders = [];
let storedOrders = [];
let page = 0;
let selectedMonths = new Set([Number(currentMonth)]);
let initialMonth = true;
let archivedCount = 0;
let downloading = false;

function monthRange(year, month) {
  const last = new Date(Date.UTC(Number(year), month, 0)).getUTCDate();
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  return [`${prefix}-01`, `${prefix}-${last}`];
}

function updateYears() {
  const selected = filterYear.value || currentYear;
  const years = new Set([currentYear, selected]);
  for (const order of orders) {
    const year = order.orderedAt?.match(/^\d{4}(?=-)/)?.[0];
    if (year) years.add(year);
  }
  filterYear.replaceChildren(...[...years].sort((a, b) => Number(b) - Number(a)).map(year => {
    const option = document.createElement('option');
    option.value = year;
    option.textContent = year;
    return option;
  }));
  filterYear.value = selected;
}

function showMonthSelection() {
  for (const button of monthButtons.children) {
    const month = Number(button.dataset.month);
    const selected = selectedMonths !== null && (month ? selectedMonths.has(month) : !selectedMonths.size);
    button.setAttribute('aria-pressed', String(selected));
  }
  const label = document.querySelector('#month-scope');
  if (selectedMonths === null) {
    label.textContent = '目前使用自訂日期。';
    return;
  }
  const months = [...selectedMonths].sort((a, b) => a - b);
  if (!months.length) {
    label.textContent = `${filterYear.value} 年全部月份`;
  } else {
    const quarter = months.length === 3 && months[0] % 3 === 1 &&
      months[1] === months[0] + 1 && months[2] === months[0] + 2;
    label.textContent = `${filterYear.value} 年${quarter ? ` Q${Math.ceil(months[0] / 3)}` : ''} · ${months.join('、')} 月`;
  }
}

function applySelectedMonths() {
  const months = [...selectedMonths].sort((a, b) => a - b);
  const year = filterYear.value;
  dateFrom.value = monthRange(year, months[0] || 1)[0];
  dateTo.value = monthRange(year, months.at(-1) || 12)[1];
  showMonthSelection();
  page = 0;
  render();
}

function pickMonth(month) {
  if (!month || initialMonth || selectedMonths === null) selectedMonths = new Set(month ? [month] : []);
  else if (selectedMonths.has(month)) selectedMonths.delete(month);
  else selectedMonths.add(month);
  initialMonth = false;
  applySelectedMonths();
}

for (let month = 0; month <= 12; month++) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.month = month;
  button.textContent = month ? `${month} 月` : '全部月份';
  button.addEventListener('click', () => pickMonth(month));
  monthButtons.append(button);
}
updateYears();
applySelectedMonths();

function amount(value, currency = 'TWD') {
  if (value === '' || value == null || !Number.isFinite(Number(value))) return '';
  return new Intl.NumberFormat('zh-TW', {
    style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2
  }).format(Number(value));
}

function billRows(entries) {
  const bill = document.createElement('dl');
  bill.className = 'bill';
  for (const [label, value] of entries) {
    if (!value) continue;
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = label;
    detail.textContent = value;
    const row = document.createElement('div');
    row.append(term, detail);
    bill.append(row);
  }
  return bill;
}

function shopeeOrderLink(order) {
  if (!/^\d+$/.test(order.id)) return null;
  const base = 'https://shopee.tw';
  let route = `/user/purchase/order/${order.id}`;
  if (order.route) {
    const match = /^\/user\/purchase\/order\/(\d+)\/?(?:\?[^#]*)?$/.exec(order.route);
    if (match?.[1] === order.id) route = order.route;
  }
  const link = document.createElement('a');
  link.href = base + route;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.className = 'order-source-link';
  link.textContent = '在蝦皮查看';
  return link;
}

function orderParcels(products) {
  const parcels = new Map();
  for (const product of products) {
    const number = String(product.parcelNo || '—');
    if (!parcels.has(number)) parcels.set(number, []);
    parcels.get(number).push(product);
  }
  return [...parcels].sort(([a], [b]) => a.localeCompare(b, 'zh-TW', {numeric: true}))
    .map(([number, items]) => ({
      number,
      items: items.sort((a, b) => (a.lineIndex || 0) - (b.lineIndex || 0)),
      charges: items.find(item => item.paymentRows?.length)?.paymentRows || [],
      subtotal: items.find(item => item.parcelPaidTotal !== '' && item.parcelPaidTotal != null)?.parcelPaidTotal
    }));
}

function chargeAmount(row) {
  return Number(row.type) === 5 && /^-?\d+$/.test(String(row.value)) ? Number(row.value) / 100000 : null;
}

function parcelCard(parcel, currency) {
  const panel = document.createElement('section');
  panel.className = 'parcel';
  const title = document.createElement('h3');
  title.textContent = '包裹 ' + parcel.number;
  const list = document.createElement('ul');
  for (const product of parcel.items) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'parcel-item-name';
    name.textContent = product.name || '商品名稱未取得';
    const variant = document.createElement('span');
    variant.className = 'muted parcel-item-meta';
    variant.textContent = product.variant || '';
    const price = document.createElement('span');
    price.className = 'number parcel-item-price';
    price.textContent = [product.quantity != null ? '× ' + product.quantity : '', amount(product.unitPrice, currency)]
      .filter(Boolean).join(' · ');
    item.append(name, variant, price);
    list.append(item);
  }
  panel.append(title, list);
  const payment = parcel.charges.map(row => {
    const value = chargeAmount(row);
    return [buyerLabels.charge(row.label), value === null ? String(row.value ?? '') : amount(value, currency)];
  });
  payment.push(['包裹實付小計', amount(parcel.subtotal, currency) || '—']);
  const bill = billRows(payment);
  bill.lastElementChild.classList.add('parcel-total');
  panel.append(bill);
  return panel;
}

function refundEditor(order, trigger) {
  const details = document.createElement('details');
  details.className = 'refund-editor';
  const summary = document.createElement('summary');
  summary.textContent = order.refundTotal > 0 ? '修改已確認退款' : '登記已確認退款';
  const form = document.createElement('form');
  const label = document.createElement('label');
  label.textContent = '累計已完成退款金額';
  const input = document.createElement('input');
  input.type = 'number';
  input.min = '0';
  input.max = String(order.paidTotal);
  input.step = '0.01';
  input.required = true;
  input.value = order.refundTotal > 0 ? order.refundTotal : '';
  label.append(input);
  const save = document.createElement('button');
  save.type = 'submit';
  save.textContent = '儲存退款';
  const note = document.createElement('p');
  note.className = 'muted metric-note';
  note.setAttribute('role', 'status');
  note.textContent = '請依蝦皮已完成的退款填入總額。填 0 可取消調整。';
  form.append(label, save, note);
  details.append(summary, form);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    save.disabled = true;
    try {
      const refund = await expenseHistory.saveRefund(order.id, input.valueAsNumber);
      if (drawer.open && details.isConnected) showOrder({...order, ...refund}, trigger);
      await readRecords();
    } catch (error) {
      note.textContent = error.message || '退款資料儲存失敗。';
      save.disabled = false;
    }
  });
  return details;
}

function showOrder(order, trigger) {
  document.querySelector('#drawer-title').textContent = order.orderNumber || '訂單編號待補';
  const container = document.querySelector('#drawer-items');
  const status = document.querySelector('#drawer-status');
  status.textContent = order.incomplete ? '資料不完整' : orderStatusLabel(order) || '狀態未取得';
  status.className = 'badge' + (order.incomplete ? ' pending' : status.textContent === '訂單已完成' ? ' success' : '');
  document.querySelector('#drawer-paid-label').textContent = order.refundTotal > 0 ? '退款後淨支出' : '實付金額';
  document.querySelector('#drawer-paid').textContent = amount(paidAmount(order), order.currency) || '—';
  const metadata = billRows([
    ['訂單 ID', order.id],
    ['下單時間', order.orderedAt || '—'],
    ['付款方式', order.paymentMethod || '—'],
    ['發票號碼', order.invoiceNumbers?.join('、') || '—'],
    ['原始實付', order.refundTotal > 0 ? amount(order.paidTotal, order.currency) : ''],
    ['已確認退款', order.refundTotal > 0 ? amount(order.refundTotal, order.currency) : ''],
    ['匯出狀態', order.incomplete ? '' : order.exported ? '已匯出' : '待匯出']
  ]);
  metadata.classList.add('dialog-metadata');
  container.replaceChildren(metadata);
  if (!order.incomplete && (Number(order.paidTotal) > 0 || order.refundTotal > 0)) {
    container.append(refundEditor(order, trigger));
  }
  const parcels = document.createElement('div');
  parcels.className = 'dialog-parcels';
  for (const parcel of orderParcels(order.products || [])) {
    parcels.append(parcelCard(parcel, order.currency));
  }
  if (parcels.childElementCount) container.append(parcels);
  const source = shopeeOrderLink(order);
  const footer = document.querySelector('#drawer-footer');
  footer.replaceChildren();
  footer.hidden = !source;
  if (source) {
    source.textContent = '到蝦皮查看訂單與物流';
    footer.append(source);
  }
  container.scrollTop = 0;
  if (!drawer.open) {
    drawer.addEventListener('close', () => (trigger.isConnected ? trigger : query).focus(), {once: true});
    drawer.showModal();
  } else {
    drawer.querySelector('form[method="dialog"] button').focus();
  }
}

function orderCard(order) {
  const card = document.createElement('article');
  card.className = 'card order-card';
  const products = order.products || [];
  const header = document.createElement('header');
  header.className = 'order-header';
  const info = document.createElement('div');
  info.className = 'order-info';
  const link = document.createElement('button');
  link.type = 'button';
  link.className = 'order-link number';
  link.textContent = order.orderNumber ? `訂單編號 ${order.orderNumber}` : '訂單編號待補';
  link.setAttribute('aria-label', order.orderNumber ? `查看訂單 ${order.orderNumber} 的費用明細` : '查看待補訂單的詳情');
  link.addEventListener('click', () => showOrder(order, link));
  const metadata = document.createElement('p');
  metadata.className = 'muted';
  const shops = [...new Set([...(order.shops || []), ...products.map(product => product.shopName)].filter(Boolean))];
  metadata.textContent = [order.orderedAt || (order.incomplete ? '下單時間待補' : ''), ...shops].filter(Boolean).join(' · ');
  info.append(link, metadata);
  const sourceLink = shopeeOrderLink(order);
  if (sourceLink) info.append(sourceLink);
  const badges = document.createElement('div');
  badges.className = 'order-badges';
  for (const text of [orderStatusLabel(order), captureStageLabels[order.captureStage],
    order.captureStage === 'detail' && (order.exported ? '已匯出' : '待匯出')].filter(Boolean)) {
    const badge = document.createElement('span');
    badge.className = text === '已匯出' || text === '訂單已完成' ? 'badge success'
      : text === '待匯出' || text.includes('資料不完整') ? 'badge pending' : 'badge';
    badge.textContent = text;
    badges.append(badge);
  }
  const total = document.createElement('div');
  total.className = 'order-total';
  const label = document.createElement('span');
  label.textContent = order.incomplete && order.listedTotal != null ? '清單金額'
    : order.refundTotal > 0 ? '退款後淨支出' : '訂單金額';
  const value = document.createElement('strong');
  value.className = 'number';
  value.textContent = order.incomplete ? amount(order.listedTotal, order.currency) || '待補明細'
    : amount(paidAmount(order), order.currency) || '未取得實付金額';
  total.append(label, value);
  header.append(info, badges, total);
  card.append(header);

  const list = document.createElement('ul');
  list.className = 'order-products';
  for (const product of products) {
    const row = document.createElement('li');
    const item = document.createElement('div');
    item.textContent = product.name || '—';
    if (product.variant) {
      const variant = document.createElement('span');
      variant.className = 'badge variant';
      variant.textContent = `規格：${product.variant}`;
      item.append(variant);
    }
    const price = document.createElement('span');
    price.className = 'number item-price';
    price.textContent = [product.quantity == null ? '' : `× ${product.quantity}`,
      amount(product.unitPrice, order.currency)].filter(Boolean).join(' · ');
    row.append(item, price);
    list.append(row);
  }
  if (products.length) card.append(list);
  return card;
}

function render() {
  const term = query.value.trim().toLocaleLowerCase();
  const comparable = orders.filter(order => {
    if (filterCaptureStage.value && order.captureStage !== filterCaptureStage.value) return false;
    const orderStatus = orderStatusLabel(order) || 'unknown';
    if (filterStatus.value === 'effective') {
      if (!effectiveStatuses.has(orderStatus) &&
          !(orderStatus === '已部分退款' && effectiveStatuses.has(buyerLabels.status(order.status)))) return false;
    } else if (filterStatus.value === '退貨／退款') {
      if (!(order.refundTotal > 0) && orderStatus !== '退貨／退款') return false;
    } else if (filterStatus.value && orderStatus !== filterStatus.value) {
      return false;
    }
    const fields = [order.id, order.orderNumber, order.orderedAt, ...(order.shops || []),
      ...(order.products || []).flatMap(product => [product.shopName, product.name, product.variant])];
    return fields.join(' ').toLocaleLowerCase().includes(term);
  });
  const matched = comparable.filter(order => {
    const day = order.orderedAt?.slice(0, 10);
    if (order.incomplete && !day) return true;
    if ((dateFrom.value || dateTo.value) && (!day ||
        (dateFrom.value && day < dateFrom.value) || (dateTo.value && day > dateTo.value))) return false;
    return !selectedMonths?.size || selectedMonths.has(Number(day?.slice(5, 7)));
  });
  const pages = Math.max(1, Math.ceil(matched.length / pageSize));
  page = Math.min(page, pages - 1);
  orderList.replaceChildren(...matched.slice(page * pageSize, (page + 1) * pageSize).map(orderCard));
  const totals = new Map();
  let unknown = 0;
  const complete = matched.filter(order => !order.incomplete);
  for (const order of complete) {
    const currency = order.currency || 'TWD';
    const paid = paidAmount(order);
    if (paid === null) {
      unknown++;
      continue;
    }
    totals.set(currency, (totals.get(currency) || 0) + paid);
  }
  const total = [...totals].map(([currency, value]) => amount(value, currency)).join(' / ') || '—';
  document.querySelector('#filtered-total').textContent = total;
  renderMetrics(complete, comparable.filter(order => !order.incomplete), totals, total);
  const incomplete = matched.length - complete.length;
  summary.textContent = `符合條件 ${matched.length} 筆訂單` +
    (incomplete ? `，含 ${incomplete} 筆待補明細（不列入統計）` : '') +
    (unknown ? `，另有 ${unknown} 筆未取得實付金額。` : '。');
  pageLabel.textContent = `第 ${page + 1}／${pages} 頁`;
  previous.disabled = page === 0;
  next.disabled = page + 1 >= pages;
}

function paidAmount(order) {
  return orderNetPaid(order);
}

const navigation = [...document.querySelectorAll('.side-nav a')];
function showDashboardView() {
  const selected = navigation.find(link => link.hash === location.hash) || navigation[0];
  for (const link of navigation) {
    const active = link === selected;
    document.getElementById(link.hash.slice('#view-'.length)).hidden = !active;
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.querySelector('#view-title').textContent = selected.textContent;
  document.querySelector('#report-filters').hidden = selected.hash === '#view-backup';
}
window.addEventListener('hashchange', showDashboardView);
showDashboardView();

function renderMetrics(matched, comparable, totals, total) {
  const count = value => value.toLocaleString('zh-TW');
  let items = 0;
  let received = 0;
  let awaiting = 0;
  for (const order of matched) {
    const status = buyerLabels.status(order.status);
    if (status === '訂單已完成' || status === '已收貨' || status === '已取貨') received++;
    if (status === '待收貨' || status === '已送達') awaiting++;
    for (const product of order.products || []) {
      if (!Number.isSafeInteger(product.quantity) || product.quantity < 1) continue;
      items += product.quantity;
    }
  }
  document.querySelector('#history-count').textContent = `${count(matched.length)} 筆`;
  document.querySelector('#order-breakdown').textContent = `已收 ${count(received)} 筆／待收 ${count(awaiting)} 筆`;
  document.querySelector('#item-count').textContent = `${count(items)} 件`;
  document.querySelector('#total-paid').textContent = total;
  renderTrend(matched, comparable, totals);
  renderSpendingBreakdowns(matched);
}

function renderSpendingBreakdowns(orders) {
  const currencies = new Map();
  const days = Array(7).fill(0);
  for (const order of orders) {
    const day = order.orderedAt?.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day || '')) {
      const weekday = new Date(day).getUTCDay();
      if (Number.isInteger(weekday)) days[weekday]++;
    }
    const paid = paidAmount(order);
    if (paid === null) continue;
    const currency = order.currency || 'TWD';
    if (!currencies.has(currency)) currencies.set(currency, {shops: new Map(), methods: new Map()});
    const {shops, methods} = currencies.get(currency);
    const names = new Set((order.products || []).map(product => product.shopName?.trim()).filter(Boolean));
    const shop = names.size > 1 ? '多賣場訂單' : names.values().next().value || '賣場未取得';
    const method = order.paymentMethod?.trim() || '付款方式未取得';
    shops.set(shop, (shops.get(shop) || 0) + paid);
    methods.set(method, (methods.get(method) || 0) + paid);
  }

  for (const [id, field] of [['merchant-spending', 'shops'], ['payment-spending', 'methods']]) {
    const container = document.getElementById(id);
    container.replaceChildren();
    for (const [currency, breakdown] of currencies) {
      const sorted = [...breakdown[field]].sort((a, b) => b[1] - a[1]);
      const entries = sorted.slice(0, 5);
      if (sorted.length > 5) {
        entries.push([field === 'shops' ? '其他賣場' : '其他付款方式', sorted.slice(5).reduce((sum, [, value]) => sum + value, 0)]);
      }
      const max = Math.max(1, ...entries.map(([, value]) => Math.abs(value)));
      const list = document.createElement('ul');
      list.className = 'breakdown-list';
      for (const [label, value] of entries) {
        const item = document.createElement('li');
        const name = document.createElement('span');
        name.className = 'breakdown-name';
        name.textContent = label;
        name.title = label;
        const total = document.createElement('strong');
        total.className = 'number';
        total.textContent = amount(value, currency);
        const track = document.createElement('span');
        track.className = 'breakdown-track';
        track.setAttribute('aria-hidden', 'true');
        const bar = document.createElement('span');
        bar.className = value < 0 ? 'negative' : '';
        bar.style.width = `${Math.abs(value) / max * 100}%`;
        track.append(bar);
        item.append(name, total, track);
        list.append(item);
      }
      if (currencies.size > 1) {
        const heading = document.createElement('h3');
        heading.className = 'breakdown-currency muted';
        heading.textContent = currency;
        container.append(heading);
      }
      container.append(list);
    }
    if (!currencies.size) addBreakdownEmpty(container, '這段期間沒有已知實付資料。');
  }

  const weekday = document.querySelector('#weekday-orders');
  weekday.replaceChildren();
  const peak = Math.max(...days);
  if (!peak) {
    addBreakdownEmpty(weekday, '這段期間沒有已知下單日期。');
    return;
  }
  const list = document.createElement('ul');
  list.className = 'weekday-bars';
  for (const [index, label] of [...'日一二三四五六'].entries()) {
    const item = document.createElement('li');
    const count = document.createElement('strong');
    const track = document.createElement('span');
    const bar = document.createElement('span');
    const name = document.createElement('span');
    count.className = 'number';
    count.textContent = days[index].toLocaleString('zh-TW');
    count.title = `星期${label}共 ${count.textContent} 筆訂單`;
    track.className = 'weekday-track';
    track.setAttribute('aria-hidden', 'true');
    bar.style.height = `${days[index] / peak * 100}%`;
    if (days[index] === peak) bar.className = 'weekday-peak';
    name.textContent = `週${label}`;
    track.append(bar);
    item.append(count, track, name);
    list.append(item);
  }
  weekday.append(list);
}

function addBreakdownEmpty(container, message) {
  const note = document.createElement('p');
  note.className = 'muted';
  note.textContent = message;
  container.append(note);
}

function renderHighlights(groups, scope) {
  const {granularity, keys, dayCount, bucketKey, averageUnit, averageCount} = scope;
  const highestOrders = document.querySelector('#highest-orders');
  const highestPeriod = document.querySelector('#highest-period');
  const averagePeriod = document.querySelector('#average-period');
  const averageDay = document.querySelector('#average-day');
  const containers = [highestOrders, highestPeriod, averagePeriod, averageDay];
  for (const container of containers) container.replaceChildren();
  const extended = granularity !== '日';
  document.querySelector('.highlights').dataset.extended = String(extended);
  document.querySelector('#average-period-card').hidden = !extended;
  document.querySelector('#highest-period-title').textContent =
    '金額最高' + ({日: '日期', 週: '週次', 月: '月份', 季: '季度', 年: '年份'})[granularity];
  document.querySelector('#average-period-title').textContent = averageUnit + '均花費';

  function insight(container, label, paid, currency) {
    const row = document.createElement('div');
    row.className = 'insight';
    const price = document.createElement('strong');
    price.className = 'number';
    price.textContent = amount(paid, currency);
    const context = document.createElement('span');
    context.className = 'metric-note muted';
    context.textContent = label;
    row.append(price, context);
    container.append(row);
  }

  const eligible = new Set(keys);
  for (const [currency, {topOrders, daily}] of groups) {
    if (groups.size > 1) {
      const caption = document.createElement('p');
      caption.className = 'muted metric-note';
      caption.textContent = currency;
      highestOrders.append(caption);
    }
    const list = document.createElement('ol');
    list.className = 'order-ranking';
    for (const [index, {order, paid}] of topOrders.sort((a, b) => b.paid - a.paid).slice(0, 3).entries()) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.className = 'ranked-order';
      button.type = 'button';
      const rank = document.createElement('span');
      rank.className = 'rank-index number';
      rank.textContent = String(index + 1);
      rank.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'rank-order-number';
      label.textContent = order.orderNumber || '查看訂單明細';
      const price = document.createElement('strong');
      price.className = 'number';
      price.textContent = amount(paid, currency);
      button.append(rank, label, price);
      button.addEventListener('click', () => showOrder(order, button));
      item.append(button);
      list.append(item);
    }
    highestOrders.append(list);
    const values = new Map();
    let total = 0;
    for (const [day, value] of daily) {
      const key = bucketKey(day);
      if (!eligible.has(key)) continue;
      values.set(key, (values.get(key) || 0) + value);
      total += value;
    }
    const best = [...values].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0];
    if (!best) continue;
    insight(highestPeriod, best[0], best[1], currency);
    if (dayCount > 0) insight(averageDay, dayCount + ' 天', total / dayCount, currency);
    if (extended && averageCount > 0) {
      insight(averagePeriod, averageCount + ' ' + averageUnit, total / averageCount, currency);
    }
  }
  for (const container of containers) {
    if (!container.childElementCount) addBreakdownEmpty(container, '這段期間沒有可比較的實付金額。');
  }
}

function trendScope(observed, months, currentMonthSelected) {
  const start = new Date((dateFrom.value || observed[0] || dateTo.value || today) + 'T00:00:00Z');
  const endDate = currentMonthSelected
    ? [today, observed.at(-1) || today].sort().at(-1) : dateTo.value || observed.at(-1) || dateFrom.value || today;
  const end = new Date(endDate + 'T00:00:00Z');
  const span = Math.round((end - start) / 86_400_000) + 1;
  const disjoint = months.some((month, index) => index > 0 && month !== months[index - 1] + 1);
  const granularity = months.length === 1 || !disjoint && span <= 31 ? '日'
    : !disjoint && span <= 120 ? '週'
    : span <= 731 || disjoint ? '月' : span <= 2922 ? '季' : '年';
  const bucketStart = day => {
    const date = new Date(day);
    if (granularity === '週') date.setUTCDate(date.getUTCDate() - date.getUTCDay());
    if (granularity === '月') date.setUTCDate(1);
    if (granularity === '季') date.setUTCMonth(Math.floor(date.getUTCMonth() / 3) * 3, 1);
    if (granularity === '年') date.setUTCMonth(0, 1);
    return date;
  };
  const keyOf = date => {
    const [year, month, day] = date.toISOString().slice(0, 10).split('-');
    if (granularity === '年') return year;
    if (granularity === '季') return `${year} Q${Math.ceil(Number(month) / 3)}`;
    if (granularity === '月') return `${year}-${month}`;
    return `${year}-${month}-${day}`;
  };
  const keys = [];
  let dayCount = disjoint ? 0 : Math.max(0, span);
  for (const cursor = bucketStart(start); cursor <= end; ) {
    if (!disjoint || months.includes(cursor.getUTCMonth() + 1)) {
      keys.push(keyOf(cursor));
      if (disjoint) dayCount += new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate();
    }
    if (granularity === '日' || granularity === '週') {
      cursor.setUTCDate(cursor.getUTCDate() + (granularity === '日' ? 1 : 7));
    } else {
      cursor.setUTCMonth(cursor.getUTCMonth() + (granularity === '月' ? 1 : granularity === '季' ? 3 : 12));
    }
  }
  // The selected end date is inclusive. Thirty months end just before this anniversary.
  const anniversary = new Date(start);
  anniversary.setUTCMonth(start.getUTCMonth() + 30, 1);
  const lastDay = new Date(anniversary);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  anniversary.setUTCDate(Math.min(start.getUTCDate(), lastDay.getUTCDate()));
  const useYearAverage = end >= anniversary;
  const averageUnit = useYearAverage ? '年' : granularity;
  const averageCount = useYearAverage ? end.getUTCFullYear() - start.getUTCFullYear() + 1 : keys.length;
  return {granularity, keys, dayCount, bucketKey: day => keyOf(bucketStart(day)), averageUnit, averageCount};
}

function renderTrend(matched, comparable, totals) {
  const trendCurrency = totals.has('TWD') ? 'TWD' : totals.keys().next().value;
  const year = filterYear.value;
  const months = selectedMonths === null ? [] : [...selectedMonths].sort((a, b) => a - b);
  const single = months.length === 1;
  const prefix = single ? monthRange(year, months[0])[0].slice(0, 7) : '';
  const currentMonthSelected = prefix === today.slice(0, 7);
  const groups = new Map();
  const observed = new Set();
  for (const order of matched) {
    const paid = paidAmount(order);
    if (paid === null) continue;
    const currency = order.currency || 'TWD';
    if (!groups.has(currency)) groups.set(currency, {topOrders: [], daily: new Map()});
    const group = groups.get(currency);
    group.topOrders.push({order, paid});
    const day = order.orderedAt?.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day || '') && Number.isFinite(Date.parse(day))) {
      group.daily.set(day, (group.daily.get(day) || 0) + paid);
      observed.add(day);
    }
  }
  const scope = trendScope([...observed].sort(), months, currentMonthSelected);
  renderHighlights(groups, scope);
  const {granularity, keys, bucketKey} = scope;
  const daily = groups.get(trendCurrency)?.daily || new Map();
  const chart = document.querySelector('#spending-trend');
  const note = document.querySelector('#month-comparison');
  note.classList.remove('positive');
  trendPlot.hidden = !daily.size || !keys.length;
  if (trendPlot.hidden) {
    note.textContent = '這段期間沒有已知實付資料';
    return;
  }
  const currencyLabel = `（${trendCurrency}）`;
  const values = new Map();
  for (const [day, value] of daily) {
    const key = bucketKey(day);
    values.set(key, (values.get(key) || 0) + value);
  }
  if (single) {
    const priorMonth = months[0] === 1 ? 12 : months[0] - 1;
    const priorYear = months[0] === 1 ? String(Number(year) - 1) : year;
    const [priorStart, priorEnd] = monthRange(priorYear, priorMonth);
    const comparisonEnd = currentMonthSelected
      ? `${priorStart.slice(0, 7)}-${String(Math.min(Number(currentDay), Number(priorEnd.slice(-2)))).padStart(2, '0')}`
      : priorEnd;
    let prior = 0;
    for (const order of comparable) {
      const day = order.orderedAt?.slice(0, 10);
      if (day && day >= priorStart && day <= comparisonEnd && (order.currency || 'TWD') === trendCurrency) {
        prior += paidAmount(order) ?? 0;
      }
    }
    note.textContent = `${months[0]} 月每日淨支出${currencyLabel}`;
    if (prior > 0) {
      const current = [...daily].reduce((sum, [day, value]) => !currentMonthSelected || day <= today ? sum + value : sum, 0);
      const change = (current - prior) / prior;
      const percent = new Intl.NumberFormat('zh-TW', {style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero'});
      note.textContent += ` · 較${currentMonthSelected ? '上月同期' : '前一月'} ${percent.format(change)}`;
      note.classList.toggle('positive', change > 0);
    }
  } else {
    const detail = granularity === '週' ? ' · 週日為起始日' : '';
    note.textContent = `淨支出按${granularity}彙總${currencyLabel}${detail}`;
  }
  const series = keys.map(key => values.get(key) || 0);
  const max = Math.max(1, ...series);
  const min = Math.min(0, ...series);
  const y = value => 42 - 38 * (value - min) / (max - min);
  const plot = series.length === 1 ? [...series, ...series] : series;
  const points = plot.map((value, index) =>
    `${index * 240 / (plot.length - 1)},${y(value)}`).join(' ');
  chart.querySelector('polyline').setAttribute('points', points);
  chart.querySelector('polygon').setAttribute('points', `0,44 ${points} 240,44`);
  const labels = keys.map((key, index) =>
    `${key}：${values.has(key) ? amount(series[index], trendCurrency) : '無已知實付'}`);
  document.querySelector('#trend-description').textContent = labels.join('；');
  const svg = 'http://www.w3.org/2000/svg';
  const slot = 240 / series.length;
  const width = Math.min(32, slot * .78);
  const peak = Math.max(...values.values());
  const baseline = y(0);
  const bars = series.flatMap((value, index) => {
    if (!values.has(keys[index])) return [];
    const rect = document.createElementNS(svg, 'rect');
    rect.setAttribute('x', (index + .5) * slot - width / 2);
    rect.setAttribute('y', Math.min(y(value), baseline) - (value === 0 ? .6 : 0));
    rect.setAttribute('width', width);
    rect.setAttribute('height', Math.max(.6, Math.abs(y(value) - baseline)));
    rect.setAttribute('rx', Math.min(.6, width / 4));
    if (value === peak) rect.classList.add('trend-peak');
    const title = document.createElementNS(svg, 'title');
    title.textContent = labels[index];
    rect.append(title);
    return [rect];
  });
  chart.querySelector('.trend-bars').replaceChildren(...bars);
  const barDates = document.querySelector('#trend-bar-dates');
  barDates.replaceChildren();
  if (keys.length <= 12) {
    barDates.style.gridTemplateColumns = `repeat(${keys.length}, minmax(0, 1fr))`;
    const sameYear = granularity === '月' && keys[0].slice(0, 4) === keys.at(-1).slice(0, 4);
    for (const key of keys) {
      const span = document.createElement('span');
      span.textContent = sameYear ? `${Number(key.slice(5))}月` : key;
      barDates.append(span);
    }
  }
  for (const [id, labels] of [
    ['trend-values', [max, min].map(value => amount(value, trendCurrency))],
    ['trend-dates', [...new Set([keys[0], keys[Math.floor((keys.length - 1) / 2)], keys.at(-1)])]]
  ]) {
    document.getElementById(id).replaceChildren(...labels.map(label => {
      const span = document.createElement('span');
      span.textContent = label;
      return span;
    }));
  }
}

function renderQueueCount(queue, archivedIds, values) {
  const known = new Set(archivedIds);
  for (const key of Object.keys(values)) {
    if (/^order:\d+$/.test(key)) known.add(key.slice(6));
  }
  const pending = queue.filter(entry => !known.has(entry.id));
  const failed = pending.filter(entry => entry.failed).length;
  queueStatus.textContent = `已存明細 ${archivedIds.length.toLocaleString('zh-TW')} 筆 · 待補明細 ${pending.length.toLocaleString('zh-TW')} 筆` +
    (failed ? `（含 ${failed.toLocaleString('zh-TW')} 筆待重試）` : '');
}

function showOrders(queue) {
  const known = new Set(storedOrders.map(order => order.id));
  const routes = new Map(queue.map(entry => [entry.id, entry.route]));
  const previews = queue.filter(entry => !known.has(entry.id)).map(entry => ({
    ...entry.preview, id: entry.id, route: entry.route, incomplete: true, discoveredAt: entry.discoveredAt,
    captureStage: entry.failed ? 'retry' : 'list'
  }));
  const time = order => order.orderedAt?.replace(' ', 'T') || order.discoveredAt || '';
  orders = [...storedOrders.map(order => ({...order, route: routes.get(order.id)})), ...previews]
    .sort((a, b) => time(b).localeCompare(time(a)));
  const availableStatuses = new Set([...filterStatus.options].map(option => option.value));
  for (const status of new Set(orders.map(orderStatusLabel).filter(Boolean))) {
    if (availableStatuses.has(status)) continue;
    const option = document.createElement('option');
    option.value = option.textContent = status;
    filterStatus.add(option);
  }
  updateYears();
  render();
}

async function readQueueCount() {
  try {
    const [queue, ids, values] = await Promise.all([
      expenseHistory.readQueue(), expenseHistory.readOrderIds(), chrome.storage.local.get(null)
    ]);
    renderQueueCount(queue, ids, values);
    showOrders(queue);
  } catch (error) {
    console.error('Unable to read queued orders', error);
  }
}

async function readRecords() {
  try {
    const [values, history, queue] = await Promise.all([
      chrome.storage.local.get(null), expenseHistory.readHistory({includeCsvRows: false}), expenseHistory.readQueue()
    ]);
    archivedCount = history.size;
    renderQueueCount(queue, [...history.keys()], values);
    downloadAll.disabled = downloading || !archivedCount;
    for (const order of history.values()) order.captureStage = 'detail';
    for (const [key, record] of Object.entries(values)) {
      if (!/^order:\d+$/.test(key)) continue;
      const id = key.slice(6);
      const previous = history.get(id);
      history.set(id, previous ? {...previous, exported: true}
        : {...(record === true ? {id} : record), exported: true, incomplete: true, captureStage: 'index'});
    }
    storedOrders = [...history.values()];
    showOrders(queue);
  } catch {
    summary.textContent = '無法讀取採集紀錄。';
  }
}

downloadAll.addEventListener('click', async () => {
  if (downloading) return;
  downloading = true;
  downloadAll.disabled = true;
  downloadStatus.hidden = false;
  downloadStatus.textContent = '正在整理全部訂單…';
  let url;
  try {
    const history = await expenseHistory.readHistory();
    if (!history.size) {
      downloadStatus.textContent = '目前沒有已存入後台的訂單。';
      return;
    }
    const csv = historyPurchaseCsv(history.values());
    url = URL.createObjectURL(new Blob(['\uFEFF', csv], {type: 'text/csv;charset=utf-8'}));
    const filename = `shopee-expenses-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
    const id = await chrome.downloads.download({url, filename});
    if (!await chrome.runtime.sendMessage({type: 'track-csv', id, records: [...history.keys()]})) {
      downloadStatus.textContent = 'CSV 已送出下載，但無法更新匯出狀態。';
      return;
    }
    downloadStatus.textContent = `已送出 ${history.size.toLocaleString('zh-TW')} 筆訂單的 CSV 下載。`;
  } catch {
    downloadStatus.textContent = '下載失敗，請再試一次。';
  } finally {
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60000);
    downloading = false;
    downloadAll.disabled = !archivedCount;
  }
});

async function renderStorage() {
  try {
    const area = chrome.storage.local;
    const bytes = await area.getBytesInUse(null);
    const max = area.QUOTA_BYTES;
    const format = value => value > 0 && value < 10485 ? '小於 0.01 MB'
      : `${(value / (1024 * 1024)).toLocaleString('zh-TW', {maximumFractionDigits: 2})} MB`;
    document.querySelector('#storage-size').textContent = max ? `${format(bytes)} / ${format(max)}` : format(bytes);
    if (max) {
      const meter = document.querySelector('#storage-meter');
      meter.max = max;
      meter.value = bytes;
      meter.hidden = false;
    }
    const estimate = await navigator.storage?.estimate?.();
    const indexed = estimate?.usageDetails?.indexedDB;
    if (typeof indexed === 'number') {
      const detail = document.querySelector('#history-storage');
      detail.textContent = `IndexedDB 約 ${format(indexed)}`;
      detail.hidden = false;
    }
  } catch (error) {
    console.error('Unable to read local storage usage', error);
  }
}

query.addEventListener('input', () => { page = 0; render(); });
filterStatus.addEventListener('change', () => { page = 0; render(); });
filterCaptureStage.addEventListener('change', () => { page = 0; render(); });
filterYear.addEventListener('change', () => {
  if (selectedMonths === null) selectedMonths = new Set();
  applySelectedMonths();
});
for (const filter of [dateFrom, dateTo]) filter.addEventListener('input', () => {
  initialMonth = false;
  const match = dateFrom.value.match(/^(\d{4})-(\d{2})-01$/);
  const wholeYear = match && dateFrom.value === `${match[1]}-01-01` && dateTo.value === `${match[1]}-12-31`;
  if (match && (wholeYear || dateTo.value === monthRange(match[1], Number(match[2]))[1])) {
    if (![...filterYear.options].some(option => option.value === match[1])) {
      const option = document.createElement('option');
      option.value = option.textContent = match[1];
      filterYear.append(option);
    }
    filterYear.value = match[1];
    selectedMonths = new Set(wholeYear ? [] : [Number(match[2])]);
  } else {
    selectedMonths = null;
  }
  showMonthSelection();
  page = 0;
  render();
});
previous.addEventListener('click', () => { page--; render(); });
next.addEventListener('click', () => { page++; render(); });
let historyRefresh;
let readingHistory = false;
let refreshKind;
function scheduleHistoryRefresh(kind = 'history') {
  if (!refreshKind || kind === 'history') refreshKind = kind;
  if (readingHistory || historyRefresh !== undefined) return;
  historyRefresh = setTimeout(async () => {
    historyRefresh = undefined;
    readingHistory = true;
    const next = refreshKind;
    refreshKind = undefined;
    try {
      if (next === 'queue') await readQueueCount();
      else await readRecords();
    } finally {
      readingHistory = false;
      if (refreshKind) scheduleHistoryRefresh(refreshKind);
    }
  }, 250);
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') renderStorage();
  if (area === 'local' && Object.keys(changes).some(key => key.startsWith('order:'))) scheduleHistoryRefresh();
  if (area === 'session') {
    for (const [key, change] of Object.entries(changes)) {
      if (!key.startsWith('capture:') || !change.newValue) continue;
      const before = change.oldValue?.automation;
      const after = change.newValue.automation;
      if (after?.phase === 'scan') {
        if (['added', 'backfilled'].some(field => (after[field] || 0) !== (before?.[field] || 0))) {
          scheduleHistoryRefresh('queue');
        }
      } else if (['processed', 'missed', 'state'].some(field => after?.[field] !== before?.[field])) {
        scheduleHistoryRefresh();
      }
    }
  }
});
renderStorage();
chrome.runtime.sendMessage({type: 'recover-history'}).catch(console.error).finally(scheduleHistoryRefresh);
