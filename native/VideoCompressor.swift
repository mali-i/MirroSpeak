import Foundation
import AVFoundation

enum Failure: Error { case invalidSource, tooLong, unsupported, encoding, incomplete }

// Each reader/writer pair is consumed exclusively on its own serial queue.
private struct Stream: @unchecked Sendable {
    let output: AVAssetReaderOutput
    let input: AVAssetWriterInput

    func start(_ group: DispatchGroup, _ duration: CMTime) {
        group.enter()
        let queue = DispatchQueue(label: "video.compress." + input.mediaType.rawValue)
        var last = -1
        input.requestMediaDataWhenReady(on: queue) {
            while input.isReadyForMoreMediaData {
                let appended = autoreleasepool { () -> Bool in
                    guard let sample = output.copyNextSampleBuffer() else { return false }
                    if input.mediaType == .video {
                        let percent = Int(sample.presentationTimeStamp.seconds / duration.seconds * 100)
                        if percent > last {
                            last = percent
                            print(percent)
                            fflush(stdout)
                        }
                    }
                    return input.append(sample)
                }
                if !appended {
                    input.markAsFinished()
                    group.leave()
                    return
                }
            }
        }
    }
}

// A failed writer can stop requesting samples before the other input finishes.
func waitForStreams(_ group: DispatchGroup, _ reader: AVAssetReader, _ writer: AVAssetWriter) throws {
    while group.wait(timeout: .now() + 0.2) == .timedOut {
        if reader.status == .failed || writer.status == .failed { throw Failure.encoding }
    }
}

func compress(_ source: URL, to destination: URL, budget: Int, playbackSeconds: Double) async throws {
    let asset = AVURLAsset(url: source, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
    let duration = try await asset.load(.duration)
    guard let video = try await asset.loadTracks(withMediaType: .video).first,
          duration.seconds.isFinite, duration.seconds > 0 else { throw Failure.invalidSource }
    let audio = try await asset.loadTracks(withMediaType: .audio).first
    // Leave room for AAC and MP4 sample tables. Never shorten the recording to fit.
    let audioRate = audio == nil ? 0 : 32000
    let rate = min(2_000_000, Int(Double(budget * 8) / max(1, playbackSeconds)) - audioRate)
    guard rate >= 48000 else { throw Failure.tooLong }
    let (edge, fps) = rate >= 600000 ? (960, 12) : rate >= 200000 ? (640, 6) : (426, 3)
    let (size, orientation) = try await video.load(.naturalSize, .preferredTransform)
    let rect = CGRect(origin: .zero, size: size).applying(orientation)
    let scale = min(1, CGFloat(edge) / max(rect.width, rect.height))
    let width = Int(rect.width * scale) / 2 * 2
    let height = Int(rect.height * scale) / 2 * 2
    guard width > 0, height > 0 else { throw Failure.invalidSource }

    let reader = try AVAssetReader(asset: asset)
    let writer = try AVAssetWriter(outputURL: destination, fileType: .mp4)
    var streams: [Stream] = []
    func connect(_ output: AVAssetReaderOutput, _ input: AVAssetWriterInput) throws {
        guard reader.canAdd(output), writer.canAdd(input) else { throw Failure.unsupported }
        reader.add(output)
        writer.add(input)
        streams.append(Stream(output: output, input: input))
    }
    let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: video)
    let transform = orientation
        .concatenating(CGAffineTransform(translationX: -rect.minX, y: -rect.minY))
        .concatenating(CGAffineTransform(scaleX: CGFloat(width) / rect.width, y: CGFloat(height) / rect.height))
    layer.setTransform(transform, at: .zero)
    let instruction = AVMutableVideoCompositionInstruction()
    instruction.timeRange = CMTimeRange(start: .zero, duration: duration)
    instruction.layerInstructions = [layer]
    let composition = AVMutableVideoComposition()
    composition.instructions = [instruction]
    composition.renderSize = CGSize(width: width, height: height)
    composition.frameDuration = CMTime(value: 1, timescale: Int32(fps))
    let frames = AVAssetReaderVideoCompositionOutput(videoTracks: [video], videoSettings: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
    ])
    frames.videoComposition = composition
    try connect(frames, AVAssetWriterInput(mediaType: .video, outputSettings: [
        AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: width, AVVideoHeightKey: height,
        AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: rate, AVVideoExpectedSourceFrameRateKey: fps]
    ]))
    if let audio {
        let samples = AVAssetReaderAudioMixOutput(audioTracks: [audio], audioSettings: [
            AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 24000, AVNumberOfChannelsKey: 1
        ])
        try connect(samples, AVAssetWriterInput(mediaType: .audio, outputSettings: [
            AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 24000,
            AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: audioRate
        ]))
    }
    guard writer.startWriting() else { throw writer.error ?? Failure.unsupported }
    guard reader.startReading() else { throw reader.error ?? Failure.unsupported }
    writer.startSession(atSourceTime: .zero)
    let group = DispatchGroup()
    let playbackTime = CMTime(seconds: playbackSeconds, preferredTimescale: 60000)
    for stream in streams { stream.start(group, playbackTime) }
    try waitForStreams(group, reader, writer)
    guard reader.status == .completed else { throw Failure.encoding }
    writer.endSession(atSourceTime: duration)
    await writer.finishWriting()
    guard writer.status == .completed else { throw Failure.encoding }
    // Fragmented MediaRecorder MP4s can report an inflated AVAsset duration.
    // Read through EOF above, then compare against the timeline used by the player and notes.
    let result = AVURLAsset(url: destination)
    let actual = try await result.load(.duration)
    let pictures = try await result.loadTracks(withMediaType: .video)
    let sound = try await result.loadTracks(withMediaType: .audio)
    guard abs(actual.seconds - playbackSeconds) < 0.5,
          !pictures.isEmpty,
          audio == nil || !sound.isEmpty else { throw Failure.incomplete }
}

let args = CommandLine.arguments
guard args.count == 5, let seconds = Double(args[4]), seconds.isFinite, seconds > 0,
      let budget = Int(args[3]), (1...7500000).contains(budget) else { exit(1) }
do {
    try await compress(URL(fileURLWithPath: args[1]), to: URL(fileURLWithPath: args[2]), budget: budget, playbackSeconds: seconds)
} catch Failure.tooLong {
    exit(2)
} catch Failure.incomplete {
    exit(3)
} catch Failure.invalidSource {
    exit(4)
} catch Failure.unsupported {
    exit(4)
} catch Failure.encoding {
    exit(5)
} catch {
    fputs("Compression failed: \(error)\n", stderr)
    exit(1)
}
