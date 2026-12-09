(() => {
  const statuses = {
    label_order_completed: '訂單已完成',
    label_completed: '訂單已完成',
    label_rated: '訂單已完成',
    label_order_cancelled: '訂單不成立',
    label_cancelled: '訂單不成立',
    label_on_the_way: '待收貨',
    label_to_receive: '待收貨',
    label_order_delivered: '已送達',
    label_to_ship: '待出貨',
    label_to_pay: '待付款',
    label_unpaid: '待付款',
    label_refund: '退貨／退款',
    label_return_refund: '退貨／退款'
  };
  const charges = {
    label_odp_merchandise_subtotal: '商品小計',
    label_odp_shipping: '運費',
    label_odp_shipping_discount_subtotal: '運費折扣小計',
    label_odp_shop_voucher_applied: '賣場優惠券折抵',
    label_odp_shopee_voucher_applied: '蝦皮優惠券折抵',
    label_odp_redeemed_number_coins: '蝦幣折抵',
    label_odp_bundel_deal_savings: '組合優惠折抵',
    label_odp_credit_card_promo: '信用卡優惠',
    label_odp_import_tax: '進口稅'
  };
  const status = code => statuses[code] || (/[\u3400-\u9fff]/.test(code || '') ? code : '');
  const charge = code => charges[code] || (/[\u3400-\u9fff]/.test(code || '') ? code : '其他明細');
  globalThis.buyerLabels = {status, charge};
})();
