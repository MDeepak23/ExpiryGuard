import 'dart:async';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'service.dart';
import 'scan.dart';
import 'device.dart';
import 'inventory.dart';

part 'home.dart';
part 'checkout.dart';
part 'forecast.dart';

const green = Color(0xff11604a),
    ink = Color(0xff103c34),
    lime = Color(0xffd4f39b),
    muted = Color(0xff596e68);
String errorText(Object e) => e is StoreError
    ? e.message
    : 'Could not finish. Check the details and try again.';
const gap = SizedBox(height: 14);
const smallGap = SizedBox(height: 8);
const heading = TextStyle(
  color: ink,
  fontSize: 22,
  fontWeight: FontWeight.w800,
  letterSpacing: -.6,
);
const strong = TextStyle(fontWeight: FontWeight.w700, color: ink);
const hint = TextStyle(color: muted, fontSize: 13, height: 1.45);

Widget panel(
  List<Widget> children, {
  Color color = Colors.white,
  EdgeInsets padding = const EdgeInsets.all(16),
}) => Material(
  color: color,
  shape: RoundedRectangleBorder(
    borderRadius: BorderRadius.circular(20),
    side: BorderSide(
      color: color == Colors.white ? const Color(0xffdfe9e3) : color,
    ),
  ),
  child: Padding(
    padding: padding,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: children,
    ),
  ),
);

class ExpiryApp extends StatelessWidget {
  const ExpiryApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    title: 'ExpiryGuard 2.1',
    theme: ThemeData(
      useMaterial3: true,
      colorScheme: ColorScheme.fromSeed(
        seedColor: green,
        primary: green,
        surface: Colors.white,
        onSurface: ink,
      ),
      scaffoldBackgroundColor: const Color(0xfff4f7f3),
      appBarTheme: const AppBarTheme(
        backgroundColor: Color(0xfff4f7f3),
        foregroundColor: ink,
        surfaceTintColor: Colors.transparent,
      ),
      navigationBarTheme: const NavigationBarThemeData(
        backgroundColor: Colors.white,
        indicatorColor: lime,
        height: 72,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        helperMaxLines: 3,
        errorMaxLines: 3,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: Color(0xffc7dacf)),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(0, 50),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(0, 50),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
      ),
    ),
    home: const SignIn(),
  );
}

class SignIn extends StatefulWidget {
  const SignIn({super.key});
  @override
  State<SignIn> createState() => _SignIn();
}

class _SignIn extends State<SignIn> {
  final server = TextEditingController(
        text: const String.fromEnvironment(
          'API_URL',
          defaultValue: 'http://127.0.0.1:3030',
        ),
      ),
      name = TextEditingController(text: 'staff'),
      pass = TextEditingController();
  bool busy = false,
      remember = true,
      hide = true,
      retry = false,
      restoring = true;
  StoreApi? current;
  Json? stock;
  String? error, warning;
  @override
  void initState() {
    super.initState();
    unawaited(restore());
  }

  @override
  void dispose() {
    server.dispose();
    name.dispose();
    pass.dispose();
    current?.client.close();
    super.dispose();
  }

  Future<void> restore() async {
    if (!mounted) return;
    setState(() {
      restoring = true;
      error = null;
      retry = false;
    });
    final saved = await Device.load();
    if (!mounted) {
      saved?.client.close();
      return;
    }
    if (saved != null) {
      server.text = saved.base;
      try {
        final state = await saved.call('store');
        if (!mounted) {
          saved.client.close();
          return;
        }
        current = saved;
        stock = state;
      } catch (e) {
        saved.client.close();
        if (e is StoreError && e.status == 401) {
          await Device.clear();
        } else {
          retry = true;
        }
        error = errorText(e);
      }
    }
    if (mounted) setState(() => restoring = false);
  }

