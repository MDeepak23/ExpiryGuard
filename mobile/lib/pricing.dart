part of 'store_app.dart';

class PriceOptimizer extends StatefulWidget {
  const PriceOptimizer(this.api, this.batchId, {super.key});
  final StoreApi api;
  final String batchId;
  @override
  State<PriceOptimizer> createState() => _PriceOptimizerState();
}

class _PriceOptimizerState extends State<PriceOptimizer> {
  final minimum = TextEditingController(),
      daily = TextEditingController(),
      lift = TextEditingController();
  Json? review;
  int? selected;
  String error = '';
  bool busy = false, changed = false, confirming = false;
  String? priorKey, priorId;

  @override
  void initState() {
    super.initState();
    unawaited(compare());
  }

  @override
  void dispose() {
    for (final c in [minimum, daily, lift]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> compare() async {
    setState(() {
      busy = true;
      error = '';
      confirming = false;
    });
    try {
      final v = await widget.api.call('pricing', {
        'batchId': widget.batchId,
        'minimum': minimum.text.trim(),
        'daily': daily.text.trim(),
        'lift': lift.text.trim(),
      });
      if (!mounted) return;
      minimum.text = v['minimum'].toString();
      setState(() {
        review = v;
        selected = v['suggestion'] ?? v['active'];
        changed = false;
      });
    } catch (e) {
      if (mounted) setState(() => error = errorText(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> approve(Json v, Json row) async {
    if (!confirming) {
      setState(() => confirming = true);
      return;
    }
    final payload = {
      'batchId': widget.batchId,
      'percent': row['percent'],
      'expectedRev': v['rev'],
      'expectedDay': v['today'],
      'minimum': v['minimum'],
    };
    final key = payload.toString();
    if (priorKey != key) {
      priorKey = key;
      priorId = requestId();
    }
    setState(() {
      busy = true;
      error = '';
    });
    try {
      await widget.api.call('actions/price', {
        ...payload,
        'requestId': priorId,
      });
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted) {
        setState(() {
          error = errorText(e);
          busy = false;
          confirming = false;
          if (e is StoreError && e.status == 409) changed = true;
        });
      }
    }
  }

  Widget number(String label, TextEditingController c, String placeholder) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextField(
          controller: c,
          enabled: !busy,
          onChanged: (_) => setState(() {
            changed = true;
            confirming = false;
          }),
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(
            labelText: label,
            hintText: placeholder,
            floatingLabelBehavior: FloatingLabelBehavior.always,
          ),
        ),
      );
  Widget line(String a, String b) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Row(
      children: [
        Expanded(child: Text(a, style: hint)),
        const SizedBox(width: 8),
        Flexible(
          child: Text(b, textAlign: TextAlign.end, style: strong),
        ),
      ],
    ),
  );
  @override
  Widget build(BuildContext context) {
    final v = review;
    final options = v == null ? <Json>[] : rows(v, 'rows');
    final r = options.where((o) => o['percent'] == selected).firstOrNull;
    String q(num n) => unitsLabel(n, v!['unit']);
    return Scaffold(
      appBar: AppBar(title: const Text('Price optimizer')),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (busy) const LinearProgressIndicator(),
              if (v == null && !busy) ...[
                Text(error),
                gap,
                OutlinedButton(
                  onPressed: compare,
                  child: const Text('Try again'),
                ),
              ],
              if (v != null && r != null) ...[
                Text("${v['sku']} · ${v['lot']}", style: heading),
                smallGap,
                Text(
                  "${q(v['qty'])} on hand · Expires ${v['expiry']}",
                  style: hint,
                ),
                gap,
                panel([
                  line('Original / ${v["unit"]}', money(v['list'])),
                  line('Cost / ${v["unit"]}', money(v['cost'])),
                  line(
                    'Current / ${v["unit"]}',
                    "${money(v['price'])} ( ${v['active']}% off )",
                  ),
                  const Divider(),
                  Text(
                    "Actual sales since ${v['current']['since']}",
                    style: strong,
                  ),
                  smallGap,
                  Text(
                    "${q(v['current']['sold'])} sold · ${money(v['current']['revenue'])} revenue",
                  ),
                  Text(
                    "${money(v['current']['profit'])} gross profit at the current price",
                    style: hint,
                  ),
                ]),
                gap,
                Text("Clear stock at ${q(v['target'])} / day", style: strong),
                Text(
                  'The target includes earlier batches. Compare one lot at a time.',
                  style: hint,
                ),
                gap,
                number('Minimum gross margin (%)', minimum, '10'),
                number(
                  "Daily sales (${v['unit']})",
                  daily,
                  'Use the current forecast',
                ),
                number(
                  'Extra demand per 5% off (%)',
                  lift,
                  'Automatic · ${v["lift"]}%',
                ),
                OutlinedButton(
                  onPressed: busy ? null : compare,
                  child: const Text('Compare prices'),
                ),
                if (error.isNotEmpty)
                  Text(error, style: const TextStyle(color: Colors.red)),
                if (changed)
                  const Text(
                    'Tap Compare prices to update the estimates.',
                    style: hint,
                  )
                else ...[
                  gap,
                  Text("${v['source']} · ${v['response']}", style: strong),
                  Text(
                    "${v['lift']}% extra demand per five discount points. ${v['manualLift'] == true
                        ? 'This is a what-if scenario.'
                        : v['measured'] == null
                        ? 'Too few comparable days. No extra demand assumed.'
                        : 'Observed differences can have other causes.'}",
                    style: hint,
                  ),
                  smallGap,
                  Text(v['advice'], style: strong),
                  gap,
                  const Text('Projected sales before expiry', style: strong),
                  smallGap,
                  for (final o in options)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 7),
                      child: Material(
                        color: selected == o['percent'] ? green : Colors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                          side: const BorderSide(color: Color(0xffdfe9e3)),
                        ),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(14),
                          onTap: busy
                              ? null
                              : () => setState(() {
                                  selected = o['percent'];
                                  confirming = false;
                                }),
                          child: Padding(
                            padding: const EdgeInsets.all(13),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  "${o['percent']}% off · ${money(o['price'])}${o['percent'] == v['active'] ? '  Current' : ''}${o['blocked'] != null ? '  Blocked' : ''}",
                                  style: strong.copyWith(
                                    color: selected == o['percent']
                                        ? Colors.white
                                        : ink,
                                  ),
                                ),
                                Text(
                                  "${q(o['sold'])} sold · ${q(o['left'])} left · ${o['margin']}% margin",
                                  style: hint.copyWith(
                                    color: selected == o['percent']
                                        ? Colors.white
                                        : muted,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  gap,
                  panel([
                    Text(
                      "${r['percent']}% off · ${money(r['price'])} per ${v['unit']}",
                      style: strong,
                    ),
                    line('Profit per unit', money(r['unitProfit'])),
                    line('Projected revenue', money(r['revenue'])),
                    line('Projected gross profit', money(r['profit'])),
                    line('If leftovers are discarded', money(r['afterWaste'])),
                    const Divider(),
                    Text(
                      "Actual sales at ${money(r['price'])} across this lot’s history",
                      style: hint,
                    ),
                    line(q(r['actual']['sold']), money(r['actual']['revenue'])),
                    gap,
                    if (r['blocked'] != null)
                      Text(
                        r['blocked'],
                        style: const TextStyle(color: Colors.red),
                      )
                    else if (r['price'] == v['price'])
                      const Text('This price is already active.', style: hint)
                    else ...[
                      if (confirming)
                        Text(
                          "Change lot ${v['lot']} from ${money(v['price'])} to ${money(r['price'])}? Stock changes only at checkout.",
                        ),
                      FilledButton(
                        onPressed: busy ? null : () => approve(v, r),
                        child: Text(
                          confirming ? 'Confirm price' : 'Review price',
                        ),
                      ),
                    ],
                  ]),
                ],
              ],
            ],
          ),
        ),
      ),
    );
  }
}
