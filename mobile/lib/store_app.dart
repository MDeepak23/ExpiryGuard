import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'service.dart';
import 'scan.dart';

const green = Color(0xff11604a);
String errorText(Object e) => e.toString().replaceFirst('Exception: ', '');
List<Json> rows(Json state, String key) => (state[key] as List).cast<Json>();
Json? product(Json s, String sku) => rows(
  s,
  'products',
).where((p) => p['sku'] == sku.trim().toUpperCase()).firstOrNull;

class ExpiryApp extends StatelessWidget {
  const ExpiryApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    title: 'ExpiryGuard',
    theme: ThemeData(
      colorScheme: ColorScheme.fromSeed(seedColor: green, primary: green),
      scaffoldBackgroundColor: const Color(0xfff6f8f5),
      inputDecorationTheme: const InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.all(Radius.circular(14)),
          borderSide: BorderSide.none,
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(0, 52),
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
    text: const String.fromEnvironment('API_URL', defaultValue: 'http://127.0.0.1:3030'),
  ),
      name = TextEditingController(text: 'staff'),
      pass = TextEditingController();
  bool busy = false;
  String? error;
  @override
  void dispose() {
    server.dispose();
    name.dispose();
    pass.dispose();
    super.dispose();
  }

  Future<void> enter() async {
    setState(() {
      busy = true;
      error = null;
    });
    final api = StoreApi(server.text);
    try {
      await api.login(name.text.trim(), pass.text);
      final state = await api.call('store');
      if (!mounted) {
        return;
      }
      pass.clear();
      await Navigator.push(
        context,
        MaterialPageRoute<void>(builder: (_) => Home(api, state)),
      );
      try {
        await api.logout();
      } catch (_) {}
    } catch (e) {
      api.client.close();
      if (mounted) {
        setState(() => error = errorText(e));
      }
    } finally {
      if (mounted) {
        setState(() => busy = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 460),
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.all(26),
            children: [
              const Align(
                alignment: Alignment.centerLeft,
                child: Icon(Icons.shield_outlined, color: green, size: 54),
              ),
              const Text(
                'ExpiryGuard',
                style: TextStyle(
                  fontSize: 34,
                  fontWeight: FontWeight.w800,
                  color: green,
                ),
              ),
              const Text('Store companion', style: TextStyle(fontSize: 17)),
              const SizedBox(height: 32),
              TextField(
                controller: server,
                decoration: const InputDecoration(
                  labelText: 'Server URL',
                  helperText: 'Use your Render HTTPS URL or the local USB address.',
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: name,
                decoration: const InputDecoration(labelText: 'Username'),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: pass,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'Password'),
              ),
              if (error != null)
                Text(error!, style: const TextStyle(color: Colors.red)),
              const SizedBox(height: 20),
              FilledButton(
                onPressed: busy ? null : enter,
                child: Text(busy ? 'Connecting…' : 'Sign in'),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

class Home extends StatefulWidget {
  const Home(this.api, this.initial, {super.key});
  final StoreApi api;
  final Json initial;
  @override
  State<Home> createState() => _Home();
}

class _Home extends State<Home> {
  late Json data = widget.initial;
  int tab = 0;
  bool busy = false, verified = false;
  String? linkOrder;
  final fields = {
    for (final f in [
      'SKU or barcode',
      'Product name',
      'Lot',
      'Expiry (YYYY-MM-DD)',
      'Quantity',
      'Cost (₹)',
      'Selling price (₹)',
      'Sale quantity',
    ])
      f: TextEditingController(),
  };
  String unit = 'pc', raw = '', message = '', sku = '', batch = '';
  String? lastPayload, lastKey;
  @override
  void dispose() {
    for (final c in fields.values) {
      c.dispose();
    }
    super.dispose();
  }

  String read(String key) => fields[key]!.text.trim();
  Widget edit(
    String label, {
    bool number = false,
    ValueChanged<String>? changed,
  }) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: TextField(
      controller: fields[label],
      enabled: !busy,
      onChanged: (v) {
        if (verified) {
          setState(() => verified = false);
        }
        changed?.call(v);
      },
      keyboardType: number
          ? const TextInputType.numberWithOptions(decimal: true)
          : TextInputType.text,
      decoration: InputDecoration(labelText: label),
    ),
  );
  Future<void> work(Future<void> Function() fn) async {
    if (busy) {
      return;
    }
    setState(() {
      busy = true;
      message = '';
    });
    try {
      await fn();
    } catch (e) {
      if (mounted) {
        setState(() => message = errorText(e));
      }
    } finally {
      if (mounted) {
        setState(() => busy = false);
      }
    }
  }

  Future<void> refresh() async {
    final value = await widget.api.call('store');
    if (mounted) {
      setState(() {
        data = value;
        if (!eligible.any((b) => b['id'] == batch)) {
          batch = '';
        }
      });
    }
  }

  List<Json> get eligible =>
      rows(data, 'batches')
          .where(
            (b) =>
                b['sku'] == sku &&
                b['qty'] > 0 &&
                b['expiry'].compareTo(data['today']) > 0,
          )
          .toList()
        ..sort((a, b) => a['expiry'].compareTo(b['expiry']));
  Future<void> photo(ImageSource source) async {
    final result = await scan(source);
    if (result == null || !mounted) {
      return;
    }
    setState(() {
      raw = result.text;
      verified = false;
      if (linkOrder == null) {
        fields['SKU or barcode']!.text = result.code ?? '';
      }
      fields['Lot']!.text = result.fields.lot ?? '';
      fields['Expiry (YYYY-MM-DD)']!.text = result.fields.expiry ?? '';
      message = result.fields.expiry == null
          ? 'Check the printed date. Enter it manually.'
          : 'Review all fields before saving.';
    });
  }

  Future<void> send(String action, Json payload) async {
    final key = '$action$payload';
    if (lastPayload != key) {
      lastKey = requestId();
      lastPayload = key;
    }
    await widget.api.call('actions/$action', {
      ...payload,
      'requestId': lastKey,
    });
    lastKey = null;
    lastPayload = null;
    if (!mounted) {
      return;
    }
    setState(() {
      if (action == 'receive') {
        for (final c in fields.values) {
          c.clear();
        }
        verified = false;
        raw = '';
        linkOrder = null;
        unit = 'pc';
      } else {
        fields['Sale quantity']!.clear();
        batch = '';
      }
      message = action == 'receive' ? 'Batch saved.' : 'Sale recorded.';
    });
    await refresh();
  }

  Future<void> receive() async {
    final key = read('SKU or barcode');
    final p = product(data, key);
    await send('receive', {
      'sku': key,
      'name': p?['name'] ?? read('Product name'),
      'unit': p?['unit'] ?? unit,
      'lot': read('Lot'),
      'expiry': read('Expiry (YYYY-MM-DD)'),
      'quantity': read('Quantity'),
      'cost': read('Cost (₹)'),
      'price': read('Selling price (₹)'),
      'verified': verified,
      if (linkOrder != null) 'orderId': linkOrder,
    });
  }

  Future<void> checkout() async {
    final p = product(data, sku)!;
    final x = {
      'sku': sku,
      'quantity': read('Sale quantity'),
      if (batch.isNotEmpty) 'batchId': batch,
    };
    final q = await widget.api.call('quote', x);
    if (!mounted) {
      return;
    }
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Check ${p['name']}'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (final l in rows(q, 'lines'))
                Text(
                  "${l['lot']}  ·  ${qty(l['qty'], p)}\nExpiry ${l['expiry']}  ·  ${money(l['value'])}\n",
                ),
              Text(
                "Total ${money(q['total'])}",
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              const Text('Confirm only if the physical lots match.'),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Back'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Confirm sale'),
          ),
        ],
      ),
    );
    if (ok == true) {
      await send('sale', {...x, 'confirmation': q['confirmation']});
    }
  }

  List<Widget> overview() {
    final alerts = rows(data, 'alerts');
    return [
      Text(
        "${data['today']}   •   ${data['demo'] ? 'Demo stock' : 'Store stock'}",
        style: const TextStyle(color: green),
      ),
      const SizedBox(height: 10),
      Text(
        'Expiry alerts (${alerts.length})',
        style: Theme.of(context).textTheme.headlineSmall,
      ),
      const SizedBox(height: 10),
      if (alerts.isEmpty) const Text('No batches due in the next seven days.'),
      for (final a in alerts)
        Card(
          color: Colors.white,
          elevation: 0,
          child: ListTile(
            title: Text(product(data, a['sku'])!['name']),
            subtitle: Text(
              "${a['lot']}  ·  ${a['expiry']}\n${qty(a['qty'], product(data, a['sku'])!)}",
            ),
            trailing: Text(
              a['days'] <= 0 ? 'Blocked' : "${a['days']}d left",
              style: TextStyle(
                color: a['days'] <= 0 ? Colors.red : Colors.orange.shade900,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ),
      const SizedBox(height: 16),
      Text('Open orders', style: Theme.of(context).textTheme.titleLarge),
      for (final o in rows(data, 'orders').where((o) => o['status'] == 'open'))
        ListTile(
          title: Text(
            "${o['sku']}  ·  ${qty(o['qty'], product(data, o['sku'])!)}",
          ),
          subtitle: Text("Due ${o['due']}"),
          trailing: TextButton(
            onPressed: busy
                ? null
                : () {
                    setState(() {
                      for (final c in fields.values) {
                        c.clear();
                      }
                      tab = 1;
                      linkOrder = o['id'];
                      verified = false;
                      raw = '';
                      fields['SKU or barcode']!.text = o['sku'];
                      fields['Quantity']!.text =
                          (o['qty'] /
                                  (product(data, o['sku'])!['unit'] == 'kg'
                                      ? 1000
                                      : 1))
                              .toStringAsFixed(
                                product(data, o['sku'])!['unit'] == 'kg'
                                    ? 3
                                    : 0,
                              );
                    });
                  },
            child: const Text('Receive'),
          ),
        ),
    ];
  }

  List<Widget> receiving() {
    final p = product(data, read('SKU or barcode'));
    return [
      Text('Receive stock', style: Theme.of(context).textTheme.headlineSmall),
      const SizedBox(height: 14),
      Row(
        children: [
          Expanded(
            child: FilledButton.icon(
              onPressed: busy
                  ? null
                  : () => work(() => photo(ImageSource.camera)),
              icon: const Icon(Icons.photo_camera_outlined),
              label: const Text('Scan label'),
            ),
          ),
          const SizedBox(width: 10),
          OutlinedButton.icon(
            onPressed: busy
                ? null
                : () => work(() => photo(ImageSource.gallery)),
            icon: const Icon(Icons.image_outlined),
            label: const Text('Photos'),
          ),
        ],
      ),
      if (raw.isNotEmpty)
        ExpansionTile(
          title: const Text('Detected text'),
          children: [SelectableText(raw)],
        ),
      if (linkOrder != null)
        TextButton(
          onPressed: () => setState(() => linkOrder = null),
          child: const Text('Linked order · unlink'),
        ),
      const SizedBox(height: 16),
      edit('SKU or barcode', changed: (_) => setState(() {})),
      if (p == null) ...[
        edit('Product name'),
        SegmentedButton<String>(
          segments: const [
            ButtonSegment(value: 'pc', label: Text('Pieces')),
            ButtonSegment(value: 'kg', label: Text('Kilograms')),
          ],
          selected: {unit},
          onSelectionChanged: (v) => setState(() {
            unit = v.first;
            verified = false;
          }),
        ),
      ] else
        Text(
          "${p['name']}  ·  ${p['unit']}",
          style: const TextStyle(fontWeight: FontWeight.w700),
        ),
      const SizedBox(height: 12),
      edit('Lot'),
      edit('Expiry (YYYY-MM-DD)'),
      edit('Quantity', number: true),
      Row(
        children: [
          Expanded(child: edit('Cost (₹)', number: true)),
          const SizedBox(width: 8),
          Expanded(child: edit('Selling price (₹)', number: true)),
        ],
      ),
      CheckboxListTile(
        contentPadding: EdgeInsets.zero,
        value: verified,
        title: const Text('I checked the date, lot, quantity and prices.'),
        onChanged: busy ? null : (v) => setState(() => verified = v ?? false),
      ),
      FilledButton(
        onPressed: verified && !busy ? () => work(receive) : null,
        child: const Text('Save batch'),
      ),
    ];
  }

  List<Widget> selling() {
    final p = product(data, sku);
    return [
      Text('Checkout', style: Theme.of(context).textTheme.headlineSmall),
      const SizedBox(height: 16),
      DropdownButtonFormField<String>(
        key: ValueKey('product-$sku'),
        isExpanded: true,
        initialValue: sku.isEmpty ? null : sku,
        decoration: const InputDecoration(labelText: 'Product'),
        items: [
          for (final v in rows(data, 'products'))
            DropdownMenuItem<String>(
              value: v['sku'],
              child: Text("${v['name']} • ${v['sku']}"),
            ),
        ],
        onChanged: busy
            ? null
            : (s) => setState(() {
                sku = s ?? '';
                batch = '';
              }),
      ),
      const SizedBox(height: 14),
      if (p != null) ...[
        DropdownButtonFormField<String>(
          key: ValueKey('$sku-$batch'),
          isExpanded: true,
          initialValue: batch,
          decoration: const InputDecoration(labelText: 'Physical lot'),
          items: [
            const DropdownMenuItem(
              value: '',
              child: Text('Earliest expiry first'),
            ),
            for (final b in eligible)
              DropdownMenuItem<String>(
                value: b['id'],
                child: Text("${b['lot']} · ${b['expiry']}"),
              ),
          ],
          onChanged: busy ? null : (s) => setState(() => batch = s ?? ''),
        ),
        const SizedBox(height: 14),
        edit('Sale quantity', number: true),
        for (final b in eligible)
          ListTile(
            title: Text("${b['lot']}  ·  ${qty(b['qty'], p)}"),
            subtitle: Text(
              "Expiry ${b['expiry']}  •  ${money(b['rate'])} per ${p['unit']}",
            ),
          ),
        if (eligible.isEmpty) const Text('No sellable batches.'),
        FilledButton(
          onPressed: busy || eligible.isEmpty ? null : () => work(checkout),
          child: const Text('Review sale'),
        ),
      ],
    ];
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      automaticallyImplyLeading: false,
      title: const Text(
        'ExpiryGuard',
        style: TextStyle(fontWeight: FontWeight.bold, color: green),
      ),
      actions: [
        IconButton(
          tooltip: 'Refresh',
          onPressed: busy ? null : () => work(refresh),
          icon: const Icon(Icons.refresh),
        ),
        IconButton(
          tooltip: 'Sign out',
          onPressed: busy ? null : () => Navigator.pop(context),
          icon: const Icon(Icons.logout),
        ),
      ],
    ),
    body: SafeArea(
      child: Column(
        children: [
          if (busy) const LinearProgressIndicator(),
          if (message.isNotEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              color: const Color(0xffffefc7),
              child: Text(message),
            ),
          Expanded(
            child: ListView(
              key: ValueKey(tab),
              padding: const EdgeInsets.all(18),
              children: tab == 0
                  ? overview()
                  : tab == 1
                  ? receiving()
                  : selling(),
            ),
          ),
        ],
      ),
    ),
    bottomNavigationBar: NavigationBar(
      selectedIndex: tab,
      onDestinationSelected: busy
          ? null
          : (i) => setState(() {
              tab = i;
              message = '';
            }),
      destinations: const [
        NavigationDestination(
          icon: Icon(Icons.notifications_outlined),
          label: 'Alerts',
        ),
        NavigationDestination(
          icon: Icon(Icons.qr_code_scanner),
          label: 'Receive',
        ),
        NavigationDestination(
          icon: Icon(Icons.shopping_bag_outlined),
          label: 'Checkout',
        ),
      ],
    ),
  );
}
