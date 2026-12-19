import 'package:image_picker/image_picker.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:google_mlkit_barcode_scanning/google_mlkit_barcode_scanning.dart';
import 'label.dart';

class ScanResult {
  ScanResult(this.code, this.text, {this.ambiguous = false})
    : fields = LabelReading.parse(text);
  final bool ambiguous;
  final String? code;
  final String text;
  final LabelReading fields;
}

Future<ScanResult?> scan(ImageSource source) async {
  final file = await ImagePicker().pickImage(
    source: source,
    maxWidth: 2400,
    imageQuality: 95,
    requestFullMetadata: false,
  );
  if (file == null) {
    return null;
  }
  final input = InputImage.fromFilePath(file.path);
  final text = TextRecognizer(), barcode = BarcodeScanner();
  try {
    final reading = await text.processImage(input);
    final codes = (await barcode.processImage(input))
        .map((b) => b.rawValue)
        .whereType<String>()
        .where((s) => RegExp(r'^[A-Za-z0-9][A-Za-z0-9./_-]{0,39}$').hasMatch(s))
        .toSet();
    return ScanResult(
      codes.length == 1 ? codes.first : null,
      reading.text,
      ambiguous: codes.length > 1,
    );
  } finally {
    await Future.wait([text.close(), barcode.close()]);
  }
}
