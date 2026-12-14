// Generates the OCR and QR test fixtures used by the native capture tests.
// Run: swift scripts/gen-ocr-fixtures.swift src-tauri/tests/fixtures
import AppKit
import CoreImage

let outDir = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "."

func png(_ image: NSImage, _ name: String) {
    guard let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
          let data = rep.representation(using: .png, properties: [:]) else { fatalError("encode \(name)") }
    try! data.write(to: URL(fileURLWithPath: "\(outDir)/\(name).png"))
    print("wrote \(name).png")
}

func textImage(_ lines: [String], size: CGFloat = 30) -> NSImage {
    let font = NSFont.systemFont(ofSize: size)
    let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: NSColor.black]
    let width: CGFloat = 900, lineHeight = size * 1.6
    let height = lineHeight * CGFloat(lines.count) + 40
    let image = NSImage(size: NSSize(width: width, height: height))
    image.lockFocus()
    NSColor.white.setFill(); NSRect(x: 0, y: 0, width: width, height: height).fill()
    for (i, line) in lines.enumerated() {
        (line as NSString).draw(at: NSPoint(x: 20, y: height - 20 - lineHeight * CGFloat(i + 1)), withAttributes: attrs)
    }
    image.unlockFocus()
    return image
}

png(textImage(["Payment failed", "Error 4012: callback signature mismatch", "for invoice INV-2041."]), "ocr-en")
png(textImage(["Pembayaran gagal", "Kesalahan 4012: tanda tangan callback tidak cocok", "untuk faktur INV-2041, silakan coba lagi."]), "ocr-id")

let filter = CIFilter(name: "CIQRCodeGenerator")!
filter.setValue(Data("https://pewit.dev/pay/INV-2041".utf8), forKey: "inputMessage")
filter.setValue("M", forKey: "inputCorrectionLevel")
let qr = filter.outputImage!.transformed(by: CGAffineTransform(scaleX: 8, y: 8))
let rep = NSCIImageRep(ciImage: qr)
let padded = NSImage(size: NSSize(width: rep.size.width + 80, height: rep.size.height + 80))
padded.lockFocus()
NSColor.white.setFill(); NSRect(origin: .zero, size: padded.size).fill()
rep.draw(in: NSRect(x: 40, y: 40, width: rep.size.width, height: rep.size.height))
padded.unlockFocus()
png(padded, "qr-url")
