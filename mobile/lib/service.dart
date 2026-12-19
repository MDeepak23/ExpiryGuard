import 'dart:convert';
import 'dart:math';
import 'package:http/http.dart' as http;

typedef Json = Map<String, dynamic>;
String requestId() {
  final rand = Random.secure();
  return base64UrlEncode(List.generate(18, (_) => rand.nextInt(256)));
}

String qty(num n, Json p) => p['unit'] == 'kg' ? '${n / 1000} kg' : '$n pc';
String money(num n) => '₹${(n / 100).toStringAsFixed(2)}';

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
      throw const FormatException(
        'Use the USB address or an HTTPS server URL.',
      );
    }
    final uri = Uri.parse('$base/api/$path');
    final headers = {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
    final response =
        await (data == null
                ? client.get(uri, headers: headers)
                : client.post(uri, headers: headers, body: jsonEncode(data)))
            .timeout(const Duration(seconds: 15));
    final body = jsonDecode(utf8.decode(response.bodyBytes)) as Json;
    if (response.statusCode >= 400) {
      throw Exception(body['error'] ?? 'Request failed');
    }
    return body;
  }

  Future<void> login(String user, String pass) async {
    token =
        (await call('login', {'name': user, 'password': pass}))['token']
            as String;
  }

  Future<void> logout() async {
    try {
      await call('logout', {});
    } finally {
      token = null;
      client.close();
    }
  }
}
