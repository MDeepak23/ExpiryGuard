part of 'store_app.dart';

extension _ForecastFlow on _Home {
  Future<void> editHistory(Json p) async {
    final last = DateTime.parse(
      "${p['since']}T00:00:00Z",
    ).subtract(const Duration(days: 1)).toIso8601String().substring(0, 10);
    final maxDays = (180 - daysLeft(p['since'], data['today'])).clamp(0, 90);
    final previous = p['prior'] as Json?;
    String draft = ((previous?['values'] ?? []) as List)
        .map((q) => q == null ? 'x' : rawUnits(q, p))
        .join(' ');
    String? issue;
    final totals = await showDialog<List<String?>>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, update) {
          void accept() {
            final tokens = draft.trim().isEmpty
                ? <String>[]
                : draft.trim().split(RegExp(r'\s+'));
            final values = <String?>[];
            try {
              if (tokens.isEmpty || tokens.length > maxDays) {
                throw StoreError('Enter 1 to $maxDays days.');
              }
              for (final t in tokens) {
                if (t.toLowerCase() == 'x') {
                  values.add(null);
                  continue;
                }
                final units = baseUnits(t, p, allowZero: true);
                values.add(rawUnits(units, p));
              }
              if (values.every((v) => v == null)) {
                throw const StoreError('Include at least one in-stock day.');
              }
            } on StoreError catch (e) {
              update(() => issue = e.message);
              return;
            }
            Navigator.pop(ctx, values);
          }

          return AlertDialog(
            scrollable: true,
            title: Text(
              previous == null ? 'Add past sales' : 'Edit past sales',
            ),
            content: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text("${p['name']} · ${p['unit']} per day", style: strong),
                smallGap,
                Text(
                  'Enter actual daily totals, oldest first (up to $maxDays days). The last number is for $last, before the first receipt. Separate days with spaces. Use 0 for no sales and x for out of stock.',
                  style: hint,
                ),
                gap,
                TextFormField(
                  initialValue: draft,
                  minLines: 2,
                  maxLines: 5,
                  autocorrect: false,
                  onChanged: (v) => draft = v,
                  decoration: InputDecoration(
                    labelText: 'Daily totals',
                    errorText: issue,
                    errorMaxLines: 3,
                  ),
                ),
                smallGap,
                const Text(
                  'Only forecasts change. Stock and sales reports stay the same.',
                  style: hint,
                ),
              ],
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: accept,
                child: const Text('Save past sales'),
              ),
            ],
          );
        },
      ),
    );
    if (!mounted || totals == null) return;
    await work(() async {
      await widget.api.call('actions/prior', {
        'sku': p['sku'],
        'previousId': previous?['id'],
        'values': totals,
        'requestId': requestId(),
      });
      if (!mounted) return;
      fields['Daily sales']!.clear();
      await reload();
    });
  }

  List<Widget> forecasts() {
    final products = rows(data, 'products');
    if (products.isEmpty) {
      return [
        const Text('Demand forecasts', style: heading),
        gap,
        const Text('Receive a product to start tracking demand.'),
      ];
    }
    final p = product(data, forecastSku ?? '') ?? products.first;
    final result = plan == null
        ? null
        : rows(plan!, 'results').where((r) => r['sku'] == p['sku']).firstOrNull;
    final f = result?['forecast'] as Json?;
    final lots = activeLots(data, p['sku']);
    final model = (f?['values'] as List?)?.isNotEmpty ?? false;
    final count = f?['observed'] ?? 0;
    final early = f == null || model
        ? null
        : ((result?['starter'] as Json?) ?? earlyFromHistory(data, p, f));
    final local = early == null
        ? null
        : simulateLots(
            lots,
            data['today'],
            early['rate'],
            soldToday: f?['soldToday'] ?? early['soldToday'] ?? 0,
          );
    final rate = read('Daily sales');
    int? units;
    String? error;
    if (rate.isNotEmpty) {
      try {
        units = baseUnits(rate, p, allowZero: true);
      } on StoreError catch (e) {
        error = e.message;
      }
    }
    final example = !model && early == null;
    final scenario = units != null || example;
    final target =
        simulateLots(lots, data['today'], null).lastOrNull?.target ?? 0;
    final daily = units ?? (target * .75).round();
    final view = simulateLots(lots, data['today'], daily);
    final records = {
      if (result != null)
        for (final r in rows(result, 'batches')) r['id']: r,
    };
    final balances = <int?>[
      for (final (i, b) in lots.indexed)
        scenario
            ? view[i].left
            : model
            ? (records[b['id']]?['risk'])
            : (records[b['id']]?['earlyLeft'] ?? local?[i].left),
    ];
    final stock = lots.fold<int>(0, (n, b) => n + (b['qty'] as int));
    final balance = balances.whereType<int>().fold<int>(0, (n, v) => n + v);
    final demand = scenario
        ? List<num>.filled(14, daily)
        : ((model ? f!['values'] : early!['days']) as List).cast<num>();
    final cumulative = <num>[];
    for (final n in demand.take(14)) {
      cumulative.add((cumulative.lastOrNull ?? 0) + n);
    }
    final label = units != null
        ? 'Your scenario'
        : example
        ? 'Planning scenario'
        : model
        ? f!['model'] ?? 'Sales forecast'
        : 'Early estimate';
    final detail = units != null
        ? 'Your rate applies from now and does not change stock.'
        : example
        ? 'No sales history yet. This example uses 75% of the daily target, rounded to your unit.'
        : model
        ? 'Based on completed sales days. Today includes only remaining demand.'
        : early!['source'] == 'today'
        ? 'Today’s sales set the daily rate. Those units are already deducted.'
        : early['rate'] == 0
        ? 'No sales were recorded on the observed days. The estimate leaves all available stock at expiry. Try another rate below.'
        : "Based on ${early['count']} recent in-stock ${early['count'] == 1 ? 'day' : 'days'}. This estimate can change quickly.";
    void setRate(String text) => change(() {
      fields['Daily sales']!.text = text;
    });
    return [
      const Text('Demand forecasts', style: heading),
      gap,
      DropdownButtonFormField<String>(
        key: ValueKey("forecast-${p['sku']}"),
        isExpanded: true,
        initialValue: p['sku'],
        decoration: const InputDecoration(labelText: 'Product'),
        items: [
          for (final v in products)
            DropdownMenuItem<String>(
              value: v['sku'],
              child: Text(
                "${v['name']} · ${v['sku']}",
                overflow: TextOverflow.ellipsis,
              ),
            ),
        ],
        onChanged: (sku) => change(() {
          forecastSku = sku;
          fields['Daily sales']!.clear();
        }),
      ),
      gap,
      if (f == null)
        Text(busy ? 'Loading sales…' : 'Refresh to load sales data.'),
      if (lots.isEmpty) const Text('No sellable batches.'),
      if (lots.isNotEmpty && f != null && balances.every((v) => v != null)) ...[
        panel([
          Text(
            label,
            style: const TextStyle(color: lime, fontWeight: FontWeight.w800),
          ),
          smallGap,
          Text(
            '${qty(balance, p)} left',
            style: const TextStyle(
              color: Colors.white,
              fontWeight: FontWeight.w800,
              fontSize: 26,
              letterSpacing: -.6,
            ),
          ),
          Text(
            scenario
                ? 'At expiry with ${qty(daily, p)} / day'
                : 'At expiry across active batches',
            style: const TextStyle(color: Colors.white),
          ),
          gap,
          LinearProgressIndicator(
            value: (stock - balance) / stock,
            color: lime,
            backgroundColor: Colors.white24,
            borderRadius: BorderRadius.circular(6),
            minHeight: 8,
          ),
          smallGap,
          Text(
            '${qty(stock - balance, p)} projected sales  ·  ${qty(stock, p)} on hand',
            style: const TextStyle(
              color: Colors.white,
              fontWeight: FontWeight.w600,
            ),
          ),
          smallGap,
          Text(detail, style: hint.copyWith(color: Colors.white)),
        ], color: green),
        gap,
        panel([
          const Text('Cumulative demand', style: strong),
          smallGap,
          SizedBox(
            height: 68,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                for (final (i, n) in cumulative.indexed)
                  Expanded(
                    child: Tooltip(
                      message: 'Day ${i + 1} · ${qty(n, p)}',
                      child: Container(
                        margin: const EdgeInsets.symmetric(horizontal: 1.5),
                        height: cumulative.last == 0
                            ? 1
                            : 1 + 65 * n / cumulative.last,
                        decoration: BoxDecoration(
                          color: n == 0
                              ? Colors.black12
                              : i < 7
                              ? green
                              : const Color(0xff83c6a6),
                          borderRadius: BorderRadius.circular(3),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          smallGap,
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            spacing: 10,
            runSpacing: 6,
            children: [
              if (cumulative.length >= 7)
                Text('7 days · ${qty(cumulative[6], p)}', style: strong),
              if (cumulative.length >= 14)
                Text('14 days · ${qty(cumulative[13], p)}', style: strong),
            ],
          ),
          const Divider(height: 24),
          Text('Clear all batches at ${qty(target, p)} / day', style: strong),
          smallGap,
          Wrap(
            spacing: 6,
            children: [
              for (final (title, n) in [
                ('Slower', 75),
                ('Target', 100),
                ('Faster', 125),
              ])
                ActionChip(
                  label: Text(title),
                  onPressed: () =>
                      setRate(rawUnits((target * n / 100).round(), p)),
                ),
            ],
          ),
          gap,
          TextField(
            controller: fields['Daily sales'],
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            onChanged: (_) => change(() {}),
            decoration: InputDecoration(
              labelText: 'Daily sales',
              suffixText: "${p['unit']}/day",
              errorText: error,
              errorMaxLines: 2,
              suffixIcon: rate.isEmpty
                  ? null
                  : IconButton(
                      tooltip: 'Reset rate',
                      onPressed: () => setRate(''),
                      icon: const Icon(Icons.close),
                    ),
            ),
          ),
          if (scenario) ...[
            smallGap,
            const Text(
              'Change the rate to try a different scenario. This does not record a sale.',
              style: hint,
            ),
          ],
        ]),
        gap,
        const Text('Stock at expiry', style: heading),
        smallGap,
        const Text(
          'Earliest expiry first. Each target includes earlier batches. Sales stop at the start of the expiry date.',
          style: hint,
        ),
        gap,
        for (final (i, b) in lots.indexed) ...[
          panel([
            Text("${b['lot']} · ${b['expiry']}", style: strong),
            smallGap,
            Text(
              "${qty(b['qty'], p)} on hand · ${daysLeft(data['today'], b['expiry'])} selling ${daysLeft(data['today'], b['expiry']) == 1 ? 'day' : 'days'}",
              style: hint,
            ),
            Text('Target  ${qty(view[i].target, p)} / day', style: strong),
            smallGap,
            Text(
              '${qty(balances[i]!, p)} left',
              style: strong.copyWith(
                fontSize: 19,
                color: balances[i] == 0 ? green : const Color(0xff9e4b17),
              ),
            ),
            Text(
              "${qty(b['qty'] - balances[i]!, p)} projected sales before expiry",
              style: hint,
            ),
            if (data['role'] == 'manager' &&
                data['supportsPricing'] == true) ...[
              smallGap,
              OutlinedButton.icon(
                icon: const Icon(Icons.sell_outlined),
                label: const Text('Price optimizer'),
                onPressed: busy
                    ? null
                    : () async {
                        final updated = await Navigator.of(context).push<bool>(
                          MaterialPageRoute(
                            builder: (_) => PriceOptimizer(widget.api, b['id']),
                          ),
                        );
                        if (mounted && updated == true) {
                          await work(() async {
                            await reload();
                            if (mounted) {
                              change(() => message = 'Price change saved');
                            }
                          });
                        }
                      },
              ),
            ],
            if (!scenario && model && records[b['id']]?['extended'] == true)
              const Text(
                'Beyond day 90, the estimate uses the average of the last seven in-stock days.',
                style: hint,
              ),
          ]),
          gap,
        ],
      ],
      if (f != null)
        panel([
          Text(
            "$count completed in-stock ${count == 1 ? 'day' : 'days'}",
            style: strong,
          ),
          smallGap,
          LinearProgressIndicator(value: (count / 14).clamp(0.0, 1.0)),
          smallGap,
          Text(
            "${f['stockouts14'] ?? 0} stockout ${f['stockouts14'] == 1 ? 'day' : 'days'} in the last 14. The model needs 14 in-stock days and at most 3 recent stockouts. Today counts after midnight in India.",
            style: hint,
          ),
          if (data['supportsPrior'] == true &&
              data['role'] == 'manager' &&
              p['since'] != null &&
              daysLeft(p['since'], data['today']) < 180) ...[
            smallGap,
            OutlinedButton.icon(
              onPressed: busy ? null : () => editHistory(p),
              icon: const Icon(Icons.history),
              label: Text(
                p['prior'] == null ? 'Add past sales' : 'Edit past sales',
              ),
            ),
          ] else if (!model) ...[
            smallGap,
            const Text(
              'A manager can enter real sales from before tracking began.',
              style: hint,
            ),
          ],
        ]),
    ];
  }
}
