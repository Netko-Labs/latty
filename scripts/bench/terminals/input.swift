// Post keys, wheel notches and drags to the benchmark window's process.
// Nothing enters the global event queue, so the pointer never moves.
import AppKit
import Foundation

struct Problem: Error, CustomStringConvertible {
    let description: String
    init(_ description: String) { self.description = description }
}

/// The phases in the order they run. IDs count one calibration marker and
/// then every input of a phase, as in the probe's input.rs.
struct InputPlan {
    enum Kind: String { case keys, lone, wheel, drag }

    // A host may treat the first 250 ms after a key differently. Quick inputs
    // stay well inside that time and lone keys well outside it.
    private static let settle = 400
    // AppKit finds a mouse event's window by this field, and drops the event
    // without it. The public CGEventField names do not include it.
    private static let windowField = CGEventField(rawValue: 51)
    private typealias SetLocation = @convention(c) (CGEvent, CGPoint) -> Void

    let phases: [Kind]
    private let size: Int
    private let pid: pid_t
    private let window: Int64
    private let frame: CGRect
    private let setLocation: SetLocation
    private let windowField: CGEventField

    init(_ names: String, count: Int, pid: pid_t, window: CGWindowID, frame: CGRect) throws {
        phases = try names.split(separator: ",").map { name in
            guard let kind = Kind(rawValue: String(name.prefix { $0 != "-" })) else {
                throw Problem("Unknown input phase \(name)")
            }
            return kind
        }
        let anyImage = UnsafeMutableRawPointer(bitPattern: -2)
        guard !phases.isEmpty, let field = Self.windowField,
              let symbol = dlsym(anyImage, "CGEventSetWindowLocation") else {
            throw Problem("This macOS cannot target mouse events at a window")
        }
        size = count + 1
        self.pid = pid
        self.window = Int64(window)
        self.frame = frame
        setLocation = unsafeBitCast(symbol, to: SetLocation.self)
        windowField = field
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
        case .keys, .lone: return Self.key(pid)
        case .wheel:
            let event = CGEvent(scrollWheelEvent2Source: nil, units: .line, wheelCount: 1,
                                wheel1: isOdd ? 1 : -1, wheel2: 0, wheel3: 0)
            return send(event, x: 0.5)
        case .drag: return mouse(.leftMouseDragged, x: isOdd ? 0.35 : 0.65)
        }
    }

    /// Hold or release the button around a phase of drags.
    func hold(_ isDown: Bool) -> Bool {
        mouse(isDown ? .leftMouseDown : .leftMouseUp, x: 0.5) != nil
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

    private func mouse(_ type: CGEventType, x: CGFloat) -> UInt64? {
        let event = CGEvent(mouseEventSource: nil, mouseType: type,
                            mouseCursorPosition: .zero, mouseButton: .left)
        event?.setIntegerValueField(.mouseEventClickState, value: 1)
        return send(event, x: x)
    }

    private func send(_ event: CGEvent?, x: CGFloat) -> UInt64? {
        guard let event else { return nil }
        let local = CGPoint(x: frame.width * x, y: frame.height / 2)
        event.flags = []
        event.location = CGPoint(x: frame.minX + local.x, y: frame.minY + local.y)
        event.setIntegerValueField(windowField, value: window)
        setLocation(event, local)
        let at = mach_absolute_time()
        event.postToPid(pid)
        return at
    }
}
