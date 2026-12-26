#if DEBUG
import AppKit
import ControlCore
import SwiftUI

/// Draws the window into a picture, to look at it without a screen:
/// `--snapshot out.png [--dark] [--height 700] [--expand key]… [--message text]
/// [--follow key]`
@MainActor
struct Snapshot {
    private let path: String
    private let arguments: [String]

    init?(arguments: [String]) {
        guard let path = Self.value(of: "--snapshot", in: arguments) else { return nil }
        self.path = path
        self.arguments = arguments
    }

    private static func value(of name: String, in arguments: [String]) -> String? {
        arguments.firstIndex(of: name).flatMap { arguments.indices.contains($0 + 1) ? arguments[$0 + 1] : nil }
    }

    func take() {
        let app = NSApplication.shared
        app.appearance = NSAppearance(named: arguments.contains("--dark") ? .darkAqua : .aqua)
        let model = Model(files: Files(home: Files.home(environment: ProcessInfo.processInfo.environment)), isPinned: true)
        for (index, argument) in arguments.enumerated() where argument == "--expand" {
            model.toggle(arguments[index + 1])
        }
        if let key = Self.value(of: "--follow", in: arguments) {
            model.follow(key)
        }
        if let message = Self.value(of: "--message", in: arguments) {
            model.say(message)
        }
        let height = Self.value(of: "--height", in: arguments).flatMap(Double.init) ?? ControlPanel.size.height
        let panel = ControlPanel(model: model)
        panel.setContentSize(NSSize(width: ControlPanel.size.width, height: height))
        // The frame around the content, for the buttons macOS draws in it.
        guard let view = panel.contentView?.superview else { return }
        view.layoutSubtreeIfNeeded()
        RunLoop.main.run(until: Date() + 0.3)
        // Twice the pixels, sharp on any screen, whatever the one in use has.
        let size = view.bounds.size
        guard let picture = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: Int(size.width) * 2, pixelsHigh: Int(size.height) * 2,
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
            colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
        ) else { return }
        picture.size = size
        view.cacheDisplay(in: view.bounds, to: picture)
        try? picture.representation(using: .png, properties: [:])?.write(to: URL(filePath: path))
    }
}
#endif
