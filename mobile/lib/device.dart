import 'dart:convert';
import 'package:flutter/services.dart';
import 'service.dart';

class Device {
  static const channel = MethodChannel('expiryguard/device');
  static Future<StoreApi?> load() async {
    try {
      final text = await channel.invokeMethod<String>('load');
      if (text == null) return null;
      final saved = jsonDecode(text) as Json;
      final api = StoreApi(saved['base']);
      if (!api.valid || saved['token'] is! String) {
        api.client.close();
        return null;
      }
      api.token = saved['token'];
      return api;
    } catch (_) {
      return null;
    }
  }

  static Future<bool> remember(StoreApi api) async {
    try {
      await channel.invokeMethod<void>(
        'save',
        jsonEncode({'base': api.base, 'token': api.token}),
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  static Future<void> clear() async {
    try {
      await channel.invokeMethod<void>('clear');
    } catch (_) {}
  }

  static Future<void> background() async {
    try {
      if (await channel.invokeMethod<bool>('background') == true) return;
    } catch (_) {}
    await SystemNavigator.pop();
  }
}
