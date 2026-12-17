import AVFoundation
import Foundation

guard CommandLine.arguments.count == 4,
      let playbackSeconds = Double(CommandLine.arguments[3]),
      playbackSeconds.isFinite, playbackSeconds > 0 else { exit(4) }
guard playbackSeconds <= 10800 else { exit(2) }
let source = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
let output = URL(fileURLWithPath: CommandLine.arguments[2])
guard let audio = source.tracks(withMediaType: .audio).first else { exit(3) }
let range = audio.timeRange
guard range.duration.seconds.isFinite, range.duration.seconds > 0 else { exit(4) }

// Decode only the selected audio track, never video frames.
func encode() throws -> Double {
    let reader = try AVAssetReader(asset: source)
    let wav = output.pathExtension == "wav"
    let rate = wav ? 16000.0 : 24000.0
    let pcm = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1)!
    let stream = AVAssetReaderTrackOutput(track: audio, outputSettings: pcm.settings)
    guard reader.canAdd(stream) else { exit(4) }
    reader.add(stream)
    guard reader.startReading() else { exit(4) }
    let settings: [String: Any] = wav ? [
        AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: rate,
        AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16,
        AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false
    ] : [
        AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: rate,
        AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 48000
    ]
    let file = try AVAudioFile(forWriting: output, settings: settings)
    var frames = 0
    var last = -1
    while let sample = stream.copyNextSampleBuffer() {
        try autoreleasepool {
            let count = sample.numSamples
            guard count > 0, let buffer = AVAudioPCMBuffer(pcmFormat: pcm, frameCapacity: AVAudioFrameCount(count)) else { exit(5) }
            buffer.frameLength = AVAudioFrameCount(count)
            guard CMSampleBufferCopyPCMDataIntoAudioBufferList(sample, at: 0, frameCount: Int32(count),
                into: buffer.mutableAudioBufferList) == noErr else { exit(5) }
            try file.write(from: buffer)
            frames += count
            let percent = Int(Double(frames) / rate / playbackSeconds * 100)
            if percent > last {
                print(percent)
                fflush(stdout)
                last = percent
            }
            if frames > 10800 * Int(rate) { exit(2) }
        }
    }
    guard reader.status == .completed, frames > 0 else { exit(6) }
    return Double(frames) / rate
}

do {
    let seconds = try encode()
    // Chromium MP4/Opus tracks can report inflated AVFoundation time ranges.
    guard abs(seconds - playbackSeconds) < 0.5 ||
          abs(seconds - range.duration.seconds) < 0.5 else {
        exit(7)
    }
} catch { exit(5) }
