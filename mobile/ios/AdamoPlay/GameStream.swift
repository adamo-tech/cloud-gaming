import Adamo
import AVFoundation
import CoreMedia
import UIKit
import os

private let receiveTimeoutMs: UInt64 = 100
private let audioPrebufferSeconds = 0.06
private let audioMaxQueuedSeconds = 0.15

final class VideoView: UIView {
    override class var layerClass: AnyClass { AVSampleBufferDisplayLayer.self }
    var displayLayer: AVSampleBufferDisplayLayer { layer as! AVSampleBufferDisplayLayer }
}

final class GameStream: ObservableObject {
    let connection: GameConnection
    let gamepads: Gamepads
    let videoView = VideoView()
    @Published var error: String?
    @Published var framesPerSecond = 0
    @Published var latencyMs = 0
    private let isRunning = OSAllocatedUnfairLock(initialState: true)
    private let threads = DispatchGroup()
    private var rumbleTask: Task<Void, Never>?

    init(connection: GameConnection) {
        self.connection = connection
        gamepads = Gamepads(connection: connection)
        videoView.displayLayer.videoGravity = .resizeAspect
        start(playVideo)
        start(playAudio)
        rumbleTask = Task { @MainActor [weak self] in
            do {
                for try await rumble in connection.rumbles {
                    guard !Task.isCancelled else { return }
                    try? self?.gamepads.rumble(rumble)
                }
            } catch {
                if !Task.isCancelled { self?.error = error.localizedDescription }
            }
        }
    }

    func close() {
        isRunning.withLock { $0 = false }
        rumbleTask?.cancel()
        threads.wait()
        gamepads.stop()
    }

    private var shouldRun: Bool { isRunning.withLock { $0 } }

    private func start(_ body: @escaping () throws -> Void) {
        threads.enter()
        let thread = Thread {
            do {
                try body()
            } catch {
                DispatchQueue.main.async { self.error = error.localizedDescription }
            }
            self.threads.leave()
        }
        thread.qualityOfService = .userInteractive
        thread.start()
    }

    private func playVideo() throws {
        let renderer = videoView.displayLayer.sampleBufferRenderer
        var formatDescription: CMVideoFormatDescription?
        var windowStart = ContinuousClock.now
        var windowFrameCount = 0
        var windowLatencyUs: Int64 = 0
        while shouldRun {
            guard let frame = try connection.receiveVideo(timeoutMilliseconds: receiveTimeoutMs) else { continue }
            if renderer.status == .failed {
                renderer.flush()
            }
            if formatDescription.map({ CMVideoFormatDescriptionMatchesImageBuffer($0, imageBuffer: frame.pixels) }) != true {
                formatDescription = nil
                CMVideoFormatDescriptionCreateForImageBuffer(
                    allocator: nil, imageBuffer: frame.pixels, formatDescriptionOut: &formatDescription
                )
            }
            guard let formatDescription, let sample = makeSampleBuffer(frame.pixels, formatDescription) else { continue }
            renderer.enqueue(sample)
            windowFrameCount += 1
            windowLatencyUs += Int64(FabricClock.nowMicroseconds) - Int64(frame.captureTimeMicroseconds)
            if windowStart.duration(to: .now) >= .seconds(1) {
                let framesPerSecond = windowFrameCount
                let latencyMs = Int(windowLatencyUs / Int64(windowFrameCount) / 1000)
                DispatchQueue.main.async {
                    self.framesPerSecond = framesPerSecond
                    self.latencyMs = latencyMs
                }
                windowStart = .now
                windowFrameCount = 0
                windowLatencyUs = 0
            }
        }
    }

    private func playAudio() throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playback)
        try session.setPreferredIOBufferDuration(0.005)
        try session.setActive(true)
        let engine = AVAudioEngine()
        let player = AVAudioPlayerNode()
        engine.attach(player)
        var format: AVAudioFormat?
        var queuedSampleCount = OSAllocatedUnfairLock(initialState: 0)
        var pendingBuffers: [AVAudioPCMBuffer] = []
        while shouldRun {
            guard let frame = try connection.audio.receive(timeoutMilliseconds: receiveTimeoutMs) else { continue }
            if format == nil {
                format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: Double(frame.sampleRate), channels: AVAudioChannelCount(frame.channels), interleaved: false)
                engine.connect(player, to: engine.mainMixerNode, format: format)
            }
            if !engine.isRunning {
                try engine.start()
                player.play()
                queuedSampleCount = OSAllocatedUnfairLock(initialState: 0)
            }
            pendingBuffers.append(makeAudioBuffer(frame, format!))
            let sampleRate = Double(frame.sampleRate)
            let queuedSamples = queuedSampleCount.withLock { $0 }
            let pendingSamples = pendingBuffers.reduce(0) { $0 + Int($1.frameLength) }
            if queuedSamples == 0 && Double(pendingSamples) < audioPrebufferSeconds * sampleRate { continue }
            if Double(queuedSamples) > audioMaxQueuedSeconds * sampleRate {
                pendingBuffers.removeAll()
                continue
            }
            for buffer in pendingBuffers {
                let sampleCount = Int(buffer.frameLength)
                queuedSampleCount.withLock { $0 += sampleCount }
                player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [queuedSampleCount] _ in queuedSampleCount.withLock { $0 -= sampleCount } }
            }
            pendingBuffers.removeAll()
        }
        engine.stop()
    }
}

private func makeSampleBuffer(_ pixels: CVPixelBuffer, _ formatDescription: CMVideoFormatDescription) -> CMSampleBuffer? {
    var timing = CMSampleTimingInfo(
        duration: .invalid, presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()), decodeTimeStamp: .invalid
    )
    var sampleBuffer: CMSampleBuffer?
    guard CMSampleBufferCreateReadyWithImageBuffer(
        allocator: nil, imageBuffer: pixels, formatDescription: formatDescription,
        sampleTiming: &timing, sampleBufferOut: &sampleBuffer
    ) == noErr, let sampleBuffer else { return nil }
    let attachments = CMSampleBufferGetSampleAttachmentsArray(sampleBuffer, createIfNecessary: true)! as NSArray
    let attachment = attachments[0] as! NSMutableDictionary
    attachment[kCMSampleAttachmentKey_DisplayImmediately] = true
    return sampleBuffer
}

private func makeAudioBuffer(_ frame: AudioFrame, _ format: AVAudioFormat) -> AVAudioPCMBuffer {
    let channelCount = Int(frame.channels)
    let frameLength = frame.samples.count / channelCount
    let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(frameLength))!
    buffer.frameLength = AVAudioFrameCount(frameLength)
    let channels = buffer.floatChannelData!
    for (index, sample) in frame.samples.enumerated() {
        channels[index % channelCount][index / channelCount] = Float(sample) / Float(Int16.max)
    }
    return buffer
}
