export const ratios = ['16:9', '9:16', '3:4', '1:1', '4:3', 'original'];

export function recordingFrame(width, height, ratio, position = 0.5) {
  if (ratio === 'original') {
    return { x: 0, y: 0, width, height, aspect: width && height ? width / height : 16 / 9 };
  }
  const [w, h] = ratio.split(':').map(Number);
  const aspect = w / h;
  if (!width || !height) return { x: 0, y: 0, width, height, aspect };
  const cropWidth = Math.min(width, height * aspect);
  const cropHeight = Math.min(height, width / aspect);
  // A single normalized position works for either horizontal or vertical panning.
  const x = (width - cropWidth) * position;
  const y = (height - cropHeight) * position;
  if (width * h === height * w) return { x, y, width, height, aspect };
  // Keep both encoded dimensions even without changing the aspect ratio.
  const scale = Math.max(2, 2 * Math.floor(Math.min(width / w, height / h) / 2));
  return { x, y, width: w * scale, height: h * scale, aspect, cropWidth, cropHeight };
}

export function captureFrame(video, frame) {
  const source = video.srcObject;
  if (!frame.cropWidth) return { stream: source, release() {} };

  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const context = canvas.getContext('2d', { alpha: false });
  const output = canvas.captureStream();
  const track = output.getVideoTracks()[0];
  for (const audio of source.getAudioTracks()) output.addTrack(audio);

  let callback;
  function draw() {
    context.drawImage(video, frame.x, frame.y, frame.cropWidth, frame.cropHeight,
      0, 0, frame.width, frame.height);
    callback = video.requestVideoFrameCallback(draw);
  }
  function release() {
    video.cancelVideoFrameCallback(callback);
    track.stop();
  }
  draw();
  return { stream: output, release };
}
