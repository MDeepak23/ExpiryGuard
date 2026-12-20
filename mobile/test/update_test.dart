import 'dart:convert';
import 'package:expiry_guard/inventory.dart';
import 'package:expiry_guard/device.dart';
import 'package:expiry_guard/label.dart';
import 'package:expiry_guard/scan.dart';
import 'package:expiry_guard/service.dart';
import 'package:expiry_guard/store_app.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

Json state() => {
  'rev': 1,
  'today': '2026-12-19',
  'demo': false,
  'alerts': [],
  'orders': [],
  'supportsCart': true,
  'products': [
    {'name': 'KitKat', 'sku': '8901', 'unit': 'pc'},
    {'name': 'Milkybar', 'sku': '8902', 'unit': 'pc'},
  ],
  'batches': [
    {
      'sku': '8901',
      'id': '001',
      'lot': 'A101',
      'expiry': '2027-04-30',
      'qty': 19000,
      'rate': 2000,
    },
    {
      'sku': '8901',
      'id': '002',
      'lot': 'OTHER',
      'expiry': '2026-12-22',
      'qty': 20,
      'rate': 2050,
    },
    {
      'sku': '8901',
      'id': '003',
      'lot': 'GONE',
      'expiry': '2026-12-21',
      'qty': 0,
      'rate': 1500,
    },
    {
      'sku': '8901',
      'id': '004',
      'lot': 'PAST',
      'expiry': '2026-12-19',
      'qty': 10,
      'rate': 1500,
    },
    {
      'sku': '8902',
      'id': '005',
      'lot': 'A101',
      'expiry': '2026-12-25',
      'qty': 19000,
      'rate': 1000,
    },
  ],
};
void main() {
  testWidgets('Store sign-in exposes only credentials, never an address', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      Device.channel,
      (c) async => null,
    );
    addTearDown(
      () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        Device.channel,
        null,
      ),
    );
    await tester.pumpWidget(const ExpiryApp());
    await tester.pumpAndSettle();
    expect(find.byType(TextField), findsNWidgets(2));
    expect(find.text('Username'), findsOneWidget);
    expect(find.text('Password'), findsOneWidget);
    expect(find.textContaining('Server URL'), findsNothing);
    expect(find.textContaining('https://'), findsNothing);
    expect(find.text('Sign in'), findsOneWidget);
    final requests = <String>[];
    final api = StoreApi(
      storeOrigin,
      client: MockClient((req) async {
        requests.add(req.url.toString());
        if (req.url.path.endsWith('/login')) {
          return http.Response('{"token":"test-sign-in"}', 200);
        }
        expect(req.headers['Authorization'], 'Bearer test-sign-in');
        return http.Response('{}', 200);
      }),
    );
    await api.login('staff', 'test');
    await api.call('store');
    expect(requests, ['$storeOrigin/api/login', '$storeOrigin/api/store']);
    expect(api.valid, true);
    api.client.close();
  });
  test('A session for another address cannot override this build', () async {
    final calls = <String>[];
    final binding = TestWidgetsFlutterBinding.ensureInitialized();
    binding.defaultBinaryMessenger.setMockMethodCallHandler(Device.channel, (
      c,
    ) async {
      calls.add(c.method);
      if (c.method == 'load') {
        return jsonEncode({
          'base': 'https://different.example',
          'token': 'other-token',
        });
      }
      return null;
    });
    addTearDown(
      () => binding.defaultBinaryMessenger.setMockMethodCallHandler(
        Device.channel,
        null,
      ),
    );
    expect(await Device.load(), isNull);
    expect(calls, ['load', 'clear']);
  });
  testWidgets(
    'Milk, 1 day at 4 kg per day shows 14 kg left with a legacy or current API',
    (tester) async {
      final s = state();
      s['products'] = [
        {'name': 'Milk', 'sku': 'MILK001', 'unit': 'kg'},
      ];
      s['batches'] = [
        {
          'sku': 'MILK001',
          'lot': 'B002',
          'id': 'm1',
          'expiry': '2026-12-20',
          'qty': 18000,
          'rate': 6000,
        },
      ];
      for (final legacy in [true, false]) {
        final api = StoreApi(
          'https://example.com',
          client: MockClient((req) async {
            if (req.url.path.endsWith('/store')) {
              return http.Response(jsonEncode(s), 200);
            }
            return http.Response(
              jsonEncode({
                'rev': s['rev'],
                'today': s['today'],
                'results': [
                  {
                    'sku': 'MILK001',
                    'forecast': {
                      'observed': 1,
                      'values': [],
                      'recentRate': 4000,
                      'stockouts14': 0,
                    },
                    if (!legacy)
                      'starter': {
                        'source': 'recent',
                        'count': 1,
                        'rate': 4000,
                        'days': List.filled(14, 4000),
                      },
                    'batches': [
                      {
                        'id': 'm1',
                        'risk': null,
                        if (!legacy) 'earlyLeft': 14000,
                      },
                    ],
                  },
                ],
              }),
              200,
            );
          }),
        );
        await tester.pumpWidget(
          MaterialApp(home: Home(api, s, key: ValueKey(legacy))),
        );
        await tester.tap(find.text('Forecasts'));
        await tester.pumpAndSettle();
        expect(find.text('Early estimate'), findsOneWidget);
        expect(find.text('14 kg left'), findsWidgets);
        expect(find.textContaining('4 kg projected sales'), findsWidgets);
        expect(find.text('7 days · 28 kg'), findsOneWidget);
        expect(find.text('14 days · 56 kg'), findsOneWidget);
        api.client.close();
      }
    },
  );
  test(
    'One observed day with no sales keeps all 75 pieces in the estimate',
    () {
      final s = state(), p = s['products'][0] as Json;
      final e = earlyFromHistory(s, p, {'observed': 1, 'recentRate': 0});
      expect(e!['days'], List.filled(14, 0));
      final lots = [
        {'qty': 25, 'expiry': '2026-12-22'},
        {'qty': 50, 'expiry': '2026-12-30'},
      ];
      expect(simulateLots(lots, s['today'], e['rate']).map((r) => r.left), [
        25,
        50,
      ]);
    },
  );

  test('Each unit has a matching input, cart quantity and per-unit price', () {
    expect(unitNames.length, 8);
    for (final unit in unitNames.keys) {
      final measured = unit == 'kg' || unit == 'L';
      final p = {'unit': unit, 'sku': 'MILK'};
      final b = {
        'rate': 6000,
        'id': 'milk-1',
        'lot': 'A1',
        'expiry': '2027-01-15',
      };
      final line = CartLine(p, b, baseUnits(measured ? '0.25' : '2', p));
      expect(line.value, measured ? 1500 : 12000);
      expect(line.request['quantity'], measured ? '0.250' : '2');
      expect(qty(line.units, p), measured ? '0.25 $unit' : '2 $unit');
      expect(
        () => baseUnits(measured ? '0.0001' : '1.5', p),
        throwsA(isA<StoreError>()),
      );
    }
  });
  testWidgets(
    'A manager can replace a planning scenario with real past litres',
    (tester) async {
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final s = state();
      s['supportsPrior'] = true;
      s['role'] = 'manager';
      s['products'] = [
        {'unit': 'L', 'name': 'Milk', 'sku': '8901', 'since': s['today']},
      ];
      s['batches'] = [
        {...s['batches'][0] as Json, 'qty': 1250, 'expiry': '2026-12-22'},
      ];
      bool saved = false;
      final api = StoreApi(
        'https://example.com',
        client: MockClient((req) async {
          if (req.url.path.endsWith('/store')) {
            return http.Response(jsonEncode(s), 200);
          }
          if (req.url.path.endsWith('/prior')) {
            expect(req.method, 'POST');
            final body = jsonDecode(req.body);
            expect(body['values'], List.filled(14, '0.250'));
            expect(body['sku'], '8901');
            saved = true;
            s['rev'] = 2;
            s['products'][0]['prior'] = {
              'id': '12',
              'values': List.filled(14, 250),
            };
            return http.Response('{}', 200);
          }
          expect(req.url.path, '/api/plan');
          return http.Response(
            jsonEncode({
              'rev': s['rev'],
              'today': s['today'],
              'results': [
                {
                  'sku': '8901',
                  'forecast': {
                    'observed': saved ? 14 : 0,
                    'values': saved ? List.filled(14, 250) : [],
                    'model': 'Moving average',
                    'stockouts14': 0,
                  },
                  'batches': [
                    {'id': '001', 'risk': saved ? 500 : null},
                  ],
                },
              ],
            }),
            200,
          );
        }),
      );
      await tester.pumpWidget(MaterialApp(home: Home(api, s)));
      await tester.tap(find.text('Forecasts'));
      await tester.pumpAndSettle();
      expect(find.text('Planning scenario'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.text('Add past sales'),
        290,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Add past sales'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byType(TextFormField),
        List.filled(14, '0.25').join(' '),
      );
      await tester.tap(find.text('Save past sales'));
      await tester.pumpAndSettle();
      expect(saved, isTrue);
      await tester.drag(find.byType(ListView), const Offset(0, 1200));
      await tester.pumpAndSettle();
      expect(find.text('Moving average'), findsOneWidget);
      expect(find.text('0.5 L left'), findsWidgets);
      expect(s['batches'][0]['qty'], 1250);
      api.client.close();
    },
  );
  test(
    'Lookup keys use both SKU and lot, even when two products share the printed lot',
    () {
      final s = state();
      expect(matchLot(s, '8901', ' a101 ')!['id'], '001');
      expect(matchLot(s, '8902', 'A101')!['id'], '005');
      expect(matchLot(s, '8901', null), isNull);
      for (final code in ['GONE', 'PAST', 'XYZ']) {
        expect(() => matchLot(s, '8901', code), throwsA(isA<StoreError>()));
      }
      expect(
        () => matchLot(s, '8901', 'A101', expiry: '2027-04-29'),
        throwsA(isA<StoreError>()),
      );
      expect(() => matchLot(s, '9999', 'A101'), throwsA(isA<StoreError>()));
      expect(activeLots(s, '8901').length, 2);
      expect(LabelReading.parse('BATCH ONE\nLOT TWO').lot, isNull);
    },
  );
  test('Basket reconciles repeat scans and prevents over-selling', () {
    final b = Basket(),
        s = state(),
        p = product(s, '8901')!,
        lot = matchLot(s, '8901', 'A101')!;
    b.add(s, p, lot, '2');
    b.add(s, p, lot, '1');
    expect(b.total, 6000);
    expect(b.entries.length, 1);
    expect(b.entries.values.first.request['quantity'], '3');
    expect(() => b.add(s, p, lot, '19000'), throwsA(isA<StoreError>()));
    b.entries.remove('001');
    expect(lot['qty'], 19000);
    expect(baseUnits('1.250', {'unit': 'kg'}), 1250);
    expect(qty(10000, {'unit': 'kg'}), '10 kg');
    expect(qty(19000, p), '19,000 pc');
  });
  test(
    'April 30 has 132 selling days. Scenario and target work with zero history',
    () {
      final s = state();
      final lots = [matchLot(s, '8901', 'A101')!];
      final result = simulateLots(lots, s['today'], 100);
      expect(result.single.target, 144);
      expect(result.single.left, 5800);
      expect(simulateLots(lots, s['today'], null).single.left, isNull);
      expect(
        simulateLots(activeLots(s, '8901'), s['today'], 100).last.left,
        5820,
      );
    },
  );
  testWidgets('Scan, remove, cancel and confirm a physical batch', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 925);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final s = state();
    int sold = 0;
    final api = StoreApi(
      'https://example.com',
      client: MockClient((req) async {
        final data = req.body.isEmpty
            ? <String, dynamic>{}
            : jsonDecode(req.body);
        if (req.url.path.endsWith('/store')) {
          return http.Response(jsonEncode(s), 200);
        }
        expect(data['batchId'], '001');
        expect(data['sku'], '8901');
        expect(data['lot'], 'A101');
        if (req.url.path.endsWith('/quote')) {
          return http.Response(
            jsonEncode({
              'total': 2000,
              'sku': '8901',
              'confirmation': 'approved',
              'lines': [
                {
                  'lot': 'A101',
                  'expiry': '2027-04-30',
                  'rate': 2000,
                  'qty': 1,
                  'value': 2000,
                },
              ],
            }),
            200,
          );
        }
        if (req.url.path.endsWith('/sale')) {
          expect(data['confirmation'], 'approved');
          sold++;
          s['batches'][0]['qty'] = 18999;
          return http.Response('{}', 201);
        }
        throw Exception('Unexpected request');
      }),
    );
    ScanResult label = ScanResult('8901', 'BATCH A101\nEXP 2027-04-30');
    await tester.pumpWidget(
      MaterialApp(home: Home(api, s, capture: (_) async => label)),
    );
    Future<void> tap(String text) async {
      final el = find.text(text).last;
      await tester.ensureVisible(el);
      await tester.pumpAndSettle();
      await tester.tap(el);
      await tester.pumpAndSettle();
    }

    await tap('Checkout');
    await tap('Scan to sell');
    expect(find.textContaining('19,020 pc available'), findsOneWidget);
    await tap('Add to cart');
    await tester.tap(find.byTooltip('Remove A101'));
    await tester.pumpAndSettle();
    expect(sold, 0);
    label = ScanResult('8901', 'LOT WRONG');
    await tap('Scan to sell');
    expect(
      find.textContaining('not registered for this product'),
      findsOneWidget,
    );
    expect(find.text('Add to cart'), findsNothing);
    label = ScanResult('8901', 'EXP 2027-04-29');
    await tap('Scan to sell');
    label = ScanResult(null, 'BATCH A101');
    final lotCamera = find.byTooltip('Scan printed lot');
    await tester.ensureVisible(lotCamera);
    await tester.tap(lotCamera);
    await tester.pumpAndSettle();
    expect(find.textContaining('Expiry mismatch'), findsOneWidget);
    expect(find.text('Add to cart'), findsNothing);
    label = ScanResult('8901', 'EXP 2027-04-29');
    await tap('Scan to sell');
    label = ScanResult(null, 'BATCH A101\nEXP 2027-04-30');
    await tester.ensureVisible(lotCamera);
    await tester.tap(lotCamera);
    await tester.pumpAndSettle();
    expect(find.textContaining('two scans show different'), findsOneWidget);
    expect(find.text('Add to cart'), findsNothing);
    label = ScanResult('8901', 'LOT A101');
    await tap('Scan to sell');
    await tap('Add to cart');
    await tap('Review sale');
    await tap('Back');
    expect(sold, 0);
    await tap('Review sale');
    await tap('Confirm sale');
    expect(sold, 1);
    expect(find.textContaining('18,999 pc left'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Expiry alerts'), findsOneWidget);
    expect(find.text('Sign in'), findsNothing);
  });
  testWidgets('Forecast works for a new product on a narrow phone', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final s = state();
    s['batches'] = [s['batches'].first];
    final api = StoreApi(
      'https://example.com',
      client: MockClient((req) async {
        expect(req.method, 'GET');
        if (req.url.path.endsWith('/store')) {
          return http.Response(jsonEncode(s), 200);
        }
        expect(req.url.path, '/api/plan');
        return http.Response(
          jsonEncode({
            'rev': 1,
            'today': s['today'],
            'results': [
              {
                'sku': '8901',
                'forecast': {'observed': 0, 'values': [], 'stockouts14': 0},
                'batches': [],
              },
            ],
          }),
          200,
        );
      }),
    );
    await tester.pumpWidget(MaterialApp(home: Home(api, s)));
    await tester.tap(find.text('Forecasts'));
    await tester.pumpAndSettle();
    expect(find.text('Planning scenario'), findsOneWidget);
    await tester.enterText(find.byType(TextField), '100');
    await tester.pumpAndSettle();
    await tester.drag(find.byType(ListView), const Offset(0, -450));
    await tester.pumpAndSettle();
    expect(find.textContaining('144 pc / day'), findsWidgets);
    expect(find.textContaining('5,800 pc left'), findsWidgets);
    expect(s['batches'][0]['qty'], 19000);
    api.client.close();
  });
  testWidgets(
    'Device persists only the store address and bearer token, then clears on sign-out',
    (tester) async {
      String? value;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        Device.channel,
        (call) async {
          if (call.method == 'save') {
            value = call.arguments as String;
          }
          if (call.method == 'load') {
            return value;
          }
          if (call.method == 'clear') {
            value = null;
          }
          return null;
        },
      );
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          Device.channel,
          null,
        ),
      );
      final api = StoreApi(storeOrigin)..token = 'testToken';
      expect(await Device.remember(api), true);
      expect(jsonDecode(value!).keys.toList(), ['base', 'token']);
      final saved = await Device.load();
      expect(saved!.token, 'testToken');
      await Device.clear();
      expect(await Device.load(), isNull);
      saved.client.close();
      api.client.close();
    },
  );
}
