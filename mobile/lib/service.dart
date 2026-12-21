import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'package:http/http.dart' as http;

// Set at build time. The production client never asks staff for an address.
const storeOrigin = String.fromEnvironment(
  'API_URL',
  defaultValue: 'https://expiryguard-api-19x7.onrender.com',
);

typedef Json = Map<String, dynamic>;
String requestId() {
  final rand = Random.secure();
  return base64UrlEncode(List.generate(18, (_) => rand.nextInt(256)));
}

const unitNames = <String, String>{
  'pc': 'Pieces',
  'kg': 'Kilograms',
  'g': 'Grams',
  'L': 'Litres',
  'mL': 'Millilitres',
  'pack': 'Packs',
  'box': 'Boxes',
  'btl': 'Bottles',
};
bool fractional(String? unit) => unit == 'kg' || unit == 'L';
int scaleOf(Json p) => fractional(p['unit']) ? 1000 : 1;
String unitsLabel(num n, String unit) {
  final raw = fractional(unit)
      ? (n / 1000).toStringAsFixed(3).replaceFirst(RegExp(r'\.?0+$'), '')
      : n.round().toString();
  final parts = raw.split('.');
  final value = parts.first.replaceAllMapped(
    RegExp(r'(\d)(?=(\d{3})+$)'),
    (m) => '${m[1]},',
  );
  return '$value${parts.length == 2 ? '.${parts[1]}' : ''} $unit';
}

String qty(num n, Json p) => unitsLabel(n, p['unit']);
String money(num n) => '₹${(n / 100).toStringAsFixed(2)}';

class StoreError implements Exception {
  const StoreError(this.message, [this.status]);
  final String message;
  final int? status;
  @override
  String toString() => message;
}

class StoreApi {
  StoreApi(String address, {http.Client? client})
    : base = address.trim().replaceFirst(RegExp(r'/+$'), ''),
      client = client ?? http.Client();
  final String base;
  final http.Client client;
  String? token;
  bool get valid {
    final u = Uri.tryParse(base);
    return u != null &&
        u.host.isNotEmpty &&
        u.userInfo.isEmpty &&
        !u.hasQuery &&
        !u.hasFragment &&
        u.path.isEmpty &&
        (u.scheme == 'https' ||
            (u.scheme == 'http' &&
                ['localhost', '127.0.0.1', '10.0.2.2'].contains(u.host)));
  }

  Future<Json> call(String path, [Json? data]) async {
    if (!valid) {
      throw const StoreError(
        'This build has an invalid store configuration. Contact your manager.',
      );
    }
    final uri = Uri.parse('$base/api/$path');
    final headers = {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
    try {
      final response =
          await (data == null
                  ? client.get(uri, headers: headers)
                  : client.post(uri, headers: headers, body: jsonEncode(data)))
              .timeout(const Duration(seconds: 80));
      if (response.statusCode == 401 && path != 'login') {
        throw const StoreError(
          'Your session ended. Please sign in again.',
          401,
        );
      }
      final parsed = jsonDecode(utf8.decode(response.bodyBytes));
      if (parsed is! Json) throw const FormatException();
      if (response.statusCode >= 400) {
        throw StoreError(
          parsed['error'] ?? 'Could not complete the request.',
          response.statusCode,
        );
      }
      return parsed;
    } on TimeoutException {
      throw const StoreError(
        'The store is still starting. Check your connection and retry.',
      );
    } on http.ClientException {
      throw const StoreError(
        'Connection interrupted. Check your network and retry.',
      );
    } on FormatException {
      throw const StoreError('The store is unavailable. Retry in a minute.');
    }
  }

  Future<void> login(String user, String pass) async {
    token =
        (await call('login', {'name': user, 'password': pass}))['token']
            as String;
  }

  Future<void> logout() async {
    try {
      await call('logout', {}).timeout(const Duration(seconds: 5));
    } finally {
      token = null;
      client.close();
    }
  }
}
