/// Suggest only a complete printed date. The employee must verify the label.
class LabelReading {
  const LabelReading(this.lot, this.expiry);
  final String? lot, expiry;
  static String? iso(int y, int m, int d) {
    final dt = DateTime.utc(y, m, d);
    if (y < 2000 || y > 2099 || dt.year != y || dt.month != m || dt.day != d) {
      return null;
    }
    return dt.toIso8601String().substring(0, 10);
  }

  factory LabelReading.parse(String source) {
    final raw = source.toUpperCase();
    final lots = RegExp(
      r'\b(?:BATCH|LOT)(?:[ ]*(?:NO\.?|ID))?[ ]*[:#.-]?[ ]*([A-Z0-9][A-Z0-9./_-]{0,39})\b',
    ).allMatches(raw).map((m) => m[1]!).where((s) => s != 'NO' && s != 'ID').toSet();
    final lot = lots.length == 1 ? lots.single : null;
    final matches = RegExp(
      r'\b(?:EXPIRY|EXPIRATION|EXP|USE\s*BY|BEST\s*BEFORE|BBE?)\b[ .:#-]*(?:DATE[ .:#-]*)?(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})\b',
    ).allMatches(raw);
    final dates = <String>{};
    for (final r in matches) {
      final a = int.parse(r[1]!), b = int.parse(r[2]!), c = int.parse(r[3]!);
      final s = r[1]!.length == 4
          ? iso(a, b, c)
          : r[3]!.length == 4 && (a > 12 || a == b)
          ? iso(c, b, a)
          : null;
      if (s == null) {
        return LabelReading(lot, null);
      }
      dates.add(s);
    }
    return LabelReading(lot, dates.length == 1 ? dates.first : null);
  }
}
