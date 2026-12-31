// macOS 14+. Only observe the new benchmark window, only read a row of
// coloured markers, never write pixels or post events to the global queue.
import AppKit
import Foundation
import ScreenCaptureKit

private struct Frames: Encodable {
    var ratio: Double
    var hz: Int
    var events: [[UInt64]] = []
    var keys: [[UInt64]] = []
    var invalid = 0
    var inactiveFrames = 0
}

private final class Reader: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    let queue = DispatchQueue(label: "latty.benchmark.observer")
    let owner: NSRunningApplication
    let count: Int
    let groups: Int
    private var frames: Frames
    private var latest = -1
    private let bits: Int
    private let plan: InputPlan?
    private let load: StreamPlan?
    private var expected = 0
    private var fault: String?
    private var stopped = false

    init(_ app: NSRunningApplication, _ n: Int, _ hz: Int, framesPerPhase: Int, both: Bool,
         plan: InputPlan?, load: StreamPlan?) {
        groups = plan?.phases.count ?? (both ? 3 : 2)
        bits = framesPerPhase > 120 || both || plan != nil ? 13 : 10
        self.plan = plan
        self.load = load
        owner = app
        count = n
        var clock = mach_timebase_info_data_t()
        mach_timebase_info(&clock)
        frames = Frames(ratio: Double(clock.numer) / Double(clock.denom), hz: hz)
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        queue.async { self.fault = error.localizedDescription }
    }

    func result(stopping: Bool) throws -> Frames {
        try queue.sync {
            if stopping {
                stopped = true
                load?.stop()
            }
            if let fault { throw Problem(fault) }
            return frames
        }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer,
                of type: SCStreamOutputType) {
        guard !stopped, fault == nil, type == .screen, buffer.isValid,
              let attachment = (CMSampleBufferGetSampleAttachmentsArray(buffer,
                createIfNecessary: false) as? [[SCStreamFrameInfo: Any]])?.first,
              let status = attachment[.status] as? Int,
              status == SCFrameStatus.complete.rawValue,
              let time = attachment[.displayTime] as? UInt64, time > 0,
              let image = buffer.imageBuffer else { return }
        let arrival = mach_absolute_time()
        guard let id = Self.decode(image, bits: bits) else {
            frames.invalid += 1
            return
        }
        if id == latest { return }
        latest = id
        if !owner.isActive { frames.inactiveFrames += 1 }
        frames.events.append([UInt64(id), time, arrival])
        load?.follow(id, on: queue) { [weak self] in self?.stream() }
        // Each key has to be acknowledged on screen before we send another.
        // Each group starts with a calibration marker. Never send a key
        // after the final echo of a group, or during the redraw phases.
        let size = count + 1
        if let plan, id < groups * size, plan.kind(of: id) == .drag {
            // Press halfway through the pause before the first drag.
            if plan.isCalibration(id) {
                queue.asyncAfter(deadline: .now() + .milliseconds(plan.delay(after: id) / 2)) {
                    [weak self] in self?.hold(true)
                }
            } else if plan.isLast(id) {
                hold(false)
            }
        }
        guard count > 0, id == expected, id < groups * size, id % size < count else { return }
        expected = (id + 1) % size == count ? id + 2 : id + 1
        // Use the same inter-key delays at both background rates.
        let index = id >= 2 * size ? id - size : id
        let delay = plan?.delay(after: id) ?? 47 + ((index * 73) % 41)
        queue.asyncAfter(deadline: .now() + .milliseconds(delay)) { [weak self] in
            self?.press(after: id)
        }
    }

    private func press(after id: Int) {
        guard !stopped, fault == nil else { return }
        guard latest == id, !owner.isTerminated else {
            fault = "Lost the benchmark window or marker"
            return
        }
        guard owner.isActive else {
            fault = "The terminal lost focus during an input probe"
            return
        }
        guard let at = plan.map({ $0.post(id + 1) }) ?? InputPlan.key(owner.processIdentifier) else {
            fault = "Could not create an input event"
            return
        }
        frames.keys.append([UInt64(id+1), at])
    }

    private func stream() {
        guard !stopped, fault == nil else { return }
        guard owner.isActive, let at = load?.post() else {
            load?.stop()
            fault = "Could not scroll or drag in the benchmark window"
            return
        }
        frames.keys.append([UInt64(latest), at])
    }

    private func hold(_ isDown: Bool) {
        guard !stopped, fault == nil else { return }
        guard owner.isActive, plan?.hold(isDown) == true else {
            fault = "Could not press the button in the benchmark window"
            return
        }
    }

    // Find the guard strips in the middle of the window. Estimate the cell
    // positions from these edges to accommodate padding and title bar height.
    private static func decode(_ buffer: CVPixelBuffer, bits: Int) -> Int? {
        guard CVPixelBufferGetPixelFormatType(buffer) == kCVPixelFormatType_32BGRA,
              CVPixelBufferLockBaseAddress(buffer, .readOnly) == kCVReturnSuccess else { return nil }
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(buffer) else { return nil }
        let width = CVPixelBufferGetWidth(buffer), height = CVPixelBufferGetHeight(buffer)
        let strideBytes = CVPixelBufferGetBytesPerRow(buffer)
        for y in stride(from: height * 3/10, to: height * 7/10, by: 2) {
            let p = base.advanced(by: y * strideBytes).assumingMemoryBound(to: UInt8.self)
            // Wide-gamut colour conversion can lift the other channels.
            // Require a dominant channel, independent of its exact RGB value.
            func dominant(_ value: UInt8, _ a: UInt8, _ b: UInt8) -> Bool {
                value > 165 && Int(value) > Int(max(a, b)) + 62
            }
            func red(_ x: Int) -> Bool {
                dominant(p[x*4+2], p[x*4], p[x*4+1])
            }
            guard let left = (0..<(width/3)).first(where: red),
                  let right = ((width*2/3)..<width).last(where: red),
                  right - left > width/2 else { continue }
            var code = 0
            var matched = true
            for bit in 1...bits {
                let x = left + (right - left + 1) * (2*bit+1) / (2 * (bits+2))
                let blue = p[x*4], green = p[x*4+1]
                if !dominant(max(green, blue), min(green, blue), p[x*4+2]) {
                    matched = false
                    break
                }
                code = code * 2 + (green > blue ? 1 : 0)
            }
            if matched && code.nonzeroBitCount % 2 == 0 { return code >> 1 }
        }
        return nil
    }
}

