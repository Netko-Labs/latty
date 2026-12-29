// Scroll like a trackpad, or drag, for as long as a numbered stream runs.
import AppKit
import Foundation

final class StreamPlan {
    enum Kind: String { case still, scroll, drag }

    // Close to a trackpad's rate, and drifting against a 120 Hz refresh so
    // the events meet every part of it.
    private static let interval = DispatchTimeInterval.milliseconds(9)
    private static let turn = 50

    private let phases: [Kind]
    private let size: Int
    private let pointer: Pointer
    private var group = -1
    private var sent = 0
    private var timer: DispatchSourceTimer?

    init(_ names: String, size: Int, pointer: Pointer) throws {
        phases = try names.split(separator: ",").map { name in
            guard let kind = Kind(rawValue: String(name)) else {
                throw Problem("Unknown stream phase \(name)")
            }
            return kind
        }
        guard !phases.isEmpty, size > 100 else { throw Problem("Expected a stream phase") }
        self.size = size
        self.pointer = pointer
    }

    /// Follow the stream by the marker on screen. Events run from a phase's
    /// first marker until shortly before its last.
    func follow(_ id: Int, on queue: DispatchQueue, post: @escaping () -> Void) {
        let now = id / size
        if now != group, now < phases.count {
            stop()
            group = now
            guard phases[now] != .still else { return }
            sent = 0
            let source = DispatchSource.makeTimerSource(flags: .strict, queue: queue)
            source.schedule(deadline: .now() + .milliseconds(100), repeating: Self.interval,
                            leeway: .nanoseconds(0))
            source.setEventHandler(handler: post)
            timer = source
            source.resume()
        } else if id % size >= size - 10 {
            stop()
        }
    }

    /// One scroll or drag event. Returns when it left, or nil if macOS refused it.
    func post() -> UInt64? {
        defer { sent += 1 }
        let step = sent % (2 * Self.turn)
        let isForward = step < Self.turn
        switch phases[group] {
        case .still: return nil
        case .scroll: return scroll(isForward ? 7 : -7, phase: sent == 0 ? .began : .changed)
        case .drag:
            if sent == 0 { return pointer.mouse(.leftMouseDown, x: 0.25) }
            let along = CGFloat(isForward ? step : 2 * Self.turn - step) / CGFloat(Self.turn)
            return pointer.mouse(.leftMouseDragged, x: 0.25 + 0.5 * along)
        }
    }

    func stop() {
        guard let timer else { return }
        timer.cancel()
        self.timer = nil
        guard sent > 0 else { return }
        if phases[group] == .scroll { _ = scroll(0, phase: .ended) }
        if phases[group] == .drag { _ = pointer.hold(false) }
    }

    private func scroll(_ pixels: Int32, phase: CGScrollPhase) -> UInt64? {
        let event = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1,
                            wheel1: pixels, wheel2: 0, wheel3: 0)
        event?.setIntegerValueField(.scrollWheelEventScrollPhase, value: Int64(phase.rawValue))
        return pointer.send(event, x: 0.5)
    }
}
