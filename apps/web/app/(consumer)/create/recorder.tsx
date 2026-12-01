"use client";

import clsx from "clsx";
import { Mic, MicOff, Music2, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { recordingType } from "@/lib/branded-video";
import { Tr } from "@/components/i18n/tr";
import { useTr } from "@/components/i18n/provider";

const MAX_SECONDS = 60;

export interface PickedSound { videoId: string; by: string; url: string }

/**
 * Record with the phone's camera. With a picked sound, it plays while you film and becomes the video's audio
 * (your voice can be mixed in). Front-camera preview is mirrored like a selfie; the recording isn't.
 */
export function Recorder({ sound, onDone, onCancel }: { sound: PickedSound | null; onDone: (file: File) => void; onCancel: () => void }) {
  const tr = useTr();
  const preview = useRef<HTMLVideoElement>(null);
  const soundEl = useRef<HTMLAudioElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [voice, setVoice] = useState(!sound);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const type = typeof window !== "undefined" ? recordingType() : null;

  const stopTracks = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };

  const start = useCallback(async () => {
    stopTracks();
    setError(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError("The camera needs a secure (https) address. Upload a video instead, or open VYBE over https.");
      return;
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 720 }, height: { ideal: 1280 }, aspectRatio: { ideal: 9 / 16 } },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      stream.current = s;
      if (preview.current) { preview.current.srcObject = s; await preview.current.play().catch(() => {}); }
    } catch (e) {
      const name = (e as DOMException)?.name;
      setError(name === "NotAllowedError" ? "Camera access was blocked. Allow the camera and microphone for VYBE in your browser settings, or upload a video instead." : "Couldn't start the camera. Upload a video instead.");
    }
  }, [facing]);

  useEffect(() => { void start(); return stopTracks; }, [start]);

  useEffect(() => {
    if (!recording) return;
    const t0 = Date.now();
    const id = setInterval(() => {
      const s = (Date.now() - t0) / 1000;
      setElapsed(s);
      if (s >= MAX_SECONDS) stop();
    }, 100);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording]);

  async function record() {
    const s = stream.current;
    if (!s || !type) return;
    // Mix the audio we want into one track: the picked sound and/or the microphone.
    const ctx = new AudioContext();
    audioCtx.current = ctx;
    const dest = ctx.createMediaStreamDestination();
    if (voice) ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(dest);
    if (sound && soundEl.current) {
      const src = ctx.createMediaElementSource(soundEl.current);
      src.connect(dest);
      src.connect(ctx.destination); // you hear it while filming (headphones keep it out of the mic)
      soundEl.current.currentTime = 0;
    }
    await ctx.resume();
    const out = new MediaStream([...s.getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const rec = new MediaRecorder(out, { mimeType: type.mime, videoBitsPerSecond: 5_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      void ctx.close();
      soundEl.current?.pause();
      if (chunks.length) onDone(new File(chunks, `vybe-recording.${type.ext}`, { type: type.mime.split(";")[0]! }));
    };
    recorder.current = rec;
    rec.start(500);
    if (sound) await soundEl.current?.play().catch(() => {});
    setElapsed(0);
    setRecording(true);
  }

  function stop() {
    setRecording(false);
    if (recorder.current?.state === "recording") recorder.current.stop();
    stopTracks();
  }

  if (!type) {
    return <Alert kind="warning"><Tr>{"This browser can't record video. Upload a video you filmed with your camera app instead."}</Tr></Alert>;
  }

  return (
    <div className="relative mx-auto aspect-[9/16] w-full max-w-[380px] overflow-hidden rounded-3xl bg-black ring-1 ring-white/10">
      <video ref={preview} muted playsInline className={clsx("size-full object-cover", facing === "user" && "-scale-x-100")} aria-label={tr("Camera preview")} />
      {sound && <audio ref={soundEl} src={sound.url} preload="auto" crossOrigin="anonymous" />}
      {error && <div className="absolute inset-0 grid place-items-center bg-ink-950/90 p-6 text-center text-sm text-ink-100">{error}</div>}

      <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/60 to-transparent p-3">
        <button type="button" onClick={() => { stop(); onCancel(); }} aria-label={tr("Close camera")} className="rounded-full bg-black/40 p-2 text-white"><X className="size-5" aria-hidden /></button>
        {sound && <span className="flex min-w-0 items-center gap-1.5 truncate rounded-full bg-black/40 px-3 py-1.5 text-xs text-white"><Music2 className="size-3.5 shrink-0" aria-hidden /><Tr>{"Original sound ·"}</Tr>{" "}{sound.by}</span>}
        <span className="ms-auto flex gap-2">
          {sound && (
            <button type="button" disabled={recording} onClick={() => setVoice((v) => !v)} aria-pressed={voice} aria-label={tr(voice ? "Don't record my voice" : "Record my voice too")}
              className="rounded-full bg-black/40 p-2 text-white disabled:opacity-50">{voice ? <Mic className="size-5" aria-hidden /> : <MicOff className="size-5" aria-hidden />}</button>
          )}
          <button type="button" disabled={recording} onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))} aria-label={tr("Switch camera")}
            className="rounded-full bg-black/40 p-2 text-white disabled:opacity-50"><RefreshCw className="size-5" aria-hidden /></button>
        </span>
      </div>

      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-gradient-to-t from-black/70 to-transparent p-5">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/20" aria-hidden><div className="h-full bg-volt-400" style={{ width: `${(elapsed / MAX_SECONDS) * 100}%` }} /></div>
        <p className="text-xs text-white/80" aria-live="polite">{recording ? `Recording… ${Math.floor(elapsed)}s of ${MAX_SECONDS}s` : `Tap to record, up to ${MAX_SECONDS} seconds`}</p>
        <button type="button" disabled={!!error} onClick={() => (recording ? stop() : void record())} aria-label={tr(recording ? "Stop recording" : "Start recording")}
          className="grid size-[74px] place-items-center rounded-full ring-4 ring-white disabled:opacity-40">
          <span className={clsx("block bg-danger-600 transition-all", recording ? "size-7 rounded-lg" : "size-[58px] rounded-full")} />
        </button>
        {recording && elapsed < 1 && <span className="sr-only"><Tr>{"Recording started"}</Tr></span>}
      </div>
      {!recording && !error && <Button size="sm" variant="secondary" className="absolute bottom-6 end-4" onClick={() => { stop(); onCancel(); }}><Tr>{"Upload instead"}</Tr></Button>}
    </div>
  );
}