@main
private struct Observe {
    static func main() async {
        do { try await run() }
        catch {
            FileHandle.standardError.write(Data("Window probe failed. \(error)\n".utf8))
            exit(1)
        }
    }

    @MainActor
    static func run() async throws {
        let args = CommandLine.arguments
        guard args.count >= 3, let pid = pid_t(args[1]), pid > 1 else {
            throw Problem("Expected a running GUI process")
        }
        // The PTY can answer before Launch Services knows about its window.
        // Registration and activation share the startup budget. Never retry
        // a lost focus check or switch to another process during a trial.
        if args[2] == "--activate" {
            var owner: NSRunningApplication?
            var tries = 0
            for _ in 0..<40 {
                if owner == nil { owner = NSRunningApplication(processIdentifier: pid) }
                if let app = owner {
                    if app.isTerminated { throw Problem("Terminal exited before activation") }
                    if app.isActive { return }
                    if tries == 0 || tries == 15 { _ = app.activate(options: []) }
                    tries += 1
                } else if kill(pid, 0) != 0 {
                    throw Problem("Expected a running GUI process")
                }
                try await Task.sleep(nanoseconds: 50_000_000)
            }
            throw Problem("The terminal did not become active")
        }
        guard let app = NSRunningApplication(processIdentifier: pid) else {
            throw Problem("Expected a running GUI process")
        }
        if args[2] == "--check-active" {
            guard app.isActive else { throw Problem("Terminal lost focus during sustained output") }
            return
        }
        // Direct host playback has no input phase. It never posts a key.
        let playback = args[2] == "--playback"
        let count = playback ? 0 : (Int(args[2]) ?? -1)
        let both = args.count == 6 && args[5] == "--both" && !playback
        let input = args.count == 7 && args[5] == "--input" ? args[6] : nil
        let streams = args.count == 7 && args[5] == "--stream" ? args[6] : nil
        guard args.count == 5 || both || input != nil || streams != nil, let length = Int(args[4]),
              (input != nil && count > 0 && length == 0)
                || (streams != nil && count == 0 && length == 540)
                || (playback && length == 800) || (count == 6 && length == 24)
                || (count == 30 && [120, 800].contains(length)) else {
            throw Problem("Expected key count, run directory and visual sample count")
        }
        guard CGPreflightScreenCaptureAccess(), playback || CGPreflightPostEventAccess() else {
            throw Problem("Window observation and targeted events need existing macOS permissions")
        }
        let dir = URL(fileURLWithPath: args[3], isDirectory: true)
        let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        let candidates = content.windows.filter {
            $0.owningApplication?.processID == pid && $0.windowLayer == 0 &&
            $0.frame.width > 320 && $0.frame.height > 180
        }
        guard candidates.count == 1, let window = candidates.first else {
            throw Problem("Expected exactly one benchmark window, found \(candidates.count)")
        }
        let config = SCStreamConfiguration()
        config.width = 400
        config.height = Int((400 * window.frame.height / window.frame.width).rounded())
        config.queueDepth = 3
        config.minimumFrameInterval = CMTime(value: 1, timescale: 240)
        config.pixelFormat = kCVPixelFormatType_32BGRA
        config.showsCursor = false
        config.ignoreShadowsSingleWindow = true
        config.capturesAudio = false
        let display = NSScreen.screens.first { screen in
            let id = screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? UInt32
            return content.displays.contains { $0.displayID == id && $0.frame.contains(
                CGPoint(x: window.frame.midX, y: window.frame.midY)) }
        }
        func pointer() throws -> Pointer {
            try Pointer(pid: pid, window: window.windowID, frame: window.frame)
        }
        let plan = try input.map { try InputPlan($0, count: count, pointer: pointer()) }
        let load = try streams.map { try StreamPlan($0, size: length, pointer: pointer()) }
        let reader = Reader(app, count, display?.maximumFramesPerSecond ?? 0,
                            framesPerPhase: length, both: both, plan: plan, load: load)
        let filter = SCContentFilter(desktopIndependentWindow: window)
        let stream = SCStream(filter: filter, configuration: config, delegate: reader)
        try stream.addStreamOutput(reader, type: .screen, sampleHandlerQueue: reader.queue)
        try await stream.startCapture()
        let basis = try reader.result(stopping: false).ratio
        try JSONEncoder().encode(basis).write(to: dir.appendingPathComponent("observing"), options: .atomic)
        let start = ProcessInfo.processInfo.systemUptime
        while !FileManager.default.fileExists(atPath: dir.appendingPathComponent("finish").path) {
            let elapsed = ProcessInfo.processInfo.systemUptime - start
            if elapsed > (plan == nil ? 52 : 80) || app.isTerminated { throw Problem("Terminal stopped responding") }
            _ = try reader.result(stopping: false)
            try await Task.sleep(nanoseconds: 25_000_000)
        }
        let frames = try reader.result(stopping: true)
        try await stream.stopCapture()
        try JSONEncoder().encode(frames).write(to: dir.appendingPathComponent("display.json"), options: .atomic)
    }
}
