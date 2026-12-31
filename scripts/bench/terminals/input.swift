// Post keys, wheel notches and drags to the benchmark window's process.
// Nothing enters the global event queue, so the pointer never moves.
import AppKit
import Foundation

/// The phases in the order they run. IDs count one calibration marker and
/// then every input of a phase, as in the probe's input.rs.
struct InputPlan {
    enum Kind: String { case keys, lone, wheel, drag }

    // A host may treat the first 250 ms after a key differently. Quick inputs
    // stay well inside that time and lone keys well outside it.
    private static let settle = 400

    let phases: [Kind]
    private let size: Int
    private let pointer: Pointer

    init(_ names: String, count: Int, pointer: Pointer) throws {
        phases = try names.split(separator: ",").map { name in
            guard let kind = Kind(rawValue: String(name.prefix { $0 != "-" })) else {
                throw Problem("Unknown input phase \(name)")
            }
            return kind
        }
        guard !phases.isEmpty else { throw Problem("Expected an input phase") }
        size = count + 1
        self.pointer = pointer
    }

    func kind(of id: Int) -> Kind { phases[id / size] }
    func isCalibration(_ id: Int) -> Bool { id % size == 0 }
    func isLast(_ id: Int) -> Bool { id % size == size - 1 }

    /// Milliseconds from seeing marker `id` to the next input.
    func delay(after id: Int) -> Int {
        let index = id % size
        if index == 0 { return Self.settle }
        return kind(of: id) == .lone ? 300 + (index * 73) % 131 : 47 + (index * 73) % 41
    }

    /// Post the input that asks for marker `id`. Returns the time just before it left.
    func post(_ id: Int) -> UInt64? {
        let isOdd = id % size % 2 == 1
        switch kind(of: id) {
        case .keys, .lone: return Self.key(pointer.pid)
        case .wheel:
            let event = CGEvent(scrollWheelEvent2Source: nil, units: .line, wheelCount: 1,
                                wheel1: isOdd ? 1 : -1, wheel2: 0, wheel3: 0)
            return pointer.send(event, x: 0.5)
        case .drag: return pointer.mouse(.leftMouseDragged, x: isOdd ? 0.35 : 0.65)
        }
    }

    /// Hold or release the button around a phase of drags.
    func hold(_ isDown: Bool) -> Bool {
        pointer.hold(isDown)
    }

    static func key(_ pid: pid_t) -> UInt64? {
        guard let down = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: true),
              let up = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: false) else {
            return nil
        }
        down.flags = []
        up.flags = []
        let at = mach_absolute_time()
        down.postToPid(pid)
        up.postToPid(pid)
        return at
    }
}
