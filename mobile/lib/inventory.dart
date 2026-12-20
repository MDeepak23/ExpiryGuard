import 'dart:math';
import 'service.dart';

List<Json> rows(Json state, String key) =>
    ((state[key] ?? []) as List).cast<Json>();
String cleanCode(String s) => s.trim().toUpperCase();
Json? product(Json state, String sku) => rows(
  state,
  'products',
).where((p) => p['sku'] == cleanCode(sku)).firstOrNull;

int daysLeft(String today, String expiry) => DateTime.parse(
  '${expiry}T00:00:00Z',
).difference(DateTime.parse('${today}T00:00:00Z')).inDays;
List<Json> activeLots(Json state, String sku) {
  final lots = rows(state, 'batches')
      .where(
        (b) =>
            b['sku'] == cleanCode(sku) &&
            b['qty'] > 0 &&
            b['expiry'].compareTo(state['today']) > 0,
      )
      .toList();
  lots.sort((a, b) {
    final k = (a['expiry'] as String).compareTo(b['expiry']);
    return k != 0 ? k : (a['lot'] as String).compareTo(b['lot']);
  });
  return lots;
}

Json? matchLot(
  Json state,
  String barcode,
  String? printedLot, {
  String? expiry,
}) {
  final code = cleanCode(barcode);
  if (code.isEmpty) {
    throw const StoreError(
      'No barcode read. Scan just one barcode or enter the SKU.',
    );
  }
  if (product(state, code) == null) {
    throw const StoreError('This product is not registered in your store.');
  }
  final lot = cleanCode(printedLot ?? '');
  if (lot.isEmpty) {
    return null; // Never infer a physical batch from a retail barcode.
  }
  final found = rows(
    state,
    'batches',
  ).where((b) => b['sku'] == code && b['lot'] == lot).firstOrNull;
  if (found == null) {
    throw StoreError(
      'Batch $lot is not registered for this product in your store.',
    );
  }
  if (found['expiry'].compareTo(state['today']) <= 0) {
    throw StoreError('Batch $lot has expired. Sale blocked.');
  }
  if (found['qty'] <= 0) throw StoreError('Batch $lot is sold out.');
  if (expiry != null && expiry != found['expiry']) {
    throw StoreError('Expiry mismatch for $lot. Check the package and rescan.');
  }
  return found;
}

int baseUnits(String raw, Json p, {bool allowZero = false}) {
  final measured = fractional(p['unit']);
  final re = measured
      ? RegExp(r'^\d{1,6}(?:\.\d{1,3})?$')
      : RegExp(r'^\d{1,6}$');
  final v = raw.trim();
  if (!re.hasMatch(v)) {
    throw StoreError(
      measured
          ? "Enter ${p['unit']} with up to three decimal places."
          : "Enter a whole number of ${p['unit']}.",
    );
  }
  final n = double.parse(v);
  if (n > 100000 || (!allowZero && n <= 0)) {
    throw const StoreError('Enter a positive quantity up to 100,000.');
  }
  return (n * scaleOf(p)).round();
}

String rawUnits(int n, Json p) =>
    fractional(p['unit']) ? (n / 1000).toStringAsFixed(3) : n.toString();

class CartLine {
  CartLine(this.p, this.b, this.units);
  final Json p, b;
  final int units;
  Json get request => {
    'sku': p['sku'],
    'batchId': b['id'],
    'lot': b['lot'],
    'expiry': b['expiry'],
    'quantity': rawUnits(units, p),
  };
  int get value => (units * (b['rate'] as int) / scaleOf(p)).round();
}

class Basket {
  final Map<String, CartLine> entries = {};
  int get total => entries.values.fold(0, (n, v) => n + v.value);
  void add(Json state, Json p, Json b, String value) {
    final lot = matchLot(state, p['sku'], b['lot'], expiry: b['expiry']);
    if (lot == null || lot['id'] != b['id']) {
      throw const StoreError('The batch changed. Scan again.');
    }
    final n = baseUnits(value, p) + (entries[b['id']]?.units ?? 0);
    if (n > lot['qty']) {
      throw StoreError(
        'Only ${qty(lot['qty'], p)} available in this batch. Check the cart.',
      );
    }
    if (!entries.containsKey(b['id']) &&
        entries.length >= (state['supportsCart'] == true ? 50 : 1)) {
      throw StoreError(
        state['supportsCart'] == true
            ? 'The cart holds up to 50 batches.'
            : 'This server supports one batch per sale. Update the Render API for a multi-item cart.',
      );
    }
    entries[b['id']] = CartLine(p, lot, n);
  }
}

// Copy the API's FEFO calculations for the interactive, unsaved what-if.
List<({int target, int? left})> simulateLots(
  List<Json> lots,
  String today,
  num? rate, {
  int soldToday = 0,
}) {
  int sold = 0, total = 0, target = 0;
  return lots.map((b) {
    final days = daysLeft(today, b['expiry']);
    final units = b['qty'] as int;
    total += units;
    target = max(target, (total / days).ceil());
    final used = rate == null
        ? 0
        : min(
            units,
            max(
              0,
              (rate * (days - 1) + max(0, rate - soldToday)).round() - sold,
            ),
          );
    sold += used;
    return (target: target, left: rate == null ? null : units - used);
  }).toList();
}

// During a rolling server upgrade, the previous API provides recentRate
// without per-lot early estimates. Use the same FEFO calculation locally.
Json? earlyFromHistory(Json state, Json p, Json f) {
  final sold = rows(state, 'events')
      .where(
        (e) =>
            e['sku'] == p['sku'] &&
            e['kind'] == 'sale' &&
            e['day'] == state['today'],
      )
      .fold<int>(0, (n, e) => n + (e['qty'] as int));
  final recent = f['recentRate'] as num?;
  final useToday = sold > 0 && (recent == null || recent == 0);
  final rate = useToday ? sold : recent;
  if (rate == null) return null;
  int cumulative(int days) =>
      days == 0 ? 0 : (rate * (days - 1) + max(0, rate - sold)).round();
  return {
    'rate': rate,
    'source': useToday ? 'today' : 'recent',
    'days': [for (var i = 0; i < 14; i++) cumulative(i + 1) - cumulative(i)],
    'count': min(7, (f['observed'] ?? 0) as int),
    'soldToday': sold,
  };
}
