"""Merge Shopee captures locally and print a JSON expense report."""

import argparse
import csv
import json
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


TAIPEI = timezone(timedelta(hours=8))
AMOUNT_SCALE = 100_000
LIST_PATH = "/api/v4/order/get_all_order_and_checkout_list"
DETAIL_PATH = "/api/v4/order/get_order_detail"


def collect(paths):
    listings, details = {}, {}
    pages = set()
    for path in paths:
        capture = json.loads(path.read_text(encoding="utf-8-sig"))
        for response in capture["responses"]:
            url = urlsplit(response["url"])
            if url.path not in (LIST_PATH, DETAIL_PATH):
                continue
            body = json.loads(response["rawBody"])
            if body.get("error"):
                continue
            query = parse_qs(url.query)
            timestamp = response.get("capturedAt") or capture["exportedAt"]
            if url.path == LIST_PATH:
                page = body.get("new_data") or {}
                pages.add((query.get("offset", ["0"])[0], page.get("next_offset")))
                for entry in page.get("order_or_checkout_data", []):
                    order = entry.get("order_list_detail") or {}
                    order_id = (order.get("info_card") or {}).get("order_id")
                    if order_id:
                        keep_latest(listings, str(order_id), timestamp, order)
            else:
                order_id = query.get("order_id", [None])[0]
                if order_id and body.get("data"):
                    keep_latest(details, order_id, timestamp, body["data"])
    return listings, details, pages


def keep_latest(records, order_id, timestamp, order):
    if order_id not in records or timestamp >= records[order_id][0]:
        records[order_id] = timestamp, order


def money(value):
    return format(Decimal(value) / AMOUNT_SCALE, "f") if type(value) is int else None


def item_record(item):
    return {
        **{key: str(item[key]) if item.get(key) is not None else None
           for key in ("item_id", "model_id", "shop_id")},
        "name": item.get("name"),
        "model_name": item.get("model_name"),
        "quantity": item.get("amount"),
        "unit_price": money(item.get("item_price")),
        "price_before_discount": money(item.get("price_before_discount")),
    }


def card_record(card):
    shop = card.get("shop_info") or {}
    items = []
    for group in (card.get("product_info") or {}).get("item_groups", []):
        for item in group.get("items", []):
            record = item_record(item)
            bundle = (item.get("ext_info") or {}).get("bundle_order") or {}
            if bundle.get("bundle_deal_items"):
                record["bundle_items"] = [
                    item_record(component) for component in bundle["bundle_deal_items"]
                ]
            items.append(record)
    payment_rows = []
    payment = card.get("payment_info") or {}
    for row in payment.get("info_rows", []):
        label = (row.get("info_label") or {}).get("text")
        info = row.get("info_value") or {}
        value = info.get("value")
        if label == "label_odp_redeemed_number_coins":
            match = re.match(r"^\s*([-+−]?)\s*([0-9]+)(?![0-9.,])", str(value))
            coins = int(match[2]) if match else None
            if coins is not None and match[1] in ("-", "−"):
                coins = -coins
            payment_rows.append({"label": label, "coins": coins, "text": value})
        elif info.get("type") == 5 and (
            type(value) is int or (isinstance(value, str) and value.removeprefix("-").isdecimal())
        ):
            payment_rows.append({"label": label, "amount": money(int(value))})
        else:
            payment_rows.append({"label": label, "text": value})
    return {
        "parcel_no": card.get("parcel_no"),
        "shop_id": str(shop["shop_id"]) if shop.get("shop_id") is not None else None,
        "shop_name": shop.get("shop_name"),
        "forder_id": str(card["forder_id"]) if card.get("forder_id") is not None else None,
        "items": items,
        "currency": payment.get("currency"),
        "parcel_total": money(payment.get("total_price")),
        "payment_rows": payment_rows,
    }


def local_time(value):
    if type(value) is int and value > 0:
        return datetime.fromtimestamp(value, TAIPEI).isoformat()
    return None


