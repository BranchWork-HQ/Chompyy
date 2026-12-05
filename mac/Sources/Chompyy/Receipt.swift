import SwiftUI
import AppKit

/// `chompyy receipt --json` (cli/src/receipt.ts): the week as a bake-sale receipt. Counts, tokens and dollars only.
struct BakeReceipt: Decodable {
    struct Line: Decodable, Hashable { let label: String; let qty: String; let amount: String }
    let from: String
    let to: String
    let lines: [Line]
    let total: String
    let footer: String

    var range: String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "MMM d"
        let d = { (s: String) in ISO8601DateFormatter.withFractions.date(from: s) ?? ISO8601DateFormatter().date(from: s) }
        guard let a = d(from), let b = d(to) else { return "" }
        return "\(f.string(from: a)) – \(f.string(from: b))"
    }
}

/// A paper till receipt with a torn, zigzag bottom edge. Same look by day and night: it's a piece of paper.
struct ReceiptPaper: View {
    let receipt: BakeReceipt
    private let ink = Color(red: 0.22, green: 0.17, blue: 0.13)
    private let paper = Color(red: 1.0, green: 0.99, blue: 0.95)

    var body: some View {
        VStack(spacing: 10) {
            CookieView(left: 0.8, size: 34)
            Text("CHOMPYY BAKE SALE").font(.system(.headline, design: .monospaced).weight(.bold))
            Text(receipt.range).font(.system(.caption, design: .monospaced))
            dashes
            ForEach(receipt.lines, id: \.self) { l in
                HStack(alignment: .firstTextBaseline) {
                    Text(l.qty.isEmpty ? l.label : "\(l.label) \(l.qty)").fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 8)
                    Text(l.amount)
                }
                .font(.system(.callout, design: .monospaced))
            }
            dashes
            HStack {
                Text("WORK DONE").fontWeight(.bold)
                Spacer()
                Text(receipt.total).fontWeight(.bold)
            }
            .font(.system(.body, design: .monospaced))
            Text("API value of the week's away runs").font(.system(.caption2, design: .monospaced)).opacity(0.7).fixedSize(horizontal: false, vertical: true)
            Text(receipt.footer).font(.system(.caption, design: .monospaced)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).padding(.top, 6)
            Text("branchwork-hq.github.io/Chompyy").font(.system(.caption2, design: .monospaced)).opacity(0.6)
        }
        .foregroundStyle(ink)
        .padding(.horizontal, 22)
        .padding(.top, 20)
        .padding(.bottom, 30)
        .frame(width: 320)
        // Take the full height it needs: a popover would otherwise squeeze the last lines into "…".
        .fixedSize(horizontal: false, vertical: true)
        .background { TornEdge().fill(paper).shadow(color: .black.opacity(0.15), radius: 6, y: 3) }
        .environment(\.colorScheme, .light)
    }

    private var dashes: some View {
        Text(String(repeating: "-", count: 34)).font(.system(.caption, design: .monospaced)).lineLimit(1).opacity(0.6)
    }

    /// A rectangle whose bottom is torn off in a zigzag.
    struct TornEdge: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            let tooth: CGFloat = 10, depth: CGFloat = 6
            p.move(to: CGPoint(x: r.minX, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - depth))
            var x = r.maxX
            var down = true
            while x > r.minX {
                x = max(r.minX, x - tooth / 2)
                p.addLine(to: CGPoint(x: x, y: down ? r.maxY : r.maxY - depth))
                down.toggle()
            }
            p.closeSubpath()
            return p
        }
    }
}

/// The sidebar's "Bake-sale receipt": the receipt, with Copy picture to paste it anywhere.
struct ReceiptSheet: View {
    @State private var receipt: BakeReceipt?
    @State private var copied = false

    var body: some View {
        VStack(spacing: 14) {
            if let receipt {
                ReceiptPaper(receipt: receipt)
                HStack {
                    Text("No card, project or file names on it.").font(.caption).foregroundStyle(.secondary)
                    Spacer()
                    Button(copied ? "Copied" : "Copy picture") { copy(receipt) }
                        .buttonStyle(.borderedProminent).tint(Brand.doughEdge)
                }
            } else {
                ProgressView().frame(width: 320, height: 300)
            }
        }
        .padding(18)
        .task {
            if let r = try? await Task.detached(operation: { try CLI.run(["receipt", "--json"]) }).value, r.ok {
                receipt = try? JSONDecoder().decode(BakeReceipt.self, from: Data(r.out.utf8))
            }
        }
    }

    @MainActor private func copy(_ r: BakeReceipt) {
        let renderer = ImageRenderer(content: ReceiptPaper(receipt: r).padding(16))
        renderer.scale = 2
        guard let image = renderer.nsImage else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.writeObjects([image])
        copied = true
    }
}

/// CHOMPYY_RENDER_RECEIPT=<png> with CHOMPYY_RENDER_STATE=<`chompyy receipt --json` file>.
@MainActor
func renderReceiptSheet(to path: String, json: String) {
    guard let data = FileManager.default.contents(atPath: json),
          let r = try? JSONDecoder().decode(BakeReceipt.self, from: data) else { return }
    let renderer = ImageRenderer(content: ReceiptPaper(receipt: r).padding(24).background(Color(red: 0.13, green: 0.12, blue: 0.11)))
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
