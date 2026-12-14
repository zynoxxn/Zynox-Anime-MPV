import React, { useEffect, useRef, useState, useCallback, memo } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  Settings,
  Loader2,
} from 'lucide-react';

interface FastVideoPlayerProps {
  src: string;
  poster?: string;
  initialTimeRef: React.MutableRefObject<number | null>;
  autoplayNext: boolean;
  onToggleAutoplayNext: () => void;
  onTimeRefUpdate: (currentTime: number, duration: number) => void;
  onPauseSave: (currentTime: number) => void;
  onEnded: (duration: number) => void;
  onReady: () => void;
  onError: () => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
  videoRef: React.RefObject<HTMLVideoElement | null>;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const FastVideoPlayer: React.FC<FastVideoPlayerProps> = memo(
  ({
    src,
    poster,
    initialTimeRef,
    autoplayNext,
    onToggleAutoplayNext,
    onTimeRefUpdate,
    onPauseSave,
    onEnded,
    onReady,
    onError,
    containerRef,
    videoRef,
  }) => {
    const [isPlaying, setIsPlaying] = useState<boolean>(false);
    const [isBuffering, setIsBuffering] = useState<boolean>(false);
    const [isMuted, setIsMuted] = useState<boolean>(false);
    const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
    const [playbackRate, setPlaybackRate] = useState<number>(1);
    const [controlsVisible, setControlsVisible] = useState<boolean>(true);
    const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
    const [displaySec, setDisplaySec] = useState<number>(0);
    const [durationSec, setDurationSec] = useState<number>(0);

    const progressFillRef = useRef<HTMLDivElement | null>(null);
    const bufferFillRef = useRef<HTMLDivElement | null>(null);
    const seekInputRef = useRef<HTMLInputElement | null>(null);
    const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastSecondRef = useRef<number>(-1);
    const isSeekingRef = useRef<boolean>(false);

    const clearHideTimer = useCallback(() => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    }, []);

    const scheduleHideControls = useCallback(() => {
      clearHideTimer();
      hideTimerRef.current = setTimeout(() => {
        if (videoRef.current && !videoRef.current.paused) {
          setControlsVisible(false);
          setSettingsOpen(false);
        }
      }, 2400);
    }, [clearHideTimer, videoRef]);

    const showControlsTemporarily = useCallback(() => {
      setControlsVisible(true);
      if (videoRef.current && !videoRef.current.paused && !settingsOpen) {
        scheduleHideControls();
      }
    }, [scheduleHideControls, settingsOpen, videoRef]);

    useEffect(() => {
      return () => clearHideTimer();
    }, [clearHideTimer]);

    useEffect(() => {
      const handleFsChange = () => {
        setIsFullscreen(Boolean(document.fullscreenElement));
      };
      document.addEventListener('fullscreenchange', handleFsChange);
      return () => document.removeEventListener('fullscreenchange', handleFsChange);
    }, []);

    // Instant zero-lag optimistic play/pause toggle
    const togglePlay = useCallback(() => {
      const video = videoRef.current;
      if (!video) return;

      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }

      if (video.paused || video.ended) {
        setIsPlaying(true);
        const playPromise = video.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            setIsPlaying(false);
          });
        }
        scheduleHideControls();
      } else {
        setIsPlaying(false);
        setIsBuffering(false);
        video.pause();
        clearHideTimer();
        setControlsVisible(true);
      }
    }, [clearHideTimer, scheduleHideControls, settingsOpen, videoRef]);

    const toggleMute = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        const video = videoRef.current;
        if (!video) return;
        video.muted = !video.muted;
        setIsMuted(video.muted);
      },
      [videoRef]
    );

    const handleSpeedSelect = useCallback(
      (rate: number) => {
        const video = videoRef.current;
        if (video) {
          video.playbackRate = rate;
        }
        setPlaybackRate(rate);
        setSettingsOpen(false);
        scheduleHideControls();
      },
      [scheduleHideControls, videoRef]
    );

    const toggleFullscreen = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        const el = containerRef.current;
        const video = videoRef.current as any;
        if (!document.fullscreenElement) {
          if (el?.requestFullscreen) {
            el.requestFullscreen().catch(() => {});
          } else if (video?.webkitEnterFullscreen) {
            video.webkitEnterFullscreen();
          }
        } else {
          document.exitFullscreen?.().catch(() => {});
        }
      },
      [containerRef, videoRef]
    );

    const updateProgressDom = useCallback((cur: number, dur: number) => {
      if (dur > 0) {
        const pct = Math.min(100, Math.max(0, (cur / dur) * 100));
        if (progressFillRef.current) {
          progressFillRef.current.style.width = `${pct}%`;
        }
        if (seekInputRef.current && !isSeekingRef.current) {
          seekInputRef.current.value = String(cur);
        }
      }
    }, []);

    const handleSeekInput = useCallback(
      (e: React.ChangeEvent<HTMLInputElement>) => {
        const nextTime = Number(e.target.value);
        const video = videoRef.current;
        if (!video || !isFinite(nextTime)) return;
        isSeekingRef.current = true;
        video.currentTime = nextTime;
        const dur = video.duration || durationSec;
        updateProgressDom(nextTime, dur);
        const whole = Math.floor(nextTime);
        if (whole !== lastSecondRef.current) {
          lastSecondRef.current = whole;
          setDisplaySec(whole);
        }
        onTimeRefUpdate(nextTime, dur);
      },
      [durationSec, onTimeRefUpdate, updateProgressDom, videoRef]
    );

    const handleSeekDone = useCallback(() => {
      isSeekingRef.current = false;
      scheduleHideControls();
    }, [scheduleHideControls]);

    const handleProgressBuffer = useCallback(() => {
      const video = videoRef.current;
      if (!video || !video.duration || !bufferFillRef.current) return;
      try {
        if (video.buffered.length > 0) {
          const end = video.buffered.end(video.buffered.length - 1);
          const pct = Math.min(100, (end / video.duration) * 100);
          bufferFillRef.current.style.width = `${pct}%`;
        }
      } catch {}
    }, [videoRef]);

    return (
      <div
        className="relative w-full h-full bg-black select-none"
        style={{ touchAction: 'manipulation', contain: 'layout style paint' }}
        onMouseMove={showControlsTemporarily}
        onMouseLeave={() => {
          if (isPlaying && !settingsOpen) setControlsVisible(false);
        }}
      >
        <video
          ref={videoRef}
          src={src}
          poster={poster}
          playsInline
          preload="auto"
          autoPlay
          onClick={togglePlay}
          onLoadedMetadata={() => {
            const video = videoRef.current;
            if (!video) return;
            const dur = isFinite(video.duration) ? video.duration : 0;
            setDurationSec(dur);
            if (initialTimeRef.current && initialTimeRef.current > 0 && dur > 0) {
              const target = Math.min(initialTimeRef.current, Math.max(0, dur - 2));
              video.currentTime = target;
              updateProgressDom(target, dur);
              setDisplaySec(Math.floor(target));
              initialTimeRef.current = null;
            }
            video.playbackRate = playbackRate;
            onTimeRefUpdate(video.currentTime, dur || 1440);
            onReady();
          }}
          onCanPlay={() => {
            setIsBuffering(false);
            onReady();
          }}
          onPlay={() => {
            setIsPlaying(true);
            setIsBuffering(false);
            scheduleHideControls();
          }}
          onPlaying={() => {
            setIsPlaying(true);
            setIsBuffering(false);
          }}
          onWaiting={() => {
            setIsBuffering(true);
          }}
          onPause={() => {
            setIsPlaying(false);
            setIsBuffering(false);
            clearHideTimer();
            setControlsVisible(true);
            if (videoRef.current) {
              onPauseSave(videoRef.current.currentTime);
            }
          }}
          onProgress={handleProgressBuffer}
          onTimeUpdate={() => {
            const video = videoRef.current;
            if (!video) return;
            const cur = video.currentTime;
            const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : durationSec;
            // Direct DOM bar update (60fps, zero React re-renders)
            updateProgressDom(cur, dur);
            onTimeRefUpdate(cur, dur || 1440);
            // Only update React timer text once per whole second
            const whole = Math.floor(cur);
            if (whole !== lastSecondRef.current) {
              lastSecondRef.current = whole;
              setDisplaySec(whole);
            }
          }}
          onEnded={() => {
            setIsPlaying(false);
            setControlsVisible(true);
            const dur = videoRef.current?.duration || durationSec || 1440;
            onEnded(dur);
          }}
          onError={() => {
            setIsBuffering(false);
            onError();
          }}
          className="w-full h-full object-contain cursor-pointer"
        />

        {/* Buffering Spinner (non-blocking) */}
        {isBuffering && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
            <Loader2 className="w-10 h-10 animate-spin text-[#1E88FF]" />
          </div>
        )}

        {/* Center Instant Play Button when paused */}
        {!isPlaying && !isBuffering && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label="Play video"
            style={{ touchAction: 'manipulation' }}
            className="absolute inset-0 m-auto w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#0B1324]/85 border border-white/25 hover:border-[#1E88FF] hover:bg-[#1E88FF] text-white flex items-center justify-center shadow-lg transition-colors duration-100 cursor-pointer z-10"
          >
            <Play className="w-7 h-7 fill-white ml-0.5" />
          </button>
        )}

        {/* Minimal Simple Settings Popover (Speed + Auto-Next only — zero bloat) */}
        {settingsOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-14 right-3 z-30 w-56 rounded-xl bg-[#0B1324]/95 border border-white/15 p-3 shadow-xl space-y-3"
          >
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-[#94A3B8]">Speed</p>
              <div className="grid grid-cols-5 gap-1">
                {SPEED_OPTIONS.map((rate) => {
                  const active = playbackRate === rate;
                  return (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => handleSpeedSelect(rate)}
                      style={{ touchAction: 'manipulation' }}
                      className={`h-7 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#1E88FF] text-white'
                          : 'bg-[#101A30] text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      {rate === 1 ? '1x' : `${rate}x`}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-white/10">
              <span className="text-xs font-medium text-white">Auto-Next</span>
              <button
                type="button"
                role="switch"
                aria-checked={autoplayNext}
                onClick={onToggleAutoplayNext}
                style={{ touchAction: 'manipulation' }}
                className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                  autoplayNext ? 'bg-[#1E88FF] justify-end' : 'bg-white/20 justify-start'
                }`}
              >
                <span className="w-3.5 h-3.5 rounded-full bg-white block" />
              </button>
            </div>
          </div>
        )}

        {/* Lightweight Bottom Control Bar */}
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/45 to-transparent px-3 pt-6 pb-2.5 transition-opacity duration-150 ${
            controlsVisible || !isPlaying || settingsOpen
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Fast Seek Bar */}
          <div className="relative h-4 flex items-center mb-1.5 group">
            <div className="w-full h-1 bg-white/25 rounded-full overflow-hidden relative">
              <div
                ref={bufferFillRef}
                className="absolute inset-y-0 left-0 bg-white/35 rounded-full"
                style={{ width: '0%' }}
              />
              <div
                ref={progressFillRef}
                className="absolute inset-y-0 left-0 bg-[#1E88FF] rounded-full"
                style={{ width: '0%' }}
              />
            </div>
            <input
              ref={seekInputRef}
              type="range"
              min={0}
              max={durationSec || 100}
              step={0.5}
              defaultValue={0}
              onChange={handleSeekInput}
              onMouseUp={handleSeekDone}
              onTouchEnd={handleSeekDone}
              aria-label="Seek video"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>

          {/* Bottom Controls Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                style={{ touchAction: 'manipulation' }}
                className="w-8 h-8 rounded-lg text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-white" />
                ) : (
                  <Play className="w-4 h-4 fill-white ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                style={{ touchAction: 'manipulation' }}
                className="w-8 h-8 rounded-lg text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <span className="text-[11px] font-medium text-white/90 tabular-nums select-none">
                {formatTime(displaySec)}
                {durationSec > 0 ? ` / ${formatTime(durationSec)}` : ''}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSettingsOpen((prev) => !prev);
                }}
                aria-label="Player settings"
                style={{ touchAction: 'manipulation' }}
                className={`h-8 px-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                  settingsOpen
                    ? 'bg-[#1E88FF] text-white'
                    : 'text-white/90 hover:bg-white/10'
                }`}
              >
                <Settings className="w-4 h-4" />
                {playbackRate !== 1 && <span className="text-[10px]">{playbackRate}x</span>}
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                style={{ touchAction: 'manipulation' }}
                className="w-8 h-8 rounded-lg text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize className="w-4 h-4" />
                ) : (
                  <Maximize className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

FastVideoPlayer.displayName = 'FastVideoPlayer';
