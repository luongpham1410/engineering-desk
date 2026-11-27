// 开发用的 Mac 上没有 PyMuPDF 时，pdf_tools.py 用这个脚本把 PDF 的每一页画成 PNG（只用系统自带的 PDFKit）。
// Windows 主机不会用到它。用法：mac_pdf render <pdf> <输出目录> <最大宽度> ｜ mac_pdf info <pdf>
import Foundation
import PDFKit
import AppKit

func fail(_ text: String) -> Never { FileHandle.standardError.write((text + "\n").data(using: .utf8)!); exit(1) }
let args = CommandLine.arguments
guard args.count >= 3, let doc = PDFDocument(url: URL(fileURLWithPath: args[2])) else { fail("无法打开 PDF。") }
var sizes: [[String: Any]] = []
let rendering = args[1] == "render"
let maxWidth = args.count > 4 ? (Double(args[4]) ?? 2000) : 2000
if rendering { try? FileManager.default.createDirectory(atPath: args[3], withIntermediateDirectories: true) }
for index in 0..<doc.pageCount {
    guard let page = doc.page(at: index) else { continue }
    let box = page.bounds(for: .mediaBox)
    let turned = page.rotation % 180 != 0
    let width = Double(turned ? box.height : box.width), height = Double(turned ? box.width : box.height)
    var entry: [String: Any] = ["width": (width * 100).rounded() / 100, "height": (height * 100).rounded() / 100]
    if rendering {
        let scale = min(maxWidth / width, 2.2)
        let pw = Int((width * scale).rounded()), ph = Int((height * scale).rounded())
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pw, pixelsHigh: ph, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
              let context = NSGraphicsContext(bitmapImageRep: rep) else { fail("无法创建画布。") }
        let cg = context.cgContext
        cg.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        cg.fill(CGRect(x: 0, y: 0, width: pw, height: ph))
        cg.scaleBy(x: CGFloat(scale), y: CGFloat(scale))
        page.draw(with: .mediaBox, to: cg)
        guard let png = rep.representation(using: .png, properties: [:]) else { fail("无法写出图片。") }
        let name = String(format: "page-%04d.png", index + 1)
        do { try png.write(to: URL(fileURLWithPath: args[3]).appendingPathComponent(name)) } catch { fail("无法写出图片：\(error.localizedDescription)") }
        entry["px"] = [pw, ph]
    }
    sizes.append(entry)
}
let out = try! JSONSerialization.data(withJSONObject: ["pages": sizes.count, "sizes": sizes])
print(String(data: out, encoding: .utf8)!)
