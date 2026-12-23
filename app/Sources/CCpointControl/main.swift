import AppKit

#if DEBUG
if let snapshot = Snapshot(arguments: CommandLine.arguments) {
    snapshot.take()
    exit(0)
}
#endif

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
