import 'package:expiry_guard/service.dart';
import 'package:expiry_guard/label.dart';
import 'dart:io';

Future<void> main(List<String> args) async {
  final api = StoreApi(args.isEmpty ? 'http://127.0.0.1:3030' : args.first);
  try {
    final mode = await api.call('health');
    if (mode['demo'] != true) {
      throw StateError('This test requires DEMO=1.');
    }
    await api.login('staff', 'Demo-Staff-11');
    final day = DateTime.parse((await api.call('store'))['today']);
    final date = day
        .add(const Duration(days: 6))
        .toIso8601String()
        .substring(0, 10);
    final label = LabelReading.parse('BATCH A302 EXP $date');
    final sku = 'T-${DateTime.now().microsecondsSinceEpoch}';
    await api.call('actions/receive', {
      'requestId': requestId(),
      'sku': sku,
      'lot': label.lot,
      'name': 'Test flour',
      'unit': 'kg',
      'quantity': 1.25,
      'price': 40,
      'cost': 30,
      'expiry': label.expiry,
      'verified': true,
    });
    final query = {'sku': sku, 'quantity': '0.500'};
    final quote = await api.call('quote', query);
    final payload = {
      ...query,
      'confirmation': quote['confirmation'],
      'requestId': requestId(),
    };
    await api.call('actions/sale', payload);
    final replay = await api.call('actions/sale', payload);
    final state = await api.call('store');
    final b = (state['batches'] as List).firstWhere((lot) => lot['sku'] == sku);
    if (b['qty'] != 750 ||
        replay['replayed'] != true ||
        quote['total'] != 2000) {
      throw StateError('Stock or price did not reconcile.');
    }
    stdout.writeln(
      'PASS Dart client: 1.25 kg received, 0.50 kg sold, retry deduplicated, 750 g left.',
    );
    await api.logout();
  } finally {
    api.client.close();
  }
}
