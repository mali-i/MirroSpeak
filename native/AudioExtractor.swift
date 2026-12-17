import AVFoundation
import Foundation

guard CommandLine.arguments.count == 4,
      let playbackSeconds = Double(CommandLine.arguments[3]),
      playbackSeconds.isFinite, playbackSeconds > 0 else { exit(4) }
guard playbackSeconds <= 600 else { exit(2) }
let source = AVURLAsset(url: URL(fileURLWithPath: CommandLine.arguments[1]))
let output = URL(fileURLWithPath: CommandLine.arguments[2])
guard let audio = source.tracks(withMediaType: .audio).first else { exit(3) }
let range = audio.timeRange
guard range.duration.seconds.isFinite, range.duration.seconds > 0 else { exit(4) }


// Only the audio track enters the export composition.
let composition = AVMutableComposition()
guard let track = composition.addMutableTrack(withMediaType: .audio,
    preferredTrackID: kCMPersistentTrackID_Invalid) else { exit(4) }
do {
    try track.insertTimeRange(range, of: audio, at: .zero)
} catch { exit(4) }
guard let exporter = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetAppleM4A)
    else { exit(4) }
exporter.outputURL = output
exporter.outputFileType = .m4a
let done = DispatchSemaphore(value: 0)
exporter.exportAsynchronously { done.signal() }
while done.wait(timeout: .now() + 0.25) == .timedOut {
    print(Int(exporter.progress * 100))
    fflush(stdout)
}
guard exporter.status == .completed else { exit(5) }
let result = AVURLAsset(url: output)
let seconds = result.duration.seconds
guard !result.tracks(withMediaType: .audio).isEmpty,
      result.tracks(withMediaType: .video).isEmpty,
      seconds.isFinite, seconds > 0 else { exit(6) }
guard seconds <= 600 else { exit(2) }

// Chromium fragmented MP4/Opus tracks can report inflated AVFoundation time ranges.
// Accept a match to the player timeline, or to a shorter standalone audio track.
guard abs(seconds - playbackSeconds) < 0.5 ||
      abs(seconds - range.duration.seconds) < 0.5 else { exit(7) }
