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
      // Do not send a saved session to a different origin after an upgrade.
      final api = StoreApi(storeOrigin);
      if (!api.valid ||
          api.base != saved['base'] ||
          saved['token'] is! String ||
          (saved['token'] as String).isEmpty) {
        await clear();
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
