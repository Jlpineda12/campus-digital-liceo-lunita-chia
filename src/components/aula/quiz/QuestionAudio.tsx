"use client";

import { Headphones, Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

function formatTime(s: number): string {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

/**
 * Audio de una pregunta (listening de inglés, dictados). Si el docente limitó las
 * reproducciones, se cuentan por intento en este dispositivo y el botón se bloquea
 * al agotarlas. Sin descarga ni menú contextual.
 */
export function QuestionAudio({
  src,
  maxPlays,
  storageKey,
  disabled = false,
}: {
  src: string;
  maxPlays: number;
  storageKey: string;
  disabled?: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [plays, setPlays] = useState(() => {
    if (typeof window === "undefined") return 0;
    try {
      return Number(window.localStorage.getItem(storageKey) ?? "0") || 0;
    } catch {
      return 0;
    }
  });
  const limited = maxPlays > 0;
  const exhausted = limited && plays >= maxPlays && !playing;
  const fresh = time === 0 || time >= duration - 0.25;

  useEffect(() => {
    const el = audioRef.current;
    return () => el?.pause();
  }, []);

  function toggle() {
    const el = audioRef.current;
    if (!el || disabled) return;
    if (playing) {
      el.pause();
      return;
    }
    if (exhausted) return;
    if (fresh) {
      el.currentTime = 0;
      const next = plays + 1;
      setPlays(next);
      try {
        window.localStorage.setItem(storageKey, String(next));
      } catch {
        /* sin almacenamiento local */
      }
    }
    void el.play().catch(() => setPlaying(false));
  }

  const pct = duration > 0 ? Math.min(100, (time / duration) * 100) : 0;
  const label = playing ? "Pausar audio" : fresh ? (plays > 0 ? "Escuchar de nuevo" : "Escuchar audio") : "Continuar audio";

  return (
    <div className="quiz-audio" data-playing={playing || undefined}>
      <button
        type="button"
        onClick={toggle}
        disabled={disabled || exhausted}
        aria-label={label}
        className="quiz-audio__btn"
      >
        {playing ? (
          <Pause className="size-6" aria-hidden />
        ) : fresh && plays > 0 ? (
          <RotateCcw className="size-6" aria-hidden />
        ) : (
          <Play className="size-6 translate-x-0.5" aria-hidden />
        )}
      </button>
      <div className="grid min-w-0 flex-1 gap-1.5">
        <div className="flex items-center justify-between gap-2 text-xs font-bold">
          <span className="inline-flex items-center gap-1.5">
            <Headphones className="size-4" aria-hidden /> Audio de la pregunta
          </span>
          <span className="tabular-nums" aria-hidden>
            {formatTime(time)} / {formatTime(duration)}
          </span>
        </div>
        <div className="quiz-audio__track" aria-hidden>
          <span style={{ width: `${pct}%` }} />
        </div>
        {limited && (
          <p className="text-xs font-semibold" aria-live="polite">
            {exhausted
              ? "Ya usaste todas las reproducciones permitidas."
              : `Reproducciones: ${Math.min(plays, maxPlays)} de ${maxPlays}`}
          </p>
        )}
      </div>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        controlsList="nodownload noplaybackrate"
        onContextMenu={(e) => e.preventDefault()}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
    </div>
  );
}
