// 用 macOS 自带的 Vision 框架识别图里的条码，打印内容（自查用，不参与构建）。
// 用法：swift samples/src/check_barcodes.swift samples/images/s08_label_flat.png samples/images/s09_label_handwriting.png
import Foundation
import Vision

for path in CommandLine.arguments.dropFirst() {
    let request = VNDetectBarcodesRequest()
    let handler = VNImageRequestHandler(url: URL(fileURLWithPath: path), options: [:])
    try handler.perform([request])
    let found = (request.results ?? []).map { "\($0.symbology.rawValue): \($0.payloadStringValue ?? "?")" }
    print("\((path as NSString).lastPathComponent)\t\(found.isEmpty ? "未识别到条码" : found.joined(separator: "; "))")
}
