// Mouse events for one window of one process. The pointer itself never moves.
import AppKit
import Foundation

struct Problem: Error, CustomStringConvertible {
    let description: String
    init(_ description: String) { self.description = description }
}

struct Pointer {
    // AppKit finds a mouse event's window by this field, and drops the event
    // without it. The public CGEventField names do not include it.
    private static let windowField = CGEventField(rawValue: 51)
    private typealias SetLocation = @convention(c) (CGEvent, CGPoint) -> Void

    let pid: pid_t
    private let window: Int64
    private let frame: CGRect
    private let setLocation: SetLocation
    private let windowField: CGEventField

    init(pid: pid_t, window: CGWindowID, frame: CGRect) throws {
        let anyImage = UnsafeMutableRawPointer(bitPattern: -2)
        guard let field = Self.windowField,
              let symbol = dlsym(anyImage, "CGEventSetWindowLocation") else {
            throw Problem("This macOS cannot target mouse events at a window")
        }
        self.pid = pid
        self.window = Int64(window)
        self.frame = frame
        setLocation = unsafeBitCast(symbol, to: SetLocation.self)
        windowField = field
    }

    func hold(_ isDown: Bool) -> Bool {
        mouse(isDown ? .leftMouseDown : .leftMouseUp, x: 0.5) != nil
    }

    /// `x` is a fraction of the window's width. Returns the time just before the event left.
    func mouse(_ type: CGEventType, x: CGFloat) -> UInt64? {
        let event = CGEvent(mouseEventSource: nil, mouseType: type,
                            mouseCursorPosition: .zero, mouseButton: .left)
        event?.setIntegerValueField(.mouseEventClickState, value: 1)
        return send(event, x: x)
    }

    func send(_ event: CGEvent?, x: CGFloat) -> UInt64? {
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