  Future<void> enter() async {
    if (busy || restoring) return;
    setState(() {
      busy = true;
      error = null;
      warning = null;
      retry = false;
    });
    final api = StoreApi(server.text);
    try {
      await api.login(name.text.trim(), pass.text);
      pass.clear();
      final state = await api.call('store');
      await Device.clear();
      if (remember && !await Device.remember(api)) {
        warning =
            'Signed in for this session. This phone could not save the session.';
      }
      if (!mounted) {
        api.client.close();
        return;
      }
      current = api;
      stock = state;
    } catch (e) {
      api.client.close();
      error = errorText(e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> leave(bool expired) async {
    final old = current;
    await Device.clear();
    if (!mounted) return;
    setState(() {
      current = null;
      stock = null;
      pass.clear();
      warning = null;
      error = expired ? 'The session ended. Please sign in again.' : null;
    });
    if (old != null) {
      if (expired) {
        old.client.close();
      } else {
        try {
          await old.logout();
        } catch (_) {}
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    if (current != null && stock != null) {
      return Home(current!, stock!, onLeave: leave, warning: warning);
    }
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 450),
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(22),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Row(
                    children: [
                      Icon(Icons.verified_user_rounded, size: 34, color: green),
                      SizedBox(width: 10),
                      Text('ExpiryGuard', style: heading),
                    ],
                  ),
                  const SizedBox(height: 34),
                  const Text(
                    'Sign in to your store',
                    style: TextStyle(
                      fontSize: 28,
                      fontWeight: FontWeight.w800,
                      color: ink,
                      letterSpacing: -.9,
                    ),
                  ),
                  smallGap,
                  const Text(
                    'Receive deliveries, check expiry dates and sell by batch.',
                    style: hint,
                  ),
                  gap,
                  if (error != null) ...[
                    Text(
                      error!,
                      style: const TextStyle(color: Color(0xffa13230)),
                    ),
                    smallGap,
                  ],
                  if (retry && !restoring)
                    OutlinedButton(
                      onPressed: busy ? null : restore,
                      child: const Text('Retry saved session'),
                    ),
                  if (restoring) ...[
                    const LinearProgressIndicator(),
                    smallGap,
                    const Text('Checking saved session…', style: hint),
                  ],
                  gap,
                  TextField(
                    controller: server,
                    enabled: !busy && !restoring,
                    autocorrect: false,
                    keyboardType: TextInputType.url,
                    decoration: const InputDecoration(
                      labelText: 'Server URL',
                      helperText:
                          'Your store’s Render HTTPS address or local USB address.',
                    ),
                  ),
                  gap,
                  TextField(
                    controller: name,
                    enabled: !busy && !restoring,
                    autocorrect: false,
                    decoration: const InputDecoration(labelText: 'Username'),
                  ),
                  gap,
                  TextField(
                    controller: pass,
                    enabled: !busy && !restoring,
                    obscureText: hide,
                    onSubmitted: (_) => enter(),
                    decoration: InputDecoration(
                      labelText: 'Password',
                      suffixIcon: IconButton(
                        tooltip: hide ? 'Show password' : 'Hide password',
                        onPressed: () => setState(() => hide = !hide),
                        icon: Icon(
                          hide
                              ? Icons.visibility_outlined
                              : Icons.visibility_off_outlined,
                        ),
                      ),
                    ),
                  ),
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    value: remember,
                    onChanged: busy
                        ? null
                        : (v) => setState(() => remember = v ?? true),
                    controlAffinity: ListTileControlAffinity.leading,
                    title: const Text('Stay signed in for up to 8 hours'),
                    subtitle: const Text(
                      'Use only on a trusted phone.',
                      style: hint,
                    ),
                  ),
                  smallGap,
                  FilledButton(
                    onPressed: busy || restoring ? null : enter,
                    child: Text(busy ? 'Connecting…' : 'Sign in'),
                  ),
                  if (busy) ...[
                    smallGap,
                    const Text(
                      'A sleeping server can take about a minute to start.',
                      style: hint,
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
