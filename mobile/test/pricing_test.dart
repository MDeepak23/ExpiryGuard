import 'dart:convert';
import 'package:expiry_guard/service.dart';
import 'package:expiry_guard/store_app.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

Json preview() => {
  'sku': 'MILK',
  'batchId': 'b1',
  'lot': 'B001',
  'unit': 'pc',
  'qty': 25,
  'today': '2026-12-20',
  'expiry': '2026-12-23',
  'days': 3,
  'rev': 2,
  'list': 2500,
  'price': 2500,
  'cost': 2000,
  'minimum': 10,
  'active': 0,
  'target': 9,
  'source': 'Early estimate',
  'response': 'Your assumption',
  'manualLift': true,
  'lift': 10,
  'suggestion': 5,
  'advice': 'Review 5% off.',
  'current': {
    'since': '2026-12-19',
    'sold': 7,
    'revenue': 17500,
    'profit': 3500,
  },
  'rows': [
    for (final discount in [0, 5, 20])
      {
        'percent': discount,
        'price': 2500 - 25 * discount,
        'sold': 23,
        'left': 2,
        'margin': discount == 20 ? 0 : 15.79,
        'revenue': 54625,
        'profit': 8625,
        'unitProfit': 375,
        'afterWaste': 4625,
        'actual': {'sold': 0, 'revenue': 0},
        'blocked': discount == 20 ? 'Below your minimum gross margin.' : null,
      },
  ],
};

Future<void> setup(WidgetTester t, List<Json> sent) async {
  final api = StoreApi(
    'https://test.example',
    client: MockClient((req) async {
      if (req.url.path.endsWith('/pricing')) {
        return http.Response(jsonEncode(preview()), 200);
      }
      expect(req.url.path, '/api/actions/price');
      sent.add(jsonDecode(req.body));
      return http.Response('{}', 201);
    }),
  );
  await t.pumpWidget(
    MaterialApp(
      home: Builder(
        builder: (ctx) => Scaffold(
          body: TextButton(
            onPressed: () => Navigator.push(
              ctx,
              MaterialPageRoute(builder: (_) => PriceOptimizer(api, 'b1')),
            ),
            child: const Text('Open'),
          ),
        ),
      ),
    ),
  );
  await t.tap(find.text('Open'));
  await t.pumpAndSettle();
}

Future<void> press(WidgetTester t, Finder f) async {
  await t.ensureVisible(f);
  await t.pumpAndSettle();
  await t.tap(f);
  await t.pumpAndSettle();
}

void main() {
  testWidgets(
    'Price review and confirmation commit the selected lot and revision once',
    (t) async {
      final sent = <Json>[];
      await setup(t, sent);
      expect(find.textContaining('7 pc sold'), findsOneWidget);
      await press(t, find.text('Review price'));
      expect(sent, isEmpty);
      await press(t, find.text('Confirm price'));
      expect(sent.single['batchId'], 'b1');
      expect(sent.single['percent'], 5);
      expect(sent.single['minimum'], 10);
      expect(sent.single['expectedRev'], 2);
      expect(sent.single['expectedDay'], '2026-12-20');
      expect(sent.single['requestId'], isNotEmpty);
      expect(find.text('Open'), findsOneWidget);
    },
  );
  testWidgets('A blocked discount cannot be approved on a narrow screen', (
    t,
  ) async {
    t.view.physicalSize = const Size(350, 720);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.resetPhysicalSize);
    addTearDown(t.view.resetDevicePixelRatio);
    final sent = <Json>[];
    await setup(t, sent);
    await press(t, find.textContaining('20% off').first);
    expect(find.text('Below your minimum gross margin.'), findsOneWidget);
    expect(find.text('Review price'), findsNothing);
    expect(sent, isEmpty);
  });
}
