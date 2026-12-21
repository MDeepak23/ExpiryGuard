part of 'store_app.dart';

class Home extends StatefulWidget {
  const Home(
    this.api,
    this.initial, {
    super.key,
    this.onLeave,
    this.warning,
    this.capture = scan,
  });
  final StoreApi api;
  final Json initial;
  final Future<void> Function(bool)? onLeave;
  final String? warning;
  final Future<ScanResult?> Function(ImageSource) capture;
  @override
  State<Home> createState() => _Home();
}

class _Home extends State<Home> {
  late Json data = widget.initial;
  int tab = 0;
  bool busy = false, verified = false, bad = false;
  String? linkOrder;
  String unit = 'pc', raw = '', sku = '', batch = '';
  late String message = widget.warning ?? '';
  final basket = Basket();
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
      'Barcode or SKU',
      'Printed lot',
      'Daily sales',
    ])
      f: TextEditingController(),
  };
  String? lastPayload, lastKey, forecastSku, scanExpiry;
  Json? plan;
  Json? pendingSale;
  String? pendingAction;
  void change(VoidCallback fn) {
    if (mounted) setState(fn);
  }

  void clearReceive() {
    for (final f in [
      'SKU or barcode',
      'Product name',
      'Lot',
      'Expiry (YYYY-MM-DD)',
      'Quantity',
      'Cost (₹)',
      'Selling price (₹)',
    ]) {
      fields[f]!.clear();
    }
    verified = false;
    raw = '';
    linkOrder = null;
    unit = 'pc';
  }

  Future<void> leave(bool expired) async {
    if (widget.onLeave != null) {
      await widget.onLeave!(expired);
      return;
    }
    if (!expired) {
      await widget.api.logout();
    }
    if (mounted) {
      await Navigator.maybePop(context);
    }
  }

  Future<void> signOut() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Sign out of this store?'),
        content: Text(
          pendingSale != null
              ? 'A sale needs checking. Verify the receipt in Reports before selling again.'
              : basket.entries.isEmpty
              ? 'Your saved session will be removed from this phone.'
              : 'Your unsold cart will be cleared. Stock will stay the same.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Stay'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Sign out'),
          ),
        ],
      ),
    );
    if (ok == true && mounted) {
      await leave(false);
    }
  }

  Future<void> reload() async {
    await refresh();
    if (mounted && tab == 3) {
      await loadForecast();
    }
  }

  Future<void> loadForecast() async {
    final v = await widget.api.call('plan');
    if (!mounted) return;
    if (v['rev'] != data['rev'] || v['today'] != data['today']) {
      await refresh();
    }
    if (v['rev'] != data['rev'] || v['today'] != data['today']) {
      throw const StoreError(
        'Inventory changed. Refresh to reload projections.',
      );
    }
    change(() => plan = v);
  }

  void go(int i) {
    FocusManager.instance.primaryFocus?.unfocus();
    change(() {
      tab = i;
      message = '';
      bad = false;
    });
    if (i == 3) unawaited(work(reload));
  }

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
    String? suffix,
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
      decoration: InputDecoration(labelText: label, suffixText: suffix),
    ),
  );
  Future<void> work(Future<void> Function() fn) async {
    if (busy) {
      return;
    }
    setState(() {
      busy = true;
      message = '';
      bad = false;
    });
    try {
      await fn();
    } catch (e) {
      if (mounted) {
        if (e is StoreError && e.status == 401) {
          await leave(true);
        } else {
          setState(() {
            message = errorText(e);
            bad = true;
          });
        }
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
        if (plan?['rev'] != data['rev'] || plan?['today'] != data['today']) {
          plan = null;
        }
      });
    }
  }

  List<Json> get eligible => activeLots(data, sku);

  Future<void> photo(ImageSource source) async {
    final result = await widget.capture(source);
    if (result == null || !mounted) {
      return;
    }
    if (linkOrder != null &&
        result.code != null &&
        cleanCode(result.code!) != cleanCode(read('SKU or barcode'))) {
      throw const StoreError('This barcode does not match the linked order.');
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
    lastPayload = null;
    lastKey = null;
    if (!mounted) return;
    change(() {
      clearReceive();
      message = 'Batch saved.';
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

  List<Widget> overview() {
    final alerts = rows(data, 'alerts');
    final active = rows(data, 'batches')
        .where((b) => b['qty'] > 0 && b['expiry'].compareTo(data['today']) > 0)
        .length;
    return [
      panel(
        [
          Row(
            children: [
              Expanded(
                child: Text(
                  data['demo'] == true ? 'DEMO STORE' : 'STORE OVERVIEW',
                  style: const TextStyle(
                    letterSpacing: 1.6,
                    color: lime,
                    fontSize: 12,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
              Text(
                data['today'],
                style: const TextStyle(color: Colors.white70, fontSize: 13),
              ),
            ],
          ),
          gap,
          Row(
            children: [
              for (final pair in [
                (active, 'Active batches'),
                (alerts.length, 'Need attention'),
              ])
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '${pair.$1}',
                        style: const TextStyle(
                          fontSize: 33,
                          fontWeight: FontWeight.w800,
                          color: Colors.white,
                        ),
                      ),
                      Text(
                        pair.$2,
                        style: const TextStyle(
                          color: Colors.white70,
                          fontSize: 13,
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
          gap,
          FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: lime,
              foregroundColor: ink,
            ),
            onPressed: busy ? null : () => go(2),
            icon: const Icon(Icons.qr_code_scanner_rounded),
            label: const Text('Open checkout'),
          ),
        ],
        color: ink,
        padding: const EdgeInsets.all(20),
      ),
      const SizedBox(height: 22),
      const Text('Expiry alerts', style: heading),
      smallGap,
      if (alerts.isEmpty)
        panel([
          const Text('No batches due in the next seven days.', style: hint),
        ]),
      for (final a in alerts) ...[
        panel([
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  product(data, a['sku'])?['name'] ?? a['sku'],
                  style: strong,
                ),
              ),
              Text(
                a['days'] <= 0 ? 'Blocked' : "${a['days']}d left",
                style: TextStyle(
                  color: a['days'] <= 0
                      ? Colors.red.shade800
                      : Colors.orange.shade900,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            "${a['lot']}   ·   ${a['expiry']}   ·   ${qty(a['qty'], product(data, a['sku'])!)}",
            style: hint,
          ),
        ]),
        smallGap,
      ],
      gap,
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
                      clearReceive();
                      tab = 1;
                      linkOrder = o['id'];
                      verified = false;
                      raw = '';
                      fields['SKU or barcode']!.text = o['sku'];
                      fields['Quantity']!.text = rawUnits(
                        o['qty'],
                        product(data, o['sku'])!,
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
    final u = p?['unit'] ?? unit;
    return [
      const Text('Receive stock', style: heading),
      smallGap,
      const Text(
        'Scan the product barcode and the printed lot. Verify the date before you save.',
        style: hint,
      ),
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
        DropdownButtonFormField<String>(
          isExpanded: true,
          key: ValueKey('unit-$unit'),
          initialValue: unit,
          decoration: const InputDecoration(labelText: 'Stock unit'),
          items: [
            for (final entry in unitNames.entries)
              DropdownMenuItem(
                value: entry.key,
                child: Text('${entry.value} (${entry.key})'),
              ),
          ],
          onChanged: busy
              ? null
              : (value) => change(() {
                  unit = value!;
                  verified = false;
                }),
        ),
      ] else
        Text("${p['name']}  ·  ${p['unit']}", style: strong),
      const SizedBox(height: 12),
      edit('Lot'),
      edit('Expiry (YYYY-MM-DD)'),
      Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Text(
          u == 'L'
              ? 'Enter litres. For 250 mL, enter 0.250 L. Prices are per litre.'
              : u == 'kg'
              ? 'Enter kilograms. For 250 g, enter 0.250 kg. Prices are per kilogram.'
              : 'Enter whole units. Prices are per $u.',
          style: hint,
        ),
      ),
      edit('Quantity', number: true, suffix: u),
      Row(
        children: [
          Expanded(child: edit('Cost (₹)', number: true, suffix: '/ $u')),
          const SizedBox(width: 8),
          Expanded(
            child: edit('Selling price (₹)', number: true, suffix: '/ $u'),
          ),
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

  @override
  Widget build(BuildContext context) => PopScope<void>(
    canPop: false,
    onPopInvokedWithResult: (didPop, result) {
      if (didPop || busy) return;
      if (tab != 0) {
        go(0);
      } else {
        unawaited(Device.background());
      }
    },
    child: Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        title: const Row(
          children: [
            Icon(Icons.verified_user_rounded, color: green),
            SizedBox(width: 7),
            Flexible(
              child: Text(
                'ExpiryGuard',
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                  color: ink,
                ),
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: busy ? null : () => work(reload),
            icon: const Icon(Icons.refresh_rounded),
          ),
          IconButton(
            tooltip: 'Sign out',
            onPressed: busy ? null : signOut,
            icon: const Icon(Icons.logout_rounded),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            if (busy && ModalRoute.isCurrentOf(context) != false)
              const LinearProgressIndicator(minHeight: 3),
            if (message.isNotEmpty)
              Material(
                color: bad ? const Color(0xffffebe6) : const Color(0xffe3f2de),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 6,
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          message,
                          style: TextStyle(
                            color: bad ? const Color(0xff912e23) : ink,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      IconButton(
                        tooltip: 'Dismiss',
                        icon: const Icon(Icons.close, size: 18),
                        onPressed: () => change(() => message = ''),
                      ),
                    ],
                  ),
                ),
              ),
            Expanded(
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 600),
                  child: ListView(
                    key: ValueKey(tab),
                    padding: const EdgeInsets.fromLTRB(18, 12, 18, 24),
                    children: switch (tab) {
                      0 => overview(),
                      1 => receiving(),
                      2 => selling(),
                      _ => forecasts(),
                    },
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab,
        onDestinationSelected: busy ? null : go,
        destinations: [
          const NavigationDestination(
            icon: Icon(Icons.notifications_outlined),
            label: 'Alerts',
          ),
          const NavigationDestination(
            icon: Icon(Icons.add_box_outlined),
            label: 'Receive',
          ),
          NavigationDestination(
            icon: Badge.count(
              count: basket.entries.length,
              isLabelVisible: basket.entries.isNotEmpty,
              child: const Icon(Icons.shopping_bag_outlined),
            ),
            label: 'Checkout',
          ),
          const NavigationDestination(
            icon: Icon(Icons.insights_rounded),
            label: 'Forecasts',
          ),
        ],
      ),
    ),
  );
}
