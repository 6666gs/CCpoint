import Carbon.HIToolbox

/// A key combination that works in every app. Carbon's is the one way to have
/// it that needs no permission to watch the keyboard.
@MainActor
final class HotKey {
    static let name = "⌃⌥C"

    private let action: () -> Void
    private var key: EventHotKeyRef?
    private var handler: EventHandlerRef?

    /// Nil where another program already holds the combination.
    init?(action: @escaping () -> Void) {
        self.action = action
        var pressed = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        let installed = InstallEventHandler(
            GetApplicationEventTarget(),
            { _, _, context in
                guard let context else { return OSStatus(eventNotHandledErr) }
                MainActor.assumeIsolated { Unmanaged<HotKey>.fromOpaque(context).takeUnretainedValue().action() }
                return noErr
            },
            1, &pressed, Unmanaged.passUnretained(self).toOpaque(), &handler
        )
        let signature = OSType(0x4343_5054) // CCPT
        let registered = RegisterEventHotKey(
            UInt32(kVK_ANSI_C), UInt32(controlKey | optionKey), EventHotKeyID(signature: signature, id: 1),
            GetApplicationEventTarget(), OptionBits(kEventHotKeyExclusive), &key
        )
        guard installed == noErr, registered == noErr else {
            if let handler { RemoveEventHandler(handler) }
            return nil
        }
    }
}
