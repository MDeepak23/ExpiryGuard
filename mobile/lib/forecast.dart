part of 'store_app.dart';

extension _ForecastFlow on _Home {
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
    final count = f?['observed'] ?? 0;
    final ready = (f?['values'] as List?)?.isNotEmpty ?? false;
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
    final view = simulateLots(lots, data['today'], units);
    return [
      const Text('Demand forecasts', style: heading),
      gap,
      DropdownButtonFormField<String>(
        key: ValueKey('forecast-${p['sku']}'),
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
      panel([
        Text(
          f == null
              ? (busy ? 'Loading history…' : 'Refresh for sales history')
              : ready
              ? f['model']
              : 'Collecting sales history',
          style: strong,
        ),
        if (f != null) ...[
          smallGap,
          Text(
            'Observed days  $count  ·  Stockout days in last 14  ${f['stockouts14'] ?? '—'}',
            style: hint,
          ),
          if (!ready) ...[
            smallGap,
            LinearProgressIndicator(value: (count / 14).clamp(0.0, 1.0)),
            smallGap,
            const Text(
              'Forecasts need 14 completed in-stock days and at most 3 stockouts in the last 14 days. Today counts after midnight in India.',
              style: hint,
            ),
          ] else ...[
            smallGap,
            Text(
              'Next 7 days · ${qty((f['values'] as List).take(7).fold<num>(0, (n, v) => n + (v as num)), p)} expected sales',
              style: strong,
            ),
            const Text(
              'Includes remaining demand today. After 90 days we use the recent daily average as a rough estimate.',
              style: hint,
            ),
          ],
        ],
      ]),
      gap,
      if (lots.isEmpty) const Text('No sellable batches.'),
      if (lots.isNotEmpty) ...[
        panel([
          const Text('What if daily sales change?', style: strong),
          smallGap,
          const Text(
            'Try a daily rate from now until expiry. This scenario never changes stock or trains the model.',
            style: hint,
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
            ),
          ),
        ], color: const Color(0xffe5f2e6)),
        gap,
        const Text('Stock at expiry', style: heading),
        smallGap,
        const Text(
          'Sales go to the earliest expiry first. The daily target clears this batch and all earlier batches. Sales stop on the expiry date.',
          style: hint,
        ),
        gap,
        for (final (index, b) in lots.indexed) ...[
          batchForecast(b, p, view[index], result),
          gap,
        ],
      ],
    ];
  }

  Widget batchForecast(
    Json b,
    Json p,
    ({int target, int? left}) scenario,
    Json? result,
  ) {
    final record = result == null
        ? null
        : rows(result, 'batches').where((v) => v['id'] == b['id']).firstOrNull;
    final days = daysLeft(data['today'], b['expiry']);
    return panel([
      Text("${b['lot']} · ${b['expiry']}", style: strong),
      smallGap,
      Text(
        "${qty(b['qty'], p)} on hand  ·  $days selling ${days == 1 ? 'day' : 'days'}",
        style: hint,
      ),
      smallGap,
      Text('Target  ${qty(scenario.target, p)} / day', style: strong),
      const Divider(height: 24),
      if (record?['risk'] != null)
        Text(
          "${record?['extended'] == true ? 'Long-range estimate' : 'Forecast'} · ${qty(record!['risk'], p)} left",
          style: strong,
        )
      else
        const Text(
          'No reliable sales estimate yet. Enter a daily rate above to explore a scenario.',
          style: hint,
        ),
      if (scenario.left != null) ...[
        smallGap,
        Text(
          'Scenario · ${qty(scenario.left!, p)} left',
          style: const TextStyle(
            color: green,
            fontWeight: FontWeight.w800,
            fontSize: 18,
          ),
        ),
        Text(
          "${qty(b['qty'] - scenario.left, p)} sold before expiry",
          style: hint,
        ),
      ],
    ]);
  }
}
