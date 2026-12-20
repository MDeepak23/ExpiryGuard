import 'package:expiry_guard/label.dart';
import 'package:expiry_guard/store_app.dart';
import 'package:expiry_guard/service.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test(
    'Label parser reads lot and expiry while ignoring the manufacturing date',
    () {
      final value = LabelReading.parse(
        'MFG 02/02/2026\nBatch No. PT-902\nEXP: 23/12/2027',
      );
      expect(value.lot, 'PT-902');
      expect(value.expiry, '2027-12-23');
    },
  );
  test('Only complete unambiguous dates are suggested', () {
    expect(LabelReading.parse('USE BY 2028-02-29').expiry, '2028-02-29');
    for (final raw in [
      'EXP: 02/04/2027',
      'EXP 31/02/2026',
      'MFG 2026-03-01',
      'Best before 6 months',
      'EXP: 12/2027',
      'EXP 2027-10-23 EXP 2027-11-30',
    ]) {
      expect(LabelReading.parse(raw).expiry, isNull);
    }
  });
  test('Plain HTTP is limited to loopback and emulator', () {
    expect(StoreApi('http://127.0.0.1:3030').valid, isTrue);
    expect(StoreApi('http://10.0.2.2:3030').valid, isTrue);
    expect(StoreApi('http://example.com').valid, isFalse);
    expect(StoreApi('https://domain.example').valid, isTrue);
  });
  test('Authentication header and JSON error handling', () async {
    final api = StoreApi(
      'http://localhost:3030',
      client: MockClient((req) async {
        if (req.url.path.endsWith('login')) {
          return http.Response('{"token":"abc"}', 200);
        }
        expect(req.headers['Authorization'], 'Bearer abc');
        return http.Response('{"error":"Already received"}', 409);
      }),
    );
    await api.login('staff', 'example');
    await expectLater(api.call('store'), throwsException);
  });
  testWidgets('Phone login hides USB address and keeps username and password', (
    tester,
  ) async {
    await tester.pumpWidget(const ExpiryApp());
    expect(find.text('Sign in'), findsOneWidget);
    expect(find.text('http://127.0.0.1:3030'), findsNothing);
    expect(find.byType(TextField), findsNWidgets(2));
  });
  testWidgets('Receive needs verification and checkout hides blocked lots', (
    tester,
  ) async {
    final api = StoreApi('http://127.0.0.1:3030');
    final initial = {
      'products': [
        {'name': 'Bread', 'sku': 'B1', 'unit': 'pc'},
      ],
      'orders': [],
      'batches': [
        {
          'sku': 'B1',
          'qty': 1,
          'expiry': '2026-12-18',
          'lot': 'OLD',
          'id': 'A',
        },
      ],
      'today': '2026-12-18',
      'demo': true,
      'alerts': [],
    };
    await tester.pumpWidget(MaterialApp(home: Home(api, initial)));
    await tester.tap(find.text('Receive'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Save batch'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(
      tester
          .widget<FilledButton>(find.widgetWithText(FilledButton, 'Save batch'))
          .onPressed,
      isNull,
    );
    await tester.tap(find.byType(Checkbox));
    await tester.pumpAndSettle();
    expect(
      tester
          .widget<FilledButton>(find.widgetWithText(FilledButton, 'Save batch'))
          .onPressed,
      isNotNull,
    );
    await tester.tap(find.text('Checkout'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Product'));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('Bread').last);
    await tester.pumpAndSettle();
    expect(find.text('No sellable batches.'), findsOneWidget);
  });
}
