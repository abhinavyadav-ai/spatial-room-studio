import React, { useEffect, useRef, useState } from 'react';
import { Film, Music, Pause, Play } from 'lucide-react';
import { youtubeClient } from '../../services/youtubeClient';
import { audioEngine } from '../../audio/AudioEngine';
import { StemMixerEngine } from '../../audio/StemMixerEngine';
import { clampVinylPlaybackRate } from '../../utils/uiAudioIsolation';

interface CinemaVideoStageProps {
  trackId: string;
  isYoutube: boolean;
  localVideoUrl?: string | null;
  coverUrl?: string;
  title: string;
  artist: string;
  isPlaying: boolean;
  playbackSpeed: number;
  onTogglePlay: () => void;
}

const DRIFT_THRESHOLD_SEC = 0.35;

/**
 * Centered 16:9 Cinema Video Stage leaving open margins on both sides for GreenSilkWaveCanvas.
 * Strictly enforces muted video playback synced exclusively to primary AudioEngine clock
 * (ZERO double audio, syncs only on play/pause/seek or > 0.35s drift).
 */
export const CinemaVideoStage: React.FC<CinemaVideoStageProps> = React.memo(
  ({
    trackId,
    isYoutube,
    localVideoUrl,
    coverUrl,
    title,
    artist,
    isPlaying,
    playbackSpeed,
    onTogglePlay,
  }) => {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const [videoSrc, setVideoSrc] = useState<string | null>(null);
    const [isResolving, setIsResolving] = useState<boolean>(false);
    const [videoFailed, setVideoFailed] = useState<boolean>(false);

    // Resolve muted video URL once per track change
    useEffect(() => {
      let cancelled = false;
      setVideoFailed(false);

      if (localVideoUrl) {
        setVideoSrc(localVideoUrl);
        setIsResolving(false);
        return () => {
          cancelled = true;
        };
      }

      if (isYoutube && trackId) {
        const cleanId = trackId.replace(/^yt_/, '');
        setVideoSrc(null);
        setIsResolving(true);
        youtubeClient
          .getVideoStreamUrl(cleanId)
          .then((resolvedUrl) => {
            if (cancelled) return;
            setVideoSrc(resolvedUrl);
            setIsResolving(false);
          })
          .catch(() => {
            if (cancelled) return;
            setVideoSrc(null);
            setIsResolving(false);
          });
        return () => {
          cancelled = true;
          youtubeClient.cancelActiveVideoRequest();
        };
      }

      setVideoSrc(null);
      setIsResolving(false);
      return () => {
        cancelled = true;
      };
    }, [trackId, isYoutube, localVideoUrl]);

    // Lock strict anti-double-audio mute + synchronize video clock to primary audio deck
    useEffect(() => {
      const videoEl = videoRef.current;
      if (!videoEl || !videoSrc || videoFailed) return;

      const enforceMuted = () => {
        videoEl.muted = true;
        videoEl.defaultMuted = true;
        videoEl.volume = 0;
      };
      enforceMuted();

      const getMasterTimeSec = (): number => {
        const stemEngine = StemMixerEngine.getInstance();
        if (stemEngine && stemEngine.activeMode === 'studio' && stemEngine.studioPlayer.hasStems()) {
          return stemEngine.getCurrentTime();
        }
        const activeDeck = audioEngine.playbackManager?.getActiveAudioElement();
        return activeDeck?.currentTime || 0;
      };

      const syncRate = () => {
        const nextRate = clampVinylPlaybackRate(playbackSpeed);
        if (Math.abs(videoEl.playbackRate - nextRate) > 0.01) {
          videoEl.playbackRate = nextRate;
        }
      };

      const syncTimeIfDrifted = (force = false) => {
        if (videoEl.readyState < 1) return;
        const masterTime = getMasterTimeSec();
        if (!Number.isFinite(masterTime) || masterTime < 0) return;
        const delta = Math.abs(videoEl.currentTime - masterTime);
        if (force || delta > DRIFT_THRESHOLD_SEC) {
          try {
            const maxDur = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration - 0.1 : masterTime;
            videoEl.currentTime = Math.max(0, Math.min(maxDur, masterTime));
          } catch {}
        }
      };

      const syncTransport = (forceSeek = false) => {
        enforceMuted();
        syncRate();
        syncTimeIfDrifted(forceSeek);
        if (isPlaying) {
          if (videoEl.paused) {
            videoEl.play().catch(() => {});
          }
        } else if (!videoEl.paused) {
          videoEl.pause();
        }
      };

      syncTransport(true);

      const deckA = audioEngine.playbackManager?.deckA;
      const deckB = audioEngine.playbackManager?.deckB;

      const onAudioSeeked = (ev: Event) => {
        const activeDeck = audioEngine.playbackManager?.getActiveAudioElement();
        if (ev.target === activeDeck) {
          syncTimeIfDrifted(true);
        }
      };
      const onAudioPlay = (ev: Event) => {
        const activeDeck = audioEngine.playbackManager?.getActiveAudioElement();
        if (ev.target === activeDeck) {
          syncTransport(false);
        }
      };
      const onAudioPause = (ev: Event) => {
        const activeDeck = audioEngine.playbackManager?.getActiveAudioElement();
        if (ev.target === activeDeck && !isPlaying && !videoEl.paused) {
          videoEl.pause();
        }
      };

      const attachDeck = (el: HTMLAudioElement | undefined) => {
        if (!el) return;
        el.addEventListener('seeked', onAudioSeeked);
        el.addEventListener('play', onAudioPlay);
        el.addEventListener('pause', onAudioPause);
      };
      const detachDeck = (el: HTMLAudioElement | undefined) => {
        if (!el) return;
        el.removeEventListener('seeked', onAudioSeeked);
        el.removeEventListener('play', onAudioPlay);
        el.removeEventListener('pause', onAudioPause);
      };

      attachDeck(deckA);
      attachDeck(deckB);

      const driftTimer = window.setInterval(() => {
        if (document.hidden) return;
        enforceMuted();
        if (isPlaying) {
          syncRate();
          syncTimeIfDrifted(false);
          if (videoEl.paused && videoEl.readyState >= 2) {
            videoEl.play().catch(() => {});
          }
        } else if (!videoEl.paused) {
          videoEl.pause();
        }
      }, 250);

      return () => {
        window.clearInterval(driftTimer);
        detachDeck(deckA);
        detachDeck(deckB);
      };
    }, [videoSrc, videoFailed, isPlaying, playbackSpeed]);

    const showVideo = Boolean(videoSrc && !videoFailed);

    return (
      <div className="w-full flex items-center justify-center px-4">
        <div
          onClick={onTogglePlay}
          className="relative max-w-[58vw] w-full aspect-video max-h-[62vh] rounded-2xl overflow-hidden border border-white/15 bg-[#16161b] cursor-pointer group"
        >
          {showVideo ? (
            <>
              <video
                ref={videoRef}
                src={videoSrc!}
                muted
                playsInline
                preload="auto"
                onError={() => setVideoFailed(true)}
                onLoadedMetadata={() => {
                  const v = videoRef.current;
                  if (!v) return;
                  v.muted = true;
                  v.defaultMuted = true;
                  v.volume = 0;
                  const activeDeck = audioEngine.playbackManager?.getActiveAudioElement();
                  if (activeDeck && Number.isFinite(activeDeck.currentTime)) {
                    try {
                      v.currentTime = activeDeck.currentTime;
                    } catch {}
                  }
                  if (isPlaying) {
                    v.play().catch(() => {});
                  }
                }}
                className="w-full h-full object-cover select-none pointer-events-none"
              />
              <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#16161b]/90 border border-white/15 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/85 pointer-events-none">
                <Film className="w-3 h-3 text-white/75" />
                <span>Synced Video Stage</span>
              </div>
            </>
          ) : (
            <div className="relative w-full h-full flex items-center justify-center overflow-hidden bg-[#16161b]">
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt={title}
                  decoding="async"
                  className="w-full h-full object-cover opacity-90 select-none pointer-events-none"
                />
              ) : (
                <div className="flex flex-col items-center justify-center text-white/40 gap-2">
                  <Music className="w-16 h-16" />
                </div>
              )}

              <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#16161b]/90 border border-white/15 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/85 pointer-events-none">
                <Music className="w-3 h-3 text-white/75" />
                <span>{isResolving ? 'Loading Video Stage...' : 'Audio Track'}</span>
              </div>

              <div className="absolute bottom-3 left-4 right-4 text-left pointer-events-none">
                <div className="text-sm sm:text-base font-bold text-white truncate">{title}</div>
                <div className="text-xs text-white/65 truncate">{artist}</div>
              </div>
            </div>
          )}

          {/* Subtle center hover play/pause indicator */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-200">
            <div className="w-12 h-12 rounded-full bg-[#16161b]/85 border border-white/20 flex items-center justify-center text-white">
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
            </div>
          </div>
        </div>
      </div>
    );
  },
);

CinemaVideoStage.displayName = 'CinemaVideoStage';
