part of 'store_app.dart';

extension _CheckoutFlow on _Home {
  void resetSelection([String code = '']) {
    sku = code;
    batch = '';
    scanExpiry = null;
    fields['Printed lot']!.clear();
    fields['Sale quantity']!.clear();
    fields['Barcode or SKU']!.text = code;
    message = '';
  }

  Future<void> pickSale(ImageSource source, {bool lotOnly = false}) async {
    final original = sku;
    final originalExpiry = lotOnly ? scanExpiry : null;
    // An unsuccessful second scan must never leave an old batch selected.
    change(() => resetSelection(lotOnly ? original : ''));
    final image = await widget.capture(source);
    if (image == null || !mounted) return;
    if (image.ambiguous) {
      throw const StoreError(
        'More than one barcode found. Scan one product at a time.',
      );
    }
    if (lotOnly && image.code != null && cleanCode(image.code!) != original) {
      change(() => resetSelection());
      throw const StoreError(
        'Different product on this label. Scan the product again.',
      );
    }
    final code = lotOnly ? original : cleanCode(image.code ?? '');
    if (lotOnly && image.fields.lot == null) {
      throw const StoreError(
        'Lot unreadable. Enter the lot printed on the pack.',
      );
    }
    final expiry = image.fields.expiry;
    if (originalExpiry != null && expiry != null && originalExpiry != expiry) {
      change(() => resetSelection());
      throw const StoreError(
        'The two scans show different expiry dates. Scan the product again.',
      );
    }
    await lookup(code, image.fields.lot, expiry ?? originalExpiry);
  }

  Future<void> lookup(String code, String? lot, String? expiry) async {
    final k = cleanCode(code);
    change(() => resetSelection());
    await refresh();
    if (!mounted) return;
    final b = matchLot(data, k, lot, expiry: expiry);
    change(() {
      sku = k;
      scanExpiry = expiry;
      fields['Barcode or SKU']!.text = k;
      if (b == null) {
        message = eligible.isEmpty
            ? 'No sellable batches.'
            : 'Product found. Match the printed lot before adding.';
      } else {
        chooseLot(b);
        message = 'Batch ${b['lot']} matched. Check the physical pack.';
      }
    });
  }

  void chooseLot(Json b) {
    batch = b['id'];
    fields['Printed lot']!.text = b['lot'];
    if (!fractional(product(data, sku)?['unit'])) {
      fields['Sale quantity']!.text = '1';
    }
  }

  void addItem(Json p, Json b) {
    try {
      basket.add(data, p, b, read('Sale quantity'));
      FocusScope.of(context).unfocus();
      change(() {
        resetSelection();
        bad = false;
        message = '${p['name']} added. Review the cart to finish.';
      });
    } on StoreError catch (e) {
      change(() {
        bad = true;
        message = e.message;
      });
    }
  }

  Future<void> reviewCart() async {
    if (basket.entries.isEmpty) return;
    final items = basket.entries.values.map((e) => e.request).toList();
    final multi = items.length > 1;
    final Json payload = multi ? {'items': items} : items.single;
    final quote = await widget.api.call(
      multi ? 'cart/quote' : 'quote',
      payload,
    );
    final sales = multi ? rows(quote, 'sales') : [quote];
    if (!mounted) return;
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Review sale'),
        content: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              for (final s in sales)
                for (final b in rows(s, 'lines')) ...[
                  Text(product(data, s['sku'])!['name'], style: strong),
                  Text("Lot ${b['lot']}  ·  ${b['expiry']}", style: hint),
                  Text(
                    "${qty(b['qty'], product(data, s['sku'])!)}  ×  ${money(b['rate'])}  =  ${money(b['value'])}",
                  ),
                  const Divider(height: 22),
                ],
              Text("Total ${money(quote['total'])}", style: heading),
              smallGap,
              if (quote['total'] != basket.total)
                const Text(
                  'A price changed. Check the new total.',
                  style: TextStyle(color: Colors.deepOrange),
                ),
              const Text(
                'Check the lot numbers and quantities against the items in hand. Stock changes only when you confirm.',
                style: hint,
              ),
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
    if (confirm == true && mounted) {
      pendingSale = {
        ...payload,
        'requestId': requestId(),
        'confirmation': quote['confirmation'],
      };
      pendingAction = multi ? 'cart' : 'sale';
      await finishSale();
    }
  }

