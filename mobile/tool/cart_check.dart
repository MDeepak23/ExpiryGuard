// Only run against a disposable local demo. This creates two lots and one receipt.
import 'dart:io';
import 'package:expiry_guard/service.dart';
import 'package:expiry_guard/inventory.dart';
import 'package:expiry_guard/label.dart';

void require(bool ok, String message) {
  if (!ok) throw StateError(message);
}

Future<void> main(List<String> args) async {
  final origin = args.isEmpty ? 'http://127.0.0.1:3030' : args.single;
  final uri = Uri.parse(origin);
  require(
    uri.host == '127.0.0.1' && uri.scheme == 'http',
    'Only a local demo can be tested.',
  );
  final api = StoreApi(origin);
  try {
    require(
      (await api.call('health'))['demo'] == true,
      'Use an isolated demo.',
    );
    await api.login('staff', 'Demo-Staff-11');
    final sku = 'K${DateTime.now().microsecondsSinceEpoch}';
    final day = DateTime.parse((await api.call('store'))['today']);
    String expiry(int n) =>
        day.add(Duration(days: n)).toIso8601String().substring(0, 10);
    for (final lot in ['FIRST', 'KIT01']) {
      await api.call('actions/receive', {
        'requestId': requestId(),
        'sku': sku,
        'name': 'KitKat demo',
        'price': 20,
        'cost': 15,
        'unit': 'pc',
        'lot': lot,
        'quantity': lot == 'FIRST' ? 20 : 19000,
        'expiry': expiry(lot == 'FIRST' ? 4 : 132),
        'verified': true,
      });
    }
    final initial = await api.call('store');
    final p = product(initial, sku)!;
    final label = LabelReading.parse('BATCH KIT01\nEXP ${expiry(132)}');
    final selected = matchLot(initial, sku, label.lot, expiry: label.expiry)!;
    final first = matchLot(initial, sku, 'FIRST')!;
    final basket = Basket();
    basket.add(initial, p, selected, '3');
    basket.entries.remove(selected['id']);
    require(basket.entries.isEmpty, 'Cart was not cleared.');
    basket.add(initial, p, selected, '1');
    basket.add(initial, p, first, '2');
    final items = basket.entries.values.map((v) => v.request).toList();
    final quote = await api.call('cart/quote', {'items': items});
    require(quote['total'] == 6000, 'Unexpected price.');
    final before = await api.call('store');
    require(before['rev'] == initial['rev'], 'Review changed stock.');
    final submit = {
      'items': items,
      'requestId': requestId(),
      'confirmation': quote['confirmation'],
    };
    await api.call('actions/cart', submit);
    require(
      (await api.call('actions/cart', submit))['replayed'] == true,
      'Duplicate sale.',
    );
    final result = await api.call('store');
    require(
      matchLot(result, sku, 'FIRST')!['qty'] == 18 &&
          matchLot(result, sku, 'KIT01')!['qty'] == 18999,
      'Wrong stock.',
    );
    final eventRows = rows(
      result,
      'events',
    ).where((e) => e['receiptId'] == submit['requestId']);
    require(
      eventRows.length == 2 &&
          eventRows.fold<int>(0, (n, e) => n + (e['total'] as int)) == 6000,
      'Unexpected receipt.',
    );
    final plan = rows(
      await api.call('plan'),
      'results',
    ).firstWhere((r) => r['sku'] == sku);
    require(
      plan['forecast']['observed'] == 0,
      'Today must not count as a complete day.',
    );
    await api.logout();
    stdout.writeln(
      'PASS Mobile Dart cart, real HTTP. Remove and quote preserved stock. One receipt for ₹60, KIT01 at 18,999, FIRST at 18. Repeating the confirmation kept these balances.',
    );
  } finally {
    api.client.close();
  }
}