def report(listings, details, pages):
    orders = []
    totals = defaultdict(lambda: defaultdict(int))
    for order_id in sorted(listings.keys() | details.keys()):
        listing = listings.get(order_id, ("", {}))[1]
        detail = details.get(order_id, ("", {}))[1]
        card = {**(listing.get("info_card") or {}), **(detail.get("info_card") or {})}
        processing = detail.get("pc_processing_info") or {}
        status = (detail.get("status") or listing.get("status") or {})
        label = (status.get("status_label") or {}).get("text")
        paid = card.get("amount_paid")
        pay_time = processing.get("pay_time")
        paid_at = datetime.fromtimestamp(pay_time, TAIPEI) if type(pay_time) is int and pay_time > 0 else None
        currency = card.get("currency")
        payment_method = detail.get("payment_method") or {}
        parcels = card.get("parcel_cards") or []
        if currency and paid_at and type(paid) is int and paid > 0:
            totals[currency][paid_at.strftime("%Y-%m")] += paid
        orders.append({
            "order_id": order_id,
            "order_sn": processing.get("order_sn"),
            "has_detail": bool(detail),
            "parcel_count": len(parcels) if parcels else None,
            "status": label,
            "currency": currency,
            "subtotal": money(card.get("subtotal")),
            "final_total": money(card.get("final_total")),
            "amount_paid": money(paid),
            "paid_at": paid_at.isoformat() if paid_at else None,
            "created_at": local_time(processing.get("create_time")),
            "shipping_confirmed_at": local_time(processing.get("shipping_confirm_time")),
            "delivered_at": local_time(processing.get("delivery_time")),
            "payment_channel": (payment_method.get("payment_channel_name") or {}).get("text"),
            "invoice_number": (detail.get("ereceipt") or {}).get("egui_number"),
            "cards": [card_record(entry) for entry in
                      (parcels or card.get("order_list_cards") or [])],
        })
    return {
        "order_count": len(orders),
        "orders_with_detail": len(details),
        "observed_pagination": [
            {"offset": offset, "next_offset": next_offset}
            for offset, next_offset in sorted(pages, key=lambda page: (int(page[0]), str(page[1])))
        ],
        "monthly_recorded_payments": {
            currency: {month: money(amount) for month, amount in sorted(months.items())}
            for currency, months in sorted(totals.items())
        },
        "orders": orders,
    }


def export_csv(result, path):
    fields = (
        "order_id", "order_sn", "status", "created_at", "paid_at",
        "currency", "subtotal", "final_total", "amount_paid",
        "payment_channel", "invoice_number", "has_detail", "parcel_count",
    )
    with path.open("x", encoding="utf-8-sig", newline="") as output:
        writer = csv.writer(output)
        writer.writerow((*fields, "shops", "items"))
        for order in result["orders"]:
            shops = dict.fromkeys(card["shop_name"] for card in order["cards"] if card["shop_name"])
            items = []
            for card in order["cards"]:
                for item in card["items"]:
                    for product in item.get("bundle_items", [item]):
                        name = " / ".join(filter(None, (product["name"], product["model_name"])))
                        items.append(f'{name} × {product["quantity"]}' if product["quantity"] is not None else name)
            values = [order[field] for field in fields]
            values.extend((" | ".join(shops), " | ".join(items)))
            # Prevent spreadsheet formulas in marketplace-provided text.
            writer.writerow([
                "'" + value if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@"))
                and field not in ("subtotal", "final_total", "amount_paid") else value
                for field, value in zip((*fields, "shops", "items"), values)
            ])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*", type=Path)
    parser.add_argument("--csv", type=Path, help="Write one row per order to a new CSV file.")
    args = parser.parse_args()
    paths = args.files or sorted(Path.cwd().glob("shopee-purchase-*.json"))
    if not paths:
        parser.error("No Shopee capture files found.")
    try:
        result = report(*collect(paths))
        if args.csv:
            export_csv(result, args.csv)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(1, f"Failed to process captures: {exc}\n")
    if not args.csv:
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