  Future<void> finishSale() async {
    try {
      await widget.api.call('actions/$pendingAction', pendingSale!);
    } on StoreError catch (e) {
      if (e.status != null && e.status! < 500) {
        pendingSale = null;
        pendingAction = null;
      }
      rethrow;
    }
    if (!mounted) return;
    final sold = basket.entries.values.toList();
    change(() {
      pendingAction = null;
      pendingSale = null;
      basket.entries.clear();
      resetSelection();
      plan = null;
      message = 'Sale recorded.';
    });
    try {
      await refresh();
      if (!mounted) return;
      final last = rows(
        data,
        'batches',
      ).where((v) => v['id'] == sold.last.b['id']).firstOrNull;
      if (last != null) {
        change(
          () => message =
              "Sale recorded. ${last['lot']} · ${qty(last['qty'], sold.last.p)} left.",
        );
      }
    } on StoreError catch (e) {
      if (e.status == 401) rethrow;
      change(() => message = 'Sale saved. Refresh to view the latest stock.');
    }
  }

  List<Widget> selling() {
    final p = product(data, sku);
    final active = eligible;
    final chosen = active.where((b) => b['id'] == batch).firstOrNull;
    final total = active.fold<int>(0, (n, b) => n + (b['qty'] as int));
    final locked = pendingSale != null;
    return [
      const Text('Checkout', style: heading),
      smallGap,
      if (locked) ...[
        panel([
          const Text('Waiting for a receipt', style: strong),
          smallGap,
          const Text(
            'The server may have saved this sale. Retry the same confirmation to check it without charging twice.',
            style: hint,
          ),
          gap,
          FilledButton(
            onPressed: busy ? null : () => work(finishSale),
            child: const Text('Retry confirmation'),
          ),
        ], color: const Color(0xffffefc7)),
        gap,
      ],
      if (!locked) ...[
        const Text(
          'Check the barcode and the lot printed on the pack.',
          style: hint,
        ),
        gap,
        Row(
          children: [
            Expanded(
              child: FilledButton.icon(
                onPressed: busy
                    ? null
                    : () => work(() => pickSale(ImageSource.camera)),
                icon: const Icon(Icons.qr_code_scanner_rounded),
                label: const Text('Scan to sell'),
              ),
            ),
            const SizedBox(width: 10),
            IconButton.filledTonal(
              tooltip: 'Scan a photo',
              icon: const Icon(Icons.photo_library_outlined),
              onPressed: busy
                  ? null
                  : () => work(() => pickSale(ImageSource.gallery)),
            ),
          ],
        ),
        gap,
        DropdownButtonFormField<String>(
          key: ValueKey('product-$sku'),
          isExpanded: true,
          initialValue: p == null ? null : sku,
          decoration: const InputDecoration(labelText: 'Product'),
          items: [
            for (final v in rows(data, 'products'))
              DropdownMenuItem<String>(
                value: v['sku'],
                child: Text(
                  "${v['name']} • ${v['sku']}",
                  overflow: TextOverflow.ellipsis,
                ),
              ),
          ],
          onChanged: busy ? null : (s) => change(() => resetSelection(s ?? '')),
        ),
        if (p == null) ...[
          ExpansionTile(
            tilePadding: EdgeInsets.zero,
            title: const Text('Enter barcode and lot manually', style: strong),
            children: [
              edit('Barcode or SKU'),
              edit('Printed lot'),
              OutlinedButton(
                onPressed: busy
                    ? null
                    : () => work(
                        () => lookup(
                          read('Barcode or SKU'),
                          read('Printed lot'),
                          null,
                        ),
                      ),
                child: const Text('Find in store'),
              ),
              smallGap,
            ],
          ),
        ] else ...[
          gap,
          panel([
            Text(p['name'], style: heading),
            Text(
              '${qty(total, p)} available · ${active.length} active ${active.length == 1 ? 'batch' : 'batches'}',
              style: hint,
            ),
            if (active.isEmpty) ...[
              smallGap,
              const Text('No sellable batches.'),
            ],
            if (active.isNotEmpty) ...[
              gap,
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: fields['Printed lot'],
                      enabled: !busy,
                      decoration: const InputDecoration(
                        labelText: 'Printed lot',
                      ),
                      onChanged: (_) => change(() => batch = ''),
                    ),
                  ),
                  IconButton(
                    tooltip: 'Scan printed lot',
                    onPressed: busy
                        ? null
                        : () => work(
                            () => pickSale(ImageSource.camera, lotOnly: true),
                          ),
                    icon: const Icon(Icons.document_scanner_outlined),
                  ),
                  TextButton(
                    onPressed: busy
                        ? null
                        : () => work(
                            () => lookup(sku, read('Printed lot'), scanExpiry),
                          ),
                    child: const Text('Find'),
                  ),
                ],
              ),
              smallGap,
              for (final b in active)
                ListTile(
                  selected: batch == b['id'],
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(
                    batch == b['id']
                        ? Icons.check_circle
                        : Icons.radio_button_unchecked,
                  ),
                  title: Text(
                    "${b['lot']} · ${qty(b['qty'], p)}",
                    style: strong,
                  ),
                  subtitle: Text(
                    "${b['expiry']}  ·  ${money(b['rate'])} / ${p['unit']}",
                  ),
                  onTap: busy
                      ? null
                      : () => change(() {
                          if (scanExpiry != null && scanExpiry != b['expiry']) {
                            batch = '';
                            message =
                                'Expiry differs from the scanned label. Rescan the pack.';
                            bad = true;
                            return;
                          }
                          chooseLot(b);
                          message = '';
                          bad = false;
                        }),
                ),
              if (chosen != null) ...[
                smallGap,
                edit('Sale quantity', number: true, suffix: p['unit']),
                FilledButton.icon(
                  onPressed: busy ? null : () => addItem(p, chosen),
                  icon: const Icon(Icons.add_shopping_cart),
                  label: const Text('Add to cart'),
                ),
              ],
            ],
          ]),
        ],
      ],
      gap,
      panel([
        Text('Cart (${basket.entries.length})', style: heading),
        smallGap,
        if (basket.entries.isEmpty)
          const Text(
            'Add a batch to review a sale. Removing an item here will not change stock.',
            style: hint,
          ),
        for (final line in basket.entries.values) ...[
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(line.p['name'], style: strong),
                    Text(
                      "${line.b['lot']} · ${qty(line.units, line.p)}",
                      style: hint,
                    ),
                  ],
                ),
              ),
              Text(money(line.value), style: strong),
              IconButton(
                tooltip: "Remove ${line.b['lot']}",
                onPressed: busy || locked
                    ? null
                    : () => change(() {
                        basket.entries.remove(line.b['id']);
                        message = 'Item removed. Stock unchanged.';
                        bad = false;
                      }),
                icon: const Icon(Icons.remove_circle_outline),
              ),
            ],
          ),
          const Divider(),
        ],
        if (basket.entries.isNotEmpty && !locked) ...[
          Text('Estimated total  ${money(basket.total)}', style: strong),
          gap,
          FilledButton(
            onPressed: busy ? null : () => work(reviewCart),
            child: const Text('Review sale'),
          ),
        ],
      ]),
    ];
  }
}
