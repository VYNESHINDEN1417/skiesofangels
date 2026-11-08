// Clean replay video: renders the replay offline, frame by frame, at
// 1920x1080 / 60 fps and encodes it with WebCodecs into an MP4. Frame timing
// comes from the playhead, not the device, so slow phones still get smooth 60 fps.
import type { RootState } from "@react-three/fiber";
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import * as THREE from "three";
import { runtime } from "../runtime";
import { tapeDuration } from "../sim/replay";

export const VIDEO = { width: 1920, height: 1080, fps: 60, bitrate: 16_000_000, keyEvery: 120 };

/** Filled by the canvas so the renderer can drive R3F outside React. */
export const threeBridge = { get: null as null | (() => RootState) };

const CODECS = ["avc1.640033", "avc1.640032", "avc1.64002A", "avc1.4D4033", "avc1.42E033"];

async function pickConfig(): Promise<VideoEncoderConfig | null> {
  for (const codec of CODECS) {
    const config: VideoEncoderConfig = {
      codec,
      width: VIDEO.width,
      height: VIDEO.height,
      bitrate: VIDEO.bitrate,
      framerate: VIDEO.fps,
      avc: { format: "avc" },
    };
    try {
      const res = await VideoEncoder.isConfigSupported(config);
      if (res.supported) return config;
    } catch {
      /* try the next profile */
    }
  }
  return null;
}

/**
 * Render from the current playhead to the end of the flight.
 * `onProgress` gets 0..1; set `cancel.current` to stop early.
 */
export async function renderReplayVideo(onProgress: (p: number) => void, cancel: { current: boolean }): Promise<Blob | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") {
    throw new Error("Video recording isn't supported in this browser. Try the latest Chrome or Safari.");
  }
  const get = threeBridge.get;
  if (!get) throw new Error("The 3D view isn't ready yet.");
  const config = await pickConfig();
  if (!config) throw new Error("This device can't encode 1080p60 video.");

  const r = runtime.replay;
  const start = Math.min(r.t, Math.max(0, tapeDuration(r.tape) - 0.5));
  const dur = tapeDuration(r.tape) - start;
  const frames = Math.max(1, Math.ceil(dur * VIDEO.fps) + 1);

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: "avc", width: VIDEO.width, height: VIDEO.height, frameRate: VIDEO.fps },
    fastStart: "in-memory",
  });
  let encodeError: unknown = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      encodeError = e;
    },
  });
  encoder.configure(config);

  const st = get();
  const gl = st.gl;
  const camera = st.camera as THREE.PerspectiveCamera;
  const prev = { width: st.size.width, height: st.size.height, dpr: st.viewport.dpr, playing: r.playing };
  st.setFrameloop("never");
  gl.setPixelRatio(1);
  gl.setSize(VIDEO.width, VIDEO.height, false);
  camera.aspect = VIDEO.width / VIDEO.height;
  camera.updateProjectionMatrix();
  r.rendering = true;
  r.playing = false;

  const yieldUi = () => new Promise((res) => setTimeout(res, 0));
  try {
    const usPerFrame = 1e6 / VIDEO.fps;
    for (let i = 0; i < frames; i++) {
      if (cancel.current) return null;
      if (encodeError) throw encodeError;
      r.t = start + i / VIDEO.fps;
      get().advance((i + 1) / VIDEO.fps, true);
      const frame = new VideoFrame(gl.domElement, { timestamp: Math.round(i * usPerFrame), duration: Math.round(usPerFrame) });
      encoder.encode(frame, { keyFrame: i % VIDEO.keyEvery === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 4) await yieldUi();
      if (i % 3 === 0) {
        onProgress((i + 1) / frames);
        await yieldUi();
      }
    }
    await encoder.flush();
    if (encodeError) throw encodeError;
    muxer.finalize();
    onProgress(1);
    return new Blob([muxer.target.buffer], { type: "video/mp4" });
  } finally {
    if (encoder.state !== "closed") encoder.close();
    r.rendering = false;
    r.playing = false;
    gl.setPixelRatio(prev.dpr);
    gl.setSize(prev.width, prev.height, true);
    camera.aspect = prev.width / prev.height;
    camera.updateProjectionMatrix();
    get().setFrameloop("always");
  }
}
